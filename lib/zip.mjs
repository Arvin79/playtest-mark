// 打 zip：导出一轮记录、打分享包都用它。文件名按 UTF-8 写，中文不乱码。
import { closeSync, openSync, readFileSync, readdirSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

export const walk = (dir, skip = () => false, at = '') => readdirSync(join(dir, at), { withFileTypes: true }).flatMap((e) => { const p = at ? `${at}/${e.name}` : e.name; return skip(p) ? [] : e.isDirectory() ? walk(dir, skip, p) : [p]; });
/** items = [{ name, path | data }]，写到 out。 */
export function zip(out, items) {
  const fd = openSync(out, 'w'), dir = []; let at = 0; const put = (b) => { for (let i = 0; i < b.length; ) i += writeSync(fd, b, i, Math.min(b.length - i, 1 << 28)); at += b.length; };
  try {
    for (const { name, path, data } of items) {
      const raw = data ? Buffer.from(data) : readFileSync(path), small = !/\.(jpg|jpeg|png|webm|mp4|zip|bin)$/i.test(name) && raw.length < 3e8, body = small ? deflateRawSync(raw) : raw, n = Buffer.from(name, 'utf8'), d = path ? statSync(path).mtime : new Date(), h = Buffer.alloc(26);
      h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(small ? 8 : 0, 4); h.writeUInt16LE((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), 6); h.writeUInt16LE(((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(), 8);
      h.writeUInt32LE(crc32(raw), 10); h.writeUInt32LE(body.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(n.length, 22); const from = at; put(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, n])); put(body);
      const tail = Buffer.alloc(14); tail.writeUInt32LE(from, 10); dir.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), h, tail.subarray(0, 0), tail, n]));
    }
    const all = Buffer.concat(dir), from = at, end = Buffer.alloc(22); end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(items.length, 8); end.writeUInt16LE(items.length, 10); end.writeUInt32LE(all.length, 12); end.writeUInt32LE(from, 16); put(all); put(end);
  } finally { closeSync(fd); } return at;
}
