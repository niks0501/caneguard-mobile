import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import type { ScanRecordDetails } from '@/features/records/domain/recordTypes';
import type { FieldReport } from '@/features/reports/domain/fieldReportTypes';
import { getSubmissionImageUri } from '@/features/records/services/scanImageStorage';
import { mapFieldReportToMultipart } from '@/features/sync/mappers/reportMultipartMapper';

interface CanonicalScalarRules {
  type?: string;
  enum?: string[];
  accepted_wire_values?: (boolean | number | string)[];
  max_length?: number;
  minimum?: number;
  maximum?: number;
  exclusive_minimum?: number;
}

interface CanonicalField extends CanonicalScalarRules {
  wire_type?: string;
  wire_name_template?: string;
  required?: boolean;
  min_items?: number;
  min_properties?: number;
  max_properties?: number;
  required_keys?: string[];
  additional_properties?: boolean;
  key_pattern?: string;
  items?: CanonicalScalarRules;
  values?: CanonicalScalarRules;
  formats?: { mime_types: string[] }[];
  max_bytes?: number;
  conditions?: CanonicalCondition[];
  nullable?: boolean;
}

interface CanonicalCondition {
  rule: string;
  value_field?: string;
  fields?: string[];
  field?: string;
  value?: string;
  required_keys?: string[];
  additional_properties?: boolean;
}

interface CanonicalContract {
  contract: string;
  version: number;
  fields: Record<string, CanonicalField>;
}

type MultipartPart = [string, unknown];

const CANONICAL = JSON.parse(
  readFileSync(
    resolve(__dirname, '../../../../../references/mobile-report-upload-v3.json'),
    'utf8',
  ),
) as CanonicalContract;

const SCAN: ScanRecordDetails = {
  authorityReview: null,
  hasLinkedFieldReport: false,
  id: '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
  ownerIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
  managedImageUri: 'file:///documents/caneguard/scan-images/a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17/2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2.jpg',
  submissionImageUri: getSubmissionImageUri(
    '2b4666c0-ad10-4d0d-a233-cf9f8ef73ed2',
    'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
  ),
  submissionImageMimeType: 'image/jpeg',
  submissionImageSizeBytes: 4096,
  predictedLabel: 'rust',
  confidence: 0.82,
  barangay: null,
  syncStatus: 'local_only',
  createdAt: '2026-07-25T05:30:00.000Z',
  imageMimeType: 'image/jpeg',
  imageSizeBytes: 4096,
  imageSourceType: 'camera',
  sourceWidth: 1200,
  sourceHeight: 900,
  checklistConsistency: 'consistent',
  reportedSeverity: 'Moderate',
  decisionSupportWording: 'Possible result only. This output does not confirm a disease.',
  modelVersion: 'v1.0-mobilenetv2',
  preprocessMs: 4.25,
  inferenceMs: 8.5,
  totalMs: 12.75,
  remoteId: null,
  updatedAt: '2026-07-25T05:30:00.000Z',
  syncAttemptCount: 0,
  lastSyncErrorCode: null,
  lastSyncAttemptAt: null,
  lastSyncedAt: null,
  classScores: [
    { label: 'healthy', score: 0.05 },
    { label: 'mosaic', score: 0.13 },
    { label: 'rust', score: 0.82 },
    { label: 'smut', score: 0 },
  ],
  symptoms: ['rust'],
  qualityWarnings: ['too-dark'],
};

const REPORT: FieldReport = {
  authorityReview: null,
  id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e',
  scanRecordId: SCAN.id,
  authoringState: 'finalized',
  farmerOrFarmOwnerName: 'Maria Santos',
  province: 'Batangas',
  municipality: 'Nasugbu',
  barangay: 'Wawa',
  plotAreaHectares: null,
  plotAreaMeasurement: 'not_measured',
  affectedAreaHectares: null,
  affectedAreaMeasurement: 'not_measured',
  affectedPortionPercent: null,
  affectedPortionMeasurement: 'not_measured',
  locationUnavailableReason: null,
  sugarcaneVariety: null,
  cropAge: null,
  caneClass: null,
  fieldNotes: null,
  mismatchReported: null,
  reporterObservationText: null,
  reporterSuspectedCondition: null,
  submitterIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
  submitterRole: 'field_reporter',
  finalLatitude: 14.0667,
  finalLongitude: 120.6319,
  locationSource: 'gps',
  gpsAccuracy: 4.2,
  gpsAttemptLatitude: 14.0667,
  gpsAttemptLongitude: 120.6319,
  gpsAttemptAccuracy: 4.2,
  gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
  gpsCaptureOutcome: 'resolved',
  gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
  manualLocationSelectedAt: null,
  observedAt: SCAN.createdAt,
  submittedAt: '2026-08-10T03:00:00.000Z',
  syncStatus: 'pending',
  remoteId: null,
  syncAttemptCount: 0,
  lastSyncErrorCode: null,
  lastSyncAttemptAt: null,
  lastSyncedAt: null,
  createdAt: '2026-08-10T01:00:00.000Z',
  updatedAt: '2026-08-10T03:00:00.000Z',
};

class TestFormData {
  readonly _parts: MultipartPart[] = [];

  append(name: string, value: unknown): void {
    this._parts.push([name, value]);
  }
}

const OriginalFormData = global.FormData;

beforeAll(() => {
  global.FormData = TestFormData as unknown as typeof FormData;
});

afterAll(() => {
  global.FormData = OriginalFormData;
});

describe('mobile-report-upload-v3 producer contract', () => {
  it('proves a complete mobile payload is inside the canonical artifact', () => {
    expect(CANONICAL.contract).toBe('mobile-report-upload-v3');
    expect(CANONICAL.version).toBe(3);
    expectCanonicalV3(map());
  });

  it('never sends server-owned authority review snapshot fields', () => {
    const form = map({ authorityReview: {
      feedback: { authorLabel: 'Authority staff', message: 'private review notes', updatedAt: REPORT.submittedAt },
      fetchedAt: REPORT.submittedAt,
      rawStatus: 'resolved',
      referenceCode: 'SERVER-123',
      reviewedAt: REPORT.submittedAt,
      statusKind: 'resolved',
      statusLabel: 'Resolved',
      statusUpdatedAt: REPORT.submittedAt,
    } });
    const serverOwnedNames = ['review_status', 'review_notes', 'reviewed_at', 'reviewer_id', 'lock_version', 'case_state', 'verification_outcome', 'field_validation_state', 'referral_state', 'authority_classified_condition'];
    expect(parts(form).map(([name]) => name)).not.toEqual(expect.arrayContaining(serverOwnedNames));
    expect(JSON.stringify(parts(form))).not.toContain('private review notes');
    expect(JSON.stringify(parts(form))).not.toContain('SERVER-123');
  });

  it('sends precise coordinate values without client-side rounding', () => {
    const latitude = 14.0667123456789;
    const longitude = 120.6319123456789;
    const form = map({ finalLatitude: latitude, finalLongitude: longitude });
    const multipart = parts(form);
    expect(scalarValue(multipart, 'final_latitude')).toBe(String(latitude));
    expect(scalarValue(multipart, 'final_longitude')).toBe(String(longitude));
  });

  it('accepts RSSI as reporter observation while retaining the four-class model contract', () => {
    const form = map({
      mismatchReported: true,
      reporterSuspectedCondition: 'RSSI',
      reporterObservationText: 'RSSI concern was observed in the field.',
    });

    expectCanonicalV3(form);
    expect(scalarValue(parts(form), 'reporter_suspected_condition')).toBe('RSSI');
    expect(scalarValue(parts(form), 'predicted_label')).toBe('rust');
    expect(
      parts(form).filter(([name]) => name.startsWith('class_scores[')),
    ).toHaveLength(4);
  });

  it('accepts future model class keys within the widened contract', () => {
    const form = map(undefined, {
      modelVersion: 'v2.0-cane-model',
      classScores: [...SCAN.classScores, { label: 'wilt', score: 0.1 }],
    });
    expectCanonicalV3(form);
    expect(scalarValue(parts(form), 'model_version')).toBe('v2.0-cane-model');
    expect(scalarValue(parts(form), 'class_scores[wilt]')).toBe('0.1');
  });

  it('accepts a finalized report with unavailable location provenance', () => {
    const form = map({
      finalLatitude: null,
      finalLongitude: null,
      gpsAccuracy: null,
      locationSource: 'unavailable',
      locationUnavailableReason: 'offline_no_map',
    });

    expectCanonicalV3(form);
    expect(scalarValue(parts(form), 'location_source')).toBe('unavailable');
    expect(scalarValue(parts(form), 'location_unavailable_reason')).toBe(
      'offline_no_map',
    );
    expect(scalarValue(parts(form), 'final_latitude')).toBeUndefined();
    expect(scalarValue(parts(form), 'final_longitude')).toBeUndefined();
    expect(scalarValue(parts(form), 'gps_accuracy')).toBeUndefined();
  });

  it('accepts an RSSI reporter concern that agrees with the Possible Condition', () => {
    const form = map({
      mismatchReported: false,
      reporterSuspectedCondition: 'RSSI',
      reporterObservationText: 'RSSI concern was observed in the field.',
    });

    expectCanonicalV3(form);
    expect(scalarValue(parts(form), 'mismatch_reported')).toBe('0');
    expect(scalarValue(parts(form), 'reporter_suspected_condition')).toBe('RSSI');
    expect(scalarValue(parts(form), 'predicted_label')).toBe('rust');
  });

  it('rejects undeclared names and missing required fields using the canonical artifact', () => {
    const form = map() as unknown as TestFormData;
    form.append('submitted_at', REPORT.submittedAt);
    expect(() =>
      expectCanonicalV3(form as unknown as FormData),
    ).toThrow(/undeclared multipart field.*submitted_at/i);

    const withoutImage = formFromParts(
      parts(map()).filter(([name]) => name !== 'image'),
    );
    expect(() => expectCanonicalV3(withoutImage)).toThrow(
      /required canonical field "image" is missing/i,
    );

    const withoutSymptoms = formFromParts(
      parts(map()).filter(([name]) => name !== 'symptom_keys[]'),
    );
    expect(() => expectCanonicalV3(withoutSymptoms)).toThrow(
      /required canonical field "symptom_keys" is missing/i,
    );
  });

  it.each([
    ['invalid Field Report UUID', { report: { id: 'not-a-uuid' } }],
    ['invalid Scan Record UUID', { scan: { id: 'not-a-uuid' } }],
    ['unsupported image source enum', { scan: { imageSourceType: 'import' } }],
    ['unsupported predicted label enum', { scan: { predictedLabel: 'blight' } }],
    ['unsupported reported severity enum', { scan: { reportedSeverity: 'Critical' } }],
    ['invalid mismatch boolean value', { report: { mismatchReported: 'yes' } }],
    ['unsupported class score key', { scan: { classScores: [{ label: 'blight', score: 0.1 }, { label: 'mosaic', score: 0.1 }, { label: 'rust', score: 0.8 }, { label: 'smut', score: 0 }] } }],
    ['unsupported symptom array value', { scan: { symptoms: ['blight'] } }],
    ['duplicate symptom array value', { scan: { symptoms: ['rust', 'rust'] } }],
    ['empty required symptom array', { scan: { symptoms: [] } }],
    ['unsupported quality warning array value', { scan: { qualityWarnings: ['blurry'] } }],
    ['duplicate quality warning array value', { scan: { qualityWarnings: ['too-dark', 'too-dark'] } }],
    ['confidence above one', { scan: { confidence: 1.01 } }],
    ['class score below zero', { scan: { classScores: [{ label: 'healthy', score: -0.01 }, { label: 'mosaic', score: 0.1 }, { label: 'rust', score: 0.9 }, { label: 'smut', score: 0 }] } }],
    ['source width above canonical maximum', { scan: { sourceWidth: 50_001 } }],
    ['source height below canonical minimum', { scan: { sourceHeight: 0 } }],
    ['processing timing above canonical maximum', { scan: { totalMs: 1_000_000_000 } }],
    ['latitude outside canonical range', { report: { finalLatitude: 90.01 } }],
    ['longitude outside canonical range', { report: { finalLongitude: -180.01 } }],
    ['negative GPS accuracy', { report: { gpsAccuracy: -0.01 } }],
    ['negative affected area', { report: { affectedAreaHectares: -0.0001 } }],
    ['zero plot area', { report: { plotAreaHectares: 0 } }],
    ['negative plot area', { report: { plotAreaHectares: -1 } }],
    ['plot area above the canonical maximum', { report: { plotAreaHectares: 100_000_000 } }],
    ['affected portion above one hundred', { report: { affectedPortionPercent: 100.01 } }],
    ['checklist text above canonical maximum', { scan: { checklistConsistency: 'x'.repeat(41) } }],
    ['farmer name above canonical maximum', { report: { farmerOrFarmOwnerName: 'x'.repeat(161) } }],
    ['barangay above canonical maximum', { report: { barangay: 'x'.repeat(121) } }],
    ['province above canonical maximum', { report: { province: 'x'.repeat(121) } }],
    ['municipality above canonical maximum', { report: { municipality: 'x'.repeat(121) } }],
    ['suspected condition above canonical maximum', { report: { reporterSuspectedCondition: 'x'.repeat(121) } }],
    ['observation text above canonical maximum', { report: { reporterObservationText: 'x'.repeat(1_001) } }],
    ['sugarcane variety above mobile maximum', { report: { sugarcaneVariety: 'x'.repeat(101) } }],
    ['crop age above mobile maximum', { report: { cropAge: 'x'.repeat(101) } }],
    ['cane class above mobile maximum', { report: { caneClass: 'x'.repeat(101) } }],
    ['field notes above contract maximum', { report: { fieldNotes: 'x'.repeat(5_001) } }],
    ['unanswered owner name', { report: { farmerOrFarmOwnerName: null } }],
    ['model version above canonical maximum', { scan: { modelVersion: 'x'.repeat(101) } }],
    ['invalid observed timestamp', { report: { observedAt: 'not-a-date' } }],
    ['invalid captured timestamp', { scan: { createdAt: 'not-a-date' } }],
  ] as [string, { report?: object; scan?: object }][])('rejects %s', (_name, overrides) => {
    expect(() => map(overrides.report, overrides.scan)).toThrow(
      expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }),
    );
  });

  it.each([
    ['GPS location without accuracy', { locationSource: 'gps', gpsAccuracy: null }],
    ['manual location with GPS accuracy', { locationSource: 'manual_map', gpsAccuracy: 4.2 }],
    ['manual location without coordinates', { locationSource: 'manual_map', finalLatitude: null }],
    ['unsupported location source', { locationSource: 'device' }],
  ] as [string, object][])('rejects invalid conditional location fields: %s', (_name, report) => {
    expect(() => map(report)).toThrow(
      expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }),
    );
  });

  // AC-1: a 1.20 ha plot with a 0.30 ha affected polygon keeps three separate figures on the wire.
  it('maps plot area, affected ground and affected share to separate v3 fields', () => {
    const form = map({
      plotAreaHectares: 1.2,
      affectedAreaHectares: 0.3,
      affectedPortionPercent: 25,
    });
    expectCanonicalV3(form);
    const multipart = parts(form);
    expect(scalarValue(multipart, 'plot_area_hectares')).toBe('1.2');
    expect(scalarValue(multipart, 'plot_area_measurement')).toBe('measured');
    expect(scalarValue(multipart, 'affected_area_hectares')).toBe('0.3');
    expect(scalarValue(multipart, 'affected_area_measurement')).toBe('measured');
    expect(scalarValue(multipart, 'affected_portion_percent')).toBe('25');
    expect(scalarValue(multipart, 'affected_portion_measurement')).toBe('measured');
  });

  // AC-2: a plot-only survey sends the plot and leaves the affected figures not measured.
  it('sends a plot-only measurement without any affected area', () => {
    const form = map({ plotAreaHectares: 1.2 });
    expectCanonicalV3(form);
    const multipart = parts(form);
    expect(scalarValue(multipart, 'plot_area_hectares')).toBe('1.2');
    expect(scalarValue(multipart, 'affected_area_hectares')).toBeUndefined();
    expect(scalarValue(multipart, 'affected_area_measurement')).toBe('not_measured');
    expect(scalarValue(multipart, 'affected_portion_percent')).toBeUndefined();
    expect(scalarValue(multipart, 'affected_portion_measurement')).toBe('not_measured');
  });

  // AC-4(b): a confirmed zero is measured 0 ha and 0%, accepted by the widened minimum of 0.
  it('accepts a confirmed zero affected area and portion', () => {
    const form = map({ plotAreaHectares: 1.2, affectedAreaHectares: 0, affectedPortionPercent: 0 });
    expectCanonicalV3(form);
    const multipart = parts(form);
    expect(scalarValue(multipart, 'affected_area_hectares')).toBe('0');
    expect(scalarValue(multipart, 'affected_area_measurement')).toBe('measured');
    expect(scalarValue(multipart, 'affected_portion_percent')).toBe('0');
    expect(scalarValue(multipart, 'affected_portion_measurement')).toBe('measured');
    expect(CANONICAL.fields.affected_area_hectares.minimum).toBe(0);
  });

  // AC-4(c): a 40 m² patch keeps four decimals instead of rounding to 0.
  it('keeps a 40 m² patch at 0.004 ha', () => {
    const form = map({ plotAreaHectares: 1.2, affectedAreaHectares: 0.004, affectedPortionPercent: 0.3 });
    expectCanonicalV3(form);
    expect(scalarValue(parts(form), 'affected_area_hectares')).toBe('0.004');
  });

  // Intent: a report finalized before plot area existed still maps and states the plot as not measured.
  it('states an absent plot area as not measured', () => {
    const { plotAreaHectares: _plot, plotAreaMeasurement: _measurement, ...older } = REPORT;
    const form = mapFieldReportToMultipart(
      { report: older as FieldReport, scanRecord: SCAN },
      { createImageFile: () => ({ type: 'image/jpeg', size: 4096 }) as unknown as Blob, imageExists: () => true },
    );
    expectCanonicalV3(form);
    expect(scalarValue(parts(form), 'plot_area_measurement')).toBe('not_measured');
    expect(scalarValue(parts(form), 'plot_area_hectares')).toBeUndefined();
  });

  it('accepts mobile values at every relevant canonical boundary', () => {
    const boundaryReport: Partial<FieldReport> = {
      farmerOrFarmOwnerName: 'x'.repeat(160),
      province: 'x'.repeat(120),
      municipality: 'x'.repeat(120),
      barangay: 'x'.repeat(120),
      reporterSuspectedCondition: 'x'.repeat(120),
      reporterObservationText: 'x'.repeat(1_000),
      sugarcaneVariety: 'x'.repeat(100),
      cropAge: 'x'.repeat(100),
      caneClass: 'x'.repeat(100),
      fieldNotes: 'x'.repeat(120),
      affectedAreaHectares: 10_000,
      affectedPortionPercent: 100,
      finalLatitude: 90,
      finalLongitude: -180,
      gpsAccuracy: 0,
    };
    const boundaryScan: Partial<ScanRecordDetails> = {
      sourceWidth: 50_000,
      sourceHeight: 50_000,
      confidence: 1,
      classScores: [
        { label: 'healthy', score: 0 },
        { label: 'mosaic', score: 1 },
        { label: 'rust', score: 0.5 },
        { label: 'smut', score: 0.25 },
      ],
      symptoms: [
        'mosaic',
        'rust',
        'rssi',
        'yellow-midrib',
        'none',
        'something-else',
        'unable-to-tell',
      ],
      qualityWarnings: ['low-resolution', 'too-dark', 'too-bright', 'low-contrast'],
      preprocessMs: 999_999_999,
      inferenceMs: 0,
      totalMs: 999_999_999,
    };

    expectCanonicalV3(map(boundaryReport, boundaryScan));
  });

  it('documents the intentionally stricter mobile subset of widened v2 fields', () => {
    expectCanonicalV3(map({ fieldNotes: 'x'.repeat(5_000) }));
    const unknownOwner = map({ farmerOrFarmOwnerName: '' });
    expectCanonicalV3(unknownOwner);
    expect(parts(unknownOwner)).toContainEqual(['farmer_or_farm_owner_name', '']);

    const affectedAreaAboveMobileCeiling = replacePart(
      map({ affectedAreaHectares: 1 }),
      'affected_area_hectares',
      '10001',
    );
    expectCanonicalV3(affectedAreaAboveMobileCeiling);
    expect(() => map({ affectedAreaHectares: 10_001 })).toThrow(
      expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }),
    );
  });

  it.each([
    ['unsupported persisted MIME type', { submissionImageMimeType: 'image/gif' }, undefined],
    ['zero persisted image size', { submissionImageSizeBytes: 0 }, undefined],
    ['oversized persisted image', { submissionImageSizeBytes: 10 * 1024 * 1024 + 1 }, undefined],
    ['non-integer persisted image size', { submissionImageSizeBytes: 4096.5 }, undefined],
    ['missing persisted image URI', { submissionImageUri: null }, undefined],
    ['uploaded file MIME mismatch', {}, { type: 'image/png', size: 4096 }],
    ['uploaded file non-v2 MIME type', {}, { type: 'image/jpg', size: 4096 }],
    ['uploaded file size mismatch', {}, { type: 'image/jpeg', size: 4097 }],
    ['uploaded file over canonical maximum', {}, { type: 'image/jpeg', size: 10 * 1024 * 1024 + 1 }],
  ] as const)('rejects invalid image metadata: %s', (_name, scan, file) => {
    expect(() => map(undefined, scan, file ?? undefined)).toThrow(
      expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }),
    );
  });

  it('rejects a missing persisted image file distinctly from invalid metadata', () => {
    expect(() =>
      map(undefined, undefined, undefined, () => false),
    ).toThrow(expect.objectContaining({ code: 'IMAGE_MISSING' }));
  });
});

function map(
  reportOverrides: object | undefined = undefined,
  scanOverrides: object | undefined = undefined,
  file: { type: string; size: number } | undefined = undefined,
  imageExists: (() => boolean) | undefined = undefined,
): FormData {
  const report = { ...REPORT, ...reportOverrides } as FieldReport;
  // D-01 keeps value and provenance coherent, so an override that only changes a
  // number also states that it was measured.
  for (const [valueField, measurementField] of [
    ['plotAreaHectares', 'plotAreaMeasurement'],
    ['affectedAreaHectares', 'affectedAreaMeasurement'],
    ['affectedPortionPercent', 'affectedPortionMeasurement'],
  ] as const) {
    if (
      reportOverrides &&
      valueField in reportOverrides &&
      !(measurementField in reportOverrides)
    ) {
      report[measurementField] =
        report[valueField] === null || report[valueField] === undefined
          ? 'not_measured'
          : 'measured';
    }
  }
  const scanRecord = { ...SCAN, ...scanOverrides } as ScanRecordDetails;
  return mapFieldReportToMultipart(
    { report, scanRecord },
    {
      createImageFile: () =>
        (file ?? {
          type: scanRecord.submissionImageMimeType ?? 'image/jpeg',
          size: scanRecord.submissionImageSizeBytes ?? 4096,
        }) as unknown as Blob,
      imageExists: imageExists ?? (() => true),
    },
  );
}

function parts(form: FormData): MultipartPart[] {
  return (form as unknown as TestFormData)._parts;
}

function formFromParts(formParts: MultipartPart[]): FormData {
  const form = new TestFormData();
  form._parts.push(...formParts);
  return form as unknown as FormData;
}

function replacePart(form: FormData, name: string, value: unknown): FormData {
  return formFromParts(
    parts(form).map(([partName, partValue]) =>
      partName === name ? [partName, value] : [partName, partValue],
    ),
  );
}

function expectCanonicalV3(form: FormData): void {
  const formParts = parts(form);
  const undeclared = formParts
    .map(([name]) => name)
    .filter((name) => !findCanonicalField(name));
  if (undeclared.length > 0) {
    throw new Error(`Undeclared multipart field(s): ${undeclared.join(', ')}`);
  }

  for (const [fieldName, field] of Object.entries(CANONICAL.fields)) {
    const fieldParts = formParts.filter(([name]) =>
      isPartForField(name, fieldName, field),
    );
    validateField(fieldName, field, fieldParts, formParts);
  }
  validateConditions(formParts);
}

function validateField(
  fieldName: string,
  field: CanonicalField,
  fieldParts: MultipartPart[],
  allParts: MultipartPart[],
): void {
  if (field.required && fieldParts.length === 0) {
    throw new Error(`Required canonical field "${fieldName}" is missing.`);
  }
  if (field.wire_type === 'file') {
    if (fieldParts.length === 0) return;
    expect(fieldParts).toHaveLength(1);
    const file = fieldParts[0][1] as { type?: unknown; size?: unknown };
    const acceptedMimes = (field.formats ?? []).flatMap(
      ({ mime_types }) => mime_types,
    );
    expect(acceptedMimes).toContain(file.type);
    expect(Number.isInteger(file.size)).toBe(true);
    expect(file.size as number).toBeGreaterThan(0);
    expect(file.size as number).toBeLessThanOrEqual(field.max_bytes ?? Infinity);
    return;
  }
  if (field.wire_type === 'nested-object') {
    validateNestedField(field, fieldParts, allParts);
    return;
  }
  if (field.wire_type === 'repeated-text') {
    const values = fieldParts.map(([, value]) => textValue(value));
    if (values.length === 0) return;
    if (field.min_items !== undefined) {
      expect(values.length).toBeGreaterThanOrEqual(field.min_items);
    }
    expect(new Set(values).size).toBe(values.length);
    for (const value of values) {
      validateScalar(value, field.items ?? {});
    }
    return;
  }
  if (fieldParts.length === 0) return;
  expect(fieldParts).toHaveLength(1);
  validateScalar(textValue(fieldParts[0][1]), field);
}

function validateNestedField(
  field: CanonicalField,
  fieldParts: MultipartPart[],
  allParts: MultipartPart[],
): void {
  if (fieldParts.length === 0) return;
  const entries = fieldParts.map(([name, value]) => {
    const match = name.match(/^class_scores\[([^\]]+)\]$/);
    expect(match).not.toBeNull();
    return { key: match?.[1] ?? '', value: textValue(value) };
  });
  expect(entries.length).toBeGreaterThanOrEqual(field.min_properties ?? 0);
  expect(entries.length).toBeLessThanOrEqual(field.max_properties ?? Infinity);
  expect(new Set(entries.map(({ key }) => key)).size).toBe(entries.length);
  const keys = entries.map(({ key }) => key);
  if (field.key_pattern) {
    const keyPattern = new RegExp(field.key_pattern);
    for (const key of keys) expect(key).toMatch(keyPattern);
  }
  const modelVersion = scalarValue(allParts, 'model_version');
  const matchingModelKeys = field.conditions?.find((condition) =>
    condition.rule === 'model_class_keys' &&
    scalarValue(allParts, condition.field ?? '') === condition.value,
  );
  const requiredKeys = matchingModelKeys?.required_keys ?? field.required_keys ?? [];
  expect(keys.filter((key) => requiredKeys.includes(key)).sort()).toEqual([...requiredKeys].sort());
  if (matchingModelKeys?.additional_properties === false || field.additional_properties === false) {
    expect(keys.sort()).toEqual([...requiredKeys].sort());
  }
  if (modelVersion && modelVersion !== matchingModelKeys?.value && field.key_pattern) {
    expect(keys.length).toBeGreaterThanOrEqual(field.min_properties ?? 0);
  }
  for (const entry of entries) {
    validateScalar(entry.value, field.values ?? {});
  }
}

function validateScalar(value: string, rules: CanonicalScalarRules): void {
  if (rules.max_length !== undefined) {
    expect(value.length).toBeLessThanOrEqual(rules.max_length);
  }
  if (rules.enum) {
    expect(rules.enum).toContain(value);
  }
  if (rules.accepted_wire_values) {
    expect(rules.accepted_wire_values.map(String)).toContain(value);
  }
  if (rules.type === 'uuid') {
    expect(value).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
  }
  if (rules.type === 'integer' || rules.type === 'number') {
    const number = Number(value);
    expect(value.trim()).not.toBe('');
    expect(Number.isFinite(number)).toBe(true);
    if (rules.type === 'integer') {
      expect(Number.isInteger(number)).toBe(true);
    }
    if (rules.minimum !== undefined) {
      expect(number).toBeGreaterThanOrEqual(rules.minimum);
    }
    if (rules.maximum !== undefined) {
      expect(number).toBeLessThanOrEqual(rules.maximum);
    }
    if (rules.exclusive_minimum !== undefined) {
      expect(number).toBeGreaterThan(rules.exclusive_minimum);
    }
  }
  if (rules.type === 'date-time') {
    expect(Number.isNaN(Date.parse(value))).toBe(false);
  }
}

function validateConditions(formParts: MultipartPart[]): void {
  for (const [fieldName, field] of Object.entries(CANONICAL.fields)) {
    for (const condition of field.conditions ?? []) {
      if (condition.rule === 'required_with') {
        const referencedPresent = condition.fields?.some((name) =>
          hasEffectiveValue(formParts, name),
        );
        if (referencedPresent) {
          expect(hasEffectiveValue(formParts, fieldName)).toBe(true);
        }
      }
      if (condition.rule === 'required_if') {
        if (scalarValue(formParts, condition.field ?? '') === condition.value) {
          expect(hasEffectiveValue(formParts, fieldName)).toBe(true);
        }
      }
      if (condition.rule === 'measurement_pairing') {
        // `measured` carries a number (0 is a number); `not_measured` carries none.
        const measurement = scalarValue(formParts, fieldName);
        const hasValue = hasEffectiveValue(formParts, condition.value_field ?? '');
        if (measurement === 'measured') expect(hasValue).toBe(true);
        if (measurement === 'not_measured') expect(hasValue).toBe(false);
      }
      if (condition.rule === 'prohibited_unless') {
        if (scalarValue(formParts, condition.field ?? '') !== condition.value) {
          expect(hasEffectiveValue(formParts, fieldName)).toBe(false);
        }
      }
    }
  }
}

function findCanonicalField(name: string): [string, CanonicalField] | null {
  for (const [fieldName, field] of Object.entries(CANONICAL.fields)) {
    if (isPartForField(name, fieldName, field)) {
      return [fieldName, field];
    }
  }
  return null;
}

function isPartForField(
  name: string,
  fieldName: string,
  field: CanonicalField,
): boolean {
  if (name === fieldName) return true;
  const template = field.wire_name_template;
  if (!template) return false;
  if (template === `${fieldName}[]`) {
    return name === template;
  }
  const token = '{key}';
  const tokenIndex = template.indexOf(token);
  if (tokenIndex === -1) return false;
  const prefix = template.slice(0, tokenIndex);
  const suffix = template.slice(tokenIndex + token.length);
  return (
    name.startsWith(prefix) &&
    name.endsWith(suffix) &&
    name.length > prefix.length + suffix.length
  );
}

function hasEffectiveValue(formParts: MultipartPart[], fieldName: string): boolean {
  const value = scalarValue(formParts, fieldName);
  return value !== undefined && value.trim() !== '';
}

function scalarValue(formParts: MultipartPart[], fieldName: string): string | undefined {
  const part = formParts.find(([name]) => name === fieldName);
  return part ? textValue(part[1]) : undefined;
}

function textValue(value: unknown): string {
  expect(typeof value).toBe('string');
  return String(value);
}
