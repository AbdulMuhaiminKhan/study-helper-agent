/** Ranks chunks by cosine similarity to the query. All vectors must have length 1. */
export function rankBySimilarity(queryVector, chunks) {
  return chunks
    .map((chunk) => ({ ...chunk, similarity: dot(queryVector, chunk.vector) }))
    .sort((a, b) => b.similarity - a.similarity);
}

function dot(a, b) {
  if (a.length !== b.length) throw new Error(`Vector sizes differ: ${a.length} and ${b.length}.`);
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

const FOLLOW_UP_CHUNKS = 3;

/**
 * Finds the chunks that could answer the question, or [] when even the best
 * one is below minSimilarity.
 *
 * A follow-up such as "why use it?" means little on its own. When there is a
 * previous question, the best few chunks for both questions together are added
 * after the chunks found for this question alone.
 */
export async function retrieve({ question, previousQuestion, chunks, embedder, topK, minSimilarity }) {
  const search = async (text, limit) => {
    const ranked = rankBySimilarity(await embedder.embedQuery(text), chunks);
    return ranked.length && ranked[0].similarity >= minSimilarity ? ranked.slice(0, limit) : [];
  };
  const found = await search(question, topK);
  if (!previousQuestion) return found;

  const ids = new Set(found.map(({ id }) => id));
  const inContext = await search(`${previousQuestion} ${question}`, FOLLOW_UP_CHUNKS);
  return [...found, ...inContext.filter(({ id }) => !ids.has(id))];
}
