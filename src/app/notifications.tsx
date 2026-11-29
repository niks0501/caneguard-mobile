import { Feather } from '@expo/vector-icons';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { FARMER_COPY } from '@/constants/copy';
import { Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { NotificationFilterChips } from '@/features/notifications/components/NotificationFilterChips';
import {
  NotificationDayHeader,
  NotificationRow,
} from '@/features/notifications/components/NotificationRow';
import { UndoSnackbar } from '@/features/notifications/components/UndoSnackbar';
import {
  countNotificationsByFilter,
  filterNotifications,
  type NotificationFilter,
} from '@/features/notifications/domain/notificationFilters';
import { buildInboxItems, type InboxItem } from '@/features/notifications/domain/notificationTime';
import { useMarkAllReadUndo } from '@/features/notifications/hooks/useMarkAllReadUndo';
import { useNow } from '@/features/notifications/hooks/useNow';
import { useOfficeUpdatesInbox } from '@/features/notifications/providers/OfficeUpdatesProvider';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/** The whole cached office-update history, filterable and grouped by day. */
export default function NotificationsScreen() {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const isEnglish = copy === FARMER_COPY.en.officeUpdates;
  const inbox = useOfficeUpdatesInbox();
  const { registerInboxScreen } = inbox;
  const [filter, setFilter] = useState<NotificationFilter>('all');
  const now = useNow();
  const markAll = useMarkAllReadUndo({
    markAllRead: inbox.markAllRead,
    notifications: inbox.notifications,
  });

  useEffect(() => registerInboxScreen(), [registerInboxScreen]);

  const counts = useMemo(() => countNotificationsByFilter(markAll.notifications), [markAll.notifications]);
  const items = useMemo(
    () => buildInboxItems(filterNotifications(markAll.notifications, filter), now, copy),
    [copy, filter, markAll.notifications, now],
  );
  const { destinations, onNotificationPress } = inbox;

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<InboxItem>) =>
      item.type === 'header' ? (
        <NotificationDayHeader label={item.label} />
      ) : (
        <NotificationRow
          destination={destinations.get(item.notification.id)}
          notification={item.notification}
          onPress={onNotificationPress}
          showDivider={!item.first}
          timeLabel={item.timeLabel}
        />
      ),
    [destinations, onNotificationPress],
  );

  const unreadCount = markAll.unreadCount;

  const header = (
    <View style={styles.listHeader}>
      <View style={styles.summaryRow}>
        <Text style={[styles.summary, { color: theme.textSecondary }]}>
          {unreadCount > 0 ? copy.unread(unreadCount) : copy.allRead}
        </Text>
        <Pressable
          accessibilityLabel={copy.markAllReadLabel}
          accessibilityRole="button"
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
          ]}
          testID="notifications.mark-all-read">
          <Feather name="check-circle" size={16} color={theme.primaryDark} />
          <Text style={[styles.markAllText, { color: theme.primaryDark }]}>{copy.markAllRead}</Text>
        </Pressable>
      </View>
      {inbox.errorMessage ? (
        <Text accessibilityLiveRegion="assertive" style={[styles.message, { color: theme.danger }]}>
          {isEnglish ? inbox.errorMessage : copy.loadError}
        </Text>
      ) : null}
      {inbox.partial ? (
        <Text accessibilityLiveRegion="polite" style={[styles.message, { color: theme.warning }]}>
          {copy.partial}
        </Text>
      ) : null}
      {inbox.readActionError ? (
        <Text accessibilityLiveRegion="assertive" style={[styles.message, { color: theme.danger }]}>
          {isEnglish ? inbox.readActionError : copy.readError}
        </Text>
      ) : null}
      <NotificationFilterChips counts={counts} onChange={setFilter} selected={filter} />
    </View>
  );

  return (
    <SafeAreaView
      edges={['top', 'bottom']}
      style={[styles.safe, { backgroundColor: theme.background }]}
      testID="notifications.screen">
      <BrandedScreenHeader title={copy.screenTitle} subtitle={copy.title} />
      <View style={styles.body}>
        <FlashList
          contentContainerStyle={styles.content}
          data={items}
          extraData={destinations}
          getItemType={(item) => item.type}
          keyExtractor={(item) => item.key}
          ListEmptyComponent={
            <Text
              style={[styles.empty, { color: theme.textSecondary }]}
              testID="notifications.empty">
              {copy.filterEmpty[filter]}
            </Text>
          }
          ListHeaderComponent={header}
          onRefresh={() => {
            void inbox.refresh();
          }}
          refreshing={inbox.refreshing}
          renderItem={renderItem}
          showsVerticalScrollIndicator={false}
          testID="notifications.list"
        />
        {markAll.undoable ? (
          <View style={styles.snackbar}>
            <UndoSnackbar message={copy.markedRead} onUndo={markAll.undo} />
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: { alignSelf: 'center', flex: 1, maxWidth: Layout.mobileMaxWidth, width: '100%' },
  content: { paddingBottom: Spacing['2xl'], paddingHorizontal: Spacing.lg },
  listHeader: { gap: Spacing.sm, paddingBottom: Spacing.sm, paddingTop: Spacing.md },
  summaryRow: { alignItems: 'center', flexDirection: 'row', gap: Spacing.sm },
  summary: { ...Typography.caption, flex: 1 },
  message: { ...Typography.caption },
  markAll: {
    alignItems: 'center',
    borderRadius: Radius.full,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.xs,
    minHeight: 44,
    paddingHorizontal: Spacing.md,
  },
  markAllText: { ...Typography.caption, fontWeight: '800' },
  empty: { ...Typography.caption, paddingVertical: Spacing.lg },
  snackbar: { bottom: Spacing.lg, left: Spacing.lg, position: 'absolute', right: Spacing.lg },
  pressed: { opacity: 0.72 },
});
