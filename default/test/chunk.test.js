import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chunkPages } from '../src/chunk.js';

const words = (text) => text.split(/\s+/).filter(Boolean);

test('keeps every word and never exceeds the chunk size', () => {
  const text = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} has some words.`).join(' ');
  const chunks = chunkPages([{ page: 1, text }], { chunkSize: 200, overlap: 0 });
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.text.length <= 200));
  assert.deepEqual(chunks.flatMap((chunk) => words(chunk.text)), words(text));
});

test('splits a sentence that is longer than a chunk', () => {
  const text = 'word '.repeat(100).trim();
  const chunks = chunkPages([{ page: null, text }], { chunkSize: 60, overlap: 20 });
  assert.ok(chunks.every((chunk) => chunk.text.length <= 60));
  assert.equal(chunks.flatMap((chunk) => words(chunk.text)).length, 100);
});

test('splits text without any spaces', () => {
  const chunks = chunkPages([{ page: null, text: 'x'.repeat(130) }], { chunkSize: 50, overlap: 10 });
  assert.equal(chunks.map((chunk) => chunk.text).join(''), 'x'.repeat(130));
});

test('repeats the last sentence of a chunk at the start of the next', () => {
  const chunks = chunkPages([{ page: 1, text: 'Alpha one two. Beta one two. Gamma one two.' }], { chunkSize: 30, overlap: 15 });
  assert.deepEqual(chunks.map((chunk) => chunk.text), ['Alpha one two. Beta one two.', 'Beta one two. Gamma one two.']);
});

test('records the pages a chunk covers', () => {
  const pages = [{ page: 3, text: 'This sentence starts here' }, { page: 4, text: 'and ends here.' }];
  assert.deepEqual(chunkPages(pages), [{ text: 'This sentence starts here and ends here.', pageStart: 3, pageEnd: 4 }]);
});

test('returns nothing for blank text', () => {
  assert.deepEqual(chunkPages([{ page: 1, text: ' \n\n ' }]), []);
});
