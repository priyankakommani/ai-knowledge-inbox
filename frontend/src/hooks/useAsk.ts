import { useCallback, useEffect, useRef, useState } from 'react';
import { api, describeError, isAbortError } from '../api/client';
import type { QueryResult } from '../types';

export type AskState =
  | { status: 'idle' }
  | { status: 'loading'; question: string }
  | { status: 'success'; question: string; result: QueryResult }
  | { status: 'error'; question: string; error: string };

/** Runs a question against the API. A new question cancels the previous in-flight one. */
export function useAsk() {
  const [state, setState] = useState<AskState>({ status: 'idle' });
  const inFlight = useRef<AbortController | null>(null);

  useEffect(() => () => inFlight.current?.abort(), []);

  const ask = useCallback(async (question: string) => {
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;

    setState({ status: 'loading', question });
    try {
      const { data } = await api.query(question, controller.signal);
      setState({ status: 'success', question, result: data });
    } catch (error) {
      if (!isAbortError(error)) setState({ status: 'error', question, error: describeError(error) });
    }
  }, []);

  return { state, ask };
}
