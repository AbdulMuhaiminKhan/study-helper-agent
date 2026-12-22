import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createGeminiEmbedder, normalise, withRetry } from '../src/embed.js';

function fakeClient(respond) {
  const requests = [];
  return {
    requests,
    models: {
      embedContent: async (request) => {
        requests.push(request);
        return respond(request);
      },
    },
  };
}
const oneEach = ({ contents }) => ({ embeddings: contents.map(() => ({ values: [3, 4] })) });

test('gemini-embedding-2 gets one Content per text and task prefixes', async () => {
  const client = fakeClient(oneEach);
  const embedder = createGeminiEmbedder({ client, model: 'gemini-embedding-2' });
  const vectors = await embedder.embedDocuments(['a', 'b']);
  await embedder.embedQuery('q');

  assert.equal(vectors.length, 2);
  assert.ok(Math.abs(vectors[0][0] - 0.6) < 1e-6);
  assert.deepEqual(client.requests[0].contents, [
    { parts: [{ text: 'title: none | text: a' }] },
    { parts: [{ text: 'title: none | text: b' }] },
  ]);
  assert.deepEqual(client.requests[1].contents, [{ parts: [{ text: 'task: search result | query: q' }] }]);
  assert.equal(client.requests[0].config.taskType, undefined);
});

test('gemini-embedding-001 gets a task type and plain text', async () => {
  const client = fakeClient(oneEach);
  const embedder = createGeminiEmbedder({ client, model: 'gemini-embedding-001' });
  await embedder.embedDocuments(['a']);
  await embedder.embedQuery('q');
  assert.deepEqual(client.requests.map((r) => r.config.taskType), ['RETRIEVAL_DOCUMENT', 'RETRIEVAL_QUERY']);
  assert.deepEqual(client.requests[1].contents, [{ parts: [{ text: 'q' }] }]);
});

test('splits many texts into batches and keeps their order', async () => {
  const client = fakeClient(({ contents }) => ({
    embeddings: contents.map(({ parts }) => ({ values: [Number(parts[0].text.split(' ').at(-1)) + 1, 1] })),
  }));
  const vectors = await createGeminiEmbedder({ client, model: 'gemini-embedding-2' })
    .embedDocuments(Array.from({ length: 120 }, (_, i) => String(i)));
  assert.equal(client.requests.length, 3);
  assert.equal(vectors.length, 120);
  assert.ok(Math.abs(vectors[99][0] / vectors[99][1] - 100) < 0.01);
});

test('rejects a response with the wrong number of vectors', async () => {
  const client = fakeClient(() => ({ embeddings: [{ values: [1] }] }));
  await assert.rejects(createGeminiEmbedder({ client, model: 'gemini-embedding-2' }).embedDocuments(['a', 'b']), /1 embeddings for 2/);
});

test('normalise rejects a zero vector', () => {
  assert.throws(() => normalise([0, 0]));
});

test('retries rate limits, but not a bad request', async () => {
  const fail = (status) => Object.assign(new Error(`status ${status}`), { status });
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  const outcomes = [fail(429), fail(503), 'ok'];
  const run = async () => {
    const next = outcomes.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  assert.equal(await withRetry(run, wait), 'ok');
  assert.deepEqual(waits, [2000, 4000]);

  let calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw fail(400); }, wait), /400/);
  assert.equal(calls, 1);

  calls = 0;
  await assert.rejects(withRetry(async () => { calls++; throw fail(429); }, wait, 3), /429/);
  assert.equal(calls, 3);
});
