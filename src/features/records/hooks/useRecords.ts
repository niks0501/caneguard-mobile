import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { getStorageErrorMessage, toStorageError } from '@/database/errors';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  findScanRecordById,
  listScanCheckHistory,
  listScanRecords,
} from '@/features/records/data/scanRecordRepository';
import {
  MAX_RECORD_PAGE_SIZE,
  type ScanCheckHistoryItem,
  type ScanRecordDetails,
  type ScanRecordListItem,
  type ScanRecordQuery,
} from '@/features/records/domain/recordTypes';
import { useSyncRecordsRefresh } from '@/features/sync/hooks/useSyncRecordsRevision';
import {
  getOwnerMobileDataStore,
  isFresh,
  setOwnerTimeline,
  subscribeOwnerMobileData,
} from '@/features/mobile-data/data/mobileDataStore';

interface QueryState<T> {
  data: T;
  errorMessage: string | null;
  loading: boolean;
}

interface PaginatedQueryState {
  data: ScanRecordListItem[];
  errorMessage: string | null;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
}

export function useScanRecords(query: ScanRecordQuery) {
  const database = useCaneGuardDatabase();
  const { user } = useAuth();
  const submitterIdentity = user?.uuid;
  const canSeeFieldReports = user?.role === 'field_reporter';
  const readScope = submitterIdentity
    ? `${submitterIdentity}:${canSeeFieldReports ? 'reports' : 'scans'}`
    : null;
  const {
    barangay,
    hasFieldReport,
    limit,
    offset,
    predictedLabel,
    search,
    syncStatus,
  } = query;
  const dateFrom = query.dateRange?.from;
  const dateTo = query.dateRange?.to;
  const [state, setState] = useState<QueryState<ScanRecordListItem[]>>({
    data: [],
    errorMessage: null,
    loading: true,
  });
  const [dataOwnerIdentity, setDataOwnerIdentity] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!submitterIdentity) {
      setDataOwnerIdentity(null);
      setState({ data: [], errorMessage: null, loading: false });
      return;
    }
    setState((current) => ({ ...current, errorMessage: null, loading: true }));
    try {
      const data = await listScanRecords(database, {
        barangay,
        dateRange:
          dateFrom || dateTo
            ? {
                from: dateFrom,
                to: dateTo,
              }
            : undefined,
        hasFieldReport,
        limit,
        offset,
        predictedLabel,
        search,
        syncStatus,
      }, submitterIdentity, canSeeFieldReports);
      setDataOwnerIdentity(readScope);
      setState({ data, errorMessage: null, loading: false });
    } catch (error: unknown) {
      const storageError = toStorageError(
        error,
        'QUERY_FAILED',
        'Listing scan records failed.',
      );
      setDataOwnerIdentity(readScope);
      setState((current) => ({
        ...current,
        data: [],
        errorMessage: getStorageErrorMessage(storageError),
        loading: false,
      }));
    }
  }, [
    canSeeFieldReports,
    database,
    barangay,
    dateFrom,
    dateTo,
    hasFieldReport,
    limit,
    offset,
    predictedLabel,
    readScope,
    search,
    syncStatus,
    submitterIdentity,
  ]);
  useSyncRecordsRefresh(() => {
    void refresh();
  });

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const visibleState =
    dataOwnerIdentity === readScope
      ? state
      : { data: [], errorMessage: null, loading: true };

  return { ...visibleState, refresh };
}

export function useScanRecordDetails(id: string | null) {
  const database = useCaneGuardDatabase();
  const { user } = useAuth();
  const [state, setState] = useState<QueryState<ScanRecordDetails | null>>({
    data: null,
    errorMessage: null,
    loading: true,
  });
  const [dataOwnerIdentity, setDataOwnerIdentity] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!id) {
      setDataOwnerIdentity(user?.uuid ?? null);
      setState({
        data: null,
        errorMessage: 'This saved record link is invalid.',
        loading: false,
      });
      return;
    }

    setState((current) => ({ ...current, errorMessage: null, loading: true }));
    try {
      if (!user) {
        setDataOwnerIdentity(null);
        setState({
          data: null,
          errorMessage: 'Sign in before opening a saved record.',
          loading: false,
        });
        return;
      }
      const data = await findScanRecordById(database, id, user.uuid);
      setDataOwnerIdentity(user.uuid);
      setState({ data, errorMessage: null, loading: false });
    } catch (error: unknown) {
      const storageError = toStorageError(
        error,
        'QUERY_FAILED',
        'Reading a scan record failed.',
      );
      setDataOwnerIdentity(user?.uuid ?? null);
      setState({
        data: null,
        errorMessage: getStorageErrorMessage(storageError),
        loading: false,
      });
    }
  }, [database, id, user]);
  useSyncRecordsRefresh(() => {
    void refresh();
  });

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  const visibleState =
    dataOwnerIdentity === (user?.uuid ?? null)
      ? state
      : { data: null, errorMessage: null, loading: true };

  return { ...visibleState, refresh };
}

/** The first check and its follow-ups for a saved scan, oldest first. */
export function useScanCheckHistory(id: string | null, enabled: boolean) {
  const database = useCaneGuardDatabase();
  const { user } = useAuth();
  const ownerIdentity = user?.uuid ?? null;
  const [history, setHistory] = useState<ScanCheckHistoryItem[]>([]);

  const refresh = useCallback(async () => {
    if (!enabled || !id || !ownerIdentity) {
      setHistory([]);
      return;
    }
    try {
      setHistory(await listScanCheckHistory(database, id, ownerIdentity));
    } catch {
      // The history is a secondary view; the record itself reports its own errors.
      setHistory([]);
    }
  }, [database, enabled, id, ownerIdentity]);
  useSyncRecordsRefresh(() => {
    void refresh();
  });

  useFocusEffect(
    useCallback(() => {
      void refresh();
    }, [refresh]),
  );

  return history;
}

export function usePaginatedScanRecords(
  query: Omit<ScanRecordQuery, 'limit' | 'offset'>,
  pageSize: number,
) {
  const database = useCaneGuardDatabase();
  const { user } = useAuth();
  const submitterIdentity = user?.uuid;
  const canSeeFieldReports = user?.role === 'field_reporter';
  const readScope = submitterIdentity
    ? `${submitterIdentity}:${canSeeFieldReports ? 'reports' : 'scans'}`
    : null;
  const {
    barangay,
    hasFieldReport,
    predictedLabel,
    search,
    syncStatus,
  } = query;
  const recordIds = query.recordIds;
  const searchPredictedLabels = query.searchPredictedLabels;
  const recordIdsKey = recordIds ? recordIds.join(',') : null;
  const searchLabelsKey = searchPredictedLabels ? searchPredictedLabels.join(',') : null;
  const dateFrom = query.dateRange?.from;
  const dateTo = query.dateRange?.to;
  const normalizedPageSize = Math.min(
    Math.max(Math.trunc(pageSize), 1),
    MAX_RECORD_PAGE_SIZE,
  );
  const loadMoreInFlight = useRef<Promise<boolean> | null>(null);
  const requestId = useRef(0);
  const [dataOwnerIdentity, setDataOwnerIdentity] = useState<string | null>(null);
  const ownerStore =
    submitterIdentity && database !== EMPTY_DATABASE
      ? getOwnerMobileDataStore(database, submitterIdentity)
      : null;
  const [, setStoreRevision] = useState(0);
  const timelineKey = JSON.stringify({
    barangay,
    dateFrom,
    dateTo,
    fieldReportsVisible: canSeeFieldReports,
    hasFieldReport,
    normalizedPageSize,
    predictedLabel,
    recordIdsKey,
    search,
    searchLabelsKey,
    syncStatus,
  });

  useEffect(() => {
    if (!ownerStore) return;
    return subscribeOwnerMobileData(ownerStore, () => setStoreRevision((value) => value + 1));
  }, [ownerStore]);

  const [state, setState] = useState<PaginatedQueryState>({
    data: [],
    errorMessage: null,
    hasMore: true,
    loading: true,
    loadingMore: false,
  });

  const loadPage = useCallback(
    async (offset: number, append: boolean, force = false): Promise<boolean> => {
      const currentRequestId = ++requestId.current;
      if (!submitterIdentity) {
        setDataOwnerIdentity(null);
        setState({
          data: [],
          errorMessage: null,
          hasMore: false,
          loading: false,
          loadingMore: false,
        });
        return false;
      }
      const cached = ownerStore?.timeline.get(timelineKey);
      if (!append && !force && isFresh(cached)) {
        setDataOwnerIdentity(readScope);
        setState({
          data: cached?.data ?? [],
          errorMessage: null,
          hasMore: cached?.hasMore ?? false,
          loading: false,
          loadingMore: false,
        });
        return true;
      }

      setState((current) => ({
        ...current,
        data: append ? current.data : [],
        errorMessage: null,
        hasMore: append ? current.hasMore : true,
        loading: !append,
        loadingMore: append,
      }));

      try {
        const page = await listScanRecords(database, {
          barangay,
          dateRange:
            dateFrom || dateTo
              ? {
                  from: dateFrom,
                  to: dateTo,
                }
              : undefined,
          hasFieldReport,
          limit: normalizedPageSize,
          offset,
          predictedLabel,
          recordIds,
          search,
          searchPredictedLabels,
          syncStatus,
        }, submitterIdentity, canSeeFieldReports);

        if (requestId.current !== currentRequestId) {
          return false;
        }
        setDataOwnerIdentity(readScope);

        const nextData = append ? [...(ownerStore?.timeline.get(timelineKey)?.data ?? []), ...page] : page;
        const hasMore = page.length === normalizedPageSize;
        if (ownerStore) {
          setOwnerTimeline(ownerStore, timelineKey, nextData, hasMore);
        }
        setState({
          data: nextData,
          errorMessage: null,
          hasMore,
          loading: false,
          loadingMore: false,
        });
        return true;
      } catch (error: unknown) {
        if (requestId.current !== currentRequestId) {
          return false;
        }

        const storageError = toStorageError(
          error,
          'QUERY_FAILED',
          'Listing scan records failed.',
        );
        setDataOwnerIdentity(readScope);
        setState((current) => ({
          ...current,
          errorMessage: getStorageErrorMessage(storageError),
          loading: false,
          loadingMore: false,
        }));
        return false;
      }
    },
    // recordIds / searchPredictedLabels are keyed by recordIdsKey / searchLabelsKey: the arrays are rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      canSeeFieldReports,
      database,
      barangay,
      dateFrom,
      dateTo,
      hasFieldReport,
      normalizedPageSize,
      predictedLabel,
      readScope,
      recordIdsKey,
      search,
      searchLabelsKey,
      syncStatus,
      submitterIdentity,
      ownerStore,
      timelineKey,
    ],
  );

  const refresh = useCallback(
    (options?: { force?: boolean }) => loadPage(0, false, options?.force !== false),
    [loadPage],
  );
  useSyncRecordsRefresh(() => {
    void refresh({ force: true });
  });
  const loadMore = useCallback(() => {
    if (loadMoreInFlight.current) {
      return loadMoreInFlight.current;
    }
    if (state.loading || state.loadingMore || !state.hasMore) {
      return Promise.resolve(false);
    }
    const request: Promise<boolean> = loadPage(state.data.length, true).finally(() => {
      if (loadMoreInFlight.current === request) {
        loadMoreInFlight.current = null;
      }
    });
    loadMoreInFlight.current = request;
    return request;
  }, [
    loadPage,
    state.data.length,
    state.hasMore,
    state.loading,
    state.loadingMore,
  ]);

  useFocusEffect(
    useCallback(() => {
      void refresh({ force: false });
      return () => {
        requestId.current += 1;
      };
    }, [refresh]),
  );

  const visibleState =
    dataOwnerIdentity === readScope
      ? state
      : {
          ...state,
          data: [],
          errorMessage: null,
          hasMore: true,
          loading: true,
          loadingMore: false,
        };

  return { ...visibleState, loadMore, refresh };
}
