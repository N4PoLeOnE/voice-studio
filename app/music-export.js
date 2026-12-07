export function mp4Type(Recorder = globalThis.MediaRecorder) {
  return [
    'video/mp4;codecs=avc1.42001f,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ].find(type => Recorder?.isTypeSupported(type));
}

export async function exportMp4({canvas,context,buffer,draw,progress,signal}) {
  const mimeType = mp4Type();
  if (!mimeType || typeof canvas.captureStream !== 'function') {
    throw Error('Questo browser non offre la codifica MP4. Prova con una versione aggiornata di Chrome o Edge.');
  }
  signal.throwIfAborted();
  const destination = context.createMediaStreamDestination();
  const source = context.createBufferSource();
  const video = canvas.captureStream(24);
  let recorder, animation, finishTimer, start, last = -Infinity;
  const cancel = () => {
    if (recorder?.state === 'recording') recorder.stop();
  };
  try {
    source.buffer = buffer;
    source.connect(destination);
    const stream = new MediaStream([...video.getVideoTracks(),...destination.stream.getAudioTracks()]);
    recorder = new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2500000,audioBitsPerSecond:128000});
    const chunks = [];
    const result = await new Promise((resolve,reject) => {
      recorder.ondataavailable = ({data}) => { if (data.size) chunks.push(data); };
      recorder.onerror = event => reject(event.error || Error('Il browser ha interrotto la codifica.'));
      recorder.onstop = () => resolve(new Blob(chunks,{type:'video/mp4'}));
      signal.addEventListener('abort',cancel,{once:true});
      const frame = () => {
        if (signal.aborted || recorder.state !== 'recording') return;
        const time = Math.min(buffer.duration,Math.max(0,context.currentTime - start));
        if (time - last >= 1 / 28) {
          draw(time);
          progress(time / buffer.duration);
          last = time;
        }
        animation = requestAnimationFrame(frame);
      };
      recorder.onstart = () => {
        try {
          signal.throwIfAborted();
          const scheduled = context.currentTime + .025;
          source.start(scheduled);
          start = scheduled;
          frame();
        } catch (error) { reject(error); }
      };
      source.onended = () => { finishTimer = setTimeout(cancel,60); };
      draw(0);
      recorder.start(1000);
    });
    signal.throwIfAborted();
    if (await result.slice(4,8).text() !== 'ftyp') throw Error('Il browser non ha prodotto un file MP4 valido.');
    return result;
  } finally {
    signal.removeEventListener('abort',cancel);
    cancelAnimationFrame(animation);
    clearTimeout(finishTimer);
    source.onended = null;
    if (start !== undefined) source.stop();
    source.disconnect();
    cancel();
    for (const track of [...video.getTracks(),...destination.stream.getTracks()]) track.stop();
  }
}
