import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankBySimilarity, retrieve } from '../src/retrieve.js';
import { conceptEmbedder } from './helpers.js';

const embedder = conceptEmbedder([['overfit', 'memoris'], ['cluster', 'group']]);
const texts = ['Overfitting is fitting noise.', 'K-means is a clustering method.', 'A list of the days in a week.'];
const vectors = await embedder.embedDocuments(texts);
const chunks = texts.map((text, i) => ({ id: `n:${i}`, text, vector: vectors[i] }));
const search = (options) => retrieve({ chunks, embedder, topK: 2, minSimilarity: 0.5, ...options });

test('finds a passage that shares no words with the question', async () => {
  const [best] = await search({ question: 'Why would a model memorise its examples?' });
  assert.equal(best.id, 'n:0');
});

test('returns nothing when no chunk is similar enough', async () => {
  // Unrelated text points along the filler dimension, like the third chunk.
  assert.deepEqual(await search({ question: 'group photo', chunks: [chunks[0], chunks[2]] }), []);
});

test('returns at most topK chunks, best first', async () => {
  const found = await search({ question: 'memorise and group', minSimilarity: 0 });
  assert.equal(found.length, 2);
  assert.ok(found[0].similarity >= found[1].similarity);
});

test('a vague follow-up is searched together with the previous question', async () => {
  const only = [chunks[0]];
  assert.deepEqual(await search({ question: 'Why does that happen?', chunks: only }), []);
  const found = await search({ question: 'Why does that happen?', previousQuestion: 'What is overfitting?', chunks: only });
  assert.equal(found[0].id, 'n:0');
});

test('a follow-up on a new topic still gets its own chunks first, without repeats', async () => {
  const found = await search({ question: 'How do I group items?', previousQuestion: 'What is overfitting?', topK: 1 });
  assert.equal(found[0].id, 'n:1');
  assert.deepEqual(found.map(({ id }) => id).toSorted(), ['n:0', 'n:1', 'n:2']);
});

test('returns nothing for an empty index', async () => {
  assert.deepEqual(await search({ question: 'overfit', chunks: [] }), []);
});

test('refuses to compare vectors of different sizes', () => {
  assert.throws(() => rankBySimilarity(Float32Array.of(1), chunks), /sizes differ/);
});
