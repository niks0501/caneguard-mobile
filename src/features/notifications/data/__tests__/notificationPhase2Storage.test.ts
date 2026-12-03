import {
  applyServerNotificationState,
  listCachedMobileNotifications,
  markAllCachedMobileNotificationsRead,
  replaceCachedMobileNotifications,
  setCachedMobileNotificationState,
} from '@/features/notifications/data/notificationCacheRepository';
import {
  applyPendingStateChanges,
  deleteNotificationStateChange,
  enqueueNotificationStateChange,
  listNotificationStateChanges,
  reconcileNotificationReadChanges,
  recordNotificationStateWait,
} from '@/features/notifications/data/notificationStateOutboxRepository';
import type { MobileNotificationUpdate } from '@/features/notifications/domain/notificationTypes';
import {
  openNotificationTestDatabase,
  readMigrationSql,
} from '@/features/notifications/data/__fixtures__/openNotificationTestDatabase';

const OWNER = 'owner-1';
const CACHED_AT = '2026-11-20T10:00:00.000Z';
const FIRST = '4e04321c-a879-423f-875d-4cdce5e028a6';
const SECOND = '5f15432d-b98a-534f-986e-5dece6f139b7';

function update(id: string, overrides: Partial<MobileNotificationUpdate> = {}): MobileNotificationUpdate {
  return {
    id,
    eventType: 'follow_up_due',
    title: 'Follow-up due',
    message: 'Visit again.',
    caseUuid: '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
    referenceCode: 'CG-2026-0142',
    assignmentUuid: null,
    content: null,
    advisory: null,
    isRead: false,
    readAt: null,
    createdAt: '2026-11-20T09:00:00.000Z',
    ...overrides,
  };
}

describe('notification Phase 2 migration (0045)', () => {
  it('adds only nullable columns to an existing cache and keeps its rows readable', () => {
    const { native } = openNotificationTestDatabase({ through: 44 });
    native
      .prepare(
        `INSERT INTO notifications_cache (id, owner_identity, event_type, title, message, is_read, created_at, cached_at)
         VALUES ('old-1', 'owner-1', 'follow_up_due', 'T', 'M', 0, '2026-11-01T00:00:00.000Z', '2026-11-01T00:00:00.000Z')`,
      )
      .run();

    native.exec(readMigrationSql('0045_notification_phase2_state.sql'));

    const columns = native.prepare('PRAGMA table_info(notifications_cache)').all() as {
      name: string;
      notnull: number;
    }[];
    const added = ['category', 'priority', 'title_key', 'params_json', 'actions_json', 'group_key', 'archived_at', 'has_archive_field'];
    for (const name of added) {
      expect(columns.find((column) => column.name === name)).toMatchObject({ notnull: 0 });
    }
    expect(native.prepare('SELECT * FROM notifications_cache').all()).toEqual([
      expect.objectContaining({
        id: 'old-1',
        category: null,
        priority: null,
        title_key: null,
        params_json: null,
        actions_json: null,
        group_key: null,
        archived_at: null,
        has_archive_field: null,
      }),
    ]);
  });

  it('creates the state outbox with a one-row-per-notification key and a non-empty change', () => {
    const { native } = openNotificationTestDatabase();
    const insert = native.prepare(
      `INSERT INTO notification_state_outbox (owner_identity, notification_id, is_read, archived, queued_at)
       VALUES (?, ?, ?, ?, '2026-11-20T10:00:00.000Z')`,
    );
    insert.run('owner-1', 'n-1', 1, null);
    expect(() => insert.run('owner-1', 'n-1', 0, null)).toThrow();
    expect(() => insert.run('owner-1', 'n-2', null, null)).toThrow();
  });
});

describe('cached Phase 2 fields', () => {
  it('round-trips the server taxonomy and keeps a pre-Phase 2 row reading as null', async () => {
    const { database } = openNotificationTestDatabase();
    await replaceCachedMobileNotifications(
      database,
      OWNER,
      [
        update(FIRST, {
          category: 'action_needed',
          priority: 'urgent',
          titleKey: 'follow_up_due',
          params: { reference_code: 'CG-2026-0142', target_visit_date: '2026-11-28' },
          actions: [
            { id: 'open_assignment', primary: true, target: { type: 'assignment', uuid: SECOND } },
          ],
          groupKey: 'case:7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
          archivedAt: null,
          hasArchiveField: true,
        }),
        update(SECOND),
      ],
      CACHED_AT,
    );

    const rows = await listCachedMobileNotifications(database, OWNER);
    const phase2 = rows.find((row) => row.id === FIRST);
    const legacy = rows.find((row) => row.id === SECOND);
    expect(phase2).toMatchObject({
      category: 'action_needed',
      priority: 'urgent',
      titleKey: 'follow_up_due',
      params: { reference_code: 'CG-2026-0142', target_visit_date: '2026-11-28' },
      groupKey: 'case:7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
      archivedAt: null,
      hasArchiveField: true,
    });
    expect(phase2?.actions?.[0]).toMatchObject({ id: 'open_assignment', primary: true });
    expect(legacy).toMatchObject({
      category: null,
      priority: null,
      titleKey: null,
      params: null,
      actions: null,
      groupKey: null,
      archivedAt: null,
      hasArchiveField: false,
    });
  });

  it('archives and un-archives a row, and marks it unread, in the cache', async () => {
    const { database } = openNotificationTestDatabase();
    await replaceCachedMobileNotifications(
      database,
      OWNER,
      [update(FIRST, { isRead: true, readAt: '2026-11-20T09:30:00.000Z', hasArchiveField: true })],
      CACHED_AT,
    );

    await setCachedMobileNotificationState(database, OWNER, FIRST, { archived: true }, '2026-11-20T11:00:00.000Z');
    expect((await listCachedMobileNotifications(database, OWNER))[0]).toMatchObject({
      archivedAt: '2026-11-20T11:00:00.000Z',
    });

    await setCachedMobileNotificationState(
      database,
      OWNER,
      FIRST,
      { archived: false, isRead: false },
      '2026-11-20T11:01:00.000Z',
    );
    expect((await listCachedMobileNotifications(database, OWNER))[0]).toMatchObject({
      archivedAt: null,
      isRead: false,
      readAt: null,
    });
  });

  it('does not let an older feed bring back a row that was marked unread after a read', async () => {
    const { database } = openNotificationTestDatabase();
    const base = update(FIRST, { hasArchiveField: true });
    await replaceCachedMobileNotifications(database, OWNER, [base], CACHED_AT);
    await setCachedMobileNotificationState(database, OWNER, FIRST, { isRead: true }, '2026-11-20T11:00:00.000Z');
    await setCachedMobileNotificationState(database, OWNER, FIRST, { isRead: false }, '2026-11-20T11:01:00.000Z');

    // A feed answer that still says unread must now stand; the read tombstone was forgotten.
    await replaceCachedMobileNotifications(database, OWNER, [base], '2026-11-20T11:02:00.000Z');
    expect((await listCachedMobileNotifications(database, OWNER))[0]).toMatchObject({ isRead: false });
  });

  it("lets the server's answer win over the phone's guess", async () => {
    const { database } = openNotificationTestDatabase();
    await replaceCachedMobileNotifications(database, OWNER, [update(FIRST, { hasArchiveField: true })], CACHED_AT);
    await setCachedMobileNotificationState(database, OWNER, FIRST, { archived: true }, '2026-11-20T11:00:00.000Z');

    await applyServerNotificationState(database, OWNER, {
      id: FIRST,
      isRead: true,
      readAt: '2026-11-20T11:05:00.000Z',
      archivedAt: null,
    });

    expect((await listCachedMobileNotifications(database, OWNER))[0]).toMatchObject({
      archivedAt: null,
      isRead: true,
      readAt: '2026-11-20T11:05:00.000Z',
    });
  });

  it('marks read only the rows created at or before the cutoff', async () => {
    const { database } = openNotificationTestDatabase();
    await replaceCachedMobileNotifications(
      database,
      OWNER,
      [
        update(FIRST, { createdAt: '2026-11-20T09:00:00.000Z' }),
        update(SECOND, { createdAt: '2026-11-20T09:06:00.000Z' }),
      ],
      CACHED_AT,
    );

    const changed = await markAllCachedMobileNotificationsRead(
      database,
      OWNER,
      '2026-11-20T09:10:00.000Z',
      '2026-11-20T09:05:00.000Z',
    );

    expect(changed).toBe(1);
    const rows = await listCachedMobileNotifications(database, OWNER);
    expect(rows.find((row) => row.id === FIRST)?.isRead).toBe(true);
    expect(rows.find((row) => row.id === SECOND)?.isRead).toBe(false);
  });
});

describe('queued state changes', () => {
  it('merges later choices into one PATCH payload per notification, the last choice winning', async () => {
    const { database } = openNotificationTestDatabase();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { isRead: true }, '2026-11-20T10:00:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:01:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, FIRST, { isRead: false }, '2026-11-20T10:02:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, SECOND, { archived: true }, '2026-11-20T10:03:00.000Z');

    const rows = await listNotificationStateChanges(database, OWNER);
    expect(rows.map((row) => ({ id: row.notificationId, isRead: row.isRead, archived: row.archived }))).toEqual([
      { id: FIRST, isRead: false, archived: true },
      { id: SECOND, isRead: null, archived: true },
    ]);
  });

  it('is scoped to one owner, records why a change waits, and only deletes the change it sent', async () => {
    const { database } = openNotificationTestDatabase();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: true }, '2026-11-20T10:00:00.000Z');
    await enqueueNotificationStateChange(database, 'owner-2', FIRST, { archived: true }, '2026-11-20T10:00:00.000Z');
    await recordNotificationStateWait(database, OWNER, FIRST, 'no_connection', '2026-11-20T10:05:00.000Z');

    const [row] = await listNotificationStateChanges(database, OWNER);
    expect(row).toMatchObject({ waitReason: 'no_connection', attemptCount: 1 });
    expect(await listNotificationStateChanges(database, 'owner-2')).toHaveLength(1);

    // A newer choice replaced the row while the old one was in flight: the delete must not take it.
    await enqueueNotificationStateChange(database, OWNER, FIRST, { archived: false }, '2026-11-20T10:06:00.000Z');
    await deleteNotificationStateChange(database, OWNER, FIRST, row);
    expect(await listNotificationStateChanges(database, OWNER)).toHaveLength(1);
  });

  it('drops queued read choices a mark-all superseded and keeps queued archive choices', async () => {
    const { database } = openNotificationTestDatabase();
    await enqueueNotificationStateChange(database, OWNER, FIRST, { isRead: false }, '2026-11-20T10:00:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, SECOND, { isRead: false }, '2026-11-20T10:01:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, SECOND, { archived: true }, '2026-11-20T10:02:00.000Z');
    await enqueueNotificationStateChange(database, OWNER, 'other', { isRead: false }, '2026-11-20T10:03:00.000Z');

    await reconcileNotificationReadChanges(database, OWNER, [FIRST, SECOND]);

    const rows = await listNotificationStateChanges(database, OWNER);
    expect(rows.map((row) => ({ id: row.notificationId, isRead: row.isRead, archived: row.archived }))).toEqual([
      { id: SECOND, isRead: null, archived: true },
      { id: 'other', isRead: false, archived: null },
    ]);
  });

  it('lays queued choices over a downloaded feed so a refresh does not undo them', () => {
    const feed = [
      { id: FIRST, isRead: false, readAt: null, archivedAt: null },
      { id: SECOND, isRead: true, readAt: '2026-11-20T08:00:00.000Z', archivedAt: null },
    ];
    const merged = applyPendingStateChanges(feed, [
      { notificationId: FIRST, isRead: true, archived: true, queuedAt: '2026-11-20T10:00:00.000Z' },
      { notificationId: SECOND, isRead: false, archived: null, queuedAt: '2026-11-20T10:00:00.000Z' },
    ]);
    expect(merged).toEqual([
      { id: FIRST, isRead: true, readAt: '2026-11-20T10:00:00.000Z', archivedAt: '2026-11-20T10:00:00.000Z' },
      { id: SECOND, isRead: false, readAt: null, archivedAt: null },
    ]);
  });
});
