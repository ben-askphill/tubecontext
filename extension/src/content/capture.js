// @ts-check
import { DETECTOR_PARAMS } from '../core/detect.js';
import { diffFraction, lumaGrid } from '../core/signature.js';

const QUALITY_HEIGHT = /** @type {Record<string, number>} */ ({ hd1080: 1080, hd720: 720, large: 480 });
const SEEK_TIMEOUT_MS = 10_000;
const READY_TIMEOUT_MS = 5_000;
const QUALITY_TIMEOUT_MS = 5_000;
const FRAME_WAIT_MS = 400;
const MAX_WIDTH = 1920;
const RETRY_ABOVE = 0.25;
const AD_MESSAGE = 'An ad started playing. Wait for it to finish and click again.';

/** @param {number} ms */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {() => boolean} ready @param {number} timeoutMs */
async function until(ready, timeoutMs) {
  for (let waited = 0; !ready() && waited < timeoutMs; waited += 50) await sleep(50);
  return ready();
}

export const adShowing = () => Boolean(document.querySelector('#movie_player')?.classList.contains('ad-showing'));

/**
 * Pauses the video and returns a function that puts back time and play state.
 * @param {HTMLVideoElement} video
 */
export function holdPlayer(video) {
  const time = video.currentTime;
  const wasPaused = video.paused;
  video.pause();
  return async () => {
    video.currentTime = time;
    if (!wasPaused) await video.play().catch(() => {});
  };
}

/**
 * Seeks and waits until the new frame is on screen.
 * @param {HTMLVideoElement} video
 * @param {number} t
 * @param {AbortSignal} signal
 * @returns {Promise<number | null>} media time of the presented frame, when the browser reports it
 */
export async function seekTo(video, t, signal) {
  signal.throwIfAborted();
  let callbackId = 0;
  const presented = new Promise((resolve) => {
    if (video.requestVideoFrameCallback) {
      callbackId = video.requestVideoFrameCallback((_now, meta) => resolve(meta.mediaTime));
    }
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Seeking to ${t.toFixed(1)}s timed out`)), SEEK_TIMEOUT_MS);
      video.addEventListener('seeked', () => { clearTimeout(timer); resolve(undefined); }, { once: true });
      signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
      video.currentTime = t;
    });
    const mediaTime = await Promise.race([presented, sleep(FRAME_WAIT_MS).then(() => null)]);
    if (!(await until(() => video.readyState >= 2, READY_TIMEOUT_MS))) throw new Error('Video frame did not load');
    return /** @type {number | null} */ (mediaTime);
  } finally {
    video.cancelVideoFrameCallback?.(callbackId);
  }
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {number} quality
 * @returns {Promise<Blob>}
 */
const toJpeg = (canvas, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode frame'))), 'image/jpeg', quality),
  );

/**
 * Full-resolution frames at the keyframe moments.
 * @param {{
 *   video: HTMLVideoElement,
 *   keyframes: {index: number}[],
 *   intervalS: number,
 *   lengthS: number,
 *   sampleSignatures: Uint8Array[] | null,
 *   qualityLevels: string[],
 *   setQuality: (level: string) => Promise<string>,
 *   signal: AbortSignal,
 *   onProgress: (done: number, total: number) => void,
 * }} job
 */
export async function captureFrames(job) {
  const { video, keyframes, intervalS, lengthS, sampleSignatures, signal } = job;
  const canvas = document.createElement('canvas');
  const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d', { willReadFrequently: true }));

  /** @param {number} t */
  async function grab(t) {
    const mediaTime = await seekTo(video, t, signal);
    const w = Math.min(video.videoWidth, MAX_WIDTH);
    const h = Math.round((video.videoHeight * w) / video.videoWidth);
    canvas.width = w;
    canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    return { blob: await toJpeg(canvas, 0.9), width: w, height: h, mediaTime, t, pixels };
  }

  /** @param {{index: number}} k */
  const timeOf = (k) => Math.min(Math.max(k.index * intervalS, 0), lengthS - 0.5);

  const wanted = ['hd1080', 'hd720', 'large'].find((q) => job.qualityLevels.includes(q));
  /** @type {string | null} */
  let previousQuality = null;
  try {
    if (wanted) {
      // Switching quality far from the playhead can stall the first seek, so move there first.
      if (keyframes.length) await seekTo(video, timeOf(keyframes[0]), signal);
      previousQuality = await job.setQuality(wanted);
      await until(() => video.videoHeight >= QUALITY_HEIGHT[wanted], QUALITY_TIMEOUT_MS);
      await until(() => video.readyState >= 2, READY_TIMEOUT_MS);
      video.pause();
    }
    const shots = [];
    for (const [n, k] of keyframes.entries()) {
      signal.throwIfAborted();
      if (adShowing()) throw new Error(AD_MESSAGE);
      job.onProgress(n + 1, keyframes.length);
      const t = timeOf(k);
      const reference = sampleSignatures?.[k.index];
      /** @param {Awaited<ReturnType<typeof grab>>} g */
      const diffOf = (g) =>
        reference ? diffFraction(lumaGrid(g.pixels, g.width, 0, 0, g.width, g.height), reference, DETECTOR_PARAMS.tau) : null;
      let shot = await grab(t);
      let diff = diffOf(shot);
      if (diff !== null && diff > RETRY_ABOVE) {
        const retry = await grab(t + 0.05);
        const retryDiff = /** @type {number} */ (diffOf(retry));
        if (retryDiff < diff) [shot, diff] = [retry, retryDiff];
      }
      shots.push({
        t: Math.round(t * 1000) / 1000,
        blob: shot.blob,
        width: shot.width,
        height: shot.height,
        mediaTime: shot.mediaTime,
        storyboardDiff: diff === null ? null : Math.round(diff * 10000) / 10000,
      });
    }
    return shots;
  } finally {
    if (previousQuality !== null) await job.setQuality(previousQuality);
  }
}
