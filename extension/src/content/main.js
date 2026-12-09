// @ts-check
import { DETECTOR_PARAMS, DETECTOR_VERSION, appearTime, selectKeyframes } from '../core/detect.js';
import { fileStamp, slugify } from '../core/format.js';
import { renderMarkdown } from '../core/markdown.js';
import { zipStore } from '../core/zip.js';
import { captureFrames, holdPlayer } from './capture.js';
import { createOverlay } from './overlay.js';
import { sampleSeek, sampleStoryboard } from './sampler.js';
import { getTranscript } from './transcript-source.js';

/** @typedef {import('./overlay.js').JobStatus} JobStatus */
/** @typedef {import('../page-fns.js').VideoInfo} VideoInfo */
/** @typedef {import('./sampler.js').Samples} Samples */

const REVOKE_AFTER_MS = 60_000;

/** @type {AbortController | null} */
let running = null;
/** @type {ReturnType<typeof createOverlay> | null} */
let overlay = null;

/**
 * @param {'readVideo' | 'setQuality'} fn
 * @param {unknown[]} args
 */
async function pageCall(fn, ...args) {
  const res = await chrome.runtime.sendMessage({ type: 'page-call', fn, args });
  if (!res?.ok) throw new Error(res?.error ?? 'The page did not answer');
  return res.result;
}

/** @param {Blob} blob @param {string} name */
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.documentElement.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
}

/**
 * @param {AbortSignal} signal
 * @param {(s: JobStatus) => void} setStatus
 * @returns {Promise<JobStatus>}
 */
async function runJob(signal, setStatus) {
  setStatus({ phase: 'reading', done: 0, total: 0 });
  /** @type {VideoInfo} */
  const info = await pageCall('readVideo');
  if (!info.ok) throw new Error(info.reason);
  if (info.isLive) throw new Error('Live streams are not supported.');
  if (info.adShowing) throw new Error('An ad is playing. Wait for it to finish and click again.');
  const video = document.querySelector('video.html5-main-video');
  if (!(video instanceof HTMLVideoElement)) throw new Error('Could not find the video player.');
  if (!Number.isFinite(video.duration) || !(info.lengthS > 0)) throw new Error('This video has no known length.');

  /** @type {string[]} */
  const warnings = [];
  setStatus({ phase: 'transcript', done: 0, total: 0 });
  const transcript = await getTranscript(info, signal);
  if (!transcript) warnings.push('No transcript is available for this video.');

  const restorePlayer = holdPlayer(video);
  try {
    const onScan = (/** @type {number} */ done, /** @type {number} */ total) =>
      setStatus({ phase: 'sampling', done, total });
    /** @type {Samples | null} */
    let samples = null;
    if (info.storyboardSpec) {
      try {
        samples = await sampleStoryboard(info.storyboardSpec, signal, onScan);
      } catch (e) {
        signal.throwIfAborted();
        warnings.push(`Storyboard previews failed (${e instanceof Error ? e.message : e}), scanned by seeking instead.`);
      }
    }
    samples ??= await sampleSeek(video, info.lengthS, signal, onScan);

    const detection = selectKeyframes(samples.signatures, samples.intervalS);
    const shots = await captureFrames({
      video,
      keyframes: detection.keyframes,
      intervalS: samples.intervalS,
      lengthS: info.lengthS,
      sampleSignatures: samples.source === 'storyboard' ? samples.signatures : null,
      qualityLevels: info.qualityLevels,
      setQuality: (level) => pageCall('setQuality', level),
      signal,
      onProgress: (done, total) => setStatus({ phase: 'capturing', done, total }),
    });
    if (!transcript && shots.length === 0) throw new Error('No transcript and no slides could be found for this video.');

    setStatus({ phase: 'packaging', done: 0, total: 0 });
    const frames = shots.map((shot, i) => {
      const k = detection.keyframes[i];
      return {
        file: `frames/${String(i + 1).padStart(3, '0')}_${fileStamp(shot.t)}.jpg`,
        t: shot.t,
        appearT: appearTime(k, samples.intervalS),
        kind: k.kind,
        sampleIndex: k.index,
        width: shot.width,
        height: shot.height,
        mediaTime: shot.mediaTime,
        storyboardDiff: shot.storyboardDiff,
      };
    });
    const capturedAt = new Date();
    const meta = { id: info.videoId, title: info.title, author: info.author, lengthS: info.lengthS };
    const markdown = renderMarkdown({ video: meta, capturedAt: capturedAt.toISOString(), transcript, frames });
    const manifest = {
      tubecontext: chrome.runtime.getManifest().version,
      capturedAt: capturedAt.toISOString(),
      video: { ...meta, url: `https://www.youtube.com/watch?v=${info.videoId}` },
      detector: {
        version: DETECTOR_VERSION,
        params: DETECTOR_PARAMS,
        source: samples.source,
        intervalS: samples.intervalS,
        sampleCount: samples.signatures.length,
        liveFraction: detection.liveFraction,
        masked: detection.masked,
      },
      transcript,
      frames,
      warnings,
    };
    const name = `${slugify(info.title)}-${info.videoId}`;
    const text = new TextEncoder();
    const bytes = await Promise.all(shots.map(async (s) => new Uint8Array(await s.blob.arrayBuffer())));
    const zip = zipStore(
      [
        { name: `${name}/transcript.md`, data: text.encode(markdown) },
        { name: `${name}/manifest.json`, data: text.encode(JSON.stringify(manifest, null, 2) + '\n') },
        ...frames.map((f, i) => ({ name: `${name}/${f.file}`, data: bytes[i] })),
      ],
      capturedAt,
    );
    download(new Blob([zip], { type: 'application/zip' }), `${name}.zip`);
    return {
      phase: 'done',
      fileName: `${name}.zip`,
      frames: frames.length,
      segments: transcript?.segments.length ?? 0,
      warnings,
    };
  } finally {
    await restorePlayer();
  }
}

export function toggle() {
  if (running) return;
  const controller = (running = new AbortController());
  overlay?.remove();
  const ui = (overlay = createOverlay({ onCancel: () => controller.abort() }));
  runJob(controller.signal, ui.update)
    .then(ui.update, (e) =>
      ui.update(
        controller.signal.aborted
          ? { phase: 'cancelled' }
          : { phase: 'error', message: e instanceof Error ? e.message : String(e) },
      ),
    )
    .finally(() => {
      running = null;
    });
}
