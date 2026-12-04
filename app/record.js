import { wav } from './wav.js';
const modules = new WeakMap();
export function openMicrophone(deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) throw Error('Microfono disponibile solo su HTTPS o localhost.');
  return navigator.mediaDevices.getUserMedia({
    audio:{ channelCount:1, echoCancellation:false, noiseSuppression:false, autoGainControl:false,
      ...(deviceId ? {deviceId:{exact:deviceId}} : {}) },
  });
}
export const stopMicrophone = stream => stream.getTracks().forEach(track => track.stop());
export async function listMicrophones() {
  const devices = navigator.mediaDevices;
  if (!devices?.enumerateDevices) return [];
  return (await devices.enumerateDevices()).filter(device =>
    device.kind === 'audioinput' && device.deviceId && device.deviceId !== 'default');
}
export async function testMicrophone(context, deviceId, onLevel) {
  const stream = await openMicrophone(deviceId);
  let source, interval;
  try {
    await context.resume();
    source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    const data = new Float32Array(analyser.fftSize);
    let loudest = 0;
    interval = setInterval(() => {
      analyser.getFloatTimeDomainData(data);
      let sum = 0;
      for (const sample of data) sum += sample * sample;
      const rms = Math.sqrt(sum / data.length);
      loudest = Math.max(loudest,rms);
      onLevel(rms);
    },60);
    let microphones;
    void listMicrophones().then(list => { microphones = list; },() => {});
    await new Promise(resolve => setTimeout(resolve,4000));
    return { loudest, microphones };
  } finally {
    clearInterval(interval);
    source?.disconnect();
    stopMicrophone(stream);
  }
}
export async function beginCapture(context, onEnded, deviceId, beforeCapture) {
  const stream = await openMicrophone(deviceId);
  const close = () => stopMicrophone(stream);
  try {
    await context.resume();
    if (context.audioWorklet) {
      if (!modules.has(context)) modules.set(context, context.audioWorklet.addModule('./capture.js'));
      await modules.get(context);
      await beforeCapture?.();
      const input = context.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(context,'voice-capture',{ numberOfOutputs:0 });
      const chunks = [];
      let frames = 0;
      let done;
      const flushed = new Promise(resolve => { done = resolve; });
      node.port.onmessage = ({ data }) => {
        if (data.chunk) { chunks.push(data.chunk); frames += data.chunk.length; }
        if (data.done) done();
      };
      input.connect(node);
      for (const track of stream.getTracks()) track.addEventListener('ended',onEnded,{once:true});
      return async () => {
        node.port.postMessage('flush');
        let timeout;
        try {
          await Promise.race([flushed, new Promise(resolve => { timeout = setTimeout(resolve,750); })]);
        } finally {
          clearTimeout(timeout); input.disconnect(); node.port.close(); close();
        }
        const data = new Float32Array(frames);
        let at = 0;
        for (const chunk of chunks) { data.set(chunk,at); at += chunk.length; }
        return frames ? wav([data],context.sampleRate) : null;
      };
    }
    await beforeCapture?.();
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    const blob = new Promise(resolve => {
      recorder.onstop = () => resolve(chunks.length ? new Blob(chunks,{type:recorder.mimeType}) : null);
      recorder.onerror = onEnded;
    });
    recorder.start(500);
    for (const track of stream.getTracks()) track.addEventListener('ended',onEnded,{once:true});
    return async () => {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
        return await blob;
      } finally { close(); }
    };
  } catch (error) {
    close();
    throw error;
  }
}
