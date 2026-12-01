import { deflateSync } from 'node:zlib';
import { writeFile } from 'node:fs/promises';
import { crc32 } from '../app/zip.js';

const chunk = (name, data) => {
  const size = Buffer.alloc(4), checksum = Buffer.alloc(4);
  const bytes = Buffer.concat([Buffer.from(name),data]);
  size.writeUInt32BE(data.length);
  checksum.writeUInt32BE(crc32(bytes));
  return Buffer.concat([size,bytes,checksum]);
};
for (const size of [192,512]) {
  const width = size * 4 + 1;
  const pixels = Buffer.alloc(width * size);
  const segments = [[37,96,96],[61,73,119],[84,51,141],[108,59,133],[131,74,118],[155,96,96]];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = (x + .5) * 192 / size, py = (y + .5) * 192 / size;
      const a = 1 + x * 4 + y * width;
      if (Math.hypot(Math.max(0,40-px,px-152),Math.max(0,40-py,py-152)) > 40) continue;
      const mark = segments.some(([sx,top,bottom]) => Math.hypot(px-sx,Math.max(0,top-py,py-bottom)) <= 6);
      pixels.set(mark ? [174,154,255,255] : [34,32,57,255],a);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size,0);
  header.writeUInt32BE(size,4);
  header.set([8,6],8);
  const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))]);
  await writeFile(new URL('../app/icon-' + size + '.png',import.meta.url),png);
}
