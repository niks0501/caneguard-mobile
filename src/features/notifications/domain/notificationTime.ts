import type { FarmerCopyBlock } from '@/constants/copy';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import {
  groupNotifications,
  type NotificationGroup,
} from '@/features/notifications/domain/notificationGroups';
import { formatDate } from '@/lib/formatters';

type OfficeUpdatesCopy = FarmerCopyBlock['officeUpdates'];

export type NotificationDayGroup = 'today' | 'yesterday' | 'thisWeek' | 'older';

const MINUTE = 60_000;
const DAY = 86_400_000;
/** The app shows every date in Manila time (UTC+8, no daylight saving). */
const MANILA_OFFSET = 8 * 60 * MINUTE;

function dayIndex(timestamp: number): number {
  return Math.floor((timestamp + MANILA_OFFSET) / DAY);
}

function daysAgo(createdAt: string | null, now: number): number | null {
  const created = Date.parse(createdAt ?? '');
  if (Number.isNaN(created)) return null;
  return Math.max(0, dayIndex(now) - dayIndex(created));
}

/** "Just now", "5m ago", "3h ago", "Yesterday", "2d ago", then a date. */
export function formatRelativeTime(
  createdAt: string | null,
  now: number,
  copy: OfficeUpdatesCopy,
): string {
  const created = Date.parse(createdAt ?? '');
  const days = daysAgo(createdAt, now);
  if (days === null) return '';
  const elapsed = now - created;
  if (days === 0) {
    if (elapsed < MINUTE) return copy.relative.justNow;
    if (elapsed < 60 * MINUTE) return copy.relative.minutes(Math.floor(elapsed / MINUTE));
    return copy.relative.hours(Math.floor(elapsed / (60 * MINUTE)));
  }
  if (days === 1) return copy.relative.yesterday;
  if (days < 7) return copy.relative.days(days);
  return formatDate(created, '');
}

export function dayGroupOf(createdAt: string | null, now: number): NotificationDayGroup {
  const days = daysAgo(createdAt, now);
  if (days === null) return 'older';
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return 'thisWeek';
  return 'older';
}

export type InboxItem =
  | { type: 'header'; key: string; label: string }
  | {
      type: 'row';
      key: string;
      /** The item the row shows: the group's newest when grouped. */
      notification: MobileNotification;
      timeLabel: string;
      first: boolean;
      /** Set when several items share a case; the rest of them sit behind "+N more". */
      group: NotificationGroup | null;
      more: { notification: MobileNotification; timeLabel: string }[];
    };

export function sortNewestFirst(notifications: MobileNotification[]): MobileNotification[] {
  return [...notifications].sort(
    (first, second) =>
      (Date.parse(second.createdAt ?? '') || 0) - (Date.parse(first.createdAt ?? '') || 0),
  );
}

/**
 * Newest first, with a day header before each day. With `group`, items that
 * share a case (or the server's group key) collapse into one row for the newest
 * item; a single-item group is an ordinary row. `limit` keeps only that many
 * newest rows (after grouping), so a short list never draws the whole history.
 */
export function buildInboxItems(
  notifications: MobileNotification[],
  now: number,
  copy: OfficeUpdatesCopy,
  options: { group?: boolean; limit?: number } = {},
): InboxItem[] {
  const sorted = sortNewestFirst(notifications);
  const entries = options.group
    ? groupNotifications(sorted).map((group) => ({
        notification: group.newest,
        group: group.others.length > 0 ? group : null,
      }))
    : sorted.map((notification) => ({ notification, group: null as NotificationGroup | null }));
  const shown = options.limit === undefined ? entries : entries.slice(0, options.limit);
  const items: InboxItem[] = [];
  let currentGroup: NotificationDayGroup | null = null;
  for (const { notification, group } of shown) {
    const day = dayGroupOf(notification.createdAt, now);
    const first = day !== currentGroup;
    if (first) {
      currentGroup = day;
      items.push({ type: 'header', key: `header:${day}`, label: copy.groups[day] });
    }
    items.push({
      type: 'row',
      key: group ? `group:${group.key}` : notification.id,
      notification,
      timeLabel: formatRelativeTime(notification.createdAt, now, copy),
      first,
      group,
      more: (group?.others ?? []).map((other) => ({
        notification: other,
        timeLabel: formatRelativeTime(other.createdAt, now, copy),
      })),
    });
  }
  return items;
}
