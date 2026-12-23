// Builds the data for the browser demo in docs/, using the same chunking and ranking as the app.
//
//   npm run site
//
// The demo uses the 8-bit version of the embedding model (23 MB instead of 90 MB), so its
// vectors are made with that version too.
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { env, pipeline } from '@huggingface/transformers';
import { loadConfig } from '../src/config.js';
import { readNotes } from '../src/ingest.js';
import { rankBySimilarity } from '../src/retrieve.js';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const config = loadConfig({});
if (process.env.LOCAL_MODEL_PATH) {
  env.localModelPath = process.env.LOCAL_MODEL_PATH;
  env.allowRemoteModels = false;
}
const extract = await pipeline('feature-extraction', config.embedding.model, { dtype: 'q8' });
const embed = async (text) => (await extract(text, { pooling: 'mean', normalize: true })).tolist()[0];

const QUESTIONS = [
  'Why does a new connection cost time before anything loads?',
  'What makes a browser trust a website?',
  'How does a shop remember me between two pages?',
  'My model is great in training and bad on new data. What went wrong?',
  'Can a computer learn from examples nobody has labelled?',
  'How long should I boil an egg?',
];

const { chunks } = await readNotes(at('../../site/notes'));
const passages = [];
for (const { id, file, text } of chunks) passages.push({ id, file, text, vector: await embed(text) });

const presets = [];
for (const question of QUESTIONS) {
  const vector = await embed(question);
  const best = rankBySimilarity(vector, passages)[0];
  console.log(best.similarity.toFixed(2), question, '->', best.text.slice(0, 70));
  presets.push({ question, vector });
}

// The page marks the closest sentence in each result, so sentences need vectors as well.
const sentences = {};
for (const { text } of passages) for (const s of text.split(/(?<=[.!?])\s+/)) sentences[s] ??= await embed(s);

const pack = (vector) => Buffer.from(Float32Array.from(vector).buffer).toString('base64');
const packed = (list) => list.map((item) => ({ ...item, vector: pack(item.vector) }));
await fs.writeFile(at('../../docs/data.json'), JSON.stringify({
  topK: config.topK,
  minSimilarity: config.minSimilarity,
  passages: packed(passages),
  presets: packed(presets),
  sentences: Object.fromEntries(Object.entries(sentences).map(([text, vector]) => [text, pack(vector)])),
}));
for (const file of ['chunk.js', 'retrieve.js']) await fs.copyFile(at(`../src/${file}`), at(`../../docs/${file}`));
console.log(`${passages.length} passages, ${Object.keys(sentences).length} sentences`);
