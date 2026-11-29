import { Feather } from '@expo/vector-icons';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { NotificationFreshnessLine } from '@/features/notifications/components/NotificationFreshnessLine';
import { NotificationFilterChips } from '@/features/notifications/components/NotificationFilterChips';
import {
  NotificationDayHeader,
  NotificationRow,
  type NotificationRowActions,
} from '@/features/notifications/components/NotificationRow';
import { UndoSnackbar } from '@/features/notifications/components/UndoSnackbar';
import { FARMER_NOTIFICATION_FILTERS } from '@/features/notifications/domain/farmerNotifications';
import {
  countNotificationsByFilter,
  filterNotifications,
  type NotificationFilter,
} from '@/features/notifications/domain/notificationFilters';
import { buildInboxItems, type InboxItem } from '@/features/notifications/domain/notificationTime';
import { useArchiveUndo } from '@/features/notifications/hooks/useArchiveUndo';
import { useMarkAllReadUndo } from '@/features/notifications/hooks/useMarkAllReadUndo';
import { useNow } from '@/features/notifications/hooks/useNow';
import { useOfficeUpdatesInbox } from '@/features/notifications/providers/OfficeUpdatesProvider';
import { PushPrimerCard } from '@/features/push/components/PushPrimerCard';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy, useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

/** One snackbar is a 44pt Undo button inside a rounded bar. */
const SNACKBAR_FALLBACK_HEIGHT = 44;

/** The whole cached office-update history, filterable and grouped by day. */
export default function NotificationsScreen() {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  // The server's own error text is English; any other language shows its own copy.
  const isEnglish = useOptionalLanguage() === 'en';
  const inbox = useOfficeUpdatesInbox();
  const { registerInboxScreen } = inbox;
  // A tapped group or summary push opens the screen already filtered to its category.
  const params = useLocalSearchParams<{ filter?: string }>();
  const isFarmer = inbox.audience === 'farmer';
  // A farmer has no To do list: a tapped group push opens All or Advisories instead.
  const initialFilter: NotificationFilter =
    (params.filter === 'todo' && !isFarmer) || params.filter === 'advisories' ? params.filter : 'all';
  const [chosen, setChosen] = useState<{ from: NotificationFilter; value: NotificationFilter } | null>(null);
  const filter = chosen && chosen.from === initialFilter ? chosen.value : initialFilter;
  const setFilter = useCallback(
    (value: NotificationFilter) => setChosen({ from: initialFilter, value }),
    [initialFilter],
  );
  const now = useNow();
  const markAll = useMarkAllReadUndo({
    markAllRead: inbox.markAllRead,
    notifications: inbox.notifications,
    snapshotBefore: inbox.capable ? inbox.syncBefore : null,
  });
  const archiveUndo = useArchiveUndo({ archive: inbox.archive, unarchive: inbox.unarchive });
  const { capable, setRead } = inbox;
  const openSettings = useCallback(() => router.push('/notification-settings' as never), []);
  const rowActions = useMemo<NotificationRowActions | undefined>(
    () =>
      capable
        ? {
            archive: archiveUndo.archiveItems,
            openSettings,
            setRead: (rows, isRead) => {
              for (const row of rows) void setRead(row.id, isRead);
            },
          }
        : undefined,
    [archiveUndo.archiveItems, capable, openSettings, setRead],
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
  // The snackbars float over the list; the list keeps enough room under its last row to clear them.
  const [snackbarHeight, setSnackbarHeight] = useState(0);
  const snackbarVisible = markAll.undoable || archiveUndo.undoable;
  const listBottomPadding = snackbarVisible
    ? Math.max(snackbarHeight, SNACKBAR_FALLBACK_HEIGHT) + Spacing.lg * 2
    : Spacing['2xl'];
  const onSnackbarLayout = useCallback(
    (event: LayoutChangeEvent) => setSnackbarHeight(event.nativeEvent.layout.height),
    [],
  );

  useEffect(() => registerInboxScreen(), [registerInboxScreen]);

  const counts = useMemo(() => countNotificationsByFilter(markAll.notifications), [markAll.notifications]);
  const items = useMemo(
    () => buildInboxItems(filterNotifications(markAll.notifications, filter), now, copy, { group: true }),
    [copy, filter, markAll.notifications, now],
  );
  const { destinations, onNotificationPress } = inbox;

  const renderItem = useCallback(
    ({ item }: ListRenderItemInfo<InboxItem>) =>
      item.type === 'header' ? (
        <NotificationDayHeader label={item.label} />
      ) : (
        <NotificationRow
          audience={inbox.audience}
          backgroundColor={theme.background}
          destination={destinations.get(item.notification.id)}
          expanded={item.group ? expandedKeys.has(item.group.key) : false}
          group={item.group}
          more={item.more}
          notification={item.notification}
          onPress={onNotificationPress}
          onToggleExpanded={toggleExpanded}
          rowActions={rowActions}
          showDivider={!item.first}
          timeLabel={item.timeLabel}
        />
      ),
    [destinations, expandedKeys, inbox.audience, onNotificationPress, rowActions, theme.background, toggleExpanded],
  );

  const unreadCount = markAll.unreadCount;

  const header = (
    <View style={styles.listHeader}>
      <NotificationFreshnessLine
        failed={Boolean(inbox.errorMessage)}
        lastSuccessfulAt={inbox.lastSuccessfulAt}
        onRetry={() => {
          void inbox.refresh();
        }}
        refreshing={inbox.refreshing}
      />
      <PushPrimerCard />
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
      <NotificationFilterChips
        counts={counts}
        filters={isFarmer ? FARMER_NOTIFICATION_FILTERS : undefined}
        onChange={setFilter}
        selected={filter}
      />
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
          contentContainerStyle={[styles.content, { paddingBottom: listBottomPadding }]}
          data={items}
          extraData={{ destinations, expandedKeys, rowActions }}
          getItemType={(item) => item.type}
          keyExtractor={(item) => item.key}
          ListEmptyComponent={
            <Text
              style={[styles.empty, { color: theme.textSecondary }]}
              testID="notifications.empty">
              {isFarmer ? copy.farmerFilterEmpty[filter === 'todo' ? 'all' : filter] : copy.filterEmpty[filter]}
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
        {snackbarVisible ? (
          <View onLayout={onSnackbarLayout} style={styles.snackbar} testID="notifications.snackbars">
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
          </View>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  body: { alignSelf: 'center', flex: 1, maxWidth: Layout.mobileMaxWidth, width: '100%' },
  content: { paddingHorizontal: Spacing.lg },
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
  snackbar: { bottom: Spacing.lg, gap: Spacing.sm, left: Spacing.lg, position: 'absolute', right: Spacing.lg },
  pressed: { opacity: 0.72 },
});
