import { FARMER_COPY } from '@/constants/copy';
import { primaryNotificationAction } from '@/features/notifications/domain/notificationActions';
import {
  isOnOrBefore,
  isPhase2Server,
  isVisibleNotification,
} from '@/features/notifications/domain/notificationCapabilities';
import {
  groupNotifications,
  notificationGroupKey,
} from '@/features/notifications/domain/notificationGroups';
import { presentationOf } from '@/features/notifications/domain/notificationPresentation';
import { notificationText } from '@/features/notifications/domain/notificationText';
import { buildInboxItems, sortNewestFirst } from '@/features/notifications/domain/notificationTime';
import { countNotificationsByFilter } from '@/features/notifications/domain/notificationFilters';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

const NOW = Date.parse('2026-11-29T06:00:00.000Z');
const CASE_A = '7e8c2e48-a2d4-4aca-9a50-9ca460fd7a7f';
const CASE_B = '3fbd7f77-7d6b-4eb0-a1c7-b673f5a2f39f';
const EN = FARMER_COPY.en.officeUpdates;
const TL = FARMER_COPY.tl.officeUpdates;

function item(id: string, minutesAgo: number, overrides: Partial<MobileNotification> = {}): MobileNotification {
  return {
    id,
    ownerIdentity: 'owner',
    eventType: 'office_review_completed',
    title: `Title ${id}`,
    message: `Message ${id}`,
    caseUuid: null,
    referenceCode: 'CG-2026-0142',
    assignmentUuid: null,
    content: null,
    advisory: null,
    isRead: false,
    readAt: null,
    createdAt: new Date(NOW - minutesAgo * 60_000).toISOString(),
    cachedAt: new Date(NOW).toISOString(),
    ...overrides,
  };
}

describe('server capability detection', () => {
  it('is capable only when an item carries the archived_at key, even as null', () => {
    expect(isPhase2Server([item('a', 1), item('b', 2)])).toBe(false);
    expect(isPhase2Server([item('a', 1), item('b', 2, { hasArchiveField: true, archivedAt: null })])).toBe(true);
    expect(isPhase2Server([])).toBe(false);
  });

  it('hides archived items and compares instants, not strings', () => {
    expect(isVisibleNotification(item('a', 1))).toBe(true);
    expect(isVisibleNotification(item('a', 1, { archivedAt: '2026-11-29T05:00:00.000Z' }))).toBe(false);
    expect(isOnOrBefore('2026-11-29T05:00:00Z', '2026-11-29T05:00:00.000000Z')).toBe(true);
    expect(isOnOrBefore('2026-11-29T05:00:01.000Z', '2026-11-29T05:00:00.000Z')).toBe(false);
    expect(isOnOrBefore(null, '2026-11-29T05:00:00.000Z')).toBe(true);
    expect(isOnOrBefore('2026-11-29T05:00:01.000Z', null)).toBe(true);
  });
});

describe('grouping by case', () => {
  it('uses group_key, then the case uuid, and leaves other items alone', () => {
    expect(notificationGroupKey(item('a', 1, { groupKey: 'event:weekly_report_reminder', caseUuid: CASE_A }))).toBe(
      'event:weekly_report_reminder',
    );
    expect(notificationGroupKey(item('a', 1, { caseUuid: CASE_A }))).toBe(`case:${CASE_A}`);
    expect(notificationGroupKey(item('a', 1))).toBe('item:a');
  });

  it('collapses a case into its newest item with the rest behind it, unread being the OR of the group', () => {
    const groups = groupNotifications(
      sortNewestFirst([
        item('old-unread', 30, { caseUuid: CASE_A }),
        item('new-read', 5, { caseUuid: CASE_A, isRead: true }),
        item('other', 10, { caseUuid: CASE_B, isRead: true }),
        item('alone', 20),
      ]),
    );
    expect(groups.map((group) => group.newest.id)).toEqual(['new-read', 'other', 'alone']);
    const caseA = groups[0];
    expect(caseA.others.map((other) => other.id)).toEqual(['old-unread']);
    expect(caseA.unread).toBe(true);
    expect(caseA.unreadCount).toBe(1);
    expect(groups[1].unread).toBe(false);
  });

  it('builds grouped inbox rows with "more" items, and plain rows when grouping is off', () => {
    const notifications = [
      item('a', 5, { caseUuid: CASE_A }),
      item('b', 8, { caseUuid: CASE_A }),
      item('c', 9, { caseUuid: CASE_A }),
      item('d', 12),
    ];
    const grouped = buildInboxItems(notifications, NOW, EN, { group: true });
    const rows = grouped.filter((entry) => entry.type === 'row');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ key: `group:case:${CASE_A}`, notification: { id: 'a' } });
    expect(rows[0].type === 'row' && rows[0].more.map((more) => more.notification.id)).toEqual(['b', 'c']);
    expect(rows[1]).toMatchObject({ key: 'd', group: null, more: [] });

    const plain = buildInboxItems(notifications, NOW, EN).filter((entry) => entry.type === 'row');
    expect(plain).toHaveLength(4);
  });

  it('keeps only the newest N rows after grouping', () => {
    const notifications = Array.from({ length: 6 }, (_, index) => item(`n${index}`, index + 1, { caseUuid: `case-${index}` }));
    const rows = buildInboxItems(notifications, NOW, EN, { group: true, limit: 3 }).filter(
      (entry) => entry.type === 'row',
    );
    expect(rows.map((row) => row.key)).toEqual(['n0', 'n1', 'n2']);
  });
});

describe('action mapping', () => {
  it('offers the primary action and nothing for an item without one', () => {
    const primary = { id: 'answer_request', primary: true, target: { type: 'case', uuid: CASE_A } } as const;
    const secondary = { id: 'read_answer', primary: false, target: { type: 'case', uuid: CASE_A } } as const;
    expect(primaryNotificationAction({ actions: [secondary, primary] })).toBe(primary);
    expect(primaryNotificationAction({ actions: [secondary] })).toBeNull();
    expect(primaryNotificationAction({ actions: null })).toBeNull();
    expect(primaryNotificationAction({})).toBeNull();
  });

  it('has an English and Tagalog label for every known action id and category', () => {
    for (const copy of [EN, TL]) {
      for (const id of [
        'open_assignment', 'answer_request', 'review_case', 'finish_review',
        'read_answer', 'read_advisory', 'view_result', 'open_weekly_report',
      ] as const) {
        expect(copy.actions[id].trim()).not.toBe('');
      }
      for (const category of ['action_needed', 'advisory', 'update', 'reminder'] as const) {
        expect(copy.categories[category].trim()).not.toBe('');
      }
    }
  });
});

describe('server category and priority', () => {
  it('win over the client map, which still answers when the server is silent', () => {
    expect(presentationOf(item('a', 1, { eventType: 'follow_up_due' }))).toMatchObject({
      category: 'action_needed',
      priority: 'urgent',
    });
    expect(presentationOf(item('a', 1, { eventType: 'follow_up_due', category: 'reminder', priority: 'low' }))).toMatchObject({
      category: 'reminder',
      priority: 'low',
    });
    const counts = countNotificationsByFilter([item('a', 1, { category: 'advisory' })]);
    expect(counts.advisories).toBe(1);
  });
});

describe('localized titles', () => {
  const params = { reference_code: 'CG-2026-0142', target_visit_date: '2026-11-28' };

  it('renders English and Tagalog copy for a known key with its params', () => {
    const base = { title: 'Server title', message: 'Server message', titleKey: 'follow_up_due', params };
    expect(notificationText(base, EN)).toEqual({
      title: 'Follow-up visit due: CG-2026-0142',
      message: 'Visit this field again by Nov 28, 2026.',
    });
    expect(notificationText(base, TL)).toEqual({
      title: 'Kailangan nang balikan: CG-2026-0142',
      message: 'Bisitahin muli ang bukid bago ang Nov 28, 2026.',
    });
  });

  it('keeps the office message when the wording has no message of its own', () => {
    expect(
      notificationText(
        { title: 'T', message: 'The office wrote this.', titleKey: 'details_requested', params: { reference_code: 'CG-1' } },
        EN,
      ),
    ).toEqual({ title: 'The office needs more details: CG-1', message: 'The office wrote this.' });
  });

  it('localizes the title but keeps the office message when only the message lacks a param', () => {
    expect(
      notificationText(
        { title: 'Server title', message: 'Server message', titleKey: 'follow_up_due', params: { reference_code: 'CG-1' } },
        EN,
      ),
    ).toEqual({ title: 'Follow-up visit due: CG-1', message: 'Server message' });
  });

  it('shows the server text exactly for an unknown key, a missing param, or no key', () => {
    const server = { title: 'Server title', message: 'Server message' };
    expect(notificationText({ ...server, titleKey: 'brand_new_event', params }, EN)).toEqual(server);
    expect(notificationText({ ...server, titleKey: 'follow_up_due', params: { target_visit_date: '2026-11-28' } }, EN)).toEqual(server);
    expect(notificationText({ ...server, titleKey: 'follow_up_due', params: null }, EN)).toEqual(server);
    expect(notificationText({ ...server }, EN)).toEqual(server);
    expect(notificationText({ ...server, titleKey: 'constructor', params }, EN)).toEqual(server);
  });
});
