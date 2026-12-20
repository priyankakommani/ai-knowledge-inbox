/**
 * Chunking strategy: sentence-aware greedy packing with overlap.
 *
 * - Text is split into paragraphs, then sentences. Sentences are the atomic unit, so a chunk never
 *   cuts a thought in half (only pathological sentences longer than `chunkSize` are hard-split on words).
 * - Sentences are packed greedily up to `chunkSize` characters (~200 tokens at the default 800), small
 *   enough that one chunk is about one idea (precise retrieval), large enough to carry its own context.
 * - When a chunk is already reasonably full and a new paragraph begins, we close the chunk early:
 *   paragraph boundaries are the author's own topic boundaries.
 * - Each new chunk starts with the trailing sentences of the previous one (up to `overlap` chars), so
 *   facts spanning a boundary are still retrievable from either side.
 *
 * Sizes are in characters rather than tokens: no tokenizer dependency, and accurate enough for English.
 */

export interface ChunkOptions {
  chunkSize: number;
  overlap: number;
}

interface Unit {
  text: string;
  startsParagraph: boolean;
}

const SENTENCE_BOUNDARY = /(?<=[.!?。！？])\s+(?=\S)/u;
const PARAGRAPH_BREAK_FILL_RATIO = 0.6;

/** Canonical whitespace: unix newlines, single spaces, at most one blank line between paragraphs. */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t\f\v\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function chunkText(text: string, { chunkSize, overlap }: ChunkOptions): string[] {
  if (chunkSize <= 0 || overlap < 0 || overlap >= chunkSize) {
    throw new RangeError('chunkText requires chunkSize > overlap >= 0');
  }

  const chunks: string[] = [];
  let window: string[] = [];

  for (const unit of splitIntoUnits(normalizeText(text), chunkSize)) {
    const currentLength = joinedLength(window);
    const wouldOverflow = currentLength + (window.length > 0 ? 1 : 0) + unit.text.length > chunkSize;
    const isNaturalBreak = unit.startsParagraph && currentLength >= chunkSize * PARAGRAPH_BREAK_FILL_RATIO;

    if (window.length > 0 && (wouldOverflow || isNaturalBreak)) {
      chunks.push(window.join(' '));
      window = takeTail(window, overlap);
      // Drop carried-over sentences if they would push the next chunk past the size limit.
      while (window.length > 0 && joinedLength(window) + 1 + unit.text.length > chunkSize) window.shift();
    }
    window.push(unit.text);
  }

  if (window.length > 0) chunks.push(window.join(' '));
  return chunks;
}

function splitIntoUnits(text: string, maxLength: number): Unit[] {
  if (!text) return [];
  return text.split(/\n{2,}/).flatMap((paragraph) => {
    const flattened = paragraph.replace(/\n/g, ' ').trim();
    if (!flattened) return [];
    return flattened
      .split(SENTENCE_BOUNDARY)
      .flatMap((sentence) => hardSplit(sentence.trim(), maxLength))
      .filter(Boolean)
      .map((sentence, index) => ({ text: sentence, startsParagraph: index === 0 }));
  });
}

/** Splits an over-long sentence on word boundaries (and over-long "words", e.g. base64, by characters). */
function hardSplit(sentence: string, maxLength: number): string[] {
  if (sentence.length <= maxLength) return [sentence];
  const pieces: string[] = [];
  let current = '';
  for (const word of sentence.split(' ')) {
    if (word.length > maxLength) {
      if (current) pieces.push(current);
      current = '';
      for (let i = 0; i < word.length; i += maxLength) pieces.push(word.slice(i, i + maxLength));
    } else if (current && current.length + 1 + word.length > maxLength) {
      pieces.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

function takeTail(parts: string[], budget: number): string[] {
  const tail: string[] = [];
  let used = 0;
  for (let i = parts.length - 1; i >= 0; i--) {
    const cost = parts[i]!.length + (tail.length > 0 ? 1 : 0);
    if (used + cost > budget) break;
    tail.unshift(parts[i]!);
    used += cost;
  }
  return tail;
}

function joinedLength(parts: string[]): number {
  return parts.reduce((total, part) => total + part.length, 0) + Math.max(parts.length - 1, 0);
}
