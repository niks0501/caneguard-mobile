import type { FieldValidationAssignment } from '@/features/assignments/domain/assignmentTypes';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { buildNeedsAttention } from '@/features/activity/domain/needsAttention';
import { buildMorningNote } from '@/features/activity/domain/morningNote';
import { selectUnansweredDetailRequests } from '@/features/reports/domain/detailRequestAttention';
import type { CachedDetailRequest } from '@/features/reports/domain/detailRequestTypes';

const TODAY = '2026-09-15';

function visit(id: string, targetVisitDate: string): FieldValidationAssignment {
  return {
    id,
    ownerIdentity: 'owner-1',
    reportUuid: `report-${id}`,
    reportClientUuid: `client-${id}`,
    referenceCode: `CG-${id}`,
    submitter: { uuid: 's', name: 'Ana Reporter' },
    assignee: { uuid: 'owner-1', name: 'Mara' },
    submitterIsAssignee: false,
    targetVisitDate,
    fieldValidationState: 'assigned',
    assignedAt: '2026-09-01T00:00:00.000Z',
    updatedAt: '2026-09-01T00:00:00.000Z',
    cachedAt: '2026-09-01T00:00:00.000Z',
    case: {
      barangay: 'Aga',
      province: 'Batangas',
      municipality: 'Nasugbu',
      farmerOrFarmOwnerName: 'Juan',
      affectedAreaHectares: 1,
      affectedPortionPercent: 10,
      capturedAt: '2026-08-01T00:00:00.000Z',
      observedAt: '2026-08-01T00:00:00.000Z',
      submittedAt: '2026-08-01T00:00:00.000Z',
      predictedLabel: 'rust',
      confidence: 0.9,
    },
  };
}

function detailRequest(overrides: Partial<CachedDetailRequest> = {}): CachedDetailRequest {
  return {
    answeredAt: null,
    barangay: 'Lumbangan',
    fields: ['crop_age', 'sugarcane_variety'],
    message: null,
    referenceCode: 'CG-0142',
    reportClientId: 'client-r',
    reportRemoteId: 'remote-r',
    requestedAt: '2026-09-14T00:00:00.000Z',
    status: 'open',
    uuid: 'request-1',
    ...overrides,
  };
}

function build(input: { assignments?: FieldValidationAssignment[]; detailRequests?: CachedDetailRequest[]; notifications?: MobileNotification[] }) {
  return buildNeedsAttention({
    assignments: input.assignments ?? [],
    destinations: new Map(),
    detailRequests: input.detailRequests,
    notifications: input.notifications ?? [],
    pendingUploadCount: 0,
    syncErrorMessage: null,
    today: TODAY,
  });
}

describe('detail request attention row', () => {
  it('names the count, the case and the fields, and opens the sheet', () => {
    const [item] = build({ detailRequests: [detailRequest()] }).items;
    expect(item).toMatchObject({
      kind: 'detail_request',
      title: 'Office needs 2 details',
      message: 'CG-0142 · Brgy. Lumbangan · crop age, variety',
      destination: { kind: 'detail_request', requestUuid: 'request-1' },
    });
    expect(build({ detailRequests: [detailRequest({ fields: ['cane_class'] })] }).items[0].title).toBe('Office needs 1 detail');
  });

  it('ranks after overdue visits and before ordinary visits', () => {
    const summary = build({
      assignments: [visit('ordinary', '2026-09-20'), visit('overdue', '2026-09-10')],
      detailRequests: [detailRequest()],
    });
    expect(summary.items.map((item) => item.id)).toEqual([
      'assignment-overdue',
      'detail-request-request-1',
      'assignment-ordinary',
    ]);
  });

  // Proves: overdue visits and office requests outrank a routine unread update; ordinary visits come after it.
  it('ranks overdue visits and detail requests ahead of routine notifications', () => {
    const routine = {
      id: 'n-routine', ownerIdentity: 'owner-1', eventType: 'weekly_report', title: 'Weekly report',
      message: 'Your weekly summary is ready', caseUuid: null, referenceCode: null, assignmentUuid: null,
      content: null, advisory: null, isRead: false, readAt: null,
      createdAt: '2026-09-15T00:00:00.000Z', cachedAt: '2026-09-15T00:00:00.000Z',
    } satisfies MobileNotification;
    const summary = build({
      assignments: [visit('ordinary', '2026-09-20'), visit('overdue', '2026-09-10')],
      detailRequests: [detailRequest()],
      notifications: [routine],
    });
    expect(summary.items.map((item) => item.id)).toEqual([
      'assignment-overdue',
      'detail-request-request-1',
      'notification-n-routine',
      'assignment-ordinary',
    ]);
  });

  it('does not list the request notification a second time', () => {
    const notification = {
      id: 'n-1',
      ownerIdentity: 'owner-1',
      eventType: 'details_requested',
      title: 'Details requested',
      message: 'Office needs details for CG-0142',
      caseUuid: 'remote-r',
      referenceCode: 'CG-0142',
      assignmentUuid: null,
      content: null,
      advisory: null,
      isRead: false,
      readAt: null,
      createdAt: '2026-09-14T00:00:00.000Z',
      cachedAt: '2026-09-14T00:00:00.000Z',
    } satisfies MobileNotification;
    expect(build({ detailRequests: [detailRequest()], notifications: [notification] }).items.map((item) => item.kind)).toEqual(['detail_request']);
    // With no cached request the notification still shows.
    expect(build({ notifications: [notification] }).items.map((item) => item.kind)).toEqual(['notification']);
  });

  it('leads the morning note with the request', () => {
    const note = buildMorningNote(build({ detailRequests: [detailRequest()] }).items, null);
    expect(note).toMatchObject({ action: 'details', actionLabel: 'Add details', headline: 'Office needs 2 details' });
  });
});

describe('selectUnansweredDetailRequests', () => {
  it('drops answered, ended and locally answered requests', () => {
    const requests = [
      detailRequest({ uuid: 'open' }),
      detailRequest({ uuid: 'answered-here' }),
      detailRequest({ uuid: 'withdrawn', status: 'withdrawn' }),
      detailRequest({ uuid: 'done', status: 'answered' }),
    ];
    expect(selectUnansweredDetailRequests(requests, [{ requestUuid: 'answered-here' }]).map((r) => r.uuid)).toEqual(['open']);
  });
});
