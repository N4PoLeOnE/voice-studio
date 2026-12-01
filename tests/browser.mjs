import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const binary = process.env.VOICE_STUDIO_CHROME || process.argv[2];
const manual = binary === '--manual';
if (!binary) throw Error('Specifica il percorso di Chromium o Chrome, oppure --manual.');
const profile = await mkdtemp(path.join(tmpdir(),'voice-studio-browser-'));
const harness = await readFile(new URL('./browser.html',import.meta.url));
const types = {js:'text/javascript',html:'text/html',css:'text/css',json:'application/json',png:'image/png',
  svg:'image/svg+xml',webmanifest:'application/manifest+json'};
let offline = false;
let complete;
const result = new Promise(resolve => { complete = resolve; });
const server = createServer(async (req,res) => {
  const route = new URL(req.url,'http://localhost').pathname;
  if (route === '/test') return res.writeHead(200,{'Content-Type':'text/html'}).end(harness);
  if (route === '/offline') { offline = true; return res.end('ok'); }
  if (route === '/result' && req.method === 'POST') {
    let body = '';
    for await (const chunk of req) body += chunk;
    res.end('ok');
    complete(JSON.parse(body));
    return;
  }
  if (offline) return res.writeHead(503).end('offline');
  if (!/^\/voice-studio\/(?:[\w/.-]+)?$/.test(route) || route.includes('..')) return res.writeHead(404).end();
  const file = route.slice('/voice-studio/'.length) || 'index.html';
  try {
    const body = await readFile(new URL('../dist/'+file,import.meta.url));
    res.writeHead(200,{'Content-Type':types[file.split('.').at(-1)] || 'application/octet-stream',
      'Cache-Control':'no-store'}).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(resolve => server.listen(manual ? 4174 : 0,'127.0.0.1',resolve));
if (manual) console.log('Apri http://127.0.0.1:4174/test e premi Avvia collaudo');
const child = manual ? undefined : spawn(binary,['--headless=new','--disable-crashpad-for-testing','--disable-gpu','--no-first-run','--disable-background-networking',
  '--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',
  '--user-data-dir='+profile,'http://127.0.0.1:'+server.address().port+'/test'],{stdio:['ignore','ignore','pipe']});
let stderr = '';
child?.stderr.on('data',data => { stderr = (stderr + data.toString()).slice(-4000); });
let timer;
try {
  const outcome = await Promise.race([
    result,
    new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('Timeout del browser.\n'+stderr)),manual ? 180000 : 45000);
      child?.on('error',reject);
      child?.on('exit',code => reject(Error('Browser terminato: '+code+'\n'+stderr)));
    }),
  ]);
  console.log(outcome.steps.join('\n'));
  assert.ok(outcome.ok,outcome.error);
} finally {
  clearTimeout(timer);
  child?.kill();
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(() => {});
}
