import fs from 'node:fs/promises';
import path from 'node:path';
import { PDFParse } from 'pdf-parse';

export const SUPPORTED_EXTENSIONS = ['.pdf', '.txt', '.md'];

/**
 * Reads a file as a list of pages: [{ page, text }].
 * Text files have no pages, so they come back as one entry with page null.
 */
export async function extractPages(filePath) {
  if (path.extname(filePath).toLowerCase() !== '.pdf') {
    return [{ page: null, text: await fs.readFile(filePath, 'utf-8') }];
  }

  const parser = new PDFParse({ data: await fs.readFile(filePath) });
  try {
    const { pages } = await parser.getText();
    return stripRunningLines(pages.map(({ num, text }) => ({ page: num, text })));
  } finally {
    await parser.destroy();
  }
}

const EDGE_LINES = 2;

/**
 * Removes headers and footers: lines in the first or last two of a page that
 * repeat on most pages once numbers are ignored, such as "Page 12  Course title".
 */
export function stripRunningLines(pages) {
  if (pages.length < 4) return pages;

  const normalise = (line) => line.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
  const split = pages.map(({ page, text }) => {
    const lines = text.split('\n');
    const filled = lines.flatMap((line, i) => (line.trim() ? [i] : []));
    const edges = new Set([...filled.slice(0, EDGE_LINES), ...filled.slice(-EDGE_LINES)]);
    return { page, lines, edges };
  });

  const counts = new Map();
  for (const { lines, edges } of split) {
    for (const line of new Set([...edges].map((i) => normalise(lines[i])))) {
      counts.set(line, (counts.get(line) ?? 0) + 1);
    }
  }
  const isRunning = (line) => counts.get(normalise(line)) > pages.length / 2;

  return split.map(({ page, lines, edges }) => ({
    page,
    text: lines.filter((line, i) => !(edges.has(i) && isRunning(line))).join('\n'),
  }));
}
