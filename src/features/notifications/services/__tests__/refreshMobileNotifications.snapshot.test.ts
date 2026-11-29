import { apiRequest } from '@/features/shared/api/apiClient';
import { listCachedMobileNotifications, replaceCachedMobileNotifications } from '@/features/notifications/data/notificationCacheRepository';
import { openNotificationTestDatabase } from '@/features/notifications/data/__fixtures__/openNotificationTestDatabase';
import type { MobileNotificationUpdate } from '@/features/notifications/domain/notificationTypes';
import { refreshMobileNotifications } from '@/features/notifications/services/refreshMobileNotifications';
import { readSyncCheckpoint } from '@/features/sync/data/syncCheckpointRepository';

jest.mock('@/features/shared/api/apiClient', () => ({
  ApiHttpError: class ApiHttpError extends Error {},
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);
const OWNER = 'owner-1';
const BEFORE = '2026-11-20T10:00:00.000Z';
const ID_A = '4e04321c-a879-423f-875d-4cdce5e028a6';
const ID_B = '5f15432d-b98a-534f-986e-5dece6f139b7';
const ID_C = '6a26543e-c98b-645a-a97f-6ef0f7a24ac8';

function wire(id: string) {
  return {
    id,
    event_type: 'follow_up_due',
    title: 'Follow-up',
    message: 'Visit again.',
    case: { uuid: null, reference_code: null },
    assignment_uuid: null,
    is_read: false,
    read_at: null,
    created_at: '2026-11-20T09:00:00.000Z',
  };
}

function cached(id: string): MobileNotificationUpdate {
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
  };
}

function answer(
  rows: string[],
  sync: Record<string, unknown>,
  next: string | null = null,
) {
  return {
    data: rows.map(wire),
    links: { next },
    meta: { per_page: 100 },
    sync: { before: BEFORE, truncated: false, unchanged: false, ...sync },
  };
}

async function seeded(ids: string[], held = false) {
  const { database } = openNotificationTestDatabase();
  await replaceCachedMobileNotifications(
    database,
    OWNER,
    ids.map(cached),
    '2026-11-20T09:30:00.000Z',
    undefined,
    held
      ? { feed: 'notifications', version: 'v0', total: ids.length, truncated: false, pageCount: 1, syncBefore: BEFORE, fetchedAt: '2026-11-20T09:30:00.000Z' }
      : undefined,
  );
  return database;
}

const refresh = (database: Awaited<ReturnType<typeof seeded>>) =>
  refreshMobileNotifications({ database, ownerIdentity: OWNER, token: `t-${Math.random()}` });

describe('notification inbox snapshot', () => {
  beforeEach(() => request.mockReset());

  it('empties the inbox when the office archived the last update, on every refresh', async () => {
    const database = await seeded([ID_A]);
    request
      .mockResolvedValueOnce(answer([], { version: 'v2', total: 0, mode: 'full_snapshot' }))
      .mockResolvedValueOnce(answer([], { version: 'v2', total: 0, unchanged: true, mode: 'unchanged' }));

    await expect(refresh(database)).resolves.toMatchObject({ notifications: [] });
    expect(await listCachedMobileNotifications(database, OWNER)).toEqual([]);
    expect((await readSyncCheckpoint(database, OWNER, 'notifications'))?.version).toBe('v2');

    await expect(refresh(database)).resolves.toMatchObject({ notifications: [] });
    expect(await listCachedMobileNotifications(database, OWNER)).toEqual([]);
  });

  it('buffers partial pages and replaces the snapshot with exactly the rows of the download', async () => {
    const database = await seeded([ID_A]);
    const bulk = Array.from({ length: 100 }, (_, index) => `7b37654f-d98c-756b-b080-${String(index).padStart(12, '0')}`);
    request
      .mockResolvedValueOnce(
        answer(bulk, { version: 'v3', total: 101, mode: 'partial' }, `/api/v1/mobile/notifications?cursor=2&sync_before=${BEFORE}`),
      )
      .mockResolvedValueOnce(answer([ID_C], { version: 'v3', total: 101, mode: 'full_snapshot' }));

    const result = await refresh(database);

    expect(request).toHaveBeenCalledTimes(2);
    expect(result.notifications).toHaveLength(101);
    expect(result.notifications.map((item) => item.id)).toContain(ID_C);
    expect((await listCachedMobileNotifications(database, OWNER)).map((item) => item.id)).not.toContain(ID_A);
  });

  it('keeps today\'s behaviour when the server sends no mode', async () => {
    const database = await seeded([ID_A], true);
    request.mockResolvedValueOnce(answer([], { version: 'v4', total: 0 }));

    await refresh(database);

    // A version-scoped empty answer from an older server carries no authority: the cached update stays.
    expect((await listCachedMobileNotifications(database, OWNER)).map((item) => item.id)).toEqual([ID_A]);
  });

  it('writes neither rows nor checkpoint when a continuation page fails', async () => {
    const database = await seeded([ID_A]);
    request
      .mockResolvedValueOnce(
        answer([ID_B], { version: 'v5', total: 101, mode: 'partial' }, `/api/v1/mobile/notifications?cursor=2&sync_before=${BEFORE}`),
      )
      .mockRejectedValueOnce(new Error('offline'));

    await expect(refresh(database)).rejects.toThrow();
    expect((await listCachedMobileNotifications(database, OWNER)).map((item) => item.id)).toEqual([ID_A]);
    expect(await readSyncCheckpoint(database, OWNER, 'notifications')).toBeNull();
  });
});
