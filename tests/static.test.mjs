import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
const dist = new URL('../dist/',import.meta.url);
const source = name => readFile(new URL(name,dist),'utf8');

test('dist: risorse relative, manifest e build esclusivamente statica',async () => {
  const html = await source('index.html');
  for (const [,asset] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    if (asset.startsWith('#')) {
      assert.ok(html.includes('id="' + asset.slice(1) + '"'));
      continue;
    }
    assert.ok(asset.startsWith('./'),asset);
    if (asset !== './') await readFile(new URL(asset,dist));
  }
  const manifest = JSON.parse(await source('manifest.webmanifest'));
  assert.equal(manifest.scope,'./');
  assert.equal(manifest.start_url,'./');
  for (const {src,sizes} of manifest.icons) {
    const bytes = await readFile(new URL(src,dist));
    assert.equal(bytes.readUInt32BE(16),Number(sizes.split('x')[0]));
  }
  assert.ok(html.includes("connect-src 'self'"));
  assert.ok(!/<iframe\b/i.test(html));
  const music = await source('musicogramma.html');
  assert.ok(music.includes('id="music-canvas"'));
  assert.ok(music.includes('id="export-music"'));
  assert.ok(music.includes('media-src blob:'));
  const musicScript = await readFile(new URL('../app/musicogramma.js',import.meta.url),'utf8');
  const musicIds = new Set([...music.matchAll(/\bid="([^"]+)"/g)].map(([,id]) => id));
  for (const [,id] of musicScript.matchAll(/\$\('([^']+)'\)/g)) {
    assert.ok(musicIds.has(id),'Controllo Musicogramma mancante: '+id);
  }
  const names = await readdir(dist);
  assert.ok(names.includes('.nojekyll'));
  assert.ok(!names.some(name => /\.(php|py|mp3|wav|env)$/i.test(name)));
});
test('i controlli del Mixer hanno i riferimenti attesi nella pagina distribuita',async () => {
  const html = await source('index.html');
  const mixer = await readFile(new URL('../app/mix-ui.js',import.meta.url),'utf8');
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(([,id]) => id));
  for (const [,id] of mixer.matchAll(/\$\('([^']+)'\)/g)) {
    assert.ok(ids.has(id),'Controllo Mixer mancante: '+id);
  }
});

test('Service Worker: usa lo scope della sottocartella, ignora traffico esterno e aggiorna su richiesta', async () => {
  const table = new Map(), written = new Map(), erased = [];
  const scope = 'https://example.github.io/voice-studio/';
  let skip = 0, claims = 0;
  runInNewContext(await source('sw.js'),{
    URL,Request,fetch:() => Promise.reject(Error('offline')),
    self:{registration:{scope},clients:{claim(){ claims++; }},skipWaiting(){ skip++; },
      addEventListener(name,fn){ table.set(name,fn); }},
    caches:{
      open:async key => ({
        async addAll(items){ written.set(key,items.map(item => item.url)); },
        async match(url){ return written.get(key)?.includes(url) ? {url} : undefined; },
      }),
      keys:async () => ['other-site','voice-studio:'+scope+':stale',...written.keys()],
      delete:async key => erased.push(key),
    },
  });
  const call = (name,props={}) => {
    let output;
    table.get(name)({...props,waitUntil:p => { output = p; },respondWith:p => { output = p; }});
    return output;
  };
  await call('install');
  const [files] = written.values();
  assert.ok(files.every(url => url.startsWith(scope)));
  assert.ok(files.includes(scope+'capture.js'));
  assert.ok(files.includes(scope+'musicogramma.html'));
  assert.ok(files.includes(scope+'encode.js'));
  assert.ok(files.includes(scope+'pitch-worker.js'));
  assert.ok(files.includes(scope+'pitch-dsp.js'));
  assert.ok(files.includes(scope+'wav.js'));
  if (JSON.parse(await source('capabilities.json')).mp3) assert.ok(files.includes(scope+'lame.min.js'));
  assert.deepEqual(await call('fetch',{request:{method:'GET',mode:'navigate',url:scope}}),{url:scope+'index.html'});
  assert.equal(call('fetch',{request:{method:'GET',url:'https://www.youtube.com/iframe_api'}}),undefined);
  assert.equal(call('fetch',{request:{method:'POST',url:scope+'index.html'}}),undefined);
  await call('message',{data:'ACTIVATE_UPDATE'});
  await call('activate');
  assert.equal(skip,1);
  assert.equal(claims,1);
  assert.deepEqual(erased,['voice-studio:'+scope+':stale']);
});
