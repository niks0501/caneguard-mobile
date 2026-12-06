import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { LOCATION_LIVE_COPY } from '@/constants/copy';
import type { ForegroundPositionReading } from '@/features/reports/services/captureGpsLocation';
import { useTheme } from '@/hooks/use-theme';

export function LocationAccuracy({ reading }: { reading: ForegroundPositionReading | null }) {
  const theme = useTheme();
  const [approximate, setApproximate] = useState(false);
  useEffect(() => {
    let active = true;
    void Location.getForegroundPermissionsAsync().then((permission) => {
      if (active) setApproximate(permission.android?.accuracy === 'coarse' || permission.ios?.accuracy === 'reduced');
    }).catch(() => undefined);
    return () => { active = false; };
  }, [reading]);
  const accuracy = reading?.accuracy;
  return (
    <View>
      <Text style={{ color: theme.textSecondary }}>{accuracy != null && Number.isFinite(accuracy) ? LOCATION_LIVE_COPY.accuracy(Math.round(accuracy)) : LOCATION_LIVE_COPY.waiting}</Text>
      {approximate ? <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button"><Text style={{ color: theme.primary }}>{LOCATION_LIVE_COPY.precise}</Text></Pressable> : null}
    </View>
  );
}
