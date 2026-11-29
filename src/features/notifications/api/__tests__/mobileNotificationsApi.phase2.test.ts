import { MOBILE_NOTIFICATIONS_V1_FIXTURE } from '@/features/notifications/api/__fixtures__/mobileNotificationsV1';
import {
  fetchAllMobileNotifications,
  markAllMobileNotificationsRead,
  patchMobileNotification,
  MobileNotificationsApiError,
} from '@/features/notifications/api/mobileNotificationsApi';
import { apiRequest } from '@/features/shared/api/apiClient';

jest.mock('@/features/shared/api/apiClient', () => ({
  ApiHttpError: class ApiHttpError extends Error {
    readonly status: number;
    constructor(status: number, message: string) {
      super(message);
      this.status = status;
    }
  },
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);
const CHECKPOINT = '2026-08-13T12:05:00.000Z';
const ASSIGNMENT = '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f';
// A server that predates Phase 2: the contract fixture without the additive fields.
const {
  category: _category,
  priority: _priority,
  title_key: _titleKey,
  params: _params,
  actions: _actions,
  group_key: _groupKey,
  archived_at: _archivedAt,
  ...BASE
} = MOBILE_NOTIFICATIONS_V1_FIXTURE.data[0];

function page(data: readonly unknown[]) {
  return { data, links: { next: null }, meta: { per_page: 100 }, sync: { before: CHECKPOINT } };
}

async function parseOne(extra: Record<string, unknown>) {
  request.mockResolvedValueOnce(page([{ ...BASE, ...extra }]));
  const result = await fetchAllMobileNotifications({ token: 't' });
  return result.notifications[0];
}

describe('Phase 2 notification fields', () => {
  beforeEach(() => request.mockReset());

  it('parses a server that predates the fields exactly as before, with every new field empty', async () => {
    const parsed = await parseOne({});
    expect(parsed).toMatchObject({
      id: BASE.id,
      title: BASE.title,
      message: BASE.message,
      isRead: BASE.is_read,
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

  it('parses every new field when the server sends them', async () => {
    const parsed = await parseOne({
      category: 'action_needed',
      priority: 'urgent',
      title_key: 'follow_up_due',
      params: { reference_code: 'CG-2026-0142', target_visit_date: '2026-11-28' },
      actions: [{ id: 'open_assignment', primary: true, target: { type: 'assignment', uuid: ASSIGNMENT } }],
      group_key: 'case:7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
      archived_at: null,
    });
    expect(parsed).toMatchObject({
      category: 'action_needed',
      priority: 'urgent',
      titleKey: 'follow_up_due',
      params: { reference_code: 'CG-2026-0142', target_visit_date: '2026-11-28' },
      actions: [{ id: 'open_assignment', primary: true, target: { type: 'assignment', uuid: ASSIGNMENT } }],
      groupKey: 'case:7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f',
      archivedAt: null,
      hasArchiveField: true,
    });
  });

  it('turns invalid values into null without losing the item', async () => {
    const parsed = await parseOne({
      category: 'shouting',
      priority: 7,
      title_key: 'Not A Key!',
      params: ['reference_code'],
      actions: 'open_assignment',
      group_key: 'whatever',
      archived_at: 'not a date',
    });
    expect(parsed).toMatchObject({
      id: BASE.id,
      category: null,
      priority: null,
      titleKey: null,
      params: null,
      actions: null,
      groupKey: null,
      archivedAt: null,
      // An unusable archived_at is not the explicit capability signal.
      hasArchiveField: false,
    });
  });

  it('keeps only usable params, coercing numbers and dropping nested values', async () => {
    const parsed = await parseOne({
      params: { week: 48, reference_code: 'CG-1', nested: { a: 1 }, empty: '  ', Bad_Key: 'x' },
    });
    expect(parsed.params).toEqual({ week: '48', reference_code: 'CG-1' });
  });

  it('ignores unknown action ids and actions with a bad target', async () => {
    const parsed = await parseOne({
      actions: [
        { id: 'launch_rocket', primary: true, target: { type: 'case', uuid: ASSIGNMENT } },
        { id: 'view_result', primary: false, target: { type: 'moon', uuid: ASSIGNMENT } },
        { id: 'read_advisory', primary: true, target: { type: 'case', uuid: 'nope' } },
        { id: 'open_weekly_report', primary: true, target: { type: 'report', uuid: null } },
      ],
    });
    expect(parsed.actions).toEqual([
      { id: 'open_weekly_report', primary: true, target: { type: 'report', uuid: null } },
    ]);
  });

  it('counts an archived_at timestamp as the capability signal too', async () => {
    const parsed = await parseOne({ archived_at: '2026-11-20T10:00:00.000Z' });
    expect(parsed).toMatchObject({ archivedAt: '2026-11-20T10:00:00.000Z', hasArchiveField: true });
  });
});

describe('Phase 2 requests', () => {
  beforeEach(() => request.mockReset());

  it('sends read-all with no body at all when no cutoff is given', async () => {
    request.mockResolvedValueOnce({ meta: { marked_count: 1, unread_count: 0 } });
    await markAllMobileNotificationsRead({ token: 't' });
    const [, options] = request.mock.calls[0];
    expect(options).toEqual({ method: 'POST', token: 't', timeoutMs: 20_000 });
  });

  it('sends read-all with before and category as JSON when given', async () => {
    request.mockResolvedValueOnce({ meta: { marked_count: 1, unread_count: 0 } });
    await markAllMobileNotificationsRead({ token: 't', before: CHECKPOINT, category: 'advisory' });
    const [path, options] = request.mock.calls[0];
    expect(path).toBe('/api/v1/mobile/notifications/read-all');
    expect(options).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ before: CHECKPOINT, category: 'advisory' }),
    });
  });

  it('PATCHes only the fields that changed and parses the returned resource', async () => {
    request.mockResolvedValueOnce({ data: { ...BASE, is_read: true, archived_at: '2026-11-20T10:00:00.000Z' } });
    const result = await patchMobileNotification({ id: BASE.id, token: 't', change: { archived: true } });
    const [path, options] = request.mock.calls[0];
    expect(path).toBe(`/api/v1/mobile/notifications/${BASE.id}`);
    expect(options).toMatchObject({ method: 'PATCH', body: JSON.stringify({ archived: true }) });
    expect(result).toMatchObject({ id: BASE.id, isRead: true, archivedAt: '2026-11-20T10:00:00.000Z' });
  });

  it('sends both fields of a combined change', async () => {
    request.mockResolvedValueOnce({ data: BASE });
    await patchMobileNotification({ id: BASE.id, token: 't', change: { isRead: false, archived: false } });
    expect(request.mock.calls[0][1]).toMatchObject({
      body: JSON.stringify({ is_read: false, archived: false }),
    });
  });

  it('rejects a PATCH answer for a different notification', async () => {
    request.mockResolvedValueOnce({ data: { ...BASE, id: '9cc6a6a0-b20f-4ca8-bb7e-1a34cd191e0f' } });
    await expect(
      patchMobileNotification({ id: BASE.id, token: 't', change: { isRead: true } }),
    ).rejects.toMatchObject({ code: 'MALFORMED_RESPONSE' } satisfies Partial<MobileNotificationsApiError>);
  });
});
