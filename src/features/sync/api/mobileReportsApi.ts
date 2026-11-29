import {
  ApiHttpError,
  ApiTransportError,
  apiRequest,
} from '@/features/shared/api/apiClient';

interface MobileReportResponse {
  meta?: { warnings?: unknown };
  data?: {
    identity?: MobileReportIdentity;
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
): Promise<{ remoteId: string; farmerLinkRejected?: true }> {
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
  return { remoteId, ...(hasFarmerLinkRejected(response) ? { farmerLinkRejected: true as const } : {}) };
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
