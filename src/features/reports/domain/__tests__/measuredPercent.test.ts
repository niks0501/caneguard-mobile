import {
  formatMeasuredPercent,
  MIN_STORED_PERCENT,
  serializeMeasuredPercent,
} from '@/features/reports/domain/measuredPercent';

describe('formatMeasuredPercent', () => {
  it('keeps unmeasured, measured zero and a tiny positive distinct', () => {
    expect(formatMeasuredPercent(null)).toBe('Not measured');
    expect(formatMeasuredPercent(undefined)).toBe('Not measured');
    expect(formatMeasuredPercent(0)).toBe('0%');
    expect(formatMeasuredPercent(0.001)).toBe('<0.01%');
    expect(new Set([null, 0, 0.001].map((v) => formatMeasuredPercent(v))).size).toBe(3);
  });

  it('uses the supplied wording for unmeasured', () => {
    expect(formatMeasuredPercent(null, 'Area not measured')).toBe('Area not measured');
  });

  it('formats ordinary shares to at most two decimals', () => {
    expect(formatMeasuredPercent(0.0001)).toBe('<0.01%');
    expect(formatMeasuredPercent(0.0099)).toBe('<0.01%');
    expect(formatMeasuredPercent(0.01)).toBe('0.01%');
    expect(formatMeasuredPercent(42.75)).toBe('42.75%');
    expect(formatMeasuredPercent(25)).toBe('25%');
    expect(formatMeasuredPercent(100)).toBe('100%');
  });
});

describe('serializeMeasuredPercent', () => {
  it('sends 0 only for a true zero and keeps small positives positive', () => {
    expect(serializeMeasuredPercent(0)).toBe('0');
    expect(serializeMeasuredPercent(0.001)).toBe('0.001');
    expect(serializeMeasuredPercent(0.0001)).toBe('0.0001');
    expect(serializeMeasuredPercent(42.75)).toBe('42.75');
  });

  it('floors a positive value below the storable step instead of sending 0 or exponent notation', () => {
    expect(serializeMeasuredPercent(1e-7)).toBe(String(MIN_STORED_PERCENT));
    expect(serializeMeasuredPercent(0.00004)).toBe('0.0001');
  });
});
