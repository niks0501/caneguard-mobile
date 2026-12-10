import waiting from './fixtures/farmer-inquiry-followup-waiting.json';
import answered from './fixtures/farmer-inquiry-followup-answered.json';
import { buildFarmerFollowupAnswerForm, fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';
import { apiRequest } from '@/features/shared/api/apiClient';

jest.mock('@/features/shared/api/apiClient', () => ({
  ...jest.requireActual('@/features/shared/api/apiClient'), apiRequest: jest.fn(),
}));

// CAW-138: the Laravel round stays on the original inquiry and marks missing requested items.
it('reads the Laravel waiting and answered fixtures without changing the original photos or status', async () => {
  jest.mocked(apiRequest).mockResolvedValueOnce(waiting).mockResolvedValueOnce(answered);
  const before = await fetchFarmerInquiry(waiting.data.uuid, 'token');
  const after = await fetchFarmerInquiry(answered.data.uuid, 'token');
  expect(before.followups?.[0]).toMatchObject({ state: 'waiting', requested: 'both', prompt: 'Show the underside of the leaf.' });
  expect(after).toMatchObject({ status: 'reviewing', photoCount: 2 });
  expect(after.followups?.[0]).toMatchObject({ state: 'answered', missingInformation: true, missingPhoto: false, hasPhoto: true });
});

it('builds a partial answer with one photo and its persisted idempotency key', () => {
  const form = buildFarmerFollowupAnswerForm({ clientUuid: '338b3a1c-6ef9-40c6-bf90-458812f2f53e', body: '', imageUri: 'file:///leaf.jpg' }, () => new Blob(['photo']));
  expect(form.get('client_uuid')).toBe('338b3a1c-6ef9-40c6-bf90-458812f2f53e');
  expect(form.get('body')).toBeNull();
  expect(form.getAll('photo')).toHaveLength(1);
});
