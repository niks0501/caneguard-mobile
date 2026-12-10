import { Feather } from '@expo/vector-icons';
import { memo, useCallback, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import ReanimatedSwipeable, {
  SwipeDirection,
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';

import { Radius, Spacing, Typography } from '@/constants/theme';
import { NotificationActionSheet } from '@/features/notifications/components/NotificationActionSheet';
import { primaryNotificationAction } from '@/features/notifications/domain/notificationActions';
import { isFarmerInquiryEvent } from '@/features/notifications/domain/farmerInquiryRoute';
import type { NotificationGroup } from '@/features/notifications/domain/notificationGroups';
import {
  presentationOf,
  type NotificationCategory,
} from '@/features/notifications/domain/notificationPresentation';
import {
  notificationReason,
  type NotificationAudience,
} from '@/features/notifications/domain/notificationReason';
import { notificationText } from '@/features/notifications/domain/notificationText';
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
 * What a row's actions do. Present only when the server can archive and mark
 * unread, so an older server never shows them. Each acts on a list because a
 * grouped row stands for every item of its case.
 */
export interface NotificationRowActions {
  archive: (items: MobileNotification[]) => void;
  /** Opens notification settings from "Why am I seeing this?"; the link is hidden when absent. */
  openSettings?: () => void;
  setRead: (items: MobileNotification[], isRead: boolean) => void;
}

const MENU_SIZE = 44;
const SWIPE_PANEL_WIDTH = 96;

/**
 * One office-update row, shared by the panel and the full Updates screen.
 * Memoized so a parent re-render that does not change the notification, its
 * resolved destination, its time label or the memoized press handler cannot
 * re-render every row in the list.
 *
 * With `group`, the row stands for several items of one case: it shows the
 * newest, "+N more" expands the rest, and unread is the OR of the group.
 */
export const NotificationRow = memo(function NotificationRow({
  audience = 'inspector',
  backgroundColor,
  destination,
  expanded = false,
  group = null,
  more = [],
  notification,
  onPress,
  onToggleExpanded,
  rowActions,
  showDivider,
  timeLabel,
}: {
  /** Who is reading; it words "Why am I seeing this?". */
  audience?: NotificationAudience;
  /** The surface the row sits on; a swiped row slides over its action panel, so it needs an opaque one. */
  backgroundColor?: string;
  destination: NotificationDestination | undefined;
  expanded?: boolean;
  group?: NotificationGroup | null;
  more?: { notification: MobileNotification; timeLabel: string }[];
  notification: MobileNotification;
  onPress: (notification: MobileNotification) => void;
  onToggleExpanded?: (groupKey: string) => void;
  rowActions?: NotificationRowActions;
  showDivider: boolean;
  timeLabel: string;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const [sheet, setSheet] = useState<'closed' | 'menu' | 'why'>('closed');
  const reason = notificationReason(notification, audience, copy.why);
  const swipeable = useRef<SwipeableMethods>(null);
  // Office-authored text is shown as the office wrote it unless the server named
  // a known event with everything its wording needs.
  const { title, message } = notificationText(notification, copy);
  const presentation = presentationOf(notification);
  const chip = chipColors(theme, presentation.category);
  const unread = group ? group.unread : !notification.isRead;
  // The stripe flags something still waiting; once read it has done its job.
  const urgent = presentation.priority === 'urgent' && unread;
  const hasDetail = Boolean(notification.content || notification.advisory);
  const isFarmerInquiry = audience === 'farmer' && isFarmerInquiryEvent(notification.eventType);
  const actionable = isFarmerInquiry
    ? destination?.kind === 'farmer_inquiry'
    : hasDetail || (destination !== undefined && destination.kind !== 'unavailable');
  const meta =
    destination?.kind === 'unavailable'
      ? copy.notOnPhone
      : `${notification.referenceCode ?? copy.caseActivity}${timeLabel ? ` · ${timeLabel}` : ''}`;
  const categoryName = copy.categories[presentation.category];
  const moreCount = group?.others.length ?? 0;

  const primary = primaryNotificationAction(notification);
  // A button that can only end in "not on this phone" is not offered.
  const showPrimary = primary !== null && (isFarmerInquiry ? actionable : (hasDetail || destination?.kind !== 'unavailable'));

  const items = useMemo(
    () => group ? [group.newest, ...group.others] : [notification],
    [group, notification],
  );
  const toggleRead = useCallback(() => {
    if (!rowActions) return;
    if (unread) rowActions.setRead(items.filter((item) => !item.isRead), true);
    else rowActions.setRead([notification], false);
  }, [rowActions, unread, notification, items]);
  const archive = useCallback(() => rowActions?.archive(items), [rowActions, items]);

  const readActionLabel = unread ? copy.markRead : copy.markUnread;
  const accessibilityLabel = [
    unread ? sentence(copy.unreadLabel) : null,
    sentence(categoryName),
    sentence(`${title}: ${message}`),
    sentence(meta),
    moreCount > 0 ? sentence(copy.moreCount(moreCount)) : null,
  ]
    .filter(Boolean)
    .join(' ');

  const body = (
    <View
      style={[
        styles.item,
        {
          backgroundColor: rowActions ? (backgroundColor ?? theme.background) : undefined,
          borderLeftColor: urgent ? theme.warning : 'transparent',
          borderTopColor: theme.divider,
          borderTopWidth: showDivider ? 1 : 0,
        },
      ]}>
      <View style={styles.itemMain}>
        <Pressable
          testID={`activity.notification.${notification.id}`}
          accessibilityRole={actionable ? 'button' : 'text'}
          accessibilityLabel={accessibilityLabel}
          accessibilityActions={
            rowActions
              ? [
                  { name: 'toggleRead', label: readActionLabel },
                  { name: 'archive', label: copy.archive },
                  { name: 'why', label: copy.why.item },
                ]
              : undefined
          }
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === 'toggleRead') toggleRead();
            else if (event.nativeEvent.actionName === 'archive') archive();
            else if (event.nativeEvent.actionName === 'why') setSheet('why');
          }}
          onLongPress={rowActions ? () => setSheet('menu') : undefined}
          onPress={() => onPress(notification)}
          style={({ pressed }) => [styles.itemPress, pressed && actionable ? styles.pressed : null]}>
          <View style={[styles.chip, { backgroundColor: chip.background }]}>
            <Feather name={presentation.icon} size={18} color={chip.foreground} />
          </View>
          <View style={styles.itemCopy}>
            <View style={styles.itemTitleRow}>
              <Text
                style={[
                  styles.itemTitle,
                  { color: theme.primaryDark, fontWeight: unread ? '800' : '500' },
                ]}>
                {title}
              </Text>
              {unread ? <View style={[styles.dot, { backgroundColor: theme.primary }]} /> : null}
            </View>
            <Text style={[styles.itemMessage, { color: theme.textSecondary }]}>{message}</Text>
            <Text style={[styles.meta, { color: theme.textSecondary }]}>{meta}</Text>
          </View>
          {actionable && !rowActions ? (
            <Feather name="chevron-right" size={18} color={theme.textSecondary} />
          ) : null}
        </Pressable>
        {rowActions ? (
          <Pressable
            accessibilityHint={copy.rowMenuHint}
            accessibilityLabel={copy.rowMenuLabel(title)}
            accessibilityRole="button"
            onPress={() => setSheet('menu')}
            style={({ pressed }) => [styles.menu, pressed && styles.pressed]}
            testID={`activity.notification.${notification.id}.menu`}>
            <Feather name="more-horizontal" size={20} color={theme.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {showPrimary && primary ? (
        <Pressable
          accessibilityLabel={copy.actions[primary.id]}
          accessibilityRole="button"
          onPress={() => onPress(notification)}
          style={({ pressed }) => [
            styles.primaryAction,
            { borderColor: theme.primary },
            pressed && styles.pressed,
          ]}
          testID={`activity.notification.${notification.id}.action`}>
          <Text style={[styles.primaryActionText, { color: theme.primary }]}>
            {copy.actions[primary.id]}
          </Text>
        </Pressable>
      ) : null}
      {moreCount > 0 && group ? (
        <Pressable
          accessibilityLabel={expanded ? copy.showLessLabel : copy.moreLabel(moreCount)}
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          onPress={() => onToggleExpanded?.(group.key)}
          style={({ pressed }) => [styles.more, pressed && styles.pressed]}
          testID={`activity.notification.${notification.id}.more`}>
          <Text style={[styles.moreText, { color: theme.primary }]}>
            {expanded ? copy.showLess : copy.moreCount(moreCount)}
          </Text>
          <Feather name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={theme.primary} />
        </Pressable>
      ) : null}
      {expanded
        ? more.map((entry) => {
            const text = notificationText(entry.notification, copy);
            return (
              <Pressable
                accessibilityLabel={[
                  entry.notification.isRead ? null : sentence(copy.unreadLabel),
                  sentence(`${text.title}: ${text.message}`),
                  entry.timeLabel ? sentence(entry.timeLabel) : null,
                ]
                  .filter(Boolean)
                  .join(' ')}
                accessibilityRole="button"
                key={entry.notification.id}
                onPress={() => onPress(entry.notification)}
                style={({ pressed }) => [
                  styles.subItem,
                  { borderTopColor: theme.divider },
                  pressed && styles.pressed,
                ]}
                testID={`activity.notification.${entry.notification.id}`}>
                <View style={styles.itemTitleRow}>
                  <Text
                    style={[
                      styles.itemTitle,
                      { color: theme.primaryDark, fontWeight: entry.notification.isRead ? '500' : '800' },
                    ]}>
                    {text.title}
                  </Text>
                  {!entry.notification.isRead ? (
                    <View style={[styles.dot, { backgroundColor: theme.primary }]} />
                  ) : null}
                </View>
                <Text style={[styles.itemMessage, { color: theme.textSecondary }]}>{text.message}</Text>
                <Text style={[styles.meta, { color: theme.textSecondary }]}>{entry.timeLabel}</Text>
              </Pressable>
            );
          })
        : null}
    </View>
  );

  return (
    <>
      {rowActions ? (
        <ReanimatedSwipeable
          containerStyle={styles.swipe}
          friction={2}
          leftThreshold={SWIPE_PANEL_WIDTH / 2}
          overshootLeft={false}
          overshootRight={false}
          onSwipeableOpen={(direction) => {
            // A swipe to the right opens the left panel (archive); to the left, the right one.
            if (direction === SwipeDirection.RIGHT) archive();
            else toggleRead();
            swipeable.current?.close();
          }}
          ref={swipeable}
          renderLeftActions={() => (
            <SwipePanel
              background={theme.surfaceMuted}
              color={theme.primaryDark}
              icon="archive"
              label={copy.archive}
            />
          )}
          renderRightActions={() => (
            <SwipePanel
              background={theme.infoBg}
              color={theme.info}
              icon={unread ? 'check-circle' : 'circle'}
              label={readActionLabel}
            />
          )}
          rightThreshold={SWIPE_PANEL_WIDTH / 2}
          testID={`activity.notification.${notification.id}.swipe`}>
          {body}
        </ReanimatedSwipeable>
      ) : (
        body
      )}
      {rowActions ? (
        <NotificationActionSheet
          isRead={!unread}
          onArchive={archive}
          onClose={() => setSheet('closed')}
          onOpenSettings={rowActions.openSettings}
          onShowWhy={() => setSheet('why')}
          onToggleRead={toggleRead}
          reason={reason}
          showWhy={sheet === 'why'}
          title={title}
          visible={sheet !== 'closed'}
        />
      ) : null}
    </>
  );
});

/** Ends a spoken phrase with one full stop, so a label never reads "ready..". */
export function sentence(text: string): string {
  const trimmed = text.trim();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

function SwipePanel({
  background,
  color,
  icon,
  label,
}: {
  background: string;
  color: string;
  icon: ComponentProps<typeof Feather>['name'];
  label: string;
}) {
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.swipePanel, { backgroundColor: background }]}>
      <Feather name={icon} size={20} color={color} />
      <Text numberOfLines={2} style={[styles.swipeLabel, { color }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  dayHeader: {
    ...Typography.caption,
    fontWeight: '800',
    paddingTop: Spacing.sm,
    textTransform: 'uppercase',
  },
  swipe: { overflow: 'hidden' },
  swipePanel: {
    alignItems: 'center',
    gap: Spacing.xs,
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
    width: SWIPE_PANEL_WIDTH,
  },
  swipeLabel: { ...Typography.caption, fontWeight: '800', textAlign: 'center' },
  item: {
    borderLeftWidth: 3,
    paddingLeft: Spacing.xs,
  },
  itemMain: { alignItems: 'center', flexDirection: 'row' },
  itemPress: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.sm,
    minHeight: 64,
    paddingVertical: Spacing.sm,
  },
  menu: {
    alignItems: 'center',
    height: MENU_SIZE,
    justifyContent: 'center',
    width: MENU_SIZE,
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
  // Indented to the text column: the 36pt chip plus its gap.
  primaryAction: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    borderWidth: 1,
    justifyContent: 'center',
    marginBottom: Spacing.sm,
    marginLeft: 36 + Spacing.sm,
    minHeight: 44,
    paddingHorizontal: Spacing.md,
  },
  primaryActionText: { ...Typography.caption, fontWeight: '800' },
  more: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: Spacing.xs,
    marginLeft: 36 + Spacing.sm,
    minHeight: 44,
  },
  moreText: { ...Typography.caption, fontWeight: '800' },
  subItem: {
    borderTopWidth: 1,
    gap: Spacing.xs,
    marginLeft: 36 + Spacing.sm,
    minHeight: 44,
    paddingVertical: Spacing.sm,
  },
  pressed: { opacity: 0.72 },
});
