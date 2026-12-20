import { createOpenAIClient, OpenAIChatProvider, OpenAIEmbeddingProvider } from './ai/openaiProviders.js';
import type { ChatProvider, EmbeddingProvider } from './ai/types.js';
import type { Config } from './config.js';
import { openDatabase } from './db/database.js';
import { JobQueue } from './jobs/jobQueue.js';
import type { Logger } from './logger.js';
import { ChunkRepository } from './repositories/chunkRepository.js';
import { ItemRepository } from './repositories/itemRepository.js';
import { IngestionService } from './services/ingestionService.js';
import { QueryService } from './services/queryService.js';
import { HttpUrlFetcher, type UrlFetcher } from './services/urlFetcher.js';
import { InMemoryVectorIndex } from './vector/vectorIndex.js';

/** External dependencies that tests replace with fakes. */
export interface ContainerOverrides {
  embedder?: EmbeddingProvider;
  chat?: ChatProvider;
  urlFetcher?: UrlFetcher;
}

/** Composition root: the only place that knows how concrete classes are wired together. */
export function buildContainer(config: Config, logger: Logger, overrides: ContainerOverrides = {}) {
  const db = openDatabase(config.DATABASE_PATH);
  const items = new ItemRepository(db);
  const chunks = new ChunkRepository(db);

  const needsOpenAI = !overrides.embedder || !overrides.chat;
  const openai = needsOpenAI
    ? createOpenAIClient({ apiKey: config.OPENAI_API_KEY, baseURL: config.OPENAI_BASE_URL, timeoutMs: config.AI_TIMEOUT_MS })
    : null;
  const embedder = overrides.embedder ?? new OpenAIEmbeddingProvider(openai!, config.EMBEDDING_MODEL);
  const chat = overrides.chat ?? new OpenAIChatProvider(openai!, config.CHAT_MODEL);
  const urlFetcher =
    overrides.urlFetcher ??
    new HttpUrlFetcher({
      timeoutMs: config.URL_FETCH_TIMEOUT_MS,
      maxBytes: config.URL_MAX_BYTES,
      allowPrivateHosts: config.ALLOW_PRIVATE_URLS,
    });

  const vectorIndex = new InMemoryVectorIndex();
  const persisted = chunks.loadAllForModel(embedder.model);
  for (const chunk of persisted) vectorIndex.upsert(chunk.id, chunk.itemId, chunk.embedding);
  logger.info({ chunks: persisted.length, embeddingModel: embedder.model }, 'vector index hydrated from database');

  const queue = new JobQueue(config.INGEST_CONCURRENCY, logger);
  const ingestion = new IngestionService({
    db,
    items,
    chunks,
    vectorIndex,
    embedder,
    urlFetcher,
    queue,
    chunkOptions: { chunkSize: config.CHUNK_SIZE, overlap: config.CHUNK_OVERLAP },
    logger,
  });
  const query = new QueryService({
    embedder,
    chat,
    chunks,
    vectorIndex,
    defaultTopK: config.TOP_K,
    minScore: config.MIN_SCORE,
    logger,
  });

  return { db, items, vectorIndex, queue, ingestion, query, close: () => db.close() };
}

export type Container = ReturnType<typeof buildContainer>;
