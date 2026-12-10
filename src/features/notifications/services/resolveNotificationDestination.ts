import type { CaneGuardDatabase } from '@/database/database';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { farmerInquiryRoute, isFarmerInquiryEvent } from '@/features/notifications/domain/farmerInquiryRoute';
import {
  findCachedFieldValidationAssignment,
  findCachedFieldValidationAssignmentForCase,
} from '@/features/assignments/data/assignmentCacheRepository';
import { findOpenDetailRequestForCase } from '@/features/reports/data/fieldReportDetailRequestRepository';
import { findScanRecordIdForCase } from '@/features/reports/data/fieldReportRepository';

export type NotificationDestination =
  | { kind: 'assignment'; assignmentId: string }
  | { kind: 'field_report'; scanRecordId: string }
  | { kind: 'field_survey'; surveyId: string }
  /** A farmer's read-only advice page; there is no case screen for farmers. */
  | { kind: 'farmer_advice'; notificationId: string }
  | { kind: 'farmer_inquiry'; inquiryId: string }
  /** The add-details sheet itself, for a request whose report is no longer on this phone. */
  | { kind: 'detail_request'; requestUuid: string }
  | { kind: 'unavailable' };

const DETAIL_REQUEST_EVENT_TYPES = ['details_requested', 'details_request_withdrawn'];

/**
 * Resolve where a notification can actually take an inspector on this device.
 *
 * An assignment notification is actionable only when the assignment exists in
 * this owner's local cache. Reporters can receive the same office update as an
 * assignee, so an unknown assignment UUID falls back to the owner's cached
 * office-case assignment for that case, and then to their local Field Report,
 * instead of advertising a dead assignment route. A case that was never stored
 * on this device (or was removed) resolves to `unavailable`.
 *
 * When `fetchVisitsOnMiss` is given, an unknown case downloads visits once and
 * looks again before settling on `unavailable`, so a new visit that has not been
 * downloaded yet still opens.
 */
export async function resolveNotificationDestination(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notification: Pick<
    MobileNotification,
    'assignmentUuid' | 'caseUuid' | 'referenceCode'
  > &
    Partial<Pick<MobileNotification, 'eventType' | 'id' | 'actions'>>,
  options?: { fetchVisitsOnMiss?: () => Promise<void>; audience?: 'farmer' | 'inspector' },
): Promise<NotificationDestination> {
  // Farmer inquiry destinations come only from the validated owner-scoped inbox action.
  if (options?.audience === 'farmer') {
    if (isFarmerInquiryEvent(notification.eventType)) {
      const route = farmerInquiryRoute({ eventType: notification.eventType, actions: notification.actions });
      return route ? { kind: 'farmer_inquiry', inquiryId: route.params.id } : { kind: 'unavailable' };
    }
    return notification.id
      ? { kind: 'farmer_advice', notificationId: notification.id }
      : { kind: 'unavailable' };
  }
  const destination = await lookupNotificationDestination(
    database,
    ownerIdentity,
    notification,
  );
  if (destination.kind !== 'unavailable' || !options?.fetchVisitsOnMiss) {
    return destination;
  }
  try {
    await options.fetchVisitsOnMiss();
  } catch {
    return destination;
  }
  return lookupNotificationDestination(database, ownerIdentity, notification);
}

async function lookupNotificationDestination(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notification: Pick<
    MobileNotification,
    'assignmentUuid' | 'caseUuid' | 'referenceCode'
  > &
    Partial<Pick<MobileNotification, 'eventType'>>,
): Promise<NotificationDestination> {
  if (notification.eventType && DETAIL_REQUEST_EVENT_TYPES.includes(notification.eventType)) {
    return lookupDetailRequestDestination(database, ownerIdentity, notification);
  }
  const assignmentId = notification.assignmentUuid?.trim();
  if (assignmentId) {
    const cachedAssignment = await findCachedFieldValidationAssignment(
      database,
      ownerIdentity,
      assignmentId,
    );
    if (cachedAssignment) {
      return { kind: 'assignment', assignmentId };
    }
  }

  // Office-born cases have no Field Report on this phone; their notification may
  // carry only the case, so match the cached office-case assignment by case.
  const caseAssignment = await findCachedFieldValidationAssignmentForCase(
    database,
    ownerIdentity,
    { caseUuid: notification.caseUuid, referenceCode: notification.referenceCode },
  );
  if (caseAssignment) {
    return { kind: 'assignment', assignmentId: caseAssignment.id };
  }

  const scanRecordId = await findScanRecordIdForCase(database, ownerIdentity, {
    caseUuid: notification.caseUuid,
    referenceCode: notification.referenceCode,
  });

  return scanRecordId
    ? { kind: 'field_report', scanRecordId }
    : { kind: 'unavailable' };
}

/**
 * A detail request belongs to the inspector's own report, never to a visit.
 * It opens the report; when the report was purged, an open cached request
 * opens the add-details sheet directly.
 */
async function lookupDetailRequestDestination(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  notification: Pick<MobileNotification, 'caseUuid' | 'referenceCode'> & Partial<Pick<MobileNotification, 'eventType'>>,
): Promise<NotificationDestination> {
  const scanRecordId = await findScanRecordIdForCase(database, ownerIdentity, {
    caseUuid: notification.caseUuid,
    referenceCode: notification.referenceCode,
  });
  if (scanRecordId) return { kind: 'field_report', scanRecordId };
  if (notification.eventType === 'details_requested') {
    const request = await findOpenDetailRequestForCase(database, ownerIdentity, {
      caseUuid: notification.caseUuid,
      referenceCode: notification.referenceCode,
    });
    if (request) return { kind: 'detail_request', requestUuid: request.uuid };
  }
  return { kind: 'unavailable' };
}

/** The farmer advice page for one notification. */
export function farmerAdviceRoute(notificationId: string) {
  return { pathname: '/farmer-advice' as const, params: { id: notificationId } };
}

export function notificationDestinationRoute(
  destination: NotificationDestination,
):
  | { pathname: '/farmer-advice'; params: { id: string } }
  | { pathname: '/farmer-requests'; params: { id: string } }
  | { pathname: '/field-validation'; params: { assignmentId: string } }
  | { pathname: '/field-report'; params: { scanRecordId: string } }
  | { pathname: '/field-survey'; params: { surveyId: string } }
  | { pathname: '/field-report-detail-request'; params: { requestUuid: string } }
  | null {
  if (destination.kind === 'farmer_inquiry') {
    return { pathname: '/farmer-requests', params: { id: destination.inquiryId } };
  }
  if (destination.kind === 'farmer_advice') {
    return farmerAdviceRoute(destination.notificationId);
  }
  if (destination.kind === 'assignment') {
    return {
      pathname: '/field-validation',
      params: { assignmentId: destination.assignmentId },
    };
  }
  if (destination.kind === 'field_report') {
    return {
      pathname: '/field-report',
      params: { scanRecordId: destination.scanRecordId },
    };
  }
  if (destination.kind === 'field_survey') {
    return {
      pathname: '/field-survey',
      params: { surveyId: destination.surveyId },
    };
  }
  if (destination.kind === 'detail_request') {
    return {
      pathname: '/field-report-detail-request',
      params: { requestUuid: destination.requestUuid },
    };
  }
  return null;
}
