import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderWithGestures } from '../../../test/render-with-gestures';
import { useLocalSearchParams } from 'expo-router';

import FieldSurveyScreen from '@/app/field-survey';
import { FIELD_SURVEY_COPY } from '@/constants/copy';
import type { FieldSurveyRow } from '@/database/schema';
import { fetchCaneReference, type CaneReference } from '@/features/surveys/api/caneReferenceApi';
import { clearCachedCaneReference, readCachedCaneReference, saveCachedCaneReference } from '@/features/surveys/data/caneReferenceRepository';
import {
  findOwnedFieldSurvey,
  listEarlierMapRows,
  listOwnedFieldSurveys,
  saveFieldSurveyDraft,
} from '@/features/surveys/data/fieldSurveyRepository';
import { estimateCane, formatTonnes, formatTruckloads } from '@/features/surveys/domain/caneCrossCheck';
import { validateSurveyWaypoints, type SurveyWaypoint } from '@/features/surveys/domain/fieldSurvey';

jest.mock('expo-crypto', () => ({ randomUUID: () => '3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10' }));
jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return { EMPTY_DATABASE: null, useDatabaseState: () => ({ database, ready: true }) };
});
const mockSession = {
  token: 'test-session-token',
  user: { capabilities: ['report:submit'], districtCode: 'D9', role: 'field_reporter', uuid: 'owner-1' },
};
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({ getAuthoringProvenance: () => null, session: mockSession }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({ isOnline: true, syncNow: jest.fn(async () => ({ results: [] })) }),
}));
jest.mock('@/features/surveys/api/fieldSurveysApi', () => ({ fetchAssignmentFieldMap: jest.fn() }));
jest.mock('@/features/surveys/api/caneReferenceApi', () => ({ fetchCaneReference: jest.fn() }));
jest.mock('@/features/surveys/data/caneReferenceRepository', () => ({
  readCachedCaneReference: jest.fn(),
  saveCachedCaneReference: jest.fn(),
  clearCachedCaneReference: jest.fn(),
}));
jest.mock('@/features/surveys/services/captureSurveyWaypoint', () => ({ captureSurveyWaypoint: jest.fn() }));
jest.mock('@/features/surveys/data/fieldSurveyRepository', () => ({
  findOwnedFieldSurvey: jest.fn(),
  listEarlierMapRows: jest.fn(),
  listOwnedFieldSurveys: jest.fn(),
  saveFieldSurveyDraft: jest.fn(),
  markFieldSurveyPending: jest.fn(),
}));

const REFERENCE: CaneReference = { version: 3, yieldTPerHa: 40, truckloadT: 12 };
const PLOT: SurveyWaypoint[] = [
  { latitude: 14.1, longitude: 121.1, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:00:00.000Z' },
  { latitude: 14.1, longitude: 121.102, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:01:00.000Z' },
  { latitude: 14.102, longitude: 121.102, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:02:00.000Z' },
  { latitude: 14.102, longitude: 121.1, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:03:00.000Z' },
];
const plotValidation = validateSurveyWaypoints(PLOT);
const ESTIMATE = plotValidation.valid ? estimateCane(plotValidation.areaSqm, REFERENCE)! : null;

function draftRow(overrides: Partial<FieldSurveyRow> = {}): FieldSurveyRow {
  return {
    clientUuid: '3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10', ownerIdentity: 'owner-1', districtCode: 'D9', label: null,
    waypointsJson: JSON.stringify(PLOT), polygonJson: null, areaSqm: null, affectedAreaPolygonsJson: '[]', affectedAreaSqm: 0,
    affectedAreaWaypointsJson: '[]', activeAffectedWaypointsJson: '[]', measurementProvenanceJson: null,
    capturedAt: '2026-10-31T01:03:00.000Z', status: 'draft', authorRole: 'field_reporter', fieldErrorsJson: null, lastSyncErrorCode: null,
    remoteId: null, lastSyncedAt: null, syncAttemptCount: 0, farmerReportedTruckloads: null, caneReferenceVersion: null,
    createdAt: '2026-10-31T01:00:00.000Z', updatedAt: '2026-10-31T01:03:00.000Z', ...overrides,
  } as unknown as FieldSurveyRow;
}

async function renderOpen() {
  const view = await renderWithGestures(<FieldSurveyScreen />);
  await act(async () => { await Promise.resolve(); });
  await fireEvent.press(screen.getByTestId('field-survey.more'));
  return view;
}

const ESTIMATE_LINE = /^About \d+ t of cane \(≈ [\d.]+ truckloads\) at 40 t\/ha\.$/;

beforeEach(() => {
  jest.clearAllMocks();
  mockSession.user.role = 'field_reporter';
  jest.mocked(useLocalSearchParams).mockReturnValue({});
  jest.mocked(listOwnedFieldSurveys).mockReturnValue([draftRow()]);
  jest.mocked(findOwnedFieldSurvey).mockReturnValue(null);
  jest.mocked(listEarlierMapRows).mockReturnValue([]);
  jest.mocked(saveFieldSurveyDraft).mockResolvedValue(draftRow());
  jest.mocked(readCachedCaneReference).mockReturnValue(REFERENCE);
  jest.mocked(fetchCaneReference).mockResolvedValue(REFERENCE);
});

describe('field survey truckload cross-check', () => {
  it('shows the tonnes and truckloads estimate once the plot is valid, from the cache, with no peso anywhere', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.cane-estimate')).toBeTruthy());
    const line = screen.getByTestId('field-survey.cane-estimate');
    expect(line.props.children).toMatch(ESTIMATE_LINE);
    expect(line.props.children).toBe(FIELD_SURVEY_COPY.caneEstimate(formatTonnes(ESTIMATE!.tonnes), formatTruckloads(ESTIMATE!.truckloads), '40'));
    expect(JSON.stringify(screen.toJSON())).not.toContain('₱');
  });

  it('hides everything while nothing is cached, and clears a cached figure the office no longer holds', async () => {
    jest.mocked(readCachedCaneReference).mockReturnValue(null);
    jest.mocked(fetchCaneReference).mockResolvedValue(null);
    await renderOpen();
    await waitFor(() => expect(clearCachedCaneReference).toHaveBeenCalled());
    expect(screen.queryByTestId('field-survey.cane-estimate')).toBeNull();
    expect(screen.queryByTestId('field-survey.farmer-truckloads')).toBeNull();
  });

  it('caches a fresh reference from the office and uses it', async () => {
    jest.mocked(readCachedCaneReference).mockReturnValue(null);
    await renderOpen();
    await waitFor(() => expect(saveCachedCaneReference).toHaveBeenCalledWith(expect.anything(), REFERENCE));
    await waitFor(() => expect(screen.getByTestId('field-survey.cane-estimate')).toBeTruthy());
  });

  it('keeps working from the cache when the office cannot be reached', async () => {
    jest.mocked(fetchCaneReference).mockRejectedValue(new Error('offline'));
    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.cane-estimate')).toBeTruthy());
  });

  it('never shows it on a survey a farmer authored', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([draftRow({ authorRole: 'farmer' })]);
    await renderOpen();
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByTestId('field-survey.cane-estimate')).toBeNull();
    expect(screen.queryByTestId('field-survey.farmer-truckloads')).toBeNull();
    expect(fetchCaneReference).toHaveBeenCalledTimes(1);
  });

  it('shows nothing before the plot is valid', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([draftRow({ waypointsJson: '[]' })]);
    await renderOpen();
    expect(screen.queryByTestId('field-survey.cane-estimate')).toBeNull();
    expect(screen.queryByTestId('field-survey.farmer-truckloads')).toBeNull();
  });

  it('offers an optional stepper that starts from the estimate, shows the outline hint for a far-off figure and never blocks', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads')).toBeTruthy());
    expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('—');
    expect(screen.queryByTestId('field-survey.farmer-truckloads.check')).toBeNull();

    await fireEvent.press(screen.getByTestId('field-survey.farmer-truckloads.more'));
    const start = Math.round(ESTIMATE!.truckloads);
    expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe(String(start));
    expect(screen.queryByTestId('field-survey.farmer-truckloads.check')).toBeNull();

    // Walk the figure down below half the estimate.
    const under = Math.ceil(ESTIMATE!.truckloads / 2) - 1;
    for (let value = start; value > under; value -= 1) await fireEvent.press(screen.getByTestId('field-survey.farmer-truckloads.less'));
    expect(screen.getByTestId('field-survey.farmer-truckloads.check').props.children).toBe('Check the plot outline matches the field');
    expect(screen.getByTestId('field-survey.submit').props.accessibilityState.disabled).not.toBeUndefined();

    await waitFor(() => expect(saveFieldSurveyDraft).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ farmerReportedTruckloads: under, caneReferenceVersion: 3 })));
  });

  it('clears the figure with Skip and saves none', async () => {
    jest.mocked(listOwnedFieldSurveys).mockReturnValue([draftRow({ farmerReportedTruckloads: 4, caneReferenceVersion: 3 })]);
    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('4'));
    await fireEvent.press(screen.getByTestId('field-survey.farmer-truckloads.skip'));
    expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('—');
    await waitFor(() => expect(saveFieldSurveyDraft).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ farmerReportedTruckloads: null, caneReferenceVersion: null })));
  });

  describe('cane reference version captured with the count', () => {
    const lastSave = () => jest.mocked(saveFieldSurveyDraft).mock.calls.at(-1)?.[1];
    const V2_DRAFT = () => draftRow({ farmerReportedTruckloads: 4, caneReferenceVersion: 2 });

    it('keeps v2 on an unrelated edit after the draft is reopened with v3 loaded', async () => {
      jest.mocked(listOwnedFieldSurveys).mockReturnValue([V2_DRAFT()]);
      await renderOpen();
      await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('4'));
      await fireEvent.changeText(screen.getByTestId('field-survey.label'), 'North block');
      await waitFor(() => expect(lastSave()).toEqual(expect.objectContaining({ label: 'North block', farmerReportedTruckloads: 4, caneReferenceVersion: 2 })));
      // Never reinterpreted: no outline hint against a v3 estimate for a v2 count.
      expect(screen.queryByTestId('field-survey.farmer-truckloads.check')).toBeNull();
    });

    it('takes the live version when the inspector changes the count under v3', async () => {
      jest.mocked(listOwnedFieldSurveys).mockReturnValue([V2_DRAFT()]);
      await renderOpen();
      await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('4'));
      await fireEvent.press(screen.getByTestId('field-survey.farmer-truckloads.more'));
      await waitFor(() => expect(lastSave()).toEqual(expect.objectContaining({ farmerReportedTruckloads: 5, caneReferenceVersion: 3 })));
    });

    it('clears the version with the count', async () => {
      jest.mocked(listOwnedFieldSurveys).mockReturnValue([V2_DRAFT()]);
      await renderOpen();
      await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('4'));
      await fireEvent.press(screen.getByTestId('field-survey.farmer-truckloads.skip'));
      await waitFor(() => expect(lastSave()).toEqual(expect.objectContaining({ farmerReportedTruckloads: null, caneReferenceVersion: null })));
    });

    it('keeps the captured version when the reference refreshes mid-edit', async () => {
      jest.mocked(readCachedCaneReference).mockReturnValue({ ...REFERENCE, version: 2 });
      jest.mocked(listOwnedFieldSurveys).mockReturnValue([V2_DRAFT()]);
      let release: (value: CaneReference) => void = () => {};
      jest.mocked(fetchCaneReference).mockReturnValue(new Promise<CaneReference>((resolve) => { release = resolve; }));
      await renderOpen();
      await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('4'));
      await act(async () => { release(REFERENCE); await Promise.resolve(); });
      await fireEvent.changeText(screen.getByTestId('field-survey.label'), 'After refresh');
      await waitFor(() => expect(lastSave()).toEqual(expect.objectContaining({ label: 'After refresh', farmerReportedTruckloads: 4, caneReferenceVersion: 2 })));
    });

    it('stores a count entered with no reference loaded under a null version, never inventing one', async () => {
      jest.mocked(listOwnedFieldSurveys).mockReturnValue([draftRow({ farmerReportedTruckloads: 4, caneReferenceVersion: null })]);
      await renderOpen();
      await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads.value').props.children).toBe('4'));
      await fireEvent.changeText(screen.getByTestId('field-survey.label'), 'Renamed');
      await waitFor(() => expect(lastSave()).toEqual(expect.objectContaining({ label: 'Renamed', farmerReportedTruckloads: 4, caneReferenceVersion: null })));
    });
  });

  it('labels the controls for TalkBack and gives them 48 dp touch targets', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.farmer-truckloads')).toBeTruthy());
    expect(screen.getByLabelText(FIELD_SURVEY_COPY.farmerTruckloadsLess)).toBeTruthy();
    expect(screen.getByLabelText(FIELD_SURVEY_COPY.farmerTruckloadsMore)).toBeTruthy();
    for (const id of ['less', 'more']) {
      const style = (screen.getByTestId(`field-survey.farmer-truckloads.${id}`).props.style as object[]).flat();
      expect(style).toEqual(expect.arrayContaining([expect.objectContaining({ minWidth: 48, minHeight: 48 })]));
    }
  });
});
