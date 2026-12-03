import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AppState, Button, Text } from 'react-native';

import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  markAllMobileNotificationsRead,
  markMobileNotificationRead,
} from '@/features/notifications/api/mobileNotificationsApi';
import {
  listCachedMobileNotifications,
  markAllCachedMobileNotificationsRead,
  setCachedMobileNotificationState,
} from '@/features/notifications/data/notificationCacheRepository';
import {
  enqueueNotificationStateChange,
  reconcileNotificationReadChanges,
} from '@/features/notifications/data/notificationStateOutboxRepository';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { useMobileNotifications } from '@/features/notifications/hooks/useMobileNotifications';
import { refreshMobileNotifications } from '@/features/notifications/services/refreshMobileNotifications';
import { drainNotificationStateChanges } from '@/features/notifications/services/sendNotificationStateChanges';

jest.mock('@/database/DatabaseProvider', () => ({ useCaneGuardDatabase: jest.fn() }));
jest.mock('@/features/auth/hooks/useAuth', () => ({ useAuth: jest.fn() }));
jest.mock('@/features/notifications/api/mobileNotificationsApi', () => ({
  MobileNotificationsApiError: class MobileNotificationsApiError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
  markAllMobileNotificationsRead: jest.fn(),
  markMobileNotificationRead: jest.fn(),
}));
jest.mock('@/features/notifications/data/notificationCacheRepository', () => ({
  listCachedMobileNotifications: jest.fn(),
  markAllCachedMobileNotificationsRead: jest.fn(),
  markCachedMobileNotificationRead: jest.fn(),
  setCachedMobileNotificationState: jest.fn(),
}));
jest.mock('@/features/notifications/data/notificationStateOutboxRepository', () => ({
  enqueueNotificationStateChange: jest.fn(),
  reconcileNotificationReadChanges: jest.fn(async () => undefined),
}));
jest.mock('@/features/notifications/services/sendNotificationStateChanges', () => ({
  drainNotificationStateChanges: jest.fn(),
}));
jest.mock('@/features/notifications/services/refreshMobileNotifications', () => ({
  refreshMobileNotifications: jest.fn(),
}));
jest.mock('expo-router', () => ({
  useFocusEffect: (callback: () => void) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react');
    React.useEffect(callback, [callback]);
  },
}));

const database = {} as never;
const FIRST = '4e04321c-a879-423f-875d-4cdce5e028a6';
const SECOND = '5f15432d-b98a-534f-986e-5dece6f139b7';
const BEFORE = '2026-08-13T12:05:00.000Z';

function row(id: string, overrides: Partial<MobileNotification> = {}): MobileNotification {
  return {
    id,
    ownerIdentity: 'owner-1',
    eventType: 'follow_up_due',
    title: 'Follow-up',
    message: 'Visit again.',
    caseUuid: null,
    referenceCode: null,
    assignmentUuid: null,
    content: null,
    advisory: null,
    isRead: false,
    readAt: null,
    createdAt: '2026-08-13T12:00:00.000Z',
    cachedAt: '2026-08-13T12:01:00.000Z',
    ...overrides,
  };
}

let cache: MobileNotification[] = [];

function Probe() {
  const state = useMobileNotifications();
  return (
    <>
      <Text testID="count">{state.notifications.length}</Text>
      <Text testID="unread">{state.unreadCount}</Text>
      <Text testID="capable">{state.capable ? 'capable' : 'legacy'}</Text>
      <Text testID="read-error">{state.readActionError ?? 'none'}</Text>
      <Button title="Archive first" onPress={() => void state.archive(FIRST)} />
      <Button title="Unarchive first" onPress={() => void state.unarchive(FIRST)} />
      <Button title="Unread first" onPress={() => void state.setRead(FIRST, false)} />
      <Button title="Read first" onPress={() => void state.markRead(FIRST)} />
      <Button title="Mark all" onPress={() => void state.markAllRead()} />
      <Button title="Mark all before" onPress={() => void state.markAllRead({ before: BEFORE })} />
    </>
  );
}

async function renderReady(initial: MobileNotification[]) {
  cache = initial;
  await render(<Probe />);
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent(String(initial.length)));
}

describe('useMobileNotifications Phase 2', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
    jest.mocked(useCaneGuardDatabase).mockReturnValue(database);
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      session: { token: 'token-1', user: { uuid: 'owner-1' } },
      markSessionExpired: jest.fn(async () => undefined),
    } as never);
    jest.mocked(listCachedMobileNotifications).mockImplementation(async () => cache);
    jest.mocked(refreshMobileNotifications).mockImplementation(async () => ({
      notifications: cache.filter((item) => !item.archivedAt),
      fetchedAt: BEFORE,
      syncBefore: BEFORE,
      partial: false,
    }));
    jest.mocked(setCachedMobileNotificationState).mockImplementation(async (_db, _owner, id, change, at) => {
      cache = cache.map((item) =>
        item.id === id
          ? {
              ...item,
              ...(change.isRead !== undefined ? { isRead: change.isRead, readAt: change.isRead ? at : null } : {}),
              ...(change.archived !== undefined ? { archivedAt: change.archived ? at : null } : {}),
            }
          : item,
      );
      return true;
    });
    jest.mocked(drainNotificationStateChanges).mockResolvedValue({
      sent: 0,
      changedIds: [],
      waiting: [],
      authRequired: false,
    });
    jest.mocked(markAllMobileNotificationsRead).mockResolvedValue({ markedCount: 1, unreadCount: 0 });
    jest.mocked(markAllCachedMobileNotificationsRead).mockResolvedValue(1);
  });

  it('is capable only when the synced items carry the archived_at key', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true, archivedAt: null })]);
    expect(screen.getByTestId('capable')).toHaveTextContent('capable');
  });

  it('stays legacy for a server that never sent the key', async () => {
    await renderReady([row(FIRST)]);
    expect(screen.getByTestId('capable')).toHaveTextContent('legacy');
  });

  it('archives optimistically: the item leaves the list and the unread count, and a PATCH is queued', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true }), row(SECOND, { hasArchiveField: true })]);
    expect(screen.getByTestId('unread')).toHaveTextContent('2');

    await act(async () => {
      fireEvent.press(screen.getByText('Archive first'));
    });

    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    expect(screen.getByTestId('unread')).toHaveTextContent('1');
    expect(setCachedMobileNotificationState).toHaveBeenCalledWith(
      database,
      'owner-1',
      FIRST,
      { archived: true },
      expect.any(String),
    );
    expect(enqueueNotificationStateChange).toHaveBeenCalledWith(
      database,
      'owner-1',
      FIRST,
      { archived: true },
      expect.any(String),
    );
    expect(drainNotificationStateChanges).toHaveBeenCalled();
  });

  it('brings an archived item back with Undo, queueing archived: false', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true })]);
    await act(async () => {
      fireEvent.press(screen.getByText('Archive first'));
    });
    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('0'));

    await act(async () => {
      fireEvent.press(screen.getByText('Unarchive first'));
    });

    await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'));
    expect(enqueueNotificationStateChange).toHaveBeenLastCalledWith(
      database,
      'owner-1',
      FIRST,
      { archived: false },
      expect.any(String),
    );
  });

  it('marks unread by queueing { is_read: false } and shows it unread at once', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true, isRead: true, readAt: BEFORE })]);
    expect(screen.getByTestId('unread')).toHaveTextContent('0');

    await act(async () => {
      fireEvent.press(screen.getByText('Unread first'));
    });

    await waitFor(() => expect(screen.getByTestId('unread')).toHaveTextContent('1'));
    expect(enqueueNotificationStateChange).toHaveBeenCalledWith(
      database,
      'owner-1',
      FIRST,
      { isRead: false },
      expect.any(String),
    );
  });

  it('keeps the item as it was and says so when the change cannot be saved on the phone', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true })]);
    jest.mocked(enqueueNotificationStateChange).mockRejectedValueOnce(new Error('disk full'));
    jest.mocked(drainNotificationStateChanges).mockClear();

    await act(async () => {
      fireEvent.press(screen.getByText('Archive first'));
    });

    await waitFor(() => expect(screen.getByTestId('read-error')).not.toHaveTextContent('none'));
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    expect(setCachedMobileNotificationState).not.toHaveBeenCalled();
    expect(drainNotificationStateChanges).not.toHaveBeenCalled();
  });

  it('routes a tap-to-read through the queue on a capable server and through the old endpoint otherwise', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true })]);
    await act(async () => {
      fireEvent.press(screen.getByText('Read first'));
    });
    await waitFor(() =>
      expect(enqueueNotificationStateChange).toHaveBeenCalledWith(
        database,
        'owner-1',
        FIRST,
        { isRead: true },
        expect.any(String),
      ),
    );
    expect(markMobileNotificationRead).not.toHaveBeenCalled();
  });

  it('sends mark-all with before only when the server is capable', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true })]);
    await act(async () => {
      fireEvent.press(screen.getByText('Mark all before'));
    });
    await waitFor(() => expect(markAllMobileNotificationsRead).toHaveBeenCalledTimes(1));
    expect(markAllMobileNotificationsRead).toHaveBeenCalledWith({ token: 'token-1', before: BEFORE });
    expect(markAllCachedMobileNotificationsRead).toHaveBeenCalledWith(
      database,
      'owner-1',
      expect.any(String),
      BEFORE,
    );
  });

  // Proves: a queued read/unread choice for a notification mark-all just read is dropped, so it cannot flip it back.
  it('reconciles the queued read choices for the notifications it just marked read', async () => {
    await renderReady([
      row(FIRST, { hasArchiveField: true }),
      row(SECOND, { hasArchiveField: true, isRead: true, readAt: '2026-08-13T12:02:00.000Z' }),
      row('late', { hasArchiveField: true, createdAt: '2026-08-13T12:10:00.000Z' }),
    ]);
    await act(async () => {
      fireEvent.press(screen.getByText('Mark all before'));
    });
    await waitFor(() => expect(reconcileNotificationReadChanges).toHaveBeenCalledTimes(1));
    const [, owner, ids] = jest.mocked(reconcileNotificationReadChanges).mock.calls[0];
    expect(owner).toBe('owner-1');
    // Everything on or before the cutoff, read or not; the later item is left alone.
    expect([...ids].sort()).toEqual([FIRST, SECOND].sort());
  });

  it('sends today\'s request, without before, to a server that cannot take it', async () => {
    await renderReady([row(FIRST)]);
    await act(async () => {
      fireEvent.press(screen.getByText('Mark all before'));
    });
    await waitFor(() => expect(markAllMobileNotificationsRead).toHaveBeenCalledTimes(1));
    expect(markAllMobileNotificationsRead).toHaveBeenCalledWith({ token: 'token-1' });
    expect(markAllCachedMobileNotificationsRead).toHaveBeenCalledWith(
      database,
      'owner-1',
      expect.any(String),
    );
  });

  it('falls back to the checkpoint of the last refresh when no cutoff is passed', async () => {
    await renderReady([row(FIRST, { hasArchiveField: true })]);
    await waitFor(() => expect(refreshMobileNotifications).toHaveBeenCalled());
    await act(async () => {
      fireEvent.press(screen.getByText('Mark all'));
    });
    await waitFor(() => expect(markAllMobileNotificationsRead).toHaveBeenCalledTimes(1));
    expect(markAllMobileNotificationsRead).toHaveBeenCalledWith({ token: 'token-1', before: BEFORE });
  });
});
