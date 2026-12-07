import test from 'node:test';
import assert from 'node:assert/strict';
import {
  barCount, barStart, cleanRhythm, defaultTempo, listen, nearestBar, placeChange, positionAt, rhythmAt, starters, tempoFromTaps, tiles,
} from '../app/musicogram.js';
import { mp4Type } from '../app/music-export.js';

test('la quartina segue quattro battiti e l’ultimo blocco termina con la canzone', () => {
  const timing = {duration:10.2,bpm:defaultTempo,start:0};
  assert.equal(barStart(1,timing),5);
  assert.equal(barCount(timing),3);
  assert.deepEqual(positionAt(1.25,timing),{bar:0,beat:1,part:0});
  assert.equal(positionAt(4.99,timing).beat,3);
  assert.equal(positionAt(5,timing).bar,1);
  assert.equal(positionAt(10.2,timing).bar,2);
  assert.equal(positionAt(10,{...timing,duration:10}).bar,1);
  assert.equal(positionAt(0,{...timing,start:1}).bar,-1);
  assert.equal(positionAt(1.5,{...timing,start:1,bpm:120}).beat,1);
  assert.equal(nearestBar(4.8,timing),1);
});

test('la strofa si ripete fino al ritornello e una quartina può fare eccezione', () => {
  const [verse,chorus] = starters;
  const changes = placeChange(placeChange([],2,verse.id),10,chorus.id);
  const own = cleanRhythm({id:'custom',name:' Finale ',instruments:['triangle','cymbals','fake'],beats:[0,1,2,7]});
  const exceptions = new Map([[8,own]]);
  assert.equal(changes.length,2);
  assert.equal(rhythmAt(1,starters,changes,exceptions),listen);
  assert.equal(rhythmAt(7,starters,changes,exceptions),verse);
  assert.deepEqual(rhythmAt(8,starters,changes,exceptions).beats,[0,1,2,0]);
  assert.deepEqual(own.instruments,['cymbals','triangle']);
  assert.equal(own.name,'Finale');
  assert.equal(rhythmAt(9,starters,changes,exceptions),verse);
  assert.equal(rhythmAt(10,starters,changes,exceptions),chorus);
  assert.equal(placeChange(changes,10,listen.id).length,2);
  assert.equal(Object.keys(tiles).length,6);
});

test('quattro tocchi stimano il tempo anche quando un tocco è fuori tempo', () => {
  assert.equal(tempoFromTaps([.2,.7,1.35,1.85]),120);
  assert.equal(tempoFromTaps([0,1,2]),null);
  assert.equal(tempoFromTaps([0,.04,.08,.12]),null);
});

test('il formato preferito è MP4 con H.264 e AAC e resta assente nei browser incompatibili', () => {
  assert.match(mp4Type({isTypeSupported:() => true}),/^video\/mp4;codecs=avc1.*mp4a/);
  assert.equal(mp4Type({isTypeSupported:type => type === 'video/mp4'}),'video/mp4');
  assert.equal(mp4Type({isTypeSupported:() => false}),undefined);
});
