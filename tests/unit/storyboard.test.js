import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseStoryboardSpec, pickLevel, sheetCount, sheetUrl, thumbRect } from '../../extension/src/core/storyboard.js';

const spec = fs.readFileSync(new URL('../fixtures/storyboard-spec.txt', import.meta.url), 'utf8').trim();
const levels = parseStoryboardSpec(spec);

test('parses every level of the fixture spec', () => {
  assert.equal(levels.length, 4);
  assert.deepEqual(levels[3], {
    level: 3, width: 320, height: 180, count: 360, cols: 3, rows: 3, intervalMs: 10000,
    name: 'M$M', sigh: 'rs$AOn4CLA2-bDSJmJNy-zRxBsScHwLL1fiQQ', base: levels[0].base,
  });
  assert.match(levels[0].base, /^https:\/\/i\.ytimg\.com\/sb\/zjkBMFhNj_g\/storyboard3_L\$L\/\$N\.jpg/);
});

test('rejects malformed specs', () => {
  assert.throws(() => parseStoryboardSpec(''));
  assert.throws(() => parseStoryboardSpec('https://x/$L/$N'));
  assert.throws(() => parseStoryboardSpec('https://x|1#2#3'));
  assert.throws(() => parseStoryboardSpec('https://x|a#2#3#4#5#6#n#s'));
});

test('pickLevel takes the largest level that has an interval', () => {
  assert.equal(pickLevel(levels)?.level, 3);
  assert.equal(pickLevel([levels[0]]), null);
});

test('sheetCount rounds up', () => {
  assert.equal(sheetCount(levels[3]), 40);
  assert.equal(sheetCount({ ...levels[3], count: 361 }), 41);
});

test('sheetUrl fills level, sheet name and signature', () => {
  const url = sheetUrl(levels[3], 7);
  assert.match(url, /storyboard3_L3\/M7\.jpg\?sqp=/);
  assert.ok(url.endsWith('&sigh=rs$AOn4CLA2-bDSJmJNy-zRxBsScHwLL1fiQQ'));
});

test('thumbRect places samples row by row inside a sheet', () => {
  const l = levels[3];
  assert.deepEqual(thumbRect(l, 0), { sheet: 0, x: 0, y: 0, w: 320, h: 180 });
  assert.deepEqual(thumbRect(l, 4), { sheet: 0, x: 320, y: 180, w: 320, h: 180 });
  assert.deepEqual(thumbRect(l, 9), { sheet: 1, x: 0, y: 0, w: 320, h: 180 });
  assert.deepEqual(thumbRect(l, 359), { sheet: 39, x: 640, y: 360, w: 320, h: 180 });
});
