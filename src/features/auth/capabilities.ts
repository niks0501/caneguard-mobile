import type { MobileUser } from './types';

/**
 * The server grants inspector authoring (reports, assignments, surveys) by
 * pilot-district membership and reports it as `capabilities` on /mobile/auth/me.
 * A role alone is not enough; a missing or empty list means no authoring.
 */
export const REPORT_SUBMIT_CAPABILITY = 'report:submit';
export const ASSIGNMENT_READ_CAPABILITY = 'assignment:read';
export const ASSIGNMENT_COMPLETE_CAPABILITY = 'assignment:complete';
/** Granted to a farmer only while the server's farmer-notifications switch is on. */
export const FARMER_NOTIFICATION_CAPABILITY = 'farmer:notification';

export function hasCapability(
  user: Pick<MobileUser, 'capabilities'> | null | undefined,
  capability: string,
): boolean {
  return Boolean(user?.capabilities?.includes(capability));
}

export function canAuthorInspectorWork(
  user: Pick<MobileUser, 'capabilities' | 'role'> | null | undefined,
): boolean {
  return (
    user?.role === 'field_reporter' &&
    hasCapability(user, REPORT_SUBMIT_CAPABILITY)
  );
}

export function canReadFieldValidationAssignments(
  user: Pick<MobileUser, 'capabilities' | 'role'> | null | undefined,
): boolean {
  return (
    user?.role === 'field_reporter' &&
    hasCapability(user, ASSIGNMENT_READ_CAPABILITY)
  );
}

export function canCompleteFieldValidation(
  user: Pick<MobileUser, 'capabilities' | 'role'> | null | undefined,
): boolean {
  return (
    user?.role === 'field_reporter' &&
    hasCapability(user, ASSIGNMENT_COMPLETE_CAPABILITY)
  );
}

/** A farmer sees office updates only when the server granted the capability, never by role alone. */
export function canReadFarmerNotifications(
  user: Pick<MobileUser, 'capabilities' | 'role'> | null | undefined,
): boolean {
  return user?.role === 'farmer' && hasCapability(user, FARMER_NOTIFICATION_CAPABILITY);
}

/**
 * Whether this account may call the notification feed at all. Inspectors keep
 * the existing behavior; a farmer needs `farmer:notification`, so with the
 * switch off nothing is requested and nothing changes for them.
 */
export function canUseNotificationFeed(
  user: Pick<MobileUser, 'capabilities' | 'role'> | null | undefined,
): boolean {
  return user?.role === 'farmer' ? canReadFarmerNotifications(user) : true;
}

/** Only a fully well-formed list is usable; anything malformed grants nothing. */
export function normalizeCapabilities(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const capabilities = value.filter(
    (item): item is string => typeof item === 'string' && item.trim() !== '',
  );
  return capabilities.length === value.length ? capabilities : [];
}
