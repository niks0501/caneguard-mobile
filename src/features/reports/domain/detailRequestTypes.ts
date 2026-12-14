/** Wire names the office may ask for, and the local report column each one fills. */
export const DETAIL_REQUEST_FIELDS = ['sugarcane_variety', 'crop_age', 'cane_class'] as const;
export type DetailRequestField = (typeof DETAIL_REQUEST_FIELDS)[number];

export const DETAIL_REQUEST_LOCAL_FIELD = {
  sugarcane_variety: 'sugarcaneVariety',
  crop_age: 'cropAge',
  cane_class: 'caneClass',
} as const satisfies Record<DetailRequestField, 'sugarcaneVariety' | 'cropAge' | 'caneClass'>;

export const DETAIL_REQUEST_STATUSES = [
  'open',
  'answered',
  'withdrawn',
  'closed_with_case',
] as const;
export type DetailRequestStatus = (typeof DETAIL_REQUEST_STATUSES)[number];

/** The longest value the office accepts for one field. */
export const DETAIL_ANSWER_MAX_LENGTH = 100;

export function isDetailRequestField(value: unknown): value is DetailRequestField {
  return (DETAIL_REQUEST_FIELDS as readonly unknown[]).includes(value);
}

export function isDetailRequestStatus(value: unknown): value is DetailRequestStatus {
  return (DETAIL_REQUEST_STATUSES as readonly unknown[]).includes(value);
}

/** The request as the status feed carries it. */
export interface MobileDetailRequest {
  answeredAt: string | null;
  fields: DetailRequestField[];
  message: string | null;
  requestedAt: string;
  status: DetailRequestStatus;
  uuid: string;
}

/** One answered field: a typed value, or the planter does not know. */
export type DetailAnswer = { value: string } | { unknown: true };
export type DetailAnswers = Partial<Record<DetailRequestField, DetailAnswer>>;

/** A cached request with the report identity it belongs to. */
export interface CachedDetailRequest extends MobileDetailRequest {
  barangay: string | null;
  referenceCode: string | null;
  reportClientId: string;
  reportRemoteId: string;
}

/** A request as the feed's `detail_requests` lists it (newest first). */
export interface DetailRequestRef {
  revision: number;
  status: DetailRequestStatus;
  uuid: string;
}

/** The feed's `active_request`: the only request the phone may still answer. */
export interface ActiveDetailRequestRef {
  revision: number;
  uuid: string;
}

/** What the office did with one answered field (mobile-report-detail-request-v1 `outcomes`). */
export type DetailAnswerOutcome =
  | { status: 'accepted'; value: string | null }
  | { reason: 'office_corrected'; status: 'ignored'; value: string | null };
export type DetailAnswerOutcomes = Partial<Record<DetailRequestField, DetailAnswerOutcome>>;
