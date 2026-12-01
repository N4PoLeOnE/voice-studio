import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createContext, runInContext } from 'node:vm';

test('il worker locale produce frame MPEG Layer III da un tono sintetico', async () => {
  const dist = new URL('../dist/',import.meta.url);
  const vendor = await readFile(new URL('lame.min.js',dist),'utf8');
  const worker = await readFile(new URL('mp3-worker.js',dist),'utf8');
  let message;
  const context = createContext({
    Blob,
    self:{postMessage(data){ message = data; }},
    importScripts(path) { assert.equal(path,'./lame.min.js'); runInContext(vendor,context); },
  });
  const samples = Float32Array.from({length:13824},(_,i) => .15 * Math.sin(i * 2 * Math.PI*440/44100));
  runInContext(worker,context);
  context.self.onmessage({data:{channels:[samples,samples],sampleRate:44100}});
  assert.equal(message.error,undefined);
  assert.equal(message.blob.type,'audio/mpeg');
  const bytes = Buffer.from(await message.blob.arrayBuffer());
  assert.ok(bytes.length > 3000);
  assert.equal(bytes[0],255);
  assert.equal(bytes[1] & 0xfe,0xfa);
});
