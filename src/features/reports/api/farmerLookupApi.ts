import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import {
  FARMER_LOOKUP_MAX_RESULTS,
  farmerLookupQuery,
  parseLinkedFarmer,
  type LinkedFarmer,
} from '@/features/reports/domain/linkedFarmer';

export type FarmerLookupFailure = 'query_too_short' | 'throttled' | 'forbidden' | 'unavailable';

export class FarmerLookupError extends Error {
  readonly reason: FarmerLookupFailure;

  constructor(reason: FarmerLookupFailure) {
    super(`Farmer lookup failed: ${reason}`);
    this.name = 'FarmerLookupError';
    this.reason = reason;
  }
}

/**
 * GET /api/v1/mobile/farmers/lookup?barangay=&q= (field reporters only, throttled).
 * The server needs q >= 3 characters (422 QUERY_TOO_SHORT) and returns at most 20
 * `{uuid, name, barangay}` rows; anything else in a row is dropped.
 */
export async function lookupFarmers(
  options: { barangay: string; query: string; token: string; signal?: AbortSignal },
): Promise<LinkedFarmer[]> {
  const params = new URLSearchParams({
    barangay: options.barangay.trim(),
    q: farmerLookupQuery(options.query),
  });
  let response: unknown;
  try {
    response = await apiRequest<unknown>(`/api/v1/mobile/farmers/lookup?${params.toString()}`, {
      method: 'GET',
      signal: options.signal,
      token: options.token,
    });
  } catch (error: unknown) {
    if (error instanceof ApiHttpError) {
      if (error.status === 422) throw new FarmerLookupError('query_too_short');
      if (error.status === 429) throw new FarmerLookupError('throttled');
      if (error.status === 403) throw new FarmerLookupError('forbidden');
    }
    if (error instanceof Error && error.name === 'AbortError') throw error;
    throw new FarmerLookupError('unavailable');
  }
  const data = (response as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new FarmerLookupError('unavailable');
  return data
    .map(parseLinkedFarmer)
    .filter((farmer): farmer is LinkedFarmer => farmer !== null)
    .slice(0, FARMER_LOOKUP_MAX_RESULTS);
}
