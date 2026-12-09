import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMarkdown } from '../../extension/src/core/markdown.js';

const video = { id: 'abc123', title: 'A talk', author: 'Someone', lengthS: 3725 };
const capturedAt = '2026-12-09T10:00:00.000Z';
const frame = (file, appearT) => ({ file, appearT });
const seg = (startS, text) => ({ startS, text });

function blocks(md) {
  assert.ok(md.endsWith('\n') && !md.endsWith('\n\n'));
  return md.trimEnd().split('\n\n');
}

test('header lists channel, url, duration, frame count and capture date', () => {
  const [title, list] = blocks(renderMarkdown({ video, capturedAt, transcript: null, frames: [] }));
  assert.equal(title, '# A talk');
  assert.equal(
    list,
    [
      '- Channel: Someone',
      '- URL: https://www.youtube.com/watch?v=abc123',
      '- Duration: 1:02:05',
      '- Frames: 0',
      '- Captured: 2026-12-09',
    ].join('\n'),
  );
});

test('without a transcript it says so and lists frames with their time', () => {
  const md = renderMarkdown({
    video, capturedAt, transcript: null,
    frames: [frame('frames/001_00-00-20.jpg', 0), frame('frames/002_00-01-35.jpg', 90)],
  });
  assert.deepEqual(blocks(md).slice(2), [
    'No transcript is available for this video.',
    '0:00', '![0:00](frames/001_00-00-20.jpg)',
    '1:30', '![1:30](frames/002_00-01-35.jpg)',
  ]);
});

test('paragraphs link to their start, break on chapters and frames, and after 60 seconds', () => {
  const transcript = {
    source: 'panel-api',
    chapters: [{ title: 'Intro', startS: 0 }, { title: 'Main', startS: 100 }],
    segments: [seg(0, 'one'), seg(10, 'two'), seg(30, 'three'), seg(60, 'four'), seg(95, 'five'), seg(100, 'six'), seg(110, 'seven')],
  };
  const md = renderMarkdown({ video, capturedAt, transcript, frames: [frame('frames/001_00-00-30.jpg', 30)] });
  assert.deepEqual(blocks(md).slice(2), [
    '## Intro',
    '[0:00](https://youtu.be/abc123?t=0) one two',
    '![0:30](frames/001_00-00-30.jpg)',
    '[0:30](https://youtu.be/abc123?t=30) three four',
    '[1:35](https://youtu.be/abc123?t=95) five',
    '## Main',
    '[1:40](https://youtu.be/abc123?t=100) six seven',
  ]);
});

test('at the same time a chapter comes before a frame, and a frame before a segment', () => {
  const transcript = { source: 'panel-api', chapters: [{ title: 'Start', startS: 0 }], segments: [seg(0, 'hello')] };
  const md = renderMarkdown({ video, capturedAt, transcript, frames: [frame('frames/001_00-00-00.jpg', 0)] });
  assert.deepEqual(blocks(md).slice(2), [
    '## Start', '![0:00](frames/001_00-00-00.jpg)', '[0:00](https://youtu.be/abc123?t=0) hello',
  ]);
});
