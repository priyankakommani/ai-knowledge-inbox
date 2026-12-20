import { describe, expect, it } from 'vitest';
import { chunkText, normalizeText } from '../src/services/chunker.js';

const options = { chunkSize: 120, overlap: 40 };
const sentence = (i: number) => `Sentence number ${i} talks about topic ${i}.`;

describe('chunkText', () => {
  it('returns nothing for blank input', () => {
    expect(chunkText('  \n\n ', options)).toEqual([]);
  });

  it('keeps short text as a single chunk', () => {
    expect(chunkText('A short note.', options)).toEqual(['A short note.']);
  });

  it('never exceeds the chunk size and never splits a sentence', () => {
    const text = Array.from({ length: 30 }, (_, i) => sentence(i)).join(' ');
    const chunks = chunkText(text, options);
    expect(chunks.length).toBeGreaterThan(5);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(options.chunkSize);
      expect(chunk).toMatch(/^Sentence number \d+/);
      expect(chunk).toMatch(/\.$/);
    }
  });

  it('carries trailing sentences into the next chunk as overlap', () => {
    const text = Array.from({ length: 12 }, (_, i) => sentence(i)).join(' ');
    const chunks = chunkText(text, options);
    for (let i = 1; i < chunks.length; i++) {
      const lastSentenceOfPrevious = chunks[i - 1]!.match(/Sentence number \d+ talks about topic \d+\.$/)![0];
      expect(chunks[i]!.startsWith(lastSentenceOfPrevious)).toBe(true);
    }
  });

  it('prefers to break at paragraph boundaries once a chunk is reasonably full', () => {
    const paragraphA = 'Alpha one is here. Alpha two is here. Alpha three is here.'; // 58 chars
    const paragraphB = 'Beta one is here. Beta two is here.';
    const chunks = chunkText(`${paragraphA}\n\n${paragraphB}`, { chunkSize: 90, overlap: 0 });
    expect(chunks).toEqual([paragraphA, paragraphB]);
  });

  it('hard-splits a sentence longer than the chunk size', () => {
    const chunks = chunkText('x'.repeat(300), { chunkSize: 100, overlap: 10 });
    expect(chunks).toHaveLength(3);
    expect(chunks.every((c) => c.length <= 100)).toBe(true);
  });

  it('rejects overlap >= chunkSize', () => {
    expect(() => chunkText('text', { chunkSize: 100, overlap: 100 })).toThrow(RangeError);
  });
});

describe('normalizeText', () => {
  it('collapses whitespace but keeps paragraph breaks', () => {
    expect(normalizeText('  Hello\t  world \r\n\r\n\r\n\nNext   para  ')).toBe('Hello world\n\nNext para');
  });
});
