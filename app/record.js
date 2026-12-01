import { wav } from './wav.js';
const modules = new WeakMap();
export async function beginCapture(context, onEnded) {
  if (!navigator.mediaDevices?.getUserMedia) throw Error('Microfono disponibile solo su HTTPS o localhost.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio:{ channelCount:1, echoCancellation:false, noiseSuppression:false, autoGainControl:false },
  });
  const close = () => stream.getTracks().forEach(track => track.stop());
  try {
    await context.resume();
    if (context.audioWorklet) {
      if (!modules.has(context)) modules.set(context, context.audioWorklet.addModule('./capture.js'));
      await modules.get(context);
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
