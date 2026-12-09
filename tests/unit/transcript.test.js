import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { panelParams, parsePanel } from '../../extension/src/core/transcript.js';

const panel = JSON.parse(fs.readFileSync(new URL('../fixtures/panel-response.json', import.meta.url), 'utf8'));

test('panelParams encodes the video id', () => {
  assert.equal(panelParams('zjkBMFhNj_g'), 'qgkPCgt6amtCTUZoTmpfZxgB');
});

test('parsePanel reads the fixture', () => {
  const { chapters, segments } = parsePanel(panel);
  assert.deepEqual(chapters.map((c) => c.startS), [0, 20, 257]);
  assert.equal(segments.length, 68);
  assert.equal(segments[0].startS, 0);
  assert.ok(segments.every((s, i) => i === 0 || s.startS >= segments[i - 1].startS));
  assert.ok(segments.every((s) => s.text && s.text === s.text.replace(/\s+/g, ' ').trim()));
});

const entry = (startS, ...texts) => ({
  macroMarkersPanelItemViewModel: {
    item: { timelineItemViewModel: { contentItems: texts.map((simpleText) => ({ transcriptSegmentViewModel: { simpleText } })) } },
    onTap: { innertubeCommand: { watchEndpoint: startS === undefined ? {} : { startTimeSeconds: startS } } },
  },
});
const wrap = (...groups) => ({
  content: { engagementPanelSectionListRenderer: { content: { sectionListRenderer: {
    contents: groups.map((contents) => ({ itemSectionRenderer: { contents } })),
  } } } },
});

test('parsePanel joins content items, collapses whitespace, defaults the start to 0 and skips empty entries', () => {
  const { segments } = parsePanel(wrap([entry(5, 'a  b', 'c\n d'), entry(undefined, 'first'), entry(9, '  ')]));
  assert.deepEqual(segments, [{ startS: 0, text: 'first' }, { startS: 5, text: 'a b c d' }]);
});

test('parsePanel throws when there are no segments', () => {
  assert.throws(() => parsePanel(wrap([])), /No transcript segments in panel response/);
  assert.throws(() => parsePanel({}), /No transcript segments in panel response/);
});
