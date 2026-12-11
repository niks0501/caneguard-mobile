import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { farmerInquiryRoute, isFarmerInquiryEvent } from '@/features/notifications/domain/farmerInquiryRoute';
import {
  farmerAdviceRoute,
  notificationDestinationRoute,
  type NotificationDestination,
} from '@/features/notifications/services/resolveNotificationDestination';
import { updatesFilterForCategory, type PushPayload } from '@/features/push/domain/pushPayload';

export interface PushTapDeps {
  /** Farmer pushes open owned inquiries or read-only advice, never inspector screens. */
  audience?: 'farmer' | 'inspector';
  /** Looks one cached notification up (after the refresh below). */
  findNotification: (notificationId: string) => Promise<MobileNotification | null>;
  markRead: (notificationId: string) => Promise<void>;
  /** Opens a route; the caller owns the router. */
  navigate: (href: unknown) => void;
  /** The existing "Not on this phone" message. */
  notifyNotOnPhone: () => void;
  /** Pulls the newest inbox so the tapped item is on the phone; failures are ignored. */
  refresh: () => Promise<unknown>;
  refreshAdvisories: () => Promise<unknown>;
  resolveDestination: (notification: MobileNotification) => Promise<NotificationDestination>;
}

export type PushTapResult = 'item' | 'updates' | 'updates-not-on-phone' | 'home' | 'ignored';

function openUpdates(deps: PushTapDeps, filter: 'all' | 'todo' | 'advisories'): void {
  deps.navigate(
    filter === 'all'
      ? { pathname: '/notifications' }
      : { pathname: '/notifications', params: { filter } },
  );
}

/**
 * Sends a tapped push where it belongs. The payload is untrusted: a single push
 * only supplies the notification id, and the destination always comes from the
 * inbox cache or the server, never from ids inside the push.
 */
export async function routePushTap(payload: PushPayload, deps: PushTapDeps): Promise<PushTapResult> {
  if (payload.kind === 'broadcast') {
    if (deps.audience !== 'farmer') return 'ignored';
    void deps.refreshAdvisories().catch(() => undefined);
    deps.navigate({ pathname: '/home' });
    return 'home';
  }
  if (payload.kind !== 'single') {
    // A group or summary has no single case. Refresh so the list is current on arrival.
    void deps.refresh().catch(() => undefined);
    openUpdates(deps, updatesFilterForCategory(payload.category));
    return 'updates';
  }

  try {
    await deps.refresh();
  } catch {
    // The cache may still hold the item; keep going.
  }

  let notification: MobileNotification | null = null;
  try {
    notification = await deps.findNotification(payload.notificationId);
  } catch {
    notification = null;
  }
  if (!notification) {
    openUpdates(deps, 'all');
    deps.notifyNotOnPhone();
    return 'updates-not-on-phone';
  }

  if (deps.audience === 'farmer' && isFarmerInquiryEvent(notification.eventType)) {
    const route = farmerInquiryRoute(notification);
    if (!route) {
      openUpdates(deps, 'all');
      deps.notifyNotOnPhone();
      return 'updates-not-on-phone';
    }
    void deps.markRead(notification.id).catch(() => undefined);
    deps.navigate(route);
    return 'item';
  }

  // Acknowledge first, best effort: a failed read never blocks opening the item.
  void deps.markRead(notification.id).catch(() => undefined);

  if (deps.audience === 'farmer') {
    deps.navigate(farmerAdviceRoute(notification.id));
    return 'item';
  }

  if (notification.content || notification.advisory) {
    deps.navigate({ pathname: '/notification-details', params: { id: notification.id } });
    return 'item';
  }

  let destination: NotificationDestination = { kind: 'unavailable' };
  try {
    destination = await deps.resolveDestination(notification);
  } catch {
    // Settle on unavailable below.
  }
  const route = notificationDestinationRoute(destination);
  if (!route) {
    openUpdates(deps, 'all');
    deps.notifyNotOnPhone();
    return 'updates-not-on-phone';
  }
  deps.navigate(route);
  return 'item';
}
