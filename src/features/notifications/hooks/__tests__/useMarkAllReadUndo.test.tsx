import { act, renderHook } from '@testing-library/react-native';
import { AppState } from 'react-native';

import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import {
  MARK_ALL_READ_UNDO_MS,
  useMarkAllReadUndo,
} from '@/features/notifications/hooks/useMarkAllReadUndo';

function notification(id: string, isRead: boolean): MobileNotification {
  return {
    advisory: null,
    assignmentUuid: null,
    cachedAt: '2026-11-29T00:00:00.000Z',
    caseUuid: null,
    content: null,
    createdAt: '2026-11-29T00:00:00.000Z',
    eventType: 'office_review_completed',
    id,
    isRead,
    message: 'm',
    ownerIdentity: 'owner',
    readAt: null,
    referenceCode: null,
    title: id,
  };
}

const LIST = [notification('a', false), notification('b', false), notification('c', true)];

let appStateListener: ((state: string) => void) | null = null;

describe('useMarkAllReadUndo', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    appStateListener = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation(((
      _type: string,
      listener: (state: string) => void,
    ) => {
      appStateListener = listener;
      return { remove: jest.fn() };
    }) as never);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('shows rows read at once but sends the call only after 5 seconds', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );
    expect(result.current.unreadCount).toBe(2);

    await act(async () => result.current.start());
    expect(result.current.unreadCount).toBe(0);
    expect(result.current.undoable).toBe(true);
    expect(markAllRead).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS - 1);
    });
    expect(markAllRead).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(markAllRead).toHaveBeenCalledTimes(1);
    expect(result.current.undoable).toBe(false);
  });

  it('Undo cancels the call and restores the previous state', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );

    await act(async () => result.current.start());
    await act(async () => result.current.undo());
    expect(result.current.unreadCount).toBe(2);
    expect(result.current.undoable).toBe(false);

    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS * 2);
    });
    expect(markAllRead).not.toHaveBeenCalled();
  });

  it('sends the call immediately when the app goes to the background', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );

    await act(async () => result.current.start());
    await act(async () => appStateListener?.('background'));
    expect(markAllRead).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS * 2);
    });
    expect(markAllRead).toHaveBeenCalledTimes(1);
  });

  it('sends the call immediately when the owner unmounts', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result, unmount } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );

    await act(async () => result.current.start());
    await unmount();
    expect(markAllRead).toHaveBeenCalledTimes(1);
  });

  it('does not send anything on unmount after Undo', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result, unmount } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );

    await act(async () => result.current.start());
    await act(async () => result.current.undo());
    await unmount();
    expect(markAllRead).not.toHaveBeenCalled();
  });

  it('puts the rows back to unread when the call fails to change anything', async () => {
    // The owner reports its own error and leaves the list unread.
    const markAllRead = jest.fn(async () => undefined);
    const { result } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );

    await act(async () => result.current.start());
    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS);
    });
    expect(markAllRead).toHaveBeenCalledTimes(1);
    expect(result.current.unreadCount).toBe(2);
  });

  it('does nothing when every update is already read', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: [notification('c', true)] }),
    );

    await act(async () => result.current.start());
    expect(result.current.undoable).toBe(false);
    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS);
    });
    expect(markAllRead).not.toHaveBeenCalled();
  });

  it('sends the checkpoint captured when mark-all started, not a later one', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result, rerender } = await renderHook(
      ({ before }: { before: string }) =>
        useMarkAllReadUndo({ markAllRead, notifications: LIST, snapshotBefore: before }),
      { initialProps: { before: '2026-11-29T00:00:00.000Z' } },
    );

    await act(async () => result.current.start());
    // A refresh during the Undo window moves the checkpoint on; the call must not follow it.
    await rerender({ before: '2026-11-29T00:00:04.000Z' });
    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS);
    });

    expect(markAllRead).toHaveBeenCalledWith({ before: '2026-11-29T00:00:00.000Z' });
  });

  it('sends no options at all when there is no checkpoint', async () => {
    const markAllRead = jest.fn(async () => undefined);
    const { result } = await renderHook(() =>
      useMarkAllReadUndo({ markAllRead, notifications: LIST }),
    );
    await act(async () => result.current.start());
    await act(async () => {
      jest.advanceTimersByTime(MARK_ALL_READ_UNDO_MS);
    });
    expect(markAllRead).toHaveBeenCalledWith(undefined);
  });
});
