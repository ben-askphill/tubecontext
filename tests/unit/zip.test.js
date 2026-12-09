import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { crc32, zipStore } from '../../extension/src/core/zip.js';

test('crc32 of the check string', () => {
  assert.equal(crc32('123456789'), 0xcbf43926);
  assert.equal(crc32(new Uint8Array(0)), 0);
});

test('zipStore output passes unzip -t and extracts the same bytes', () => {
  const binary = Uint8Array.from({ length: 5000 }, (_, i) => (i * 7) % 256);
  const entries = [
    { name: 'top/transcript.md', data: new TextEncoder().encode('# Héllo\n') },
    { name: 'top/frames/001_00-00-20.jpg', data: binary },
    { name: 'top/ünï.txt', data: new Uint8Array(0) },
  ];
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tubecontext-zip-'));
  try {
    const file = path.join(dir, 'a.zip');
    fs.writeFileSync(file, zipStore(entries, new Date(2026, 11, 9, 10, 30, 44)));
    assert.match(execFileSync('unzip', ['-t', file]).toString(), /No errors detected/);
    execFileSync('unzip', ['-q', file, '-d', path.join(dir, 'out')]);
    assert.deepEqual(new Uint8Array(fs.readFileSync(path.join(dir, 'out/top/frames/001_00-00-20.jpg'))), binary);
    assert.equal(fs.readFileSync(path.join(dir, 'out/top/transcript.md'), 'utf8'), '# Héllo\n');
    const bytes = Buffer.from(fs.readFileSync(file));
    assert.ok(bytes.includes(Buffer.from('top/ünï.txt')));
    assert.equal(bytes.readUInt16LE(6) & 0x0800, 0x0800);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('zipStore refuses more than 65535 entries', () => {
  const entries = Array.from({ length: 65536 }, (_, i) => ({ name: `f${i}`, data: new Uint8Array(0) }));
  assert.throws(() => zipStore(entries, new Date()), /Too many/);
});
