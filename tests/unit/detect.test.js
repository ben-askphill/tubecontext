import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { diffFraction } from '../../extension/src/core/signature.js';
import { DETECTOR_PARAMS, appearTime, selectKeyframes } from '../../extension/src/core/detect.js';

const dir = new URL('../fixtures/detect/', import.meta.url);

function loadFixture(file) {
  const meta = JSON.parse(fs.readFileSync(new URL(file, dir), 'utf8'));
  const raw = zlib.gunzipSync(fs.readFileSync(new URL(file.replace('.json', '.sig.gz'), dir)));
  const size = meta.gridW * meta.gridH;
  const sigs = Array.from({ length: meta.count }, (_, i) => new Uint8Array(raw.subarray(i * size, (i + 1) * size)));
  return { meta, sigs };
}

for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json'))) {
  const { meta, sigs } = loadFixture(file);
  test(`golden ${meta.videoId}`, () => {
    const got = selectKeyframes(sigs, meta.intervalS);
    assert.deepEqual(got.keyframes, meta.expected);
    assert.equal(+got.liveFraction.toFixed(4), meta.liveFraction);
    assert.equal(got.masked, meta.masked);
  });
}

const CELLS = 2304;
const flat = (v) => new Uint8Array(CELLS).fill(v);
/** Dark left half, bright right half: not blank. */
const pattern = (a, b) => Uint8Array.from({ length: CELLS }, (_, i) => (i % 64 < 32 ? a : b));
const A = pattern(30, 220);
const B = pattern(220, 30);
const C = Uint8Array.from({ length: CELLS }, (_, i) => (Math.floor(i / 64) % 2 ? 30 : 220));
const repeat = (sig, n) => Array.from({ length: n }, () => sig);
const keys = (r) => r.keyframes.map((k) => [k.index, k.fromIndex, k.kind]);

test('no samples gives no keyframes', () => {
  assert.deepEqual(selectKeyframes([], 5), { keyframes: [], liveFraction: 0, masked: false });
});

test('identical samples give one hold', () => {
  assert.deepEqual(keys(selectKeyframes(repeat(A, 20), 5)), [[19, 0, 'hold']]);
});

test('A then B gives a hold for each, at the last sample before the change', () => {
  const r = selectKeyframes([...repeat(A, 10), ...repeat(B, 10)], 5);
  assert.deepEqual(keys(r), [[9, 0, 'hold'], [19, 10, 'hold']]);
});

test('returning to an earlier picture adds nothing', () => {
  const r = selectKeyframes([...repeat(A, 5), ...repeat(B, 5), ...repeat(A, 5)], 5);
  assert.deepEqual(keys(r), [[4, 0, 'hold'], [9, 5, 'hold']]);
});

test('blank frames are skipped', () => {
  const r = selectKeyframes([...repeat(A, 5), ...repeat(flat(0), 5), ...repeat(B, 5)], 5);
  assert.deepEqual(keys(r), [[4, 0, 'hold'], [14, 10, 'hold']]);
});

test('moving samples are motion keyframes, at most one per gap', () => {
  const sigs = [A, B, C, A, B, C];
  const slow = selectKeyframes(sigs, 5);
  const fast = selectKeyframes(sigs, 40);
  assert.ok(slow.keyframes.every((k) => k.kind === 'motion'));
  assert.ok(slow.keyframes.length < fast.keyframes.length);
  for (let i = 1; i < slow.keyframes.length; i++) {
    assert.ok((slow.keyframes[i].index - slow.keyframes[i - 1].index) * 5 >= DETECTOR_PARAMS.motionGapS);
  }
});

test('slow drift keeps only pictures that differ from every earlier keyframe', () => {
  const sigs = Array.from({ length: 40 }, (_, i) => {
    const s = A.slice();
    for (let c = 0; c < i * 10; c++) s[c] = s[c] < 128 ? s[c] + 100 : s[c] - 100;
    return s;
  });
  const { keyframes } = selectKeyframes(sigs, 5);
  assert.ok(keyframes.length > 1 && keyframes.length < 20);
  for (const [i, a] of keyframes.entries()) {
    for (const b of keyframes.slice(0, i)) {
      assert.ok(diffFraction(sigs[a.index], sigs[b.index], DETECTOR_PARAMS.tau) >= DETECTOR_PARAMS.fine);
    }
  }
});

test('a live region beside static slides is masked and ignored', () => {
  const n = 40;
  const sigs = Array.from({ length: n }, (_, i) => {
    const s = A.slice();
    for (let c = 0; c < CELLS; c++) if (c % 64 >= 56) s[c] = i % 2 ? 0 : 255;
    return s;
  });
  const r = selectKeyframes(sigs, 5);
  assert.equal(r.masked, true);
  assert.equal(r.liveFraction, 8 / 64);
  assert.deepEqual(keys(r), [[n - 1, 0, 'hold']]);
});

test('detection is deterministic', () => {
  const sigs = [...repeat(A, 7), ...repeat(B, 3), C, A, ...repeat(C, 6)];
  assert.deepEqual(selectKeyframes(sigs, 5), selectKeyframes(sigs, 5));
});

test('appearTime follows the keyframe kind', () => {
  assert.equal(appearTime({ index: 9, fromIndex: 0, kind: 'hold' }, 10), 0);
  assert.equal(appearTime({ index: 19, fromIndex: 10, kind: 'hold' }, 10), 95);
  assert.equal(appearTime({ index: 7, fromIndex: 7, kind: 'motion' }, 10), 70);
});
