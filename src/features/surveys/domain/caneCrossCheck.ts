import type { CaneReference } from '@/features/surveys/api/caneReferenceApi';

/** The most truckloads the office accepts for one plot. */
export const MAX_FARMER_TRUCKLOADS = 500;

export interface CaneEstimate {
  tonnes: number;
  truckloads: number;
}

/** Whole plot at the reference yield. Tonnes only: there is no peso figure anywhere on the phone. */
export function estimateCane(plotAreaSqm: number, reference: CaneReference): CaneEstimate | null {
  if (!Number.isFinite(plotAreaSqm) || plotAreaSqm <= 0) return null;
  const tonnes = (plotAreaSqm / 10_000) * reference.yieldTPerHa;
  return { tonnes, truckloads: tonnes / reference.truckloadT };
}

/** Keeps a stepper value a whole number in the range the office accepts. */
export function clampTruckloads(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_FARMER_TRUCKLOADS, Math.max(0, Math.round(value)));
}

/** A farmer's figure under half or over double the estimate hints that the plot outline may be wrong. Never blocks saving. */
export function farmerFigureLooksOff(farmerTruckloads: number, estimate: CaneEstimate): boolean {
  return estimate.truckloads > 0 && (farmerTruckloads < estimate.truckloads / 2 || farmerTruckloads > estimate.truckloads * 2);
}

export function formatTonnes(tonnes: number): string {
  return tonnes >= 10 ? String(Math.round(tonnes)) : String(Number(tonnes.toFixed(1)));
}

export function formatTruckloads(truckloads: number): string {
  return truckloads >= 10 ? String(Math.round(truckloads)) : String(Number(truckloads.toFixed(1)));
}
