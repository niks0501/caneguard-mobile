import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';
import { Layout, Radius, Shadows, Spacing, Typography } from '@/constants/theme';
import { NotificationInbox, type NotificationRowSupport } from '@/features/notifications/components/NotificationInbox';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';
import { useTheme } from '@/hooks/use-theme';

export type OfficeUpdatesPanelProps = {
  audience?: 'farmer' | 'inspector';
  destinations: Map<string, NotificationDestination>;
  errorMessage: string | null;
  notifications: MobileNotification[];
  onClose: () => void;
  onMarkAllRead: () => void | Promise<void>;
  onNotificationPress: (notification: MobileNotification) => void;
  partial: boolean;
  readActionError: string | null;
  /** What the rows need to archive, mark unread and send mark-all with a checkpoint. Absent on an older server. */
  rowSupport?: NotificationRowSupport;
  visible: boolean;
};

/**
 * Floating office-updates panel. It opens over whatever screen asked for it,
 * carries its own scrim, and closes when the scrim is tapped. Nothing is added
 * to the page behind it, so reading the updates never means scrolling.
 */
export function OfficeUpdatesPanel({
  audience,
  destinations,
  errorMessage,
  notifications,
  onClose,
  onMarkAllRead,
  onNotificationPress,
  partial,
  readActionError,
  rowSupport,
  visible,
}: OfficeUpdatesPanelProps) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;
  const insets = useSafeAreaInsets();

  if (!visible) return null;

  const seeAll = () => {
    onClose();
    router.push('/notifications' as never);
  };

  return (
    <Modal animationType="fade" onRequestClose={onClose} transparent visible>
      {/* Swipe gestures inside a Modal need their own gesture root on Android. */}
      <GestureHandlerRootView style={styles.gestureRoot}>
      <View
        testID="office-updates.root"
        style={[styles.root, { paddingBottom: insets.bottom + Spacing.lg }]}>
        <Pressable
          accessibilityLabel={copy.close}
          accessibilityRole="button"
          onPress={onClose}
          style={[StyleSheet.absoluteFill, styles.scrim]}
          testID="office-updates.scrim"
        />
        <View
          testID="office-updates.panel"
          style={[
            styles.card,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
            Shadows.md,
          ]}>
          <View style={styles.header}>
            <Pressable
              accessibilityLabel={copy.close}
              accessibilityRole="button"
              hitSlop={Spacing.sm}
              onPress={onClose}
              style={({ pressed }) => [
                styles.close,
                { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                pressed && styles.pressed,
              ]}
              testID="office-updates.close">
              <Feather name="x" size={18} color={theme.primaryDark} />
            </Pressable>
          </View>
          <ScrollView
            showsVerticalScrollIndicator={false}
            style={styles.list}
            contentContainerStyle={styles.listContent}>
            <NotificationInbox
              audience={audience}
              destinations={destinations}
              errorMessage={errorMessage}
              notifications={notifications}
              onMarkAllRead={onMarkAllRead}
              onNotificationPress={onNotificationPress}
              partial={partial}
              readActionError={readActionError}
              rowSupport={rowSupport}
            />
          </ScrollView>
          {notifications.length > 0 ? (
          <Pressable
            accessibilityLabel={copy.seeAllLabel}
            accessibilityRole="button"
            onPress={seeAll}
            style={({ pressed }) => [
              styles.seeAll,
              { borderTopColor: theme.divider },
              pressed && styles.pressed,
            ]}
            testID="office-updates.see-all">
            <Text style={[styles.seeAllText, { color: theme.primary }]}>{copy.seeAll}</Text>
            <Feather name="arrow-right" size={16} color={theme.primary} />
          </Pressable>
          ) : null}
        </View>
      </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  gestureRoot: { flex: 1 },
  root: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: Spacing.lg,
  },
  scrim: { backgroundColor: 'rgba(16, 23, 17, 0.45)' },
  card: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    maxHeight: '72%',
    maxWidth: Layout.mobileMaxWidth,
    overflow: 'hidden',
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.lg,
    width: '100%',
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: Spacing.sm,
  },
  close: {
    alignItems: 'center',
    borderRadius: Radius.full,
    borderWidth: 1,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  pressed: { opacity: 0.72 },
  list: { flexShrink: 1, flexGrow: 0 },
  seeAll: {
    alignItems: 'center',
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: Spacing.xs,
    justifyContent: 'center',
    minHeight: 48,
  },
  seeAllText: { ...Typography.bodySmall, fontWeight: '800' },
  listContent: { paddingBottom: Spacing.lg },
});
