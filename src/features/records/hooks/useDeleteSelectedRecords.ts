import { useCallback, useState } from 'react';

import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useToast } from '@/components/ui/Toast';
import type { RecordDeleteCopy } from '@/constants/copy';
import { deleteUnsentScans } from '@/features/records/data/unsentScanDeletion';

/**
 * Confirm-then-delete for ticked records. Only the signed-in person's own
 * unsent scans and draft reports are ever removed; the data layer re-checks the
 * rule, so a stale or tampered selection is refused instead of deleted.
 */
export function useDeleteSelectedRecords(
  ownerIdentity: string | null,
  copy: RecordDeleteCopy,
  onDeleted: (deletedIds: string[]) => void,
) {
  const database = useCaneGuardDatabase();
  const { showToast } = useToast();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const ask = useCallback(() => setConfirming(true), []);
  const cancel = useCallback(() => {
    if (!busy) setConfirming(false);
  }, [busy]);

  const confirm = useCallback(
    (ids: readonly string[]) => {
      if (!ownerIdentity || busy || ids.length === 0) {
        return;
      }
      setBusy(true);
      try {
        const result = deleteUnsentScans(database, ownerIdentity, [...ids]);
        setConfirming(false);
        if (result.refusedIds.length > 0) {
          showToast(
            copy.partlyDeleted(result.deletedIds.length, result.refusedIds.length),
            'error',
          );
        } else {
          showToast(copy.deleted(result.deletedIds.length), 'success');
        }
        onDeleted(result.deletedIds);
      } catch {
        showToast(copy.deleteFailed, 'error');
      } finally {
        setBusy(false);
      }
    },
    [busy, copy, database, onDeleted, ownerIdentity, showToast],
  );

  return { ask, busy, cancel, confirm, confirming };
}
