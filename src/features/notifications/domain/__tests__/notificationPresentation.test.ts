import { getNotificationPresentation } from '@/features/notifications/domain/notificationPresentation';

describe('getNotificationPresentation', () => {
  it.each([
    ['follow_up_due', 'action_needed', 'urgent', 'clock'],
    ['follow_up_reminder', 'reminder', 'normal', 'bell'],
    ['field_validation_assigned', 'action_needed', 'high', 'map-pin'],
    ['details_requested', 'action_needed', 'high', 'message-square'],
    ['new_case_submitted', 'action_needed', 'high', 'inbox'],
    ['field_validation_completed', 'action_needed', 'high', 'check-circle'],
    ['details_received', 'action_needed', 'normal', 'message-circle'],
    ['advisory_available', 'advisory', 'normal', 'feather'],
    ['office_review_completed', 'update', 'normal', 'clipboard'],
    ['field_validation_assignment_changed', 'update', 'normal', 'calendar'],
    ['field_validation_assignment_reassigned', 'update', 'low', 'user-minus'],
    ['details_request_withdrawn', 'update', 'low', 'rotate-ccw'],
    ['weekly_report_reminder', 'reminder', 'normal', 'calendar'],
  ])('maps %s', (eventType, category, priority, icon) => {
    expect(getNotificationPresentation(eventType)).toEqual({ category, priority, icon });
  });

  it('falls back to a normal update with a bell for unknown event types', () => {
    const fallback = { category: 'update', priority: 'normal', icon: 'bell' };
    expect(getNotificationPresentation('something_new')).toEqual(fallback);
    expect(getNotificationPresentation('')).toEqual(fallback);
    expect(getNotificationPresentation('toString')).toEqual(fallback);
  });

  it('lets server-sent category and priority win over the derived ones', () => {
    expect(
      getNotificationPresentation('office_review_completed', {
        category: 'action_needed',
        priority: 'urgent',
      }),
    ).toEqual({ category: 'action_needed', priority: 'urgent', icon: 'clipboard' });
    expect(
      getNotificationPresentation('follow_up_due', { category: null, priority: null }),
    ).toEqual({ category: 'action_needed', priority: 'urgent', icon: 'clock' });
  });
});
