import NetInfo from '@react-native-community/netinfo';
import * as Application from 'expo-application';
import { Platform } from 'react-native';

import type { MobileUser } from '@/features/auth/types';
import { findFieldReportUploadRecord } from '@/features/reports/data/fieldReportSyncRepository';
import { mapFieldReportToMultipart } from '@/features/sync/mappers/reportMultipartMapper';
import { insertScan, openFarmerTestDatabase } from '../../../test/farmerCareTestDatabase';
import { cleanAndroidValidationReports, isAndroidValidationRuntime, prepareAndroidValidationImage, seedAndroidValidationReports } from '../seedReports';
import { prepareValidationImage } from '../fixtureImage';

jest.mock('expo-application', () => ({ applicationId: 'com.niks0501.caneguard.validation' }));
jest.mock('../fixtureImage', () => ({
  localValidationImage: async () => 'file:///fixture.jpg',
  prepareValidationImage: jest.fn(async () => {}),
}));
jest.mock('@react-native-community/netinfo', () => ({ __esModule: true, default: { fetch: jest.fn(async () => ({ isConnected: false })) } }));
jest.mock('@/features/records/services/scanImageStorage', () => {
  const actual = jest.requireActual('@/features/records/services/scanImageStorage');
  return {
    ...actual,
    copyScanImageToManagedStorage: async ({ ownerIdentity, recordId }: { ownerIdentity: string; recordId: string }) => ({
      managedUri: `file:///documents/caneguard/scan-images/${ownerIdentity}/${recordId}.jpg`,
      mimeType: 'image/jpeg', sizeBytes: 4096,
    }),
    isManagedSourceScanImageUriForRecord: () => true,
    managedImageExists: () => true,
    deleteManagedScanImage: () => ({ alreadyMissing: false, deleted: true }),
  };
});
jest.mock('@/features/records/services/submissionImageStorage', () => ({
  prepareSubmissionImage: async ({ sourceUri }: { sourceUri: string }) => ({
    artifact: { uri: sourceUri, mimeType: 'image/jpeg', sizeBytes: 4096 },
    created: false,
    requiresPersistence: true,
  }),
}));

// The Node stub owns these fixtures and does not emit TypeScript declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { FAKE_ACCOUNT } = require('../../stub-api/fixtures') as { FAKE_ACCOUNT: MobileUser };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { REPORT_IDS } = require('../../stub-api/mobile-scenario') as { REPORT_IDS: string[] };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { VALIDATION_API, PAIRED_API } = require('../../../scripts/android-validation-identity') as { VALIDATION_API: string; PAIRED_API: string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildValidationEnv } = require('../../../scripts/live-up') as { buildValidationEnv: (options: { apiBaseUrl: string; today: string; baseEnv: object; paired?: boolean }) => Record<string, string> };

describe('approved Android validation fixture isolation', () => {
  const originalPlatform = Platform.OS;
  const originalApi = process.env.EXPO_PUBLIC_API_BASE_URL;
  const originalFlag = process.env.EXPO_PUBLIC_ANDROID_VALIDATION;

  beforeEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const env = buildValidationEnv({ apiBaseUrl: VALIDATION_API, today: '2026-11-01', baseEnv: {} });
    process.env.EXPO_PUBLIC_API_BASE_URL = env.EXPO_PUBLIC_API_BASE_URL;
    process.env.EXPO_PUBLIC_ANDROID_VALIDATION = '1';
    jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: false } as Awaited<ReturnType<typeof NetInfo.fetch>>);
  });
  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalPlatform });
    if (originalApi === undefined) delete process.env.EXPO_PUBLIC_API_BASE_URL;
    else process.env.EXPO_PUBLIC_API_BASE_URL = originalApi;
    if (originalFlag === undefined) delete process.env.EXPO_PUBLIC_ANDROID_VALIDATION;
    else process.env.EXPO_PUBLIC_ANDROID_VALIDATION = originalFlag;
  });

  it('allows fixture writes only for the isolated package, loopback stub and fake field reporter', () => {
    expect(isAndroidValidationRuntime(FAKE_ACCOUNT)).toBe(true);
    expect(isAndroidValidationRuntime({ ...FAKE_ACCOUNT, uuid: '51214146-7439-48e0-aef4-d0e003f194b4' })).toBe(false);
    process.env.EXPO_PUBLIC_ANDROID_VALIDATION = '0';
    expect(isAndroidValidationRuntime(FAKE_ACCOUNT)).toBe(false);
    process.env.EXPO_PUBLIC_ANDROID_VALIDATION = '1';
    Object.defineProperty(Application, 'applicationId', { configurable: true, value: 'com.niks0501.caneguard' });
    expect(isAndroidValidationRuntime(FAKE_ACCOUNT)).toBe(false);
    Object.defineProperty(Application, 'applicationId', { configurable: true, value: 'com.niks0501.caneguard.validation' });
    for (const api of [PAIRED_API, 'http://127.0.0.1:8210', 'http://10.0.2.2:8210/path', 'https://example.org']) {
      process.env.EXPO_PUBLIC_API_BASE_URL = api;
      expect(isAndroidValidationRuntime(FAKE_ACCOUNT)).toBe(false);
    }
  });

  it('prepares the image only for the isolated reporter while connected', async () => {
    jest.mocked(prepareValidationImage).mockClear();
    await expect(prepareAndroidValidationImage(FAKE_ACCOUNT)).rejects.toThrow(/Connect/);
    expect(prepareValidationImage).not.toHaveBeenCalled();
    jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true } as Awaited<ReturnType<typeof NetInfo.fetch>>);
    await expect(prepareAndroidValidationImage({ ...FAKE_ACCOUNT, uuid: '51214146-7439-48e0-aef4-d0e003f194b4' })).rejects.toThrow(/isolated/);
    expect(prepareValidationImage).not.toHaveBeenCalled();
    await prepareAndroidValidationImage(FAKE_ACCOUNT);
    expect(prepareValidationImage).toHaveBeenCalledTimes(1);
  });

  it('rejects fixture writes while online', async () => {
    jest.mocked(NetInfo.fetch).mockResolvedValue({ isConnected: true } as Awaited<ReturnType<typeof NetInfo.fetch>>);
    const { database, native } = openFarmerTestDatabase();
    try {
      await expect(seedAndroidValidationReports(database, FAKE_ACCOUNT)).rejects.toThrow(/Disconnect/);
      expect(native.prepare('SELECT count(*) AS count FROM field_reports').get()?.count).toBe(0);
    } finally {
      native.close();
    }
  });

  it('refuses fixture cleanup if an expected scan belongs to another account', async () => {
    const { database, native } = openFarmerTestDatabase();
    try {
      await seedAndroidValidationReports(database, FAKE_ACCOUNT);
      native.prepare('UPDATE scan_records SET owner_identity = ? WHERE id = ?').run(
        '51214146-7439-48e0-aef4-d0e003f194b4', REPORT_IDS[0].replace('019a0000', '019a0001'),
      );
      await expect(cleanAndroidValidationReports(database, FAKE_ACCOUNT)).rejects.toThrow(/expected owner/);
      expect(native.prepare('SELECT count(*) AS count FROM scan_records').get()?.count).toBe(5);
    } finally {
      native.close();
    }
  });

  it('rejects a conflicting fixture identity before creating any of the five reports', async () => {
    const { database, native } = openFarmerTestDatabase();
    try {
      const conflict = REPORT_IDS[4].replace('019a0000', '019a0001');
      insertScan(database, { id: conflict, owner: FAKE_ACCOUNT.uuid });
      await expect(seedAndroidValidationReports(database, FAKE_ACCOUNT)).rejects.toThrow(/expected owner or image/);
      expect(native.prepare('SELECT id FROM scan_records').all().map((row) => row.id)).toEqual([conflict]);
      expect(native.prepare('SELECT count(*) AS count FROM field_reports').get()?.count).toBe(0);
    } finally {
      native.close();
    }
  });

  it('produces five offline fixtures that the real report upload mapper accepts', async () => {
    const { database, native } = openFarmerTestDatabase();
    try {
      await seedAndroidValidationReports(database, FAKE_ACCOUNT);
      for (const id of REPORT_IDS) {
        const record = await findFieldReportUploadRecord(database, id, FAKE_ACCOUNT.uuid);
        const form = mapFieldReportToMultipart(record, {
          imageExists: () => true,
          createImageFile: () => new Blob([new Uint8Array(4096)], { type: 'image/jpeg' }),
        });
        expect(form.get('client_uuid')).toBe(id);
        expect(form.getAll('symptom_keys[]')).toEqual(['mosaic']);
      }
    } finally {
      native.close();
    }
  });

  it('seeds five pending reports once and cleans only their identities', async () => {
    const { database, native } = openFarmerTestDatabase();
    try {
      await seedAndroidValidationReports(database, FAKE_ACCOUNT);
      await seedAndroidValidationReports(database, FAKE_ACCOUNT);
      const reports = native.prepare('SELECT id, sync_status FROM field_reports ORDER BY id').all();
      expect(reports.map((row) => row.id)).toEqual(REPORT_IDS);
      expect(reports.map((row) => row.sync_status)).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
      expect(native.prepare('SELECT count(*) AS count FROM scan_records').get()?.count).toBe(5);
      const unrelatedId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
      insertScan(database, { id: unrelatedId, owner: FAKE_ACCOUNT.uuid });
      await cleanAndroidValidationReports(database, FAKE_ACCOUNT);
      expect(native.prepare('SELECT count(*) AS count FROM field_reports').get()?.count).toBe(0);
      expect(native.prepare('SELECT id FROM scan_records').all().map((row) => row.id)).toEqual([unrelatedId]);
      await seedAndroidValidationReports(database, FAKE_ACCOUNT);
      expect(native.prepare('SELECT id FROM field_reports ORDER BY id').all().map((row) => row.id)).toEqual(REPORT_IDS);
    } finally {
      native.close();
    }
  });
});
