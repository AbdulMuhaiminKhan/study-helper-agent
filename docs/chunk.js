export const CHUNK_SIZE = 800;
export const CHUNK_OVERLAP = 150;

/**
 * Splits pages into overlapping chunks of whole sentences.
 * Returns [{ text, pageStart, pageEnd }]. A sentence longer than chunkSize is
 * split between words, so no chunk is ever longer than chunkSize.
 */
export function chunkPages(pages, { chunkSize = CHUNK_SIZE, overlap = CHUNK_OVERLAP } = {}) {
  if (overlap >= chunkSize) throw new Error('overlap must be smaller than chunkSize');

  const units = pages.flatMap(({ page, text }) =>
    splitSentences(text)
      .flatMap((sentence) => splitLong(sentence, chunkSize))
      .map((sentence) => ({ page, text: sentence })),
  );

  const chunks = [];
  let current = [];
  const length = (parts) => parts.reduce((sum, part) => sum + part.text.length + 1, -1);
  const flush = () => {
    chunks.push({
      text: current.map((part) => part.text).join(' '),
      pageStart: current[0].page,
      pageEnd: current.at(-1).page,
    });
  };

  for (const unit of units) {
    if (current.length && length([...current, unit]) > chunkSize) {
      flush();
      const tail = [];
      for (const part of current.toReversed()) {
        if (length([part, ...tail]) > overlap) break;
        tail.unshift(part);
      }
      current = length([...tail, unit]) > chunkSize ? [] : tail;
    }
    current.push(unit);
  }
  if (current.length) flush();
  return chunks;
}

function splitSentences(text) {
  return text
    .split(/\n\s*\n|(?<=[.!?])\s+/)
    .map((sentence) => sentence.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function splitLong(sentence, limit) {
  const parts = [];
  let rest = sentence;
  while (rest.length > limit) {
    const space = rest.lastIndexOf(' ', limit);
    const cut = space > 0 ? space : limit;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).trimStart();
  }
  if (rest) parts.push(rest);
  return parts;
}
