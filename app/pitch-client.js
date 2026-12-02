export async function processPitch(context, buffer, options) {
  const channels = Array.from({length:buffer.numberOfChannels},(_,index) => buffer.getChannelData(index).slice());
  const worker = new Worker('./pitch-worker.js',{type:'module'});
  try {
    const processed = await new Promise((resolve,reject) => {
      const fail = () => reject(Error('Impossibile elaborare l’intonazione di questa traccia.'));
      worker.onmessage = ({ data }) => data ? resolve(data) : fail();
      worker.onerror = worker.onmessageerror = fail;
      worker.postMessage({channels,sampleRate:buffer.sampleRate,options},channels.map(channel => channel.buffer));
    });
    const output = context.createBuffer(buffer.numberOfChannels,buffer.length,buffer.sampleRate);
    processed.forEach((channel,index) => output.copyToChannel(channel,index));
    return output;
  } finally { worker.terminate(); }
}
