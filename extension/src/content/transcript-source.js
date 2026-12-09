// @ts-check
import { panelParams, parsePanel } from '../core/transcript.js';

/** @typedef {import('../core/transcript.js').Transcript} Transcript */

const SEGMENT = 'transcript-segment-view-model';
const DOM_WAIT_MS = 10_000;

/** @param {number} ms @param {AbortSignal} signal */
const sleep = (ms, signal) =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });

/**
 * @param {{videoId: string, clientVersion: string, hl: string}} video
 * @param {AbortSignal} signal
 */
async function fromApi({ videoId, clientVersion, hl }, signal) {
  const res = await fetch('/youtubei/v1/get_panel?prettyPrint=false', {
    method: 'POST',
    credentials: 'omit',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      context: { client: { clientName: 'WEB', clientVersion, hl } },
      panelId: 'PAmodern_transcript_view',
      params: panelParams(videoId),
    }),
    signal,
  });
  if (!res.ok) throw new Error(`get_panel ${res.status}`);
  return parsePanel(await res.json());
}

/** @param {string} text */
function parseTimestamp(text) {
  return text.trim().split(':').reduce((acc, part) => acc * 60 + Number(part), 0);
}

/** @param {AbortSignal} signal */
async function fromDom(signal) {
  const opened = !document.querySelector(SEGMENT);
  if (opened) {
    const button = /** @type {HTMLElement | null} */ (
      document.querySelector('ytd-video-description-transcript-section-renderer button')
    );
    if (!button) throw new Error('No transcript button on the page');
    button.click();
  }
  try {
    for (let waited = 0; !document.querySelector(SEGMENT); waited += 250) {
      if (waited >= DOM_WAIT_MS) throw new Error('Transcript panel did not open');
      await sleep(250, signal);
    }
    const segments = [];
    const chapters = [];
    let pendingTitle = '';
    for (const node of document.querySelectorAll(`${SEGMENT}, timeline-chapter-view-model`)) {
      if (node.localName === 'timeline-chapter-view-model') {
        pendingTitle = node.querySelector('h3')?.textContent?.trim() ?? '';
        continue;
      }
      const stamp = node.querySelector('.ytwTranscriptSegmentViewModelTimestamp')?.textContent;
      const text = node.querySelector('span[role="text"]')?.textContent?.replace(/\s+/g, ' ').trim();
      if (!stamp || !text) continue;
      const startS = parseTimestamp(stamp);
      if (pendingTitle) chapters.push({ title: pendingTitle, startS });
      pendingTitle = '';
      segments.push({ startS, text });
    }
    if (segments.length === 0) throw new Error('Transcript panel is empty');
    return { chapters, segments };
  } finally {
    if (opened) {
      const panel = document.querySelector(SEGMENT)?.closest('ytd-engagement-panel-section-list-renderer');
      /** @type {HTMLElement | null | undefined} */ (panel?.querySelector('#visibility-button button'))?.click();
    }
  }
}

/**
 * The page's own get_panel endpoint first, the transcript panel's DOM second.
 * @param {{videoId: string, clientVersion: string, hl: string}} video
 * @param {AbortSignal} signal
 * @returns {Promise<Transcript | null>}
 */
export async function getTranscript(video, signal) {
  try {
    return { source: 'panel-api', ...(await fromApi(video, signal)) };
  } catch {
    signal.throwIfAborted();
  }
  try {
    return { source: 'panel-dom', ...(await fromDom(signal)) };
  } catch {
    signal.throwIfAborted();
    return null;
  }
}
