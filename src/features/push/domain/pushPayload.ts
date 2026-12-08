import type { PushCategoryId } from '@/constants/copy';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORIES: readonly PushCategoryId[] = ['action_needed', 'advisory', 'update', 'reminder'];

export type PushPayload =
  | { kind: 'broadcast'; notificationId: string }
  | { kind: 'single'; notificationId: string }
  | { kind: 'group'; category: PushCategoryId | null }
  | { kind: 'summary'; category: PushCategoryId | null };

export function isPushCategory(value: unknown): value is PushCategoryId {
  return typeof value === 'string' && (CATEGORIES as readonly string[]).includes(value);
}

/**
 * Reads untrusted push data. Broadcasts use the server's type discriminator;
 * other single pushes retain only their notification ID.
 */
export function parsePushPayload(data: unknown): PushPayload | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const category = isPushCategory(record.category) ? record.category : null;

  switch (record.kind) {
    case 'single':
      return typeof record.notification_id === 'string' && UUID_PATTERN.test(record.notification_id)
        ? { kind: record.type === 'farmer_broadcast' ? 'broadcast' : 'single', notificationId: record.notification_id.toLowerCase() }
        : null;
    case 'group':
      return { kind: 'group', category };
    case 'summary':
      return { kind: 'summary', category };
    default:
      return null;
  }
}

/** The Updates screen filter that matches a push's category; other categories show everything. */
export function updatesFilterForCategory(
  category: PushCategoryId | null,
): 'all' | 'todo' | 'advisories' {
  if (category === 'action_needed') return 'todo';
  if (category === 'advisory') return 'advisories';
  return 'all';
}
