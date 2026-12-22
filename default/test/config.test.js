import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadConfig, requireGeminiKey } from '../src/config.js';

test('uses the tuned cut-off only for the model it was tuned on', () => {
  assert.equal(loadConfig({}).minSimilarity, 0.2);
  assert.equal(loadConfig({ EMBEDDING_PROVIDER: 'gemini' }).minSimilarity, 0);
  assert.equal(loadConfig({ MIN_SIMILARITY: '0.4' }).minSimilarity, 0.4);
});

test('rejects bad settings', () => {
  assert.throws(() => loadConfig({ TOP_K: '2.5' }), /TOP_K/);
  assert.throws(() => loadConfig({ REDIS_PORT: 'abc' }), /REDIS_PORT/);
  assert.throws(() => loadConfig({ EMBEDDING_PROVIDER: 'toString' }), /EMBEDDING_PROVIDER/);
});

test('asks for a key when it is missing or still the placeholder', () => {
  assert.throws(() => requireGeminiKey(loadConfig({})), /GEMINI_API_KEY/);
  assert.throws(() => requireGeminiKey(loadConfig({ GEMINI_API_KEY: 'your_api_key_here' })), /GEMINI_API_KEY/);
});
