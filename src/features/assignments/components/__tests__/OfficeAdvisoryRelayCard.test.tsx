import { render, screen } from '@testing-library/react-native';

import { OfficeAdvisoryRelayCard } from '@/features/assignments/components/OfficeAdvisoryRelayCard';
import { PriorRoundsCard } from '@/features/assignments/components/PriorRoundsCard';
import type { FieldValidationAssignment } from '@/features/assignments/domain/assignmentTypes';
import {
  hasAdvisoryToRelay,
  isFollowUpRound,
  requiresFollowUpOutcome,
} from '@/features/assignments/domain/followUpRound';
import { bucketForVisit, selectTodayVisits } from '@/features/assignments/domain/todayVisits';

function round2(overrides: Partial<FieldValidationAssignment> = {}): FieldValidationAssignment {
  return {
    id: 'r2', ownerIdentity: 'o', reportUuid: 'r', reportClientUuid: 'c', referenceCode: 'CG-2026-0001',
    submitter: { uuid: 's', name: 'Ana' }, assignee: { uuid: 'a', name: 'Mara' }, submitterIsAssignee: false,
    targetVisitDate: '2026-12-11', fieldValidationState: 'assigned',
    assignedAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', cachedAt: '2026-12-01T00:00:00.000Z',
    case: {
      barangay: 'Mabini', province: null, municipality: null, farmerOrFarmOwnerName: null,
      affectedAreaHectares: null, affectedPortionPercent: null,
      capturedAt: '2026-07-20T09:55:00.000Z', observedAt: null, submittedAt: '2026-07-20T10:00:00.000Z',
      predictedLabel: 'smut', confidence: 0.9,
    },
    roundNumber: 2,
    purpose: 'advisory_follow_up',
    advisoryContext: {
      actionTaken: 'advisory_provided', title: 'Ratoon Destruction', content: 'Uproot the adjacent ratoon row.',
      reviewerNotes: 'Confirm farmer cleared border rows.', sentAt: '2026-12-01T02:00:00.000Z',
    },
    priorRounds: [
      { uuid: 'p1', roundNumber: 1, purpose: 'initial_validation', inspectorName: 'L. Bautista',
        visitedAt: '2026-11-27T02:00:00.000Z', followUpOutcome: 'unchanged', fieldObservation: 'New whips.',
        fieldFinding: 'Smut', freshPhotoAvailable: true },
    ],
    ...overrides,
  };
}

describe('follow-up round UI', () => {
  it('shows relay and verify steps from cached data', async () => {
    await render(<OfficeAdvisoryRelayCard assignment={round2()} />);
    expect(screen.getByText('Office Advisory to Relay & Verify')).toBeOnTheScreen();
    expect(screen.getByText('Ratoon Destruction')).toBeOnTheScreen();
    expect(screen.getByText(/Step 1 · Relay to the farm owner/)).toBeOnTheScreen();
    expect(screen.getByText(/Step 2 · Check on/)).toBeOnTheScreen();
    expect(screen.getByText('Confirm farmer cleared border rows.')).toBeOnTheScreen();
  });

  it('renders nothing for a plain first visit', async () => {
    await render(<OfficeAdvisoryRelayCard assignment={round2({ roundNumber: 1, purpose: 'initial_validation', advisoryContext: null })} />);
    expect(screen.queryByTestId('field-validation.advisory-relay')).toBeNull();
  });

  it('lists a previous round done by another inspector', async () => {
    await render(<PriorRoundsCard priorRounds={round2().priorRounds} />);
    expect(screen.getByText(/Round 1 · .* · L\. Bautista/)).toBeOnTheScreen();
    expect(screen.getByText('Outcome: Unchanged')).toBeOnTheScreen();
  });

  it('requires the outcome from round 2 and files a future round under upcoming', () => {
    const future = round2();
    expect(isFollowUpRound(future)).toBe(true);
    expect(hasAdvisoryToRelay(future)).toBe(true);
    expect(requiresFollowUpOutcome(future)).toBe(true);
    expect(requiresFollowUpOutcome({ roundNumber: 1 })).toBe(false);
    expect(requiresFollowUpOutcome({})).toBe(false);
    expect(bucketForVisit(future, '2026-12-02')).toBe('upcoming');
    expect(selectTodayVisits([future])).toEqual([future]);
  });
});
