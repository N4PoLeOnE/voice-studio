import { cp, mkdir, readdir, readFile, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const dist = new URL('dist/', root);
const resolve = (path) => fileURLToPath(new URL(path, root));
const vite = process.argv.includes('--vite');
if (vite) {
  const result = spawnSync(process.execPath, [resolve('node_modules/vite/bin/vite.js'), 'build'], {
    cwd: fileURLToPath(root), stdio: 'inherit',
  });
  if (result.status !== 0) process.exit(1);
} else {
  await rm(dist, { recursive: true, force: true });
  await mkdir(dist, { recursive: true });
  await cp(new URL('app/', root), dist, { recursive: true });
}
for (const name of ['capture.js', 'encode.js', 'mp3-worker.js', 'wav.js', 'pitch-worker.js', 'pitch-dsp.js',
  'karaoke.html', 'karaoke.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png']) {
  await cp(new URL('app/' + name, root), new URL(name, dist));
}
let hasMp3 = false;
try {
  await cp(new URL('node_modules/lamejs/lame.min.js', root), new URL('lame.min.js', dist));
  await mkdir(new URL('encoder-source/', dist), { recursive: true });
  for (const name of ['src', 'LICENSE', 'package.json', 'README.md', 'lame.all.js', 'makeall.sh', 'minify.sh']) {
    await cp(new URL('node_modules/lamejs/' + name, root), new URL('encoder-source/' + name, dist), { recursive: true });
  }
  hasMp3 = true;
} catch (error) {
  if (error.code !== 'ENOENT' || process.argv.includes('--require-mp3')) throw error;
  await rm(new URL('lame.min.js', dist), { force: true });
  await rm(new URL('encoder-source/', dist), { recursive: true, force: true });
}
await writeFile(new URL('capabilities.json', dist), JSON.stringify({ mp3: hasMp3 }));
await writeFile(new URL('.nojekyll', dist), '');
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => (entry.parentPath.slice(fileURLToPath(dist).length).replaceAll('\\', '/') + '/' + entry.name).replace(/^\//, ''))
  .filter(name => !name.startsWith('.') && !name.startsWith('encoder-source/') && name !== 'sw.js').sort();
const hash = createHash('sha256');
const template = await readFile(new URL('scripts/sw.template.js', root), 'utf8');
hash.update(template);
for (const file of files) {
  hash.update(file);
  hash.update(await readFile(new URL(file, dist)));
}
await writeFile(new URL('sw.js', dist), template
  .replace('__VERSION__', hash.digest('hex').slice(0, 20))
  .replace('__FILES__', JSON.stringify(files)));
console.log('Build statica pronta. Encoder MP3 locale: ' + (hasMp3 ? 'incluso' : 'assente (esportazione WAV)'));

