import { useCallback, useEffect, useRef, useState } from 'react';

import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

export const ARCHIVE_UNDO_MS = 5000;

/**
 * Archive with an Undo snackbar. Archiving is applied at once (the items leave
 * the list and the counts); Undo within `delayMs` sends the opposite change.
 * Archiving again while the snackbar is up makes the earlier archive final and
 * offers Undo for the new one only.
 */
export function useArchiveUndo({
  archive,
  delayMs = ARCHIVE_UNDO_MS,
  unarchive,
}: {
  archive: (notificationId: string) => void | Promise<void>;
  delayMs?: number;
  unarchive: (notificationId: string) => void | Promise<void>;
}) {
  const [archivedIds, setArchivedIds] = useState<string[] | null>(null);
  const idsRef = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const archiveItems = useCallback(
    (items: MobileNotification[]) => {
      if (items.length === 0) return;
      clearTimer();
      const ids = items.map((item) => item.id);
      idsRef.current = ids;
      for (const id of ids) void archive(id);
      setArchivedIds(ids);
      timer.current = setTimeout(() => {
        timer.current = null;
        setArchivedIds(null);
      }, delayMs);
    },
    [archive, clearTimer, delayMs],
  );

  const undo = useCallback(() => {
    clearTimer();
    const ids = idsRef.current;
    idsRef.current = [];
    setArchivedIds(null);
    for (const id of ids) void unarchive(id);
  }, [clearTimer, unarchive]);

  useEffect(() => clearTimer, [clearTimer]);

  return { archiveItems, undo, undoable: archivedIds !== null };
}
