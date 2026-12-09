// @ts-check

const MAX_ENTRIES = 0xffff;
const MAX_BYTES = 0xffffffff;

const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** @param {Uint8Array | string} input */
export function crc32(input) {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Store-only zip with UTF-8 names.
 * @param {{name: string, data: Uint8Array}[]} entries
 * @param {Date} date
 * @returns {Uint8Array<ArrayBuffer>}
 */
export function zipStore(entries, date) {
  if (entries.length > MAX_ENTRIES) throw new Error('Too many files for a zip');
  const enc = new TextEncoder();
  const dosTime = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const dosDate = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();

  const files = entries.map((e) => ({ name: enc.encode(e.name), data: e.data, crc: crc32(e.data) }));
  const total = files.reduce((sum, f) => sum + 30 + f.name.length + f.data.length + 46 + f.name.length, 22);
  if (total > MAX_BYTES) throw new Error('Zip would exceed 4 GiB');

  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let pos = 0;
  const u16 = (/** @type {number} */ v) => { view.setUint16(pos, v, true); pos += 2; };
  const u32 = (/** @type {number} */ v) => { view.setUint32(pos, v, true); pos += 4; };
  const put = (/** @type {Uint8Array} */ b) => { out.set(b, pos); pos += b.length; };

  const offsets = files.map((f) => {
    const offset = pos;
    u32(0x04034b50); u16(20); u16(0x0800); u16(0); u16(dosTime); u16(dosDate);
    u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0);
    put(f.name);
    put(f.data);
    return offset;
  });

  const cdStart = pos;
  files.forEach((f, i) => {
    u32(0x02014b50); u16(20); u16(20); u16(0x0800); u16(0); u16(dosTime); u16(dosDate);
    u32(f.crc); u32(f.data.length); u32(f.data.length); u16(f.name.length);
    u16(0); u16(0); u16(0); u16(0); u32(0); u32(offsets[i]);
    put(f.name);
  });
  const cdSize = pos - cdStart;

  u32(0x06054b50); u16(0); u16(0); u16(files.length); u16(files.length);
  u32(cdSize); u32(cdStart); u16(0);
  return out;
}
