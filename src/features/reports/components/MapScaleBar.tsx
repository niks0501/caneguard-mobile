import { StyleSheet, Text, View } from 'react-native';

import { MAP_OVERLAY_COPY } from '@/constants/copy';
import { computeScaleBar } from '@/features/reports/domain/mapOverlay';

export function formatScaleDistance(meters: number): string {
  return meters >= 1000 ? MAP_OVERLAY_COPY.kilometers(meters / 1000) : MAP_OVERLAY_COPY.meters(meters);
}

function scaleBarWidth(width: number): number {
  return Math.max(1, Math.round(width));
}

/** Round-number ground distance for the current latitude and zoom. Never takes touches. */
export function MapScaleBar({
  latitude,
  zoom,
  color,
  backgroundColor,
  style,
}: {
  latitude: number;
  zoom: number;
  color: string;
  backgroundColor: string;
  style?: object;
}) {
  const bar = computeScaleBar(latitude, zoom);
  const label = formatScaleDistance(bar.meters);
  return (
    <View
      testID="map.scale-bar"
      pointerEvents="none"
      accessibilityLabel={MAP_OVERLAY_COPY.scaleAccessibility(label)}
      style={[styles.box, { backgroundColor }, style]}
    >
      <Text style={[styles.label, { color }]}>{label}</Text>
      <View testID="map.scale-bar.line" style={[styles.line, { borderColor: color, width: scaleBarWidth(bar.widthPx) }]} />
    </View>
  );
}

/** The map never rotates, so North is always up. */
export function MapNorthIndicator({ color, backgroundColor, style }: { color: string; backgroundColor: string; style?: object }) {
  return (
    <View
      testID="map.north"
      pointerEvents="none"
      accessibilityLabel={MAP_OVERLAY_COPY.northAccessibility}
      style={[styles.north, { backgroundColor }, style]}
    >
      <Text style={[styles.arrow, { color }]}>▲</Text>
      <Text style={[styles.label, { color }]}>{MAP_OVERLAY_COPY.north}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  arrow: { fontSize: 10, lineHeight: 11 },
  box: { alignItems: 'flex-start', borderRadius: 4, opacity: 0.92, paddingHorizontal: 6, paddingVertical: 3 },
  label: { fontSize: 11, fontWeight: '700' },
  line: { borderBottomWidth: 2, borderLeftWidth: 2, borderRightWidth: 2, height: 6 },
  north: { alignItems: 'center', borderRadius: 4, opacity: 0.92, paddingHorizontal: 6, paddingVertical: 3 },
});
