import {
  DETAIL_ANSWER_MAX_LENGTH,
  type CachedDetailRequest,
  type DetailAnswer,
  type DetailAnswers,
} from '@/features/reports/domain/detailRequestTypes';

export type DetailAnswerProblem = 'missing' | 'too_long';

/** The planter's answer for one field as typed on the sheet. */
export interface DetailAnswerDraft {
  unknown: boolean;
  value: string;
}

/**
 * Turns the sheet's drafts into the wire answers. Every requested field needs a
 * value (1–100 characters after trimming) or "Planter doesn't know".
 */
export function buildDetailAnswers(
  request: Pick<CachedDetailRequest, 'fields'>,
  drafts: Partial<Record<string, DetailAnswerDraft>>,
): { answers: DetailAnswers; problems: Partial<Record<string, DetailAnswerProblem>> } {
  const answers: DetailAnswers = {};
  const problems: Partial<Record<string, DetailAnswerProblem>> = {};
  for (const field of request.fields) {
    const draft = drafts[field];
    if (draft?.unknown) {
      answers[field] = { unknown: true };
      continue;
    }
    const value = draft?.value.trim() ?? '';
    if (!value) {
      problems[field] = 'missing';
    } else if (value.length > DETAIL_ANSWER_MAX_LENGTH) {
      problems[field] = 'too_long';
    } else {
      answers[field] = { value };
    }
  }
  return { answers, problems };
}

export function isUnknownAnswer(answer: DetailAnswer): answer is { unknown: true } {
  return 'unknown' in answer;
}
