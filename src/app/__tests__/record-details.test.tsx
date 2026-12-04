import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';

import RecordDetailsScreen from '@/app/record-details';
import { ToastProvider } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/hooks/useAuth';
import type { ScanRecordDetails } from '@/features/records/domain/recordTypes';
import { useScanRecordDetails } from '@/features/records/hooks/useRecords';
import { deleteUnsentScans } from '@/features/records/data/unsentScanDeletion';
import type { FieldReport } from '@/features/reports/domain/fieldReportTypes';

const RECORD_ID = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const SUBMITTER_ID = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const mockRefresh = jest.fn(async () => undefined);
const mockDatabase = {};
let mockLanguage: 'en' | 'tl' = 'en';
let mockDetailsState: ReturnType<typeof useScanRecordDetails>;
let mockFieldReportState: {
  data: FieldReport | null;
  errorMessage: string | null;
  hasOtherOwnerReport: boolean;
  loading: boolean;
  refresh: jest.Mock;
};

jest.mock('@/database/DatabaseProvider', () => ({
  useCaneGuardDatabase: () => mockDatabase,
}));
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}));
jest.mock('@/features/records/hooks/useRecords', () => ({
  useScanRecordDetails: jest.fn(() => mockDetailsState),
  useScanCheckHistory: jest.fn(() => []),
}));
jest.mock('@/features/detection/context/useScanSession', () => ({
  useScanSession: () => ({ dispatch: jest.fn(), state: {} }),
}));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  useFarmerCopy: () => jest.requireActual('@/constants/copy').FARMER_COPY[mockLanguage],
}));
jest.mock('@/features/records/data/unsentScanDeletion', () => ({
  deleteUnsentScans: jest.fn(),
}));
jest.mock('@/features/reports/hooks/useFieldReportDraft', () => ({
  useFieldReportForScan: () => mockFieldReportState,
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({
    isOnline: true,
    isSyncing: false,
    retryReport: jest.fn(async () => null),
  }),
}));

const mockUseLocalSearchParams = jest.mocked(useLocalSearchParams);
const mockDeleteScanRecord = jest.mocked(deleteUnsentScans);
const mockRouterDismissTo = router.dismissTo as jest.Mock;
const mockRouterPush = router.push as jest.Mock;
const UNSYNCED_REPORT_BASE = {
  authorityReview: null,
  id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
  scanRecordId: RECORD_ID,
  affectedAreaMeasurement: 'not_measured',
  affectedPortionMeasurement: 'not_measured',
  locationUnavailableReason: null,
  farmerOrFarmOwnerName: 'Maria Santos',
  province: 'Batangas',
  municipality: 'Nasugbu',
  barangay: 'Lumbangan',
  lastSyncAttemptAt: null,
  lastSyncErrorCode: null,
  lastSyncedAt: null,
  remoteId: null,
  submitterIdentity: SUBMITTER_ID,
  submitterRole: 'field_reporter',
  syncAttemptCount: 0,
};
const DETAILS: ScanRecordDetails = {
  authorityReview: null,
  hasLinkedFieldReport: false,
  id: RECORD_ID,
  ownerIdentity: SUBMITTER_ID,
  managedImageUri: `file:///documents/caneguard/scan-images/${RECORD_ID}.jpg`,
  submissionImageUri: `file:///documents/caneguard/scan-images/${RECORD_ID}.jpg`,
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
  reportedSeverity: 'Moderate',
  decisionSupportWording: 'Possible result only. This output does not confirm a disease.',
  modelVersion: 'v0.1-baseline',
  preprocessMs: 4.25,
  inferenceMs: 8.5,
  totalMs: 12.75,
  remoteId: null,
  updatedAt: '2026-07-25T05:30:00.000Z',
  classScores: [
    { label: 'healthy', score: 0.05 },
    { label: 'mosaic', score: 0.13 },
    { label: 'rust', score: 0.82 },
  ],
  symptoms: ['rust'],
  qualityWarnings: ['too-dark'],
  syncAttemptCount: 0,
  lastSyncErrorCode: null,
  lastSyncAttemptAt: null,
  lastSyncedAt: null,
};

describe('RecordDetailsScreen', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    mockDeleteScanRecord.mockReset();
    mockDeleteScanRecord.mockReturnValue({ deletedIds: [RECORD_ID], refusedIds: [] });
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'field_reporter', capabilities: ['report:submit'] },
    } as never);
    mockUseLocalSearchParams.mockReturnValue({ id: RECORD_ID });
    mockDetailsState = {
      data: DETAILS,
      errorMessage: null,
      loading: false,
      refresh: mockRefresh,
    };
    mockFieldReportState = {
      data: null,
      errorMessage: null,
      hasOtherOwnerReport: false,
      loading: false,
      refresh: jest.fn(),
    };
    jest.spyOn(Alert, 'alert').mockImplementation(jest.fn());
  });

  it('creates or resumes the Field Report associated with this scan', async () => {
    const view = await render(<RecordDetailsScreen />);

    await fireEvent.press(screen.getByLabelText('Create Field Report draft'));
    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: '/field-report',
      params: { scanRecordId: RECORD_ID },
    });

    mockFieldReportState = {
      ...mockFieldReportState,
      data: {
        authorityReview: null,
        id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        scanRecordId: RECORD_ID,
        authoringState: 'draft',
        farmerOrFarmOwnerName: 'Maria Santos',
        province: 'Batangas',
        municipality: 'Nasugbu',
        barangay: null,
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionMeasurement: 'not_measured',
        locationUnavailableReason: null,
        affectedPortionPercent: null,
        caneClass: null,
        cropAge: null,
        fieldNotes: null,
        mismatchReported: null,
        reporterObservationText: null,
        reporterSuspectedCondition: null,
        sugarcaneVariety: null,
        finalLatitude: null,
        finalLongitude: null,
        locationSource: null,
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
        observedAt: DETAILS.createdAt,
        remoteId: null,
        submittedAt: null,
        submitterIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
        submitterRole: 'field_reporter',
        syncAttemptCount: 0,
        syncStatus: 'local_only',
        createdAt: '2026-08-10T01:00:00.000Z',
        updatedAt: '2026-08-10T01:05:00.000Z',
      },
    };
    await view.rerender(<RecordDetailsScreen />);
    expect(screen.getByLabelText('Resume Field Report draft')).toBeOnTheScreen();
  });

  it('does not offer a Field Report action to a farmer', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);

    await render(<RecordDetailsScreen />);

    expect(screen.queryByTestId('records.open-field-report')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Create Field Report draft')).not.toBeOnTheScreen();
  });

  it('opens a finalized Field Report without presenting it as an editable Draft', async () => {
    mockFieldReportState = {
      ...mockFieldReportState,
      data: {
        authorityReview: null,
        id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
        scanRecordId: RECORD_ID,
        authoringState: 'finalized',
        affectedAreaMeasurement: 'not_measured',
        affectedPortionMeasurement: 'not_measured',
        locationUnavailableReason: null,
        farmerOrFarmOwnerName: 'Maria Santos',
        province: 'Batangas',
        municipality: 'Nasugbu',
        barangay: 'Lumbangan',
        affectedAreaHectares: null,
        affectedPortionPercent: null,
        caneClass: null,
        cropAge: null,
        fieldNotes: null,
        mismatchReported: null,
        reporterObservationText: null,
        reporterSuspectedCondition: null,
        sugarcaneVariety: null,
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        lastSyncAttemptAt: null,
        lastSyncErrorCode: null,
        lastSyncedAt: null,
        manualLocationSelectedAt: null,
        gpsAccuracy: 4.2,
        gpsAttemptAccuracy: 4.2,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        gpsCaptureOutcome: 'resolved',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
        observedAt: DETAILS.createdAt,
        remoteId: null,
        submittedAt: '2026-08-10T03:00:00.000Z',
        submitterIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
        submitterRole: 'field_reporter',
        syncAttemptCount: 0,
        syncStatus: 'pending',
        createdAt: '2026-08-10T01:00:00.000Z',
        updatedAt: '2026-08-10T03:00:00.000Z',
      },
    };
    mockDetailsState = {
      ...mockDetailsState,
      data: {
        ...DETAILS,
        lastSyncErrorCode: 'NETWORK_UNAVAILABLE',
        lastSyncedAt: '2026-08-10T03:01:00.000Z',
        remoteId: 'legacy-remote-id',
      },
    };

    const view = await render(<RecordDetailsScreen />);

    await fireEvent.press(screen.getByLabelText('Show Saved record details'));
    expect(screen.getByLabelText('Open finalized Field Report')).toBeOnTheScreen();
    expect(screen.getByText('View Finalized Report')).toBeOnTheScreen();
    expect(
      screen.getByText('This Field Report is finalized: Waiting to send.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Not yet available')).toBeOnTheScreen();
    expect(screen.getByText('Not sent yet')).toBeOnTheScreen();
    expect(
      screen.queryByText('The connection was unavailable. Retry when online.'),
    ).not.toBeOnTheScreen();
    expect(screen.queryByText('Resume Draft')).not.toBeOnTheScreen();

    mockFieldReportState = {
      ...mockFieldReportState,
      data: { ...mockFieldReportState.data!, syncStatus: 'synced' },
    };
    await view.rerender(<RecordDetailsScreen />);
    expect(
      screen.getByText('This Field Report is finalized: Sent to office.'),
    ).toBeOnTheScreen();
  });

  it('does not offer a Field Report action owned by another submitter', async () => {
    mockFieldReportState = {
      ...mockFieldReportState,
      hasOtherOwnerReport: true,
    };

    await render(<RecordDetailsScreen />);

    expect(
      screen.getByLabelText('Field Report owned by another submitter'),
    ).toBeDisabled();
    expect(screen.getByText('Report Unavailable')).toBeOnTheScreen();
    expect(
      screen.getByText(/belongs to another submitter/),
    ).toBeOnTheScreen();
    expect(screen.queryByLabelText('Create Field Report draft')).not.toBeOnTheScreen();
  });

  it('loads the saved record without technical internals', async () => {
    await render(<RecordDetailsScreen />);

    expect(useScanRecordDetails).toHaveBeenCalledWith(RECORD_ID);
    expect(screen.getByText('Possible Condition: Rust')).toBeOnTheScreen();
    expect(screen.getByTestId('records.result-title')).toHaveTextContent(
      'Possible Condition: Rust',
    );
    expect(screen.queryByText('Model details')).not.toBeOnTheScreen();
    expect(screen.queryByText('Technical details')).not.toBeOnTheScreen();
    expect(screen.queryByText('v0.1-baseline')).not.toBeOnTheScreen();
    expect(screen.queryByText('82% AI confidence')).not.toBeOnTheScreen();
    expect(screen.getByText('Checklist consistent')).toBeOnTheScreen();
    expect(screen.getByText('Moderate')).toBeOnTheScreen();
    expect(
      screen.getByText('Raised rust-colored or orange-brown spots or pustules, mainly on the leaf underside'),
    ).toBeOnTheScreen();
    expect(
      screen.getByText(
        'The image may be too dark. Retake the photo in better lighting for a more reliable input.',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText('On this device · not sent')).toBeOnTheScreen();
  });

  it('keeps metadata visible when the managed image is missing', async () => {
    await render(<RecordDetailsScreen />);

    await act(() =>
      screen.getByLabelText('Saved sugarcane scan image').props.onError(),
    );

    expect(
      screen.getByLabelText(
        'Saved image unavailable; record metadata remains available',
      ),
    ).toBeOnTheScreen();
    expect(screen.getByText('Possible Condition: Rust')).toBeOnTheScreen();
  });

  it('hides delete for a demoted inspector when the scan has a linked Field Report', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);
    mockDetailsState = {
      ...mockDetailsState,
      data: { ...DETAILS, hasLinkedFieldReport: true },
    };

    await render(<RecordDetailsScreen />);

    expect(
      screen.queryByLabelText('Delete this scan and its saved photo'),
    ).not.toBeOnTheScreen();
  });

  it('uses the selected language for a farmer back control', async () => {
    mockLanguage = 'tl';
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);

    await render(<RecordDetailsScreen />);

    expect(screen.getByLabelText('Bumalik')).toBeOnTheScreen();
  });

  it.each([
    ['en', 'Check again keeps a new photo of this plant for you to compare. Ask the office to look sends this scan to the office.'],
    ['tl', 'Ang Suriin muli ay para ikumpara ang bagong larawan ng halamang ito. Ang Humingi ng tulong sa opisina ay nagpapadala ng scan na ito sa opisina.'],
  ] as const)('tells a farmer in one line how Check again differs from asking the office (%s)', async (language, line) => {
    mockLanguage = language;
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);

    await render(<RecordDetailsScreen />);

    expect(screen.getByTestId('records.check-vs-ask')).toHaveTextContent(line);
  });

  it('does not show the Check again helper line to an inspector', async () => {
    await render(<RecordDetailsScreen />);

    expect(screen.queryByTestId('records.check-vs-ask')).not.toBeOnTheScreen();
  });

  it('shows a farmer no send state and no inspector-only rows', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);

    await render(<RecordDetailsScreen />);

    expect(screen.getByText('Possible Condition: Rust')).toBeOnTheScreen();
    expect(
      screen.queryByText(/not sent|Waiting to send|Sent to office|On this device/i),
    ).not.toBeOnTheScreen();
    expect(screen.queryByText('Checklist')).not.toBeOnTheScreen();
    expect(screen.queryByText('Reported severity')).not.toBeOnTheScreen();
    expect(screen.queryByText('Image quality notices')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('records.saved-details')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('records.sync-details')).not.toBeOnTheScreen();
  });

  it('lets a farmer delete a standalone scan but keeps the delete policy enforced', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);
    mockDetailsState = {
      ...mockDetailsState,
      data: { ...DETAILS, hasLinkedFieldReport: false },
    };

    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(
      screen.getByLabelText('Delete this scan and its saved photo'),
    );
    await fireEvent.press(screen.getByTestId('records.confirm-delete.confirm'));

    expect(mockDeleteScanRecord).toHaveBeenCalledWith(mockDatabase, SUBMITTER_ID, [RECORD_ID]);
  });

  it('tells a farmer when the scan could not be deleted and stays on the screen', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);
    mockDeleteScanRecord.mockReturnValue({ deletedIds: [], refusedIds: [RECORD_ID] });

    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByLabelText('Delete this scan and its saved photo'));
    await fireEvent.press(screen.getByTestId('records.confirm-delete.confirm'));

    expect(screen.getByTestId('app-toast')).toHaveTextContent(/Could not delete the scan/);
    expect(mockRouterDismissTo).not.toHaveBeenCalled();
  });

  it('requires one confirmation and deletes before returning to records', async () => {
    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(
      screen.getByLabelText('Delete this local record and saved image'),
    );

    // C3: exactly one in-app confirmation gate — no native Alert.
    expect(jest.mocked(Alert.alert)).not.toHaveBeenCalled();
    expect(screen.getByTestId('records.confirm-delete')).toBeOnTheScreen();
    expect(screen.getByTestId('records.confirm-delete')).toHaveTextContent(/cannot be undone/);

    await fireEvent.press(screen.getByTestId('records.confirm-delete.confirm'));

    expect(mockDeleteScanRecord).toHaveBeenCalledWith(mockDatabase, SUBMITTER_ID, [RECORD_ID]);
    expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent('Record deleted');
    expect(mockRouterDismissTo).toHaveBeenCalledWith('/activity');
  });

  it.each([
    ['finalized', 'pending'],
    ['finalized', 'failed'],
    ['finalized', 'synced'],
  ] as const)('offers no delete for a %s report that is %s', async (authoringState, syncStatus) => {
    mockFieldReportState = {
      ...mockFieldReportState,
      data: {
        ...UNSYNCED_REPORT_BASE,
        authoringState,
        syncStatus,
      } as unknown as FieldReport,
    };

    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );

    expect(screen.queryByLabelText('Delete this local record and saved image')).toBeNull();
    expect(mockDeleteScanRecord).not.toHaveBeenCalled();
  });

  it('deletes an unfinished draft report with its scan after one confirmation', async () => {
    mockFieldReportState = {
      ...mockFieldReportState,
      data: {
        ...UNSYNCED_REPORT_BASE,
        authoringState: 'draft',
        syncStatus: 'local_only',
      } as unknown as FieldReport,
    };

    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(screen.getByLabelText('Delete this local record and saved image'));
    expect(screen.getByTestId('records.confirm-delete')).toHaveTextContent(/unfinished report draft/);
    await fireEvent.press(screen.getByTestId('records.confirm-delete.confirm'));

    expect(mockDeleteScanRecord).toHaveBeenCalledWith(mockDatabase, SUBMITTER_ID, [RECORD_ID]);
  });

  it('offers no delete while the Field Report lookup is loading', async () => {
    mockFieldReportState = {
      ...mockFieldReportState,
      loading: true,
    };

    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );

    expect(screen.queryByLabelText('Delete this local record and saved image')).toBeNull();
    expect(screen.queryByTestId('records.confirm-delete')).toBeNull();
    expect(mockDeleteScanRecord).not.toHaveBeenCalled();
  });

  it('keeps confirmation open if lookup starts loading before confirmation', async () => {
    const view = await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(
      screen.getByLabelText('Delete this local record and saved image'),
    );
    expect(screen.getByTestId('records.confirm-delete')).toBeOnTheScreen();

    mockFieldReportState = {
      ...mockFieldReportState,
      loading: true,
    };
    // `rerender` returns a promise in this library: without awaiting it the
    // press below still sees the previous lookup state and the guard is never
    // exercised.
    await view.rerender(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );

    await fireEvent.press(screen.getByTestId('records.confirm-delete.confirm'));
    expect(screen.getByTestId('records.confirm-delete')).toBeOnTheScreen();
    expect(mockDeleteScanRecord).not.toHaveBeenCalled();
  });

  it('offers no delete when the Field Report lookup fails, since the rule cannot be checked', async () => {
    mockFieldReportState = {
      ...mockFieldReportState,
      errorMessage: 'Reading the Field Report failed.',
    };

    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );

    expect(screen.queryByLabelText('Delete this local record and saved image')).toBeNull();
    expect(mockDeleteScanRecord).not.toHaveBeenCalled();
  });

  it('deletes nothing when the single delete confirmation is cancelled', async () => {
    await render(
      <ToastProvider>
        <RecordDetailsScreen />
      </ToastProvider>,
    );
    await fireEvent.press(
      screen.getByLabelText('Delete this local record and saved image'),
    );
    expect(screen.getByTestId('records.confirm-delete')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('records.confirm-delete.cancel'));

    expect(jest.mocked(Alert.alert)).not.toHaveBeenCalled();
    expect(mockDeleteScanRecord).not.toHaveBeenCalled();
    expect(screen.queryByTestId('records.confirm-delete')).toBeNull();
  });

  it('keeps saved details plain without technical internals', async () => {
    await render(<RecordDetailsScreen />);

    // No technical section exists in the normal workflow.
    expect(screen.queryByText('Technical details')).toBeNull();
    expect(screen.queryByText('Model details')).not.toBeOnTheScreen();
    expect(screen.getByText('Saved record details')).toBeOnTheScreen();
    expect(screen.getByText('All 4 saved details')).toBeOnTheScreen();

    // Technical values stay out of the normal interface.
    expect(screen.queryByText('v0.1-baseline')).not.toBeOnTheScreen();

    // Saved rows live in the other disclosure.
    expect(screen.queryByText('Not yet available')).not.toBeOnTheScreen();
    await fireEvent.press(screen.getByLabelText('Show Saved record details'));
    expect(screen.getByText('Office reference')).toBeOnTheScreen();
    expect(screen.getByText('Not yet available')).toBeOnTheScreen();
    expect(screen.getByText('Not sent yet')).toBeOnTheScreen();
    expect(screen.queryByText('v0.1-baseline')).not.toBeOnTheScreen();
  });

  it('caps long observation lists behind a Show remaining control', async () => {
    mockDetailsState = {
      ...mockDetailsState,
      data: {
        ...DETAILS,
        symptoms: ['rust', 'mosaic', 'smut', 'yellow-midrib'],
      },
    };
    await render(<RecordDetailsScreen />);

    expect(
      screen.getByText('Raised rust-colored or orange-brown spots or pustules, mainly on the leaf underside'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Show remaining 1')).toBeOnTheScreen();
    expect(
      screen.queryByText('Bright yellow midrib on lower or older leaves, or yellowing spreading outward from the midrib'),
    ).not.toBeOnTheScreen();

    await fireEvent.press(
      screen.getByText('Show remaining 1'),
    );
    expect(screen.getByText('Show less')).toBeOnTheScreen();
    expect(
      screen.getByText('Bright yellow midrib on lower or older leaves, or yellowing spreading outward from the midrib'),
    ).toBeOnTheScreen();
  });

  it('preserves legacy synced identity without offering resubmission', async () => {
    mockDetailsState = {
      ...mockDetailsState,
      data: {
        ...DETAILS,
        syncStatus: 'synced',
        remoteId: 'legacy-remote-id',
        lastSyncedAt: '2026-07-25T06:00:00.000Z',
      },
    };

    await render(<RecordDetailsScreen />);

    await fireEvent.press(screen.getByLabelText('Show Saved record details'));
    expect(screen.getByText('Legacy Report Sent')).toBeOnTheScreen();
    expect(
      screen.getByLabelText('Legacy report already sent'),
    ).toBeDisabled();
    expect(screen.getByText('Not yet available')).toBeOnTheScreen();
    expect(screen.queryByText('legacy-remote-id')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Create Field Report draft')).not.toBeOnTheScreen();
  });

  it('offers an actionable draft for an older unsent scan', async () => {
    mockDetailsState = {
      ...mockDetailsState,
      data: { ...DETAILS, syncStatus: 'failed' },
    };

    await render(<RecordDetailsScreen />);
    await fireEvent.press(
      screen.getByLabelText('Complete legacy Field Report draft'),
    );

    expect(mockRouterPush).toHaveBeenCalledWith({
      pathname: '/field-report',
      params: { scanRecordId: RECORD_ID },
    });
  });

  it('shows a retryable record query error', async () => {
    mockDetailsState = {
      data: null,
      errorMessage: 'This saved record could not be found.',
      loading: false,
      refresh: mockRefresh,
    };

    await render(<RecordDetailsScreen />);

    expect(screen.getByText('Saved record unavailable')).toBeOnTheScreen();
    await fireEvent.press(screen.getByText('Try Again'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });
});
