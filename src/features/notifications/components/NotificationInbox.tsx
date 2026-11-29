import { Feather } from '@expo/vector-icons';
import { useCallback, useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';
import { Radius, Spacing, Typography } from '@/constants/theme';
import {
  NotificationDayHeader,
  NotificationRow,
  type NotificationRowActions,
} from '@/features/notifications/components/NotificationRow';
import { UndoSnackbar } from '@/features/notifications/components/UndoSnackbar';
import { buildInboxItems } from '@/features/notifications/domain/notificationTime';
import { useArchiveUndo } from '@/features/notifications/hooks/useArchiveUndo';
import { useMarkAllReadUndo } from '@/features/notifications/hooks/useMarkAllReadUndo';
import { useNow } from '@/features/notifications/hooks/useNow';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy, useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

/**
 * The panel is a content-sized card capped at 72% of the viewport, so its list
 * cannot own a virtualized viewport. Only this many newest updates are ever
 * drawn, which keeps the panel's first paint and scroll cost independent of the
 * cached notification history. The full history lives on the Updates screen.
 */
export const RECENT_NOTIFICATION_COUNT = 10;

/** What the rows need from the provider to archive, mark unread and send mark-all with a checkpoint. */
export interface NotificationRowSupport {
  archive: (notificationId: string) => void | Promise<void>;
  capable: boolean;
  setRead: (notificationId: string, isRead: boolean) => void | Promise<void>;
  /** Called before the panel navigates away (to settings) so it can close. */
  onNavigate?: () => void;
  syncBefore: string | null;
  unarchive: (notificationId: string) => void | Promise<void>;
}

export function NotificationInbox({
  audience,
  destinations,
  errorMessage,
  notifications,
  onMarkAllRead,
  partial,
  onNotificationPress,
  readActionError,
  rowSupport,
}: {
  audience?: 'farmer' | 'inspector';
  destinations: Map<string, NotificationDestination>;
  errorMessage: string | null;
  notifications: MobileNotification[];
  onMarkAllRead: () => void | Promise<void>;
  partial: boolean;
  onNotificationPress: (notification: MobileNotification) => void;
  readActionError: string | null;
  rowSupport?: NotificationRowSupport;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const isEnglish = useOptionalLanguage() === 'en';
  const now = useNow();
  const markAll = useMarkAllReadUndo({
    markAllRead: onMarkAllRead,
    notifications,
    snapshotBefore: rowSupport?.capable ? rowSupport.syncBefore : null,
  });
  const { unreadCount } = markAll;
  const archiveUndo = useArchiveUndo({
    archive: rowSupport?.archive ?? noop,
    unarchive: rowSupport?.unarchive ?? noop,
  });
  const setRead = rowSupport?.setRead;
  const onNavigate = rowSupport?.onNavigate;
  const openSettings = useCallback(() => {
    onNavigate?.();
    router.push('/notification-settings' as never);
  }, [onNavigate]);
  const rowActions = useMemo<NotificationRowActions | undefined>(
    () =>
      rowSupport?.capable && setRead
        ? {
            archive: archiveUndo.archiveItems,
            openSettings,
            setRead: (items, isRead) => {
              for (const item of items) void setRead(item.id, isRead);
            },
          }
        : undefined,
    [archiveUndo.archiveItems, openSettings, rowSupport?.capable, setRead],
  );
  const [expandedKeys, setExpandedKeys] = useState<ReadonlySet<string>>(new Set());
  const toggleExpanded = useCallback((key: string) => {
    setExpandedKeys((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);
  // Only the newest few rows are ever drawn, so the panel's first paint and
  // scroll cost do not depend on the cached history; the list is derived once
  // per notification change. The full history lives on the Updates screen.
  const items = useMemo(
    () =>
      buildInboxItems(markAll.notifications, now, copy, {
        group: true,
        limit: RECENT_NOTIFICATION_COUNT,
      }),
    [copy, markAll.notifications, now],
  );

  return (
    <View testID="activity.notifications" style={styles.container}>
      <View style={styles.header}>
        <View style={styles.copy}>
          <Text style={[styles.title, { color: theme.primaryDark }]}>{copy.title}</Text>
          <Text style={[styles.message, { color: theme.textSecondary }]}>
            {unreadCount > 0 ? copy.unread(unreadCount) : copy.allRead}
          </Text>
          {errorMessage ? (
            <Text accessibilityLiveRegion="assertive" style={[styles.error, { color: theme.danger }]}>
              {isEnglish ? errorMessage : copy.loadError}
            </Text>
          ) : null}
          {partial ? (
            <Text accessibilityLiveRegion="polite" style={[styles.message, { color: theme.warning }]}>
              {copy.partial}
            </Text>
          ) : null}
          {readActionError ? (
            <Text accessibilityLiveRegion="assertive" style={[styles.error, { color: theme.danger }]}>
              {isEnglish ? readActionError : copy.readError}
            </Text>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={copy.markAllReadLabel}
          accessibilityState={{ disabled: unreadCount === 0 }}
          disabled={unreadCount === 0}
          onPress={markAll.start}
          style={({ pressed }) => [
            styles.markAll,
            {
              backgroundColor: theme.surfaceMuted,
              borderColor: theme.border,
              opacity: unreadCount === 0 ? 0.5 : 1,
            },
            pressed && unreadCount > 0 ? styles.pressed : null,
          ]}>
          <Feather name="check-circle" size={16} color={theme.primaryDark} />
          <Text style={[styles.markAllText, { color: theme.primaryDark }]}>{copy.markAllRead}</Text>
        </Pressable>
      </View>

      {markAll.undoable ? (
        <UndoSnackbar message={copy.markedRead} onUndo={markAll.undo} />
      ) : null}
      {archiveUndo.undoable ? (
        <UndoSnackbar
          message={copy.archived}
          onUndo={archiveUndo.undo}
          undoLabel={copy.undoArchiveLabel}
        />
      ) : null}

      {items.length === 0 ? (
        <Text style={[styles.empty, { color: theme.textSecondary }]}>{audience === 'farmer' ? copy.farmerEmpty : copy.empty}</Text>
      ) : (
        <View>
          {items.map((item) =>
            item.type === 'header' ? (
              <NotificationDayHeader key={item.key} label={item.label} />
            ) : (
              <NotificationRow
                audience={audience}
                backgroundColor={theme.surfaceElevated}
                destination={destinations.get(item.notification.id)}
                expanded={item.group ? expandedKeys.has(item.group.key) : false}
                group={item.group}
                key={item.key}
                more={item.more}
                notification={item.notification}
                onPress={onNotificationPress}
                onToggleExpanded={toggleExpanded}
                rowActions={rowActions}
                showDivider={!item.first}
                timeLabel={item.timeLabel}
              />
            ),
          )}
        </View>
      )}
    </View>
  );
}

function noop(): void {}

const styles = StyleSheet.create({
  container: { gap: Spacing.md },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
  copy: { flex: 1, gap: Spacing.xs },
  title: { ...Typography.bodySmall, fontWeight: '800' },
  message: { ...Typography.caption },
  error: { ...Typography.caption },
  empty: { ...Typography.caption },
  markAll: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: Radius.full,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
  },
  markAllText: { ...Typography.caption, fontWeight: '800' },
  pressed: { opacity: 0.72 },
});
