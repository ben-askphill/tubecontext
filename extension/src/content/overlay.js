// @ts-check

/** @typedef {{phase: 'reading'|'transcript'|'sampling'|'capturing'|'packaging', done: number, total: number} |
 *   {phase: 'done', fileName: string, frames: number, segments: number, warnings: string[]} |
 *   {phase: 'error', message: string} | {phase: 'cancelled'}} JobStatus */

const CSS = `
:host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; }
.panel { box-sizing: border-box; width: 320px; padding: 14px 16px; border-radius: 6px;
  background: #141414; color: #f2f2f2; font: 13px/1.4 system-ui, sans-serif; }
.name { font-weight: 600; margin-bottom: 6px; }
.detail { color: #a3a3a3; margin-top: 4px; overflow-wrap: anywhere; }
.bar { height: 2px; margin: 10px 0 12px; background: #a3a3a3; }
.fill { height: 100%; width: 0; background: #f2f2f2; }
button { font: inherit; padding: 6px 12px; border: 0; border-radius: 6px;
  background: #f2f2f2; color: #141414; cursor: pointer; }
`;

/** @param {number} n @param {string} noun */
const plural = (n, noun) => `${n} ${noun}${n === 1 ? '' : 's'}`;

/**
 * @param {JobStatus} s
 * @returns {{text: string, detail: string[], progress: number}}
 */
export function describe(s) {
  switch (s.phase) {
    case 'reading':
      return { text: 'Reading video', detail: [], progress: 0 };
    case 'transcript':
      return { text: 'Fetching transcript', detail: [], progress: 0 };
    case 'sampling':
      return { text: `Scanning ${s.done} of ${s.total} previews`, detail: [], progress: s.total ? s.done / s.total : 0 };
    case 'capturing':
      return { text: `Capturing frame ${s.done} of ${s.total}`, detail: [], progress: s.total ? s.done / s.total : 0 };
    case 'packaging':
      return { text: 'Building zip', detail: [], progress: 1 };
    case 'done':
      return {
        text: `Saved ${s.fileName}`,
        detail: [`${plural(s.frames, 'frame')}, ${plural(s.segments, 'transcript line')}`, ...s.warnings],
        progress: 1,
      };
    case 'error':
      return { text: s.message, detail: [], progress: 0 };
    case 'cancelled':
      return { text: 'Cancelled', detail: [], progress: 0 };
  }
}

/**
 * Status panel in a shadow root. The button cancels while a job runs and closes after.
 * @param {{onCancel: () => void}} handlers
 */
export function createOverlay({ onCancel }) {
  const host = document.createElement('div');
  host.id = 'tubecontext-root';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `<style>${CSS}</style>
    <div class="panel">
      <div class="name">TubeContext</div>
      <div class="status" aria-live="polite"></div>
      <div class="detail"></div>
      <div class="bar"><div class="fill"></div></div>
      <button type="button"></button>
    </div>`;
  const $ = (/** @type {string} */ sel) => /** @type {HTMLElement} */ (root.querySelector(sel));
  const status = $('.status');
  const detail = $('.detail');
  const fill = $('.fill');
  const button = $('button');
  let running = true;
  button.addEventListener('click', () => (running ? onCancel() : host.remove()));
  document.documentElement.append(host);

  return {
    /** @param {JobStatus} s */
    update(s) {
      const d = describe(s);
      running = !['done', 'error', 'cancelled'].includes(s.phase);
      host.dataset.phase = s.phase;
      status.textContent = d.text;
      detail.replaceChildren(
        ...d.detail.map((line) => Object.assign(document.createElement('div'), { textContent: line })),
      );
      detail.hidden = d.detail.length === 0;
      fill.style.width = `${Math.round(d.progress * 100)}%`;
      button.textContent = running ? 'Cancel' : 'Close';
    },
    remove: () => host.remove(),
  };
}
