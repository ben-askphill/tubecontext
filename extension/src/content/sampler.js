// @ts-check
import { lumaGrid } from '../core/signature.js';
import { parseStoryboardSpec, pickLevel, sheetCount, sheetUrl, thumbRect } from '../core/storyboard.js';
import { seekTo } from './capture.js';

/** @typedef {{signatures: Uint8Array[], intervalS: number, source: 'storyboard'|'seek'}} Samples */

const PARALLEL_SHEETS = 4;
const SEEK_WIDTH = 320;
const SEEK_HEIGHT = 180;

/**
 * @param {string} spec
 * @param {AbortSignal} signal
 * @param {(done: number, total: number) => void} onProgress
 * @returns {Promise<Samples>}
 */
export async function sampleStoryboard(spec, signal, onProgress) {
  const level = pickLevel(parseStoryboardSpec(spec));
  if (!level) throw new Error('No usable storyboard level');
  const total = sheetCount(level);
  const per = level.cols * level.rows;
  /** @type {Uint8Array[]} */
  const signatures = new Array(level.count);

  const loadSheet = async (/** @type {number} */ n) => {
    const res = await fetch(sheetUrl(level, n), { credentials: 'omit', signal });
    if (!res.ok) throw new Error(`Storyboard sheet ${n} returned ${res.status}`);
    const bitmap = await createImageBitmap(await res.blob());
    try {
      const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (
        new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d', { willReadFrequently: true })
      );
      ctx.drawImage(bitmap, 0, 0);
      const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      for (let k = n * per; k < Math.min(level.count, (n + 1) * per); k++) {
        const r = thumbRect(level, k);
        if (r.x + r.w > bitmap.width || r.y + r.h > bitmap.height) throw new Error(`Storyboard sheet ${n} is too small`);
        signatures[k] = lumaGrid(data, bitmap.width, r.x, r.y, r.w, r.h);
      }
    } finally {
      bitmap.close();
    }
  };

  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < total) {
      signal.throwIfAborted();
      await loadSheet(next++);
      onProgress(++done, total);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_SHEETS, total) }, worker));
  return { signatures, intervalS: level.intervalMs / 1000, source: 'storyboard' };
}

/** @param {number} lengthS */
const seekInterval = (lengthS) => (lengthS <= 300 ? 2 : lengthS <= 1200 ? 5 : 10);

/**
 * @param {HTMLVideoElement} video
 * @param {number} lengthS
 * @param {AbortSignal} signal
 * @param {(done: number, total: number) => void} onProgress
 * @returns {Promise<Samples>}
 */
export async function sampleSeek(video, lengthS, signal, onProgress) {
  const intervalS = seekInterval(lengthS);
  const count = Math.max(1, Math.ceil(lengthS / intervalS));
  const canvas = new OffscreenCanvas(SEEK_WIDTH, SEEK_HEIGHT);
  const ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));
  const signatures = [];
  for (let k = 0; k < count; k++) {
    signal.throwIfAborted();
    onProgress(k + 1, count);
    await seekTo(video, Math.max(0, Math.min(k * intervalS, lengthS - 0.5)), signal);
    ctx.drawImage(video, 0, 0, SEEK_WIDTH, SEEK_HEIGHT);
    const { data } = ctx.getImageData(0, 0, SEEK_WIDTH, SEEK_HEIGHT);
    signatures.push(lumaGrid(data, SEEK_WIDTH, 0, 0, SEEK_WIDTH, SEEK_HEIGHT));
  }
  return { signatures, intervalS, source: 'seek' };
}
