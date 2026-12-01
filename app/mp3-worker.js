importScripts('./lame.min.js');

self.onmessage = ({ data: { channels, sampleRate } }) => {
  try {
    const encoder = new lamejs.Mp3Encoder(channels.length,sampleRate,192);
    const parts = [];
    const int16 = sample => {
      const value = Math.max(-1,Math.min(1,sample));
      return Math.round(value * (value < 0 ? 32768 : 32767));
    };
    for (let at = 0; at < channels[0].length; at += 1152) {
      const blocks = channels.map(channel => Int16Array.from(channel.subarray(at,at+1152),int16));
      const encoded = encoder.encodeBuffer(...blocks);
      if (encoded.length) parts.push(encoded);
    }
    parts.push(encoder.flush());
    self.postMessage({blob:new Blob(parts,{type:'audio/mpeg'})});
  } catch {
    self.postMessage({error:'Codifica MP3 non riuscita. Riprova o scegli WAV.'});
  }
};
