import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { downloadVisitsOnce } from '@/features/mobile-data/services/downloadCoordinator';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import {
  resolveNotificationDestination,
  type NotificationDestination,
} from '@/features/notifications/services/resolveNotificationDestination';
import { OfficeUpdatesPanel } from '@/features/notifications/components/OfficeUpdatesPanel';
import { useMobileNotifications } from '@/features/notifications/hooks/useMobileNotifications';
import { useNotificationDestinations } from '@/features/notifications/hooks/useNotificationDestinations';
import { useOpenMobileNotification } from '@/features/notifications/hooks/useOpenMobileNotification';

export interface OfficeUpdatesContextValue {
  close: () => void;
  isOpen: boolean;
  open: () => void;
  unreadCount: number;
}

/** What the full Updates screen reads: the same data and handlers the panel uses. */
export interface OfficeUpdatesInboxValue {
  destinations: Map<string, NotificationDestination>;
  errorMessage: string | null;
  markAllRead: () => Promise<void>;
  notifications: MobileNotification[];
  onNotificationPress: (notification: MobileNotification) => void | Promise<void>;
  partial: boolean;
  readActionError: string | null;
  refresh: () => Promise<boolean>;
  refreshing: boolean;
  /** The screen calls this while it is shown so destinations resolve for the whole history. */
  registerInboxScreen: () => () => void;
}

const EMPTY_DESTINATIONS = new Map<string, NotificationDestination>();

const OfficeUpdatesInboxContext = createContext<OfficeUpdatesInboxValue>({
  destinations: EMPTY_DESTINATIONS,
  errorMessage: null,
  markAllRead: async () => {},
  notifications: [],
  onNotificationPress: () => {},
  partial: false,
  readActionError: null,
  refresh: async () => false,
  refreshing: false,
  registerInboxScreen: () => () => {},
});

export const OfficeUpdatesInboxProvider = OfficeUpdatesInboxContext.Provider;

export function useOfficeUpdatesInbox(): OfficeUpdatesInboxValue {
  return useContext(OfficeUpdatesInboxContext);
}

const OfficeUpdatesContext = createContext<OfficeUpdatesContextValue>({
  close: () => {},
  isOpen: false,
  open: () => {},
  unreadCount: 0,
});

export function useOfficeUpdates(): OfficeUpdatesContextValue {
  return useContext(OfficeUpdatesContext);
}

/**
 * Owns the one floating office-updates panel and the unread count that the
 * Home pill and the Activity tab both read. The panel is rendered here so the
 * whole app shares one instance: tapping the Home pill or the Activity bell
 * opens the same surface over the current screen, and nothing is added to the
 * page behind it.
 *
 * The provider reads the shared owner cache without its own focus refresh and
 * without a mount refresh: the attention lifecycle and the Home screen already
 * start that read, and the owner store keeps them from turning into repeated
 * requests, so a third entry point on cold start only cost a duplicate cache
 * read and a duplicate state write.
 */
export function OfficeUpdatesProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const [inboxScreens, setInboxScreens] = useState(0);
  const notifications = useMobileNotifications(true, false);
  // The panel and the Updates screen are the only consumers of the resolved
  // destinations, and neither is shown most of the session, so the resolution
  // waits for the first open instead of running on cold start beside the Home
  // attention card.
  const destinations = useNotificationDestinations(
    notifications.notifications,
    isOpen || inboxScreens > 0,
  );
  const { markAllRead, markRead, refresh, unreadCount } = notifications;

  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  const registerInboxScreen = useCallback(() => {
    setInboxScreens((count) => count + 1);
    return () => setInboxScreens((count) => Math.max(0, count - 1));
  }, []);

  const database = useCaneGuardDatabase();
  const { user } = useAuth();
  const ownerIdentity = user?.uuid ?? null;
  const resolveAgain = useCallback(
    (notification: MobileNotification) =>
      ownerIdentity && database !== EMPTY_DATABASE
        ? resolveNotificationDestination(database, ownerIdentity, notification, {
            fetchVisitsOnMiss: downloadVisitsOnce,
          })
        : Promise.resolve<NotificationDestination>({ kind: 'unavailable' }),
    [database, ownerIdentity],
  );
  const openNotification = useOpenMobileNotification({
    destinations,
    markRead,
    onClose: close,
    resolveAgain,
  });

  const value = useMemo(
    () => ({ close, isOpen, open, unreadCount }),
    [close, isOpen, open, unreadCount],
  );

  const forceRefresh = useCallback(() => refresh(), [refresh]);
  const inbox = useMemo<OfficeUpdatesInboxValue>(
    () => ({
      destinations,
      errorMessage: notifications.errorMessage,
      markAllRead,
      notifications: notifications.notifications,
      onNotificationPress: openNotification,
      partial: notifications.partial,
      readActionError: notifications.readActionError,
      refresh: forceRefresh,
      refreshing: notifications.refreshing,
      registerInboxScreen,
    }),
    [
      destinations,
      forceRefresh,
      markAllRead,
      notifications.errorMessage,
      notifications.notifications,
      notifications.partial,
      notifications.readActionError,
      notifications.refreshing,
      openNotification,
      registerInboxScreen,
    ],
  );

  return (
    <OfficeUpdatesContext.Provider value={value}>
      <OfficeUpdatesInboxContext.Provider value={inbox}>
      {children}
      <OfficeUpdatesPanel
        destinations={destinations}
        errorMessage={notifications.errorMessage}
        notifications={notifications.notifications}
        onClose={close}
        onMarkAllRead={markAllRead}
        onNotificationPress={openNotification}
        partial={notifications.partial}
        readActionError={notifications.readActionError}
        visible={isOpen}
      />
      </OfficeUpdatesInboxContext.Provider>
    </OfficeUpdatesContext.Provider>
  );
}
