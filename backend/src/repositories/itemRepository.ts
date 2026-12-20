import { randomUUID } from 'node:crypto';
import type { Database } from '../db/database.js';

export type SourceType = 'note' | 'url';
export type ItemStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface Item {
  id: string;
  sourceType: SourceType;
  title: string;
  sourceUrl: string | null;
  rawInput: string;
  content: string | null;
  status: ItemStatus;
  error: string | null;
  chunkCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface NewItem {
  sourceType: SourceType;
  title: string;
  sourceUrl: string | null;
  rawInput: string;
}

interface ItemRow {
  id: string;
  source_type: SourceType;
  title: string;
  source_url: string | null;
  raw_input: string;
  content: string | null;
  status: ItemStatus;
  error: string | null;
  chunk_count: number;
  created_at: string;
  updated_at: string;
}

const toItem = (row: ItemRow): Item => ({
  id: row.id,
  sourceType: row.source_type,
  title: row.title,
  sourceUrl: row.source_url,
  rawInput: row.raw_input,
  content: row.content,
  status: row.status,
  error: row.error,
  chunkCount: row.chunk_count,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const now = () => new Date().toISOString();

export class ItemRepository {
  constructor(private readonly db: Database) {}

  create(input: NewItem): Item {
    const id = randomUUID();
    const timestamp = now();
    this.db
      .prepare(
        `INSERT INTO items (id, source_type, title, source_url, raw_input, status, created_at, updated_at)
         VALUES (:id, :sourceType, :title, :sourceUrl, :rawInput, 'pending', :timestamp, :timestamp)`,
      )
      .run({ id, ...input, timestamp });
    return this.findById(id)!;
  }

  findById(id: string): Item | undefined {
    const row = this.db.prepare('SELECT * FROM items WHERE id = ?').get(id) as ItemRow | undefined;
    return row && toItem(row);
  }

  list(limit: number, offset: number): Item[] {
    const rows = this.db
      .prepare('SELECT * FROM items ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?')
      .all(limit, offset) as unknown as ItemRow[];
    return rows.map(toItem);
  }

  count(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS total FROM items').get() as { total: number };
    return row.total;
  }

  findIdsByStatus(statuses: ItemStatus[]): string[] {
    if (statuses.length === 0) return [];
    const placeholders = statuses.map(() => '?').join(', ');
    const rows = this.db
      .prepare(`SELECT id FROM items WHERE status IN (${placeholders}) ORDER BY created_at ASC`)
      .all(...statuses) as unknown as Array<{ id: string }>;
    return rows.map((row) => row.id);
  }

  markProcessing(id: string): void {
    this.db
      .prepare(`UPDATE items SET status = 'processing', error = NULL, updated_at = ? WHERE id = ?`)
      .run(now(), id);
  }

  markReady(id: string, result: { title: string; content: string; chunkCount: number }): void {
    this.db
      .prepare(
        `UPDATE items SET status = 'ready', error = NULL, title = :title, content = :content,
           chunk_count = :chunkCount, updated_at = :timestamp
         WHERE id = :id`,
      )
      .run({ id, ...result, timestamp: now() });
  }

  markFailed(id: string, error: string): void {
    this.db
      .prepare(`UPDATE items SET status = 'failed', error = ?, updated_at = ? WHERE id = ?`)
      .run(error, now(), id);
  }

  /** Returns false when the item did not exist. Chunks are removed by ON DELETE CASCADE. */
  delete(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM items WHERE id = ?').run(id).changes) > 0;
  }
}
