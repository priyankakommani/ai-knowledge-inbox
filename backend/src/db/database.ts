import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Database = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS items (
  id           TEXT PRIMARY KEY,
  source_type  TEXT NOT NULL CHECK (source_type IN ('note', 'url')),
  title        TEXT NOT NULL,
  source_url   TEXT,
  raw_input    TEXT NOT NULL,              -- exactly what the user submitted (note text or URL)
  content      TEXT,                       -- extracted, normalised text that gets chunked
  status       TEXT NOT NULL CHECK (status IN ('pending', 'processing', 'ready', 'failed')),
  error        TEXT,
  chunk_count  INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_created_at ON items (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_items_status ON items (status);

CREATE TABLE IF NOT EXISTS chunks (
  id               TEXT PRIMARY KEY,
  item_id          TEXT NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  position         INTEGER NOT NULL,
  text             TEXT NOT NULL,
  embedding        BLOB NOT NULL,          -- Float32Array bytes
  embedding_model  TEXT NOT NULL,          -- vectors from different models are not comparable
  UNIQUE (item_id, position)
);
CREATE INDEX IF NOT EXISTS idx_chunks_item ON chunks (item_id);
CREATE INDEX IF NOT EXISTS idx_chunks_model ON chunks (embedding_model);
`;

export function openDatabase(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  return db;
}

/** Runs `fn` atomically. node:sqlite has no transaction helper, so we manage BEGIN/COMMIT ourselves. */
export function withTransaction<T>(db: Database, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
