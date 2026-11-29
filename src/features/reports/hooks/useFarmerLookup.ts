import { useEffect, useState } from 'react';

import {
  FarmerLookupError,
  lookupFarmers,
  type FarmerLookupFailure,
} from '@/features/reports/api/farmerLookupApi';
import {
  FARMER_LOOKUP_DEBOUNCE_MS,
  canLookUpFarmers,
  farmerLookupQuery,
  type LinkedFarmer,
} from '@/features/reports/domain/linkedFarmer';

export type FarmerLookupState =
  | { status: 'idle' }
  | { status: 'offline' }
  | { status: 'loading' }
  | { status: 'results'; farmers: LinkedFarmer[] }
  | { status: 'empty' }
  | { status: 'error'; reason: FarmerLookupFailure };

type Settled = Exclude<FarmerLookupState, { status: 'idle' | 'offline' | 'loading' }>;

/**
 * Debounced registered-farmer search for one barangay. Nothing is sent below 3
 * characters, without a barangay, or while offline (the picker then says the link
 * can be added later). A newer query cancels the older one, so a slow answer never
 * replaces a fresh one: an answer only shows while it matches the current query.
 */
export function useFarmerLookup({
  barangay,
  debounceMs = FARMER_LOOKUP_DEBOUNCE_MS,
  isOnline,
  lookup = lookupFarmers,
  query,
  token,
}: {
  barangay: string;
  debounceMs?: number;
  isOnline: boolean | null;
  lookup?: typeof lookupFarmers;
  query: string;
  token: string | null;
}): FarmerLookupState {
  const [answer, setAnswer] = useState<{ key: string; result: Settled } | null>(null);
  const searchable = canLookUpFarmers(query, barangay);
  const trimmed = farmerLookupQuery(query);
  const barangayKey = barangay.trim();
  const offline = isOnline === false || !token;
  const key = `${barangayKey}\u0000${trimmed}`;

  useEffect(() => {
    if (!searchable || offline || !token) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      lookup({ barangay: barangayKey, query: trimmed, token, signal: controller.signal })
        .then((farmers) => {
          if (controller.signal.aborted) return;
          setAnswer({
            key,
            result: farmers.length > 0 ? { status: 'results', farmers } : { status: 'empty' },
          });
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          setAnswer({
            key,
            result: {
              status: 'error',
              reason: error instanceof FarmerLookupError ? error.reason : 'unavailable',
            },
          });
        });
    }, debounceMs);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [barangayKey, debounceMs, key, lookup, offline, searchable, token, trimmed]);

  if (!searchable) return { status: 'idle' };
  if (offline) return { status: 'offline' };
  return answer && answer.key === key ? answer.result : { status: 'loading' };
}
