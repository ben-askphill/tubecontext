import test from 'node:test';
import assert from 'node:assert/strict';
import { GRID_H, GRID_W, diffFraction, lumaGrid } from '../../extension/src/core/signature.js';

function image(w, h, pixel) {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) rgba.set([...pixel(x, y), 255], (y * w + x) * 4);
  }
  return rgba;
}

test('grid has one value per cell', () => {
  const g = lumaGrid(image(128, 72, () => [10, 20, 30]), 128, 0, 0, 128, 72);
  assert.equal(g.length, GRID_W * GRID_H);
});

test('luma uses the integer weights 77, 150, 29', () => {
  const [r, g, b] = [200, 100, 50];
  const grid = lumaGrid(image(64, 36, () => [r, g, b]), 64, 0, 0, 64, 36);
  assert.equal(grid[0], (77 * r + 150 * g + 29 * b) >> 8);
});

test('a cell averages its source pixels and floors', () => {
  const rgba = image(128, 72, (x) => (x % 2 ? [255, 255, 255] : [0, 0, 0]));
  assert.equal(lumaGrid(rgba, 128, 0, 0, 128, 72)[0], 127);
});

test('a sub-rectangle is read with the image stride', () => {
  const rgba = image(100, 50, (x) => (x >= 36 ? [255, 255, 255] : [0, 0, 0]));
  const g = lumaGrid(rgba, 100, 36, 0, 64, 36);
  assert.ok(g.every((v) => v === 255));
});

test('sources smaller than the grid still fill every cell', () => {
  const g = lumaGrid(image(32, 18, () => [255, 255, 255]), 32, 0, 0, 32, 18);
  assert.ok(g.every((v) => v === 255));
});

test('diffFraction counts cells that moved by tau or more', () => {
  const a = new Uint8Array(100);
  const b = new Uint8Array(100);
  for (let i = 0; i < 10; i++) b[i] = 24;
  for (let i = 10; i < 20; i++) b[i] = 23;
  assert.equal(diffFraction(a, b, 24), 0.1);
  assert.equal(diffFraction(b, a, 24), 0.1);
});
