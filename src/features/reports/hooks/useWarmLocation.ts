import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ForegroundPositionReading } from '@/features/reports/services/captureGpsLocation';
import { warmLocation } from '@/features/reports/services/warmLocation';

export function useWarmLocation(): ForegroundPositionReading | null {
  const [reading, setReading] = useState<ForegroundPositionReading | null>(null);
  const lastReading = useRef<ForegroundPositionReading | null>(null);
  useFocusEffect(useCallback(() => {
    const release = warmLocation.acquire();
    let mounted = true;
    const update = () => {
      const next = warmLocation.getFresh();
      if (mounted && next !== lastReading.current) {
        lastReading.current = next;
        setReading(next);
      }
    };
    let subscribing = true;
    const unsubscribe = warmLocation.subscribe(() => {
      if (subscribing) void Promise.resolve().then(update);
      else update();
    });
    subscribing = false;
    return () => { mounted = false; unsubscribe(); release(); lastReading.current = null; };
  }, []));
  useEffect(() => {
    if (!reading) return;
    const remaining = Math.max(0, 5_000 - (Date.now() - reading.timestamp));
    const timer = setTimeout(() => { lastReading.current = null; setReading(null); }, remaining);
    return () => clearTimeout(timer);
  }, [reading]);
  return reading;
}
