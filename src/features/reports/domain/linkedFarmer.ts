/** A registered farmer the inspector chose to link to a report. Name and barangay only, never contact data. */
export interface LinkedFarmer {
  uuid: string;
  name: string;
  barangay: string;
}

export const FARMER_LOOKUP_MIN_CHARS = 3;
export const FARMER_LOOKUP_DEBOUNCE_MS = 400;
export const FARMER_LOOKUP_MAX_RESULTS = 20;
const MAX_LINKED_FARMER_TEXT = 160;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isFarmerUserUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

/** The text actually searched: trimmed, so spaces never count toward the 3-character minimum. */
export function farmerLookupQuery(raw: string): string {
  return raw.trim();
}

/** Search needs a barangay (the lookup is scoped to it) and at least 3 characters. */
export function canLookUpFarmers(rawQuery: string, barangay: string): boolean {
  return farmerLookupQuery(rawQuery).length >= FARMER_LOOKUP_MIN_CHARS && barangay.trim() !== '';
}

/** A well-formed linked farmer from stored or server data, or null. */
export function parseLinkedFarmer(value: unknown): LinkedFarmer | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (!isFarmerUserUuid(row.uuid)) return null;
  const name = typeof row.name === 'string' ? row.name.trim() : '';
  const barangay = typeof row.barangay === 'string' ? row.barangay.trim() : '';
  if (!name || name.length > MAX_LINKED_FARMER_TEXT || barangay.length > MAX_LINKED_FARMER_TEXT) return null;
  return { uuid: row.uuid.toLowerCase(), name, barangay };
}

/** The linked farmer stored on a report, or null when none (or a malformed one) is saved. */
export function linkedFarmerOf(
  report: { farmerUserUuid?: string | null; farmerUserName?: string | null; farmerUserBarangay?: string | null } | null | undefined,
): LinkedFarmer | null {
  if (!report?.farmerUserUuid) return null;
  return parseLinkedFarmer({
    uuid: report.farmerUserUuid,
    name: report.farmerUserName,
    barangay: report.farmerUserBarangay ?? '',
  });
}

/**
 * Reason-code markers for a report whose upload receipt carries no farmer-link status.
 * `legacy_unrecorded` is written only by migration 0048, for reports sent before receipts existed.
 * `receipt_missing` is written when this build synced the report and the server sent no receipt
 * (lost first response, 409 recovery, a replay of an older report). They are never mixed up.
 */
export const FARMER_LINK_LEGACY_UNRECORDED = 'legacy_unrecorded';
export const FARMER_LINK_RECEIPT_MISSING = 'receipt_missing';

/** What the sent report can honestly say about the chosen farmer: only the server's receipt confirms a link. */
export type FarmerLinkState = 'linked' | 'rejected' | 'unconfirmed' | 'not_recorded';

/**
 * The link state to show for a sent report, or null when no farmer was chosen or the report has
 * not been sent. A receipt that this build expected but never got is `unconfirmed`, never linked.
 * A report sent before receipts existed is `not_recorded`: nothing failed, nothing was recorded.
 */
export function farmerLinkStateOf(
  report: {
    syncStatus?: string;
    farmerUserUuid?: string | null;
    farmerLinkStatus?: 'linked' | 'rejected' | 'not_requested' | null;
    farmerLinkReasonCode?: string | null;
    farmerLinkRejectedAt?: string | null;
  } | null | undefined,
): FarmerLinkState | null {
  if (!report?.farmerUserUuid || report.syncStatus !== 'synced') return null;
  if (report.farmerLinkStatus === 'linked') return 'linked';
  if (report.farmerLinkStatus === 'rejected' || report.farmerLinkRejectedAt) return 'rejected';
  if (!report.farmerLinkStatus && report.farmerLinkReasonCode === FARMER_LINK_LEGACY_UNRECORDED) return 'not_recorded';
  return 'unconfirmed';
}
