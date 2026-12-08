import { act, renderHook, waitFor } from '@testing-library/react-native';
import { randomUUID } from 'expo-crypto';

import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  clearLocationUnavailable,
  createOrGetFieldReportDraft,
  deleteFieldReportDraft,
  finalizeFieldReport,
  findFieldReportByScanRecordId,
  hasFieldReportOwnedByAnotherSubmitter,
  saveFieldReportDraft,
  saveGpsCapture,
  saveManualMapLocation,
  setLocationUnavailable,
} from '@/features/reports/data/fieldReportRepository';
import type { FieldReport } from '@/features/reports/domain/fieldReportTypes';
import {
  useFieldReportDraft,
  useFieldReportForScan,
} from '@/features/reports/hooks/useFieldReportDraft';
import { captureGpsLocation } from '@/features/reports/services/captureGpsLocation';
import { useSyncRecordsRefresh } from '@/features/sync/hooks/useSyncRecordsRevision';
import { emitSyncRecordsChanged } from '@/features/sync/services/syncEvents';
import { syncFieldReport } from '@/features/sync/services/syncFieldReport';
import { warmAutomaticLocationClient, warmForegroundLocationClient, warmLocation } from '@/features/reports/services/warmLocation';

const DATABASE = {};
const SCAN_A = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
const SCAN_B = '51214146-7439-48e0-aef4-d0e003f194b4';
const REPORT_A = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';
const REPORT_B = '6f80a15d-3f9f-4e0a-bf79-7cf2c37e2fa1';
const SUBMITTER_ID = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
type ScanProps = { scanRecordId: string };

jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(),
}));
jest.mock('expo-router', () => {
  const mockReact = jest.requireActual('react') as typeof import('react');
  return {
    useFocusEffect: (callback: () => void) => {
      mockReact.useEffect(callback, [callback]);
    },
  };
});
jest.mock('@/database/DatabaseProvider', () => ({
  useCaneGuardDatabase: () => DATABASE,
}));
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}));
jest.mock('@/features/reports/data/fieldReportRepository', () => ({
  createOrGetFieldReportDraft: jest.fn(),
  deleteFieldReportDraft: jest.fn(),
  findFieldReportByScanRecordId: jest.fn(),
  finalizeFieldReport: jest.fn(),
  hasFieldReportOwnedByAnotherSubmitter: jest.fn(),
  clearLocationUnavailable: jest.fn(),
  saveFieldReportDraft: jest.fn(),
  saveGpsCapture: jest.fn(),
  saveManualMapLocation: jest.fn(),
  setLocationUnavailable: jest.fn(),
}));
jest.mock('@/features/reports/services/captureGpsLocation', () => ({
  captureGpsLocation: jest.fn(),
}));
jest.mock('@/features/reports/services/expoForegroundLocationClient', () => ({
  expoForegroundLocationClient: {},
}));
jest.mock('@/features/sync/hooks/useSyncRecordsRevision', () => ({
  useSyncRecordsRefresh: jest.fn(),
}));

const mockRandomUUID = jest.mocked(randomUUID);
const mockCaptureGpsLocation = jest.mocked(captureGpsLocation);
const mockCreateOrGetFieldReportDraft = jest.mocked(createOrGetFieldReportDraft);
const mockDeleteFieldReportDraft = jest.mocked(deleteFieldReportDraft);
const mockFinalizeFieldReport = jest.mocked(finalizeFieldReport);
const mockFindFieldReportByScanRecordId = jest.mocked(findFieldReportByScanRecordId);
const mockSaveFieldReportDraft = jest.mocked(saveFieldReportDraft);
const mockClearLocationUnavailable = jest.mocked(clearLocationUnavailable);
const mockSetLocationUnavailable = jest.mocked(setLocationUnavailable);
const mockSaveGpsCapture = jest.mocked(saveGpsCapture);

function createdReport(
  id: string,
  scanRecordId: string,
  overrides: Partial<FieldReport> = {},
): FieldReport {
  return {
    authorityReview: null,
    id,
    scanRecordId,
    authoringState: 'draft',
    farmerOrFarmOwnerName: null,
    province: 'Batangas',
    municipality: 'Nasugbu',
    barangay: null,
    affectedAreaHectares: null,
    affectedAreaMeasurement: 'not_measured',
    affectedPortionPercent: null,
    affectedPortionMeasurement: 'not_measured',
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
    submitterIdentity: SUBMITTER_ID,
    submitterRole: 'field_reporter',
    syncAttemptCount: 0,
    syncStatus: 'local_only',
    createdAt: '2026-08-10T01:00:00.000Z',
    updatedAt: '2026-08-10T01:00:00.000Z',
    ...overrides,
  };
}

describe('useFieldReportDraft', () => {
  beforeEach(() => {
    // resetAllMocks (not clearAllMocks): the D5 automatic GPS capture fires on
    // every brand-new Draft, so `mockResolvedValueOnce`/`mockReturnValueOnce`
    // queues must not leak between tests.
    jest.resetAllMocks();
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'field_reporter', capabilities: ['report:submit'] },
    } as never);
    mockFindFieldReportByScanRecordId.mockResolvedValue(null);
    // Persistent default: every test creates exactly one Draft (id REPORT_A).
    // Test 1 (two scans) overrides locally; `resetAllMocks` above prevents
    // `mockReturnValueOnce` queues from leaking across tests.
    mockRandomUUID.mockReset().mockReturnValue(REPORT_A);
    mockCreateOrGetFieldReportDraft.mockImplementation(async (_database, input) =>
      createdReport(input.id, input.scanRecordId),
    );
    mockSaveGpsCapture.mockImplementation(async (_database, id) =>
      createdReport(id, id === REPORT_A ? SCAN_A : SCAN_B),
    );
    mockClearLocationUnavailable.mockResolvedValue(createdReport(REPORT_A, SCAN_A));
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T01:02:00.000Z',
      canAskAgain: false, outcome: 'permission_denied',
    });
  });

  it('keeps a finalized report visible while sync status reads are pending or fail (CAW-109)', async () => {
    jest.mocked(useSyncRecordsRefresh).mockImplementation(
      jest.requireActual('@/features/sync/hooks/useSyncRecordsRevision').useSyncRecordsRefresh,
    );
    const saved = createdReport(REPORT_A, SCAN_A, { authoringState: 'finalized', syncStatus: 'pending' });
    const draft = createdReport(REPORT_A, SCAN_A);
    mockFindFieldReportByScanRecordId.mockResolvedValueOnce(draft);
    mockFinalizeFieldReport.mockResolvedValue({ report: saved, status: 'finalized' });
    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() => expect(result.current.data).toEqual(draft));
    await act(async () => {
      await result.current.finalizeWithOutcome({ affectedAreaHectares: 0.5, affectedPortionPercent: 30, barangay: 'Lumbangan', farmerOrFarmOwnerName: 'Maria Santos' });
      result.current.endSending();
    });
    expect(result.current.data).toEqual(saved);
    let failRead!: (error: Error) => void;
    mockFindFieldReportByScanRecordId.mockImplementationOnce(() => new Promise((_resolve, reject) => { failRead = reject; }));
    let releaseUpload!: (value: { remoteId: string }) => void;
    let uploadStarted!: () => void;
    const started = new Promise<void>((resolve) => { uploadStarted = resolve; });
    const upload = jest.fn(() => new Promise<{ remoteId: string }>((resolve) => { releaseUpload = resolve; uploadStarted(); }));
    const repository = {
      findById: async () => ({ report: saved }),
      markSyncing: async () => { emitSyncRecordsChanged(); return 1; },
      markSynced: async () => undefined,
    };
    let send!: ReturnType<typeof syncFieldReport>;
    await act(async () => {
      send = syncFieldReport({ reportId: REPORT_A, repository: repository as never, token: 'test-token', mapMultipart: (() => ({})) as never, upload: upload as never });
      await started;
    });
    expect(result.current.data).toEqual(saved);
    await act(async () => { failRead(new Error('read unavailable')); await Promise.resolve(); });
    expect(result.current.data).toEqual(saved);
    expect(result.current.errorMessage).toBeNull();
    await act(async () => { releaseUpload({ remoteId: 'office-case-1' }); await send; });
    const delivered = { ...saved, syncStatus: 'synced' as const, remoteId: 'office-case-1' };
    mockFindFieldReportByScanRecordId.mockResolvedValueOnce(delivered);
    await act(async () => { emitSyncRecordsChanged(); });
    await waitFor(() => expect(result.current.data).toEqual(delivered));
  });

  it('shows a finalized report as unavailable after confirmed local removal without recreating it (CAW-109)', async () => {
    jest.mocked(useSyncRecordsRefresh).mockImplementation(
      jest.requireActual('@/features/sync/hooks/useSyncRecordsRevision').useSyncRecordsRefresh,
    );
    const saved = createdReport(REPORT_A, SCAN_A, { authoringState: 'finalized', syncStatus: 'synced' });
    mockFindFieldReportByScanRecordId.mockResolvedValueOnce(saved).mockResolvedValue(null);
    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() => expect(result.current.data).toEqual(saved));
    await act(async () => { emitSyncRecordsChanged(); });
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(result.current.errorMessage).toMatch(/no longer available/);
    await act(async () => { emitSyncRecordsChanged(); });
    await act(async () => { await result.current.refresh(); });
    expect(result.current.data).toBeNull();
    expect(mockCreateOrGetFieldReportDraft).not.toHaveBeenCalled();
  });

  it('does not reuse a Draft identity when the scan changes', async () => {
    mockRandomUUID.mockReset().mockReturnValueOnce(REPORT_A).mockReturnValueOnce(REPORT_B);
    const { rerender } = await renderHook(
      ({ scanRecordId }: ScanProps) => useFieldReportDraft(scanRecordId),
      { initialProps: { scanRecordId: SCAN_A } },
    );

    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    await rerender({ scanRecordId: SCAN_B });
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(2),
    );

    expect(mockCreateOrGetFieldReportDraft).toHaveBeenNthCalledWith(
      1,
      DATABASE,
      expect.objectContaining({ id: REPORT_A, scanRecordId: SCAN_A }),
    );
    expect(mockCreateOrGetFieldReportDraft).toHaveBeenNthCalledWith(
      2,
      DATABASE,
      expect.objectContaining({ id: REPORT_B, scanRecordId: SCAN_B }),
    );
  });

  it('denies a farmer access to an existing Field Report Draft', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);
    mockFindFieldReportByScanRecordId.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.errorMessage).toMatch(/Only Field Inspector/);
    expect(mockCreateOrGetFieldReportDraft).not.toHaveBeenCalled();
  });

  // Proposal (unpromoted): proves a field reporter without server capabilities (no pilot-district
  // membership) gets no inspector authoring and creates no offline draft.
  it('denies a field reporter without report:submit capability', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'field_reporter', capabilities: [] },
    } as never);
    mockFindFieldReportByScanRecordId.mockResolvedValue(null);

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.errorMessage).toMatch(/Only Field Inspector/);
    expect(mockCreateOrGetFieldReportDraft).not.toHaveBeenCalled();
  });

  it('does not create a draft when the account is demoted during the lookup', async () => {
    let resolveLookup: ((report: FieldReport | null) => void) | undefined;
    mockFindFieldReportByScanRecordId.mockReturnValue(
      new Promise<FieldReport | null>((resolve) => {
        resolveLookup = resolve;
      }),
    );

    const { result, rerender } = await renderHook(
      ({ scanRecordId }: ScanProps) => useFieldReportDraft(scanRecordId),
      { initialProps: { scanRecordId: SCAN_A } },
    );
    await waitFor(() =>
      expect(mockFindFieldReportByScanRecordId).toHaveBeenCalled(),
    );

    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);
    await rerender({ scanRecordId: SCAN_A });

    await act(async () => {
      resolveLookup?.(null);
      await Promise.resolve();
    });

    expect(mockCreateOrGetFieldReportDraft).not.toHaveBeenCalled();
    expect(result.current.data).toBeNull();
    expect(result.current.errorMessage).toMatch(/Only Field Inspector/);
  });

  it('ignores a stale refresh when the scan changes while loading', async () => {
    let resolveScanA: ((report: FieldReport | null) => void) | undefined;
    mockFindFieldReportByScanRecordId.mockImplementation(
      async (_database, scanRecordId) => {
        if (scanRecordId === SCAN_A) {
          return new Promise<FieldReport | null>((resolve) => {
            resolveScanA = resolve;
          });
        }
        return null;
      },
    );
    mockRandomUUID.mockReset().mockReturnValue(REPORT_B);

    const { result, rerender } = await renderHook(
      ({ scanRecordId }: ScanProps) => useFieldReportDraft(scanRecordId),
      { initialProps: { scanRecordId: SCAN_A } },
    );
    await waitFor(() =>
      expect(mockFindFieldReportByScanRecordId).toHaveBeenCalledWith(
        DATABASE,
        SCAN_A,
        SUBMITTER_ID,
      ),
    );

    await rerender({ scanRecordId: SCAN_B });
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    expect(result.current.data?.scanRecordId).toBe(SCAN_B);

    await act(async () => {
      resolveScanA?.(createdReport(REPORT_A, SCAN_A));
    });

    expect(result.current.data?.scanRecordId).toBe(SCAN_B);
    expect(result.current.data?.id).toBe(REPORT_B);
  });

  it('hides the previous Draft and blocks its actions while the next scan loads', async () => {
    let resolveScanB: ((report: FieldReport | null) => void) | undefined;
    mockFindFieldReportByScanRecordId.mockImplementation(
      async (_database, scanRecordId) => {
        if (scanRecordId === SCAN_A) {
          return createdReport(REPORT_A, SCAN_A);
        }
        return new Promise<FieldReport | null>((resolve) => {
          resolveScanB = resolve;
        });
      },
    );

    const { result, rerender } = await renderHook(
      ({ scanRecordId }: ScanProps) => useFieldReportDraft(scanRecordId),
      { initialProps: { scanRecordId: SCAN_A } },
    );
    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));

    await rerender({ scanRecordId: SCAN_B });
    await waitFor(() =>
      expect(mockFindFieldReportByScanRecordId).toHaveBeenLastCalledWith(
        DATABASE,
        SCAN_B,
        SUBMITTER_ID,
      ),
    );
    expect(result.current.data).toBeNull();

    let saveResult: FieldReport | null = null;
    await act(async () => {
      saveResult = await result.current.save({
        barangay: 'Lumbangan',
        farmerOrFarmOwnerName: 'Maria Santos',
      });
    });
    expect(saveResult).toBeNull();
    expect(mockSaveFieldReportDraft).not.toHaveBeenCalled();

    await act(async () => {
      resolveScanB?.(createdReport(REPORT_B, SCAN_B));
    });
    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_B));
  });

  it('flags location services off when capture reports them disabled', async () => {
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T01:04:00.000Z',
      outcome: 'unavailable',
      reason: 'location_services_disabled',
    });
    mockSaveGpsCapture.mockResolvedValue(createdReport(REPORT_A, SCAN_A));

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );

    await act(async () => {
      await result.current.captureLocation();
    });

    expect(result.current.locationServicesDisabled).toBe(true);
    expect(mockCaptureGpsLocation.mock.calls.at(-1)?.[0]).toBe(warmForegroundLocationClient);
    expect(mockSaveGpsCapture).toHaveBeenCalledWith(
      DATABASE,
      REPORT_A,
      SUBMITTER_ID,
      expect.objectContaining({
        capturedAt: '2026-08-10T01:04:00.000Z',
        outcome: 'unavailable',
        reason: 'location_services_disabled',
      }),
    );
  });

  it('does not blame location services when the reading itself is unavailable', async () => {
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T01:04:00.000Z',
      outcome: 'unavailable',
      reason: 'reading_unavailable',
    });
    mockSaveGpsCapture.mockResolvedValue(createdReport(REPORT_A, SCAN_A));

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );

    await act(async () => {
      await result.current.captureLocation();
    });

    expect(result.current.locationServicesDisabled).toBe(false);
  });

  it('clears the services-off flag once a later capture resolves', async () => {
    // The automatic capture (D5) fires once on Draft creation and consumes the
    // first reading, so queue three: auto + explicit fail, then explicit ok.
    mockCaptureGpsLocation
      .mockResolvedValueOnce({
        capturedAt: '2026-08-10T01:04:00.000Z',
        outcome: 'unavailable',
        reason: 'location_services_disabled',
      })
      .mockResolvedValueOnce({
        capturedAt: '2026-08-10T01:04:30.000Z',
        outcome: 'unavailable',
        reason: 'location_services_disabled',
      })
      .mockResolvedValueOnce({
        accuracy: 4.4,
        capturedAt: '2026-08-10T01:05:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
      });
    mockSaveGpsCapture.mockResolvedValue(createdReport(REPORT_A, SCAN_A));

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    await waitFor(() =>
      expect(result.current.capturingLocation).toBe(false),
    );

    await act(async () => {
      await result.current.captureLocation();
    });
    expect(result.current.locationServicesDisabled).toBe(true);

    await act(async () => {
      await result.current.captureLocation();
    });
    expect(result.current.locationServicesDisabled).toBe(false);
  });

  it('keeps the live capture state when a superseded reading settles', async () => {
    let resolveAbandoned!: (value: unknown) => void;
    let resolveLive!: (value: unknown) => void;
    mockCaptureGpsLocation
      .mockResolvedValueOnce({
        capturedAt: '2026-08-10T01:02:00.000Z',
        canAskAgain: false, outcome: 'permission_denied',
      })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveAbandoned = resolve;
        }) as never,
      )
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveLive = resolve;
        }) as never,
      );
    mockSaveGpsCapture.mockResolvedValue(createdReport(REPORT_A, SCAN_A));

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    await waitFor(() => expect(result.current.capturingLocation).toBe(false));

    let abandonedAttempt!: Promise<unknown>;
    await act(async () => {
      abandonedAttempt = result.current.captureLocation();
    });
    expect(result.current.capturingLocation).toBe(true);

    await act(async () => {
      result.current.cancelLocationCapture();
    });
    expect(result.current.capturingLocation).toBe(false);

    let liveAttempt!: Promise<unknown>;
    await act(async () => {
      liveAttempt = result.current.captureLocation();
    });
    expect(result.current.capturingLocation).toBe(true);

    await act(async () => {
      resolveAbandoned({
        accuracy: 4.4,
        capturedAt: '2026-08-10T01:03:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
      });
      await abandonedAttempt;
    });

    expect(result.current.capturingLocation).toBe(true);
    await act(async () => {
      expect(await result.current.captureLocation()).toBeNull();
    });
    expect(result.current.capturingLocation).toBe(true);

    await act(async () => {
      resolveLive({
        accuracy: 5,
        capturedAt: '2026-08-10T01:04:00.000Z',
        latitude: 14.07,
        longitude: 120.64,
        outcome: 'resolved',
      });
      await liveAttempt;
    });
    expect(result.current.capturingLocation).toBe(false);
  });

  it('ends the capture state when the location is recorded unavailable mid-read', async () => {
    let resolveCapture!: (value: unknown) => void;
    mockCaptureGpsLocation
      .mockResolvedValueOnce({
        capturedAt: '2026-08-10T01:02:00.000Z',
        canAskAgain: false, outcome: 'permission_denied',
      })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCapture = resolve;
        }) as never,
      );
    mockSaveGpsCapture.mockResolvedValue(createdReport(REPORT_A, SCAN_A));
    mockSetLocationUnavailable.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A, {
        locationSource: 'unavailable',
        locationUnavailableReason: 'services_unavailable',
      }),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    await waitFor(() => expect(result.current.capturingLocation).toBe(false));

    let attempt!: Promise<unknown>;
    await act(async () => {
      attempt = result.current.captureLocation();
    });
    expect(result.current.capturingLocation).toBe(true);

    await act(async () => {
      await result.current.markLocationUnavailable('services_unavailable');
    });
    expect(result.current.capturingLocation).toBe(false);

    const savesBefore = mockSaveGpsCapture.mock.calls.length;
    await act(async () => {
      resolveCapture({
        accuracy: 4.4,
        capturedAt: '2026-08-10T01:03:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
      });
      await attempt;
    });

    expect(result.current.capturingLocation).toBe(false);
    expect(mockSaveGpsCapture).toHaveBeenCalledTimes(savesBefore);
    expect(result.current.data?.locationSource).toBe('unavailable');
  });

  it('ends the capture state when an unavailable location is cleared mid-read', async () => {
    let resolveCapture!: (value: unknown) => void;
    mockFindFieldReportByScanRecordId.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A, {
        locationSource: 'unavailable',
        locationUnavailableReason: 'offline_no_map',
      }),
    );
    mockCaptureGpsLocation
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCapture = resolve;
        }) as never,
      );
    mockClearLocationUnavailable.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A, {
        locationSource: null,
        locationUnavailableReason: null,
      }),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(result.current.data?.locationSource).toBe('unavailable'),
    );

    let attempt!: Promise<unknown>;
    await act(async () => {
      attempt = result.current.captureLocation();
    });
    expect(result.current.capturingLocation).toBe(true);

    await act(async () => {
      await result.current.clearLocationUnavailable();
    });
    expect(result.current.capturingLocation).toBe(false);

    const savesBefore = mockSaveGpsCapture.mock.calls.length;
    await act(async () => {
      resolveCapture({
        accuracy: 4.4,
        capturedAt: '2026-08-10T01:03:00.000Z',
        latitude: 14.0667,
        longitude: 120.6319,
        outcome: 'resolved',
      });
      await attempt;
    });

    expect(result.current.capturingLocation).toBe(false);
    expect(mockSaveGpsCapture).toHaveBeenCalledTimes(savesBefore);
  });

  it('clears unavailable provenance through the draft action', async () => {
    mockFindFieldReportByScanRecordId.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A, {
        locationSource: 'unavailable',
        locationUnavailableReason: 'offline_no_map',
      }),
    );
    mockClearLocationUnavailable.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A, {
        locationSource: null,
        locationUnavailableReason: null,
      }),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() => expect(result.current.data?.locationSource).toBe('unavailable'));

    await act(async () => {
      await result.current.clearLocationUnavailable();
    });

    expect(mockClearLocationUnavailable).toHaveBeenCalledWith(
      DATABASE,
      REPORT_A,
      SUBMITTER_ID,
      expect.objectContaining({ updatedAt: expect.any(String) }),
    );
    expect(result.current.data?.locationSource).toBeNull();
  });

  it('blocks Draft saves while finalization is in flight', async () => {
    let resolveFinalize!: (
      result: Awaited<ReturnType<typeof finalizeFieldReport>>,
    ) => void;
    mockFinalizeFieldReport.mockImplementation(
      () =>
        new Promise<Awaited<ReturnType<typeof finalizeFieldReport>>>((resolve) => {
          resolveFinalize = resolve;
        }),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    // Let the automatic capture (D5) settle so it cannot trip the
    // `capturingLocation` guard inside `finalize`.
    await waitFor(() =>
      expect(result.current.capturingLocation).toBe(false),
    );

    let finalizePromise: Promise<FieldReport | null> | null = null;
    let saveResult: FieldReport | null = null;
    await act(async () => {
      finalizePromise = result.current.finalize({
        affectedAreaHectares: 0.5,
        affectedPortionPercent: 30,
        barangay: 'Lumbangan',
        farmerOrFarmOwnerName: 'Maria Santos',
      });
      saveResult = await result.current.save({
        barangay: 'Lumbangan',
        farmerOrFarmOwnerName: 'Maria Santos',
      });
    });

    expect(saveResult).toBeNull();
    expect(mockSaveFieldReportDraft).not.toHaveBeenCalled();

    await act(async () => {
      resolveFinalize({
        missingRequirements: [],
        report: createdReport(REPORT_A, SCAN_A),
        status: 'invalid',
      });
      await finalizePromise;
    });
  });

  it('reports a finalize refused while another finalize is in flight as busy, not failed', async () => {
    let resolveFinalize!: (
      result: Awaited<ReturnType<typeof finalizeFieldReport>>,
    ) => void;
    mockFinalizeFieldReport.mockImplementation(
      () =>
        new Promise<Awaited<ReturnType<typeof finalizeFieldReport>>>((resolve) => {
          resolveFinalize = resolve;
        }),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() =>
      expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledTimes(1),
    );
    await waitFor(() =>
      expect(result.current.capturingLocation).toBe(false),
    );

    const values = {
      affectedAreaHectares: 0.5,
      affectedPortionPercent: 30,
      barangay: 'Lumbangan',
      farmerOrFarmOwnerName: 'Maria Santos',
    };
    let first: Promise<unknown> | null = null;
    let second: unknown = null;
    await act(async () => {
      first = result.current.finalizeWithOutcome(values);
      second = await result.current.finalizeWithOutcome(values);
    });

    expect(second).toEqual({ status: 'busy' });
    expect(mockFinalizeFieldReport).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveFinalize({
        missingRequirements: [],
        report: createdReport(REPORT_A, SCAN_A),
        status: 'invalid',
      });
      await first;
    });
  });
});

describe('useFieldReportForScan', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('does not load a Field Report for a farmer', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);

    const { result } = await renderHook(() => useFieldReportForScan(SCAN_A));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data).toBeNull();
    expect(result.current.hasOtherOwnerReport).toBe(false);
    expect(mockFindFieldReportByScanRecordId).not.toHaveBeenCalled();
    expect(hasFieldReportOwnedByAnotherSubmitter).not.toHaveBeenCalled();
  });

  it('loads the Field Report for an inspector', async () => {
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'field_reporter', capabilities: ['report:submit'] },
    } as never);
    mockFindFieldReportByScanRecordId.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A),
    );
    jest.mocked(hasFieldReportOwnedByAnotherSubmitter).mockResolvedValue(false);

    const { result } = await renderHook(() => useFieldReportForScan(SCAN_A));

    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));
    expect(result.current.hasOtherOwnerReport).toBe(false);
  });
});

describe('useFieldReportDraft automatic location capture (D5)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'field_reporter', capabilities: ['report:submit'] },
    } as never);
    mockFindFieldReportByScanRecordId.mockResolvedValue(null);
    mockRandomUUID.mockReset().mockReturnValue(REPORT_A);
    mockCreateOrGetFieldReportDraft.mockImplementation(async (_database, input) =>
      createdReport(input.id, input.scanRecordId),
    );
    mockSaveGpsCapture.mockImplementation(async (_database, id) =>
      createdReport(id, SCAN_A),
    );
  });

  it('upgrades only nearby automatic readings and stops after a tapped capture or manual pin', async () => {
    const listeners: ((reading: ReturnType<typeof warmLocation.getFresh>) => void)[] = [];
    const subscribe = jest.spyOn(warmLocation, 'subscribe').mockImplementation((listener) => { listeners.push(listener); return () => undefined; });
    const fresh = jest.spyOn(warmLocation, 'getFresh');
    const capturedAt = '2026-08-10T01:02:00.000Z';
    const initial = { latitude: 14.0667, longitude: 120.6319, accuracy: 30, capturedAt, outcome: 'low_accuracy' as const };
    mockCaptureGpsLocation.mockResolvedValue(initial);
    mockSaveGpsCapture.mockImplementation(async (_db, id, _owner, input) => createdReport(id, SCAN_A, {
      locationSource: 'gps', finalLatitude: 'latitude' in input ? input.latitude : null,
      finalLongitude: 'longitude' in input ? input.longitude : null, gpsAccuracy: 'accuracy' in input ? input.accuracy : null,
      gpsOutcomeRecordedAt: input.capturedAt, gpsCaptureOutcome: input.outcome,
    }));
    jest.mocked(saveManualMapLocation).mockResolvedValue(createdReport(REPORT_A, SCAN_A, { locationSource: 'manual_map', finalLatitude: 14.07, finalLongitude: 120.64 }));
    try {
      const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
      await waitFor(() => expect(result.current.data?.gpsAccuracy).toBe(30));
      const emit = async (reading: NonNullable<ReturnType<typeof warmLocation.getFresh>>) => {
        fresh.mockReturnValue(reading);
        await act(async () => { listeners.forEach((listener) => listener(reading)); });
      };
      await emit({ latitude: 14.08, longitude: 120.65, accuracy: 4, timestamp: Date.now() });
      expect(result.current.data?.gpsAccuracy).toBe(30);
      await emit({ latitude: 14.06671, longitude: 120.63191, accuracy: 8, timestamp: Date.now() });
      await waitFor(() => expect(result.current.data?.gpsAccuracy).toBe(8));
      mockCaptureGpsLocation.mockResolvedValueOnce({ ...initial, accuracy: 4, outcome: 'resolved' });
      await act(async () => { await result.current.captureLocation(); });
      await emit({ latitude: 14.06671, longitude: 120.63191, accuracy: 3, timestamp: Date.now() });
      expect(result.current.data?.gpsAccuracy).toBe(4);
      await act(async () => { await result.current.saveManualLocation(14.07, 120.64); });
      await emit({ latitude: 14.06671, longitude: 120.63191, accuracy: 2, timestamp: Date.now() });
      expect(result.current.data?.locationSource).toBe('manual_map');
    } finally {
      subscribe.mockRestore();
      fresh.mockRestore();
    }
  });

  it('stops automatic upgrades after a manual map choice', async () => {
    const listeners: ((reading: ReturnType<typeof warmLocation.getFresh>) => void)[] = [];
    const subscribe = jest.spyOn(warmLocation, 'subscribe').mockImplementation((listener) => { listeners.push(listener); return () => undefined; });
    const reading = { latitude: 14.06671, longitude: 120.63191, accuracy: 4, timestamp: Date.now() };
    const fresh = jest.spyOn(warmLocation, 'getFresh').mockReturnValue(reading);
    mockCaptureGpsLocation.mockResolvedValue({ latitude: 14.0667, longitude: 120.6319, accuracy: 30, capturedAt: '2026-08-10T01:02:00.000Z', outcome: 'low_accuracy' });
    mockSaveGpsCapture.mockResolvedValue(createdReport(REPORT_A, SCAN_A, { locationSource: 'gps', finalLatitude: 14.0667, finalLongitude: 120.6319, gpsAccuracy: 30, gpsOutcomeRecordedAt: '2026-08-10T01:02:00.000Z' }));
    jest.mocked(saveManualMapLocation).mockResolvedValue(createdReport(REPORT_A, SCAN_A, { locationSource: 'manual_map', finalLatitude: 14.07, finalLongitude: 120.64 }));
    try {
      const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
      await waitFor(() => expect(result.current.data?.gpsAccuracy).toBe(30));
      await act(async () => { await result.current.saveManualLocation(14.07, 120.64); });
      await act(async () => { listeners.forEach((listener) => listener(reading)); });
      expect(result.current.data?.locationSource).toBe('manual_map');
      expect(mockSaveGpsCapture).toHaveBeenCalledTimes(1);
    } finally {
      subscribe.mockRestore();
      fresh.mockRestore();
    }
  });

  it('attempts one GPS reading when a brand-new Draft is created', async () => {
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T01:02:00.000Z',
      canAskAgain: false, outcome: 'permission_denied',
    });

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));

    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));
    await waitFor(() =>
      expect(mockCaptureGpsLocation).toHaveBeenCalledTimes(1),
    );
    expect(mockCaptureGpsLocation.mock.calls[0][0]).toBe(warmAutomaticLocationClient);
    expect(mockSaveGpsCapture).toHaveBeenCalledWith(
      DATABASE,
      REPORT_A,
      SUBMITTER_ID,
      expect.objectContaining({ outcome: 'permission_denied' }),
    );
  });

  it('does not auto-capture again after a refresh, and never on an existing Draft', async () => {
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T01:02:00.000Z',
      canAskAgain: false, outcome: 'permission_denied',
    });

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));

    await waitFor(() =>
      expect(mockCaptureGpsLocation).toHaveBeenCalledTimes(1),
    );
    await act(async () => {
      await result.current.refresh();
    });
    expect(mockCaptureGpsLocation).toHaveBeenCalledTimes(1);

    // An existing Draft must never trigger the automatic attempt.
    jest.clearAllMocks();
    mockFindFieldReportByScanRecordId.mockResolvedValue(
      createdReport(REPORT_A, SCAN_A),
    );
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T02:00:00.000Z',
      canAskAgain: false, outcome: 'permission_denied',
    });
    mockSaveGpsCapture.mockImplementation(async () =>
      createdReport(REPORT_A, SCAN_A),
    );
    const reopened = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() => expect(reopened.result.current.data?.id).toBe(REPORT_A));
    expect(mockCaptureGpsLocation).not.toHaveBeenCalled();
  });

  it('never overwrites a manual-map final location', async () => {
    mockFindFieldReportByScanRecordId.mockResolvedValue(null);
    mockCaptureGpsLocation.mockResolvedValue({
      capturedAt: '2026-08-10T01:02:00.000Z',
      canAskAgain: false, outcome: 'permission_denied',
    });
    mockCreateOrGetFieldReportDraft.mockImplementation(async (_database, input) =>
      createdReport(input.id, input.scanRecordId, {
        finalLatitude: 14.071,
        finalLongitude: 120.635,
        locationSource: 'manual_map',
        manualLocationSelectedAt: '2026-08-10T00:59:00.000Z',
      }),
    );

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));

    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));
    expect(mockCaptureGpsLocation).not.toHaveBeenCalled();
    expect(mockSaveGpsCapture).not.toHaveBeenCalled();
  });

  it('seeds the region defaults from the reference-data store', async () => {
    const { result } = await renderHook(() =>
      useFieldReportDraft(SCAN_A, true, {
        province: 'Batangas',
        municipality: 'Nasugbu',
      }),
    );

    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));
    expect(mockCreateOrGetFieldReportDraft).toHaveBeenCalledWith(
      DATABASE,
      expect.objectContaining({
        province: 'Batangas',
        municipality: 'Nasugbu',
      }),
    );
  });

  it('discards an existing draft and clears hook data state', async () => {
    mockFindFieldReportByScanRecordId.mockResolvedValue(createdReport(REPORT_A, SCAN_A));
    mockDeleteFieldReportDraft.mockResolvedValue(undefined);

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));

    let discarded: boolean | undefined;
    await act(async () => {
      discarded = await result.current.discardDraft();
    });

    expect(discarded).toBe(true);
    expect(mockDeleteFieldReportDraft).toHaveBeenCalledWith(DATABASE, REPORT_A, SUBMITTER_ID, {
      alsoDeleteScan: false,
    });
    expect(result.current.data).toBeNull();
  });

  it('passes the explicit opt-in to also delete the scan and photo', async () => {
    mockFindFieldReportByScanRecordId.mockResolvedValue(createdReport(REPORT_A, SCAN_A));
    mockDeleteFieldReportDraft.mockResolvedValue(undefined);

    const { result } = await renderHook(() => useFieldReportDraft(SCAN_A));
    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));

    await act(async () => {
      await result.current.discardDraft({ alsoDeleteScan: true });
    });

    expect(mockDeleteFieldReportDraft).toHaveBeenCalledWith(DATABASE, REPORT_A, SUBMITTER_ID, {
      alsoDeleteScan: true,
    });
  });

  it('hides and refuses to discard a draft after the account is demoted', async () => {
    mockFindFieldReportByScanRecordId.mockResolvedValue(createdReport(REPORT_A, SCAN_A));
    mockDeleteFieldReportDraft.mockResolvedValue(undefined);

    const { result, rerender } = await renderHook(
      ({ scanRecordId }: ScanProps) => useFieldReportDraft(scanRecordId),
      { initialProps: { scanRecordId: SCAN_A } },
    );
    await waitFor(() => expect(result.current.data?.id).toBe(REPORT_A));

    jest.mocked(useAuth).mockReturnValue({
      user: { uuid: SUBMITTER_ID, role: 'farmer' },
    } as never);
    await rerender({ scanRecordId: SCAN_A });

    expect(result.current.data).toBeNull();
    expect(result.current.errorMessage).toMatch(/Only Field Inspector/);

    let discarded: boolean | undefined;
    await act(async () => {
      discarded = await result.current.discardDraft();
    });

    expect(discarded).toBe(false);
    expect(mockDeleteFieldReportDraft).not.toHaveBeenCalled();
  });
});
