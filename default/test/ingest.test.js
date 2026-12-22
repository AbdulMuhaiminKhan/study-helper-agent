import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { ingest } from '../src/ingest.js';
import { conceptEmbedder, memoryStore } from './helpers.js';

async function notesFolder(t, files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'notes-'));
  t.after(() => fs.rm(dir, { recursive: true }));
  for (const [name, text] of Object.entries(files)) await fs.writeFile(path.join(dir, name), text);
  return dir;
}

test('indexes notes, then embeds only what is new', async (t) => {
  const notesDir = await notesFolder(t, { 'a.txt': 'Alpha text.', 'skip.docx': 'x' });
  const store = memoryStore();
  const embedder = conceptEmbedder([['alpha']]);
  assert.deepEqual(await ingest({ notesDir, embedder, store }), { total: 1, embedded: 1, failed: [] });

  await fs.writeFile(path.join(notesDir, 'b.md'), 'Beta text.');
  assert.deepEqual(await ingest({ notesDir, embedder, store }), { total: 2, embedded: 1, failed: [] });
  assert.deepEqual(embedder.calls, ['Alpha text.', 'Beta text.']);
  assert.deepEqual((await store.loadIndex()).chunks.map(({ id }) => id), ['a.txt:chunk_0', 'b.md:chunk_0']);
});

test('embeds everything again when the model changes', async (t) => {
  const notesDir = await notesFolder(t, { 'a.txt': 'Alpha text.' });
  const store = memoryStore();
  await ingest({ notesDir, embedder: conceptEmbedder([['alpha']], 'one'), store });
  assert.equal((await ingest({ notesDir, embedder: conceptEmbedder([['alpha']], 'two'), store })).embedded, 1);
});

test('skips a broken PDF, reports it, and indexes the rest', async (t) => {
  const notesDir = await notesFolder(t, { 'a.txt': 'Alpha.', 'broken.pdf': 'not a pdf', 'empty.txt': '' });
  const result = await ingest({ notesDir, embedder: conceptEmbedder([['alpha']]), store: memoryStore() });
  assert.deepEqual(result, { total: 1, embedded: 1, failed: ['broken.pdf', 'empty.txt'] });
});

test('keeps the old index when there is nothing to read or embedding fails', async (t) => {
  const old = { embedderId: 'x', chunks: [] };
  const store = memoryStore(old);
  await assert.rejects(ingest({ notesDir: await notesFolder(t, {}), embedder: conceptEmbedder([]), store }), /No readable notes/);

  const failing = { id: 'y', embedDocuments: async () => { throw new Error('quota'); } };
  await assert.rejects(ingest({ notesDir: await notesFolder(t, { 'a.txt': 'A.' }), embedder: failing, store }), /quota/);
  assert.equal(await store.loadIndex(), old);
});
