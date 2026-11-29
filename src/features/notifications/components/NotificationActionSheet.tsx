import { Feather } from '@expo/vector-icons';
import type { ComponentProps } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Layout, Radius, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

/**
 * Bottom action sheet for one update: mark read or unread, archive, cancel.
 * Built on the same Modal the office-updates panel uses, so no sheet library
 * is added. Every row is at least 48pt tall.
 */
export function NotificationActionSheet({
  isRead,
  onArchive,
  onClose,
  onOpenSettings,
  onShowWhy,
  onToggleRead,
  reason,
  showWhy = false,
  title,
  visible,
}: {
  isRead: boolean;
  onArchive: () => void;
  onClose: () => void;
  /** Opens notification settings; the link is left out when absent. */
  onOpenSettings?: () => void;
  onShowWhy: () => void;
  onToggleRead: () => void;
  /** The one-line "why am I seeing this" answer. */
  reason: string;
  showWhy?: boolean;
  title: string;
  visible: boolean;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const insets = useSafeAreaInsets();
  if (!visible) return null;

  const choose = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      <GestureHandlerRootView style={styles.fill}>
        <View style={styles.root} testID="notifications.action-sheet">
          <Pressable
            accessibilityLabel={copy.cancel}
            accessibilityRole="button"
            onPress={onClose}
            style={[StyleSheet.absoluteFill, styles.scrim]}
            testID="notifications.action-sheet.scrim"
          />
          <View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                backgroundColor: theme.surfaceElevated,
                borderColor: theme.border,
                paddingBottom: insets.bottom + Spacing.md,
              },
            ]}>
            <Text
              accessibilityRole="header"
              numberOfLines={2}
              style={[styles.title, { color: theme.textSecondary }]}>
              {title}
            </Text>
            <SheetRow
              icon={isRead ? 'circle' : 'check-circle'}
              label={isRead ? copy.markUnread : copy.markRead}
              onPress={choose(onToggleRead)}
              testID="notifications.action-sheet.toggle-read"
            />
            <SheetRow
              icon="archive"
              label={copy.archive}
              onPress={choose(onArchive)}
              testID="notifications.action-sheet.archive"
            />
            {showWhy ? (
              <View
                accessibilityLiveRegion="polite"
                style={[styles.why, { borderTopColor: theme.divider }]}
                testID="notifications.action-sheet.why">
                <Text style={[styles.whyTitle, { color: theme.textSecondary }]}>{copy.why.title}</Text>
                <Text
                  style={[styles.whyReason, { color: theme.primaryDark }]}
                  testID="notifications.action-sheet.why-reason">
                  {reason}
                </Text>
                {onOpenSettings ? (
                  <SheetRow
                    accessibilityLabel={copy.why.settingsLabel}
                    icon="settings"
                    label={copy.why.settings}
                    onPress={choose(onOpenSettings)}
                    testID="notifications.action-sheet.settings"
                  />
                ) : null}
              </View>
            ) : (
              <SheetRow
                accessibilityLabel={copy.why.itemLabel}
                icon="help-circle"
                label={copy.why.item}
                onPress={onShowWhy}
                testID="notifications.action-sheet.why-item"
              />
            )}
            <SheetRow
              icon="x"
              label={copy.cancel}
              muted
              onPress={onClose}
              testID="notifications.action-sheet.cancel"
            />
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

function SheetRow({
  accessibilityLabel,
  icon,
  label,
  muted = false,
  onPress,
  testID,
}: {
  accessibilityLabel?: string;
  icon: ComponentProps<typeof Feather>['name'];
  label: string;
  muted?: boolean;
  onPress: () => void;
  testID: string;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { borderTopColor: theme.divider },
        pressed && styles.pressed,
      ]}
      testID={testID}>
      <Feather name={icon} size={20} color={muted ? theme.textSecondary : theme.primaryDark} />
      <Text style={[styles.rowText, { color: muted ? theme.textSecondary : theme.primaryDark }]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  root: { alignItems: 'center', flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(16, 23, 17, 0.45)' },
  sheet: {
    borderTopLeftRadius: Radius.lg,
    borderTopRightRadius: Radius.lg,
    borderWidth: 1,
    maxWidth: Layout.mobileMaxWidth,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    width: '100%',
  },
  title: { ...Typography.caption, fontWeight: '800', paddingBottom: Spacing.sm },
  row: {
    alignItems: 'center',
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: Spacing.md,
    minHeight: 52,
  },
  why: { borderTopWidth: 1, gap: Spacing.xs, paddingTop: Spacing.sm },
  whyTitle: { ...Typography.caption, fontWeight: '800' },
  whyReason: { ...Typography.bodySmall },
  rowText: { ...Typography.bodySmall, fontWeight: '700', flexShrink: 1 },
  pressed: { opacity: 0.72 },
});
