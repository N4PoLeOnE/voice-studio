import { audible, clip } from './model.js';
import { amplitude, mixPlan, shapeMix } from './mix.js';
const tails = new WeakMap();
export const sampleRate = 44100;
export const tailSeconds = track => Math.max(track.verb ? 1.4 : 0, track.echo ? 2 : 0);
export function duration(tracks, buffers, mix) {
  return Math.max(0, ...tracks.map(track => {
    const buffer = buffers.get(track.id);
    if (!buffer) return 0;
    const window = clip(track, buffer.duration);
    return window.length > 0 ? window.end + tailSeconds(withAmbience(track,mix)) : 0;
  }));
}
function withAmbience(track,mix) {
  return mix?.enabled && track.kind === 'voice' && (mix.space || mix.echo)
    ? {...track,verb:Math.min(1,track.verb + (mix.space ?? 0) / 100),echo:Math.min(1,track.echo + (mix.echo ?? 0) / 100)} : track;
}
export function impulse(context) {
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
function graph(context, source, track, output, processing) {
  let input = source;
  const nodes = [];
  const connect = node => { input.connect(node); nodes.push(node); input = node; };
  processing?.(connect);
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
export function schedule(context, tracks, buffers, from, when, voiceOnly = false, options = {}) {
  const nodes = [];
  const sources = [];
  const master = context.createDynamicsCompressor();
  master.threshold.value = -3; master.knee.value = 0; master.ratio.value = 16;
  master.attack.value = 0.003; master.release.value = 0.12;
  const selected = audible(tracks,voiceOnly);
  const mix = options.mix?.enabled ? options.mix : null;
  const plan = mix ? mixPlan(selected,buffers,mix) : null;
  const active = plan && !options.before;
  const buses = { voice:context.createGain(), base:context.createGain() };
  const level = context.createGain();
  level.gain.value = active ? amplitude(mix.master) : plan?.comparison ?? 1;
  level.connect(master);
  nodes.push(buses.voice,buses.base,level);
  const analyses = new Map();
  function metered(name,input,output) {
    if (!options.meters) { input.connect(output); return; }
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    input.connect(analyser); analyser.connect(output);
    analyses.set(name,analyser); nodes.push(analyser);
  }
  for (const [name,bus] of Object.entries(buses)) metered(name,bus,level);
  let final = master;
  if (active) {
    const limiter = context.createWaveShaper();
    limiter.curve = Float32Array.from({length:2049},(_,i) => {
      const sample = i / 1024 - 1;
      const absolute = Math.abs(sample);
      return absolute < .8 ? sample : Math.sign(sample) * (.8 + .14 * Math.tanh((absolute - .8) / .14));
    });
    master.connect(limiter); nodes.push(limiter);
    final = limiter;
  }
  metered('master',final,context.destination);
  options.meters?.(analyses);
  for (const track of selected) {
    const buffer = buffers.get(track.id);
    if (!buffer) continue;
    const window = clip(track, buffer.duration, from);
    if (!window.length) continue;
    const source = context.createBufferSource();
    source.buffer = buffer;
    const automations = [];
    nodes.push(...graph(context,source,withAmbience(track,active ? mix : null),buses[track.kind],active
      ? connect => shapeMix(context,connect,track,window,automations,plan,mix) : null));
    sources.push({source,window,automations});
  }
  const start = Math.max(when,context.currentTime + (options.meters ? .025 : 0));
  for (const {source,window,automations} of sources) {
    const first = start + window.at - from;
    for (const {param,values} of automations) param.setValueCurveAtTime(values,first,window.length);
    source.start(first,window.input,window.length);
  }
  return { when:start,dispose() {
    for (const {source} of sources) { source.stop(); source.disconnect(); }
    for (const node of nodes) node.disconnect();
    master.disconnect();
  } };
}
export async function renderMix(tracks, buffers, voiceOnly, mix) {
  const seconds = duration(audible(tracks, voiceOnly), buffers,mix);
  if (!seconds) throw Error('Non ci sono tracce udibili da esportare.');
  const frames = Math.ceil(seconds * sampleRate);
  if (frames * 4 > 0xffffffff - 36) throw Error('Il progetto supera la dimensione del rendering audio supportata.');
  const context = new OfflineAudioContext(2, frames, sampleRate);
  schedule(context,tracks,buffers,0,0,voiceOnly,{mix});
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
