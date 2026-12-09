// @ts-check
import { formatClock } from './format.js';

/** @typedef {import('./transcript.js').Transcript} Transcript */

const PARAGRAPH_SPAN_S = 60;

/**
 * @param {{video: {id: string, title: string, author: string, lengthS: number},
 *   capturedAt: string, transcript: Transcript | null,
 *   frames: {file: string, appearT: number}[]}} input
 */
export function renderMarkdown({ video, capturedAt, transcript, frames }) {
  const blocks = [
    `# ${video.title}`,
    [
      `- Channel: ${video.author}`,
      `- URL: https://www.youtube.com/watch?v=${video.id}`,
      `- Duration: ${formatClock(video.lengthS)}`,
      `- Frames: ${frames.length}`,
      `- Captured: ${capturedAt.slice(0, 10)}`,
    ].join('\n'),
  ];

  /** @param {{file: string, appearT: number}} f */
  const image = (f) => `![${formatClock(f.appearT)}](${f.file})`;

  if (!transcript) {
    blocks.push('No transcript is available for this video.');
    for (const f of frames) blocks.push(formatClock(f.appearT), image(f));
    return blocks.join('\n\n') + '\n';
  }

  const events = [
    ...transcript.chapters.map((c) => ({ t: c.startS, rank: 0, chapter: c })),
    ...frames.map((f) => ({ t: f.appearT, rank: 1, frame: f })),
    ...transcript.segments.map((s) => ({ t: s.startS, rank: 2, segment: s })),
  ].sort((a, b) => a.t - b.t || a.rank - b.rank);

  /** @type {{startS: number, texts: string[]} | null} */
  let paragraph = null;
  const flush = () => {
    if (!paragraph) return;
    const link = `[${formatClock(paragraph.startS)}](https://youtu.be/${video.id}?t=${Math.floor(paragraph.startS)})`;
    blocks.push(`${link} ${paragraph.texts.join(' ')}`);
    paragraph = null;
  };

  for (const e of events) {
    if ('chapter' in e) {
      flush();
      blocks.push(`## ${e.chapter.title}`);
    } else if ('frame' in e) {
      flush();
      blocks.push(image(e.frame));
    } else {
      if (paragraph && e.segment.startS - paragraph.startS >= PARAGRAPH_SPAN_S) flush();
      paragraph ??= { startS: e.segment.startS, texts: [] };
      paragraph.texts.push(e.segment.text);
    }
  }
  flush();
  return blocks.join('\n\n') + '\n';
}
