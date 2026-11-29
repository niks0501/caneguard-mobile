import { toFarmerNotifications } from '@/features/notifications/domain/farmerNotifications';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

function item(eventType: string, extra: Partial<MobileNotification> = {}): MobileNotification {
  return {
    advisory: null,
    assignmentUuid: 'assignment-1',
    cachedAt: '2026-08-13T12:00:00.000Z',
    caseUuid: 'case-1',
    content: null,
    createdAt: '2026-08-13T12:00:00.000Z',
    eventType,
    id: eventType,
    isRead: false,
    message: 'm',
    ownerIdentity: 'o',
    readAt: null,
    referenceCode: 'CG-1',
    title: 't',
    ...extra,
  };
}

describe('toFarmerNotifications', () => {
  it('keeps only the two farmer event types, in order', () => {
    const result = toFarmerNotifications([
      item('follow_up_due'),
      item('advisory_available'),
      item('field_validation_assigned'),
      item('office_review_completed'),
    ]);
    expect(result.map((entry) => entry.eventType)).toEqual(['advisory_available', 'office_review_completed']);
  });

  it('drops the assignment reference and assignment actions', () => {
    const [advice] = toFarmerNotifications([
      item('advisory_available', {
        actions: [
          { id: 'open_assignment', primary: false, target: { type: 'assignment', uuid: 'assignment-1' } },
          { id: 'read_advisory', primary: true, target: { type: 'case', uuid: 'case-1' } },
        ],
      }),
    ]);
    expect(advice.assignmentUuid).toBeNull();
    expect(advice.actions?.map((action) => action.id)).toEqual(['read_advisory']);
  });

  it('keeps an absent actions list absent', () => {
    expect(toFarmerNotifications([item('advisory_available')])[0].actions).toBeNull();
  });
});
