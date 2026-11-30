import {
  ApiHttpError,
  ApiTransportError,
  apiRequest,
} from '@/features/shared/api/apiClient';
import type { FarmerLinkOutcome } from '@/features/reports/domain/fieldReportTypes';

interface MobileReportResponse {
  meta?: { warnings?: unknown };
  data?: {
    identity?: MobileReportIdentity;
    farmer_link?: unknown;
  };
  identity?: MobileReportIdentity;
}

interface MobileReportIdentity {
  client_uuid?: unknown;
  uuid?: unknown;
}

export async function uploadMobileReport(
  form: FormData,
  token: string,
): Promise<{ remoteId: string; farmerLink?: FarmerLinkOutcome }> {
  let response: MobileReportResponse;
  try {
    response = await apiRequest<MobileReportResponse>(
      '/api/v3/mobile/reports',
      {
        method: 'POST',
        body: form,
        token,
        timeoutMs: 60_000,
      },
    );
  } catch (error: unknown) {
    // Only a readable 409 pairing this report's own client UUID with a server
    // UUID confirms the upload landed. Any other readable 409 (mismatched,
    // partial, or identity-less) stays terminal; an unreadable body never
    // reaches here.
    if (error instanceof ApiHttpError && error.status === 409) {
      const existingRemoteId = readRemoteId(error.body);
      const submittedClientUuid = readSubmittedClientUuid(form);
      const existingClientUuid = readClientUuid(error.body);
      if (
        existingRemoteId &&
        submittedClientUuid !== null &&
        existingClientUuid === submittedClientUuid
      ) {
        return { remoteId: existingRemoteId };
      }
    }
    throw error;
  }
  const remoteId = readRemoteId(response);

  if (!remoteId) {
    // Unconfirmed identity: retry with the same client UUID so the server's
    // duplicate 409 can resolve it instead of stranding the saved report.
    throw new ApiTransportError(
      'The mobile report response did not include identity.uuid.',
    );
  }
  // The server accepts the report even when it declines the farmer link; that is a note, never a failure.
  const farmerLink = readFarmerLinkOutcome(response);
  return { remoteId, ...(farmerLink ? { farmerLink } : {}) };
}

const FARMER_LINK_STATUSES: readonly string[] = ['linked', 'rejected', 'not_requested'];

/**
 * The farmer-link outcome of an upload response. `data.farmer_link` (201 and the 200 replay) wins;
 * older responses only carry the FARMER_LINK_REJECTED warning. A response with neither is unknown
 * (undefined): a replay of a report accepted before the receipt existed must never read as linked.
 */
export function readFarmerLinkOutcome(response: unknown): FarmerLinkOutcome | undefined {
  try {
    const receipt = (response as MobileReportResponse | null)?.data?.farmer_link;
    if (receipt && typeof receipt === 'object') {
      const { status, reason_code: reasonCode } = receipt as { status?: unknown; reason_code?: unknown };
      if (typeof status === 'string' && FARMER_LINK_STATUSES.includes(status)) {
        return {
          status: status as FarmerLinkOutcome['status'],
          reasonCode: typeof reasonCode === 'string' && reasonCode !== '' ? reasonCode : null,
        };
      }
    }
  } catch {
    // Fall through to the warnings.
  }
  return hasFarmerLinkRejected(response) ? { status: 'rejected', reasonCode: null } : undefined;
}

/** True when `meta.warnings` carries FARMER_LINK_REJECTED. Anything unreadable counts as no warning. */
export function hasFarmerLinkRejected(response: unknown): boolean {
  try {
    const warnings = (response as MobileReportResponse | null)?.meta?.warnings;
    return (
      Array.isArray(warnings) &&
      warnings.some(
        (warning) =>
          typeof warning === 'object' &&
          warning !== null &&
          (warning as { code?: unknown }).code === 'FARMER_LINK_REJECTED',
      )
    );
  } catch {
    return false;
  }
}

function readRemoteId(response: unknown): string | null {
  if (!response || typeof response !== 'object') {
    return null;
  }
  const body = response as MobileReportResponse;
  return readString(body.identity?.uuid) ?? readString(body.data?.identity?.uuid);
}

function readClientUuid(response: unknown): string | null {
  if (!response || typeof response !== 'object') {
    return null;
  }
  const body = response as MobileReportResponse;
  return (
    readString(body.identity?.client_uuid) ??
    readString(body.data?.identity?.client_uuid)
  );
}

function readSubmittedClientUuid(form: FormData): string | null {
  const value = form.get('client_uuid');
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}
