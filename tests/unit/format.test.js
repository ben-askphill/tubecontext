import test from 'node:test';
import assert from 'node:assert/strict';
import { fileStamp, formatClock, slugify } from '../../extension/src/core/format.js';

test('formatClock', () => {
  assert.equal(formatClock(0), '0:00');
  assert.equal(formatClock(59.9), '0:59');
  assert.equal(formatClock(61), '1:01');
  assert.equal(formatClock(3599), '59:59');
  assert.equal(formatClock(3600), '1:00:00');
  assert.equal(formatClock(3725.5), '1:02:05');
});

test('fileStamp', () => {
  assert.equal(fileStamp(20), '00-00-20');
  assert.equal(fileStamp(3725.5), '01-02-05');
});

test('slugify', () => {
  assert.equal(slugify('Intro to Large Language Models'), 'intro-to-large-language-models');
  assert.equal(slugify('  Héllo, Wörld!! | Part 2  '), 'hello-world-part-2');
  assert.equal(slugify('!!!'), 'video');
  assert.equal(slugify('日本語'), 'video');
  assert.equal(slugify('a'.repeat(100)).length, 60);
  assert.equal(slugify('word '.repeat(30), 10), 'word-word');
});
