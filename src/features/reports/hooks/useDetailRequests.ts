import { useFocusEffect } from 'expo-router';
import { useCallback, useContext, useMemo, useState } from 'react';

import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { AuthContext } from '@/features/auth/providers/AuthProvider';
import {
  listDetailResponses,
  type DetailResponse,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import { listCachedDetailRequests } from '@/features/reports/data/fieldReportDetailRequestRepository';
import { selectUnansweredDetailRequests } from '@/features/reports/domain/detailRequestAttention';
import type { CachedDetailRequest } from '@/features/reports/domain/detailRequestTypes';
import { subscribeSyncRecords } from '@/features/sync/services/syncEvents';

const NONE_REQUESTS: CachedDetailRequest[] = [];
const NONE_RESPONSES: DetailResponse[] = [];

export interface DetailRequestsSnapshot {
  ready: boolean;
  requests: CachedDetailRequest[];
  responses: DetailResponse[];
  /** Open requests with no answer saved on this phone. */
  unanswered: CachedDetailRequest[];
}

/**
 * The signed-in owner's cached office requests and the answers saved for them.
 * Both are local rows: reload on focus and whenever local records change, so an
 * answered or withdrawn request leaves the card and the attention row at once.
 */
export function useDetailRequests(): DetailRequestsSnapshot {
  const database = useCaneGuardDatabase();
  const ownerIdentity = useContext(AuthContext)?.session?.user.uuid ?? null;
  const [snapshot, setSnapshot] = useState<{
    owner: string | null;
    requests: CachedDetailRequest[];
    responses: DetailResponse[];
  }>({ owner: null, requests: NONE_REQUESTS, responses: NONE_RESPONSES });

  useFocusEffect(
    useCallback(() => {
      if (!ownerIdentity || !database || database === EMPTY_DATABASE) return;
      let active = true;
      const load = () => {
        Promise.all([
          listCachedDetailRequests(database, ownerIdentity),
          listDetailResponses(database, ownerIdentity),
        ])
          .then(([requests, responses]) => {
            if (active) setSnapshot({ owner: ownerIdentity, requests, responses });
          })
          .catch(() => undefined);
      };
      load();
      const unsubscribe = subscribeSyncRecords(load);
      return () => {
        active = false;
        unsubscribe();
      };
    }, [database, ownerIdentity]),
  );

  const current = snapshot.owner === ownerIdentity && ownerIdentity !== null;
  const requests = current ? snapshot.requests : NONE_REQUESTS;
  const responses = current ? snapshot.responses : NONE_RESPONSES;
  const unanswered = useMemo(
    () => selectUnansweredDetailRequests(requests, responses),
    [requests, responses],
  );
  return { ready: current, requests, responses, unanswered };
}
