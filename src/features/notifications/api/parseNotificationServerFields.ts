import {
  NOTIFICATION_ACTION_IDS,
  type NotificationAction,
  type NotificationActionId,
  type NotificationActionTargetType,
  type NotificationCategory,
  type NotificationPriority,
  type NotificationServerFields,
} from '@/features/notifications/domain/notificationTypes';

const CATEGORIES: readonly NotificationCategory[] = ['action_needed', 'advisory', 'update', 'reminder'];
const PRIORITIES: readonly NotificationPriority[] = ['urgent', 'high', 'normal', 'low'];
const TARGET_TYPES: readonly NotificationActionTargetType[] = ['assignment', 'case', 'report', 'inquiry'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TITLE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,79}$/;
const GROUP_KEY_PATTERN = /^(case|event):\S{1,100}$/;
const MAX_PARAMS = 12;
const MAX_PARAM_LENGTH = 200;
const MAX_ACTIONS = 4;

/**
 * The optional Phase 2 fields of one notification. Every field is read
 * defensively: a missing or invalid value becomes null and the client falls
 * back to its own map, so a server that predates these fields parses exactly as
 * before and a bad value never costs the whole item.
 */
export function parseNotificationServerFields(
  value: Record<string, unknown>,
): NotificationServerFields {
  const archivedAt = parseArchivedAt(value.archived_at);
  return {
    category: oneOf(value.category, CATEGORIES),
    priority: oneOf(value.priority, PRIORITIES),
    titleKey: typeof value.title_key === 'string' && TITLE_KEY_PATTERN.test(value.title_key)
      ? value.title_key
      : null,
    params: parseParams(value.params),
    actions: parseActions(value.actions),
    groupKey: typeof value.group_key === 'string' && GROUP_KEY_PATTERN.test(value.group_key)
      ? value.group_key
      : null,
    archivedAt: archivedAt.value,
    hasArchiveField: archivedAt.explicit,
  };
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function parseArchivedAt(value: unknown): { value: string | null; explicit: boolean } {
  if (value === null) return { value: null, explicit: true };
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) {
    return { value, explicit: true };
  }
  return { value: null, explicit: false };
}

function parseParams(value: unknown): Record<string, string> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const params: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>).slice(0, MAX_PARAMS)) {
    if (!TITLE_KEY_PATTERN.test(key)) continue;
    if (typeof entry === 'string' && entry.trim() && entry.length <= MAX_PARAM_LENGTH) {
      params[key] = entry;
    } else if (typeof entry === 'number' && Number.isFinite(entry)) {
      params[key] = String(entry);
    }
  }
  return Object.keys(params).length > 0 ? params : null;
}

function parseActions(value: unknown): NotificationAction[] | null {
  if (!Array.isArray(value)) return null;
  const actions: NotificationAction[] = [];
  for (const entry of value.slice(0, MAX_ACTIONS)) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    // An id this build does not know is ignored; the row tap still works.
    const id = oneOf<NotificationActionId>(raw.id, NOTIFICATION_ACTION_IDS);
    const target = raw.target as Record<string, unknown> | null | undefined;
    if (!id || !target || typeof target !== 'object') continue;
    const type = oneOf<NotificationActionTargetType>(target.type, TARGET_TYPES);
    if (!type) continue;
    const uuid =
      typeof target.uuid === 'string' && UUID_PATTERN.test(target.uuid) ? target.uuid : null;
    if (target.uuid !== null && target.uuid !== undefined && uuid === null) continue;
    actions.push({ id, primary: raw.primary === true, target: { type, uuid } });
  }
  return actions.length > 0 ? actions : null;
}
