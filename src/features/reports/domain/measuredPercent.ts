/**
 * Measured affected-portion percentage: three distinct states.
 *   null          unmeasured
 *   0             measured zero (the inspector checked and found none)
 *   0 < x         measured positive, possibly tiny (0.001)
 * The server stores four decimals (decimal(7,4)) and returns the exact value, so
 * formatting here is for display only and never feeds back into storage or upload.
 */

/** Smallest positive percentage the API can store (4 decimals). */
export const MIN_STORED_PERCENT = 0.0001;

/** Mirrors the web UI's formatMeasuredPercent: `<0.01%` for a tiny positive, `0%` for a measured zero. */
export function formatMeasuredPercent(
  percent: number | null | undefined,
  notMeasuredLabel = 'Not measured',
): string {
  if (percent === null || percent === undefined || !Number.isFinite(percent)) return notMeasuredLabel;
  if (percent === 0) return '0%';
  if (percent > 0 && percent < 0.01) return '<0.01%';
  return `${Number(percent.toFixed(2))}%`;
}

/**
 * Wire form for `affected_portion_percent`. A positive value is never sent as 0
 * (and never as exponent notation such as `1e-7`, which the server may not parse):
 * it is floored at the smallest storable step. A true zero stays `0`.
 */
export function serializeMeasuredPercent(percent: number): string {
  if (percent <= 0) return String(percent === 0 ? 0 : percent);
  return String(Number(Math.max(MIN_STORED_PERCENT, percent).toFixed(4)));
}
