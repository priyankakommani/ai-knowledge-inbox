import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database.js';
import type { SourceType } from './itemRepository.js';

export interface StoredChunk {
  id: string;
  itemId: string;
  position: number;
  text: string;
  embedding: Float32Array;
}

/** A chunk joined with the metadata of the item it came from — what retrieval hands to the LLM. */
export interface RetrievedChunk {
  id: string;
  itemId: string;
  position: number;
  text: string;
  title: string;
  sourceType: SourceType;
  sourceUrl: string | null;
}

interface ChunkRow {
  id: string;
  item_id: string;
  position: number;
  text: string;
  embedding: Uint8Array;
}

const toBlob = (vector: Float32Array) => new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength);

// Copy into a fresh, aligned buffer: the blob's underlying buffer may not be 4-byte aligned.
const fromBlob = (blob: Uint8Array) =>
  new Float32Array(blob.buffer.slice(blob.byteOffset, blob.byteOffset + blob.byteLength));

export class ChunkRepository {
  constructor(private readonly db: Database) {}

  /** Replaces all chunks of an item. Call inside a transaction together with the item status update. */
  replaceForItem(itemId: string, chunks: Array<{ text: string; embedding: Float32Array }>, model: string): StoredChunk[] {
    this.db.prepare('DELETE FROM chunks WHERE item_id = ?').run(itemId);
    const insert = this.db.prepare(
      `INSERT INTO chunks (id, item_id, position, text, embedding, embedding_model)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    return chunks.map(({ text, embedding }, position) => {
      const id = randomUUID();
      insert.run(id, itemId, position, text, toBlob(embedding), model);
      return { id, itemId, position, text, embedding };
    });
  }

  /** Loads every vector produced by `model`; used to hydrate the in-memory index at startup. */
  loadAllForModel(model: string): StoredChunk[] {
    const rows = this.db
      .prepare('SELECT id, item_id, position, text, embedding FROM chunks WHERE embedding_model = ?')
      .all(model) as unknown as ChunkRow[];
    return rows.map((row) => ({
      id: row.id,
      itemId: row.item_id,
      position: row.position,
      text: row.text,
      embedding: fromBlob(row.embedding),
    }));
  }

  findWithItemsByIds(ids: string[]): RetrievedChunk[] {
    if (ids.length === 0) return [];
    const placeholders = ids.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT c.id, c.item_id, c.position, c.text, i.title, i.source_type, i.source_url
         FROM chunks c JOIN items i ON i.id = c.item_id
         WHERE c.id IN (${placeholders})`,
      )
      .all(...ids) as unknown as Array<Omit<ChunkRow, 'embedding'> & { title: string; source_type: SourceType; source_url: string | null }>;
    return rows.map((row) => ({
      id: row.id,
      itemId: row.item_id,
      position: row.position,
      text: row.text,
      title: row.title,
      sourceType: row.source_type,
      sourceUrl: row.source_url,
    }));
  }
}
