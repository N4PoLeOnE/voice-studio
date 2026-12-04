import { impulse } from './audio.js';
import { amplitude, voiceShape } from './mix.js';
import { clamp } from './model.js';
import { openMicrophone, stopMicrophone } from './record.js';

function filter(context, type, frequency, q) {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = frequency;
  if (q) node.Q.value = q;
  return node;
}
function analyser(context) {
  const node = context.createAnalyser();
  node.fftSize = 512;
  return node;
}
function readSignal(node, data, smoothing) {
  node.getFloatTimeDomainData(data);
  let low = data[0], energy = 0, highs = 0;
  for (const sample of data) {
    low += (sample - low) * smoothing;
    energy += sample * sample;
    highs += (sample - low) ** 2;
  }
  return {rms:Math.sqrt(energy / data.length),treble:Math.sqrt(highs / Math.max(energy,1e-9))};
}

export async function beginVoiceMonitor(context, deviceId, onEnded) {
  const stream = await openMicrophone(deviceId);
  const nodes = [];
  let interval;
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(interval);
    for (const node of nodes) node.disconnect();
    for (const track of stream.getTracks()) track.removeEventListener('ended',onEnded);
    stopMicrophone(stream);
  }
  try {
    await context.resume();
    const source = context.createMediaStreamSource(stream);
    nodes.push(source);
    const input = analyser(context), voice = analyser(context), master = analyser(context);
    const highpass = filter(context,'highpass',0,.707);
    const presence = filter(context,'peaking',2600,.9);
    const shelf = filter(context,'highshelf',5600);
    const gate = context.createGain(), wet = context.createGain(), volume = context.createGain();
    const compression = context.createDynamicsCompressor(), limiter = context.createDynamicsCompressor();
    const reverb = context.createConvolver();
    const delay = context.createDelay(1), feedback = context.createGain(), echo = context.createGain();
    nodes.push(input,voice,master,highpass,presence,shelf,gate,wet,volume,compression,limiter,reverb);
    nodes.push(delay,feedback,echo);
    reverb.buffer = impulse(context);
    wet.gain.value = 0;
    delay.delayTime.value = .26; feedback.gain.value = .32; echo.gain.value = 0;
    volume.gain.value = 0;
    compression.knee.value = 14; compression.attack.value = .008; compression.release.value = .13;
    limiter.threshold.value = -12; limiter.knee.value = 0; limiter.ratio.value = 20;
    limiter.attack.value = .003; limiter.release.value = .12;

    source.connect(input);
    input.connect(highpass); highpass.connect(gate); gate.connect(presence);
    presence.connect(shelf); shelf.connect(compression); compression.connect(voice);
    compression.connect(reverb); reverb.connect(wet); wet.connect(voice);
    compression.connect(delay); delay.connect(feedback); feedback.connect(delay);
    delay.connect(echo); echo.connect(voice);
    voice.connect(limiter); limiter.connect(volume); volume.connect(master); master.connect(context.destination);

    const data = new Float32Array(input.fftSize);
    const smoothing = 1 - Math.exp(-2 * Math.PI * 4500 / context.sampleRate);
    const smooth = (param,value) => param.setTargetAtTime(value,context.currentTime,.02);
    let dynamics = {clean:0,deEss:0};
    interval = setInterval(() => {
      if (!dynamics.clean && !dynamics.deEss) return;
      const {rms,treble} = readSignal(input,data,smoothing);
      const activity = clamp((rms - .002) / .008,0,1);
      const sibilance = clamp((treble - .14) / .32,0,1) * activity;
      smooth(gate.gain,amplitude(-.15 * dynamics.clean * (1 - activity)));
      smooth(shelf.gain,-.08 * dynamics.deEss * sibilance);
    },32);
    for (const track of stream.getTracks()) track.addEventListener('ended',onEnded,{once:true});
    return {
      meters:new Map([['voice',voice],['master',master]]),
      update(config, before, level) {
        const {cutoff,presence:gain,ratio,threshold} = voiceShape(config);
        dynamics = before ? {clean:0,deEss:0} : config;
        smooth(highpass.frequency,before ? 0 : cutoff);
        smooth(presence.gain,before ? 0 : gain);
        smooth(compression.ratio,before ? 1 : ratio);
        smooth(compression.threshold,threshold);
        smooth(wet.gain,before ? 0 : config.space * .0075);
        smooth(echo.gain,before ? 0 : config.echo * .0065);
        smooth(volume.gain,.4 * clamp(level / 100,0,1));
        if (!dynamics.clean) smooth(gate.gain,1);
        if (!dynamics.deEss) smooth(shelf.gain,0);
      },
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
}
