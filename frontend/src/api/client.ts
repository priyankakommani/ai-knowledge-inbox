import type { IngestRequest, ItemSummary, QueryResult } from '../types';

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

interface ErrorDetail {
  path: string;
  message: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details: ErrorDetail[] = [],
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new ApiError('Cannot reach the API. Is the backend running?', 0, 'NETWORK_ERROR');
  }

  if (response.status === 204) return undefined as T;
  const body = await response.json().catch(() => null);
  if (!response.ok) {
    const error = body?.error;
    throw new ApiError(
      error?.message ?? `Request failed with HTTP ${response.status}`,
      response.status,
      error?.code ?? 'UNKNOWN_ERROR',
      error?.details,
      error?.requestId,
    );
  }
  return body as T;
}

export const api = {
  listItems: (signal?: AbortSignal) =>
    request<{ data: ItemSummary[]; meta: { total: number; limit: number; offset: number } }>('/items?limit=100', { signal }),

  ingest: (body: IngestRequest) =>
    request<{ data: ItemSummary }>('/ingest', { method: 'POST', body: JSON.stringify(body) }),

  deleteItem: (id: string) => request<void>(`/items/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  query: (question: string, signal?: AbortSignal) =>
    request<{ data: QueryResult }>('/query', { method: 'POST', body: JSON.stringify({ question }), signal }),
};

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** One readable line for the UI, including field-level validation messages when present. */
export function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    return error.details.length > 0 ? error.details.map((d) => d.message).join(' · ') : error.message;
  }
  return error instanceof Error ? error.message : 'Something went wrong';
}
