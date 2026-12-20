import { describe, expect, it } from 'vitest';
import { InMemoryVectorIndex } from '../src/vector/vectorIndex.js';

const v = (...values: number[]) => Float32Array.from(values);

describe('InMemoryVectorIndex', () => {
  it('ranks by cosine similarity regardless of vector magnitude', () => {
    const index = new InMemoryVectorIndex();
    index.upsert('a', 'item-1', v(1, 0, 0));
    index.upsert('b', 'item-2', v(10, 10, 0)); // 45° away, large magnitude
    index.upsert('c', 'item-3', v(0, 0, 1));

    const hits = index.search(v(1, 0, 0), 3);
    expect(hits.map((h) => h.chunkId)).toEqual(['a', 'b', 'c']);
    expect(hits[0]!.score).toBeCloseTo(1);
    expect(hits[1]!.score).toBeCloseTo(Math.SQRT1_2);
  });

  it('applies k and the minimum score', () => {
    const index = new InMemoryVectorIndex();
    index.upsert('a', 'item-1', v(1, 0));
    index.upsert('b', 'item-1', v(0.9, 0.1));
    index.upsert('c', 'item-2', v(0, 1));

    expect(index.search(v(1, 0), 1).map((h) => h.chunkId)).toEqual(['a']);
    expect(index.search(v(1, 0), 10, 0.5).map((h) => h.chunkId)).toEqual(['a', 'b']);
  });

  it('removes every chunk of an item', () => {
    const index = new InMemoryVectorIndex();
    index.upsert('a', 'item-1', v(1, 0));
    index.upsert('b', 'item-1', v(1, 1));
    index.upsert('c', 'item-2', v(0, 1));

    index.removeItem('item-1');
    expect(index.size).toBe(1);
    expect(index.search(v(1, 0), 10).map((h) => h.itemId)).toEqual(['item-2']);
  });

  it('ignores vectors with a different dimension (e.g. from another embedding model)', () => {
    const index = new InMemoryVectorIndex();
    index.upsert('a', 'item-1', v(1, 0, 0));
    expect(index.search(v(1, 0), 5)).toEqual([]);
  });
});
