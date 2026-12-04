import { clamp, clip } from './model.js';

export const styles = {
  natural: { duck:3, clarity:1.5, compression:35, space:5, echo:0, deEss:25, clean:25 },
  focus: { duck:5, clarity:2.5, compression:60, space:3, echo:0, deEss:40, clean:40 },
  room: { duck:3, clarity:1, compression:40, space:15, echo:0, deEss:30, clean:25 },
};
export const mixControls = {
  balance:[-100,100], master:[-12,3], duck:[0,8], clarity:[0,4], compression:[0,100],
  space:[0,30], echo:[0,30], deEss:[0,100], clean:[0,100],
};
export function cleanMix(raw) {
  const style = typeof raw?.style === 'string' && Object.hasOwn(styles,raw.style) ? raw.style : 'natural';
  const config = { enabled:raw?.enabled === true, style, balance:0, master:0, ...styles[style] };
  for (const [key,[min,max]] of Object.entries(mixControls)) {
    if (Number.isFinite(raw?.[key])) config[key] = clamp(raw[key],min,max);
  }
  return config;
}
export const amplitude = db => 10 ** (db / 20);
export const voiceShape = config => ({
  cutoff:config.clean ? 55 + .5 * config.clean : 0,
  presence:config.clarity * .65,
  threshold:-14 - .18 * config.compression,
  ratio:1 + .045 * config.compression,
});
const decibels = value => 20 * Math.log10(Math.max(value,1e-8));
const analyses = new WeakMap();
const windowSeconds = .04;

function measure(buffer) {
  if (analyses.has(buffer)) return analyses.get(buffer);
  const step = Math.max(1,Math.floor(buffer.sampleRate / 16000));
  const size = Math.max(1,Math.round(buffer.sampleRate * windowSeconds));
  const count = Math.ceil(buffer.length / size);
  const level = new Float32Array(count), treble = new Float32Array(count);
  const smoothing = 1 - Math.exp(-2 * Math.PI * 4500 * step / buffer.sampleRate);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    let low = 0;
    for (let block = 0; block < count; block++) {
      const end = Math.min(data.length,(block + 1) * size);
      let energy = 0, highs = 0, samples = 0;
      for (let at = block * size; at < end; at += step) {
        const sample = data[at];
        low += (sample - low) * smoothing;
        energy += sample * sample;
        highs += (sample - low) ** 2;
        samples++;
      }
      level[block] += energy / (samples * buffer.numberOfChannels);
      treble[block] += highs / (samples * buffer.numberOfChannels);
    }
  }
  for (let i = 0; i < count; i++) {
    treble[i] = Math.sqrt(treble[i] / Math.max(level[i],1e-9));
    level[i] = Math.sqrt(level[i]);
  }
  const analysis = {level,treble,step:size / buffer.sampleRate};
  analyses.set(buffer,analysis);
  return analysis;
}
function typicalLevel(analysis, window) {
  const start = Math.floor(window.input / analysis.step);
  const end = Math.min(analysis.level.length,Math.ceil((window.input + window.length) / analysis.step));
  const buckets = new Uint32Array(81);
  let peak = 0;
  for (let i = start; i < end; i++) {
    const level = analysis.level[i];
    peak = Math.max(peak,level);
    buckets[clamp(Math.round(decibels(level)) + 80,0,80)]++;
  }
  const floor = Math.max(-65,decibels(peak) - 24);
  let active = 0;
  const first = Math.ceil(floor) + 80;
  for (let i = first; i < buckets.length; i++) active += buckets[i];
  if (!active) return 0;
  let accumulated = 0;
  for (let i = first; i < buckets.length; i++) {
    accumulated += buckets[i];
    if (accumulated >= active * .7) return amplitude(i - 80);
  }
  return 0;
}
function levelAt(item, time, key = 'level') {
  if (time < item.window.at || time >= item.window.end) return 0;
  const at = item.window.input + time - item.window.at;
  return item.analysis[key][Math.floor(at / item.analysis.step)] ?? 0;
}
function activity(item,time) {
  const threshold = Math.max(.0014,item.level * .11);
  return clamp((levelAt(item,time) / threshold - 1) / 2,0,1);
}

export function mixPlan(tracks,buffers,config) {
  const entries = new Map(), voices = [], bases = [];
  for (const track of tracks) {
    const buffer = buffers.get(track.id);
    if (!buffer || !track.gain) continue;
    const window = clip(track,buffer.duration);
    if (!window.length) continue;
    const analysis = measure(buffer);
    const level = typicalLevel(analysis,window);
    if (!level) continue;
    const item = {track,window,analysis,level,gain:1};
    entries.set(track.id,item);
    (track.kind === 'voice' ? voices : bases).push(item);
  }
  const both = voices.length > 0 && bases.length > 0;
  let originalPower = 0, processedPower = 0;
  for (const [group,target,balance] of [
    [voices,-19,config.balance / 100 * 5],
    [bases,both ? -25 : -19,-config.balance / 100 * 5],
  ]) {
    for (const item of group) {
      const targetDb = target - 10 * Math.log10(group.length);
      const db = clamp(targetDb - decibels(item.level),-15,9) + (both ? balance : 0);
      item.gain = amplitude(db);
      const power = (item.level * item.track.gain) ** 2 * item.window.length;
      originalPower += power;
      processedPower += power * item.gain ** 2;
    }
  }
  const comparison = originalPower > 0
    ? amplitude(clamp(decibels(Math.sqrt(processedPower / originalPower)) + config.master,-8,8)) : 1;
  return { entries, voices, both, comparison };
}

function curve(param,window,automations,fn) {
  const count = Math.max(2,Math.ceil(window.length / windowSeconds) + 1);
  const values = Float32Array.from({length:count},(_,i) => fn(window.at + i * window.length / (count - 1)));
  automations.push({param,values});
}

export function shapeMix(context,connect,track,window,automations,plan,config) {
  const item = plan.entries.get(track.id);
  if (!item) return;
  const voice = track.kind === 'voice';
  const gain = context.createGain();
  gain.gain.value = item.gain;
  connect(gain);
  if (!voice) {
    if (config.clarity && plan.both) {
      const eq = context.createBiquadFilter();
      eq.type = 'peaking'; eq.frequency.value = 2600; eq.Q.value = .85; eq.gain.value = -config.clarity;
      connect(eq);
    }
    if (config.duck && plan.both) {
      const duck = context.createGain();
      const demand = time => Math.max(0,...plan.voices.map(voice => activity(voice,time + windowSeconds)));
      let envelope = 0;
      for (let i = 9; i > 0; i--) envelope = Math.max(demand(window.at - i * windowSeconds),envelope * .83);
      curve(duck.gain,window,automations,time => {
        envelope = Math.max(demand(time),envelope * .83);
        return amplitude(-config.duck * envelope);
      });
      connect(duck);
    }
    return;
  }
  const voiceFx = voiceShape(config);
  if (config.clean) {
    const filter = context.createBiquadFilter();
    filter.type = 'highpass'; filter.frequency.value = voiceFx.cutoff;
    connect(filter);
    const expander = context.createGain();
    let open = 1;
    curve(expander.gain,window,automations,time => {
      const signal = Math.max(activity(item,time),activity(item,time + windowSeconds));
      open = Math.max(signal,open * .73);
      return amplitude(-config.clean * .15 * (1 - open));
    });
    connect(expander);
  }
  if (config.clarity) {
    const eq = context.createBiquadFilter();
    eq.type = 'peaking'; eq.frequency.value = 2600; eq.Q.value = .9; eq.gain.value = voiceFx.presence;
    connect(eq);
  }
  if (config.deEss) {
    const shelf = context.createBiquadFilter();
    shelf.type = 'highshelf'; shelf.frequency.value = 5600;
    let sibilance = 0;
    curve(shelf.gain,window,automations,time => {
      const signal = clamp((levelAt(item,time,'treble') - .14) / .32,0,1) * activity(item,time);
      sibilance = Math.max(signal,sibilance * .7);
      return -.08 * config.deEss * sibilance;
    });
    connect(shelf);
  }
  if (config.compression) {
    const comp = context.createDynamicsCompressor();
    comp.threshold.value = voiceFx.threshold;
    comp.ratio.value = voiceFx.ratio;
    comp.knee.value = 14; comp.attack.value = .008; comp.release.value = .13;
    connect(comp);
  }
}
