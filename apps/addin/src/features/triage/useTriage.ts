// State hook for scan and apply: request lifecycle, results, active filter,
// per-message apply status, and errors.

import { useCallback, useMemo, useReducer, useRef } from 'react';
import type { Priority, ScanRequest, ScanResponse, TriageResult } from '#contracts';
import { type ApiClient, ApiClientError } from '../../api/client.ts';

export const TRIAGE_FILTERS = [
  'all',
  'critical',
  'needs_reply',
  'waiting_on_others',
  'review',
] as const;
export type TriageFilter = (typeof TRIAGE_FILTERS)[number];

export type ScanStatus = 'idle' | 'scanning' | 'ready' | 'error';
export type ApplyStatus = 'idle' | 'applying' | 'applied' | 'error';
export type ApplyState = { status: ApplyStatus; error?: ApiClientError };

/** Facts about the last successful scan, for the summary and status banner. */
export type ScanSummary = Pick<
  ScanResponse,
  'checked' | 'model' | 'questionSetVersion' | 'scannedAt'
> & {
  failed: number;
};

export type TriageState = {
  status: ScanStatus;
  results: TriageResult[];
  summary: ScanSummary | null;
  error: ApiClientError | null;
  filter: TriageFilter;
  applyStatus: Record<string, ApplyState>;
};

export function matchesFilter(result: TriageResult, filter: TriageFilter): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'critical':
      return result.priority === 'P1';
    case 'needs_reply':
      return result.replyState === 'needs_reply';
    case 'waiting_on_others':
      return result.replyState === 'waiting_on_others';
    case 'review':
      return result.review;
  }
}

export function filterResults(
  results: readonly TriageResult[],
  filter: TriageFilter,
): TriageResult[] {
  return results.filter((result) => matchesFilter(result, filter));
}

export function countByFilter(results: readonly TriageResult[]): Record<TriageFilter, number> {
  const counts: Record<TriageFilter, number> = {
    all: 0,
    critical: 0,
    needs_reply: 0,
    waiting_on_others: 0,
    review: 0,
  };
  for (const result of results) {
    for (const filter of TRIAGE_FILTERS) {
      if (matchesFilter(result, filter)) counts[filter] += 1;
    }
  }
  return counts;
}

export const INITIAL_TRIAGE_STATE: TriageState = {
  status: 'idle',
  results: [],
  summary: null,
  error: null,
  filter: 'all',
  applyStatus: {},
};

export type TriageAction =
  | { type: 'scan_started' }
  | { type: 'scan_succeeded'; response: ScanResponse }
  | { type: 'scan_failed'; error: ApiClientError }
  | { type: 'filter_changed'; filter: TriageFilter }
  | { type: 'apply_started'; messageId: string }
  | { type: 'apply_succeeded'; messageId: string; priority: Priority; categories: string[] }
  | { type: 'apply_failed'; messageId: string; error: ApiClientError };

export function triageReducer(state: TriageState, action: TriageAction): TriageState {
  switch (action.type) {
    case 'scan_started':
      return { ...state, status: 'scanning', error: null };
    case 'scan_succeeded': {
      const { results, errors, checked, model, questionSetVersion, scannedAt } = action.response;
      return {
        status: 'ready',
        results,
        summary: { checked, model, questionSetVersion, scannedAt, failed: errors.length },
        error: null,
        filter: 'all',
        applyStatus: {},
      };
    }
    case 'scan_failed':
      // Earlier results stay visible under the error banner.
      return { ...state, status: 'error', error: action.error };
    case 'filter_changed':
      return { ...state, filter: action.filter };
    case 'apply_started':
      return withApply(state, action.messageId, { status: 'applying' });
    case 'apply_succeeded': {
      if (!state.results.some((result) => result.messageId === action.messageId)) return state;
      return {
        ...withApply(state, action.messageId, { status: 'applied' }),
        results: state.results.map((result) =>
          result.messageId === action.messageId
            ? { ...result, priority: action.priority, categories: action.categories }
            : result,
        ),
      };
    }
    case 'apply_failed':
      return withApply(state, action.messageId, { status: 'error', error: action.error });
  }
}

function withApply(state: TriageState, messageId: string, apply: ApplyState): TriageState {
  // Ignore responses for messages a newer scan has replaced.
  if (!state.results.some((result) => result.messageId === messageId)) return state;
  return { ...state, applyStatus: { ...state.applyStatus, [messageId]: apply } };
}

function toClientError(error: unknown): ApiClientError {
  return error instanceof ApiClientError
    ? error
    : new ApiClientError('internal_error', 'Unexpected error', { cause: error });
}

export type UseTriageOptions = {
  /** Also flag P1 messages for follow-up when applying (user setting, Step 6). */
  flagP1?: boolean;
};

export function useTriage(client: ApiClient, options: UseTriageOptions = {}) {
  const [state, dispatch] = useReducer(triageReducer, INITIAL_TRIAGE_STATE);
  const { flagP1 = false } = options;

  const scanInFlight = useRef(false);

  const scan = useCallback(
    async (request: ScanRequest = {}) => {
      if (scanInFlight.current) return;
      scanInFlight.current = true;
      dispatch({ type: 'scan_started' });
      try {
        dispatch({ type: 'scan_succeeded', response: await client.scan(request) });
      } catch (error) {
        dispatch({ type: 'scan_failed', error: toClientError(error) });
      } finally {
        scanInFlight.current = false;
      }
    },
    [client],
  );

  const apply = useCallback(
    async (result: TriageResult, priority: Priority) => {
      const { messageId, replyState } = result;
      dispatch({ type: 'apply_started', messageId });
      try {
        const response = await client.apply({
          messageId,
          priority,
          replyState,
          flag: flagP1 && priority === 'P1',
        });
        dispatch({
          type: 'apply_succeeded',
          messageId,
          priority,
          categories: response.categories,
        });
      } catch (error) {
        dispatch({ type: 'apply_failed', messageId, error: toClientError(error) });
      }
    },
    [client, flagP1],
  );

  const setFilter = useCallback(
    (filter: TriageFilter) => dispatch({ type: 'filter_changed', filter }),
    [],
  );

  const counts = useMemo(() => countByFilter(state.results), [state.results]);
  const visibleResults = useMemo(
    () => filterResults(state.results, state.filter),
    [state.results, state.filter],
  );

  return { ...state, counts, visibleResults, scan, apply, setFilter };
}

export type Triage = ReturnType<typeof useTriage>;
