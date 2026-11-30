import type { ScanRecordDetails } from '@/features/records/domain/recordTypes';
import type { FieldReport } from '@/features/reports/domain/fieldReportTypes';
import { getSubmissionImageUri } from '@/features/records/services/scanImageStorage';
import { mapFieldReportToMultipart } from '@/features/sync/mappers/reportMultipartMapper';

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
  predictedLabel: 'rust', confidence: 0.82, barangay: null,
  syncStatus: 'local_only', createdAt: '2026-07-25T05:30:00.000Z',
  imageMimeType: 'image/jpeg', imageSizeBytes: 4096, imageSourceType: 'camera',
  sourceWidth: 1200, sourceHeight: 900, checklistConsistency: 'consistent',
  reportedSeverity: 'Moderate', decisionSupportWording: 'Possible result only. This output does not confirm a disease.', modelVersion: 'v1.0-mobilenetv2', preprocessMs: 4.25,
  inferenceMs: 8.5, totalMs: 12.75, remoteId: null,
  updatedAt: '2026-07-25T05:30:00.000Z', syncAttemptCount: 0,
  lastSyncErrorCode: null, lastSyncAttemptAt: null, lastSyncedAt: null,
  classScores: [
    { label: 'healthy', score: 0.05 }, { label: 'mosaic', score: 0.13 },
    { label: 'rust', score: 0.82 }, { label: 'smut', score: 0 },
  ],
  symptoms: ['rust'], qualityWarnings: ['too-dark'],
};

const REPORT: FieldReport = {
  authorityReview: null,
  id: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e', scanRecordId: SCAN.id,
  authoringState: 'finalized', farmerOrFarmOwnerName: 'Maria Santos',
  province: 'Batangas', municipality: 'Nasugbu', barangay: 'Wawa',
  affectedAreaHectares: null, affectedPortionPercent: null,
  affectedAreaMeasurement: 'not_measured', affectedPortionMeasurement: 'not_measured',
  locationUnavailableReason: null,
  sugarcaneVariety: null, cropAge: null, caneClass: null, fieldNotes: null,
  mismatchReported: null, reporterObservationText: null, reporterSuspectedCondition: null,
  submitterIdentity: 'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
  submitterRole: 'field_reporter', finalLatitude: 14.0667,
  finalLongitude: 120.6319, locationSource: 'gps', gpsAccuracy: 4.2,
  gpsAttemptLatitude: 14.0667, gpsAttemptLongitude: 120.6319,
  gpsAttemptAccuracy: 4.2, gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
  gpsCaptureOutcome: 'resolved', gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
  manualLocationSelectedAt: null, observedAt: SCAN.createdAt,
  submittedAt: '2026-08-10T03:00:00.000Z', syncStatus: 'pending',
  remoteId: null, syncAttemptCount: 0, lastSyncErrorCode: null,
  lastSyncAttemptAt: null, lastSyncedAt: null,
  createdAt: '2026-08-10T01:00:00.000Z', updatedAt: '2026-08-10T03:00:00.000Z',
};

describe('Field Report multipart mapper', () => {
  const OriginalFormData = global.FormData;

  beforeAll(() => {
    class TestFormData {
      readonly _parts: [string, unknown][] = [];
      append(name: string, value: unknown) { this._parts.push([name, value]); }
    }
    global.FormData = TestFormData as unknown as typeof FormData;
  });
  afterAll(() => { global.FormData = OriginalFormData; });

  function map(report = REPORT, scanRecord = SCAN) {
    return mapFieldReportToMultipart({ report, scanRecord }, {
      createImageFile: () =>
        ({ name: 'scan.jpg', type: 'image/jpeg', size: 4096 }) as unknown as Blob,
      imageExists: () => true,
    });
  }

  it('sends Model V1 Smut evidence through the four-class V2 upload contract', () => {
    const parts = (
      map(REPORT, {
        ...SCAN,
        predictedLabel: 'smut',
        classScores: [
          { label: 'healthy', score: 0.01 },
          { label: 'mosaic', score: 0.01 },
          { label: 'rust', score: 0.01 },
          { label: 'smut', score: 0.97 },
        ],
      }) as unknown as { _parts: [string, unknown][] }
    )._parts;
    const values = new Map(parts);
    expect(values.get('predicted_label')).toBe('smut');
    expect(values.get('model_version')).toBe('v1.0-mobilenetv2');
    expect(values.get('class_scores[smut]')).toBe('0.97');
  });

  it('sends declared future model versions with their additional class-score keys', () => {
    const parts = (map(REPORT, {
      ...SCAN,
      modelVersion: 'v2.0-cane-model',
      classScores: [
        ...SCAN.classScores,
        { label: 'wilt', score: 0.1 },
      ],
    }) as unknown as { _parts: [string, unknown][] })._parts;
    const values = new Map(parts);
    expect(values.get('model_version')).toBe('v2.0-cane-model');
    expect(values.get('class_scores[healthy]')).toBe('0.05');
    expect(values.get('class_scores[wilt]')).toBe('0.1');
  });

  it('keeps Model V1 limited to its four declared classes', () => {
    expect(() => map(REPORT, {
      ...SCAN,
      classScores: [...SCAN.classScores, { label: 'wilt', score: 0.1 }],
    })).toThrow(expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }));
  });

  it('rejects class-score keys outside the published bounded key pattern', () => {
    expect(() => map(REPORT, {
      ...SCAN,
      modelVersion: 'v2.0-cane-model',
      classScores: [...SCAN.classScores, { label: 'wilt class', score: 0.1 }],
    })).toThrow(expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }));
  });

  it('uploads the persisted submission artifact instead of the preserved source path', () => {
    const createImageFile = jest.fn(
      () => ({ name: 'submission.jpg', type: 'image/jpeg', size: 4096 }) as unknown as Blob,
    );
    mapFieldReportToMultipart({
      report: REPORT,
      scanRecord: {
        ...SCAN,
        submissionImageUri: getSubmissionImageUri(
          SCAN.id,
          SCAN.ownerIdentity,
        ),
      },
    }, { createImageFile, imageExists: () => true });

    expect(createImageFile).toHaveBeenCalledWith(
      getSubmissionImageUri(SCAN.id, SCAN.ownerIdentity),
    );
  });

  it('uploads a previously finalized derivative within the hard image limit', () => {
    const legacySizeBytes = 4 * 1024 * 1024;

    expect(() =>
      mapFieldReportToMultipart(
        {
          report: REPORT,
          scanRecord: {
            ...SCAN,
            submissionImageSizeBytes: legacySizeBytes,
          },
        },
        {
          createImageFile: () =>
            ({ name: 'legacy-submission.jpg', type: 'image/jpeg', size: legacySizeBytes }) as unknown as Blob,
          imageExists: () => true,
        },
      ),
    ).not.toThrow();
  });

  it('rejects a persisted derivative owned by another Scan Record', () => {
    expect(() =>
      mapFieldReportToMultipart(
        {
          report: REPORT,
          scanRecord: {
            ...SCAN,
            submissionImageUri: getSubmissionImageUri(
              'c863a5af-e9ad-44fe-a0dc-73f9d3436cac',
              SCAN.ownerIdentity,
            ),
          },
        },
        { imageExists: () => true },
      ),
    ).toThrow(expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }));
  });

  // PROPOSAL (intent: send the boundary survey identifier with each upload).
  it('sends field_survey_client_uuid when the report is linked to a survey', () => {
    const surveyId = '90b2b84c-92c3-4cd6-b50f-cb0933e1a3aa';
    const parts = (map({ ...REPORT, fieldSurveyClientUuid: surveyId }) as unknown as { _parts: [string, unknown][] })._parts;
    expect(new Map(parts).get('field_survey_client_uuid')).toBe(surveyId);
  });

  // PROPOSAL (intent: send the boundary survey identifier with each upload).
  it('omits field_survey_client_uuid when the report has no linked survey', () => {
    const parts = (map() as unknown as { _parts: [string, unknown][] })._parts;
    expect(new Map(parts).has('field_survey_client_uuid')).toBe(false);
  });

  it('uses the stable Field Report identity and includes accepted P0 context plus scan evidence', () => {
    const parts = (map() as unknown as { _parts: [string, unknown][] })._parts;
    const values = new Map(parts);

    expect(values.get('client_uuid')).toBe(REPORT.id);
    expect(values.get('scan_record_client_uuid')).toBe(SCAN.id);
    expect(values.get('farmer_or_farm_owner_name')).toBe('Maria Santos');
    expect(values.get('submitter_identity')).toBeUndefined();
    expect(values.get('submitter_role')).toBeUndefined();
    expect(values.get('province')).toBe('Batangas');
    expect(values.get('municipality')).toBe('Nasugbu');
    expect(values.get('barangay')).toBe('Wawa');
    expect(values.get('final_latitude')).toBe('14.0667');
    expect(values.get('final_longitude')).toBe('120.6319');
    expect(values.get('location_source')).toBe('gps');
    expect(values.get('gps_accuracy')).toBe('4.2');
    expect(values.get('observed_at')).toBe(REPORT.observedAt);
    expect(values.get('submitted_at')).toBeUndefined();
    expect(values.get('predicted_label')).toBe('rust');
    expect(values.get('class_scores[rust]')).toBe('0.82');
    expect(parts).toContainEqual(['symptom_keys[]', 'rust']);
  });

  it('accepts the guided Something else observation as symptom evidence', () => {
    const parts = (
      map(
        REPORT,
        {
          ...SCAN,
          checklistConsistency: 'inconsistent',
          symptoms: ['something-else'],
        },
      ) as unknown as { _parts: [string, unknown][] }
    )._parts;

    expect(parts).toContainEqual(['symptom_keys[]', 'something-else']);
    expect(parts).toContainEqual(['checklist_consistency', 'inconsistent']);
    expect(parts).toContainEqual(['predicted_label', 'rust']);
  });

  it('emits the mismatch wire keys without changing model evidence', () => {
    const parts = (
      map({
        ...REPORT,
        mismatchReported: true,
        reporterSuspectedCondition: 'Local condition',
        reporterObservationText: 'The visible symptoms differ.',
      }) as unknown as { _parts: [string, unknown][] }
    )._parts;
    const values = new Map(parts);

    expect(values.get('mismatch_reported')).toBe('1');
    expect(values.get('reporter_suspected_condition')).toBe('Local condition');
    expect(values.get('reporter_observation_text')).toBe('The visible symptoms differ.');
    expect(values.get('predicted_label')).toBe('rust');
    expect(values.get('confidence')).toBe('0.82');
    expect(values.get('class_scores[rust]')).toBe('0.82');
    expect(parts).toContainEqual(['symptom_keys[]', 'rust']);
  });

  it('carries RSSI as reporter-observed evidence without adding an AI class', () => {
    const parts = (
      map({
        ...REPORT,
        mismatchReported: true,
        reporterSuspectedCondition: 'RSSI',
        reporterObservationText: 'RSSI concern observed near the field edge.',
      }) as unknown as { _parts: [string, unknown][] }
    )._parts;
    const values = new Map(parts);

    expect(values.get('reporter_suspected_condition')).toBe('RSSI');
    expect(values.get('reporter_observation_text')).toBe(
      'RSSI concern observed near the field edge.',
    );
    expect(values.get('predicted_label')).toBe('rust');
    expect(values.get('model_version')).toBe('v1.0-mobilenetv2');
    expect(values.get('class_scores[healthy]')).toBe('0.05');
    expect(values.get('class_scores[mosaic]')).toBe('0.13');
    expect(values.get('class_scores[rust]')).toBe('0.82');
    expect(values.get('class_scores[smut]')).toBe('0');
    expect(parts.some(([name]) => name === 'class_scores[RSSI]')).toBe(false);
  });

  it('carries an RSSI concern alongside an explicit Possible Condition match', () => {
    const parts = (
      map({
        ...REPORT,
        mismatchReported: false,
        reporterSuspectedCondition: 'RSSI',
        reporterObservationText: 'RSSI concern observed while the Possible Condition still matched.',
      }) as unknown as { _parts: [string, unknown][] }
    )._parts;
    const values = new Map(parts);

    // A visible-field concern no longer requires declaring the AI result wrong.
    expect(values.get('mismatch_reported')).toBe('0');
    expect(values.get('reporter_suspected_condition')).toBe('RSSI');
    expect(values.get('reporter_observation_text')).toBe(
      'RSSI concern observed while the Possible Condition still matched.',
    );
    expect(values.get('predicted_label')).toBe('rust');
    expect(parts.some(([name]) => name === 'class_scores[RSSI]')).toBe(false);
  });

  it('emits an explicit no-mismatch answer and omits empty optional text', () => {
    const parts = (
      map({
        ...REPORT,
        mismatchReported: false,
        reporterSuspectedCondition: null,
        reporterObservationText: null,
      }) as unknown as { _parts: [string, unknown][] }
    )._parts;
    const values = new Map(parts);

    expect(values.get('mismatch_reported')).toBe('0');
    expect(values.get('reporter_suspected_condition')).toBeUndefined();
    expect(values.get('reporter_observation_text')).toBeUndefined();
  });

  it('appends the smart field report details when present', () => {
    const values = new Map(
      (map({
        ...REPORT,
        sugarcaneVariety: 'Phil 2000',
        cropAge: '6 months',
        caneClass: 'Ratoon',
        affectedAreaHectares: 2.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 40,
        affectedPortionMeasurement: 'measured',
        fieldNotes: 'Wet patches near the river side.',
      }) as unknown as { _parts: [string, unknown][] })._parts,
    );

    expect(values.get('sugarcane_variety')).toBe('Phil 2000');
    expect(values.get('crop_age')).toBe('6 months');
    expect(values.get('cane_class')).toBe('Ratoon');
    expect(values.get('affected_area_hectares')).toBe('2.5');
    expect(values.get('affected_portion_percent')).toBe('40');
    expect(values.get('field_notes')).toBe('Wet patches near the river side.');
  });

  it('round-trips unmeasured, measured zero and a tiny positive portion as three distinct wire states', () => {
    const wire = (affectedPortionPercent: number | null) => {
      const parts = (map({
        ...REPORT,
        affectedAreaHectares: affectedPortionPercent === null ? null : 0.0001,
        affectedAreaMeasurement: affectedPortionPercent === null ? 'not_measured' : 'measured',
        affectedPortionPercent,
        affectedPortionMeasurement: affectedPortionPercent === null ? 'not_measured' : 'measured',
      }) as unknown as { _parts: [string, unknown][] })._parts;
      return new Map(parts);
    };

    const unmeasured = wire(null);
    expect(unmeasured.has('affected_portion_percent')).toBe(false);
    expect(unmeasured.get('affected_portion_measurement')).toBe('not_measured');

    const zero = wire(0);
    expect(zero.get('affected_portion_percent')).toBe('0');
    expect(zero.get('affected_portion_measurement')).toBe('measured');

    const tiny = wire(0.001);
    expect(tiny.get('affected_portion_percent')).toBe('0.001');
    expect(tiny.get('affected_portion_measurement')).toBe('measured');
  });

  it('never sends a positive portion below the storable step as 0', () => {
    const parts = (map({
      ...REPORT,
      affectedPortionPercent: 1e-7,
      affectedPortionMeasurement: 'measured',
    }) as unknown as { _parts: [string, unknown][] })._parts;
    expect(new Map(parts).get('affected_portion_percent')).toBe('0.0001');
  });

  it('omits null, absent, and whitespace-only detail fields', () => {
    const parts = (map({
      ...REPORT,
      sugarcaneVariety: '   ',
      cropAge: null,
      caneClass: undefined as unknown as null,
      affectedAreaHectares: null,
      affectedPortionPercent: null,
      fieldNotes: '',
    }) as unknown as { _parts: [string, unknown][] })._parts;
    const keys = parts.map(([name]) => name);

    expect(keys).not.toContain('sugarcane_variety');
    expect(keys).not.toContain('crop_age');
    expect(keys).not.toContain('cane_class');
    expect(keys).not.toContain('affected_area_hectares');
    expect(keys).not.toContain('affected_portion_percent');
    expect(keys).not.toContain('field_notes');
  });

  it('trims surrounding whitespace from detail text before appending', () => {
    const values = new Map(
      (map({
        ...REPORT,
        sugarcaneVariety: '  Phil 2000  ',
        fieldNotes: '  Waterlogged  ',
      }) as unknown as { _parts: [string, unknown][] })._parts,
    );
    expect(values.get('sugarcane_variety')).toBe('Phil 2000');
    expect(values.get('field_notes')).toBe('Waterlogged');
  });

  it('distinguishes manual-map provenance without fabricating GPS accuracy', () => {
    const form = map({
      ...REPORT, locationSource: 'manual_map', gpsAccuracy: null,
      finalLatitude: 14.071, finalLongitude: 120.635,
    });
    const values = new Map(
      (form as unknown as { _parts: [string, unknown][] })._parts,
    );
    expect(values.get('location_source')).toBe('manual_map');
    expect(values.get('gps_accuracy')).toBeUndefined();
  });

  it('reuses the same client identity on repeat mapping', () => {
    const identity = (form: FormData) => new Map(
      (form as unknown as { _parts: [string, unknown][] })._parts,
    ).get('client_uuid');
    expect(identity(map())).toBe(REPORT.id);
    expect(identity(map())).toBe(REPORT.id);
  });

  it.each([
    ['Draft', { ...REPORT, authoringState: 'draft', syncStatus: 'local_only' }],
    ['missing location', { ...REPORT, finalLatitude: null }],
  ])('rejects %s before a request', (_name, report) => {
    expect(() => map(report as FieldReport)).toThrow(
      expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }),
    );
  });
  it('sends explicit measurement provenance instead of leaving it to inference', () => {
    const values = new Map(
      (map({
        ...REPORT,
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: 40,
        affectedPortionMeasurement: 'measured',
      }) as unknown as { _parts: [string, unknown][] })._parts,
    );

    expect(values.has('affected_area_hectares')).toBe(false);
    expect(values.get('affected_area_measurement')).toBe('not_measured');
    expect(values.get('affected_portion_percent')).toBe('40');
    expect(values.get('affected_portion_measurement')).toBe('measured');
  });

  it('rejects a value whose provenance says it was not measured', () => {
    expect(() =>
      map({
        ...REPORT,
        affectedAreaHectares: 2.5,
        affectedAreaMeasurement: 'not_measured',
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }));
  });

  it('sends an unavailable location with its reason and no coordinates', () => {
    const values = new Map(
      (map({
        ...REPORT,
        finalLatitude: null,
        finalLongitude: null,
        gpsAccuracy: null,
        locationSource: 'unavailable',
        locationUnavailableReason: 'offline_no_map',
      }) as unknown as { _parts: [string, unknown][] })._parts,
    );

    expect(values.get('location_source')).toBe('unavailable');
    expect(values.get('location_unavailable_reason')).toBe('offline_no_map');
    expect(values.has('final_latitude')).toBe(false);
    expect(values.has('final_longitude')).toBe(false);
    expect(values.has('gps_accuracy')).toBe(false);
  });

  it('rejects an unavailable location that still claims coordinates', () => {
    expect(() =>
      map({
        ...REPORT,
        locationSource: 'unavailable',
        locationUnavailableReason: 'offline_no_map',
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }));

    expect(() =>
      map({
        ...REPORT,
        finalLatitude: null,
        finalLongitude: null,
        gpsAccuracy: null,
        locationSource: 'unavailable',
        locationUnavailableReason: null,
      }),
    ).toThrow(expect.objectContaining({ code: 'INVALID_LOCAL_RECORD' }));
  });


  describe('registered farmer link (v3 farmer_user_uuid)', () => {
    const FARMER_UUID = '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10';
    const values = (report: FieldReport) =>
      new Map((map(report) as unknown as { _parts: [string, unknown][] })._parts);

    it('sends farmer_user_uuid only when a farmer was chosen', () => {
      expect(values(REPORT).has('farmer_user_uuid')).toBe(false);
      expect(values({ ...REPORT, farmerUserUuid: null }).has('farmer_user_uuid')).toBe(false);
      expect(
        values({ ...REPORT, farmerUserUuid: FARMER_UUID, farmerUserName: 'Ana Reyes', farmerUserBarangay: 'Wawa' })
          .get('farmer_user_uuid'),
      ).toBe(FARMER_UUID);
    });

    it('keeps the free-text farmer name as typed and never sends the linked name or barangay', () => {
      const form = values({ ...REPORT, farmerUserUuid: FARMER_UUID, farmerUserName: 'Ana Reyes', farmerUserBarangay: 'Wawa' });
      expect(form.get('farmer_or_farm_owner_name')).toBe('Maria Santos');
      expect([...form.values()]).not.toContain('Ana Reyes');
    });

    it('does not send a malformed stored uuid', () => {
      expect(values({ ...REPORT, farmerUserUuid: 'not-a-uuid' }).has('farmer_user_uuid')).toBe(false);
    });
  });
});
