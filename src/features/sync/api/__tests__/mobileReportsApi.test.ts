import { uploadMobileReport } from '@/features/sync/api/mobileReportsApi';
import { ApiHttpError, apiRequest } from '@/features/shared/api/apiClient';

jest.mock('@/features/shared/api/apiClient', () => {
  const actual = jest.requireActual('@/features/shared/api/apiClient');
  return { ...actual, apiRequest: jest.fn() };
});

describe('mobile Field Report API', () => {
  it('returns the server identity from a successful upload', async () => {
    jest.mocked(apiRequest).mockResolvedValueOnce({
      data: { identity: { uuid: 'server-report-uuid' } },
    });
    await expect(uploadMobileReport(new FormData(), 'secure-token')).resolves.toEqual({
      remoteId: 'server-report-uuid',
    });
    expect(apiRequest).toHaveBeenCalledWith(
      '/api/v3/mobile/reports',
      expect.objectContaining({ token: 'secure-token' }),
    );
  });

  it('treats a duplicate stable identity with a matching client UUID as idempotent success', async () => {
    const form = new FormData();
    form.append('client_uuid', 'client-report-uuid');
    jest.mocked(apiRequest).mockRejectedValueOnce(
      new ApiHttpError(409, 'Already submitted', {
        body: {
          data: {
            identity: {
              uuid: 'existing-server-report-uuid',
              client_uuid: 'client-report-uuid',
            },
          },
        },
      }),
    );
    await expect(uploadMobileReport(form, 'secure-token')).resolves.toEqual({
      remoteId: 'existing-server-report-uuid',
    });
  });

  it.each([
    ['a mismatched client UUID', { client_uuid: 'other-report-uuid' }],
    ['a missing client UUID', {}],
  ])('does not hide a conflict with %s', async (_description, identity) => {
    const form = new FormData();
    form.append('client_uuid', 'client-report-uuid');
    const conflict = new ApiHttpError(409, 'Conflict', {
      body: {
        data: {
          identity: {
            uuid: 'existing-server-report-uuid',
            ...identity,
          },
        },
      },
    });
    jest.mocked(apiRequest).mockRejectedValueOnce(conflict);
    await expect(uploadMobileReport(form, 'secure-token')).rejects.toBe(conflict);
  });

  describe('farmer-link outcome', () => {
    const body = (extra: Record<string, unknown> = {}, farmerLink?: unknown) => ({
      data: { identity: { uuid: 'server-report-uuid' }, ...(farmerLink === undefined ? {} : { farmer_link: farmerLink }) },
      ...extra,
    });
    const upload = () => uploadMobileReport(new FormData(), 'secure-token');
    const warning = { meta: { warnings: [{ code: 'FARMER_LINK_REJECTED', message: 'Not linked.' }] } };

    it.each([
      ['linked', { status: 'linked', reason_code: null }, { status: 'linked', reasonCode: null }],
      ['not_requested', { status: 'not_requested', reason_code: null }, { status: 'not_requested', reasonCode: null }],
      ['rejected', { status: 'rejected', reason_code: 'FARMER_UNVERIFIED' }, { status: 'rejected', reasonCode: 'FARMER_UNVERIFIED' }],
    ])('reads the %s receipt', async (_name, receipt, expected) => {
      jest.mocked(apiRequest).mockResolvedValueOnce(body({}, receipt));
      await expect(upload()).resolves.toEqual({ remoteId: 'server-report-uuid', farmerLink: expected });
    });

    it('reads a rejected receipt on the 200 replay with the same warning', async () => {
      jest.mocked(apiRequest).mockResolvedValueOnce(
        body({ ...warning }, { status: 'rejected', reason_code: 'NOT_A_FARMER' }),
      );
      await expect(upload()).resolves.toEqual({
        remoteId: 'server-report-uuid',
        farmerLink: { status: 'rejected', reasonCode: 'NOT_A_FARMER' },
      });
    });

    it('trusts the receipt over a stray warning', async () => {
      jest.mocked(apiRequest).mockResolvedValueOnce(body({ ...warning }, { status: 'linked', reason_code: null }));
      await expect(upload()).resolves.toMatchObject({ farmerLink: { status: 'linked' } });
    });

    it('falls back to the warning when there is no receipt (older API)', async () => {
      jest.mocked(apiRequest).mockResolvedValueOnce(body({ ...warning }));
      await expect(upload()).resolves.toEqual({
        remoteId: 'server-report-uuid',
        farmerLink: { status: 'rejected', reasonCode: null },
      });
    });

    it.each([
      ['no receipt and no warnings (legacy replay)', body()],
      ['an unrelated warning', body({ meta: { warnings: [{ code: 'SOMETHING_ELSE' }] } })],
      ['a malformed warnings value', body({ meta: { warnings: 'FARMER_LINK_REJECTED' } })],
      ['null warning entries', body({ meta: { warnings: [null, 4] } })],
      ['an unknown receipt status', body({}, { status: 'maybe', reason_code: null })],
      ['a non-object receipt', body({}, 'linked')],
    ])('leaves the outcome unknown for %s', async (_name, response) => {
      jest.mocked(apiRequest).mockResolvedValueOnce(response);
      await expect(upload()).resolves.toEqual({ remoteId: 'server-report-uuid' });
    });
  });
});
