// @ts-check

export const DETECTOR_VERSION = 1;

export const DETECTOR_PARAMS = Object.freeze({
  tau: 24,
  still: 0.02,
  fine: 0.03,
  transient: 0.1,
  coarse: 0.3,
  liveFreq: 0.2,
  maxLive: 0.4,
  blank: 0.005,
  motionGapS: 30,
  minPairs: 30,
});

/** @typedef {typeof DETECTOR_PARAMS} DetectorParams */
/** @typedef {{index: number, fromIndex: number, kind: 'hold'|'motion'}} Keyframe */
/** @typedef {{keyframes: Keyframe[], liveFraction: number, masked: boolean}} Detection */

/**
 * @param {Uint8Array} a
 * @param {Uint8Array} b
 * @param {Uint16Array} active cell indexes that count
 * @param {number} tau
 */
function activeDiff(a, b, active, tau) {
  let changed = 0;
  for (let k = 0; k < active.length; k++) {
    const i = active[k];
    if (Math.abs(a[i] - b[i]) >= tau) changed++;
  }
  return changed / active.length;
}

/**
 * @param {Uint8Array} sig
 * @param {DetectorParams} params
 */
function isBlank(sig, params) {
  const hist = new Uint32Array(256);
  for (const v of sig) hist[v]++;
  let acc = 0;
  let med = 0;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc * 2 >= sig.length) {
      med = v;
      break;
    }
  }
  let off = 0;
  for (const v of sig) if (Math.abs(v - med) >= params.tau) off++;
  return off / sig.length < params.blank;
}

/**
 * Cells that change in many consecutive pairs (a speaker box beside slides).
 * @param {Uint8Array[]} sigs
 * @param {DetectorParams} params
 */
function liveCells(sigs, params) {
  const n = sigs.length;
  const cells = sigs[0].length;
  if (n - 1 < params.minPairs) return [];
  const freq = new Uint32Array(cells);
  for (let i = 1; i < n; i++) {
    const a = sigs[i];
    const b = sigs[i - 1];
    for (let c = 0; c < cells; c++) if (Math.abs(a[c] - b[c]) >= params.tau) freq[c]++;
  }
  const live = [];
  for (let c = 0; c < cells; c++) if (freq[c] >= params.liveFreq * Math.max(1, n - 1)) live.push(c);
  return live;
}

/**
 * @param {Uint8Array[]} signatures
 * @param {number} intervalS
 * @param {DetectorParams} [params]
 * @returns {Detection}
 */
export function selectKeyframes(signatures, intervalS, params = DETECTOR_PARAMS) {
  const n = signatures.length;
  if (n === 0) return { keyframes: [], liveFraction: 0, masked: false };

  const cells = signatures[0].length;
  const live = liveCells(signatures, params);
  const presentation = live.length <= params.maxLive * cells;
  const masked = live.length > 0 && presentation;
  const liveSet = new Set(masked ? live : []);
  const activeList = [];
  for (let c = 0; c < cells; c++) if (!liveSet.has(c)) activeList.push(c);
  const active = Uint16Array.from(activeList);

  /** @param {number} i @param {number} j */
  const D = (i, j) => activeDiff(signatures[i], signatures[j], active, params.tau);
  const d = new Array(n).fill(1);
  for (let i = 1; i < n; i++) d[i] = D(i, i - 1);

  /** @type {Keyframe[]} */
  const keyframes = [];
  /** @param {number} i @param {number} thr */
  const novel = (i, thr) => keyframes.every((k) => D(i, k.index) >= thr);

  let lastMotion = -1;
  let i = 0;
  while (i < n) {
    if ((i > 0 && d[i] < params.still) || (i + 1 < n && d[i + 1] < params.still)) {
      let j = i;
      while (j + 1 < n && d[j + 1] < params.still && D(j + 1, i) < params.fine) j++;
      if (!isBlank(signatures[j], params) && novel(j, params.fine)) {
        keyframes.push({ index: j, fromIndex: i, kind: 'hold' });
      }
      i = j + 1;
    } else {
      const thr = presentation ? params.transient : params.coarse;
      if (
        !isBlank(signatures[i], params) &&
        (lastMotion < 0 || (i - lastMotion) * intervalS >= params.motionGapS) &&
        novel(i, thr)
      ) {
        keyframes.push({ index: i, fromIndex: i, kind: 'motion' });
        lastMotion = i;
      }
      i++;
    }
  }
  return { keyframes, liveFraction: live.length / cells, masked };
}

/**
 * Where a keyframe first appeared: a hold started half an interval before its first sample.
 * @param {Keyframe} k
 * @param {number} intervalS
 */
export function appearTime(k, intervalS) {
  if (k.fromIndex === 0) return 0;
  return k.kind === 'hold' ? (k.fromIndex - 0.5) * intervalS : k.index * intervalS;
}
