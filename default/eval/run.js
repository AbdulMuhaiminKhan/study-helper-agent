// Measures how often search finds the passage that answers a question.
//
//   npm run eval              print the results
//   npm run eval -- --check   also exit with an error if held-out results fall below FLOOR
//
// Settings were chosen on the "tune" questions only. The "test" questions are
// held out: look at them to report results, not to pick settings.
import 'dotenv/config';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';
import { createEmbedder } from '../src/embed.js';
import { extractPages } from '../src/extract.js';
import { readNotes } from '../src/ingest.js';
import { rankBySimilarity } from '../src/retrieve.js';
import { baselineChunks, rankByWordOverlap } from './baseline.js';

const FLOOR = { found: 0.7, coveredRefused: 0.1 };
const NOTES_DIR = fileURLToPath(new URL('../lecture_notes/', import.meta.url));
const BASELINE_TOP_K = 3;

const squash = (text) => text.replace(/\s+/g, ' ');
const percent = (n, total) => `${n}/${total} (${Math.round((100 * n) / total)}%)`;

/** Position of the first chunk holding an evidence phrase, from 1, or Infinity. */
function rankOfAnswer(ranked, evidence) {
  const index = ranked.findIndex(({ text }) => evidence.some((phrase) => squash(text).includes(squash(phrase))));
  return index === -1 ? Infinity : index + 1;
}

const config = loadConfig();
const embedder = await createEmbedder(config);
const questions = JSON.parse(await fs.readFile(new URL('./questions.json', import.meta.url), 'utf-8'));

const { chunks } = await readNotes(NOTES_DIR);
const vectors = await embedder.embedDocuments(chunks.map((chunk) => chunk.text));
chunks.forEach((chunk, i) => { chunk.vector = vectors[i]; });

const oldChunks = [];
for (const file of [...new Set(chunks.map((chunk) => chunk.file))]) {
  const pages = await extractPages(NOTES_DIR + file);
  oldChunks.push(...baselineChunks(pages.map(({ text }) => text).join('\n\n')).map((text) => ({ text })));
}

for (const { question, evidence } of questions) {
  if (evidence.length && rankOfAnswer(chunks, evidence) === Infinity) {
    throw new Error(`No chunk contains the evidence for "${question}". Fix eval/questions.json or the chunking.`);
  }
}

const results = [];
for (const { question, evidence, ...rest } of questions) {
  const ranked = rankBySimilarity(await embedder.embedQuery(question), chunks);
  results.push({
    ...rest,
    question,
    top: ranked[0].similarity,
    refused: ranked[0].similarity < config.minSimilarity,
    rank: rankOfAnswer(ranked, evidence),
    oldRank: rankOfAnswer(rankByWordOverlap(question, oldChunks), evidence),
  });
}

function report(split) {
  const rows = results.filter((row) => row.split === split);
  const covered = rows.filter((row) => row.style !== 'uncovered');
  const uncovered = rows.filter((row) => row.style === 'uncovered');
  const within = (list, key, k) => percent(list.filter((row) => row[key] <= k).length, list.length);

  console.log(`\n${split === 'tune' ? 'Tuning questions' : 'Held-out questions'}`);
  console.table(
    Object.fromEntries(
      [['all', covered], ...['direct', 'paraphrase'].map((s) => [s, covered.filter((row) => row.style === s)])].map(
        ([label, list]) => [
          label,
          {
            'old, top 3': within(list, 'oldRank', BASELINE_TOP_K),
            'new, top 1': within(list, 'rank', 1),
            'new, top 3': within(list, 'rank', 3),
            [`new, top ${config.topK}`]: within(list, 'rank', config.topK),
          },
        ],
      ),
    ),
  );
  const coveredRefused = covered.filter((row) => row.refused).length;
  console.log(`Similarity cut-off ${config.minSimilarity}:`);
  console.log(`  uncovered questions stopped before Gemini: ${percent(uncovered.filter((row) => row.refused).length, uncovered.length)}`);
  console.log(`  covered questions wrongly stopped:         ${percent(coveredRefused, covered.length)}`);
  for (const row of covered.filter((r) => r.rank > config.topK || r.refused)) {
    console.log(`  missed: "${row.question}" (answer at rank ${row.rank}, best similarity ${row.top.toFixed(2)})`);
  }
  return {
    found: covered.filter((row) => row.rank <= config.topK && !row.refused).length / covered.length,
    coveredRefused: coveredRefused / covered.length,
  };
}

console.log(`${embedder.id}, ${chunks.length} chunks (old chunking: ${oldChunks.length})`);
report('tune');
const heldOut = report('test');

if (process.argv.includes('--check')) {
  const ok = heldOut.found >= FLOOR.found && heldOut.coveredRefused <= FLOOR.coveredRefused;
  console.log(`\nCheck ${ok ? 'passed' : 'FAILED'}: found ${heldOut.found.toFixed(2)} (floor ${FLOOR.found}), wrongly stopped ${heldOut.coveredRefused.toFixed(2)} (limit ${FLOOR.coveredRefused})`);
  if (!ok) process.exitCode = 1;
}
