import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerQuestion, citedNumbers, describeSource, REFUSAL } from '../src/answer.js';
import { fakeGemini } from './helpers.js';

const chunks = [
  { id: 'a', file: 'ml.pdf', pageStart: 20, pageEnd: 21, text: 'F1 is a harmonic mean.' },
  { id: 'b', file: 'notes.txt', pageStart: null, pageEnd: null, text: 'Recall is a fraction.' },
];
const ask = (client, options = {}) => answerQuestion({ client, model: 'm', question: 'What is F1?', chunks, wait: async () => {}, ...options });

test('refuses without calling Gemini when search found nothing', async () => {
  const client = fakeGemini();
  const answer = await ask(client, { chunks: [] });
  assert.equal(answer.refused, true);
  assert.equal(answer.text, REFUSAL);
  assert.equal(client.requests.length, 0);
});

test('turns the not-covered signal into the refusal', async () => {
  for (const reply of ['NOT_COVERED', ' **NOT_COVERED**.\n', 'NOT_COVERED: the notes only discuss recall.']) {
    const answer = await ask(fakeGemini(reply));
    assert.equal(answer.refused, true);
    assert.equal(answer.text, REFUSAL);
  }
});

test('lists only the sources the answer cites, and flags made-up ones', async () => {
  const answer = await ask(fakeGemini('F1 is a harmonic mean [1]. Also [7].'));
  assert.deepEqual(answer.sources.map(({ number, chunk }) => [number, chunk.id]), [[1, 'a']]);
  assert.deepEqual(answer.invalidCitations, [7]);
  assert.equal(answer.refused, false);
});

test('sends the excerpts, the rules and earlier turns', async () => {
  const client = fakeGemini('ok [1]');
  await ask(client, { history: [{ question: 'Earlier?', answer: 'Before [2], and after [1, 2].' }] });
  const [request] = client.requests;
  assert.deepEqual(request.contents.map(({ role }) => role), ['user', 'model', 'user']);
  assert.equal(request.contents[1].parts[0].text, 'Before, and after.');
  assert.match(request.contents[2].parts[0].text, /\[1\] ml\.pdf, pages 20-21\nF1 is a harmonic mean\./);
  assert.match(request.config.systemInstruction, /NOT_COVERED/);
});

test('retries a rate limit and reports an empty reply', async () => {
  const limited = Object.assign(new Error('slow down'), { status: 429 });
  assert.equal((await ask(fakeGemini(limited, 'fine [1]'))).text, 'fine [1]');
  await assert.rejects(ask(fakeGemini('')), /empty answer/);
});

test('reads every citation style', () => {
  assert.deepEqual(citedNumbers('x [2][1], y [1, 3], z [no] f(x)[a]'), [1, 2, 3]);
});

test('describes sources with and without pages', () => {
  assert.equal(describeSource({ file: 'a.pdf', pageStart: 2, pageEnd: 2 }), 'a.pdf, page 2');
  assert.equal(describeSource(chunks[1]), 'notes.txt');
});
