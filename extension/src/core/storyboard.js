// @ts-check

/** @typedef {{level: number, width: number, height: number, count: number, cols: number,
 *   rows: number, intervalMs: number, name: string, sigh: string, base: string}} StoryboardLevel */

/**
 * @param {string} spec `base|L0|L1|...`, each level `width#height#count#cols#rows#intervalMs#name#sigh`
 * @returns {StoryboardLevel[]}
 */
export function parseStoryboardSpec(spec) {
  const [base, ...rawLevels] = spec.split('|');
  if (!base || rawLevels.length === 0) throw new Error('Malformed storyboard spec');
  return rawLevels.map((raw, level) => {
    const f = raw.split('#');
    if (f.length !== 8) throw new Error(`Malformed storyboard level ${level}`);
    const [width, height, count, cols, rows, intervalMs] = f.slice(0, 6).map(Number);
    if (![width, height, count, cols, rows, intervalMs].every(Number.isFinite)) {
      throw new Error(`Malformed storyboard level ${level}`);
    }
    return { level, width, height, count, cols, rows, intervalMs, name: f[6], sigh: f[7], base };
  });
}

/** @param {StoryboardLevel[]} levels */
export function pickLevel(levels) {
  let best = null;
  for (const l of levels) {
    if (l.intervalMs > 0 && (!best || l.width * l.height > best.width * best.height)) best = l;
  }
  return best;
}

/** @param {StoryboardLevel} l */
export const sheetCount = (l) => Math.ceil(l.count / (l.cols * l.rows));

/**
 * @param {StoryboardLevel} l
 * @param {number} n
 */
export function sheetUrl(l, n) {
  const file = l.name.replace('$M', () => String(n));
  return l.base.replace('$L', () => String(l.level)).replace('$N', () => file) + '&sigh=' + l.sigh;
}

/**
 * @param {StoryboardLevel} l
 * @param {number} k sample index
 */
export function thumbRect(l, k) {
  const per = l.cols * l.rows;
  const pos = k % per;
  return {
    sheet: Math.floor(k / per),
    x: (pos % l.cols) * l.width,
    y: Math.floor(pos / l.cols) * l.height,
    w: l.width,
    h: l.height,
  };
}
