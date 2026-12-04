import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanMix, mixPlan, shapeMix } from '../app/mix.js';
import { clip, makeTrack } from '../app/model.js';
import { duration } from '../app/audio.js';

const sampleRate = 16000;
function tone(level, start = 0, end = 2) {
  const values = Float32Array.from({length:sampleRate * 2},(_,i) => {
    const time = i / sampleRate;
    return time >= start && time < end ? level * Math.sin(2 * Math.PI * 330 * time) : 0;
  });
  return {length:values.length,duration:2,sampleRate,numberOfChannels:1,getChannelData:() => values};
}
function session() {
  const voice = makeTrack('Voce','voice'), base = makeTrack('Base','base');
  const buffers = new Map([[voice.id,tone(.05,.4,1.1)],[base.id,tone(.5)]]);
  return {voice,base,buffers};
}

test('il bilanciamento abbassa una base forte e compensa una voce debole', () => {
  const {voice,base,buffers} = session();
  const balanced = mixPlan([voice,base],buffers,cleanMix({enabled:true}));
  const lifted = mixPlan([voice,base],buffers,cleanMix({enabled:true,balance:60}));
  assert.equal(balanced.both,true);
  assert.ok(balanced.entries.get(voice.id).gain > 1);
  assert.ok(balanced.entries.get(base.id).gain < 1);
  assert.ok(lifted.entries.get(voice.id).gain > balanced.entries.get(voice.id).gain);
  assert.ok(lifted.entries.get(base.id).gain < balanced.entries.get(base.id).gain);
  assert.equal(voice.gain,1);
  assert.equal(base.gain,1);
});

test('la base scende nei passaggi cantati e torna gradualmente al livello iniziale', () => {
  const {voice,base,buffers} = session();
  voice.offset = .25;
  const config = cleanMix({enabled:true,duck:6,clarity:0});
  const plan = mixPlan([voice,base],buffers,config);
  const window = clip(base,2);
  const automations = [];
  const context = { createGain:() => ({gain:{value:1}}) };
  shapeMix(context,()=>{},base,window,automations,plan,config);
  const [{values}] = automations;
  const at = seconds => values[Math.round(seconds / 2 * (values.length - 1))];
  assert.equal(at(.15),1);
  assert.ok(at(.85) < .6);
  assert.ok(at(1.45) > .6 && at(1.45) < 1);
  assert.ok(at(1.95) > .95);
  const solo = [];
  shapeMix(context,()=>{},base,window,solo,mixPlan([base],buffers,config),config);
  assert.deepEqual(solo,[]);
});

test('preset e backup incompleti usano valori sicuri e il riverbero estende la coda', () => {
  const {voice,base,buffers} = session();
  const allowed = cleanMix({enabled:true,style:'room',master:100,balance:-900,duck:NaN,unexpected:'x'});
  assert.equal(allowed.master,3);
  assert.equal(allowed.balance,-100);
  assert.equal(allowed.duck,3);
  assert.equal('unexpected' in allowed,false);
  assert.equal(cleanMix({style:'__proto__'}).style,'natural');
  assert.equal(cleanMix().enabled,false);
  assert.equal(duration([voice,base],buffers),2);
  assert.equal(duration([voice,base],buffers,allowed),3.4);
});
