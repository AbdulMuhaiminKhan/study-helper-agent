import { GoogleGenAI } from '@google/genai';
import { requireGeminiKey } from './config.js';

/**
 * An embedder has:
 *   id               identifies the vector space; vectors from different ids can't be compared
 *   embedDocuments   (texts) => Promise<Float32Array[]>
 *   embedQuery       (text)  => Promise<Float32Array>
 * All vectors have length 1, so a dot product is the cosine similarity.
 */
export async function createEmbedder(config) {
  return config.embedding.provider === 'gemini'
    ? createGeminiEmbedder({
        model: config.embedding.model,
        client: new GoogleGenAI({ apiKey: requireGeminiKey(config) }),
      })
    : createLocalEmbedder(config.embedding);
}

async function createLocalEmbedder({ model, localModelPath }) {
  // Loaded here because it is large, and the Gemini provider doesn't need it.
  const { env, pipeline } = await import('@huggingface/transformers');
  if (localModelPath) {
    env.localModelPath = localModelPath;
    env.allowRemoteModels = false;
  }
  let extract;
  try {
    extract = await pipeline('feature-extraction', model, { dtype: 'fp32' });
  } catch (error) {
    throw new Error(
      `Could not load the embedding model ${model} (${error.message}). The first run downloads it from huggingface.co, so check your connection.`,
    );
  }

  const embed = async (texts) => {
    const output = await extract(texts, { pooling: 'mean', normalize: true });
    return output.tolist().map((values) => Float32Array.from(values));
  };
  return {
    id: `local:${model}`,
    embedDocuments: (texts) => inBatches(texts, 16, embed),
    embedQuery: async (text) => (await embed([text]))[0],
  };
}

const GEMINI_DIMENSIONS = 768;

export function createGeminiEmbedder({ client, model, wait = sleep }) {
  // gemini-embedding-2 takes the task as a text prefix; gemini-embedding-001 takes a parameter.
  const usesTaskType = model === 'gemini-embedding-001';

  const embed = (texts, taskType) =>
    withRetry(async () => {
      const response = await client.models.embedContent({
        model,
        // One Content object per text. A plain array of strings would come back
        // from gemini-embedding-2 as a single vector for all of them.
        contents: texts.map((text) => ({ parts: [{ text }] })),
        config: { outputDimensionality: GEMINI_DIMENSIONS, ...(usesTaskType && { taskType }) },
      });
      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== texts.length) {
        throw new Error(`Gemini returned ${embeddings.length} embeddings for ${texts.length} texts.`);
      }
      return embeddings.map(({ values }) => normalise(values));
    }, wait);

  return {
    id: `gemini:${model}:${GEMINI_DIMENSIONS}`,
    embedDocuments: (texts) =>
      inBatches(texts, 50, (batch) =>
        embed(usesTaskType ? batch : batch.map((text) => `title: none | text: ${text}`), 'RETRIEVAL_DOCUMENT'),
      ),
    embedQuery: async (text) =>
      (await embed([usesTaskType ? text : `task: search result | query: ${text}`], 'RETRIEVAL_QUERY'))[0],
  };
}

export function normalise(values) {
  const norm = Math.hypot(...values);
  if (!norm) throw new Error('Cannot normalise an empty or all-zero embedding.');
  return Float32Array.from(values, (value) => value / norm);
}

async function inBatches(items, size, run) {
  const results = [];
  for (let i = 0; i < items.length; i += size) results.push(...(await run(items.slice(i, i + size))));
  return results;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Retries rate limits and server errors with growing waits. */
export async function withRetry(run, wait = sleep, attempts = 5) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (error) {
      const retryable = error.status === 429 || error.status >= 500;
      if (!retryable || attempt === attempts) throw error;
      await wait(2 ** attempt * 1000);
    }
  }
}
