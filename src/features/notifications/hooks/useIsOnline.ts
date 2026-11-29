import { useSyncExternalStore } from 'react';

import { net } from '@/features/net/reconnectCoordinator';

const subscribe = (onChange: () => void) => net.subscribe(onChange);
const getOnline = () => net.isOnline !== false;

/** The phone's network state; unknown counts as online so the line never cries offline early. */
export function useIsOnline(): boolean {
  return useSyncExternalStore(subscribe, getOnline, getOnline);
}
