import { FARMER_A, insertScan, openFarmerTestDatabase } from '../../../../../test/farmerCareTestDatabase';
import { createOrGetFieldReportDraft, saveGpsCapture, saveManualMapLocation } from '@/features/reports/data/fieldReportRepository';

it('upgrades an automatic GPS fix but never replaces a newer manual pin', async () => {
  const { database, native } = openFarmerTestDatabase();
  const scanId = '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2';
  const reportId = '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e';
  insertScan(database, { id: scanId, owner: FARMER_A });
  await createOrGetFieldReportDraft(database, { id: reportId, scanRecordId: scanId, submitterIdentity: FARMER_A, submitterRole: 'field_reporter', createdAt: '2026-08-10T01:00:00.000Z' });
  await saveGpsCapture(database, reportId, FARMER_A, { latitude: 14.066, longitude: 120.631, accuracy: 30, outcome: 'low_accuracy', capturedAt: '2026-08-10T01:01:00.000Z', updatedAt: '2026-08-10T01:01:00.000Z' });
  const improved = await saveGpsCapture(database, reportId, FARMER_A, { latitude: 14.0667, longitude: 120.6319, accuracy: 8, outcome: 'low_accuracy', capturedAt: '2026-08-10T01:02:00.000Z', expectedAutomaticGpsAt: '2026-08-10T01:01:00.000Z', updatedAt: '2026-08-10T01:02:00.000Z' });
  expect(improved).toMatchObject({ locationSource: 'gps', finalLatitude: 14.0667, gpsAccuracy: 8 });
  await saveManualMapLocation(database, reportId, FARMER_A, { latitude: 14.07, longitude: 120.64, selectedAt: '2026-08-10T01:03:00.000Z', updatedAt: '2026-08-10T01:03:00.000Z' });
  const protectedPin = await saveGpsCapture(database, reportId, FARMER_A, { latitude: 14.0668, longitude: 120.6318, accuracy: 4, outcome: 'resolved', capturedAt: '2026-08-10T01:04:00.000Z', expectedAutomaticGpsAt: '2026-08-10T01:02:00.000Z', updatedAt: '2026-08-10T01:04:00.000Z' });
  expect(protectedPin).toMatchObject({ locationSource: 'manual_map', finalLatitude: 14.07, finalLongitude: 120.64 });
  native.close();
});
