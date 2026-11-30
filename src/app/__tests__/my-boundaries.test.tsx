import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import MyBoundariesScreen from '@/app/my-boundaries';
import { FIELD_SURVEY_COPY } from '@/constants/copy';
import type { FieldSurveyRow } from '@/database/schema';
import { fetchFieldSurveyOfficeStatus, type FieldSurveyOfficeStatus } from '@/features/surveys/api/fieldSurveysApi';
import { deleteOwnedFieldSurvey, listOwnedFieldSurveys } from '@/features/surveys/data/fieldSurveyRepository';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  useFocusEffect: (effect: () => void) => { require('react').useEffect(effect, [effect]); },
}));
jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { EMPTY_DATABASE: null, useDatabaseState: () => ({ database, ready: true }) };
});
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({ session: { token: 't', user: { capabilities: ['report:submit'], role: 'field_reporter', uuid: 'owner-1' } } }),
}));
jest.mock('@/features/surveys/api/fieldSurveysApi', () => ({ fetchFieldSurveyOfficeStatus: jest.fn() }));
jest.mock('@/features/surveys/data/fieldSurveyRepository', () => ({
  listOwnedFieldSurveys: jest.fn(),
  deleteOwnedFieldSurvey: jest.fn(),
}));

const row = (overrides: Partial<FieldSurveyRow>): FieldSurveyRow => ({
  clientUuid: 'b1', ownerIdentity: 'owner-1', districtCode: 'D1', label: null, outlineFromRemoteId: null, waypointsJson: '[]', polygonJson: null, areaSqm: null,
  affectedAreaPolygonsJson: null, affectedAreaSqm: null, affectedAreaMeasurement: null, affectedAreaWaypointsJson: null, activeAffectedWaypointsJson: null,
  measurementProvenanceJson: null, capturedAt: '2026-01-01T00:00:00.000Z', status: 'draft', authorRole: 'field_reporter',
  authorizationBasis: null, capabilitiesVerifiedAt: null, farmerReportedTruckloads: null, caneReferenceVersion: null,
  remoteId: null, fieldErrorsJson: null, syncAttemptCount: 0, lastSyncErrorCode: null, lastSyncedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', ...overrides,
});

const legacy = (verdict: FieldSurveyOfficeStatus['verdict']): FieldSurveyOfficeStatus => ({ verdict, mixed: false, decisions: [] });
const decision = (caseUuid: string, verdict: FieldSurveyOfficeStatus['verdict'], decidedAt: string | null) => ({ caseUuid, verdict, decidedAt, reason: null });

describe('My boundaries', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map());
  });

  // Intent: older drafts can be reopened from a list, and each failure shows its honest label.
  it('lists boundaries with honest labels and opens one by id', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([
      row({ clientUuid: 'b1' }),
      row({ clientUuid: 'b2', status: 'failed', lastSyncErrorCode: 'CLIENT_UUID_CONFLICT' }),
      row({ clientUuid: 'b3', status: 'synced', remoteId: 'r' }),
    ]);
    await render(<MyBoundariesScreen />);
    expect(screen.getByText('Start again')).toBeTruthy();
    expect(screen.getByText('Sent')).toBeTruthy();
    expect(screen.queryByTestId('my-boundaries.delete.b3')).toBeNull();
    expect(screen.queryByTestId('my-boundaries.delete.b2')).toBeNull();
    fireEvent.press(screen.getByTestId('my-boundaries.open.b1'));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/field-survey', params: { surveyId: 'b1' } });
  });

  // Intent: a background send that finishes while this list is open stops showing the old state.
  it('re-reads the stored rows when a state change is published', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'pending' })]);
    await render(<MyBoundariesScreen />);
    expect(screen.getByText('Waiting to send')).toBeTruthy();
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'synced', remoteId: 'r1' })]);
    await act(async () => {
      emitSyncRecordsChanged();
    });
    expect(screen.getByText('Sent')).toBeTruthy();
    expect(screen.queryByText('Waiting to send')).toBeNull();
  });

  // Intent: a read that fails says so; it never claims the phone has no boundaries.
  it('reports a failed read instead of the empty state, then recovers', async () => {
    jest.mocked(listOwnedFieldSurveys).mockImplementation(() => {
      throw new Error('read failed');
    });
    await render(<MyBoundariesScreen />);
    expect(screen.getByText(FIELD_SURVEY_COPY.myBoundariesLoadFailed)).toBeTruthy();
    expect(screen.queryByTestId('my-boundaries.empty')).toBeNull();
    expect(screen.getByTestId('my-boundaries.screen').props.accessibilityValue).toEqual({ text: 'state=error;count=0' });
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([]);
    await act(async () => {
      emitSyncRecordsChanged();
    });
    expect(screen.getByTestId('my-boundaries.empty')).toBeTruthy();
    expect(screen.queryByText(FIELD_SURVEY_COPY.myBoundariesLoadFailed)).toBeNull();
    expect(screen.getByTestId('my-boundaries.screen').props.accessibilityValue).toEqual({ text: 'state=empty;count=0' });
  });

  // Intent: a draft whose ring does not measure still has points, so it never claims "No points yet".
  it('does not claim a drawn but unmeasurable draft has no points', async () => {
    const bowTie = [
      { accuracyMeters: null, capturedAt: '2026-01-01T00:00:00.000Z', latitude: 14, longitude: 120, source: 'map' as const },
      { accuracyMeters: null, capturedAt: '2026-01-01T00:00:00.000Z', latitude: 14.002, longitude: 120.002, source: 'map' as const },
      { accuracyMeters: null, capturedAt: '2026-01-01T00:00:00.000Z', latitude: 14.002, longitude: 120, source: 'map' as const },
      { accuracyMeters: null, capturedAt: '2026-01-01T00:00:00.000Z', latitude: 14, longitude: 120.002, source: 'map' as const },
    ];
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([
      row({ clientUuid: 'b-drawn', districtCode: 'TRI', waypointsJson: JSON.stringify(bowTie) }),
      row({ clientUuid: 'b-empty', districtCode: 'LIPA', waypointsJson: '[]' }),
    ]);
    await render(<MyBoundariesScreen />);
    expect(screen.queryByText(`TRI · ${FIELD_SURVEY_COPY.myBoundariesNoPoints}`)).toBeNull();
    expect(screen.getByLabelText(FIELD_SURVEY_COPY.myBoundariesRowOpenLabel('TRI · Needs a fix'))).toBeTruthy();
    expect(screen.getByLabelText(FIELD_SURVEY_COPY.myBoundariesRowOpenLabel(`LIPA · ${FIELD_SURVEY_COPY.myBoundariesNoPoints}`))).toBeTruthy();
  });

  // Intent: a boundary is deleted only after confirmation.
  it('deletes after confirmation', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1' })]);
    jest.mocked(deleteOwnedFieldSurvey).mockReturnValue(true);
    await render(<MyBoundariesScreen />);
    await fireEvent.press(screen.getByTestId('my-boundaries.delete.b1'));
    expect(deleteOwnedFieldSurvey).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('my-boundaries.delete-confirm'));
    expect(deleteOwnedFieldSurvey).toHaveBeenCalledWith(expect.anything(), 'b1', 'owner-1');
  });

  // Intent: a sent map says what the office decided, in plain words; an unsent one never shows a verdict.
  it('shows the office verdict on sent maps only', async () => {
    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map<string, FieldSurveyOfficeStatus>([
      ['b-ok', legacy('confirmed')], ['b-wrong', legacy('wrong_field')], ['b-wait', legacy('pending')], ['b-draft', legacy('confirmed')],
    ]));
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([
      row({ clientUuid: 'b-ok', status: 'synced', remoteId: 'r1' }),
      row({ clientUuid: 'b-wrong', status: 'synced', remoteId: 'r2' }),
      row({ clientUuid: 'b-wait', status: 'synced', remoteId: 'r3' }),
      row({ clientUuid: 'b-draft' }),
    ]);
    await render(<MyBoundariesScreen />);

    expect(await screen.findByText('Office confirmed')).toBeTruthy();
    expect(screen.getByText('Wrong field')).toBeTruthy();
    expect(screen.getByText('Waiting for office')).toBeTruthy();
    expect(screen.getByTestId('my-boundaries.verdict.b-wrong').props.accessibilityValue).toEqual({ text: 'verdict=wrong_field;mixed=false' });
    expect(screen.queryByTestId('my-boundaries.verdict.b-draft')).toBeNull();
  });

  // Intent: no connection or a failed read means no verdict, never a wrong one, and the list still works.
  it('shows no verdict when the office cannot be reached', async () => {
    jest.mocked(fetchFieldSurveyOfficeStatus).mockRejectedValue(new Error('offline'));
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'synced', remoteId: 'r1' })]);
    await render(<MyBoundariesScreen />);

    expect(screen.getByText('Sent')).toBeTruthy();
    expect(screen.queryByTestId('my-boundaries.verdict.b1')).toBeNull();
  });

  // Intent: the name the inspector typed leads the row, so maps are told apart by name rather than hectares.
  it('leads a row with the field name when there is one', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', label: 'North lot', districtCode: 'D1', waypointsJson: '[]' })]);
    await render(<MyBoundariesScreen />);

    expect(screen.getByText(`North lot · D1 · ${FIELD_SURVEY_COPY.myBoundariesNoPoints}`)).toBeTruthy();
  });

  // Intent: one boundary on two cases, replaced on one and confirmed on the other, never reads as plain "Confirmed".
  it('shows a mixed state and the per-case history when cases disagree', async () => {
    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map([
      ['b1', {
        verdict: 'wrong_field', mixed: true,
        decisions: [decision('c1', 'wrong_field', '2026-11-30T02:15:00.000Z'), decision('c2', 'confirmed', '2026-11-30T03:40:12.000Z')],
      } satisfies FieldSurveyOfficeStatus],
    ]));
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'synced', remoteId: 'r1' })]);
    await render(<MyBoundariesScreen />);

    expect(await screen.findByText('Replaced on 1 case · Confirmed on 1 case')).toBeTruthy();
    expect(screen.queryByText('Office confirmed')).toBeNull();
    expect(screen.queryByText('Confirmed')).toBeNull();
    expect(screen.getByTestId('my-boundaries.verdict.b1').props.accessibilityValue).toEqual({ text: 'verdict=wrong_field;mixed=true' });

    await fireEvent.press(screen.getByLabelText('Show Decision by case'));
    expect(screen.getByText('Case 1 · Replaced')).toBeTruthy();
    expect(screen.getByText('Case 2 · Confirmed')).toBeTruthy();
    expect(screen.getAllByText(/^Decided Nov/)).toHaveLength(2);
  });

  // Intent: a survey-level "confirmed" never hides a case that replaced the map.
  it('never shows plain confirmed when any case replaced the map', async () => {
    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map([
      ['b1', { verdict: 'confirmed', mixed: false, decisions: [decision('c1', 'wrong_field', '2026-11-30T02:15:00.000Z'), decision('c2', 'confirmed', '2026-11-30T03:40:12.000Z')] } satisfies FieldSurveyOfficeStatus],
    ]));
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'synced', remoteId: 'r1' })]);
    await render(<MyBoundariesScreen />);

    expect(await screen.findByText('Replaced on 1 case · Confirmed on 1 case')).toBeTruthy();
    expect(screen.queryByText('Office confirmed')).toBeNull();
  });

  // Intent: waiting becomes a decision when the office answers, and the row follows the refreshed status.
  it('moves from waiting to the decided verdict on the next read', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'synced', remoteId: 'r1' })]);
    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map([
      ['b1', { verdict: 'pending', mixed: false, decisions: [decision('c1', 'pending', null)] } satisfies FieldSurveyOfficeStatus],
    ]));
    const view = await render(<MyBoundariesScreen />);
    expect(await screen.findByText('Waiting for office')).toBeTruthy();

    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map([
      ['b1', { verdict: 'confirmed', mixed: false, decisions: [decision('c1', 'confirmed', '2026-11-30T03:40:12.000Z')] } satisfies FieldSurveyOfficeStatus],
    ]));
    await view.unmount();
    await render(<MyBoundariesScreen />);
    expect(await screen.findByText('Office confirmed')).toBeTruthy();
    expect(screen.queryByText('Waiting for office')).toBeNull();
  });

  // Intent: an older server sends no decisions, so the survey-level verdict shows and there is no history to open.
  it('falls back to the survey-level verdict when the server sends no decisions', async () => {
    jest.mocked(fetchFieldSurveyOfficeStatus).mockResolvedValue(new Map([['b1', legacy('wrong_field')]]));
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([row({ clientUuid: 'b1', status: 'synced', remoteId: 'r1' })]);
    await render(<MyBoundariesScreen />);

    expect(await screen.findByText('Wrong field')).toBeTruthy();
    expect(screen.queryByTestId('my-boundaries.decisions.b1')).toBeNull();
  });
});
