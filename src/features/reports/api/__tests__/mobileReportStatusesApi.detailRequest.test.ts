import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';
import { MOBILE_REPORT_STATUSES_V3_FIXTURE } from '@/features/reports/api/__fixtures__/mobileReportStatusesV3';
import {
  fetchAllMobileReportStatuses,
  ReportStatusesApiError,
} from '@/features/reports/api/mobileReportStatusesApi';
import type { SyncDownloadProgressStore } from '@/features/sync/domain/syncDownloadProgressStore';

jest.mock('@/features/shared/api/apiClient', () => ({
  ApiHttpError: class ApiHttpError extends Error {
    readonly status: number;
    constructor(status: number) {
      super(`HTTP ${status}`);
      this.status = status;
    }
  },
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);

let saved: string | null = null;
const progress: SyncDownloadProgressStore = {
  read: async () => saved,
  save: async (payload) => {
    saved = payload;
  },
  clear: async () => {
    saved = null;
  },
};

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

describe('status feed detail_request', () => {
  beforeEach(() => {
    saved = null;
  });

  it('reads the v3 fixture: null stays null and an open request is parsed', async () => {
    request.mockResolvedValueOnce(clone(MOBILE_REPORT_STATUSES_V3_FIXTURE));
    const result = await fetchAllMobileReportStatuses({ token: 't', progress });
    expect(result.updates[0].detailRequest).toBeNull();
    expect(result.updates[1].detailRequest).toEqual({
      uuid: '0199f2c0-7a10-7000-8000-000000000001',
      fields: ['crop_age', 'sugarcane_variety'],
      message: 'Age decides if this is early smut.',
      status: 'open',
      requestedAt: '2026-09-20T10:04:00.000000Z',
      answeredAt: null,
    });
  });

  it('skips fields this build cannot render and drops a request left with none', async () => {
    const body = clone(MOBILE_REPORT_STATUSES_V3_FIXTURE) as any;
    body.data[1].detail_request.fields = ['crop_age', 'soil_ph'];
    request.mockResolvedValueOnce(body);
    const result = await fetchAllMobileReportStatuses({ token: 't', progress });
    expect(result.updates[1].detailRequest?.fields).toEqual(['crop_age']);

    const none = clone(MOBILE_REPORT_STATUSES_V3_FIXTURE) as any;
    none.data[1].detail_request.fields = ['soil_ph'];
    request.mockResolvedValueOnce(none);
    const second = await fetchAllMobileReportStatuses({ token: 't', progress });
    expect(second.updates[1].detailRequest).toBeNull();
  });

  it('rejects an unknown request status as a malformed feed', async () => {
    const body = clone(MOBILE_REPORT_STATUSES_V3_FIXTURE) as any;
    body.data[1].detail_request.status = 'pending';
    request.mockResolvedValueOnce(body);
    await expect(fetchAllMobileReportStatuses({ token: 't', progress })).rejects.toBeInstanceOf(
      ReportStatusesApiError,
    );
  });

  it('keeps the request through the stored-progress round trip', async () => {
    const body = clone(MOBILE_REPORT_STATUSES_V3_FIXTURE) as any;
    body.links.next = '/api/v3/mobile/reports/statuses?page=2&sync_before=2026-09-20T10:00:05.000000Z';
    body.sync.total = 250;
    body.sync.truncated = true;
    body.sync.version = 'v-1';
    request.mockResolvedValueOnce(body).mockRejectedValueOnce(new (ApiHttpError as any)(503));
    await expect(fetchAllMobileReportStatuses({ token: 't', progress })).rejects.toBeDefined();
    expect(saved).not.toBeNull();
    const stored = JSON.parse(saved as string);
    expect(stored.updates[1].detail_request.fields).toEqual(['crop_age', 'sugarcane_variety']);

    const rest = clone(MOBILE_REPORT_STATUSES_V3_FIXTURE) as any;
    rest.data = [
      { ...rest.data[0], uuid: 'r3', client_uuid: 'c3' },
      { ...rest.data[1], uuid: 'r4', client_uuid: 'c4', detail_request: null },
    ];
    rest.sync.total = 250;
    rest.sync.truncated = true;
    rest.sync.version = 'v-1';
    request.mockResolvedValueOnce(rest);
    const result = await fetchAllMobileReportStatuses({ token: 't', progress });
    expect(result.updates.map((u) => u.remoteUuid)).toEqual(['remote-report-uuid', 'remote-report-uuid-without-advisory', 'r3', 'r4']);
    expect(result.updates[1].detailRequest?.status).toBe('open');
  });
});
