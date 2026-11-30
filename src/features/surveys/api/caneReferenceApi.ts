import { apiRequest } from '@/features/shared/api/apiClient';

/**
 * The office's cane reference for the truckload cross-check, in tonnes only.
 * Contract: caneguard-web `api/docs/mobile-cane-reference-v1.md`. The reply is read key by key: nothing
 * else in it is kept, so no payment or peso value can reach this phone's storage.
 */
export interface CaneReference {
  version: number;
  yieldTPerHa: number;
  truckloadT: number;
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;

/** The reference the office holds, or null when it has no usable yield or truckload set (or the reply is unreadable). */
export async function fetchCaneReference(token: string): Promise<CaneReference | null> {
  const body = await apiRequest<Record<string, unknown>>('/api/v1/mobile/cane-reference', { token });
  if (!body || typeof body !== 'object') return null;
  const { version, yield_t_per_ha: yieldTPerHa, truckload_t: truckloadT } = body;
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0 || !positive(yieldTPerHa) || !positive(truckloadT)) return null;
  return { version, yieldTPerHa, truckloadT };
}
