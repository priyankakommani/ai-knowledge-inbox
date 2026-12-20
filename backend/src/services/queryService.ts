import { buildRagMessages, extractCitations } from '../ai/prompts.js';
import type { ChatProvider, EmbeddingProvider } from '../ai/types.js';
import type { Logger } from '../logger.js';
import type { ChunkRepository, RetrievedChunk } from '../repositories/chunkRepository.js';
import type { SourceType } from '../repositories/itemRepository.js';
import type { InMemoryVectorIndex, VectorHit } from '../vector/vectorIndex.js';

export interface QuerySource {
  /** The number the answer uses to cite this source, e.g. [1]. */
  ref: number;
  itemId: string;
  chunkId: string;
  title: string;
  sourceType: SourceType;
  sourceUrl: string | null;
  snippet: string;
  score: number;
  /** Whether the model actually cited this source in its answer. */
  cited: boolean;
}

export interface QueryResult {
  answer: string;
  sources: QuerySource[];
  meta: {
    retrievedChunks: number;
    embeddingModel: string;
    chatModel: string | null;
    latencyMs: number;
  };
}

export interface QueryDeps {
  embedder: EmbeddingProvider;
  chat: ChatProvider;
  chunks: ChunkRepository;
  vectorIndex: InMemoryVectorIndex;
  defaultTopK: number;
  minScore: number;
  logger: Logger;
}

export const NO_MATCH_ANSWER = "I couldn't find anything in your saved content that answers this question.";

export class QueryService {
  constructor(private readonly deps: QueryDeps) {}

  async answer(question: string, topK = this.deps.defaultTopK): Promise<QueryResult> {
    const { embedder, chat, vectorIndex, minScore, logger } = this.deps;
    const startedAt = performance.now();

    const [queryVector] = await embedder.embed([question]);
    const retrieved = this.hydrate(vectorIndex.search(queryVector!, topK, minScore));

    // Nothing relevant: answer honestly without spending an LLM call (and without inviting a hallucination).
    if (retrieved.length === 0) {
      logger.info({ retrievedChunks: 0 }, 'query had no relevant context');
      return this.result(NO_MATCH_ANSWER, [], null, startedAt);
    }

    const answer = await chat.complete(
      buildRagMessages(question, retrieved.map((chunk, i) => ({ ref: i + 1, title: chunk.title, text: chunk.text }))),
    );
    const cited = extractCitations(answer);
    const sources = retrieved.map((chunk, i) => ({
      ref: i + 1,
      itemId: chunk.itemId,
      chunkId: chunk.id,
      title: chunk.title,
      sourceType: chunk.sourceType,
      sourceUrl: chunk.sourceUrl,
      snippet: chunk.text,
      score: Number(chunk.score.toFixed(4)),
      cited: cited.has(i + 1),
    }));

    const result = this.result(answer, sources, chat.model, startedAt);
    logger.info(
      { retrievedChunks: sources.length, citedSources: cited.size, topScore: sources[0]!.score, latencyMs: result.meta.latencyMs },
      'query answered',
    );
    return result;
  }

  /** Joins vector hits with chunk text + item metadata, preserving rank order. */
  private hydrate(hits: VectorHit[]): Array<RetrievedChunk & { score: number }> {
    const byId = new Map(this.deps.chunks.findWithItemsByIds(hits.map((hit) => hit.chunkId)).map((c) => [c.id, c]));
    return hits.flatMap((hit) => {
      const chunk = byId.get(hit.chunkId);
      return chunk ? [{ ...chunk, score: hit.score }] : [];
    });
  }

  private result(answer: string, sources: QuerySource[], chatModel: string | null, startedAt: number): QueryResult {
    return {
      answer,
      sources,
      meta: {
        retrievedChunks: sources.length,
        embeddingModel: this.deps.embedder.model,
        chatModel,
        latencyMs: Math.round(performance.now() - startedAt),
      },
    };
  }
}
