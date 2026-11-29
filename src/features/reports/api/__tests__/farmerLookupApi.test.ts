import { FarmerLookupError, lookupFarmers } from '@/features/reports/api/farmerLookupApi';
import { ApiHttpError, ApiTransportError, apiRequest } from '@/features/shared/api/apiClient';

jest.mock('@/features/shared/api/apiClient', () => {
  const actual = jest.requireActual('@/features/shared/api/apiClient');
  return { ...actual, apiRequest: jest.fn() };
});

const UUID = '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10';

describe('lookupFarmers', () => {
  it('asks for the barangay and the trimmed query with the inspector token', async () => {
    jest.mocked(apiRequest).mockResolvedValueOnce({ data: [] });
    await lookupFarmers({ barangay: ' Wawa ', query: '  Ana  ', token: 'tok' });
    const [path, options] = jest.mocked(apiRequest).mock.calls[0];
    expect(path).toBe('/api/v1/mobile/farmers/lookup?barangay=Wawa&q=Ana');
    expect(options).toMatchObject({ method: 'GET', token: 'tok' });
  });

  it('returns name and barangay only, dropping anything else a row carries', async () => {
    jest.mocked(apiRequest).mockResolvedValueOnce({
      data: [
        { uuid: UUID, name: 'Ana Reyes', barangay: 'Wawa', email: 'a@example.test', phone: '0917' },
        { uuid: 'bad', name: 'No uuid', barangay: 'Wawa' },
        { uuid: UUID, name: '', barangay: 'Wawa' },
      ],
    });
    const result = await lookupFarmers({ barangay: 'Wawa', query: 'Ana', token: 'tok' });
    expect(result).toEqual([{ uuid: UUID, name: 'Ana Reyes', barangay: 'Wawa' }]);
    expect(Object.keys(result[0]).sort()).toEqual(['barangay', 'name', 'uuid']);
  });

  it('shows at most 20 results', async () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({
      uuid: `0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b${String(index).padStart(2, '0')}`,
      name: `Farmer ${index}`,
      barangay: 'Wawa',
    }));
    jest.mocked(apiRequest).mockResolvedValueOnce({ data: rows });
    await expect(lookupFarmers({ barangay: 'Wawa', query: 'Far', token: 'tok' })).resolves.toHaveLength(20);
  });

  it.each([
    [422, 'query_too_short'],
    [429, 'throttled'],
    [403, 'forbidden'],
    [500, 'unavailable'],
  ])('maps HTTP %s to %s', async (status, reason) => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new ApiHttpError(status, 'x'));
    await expect(lookupFarmers({ barangay: 'Wawa', query: 'Ana', token: 'tok' })).rejects.toEqual(
      expect.objectContaining({ reason }),
    );
  });

  it('treats a network failure or an unreadable body as unavailable', async () => {
    jest.mocked(apiRequest).mockRejectedValueOnce(new ApiTransportError('offline'));
    await expect(lookupFarmers({ barangay: 'Wawa', query: 'Ana', token: 'tok' })).rejects.toBeInstanceOf(FarmerLookupError);
    jest.mocked(apiRequest).mockResolvedValueOnce({ nope: true });
    await expect(lookupFarmers({ barangay: 'Wawa', query: 'Ana', token: 'tok' })).rejects.toMatchObject({ reason: 'unavailable' });
  });
});
