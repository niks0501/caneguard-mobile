import { apiRequest } from '@/features/shared/api/apiClient';
import { fetchFarmerInquiry } from '@/features/farmer-care/api/farmerCareApi';

jest.mock('@/features/shared/api/apiClient', () => ({
  ...jest.requireActual('@/features/shared/api/apiClient'),
  apiRequest: jest.fn(),
}));

const request = jest.mocked(apiRequest);

function inquiryWith(replies: unknown[]) {
  return { data: { uuid: 'inq-1', client_uuid: 'c-1', status: 'replied', replies } };
}

describe('farmer inquiry reply parsing', () => {
  beforeEach(() => request.mockReset());

  it('reads the structured advisory content and officer note', async () => {
    request.mockResolvedValueOnce(inquiryWith([
      {
        uuid: 'r1', kind: 'advice', advisory_title: 'Rust', advisory_content_snapshot: 'Spray early',
        officer_note: 'Come by', body: 'Spray early\n\nCome by', created_at: '2026-12-01T00:00:00Z',
      },
    ]));
    const result = await fetchFarmerInquiry('inq-1', 't');
    expect(result.replies[0]).toMatchObject({
      advisoryTitle: 'Rust', advisoryContent: 'Spray early', officerNote: 'Come by', body: 'Spray early\n\nCome by',
    });
  });

  it('parses a legacy reply without the structured fields and keeps body', async () => {
    request.mockResolvedValueOnce(inquiryWith([{ uuid: 'r1', kind: 'note', body: 'Old text' }]));
    const result = await fetchFarmerInquiry('inq-1', 't');
    expect(result.replies[0]).toMatchObject({ body: 'Old text', advisoryContent: null, officerNote: null });
  });

  it('accepts null structured fields from a note-only reply', async () => {
    request.mockResolvedValueOnce(inquiryWith([
      { uuid: 'r1', kind: 'note', advisory_title: null, advisory_content_snapshot: null, officer_note: 'Hi', body: 'Hi' },
    ]));
    const result = await fetchFarmerInquiry('inq-1', 't');
    expect(result.replies[0]).toMatchObject({ advisoryContent: null, officerNote: 'Hi' });
  });
});
