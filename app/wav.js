export const pcm = value => Math.round(Math.max(-1, Math.min(1, value)) * (value < 0 ? 32768 : 32767));
export function wav(channels, sampleRate) {
  const frames = channels[0].length;
  const count = channels.length;
  const size = frames * 2 * count;
  if (size > 0xffffffff - 36) throw Error('Audio troppo lungo per WAV standard.');
  const head = new DataView(new ArrayBuffer(44));
  for (const [offset,text] of [[0,'RIFF'],[8,'WAVE'],[12,'fmt '],[36,'data']]) {
    for (let index = 0; index < 4; index++) head.setUint8(offset+index,text.charCodeAt(index));
  }
  head.setUint32(4,size+36,true); head.setUint32(16,16,true); head.setUint16(20,1,true);
  head.setUint16(22,count,true); head.setUint32(24,sampleRate,true);
  head.setUint32(28,sampleRate*count*2,true); head.setUint16(32,count*2,true); head.setUint16(34,16,true);
  head.setUint32(40,size,true);
  const parts = [head];
  for (let start = 0; start < frames; start += 32768) {
    const end = Math.min(frames,start+32768);
    const data = new DataView(new ArrayBuffer((end-start)*count*2));
    let offset = 0;
    for (let index = start; index < end; index++) {
      for (const channel of channels) {
        data.setInt16(offset,pcm(channel[index]),true);
        offset += 2;
      }
    }
    parts.push(data);
  }
  return new Blob(parts,{type:'audio/wav'});
}
