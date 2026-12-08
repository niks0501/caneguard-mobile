/**
 * Shared mocks, fixtures and helpers for the FieldReportScreen suites in
 * src/app/__tests__/field-report.*.test.tsx. Importing this module first registers the
 * module mocks the screen needs, so each suite imports it before the screen.
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';

import { FIELD_SURVEY_COPY } from '@/constants/copy';
import type {
  FieldReport,
  FieldReportSubmissionRequirement,
} from '@/features/reports/domain/fieldReportTypes';
import type {
  PossibleRecentMatch,
} from '@/features/reports/domain/possibleMatch';
import type { PossibleRecentMatchState } from '@/features/reports/hooks/usePossibleRecentMatch';
import type { ScanRecordDetails } from '@/features/records/domain/recordTypes';


export const SCAN_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
export const SCAN_ANSWER_TEXT =
  'Raised rust-colored or orange-brown spots or pustules, mainly on the leaf underside';
export const REPORT_ID = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';

export interface FormValues {
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: 'measured' | 'not_measured';
  affectedAreaHectares?: number | null;
  affectedAreaMeasurement?: 'measured' | 'not_measured';
  affectedPortionPercent?: number | null;
  affectedPortionMeasurement?: 'measured' | 'not_measured';
  barangay: string;
  caneClass?: string;
  cropAge?: string;
  farmerOrFarmOwnerName: string;
  fieldNotes?: string;
  fieldSurveyClientUuid?: string | null;
  farmerUserUuid?: string | null;
  farmerUserName?: string | null;
  farmerUserBarangay?: string | null;
  mismatchReported: boolean | null;
  reporterObservationText: string;
  reporterSuspectedCondition: string;
  municipality?: string;
  province?: string;
  sugarcaneVariety?: string;
}

interface MockCtx {
  savedSurveys: unknown[];
  foundSurvey: unknown;
  placeSuggestion: unknown;
  finalizeBusy: boolean;
  authorityError: string | null;
  isOnline: boolean | null;
  possibleRecentMatchState: PossibleRecentMatchState;
  lastOperationError: string | null;
  /** Assigned in resetFieldReportState before every test. */
  draftState: MockDraftState;
}

export const mockCtx: MockCtx = {
  savedSurveys: [],
  foundSurvey: null,
  placeSuggestion: null,
  finalizeBusy: false,
  authorityError: null,
  isOnline: true,
  possibleRecentMatchState: { match: null, unavailable: false, loading: false },
  lastOperationError: null,
  draftState: undefined as unknown as MockDraftState,
};

jest.mock('expo-crypto', () => ({ randomUUID: () => 'new-map-uuid' }));

jest.mock('@/features/surveys/data/fieldSurveyRepository', () => ({
  findOwnedFieldSurvey: () => mockCtx.foundSurvey,
  listOwnedFieldSurveys: () => mockCtx.savedSurveys,
}));

jest.mock('@/features/reports/services/suggestPlaceFromCoordinates', () => ({
  suggestPlaceFromCoordinates: async () => mockCtx.placeSuggestion,
}));

export const mockSave = jest.fn(async () => draft());
export const mockCaptureLocation = jest.fn(async () => null);
export const mockFinalize = jest.fn<Promise<FieldReport | null>, [FormValues]>(
  async () => null,
);
// The screen reads the outcome; the mocked finalize result still decides finalized vs failed.
export const mockFinalizeWithOutcome = jest.fn(async (values: FormValues) => {
  if (mockCtx.finalizeBusy) {
    return { status: 'busy' as const };
  }
  const finalized = await mockFinalize(values);
  return finalized
    ? { report: finalized, status: 'finalized' as const }
    : { status: 'failed' as const };
});
export const mockSaveManualLocation = jest.fn(async () => null);
export const mockMarkLocationUnavailable = jest.fn(async () => null);
export const mockClearLocationUnavailable = jest.fn(async () => null);
export const mockRefresh = jest.fn(async () => undefined);
export const mockRetryReport = jest.fn<Promise<unknown>, []>(async () => null);
export const mockSyncNow = jest.fn(async () => null);
export const mockReferenceDataRefresh = jest.fn(async () => undefined);
export const mockDiscardDraft = jest.fn(async () => true);
export const mockCancelLocationCapture = jest.fn();
type MockDraftState = {
  data: FieldReport | null;
  errorMessage: string | null;
  loading: boolean;
  cancelLocationCapture: typeof mockCancelLocationCapture;
  captureLocation: typeof mockCaptureLocation;
  capturingLocation: boolean;
  getLastOperationError: () => string | null;
  discardDraft?: typeof mockDiscardDraft;
  finalize: typeof mockFinalize;
  finalizeWithOutcome: typeof mockFinalizeWithOutcome;
  finalizing: boolean;
  locationPermissionDenied?: boolean;
  locationServicesDisabled: boolean;
  refresh: typeof mockRefresh;
  save: typeof mockSave;
  saveManualLocation: typeof mockSaveManualLocation;
  saved: boolean;
  saving: boolean;
  savingManualLocation: boolean;
  markLocationUnavailable: typeof mockMarkLocationUnavailable;
  clearLocationUnavailable: typeof mockClearLocationUnavailable;
  markingLocationUnavailable: boolean;
  submissionIssues: FieldReportSubmissionRequirement[];
};

export const mockReadFormCheckpoint = jest.fn();
export const mockWriteFormCheckpoint = jest.fn(async () => undefined);
export const mockDeleteFormCheckpoint = jest.fn(() => true);

jest.mock('@/features/reports/drafts/fieldReportFormDraft', () => ({
  deleteFieldReportFormCheckpoint: (...args: unknown[]) =>
    mockDeleteFormCheckpoint(...(args as [])),
  readFieldReportFormCheckpoint: (...args: unknown[]) =>
    mockReadFormCheckpoint(...(args as [])),
  writeFieldReportFormCheckpoint: (...args: unknown[]) =>
    mockWriteFormCheckpoint(...(args as [])),
}));
// Fixture adaptation for REP-1: the screen now reads `phase` and the finalize
// dialog's notice from the report hook. This stand-in derives them from the
// flat `mockCtx.draftState` flags the tests set, with the same transitions the real
// reducer allows; no assertion depends on how it is derived.
jest.mock('@/features/reports/hooks/useFieldReportDraft', () => {
  const { useState } = jest.requireActual('react');
  return {
    useFieldReportDraft: () => {
      const base = mockCtx.draftState;
      const [dialog, setDialog] = useState('closed');
      const [confirmNotice, setConfirmNotice] = useState(null);
      const [running, setRunning] = useState(false);
      const [committedReport, setCommittedReport] = useState(null as FieldReport | null);
      const data = committedReport ?? base.data;
      const phase = base.finalizing || running
        ? 'finalizing'
        : dialog === 'sending'
          ? 'sending'
          : dialog === 'confirming'
            ? 'confirming'
            : base.loading && !data
              ? 'loading'
              : base.errorMessage && !data
                ? 'load-failed'
                : data?.authoringState === 'finalized'
                  ? 'complete'
                  : data
                    ? 'draft'
                    : 'empty';
      return {
        ...base,
        data,
        confirmNotice,
        dismissFinalizeConfirm: () => setDialog('closed'),
        endSending: () => setDialog((d: string) => (d === 'sending' ? 'closed' : d)),
        finalizeWithOutcome: async (values: unknown) => {
          setRunning(true);
          let outcome;
          try {
            outcome = await base.finalizeWithOutcome(values as never);
          } finally {
            setRunning(false);
          }
          if (outcome.status === 'finalized') {
            setCommittedReport(outcome.report);
            setDialog('sending');
          } else if (outcome.status === 'busy') {
            setConfirmNotice({ kind: 'busy' });
          } else {
            setConfirmNotice({
              kind: 'failed',
              message: base.errorMessage ?? null,
            });
          }
          return outcome;
        },
        openFinalizeConfirm: () => {
          setConfirmNotice(null);
          setDialog('confirming');
        },
        phase,
      };
    },
  };
});
jest.mock('@/features/reports/hooks/usePossibleRecentMatch', () => ({
  usePossibleRecentMatch: () => mockCtx.possibleRecentMatchState,
}));
jest.mock('@/features/reports/hooks/useLocationReferenceData', () => ({
  useLocationReferenceData: () => ({
    data: jest.requireActual(
      '@/features/reports/referenceData/nasugbuSeed',
    ).SEED_LOCATION_REFERENCE_DATA,
    errorMessage: null,
    loading: false,
    refresh: mockReferenceDataRefresh,
    refreshing: false,
    source: 'seed',
  }),
}));
jest.mock('@/features/reports/hooks/useAuthorityReviewStatus', () => ({
  useAuthorityReviewStatus: () => ({
    capabilityUnavailable: false,
    errorMessage: mockCtx.authorityError,
    lastSuccessfulAt: mockCtx.authorityError ? '2026-08-13T12:01:00.000Z' : null,
    refreshing: false,
    refresh: mockRefresh,
  }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({
    isOnline: mockCtx.isOnline,
    isSyncing: false,
    retryReport: mockRetryReport,
    syncNow: mockSyncNow,
  }),
}));
export const mockLookup = jest.fn();
jest.mock('@/features/reports/api/farmerLookupApi', () => ({
  ...jest.requireActual('@/features/reports/api/farmerLookupApi'),
  lookupFarmers: (...args: unknown[]) => mockLookup(...args),
}));
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({
    session: { token: 'inspector-token' },
    user: {
      uuid: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
      name: 'Ana Reyes',
      email: 'ana@example.test',
      role: 'field_reporter',
      capabilities: ['report:submit'],
    },
  }),
}));

export const mockScan: ScanRecordDetails = {
  authorityReview: null,
  hasLinkedFieldReport: false,
  id: SCAN_ID,
  ownerIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
  managedImageUri: `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
  submissionImageUri: `file:///caneguard/scan-images/${SCAN_ID}.jpg`,
  submissionImageMimeType: 'image/jpeg',
  submissionImageSizeBytes: 4096,
  predictedLabel: 'rust',
  confidence: 0.82,
  barangay: null,
  syncStatus: 'local_only',
  createdAt: '2026-07-25T05:30:00.000Z',
  imageMimeType: 'image/jpeg',
  imageSizeBytes: 4096,
  imageSourceType: 'camera',
  sourceWidth: 1200,
  sourceHeight: 900,
  checklistConsistency: 'consistent',
  reportedSeverity: null,
  decisionSupportWording: 'Possible result only. This output does not confirm a disease.',
  modelVersion: 'v0.1-baseline',
  preprocessMs: 4,
  inferenceMs: 8,
  totalMs: 12,
  remoteId: null,
  updatedAt: '2026-07-25T05:30:00.000Z',
  classScores: [
    { label: 'healthy', score: 0.08 },
    { label: 'mosaic', score: 0.1 },
    { label: 'rust', score: 0.82 },
  ],
  symptoms: ['rust'],
  qualityWarnings: [],
  syncAttemptCount: 0,
  lastSyncErrorCode: null,
  lastSyncAttemptAt: null,
  lastSyncedAt: null,
};

export const possibleRecentMatch: PossibleRecentMatch = {
  barangay: 'Wawa',
  distanceMeters: 12,
  farmerOrFarmOwnerName: 'Maria Santos Farm',
  finalLatitude: 14.0667,
  finalLongitude: 120.6319,
  locationSource: 'gps',
  municipality: 'Nasugbu',
  observedAt: '2026-08-09T12:00:00.000Z',
  predictedLabel: 'rust',
  province: 'Batangas',
  reportId: '51214146-7439-48e0-aef4-d0e003f194b4',
  scanRecordId: '6f80a15d-3f9f-4e0a-bf79-7cf2c37e2fa1',
};
jest.mock('@/features/records/hooks/useRecords', () => ({
  useScanRecordDetails: () => ({
    data: mockScan,
    errorMessage: null,
    loading: false,
    refresh: mockRefresh,
  }),
}));

export const mockUseLocalSearchParams = jest.mocked(useLocalSearchParams);

export function draft(overrides: Partial<FieldReport> = {}): FieldReport {
  return {
    authorityReview: null,
    id: REPORT_ID,
    scanRecordId: SCAN_ID,
    authoringState: 'draft',
    farmerOrFarmOwnerName: null,
    province: 'Batangas',
    municipality: 'Nasugbu',
    barangay: null,
    affectedAreaHectares: null,
    affectedAreaMeasurement: 'not_measured',
    affectedPortionPercent: null,
    affectedPortionMeasurement: 'not_measured',
    sugarcaneVariety: null,
    cropAge: null,
    caneClass: null,
    fieldNotes: null,
    mismatchReported: null,
    reporterObservationText: null,
    reporterSuspectedCondition: null,
    finalLatitude: null,
    finalLongitude: null,
    locationSource: null,
    locationUnavailableReason: null,
    lastSyncAttemptAt: null,
    lastSyncErrorCode: null,
    lastSyncedAt: null,
    manualLocationSelectedAt: null,
    gpsAccuracy: null,
    gpsAttemptAccuracy: null,
    gpsAttemptLatitude: null,
    gpsAttemptLongitude: null,
    gpsAttemptedAt: null,
    gpsCaptureOutcome: null,
    gpsOutcomeRecordedAt: null,
    observedAt: '2026-07-25T05:30:00.000Z',
    remoteId: null,
    submittedAt: null,
    submitterIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
    submitterRole: 'field_reporter',
    syncAttemptCount: 0,
    syncStatus: 'local_only',
    createdAt: '2026-08-10T01:00:00.000Z',
    updatedAt: '2026-08-10T01:00:00.000Z',
    ...overrides,
  };
}

export function expectFormValues(values: Partial<FormValues> = {}): FormValues {
  const base: FormValues = {
    affectedAreaHectares: null,
    affectedAreaMeasurement: 'not_measured',
    affectedPortionPercent: null,
    affectedPortionMeasurement: 'not_measured',
    barangay: '',
    caneClass: '',
    cropAge: '',
    farmerOrFarmOwnerName: '',
    fieldNotes: '',
    fieldSurveyClientUuid: null,
    mismatchReported: null,
    // Prefilled from the scan answer (symptoms: ['rust']).
    reporterObservationText: SCAN_ANSWER_TEXT,
    reporterSuspectedCondition: '',
    municipality: 'Nasugbu',
    province: 'Batangas',
    sugarcaneVariety: '',
  };
  return { ...base, ...values };
}

// 1 = Place, 2 = What you saw, 3 = Send
// Typed area numbers sit folded under the map action until opened.
export async function openTypedNumbers(): Promise<void> {
  if (screen.queryByTestId('field-report.affected-area-input')) return;
  await act(async () => {
    fireEvent.press(screen.getByLabelText(`Show ${FIELD_SURVEY_COPY.manualTitle}`));
  });
}

export async function goToStep(step: 1 | 2 | 3): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId(`field-report.step-${step}`));
  });
}

// ---- Survey-derived measurements -------------------------------------------------------------------
export const corner = (latitude: number, longitude: number) => ({ latitude, longitude, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z', source: 'map' });
// Independent oracle: 0.001° x 0.001° at 14°N is ~12 003 m² (1.2 ha); the quarter and half polygons below
// cover a quarter and a half of it.
export const SURVEY_PLOT = [corner(14, 120), corner(14, 120.001), corner(14.001, 120.001), corner(14.001, 120)];
export const AFFECTED_QUARTER = { type: 'Polygon', coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]] };
export const AFFECTED_HALF = { type: 'Polygon', coordinates: [[[120, 14], [120.001, 14], [120.001, 14.0005], [120, 14.0005], [120, 14]]] };

export function surveyRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    clientUuid: 'survey-1',
    status: 'draft',
    districtCode: 'D1',
    remoteId: null,
    lastSyncErrorCode: null,
    capturedAt: '2026-10-05T09:00:00.000Z',
    updatedAt: '2026-10-05T09:00:00.000Z',
    waypointsJson: JSON.stringify(SURVEY_PLOT),
    affectedAreaPolygonsJson: '[]',
    affectedAreaWaypointsJson: '[]',
    activeAffectedWaypointsJson: '[]',
    affectedAreaSqm: null,
    affectedAreaMeasurement: null,
    ...overrides,
  };
}

export function expectReadouts(expected: { affected: string | RegExp; plot: string | RegExp; portion: string | RegExp }): void {
  expect(screen.getByTestId('field-report.survey-plot')).toHaveTextContent(expected.plot);
  expect(screen.getByTestId('field-report.survey-affected')).toHaveTextContent(expected.affected);
  expect(screen.getByTestId('field-report.survey-portion')).toHaveTextContent(expected.portion);
}

/** Lets a test blur and re-focus the screen, like leaving for the map or My Boundaries and coming back. */
export function installFocusHarness(): { refocus: () => Promise<void>; restore: () => void } {
  const React = jest.requireActual<typeof import('react')>('react');
  const expoRouter = jest.requireMock('expo-router') as { useFocusEffect: (callback: () => void | (() => void)) => void };
  const screens = new Set<{ blur: () => void; focus: () => void }>();
  const focusSpy = jest.spyOn(expoRouter, 'useFocusEffect').mockImplementation((callback) => {
    React.useEffect(() => {
      let cleanup = callback();
      const entry = {
        blur: () => { if (typeof cleanup === 'function') cleanup(); cleanup = undefined; },
        focus: () => { cleanup = callback(); },
      };
      screens.add(entry);
      return () => { screens.delete(entry); if (typeof cleanup === 'function') cleanup(); };
    }, [callback]);
  });
  return {
    refocus: async () => {
      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });
      await act(async () => undefined);
    },
    restore: () => focusSpy.mockRestore(),
  };
}

export function attachSurvey(row: Record<string, unknown>): void {
  mockCtx.foundSurvey = row;
  mockCtx.savedSurveys = [row];
  mockCtx.draftState = { ...mockCtx.draftState, data: draft({ fieldSurveyClientUuid: String(row.clientUuid) }) };
}

// There is no manual Save Draft button: the draft is kept by leaving through
// the cancel dialog's Keep draft choice, which saves the current form values.
export async function keepDraft(): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId('field-report.cancel'));
  });
  await act(async () => {
    fireEvent.press(screen.getByTestId('field-report.cancel-dialog.cancel'));
  });
}

/** Resets every mock and the screen's mutable test state; each suite runs it before each test. */
export function resetFieldReportState(): void {
  jest.clearAllMocks();
  jest.mocked(router.canGoBack).mockReturnValue(true);
  mockCtx.authorityError = null;
  mockCtx.finalizeBusy = false;
  mockCtx.isOnline = true;
  mockCtx.savedSurveys = [];
  mockCtx.foundSurvey = null;
  mockCtx.placeSuggestion = null;
  mockCtx.possibleRecentMatchState = {
    match: null,
    unavailable: false,
    loading: false,
  };
  mockCtx.lastOperationError = null;
  mockRetryReport.mockReset();
  mockRetryReport.mockResolvedValue(null);
  mockReadFormCheckpoint.mockReturnValue(null);
  mockWriteFormCheckpoint.mockResolvedValue(undefined);
  mockDeleteFormCheckpoint.mockReturnValue(true);
  mockUseLocalSearchParams.mockReturnValue({ scanRecordId: SCAN_ID });
  mockCtx.draftState = {
    data: draft(),
    errorMessage: null,
    loading: false,
    cancelLocationCapture: mockCancelLocationCapture,
    captureLocation: mockCaptureLocation,
    capturingLocation: false,
    discardDraft: mockDiscardDraft,
    getLastOperationError: () => mockCtx.lastOperationError,
    finalize: mockFinalize,
    finalizeWithOutcome: mockFinalizeWithOutcome,
    finalizing: false,
    locationServicesDisabled: false,
    refresh: mockRefresh,
    save: mockSave,
    saveManualLocation: mockSaveManualLocation,
    saved: false,
    saving: false,
    savingManualLocation: false,
    markLocationUnavailable: mockMarkLocationUnavailable,
    clearLocationUnavailable: mockClearLocationUnavailable,
    markingLocationUnavailable: false,
    submissionIssues: [],
  };
}
