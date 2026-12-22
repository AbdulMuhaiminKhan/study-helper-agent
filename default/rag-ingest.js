import 'dotenv/config';
import { loadConfig } from './src/config.js';
import { createEmbedder } from './src/embed.js';
import { ingest } from './src/ingest.js';
import { connectStore } from './src/store.js';

let store;
try {
  const config = loadConfig();
  store = await connectStore(config.redis);
  const embedder = await createEmbedder(config);
  console.log(`Reading notes from ${config.notesDir}`);
  const { total, embedded, failed } = await ingest({ notesDir: config.notesDir, embedder, store, log: console.log });
  console.log(`Done: ${total} chunks indexed, ${embedded} newly embedded with ${embedder.id}.`);
  if (failed.length) {
    console.error(`Not indexed: ${failed.join(', ')}`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error('Ingestion failed:', error.message);
  process.exitCode = 1;
} finally {
  await store?.close();
}
