// @ts-check

/** @param {number} n */
const pad = (n) => String(n).padStart(2, '0');

/** @param {number} s */
function parts(s) {
  const t = Math.floor(s);
  return { h: Math.floor(t / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
}

/** @param {number} s */
export function formatClock(s) {
  const { h, m, s: sec } = parts(s);
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** @param {number} s */
export function fileStamp(s) {
  const { h, m, s: sec } = parts(s);
  return `${pad(h)}-${pad(m)}-${pad(sec)}`;
}

/**
 * @param {string} title
 * @param {number} [max]
 */
export function slugify(title, max = 60) {
  const slug = title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, max)
    .replace(/-+$/, '');
  return slug || 'video';
}
