import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import type { DetailAnswers } from '@/features/reports/domain/detailRequestTypes';

export interface DetailResponseUpload {
  answers: DetailAnswers;
  clientUuid: string;
  reportRemoteId: string;
  requestUuid: string;
}

export interface DetailResponseReceipt {
  ignoredFields: string[];
  replayed: boolean;
}

/** The office no longer needs the answer (409 REQUEST_CLOSED, or the request is gone). */
export class DetailRequestClosedError extends Error {
  readonly requestStatus: string | null;

  constructor(requestStatus: string | null) {
    super('The office no longer needs these details.');
    this.name = 'DetailRequestClosedError';
    this.requestStatus = requestStatus;
  }
}

/**
 * POST /api/v1/mobile/reports/{report_uuid}/detail-requests/{uuid}/response
 * (contract mobile-report-detail-request-v1). Safe to repeat: the same
 * client_uuid returns the stored result with `replayed: true`.
 */
export async function uploadDetailResponse(
  upload: DetailResponseUpload,
  token: string,
): Promise<DetailResponseReceipt> {
  const path = `/api/v1/mobile/reports/${encodeURIComponent(upload.reportRemoteId)}/detail-requests/${encodeURIComponent(upload.requestUuid)}/response`;
  let response: unknown;
  try {
    response = await apiRequest<unknown>(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_uuid: upload.clientUuid, answers: upload.answers }),
      token,
      timeoutMs: 20_000,
    });
  } catch (error: unknown) {
    if (error instanceof ApiHttpError) {
      if (error.status === 409 && readCode(error.body) === 'REQUEST_CLOSED') {
        throw new DetailRequestClosedError(readStatus(error.body));
      }
      // The request or its report no longer exists for this reporter.
      if (error.status === 404) throw new DetailRequestClosedError(null);
    }
    throw error;
  }
  const data = isRecord(response) && isRecord(response.data) ? response.data : null;
  if (!data || !isRecord(data.detail_request)) {
    // Unconfirmed: retry with the same client_uuid and the server replays the stored result.
    throw new TypeError('The detail response did not include the detail request.');
  }
  return {
    ignoredFields: Array.isArray(data.ignored_fields)
      ? data.ignored_fields.filter((field): field is string => typeof field === 'string')
      : [],
    replayed: isRecord(response) && response.replayed === true,
  };
}

function readCode(body: unknown): string | null {
  if (!isRecord(body)) return null;
  const nested = isRecord(body.data) ? body.data : {};
  const code = body.code ?? nested.code;
  return typeof code === 'string' ? code.trim().toUpperCase() : null;
}

function readStatus(body: unknown): string | null {
  if (!isRecord(body)) return null;
  return typeof body.status === 'string' ? body.status : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

/** 409 CLIENT_UUID_CONFLICT: the client_uuid already belongs to another request or user. */
export function isDetailResponseIdentityConflict(error: unknown): boolean {
  return error instanceof ApiHttpError && error.status === 409 && readCode(error.body) === 'CLIENT_UUID_CONFLICT';
}
