import test from 'node:test';
import assert from 'node:assert/strict';
import { audible, clip, makeProject, makeTrack, clock } from '../app/model.js';
import { backup, restore, readZip, crc32 } from '../app/zip.js';
import { wav, pcm } from '../app/wav.js';
import { videoId } from '../app/karaoke-id.js';
import { duration } from '../app/audio.js';

test('clip: offset, taglio, ricerca e valori negativi', () => {
  assert.deepEqual(clip({ trimStart:2, trimEnd:8, offset:5 },10),{ at:5, input:2, length:6, end:11 });
  assert.deepEqual(clip({ trimStart:2, trimEnd:8, offset:-1 },10,1),{ at:1, input:4, length:4, end:5 });
  assert.equal(clip({trimStart:15,trimEnd:null,offset:8},10).length,0);
  assert.equal(clock(91.23),'01:31.2');
});
test('solo voce, mute e solo filtrano il mix', () => {
  const a = { kind:'base',solo:true }, b = {kind:'voice'}, c = {kind:'voice',mute:true,solo:true};
  assert.deepEqual(audible([a,b,c]),[a]);
  assert.deepEqual(audible([a,b,c],true),[b]);
});
test('la durata include la coda degli effetti e l’offset', () => {
  const track = { id:'a',offset:3,echo:0.5,trimStart:1,trimEnd:4 };
  assert.equal(duration([track],new Map([['a',{duration:6}]])),8);
});
test('WAV stereo PCM: intestazione e campioni interlacciati', async () => {
  assert.equal(pcm(-4),-32768);
  assert.equal(pcm(4),32767);
  const result = await wav([Float32Array.of(0,1),Float32Array.of(-1,.5)],44100).arrayBuffer();
  const view = new DataView(result);
  assert.equal(Buffer.from(result).subarray(0,4).toString(),'RIFF');
  assert.equal(view.getUint16(22,true),2);
  assert.equal(view.getUint32(24,true),44100);
  assert.equal(view.getUint32(40,true),8);
  assert.deepEqual([44,46,48,50].map(i => view.getInt16(i,true)),[0,-32768,32767,16384]);
});
test('ZIP: ripristina audio e mixer con nuovi identificatori', async () => {
  const project = makeProject('Prova sintetica');
  const track = makeTrack('Tono','voice',wav([Float32Array.of(.1)],44100),.15);
  track.gain = 1.4;
  Object.assign(track,{tuneAmount:65,tuneRoot:9,tuneScale:'minor'});
  project.mix = { enabled:true,style:'focus',balance:25 };
  project.tracks.push(track);
  const zip = await backup(project);
  const parsed = await restore(zip);
  assert.equal(parsed.name,project.name);
  assert.notEqual(parsed.id,project.id);
  assert.notEqual(parsed.tracks[0].id,track.id);
  assert.equal(parsed.tracks[0].offset,.15);
  assert.equal(parsed.tracks[0].gain,1.4);
  assert.deepEqual([parsed.tracks[0].tuneAmount,parsed.tracks[0].tuneRoot,parsed.tracks[0].tuneScale],[65,9,'minor']);
  assert.equal(parsed.mix.enabled,true);
  assert.equal(parsed.mix.style,'focus');
  assert.equal(parsed.mix.balance,25);
  assert.deepEqual(await parsed.tracks[0].audio.arrayBuffer(),await track.audio.arrayBuffer());
});
test('ZIP: rifiuta input troncato e checksum errato', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
  const zip = await backup(makeProject());
  await assert.rejects(readZip(zip.slice(0,zip.size-1)));
  const bytes = new Uint8Array(await zip.arrayBuffer());
  bytes[50] ^= 0xff;
  await assert.rejects(readZip(new Blob([bytes])));
});
test('YouTube: link supportati e host ambigui', () => {
  const id = 'M7lc1UVf-VE';
  for (const link of [id,'youtu.be/'+id,'https://www.youtube.com/watch?v='+id,'https://m.youtube.com/shorts/'+id]) {
    assert.equal(videoId(link),id);
  }
  for (const link of ['javascript:alert(1)','https://youtube.com.example.org/watch?v='+id,'https://a@youtube.com/watch?v='+id,'https://youtube.com/watch?v=short']) {
    assert.equal(videoId(link),null);
  }
});
