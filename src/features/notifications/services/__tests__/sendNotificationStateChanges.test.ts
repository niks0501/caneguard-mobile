import { patchMobileNotification } from '@/features/notifications/api/mobileNotificationsApi';
import {
  listCachedMobileNotifications,
  replaceCachedMobileNotifications,
  setCachedMobileNotificationState,
} from '@/features/notifications/data/notificationCacheRepository';
import {
  enqueueNotificationStateChange,
  listNotificationStateChanges,
} from '@/features/notifications/data/notificationStateOutboxRepository';
import { openNotificationTestDatabase } from '@/features/notifications/data/__fixtures__/openNotificationTestDatabase';
import type { MobileNotificationUpdate } from '@/features/notifications/domain/notificationTypes';
import {
  drainNotificationStateChanges,
  sendQueuedNotificationStateChanges,
} from '@/features/notifications/services/sendNotificationStateChanges';

jest.mock('@/features/notifications/api/mobileNotificationsApi', () => ({
  MobileNotificationsApiError: class MobileNotificationsApiError extends Error {
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
  patchMobileNotification: jest.fn(),
}));

const { MobileNotificationsApiError } = jest.requireMock(
  '@/features/notifications/api/mobileNotificationsApi',
) as { MobileNotificationsApiError: new (code: string, message: string) => Error };
const patch = jest.mocked(patchMobileNotification);

const OWNER = 'owner-1';
const FIRST = '4e04321c-a879-423f-875d-4cdce5e028a6';
const SECOND = '5f15432d-b98a-534f-986e-5dece6f139b7';

function item(id: string): MobileNotificationUpdate {
  return {
    id,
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
    createdAt: '2026-11-20T09:00:00.000Z',
    hasArchiveField: true,
    archivedAt: null,
  };
}

async function seed() {
  const { database } = openNotificationTestDatabase();
  await replaceCachedMobileNotifications(database, OWNER, [item(FIRST), item(SECOND)], '2026-11-20T10:00:00.000Z');
  return database;
}

describe('queued notification state changes', () => {
  beforeEach(() => jest.clearAllMocks());

  it('sends one PATCH per notification with the merged payload, then clears the queue', async () => {
    const database = await seed();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { isRead: true }, '2026-11-20T10:01:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:02:00.000Z');
    await setCachedMobileNotificationState(database, OWNER, FIRST, { isRead: true, archived: true }, '2026-11-20T10:02:00.000Z');
    patch.mockResolvedValue({ ...item(FIRST), isRead: true, readAt: '2026-11-20T10:01:00.000Z', archivedAt: '2026-11-20T10:02:00.000Z' });

    const result = await sendQueuedNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith({ id: FIRST, token: 't', change: { isRead: true, archived: true } });
    expect(result).toMatchObject({ sent: 1, changedIds: [FIRST], waiting: [], authRequired: false });
    expect(await listNotificationStateChanges(database, OWNER)).toEqual([]);
  });

  it("writes the server's answer over the phone's guess", async () => {
    const database = await seed();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:01:00.000Z');
    await setCachedMobileNotificationState(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:01:00.000Z');
    // Another device un-archived it and read it meanwhile; the server says so.
    patch.mockResolvedValue({ ...item(FIRST), isRead: true, readAt: '2026-11-20T10:03:00.000Z', archivedAt: null });

    await sendQueuedNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    expect((await listCachedMobileNotifications(database, OWNER)).find((row) => row.id === FIRST)).toMatchObject({
      archivedAt: null,
      isRead: true,
    });
  });

  it('keeps every change queued, with its reason, and stops when the connection is down', async () => {
    const database = await seed();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:01:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, SECOND, { isRead: true }, '2026-11-20T10:02:00.000Z');
    patch.mockRejectedValue(new MobileNotificationsApiError('NETWORK', 'offline'));

    const result = await sendQueuedNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    expect(patch).toHaveBeenCalledTimes(1);
    expect(result.sent).toBe(0);
    expect(result.waiting).toEqual([
      { notificationId: FIRST, reason: 'no_connection' },
      { notificationId: SECOND, reason: 'no_connection' },
    ]);
    expect((await listNotificationStateChanges(database, OWNER)).map((row) => row.waitReason)).toEqual([
      'no_connection',
      'no_connection',
    ]);
  });

  it('stops for an expired sign-in and reports it', async () => {
    const database = await seed();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:01:00.000Z');
    patch.mockRejectedValue(new MobileNotificationsApiError('AUTH_REQUIRED', 'expired'));

    const result = await sendQueuedNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    expect(result.authRequired).toBe(true);
    expect(await listNotificationStateChanges(database, OWNER)).toHaveLength(1);
  });

  it('drops a change for an item the server no longer has, and the cached row with it', async () => {
    const database = await seed();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { isRead: true }, '2026-11-20T10:01:00.000Z');
    patch.mockRejectedValueOnce(new MobileNotificationsApiError('CAPABILITY_UNAVAILABLE', 'gone'));

    const result = await sendQueuedNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    expect(result.changedIds).toEqual([FIRST]);
    expect(await listNotificationStateChanges(database, OWNER)).toEqual([]);
    expect((await listCachedMobileNotifications(database, OWNER)).map((row) => row.id)).toEqual([SECOND]);
  });

  it('keeps a newer choice made while the older one was in flight', async () => {
    const database = await seed();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:01:00.000Z');
    patch.mockImplementationOnce(async () => {
      await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: false }, '2026-11-20T10:02:00.000Z');
      return { ...item(FIRST), archivedAt: '2026-11-20T10:01:00.000Z' };
    });

    const result = await sendQueuedNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    expect(result.changedIds).toEqual([]);
    expect(await listNotificationStateChanges(database, OWNER)).toEqual([
      expect.objectContaining({ notificationId: FIRST, archived: false }),
    ]);
  });
});

describe('archive then undo ordering', () => {
  it('sends Archive, lets it settle, then sends the newer Undo; the view ends visible', async () => {
    const database = await seed();
    const sent: (boolean | undefined)[] = [];
    let releaseArchive!: () => void;
    patch.mockReset().mockImplementation(async ({ id, change }) => {
      sent.push(change.archived);
      if (change.archived === true) await new Promise<void>((resolve) => { releaseArchive = resolve; });
      return { ...item(id), archivedAt: change.archived ? '2026-11-20T10:00:05.000Z' : null } as never;
    });
    const drain = () => drainNotificationStateChanges({ database, ownerIdentity: OWNER, token: 't' });

    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:00:00.000Z');
    await setCachedMobileNotificationState(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:00:00.000Z');
    const first = drain();
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Undo lands in the same millisecond while Archive is still in flight.
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: false }, '2026-11-20T10:00:00.000Z');
    await setCachedMobileNotificationState(database, OWNER, FIRST, { archived: false }, '2026-11-20T10:00:00.000Z');
    const second = drain();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(sent).toEqual([true]); // no parallel send

    releaseArchive();
    await Promise.all([first, second]);

    expect(sent).toEqual([true, false]);
    expect(await listNotificationStateChanges(database, OWNER)).toEqual([]);
    const row = (await listCachedMobileNotifications(database, OWNER)).find((n) => n.id === FIRST);
    expect(row?.archivedAt ?? null).toBeNull();
  });
});
