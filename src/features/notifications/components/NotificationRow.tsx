import { Feather } from '@expo/vector-icons';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, Typography } from '@/constants/theme';
import {
  getNotificationPresentation,
  type NotificationCategory,
} from '@/features/notifications/domain/notificationPresentation';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

type Theme = ReturnType<typeof useTheme>;

function chipColors(theme: Theme, category: NotificationCategory) {
  switch (category) {
    case 'action_needed':
      return { background: theme.warningBg, foreground: theme.warning };
    case 'advisory':
      return { background: theme.successBg, foreground: theme.success };
    case 'reminder':
      return { background: theme.surfaceMuted, foreground: theme.primaryDark };
    case 'update':
      return { background: theme.infoBg, foreground: theme.info };
  }
}

export function NotificationDayHeader({ label }: { label: string }) {
  const theme = useTheme();
  return (
    <Text
      accessibilityRole="header"
      style={[styles.dayHeader, { color: theme.textSecondary }]}>
      {label}
    </Text>
  );
}

/**
 * One office-update row, shared by the panel and the full Updates screen.
 * Memoized so a parent re-render that does not change the notification, its
 * resolved destination, its time label or the memoized press handler cannot
 * re-render every row in the list.
 */
export const NotificationRow = memo(function NotificationRow({
  destination,
  notification,
  onPress,
  showDivider,
  timeLabel,
}: {
  destination: NotificationDestination | undefined;
  notification: MobileNotification;
  onPress: (notification: MobileNotification) => void;
  showDivider: boolean;
  timeLabel: string;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  // Office-authored text is shown exactly as the office wrote it.
  const { title, message } = notification;
  const presentation = getNotificationPresentation(notification.eventType);
  const chip = chipColors(theme, presentation.category);
  const urgent = presentation.priority === 'urgent';
  const actionable =
    Boolean(notification.content || notification.advisory) ||
    (destination !== undefined && destination.kind !== 'unavailable');
  const meta =
    destination?.kind === 'unavailable'
      ? copy.notOnPhone
      : `${notification.referenceCode ?? copy.caseActivity}${timeLabel ? ` · ${timeLabel}` : ''}`;

  return (
    <Pressable
      testID={`activity.notification.${notification.id}`}
      accessibilityRole={actionable ? 'button' : 'text'}
      accessibilityLabel={`${notification.isRead ? '' : `${copy.unreadLabel}. `}${title}: ${message}`}
      onPress={() => onPress(notification)}
      style={({ pressed }) => [
        styles.item,
        {
          borderLeftColor: urgent ? theme.warning : 'transparent',
          borderTopColor: theme.divider,
          borderTopWidth: showDivider ? 1 : 0,
        },
        pressed && actionable ? styles.pressed : null,
      ]}>
      <View style={[styles.chip, { backgroundColor: chip.background }]}>
        <Feather name={presentation.icon} size={18} color={chip.foreground} />
      </View>
      <View style={styles.itemCopy}>
        <View style={styles.itemTitleRow}>
          <Text
            style={[
              styles.itemTitle,
              { color: theme.primaryDark, fontWeight: notification.isRead ? '500' : '800' },
            ]}>
            {title}
          </Text>
          {!notification.isRead ? (
            <View style={[styles.dot, { backgroundColor: theme.primary }]} />
          ) : null}
        </View>
        <Text style={[styles.itemMessage, { color: theme.textSecondary }]}>{message}</Text>
        <Text style={[styles.meta, { color: theme.textSecondary }]}>{meta}</Text>
      </View>
      {actionable ? <Feather name="chevron-right" size={18} color={theme.textSecondary} /> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  dayHeader: {
    ...Typography.caption,
    fontWeight: '800',
    paddingTop: Spacing.sm,
    textTransform: 'uppercase',
  },
  item: {
    alignItems: 'center',
    borderLeftWidth: 3,
    flexDirection: 'row',
    gap: Spacing.sm,
    minHeight: 64,
    paddingLeft: Spacing.xs,
    paddingVertical: Spacing.sm,
  },
  chip: {
    alignItems: 'center',
    borderRadius: Radius.full,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  itemCopy: { flex: 1, gap: Spacing.xs },
  itemTitleRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.xs },
  itemTitle: { ...Typography.caption, flexShrink: 1 },
  dot: { borderRadius: Radius.full, height: 8, width: 8 },
  itemMessage: { ...Typography.caption },
  meta: { ...Typography.caption },
  pressed: { opacity: 0.72 },
});
