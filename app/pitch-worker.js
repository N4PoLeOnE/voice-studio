import { correctPitch, transpose } from './pitch-dsp.js';

self.onmessage = ({ data: { channels, sampleRate, options } }) => {
  try {
    const result = options.transpose
      ? transpose(channels,sampleRate,options.transpose)
      : correctPitch(channels,sampleRate,options);
    self.postMessage(result,result.map(channel => channel.buffer));
  } catch {
    self.postMessage(null);
  }
};
