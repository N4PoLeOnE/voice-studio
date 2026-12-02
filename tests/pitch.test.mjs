import test from 'node:test';
import assert from 'node:assert/strict';
import { correctPitch, targetNote, transpose } from '../app/pitch-dsp.js';
import { pitchSettings } from '../app/model.js';

const rate = 44100;
const tone = frequency => Float32Array.from({length:rate},(_,i) => .3 * Math.sin(i * 2 * Math.PI * frequency / rate));
function measuredFrequency(signal, from = .2, to = .8) {
  let periods = 0;
  for (let i = Math.floor(from * rate) + 1; i < Math.floor(to * rate); i++) {
    if (signal[i-1] < 0 && signal[i] >= 0) periods++;
  }
  return periods / (to - from);
}

test('la trasposizione conserva la durata e il rapporto fra i canali stereo', () => {
  const audio = tone(440);
  const inverse = audio.map(sample => -sample);
  const lower = transpose([audio,inverse],rate,-12);
  assert.equal(lower[0].length,rate);
  assert.equal(lower[1].length,rate);
  assert.ok(Math.abs(measuredFrequency(lower[0])-220) <= 2);
  assert.ok(lower[0].every((sample,index) => Math.abs(sample+lower[1][index]) < 1e-6));
  const higher = transpose([audio],rate,12);
  assert.equal(higher[0].length,rate);
  assert.ok(Math.abs(measuredFrequency(higher[0])-880) <= 2);
});

test('la correzione avvicina la nota al bersaglio in base all’intensità e preserva il silenzio', () => {
  const detuned = tone(430);
  detuned.fill(0,0,Math.floor(rate * .12));
  const full = correctPitch([detuned],rate,{tuneAmount:100,tuneScale:'chromatic',tuneRoot:0})[0];
  const half = correctPitch([detuned],rate,{tuneAmount:50,tuneScale:'chromatic',tuneRoot:0})[0];
  assert.equal(full.length,detuned.length);
  assert.ok(Math.abs(measuredFrequency(full)-440) <= 2);
  assert.ok(Math.abs(measuredFrequency(half)-435) <= 2);
  assert.ok(full.subarray(0,Math.floor(rate * .09)).every(sample => sample === 0));
  assert.equal(correctPitch([detuned],rate,{tuneAmount:0})[0],detuned);
});

test('i vecchi progetti mantengono gli effetti disattivati e la scala limita le note', () => {
  assert.deepEqual(pitchSettings({}),{transpose:0,tuneAmount:0,tuneRoot:0,tuneScale:'chromatic'});
  assert.deepEqual(pitchSettings({transpose:-30,tuneAmount:105,tuneRoot:99,tuneScale:'arbitrary'}),
    {transpose:-12,tuneAmount:100,tuneRoot:11,tuneScale:'chromatic'});
  assert.equal(targetNote(63.3,0,'chromatic'),63);
  assert.equal(targetNote(63.3,0,'major'),64);
  assert.equal(targetNote(63.3,0,'minor'),63);
});
