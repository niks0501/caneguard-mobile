import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';

import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

export const MARK_ALL_READ_UNDO_MS = 5000;

/**
 * Mark all read with a grace period. The rows turn read at once, but the real
 * mark-all call waits `delayMs` so Undo needs no extra endpoint. The call is
 * sent immediately when the app goes to the background or the owner unmounts.
 * If the call fails, the optimistic state is dropped and the rows show their
 * real (unread) state again; the underlying hook reports the read error.
 *
 * `snapshotBefore` is the server checkpoint of the list on screen. It is
 * captured when mark-all starts and handed to the call, so an item that
 * arrives during the Undo window is not marked read by a request sent after it.
 */
export function useMarkAllReadUndo({
  delayMs = MARK_ALL_READ_UNDO_MS,
  markAllRead,
  notifications,
  snapshotBefore = null,
}: {
  delayMs?: number;
  markAllRead: (options?: { before?: string | null }) => void | Promise<void>;
  notifications: MobileNotification[];
  snapshotBefore?: string | null;
}) {
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string> | null>(null);
  // True while Undo is on offer: the rows look read but the call is not sent.
  const [undoOpen, setUndoOpen] = useState(false);
  const pendingRef = useRef<ReadonlySet<string> | null>(null);
  const beforeRef = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  const markAllReadRef = useRef(markAllRead);
  useEffect(() => {
    markAllReadRef.current = markAllRead;
  }, [markAllRead]);

  const clearTimer = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const commit = useCallback(() => {
    clearTimer();
    if (mounted.current) setUndoOpen(false);
    if (!pendingRef.current) return;
    const before = beforeRef.current;
    void (async () => {
      try {
        await markAllReadRef.current(before ? { before } : undefined);
      } catch {
        // The owner reports its own read error; the rows fall back to real state.
      } finally {
        pendingRef.current = null;
        if (mounted.current) setPendingIds(null);
      }
    })();
  }, [clearTimer]);

  const start = useCallback(() => {
    // A second tap while one is waiting sends the first now.
    if (pendingRef.current) commit();
    const ids = new Set(
      notifications.filter((notification) => !notification.isRead).map((n) => n.id),
    );
    if (ids.size === 0) return;
    pendingRef.current = ids;
    beforeRef.current = snapshotBefore;
    setPendingIds(ids);
    setUndoOpen(true);
    timer.current = setTimeout(commit, delayMs);
  }, [commit, delayMs, notifications, snapshotBefore]);

  const undo = useCallback(() => {
    clearTimer();
    pendingRef.current = null;
    setPendingIds(null);
    setUndoOpen(false);
  }, [clearTimer]);

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState !== 'active') commit();
    });
    return () => {
      subscription.remove();
      // Closing the surface sends a waiting mark-all straight away.
      mounted.current = false;
      if (timer.current !== null) commit();
    };
  }, [commit]);

  const visible = useMemo(
    () =>
      pendingIds
        ? notifications.map((notification) =>
            pendingIds.has(notification.id) && !notification.isRead
              ? { ...notification, isRead: true }
              : notification,
          )
        : notifications,
    [notifications, pendingIds],
  );
  const unreadCount = useMemo(
    () => visible.reduce((total, notification) => total + (notification.isRead ? 0 : 1), 0),
    [visible],
  );

  return {
    notifications: visible,
    undoable: undoOpen,
    start,
    undo,
    unreadCount,
  };
}
