import { cleanTrack, makeProject } from './model.js';
import { cleanMix } from './mix.js';
const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', { fatal: true });
const header = length => new DataView(new ArrayBuffer(length));
const u16 = (view, offset, value) => view.setUint16(offset, value, true);
const u32 = (view, offset, value) => view.setUint32(offset, value, true);
const read16 = (view, offset) => view.getUint16(offset, true);
const read32 = (view, offset) => view.getUint32(offset, true);
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value;
});
export function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}
export async function makeZip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  let centralSize = 0;
  if (entries.length > 65535) throw Error('Troppe voci nel backup ZIP.');
  for (const [name, blob] of entries) {
    const size = blob.size;
    if (size >= 0xffffffff) throw Error('File troppo grande per ZIP standard.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const filename = utf8.encode(name);
    const checksum = crc32(bytes);
    const l = header(30), c = header(46);
    u32(l,0,0x04034b50); u16(l,4,20); u16(l,6,0x800); u16(l,12,33); u32(l,14,checksum);
    u32(l,18,size); u32(l,22,size); u16(l,26,filename.length);
    u32(c,0,0x02014b50); u16(c,4,20); u16(c,6,20); u16(c,8,0x800); u16(c,14,33);
    u32(c,16,checksum); u32(c,20,size); u32(c,24,size); u16(c,28,filename.length); u32(c,42,offset);
    local.push(l.buffer, filename, blob);
    central.push(c.buffer, filename);
    offset += 30 + filename.length + size;
    centralSize += 46 + filename.length;
  }
  if (offset + centralSize + 22 >= 0xffffffff) throw Error('Backup troppo grande per ZIP standard.');
  const end = header(22);
  u32(end,0,0x06054b50); u16(end,8,entries.length); u16(end,10,entries.length);
  u32(end,12,centralSize); u32(end,16,offset);
  return new Blob([...local, ...central, end.buffer], { type:'application/zip' });
}
export async function readZip(file) {
  const fail = () => { throw Error('Archivio ZIP non compatibile o danneggiato.'); };
  const last = Math.max(0, file.size - 65557);
  const tail = new DataView(await file.slice(last).arrayBuffer());
  let end = tail.byteLength - 22;
  while (end >= 0 && (read32(tail,end) !== 0x06054b50 || end + 22 + read16(tail,end+20) !== tail.byteLength)) end--;
  if (end < 0 || read32(tail,end+4) !== 0 || read16(tail,end+8) !== read16(tail,end+10)) fail();
  const count = read16(tail,end+10), length = read32(tail,end+12), start = read32(tail,end+16);
  if (start + length !== last + end || length > 16 * 1024 * 1024) fail();
  const central = new DataView(await file.slice(start,start+length).arrayBuffer());
  const files = new Map();
  let pointer = 0;
  for (let index = 0; index < count; index++) {
    if (pointer + 46 > length || read32(central,pointer) !== 0x02014b50) fail();
    const flags = read16(central,pointer+8);
    const size = read32(central,pointer+20), nameSize = read16(central,pointer+28), at = read32(central,pointer+42);
    const next = pointer + 46 + nameSize + read16(central,pointer+30) + read16(central,pointer+32);
    if ((flags & ~0x800) || read16(central,pointer+10) || read16(central,pointer+34) ||
        size !== read32(central,pointer+24) || next > length || at + 30 > start) fail();
    const name = decode.decode(new Uint8Array(central.buffer,pointer+46,nameSize));
    if (!/^(project\.json|audio\/[0-9]+\.bin)$/.test(name) || files.has(name)) fail();
    const local = new DataView(await file.slice(at, at+30).arrayBuffer());
    if (read32(local,0) !== 0x04034b50 || read16(local,6) !== flags ||
        read16(local,8) || read32(local,18) !== size || read32(local,22) !== size ||
        read32(local,14) !== read32(central,pointer+16) || read16(local,26) !== nameSize) fail();
    const dataStart = at + 30 + nameSize + read16(local,28);
    if (dataStart + size > start || decode.decode(await file.slice(at+30,at+30+nameSize).arrayBuffer()) !== name) fail();
    const data = file.slice(dataStart,dataStart+size);
    if (crc32(new Uint8Array(await data.arrayBuffer())) !== read32(central,pointer+16)) fail();
    files.set(name,data);
    pointer = next;
  }
  if (pointer !== length) fail();
  return files;
}
export function backup(project) {
  const entries = [];
  const tracks = project.tracks.map(({audio, id, ...track}, index) => {
    const path = 'audio/' + index + '.bin';
    entries.push([path, audio]);
    return {...track, path, mime: audio.type};
  });
  entries.unshift(['project.json', new Blob([JSON.stringify({ version:1, name:project.name, mix:project.mix, tracks })])]);
  return makeZip(entries);
}
export async function restore(file) {
  const entries = await readZip(file);
  const manifest = entries.get('project.json');
  if (!manifest || manifest.size > 4 * 1024 * 1024) throw Error('Manifest del backup non valido.');
  const raw = JSON.parse(await manifest.text());
  if (raw?.version !== 1 || typeof raw.name !== 'string' || !Array.isArray(raw.tracks) ||
      raw.tracks.length !== entries.size - 1) throw Error('Backup Voice Studio non valido.');
  const project = makeProject(raw.name.slice(0,100) || 'Progetto importato');
  if (raw.mix) project.mix = cleanMix(raw.mix);
  project.tracks = raw.tracks.map((track,index) => {
    const path = 'audio/' + index + '.bin';
    const audio = entries.get(path);
    if (track?.path !== path || !audio?.size) throw Error('Manca una traccia del backup.');
    return cleanTrack(track,audio.slice(0,audio.size,typeof track.mime === 'string' ? track.mime : ''));
  });
  return project;
}
