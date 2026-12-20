// Mirrors the API response shapes (backend/src/http/serializers.ts and services/queryService.ts).

export type SourceType = 'note' | 'url';
export type ItemStatus = 'pending' | 'processing' | 'ready' | 'failed';

export interface ItemSummary {
  id: string;
  sourceType: SourceType;
  title: string;
  sourceUrl: string | null;
  status: ItemStatus;
  error: string | null;
  chunkCount: number;
  preview: string;
  createdAt: string;
  updatedAt: string;
}

export type IngestRequest = { type: 'note'; content: string; title?: string } | { type: 'url'; url: string };

export interface QuerySource {
  ref: number;
  itemId: string;
  chunkId: string;
  title: string;
  sourceType: SourceType;
  sourceUrl: string | null;
  snippet: string;
  score: number;
  cited: boolean;
}

export interface QueryResult {
  answer: string;
  sources: QuerySource[];
  meta: { retrievedChunks: number; embeddingModel: string; chatModel: string | null; latencyMs: number };
}
