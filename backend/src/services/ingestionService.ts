import type { EmbeddingProvider } from '../ai/types.js';
import { type Database, withTransaction } from '../db/database.js';
import { AppError, notFound } from '../errors.js';
import type { JobQueue } from '../jobs/jobQueue.js';
import type { Logger } from '../logger.js';
import type { ChunkRepository } from '../repositories/chunkRepository.js';
import type { Item, ItemRepository } from '../repositories/itemRepository.js';
import type { InMemoryVectorIndex } from '../vector/vectorIndex.js';
import { type ChunkOptions, chunkText, normalizeText } from './chunker.js';
import type { UrlFetcher } from './urlFetcher.js';

export type IngestInput = { type: 'note'; content: string; title?: string } | { type: 'url'; url: string };

export interface IngestionDeps {
  db: Database;
  items: ItemRepository;
  chunks: ChunkRepository;
  vectorIndex: InMemoryVectorIndex;
  embedder: EmbeddingProvider;
  urlFetcher: UrlFetcher;
  queue: JobQueue;
  chunkOptions: ChunkOptions;
  logger: Logger;
}

const MAX_TITLE_LENGTH = 80;

/**
 * Ingestion is asynchronous: `submit` stores the item as `pending` and returns immediately (HTTP 202);
 * a background job then fetches → chunks → embeds → indexes it and moves it to `ready` or `failed`.
 */
export class IngestionService {
  constructor(private readonly deps: IngestionDeps) {}

  submit(input: IngestInput): Item {
    const item =
      input.type === 'note'
        ? this.deps.items.create({
            sourceType: 'note',
            title: input.title ?? deriveNoteTitle(input.content),
            sourceUrl: null,
            rawInput: input.content,
          })
        : this.deps.items.create({
            sourceType: 'url',
            title: new URL(input.url).hostname, // replaced by the page title once fetched
            sourceUrl: input.url,
            rawInput: input.url,
          });
    this.deps.logger.info({ itemId: item.id, sourceType: item.sourceType }, 'item accepted for ingestion');
    this.schedule(item.id);
    return item;
  }

  /** Re-enqueues items left pending/processing by a previous crash or restart. */
  resumeUnfinished(): number {
    const ids = this.deps.items.findIdsByStatus(['pending', 'processing']);
    ids.forEach((id) => this.schedule(id));
    return ids.length;
  }

  delete(itemId: string): void {
    if (!this.deps.items.delete(itemId)) throw notFound('Item');
    this.deps.vectorIndex.removeItem(itemId);
    this.deps.logger.info({ itemId }, 'item deleted');
  }

  private schedule(itemId: string): void {
    this.deps.queue.enqueue(`ingest:${itemId}`, () => this.process(itemId));
  }

  private async process(itemId: string): Promise<void> {
    const { db, items, chunks, vectorIndex, embedder, chunkOptions } = this.deps;
    const log = this.deps.logger.child({ itemId });
    const startedAt = performance.now();
    const elapsed = () => Math.round(performance.now() - startedAt);

    const item = items.findById(itemId);
    if (!item) return log.info('item was deleted before processing; skipping');
    items.markProcessing(itemId);

    try {
      const { title, content } = await this.extract(item);
      if (!content) {
        throw new AppError(422, 'EMPTY_CONTENT', item.sourceType === 'url' ? 'No readable text was found at this URL' : 'The note is empty');
      }

      const pieces = chunkText(content, chunkOptions);
      const vectors = await embedder.embed(pieces);

      // Chunks and the status flip commit together, so an item is never "ready" with missing vectors.
      const stored = withTransaction(db, () => {
        if (!items.findById(itemId)) return null; // deleted while we were awaiting the network
        const saved = chunks.replaceForItem(
          itemId,
          pieces.map((text, i) => ({ text, embedding: vectors[i]! })),
          embedder.model,
        );
        items.markReady(itemId, { title, content, chunkCount: saved.length });
        return saved;
      });
      if (!stored) return log.info('item was deleted during processing; discarding result');

      vectorIndex.removeItem(itemId);
      for (const chunk of stored) vectorIndex.upsert(chunk.id, itemId, chunk.embedding);
      log.info({ chunkCount: stored.length, contentChars: content.length, durationMs: elapsed() }, 'item ingested');
    } catch (error) {
      const message = error instanceof AppError ? error.message : 'Unexpected error while processing this item';
      log.error({ err: error, durationMs: elapsed() }, 'ingestion failed');
      items.markFailed(itemId, message);
    }
  }

  private async extract(item: Item): Promise<{ title: string; content: string }> {
    if (item.sourceType === 'url') {
      const page = await this.deps.urlFetcher.fetchPage(item.sourceUrl!);
      return { title: page.title, content: normalizeText(page.text) };
    }
    return { title: item.title, content: normalizeText(item.rawInput) };
  }
}

export function deriveNoteTitle(content: string): string {
  const firstLine = content.trim().split('\n')[0]!.trim();
  return firstLine.length > MAX_TITLE_LENGTH ? `${firstLine.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…` : firstLine;
}
