import { and, desc, eq, ne, or } from 'drizzle-orm';

import type { CaneGuardDatabase } from '@/database/database';
import { toStorageError } from '@/database/errors';
import {
  fieldReportDetailRequests,
  fieldReports,
  type FieldReportDetailRequestRow,
} from '@/database/schema';
import {
  isDetailRequestField,
  isDetailRequestStatus,
  type CachedDetailRequest,
  type DetailRequestField,
  type DetailRequestStatus,
} from '@/features/reports/domain/detailRequestTypes';
import type { AuthorityReviewStatusUpdate } from '@/features/reports/domain/reportReviewTypes';

/** The database or an open transaction: both expose the same query builder. */
type Queryable = Pick<CaneGuardDatabase, 'select' | 'insert' | 'update'>;

/**
 * Caches each request the status feed carries. Runs inside the feed's own
 * transaction so the request and the report status land together. The report
 * place is read from the local report when it is still on the phone, so the
 * sheet can name the case after the report is purged.
 */
export function upsertDetailRequestsFromFeed(
  transaction: Queryable,
  owner: string,
  updates: readonly AuthorityReviewStatusUpdate[],
  cachedAt: string,
): number {
  let written = 0;
  for (const update of updates) {
    const request = update.detailRequest;
    if (!request) {
      written += retireSupersededRequests(transaction, owner, update, cachedAt);
      continue;
    }
    const local = transaction
      .select({ barangay: fieldReports.barangay })
      .from(fieldReports)
      .where(
        and(
          eq(fieldReports.id, update.clientUuid),
          eq(fieldReports.submitterIdentity, owner),
        ),
      )
      .get();
    const existing = transaction
      .select()
      .from(fieldReportDetailRequests)
      .where(
        and(
          eq(fieldReportDetailRequests.id, request.uuid),
          eq(fieldReportDetailRequests.ownerIdentity, owner),
        ),
      )
      .get();
    // A request never goes back to open once it has ended.
    if (existing && existing.status !== 'open' && request.status === 'open') continue;

    const values = {
      answeredAt: request.answeredAt,
      barangay: local?.barangay ?? existing?.barangay ?? null,
      cachedAt,
      fieldsJson: JSON.stringify(request.fields),
      message: request.message,
      referenceCode: update.referenceCode ?? existing?.referenceCode ?? null,
      reportClientId: update.clientUuid,
      reportRemoteId: update.remoteUuid,
      requestedAt: request.requestedAt,
      status: request.status,
    };
    transaction
      .insert(fieldReportDetailRequests)
      .values({ id: request.uuid, ownerIdentity: owner, ...values })
      .onConflictDoUpdate({ target: fieldReportDetailRequests.id, set: values })
      .run();
    // The feed projects one request per report, so an open one here supersedes
    // any other open request cached for that report (the office withdrew it
    // while the phone was offline). Its saved answer, if any, stays on the phone.
    if (request.status === 'open' && update.activeRequest === undefined) {
      transaction
        .update(fieldReportDetailRequests)
        .set({ status: 'withdrawn', cachedAt })
        .where(
          and(
            eq(fieldReportDetailRequests.ownerIdentity, owner),
            eq(fieldReportDetailRequests.reportClientId, update.clientUuid),
            eq(fieldReportDetailRequests.status, 'open'),
            ne(fieldReportDetailRequests.id, request.uuid),
          ),
        )
        .run();
    }
    written += 1;
    written += retireSupersededRequests(transaction, owner, update, cachedAt);
  }
  return written;
}

/**
 * The feed's `active_request` is the only answerable request of a case: every
 * other cached open request of it is retired, even one the phone never saw
 * change (A replaced by B, then B closed, all while offline). `detail_requests`
 * gives the terminal status; one it does not list reads as withdrawn. Rows are
 * kept, and so is any saved answer. A server that sends neither key changes nothing.
 */
function retireSupersededRequests(
  transaction: Queryable,
  owner: string,
  update: AuthorityReviewStatusUpdate,
  cachedAt: string,
): number {
  if (update.activeRequest === undefined) return 0;
  const open = transaction
    .select({ id: fieldReportDetailRequests.id })
    .from(fieldReportDetailRequests)
    .where(
      and(
        eq(fieldReportDetailRequests.ownerIdentity, owner),
        eq(fieldReportDetailRequests.status, 'open'),
        or(
          eq(fieldReportDetailRequests.reportClientId, update.clientUuid),
          eq(fieldReportDetailRequests.reportRemoteId, update.remoteUuid),
        ),
      ),
    )
    .all()
    .filter((row) => row.id !== update.activeRequest?.uuid);
  for (const row of open) {
    const listed = update.detailRequests?.find((ref) => ref.uuid === row.id)?.status;
    transaction
      .update(fieldReportDetailRequests)
      .set({ status: listed && listed !== 'open' ? listed : 'withdrawn', cachedAt })
      .where(eq(fieldReportDetailRequests.id, row.id))
      .run();
  }
  return open.length;
}

/**
 * Ends a cached request the API says is no longer open (a REQUEST_CLOSED reply
 * to an answer). Only an open request moves; the saved answer is left alone.
 */
export async function retireOpenDetailRequest(
  database: Pick<CaneGuardDatabase, 'update'>,
  ownerIdentity: string,
  requestUuid: string,
  retiredAt: string,
  endedStatus: DetailRequestStatus = 'withdrawn',
): Promise<void> {
  try {
    await database
      .update(fieldReportDetailRequests)
      .set({ status: endedStatus === 'open' ? 'withdrawn' : endedStatus, cachedAt: retiredAt })
      .where(
        and(
          eq(fieldReportDetailRequests.id, requestUuid),
          eq(fieldReportDetailRequests.ownerIdentity, ownerIdentity.trim()),
          eq(fieldReportDetailRequests.status, 'open'),
        ),
      );
  } catch (error: unknown) {
    throw toStorageError(error, 'UPDATE_FAILED', 'Retiring the office detail request failed.');
  }
}

export async function listCachedDetailRequests(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  options: { openOnly?: boolean } = {},
): Promise<CachedDetailRequest[]> {
  const owner = ownerIdentity.trim();
  try {
    const rows = await database
      .select()
      .from(fieldReportDetailRequests)
      .where(
        options.openOnly
          ? and(
              eq(fieldReportDetailRequests.ownerIdentity, owner),
              eq(fieldReportDetailRequests.status, 'open'),
            )
          : eq(fieldReportDetailRequests.ownerIdentity, owner),
      )
      .orderBy(desc(fieldReportDetailRequests.requestedAt));
    return rows.flatMap((row) => {
      const request = toCachedDetailRequest(row);
      return request ? [request] : [];
    });
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading office detail requests failed.');
  }
}

export async function findCachedDetailRequest(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  requestUuid: string,
): Promise<CachedDetailRequest | null> {
  try {
    const row = await database
      .select()
      .from(fieldReportDetailRequests)
      .where(
        and(
          eq(fieldReportDetailRequests.id, requestUuid),
          eq(fieldReportDetailRequests.ownerIdentity, ownerIdentity.trim()),
        ),
      )
      .get();
    return row ? toCachedDetailRequest(row) : null;
  } catch (error: unknown) {
    throw toStorageError(error, 'QUERY_FAILED', 'Reading the office detail request failed.');
  }
}

/** The open request for a case, matched by its report uuid or reference code. */
export async function findOpenDetailRequestForCase(
  database: CaneGuardDatabase,
  ownerIdentity: string,
  match: { caseUuid?: string | null; referenceCode?: string | null; reportClientId?: string | null },
): Promise<CachedDetailRequest | null> {
  const open = await listCachedDetailRequests(database, ownerIdentity, { openOnly: true });
  const caseUuid = match.caseUuid?.trim();
  const referenceCode = match.referenceCode?.trim();
  const reportClientId = match.reportClientId?.trim();
  return (
    open.find(
      (request) =>
        (caseUuid && request.reportRemoteId === caseUuid) ||
        (reportClientId && request.reportClientId === reportClientId) ||
        (referenceCode && request.referenceCode === referenceCode),
    ) ?? null
  );
}

export function toCachedDetailRequest(row: FieldReportDetailRequestRow): CachedDetailRequest | null {
  if (!isDetailRequestStatus(row.status)) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.fieldsJson);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const fields = parsed.filter(isDetailRequestField) as DetailRequestField[];
  if (fields.length === 0) return null;
  return {
    answeredAt: row.answeredAt,
    barangay: row.barangay,
    fields,
    message: row.message,
    referenceCode: row.referenceCode,
    reportClientId: row.reportClientId,
    reportRemoteId: row.reportRemoteId,
    requestedAt: row.requestedAt,
    status: row.status,
    uuid: row.id,
  };
}

