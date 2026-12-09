// @ts-check

/** @typedef {{title: string, startS: number}} Chapter */
/** @typedef {{startS: number, text: string}} Segment */
/** @typedef {{source: 'panel-api'|'panel-dom', chapters: Chapter[], segments: Segment[]}} Transcript */

/** @param {string} videoId */
export function panelParams(videoId) {
  const id = [...videoId].map((c) => c.charCodeAt(0));
  const bytes = [0xaa, 0x09, id.length + 4, 0x0a, id.length, ...id, 0x18, 0x01];
  return btoa(String.fromCharCode(...bytes));
}

/** @param {string} s */
const clean = (s) => s.replace(/\s+/g, ' ').trim();

/** @param {any} model */
const startOf = (model) => Number(model?.onTap?.innertubeCommand?.watchEndpoint?.startTimeSeconds ?? 0) || 0;

/**
 * @param {any} json get_panel response
 * @returns {{chapters: Chapter[], segments: Segment[]}}
 */
export function parsePanel(json) {
  const sections =
    json?.content?.engagementPanelSectionListRenderer?.content?.sectionListRenderer?.contents ?? [];
  /** @type {Chapter[]} */
  const chapters = [];
  /** @type {Segment[]} */
  const segments = [];
  for (const section of sections) {
    const group = section?.itemSectionRenderer;
    if (!group) continue;
    const header = group.header?.macroMarkersPanelItemViewModel;
    const title = header?.item?.timelineChapterViewModel?.title;
    if (title) chapters.push({ title: clean(title), startS: startOf(header) });
    for (const entry of group.contents ?? []) {
      const model = entry?.macroMarkersPanelItemViewModel;
      const items = model?.item?.timelineItemViewModel?.contentItems ?? [];
      const text = clean(
        items.map((/** @type {any} */ it) => it?.transcriptSegmentViewModel?.simpleText ?? '').join(' '),
      );
      if (text) segments.push({ startS: startOf(model), text });
    }
  }
  if (segments.length === 0) throw new Error('No transcript segments in panel response');
  chapters.sort((a, b) => a.startS - b.startS);
  segments.sort((a, b) => a.startS - b.startS);
  return { chapters, segments };
}
