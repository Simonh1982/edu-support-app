// WP-117a: a small, safe reader for ZIP files (PowerPoint .pptx files are ZIPs of XML), using Node's
// own zlib, so no new dependency is needed. Reads the central directory, then only the entries asked
// for. Guards: entry count, each entry's size and the total, stored or deflated entries only.
import { inflateRawSync } from 'node:zlib';

export const ZIP_LIMITS = Object.freeze({ entries: 5000, entryBytes: 5 * 1024 * 1024, totalBytes: 40 * 1024 * 1024 });

function findEnd(buf) {
  // the end-of-central-directory record is in the last 64 KB + 22 bytes
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  return -1;
}

/**
 * The entries' names and where to find them, or null if it isn't a ZIP this reader can handle.
 * Returns { names: [string], read(name) → Buffer | null }. read throws on a bad or over-large entry.
 */
export function openZip(bytes) {
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes ?? []);
  if (buf.length < 22) return null;
  const end = findEnd(buf);
  if (end < 0) return null;
  const count = buf.readUInt16LE(end + 10);
  const dirOffset = buf.readUInt32LE(end + 16);
  if (count > ZIP_LIMITS.entries || dirOffset >= buf.length) return null;
  const entries = new Map();
  let at = dirOffset;
  for (let i = 0; i < count; i += 1) {
    if (at + 46 > buf.length || buf.readUInt32LE(at) !== 0x02014b50) return null;
    const method = buf.readUInt16LE(at + 10);
    const compressed = buf.readUInt32LE(at + 20);
    const size = buf.readUInt32LE(at + 24);
    const nameLen = buf.readUInt16LE(at + 28);
    const extraLen = buf.readUInt16LE(at + 30);
    const commentLen = buf.readUInt16LE(at + 32);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    entries.set(name, { method, compressed, size, local });
    at += 46 + nameLen + extraLen + commentLen;
  }
  let total = 0;
  return {
    names: [...entries.keys()],
    read(name) {
      const e = entries.get(name);
      if (!e) return null;
      if (e.size > ZIP_LIMITS.entryBytes) throw new Error('zip entry too large');
      total += e.size;
      if (total > ZIP_LIMITS.totalBytes) throw new Error('zip too large when unpacked');
      if (e.local + 30 > buf.length || buf.readUInt32LE(e.local) !== 0x04034b50) throw new Error('bad zip entry');
      const start = e.local + 30 + buf.readUInt16LE(e.local + 26) + buf.readUInt16LE(e.local + 28);
      const data = buf.subarray(start, start + e.compressed);
      if (e.method === 0) return Buffer.from(data);
      if (e.method === 8) return inflateRawSync(data, { maxOutputLength: ZIP_LIMITS.entryBytes });
      throw new Error('unsupported zip compression');
    },
  };
}
