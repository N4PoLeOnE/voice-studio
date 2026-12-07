import test from 'node:test';
import assert from 'node:assert/strict';
import { editSlot, slotAt, slotCount } from '../app/musicogram.js';
import { mp4Type } from '../app/music-export.js';

test('il musicogramma divide la canzone in blocchi da cinque secondi', () => {
  assert.equal(slotCount(0),0);
  assert.equal(slotCount(Infinity),0);
  assert.equal(slotCount(10),2);
  assert.equal(slotCount(10.2),3);
  assert.equal(slotAt(4.99,10.2),0);
  assert.equal(slotAt(5,10.2),1);
  assert.equal(slotAt(10.2,10.2),2);
  assert.equal(slotAt(10,10),1);
});

test('uno slot combina gli strumenti, mentre Pausa prende il posto delle altre tessere', () => {
  const song = [[],[]];
  editSlot(song,0,'clap');
  editSlot(song,0,'maracas');
  editSlot(song,1,'triangle');
  editSlot(song,0,'clap');
  assert.deepEqual(song,[['maracas'],['triangle']]);
  editSlot(song,1,'rest');
  assert.deepEqual(song,[['maracas'],['rest']]);
  editSlot(song,1,'drum');
  editSlot(song,1,'unknown');
  assert.deepEqual(song,[['maracas'],['drum']]);
});

test('il formato preferito è MP4 con H.264 e AAC e resta assente nei browser incompatibili', () => {
  assert.match(mp4Type({isTypeSupported:() => true}),/^video\/mp4;codecs=avc1.*mp4a/);
  assert.equal(mp4Type({isTypeSupported:type => type === 'video/mp4'}),'video/mp4');
  assert.equal(mp4Type({isTypeSupported:() => false}),undefined);
});
