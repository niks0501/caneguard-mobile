import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Radius, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { FarmerCopyBlock } from '@/constants/copy';

/**
 * Farmer Home entry to the office updates inbox. It is always offered while the
 * server grants `farmer:notification`, so an empty inbox is still reachable and
 * explains itself instead of hiding.
 */
export function FarmerUpdatesEntry({
  copy,
  unreadCount,
}: {
  copy: FarmerCopyBlock['home'];
  unreadCount: number;
}) {
  const theme = useTheme();
  const title = copy.updatesEntry;
  const unread = unreadCount > 0 ? copy.updatesEntryUnread(unreadCount) : null;

  return (
    <Pressable
      accessibilityHint={copy.updatesEntryHint}
      accessibilityLabel={unread ? `${title}, ${unread}` : title}
      accessibilityRole="button"
      onPress={() => router.push('/notifications' as never)}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
        pressed && styles.pressed,
      ]}
      testID="home.farmer-updates">
      <Feather name="bell" size={20} color={theme.primary} />
      <View style={styles.copy}>
        <Text style={[styles.title, { color: theme.primaryDark }]}>{title}</Text>
        <Text style={[styles.hint, { color: theme.textSecondary }]}>{copy.updatesEntryHint}</Text>
      </View>
      {unread ? (
        <View style={[styles.badge, { backgroundColor: theme.primary }]}>
          <Text style={[styles.badgeText, { color: theme.onPrimary }]}>{unread}</Text>
        </View>
      ) : null}
      <Feather name="chevron-right" size={18} color={theme.textSecondary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    alignItems: 'center',
    borderRadius: Radius.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: Spacing.md,
    minHeight: 56,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.md,
  },
  copy: { flex: 1, gap: 2 },
  title: { ...Typography.bodySmall, fontWeight: '800' },
  hint: { ...Typography.caption },
  badge: { borderRadius: Radius.full, paddingHorizontal: Spacing.sm, paddingVertical: 2 },
  badgeText: { ...Typography.caption, fontWeight: '800' },
  pressed: { opacity: 0.72 },
});
