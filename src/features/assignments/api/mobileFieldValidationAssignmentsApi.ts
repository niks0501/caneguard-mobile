import { apiBaseUrl } from '@/config/env';
import { ApiHttpError, apiRequest, buildApiUrl } from '@/features/shared/api/apiClient';
import {
  FIELD_VALIDATION_ASSIGNMENT_STATES,
  FIELD_VALIDATION_FOLLOW_UP_OUTCOMES,
  type FieldValidationAssignmentState,
  type FieldValidationFollowUpOutcome,
} from '@/database/schema';
import {
  UNKNOWN_PREDICTED_LABEL,
  type FieldValidationAssignmentUpdate,
  type OfficeAerialCheck,
  type OfficeAerialCheckMedia,
  type OfficeCase,
} from '@/features/assignments/domain/assignmentTypes';
import {
  DEFAULT_ROUND_NUMBER,
  normalizeRoundPurpose,
  type AdvisoryContext,
  type PriorRound,
} from '@/features/assignments/domain/followUpRound';
import type { PreviousVisitContext } from '@/features/assignments/domain/previousVisit';
import {
  envelopeExpectedRows,
  envelopePageLimit,
  type SyncEnvelope,
  type SyncFeedSummary,
  parseSyncEnvelope,
  SyncEnvelopeFieldError,
} from '@/features/sync/api/syncEnvelope';
import { isModelLabel } from '@/features/detection/constants/modelContract';

const ASSIGNMENT_PATH = '/api/v1/mobile/assignments';
/**
 * Contract v2 request capability: the office delivers an assignment whose case has
 * no AI scan only when the feed request carries `supports=no_ai_scan`.
 */
const NO_AI_SCAN_REQUEST_CAPABILITY = 'no_ai_scan';
export const ASSIGNMENT_PAGE_SIZE = 100;
/** The most assignments one download asks for; the server honours at most 300. */
export const ASSIGNMENT_WORK_SET_CAP = 300;
const PAGE_SIZE = ASSIGNMENT_PAGE_SIZE;
/** Ceiling for servers that do not report sync.total; a reported total replaces it. */
const MAX_PAGES = 500;
const MAX_RESTARTS = 2;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export interface MobileFieldValidationAssignmentsResult {
  syncBefore: string;
  assignments: FieldValidationAssignmentUpdate[];
  /** Records dropped because their vocabulary (field_validation_state) is unknown to this build. */
  skippedCount: number;
  sync: AssignmentSyncSummary;
  /** Pages this download requested; zero when the server answered unchanged. */
  pageCount: number;
}

export type AssignmentSyncSummary = SyncFeedSummary;

export type MobileFieldValidationAssignmentsErrorCode =
  | 'AUTH_REQUIRED'
  | 'CAPABILITY_UNAVAILABLE'
  | 'MALFORMED_RESPONSE'
  | 'NETWORK'
  | 'ORIGIN_MISMATCH'
  | 'SYNC_RESTART'
  | 'TIMEOUT';

export class MobileFieldValidationAssignmentsApiError extends Error {
  readonly code: MobileFieldValidationAssignmentsErrorCode;
  readonly status: number | null;
  readonly retryAfterMs: number | null;

  constructor(
    code: MobileFieldValidationAssignmentsErrorCode,
    message: string,
    status: number | null = null,
    retryAfterMs: number | null = null,
  ) {
    super(message);
    this.name = 'MobileFieldValidationAssignmentsApiError';
    this.code = code;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export async function fetchAllMobileFieldValidationAssignments(options: {
  token: string;
  updatedAfter?: string | null;
  /** The version of the last complete download; an unchanged work set then costs one request. */
  since?: string | null;
}): Promise<MobileFieldValidationAssignmentsResult> {
  let since = options.since ?? null;
  for (let restarts = 0; ; restarts += 1) {
    try {
      return await downloadAssignments({ ...options, since });
    } catch (error: unknown) {
      if (!isSyncRestart(error)) throw error;
      if (restarts >= MAX_RESTARTS) {
        throw new MobileFieldValidationAssignmentsApiError(
          'NETWORK',
          'The visit set kept changing during the download.',
          409,
        );
      }
      // A partial download is discarded; the retry asks for the full set.
      since = null;
    }
  }
}

async function downloadAssignments(options: {
  token: string;
  updatedAfter?: string | null;
  since: string | null;
}): Promise<MobileFieldValidationAssignmentsResult> {
  const initialPath = buildInitialPath(options.updatedAfter, options.since);
  const visited = new Set<string>();
  const identities: AssignmentIdentityIndex = { ids: new Set() };
  const assignments: FieldValidationAssignmentUpdate[] = [];
  let skippedCount = 0;
  let path: string | null = initialPath;
  let syncBefore: string | null = null;
  let sync: SyncEnvelope | null = null;
  let pagesRequested = 0;
  let pageLimit = 1;

  for (let pageNumber = 0; path; pageNumber += 1) {
    if (pageNumber >= pageLimit || visited.has(path)) {
      throw new MobileFieldValidationAssignmentsApiError(
        'MALFORMED_RESPONSE',
        'The visit list pagination did not complete safely.',
      );
    }
    visited.add(path);

    const page = await requestPage(path, options.token, identities);
    pagesRequested += 1;
    if (syncBefore && page.syncBefore !== syncBefore) {
      throw new MobileFieldValidationAssignmentsApiError(
        'MALFORMED_RESPONSE',
        'The visit list checkpoint changed during pagination.',
      );
    }
    syncBefore ??= page.syncBefore;
    if (!sync) {
      sync = page.sync;
      // The reported total tells how many pages the download needs; it replaces the fixed ceiling.
      pageLimit = envelopePageLimit(
        sync,
        PAGE_SIZE,
        MAX_PAGES,
        ASSIGNMENT_WORK_SET_CAP,
      );
    } else if (page.sync.version !== sync.version || page.sync.total !== sync.total) {
      throw new MobileFieldValidationAssignmentsApiError(
        'MALFORMED_RESPONSE',
        'The visit list version changed during pagination.',
      );
    }
    assignments.push(...page.assignments);
    skippedCount += page.skippedCount;

    if (page.nextPath) {
      assertContinuationCheckpoint(page.nextPath, syncBefore);
    }
    path = page.nextPath;
  }

  if (!syncBefore || !sync) {
    throw new MobileFieldValidationAssignmentsApiError(
      'MALFORMED_RESPONSE',
      'The visit list did not provide a server checkpoint.',
    );
  }

  const received = assignments.length + skippedCount;
  if (sync.unchanged) {
    if (received > 0 || !options.since || sync.version !== options.since) {
      throw new MobileFieldValidationAssignmentsApiError(
        'MALFORMED_RESPONSE',
        'The visit list unchanged answer was inconsistent.',
      );
    }
    return {
      syncBefore,
      assignments,
      skippedCount,
      sync: { version: sync.version, total: sync.total ?? 0, truncated: sync.truncated, unchanged: true },
      pageCount: 0,
    };
  }

  if (sync.total !== null) {
    const expectedRows = envelopeExpectedRows(sync, ASSIGNMENT_WORK_SET_CAP);
    if (received !== expectedRows || pagesRequested !== pageLimit) {
      throw new MobileFieldValidationAssignmentsApiError(
        'MALFORMED_RESPONSE',
        'The visit list did not deliver the rows its total promised.',
      );
    }
  }

  return {
    syncBefore,
    assignments,
    skippedCount,
    sync: {
      version: sync.version,
      total: sync.total ?? received,
      truncated: sync.truncated,
      unchanged: false,
    },
    pageCount: pagesRequested,
  };
}

function isSyncRestart(error: unknown): boolean {
  return (
    error instanceof MobileFieldValidationAssignmentsApiError &&
    error.status === 409 &&
    error.code === 'SYNC_RESTART'
  );
}

async function requestPage(
  path: string,
  token: string,
  identities: AssignmentIdentityIndex,
): Promise<{
  nextPath: string | null;
  syncBefore: string;
  sync: SyncEnvelope;
  assignments: FieldValidationAssignmentUpdate[];
  skippedCount: number;
}> {
  let body: unknown;
  try {
    body = await apiRequest<unknown>(path, { token, timeoutMs: 20_000 });
  } catch (error: unknown) {
    throw mapApiError(error);
  }

  try {
    return parsePage(body, identities);
  } catch (error: unknown) {
    if (error instanceof MobileFieldValidationAssignmentsApiError) throw error;
    throw new MobileFieldValidationAssignmentsApiError(
      'MALFORMED_RESPONSE',
      'The visit list response was invalid.',
    );
  }
}

function parsePage(body: unknown, identities: AssignmentIdentityIndex): {
  nextPath: string | null;
  syncBefore: string;
  sync: SyncEnvelope;
  assignments: FieldValidationAssignmentUpdate[];
  skippedCount: number;
} {
  if (!isRecord(body) || !Array.isArray(body.data) || !isRecord(body.links)) {
    throw new MobileFieldValidationAssignmentsApiError(
      'MALFORMED_RESPONSE',
      'The visit list page is incomplete.',
    );
  }
  const sync = isRecord(body.sync) ? body.sync : null;
  const syncBefore = requireTimestamp(sync?.before, 'sync.before');
  const rawNext = body.links.next;
  if (rawNext !== null && typeof rawNext !== 'string') {
    throw new MobileFieldValidationAssignmentsApiError(
      'MALFORMED_RESPONSE',
      'The visit list continuation is invalid.',
    );
  }

  const assignments: FieldValidationAssignmentUpdate[] = [];
  let skippedCount = 0;
  body.data.forEach((item, index) => {
    try {
      const assignment = parseAssignment(item, identities);
      if (assignment) assignments.push(assignment);
      else skippedCount += 1;
    } catch (error: unknown) {
      throw withItemReference(error, item, index);
    }
  });

  return {
    nextPath: rawNext === null ? null : toSafeContinuationPath(rawNext),
    syncBefore,
    sync: parseSync(sync),
    assignments,
    skippedCount,
  };
}

/** Names the failing record so a broken identity is traceable to one item. */
function withItemReference(error: unknown, item: unknown, index: number): unknown {
  if (
    !(error instanceof MobileFieldValidationAssignmentsApiError) ||
    error.code !== 'MALFORMED_RESPONSE'
  ) {
    return error;
  }
  const reference =
    isRecord(item) && typeof item.reference_code === 'string' && item.reference_code.trim()
      ? `reference ${item.reference_code}`
      : `index ${index}`;
  return new MobileFieldValidationAssignmentsApiError(
    'MALFORMED_RESPONSE',
    `${error.message} (record ${reference})`,
    error.status,
  );
}

/** Returns null when the record is skipped for an unknown field_validation_state. */
function parseAssignment(
  value: unknown,
  identities: AssignmentIdentityIndex,
): FieldValidationAssignmentUpdate | null {
  if (!isRecord(value)) throw malformed('visit item');
  const id = requireUuid(value.uuid, 'uuid');
  const reportUuid = requireUuid(value.report_uuid, 'report_uuid');
  const reportClientUuid = requireUuid(value.report_client_uuid, 'report_client_uuid');
  const referenceCode = requireString(value.reference_code, 'reference_code');
  registerIdentity(identities, id);
  const submitter = parsePerson(value.submitter, 'submitter');
  const assignee = parsePerson(value.assignee, 'assignee');
  const targetVisitDate = parseDate(value.target_visit_date, 'target_visit_date');
  const fieldValidationState = parseAssignmentState(value.field_validation_state);
  const assignedAt = requireTimestamp(value.assigned_at, 'assigned_at');
  const updatedAt = requireTimestamp(value.updated_at, 'updated_at');
  const rawCase = isRecord(value.case) ? value.case : null;
  if (!rawCase) throw malformed('case');

  const update = {
    id,
    reportUuid,
    reportClientUuid,
    referenceCode,
    submitter,
    assignee,
    submitterIsAssignee: requireBoolean(value.submitter_is_assignee, 'submitter_is_assignee'),
    targetVisitDate,
    assignedAt,
    updatedAt,
    roundNumber: parseRoundNumber(value.round_number),
    purpose: normalizeRoundPurpose(value.purpose),
    advisoryContext: parseAdvisoryContext(value.advisory_context),
    priorRounds: parsePriorRounds(value.prior_rounds),
    case: {
      barangay: requireString(rawCase.barangay, 'case.barangay'),
      province: optionalString(rawCase.province, 'case.province'),
      municipality: optionalString(rawCase.municipality, 'case.municipality'),
      farmerOrFarmOwnerName: optionalString(
        rawCase.farmer_or_farm_owner_name,
        'case.farmer_or_farm_owner_name',
      ),
      affectedAreaHectares: optionalNumber(
        rawCase.affected_area_hectares,
        'case.affected_area_hectares',
        0,
      ),
      affectedPortionPercent: optionalNumber(
        rawCase.affected_portion_percent,
        'case.affected_portion_percent',
        0,
        100,
      ),
      capturedAt: requireTimestamp(rawCase.captured_at, 'case.captured_at'),
      observedAt: optionalTimestamp(rawCase.observed_at, 'case.observed_at'),
      submittedAt: requireTimestamp(rawCase.submitted_at, 'case.submitted_at'),
      ...parseAiFields(rawCase),
    },
    previousVisit: parsePreviousVisit(value.previous_visit),
    officeCase: parseOfficeCase(rawCase),
    aerialCheck: parseAerialCheck(value.aerial_check),
  };
  // Vocabulary is filtered only after identity and the whole record shape validated.
  if (fieldValidationState === null) return null;
  return { ...update, fieldValidationState };
}

/**
 * Only office-born cases carry the projection. A field-born row (no origin, or
 * an origin this build does not know) stays exactly as before; an office row
 * whose projection is malformed fails loudly so the item is named.
 */
function parseOfficeCase(rawCase: Record<string, unknown>): OfficeCase | null {
  if (rawCase.origin !== 'office') return null;
  const status = rawCase.status;
  const concern = rawCase.reporter_concern;
  if (!isRecord(status)) throw malformed('case.status');
  if (!isRecord(concern)) throw malformed('case.reporter_concern');
  const photo = rawCase.photo;
  if (photo !== undefined && photo !== null && !isRecord(photo)) throw malformed('case.photo');
  return {
    version: requireNumber(rawCase.version, 'case.version', 0, Number.MAX_SAFE_INTEGER),
    status: {
      workflowStatus: requireString(status.workflow_status, 'case.status.workflow_status'),
      caseState: requireString(status.case_state, 'case.status.case_state'),
      reviewStatus: requireString(status.review_status, 'case.status.review_status'),
      updatedAt: requireTimestamp(status.updated_at, 'case.status.updated_at'),
    },
    reporterConcern: {
      suspectedCondition: optionalString(concern.suspected_condition, 'case.reporter_concern.suspected_condition'),
      observationText: optionalString(concern.observation_text, 'case.reporter_concern.observation_text'),
    },
    // The url the server sends is ignored: the phone builds the guarded route itself.
    photo: isRecord(photo)
      ? {
          contentType: requireString(photo.content_type, 'case.photo.content_type'),
          bytes: requireNumber(photo.bytes, 'case.photo.bytes', 0, Number.MAX_SAFE_INTEGER),
        }
      : null,
  };
}

function parsePreviousVisit(value: unknown): PreviousVisitContext | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw malformed('previous_visit');
  return {
    referenceCode: requireString(value.reference_code, 'previous_visit.reference_code'),
    visitedAt: requireTimestamp(value.visited_at, 'previous_visit.visited_at'),
    reporterSuspectedCondition: optionalString(
      value.reporter_suspected_condition,
      'previous_visit.reporter_suspected_condition',
    ),
    authorityClassifiedCondition: optionalString(
      value.authority_classified_condition,
      'previous_visit.authority_classified_condition',
    ),
    actionTaken: requireString(value.action_taken, 'previous_visit.action_taken'),
    followUpOutcome: parseFollowUpOutcome(value.follow_up_outcome),
    fieldObservation: optionalString(value.field_observation, 'previous_visit.field_observation'),
    fieldFinding: optionalString(value.field_finding, 'previous_visit.field_finding'),
    freshPhotoAvailable: requireBoolean(
      value.fresh_photo_available,
      'previous_visit.fresh_photo_available',
    ),
    // Field-born rows never carry a photo key; keep their parsed shape unchanged.
    ...(value.photo === undefined ? {} : { photo: parsePreviousVisitPhoto(value.photo) }),
  };
}

/** Additive field: an older server omits it, which reads as the first round. */
function parseRoundNumber(value: unknown): number {
  if (value === undefined || value === null) return DEFAULT_ROUND_NUMBER;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw malformed('round_number');
  }
  return value;
}

/** Null when absent: a round without a triggering advisory carries no context. */
function parseAdvisoryContext(value: unknown): AdvisoryContext | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw malformed('advisory_context');
  return {
    actionTaken: tolerantString(value.action_taken, 'advisory_context.action_taken'),
    title: tolerantString(value.title, 'advisory_context.title'),
    content: tolerantString(value.content, 'advisory_context.content'),
    reviewerNotes: tolerantString(value.reviewer_notes, 'advisory_context.reviewer_notes'),
    sentAt: tolerantTimestamp(value.sent_at, 'advisory_context.sent_at'),
  };
}

function parsePriorRounds(value: unknown): PriorRound[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw malformed('prior_rounds');
  return value.map((item, index) => {
    const field = `prior_rounds[${index}]`;
    if (!isRecord(item)) throw malformed(field);
    return {
      uuid: requireUuid(item.uuid, `${field}.uuid`),
      roundNumber: parseRoundNumber(item.round_number ?? DEFAULT_ROUND_NUMBER),
      purpose: normalizeRoundPurpose(item.purpose),
      inspectorName: tolerantString(item.inspector_name, `${field}.inspector_name`),
      visitedAt: requireTimestamp(item.visited_at, `${field}.visited_at`),
      followUpOutcome: parseFollowUpOutcome(item.follow_up_outcome ?? null),
      fieldObservation: tolerantString(item.field_observation, `${field}.field_observation`),
      fieldFinding: tolerantString(item.field_finding, `${field}.field_finding`),
      freshPhotoAvailable: item.fresh_photo_available === true,
    };
  });
}

function tolerantString(value: unknown, field: string): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw malformed(field);
  return value;
}

function tolerantTimestamp(value: unknown, field: string): string | null {
  const text = tolerantString(value, field);
  return text !== null && Number.isNaN(Date.parse(text)) ? null : text;
}

function parsePreviousVisitPhoto(value: unknown): PreviousVisitContext['photo'] {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw malformed('previous_visit.photo');
  return {
    contentType: optionalString(value.content_type, 'previous_visit.photo.content_type'),
    bytes: value.bytes === null ? null : requireNumber(value.bytes, 'previous_visit.photo.bytes', 0, Number.MAX_SAFE_INTEGER),
  };
}

export function parseAerialCheck(value: unknown): OfficeAerialCheck | null {
  if (value === undefined || value === null) return null;
  if (!isRecord(value)) throw malformed('aerial_check');
  const enoughCanopy = requireBoolean(value.enough_canopy, 'aerial_check.enough_canopy');
  const abnormalCanopyPercent = optionalNumber(
    value.abnormal_canopy_percent,
    'aerial_check.abnormal_canopy_percent',
    0,
    100,
  );
  if (enoughCanopy && abnormalCanopyPercent === null) {
    throw malformed('aerial_check.abnormal_canopy_percent');
  }
  return {
    uuid: requireUuid(value.uuid, 'aerial_check.uuid'),
    enoughCanopy,
    abnormalCanopyPercent: enoughCanopy ? abnormalCanopyPercent : null,
    canopyCoveragePercent: requireNumber(
      value.canopy_coverage_percent,
      'aerial_check.canopy_coverage_percent',
      0,
      100,
    ),
    modelVersion: requireString(value.model_version, 'aerial_check.model_version'),
    createdAt: requireTimestamp(value.created_at, 'aerial_check.created_at'),
    // Server URLs are ignored: the phone constructs the guarded routes itself.
    preview: parseAerialMedia(value.preview, 'aerial_check.preview'),
    overlay: parseAerialMedia(value.overlay, 'aerial_check.overlay'),
  };
}

function parseAerialMedia(value: unknown, field: string): OfficeAerialCheckMedia {
  if (!isRecord(value)) throw malformed(field);
  return {
    contentType: requireString(value.content_type, `${field}.content_type`),
    bytes: requireNumber(value.bytes, `${field}.bytes`, 0, Number.MAX_SAFE_INTEGER),
  };
}

export function buildMobileAerialPreviewPath(assignmentId: string): string {
  if (!UUID_PATTERN.test(assignmentId)) throw malformed('visit uuid');
  return `${ASSIGNMENT_PATH}/${encodeURIComponent(assignmentId)}/aerial-preview`;
}

export function buildMobileAerialOverlayPath(assignmentId: string): string {
  if (!UUID_PATTERN.test(assignmentId)) throw malformed('visit uuid');
  return `${ASSIGNMENT_PATH}/${encodeURIComponent(assignmentId)}/aerial-overlay`;
}

export function buildMobileAerialPreviewUrl(assignmentId: string): string {
  return buildApiUrl(buildMobileAerialPreviewPath(assignmentId));
}

export function buildMobileAerialOverlayUrl(assignmentId: string): string {
  return buildApiUrl(buildMobileAerialOverlayPath(assignmentId));
}

export function buildMobilePreviousEvidencePhotoPath(assignmentId: string): string {
  if (!UUID_PATTERN.test(assignmentId)) throw malformed('visit uuid');
  return `${ASSIGNMENT_PATH}/${encodeURIComponent(assignmentId)}/previous-evidence-photo`;
}

export function buildMobileReportPhotoPath(assignmentId: string): string {
  if (!UUID_PATTERN.test(assignmentId)) throw malformed('visit uuid');
  return `${ASSIGNMENT_PATH}/${encodeURIComponent(assignmentId)}/report-photo`;
}

export function buildMobileReportPhotoUrl(assignmentId: string): string {
  return buildApiUrl(buildMobileReportPhotoPath(assignmentId));
}

export function buildMobilePreviousEvidencePhotoUrl(assignmentId: string): string {
  return buildApiUrl(buildMobilePreviousEvidencePhotoPath(assignmentId));
}

function parsePerson(value: unknown, field: string): { uuid: string; name: string } {
  if (!isRecord(value)) throw malformed(field);
  return {
    uuid: requireUuid(value.uuid, `${field}.uuid`),
    name: requireString(value.name, `${field}.name`),
  };
}

/** Tolerant of servers that predate versioning: absent stamps read as unknown. */
function parseSync(sync: Record<string, unknown> | null): SyncEnvelope {
  try {
    return parseSyncEnvelope(sync);
  } catch (error: unknown) {
    if (error instanceof SyncEnvelopeFieldError) throw malformed(`sync.${error.field}`);
    throw error;
  }
}

function buildInitialPath(updatedAfter: string | null | undefined, since: string | null): string {
  const query = new URLSearchParams({
    per_page: String(PAGE_SIZE),
    limit: String(ASSIGNMENT_WORK_SET_CAP),
    // v2 withholds an office case that has no AI scan unless the request asks for
    // the capability; a continuation keeps it because the feed echoes the query.
    supports: NO_AI_SCAN_REQUEST_CAPABILITY,
  });
  if (updatedAfter) query.set('updated_after', updatedAfter);
  if (since) query.set('since', since);
  return `${ASSIGNMENT_PATH}?${query.toString()}`;
}

function toSafeContinuationPath(rawUrl: string): string {
  let url: URL;
  let base: URL;
  try {
    base = new URL(apiBaseUrl);
    url = new URL(rawUrl, base);
  } catch {
    throw new MobileFieldValidationAssignmentsApiError(
      'ORIGIN_MISMATCH',
      'The visit list continuation is not a valid URL.',
    );
  }
  if (url.origin !== base.origin) {
    throw new MobileFieldValidationAssignmentsApiError(
      'ORIGIN_MISMATCH',
      'The visit list continuation left the API origin.',
    );
  }
  const basePath = base.pathname.replace(/\/+$/, '');
  if (basePath && basePath !== '/' && !url.pathname.startsWith(`${basePath}/`)) {
    throw new MobileFieldValidationAssignmentsApiError(
      'ORIGIN_MISMATCH',
      'The visit list continuation left the API path boundary.',
    );
  }
  if (url.pathname !== ASSIGNMENT_PATH && !url.pathname.startsWith(`${ASSIGNMENT_PATH}/`)) {
    throw new MobileFieldValidationAssignmentsApiError(
      'ORIGIN_MISMATCH',
      'The visit list continuation left the endpoint boundary.',
    );
  }
  return `${url.pathname}${url.search}`;
}

function assertContinuationCheckpoint(path: string, syncBefore: string): void {
  const url = new URL(path, apiBaseUrl);
  const checkpoint = url.searchParams.get('sync_before');
  if (checkpoint && checkpoint !== syncBefore) {
    throw new MobileFieldValidationAssignmentsApiError(
      'MALFORMED_RESPONSE',
      'The visit list continuation changed its checkpoint.',
    );
  }
}

interface AssignmentIdentityIndex {
  ids: Set<string>;
}

/** Checked for every record in the feed, including records skipped for unknown vocabulary. */
function registerIdentity(identities: AssignmentIdentityIndex, id: string): void {
  // UUIDs are case-insensitive: compare their lowercase form.
  id = id.toLowerCase();
  // Several rounds of one case may share a report_uuid; only the assignment uuid is unique.
  if (identities.ids.has(id)) {
    throw new MobileFieldValidationAssignmentsApiError(
      'MALFORMED_RESPONSE',
      'The visit list contains duplicate identities.',
    );
  }
  identities.ids.add(id);
}

function requireUuid(value: unknown, field: string): string {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) throw malformed(field);
  return value;
}

function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) throw malformed(field);
  return value;
}

function optionalString(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw malformed(field);
  return value;
}

function requireTimestamp(value: unknown, field: string): string {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) throw malformed(field);
  return value;
}

function optionalTimestamp(value: unknown, field: string): string | null {
  if (value === null) return null;
  return requireTimestamp(value, field);
}

function parseDate(value: unknown, field: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !DATE_PATTERN.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw malformed(field);
  }
  return value;
}

function requireBoolean(value: unknown, field: string): boolean {
  if (typeof value !== 'boolean') throw malformed(field);
  return value;
}

function requireNumber(value: unknown, field: string, minimum: number, maximum: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) throw malformed(field);
  return value;
}

function optionalNumber(value: unknown, field: string, minimum: number, maximum = Number.POSITIVE_INFINITY): number | null {
  if (value === null) return null;
  return requireNumber(value, field, minimum, maximum);
}

/** Strict on shape (must be a string), tolerant on vocabulary (unknown state => null). */
function parseAssignmentState(value: unknown): FieldValidationAssignmentState | null {
  if (typeof value !== 'string' || !value.trim()) throw malformed('field_validation_state');
  return (FIELD_VALIDATION_ASSIGNMENT_STATES as readonly string[]).includes(value)
    ? (value as FieldValidationAssignmentState)
    : null;
}

/** Strict on shape (must be a string or null), tolerant on vocabulary (unknown outcome => null). */
function parseFollowUpOutcome(value: unknown): FieldValidationFollowUpOutcome | null {
  if (value === null) return null;
  if (typeof value !== 'string' || !value.trim()) throw malformed('previous_visit.follow_up_outcome');
  return (FIELD_VALIDATION_FOLLOW_UP_OUTCOMES as readonly string[]).includes(value)
    ? (value as FieldValidationFollowUpOutcome)
    : null;
}

/**
 * Field-born rows must carry the AI prediction. An office record may have none
 * (no AI scan), so a missing or null prediction is accepted only there, and the
 * label and its score are always null or present together.
 */
function parseAiFields(rawCase: Record<string, unknown>): {
  predictedLabel: string | null;
  confidence: number | null;
} {
  const label = rawCase.predicted_label;
  const confidence = rawCase.confidence;
  const hasLabel = label !== undefined && label !== null;
  const hasConfidence = confidence !== undefined && confidence !== null;
  if (hasLabel !== hasConfidence) {
    throw malformed(hasLabel ? 'case.confidence' : 'case.predicted_label');
  }
  if (!hasLabel) {
    if (rawCase.origin === 'office') return { predictedLabel: null, confidence: null };
    throw malformed('case.predicted_label');
  }
  return {
    predictedLabel: parsePredictedLabel(label),
    confidence: requireNumber(confidence, 'case.confidence', 0, 1),
  };
}

/** Strict on shape (must be a string), tolerant on vocabulary (unknown label => 'unknown'). */
function parsePredictedLabel(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw malformed('case.predicted_label');
  return isModelLabel(value) ? value : UNKNOWN_PREDICTED_LABEL;
}

function malformed(field: string): MobileFieldValidationAssignmentsApiError {
  return new MobileFieldValidationAssignmentsApiError(
    'MALFORMED_RESPONSE',
    `The visit list field ${field} is invalid.`,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function mapApiError(error: unknown): MobileFieldValidationAssignmentsApiError {
  if (error instanceof MobileFieldValidationAssignmentsApiError) return error;
  if (error instanceof ApiHttpError) {
    if (error.status === 401) return new MobileFieldValidationAssignmentsApiError('AUTH_REQUIRED', 'The visit session expired.', error.status);
    if (error.status === 409 && isRecord(error.body) && error.body.code === 'SYNC_RESTART') return new MobileFieldValidationAssignmentsApiError('SYNC_RESTART', 'The visit set changed during the download.', error.status);
    if (error.status === 403 || error.status === 404) return new MobileFieldValidationAssignmentsApiError('CAPABILITY_UNAVAILABLE', 'Visits are unavailable on this server.', error.status);
    return new MobileFieldValidationAssignmentsApiError('NETWORK', 'Visits could not be refreshed.', error.status, error.retryAfterMs);
  }
  if (isAbortError(error)) return new MobileFieldValidationAssignmentsApiError('TIMEOUT', 'The visit request timed out.');
  return new MobileFieldValidationAssignmentsApiError('NETWORK', 'Visits could not be refreshed.');
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}
