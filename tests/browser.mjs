import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const binary = process.env.VOICE_STUDIO_CHROME || process.argv[2];
const manual = binary === '--manual';
const managed = binary === '--playwright';
if (!binary) throw Error('Specifica il percorso del browser, --manual oppure --playwright.');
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
const url = 'http://127.0.0.1:'+server.address().port+'/test';
const audioArgs = ['--autoplay-policy=no-user-gesture-required','--use-fake-ui-for-media-stream',
  '--use-fake-device-for-media-stream'];
let browser, child, profile;
let diagnostics = '';
const log = message => { diagnostics = (diagnostics + message + '\n').slice(-4000); };
let timer;
try {
  if (manual) console.log('Apri '+url+' e premi Avvia collaudo');
  else if (managed) {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ args:audioArgs });
    const page = await browser.newPage();
    page.on('pageerror',error => log(error.stack));
    page.on('console',message => {
      if (message.type() === 'error') log(message.text());
    });
    await page.goto(url,{waitUntil:'domcontentloaded'});
  } else {
    profile = await mkdtemp(path.join(tmpdir(),'voice-studio-browser-'));
    child = spawn(binary,['--headless=new','--disable-gpu','--no-first-run','--disable-background-networking',
      ...audioArgs,'--user-data-dir='+profile,url],{stdio:['ignore','ignore','pipe']});
    child.stderr.on('data',data => log(data.toString()));
  }
  const outcome = await Promise.race([
    result,
    new Promise((_,reject) => {
      timer = setTimeout(() => reject(Error('Timeout del browser.\n'+diagnostics)),manual ? 180000 : 45000);
      child?.on('error',reject);
      child?.on('exit',code => reject(Error('Browser terminato: '+code+'\n'+diagnostics)));
    }),
  ]);
  console.log(outcome.steps.join('\n'));
  assert.ok(outcome.ok,outcome.error);
} finally {
  clearTimeout(timer);
  child?.kill();
  await browser?.close().catch(() => {});
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
  if (profile) await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200}).catch(() => {});
}
