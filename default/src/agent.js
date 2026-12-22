import { answerQuestion } from './answer.js';
import { retrieve } from './retrieve.js';

const HISTORY_TURNS = 3;

/**
 * Loads the index and returns { ask }. ask(question) searches the notes,
 * answers from what it found, and remembers the last few turns.
 */
export async function createAgent({ store, embedder, client, model, topK, minSimilarity }) {
  const index = await store.loadIndex();
  if (!index?.chunks.length) throw new Error('No notes have been ingested yet. Run: npm run ingest');
  if (index.embedderId !== embedder.id) {
    throw new Error(`The notes were ingested with ${index.embedderId}, but the current setting is ${embedder.id}. Run: npm run ingest`);
  }

  let history = [];
  return {
    chunkCount: index.chunks.length,
    async ask(question) {
      const found = await retrieve({
        question,
        previousQuestion: history.at(-1)?.question,
        chunks: index.chunks,
        embedder,
        topK,
        minSimilarity,
      });
      const answer = await answerQuestion({ client, model, question, chunks: found, history });
      if (!answer.refused) history = [...history, { question, answer: answer.text }].slice(-HISTORY_TURNS);
      let historyError = null;
      try {
        await store.addInteraction({
          question,
          response: answer.text,
          refused: answer.refused,
          sources: answer.sources.map(({ chunk }) => chunk.id),
        });
      } catch (error) {
        historyError = error; // the answer is still good, so don't lose it
      }
      return { ...answer, found, historyError };
    },
  };
}
