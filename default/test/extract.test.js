import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { extractPages, stripRunningLines } from '../src/extract.js';

test('removes a repeated footer but keeps the text around it', () => {
  const pages = [1, 2, 3, 4].map((n) => ({ page: n, text: `Topic ${'abcd'[n - 1]}\nBody ${'abcd'[n - 1]}\nPage ${n} Course\n` }));
  assert.deepEqual(stripRunningLines(pages)[1], { page: 2, text: 'Topic b\nBody b\n' });
});

test('keeps a repeated line in the middle of pages', () => {
  const pages = ['a', 'b', 'c', 'd'].map((x, i) => ({ page: i + 1, text: `first ${x}\nintro ${x}\nSummary\nmore ${x}\nlast ${x}` }));
  assert.deepEqual(stripRunningLines(pages), pages);
});

test('reads the sample PDF page by page, without its footer', async () => {
  const file = fileURLToPath(new URL('../lecture_notes/andrew-ng-machine-learning-yearning.pdf', import.meta.url));
  const pages = await extractPages(file);
  assert.equal(pages.length, 118);
  assert.match(pages[19].text, /Precision/);
  assert.ok(pages.every(({ text }) => !/Page \d+\s+Machine Learning Yearning-Draft/.test(text)));
});
