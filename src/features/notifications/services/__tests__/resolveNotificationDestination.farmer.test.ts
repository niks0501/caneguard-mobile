import type { CaneGuardDatabase } from '@/database/database';
import {
  notificationDestinationRoute,
  resolveNotificationDestination,
} from '@/features/notifications/services/resolveNotificationDestination';

const mockFindAssignment = jest.fn();
jest.mock('@/features/assignments/data/assignmentCacheRepository', () => ({
  findCachedFieldValidationAssignment: (...args: unknown[]) => mockFindAssignment(...args),
  findCachedFieldValidationAssignmentForCase: (...args: unknown[]) => mockFindAssignment(...args),
}));
jest.mock('@/features/reports/data/fieldReportRepository', () => ({
  findScanRecordIdForCase: jest.fn(async () => 'scan-1'),
}));
jest.mock('@/features/reports/data/fieldReportDetailRequestRepository', () => ({
  findOpenDetailRequestForCase: jest.fn(),
}));

const database = {} as CaneGuardDatabase;
const base = {
  assignmentUuid: 'assignment-1',
  caseUuid: 'case-1',
  eventType: 'advisory_available',
  id: 'n-1',
  referenceCode: 'CG-1',
};

describe('resolveNotificationDestination for a farmer', () => {
  it('routes a case target to the advice page, never to an inspector screen', async () => {
    const destination = await resolveNotificationDestination(database, 'farmer-1', base, {
      audience: 'farmer',
    });
    expect(destination).toEqual({ kind: 'farmer_advice', notificationId: 'n-1' });
    expect(notificationDestinationRoute(destination)).toEqual({
      pathname: '/farmer-advice',
      params: { id: 'n-1' },
    });
    expect(mockFindAssignment).not.toHaveBeenCalled();
  });

  it('still opens the advice page when the item carries no case', async () => {
    const destination = await resolveNotificationDestination(
      database,
      'farmer-1',
      { ...base, assignmentUuid: null, caseUuid: null },
      { audience: 'farmer' },
    );
    expect(destination.kind).toBe('farmer_advice');
  });

  it('offers an inquiry destination only when the owner-scoped action has a target (CAW-132)', async () => {
    const inquiry = { ...base, eventType: 'farmer_inquiry_reply' };
    expect(await resolveNotificationDestination(database, 'farmer-1', inquiry, { audience: 'farmer' })).toEqual({ kind: 'unavailable' });
    const destination = await resolveNotificationDestination(database, 'farmer-1', { ...inquiry, actions: [{ id: 'open_inquiry', primary: true, target: { type: 'inquiry', uuid: '8400404f-cedd-4e16-9287-9c14c1602490' } }] }, { audience: 'farmer' });
    expect(notificationDestinationRoute(destination)).toEqual({ pathname: '/farmer-requests', params: { id: '8400404f-cedd-4e16-9287-9c14c1602490' } });
  });

  it('keeps inspector resolution unchanged', async () => {
    mockFindAssignment.mockResolvedValueOnce({ id: 'assignment-1' });
    const destination = await resolveNotificationDestination(database, 'owner-1', base);
    expect(destination).toEqual({ kind: 'assignment', assignmentId: 'assignment-1' });
  });
});
