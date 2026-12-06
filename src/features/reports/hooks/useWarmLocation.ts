import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';

import type { ForegroundPositionReading } from '@/features/reports/services/captureGpsLocation';
import { warmLocation } from '@/features/reports/services/warmLocation';

export function useWarmLocation(): ForegroundPositionReading | null {
  const [reading, setReading] = useState<ForegroundPositionReading | null>(null);
  useFocusEffect(useCallback(() => warmLocation.acquire(), []));
  useEffect(() => warmLocation.subscribe(() => setReading(warmLocation.getFresh())), []);
  useEffect(() => {
    if (!reading) return;
    const remaining = Math.max(0, 5_000 - (Date.now() - reading.timestamp));
    const timer = setTimeout(() => setReading(null), remaining);
    return () => clearTimeout(timer);
  }, [reading]);
  return reading;
}
