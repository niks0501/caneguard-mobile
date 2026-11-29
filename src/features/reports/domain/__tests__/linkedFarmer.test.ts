import {
  canLookUpFarmers,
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
});
