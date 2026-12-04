import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { BackHandler, Linking, Platform } from 'react-native';

import FieldReportScreen from '@/app/field-report';
import { FARMER_LINK_COPY, FIELD_SURVEY_COPY } from '@/constants/copy';
import { buildWholePlotAffectedArea, subdividePlot } from '@/features/surveys/domain/plotSubdivision';
import type { SurveyWaypoint } from '@/features/surveys/domain/fieldSurvey';
import { clearReplacedReportSurveys, recordReplacedReportSurvey } from '@/features/surveys/services/reportSurveyHandoff';
import { ToastProvider } from '@/components/ui/Toast';
import type {
  FieldReport,
  FieldReportSubmissionRequirement,
} from '@/features/reports/domain/fieldReportTypes';
import type {
  PossibleRecentMatch,
} from '@/features/reports/domain/possibleMatch';
import type { PossibleRecentMatchState } from '@/features/reports/hooks/usePossibleRecentMatch';
import type { ScanRecordDetails } from '@/features/records/domain/recordTypes';

const SCAN_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const SCAN_ANSWER_TEXT =
  'Raised rust-colored or orange-brown spots or pustules, mainly on the leaf underside';
const REPORT_ID = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';

interface FormValues {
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

jest.mock('expo-crypto', () => ({ randomUUID: () => 'new-map-uuid' }));

let mockSavedSurveys: unknown[] = [];
let mockFoundSurvey: unknown = null;
jest.mock('@/features/surveys/data/fieldSurveyRepository', () => ({
  findOwnedFieldSurvey: () => mockFoundSurvey,
  listOwnedFieldSurveys: () => mockSavedSurveys,
}));

let mockPlaceSuggestion: unknown = null;
jest.mock('@/features/reports/services/suggestPlaceFromCoordinates', () => ({
  suggestPlaceFromCoordinates: async () => mockPlaceSuggestion,
}));

const mockSave = jest.fn(async () => draft());
const mockCaptureLocation = jest.fn(async () => null);
const mockFinalize = jest.fn<Promise<FieldReport | null>, [FormValues]>(
  async () => null,
);
let mockFinalizeBusy = false;
// The screen reads the outcome; the mocked finalize result still decides finalized vs failed.
const mockFinalizeWithOutcome = jest.fn(async (values: FormValues) => {
  if (mockFinalizeBusy) {
    return { status: 'busy' as const };
  }
  const finalized = await mockFinalize(values);
  return finalized
    ? { report: finalized, status: 'finalized' as const }
    : { status: 'failed' as const };
});
const mockSaveManualLocation = jest.fn(async () => null);
const mockMarkLocationUnavailable = jest.fn(async () => null);
const mockClearLocationUnavailable = jest.fn(async () => null);
const mockRefresh = jest.fn(async () => undefined);
let mockAuthorityError: string | null = null;
const mockRetryReport = jest.fn<Promise<unknown>, []>(async () => null);
const mockSyncNow = jest.fn(async () => null);
let mockIsOnline: boolean | null = true;
const mockReferenceDataRefresh = jest.fn(async () => undefined);
let mockPossibleRecentMatchState: PossibleRecentMatchState = {
  match: null,
  unavailable: false,
  loading: false,
};
const mockDiscardDraft = jest.fn(async () => true);
const mockCancelLocationCapture = jest.fn();
let mockLastOperationError: string | null = null;
let mockDraftState: {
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

const mockReadFormCheckpoint = jest.fn();
const mockWriteFormCheckpoint = jest.fn(async () => undefined);
const mockDeleteFormCheckpoint = jest.fn(() => true);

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
// flat `mockDraftState` flags the tests set, with the same transitions the real
// reducer allows; no assertion depends on how it is derived.
jest.mock('@/features/reports/hooks/useFieldReportDraft', () => {
  const { useState } = jest.requireActual('react');
  return {
    useFieldReportDraft: () => {
      const base = mockDraftState;
      const [dialog, setDialog] = useState('closed');
      const [confirmNotice, setConfirmNotice] = useState(null);
      const [running, setRunning] = useState(false);
      const phase = base.finalizing || running
        ? 'finalizing'
        : dialog === 'sending'
          ? 'sending'
          : dialog === 'confirming'
            ? 'confirming'
            : base.loading && !base.data
              ? 'loading'
              : base.errorMessage && !base.data
                ? 'load-failed'
                : base.data?.authoringState === 'finalized'
                  ? 'complete'
                  : base.data
                    ? 'draft'
                    : 'empty';
      return {
        ...base,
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
  usePossibleRecentMatch: () => mockPossibleRecentMatchState,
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
    errorMessage: mockAuthorityError,
    lastSuccessfulAt: mockAuthorityError ? '2026-08-13T12:01:00.000Z' : null,
    refreshing: false,
    refresh: mockRefresh,
  }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({
    isOnline: mockIsOnline,
    isSyncing: false,
    retryReport: mockRetryReport,
    syncNow: mockSyncNow,
  }),
}));
const mockLookup = jest.fn();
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

const mockScan: ScanRecordDetails = {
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

const possibleRecentMatch: PossibleRecentMatch = {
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

const mockUseLocalSearchParams = jest.mocked(useLocalSearchParams);

function draft(overrides: Partial<FieldReport> = {}): FieldReport {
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

function expectFormValues(values: Partial<FormValues> = {}): FormValues {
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
async function openTypedNumbers(): Promise<void> {
  if (screen.queryByTestId('field-report.affected-area-input')) return;
  await act(async () => {
    fireEvent.press(screen.getByLabelText(`Show ${FIELD_SURVEY_COPY.manualTitle}`));
  });
}

async function goToStep(step: 1 | 2 | 3): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId(`field-report.step-${step}`));
  });
}

// ---- Survey-derived measurements -------------------------------------------------------------------
const corner = (latitude: number, longitude: number) => ({ latitude, longitude, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z', source: 'map' });
// Independent oracle: 0.001° x 0.001° at 14°N is ~12 003 m² (1.2 ha); the quarter and half polygons below
// cover a quarter and a half of it.
const SURVEY_PLOT = [corner(14, 120), corner(14, 120.001), corner(14.001, 120.001), corner(14.001, 120)];
const AFFECTED_QUARTER = { type: 'Polygon', coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]] };
const AFFECTED_HALF = { type: 'Polygon', coordinates: [[[120, 14], [120.001, 14], [120.001, 14.0005], [120, 14.0005], [120, 14]]] };

function surveyRow(overrides: Record<string, unknown> = {}): Record<string, unknown> {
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

function expectReadouts(expected: { affected: string | RegExp; plot: string | RegExp; portion: string | RegExp }): void {
  expect(screen.getByTestId('field-report.survey-plot')).toHaveTextContent(expected.plot);
  expect(screen.getByTestId('field-report.survey-affected')).toHaveTextContent(expected.affected);
  expect(screen.getByTestId('field-report.survey-portion')).toHaveTextContent(expected.portion);
}

/** Lets a test blur and re-focus the screen, like leaving for the map or My Boundaries and coming back. */
function installFocusHarness(): { refocus: () => Promise<void>; restore: () => void } {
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

function attachSurvey(row: Record<string, unknown>): void {
  mockFoundSurvey = row;
  mockSavedSurveys = [row];
  mockDraftState = { ...mockDraftState, data: draft({ fieldSurveyClientUuid: String(row.clientUuid) }) };
}

// There is no manual Save Draft button: the draft is kept by leaving through
// the cancel dialog's Keep draft choice, which saves the current form values.
async function keepDraft(): Promise<void> {
  await act(async () => {
    fireEvent.press(screen.getByTestId('field-report.cancel'));
  });
  await act(async () => {
    fireEvent.press(screen.getByTestId('field-report.cancel-dialog.cancel'));
  });
}

describe('FieldReportScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(router.canGoBack).mockReturnValue(true);
    mockAuthorityError = null;
    mockFinalizeBusy = false;
    mockIsOnline = true;
    mockSavedSurveys = [];
    mockFoundSurvey = null;
    mockPlaceSuggestion = null;
    mockPossibleRecentMatchState = {
      match: null,
      unavailable: false,
      loading: false,
    };
    mockLastOperationError = null;
    mockRetryReport.mockReset();
    mockRetryReport.mockResolvedValue(null);
    mockReadFormCheckpoint.mockReturnValue(null);
    mockWriteFormCheckpoint.mockResolvedValue(undefined);
    mockDeleteFormCheckpoint.mockReturnValue(true);
    mockUseLocalSearchParams.mockReturnValue({ scanRecordId: SCAN_ID });
    mockDraftState = {
      data: draft(),
      errorMessage: null,
      loading: false,
      cancelLocationCapture: mockCancelLocationCapture,
      captureLocation: mockCaptureLocation,
      capturingLocation: false,
      discardDraft: mockDiscardDraft,
      getLastOperationError: () => mockLastOperationError,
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
  });

  it('provides an exit from the no-data error state', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: null,
      errorMessage: 'Opening the Field Report draft failed.',
      loading: false,
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByText('Opening the Field Report draft failed.')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.error-return-home')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.error-return-home'));
    });

    expect(router.dismissTo).toHaveBeenCalledWith('/home');
  });

  it('shows the automatic summary prefilled and saves incomplete values as a Draft', async () => {
    await render(<FieldReportScreen />);

    await act(async () => undefined);

    expect(screen.getByText('Field Report Draft')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
      /Drafts are not sent/,
    );
    await goToStep(2);
    expect(screen.getByTestId('field-report.summary')).toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.possible-match-warning')).not.toBeOnTheScreen();
    expect(screen.getByText('Nasugbu, Batangas')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.submitter')).toHaveTextContent(
      'Ana Reyes · Field Inspector',
    );
    // The label is not doubled: one "Possible Condition" label, value is just the name.
    expect(screen.queryByText(/Possible Condition: Possible Condition/)).not.toBeOnTheScreen();
    expect(screen.getByText('Rust')).toBeOnTheScreen();
    // What you saw starts from the scan answer.
    expect(screen.getByTestId('field-report.reporter-observation-input')).toHaveProp(
      'value',
      SCAN_ANSWER_TEXT,
    );

    await goToStep(1);
    expect(screen.getByLabelText('Farmer or farm reference')).toHaveProp(
      'placeholder',
      'Farmer, farm name, or local farm ID',
    );

    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ farmerOrFarmOwnerName: 'Maria Santos' }),
    );

    await goToStep(3);
    expect(screen.getByTestId('field-report.ready-to-submit')).toHaveTextContent(
      /Still needed/,
    );
  });

  it('saves an empty owner name when Owner not known is chosen', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.owner-unknown'));
    });
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'editable',
      false,
    );
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ farmerOrFarmOwnerName: '' }),
    );
  });

  it('keeps the typed farmer name when Owner not known is switched on and off again', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.owner-unknown'));
    });
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.owner-unknown'));
    });
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('editable', true);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
  });

  it('accepts a local farm reference in place of a farmer name', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'North Block Farm 12',
      );
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0.5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        farmerOrFarmOwnerName: 'North Block Farm 12',
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
      }),
    );
  });

  it('reports an observed concern without declaring the Possible Condition wrong', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    expect(screen.getByText('Rust')).toBeOnTheScreen();
    expect(screen.queryByText('healthy: 8% · mosaic: 10% · rust: 82%')).not.toBeOnTheScreen();

    await goToStep(2);
    // The concern choices are independent of the Possible Condition agreement
    // question, so they are available before it is answered.
    expect(screen.getByTestId('field-report.concern-option-none')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.concern-option-rssi')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.concern-option-other')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Report RSSI as a field concern'));
    });

    expect(screen.getByTestId('field-report.rssi-not-model-copy')).toHaveTextContent(
      /RSSI can be reported as a field concern\. It remains separate from the Possible Condition/,
    );
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-observation-input'),
        'Leaves show suspected rust-like symptoms and RSSI concern in the field.',
      );
    });
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '30');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        mismatchReported: null,
        reporterSuspectedCondition: 'RSSI',
        reporterObservationText: 'Leaves show suspected rust-like symptoms and RSSI concern in the field.',
      }),
    );
    expect(mockScan.predictedLabel).toBe('rust');
    expect(mockScan.classScores).toEqual([
      { label: 'healthy', score: 0.08 },
      { label: 'mosaic', score: 0.1 },
      { label: 'rust', score: 0.82 },
    ]);
  });

  it('maps the concern choices to the stored reporter value', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-rssi'));
    });
    // Switching to Other starts from an empty free-text value instead of
    // silently inheriting the RSSI concern.
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-other'));
    });
    expect(screen.getByTestId('field-report.reporter-condition-input')).toHaveProp('value', '');

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-none'));
    });
    expect(screen.queryByTestId('field-report.reporter-condition-input')).not.toBeOnTheScreen();
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ reporterSuspectedCondition: '', mismatchReported: null }),
    );
  });

  it("keeps the reporter's observation and concern when the Possible Condition matches", async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-observation-input'),
        'Long whip-like growth near the stalk.',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-other'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-condition-input'),
        'Local field observation',
      );
    });
    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('The Possible Condition matches what I see'),
      );
    });
    await keepDraft();

    expect(screen.getByTestId('field-report.reporter-observation-input')).toBeOnTheScreen();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({
        mismatchReported: false,
        reporterObservationText: 'Long whip-like growth near the stalk.',
        reporterSuspectedCondition: 'Local field observation',
      }),
    );
  });

  it('finalizes fresh observation, concern, and agreement together without blocking', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.mismatch-toggle'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-other'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-observation-input'),
        'Long whip-like growth near the stalk.',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-condition-input'),
        'Local field observation',
      );
    });
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0.5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        mismatchReported: true,
        reporterObservationText: 'Long whip-like growth near the stalk.',
        reporterSuspectedCondition: 'Local field observation',
      }),
    );
  });

  it('captures GPS without discarding unsaved form values', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
    await goToStep(1);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
  });

  it('reports a failed retry without claiming the saved location was lost', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }),
    };
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'unavailable',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.confirm-location-replacement'));
    });

    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Could not get a new reading. Your saved location is kept · about ±4 m.',
    );
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent(
      /Location could not be confirmed/,
    );
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent('Location added');
  });

  it('lets a confirmed location be replaced by an explicit unavailable reason', async () => {
    mockMarkLocationUnavailable.mockResolvedValueOnce(true as never);
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    expect(
      screen.queryByTestId('field-report.location-unavailable-picker'),
    ).not.toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Continue without an exact location'),
      );
    });

    expect(
      screen.getByTestId('field-report.location-unavailable-picker'),
    ).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(
        screen.getByTestId('field-report.location-reason.services_unavailable'),
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send without an exact location'));
    });
    expect(mockMarkLocationUnavailable).toHaveBeenCalledWith(
      'services_unavailable',
    );
  });

  it('stops locating without reporting a location failure', async () => {
    let resolveCapture!: (value: null) => void;
    mockCaptureLocation.mockReturnValueOnce(
      new Promise<null>((resolve) => {
        resolveCapture = resolve;
      }),
    );

    const view = await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });
    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);

    mockDraftState = { ...mockDraftState, capturingLocation: true };
    await view.rerender(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Stop locating and keep the current draft'),
      );
    });
    expect(mockCancelLocationCapture).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCapture(null);
    });

    expect(screen.queryByTestId('app-toast')).not.toBeOnTheScreen();
    expect(
      screen.queryByText(/Location could not be confirmed/),
    ).not.toBeOnTheScreen();
  });

  it('still reports a location attempt that recorded a failure', async () => {
    mockLastOperationError = 'Saving the GPS result failed.';
    mockCaptureLocation.mockResolvedValueOnce(null);

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Saving the GPS result failed.',
    );
  });

  it('shows retained poor GPS evidence and offers retry', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        gpsAttemptAccuracy: 38,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location could not be confirmed/,
    );
    expect(screen.queryByTestId('field-report.gps-evidence')).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
  });

  it('shows a saved low-accuracy GPS fix as Location added with its accuracy and offers a closer reading', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 38,
        gpsAttemptAccuracy: 38,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      'Location added · about ±38 m',
    );
    expect(screen.queryByText(/Location could not be confirmed/)).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirmed-location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Try for a closer reading')).toBeOnTheScreen();

    await goToStep(3);
    expect(screen.queryByTestId('field-report.ready.final_coordinates')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.ready.location_source')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.ready.gps_accuracy')).not.toBeOnTheScreen();
  });

  it('runs the closer-reading retry for a saved fix in one tap', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 38,
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0668,
        finalLongitude: 120.632,
        gpsAccuracy: 6,
        gpsCaptureOutcome: 'low_accuracy',
        gpsAttemptedAt: '2026-08-10T01:09:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Try for a closer reading'));
    });

    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId('field-report.location-replacement-dialog'),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Location added · about ±6 m',
    );
  });

  it('does not offer a closer reading once the saved fix meets the target accuracy', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 5,
        gpsCaptureOutcome: 'resolved',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      'Location added · about ±5 m',
    );
    expect(screen.getByTestId('field-report.confirmed-location')).toBeOnTheScreen();
    expect(
      screen.queryByLabelText('Try for a closer reading'),
    ).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Change the saved report location')).toBeOnTheScreen();
  });

  it('toasts Location added with accuracy when a capture saves a low-accuracy fix', async () => {
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 8,
        gpsCaptureOutcome: 'low_accuracy',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(screen.getByTestId('app-toast')).toHaveTextContent('Location added · about ±8 m');
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent(/could not be confirmed/);
  });

  it('toasts Location added with accuracy when a capture resolves a GPS fix', async () => {
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(screen.getByTestId('app-toast')).toHaveTextContent('Location added · about ±4 m');
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent(/could not be confirmed/);
  });

  it('prompts to enable location services and opens device settings', async () => {
    const openSettings = jest
      .spyOn(Linking, 'openSettings')
      .mockResolvedValue(undefined);
    mockDraftState = {
      ...mockDraftState,
      locationServicesDisabled: true,
      data: draft({
        gpsCaptureOutcome: 'unavailable',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.location-services-off')).toHaveTextContent(
      /Location services are off/,
    );
    expect(
      screen.getByText(/Enable location services in device settings, then retry location/),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location could not be confirmed\. The draft is unchanged\./,
    );

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open device location settings'));
    });
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('offers device settings when location permission is denied', async () => {
    const openSettings = jest
      .spyOn(Linking, 'openSettings')
      .mockResolvedValue(undefined);
    mockDraftState = {
      ...mockDraftState,
      locationPermissionDenied: true,
      data: draft({
        gpsCaptureOutcome: 'permission_denied',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.location-permission-off')).toHaveTextContent(
      /Location permission is off/,
    );
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open device settings to allow location'));
    });
    expect(openSettings).toHaveBeenCalledTimes(1);
  });

  it('hides the location-services prompt when capture is possible again', async () => {
    mockDraftState = {
      ...mockDraftState,
      locationServicesDisabled: false,
      data: draft({
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.queryByTestId('field-report.location-services-off')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Open device location settings')).not.toBeOnTheScreen();
  });

  it('shows permission denial as retryable while preserving the Draft', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        farmerOrFarmOwnerName: 'Maria Santos',
        gpsCaptureOutcome: 'permission_denied',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /permission was not given/,
    );
    await goToStep(1);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
    await goToStep(1);
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Choose location on map'));
    });
    expect(router.push).toHaveBeenCalledWith({
      pathname: './manual-map',
      params: { reportId: REPORT_ID, scanRecordId: SCAN_ID },
    });
  });

  it('shows manual-map provenance without inventing GPS accuracy', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.071,
        finalLongitude: 120.635,
        locationSource: 'manual_map',
        manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
        gpsCaptureOutcome: 'low_accuracy',
        gpsAttemptAccuracy: 38,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location added from the map/,
    );
    expect(screen.queryByTestId('field-report.manual-location')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.gps-evidence')).not.toBeOnTheScreen();
  });

  it('lets a confirmed GPS location be corrected with explicit confirmation', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location added/,
    );
    // The quiet correction affordance replaces the always-on action set.
    expect(screen.getByTestId('field-report.confirmed-location')).toHaveTextContent(
      /Saved from GPS/,
    );
    expect(screen.getByTestId('field-report.confirmed-location')).toHaveTextContent(
      /±4\.2 m/,
    );
    expect(screen.queryByTestId('field-report.capture-gps')).not.toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry location'));
    });
    expect(
      screen.getByTestId('field-report.location-replacement-dialog'),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId('field-report.location-replacement-dialog'),
    ).toHaveTextContent(/will be replaced/);
    expect(mockCaptureLocation).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.confirm-location-replacement'));
    });
    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
  });

  it('cancelling a location correction keeps the saved GPS location', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        locationSource: 'gps',
      }),
    };

    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.location-replacement-dialog.cancel'));
    });

    expect(mockCaptureLocation).not.toHaveBeenCalled();
    expect(screen.queryByTestId('field-report.location-replacement-dialog')).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirmed-location')).toBeOnTheScreen();
  });

  it('lets a confirmed map location be corrected while offline', async () => {
    mockIsOnline = false;
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.071,
        finalLongitude: 120.635,
        gpsAttemptAccuracy: 38,
        gpsCaptureOutcome: 'low_accuracy',
        locationSource: 'manual_map',
        manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.confirmed-location')).toHaveTextContent(
      /Saved from the map/,
    );
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    // GPS retry and an explicit unavailable reason stay available offline.
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    // The map stays available offline (saved tiles); the helper says it depends on them.
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.manual-map-offline')).toBeOnTheScreen();
    expect(screen.getByLabelText('Continue without an exact location')).toBeOnTheScreen();
  });

  it('keeps retry and map actions while the location is unconfirmed', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        gpsCaptureOutcome: 'error',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location could not be confirmed/,
    );
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();
  });

  it('shows the in-progress capture action while adding the location', async () => {
    mockDraftState = {
      ...mockDraftState,
      capturingLocation: true,
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByLabelText('Adding location')).toBeOnTheScreen();
    expect(screen.getByText('Adding location...')).toBeOnTheScreen();
    // A bounded wait still lets the inspector stop or save without GPS.
    expect(screen.getByLabelText('Stop locating and keep the current draft')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.open-location-unavailable')).toBeEnabled();
  });

  it('selects a barangay from the searchable picker', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.barangay-input-search'),
        'Lumb',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Lumbangan'));
    });

    await keepDraft();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ barangay: 'Lumbangan' }),
    );
  });

  it('keeps a legacy free-text barangay that is not in the reference list', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({ barangay: 'Old Barrio' }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.barangay-input')).toHaveTextContent(
      'Old Barrio',
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Keep “Old Barrio”'));
    });
    await keepDraft();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ barangay: 'Old Barrio' }),
    );
  });

  it('saves a typed barangay that matches nothing as-is', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.barangay-input-search'),
        'San Isidro Norte',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Use “San Isidro Norte” as typed'));
    });
    await keepDraft();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ barangay: 'San Isidro Norte' }),
    );
  });

  it('saves affected numbers with locale-safe decimal parsing', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0,5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
      }),
    );
  });

  it('blocks Draft save with an inline error when a number is invalid', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '-2',
      );
    });
    await keepDraft();

    expect(mockSave).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Enter an area of 0 or more/),
    ).toBeOnTheScreen();
  });

  // D2-A: a typed 0 is an explicit "checked and found none", saved as a measured zero, never dropped.
  it('saves a typed 0 as a measured zero affected area', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0');
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '0');
    });
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        affectedAreaHectares: 0,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 0,
        affectedPortionMeasurement: 'measured',
      }),
    );
  });

  it('cancels the finalize confirmation without saving anything', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });

    // C1: pressing finalize saves nothing yet; the gate lists the facts.
    expect(mockFinalize).not.toHaveBeenCalled();
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(/Maria Santos/);
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(/can no longer be edited/);

    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize-dialog.cancel'));

    expect(mockFinalize).not.toHaveBeenCalled();
    expect(screen.queryByTestId('field-report.confirm-finalize-dialog')).toBeNull();
    // The report is still a Draft with its finalize action available.
    expect(screen.getByLabelText('Finalize Field Report')).toBeOnTheScreen();
  });

  it('shows the saved GPS accuracy in the finalize confirmation', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        farmerOrFarmOwnerName: 'Maria Santos',
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 38,
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });

    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(
      /Location: Location added · about ±38 m\./,
    );
  });

  it('keeps the finalize gate open with the error when finalization fails', async () => {
    mockFinalize.mockResolvedValueOnce(null);
    mockDraftState = {
      ...mockDraftState,
      errorMessage: 'Only a Draft Field Report can be finalized.',
    };
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    await waitFor(() => expect(mockFinalize).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(
      /Only a Draft Field Report can be finalized/,
    );
  });

  it('says the finalize was refused as busy, not failed, and keeps the gate open', async () => {
    mockFinalizeBusy = true;
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '1.25');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '40');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    await waitFor(() => expect(mockFinalizeWithOutcome).toHaveBeenCalledTimes(1));
    const dialog = screen.getByTestId('field-report.confirm-finalize-dialog');
    expect(dialog).toHaveTextContent(/Another save is still running/);
    expect(dialog).not.toHaveTextContent(/Finalize failed/);
    // The gate is idle again so the inspector can retry.
    expect(screen.getByTestId('field-report.confirm-finalize')).toBeEnabled();
  });

  it('shows the finalize dialog busy while finalization is running', async () => {
    let finish!: (value: FieldReport | null) => void;
    mockFinalize.mockImplementationOnce(
      () =>
        new Promise<FieldReport | null>((resolve) => {
          finish = resolve;
        }),
    );
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '1.25');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '40');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(screen.getByTestId('field-report.confirm-finalize').props.accessibilityState).toEqual(
      expect.objectContaining({ busy: true, disabled: true }),
    );
    expect(screen.getByTestId('field-report.confirm-finalize-dialog.cancel')).toBeDisabled();

    await act(async () => {
      finish(null);
    });
    expect(screen.getByTestId('field-report.confirm-finalize')).toBeEnabled();
  });

  it('finalizes using the latest form values including affected numbers', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.barangay-input-search'),
        'Wawa',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Wawa'));
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 1.25,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 40,
        affectedPortionMeasurement: 'measured',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: 'Maria Santos',
      }),
    );
  });

  it('lets an inspector finalize without measuring: blank area is sent as Not measured', async () => {
    mockFinalize.mockResolvedValueOnce(
      draft({ authoringState: 'finalized', syncStatus: 'pending' }),
    );
    await render(<FieldReportScreen />);
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
      }),
    );
  });

  it('sends a typed-then-cleared number as Not measured', async () => {
    mockFinalize.mockResolvedValueOnce(
      draft({ authoringState: 'finalized', syncStatus: 'pending' }),
    );
    await render(<FieldReportScreen />);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
      }),
    );
  });

  it('leads with the map and folds the typed numbers away on a new draft', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);

    expect(screen.getByTestId('field-report.survey-open')).toHaveTextContent(
      FIELD_SURVEY_COPY.linkMeasure,
    );
    expect(screen.queryByTestId('field-report.affected-area-input')).toBeNull();
    expect(screen.getByTestId('field-report.area-manual.summary')).toHaveTextContent(
      FIELD_SURVEY_COPY.manualEmpty,
    );
  });

  it('opens the typed numbers and shows the error when a typed number is invalid at finalize', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), 'abc');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText(`Hide ${FIELD_SURVEY_COPY.manualTitle}`));
    });
    expect(screen.queryByTestId('field-report.affected-area-input')).toBeNull();
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });

    expect(mockFinalize).not.toHaveBeenCalled();
    await goToStep(1);
    expect(screen.getByTestId('field-report.affected-area-input')).toBeOnTheScreen();
    expect(
      screen.getByText('Enter the affected area as a number, for example 0.5.'),
    ).toBeOnTheScreen();
  });

  it('keeps a restored not-measured draft editable and folded', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        affectedAreaMeasurement: 'not_measured',
        affectedAreaMeasurementExplicit: true,
        affectedPortionMeasurement: 'not_measured',
        affectedPortionMeasurementExplicit: true,
      }),
    };

    await render(<FieldReportScreen />);

    await goToStep(1);
    expect(screen.queryByTestId('field-report.affected-area-input')).toBeNull();
    await openTypedNumbers();
    expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp('editable', true);
    expect(screen.getByTestId('field-report.affected-portion-input')).toHaveProp('editable', true);
  });

  it('shows a possible recent match without blocking a new submission', async () => {
    mockPossibleRecentMatchState = {
      match: possibleRecentMatch,
      unavailable: false,
      loading: false,
    };
    mockFinalize.mockResolvedValueOnce(
      draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    );

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(3);
    expect(screen.getByTestId('field-report.possible-match-warning')).toHaveTextContent(
      /Possible recent match.*only a possible match, not a duplicate decision/s,
    );
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0.5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
      }),
    );
    expect(mockSyncNow).toHaveBeenCalledWith('after-save');
  });

  it('keeps survey attach controls off a finalized report', async () => {
    mockSavedSurveys = [
      {
        clientUuid: 'survey-2',
        districtCode: 'D1',
        waypointsJson: JSON.stringify([
          { latitude: 14, longitude: 121, accuracyMeters: null, capturedAt: '2026-01-01T00:00:00.000Z', source: 'map' },
          { latitude: 14, longitude: 121.0021, accuracyMeters: null, capturedAt: '2026-01-01T00:00:01.000Z', source: 'map' },
          { latitude: 14.001, longitude: 121.0021, accuracyMeters: null, capturedAt: '2026-01-01T00:00:02.000Z', source: 'map' },
          { latitude: 14.001, longitude: 121, accuracyMeters: null, capturedAt: '2026-01-01T00:00:03.000Z', source: 'map' },
        ]),
        status: 'synced',
      },
    ];
    mockDraftState = {
      ...mockDraftState,
      data: draft({ fieldSurveyClientUuid: 'survey-1' }),
    };

    const view = await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);

    // Baseline on the Place step: on a Draft the controls are live, so the
    // absence below cannot be a card that never rendered.
    expect(screen.getByTestId('field-report.survey-card')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.survey-open')).toBeEnabled();
    expect(screen.getByTestId('field-report.survey-remove')).toBeEnabled();

    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
        fieldSurveyClientUuid: 'survey-1',
      }),
    };
    await view.rerender(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.queryByTestId('field-report.survey-card')).toBeNull();
    expect(screen.queryByTestId('field-report.survey-attach.survey-2')).toBeNull();
    expect(screen.queryByTestId('field-report.survey-remove')).toBeNull();
  });

  it('fills plot, affected area and percent separately from the map when the inspector comes back', async () => {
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
    try {
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-open'));
      });

      // The inspector draws a ~1.2 ha plot with a quarter of it affected, then returns. The report was
      // linked to the new map before leaving, so its draft now holds that link.
      mockFoundSurvey = surveyRow({ clientUuid: 'new-map-uuid', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) });
      mockDraftState = { ...mockDraftState, data: draft({ fieldSurveyClientUuid: 'new-map-uuid' }) };
      await view.rerender(<FieldReportScreen />);
      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });
      await act(async () => undefined);

      // Plot, affected ground and share stay separate: the plot is never written into the affected area.
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: expect.closeTo(0.3, 1),
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 25,
        plotAreaHectares: expect.closeTo(1.2, 1),
        plotAreaMeasurement: 'measured',
      }));
    } finally {
      focusSpy.mockRestore();
    }
  });

  it('unlinks a new map the inspector left without drawing a point', async () => {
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
    try {
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-open'));
      });
      // The saved link is what the report now holds while the map is open.
      mockDraftState = { ...mockDraftState, data: draft({ fieldSurveyClientUuid: 'new-map-uuid' }) };
      await view.rerender(<FieldReportScreen />);
      mockSave.mockClear();

      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });

      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: null });
    } finally {
      focusSpy.mockRestore();
    }
  });

  it('re-links and fills plot and affected area when a locked whole-plot map transitions to a new affected-area draft', async () => {
    clearReplacedReportSurveys();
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
    try {
      mockDraftState = {
        ...mockDraftState,
        data: draft({ fieldSurveyClientUuid: 'sent-plot-uuid' }),
      };
      const corner = (latitude: number, longitude: number) => ({ latitude, longitude, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z', source: 'map' });
      const sentPlot = {
        clientUuid: 'sent-plot-uuid',
        status: 'synced',
        districtCode: 'D1',
        remoteId: 'remote-42',
        lastSyncErrorCode: null,
        capturedAt: '2026-10-05T09:00:00.000Z',
        waypointsJson: JSON.stringify([corner(14, 120), corner(14, 120.001), corner(14.001, 120.001), corner(14.001, 120)]),
        affectedAreaPolygonsJson: '[]',
        affectedAreaWaypointsJson: '[]',
        activeAffectedWaypointsJson: '[]',
      };
      mockSavedSurveys = [sentPlot];
      mockFoundSurvey = sentPlot;

      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-open'));
      });
      mockSave.mockClear();

      // Field Survey transitioned the locked plot into a new draft with a closed affected area.
      recordReplacedReportSurvey('sent-plot-uuid', 'replacement-draft-uuid');
      mockFoundSurvey = {
        clientUuid: 'replacement-draft-uuid',
        status: 'draft',
        districtCode: 'D1',
        remoteId: null,
        outlineFromRemoteId: 'remote-42',
        lastSyncErrorCode: null,
        capturedAt: '2026-10-05T09:10:00.000Z',
        waypointsJson: JSON.stringify([corner(14, 120), corner(14, 120.001), corner(14.001, 120.001), corner(14.001, 120)]),
        affectedAreaPolygonsJson: JSON.stringify([{ type: 'Polygon', coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]] }]),
        affectedAreaWaypointsJson: '[]',
        activeAffectedWaypointsJson: '[]',
      };

      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });

      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: 'replacement-draft-uuid' });
      // The report now links the replacement draft.
      mockDraftState = { ...mockDraftState, data: draft({ fieldSurveyClientUuid: 'replacement-draft-uuid' }) };
      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });
      await act(async () => undefined);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
    } finally {
      clearReplacedReportSurveys();
      focusSpy.mockRestore();
    }
  });

  it('offers measuring on the map inside the Place step and links the new map first', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.survey-open'));
    });

    // The new map's identity is saved on the report before the map opens.
    expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: 'new-map-uuid' });
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/field-survey',
      params: { surveyId: 'new-map-uuid', forReport: '1', reportId: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e' },
    });
  });

  it('starts foreground synchronization after successful local finalization', async () => {
    const finalized = draft({
      authoringState: 'finalized',
      syncStatus: 'pending',
      submittedAt: '2026-08-10T03:00:00.000Z',
    });
    mockFinalize.mockResolvedValueOnce(finalized);

    await render(<FieldReportScreen />);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '30');
    });
    await goToStep(3);
    await fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockSyncNow).toHaveBeenCalledWith('after-save');
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('finalizes locally while offline without starting synchronization', async () => {
    mockIsOnline = false;
    mockFinalize.mockResolvedValueOnce(
      draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    );

    await render(<FieldReportScreen />);

    await goToStep(3);
    expect(screen.queryByTestId('field-report.offline-finalize-block')).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Finalize Field Report')).not.toBeDisabled();
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0.5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
      }),
    );
    expect(mockSyncNow).not.toHaveBeenCalled();
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('shows a visible Save draft button that keeps the draft; one status line says entries are kept on the phone', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByTestId('field-report.save-draft')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.save-draft'));
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText(/Drafts are not sent/)).toHaveLength(1);
    expect(screen.queryByTestId('field-report.authoring-status')).not.toBeOnTheScreen();
  });

  it('shows actionable submission issues while retaining Draft status', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({ farmerOrFarmOwnerName: 'Maria Santos' }),
      saved: true,
      submissionIssues: ['barangay', 'final_coordinates', 'location_source'],
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(3);
    expect(screen.getByTestId('field-report.submission-issues')).toHaveTextContent(
      /Barangay.*Report location.*Location added.*latest entries were saved/s,
    );
  });

  it('shows the same report as finalized and pending without editable actions', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        barangay: 'Lumbangan',
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        locationSource: 'gps',
        submittedAt: '2026-08-10T03:00:00.000Z',
        syncStatus: 'pending',
      }),
    };

    const view = await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByText('Finalized · Waiting to send')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'This report is finalized and saved on this device. Status: Waiting to send.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.finalize')).not.toBeOnTheScreen();
    expect(screen.getByText('Location added · about ±4 m')).toBeOnTheScreen();
    expect(screen.getByText('0.5 ha')).toBeOnTheScreen();
    expect(screen.getByText('30%')).toBeOnTheScreen();

    mockDraftState = {
      ...mockDraftState,
      data: { ...mockDraftState.data!, syncStatus: 'synced' },
    };
    await view.rerender(<FieldReportScreen />);
    expect(
      screen.getByText(
        'This report is finalized and saved on this device. Status: Sent to office.',
      ),
    ).toBeOnTheScreen();
  });

  it('keeps delivery and authority review separate and renders cached feedback', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        remoteId: 'remote-report-1',
        submittedAt: '2026-08-10T03:00:00.000Z',
        authorityReview: {
          rawStatus: 'verified_by_staff',
          statusKind: 'verified_by_staff',
          statusLabel: 'Verified by staff',
          referenceCode: 'CG-100',
          feedback: {
            authorLabel: 'Authority staff',
            message: 'Please inspect the affected area.',
            updatedAt: '2026-08-13T12:00:00.000Z',
          },
          reviewedAt: '2026-08-13T12:00:00.000Z',
          statusUpdatedAt: '2026-08-13T12:00:00.000Z',
          fetchedAt: '2026-08-13T12:01:00.000Z',
        },
      }),
    };

    const view = await render(<FieldReportScreen />);

    expect(screen.getByTestId('field-report.submission-section')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.authority-review-section')).toBeOnTheScreen();
    expect(screen.getByText('Verified by staff')).toBeOnTheScreen();
    expect(screen.getByText('Please inspect the affected area.')).toBeOnTheScreen();
    expect(screen.getByText(/Authority staff · Updated/)).toBeOnTheScreen();
    expect(screen.getAllByText('CG-100').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText('Refresh authority review status')).toBeOnTheScreen();

    mockDraftState = {
      ...mockDraftState,
      data: { ...mockDraftState.data!, syncStatus: 'pending', authorityReview: null },
    };
    await view.rerender(<FieldReportScreen />);
    expect(screen.queryByTestId('field-report.authority-review-section')).not.toBeOnTheScreen();
    expect(screen.getByText('Finalized · Waiting to send')).toBeOnTheScreen();
  });

  it('keeps cached authority feedback visible when refresh fails', async () => {
    mockAuthorityError = 'Couldn’t refresh—showing the last update.';
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        remoteId: 'remote-report-1',
        submittedAt: '2026-08-10T03:00:00.000Z',
        authorityReview: {
          rawStatus: 'for_field_validation',
          statusKind: 'for_field_validation',
          statusLabel: 'Field validation needed',
          referenceCode: null,
          feedback: {
            authorLabel: 'Authority staff',
            message: 'Cached feedback remains available offline.',
            updatedAt: '2026-08-13T12:00:00.000Z',
          },
          reviewedAt: '2026-08-13T12:00:00.000Z',
          statusUpdatedAt: '2026-08-13T12:00:00.000Z',
          fetchedAt: '2026-08-13T12:01:00.000Z',
        },
      }),
    };

    await render(<FieldReportScreen />);

    expect(screen.getByText('Cached feedback remains available offline.')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.authority-refresh-error')).toHaveTextContent(
      'Couldn’t refresh—showing the last update.',
    );
  });

  it('shows a neutral unavailable state without inventing authority status', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        remoteId: 'remote-report-1',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);

    expect(screen.getByTestId('field-report.authority-status-unavailable')).toHaveTextContent(
      'Office review status is unavailable for this sent report.',
    );
    expect(screen.queryByText('Under review')).not.toBeOnTheScreen();
  });

  it('manually retries using Field Report identity', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'failed',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await fireEvent.press(screen.getByLabelText('Send Field Report'));

    expect(mockRetryReport).toHaveBeenCalledWith(REPORT_ID);
    expect(mockRefresh).toHaveBeenCalled();
  });

  it('recovers the retry action and surfaces a local retry failure', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'failed',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    };
    mockRetryReport.mockRejectedValueOnce(new Error('storage unavailable'));

    await render(<FieldReportScreen />);
    await fireEvent.press(screen.getByLabelText('Send Field Report'));

    expect(screen.getByTestId('field-report.retry-error')).toHaveTextContent(
      'The saved record could not be updated. Please try again.',
    );
    expect(screen.getByLabelText('Send Field Report')).toBeEnabled();
  });

  it('reopens persisted partial values under the same report identity', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        updatedAt: '2026-08-10T01:05:00.000Z',
      }),
      saved: true,
    };

    await render(<FieldReportScreen />);

    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
    await openTypedNumbers();
    expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp(
      'value',
      '0.5',
    );
    expect(screen.getByTestId('field-report.affected-portion-input')).toHaveProp(
      'value',
      '30',
    );
    // One status line tells the inspector entries are kept on the phone.
    expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
      /on this device/,
    );
  });

  it('opens the optional details as a sheet route and keeps the Draft save path', async () => {
    await render(<FieldReportScreen />);

    await goToStep(3);
    // Extras are folded on the Send step until opened.
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Show More you can add'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Show More field details'));
    });

    // F6: the optional details open as a native sheet route carrying the
    // current values; the review step keeps no inline fields.
    expect(router.push).toHaveBeenCalledWith({
      params: {
        caneClass: '',
        cropAge: '',
        notes: '',
        scanRecordId: SCAN_ID,
        variety: '',
      },
      pathname: '/field-report-details',
    });
    expect(screen.queryByTestId('field-report.variety-input')).toBeNull();
  });

  it('applies optional details returned from the sheet into the Draft save', async () => {
    mockUseLocalSearchParams.mockReturnValue({
      caneClass: 'Plant cane',
      cropAge: '~3 months',
      detailsSaved: '1',
      notes: 'Near the river',
      scanRecordId: SCAN_ID,
      variety: 'Phil 2000',
    });
    await render(<FieldReportScreen />);

    await goToStep(3);
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({
        caneClass: 'Plant cane',
        cropAge: '~3 months',
        fieldNotes: 'Near the river',
        sugarcaneVariety: 'Phil 2000',
      }),
    );
  });
  it('lists every real blocker in one Ready to submit checklist', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        affectedAreaMeasurementExplicit: true,
        affectedPortionMeasurementExplicit: true,
        barangay: null,
        farmerOrFarmOwnerName: null,
        finalLatitude: null,
        finalLongitude: null,
        gpsAccuracy: null,
        locationSource: null,
        locationUnavailableReason: null,
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(3);
    const checklist = screen.getByTestId('field-report.ready-to-submit');
    expect(checklist).toHaveTextContent(/Still needed/);
    expect(checklist).not.toHaveTextContent(/Ready to send/);
    expect(checklist).not.toHaveTextContent(/requirements still block finalizing/);
    expect(screen.getByTestId('field-report.ready.farmer_or_farm_owner_name')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.ready.barangay')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.ready.final_coordinates')).toBeOnTheScreen();
    // D-01 removes the measurement blockers once they are explicitly declared.
    expect(screen.queryByTestId('field-report.ready.affected_area_hectares')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.ready.affected_portion_percent')).not.toBeOnTheScreen();
  });

  it('records an unavailable location with a reason instead of forcing coordinates', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Continue without an exact location'));
    });

    expect(screen.getByTestId('field-report.mark-location-unavailable')).toBeDisabled();

    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Offline, so the online map could not be used'),
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send without an exact location'));
    });

    expect(mockMarkLocationUnavailable).toHaveBeenCalledWith('offline_no_map');
  });

  it('preselects the no-location reason the app already knows, and it stays editable', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({ gpsCaptureOutcome: 'permission_denied' }),
      locationPermissionDenied: true,
    };
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Continue without an exact location'));
    });

    expect(
      screen.getByLabelText('Location permission was denied'),
    ).toHaveProp('accessibilityState', { selected: true });
    expect(screen.getByTestId('field-report.mark-location-unavailable')).toBeEnabled();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Another reason'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send without an exact location'));
    });
    expect(mockMarkLocationUnavailable).toHaveBeenCalledWith('other');
  });

  it('suggests an address from GPS and only applies it when the inspector accepts', async () => {
    mockPlaceSuggestion = {
      barangay: 'Wawa',
      municipality: 'Nasugbu',
      province: 'Batangas',
    };
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 5,
        locationSource: 'gps',
      }),
    };
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByTestId('field-report.address-suggestion')).toHaveTextContent(
      /Your location looks like Wawa, Nasugbu\./,
    );
    // Nothing is filled in until Use this address is tapped.
    expect(screen.getByTestId('field-report.barangay-input')).toHaveTextContent(
      'Select barangay',
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.address-suggestion-use'));
    });
    expect(screen.queryByTestId('field-report.address-suggestion')).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.barangay-input')).toHaveTextContent('Wawa');
  });

  it('shows no address suggestion when the lookup finds nothing in the saved list', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 5,
        locationSource: 'gps',
      }),
    };
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.queryByTestId('field-report.address-suggestion')).not.toBeOnTheScreen();
  });

  it('can recover from unavailable provenance into location capture', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        locationSource: 'unavailable',
        locationUnavailableReason: 'offline_no_map',
      }),
    };

    await render(<FieldReportScreen />);
    await goToStep(1);
    await fireEvent.press(screen.getByLabelText('Add a location instead'));

    expect(mockClearLocationUnavailable).toHaveBeenCalledTimes(1);
  });

  it('shows the recorded unavailable location with its reason', async () => {
    mockDraftState = {
      ...mockDraftState,
      data: draft({
        finalLatitude: null,
        finalLongitude: null,
        gpsAccuracy: null,
        locationSource: 'unavailable',
        locationUnavailableReason: 'low_accuracy',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.location-unavailable')).toHaveTextContent(
      /The location could not be confirmed/,
    );
    expect(screen.getByLabelText('Add a location instead')).toBeOnTheScreen();
  });

  describe('three-step wizard: Place, What you saw, Send', () => {
    it('supports sequential navigation between steps with Next and Previous buttons', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 1 of 3: Place',
      );
      expect(screen.queryByTestId('field-report.wizard-prev')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('field-report.step-4')).not.toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.wizard-next'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 2 of 3: What you saw',
      );
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.wizard-next'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 3 of 3: Send',
      );
      expect(screen.queryByTestId('field-report.wizard-next')).not.toBeOnTheScreen();
      expect(screen.getByTestId('field-report.finalize')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.wizard-prev'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 2 of 3: What you saw',
      );
    });

    it('puts location, address (province, town, barangay), farmer and area on the Place step', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.capture-gps')).toBeOnTheScreen();
      expect(screen.getByTestId('field-report.province-input')).toBeOnTheScreen();
      expect(screen.getByTestId('field-report.farmer-name-input')).toBeOnTheScreen();
      await openTypedNumbers();
      expect(screen.getByTestId('field-report.affected-area-input')).toBeOnTheScreen();
      // Province comes before town, town before barangay.
      const order = ['province-input', 'municipality-input', 'barangay-input'].map((id) =>
        JSON.stringify(screen.toJSON()).indexOf(`field-report.${id}`),
      );
      expect(order[0]).toBeGreaterThan(-1);
      expect(order[0]).toBeLessThan(order[1]);
      expect(order[1]).toBeLessThan(order[2]);
    });

    it('indicates incomplete steps on the step pills', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.step-1')).toHaveProp(
        'accessibilityLabel',
        'Step 1: Place (incomplete)',
      );
      expect(screen.getByTestId('field-report.step-2')).toHaveProp(
        'accessibilityLabel',
        'Step 2: What you saw',
      );
      expect(screen.getByTestId('field-report.step-3')).toHaveProp(
        'accessibilityLabel',
        'Step 3: Send (incomplete)',
      );
    });

    it('jumps directly to the owning step when tapping a missing item on Send', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.ready.farmer_or_farm_owner_name'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 1 of 3: Place',
      );
      expect(screen.getByTestId('field-report.farmer-name-input')).toBeOnTheScreen();
    });

    it('holds all 21 submission requirements inside disclosure on Send', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Show All requirements (21)'));
      });

      const disclosure = within(screen.getByTestId('field-report.all-requirements-disclosure'));
      expect(disclosure.getByText('Original scan image')).toBeOnTheScreen();
      expect(disclosure.getByText('Farmer or farm reference')).toBeOnTheScreen();
      expect(disclosure.getByText('Report location')).toBeOnTheScreen();
      expect(disclosure.getByText('Observation time')).toBeOnTheScreen();
      expect(disclosure.getByText('Affected area (hectares)')).toBeOnTheScreen();
      expect(disclosure.getByText('Confirmed location')).toBeOnTheScreen();
    });

    it('lists only missing items on Send, with no count that contradicts the headline', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      const checklist = screen.getByTestId('field-report.ready-to-submit');
      expect(checklist).toHaveTextContent(/Still needed/);
      expect(checklist).not.toHaveTextContent(/Ready to/);
      expect(checklist).not.toHaveTextContent(/of 21/);
    });

    it('keeps field details folded on Send', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      expect(screen.getByTestId('field-report.extras-disclosure')).toBeOnTheScreen();
      expect(screen.queryByTestId('field-report.more-details')).not.toBeOnTheScreen();
    });

    it('surfaces an attached boundary that is gone from this phone as a blocking requirement', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({ fieldSurveyClientUuid: 'survey-no-longer-saved' }),
      };

      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(3);

      const blocked = screen.getByTestId('field-report.ready.attached_boundary');
      expect(blocked).toHaveTextContent(/Plot boundary ready to send/);

      // Its fix lives with the area fields on the Place step.
      await act(async () => {
        fireEvent.press(blocked);
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 1 of 3: Place',
      );
      expect(screen.getByTestId('field-report.survey-attached')).toHaveTextContent(
        /no longer saved on this phone/,
      );
    });

    it('never shows report UUIDs in the normal workflow (E11)', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByText(REPORT_ID)).not.toBeOnTheScreen();

      await goToStep(3);
      expect(screen.queryByText(REPORT_ID)).not.toBeOnTheScreen();
      expect(screen.queryByText('Report identifiers')).not.toBeOnTheScreen();
    });
  });

  describe('measurements taken from the attached map (no stale values)', () => {
    let harness: ReturnType<typeof installFocusHarness>;
    beforeEach(() => { harness = installFocusHarness(); });
    afterEach(() => harness.restore());

    // (1) Resizing the affected polygons while away updates hectares and percent on return.
    it('updates the affected hectares and percent when the map was resized', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      mockFoundSurvey = surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_HALF]), updatedAt: '2026-10-05T10:00:00.000Z' });
      await harness.refocus();
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.6 ha$/, portion: '50%' });

      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: expect.closeTo(0.6, 1),
        affectedPortionPercent: 50,
      }));
    });

    // (2) Deleting every affected polygon resets both figures to not measured, never to 0 or the old values.
    it('resets hectares and percent to not measured when every affected area was deleted', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      mockFoundSurvey = surveyRow({ updatedAt: '2026-10-05T10:00:00.000Z' });
      await harness.refocus();
      expectReadouts({ plot: /^1\.2 ha$/, affected: FIELD_SURVEY_COPY.notMeasured, portion: FIELD_SURVEY_COPY.notMeasured });

      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        plotAreaHectares: expect.closeTo(1.2, 1),
      }));
    });

    // (3) An unclosed or invalid shape clears the derived values and blocks finalize.
    it('clears the derived values and blocks finalize when the map was edited into an unfinished shape', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      mockFoundSurvey = surveyRow({
        affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]),
        activeAffectedWaypointsJson: JSON.stringify([corner(14.0002, 120.0002)]),
        updatedAt: '2026-10-05T10:00:00.000Z',
      });
      await harness.refocus();
      expect(screen.queryByTestId('field-report.survey-readouts')).toBeNull();
      expect(screen.getByTestId('field-report.survey-attached')).toHaveTextContent(FIELD_SURVEY_COPY.linkAreaOpen);

      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        plotAreaHectares: null,
        plotAreaMeasurement: 'not_measured',
      }));
      await goToStep(3);
      expect(screen.getByTestId('field-report.ready.attached_boundary')).toBeOnTheScreen();
    });

    // (4) Attaching a saved survey fills plot, affected ground and percent.
    it('fills plot, affected area and percent when a saved map is attached', async () => {
      mockSavedSurveys = [surveyRow({ status: 'synced', remoteId: 'remote-1', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) })];
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByLabelText(`Show ${FIELD_SURVEY_COPY.linkSavedTitle}`));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-attach.survey-1'));
      });
      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: 'survey-1' });

      attachSurvey(surveyRow({ status: 'synced', remoteId: 'remote-1', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await view.rerender(<FieldReportScreen />);
      await harness.refocus();
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: expect.closeTo(0.3, 1),
        affectedPortionPercent: 25,
        plotAreaHectares: expect.closeTo(1.2, 1),
        fieldSurveyClientUuid: 'survey-1',
      }));
    });

    // (5) Detaching removes exactly the figures the map supplied.
    it('clears the figures that came from the map when it is detached', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-remove'));
      });
      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: null });
      mockFoundSurvey = null;
      mockDraftState = { ...mockDraftState, data: draft({ fieldSurveyClientUuid: null }) };
      await view.rerender(<FieldReportScreen />);
      await harness.refocus();

      expect(screen.queryByTestId('field-report.survey-readouts')).toBeNull();
      await openTypedNumbers();
      expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp('value', '');
      expect(screen.getByTestId('field-report.affected-portion-input')).toHaveProp('value', '');
      mockSave.mockClear();
      await keepDraft();
      const saved = (mockSave.mock.calls.at(-1) as unknown[])[0] as FormValues;
      expect(saved).toMatchObject({ affectedAreaHectares: null, affectedAreaMeasurement: 'not_measured', affectedPortionPercent: null });
      expect(saved).not.toHaveProperty('plotAreaHectares');
    });

    // Intent: numbers typed by hand with no map keep working exactly as before.
    it('keeps numbers typed without a map', async () => {
      await render(<FieldReportScreen />);
      await goToStep(1);
      await openTypedNumbers();
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.8');
        fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '40');
      });
      await keepDraft();
      const saved = (mockSave.mock.calls.at(-1) as unknown[])[0] as FormValues;
      expect(saved).toMatchObject({ affectedAreaHectares: 0.8, affectedPortionPercent: 40, affectedAreaMeasurement: 'measured' });
      expect(saved).not.toHaveProperty('plotAreaHectares');
    });

    // (6) A map edited elsewhere (My Boundaries) re-syncs the report when this screen is focused again.
    it('re-syncs from a map edited elsewhere when the report screen is focused again', async () => {
      attachSurvey(surveyRow({ status: 'draft', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      // Edited from My Boundaries: a different plot shape and no affected area, so every figure moves.
      mockFoundSurvey = surveyRow({
        waypointsJson: JSON.stringify([corner(14, 120), corner(14, 120.002), corner(14.001, 120.002), corner(14.001, 120)]),
        updatedAt: '2026-10-06T08:00:00.000Z',
      });
      await harness.refocus();
      expectReadouts({ plot: /^2\.39 ha$/, affected: FIELD_SURVEY_COPY.notMeasured, portion: FIELD_SURVEY_COPY.notMeasured });
    });

    // (7) A stale checkpoint cannot restore numbers from an earlier map revision.
    it('does not restore checkpoint numbers taken from an older map revision', async () => {
      attachSurvey(surveyRow({ updatedAt: '2026-10-05T10:00:00.000Z', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      mockReadFormCheckpoint.mockReturnValue({
        checkpoint: {
          affectedAreaChoice: 'measured',
          affectedAreaText: '9.5',
          affectedPortionChoice: 'measured',
          affectedPortionText: '88',
          barangay: 'Wawa',
          caneClass: '',
          cropAge: '',
          farmerName: 'Restored Farmer',
          mismatchReported: null,
          municipality: 'Nasugbu',
          notes: '',
          province: 'Batangas',
          reporterObservationText: '',
          reporterSuspectedCondition: '',
          savedAt: '2026-10-05T09:30:00.000Z',
          step: 1,
          surveyRevision: 'survey-1@2026-10-05T09:00:00.000Z',
          variety: '',
        },
        updatedAt: '2026-10-05T09:30:00.000Z',
      });
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      // Other fields still restore; the old numbers do not.
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('value', 'Restored Farmer');
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
      await keepDraft();
      const saved = (mockSave.mock.calls.at(-1) as unknown[])[0] as FormValues;
      expect(saved.affectedAreaHectares).not.toBe(9.5);
      expect(saved.affectedPortionPercent).toBe(25);
    });

    it('writes the map revision into the checkpoint so a later change is noticed', async () => {
      jest.useFakeTimers();
      try {
        attachSurvey(surveyRow({ updatedAt: '2026-10-05T10:00:00.000Z', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
        await render(<FieldReportScreen />);
        await act(async () => undefined);
        await act(async () => {
          fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
        });
        await act(async () => { jest.advanceTimersByTime(800); });
        expect(mockWriteFormCheckpoint).toHaveBeenCalled();
        const written = mockWriteFormCheckpoint.mock.calls.at(-1) as unknown[];
        expect(written[written.length - 1]).toMatchObject({ surveyRevision: 'survey-1@2026-10-05T10:00:00.000Z' });
      } finally {
        jest.useRealTimers();
      }
    });

    // AC-2: a plot-only map shows Not measured and saves no affected area.
    it('shows Not measured and saves no affected area for a plot-only map', async () => {
      attachSurvey(surveyRow());
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: FIELD_SURVEY_COPY.notMeasured, portion: FIELD_SURVEY_COPY.notMeasured });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        plotAreaHectares: expect.closeTo(1.2, 1),
      }));
    });

    // AC-4(b): an explicitly confirmed zero on the map reads and saves as 0 ha and 0%.
    it('saves a confirmed no-affected-area map as measured 0 ha and 0%', async () => {
      attachSurvey(surveyRow({ affectedAreaMeasurement: 'measured', affectedAreaSqm: 0 }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: '0 ha', portion: '0%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: 0,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 0,
        affectedPortionMeasurement: 'measured',
      }));
    });

    it('fills exact hectares and percentage from subdivided plot pieces', async () => {
      const plotWaypoints = SURVEY_PLOT as SurveyWaypoint[];
      const split = subdividePlot(plotWaypoints, [[
        { latitude: 13.9999, longitude: 120.0005 },
        { latitude: 14.0011, longitude: 120.0005 },
      ]]);
      expect(split.ok).toBe(true);
      if (!split.ok) return;

      attachSurvey(surveyRow({
        affectedAreaPolygonsJson: JSON.stringify([split.pieces[0].polygon]),
        affectedAreaWaypointsJson: JSON.stringify([split.pieces[0].waypoints]),
        affectedAreaSqm: split.pieces[0].areaSqm,
        affectedAreaMeasurement: 'measured',
      }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.6 ha$/, portion: '50%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        plotAreaHectares: expect.closeTo(1.2, 1),
        affectedAreaHectares: expect.closeTo(0.6, 1),
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 50,
        affectedPortionMeasurement: 'measured',
      }));
    });

    it('fills exact hectares and 100% from a whole-plot affected survey', async () => {
      const plotWaypoints = SURVEY_PLOT as SurveyWaypoint[];
      const whole = buildWholePlotAffectedArea(plotWaypoints);
      expect(whole.ok).toBe(true);
      if (!whole.ok) return;
      attachSurvey(surveyRow({
        affectedAreaPolygonsJson: JSON.stringify([whole.piece.polygon]),
        affectedAreaWaypointsJson: JSON.stringify([whole.piece.waypoints]),
        affectedAreaSqm: whole.piece.areaSqm,
        affectedAreaMeasurement: 'measured',
      }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^1\.2 ha$/, portion: '100%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        plotAreaHectares: expect.closeTo(1.2, 1),
        affectedAreaHectares: expect.closeTo(1.2, 1),
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 100,
        affectedPortionMeasurement: 'measured',
      }));
    });
  });

  describe('back navigation', () => {
    it('returns to the previous screen when the report was pushed onto navigation history', async () => {
      jest.mocked(router.canGoBack).mockReturnValue(true);
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Go back'));
      });

      expect(router.canGoBack).toHaveBeenCalled();
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
    });

    it('returns home without dispatching an unhandled back action when history is empty', async () => {
      jest.mocked(router.canGoBack).mockReturnValue(false);
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Go back'));
      });

      expect(router.canGoBack).toHaveBeenCalled();
      expect(router.back).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });
  });

  describe('cancel and return home', () => {
    it('opens cancel dialog from header close button', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.header-close'));
      });

      expect(screen.getByTestId('field-report.cancel-dialog')).toBeOnTheScreen();
      expect(screen.getByText('Cancel field report?')).toBeOnTheScreen();
      expect(screen.getByText('Keep draft')).toBeOnTheScreen();
      expect(screen.getByText('Discard draft')).toBeOnTheScreen();
    });

    it('opens cancel dialog from on-screen Cancel Report button', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });

      expect(screen.getByTestId('field-report.cancel-dialog')).toBeOnTheScreen();
    });

    it('saves draft and routes home when Keep draft is chosen', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.cancel'));
      });

      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(mockDiscardDraft).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });

    it('discards draft and routes home when Discard draft is chosen', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.confirm'));
      });

      expect(mockDiscardDraft).toHaveBeenCalledTimes(1);
      expect(mockDiscardDraft).toHaveBeenCalledWith({ alsoDeleteScan: false });
      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });

    it('also deletes the saved scan and photo only when the opt-in is ticked', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.delete-scan'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.confirm'));
      });

      expect(mockDiscardDraft).toHaveBeenCalledWith({ alsoDeleteScan: true });
    });

    it('displays visible confirmation toast when draft is saved with barangay only', async () => {
      mockDraftState.data = draft({
        authoringState: 'draft',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: null,
      });
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => undefined);

      await keepDraft();

      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
      expect(screen.getByTestId('app-toast')).toHaveTextContent('Draft saved');
    });

    it('hides the header close button when the report is finalized', async () => {
      mockDraftState.data = draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
      });
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.header-close')).toBeNull();
    });
  });

  describe('finalized exit navigation', () => {
    const finalizedReport = () =>
      draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        submittedAt: '2026-08-10T03:00:00.000Z',
      });

    it('offers a Return Home action on the finalized view', async () => {
      mockDraftState.data = finalizedReport();
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.return-home')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.return-home'));
      });

      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });

    it('routes home from the header back action on a finalized report', async () => {
      mockDraftState.data = finalizedReport();
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Go back'));
      });

      expect(router.dismissTo).toHaveBeenCalledWith('/home');
      expect(router.back).not.toHaveBeenCalled();
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
    });

    it('routes home from the hardware back action on a finalized report', async () => {
      const platformOS = jest.replaceProperty(Platform, 'OS', 'android');
      const addEventListener = jest.spyOn(BackHandler, 'addEventListener');
      try {
        mockDraftState.data = finalizedReport();
        await render(<FieldReportScreen />);
        await act(async () => undefined);

        const backPressCalls = addEventListener.mock.calls.filter(
          ([eventName]) => eventName === 'hardwareBackPress',
        );
        const handler = backPressCalls[backPressCalls.length - 1]?.[1];
        expect(handler).toBeDefined();

        let handled: boolean | null | undefined;
        await act(async () => {
          handled = handler?.({ timeStamp: 0, type: 'hardwareBackPress' });
        });

        expect(handled).toBe(true);
        expect(router.dismissTo).toHaveBeenCalledWith('/home');
      } finally {
        addEventListener.mockRestore();
        platformOS.restore();
      }
    });

    it('has no draft exit affordances on a finalized report', async () => {
      mockDraftState.data = finalizedReport();
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.header-close')).toBeNull();
      expect(screen.queryByTestId('field-report.cancel')).toBeNull();
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
    });

    it('suppresses the draft dialog and never discards when a report finalizes', async () => {
      const finalized = finalizedReport();
      mockFinalize.mockImplementationOnce(async () => {
        mockDraftState.data = finalized;
        return finalized;
      });

      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.header-close'));
      });
      expect(screen.getByTestId('field-report.cancel-dialog')).toBeOnTheScreen();

      await goToStep(1);
      await openTypedNumbers();
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
      });
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '30');
      });
      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Finalize Field Report'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));
      });

      expect(mockFinalize).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('field-report.authoring-status')).toHaveTextContent(/Finalized/);
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
      expect(mockDiscardDraft).not.toHaveBeenCalled();
    });
  });

  describe('result-based confirmations and recovery (M01, M02, M04, M13)', () => {
    it('keeps the form and names the offending step when Keep draft input is invalid', async () => {
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await goToStep(1);
      await openTypedNumbers();
      await act(async () => {
        fireEvent.changeText(
          screen.getByTestId('field-report.affected-area-input'),
          'not-a-number',
        );
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.cancel'));
      });

      expect(mockSave).not.toHaveBeenCalled();
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        /Step 1 of 3: Place/,
      );
      expect(screen.getByText(/fix the highlighted field first/i)).toBeOnTheScreen();
    });

    it('does not announce Draft saved or exit when the storage write returns null', async () => {
      mockSave.mockResolvedValueOnce(null as never);
      mockLastOperationError =
        'The saved record could not be updated. Please try again.';

      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await keepDraft();

      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('app-toast')).toHaveTextContent(
        'The saved record could not be updated. Please try again.',
      );
      expect(screen.queryByText('Draft saved')).not.toBeOnTheScreen();
    });

    it('does not claim a discard when deleting the draft fails', async () => {
      mockDiscardDraft.mockResolvedValueOnce(false);

      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.confirm'));
      });

      expect(mockDiscardDraft).toHaveBeenCalledTimes(1);
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(screen.getByText(/Could not discard the draft/i)).toBeOnTheScreen();
    });

    it('never reports Sent to office for another report’s success', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({
          authoringState: 'finalized',
          lastSyncErrorCode: 'API_VALIDATION_FAILED',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'pending',
        }),
      };
      mockRetryReport.mockResolvedValueOnce({
        attempted: 2,
        authRequired: false,
        failed: 1,
        haltReason: 'transient-blocker',
        results: [
          { remoteId: 'remote-other', reportId: 'another-report', status: 'synced' },
          {
            error: {
              code: 'API_VALIDATION_FAILED',
              detail: 'affected_area_hectares: Enter a number.',
              message: 'invalid',
              retryable: false,
            },
            reportId: REPORT_ID,
            status: 'failed',
          },
        ],
        source: 'manual',
        synced: 1,
      });

      await render(<FieldReportScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.retry-sync'));
      });

      expect(screen.getByTestId('field-report.retry-outcome')).toHaveTextContent(
        /needs attention/,
      );
      expect(screen.getByTestId('field-report.retry-detail')).toHaveTextContent(
        /affected_area_hectares: Enter a number./,
      );
      expect(screen.queryByText('Sent to office')).not.toBeOnTheScreen();
    });

    it('confirms Sent to office only when the target report is synced', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({
          authoringState: 'finalized',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'failed',
        }),
      };
      mockRetryReport.mockResolvedValueOnce({
        attempted: 1,
        authRequired: false,
        failed: 0,
        haltReason: 'empty',
        results: [
          { remoteId: 'remote-target', reportId: REPORT_ID, status: 'synced' },
        ],
        source: 'manual',
        synced: 1,
      });

      await render(<FieldReportScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.retry-sync'));
      });

      expect(screen.getByTestId('field-report.retry-outcome')).toHaveTextContent(
        'Sent to office',
      );
    });

    it('offers a support handoff instead of a blind resend for a permanent failure', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({
          authoringState: 'finalized',
          lastSyncErrorCode: 'API_VALIDATION_FAILED',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'failed',
        }),
      };

      await render(<FieldReportScreen />);

      const card = screen.getByTestId('field-report.needs-attention');
      expect(card).toHaveTextContent(/Needs office attention/);
      expect(card).toHaveTextContent(/Sending the identical report again cannot fix/i);
      expect(screen.getByTestId('field-report.support-reference')).toHaveTextContent(
        new RegExp(REPORT_ID),
      );
      expect(screen.queryByTestId('field-report.retry-sync')).not.toBeOnTheScreen();
      expect(
        screen.getByLabelText('Share the support reference (no photo or personal details)'),
      ).toBeOnTheScreen();
    });

    it('keeps an honest retry action for a transient failure', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({
          authoringState: 'finalized',
          lastSyncErrorCode: 'NETWORK_REQUEST_FAILED',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'failed',
        }),
      };

      await render(<FieldReportScreen />);

      expect(screen.getByTestId('field-report.needs-attention')).toHaveTextContent(
        /Waiting to send/,
      );
      expect(screen.getByLabelText('Try sending this Field Report again')).toBeOnTheScreen();
    });

    it('restores unsaved form inputs from the owner checkpoint', async () => {
      mockReadFormCheckpoint.mockReturnValue({
        checkpoint: {
          affectedAreaChoice: 'measured',
          affectedAreaText: '0.75',
          affectedPortionChoice: 'not_measured',
          affectedPortionText: '',
          barangay: 'Wawa',
          caneClass: 'Plant cane',
          cropAge: '~4 months',
          farmerName: 'Restored Farmer',
          mismatchReported: null,
          municipality: 'Nasugbu',
          notes: 'Note kept',
          province: 'Batangas',
          reporterObservationText: '',
          reporterSuspectedCondition: '',
          savedAt: '2026-10-23T08:00:00.000Z',
          step: 1,
          variety: 'Phil 2000',
        },
        updatedAt: '2026-10-23T08:00:00.000Z',
      });

      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        /Step 1 of 3: Place/,
      );
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
        'value',
        'Restored Farmer',
      );
      await openTypedNumbers();
      expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp(
        'value',
        '0.75',
      );
      expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
        /saved on this device/i,
      );
    });

    it('does not write a checkpoint for a Draft the inspector has not edited', async () => {
      jest.useFakeTimers();
      try {
        await render(<FieldReportScreen />);
        await act(async () => {
          jest.advanceTimersByTime(800);
        });

        expect(mockWriteFormCheckpoint).not.toHaveBeenCalled();
        expect(
          screen.getByTestId('field-report.form-draft-status'),
        ).not.toHaveTextContent(/Unsaved entries saved on this device/);
      } finally {
        jest.useRealTimers();
      }
    });

    it('checkpoints edits as the inspector types and clears it after an explicit save', async () => {
      jest.useFakeTimers();
      try {
        await render(<FieldReportScreen />);
        await goToStep(1);
        await act(async () => {
          fireEvent.changeText(
            screen.getByTestId('field-report.farmer-name-input'),
            'Maria Santos',
          );
        });
        await act(async () => {
          jest.advanceTimersByTime(800);
        });

        expect(mockWriteFormCheckpoint).toHaveBeenCalledWith(
          expect.anything(),
          'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
          REPORT_ID,
          expect.objectContaining({
            farmerName: 'Maria Santos',
            step: 1,
          }),
        );
        expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
          /saved on this device/i,
        );

        await keepDraft();
        expect(mockDeleteFormCheckpoint).toHaveBeenCalledWith(
          expect.anything(),
          'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
          REPORT_ID,
        );

        mockWriteFormCheckpoint.mockClear();
        await act(async () => {
          jest.advanceTimersByTime(800);
        });
        expect(mockWriteFormCheckpoint).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('flushes the pending checkpoint on unmount before the debounce fires', async () => {
      jest.useFakeTimers();
      try {
        const view = await render(<FieldReportScreen />);
        await goToStep(1);
        await act(async () => {
          fireEvent.changeText(
            screen.getByTestId('field-report.farmer-name-input'),
            'Maria Santos',
          );
        });
        mockWriteFormCheckpoint.mockClear();

        await act(async () => {
          view.unmount();
        });

        expect(mockWriteFormCheckpoint).toHaveBeenCalledTimes(1);
        expect(mockWriteFormCheckpoint).toHaveBeenCalledWith(
          expect.anything(),
          'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
          REPORT_ID,
          expect.objectContaining({ farmerName: 'Maria Santos', step: 1 }),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('reports an unsuccessful checkpoint instead of claiming it was saved', async () => {
      jest.useFakeTimers();
      mockWriteFormCheckpoint.mockRejectedValueOnce(new Error('disk full'));
      try {
        await render(<FieldReportScreen />);
        await goToStep(1);
        await act(async () => {
          fireEvent.changeText(
            screen.getByTestId('field-report.farmer-name-input'),
            'Maria Santos',
          );
        });
        await act(async () => {
          jest.advanceTimersByTime(800);
        });

        expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
          /Not saved on this device/,
        );
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe('Link a registered farmer', () => {
    const ANA = { uuid: '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10', name: 'Ana Reyes', barangay: 'Wawa' };
    const LINKED = {
      farmerUserUuid: ANA.uuid,
      farmerUserName: ANA.name,
      farmerUserBarangay: ANA.barangay,
    };

    beforeEach(() => {
      mockLookup.mockReset();
      mockLookup.mockResolvedValue([ANA]);
    });

    async function searchAndChoose(): Promise<void> {
      jest.useFakeTimers();
      try {
        await act(async () => {
          fireEvent.changeText(screen.getByTestId('field-report.farmer-link.search'), 'Ana');
        });
        await act(async () => {
          jest.advanceTimersByTime(500);
        });
      } finally {
        jest.useRealTimers();
      }
      await act(async () => {
        fireEvent.press(screen.getByTestId(`field-report.farmer-link.result.${ANA.uuid}`));
      });
    }

    it('sits beside the free-text farmer field and searches only the report barangay', async () => {
      mockDraftState = { ...mockDraftState, data: draft({ barangay: 'Wawa' }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      expect(screen.getByTestId('field-report.farmer-name-input')).toBeOnTheScreen();
      expect(screen.getByTestId('field-report.farmer-link')).toBeOnTheScreen();

      await searchAndChoose();
      expect(mockLookup).toHaveBeenCalledWith(
        expect.objectContaining({ barangay: 'Wawa', query: 'Ana', token: 'inspector-token' }),
      );
      expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
    });

    it('saves the chosen farmer and never overwrites the typed farmer name', async () => {
      mockDraftState = { ...mockDraftState, data: draft({ barangay: 'Wawa' }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
      });
      await searchAndChoose();
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('value', 'Maria Santos');
      await keepDraft();

      expect(mockSave).toHaveBeenCalledWith(
        expectFormValues({ barangay: 'Wawa', farmerOrFarmOwnerName: 'Maria Santos', ...LINKED }),
      );
    });

    it('removes the linked farmer and says so when the barangay is changed', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({ barangay: 'Wawa', farmerOrFarmOwnerName: 'Maria Santos', ...LINKED }),
      };
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await goToStep(1);
      expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.barangay-input'));
      });
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.barangay-input-search'), 'Lumb');
      });
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Lumbangan'));
      });

      expect(screen.queryByTestId('field-report.farmer-link.chip')).not.toBeOnTheScreen();
      expect(screen.getByTestId('app-toast')).toHaveTextContent(
        FARMER_LINK_COPY.clearedOnBarangayChange(ANA.name),
      );
      // The typed name is the inspector's own words and stays.
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('value', 'Maria Santos');
    });

    it('sends no farmer fields when none was chosen', async () => {
      mockDraftState = { ...mockDraftState, data: draft({ barangay: 'Wawa' }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      await keepDraft();
      const saved = (mockSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(saved).not.toHaveProperty('farmerUserUuid');
    });

    it('restores a farmer kept in the draft and removes it with the chip', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({ barangay: 'Wawa', farmerOrFarmOwnerName: 'Maria Santos', ...LINKED }),
      };
      await render(<FieldReportScreen />);
      await goToStep(1);
      expect(screen.getByLabelText('Linked farmer: Ana Reyes, Wawa')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.farmer-link.remove'));
      });
      await keepDraft();
      expect(mockSave).toHaveBeenCalledWith(
        expectFormValues({
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          farmerUserUuid: null,
          farmerUserName: null,
          farmerUserBarangay: null,
        }),
      );
    });

    it('does not block finishing offline and keeps a farmer chosen while online', async () => {
      mockIsOnline = false;
      mockDraftState = { ...mockDraftState, data: draft({ barangay: 'Wawa', ...LINKED }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
      await keepDraft();
      expect(mockSave).toHaveBeenCalledWith(expect.objectContaining(LINKED));
    });

    it('sends the farmer with finalize', async () => {
      mockFinalize.mockResolvedValueOnce(draft({ authoringState: 'finalized', syncStatus: 'pending' }));
      mockDraftState = { ...mockDraftState, data: draft({ barangay: 'Wawa', ...LINKED }) };
      await render(<FieldReportScreen />);
      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Finalize Field Report'));
      });
      await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));
      expect(mockFinalize).toHaveBeenCalledWith(expect.objectContaining(LINKED));
    });

    it('shows the chosen farmer on the review of a finished report', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({ authoringState: 'finalized', syncStatus: 'pending', barangay: 'Wawa', ...LINKED }),
      };
      await render(<FieldReportScreen />);
      expect(screen.getByText('Registered farmer')).toBeOnTheScreen();
      expect(screen.getByText('Ana Reyes, Wawa')).toBeOnTheScreen();
      expect(screen.queryByTestId('field-report.farmer-link-rejected')).not.toBeOnTheScreen();
    });

    it('shows a non-blocking note on the sent report when the server did not save the link', async () => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({
          authoringState: 'finalized',
          syncStatus: 'synced',
          barangay: 'Wawa',
          farmerLinkRejectedAt: '2026-08-10T04:00:02.000Z',
          ...LINKED,
        }),
      };
      await render(<FieldReportScreen />);
      expect(screen.getByTestId('field-report.farmer-link-rejected')).toHaveTextContent(
        'Report sent. Office needs to link farmer.',
      );
    });

    it.each([
      ['rejected receipt', { farmerLinkStatus: 'rejected' as const }, 'field-report.farmer-link-rejected', 'Report sent. Office needs to link farmer.'],
      ['linked receipt', { farmerLinkStatus: 'linked' as const }, 'field-report.farmer-link-linked', 'Report sent. Farmer linked.'],
      ['not_requested receipt', { farmerLinkStatus: 'not_requested' as const }, 'field-report.farmer-link-unconfirmed', 'Report sent. We could not confirm the farmer link; the office can check it.'],
      ['missing receipt on this build', { farmerLinkReasonCode: 'receipt_missing' }, 'field-report.farmer-link-unconfirmed', 'Report sent. We could not confirm the farmer link; the office can check it.'],
      ['legacy report sent before receipts', { farmerLinkReasonCode: 'legacy_unrecorded' }, 'field-report.farmer-link-not-recorded', "Farmer chosen on this phone. Link status wasn't recorded for reports sent before this update."],
    ])('shows the right state on a sent report for a %s', async (_name, receipt, testId, text) => {
      mockDraftState = {
        ...mockDraftState,
        data: draft({ authoringState: 'finalized', syncStatus: 'synced', barangay: 'Wawa', ...receipt, ...LINKED }),
      };
      await render(<FieldReportScreen />);
      expect(screen.getByTestId(testId)).toHaveTextContent(text);
      for (const other of ['rejected', 'linked', 'unconfirmed', 'not-recorded']) {
        if (`field-report.farmer-link-${other}` !== testId) {
          expect(screen.queryByTestId(`field-report.farmer-link-${other}`)).not.toBeOnTheScreen();
        }
      }
    });
  });
});
