import {
  countNotificationsByFilter,
  filterNotifications,
} from '@/features/notifications/domain/notificationFilters';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';

function notification(id: string, eventType: string, isRead: boolean): MobileNotification {
  return {
    advisory: null,
    assignmentUuid: null,
    cachedAt: '2026-11-29T00:00:00.000Z',
    caseUuid: null,
    content: null,
    createdAt: '2026-11-29T00:00:00.000Z',
    eventType,
    id,
    isRead,
    message: 'm',
    ownerIdentity: 'owner',
    readAt: null,
    referenceCode: null,
    title: id,
  };
}

const LIST = [
  notification('todo-unread', 'follow_up_due', false),
  notification('todo-read', 'field_validation_assigned', true),
  notification('advisory-unread', 'advisory_available', false),
  notification('advisory-read', 'advisory_available', true),
  notification('update-unread', 'office_review_completed', false),
  notification('unknown-unread', 'brand_new_event', false),
];

const ids = (list: MobileNotification[]) => list.map((item) => item.id);

describe('notification filters', () => {
  it('To do is unread action-needed only', () => {
    expect(ids(filterNotifications(LIST, 'todo'))).toEqual(['todo-unread']);
  });

  it('Advisories keeps read and unread advisories', () => {
    expect(ids(filterNotifications(LIST, 'advisories'))).toEqual([
      'advisory-unread',
      'advisory-read',
    ]);
  });

  it('Unread keeps every unread update, whatever its category', () => {
    expect(ids(filterNotifications(LIST, 'unread'))).toEqual([
      'todo-unread',
      'advisory-unread',
      'update-unread',
      'unknown-unread',
    ]);
  });

  it('All keeps everything', () => {
    expect(filterNotifications(LIST, 'all')).toHaveLength(6);
  });

  it('counts each filter', () => {
    expect(countNotificationsByFilter(LIST)).toEqual({
      all: 6,
      todo: 1,
      advisories: 2,
      unread: 4,
    });
  });
});
