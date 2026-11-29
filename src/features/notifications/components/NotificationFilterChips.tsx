import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { Radius, Spacing, Typography } from '@/constants/theme';
import {
  NOTIFICATION_FILTERS,
  type NotificationFilter,
} from '@/features/notifications/domain/notificationFilters';
import { useTheme } from '@/hooks/use-theme';
import { useFarmerCopy } from '@/providers/LanguagePreferenceProvider';

export function NotificationFilterChips({
  counts,
  onChange,
  filters = NOTIFICATION_FILTERS,
  selected,
}: {
  /** The chips to show; a farmer's inbox has no To do chip. */
  filters?: readonly NotificationFilter[];
  counts: Record<NotificationFilter, number>;
  onChange: (filter: NotificationFilter) => void;
  selected: NotificationFilter;
}) {
  const theme = useTheme();
  const copy = useFarmerCopy().officeUpdates;

  return (
    <ScrollView
      accessibilityLabel={copy.filtersLabel}
      accessibilityRole="tablist"
      contentContainerStyle={styles.row}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroll}>
      {filters.map((filter) => {
        const active = filter === selected;
        const label = copy.filters[filter];
        return (
          <Pressable
            accessibilityLabel={copy.filterLabel(label, counts[filter])}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            key={filter}
            onPress={() => onChange(filter)}
            style={[
              styles.chip,
              {
                backgroundColor: active ? theme.primary : theme.surfaceMuted,
                borderColor: active ? theme.primary : theme.border,
              },
            ]}
            testID={`notifications.filter.${filter}`}>
            <Text style={[styles.label, { color: active ? theme.onPrimary : theme.primaryDark }]}>
              {label} · {counts[filter]}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { gap: Spacing.sm, paddingVertical: Spacing.xs },
  chip: {
    alignItems: 'center',
    borderRadius: Radius.full,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.md,
  },
  label: { ...Typography.caption, fontWeight: '800' },
});
