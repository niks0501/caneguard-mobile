import { toPhoneCompletionState } from '@/features/assignments/domain/fieldValidationCompletionTypes';
import { deriveOutboxState } from '@/features/sync/domain/outboxState';
import { ApiHttpError } from '@/features/shared/api/apiClient';
import {
  RESENDABLE_SYNC_ERROR_CODES,
  getSyncErrorMessage,
  toSyncError,
} from '@/features/sync/errors/syncErrors';
import { VISIT_END_STATE_COPY } from '@/features/sync/utils/syncStatusCopy';

const outcomeRefusal = new ApiHttpError(422, 'The follow-up outcome is required for a follow-up round.', {
  body: {
    message: 'The follow-up outcome is required for a follow-up round.',
    errors: { follow_up_outcome: ['The follow-up outcome is required for a follow-up round.'] },
  },
});

describe('a queued round 2+ visit refused for its missing follow-up outcome', () => {
  // Proves: the specific 422 gets its own named code instead of the generic validation failure.
  it('maps the follow_up_outcome 422 to FOLLOW_UP_OUTCOME_REQUIRED, never retried on its own', () => {
    const error = toSyncError(outcomeRefusal);
    expect(error.code).toBe('FOLLOW_UP_OUTCOME_REQUIRED');
    expect(error.retryable).toBe(false);
    expect(error.message).toBe(getSyncErrorMessage('FOLLOW_UP_OUTCOME_REQUIRED'));
    expect(error.message).toMatch(/Pick the follow-up outcome/);
    expect(error.message).toMatch(/saved visit and photos/);
  });

  // Proves: any other 422 stays the generic failure, so the new state is never a catch-all.
  it('leaves other validation failures generic', () => {
    const other = new ApiHttpError(422, 'invalid', { body: { errors: { visited_at: ['The field must be an ISO date-time value.'] } } });
    expect(toSyncError(other).code).toBe('API_VALIDATION_FAILED');
    expect(toSyncError(new ApiHttpError(422, 'invalid', { body: { errors: [] } })).code).toBe('API_VALIDATION_FAILED');
    expect(toSyncError(new ApiHttpError(422, 'invalid')).code).toBe('API_VALIDATION_FAILED');
    // The same field on a different status is not this refusal.
    expect(toSyncError(new ApiHttpError(400, 'invalid', { body: { errors: { follow_up_outcome: ['x'] } } })).code).toBe('API_VALIDATION_FAILED');
  });

  // Proves: the saved visit shows a recoverable named state, and the outbox asks the inspector to act.
  it('shows a named state the inspector can act on', () => {
    expect(toPhoneCompletionState({ syncStatus: 'failed', lastSyncErrorCode: 'FOLLOW_UP_OUTCOME_REQUIRED' })).toBe('needs-outcome');
    expect(VISIT_END_STATE_COPY['needs-outcome'].nextStep).toMatch(/pick it and send again/);
    expect(VISIT_END_STATE_COPY['needs-outcome'].nextStep).toMatch(/saved visit and photos stay here/);
    expect(
      deriveOutboxState({
        isOnline: true,
        lastAttemptAt: '2026-09-02T04:06:01.123Z',
        lastSyncErrorCode: 'FOLLOW_UP_OUTCOME_REQUIRED',
        status: 'failed',
      }),
    ).toEqual({ kind: 'needs-you', code: 'FOLLOW_UP_OUTCOME_REQUIRED' });
  });

  // Proves: "Send all again" leaves it alone, because sending the same record fails the same way.
  it('is not swept up by Send all again', () => {
    expect(RESENDABLE_SYNC_ERROR_CODES).not.toContain('FOLLOW_UP_OUTCOME_REQUIRED');
  });
});
