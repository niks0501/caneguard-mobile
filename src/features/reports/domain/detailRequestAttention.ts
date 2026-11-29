import { DETAIL_REQUEST_COPY } from '@/constants/copy';
import type { DetailResponse } from '@/features/reports/data/fieldReportDetailResponseRepository';
import type { CachedDetailRequest } from '@/features/reports/domain/detailRequestTypes';

/**
 * The requests the inspector still has to answer: open on the office side and
 * with no answer saved on this phone yet. Newest first, one per report.
 */
export function selectUnansweredDetailRequests(
  requests: readonly CachedDetailRequest[],
  responses: readonly Pick<DetailResponse, 'requestUuid'>[],
): CachedDetailRequest[] {
  const answered = new Set(responses.map((response) => response.requestUuid));
  const newestFirst = requests
    .filter((request) => request.status === 'open')
    .sort((first, second) => Date.parse(second.requestedAt) - Date.parse(first.requestedAt));
  // One active request per report: an older open one is superseded, even when
  // its row has not been retired yet.
  const seenReports = new Set<string>();
  return newestFirst.filter((request) => {
    if (seenReports.has(request.reportClientId)) return false;
    seenReports.add(request.reportClientId);
    return !answered.has(request.uuid);
  });
}

/** "crop age, variety" in the order the office listed them. */
export function describeRequestedFields(request: Pick<CachedDetailRequest, 'fields'>): string {
  return request.fields.map((field) => DETAIL_REQUEST_COPY.fieldNames[field]).join(', ');
}

/** The one-line answer for a saved response: its sync state decides the wording. */
export function isRequestClosedResponse(response: Pick<DetailResponse, 'lastSyncErrorCode' | 'syncStatus'>): boolean {
  return response.syncStatus === 'synced' && response.lastSyncErrorCode === 'REQUEST_CLOSED';
}
