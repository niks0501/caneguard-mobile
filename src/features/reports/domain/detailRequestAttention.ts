import { DETAIL_REQUEST_COPY } from '@/constants/copy';
import type { DetailResponse } from '@/features/reports/data/fieldReportDetailResponseRepository';
import type { CachedDetailRequest } from '@/features/reports/domain/detailRequestTypes';

/**
 * The requests the inspector still has to answer: open on the office side and
 * with no answer saved on this phone yet. Newest first.
 */
export function selectUnansweredDetailRequests(
  requests: readonly CachedDetailRequest[],
  responses: readonly Pick<DetailResponse, 'requestUuid'>[],
): CachedDetailRequest[] {
  const answered = new Set(responses.map((response) => response.requestUuid));
  return requests
    .filter((request) => request.status === 'open' && !answered.has(request.uuid))
    .sort((first, second) => Date.parse(second.requestedAt) - Date.parse(first.requestedAt));
}

/** "crop age, variety" in the order the office listed them. */
export function describeRequestedFields(request: Pick<CachedDetailRequest, 'fields'>): string {
  return request.fields.map((field) => DETAIL_REQUEST_COPY.fieldNames[field]).join(', ');
}

/** The one-line answer for a saved response: its sync state decides the wording. */
export function isRequestClosedResponse(response: Pick<DetailResponse, 'lastSyncErrorCode' | 'syncStatus'>): boolean {
  return response.syncStatus === 'synced' && response.lastSyncErrorCode === 'REQUEST_CLOSED';
}
