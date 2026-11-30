import { apiRequest } from '@/features/shared/api/apiClient';
import { fetchCaneReference } from '@/features/surveys/api/caneReferenceApi';

jest.mock('@/features/shared/api/apiClient', () => {
  const actual = jest.requireActual('@/features/shared/api/apiClient');
  return { ...actual, apiRequest: jest.fn() };
});

const mockApiRequest = jest.mocked(apiRequest);

describe('cane reference API', () => {
  beforeEach(() => mockApiRequest.mockReset());

  it('reads the version, yield and truckload under the session token', async () => {
    mockApiRequest.mockResolvedValue({ version: 2, yield_t_per_ha: 45, truckload_t: 12 });
    await expect(fetchCaneReference('tok')).resolves.toEqual({ version: 2, yieldTPerHa: 45, truckloadT: 12 });
    expect(mockApiRequest).toHaveBeenCalledWith('/api/v1/mobile/cane-reference', { token: 'tok' });
  });

  it('AC-W6: keeps only the three tonnes keys, so a stray payment key can never be stored', async () => {
    mockApiRequest.mockResolvedValue({ version: 1, yield_t_per_ha: 40, truckload_t: 12, truck_payment_php: 32_000, value_high: 40_000, production_cost_php_per_ha: 58_953 });
    const reference = await fetchCaneReference('tok');
    expect(Object.keys(reference ?? {}).sort()).toEqual(['truckloadT', 'version', 'yieldTPerHa']);
    expect(JSON.stringify(reference)).not.toMatch(/php|payment|cost|peso/i);
  });

  it.each([
    [{ version: 0, yield_t_per_ha: null, truckload_t: null }],
    [{ version: 1, yield_t_per_ha: 40, truckload_t: 0 }],
    [{ version: 1, yield_t_per_ha: -1, truckload_t: 12 }],
    [{ version: 1.5, yield_t_per_ha: 40, truckload_t: 12 }],
    [{ version: 1, yield_t_per_ha: '40', truckload_t: 12 }],
    [{}],
    [null],
  ])('treats %j as no usable reference', async (body) => {
    mockApiRequest.mockResolvedValue(body);
    await expect(fetchCaneReference('tok')).resolves.toBeNull();
  });
});
