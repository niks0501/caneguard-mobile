import type { FarmerCopyBlock } from '@/constants/copy';
import { formatTime } from '@/lib/formatters';

type FreshnessCopy = FarmerCopyBlock['officeUpdates']['freshness'];

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type FreshnessKind = 'fresh' | 'offline' | 'failed' | 'never';

export interface Freshness {
  kind: FreshnessKind;
  text: string;
}

/**
 * The quiet line above the inbox: how old the saved updates are, or why they
 * could not be refreshed. `lastSuccessfulAt` is the last good sync (ISO) or null.
 */
export function describeFreshness(
  input: { lastSuccessfulAt: string | null; now: number; online: boolean; failed: boolean },
  copy: FreshnessCopy,
): Freshness {
  const synced = Date.parse(input.lastSuccessfulAt ?? '');
  const known = !Number.isNaN(synced);
  const savedTime = known ? formatTime(synced) : '';
  if (!input.online) {
    return { kind: 'offline', text: savedTime ? copy.offline(savedTime) : copy.offlineNoTime };
  }
  if (input.failed) {
    return { kind: 'failed', text: savedTime ? copy.failed(savedTime) : copy.failedNoTime };
  }
  if (!known) return { kind: 'never', text: copy.never };
  const elapsed = Math.max(0, input.now - synced);
  if (elapsed < MINUTE) return { kind: 'fresh', text: copy.justNow };
  if (elapsed < HOUR) return { kind: 'fresh', text: copy.minutes(Math.floor(elapsed / MINUTE)) };
  if (elapsed < DAY) return { kind: 'fresh', text: copy.hours(Math.floor(elapsed / HOUR)) };
  return { kind: 'fresh', text: copy.days(Math.floor(elapsed / DAY)) };
}
