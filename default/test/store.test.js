import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createClient } from 'redis';
import { connectStore, createStore, decodeVector, encodeVector } from '../src/store.js';

test('vectors survive encoding', () => {
  const vector = Float32Array.of(0.1, -2, 3e-7);
  assert.deepEqual(decodeVector(encodeVector(vector)), vector);
  assert.deepEqual(decodeVector(encodeVector(vector.subarray(1))), vector.subarray(1));
});

test('says how to start Redis when it cannot connect', async () => {
  await assert.rejects(connectStore({ host: '127.0.0.1', port: 1 }), /docker compose up -d/);
});

// Needs a real Redis. Uses database 15 and clears it, so it is opt-in:
//   TEST_REDIS_URL=redis://localhost:6379 npm test
const url = process.env.TEST_REDIS_URL;
const skip = !url && 'set TEST_REDIS_URL to run';
let client;
before(async () => {
  if (!url) return;
  client = createClient({ url, database: 15 });
  await client.connect();
  await client.flushDb();
});
after(async () => {
  await client?.flushDb();
  await client?.close();
});

const chunk = (id, text) => ({ id, file: 'a.pdf', pageStart: 1, pageEnd: 2, text, vector: Float32Array.of(0.6, 0.8) });

test('replaces the index as a whole and removes version 1 data', { skip }, async () => {
  const store = createStore(client);
  assert.equal(await store.loadIndex(), null);
  await client.hSet('lecture_chunks', 'old', 'text');

  await store.saveIndex({ embedderId: 'e', chunks: [chunk('a:0', 'one'), chunk('a:1', 'two')] });
  await store.saveIndex({ embedderId: 'e', chunks: [chunk('a:0', 'new')] });

  const index = await store.loadIndex();
  assert.equal(index.embedderId, 'e');
  assert.deepEqual(index.chunks, [chunk('a:0', 'new')]);
  assert.equal(await client.exists('lecture_chunks'), 0);
});

test('keeps the newest 1000 interactions', { skip }, async () => {
  const store = createStore(client);
  await client.lPush('agent_history', Array.from({ length: 1000 }, () => '{}'));
  await store.addInteraction({ question: 'latest' });
  assert.equal(await client.lLen('agent_history'), 1000);
  assert.equal(JSON.parse(await client.lIndex('agent_history', 0)).question, 'latest');
});
