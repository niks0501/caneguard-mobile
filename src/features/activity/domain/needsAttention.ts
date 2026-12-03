import {
  DETAIL_REQUEST_COPY,
  NAMING,
  OFFICE_UPDATE_NOT_ON_PHONE,
  UNFINISHED_COPY,
} from '@/constants/copy';
import type { FieldValidationAssignment } from '@/features/assignments/domain/assignmentTypes';
import {
  assignmentDueMeta,
  bucketForVisit,
  compareVisits,
  isActiveFieldValidationAssignment,
  type TodayVisitBucket,
} from '@/features/assignments/domain/todayVisits';
import { describeRequestedFields } from '@/features/reports/domain/detailRequestAttention';
import type { CachedDetailRequest } from '@/features/reports/domain/detailRequestTypes';
import type { MobileNotification } from '@/features/notifications/domain/notificationTypes';
import { UPLOAD_FAILED_META, type SyncTone } from '@/features/sync/utils/syncStatusCopy';
import type { NotificationDestination } from '@/features/notifications/services/resolveNotificationDestination';

export type NeedsAttentionKind = 'assignment' | 'detail_request' | 'draft' | 'notification' | 'upload';

/**
 * A report, visit or plot the inspector started on this phone and has not
 * finished. `id` is the key the resume route needs: the scan record id for a
 * report, the assignment id for a visit, the boundary client id for a plot.
 */
export interface UnfinishedDraft {
  id: string;
  kind: 'report' | 'visit' | 'plot';
  place: string | null;
  updatedAt: string;
}

export interface NeedsAttentionItem {
  /** Visit urgency, set on assignment items only. */
  bucket?: TodayVisitBucket;
  destination: NotificationDestination | null;
  id: string;
  kind: NeedsAttentionKind;
  message: string;
  meta: string;
  /**
   * Where the work is (barangay): set on assignment items, and on report and
   * visit drafts.
   */
  place?: string;
  /** The case reference: set on assignment items and visit drafts. */
  referenceCode?: string;
  title: string;
  /** How loud this item may be: ordinary work whispers, overdue work is a note. */
  tone?: SyncTone;
}

export interface NeedsAttentionSummary {
  hiddenCount: number;
  items: NeedsAttentionItem[];
  total: number;
}

export const NEEDS_ATTENTION_ROW_LIMIT = 3;

/**
 * Home shows every unfinished draft, then caps the Up next rows below them and
 * hands off with a single "See all" line, so that part of the card never grows
 * into a second inbox.
 */
export const HOME_ATTENTION_ROW_LIMIT = 2;

/**
 * Whether tapping an item can lead anywhere on this device. One definition, so
 * the Home button and the Home rows never disagree about what is tappable.
 */
export function isActionableAttentionItem(item: NeedsAttentionItem): boolean {
  return Boolean(item.destination && item.destination.kind !== 'unavailable');
}

/**
 * The item the single Home button acts on: the first one that can actually be
 * opened. Null when every item is informational.
 */
export function firstActionableAttentionItem(
  items: readonly NeedsAttentionItem[],
): NeedsAttentionItem | null {
  return items.find(isActionableAttentionItem) ?? null;
}

/**
 * Build the Needs Attention block: unfinished local drafts, unread office
 * updates, active/due visits, and report upload work, ordered by
 * immediacy. The presenter caps the detailed rows and offers expansion for the
 * rest.
 */
export function buildNeedsAttention(input: {
  assignments: FieldValidationAssignment[];
  destinations: Map<string, NotificationDestination>;
  /** Open office requests with no answer saved on this phone yet. */
  detailRequests?: CachedDetailRequest[];
  drafts?: UnfinishedDraft[];
  notifications: MobileNotification[];
  pendingUploadCount: number;
  pendingReportsCount?: number;
  pendingCompletionsCount?: number;
  syncErrorMessage: string | null;
  today: string;
}): NeedsAttentionSummary {
  // Overdue visits and office requests rank ahead of routine unread updates and ordinary visits.
  const visits = assignmentItems(input);
  const overdue = visits.filter((item) => item.bucket === 'overdue');
  const ordinary = visits.filter((item) => item.bucket !== 'overdue');
  const requests = detailRequestItems(input);
  const items: NeedsAttentionItem[] = [
    ...draftItems(input),
    // Time-critical office work outranks routine updates: an overdue visit, then an open request.
    ...overdue,
    ...requests,
    ...unreadNotificationItems({
      ...input,
      // The request row already says it, so its own notification is not listed twice.
      notifications: input.notifications.filter(
        (notification) => !isCoveredByDetailRequest(notification, input.detailRequests ?? []),
      ),
    }),
    ...ordinary,
    ...uploadItems(input),
  ];

  return {
    items,
    total: items.length,
    hiddenCount: Math.max(items.length - NEEDS_ATTENTION_ROW_LIMIT, 0),
  };
}

/**
 * Unfinished drafts lead the list: they are the only work that exists solely on
 * this phone. A visit draft is listed only while its assignment is still active
 * here, so a visit already completed or removed never reappears as unfinished.
 */
function draftItems(input: {
  assignments: FieldValidationAssignment[];
  drafts?: UnfinishedDraft[];
}): NeedsAttentionItem[] {
  const activeById = new Map(
    input.assignments
      .filter((assignment) => isActiveFieldValidationAssignment(assignment))
      .map((assignment) => [assignment.id, assignment]),
  );
  return [...(input.drafts ?? [])]
    .sort(
      (first, second) =>
        Date.parse(second.updatedAt) - Date.parse(first.updatedAt) || second.id.localeCompare(first.id),
    )
    .flatMap((draft): NeedsAttentionItem[] => {
      const base = {
        id: `draft-${draft.kind}-${draft.id}`,
        kind: 'draft' as const,
        message: UNFINISHED_COPY.label,
        meta: UNFINISHED_COPY.meta,
        tone: 'whisper' as const,
      };
      if (draft.kind === 'report') {
        return [{
          ...base,
          destination: { kind: 'field_report', scanRecordId: draft.id },
          place: draft.place ?? undefined,
          title: UNFINISHED_COPY.reportLead,
        }];
      }
      if (draft.kind === 'visit') {
        const assignment = activeById.get(draft.id);
        if (!assignment) return [];
        return [{
          ...base,
          destination: { kind: 'assignment', assignmentId: assignment.id },
          place: assignment.case.barangay,
          referenceCode: assignment.referenceCode,
          title: UNFINISHED_COPY.visitLead(assignment.referenceCode),
        }];
      }
      return [{
        ...base,
        destination: { kind: 'field_survey', surveyId: draft.id },
        title: UNFINISHED_COPY.plotLead,
      }];
    });
}

function isCoveredByDetailRequest(
  notification: MobileNotification,
  requests: readonly CachedDetailRequest[],
): boolean {
  if (notification.eventType !== 'details_requested') return false;
  return requests.some(
    (request) =>
      (notification.caseUuid && request.reportRemoteId === notification.caseUuid) ||
      (notification.referenceCode && request.referenceCode === notification.referenceCode),
  );
}

/** One row per unanswered request: "Office needs 2 details", "CG-… · Brgy. … · crop age, variety". */
function detailRequestItems(input: { detailRequests?: CachedDetailRequest[] }): NeedsAttentionItem[] {
  return (input.detailRequests ?? []).map((request): NeedsAttentionItem => {
    const place = request.barangay ?? undefined;
    return {
      destination: { kind: 'detail_request', requestUuid: request.uuid },
      id: `detail-request-${request.uuid}`,
      kind: 'detail_request',
      message: [request.referenceCode, place ? `Brgy. ${place}` : null, describeRequestedFields(request)]
        .filter(Boolean)
        .join(' · '),
      meta: DETAIL_REQUEST_COPY.attentionMeta,
      place,
      referenceCode: request.referenceCode ?? undefined,
      title: DETAIL_REQUEST_COPY.attentionTitle(request.fields.length),
      tone: 'whisper',
    };
  });
}

function unreadNotificationItems(input: {
  destinations: Map<string, NotificationDestination>;
  notifications: MobileNotification[];
}): NeedsAttentionItem[] {
  return [...input.notifications]
    .filter((notification) => !notification.isRead)
    .sort(
      (first, second) =>
        Date.parse(second.createdAt ?? '') - Date.parse(first.createdAt ?? '') ||
        second.id.localeCompare(first.id),
    )
    .map((notification) => {
      const destination = input.destinations.get(notification.id) ?? {
        kind: 'unavailable' as const,
      };
      return {
        destination,
        id: `notification-${notification.id}`,
        kind: 'notification' as const,
        message: notification.message,
        meta:
          destination.kind === 'unavailable'
            ? OFFICE_UPDATE_NOT_ON_PHONE
            : notification.referenceCode ?? 'Case activity',
        title: notification.title,
        tone: 'whisper' as const,
      };
    });
}

function assignmentItems(input: {
  assignments: FieldValidationAssignment[];
  today: string;
}): NeedsAttentionItem[] {
  return input.assignments
    .filter((assignment) =>
      isActiveFieldValidationAssignment(assignment),
    )
    .sort(compareVisits)
    .map((assignment): NeedsAttentionItem => {
      const bucket = bucketForVisit(assignment, input.today);
      return {
        bucket,
        destination: { kind: 'assignment' as const, assignmentId: assignment.id },
        id: `assignment-${assignment.id}`,
        kind: 'assignment' as const,
        message: `${assignment.case.barangay} · submitted by ${assignment.submitter.name}`,
        meta: assignmentDueMeta(assignment, input.today),
        place: assignment.case.barangay,
        referenceCode: assignment.referenceCode,
        title: `${NAMING.visit} for ${assignment.referenceCode}`,
        tone: bucket === 'overdue' ? 'note' : 'whisper',
      };
    });
}

function uploadItems(input: {
  pendingUploadCount: number;
  pendingReportsCount?: number;
  pendingCompletionsCount?: number;
  syncErrorMessage: string | null;
}): NeedsAttentionItem[] {
  if (input.pendingUploadCount <= 0) {
    return [];
  }
  const failed = Boolean(input.syncErrorMessage);
  const reportsCount = input.pendingReportsCount ?? input.pendingUploadCount;
  const completionsCount = input.pendingCompletionsCount ?? 0;
  let nounPhrase = `${input.pendingUploadCount} ${input.pendingUploadCount === 1 ? 'report' : 'reports'}`;
  if (completionsCount > 0 && reportsCount === 0) {
    nounPhrase = `${completionsCount} ${completionsCount === 1 ? 'visit' : 'visits'}`;
  } else if (completionsCount > 0 && reportsCount > 0) {
    nounPhrase = `${input.pendingUploadCount} ${input.pendingUploadCount === 1 ? 'item' : 'items'}`;
  }
  return [
    {
      destination: null,
      id: 'upload-pending',
      kind: 'upload',
      message: failed
        ? input.syncErrorMessage ??
          'Some items could not be sent yet. They stay saved on this device.'
        : completionsCount > 0 && reportsCount === 0
          ? 'Completed visits saved on this device are waiting to send.'
          : 'Reports saved on this device are waiting to send.',
      meta: failed ? UPLOAD_FAILED_META : 'Waiting to send',
      title: `${nounPhrase} waiting to send`,
      tone: failed ? 'note' : 'whisper',
    },
  ];
}
