import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAgent } from '../src/agent.js';
import { conceptEmbedder, fakeGemini, memoryStore } from './helpers.js';

const embedder = conceptEmbedder([['overfit']]);
const text = 'Overfitting is fitting noise.';
const index = {
  embedderId: embedder.id,
  chunks: [{ id: 'n:0', file: 'n.txt', pageStart: null, pageEnd: null, text, vector: await embedder.embedQuery(text) }],
};
const build = (client, store = memoryStore(index)) =>
  createAgent({ store, embedder, client, model: 'm', topK: 5, minSimilarity: 0.5 });

test('answers, saves the exchange, and carries it into the follow-up', async () => {
  const store = memoryStore(index);
  const client = fakeGemini('It is fitting noise [1].', 'Because of noise [1].');
  const agent = await build(client, store);
  await agent.ask('What is overfitting?');
  await agent.ask('Why does that happen?');
  assert.equal(client.requests[1].contents.length, 3);
  assert.deepEqual(store.interactions[0], {
    question: 'What is overfitting?',
    response: 'It is fitting noise [1].',
    refused: false,
    sources: ['n:0'],
  });
});

test('still returns the answer when it cannot be saved', async () => {
  const store = memoryStore(index);
  store.addInteraction = async () => { throw new Error('Redis is down'); };
  const answer = await (await build(fakeGemini('Noise [1].'), store)).ask('What is overfitting?');
  assert.equal(answer.text, 'Noise [1].');
  assert.match(answer.historyError.message, /Redis is down/);
});

test('refuses an unrelated question without calling Gemini', async () => {
  const client = fakeGemini();
  assert.equal((await (await build(client)).ask('Capital of Australia?')).refused, true);
  assert.equal(client.requests.length, 0);
});

test('asks for ingestion when there is no index or it came from another model', async () => {
  await assert.rejects(build(fakeGemini(), memoryStore()), /npm run ingest/);
  await assert.rejects(build(fakeGemini(), memoryStore({ ...index, embedderId: 'other' })), /ingested with other/);
});
