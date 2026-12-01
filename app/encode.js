import { wav } from './wav.js';

self.onmessage = ({ data: { channels, sampleRate } }) => {
  try {
    self.postMessage({blob:wav(channels,sampleRate)});
  } catch {
    self.postMessage({error:'Codifica WAV non riuscita.'});
  }
};
