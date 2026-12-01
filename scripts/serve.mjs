import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.json':'application/json',
  '.webmanifest':'application/manifest+json', '.svg':'image/svg+xml', '.png':'image/png', '.wasm':'application/wasm' };
const port = Number(process.env.VOICE_STUDIO_PORT || 4173);
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/voice-studio') {
      res.writeHead(308, { Location: '/voice-studio/' }).end();
      return;
    }
    const route = decodeURIComponent(url.pathname.replace(/^\/voice-studio(?=\/)/, '/'));
    const file = path.resolve(root, '.' + (route === '/' ? '/index.html' : route));
    if (!file.startsWith(path.resolve(root) + path.sep)) {
      res.writeHead(404).end();
      return;
    }
    const content = await readFile(file);
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache', 'X-Content-Type-Options':'nosniff' }).end(content);
  } catch {
    res.writeHead(404).end('Risorsa non trovata');
  }
});
server.listen(port, 'localhost', () => console.log('http://localhost:' + port + '/voice-studio/'));

