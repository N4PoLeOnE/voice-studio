const semitone = 2 ** (1 / 12);
const cosine = fraction => (1 - Math.cos(Math.PI * fraction)) / 2;

function reference(channels) {
  let best = channels[0], strongest = -1;
  for (const channel of channels) {
    let power = 0;
    for (let at = 0; at < channel.length; at += 23) power += channel[at] ** 2;
    if (power > strongest) { best = channel; strongest = power; }
  }
  return best;
}
function sample(channel, at) {
  const index = Math.floor(at), fraction = at - index;
  return (channel[index] ?? 0) * (1 - fraction) + (channel[index + 1] ?? 0) * fraction;
}
function lowpass(channel, cutoff) {
  const cos = Math.cos(2 * Math.PI * cutoff);
  const alpha = Math.sin(2 * Math.PI * cutoff) / Math.SQRT2;
  const scale = 1 / (1 + alpha);
  const b = (1 - cos) * scale / 2;
  const a1 = -2 * cos * scale, a2 = (1 - alpha) * scale;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < channel.length; i++) {
    const x = channel[i], y = b * (x + 2 * x1 + x2) - a1 * y1 - a2 * y2;
    channel[i] = y;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
}

// Compare one overlap for the entire channel group to keep stereo in phase.
function align(guide, previous, expected, ratio, hop, search) {
  const stride = 6;
  let beforePower = 0;
  const before = new Float32Array(Math.ceil(hop / stride));
  for (let i = 0; i < before.length; i++) {
    const value = sample(guide,previous + (hop + i * stride) * ratio);
    before[i] = value;
    beforePower += value * value;
  }
  if (beforePower < 1e-7) return expected;
  let best = expected, bestScore = -Infinity;
  function compare(start) {
    let product = 0, power = 0;
    for (let i = 0; i < before.length; i++) {
      const after = sample(guide,start + i * stride * ratio);
      product += before[i] * after;
      power += after * after;
    }
    const score = product / Math.sqrt(beforePower * power + 1e-12) - .025 * Math.abs(start - expected) / search;
    if (score > bestScore) { best = start; bestScore = score; }
  }
  compare(expected);
  for (let at = Math.max(0,expected - search); at <= expected + search; at += 8) compare(at);
  const coarse = best;
  for (let at = Math.max(0,coarse - 7); at <= coarse + 7; at++) compare(at);
  return best;
}

// Waveform-similarity overlap/add on resampled grains, targeting the original timeline.
export function transpose(channels, sampleRate, semitones) {
  if (!semitones) return channels;
  const ratio = semitone ** semitones;
  if (ratio > 1) for (const channel of channels) lowpass(channel,.41 / ratio);
  const length = channels[0].length;
  const hop = Math.max(1,Math.round(sampleRate * .025));
  const search = Math.max(1,Math.round(sampleRate * .014));
  const guide = reference(channels);
  const output = channels.map(() => new Float32Array(length));
  const fade = Float32Array.from({length:hop},(_,i) => cosine(i / hop));
  let previous = 0;
  for (let at = 0; at < length; at += hop) {
    // Anchor the final grain to the end of the source as well as the first to its start.
    const remaining = length - at;
    const edge = Math.max(0,Math.min(1,2 - remaining / hop));
    const expected = Math.max(0,at + (1 - ratio) * remaining * edge);
    const start = at ? align(guide,previous,expected,ratio,hop,search) : 0;
    const count = Math.min(2 * hop,length - at);
    for (let c = 0; c < channels.length; c++) {
      for (let i = 0; i < count; i++) {
        const value = sample(channels[c],start + i * ratio);
        output[c][at + i] = at && i < hop ? output[c][at + i] * (1 - fade[i]) + value * fade[i] : value;
      }
    }
    previous = start;
  }
  return output;
}

const major = [0,2,4,5,7,9,11], minor = [0,2,3,5,7,8,10];
export function targetNote(midi, root, scale) {
  if (scale === 'chromatic') return Math.round(midi);
  const allowed = scale === 'minor' ? minor : major;
  let best = 0, shortest = Infinity;
  for (let note = Math.floor(midi) - 2; note <= Math.ceil(midi) + 2; note++) {
    const interval = ((note - root) % 12 + 12) % 12;
    const distance = Math.abs(midi - note);
    if (allowed.includes(interval) && distance < shortest) { shortest = distance; best = note; }
  }
  return best;
}

function fundamental(data, center, rate, differences) {
  const upper = differences.length - 1;
  const lower = Math.max(2,Math.floor(rate / 1000));
  const width = Math.round(rate * .019);
  const start = center - Math.floor((width + upper) / 2);
  if (start < 0 || start + width + upper > data.length) return 0;
  let power = 0;
  for (let i = 0; i < width; i++) power += data[start + i] ** 2;
  if (power < width * .004 ** 2) return 0;
  // YIN cumulative-mean normalised difference, taking the first reliable minimum.
  let total = 0;
  for (let lag = 1; lag <= upper; lag++) {
    let difference = 0;
    for (let i = 0; i < width; i++) difference += (data[start + i] - data[start + i + lag]) ** 2;
    total += difference;
    differences[lag] = total > 0 ? difference * lag / total : 1;
    const middle = lag - 1;
    if (middle >= lower && differences[middle] < .16 && differences[middle] <= differences[lag]) {
      const left = differences[middle - 1], value = differences[middle], right = differences[lag];
      const curvature = left + right - 2 * value;
      const offset = curvature > 1e-7 ? (left - right) / (2 * curvature) : 0;
      return rate / (middle + offset);
    }
  }
  return 0;
}
function trackPitch(guide, sampleRate, settings) {
  const step = Math.max(1,Math.round(sampleRate / 12000));
  const rate = sampleRate / step;
  const data = new Float32Array(Math.floor(guide.length / step));
  for (let i = 0; i < data.length; i++) {
    let sum = 0;
    for (let j = 0; j < step; j++) sum += guide[i * step + j];
    data[i] = sum / step;
  }
  const hop = Math.round(rate * .012);
  const frames = new Float32Array(Math.ceil(data.length / hop));
  const differences = new Float32Array(Math.ceil(rate / 65) + 2);
  for (let i = 0; i < frames.length; i++) frames[i] = fundamental(data,i * hop,rate,differences);
  const ratios = Float32Array.from(frames, frequency => {
    if (!frequency) return 1;
    const note = 69 + 12 * Math.log2(frequency / 440);
    const target = targetNote(note,settings.tuneRoot,settings.tuneScale);
    return semitone ** ((target - note) * settings.tuneAmount / 100);
  });
  return {frames,ratios,hop:hop * step};
}
function atFrame(values, at, hop) {
  const frame = Math.min(Math.floor(at / hop),values.length - 1);
  const blend = at / hop - frame;
  return values[frame] * (1 - blend) + (values[frame + 1] || values[frame]) * blend;
}
function closestPeak(guide, center, radius, period) {
  const begin = Math.max(0,Math.round(center - radius));
  const end = Math.min(guide.length - 1,Math.round(center + radius));
  let best = begin, score = -Infinity;
  for (let at = begin; at <= end; at++) {
    const value = guide[at] - .12 * Math.abs(at - center) / period * Math.abs(guide[at]);
    if (value > score) { best = at; score = value; }
  }
  return best;
}

// Reposition period-sized source grains over voiced passages, keeping unvoiced passages intact.
function tunePass(channels, output, guide, pitch, sampleRate, begin, end) {
  const {frames,ratios,hop} = pitch;
  const periodAt = at => sampleRate / atFrame(frames,Math.min(at,end),hop);
  let period = periodAt(begin);
  const marks = [closestPeak(guide,begin + period / 2,period / 2,period)];
  while (true) {
    const previous = marks.at(-1);
    period = periodAt(previous);
    if (previous + period >= end) break;
    marks.push(closestPeak(guide,previous + period,.22 * period,period));
  }
  const length = end - begin;
  const sum = channels.map(() => new Float32Array(length));
  const weights = new Float32Array(length);
  let source = 0;
  for (let target = marks[0]; target < end;) {
    while (source + 1 < marks.length && marks[source + 1] - target < target - marks[source]) source++;
    const center = marks[source];
    const radius = Math.max(2,Math.round(periodAt(center)));
    const from = Math.max(begin,Math.ceil(target - radius));
    const to = Math.min(end,Math.floor(target + radius) + 1);
    for (let at = from; at < to; at++) {
      const offset = at - target;
      const weight = 1 - cosine(Math.abs(offset) / radius);
      const index = at - begin;
      weights[index] += weight;
      for (let c = 0; c < channels.length; c++) sum[c][index] += sample(channels[c],center + offset) * weight;
    }
    target += periodAt(target) / atFrame(ratios,target,hop);
  }
  const edge = Math.min(Math.round(sampleRate * .016),length / 2);
  for (let i = 0; i < length; i++) {
    if (weights[i] < .01) continue;
    const mix = cosine(Math.min(1,i / edge,(length - 1 - i) / edge));
    for (let c = 0; c < channels.length; c++) {
      output[c][begin + i] = channels[c][begin + i] * (1 - mix) + sum[c][i] / weights[i] * mix;
    }
  }
}
export function correctPitch(channels, sampleRate, settings) {
  if (!settings.tuneAmount) return channels;
  const guide = reference(channels);
  const pitch = trackPitch(guide,sampleRate,settings);
  const {frames,hop} = pitch;
  const output = channels.map(channel => channel.slice());
  let index = 0;
  while (index < frames.length) {
    if (!frames[index]) { index++; continue; }
    const start = index++;
    while (index < frames.length && frames[index]) index++;
    if (index - start >= 3) tunePass(channels,output,guide,pitch,sampleRate,start * hop,
      Math.min(guide.length,(index - 1) * hop));
  }
  return output;
}
