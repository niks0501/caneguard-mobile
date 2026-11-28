import {
  findCachedFieldValidationAssignment,
  findCachedFieldValidationAssignmentForCase,
} from '@/features/assignments/data/assignmentCacheRepository';
import { findOpenDetailRequestForCase } from '@/features/reports/data/fieldReportDetailRequestRepository';
import { findScanRecordIdForCase } from '@/features/reports/data/fieldReportRepository';
import {
  notificationDestinationRoute,
  resolveNotificationDestination,
} from '@/features/notifications/services/resolveNotificationDestination';

jest.mock('@/features/assignments/data/assignmentCacheRepository', () => ({
  findCachedFieldValidationAssignment: jest.fn(),
  findCachedFieldValidationAssignmentForCase: jest.fn(),
}));
jest.mock('@/features/reports/data/fieldReportRepository', () => ({
  findScanRecordIdForCase: jest.fn(),
}));

jest.mock('@/features/reports/data/fieldReportDetailRequestRepository', () => ({
  findOpenDetailRequestForCase: jest.fn(),
}));

const findOpenRequest = jest.mocked(findOpenDetailRequestForCase);
const findAssignment = jest.mocked(findCachedFieldValidationAssignment);
const findByCase = jest.mocked(findCachedFieldValidationAssignmentForCase);
const findLocal = jest.mocked(findScanRecordIdForCase);
const database = {} as never;

describe('resolveNotificationDestination', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findAssignment.mockResolvedValue({} as never);
    findByCase.mockResolvedValue(null);
  });

  // Intent: a notification for an office-born case opens its cached office card even without an assignment id.
  it('opens the cached office-case assignment matched by case', async () => {
    findByCase.mockResolvedValue({ id: 'assignment-9' } as never);
    await expect(
      resolveNotificationDestination(database, 'owner-1', {
        assignmentUuid: null,
        caseUuid: 'case-1',
        referenceCode: 'CG-2026-0009',
      }),
    ).resolves.toEqual({ kind: 'assignment', assignmentId: 'assignment-9' });
    expect(findLocal).not.toHaveBeenCalled();
  });

  // Intent: an update for a case not on the phone fetches visits once, then opens the visit that arrived.
  it('fetches visits once for an unknown case and opens the visit that arrives', async () => {
    findByCase.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'assignment-7' } as never);
    findLocal.mockResolvedValue(null);
    const fetchVisitsOnMiss = jest.fn(async () => undefined);

    await expect(
      resolveNotificationDestination(
        database,
        'owner-1',
        { assignmentUuid: null, caseUuid: 'case-7', referenceCode: 'CG-2026-0007' },
        { fetchVisitsOnMiss },
      ),
    ).resolves.toEqual({ kind: 'assignment', assignmentId: 'assignment-7' });
    expect(fetchVisitsOnMiss).toHaveBeenCalledTimes(1);
  });

  // Intent: when the visit still is not there after the one fetch, the answer stays unavailable.
  it('falls back to unavailable after one fetch finds nothing', async () => {
    findLocal.mockResolvedValue(null);
    const fetchVisitsOnMiss = jest.fn(async () => undefined);

    await expect(
      resolveNotificationDestination(
        database,
        'owner-1',
        { assignmentUuid: null, caseUuid: 'case-8', referenceCode: null },
        { fetchVisitsOnMiss },
      ),
    ).resolves.toEqual({ kind: 'unavailable' });
    expect(fetchVisitsOnMiss).toHaveBeenCalledTimes(1);
  });

  it('prefers a cached owner assignment without touching local reports', async () => {
    await expect(
      resolveNotificationDestination(database, 'owner-1', {
        assignmentUuid: 'assignment-1',
        caseUuid: 'case-1',
        referenceCode: 'CG-2026-0001',
      }),
    ).resolves.toEqual({ kind: 'assignment', assignmentId: 'assignment-1' });
    expect(findAssignment).toHaveBeenCalledWith(database, 'owner-1', 'assignment-1');
    expect(findLocal).not.toHaveBeenCalled();
  });

  it('falls back to the owner-scoped local report when an assignment is not cached', async () => {
    findAssignment.mockResolvedValue(null);
    findLocal.mockResolvedValue('scan-1');

    await expect(
      resolveNotificationDestination(database, 'owner-1', {
        assignmentUuid: 'assignment-1',
        caseUuid: 'case-1',
        referenceCode: null,
      }),
    ).resolves.toEqual({ kind: 'field_report', scanRecordId: 'scan-1' });
    expect(findLocal).toHaveBeenCalledWith(database, 'owner-1', {
      caseUuid: 'case-1',
      referenceCode: null,
    });
  });

  it('resolves a case notification to the owner-scoped local report', async () => {
    findLocal.mockResolvedValue('scan-1');

    await expect(
      resolveNotificationDestination(database, 'owner-1', {
        assignmentUuid: null,
        caseUuid: 'case-1',
        referenceCode: null,
      }),
    ).resolves.toEqual({ kind: 'field_report', scanRecordId: 'scan-1' });
    expect(findLocal).toHaveBeenCalledWith(database, 'owner-1', {
      caseUuid: 'case-1',
      referenceCode: null,
    });
  });

  it('reports an unavailable destination when the case is not on this device', async () => {
    findAssignment.mockResolvedValue(null);
    findLocal.mockResolvedValue(null);

    await expect(
      resolveNotificationDestination(database, 'owner-1', {
        assignmentUuid: null,
        caseUuid: 'case-1',
        referenceCode: 'CG-2026-0001',
      }),
    ).resolves.toEqual({ kind: 'unavailable' });
  });
});

describe('detail request notifications', () => {
  const notification = {
    assignmentUuid: null,
    caseUuid: 'case-1',
    eventType: 'details_requested',
    referenceCode: 'CG-0142',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    findByCase.mockResolvedValue({ id: 'assignment-9' } as never);
  });

  // Intent: the request belongs to the inspector's own report, never to a visit on the same case.
  it('opens the report, not a visit for the same case', async () => {
    findLocal.mockResolvedValue('scan-1');
    await expect(resolveNotificationDestination(database, 'owner-1', notification)).resolves.toEqual({
      kind: 'field_report',
      scanRecordId: 'scan-1',
    });
    expect(findByCase).not.toHaveBeenCalled();
  });

  // Intent: after the 90-day purge the cached open request still opens the sheet.
  it('opens the sheet from the cached request when the report was purged', async () => {
    findLocal.mockResolvedValue(null);
    findOpenRequest.mockResolvedValue({ uuid: 'request-1' } as never);
    await expect(resolveNotificationDestination(database, 'owner-1', notification)).resolves.toEqual({
      kind: 'detail_request',
      requestUuid: 'request-1',
    });
    expect(findOpenRequest).toHaveBeenCalledWith(database, 'owner-1', { caseUuid: 'case-1', referenceCode: 'CG-0142' });
  });

  it('has nothing to open for a withdrawn request whose report is gone', async () => {
    findLocal.mockResolvedValue(null);
    await expect(
      resolveNotificationDestination(database, 'owner-1', { ...notification, eventType: 'details_request_withdrawn' }),
    ).resolves.toEqual({ kind: 'unavailable' });
    expect(findOpenRequest).not.toHaveBeenCalled();
  });
});

describe('notificationDestinationRoute', () => {
  it('opens the add-details sheet for a cached request', () => {
    expect(notificationDestinationRoute({ kind: 'detail_request', requestUuid: 'r-1' })).toEqual({
      pathname: '/field-report-detail-request',
      params: { requestUuid: 'r-1' },
    });
  });

  it('maps each destination to its owner-safe route', () => {
    expect(
      notificationDestinationRoute({ kind: 'assignment', assignmentId: 'a-1' }),
    ).toEqual({ pathname: '/field-validation', params: { assignmentId: 'a-1' } });
    expect(
      notificationDestinationRoute({ kind: 'field_report', scanRecordId: 's-1' }),
    ).toEqual({ pathname: '/field-report', params: { scanRecordId: 's-1' } });
    expect(notificationDestinationRoute({ kind: 'unavailable' })).toBeNull();
  });
});
