import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_EMBEDDING_MODEL = {
  local: 'Xenova/all-MiniLM-L6-v2',
  gemini: 'gemini-embedding-2',
};

// Below this cosine similarity the best chunk is treated as unrelated to the
// question. The scale differs per model, so a value only exists for the model
// it was tuned on (see eval/). Other models start at 0, which leaves refusing
// to the language model.
const TUNED_MIN_SIMILARITY = {
  'Xenova/all-MiniLM-L6-v2': 0.2,
};

function number(env, name, fallback, { min = -Infinity, max = Infinity, integer = false } = {}) {
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value))) {
    throw new Error(`${name} must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}, got "${raw}".`);
  }
  return value;
}

export function loadConfig(env = process.env) {
  const provider = env.EMBEDDING_PROVIDER || 'local';
  if (!Object.hasOwn(DEFAULT_EMBEDDING_MODEL, provider)) {
    throw new Error(`EMBEDDING_PROVIDER must be "local" or "gemini", got "${provider}".`);
  }
  const embeddingModel = env.EMBEDDING_MODEL || DEFAULT_EMBEDDING_MODEL[provider];

  return {
    notesDir: path.resolve(ROOT, env.NOTES_DIR || 'lecture_notes'),
    geminiApiKey: env.GEMINI_API_KEY || '',
    chatModel: env.GEMINI_MODEL || 'gemini-3.8-flash',
    redis: {
      host: env.REDIS_HOST || 'localhost',
      port: number(env, 'REDIS_PORT', 6379, { min: 1, max: 65535, integer: true }),
      password: env.REDIS_PASSWORD || undefined,
    },
    embedding: {
      provider,
      model: embeddingModel,
      localModelPath: env.LOCAL_MODEL_PATH || '',
    },
    topK: number(env, 'TOP_K', 5, { min: 1, max: 50, integer: true }),
    minSimilarity: number(env, 'MIN_SIMILARITY', TUNED_MIN_SIMILARITY[embeddingModel] ?? 0, { min: -1, max: 1 }),
  };
}

export function requireGeminiKey(config) {
  if (!config.geminiApiKey || config.geminiApiKey === 'your_api_key_here') {
    throw new Error('GEMINI_API_KEY is not set. Copy .env.example to .env and add your key from https://aistudio.google.com/app/apikey');
  }
  return config.geminiApiKey;
}
