import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { MOBILE_REPORT_DETAIL_REQUEST_V1_FIXTURE as FIXTURE } from '@/features/reports/api/__fixtures__/mobileReportDetailRequestV1';
import {
  DetailRequestClosedError,
  isDetailResponseIdentityConflict,
  uploadDetailResponse,
} from '@/features/reports/api/mobileDetailResponseApi';

jest.mock('@/features/shared/api/apiClient', () => ({
  ApiHttpError: class ApiHttpError extends Error {
    readonly status: number;
    readonly body: unknown;
    constructor(status: number, message: string, options: { body?: unknown } = {}) {
      super(message);
      this.status = status;
      this.body = options.body;
    }
  },
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);
const upload = {
  answers: FIXTURE.request.answers,
  clientUuid: FIXTURE.request.client_uuid,
  reportRemoteId: 'report-uuid',
  requestUuid: FIXTURE.response.data.detail_request.uuid,
};

describe('detail response API (mobile-report-detail-request-v1)', () => {
  beforeEach(() => request.mockReset());

  it('posts the contract body to the response path', async () => {
    request.mockResolvedValueOnce(JSON.parse(JSON.stringify(FIXTURE.response)));
    await expect(uploadDetailResponse(upload, 'token')).resolves.toEqual({ ignoredFields: [], outcomes: null, replayed: false });
    const [path, options] = request.mock.calls[0];
    expect(path).toBe(`/api/v1/mobile/reports/report-uuid/detail-requests/${upload.requestUuid}/response`);
    expect(options).toMatchObject({ method: 'POST', token: 'token' });
    expect(JSON.parse(options?.body as string)).toEqual(FIXTURE.request);
  });

  it('reads a replay', async () => {
    request.mockResolvedValueOnce(JSON.parse(JSON.stringify(FIXTURE.replay_response)));
    await expect(uploadDetailResponse(upload, 'token')).resolves.toEqual({ ignoredFields: [], outcomes: null, replayed: true });
  });

  it('reports ignored fields', async () => {
    const body = JSON.parse(JSON.stringify(FIXTURE.response));
    body.data.ignored_fields = ['crop_age'];
    request.mockResolvedValueOnce(body);
    expect((await uploadDetailResponse(upload, 'token')).ignoredFields).toEqual(['crop_age']);
  });

  it('treats 409 REQUEST_CLOSED and a missing request as "no longer needed"', async () => {
    request.mockRejectedValueOnce(new ApiHttpError(409, 'closed', { body: FIXTURE.closed_response }));
    await expect(uploadDetailResponse(upload, 'token')).rejects.toMatchObject({
      name: 'DetailRequestClosedError',
      requestStatus: 'closed_with_case',
    });
    request.mockRejectedValueOnce(new ApiHttpError(404, 'missing'));
    await expect(uploadDetailResponse(upload, 'token')).rejects.toBeInstanceOf(DetailRequestClosedError);
  });

  it('lets other failures through and recognises a client_uuid conflict', async () => {
    const conflict = new ApiHttpError(409, 'conflict', { body: { code: 'CLIENT_UUID_CONFLICT' } });
    request.mockRejectedValueOnce(conflict);
    await expect(uploadDetailResponse(upload, 'token')).rejects.toBe(conflict);
    expect(isDetailResponseIdentityConflict(conflict)).toBe(true);
    expect(isDetailResponseIdentityConflict(new ApiHttpError(409, 'x', { body: FIXTURE.closed_response }))).toBe(false);
  });

  it('refuses an unreadable success so the retry replays it', async () => {
    request.mockResolvedValueOnce({ data: {} });
    await expect(uploadDetailResponse(upload, 'token')).rejects.toBeInstanceOf(TypeError);
  });
});

describe('detail response outcomes and late answers', () => {
  beforeEach(() => request.mockReset());

  it('reads per-field outcomes and ignores malformed ones', async () => {
    const body = JSON.parse(JSON.stringify(FIXTURE.response));
    body.data.outcomes = {
      crop_age: { status: 'ignored', value: '9 months', reason: 'office_corrected' },
      cane_class: { status: 'accepted', value: null },
      bogus: { status: 'accepted', value: 'x' },
    };
    request.mockResolvedValueOnce(body);
    expect((await uploadDetailResponse(upload, 'token')).outcomes).toEqual({
      cane_class: { status: 'accepted', value: null },
      crop_age: { reason: 'office_corrected', status: 'ignored', value: '9 months' },
    });
  });

  it('reports no outcomes from an older server', async () => {
    const body = JSON.parse(JSON.stringify(FIXTURE.response));
    delete body.data.outcomes;
    request.mockResolvedValueOnce(body);
    expect((await uploadDetailResponse(upload, 'token')).outcomes).toBeNull();
  });

  it('carries active_request on REQUEST_CLOSED', async () => {
    request.mockRejectedValueOnce(
      new ApiHttpError(409, 'closed', {
        body: { code: 'REQUEST_CLOSED', status: 'withdrawn', active_request: { uuid: 'B', status: 'open', revision: 2 } },
      }),
    );
    await expect(uploadDetailResponse(upload, 'token')).rejects.toMatchObject({
      activeRequest: { revision: 2, uuid: 'B' },
      requestStatus: 'withdrawn',
    });
  });
});
