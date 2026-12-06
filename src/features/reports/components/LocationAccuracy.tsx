import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';

import { LOCATION_LIVE_COPY } from '@/constants/copy';
import { ComponentTokens } from '@/constants/theme';
import { useWarmLocation } from '@/features/reports/hooks/useWarmLocation';
import { useTheme } from '@/hooks/use-theme';

/** `inset={false}` for a parent that already pads its content. */
export function LocationAccuracy({ inset = true }: { inset?: boolean }) {
  const reading = useWarmLocation();
  const theme = useTheme();
  const [approximate, setApproximate] = useState(false);
  useEffect(() => {
    let active = true;
    const checkPermission = () => {
      void Location.getForegroundPermissionsAsync().then((permission) => {
        if (active) setApproximate(permission.android?.accuracy === 'coarse' || permission.ios?.accuracy === 'reduced');
      }).catch(() => undefined);
    };
    checkPermission();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') checkPermission();
    });
    return () => { active = false; subscription.remove(); };
  }, []);
  const accuracy = reading?.accuracy;
  return (
    <View style={inset ? { paddingHorizontal: ComponentTokens.screen.horizontalPadding } : undefined}>
      <Text style={{ color: theme.textSecondary }}>{accuracy != null && Number.isFinite(accuracy) ? LOCATION_LIVE_COPY.accuracy(Math.round(accuracy)) : LOCATION_LIVE_COPY.waiting}</Text>
      {approximate ? <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button"><Text style={{ color: theme.primary }}>{LOCATION_LIVE_COPY.precise}</Text></Pressable> : null}
    </View>
  );
}
