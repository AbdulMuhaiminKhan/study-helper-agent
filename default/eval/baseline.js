// Retrieval as version 1 did it, kept only to measure the new search against.

export function baselineChunks(text, chunkSize = 500) {
  const chunks = [];
  let currentChunk = '';
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if ((currentChunk + sentence).length > chunkSize) {
      if (currentChunk) chunks.push(currentChunk.trim());
      currentChunk = sentence;
    } else {
      currentChunk += (currentChunk ? ' ' : '') + sentence;
    }
  }
  if (currentChunk) chunks.push(currentChunk.trim());
  return chunks;
}

export function wordOverlap(question, text) {
  const questionWords = question.toLowerCase().split(/\s+/);
  const textWords = text.toLowerCase().split(/\s+/);
  const matches = questionWords.filter((word) => textWords.some((w) => w.includes(word) || word.includes(w)));
  return matches.length / Math.max(questionWords.length, 1);
}

export function rankByWordOverlap(question, chunks) {
  return chunks
    .map((chunk) => ({ ...chunk, similarity: wordOverlap(question, chunk.text) }))
    .sort((a, b) => b.similarity - a.similarity);
}
