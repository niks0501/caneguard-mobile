import type { FieldSurveyOfficeStatus, FieldSurveyOfficeVerdict } from '@/features/surveys/api/fieldSurveysApi';

export interface OfficeDecisionSummary {
  /** Least-settled verdict: wrong_field, then pending, then confirmed. */
  verdict: FieldSurveyOfficeVerdict;
  mixed: boolean;
  replaced: number;
  confirmed: number;
  pending: number;
}

/**
 * What the phone shows for one map. When per-case decisions are present they win over the survey-level
 * verdict, so "confirmed" is never shown while any case replaced the map. Without them (an older server)
 * the survey-level verdict stands.
 */
export function summarizeOfficeDecision(status: FieldSurveyOfficeStatus): OfficeDecisionSummary {
  const { decisions } = status;
  if (decisions.length === 0) {
    return { verdict: status.verdict, mixed: false, replaced: 0, confirmed: 0, pending: 0 };
  }
  const replaced = decisions.filter((d) => d.verdict === 'wrong_field').length;
  const pending = decisions.filter((d) => d.verdict === 'pending').length;
  const confirmed = decisions.length - replaced - pending;
  const kinds = [replaced, pending, confirmed].filter((n) => n > 0).length;
  const verdict: FieldSurveyOfficeVerdict = replaced > 0 ? 'wrong_field' : pending > 0 ? 'pending' : 'confirmed';
  return { verdict, mixed: status.mixed || kinds > 1, replaced, confirmed, pending };
}
