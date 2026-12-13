import NetInfo from '@react-native-community/netinfo';
import { and, eq, or } from 'drizzle-orm';
import * as Application from 'expo-application';
import { Platform } from 'react-native';

import type { CaneGuardDatabase } from '@/database/database';
import { StorageError } from '@/database/errors';
import { farmerInquiries, farmerInquiryPhotos, fieldReports, scanRecords } from '@/database/schema';
import type { MobileUser } from '@/features/auth/types';
import { diseaseCatalog } from '@/features/detection/constants/diseaseCatalog';
import { MODEL_LABELS, MODEL_VERSION } from '@/features/detection/constants/modelContract';
import { findScanRecordById } from '@/features/records/data/scanRecordRepository';
import { insertScanRecord } from '@/features/records/data/scanRecordWriteRepository';
import { compensateManagedImageCopy, copyScanImageToManagedStorage, deleteManagedScanImage, isManagedSourceScanImageUriForRecord } from '@/features/records/services/scanImageStorage';
import { createOrGetFieldReportDraft, finalizeFieldReport, saveManualMapLocation } from '@/features/reports/data/fieldReportRepository';
import { localValidationImage, prepareValidationImage } from './fixtureImage';

interface MobileFixture {
  REFERENCE_TIME: string;
  REPORT_IDS: readonly string[];
  fixtureScanId(reportId: string): string;
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const fixture = require('../stub-api/mobile-scenario') as MobileFixture;
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { VALIDATION_API } = require('../../scripts/android-validation-identity') as { VALIDATION_API: string };
const VALIDATION_OWNER = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';

export function isAndroidValidationRuntime(user: MobileUser | null): boolean {
  const api = process.env.EXPO_PUBLIC_API_BASE_URL;
  return __DEV__ && Platform.OS === 'android' &&
    Application.applicationId === 'com.niks0501.caneguard.validation' &&
    process.env.EXPO_PUBLIC_ANDROID_VALIDATION === '1' &&
    api === VALIDATION_API &&
    user?.uuid === VALIDATION_OWNER && user.role === 'field_reporter';
}

const fixtureWriters = new WeakSet<CaneGuardDatabase>();

function stage(name: string, state: 'start' | 'done') {
  console.info(`[android:validation] ${name} ${state} ${Math.round(performance.now())}ms`);
}

export async function prepareAndroidValidationImage(user: MobileUser): Promise<void> {
  if (!isAndroidValidationRuntime(user)) throw new Error('The isolated Android validation session is required.');
  const network = await NetInfo.fetch();
  if (network.isConnected !== true) throw new Error('Connect the validation emulator before preparing the image.');
  stage('image-prepare', 'start');
  await prepareValidationImage();
  stage('image-prepare', 'done');
}

async function withOfflineFixtures(database: CaneGuardDatabase, user: MobileUser, action: () => Promise<void>) {
  if (!isAndroidValidationRuntime(user)) throw new Error('The isolated Android validation session is required.');
  if (fixtureWriters.has(database)) throw new Error('A validation fixture change is already active.');
  fixtureWriters.add(database);
  try {
    stage('network', 'start');
    const network = await NetInfo.fetch();
    stage('network', 'done');
    if (network.isConnected !== false) throw new Error('Disconnect the validation emulator before changing fixtures.');
    await action();
  } finally {
    fixtureWriters.delete(database);
  }
}

function ownedFixtureScans(database: CaneGuardDatabase, user: MobileUser) {
  return database.transaction((tx) => fixture.REPORT_IDS.flatMap((reportId) => {
    const scanId = fixture.fixtureScanId(reportId);
    const scan = tx.select().from(scanRecords).where(eq(scanRecords.id, scanId)).get();
    const report = tx.select().from(fieldReports).where(eq(fieldReports.id, reportId)).get();
    const linkedReport = tx.select().from(fieldReports).where(eq(fieldReports.scanRecordId, scanId)).get();
    const inquiry = tx.select().from(farmerInquiries).where(or(eq(farmerInquiries.scanRecordId, scanId), eq(farmerInquiries.scanChainId, scanId))).get();
    const photo = tx.select().from(farmerInquiryPhotos).where(eq(farmerInquiryPhotos.scanRecordId, scanId)).get();
    const followUp = tx.select().from(scanRecords).where(eq(scanRecords.followsUpScanId, scanId)).get();
    if (inquiry || photo || followUp || (report && (report.scanRecordId !== scanId || report.submitterIdentity !== user.uuid || report.syncStatus === 'syncing')) ||
        (linkedReport && linkedReport.id !== reportId) || (report && !scan)) {
      throw new Error('A fixture identity has unexpected related data.');
    }
    if (!scan) return [];
    const directory = scan.managedImageUri.slice(0, scan.managedImageUri.lastIndexOf('/') + 1);
    const submissionUri = `${directory}${scanId}.submission.jpg`;
    if (scan.ownerIdentity !== user.uuid || scan.createdAt !== fixture.REFERENCE_TIME ||
        !isManagedSourceScanImageUriForRecord(scan.managedImageUri, scanId, user.uuid) ||
        (scan.submissionImageUri && scan.submissionImageUri !== submissionUri && scan.submissionImageUri !== scan.managedImageUri)) {
      throw new Error('A fixture scan does not match its expected owner or image.');
    }
    return [{ scanId, image: scan.managedImageUri, submissionUri, displayUri: `${directory}${scanId}.display.jpg` }];
  }));
}

export async function cleanAndroidValidationReports(database: CaneGuardDatabase, user: MobileUser): Promise<void> {
  await withOfflineFixtures(database, user, async () => {
    const scans = ownedFixtureScans(database, user);
    for (const scan of scans) {
      for (const uri of [scan.image, scan.submissionUri, scan.displayUri]) {
        deleteManagedScanImage(uri, user.uuid);
        deleteManagedScanImage(uri + '.backup', user.uuid);
      }
    }
    database.transaction((tx) => {
      for (const scan of scans) {
        tx.delete(scanRecords).where(and(eq(scanRecords.id, scan.scanId), eq(scanRecords.ownerIdentity, user.uuid))).run();
      }
    });
  });
}

export async function seedAndroidValidationReports(database: CaneGuardDatabase, user: MobileUser): Promise<void> {
  await withOfflineFixtures(database, user, async () => {
    stage('ownership', 'start');
    ownedFixtureScans(database, user);
    stage('ownership', 'done');
    stage('image-verify', 'start');
    const imageUri = await localValidationImage();
    stage('image-verify', 'done');
    stage('reports', 'start');
    for (const reportId of fixture.REPORT_IDS) {
      const scanId = fixture.fixtureScanId(reportId);
      try {
        await findScanRecordById(database, scanId, user.uuid);
      } catch (error: unknown) {
        if (!(error instanceof StorageError) || error.code !== 'RECORD_NOT_FOUND') throw error;
        stage('media-copy', 'start');
        const image = await copyScanImageToManagedStorage({
          ownerIdentity: user.uuid,
          recordId: scanId,
          sourceUri: imageUri,
          sourceType: 'gallery',
          sourceMimeType: 'image/jpeg',
          sourceWidth: 1589,
          sourceHeight: 2116,
        });
        stage('media-copy', 'done');
        try {
          await insertScanRecord(database, {
            id: scanId,
            ownerIdentity: user.uuid,
            managedImageUri: image.managedUri,
            imageMimeType: image.mimeType,
            imageSizeBytes: image.sizeBytes,
            imageSourceType: 'gallery',
            sourceWidth: 1589,
            sourceHeight: 2116,
            predictedLabel: 'mosaic',
            confidence: 0.91,
            classScores: MODEL_LABELS.map((label) => ({ label, score: label === 'mosaic' ? 0.91 : 0.03 })),
            checklistConsistency: 'consistent',
            reportedSeverity: null,
            symptoms: ['mosaic'],
            qualityWarnings: [],
            decisionSupportWording: diseaseCatalog.mosaic.decisionSupportWording,
            modelVersion: MODEL_VERSION,
            preprocessMs: 40,
            inferenceMs: 120,
            totalMs: 160,
            barangay: 'Validation barangay',
            createdAt: fixture.REFERENCE_TIME,
            updatedAt: fixture.REFERENCE_TIME,
          });
        } catch (error: unknown) {
          const cleanup = compensateManagedImageCopy(image.managedUri, user.uuid);
          if (!cleanup.cleanedUp) throw new Error('The validation fixture image could not be cleaned up.');
          throw error;
        }
      }
      const report = await createOrGetFieldReportDraft(database, {
        id: reportId,
        scanRecordId: scanId,
        submitterIdentity: user.uuid,
        submitterRole: 'field_reporter',
        createdAt: fixture.REFERENCE_TIME,
        province: 'Validation province',
        municipality: 'Validation municipality',
      });
      if (report.id !== reportId) throw new Error('A validation scan is already linked to another report.');
      if (report.authoringState === 'finalized') continue;
      await saveManualMapLocation(database, reportId, user.uuid, {
        latitude: 10.7, longitude: 122.9, selectedAt: fixture.REFERENCE_TIME, updatedAt: fixture.REFERENCE_TIME,
      });
      const result = await finalizeFieldReport(database, reportId, user.uuid, {
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        barangay: 'Validation barangay',
        farmerOrFarmOwnerName: 'Validation farm',
        province: 'Validation province',
        municipality: 'Validation municipality',
        submittedAt: fixture.REFERENCE_TIME,
        updatedAt: fixture.REFERENCE_TIME,
      });
      if (result.status !== 'finalized') throw new Error('A validation report is missing required evidence: ' + result.missingRequirements.join(', '));
    }
    stage('reports', 'done');
  });
}
