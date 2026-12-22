import fs from 'node:fs/promises';
import path from 'node:path';
import { chunkPages } from './chunk.js';
import { extractPages, SUPPORTED_EXTENSIONS } from './extract.js';

/** Reads every supported file in notesDir and returns its chunks, without vectors. */
export async function readNotes(notesDir, log = () => {}) {
  await fs.mkdir(notesDir, { recursive: true });
  const files = (await fs.readdir(notesDir))
    .filter((file) => !file.startsWith('.') && SUPPORTED_EXTENSIONS.includes(path.extname(file).toLowerCase()))
    .sort();

  const chunks = [];
  const failed = [];
  for (const file of files) {
    try {
      const fileChunks = chunkPages(await extractPages(path.join(notesDir, file)));
      if (fileChunks.length === 0) throw new Error('no text found (a scanned PDF needs OCR first)');
      chunks.push(...fileChunks.map((chunk, i) => ({ id: `${file}:chunk_${i}`, file, ...chunk })));
      log(`  ${file}: ${fileChunks.length} chunks`);
    } catch (error) {
      failed.push(file);
      log(`  ${file}: skipped, ${error.message}`);
    }
  }
  return { chunks, failed };
}

/**
 * Rebuilds the index from notesDir. Chunks whose text is unchanged keep their
 * stored vector, so adding one lecture doesn't embed the others again.
 * The old index stays in place until the new one is ready.
 */
export async function ingest({ notesDir, embedder, store, log = () => {} }) {
  const { chunks, failed } = await readNotes(notesDir, log);
  if (chunks.length === 0) {
    throw new Error(`No readable notes in ${notesDir}. Add ${SUPPORTED_EXTENSIONS.join(', ')} files. The existing index was left as it was.`);
  }

  const previous = await store.loadIndex();
  const known = new Map(
    previous?.embedderId === embedder.id ? previous.chunks.map((chunk) => [chunk.text, chunk.vector]) : [],
  );
  const newTexts = [...new Set(chunks.map((chunk) => chunk.text))].filter((text) => !known.has(text));
  log(`Embedding ${newTexts.length} new chunks...`);
  const vectors = await embedder.embedDocuments(newTexts);
  newTexts.forEach((text, i) => known.set(text, vectors[i]));

  await store.saveIndex({
    embedderId: embedder.id,
    chunks: chunks.map((chunk) => ({ ...chunk, vector: known.get(chunk.text) })),
  });
  return { total: chunks.length, embedded: newTexts.length, failed };
}
