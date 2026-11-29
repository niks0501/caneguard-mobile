import { Feather } from '@expo/vector-icons';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';
import { FARMER_COPY } from '@/constants/copy';
import { Radius, Spacing, Typography } from '@/constants/theme';
import {
  NotificationDayHeader,
  NotificationRow,
} from '@/features/notifications/components/NotificationRow';
import { UndoSnackbar } from '@/features/notifications/components/UndoSnackbar';
import { buildInboxItems, sortNewestFirst } from '@/features/notifications/domain/notificationTime';
import { useMarkAllReadUndo } from '@/features/notifications/hooks/useMarkAllReadUndo';
import { useNow } from '@/features/notifications/hooks/useNow';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/**
 * The panel is a content-sized card capped at 72% of the viewport, so its list
 * cannot own a virtualized viewport. Only this many newest updates are ever
 * drawn, which keeps the panel's first paint and scroll cost independent of the
 * cached notification history. The full history lives on the Updates screen.
 */
export const RECENT_NOTIFICATION_COUNT = 10;

export function NotificationInbox({
  destinations,
  errorMessage,
  notifications,
  onMarkAllRead,
  partial,
  onNotificationPress,
  readActionError,
}: {
  destinations: Map<string, NotificationDestination>;
  errorMessage: string | null;
  notifications: MobileNotification[];
  onMarkAllRead: () => void | Promise<void>;
  partial: boolean;
  onNotificationPress: (notification: MobileNotification) => void;
  readActionError: string | null;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const isEnglish = copy === FARMER_COPY.en.officeUpdates;
  const now = useNow();
  const markAll = useMarkAllReadUndo({ markAllRead: onMarkAllRead, notifications });
  const { unreadCount } = markAll;
  // Sorting the whole cached notification history on every parent render is
  // what scales with the cache size. The panel only ever shows the newest ten,
  // so the sort is derived once per notification change.
  const items = useMemo(
    () =>
      buildInboxItems(
        sortNewestFirst(markAll.notifications).slice(0, RECENT_NOTIFICATION_COUNT),
        now,
        copy,
      ),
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

      {items.length === 0 ? (
        <Text style={[styles.empty, { color: theme.textSecondary }]}>{copy.empty}</Text>
      ) : (
        <View>
          {items.map((item) =>
            item.type === 'header' ? (
              <NotificationDayHeader key={item.key} label={item.label} />
            ) : (
              <NotificationRow
                destination={destinations.get(item.notification.id)}
                key={item.key}
                notification={item.notification}
                onPress={onNotificationPress}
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
