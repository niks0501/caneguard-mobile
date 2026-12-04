import { apiRequest } from '@/features/shared/api/apiClient';
import {
  buildFarmerInquiryForm,
  buildFarmerInquiryPhotoForm,
  fetchFarmerInquiry,
  readInquiryLimit,
  readPhotoRefusal,
  submitFarmerInquiryPhoto,
} from '@/features/farmer-care/api/farmerCareApi';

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

describe('farmer inquiry submission', () => {
  it('sends the rssi label the on-device model can produce', () => {
    const form = buildFarmerInquiryForm(
      { clientUuid: 'c', barangay: 'Aga', landmark: null, concern: null, scanChainId: 's', aiLabel: 'rssi', aiConfidencePercent: 80, image: { uri: 'file:///x.jpg', mimeType: 'image/jpeg' } },
      () => new Blob(['x']),
    );
    expect(form.get('ai_label')).toBe('rssi');
  });

  it('reads the inquiry limit from the code alone, with or without numeric fields', () => {
    expect(readInquiryLimit({ code: 'INQUIRY_LIMIT' })).toEqual({ retryAfterMs: null });
    expect(readInquiryLimit({ code: 'INQUIRY_LIMIT', retry_after_seconds: 30 })).toEqual({ retryAfterMs: 30_000 });
    expect(readInquiryLimit({ message: 'Too many' })).toBeNull();
    expect(readInquiryLimit(null)).toBeNull();
  });
});

describe('farmer inquiry follow-up photo', () => {
  beforeEach(() => request.mockReset());

  it('puts the photo in the "photo" field with its idempotency key as client_uuid', () => {
    const form = buildFarmerInquiryPhotoForm({ uri: 'file:///x.jpg', mimeType: 'image/jpeg' }, 'photo-key-1', () => new Blob(['x']));
    expect(form.get('photo')).toBeTruthy();
    expect(form.get('client_uuid')).toBe('photo-key-1');
    expect(form.get('photos[]')).toBeNull();
  });

  it('counts the photos the office lists for the request, and null when it lists none', async () => {
    request.mockResolvedValueOnce({ data: { uuid: 'inq-1', status: 'new', replies: [], photos: [{ position: 1 }, { position: 2 }] } });
    expect((await submitFarmerInquiryPhoto('inq-1', { uri: 'f', mimeType: 'image/jpeg' }, 'k', 'tok', new FormData())).photoCount).toBe(2);
    request.mockResolvedValueOnce({ data: { uuid: 'inq-1', status: 'new', replies: [] } });
    expect((await submitFarmerInquiryPhoto('inq-1', { uri: 'f', mimeType: 'image/jpeg' }, 'k', 'tok', new FormData())).photoCount).toBeNull();
  });

  it('posts to the request\'s photos endpoint with the token and returns the request', async () => {
    request.mockResolvedValueOnce(inquiryWith([]));
    const form = new FormData();
    const result = await submitFarmerInquiryPhoto('inq-1', { uri: 'file:///x.jpg', mimeType: 'image/jpeg' }, 'photo-key-1', 'tok', form);

    expect(request).toHaveBeenCalledWith(
      '/api/v1/mobile/farmer/inquiries/inq-1/photos',
      expect.objectContaining({ method: 'POST', token: 'tok', body: form }),
    );
    expect(result.remoteId).toBe('inq-1');
  });

  it('reads only the two permanent refusals from a 409 body', () => {
    expect(readPhotoRefusal({ code: 'PHOTO_LIMIT' })).toBe('PHOTO_LIMIT');
    expect(readPhotoRefusal({ code: 'INQUIRY_CLOSED' })).toBe('INQUIRY_CLOSED');
    expect(readPhotoRefusal({ code: 'INQUIRY_ALREADY_OPEN' })).toBeNull();
    expect(readPhotoRefusal(null)).toBeNull();
  });
});

