export interface VectorHit {
  chunkId: string;
  itemId: string;
  score: number;
}

interface Entry {
  itemId: string;
  vector: Float32Array;
}

/**
 * Exact (brute-force) cosine-similarity search over unit-normalised vectors held in memory.
 * SQLite is the source of truth; this index is rebuilt from it on startup and kept in sync on writes.
 * O(n·d) per query — a few ms for tens of thousands of chunks, which is plenty for a personal inbox.
 */
export class InMemoryVectorIndex {
  private readonly entries = new Map<string, Entry>();
  private readonly chunkIdsByItem = new Map<string, Set<string>>();

  get size(): number {
    return this.entries.size;
  }

  upsert(chunkId: string, itemId: string, vector: Float32Array): void {
    this.entries.set(chunkId, { itemId, vector: normalize(vector) });
    let chunkIds = this.chunkIdsByItem.get(itemId);
    if (!chunkIds) {
      chunkIds = new Set();
      this.chunkIdsByItem.set(itemId, chunkIds);
    }
    chunkIds.add(chunkId);
  }

  removeItem(itemId: string): void {
    for (const chunkId of this.chunkIdsByItem.get(itemId) ?? []) this.entries.delete(chunkId);
    this.chunkIdsByItem.delete(itemId);
  }

  /** Top-`k` chunks by cosine similarity, best first, dropping anything below `minScore`. */
  search(query: Float32Array, k: number, minScore = -1): VectorHit[] {
    if (k <= 0 || this.entries.size === 0) return [];
    const q = normalize(query);
    const hits: VectorHit[] = [];
    for (const [chunkId, { itemId, vector }] of this.entries) {
      if (vector.length !== q.length) continue;
      const score = dot(q, vector);
      if (score >= minScore) hits.push({ chunkId, itemId, score });
    }
    return hits.sort((a, b) => b.score - a.score).slice(0, k);
  }
}

export function normalize(vector: Float32Array): Float32Array {
  let sumOfSquares = 0;
  for (let i = 0; i < vector.length; i++) sumOfSquares += vector[i]! * vector[i]!;
  const norm = Math.sqrt(sumOfSquares);
  const out = new Float32Array(vector.length);
  if (norm === 0) return out;
  for (let i = 0; i < vector.length; i++) out[i] = vector[i]! / norm;
  return out;
}

export function dot(a: Float32Array, b: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i]! * b[i]!;
  return sum;
}
