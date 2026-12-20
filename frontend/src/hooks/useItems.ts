import { useCallback, useEffect, useState } from 'react';
import { api, describeError, isAbortError } from '../api/client';
import type { IngestRequest, ItemSummary } from '../types';

const POLL_INTERVAL_MS = 2000;

/**
 * Owns the saved-items list. Ingestion is asynchronous on the server, so while any item is still
 * pending/processing we poll until it settles; polling stops as soon as everything is ready/failed.
 */
export function useItems() {
  const [items, setItems] = useState<ItemSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const response = await api.listItems(signal);
      setItems(response.data);
      setError(null);
    } catch (err) {
      if (!isAbortError(err)) setError(describeError(err));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void refresh(controller.signal);
    return () => controller.abort();
  }, [refresh]);

  const hasInFlightItems = items.some((item) => item.status === 'pending' || item.status === 'processing');
  useEffect(() => {
    if (!hasInFlightItems) return;
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [hasInFlightItems, refresh]);

  const addItem = useCallback(async (input: IngestRequest) => {
    const { data } = await api.ingest(input);
    setItems((previous) => [data, ...previous]);
    return data;
  }, []);

  const removeItem = useCallback(async (id: string) => {
    await api.deleteItem(id);
    setItems((previous) => previous.filter((item) => item.id !== id));
  }, []);

  return { items, loading, error, addItem, removeItem };
}
