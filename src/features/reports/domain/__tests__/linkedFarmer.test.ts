import {
  canLookUpFarmers,
  FARMER_LINK_LEGACY_UNRECORDED,
  FARMER_LINK_RECEIPT_MISSING,
  farmerLinkStateOf,
  linkedFarmerOf,
  parseLinkedFarmer,
} from '@/features/reports/domain/linkedFarmer';

const UUID = '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10';

describe('linked farmer helpers', () => {
  it('needs 3 trimmed characters and a barangay to search', () => {
    expect(canLookUpFarmers('Ana', 'Wawa')).toBe(true);
    expect(canLookUpFarmers(' An ', 'Wawa')).toBe(false);
    expect(canLookUpFarmers('Ana', '   ')).toBe(false);
  });

  it('parses only a well-formed farmer and keeps just uuid, name and barangay', () => {
    expect(parseLinkedFarmer({ uuid: UUID.toUpperCase(), name: ' Ana ', barangay: 'Wawa', email: 'x' })).toEqual({
      uuid: UUID,
      name: 'Ana',
      barangay: 'Wawa',
    });
    expect(parseLinkedFarmer({ uuid: 'nope', name: 'Ana', barangay: 'Wawa' })).toBeNull();
    expect(parseLinkedFarmer({ uuid: UUID, name: '', barangay: 'Wawa' })).toBeNull();
    expect(parseLinkedFarmer(null)).toBeNull();
  });

  it('reads the farmer stored on a report, and none when nothing is saved', () => {
    expect(linkedFarmerOf({ farmerUserUuid: UUID, farmerUserName: 'Ana', farmerUserBarangay: null })).toEqual({
      uuid: UUID,
      name: 'Ana',
      barangay: '',
    });
    expect(linkedFarmerOf({ farmerUserUuid: null })).toBeNull();
    expect(linkedFarmerOf(null)).toBeNull();
  });

  describe('farmerLinkStateOf', () => {
    const sent = { syncStatus: 'synced', farmerUserUuid: UUID } as const;

    it('is null with no farmer or before the report is sent', () => {
      expect(farmerLinkStateOf(null)).toBeNull();
      expect(farmerLinkStateOf({ ...sent, farmerUserUuid: null })).toBeNull();
      expect(farmerLinkStateOf({ ...sent, syncStatus: 'pending' })).toBeNull();
    });

    it('reads linked and rejected from the receipt', () => {
      expect(farmerLinkStateOf({ ...sent, farmerLinkStatus: 'linked' })).toBe('linked');
      expect(farmerLinkStateOf({ ...sent, farmerLinkStatus: 'rejected' })).toBe('rejected');
      expect(farmerLinkStateOf({ ...sent, farmerLinkRejectedAt: '2026-08-10T00:00:00.000Z' })).toBe('rejected');
    });

    it('is unconfirmed when this build got no receipt, or a receipt that does not confirm a link', () => {
      expect(farmerLinkStateOf({ ...sent, farmerLinkReasonCode: FARMER_LINK_RECEIPT_MISSING })).toBe('unconfirmed');
      expect(farmerLinkStateOf({ ...sent, farmerLinkStatus: 'not_requested' })).toBe('unconfirmed');
      expect(farmerLinkStateOf({ ...sent })).toBe('unconfirmed');
    });

    it('is not_recorded only for the legacy marker with no receipt', () => {
      expect(farmerLinkStateOf({ ...sent, farmerLinkReasonCode: FARMER_LINK_LEGACY_UNRECORDED })).toBe('not_recorded');
      expect(
        farmerLinkStateOf({ ...sent, farmerLinkStatus: 'linked', farmerLinkReasonCode: FARMER_LINK_LEGACY_UNRECORDED }),
      ).toBe('linked');
      expect(
        farmerLinkStateOf({
          ...sent,
          farmerLinkReasonCode: FARMER_LINK_LEGACY_UNRECORDED,
          farmerLinkRejectedAt: '2026-08-10T00:00:00.000Z',
        }),
      ).toBe('rejected');
    });
  });
});
