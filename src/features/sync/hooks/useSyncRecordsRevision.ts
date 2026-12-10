import { useEffect, useSyncExternalStore } from 'react';

import {
  getSyncRecordsRevision,
  subscribeSyncRecords,
} from '@/features/sync/services/syncEvents';

export function useSyncRecordsRevision(): number {
  // A hidden screen drops its subscription; the store read catches up on changes made meanwhile.
  return useSyncExternalStore(subscribeSyncRecords, getSyncRecordsRevision);
}

export function useSyncRecordsRefresh(refresh: () => void): void {
  useEffect(
    () =>
      subscribeSyncRecords(() => {
        refresh();
      }),
    [refresh],
  );
}
