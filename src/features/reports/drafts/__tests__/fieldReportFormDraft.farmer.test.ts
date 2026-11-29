import type { CaneGuardDatabase } from '@/database/database';
import {
  readFieldReportFormCheckpoint,
  writeFieldReportFormCheckpoint,
  type FieldReportFormCheckpoint,
} from '@/features/reports/drafts/fieldReportFormDraft';

const mockStore = new Map<string, { payload: unknown; updatedAt: string }>();
jest.mock('@/database/localDraftRepository', () => ({
  deleteLocalDraft: jest.fn(),
  readLocalDraft: (_db: unknown, owner: string, kind: string, key: string) =>
    mockStore.has(`${owner}|${kind}|${key}`)
      ? { ...mockStore.get(`${owner}|${kind}|${key}`) }
      : null,
  saveLocalDraft: async (_db: unknown, input: { ownerIdentity: string; kind: string; draftKey: string; payload: unknown }) => {
    mockStore.set(`${input.ownerIdentity}|${input.kind}|${input.draftKey}`, {
      payload: JSON.parse(JSON.stringify(input.payload)),
      updatedAt: '2026-08-10T01:00:00.000Z',
    });
  },
}));

const DATABASE = {} as CaneGuardDatabase;
const OWNER = 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17';
const ANA = { uuid: '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10', name: 'Ana Reyes', barangay: 'Wawa' };

function checkpoint(overrides: Partial<FieldReportFormCheckpoint> = {}): FieldReportFormCheckpoint {
  return {
    affectedAreaChoice: null,
    affectedAreaText: '',
    affectedPortionChoice: null,
    affectedPortionText: '',
    barangay: 'Wawa',
    caneClass: '',
    cropAge: '',
    farmerName: 'Maria Santos',
    mismatchReported: null,
    municipality: 'Nasugbu',
    notes: '',
    province: 'Batangas',
    reporterObservationText: '',
    reporterSuspectedCondition: '',
    savedAt: '2026-08-10T01:00:00.000Z',
    step: 1,
    variety: '',
    ...overrides,
  };
}

describe('form checkpoint with a registered farmer', () => {
  beforeEach(() => mockStore.clear());

  it('keeps the chosen farmer beside the typed name across a restart', async () => {
    await writeFieldReportFormCheckpoint(DATABASE, OWNER, 'r1', checkpoint({ farmerUser: ANA }));
    const read = readFieldReportFormCheckpoint(DATABASE, OWNER, 'r1', 'draft');
    expect(read?.checkpoint.farmerUser).toEqual(ANA);
    expect(read?.checkpoint.farmerName).toBe('Maria Santos');
  });

  it('reads a checkpoint saved before the picker as having no farmer', async () => {
    await writeFieldReportFormCheckpoint(DATABASE, OWNER, 'r2', checkpoint());
    expect(readFieldReportFormCheckpoint(DATABASE, OWNER, 'r2', 'draft')?.checkpoint.farmerUser).toBeNull();
  });

  it('drops a malformed stored farmer instead of applying it', async () => {
    await writeFieldReportFormCheckpoint(
      DATABASE,
      OWNER,
      'r3',
      checkpoint({ farmerUser: { uuid: 'nope', name: 'X', barangay: 'Y' } }),
    );
    expect(readFieldReportFormCheckpoint(DATABASE, OWNER, 'r3', 'draft')?.checkpoint.farmerUser).toBeNull();
  });
});
