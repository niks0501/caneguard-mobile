import type { FieldValidationFollowUpOutcome } from '@/database/schema';

/** Why the office sent this visit. An unknown value from a newer server reads as a plain visit. */
export type FollowUpRoundPurpose = 'initial_validation' | 'advisory_follow_up' | 'field_check';

export const FOLLOW_UP_ROUND_PURPOSES: readonly FollowUpRoundPurpose[] = [
  'initial_validation',
  'advisory_follow_up',
  'field_check',
];

export const DEFAULT_ROUND_NUMBER = 1;
export const DEFAULT_ROUND_PURPOSE: FollowUpRoundPurpose = 'initial_validation';

/** The advisory or assistance the office sent with a round, frozen when it was sent. */
export interface AdvisoryContext {
  /** `advisory_provided` or `technical_assistance_provided`; kept as sent. */
  actionTaken: string | null;
  title: string | null;
  content: string | null;
  reviewerNotes: string | null;
  sentAt: string | null;
}

/** A completed earlier round on the same case, whichever inspector made it. */
export interface PriorRound {
  uuid: string;
  roundNumber: number;
  purpose: FollowUpRoundPurpose;
  inspectorName: string | null;
  visitedAt: string;
  followUpOutcome: FieldValidationFollowUpOutcome | null;
  fieldObservation: string | null;
  fieldFinding: string | null;
  freshPhotoAvailable: boolean;
}

export function normalizeRoundPurpose(value: unknown): FollowUpRoundPurpose {
  return typeof value === 'string' && (FOLLOW_UP_ROUND_PURPOSES as readonly string[]).includes(value)
    ? (value as FollowUpRoundPurpose)
    : DEFAULT_ROUND_PURPOSE;
}

interface RoundFields {
  roundNumber?: number;
  purpose?: FollowUpRoundPurpose;
  advisoryContext?: AdvisoryContext | null;
  priorRounds?: PriorRound[];
}

export function roundNumberOf(round: RoundFields): number {
  return round.roundNumber ?? DEFAULT_ROUND_NUMBER;
}

/** Round 2 and later exist to record whether the office guidance worked. */
export function isFollowUpRound(round: RoundFields): boolean {
  return roundNumberOf(round) > 1;
}

/** True when the visit carries office advice to relay, not just a plain visit. */
export function hasAdvisoryToRelay(round: RoundFields): boolean {
  return round.purpose === 'advisory_follow_up' || (round.advisoryContext ?? null) !== null;
}

/** Whether completing this visit must record the follow-up outcome (the server requires it above round 1). */
export function requiresFollowUpOutcome(
  round: RoundFields & { previousVisit?: unknown },
): boolean {
  return isFollowUpRound(round) || Boolean(round.previousVisit);
}
