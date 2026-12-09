// @ts-check

export const GRID_W = 64;
export const GRID_H = 36;

/**
 * Brightness grid of a rectangle inside an RGBA image. Integer math only, so the
 * same pixels always give the same grid.
 * @param {Uint8Array | Uint8ClampedArray} rgba
 * @param {number} stride source image width in pixels
 * @param {number} x0
 * @param {number} y0
 * @param {number} w
 * @param {number} h
 * @returns {Uint8Array}
 */
export function lumaGrid(rgba, stride, x0, y0, w, h) {
  const out = new Uint8Array(GRID_W * GRID_H);
  for (let gy = 0; gy < GRID_H; gy++) {
    const ya = y0 + Math.floor((gy * h) / GRID_H);
    const yb = y0 + Math.max(Math.floor(((gy + 1) * h) / GRID_H), Math.floor((gy * h) / GRID_H) + 1);
    for (let gx = 0; gx < GRID_W; gx++) {
      const xa = x0 + Math.floor((gx * w) / GRID_W);
      const xb = x0 + Math.max(Math.floor(((gx + 1) * w) / GRID_W), Math.floor((gx * w) / GRID_W) + 1);
      let sum = 0;
      let n = 0;
      for (let y = ya; y < yb; y++) {
        let i = (y * stride + xa) * 4;
        for (let x = xa; x < xb; x++, i += 4) {
          sum += (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >> 8;
          n++;
        }
      }
      out[gy * GRID_W + gx] = Math.floor(sum / n);
    }
  }
  return out;
}

/**
 * Share of cells whose brightness differs by `tau` or more.
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @param {number} tau
 */
export function diffFraction(a, b, tau) {
  let changed = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) >= tau) changed++;
  return changed / a.length;
}
