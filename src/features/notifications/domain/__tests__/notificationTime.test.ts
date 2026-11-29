import { FARMER_COPY } from '@/constants/copy';
import {
  buildInboxItems,
  dayGroupOf,
  formatRelativeTime,
} from '@/features/notifications/domain/notificationTime';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

// Noon in Manila on 2026-11-29.
const NOW = Date.parse('2026-11-29T12:00:00+08:00');
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const EN = FARMER_COPY.en.officeUpdates;
const TL = FARMER_COPY.tl.officeUpdates;

describe('formatRelativeTime', () => {
  it.each([
    [30_000, 'Just now', 'Ngayon lang'],
    [5 * MIN, '5m ago', '5m ang nakalipas'],
    [3 * HOUR, '3h ago', '3h ang nakalipas'],
    [DAY, 'Yesterday', 'Kahapon'],
    [2 * DAY, '2d ago', '2d ang nakalipas'],
    [6 * DAY, '6d ago', '6d ang nakalipas'],
  ])('formats %d ms ago', (elapsed, en, tl) => {
    expect(formatRelativeTime(ago(elapsed), NOW, EN)).toBe(en);
    expect(formatRelativeTime(ago(elapsed), NOW, TL)).toBe(tl);
  });

  it('uses the calendar day in Manila time, not 24 hour blocks', () => {
    const justAfterMidnight = Date.parse('2026-11-29T00:30:00+08:00');
    const lateLastNight = '2026-11-28T23:50:00+08:00';
    expect(formatRelativeTime(lateLastNight, justAfterMidnight, EN)).toBe('Yesterday');
  });

  it('falls back to a date after a week, and to nothing without a time', () => {
    expect(formatRelativeTime(ago(10 * DAY), NOW, EN)).toBe('Nov 19, 2026');
    expect(formatRelativeTime(null, NOW, EN)).toBe('');
    expect(formatRelativeTime('not a date', NOW, EN)).toBe('');
  });

  it('treats a time slightly in the future as just now', () => {
    expect(formatRelativeTime(new Date(NOW + 5 * MIN).toISOString(), NOW, EN)).toBe('Just now');
  });
});

describe('dayGroupOf', () => {
  it('groups by Manila calendar day', () => {
    expect(dayGroupOf(ago(HOUR), NOW)).toBe('today');
    expect(dayGroupOf(ago(DAY), NOW)).toBe('yesterday');
    expect(dayGroupOf(ago(3 * DAY), NOW)).toBe('thisWeek');
    expect(dayGroupOf(ago(7 * DAY), NOW)).toBe('older');
    expect(dayGroupOf(null, NOW)).toBe('older');
  });
});

function notification(id: string, createdAt: string | null): MobileNotification {
  return {
    advisory: null,
    assignmentUuid: null,
    cachedAt: '2026-11-29T00:00:00.000Z',
    caseUuid: null,
    content: null,
    createdAt,
    eventType: 'office_review_completed',
    id,
    isRead: false,
    message: 'm',
    ownerIdentity: 'owner',
    readAt: null,
    referenceCode: null,
    title: id,
  };
}

describe('buildInboxItems', () => {
  const list = [
    notification('old', ago(30 * DAY)),
    notification('today-a', ago(HOUR)),
    notification('yesterday', ago(DAY)),
    notification('today-b', ago(2 * HOUR)),
    notification('week', ago(3 * DAY)),
  ];

  it.each([
    ['en', EN, ['Today', 'Yesterday', 'Earlier this week', 'Older']],
    ['tl', TL, ['Ngayon', 'Kahapon', 'Mas maaga ngayong linggo', 'Mas luma']],
  ] as const)('puts newest first under %s day headers', (_name, copy, headers) => {
    const items = buildInboxItems(list, NOW, copy);
    expect(items.filter((item) => item.type === 'header').map((item) => item.label)).toEqual(
      headers,
    );
    expect(items.map((item) => (item.type === 'header' ? item.label : item.key))).toEqual([
      headers[0],
      'today-a',
      'today-b',
      headers[1],
      'yesterday',
      headers[2],
      'week',
      headers[3],
      'old',
    ]);
  });
});
