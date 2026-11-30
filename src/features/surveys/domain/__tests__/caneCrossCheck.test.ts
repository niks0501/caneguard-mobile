import { clampTruckloads, estimateCane, farmerFigureLooksOff, formatTonnes, formatTruckloads, MAX_FARMER_TRUCKLOADS } from '@/features/surveys/domain/caneCrossCheck';

const reference = { version: 1, yieldTPerHa: 40, truckloadT: 12 };

describe('truckload cross-check', () => {
  it('estimates tonnes and truckloads for the whole plot, and nothing for an unusable plot', () => {
    expect(estimateCane(12_000, reference)).toEqual({ tonnes: 48, truckloads: 4 });
    expect(estimateCane(0, reference)).toBeNull();
    expect(estimateCane(Number.NaN, reference)).toBeNull();
  });

  it('flags a farmer figure strictly under half or over double the estimate', () => {
    const estimate = { tonnes: 48, truckloads: 4 };
    expect(farmerFigureLooksOff(1, estimate)).toBe(true);
    expect(farmerFigureLooksOff(2, estimate)).toBe(false);
    expect(farmerFigureLooksOff(4, estimate)).toBe(false);
    expect(farmerFigureLooksOff(8, estimate)).toBe(false);
    expect(farmerFigureLooksOff(9, estimate)).toBe(true);
    expect(farmerFigureLooksOff(0, estimate)).toBe(true);
  });

  it('keeps the stepper a whole number from 0 to 500', () => {
    expect(clampTruckloads(-3)).toBe(0);
    expect(clampTruckloads(2.6)).toBe(3);
    expect(clampTruckloads(9_000)).toBe(MAX_FARMER_TRUCKLOADS);
    expect(clampTruckloads(Number.NaN)).toBe(0);
  });

  it('formats short, readable figures', () => {
    expect(formatTonnes(48)).toBe('48');
    expect(formatTonnes(4.04)).toBe('4');
    expect(formatTonnes(0.46)).toBe('0.5');
    expect(formatTruckloads(4)).toBe('4');
    expect(formatTruckloads(15.9)).toBe('16');
    expect(formatTruckloads(3.33)).toBe('3.3');
  });
});
