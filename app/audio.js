import { audible, clip } from './model.js';
const tails = new WeakMap();
export const sampleRate = 44100;
export const tailSeconds = track => Math.max(track.verb ? 1.4 : 0, track.echo ? 2 : 0);
export function duration(tracks, buffers) {
  return Math.max(0, ...tracks.map(track => {
    const buffer = buffers.get(track.id);
    if (!buffer) return 0;
    const window = clip(track, buffer.duration);
    return window.length > 0 ? window.end + tailSeconds(track) : 0;
  }));
}
function impulse(context) {
  if (tails.has(context)) return tails.get(context);
  const buffer = context.createBuffer(2, Math.ceil(context.sampleRate * 1.4), context.sampleRate);
  let seed = 173;
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = (seed / 2147483648 - 1) * (1 - i / data.length) ** 3;
    }
  }
  tails.set(context, buffer);
  return buffer;
}
function graph(context, source, track, output) {
  let input = source;
  const nodes = [];
  const connect = node => { input.connect(node); nodes.push(node); input = node; };
  for (const [key,type,frequency] of [['low','lowshelf',180],['mid','peaking',1100],['high','highshelf',4800]]) {
    const filter = context.createBiquadFilter();
    filter.type = type; filter.frequency.value = frequency; filter.gain.value = track[key];
    connect(filter);
  }
  if (track.comp) {
    const comp = context.createDynamicsCompressor();
    comp.threshold.value = -30 * track.comp;
    comp.ratio.value = 1 + 11 * track.comp;
    connect(comp);
  }
  const gain = context.createGain();
  gain.gain.value = track.gain;
  connect(gain);
  if (context.createStereoPanner) {
    const pan = context.createStereoPanner();
    pan.pan.value = track.pan;
    connect(pan);
  }
  input.connect(output);
  if (track.echo) {
    const delay = context.createDelay(1), feedback = context.createGain(), wet = context.createGain();
    delay.delayTime.value = 0.26; feedback.gain.value = 0.32; wet.gain.value = track.echo * 0.65;
    input.connect(delay); delay.connect(feedback); feedback.connect(delay);
    delay.connect(wet); wet.connect(output);
    nodes.push(delay, feedback, wet);
  }
  if (track.verb) {
    const reverb = context.createConvolver(), wet = context.createGain();
    reverb.buffer = impulse(context); wet.gain.value = track.verb * 0.75;
    input.connect(reverb); reverb.connect(wet); wet.connect(output);
    nodes.push(reverb,wet);
  }
  return nodes;
}
export function schedule(context, tracks, buffers, from, when, voiceOnly = false) {
  const nodes = [];
  const sources = [];
  const master = context.createDynamicsCompressor();
  master.threshold.value = -3; master.knee.value = 0; master.ratio.value = 16;
  master.attack.value = 0.003; master.release.value = 0.12;
  master.connect(context.destination);
  for (const track of audible(tracks, voiceOnly)) {
    const buffer = buffers.get(track.id);
    if (!buffer) continue;
    const window = clip(track, buffer.duration, from);
    if (!window.length) continue;
    const source = context.createBufferSource();
    source.buffer = buffer;
    nodes.push(...graph(context, source, track, master));
    sources.push(source);
    source.start(when + window.at - from, window.input, window.length);
  }
  return () => {
    for (const source of sources) { source.stop(); source.disconnect(); }
    for (const node of nodes) node.disconnect();
    master.disconnect();
  };
}
export async function renderMix(tracks, buffers, voiceOnly) {
  const seconds = duration(audible(tracks, voiceOnly), buffers);
  if (!seconds) throw Error('Non ci sono tracce udibili da esportare.');
  const frames = Math.ceil(seconds * sampleRate);
  if (frames * 4 > 0xffffffff - 36) throw Error('Il progetto supera la dimensione del rendering audio supportata.');
  const context = new OfflineAudioContext(2, frames, sampleRate);
  schedule(context,tracks,buffers,0,0,voiceOnly);
  return context.startRendering();
}
export function peaks(buffer, columns = 240) {
  const data = buffer.getChannelData(0);
  const width = Math.min(columns, data.length);
  return Array.from({length:width}, (_, index) => {
    const start = Math.floor(index * data.length / width);
    const end = Math.floor((index + 1) * data.length / width);
    let amplitude = 0;
    const stride = Math.max(1, Math.floor((end-start)/150));
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const samples = buffer.getChannelData(c);
      for (let sample = start; sample < end; sample += stride) amplitude = Math.max(amplitude, Math.abs(samples[sample]));
    }
    return amplitude;
  });
}
export function convert(context, stream) {
  return context.createMediaStreamSource(stream);
}
