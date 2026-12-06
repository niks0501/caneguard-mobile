import type {
  FieldReportAuthoringState,
  FieldReportLocationSource,
  GpsCaptureOutcome,
  LocationUnavailableReason,
  MeasurementProvenance,
  SyncStatus,
} from '@/database/schema';
import type { AuthoringProvenance } from '@/features/auth/domain/sessionState';
import type { FieldReportSubmitterRole } from '@/features/auth/types';
import type { AuthorityReviewSnapshot } from '@/features/reports/domain/reportReviewTypes';

export type FarmerLinkStatus = 'linked' | 'rejected' | 'not_requested';

/** The farmer-link outcome the upload receipt carries (`data.farmer_link`), or its warnings-only equivalent. */
export interface FarmerLinkOutcome {
  status: FarmerLinkStatus;
  reasonCode: string | null;
}

export type {
  LocationUnavailableReason,
  MeasurementProvenance,
} from '@/database/schema';

/** Stable reporter-observation value used by the RSSI quick choice. */
export const REPORTER_OBSERVED_CONCERN_RSSI = 'RSSI' as const;

/**
 * D-02: bounded reasons an inspector may submit without an exact coordinate.
 * Barangay stays mandatory, so the report still locates the case.
 */
export const LOCATION_UNAVAILABLE_REASON_LABELS: Record<
  LocationUnavailableReason,
  string
> = {
  permission_denied: 'Location permission was denied',
  services_unavailable: 'Device location services were unavailable',
  low_accuracy: 'The location could not be confirmed',
  offline_no_map: 'Offline, so the online map could not be used',
  other: 'Another reason',
};

export interface FieldReport {
  affectedAreaHectares: number | null;
  /**
   * Total plot area in hectares, kept apart from the affected ground area (D1-A). Filled from the
   * attached boundary; absent or null with `not_measured` when no boundary measured the plot.
   */
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: MeasurementProvenance;
  /** NET-3 provenance frozen at finish; absent on drafts and on rows finished before it existed. */
  authorizationBasis?: AuthoringProvenance['basis'];
  capabilitiesVerifiedAt?: string;
  /**
   * D-01: resolved provenance. A row written before provenance existed reads as
   * measured when a value is stored and not measured when it is empty.
   */
  affectedAreaMeasurement: MeasurementProvenance;
  /** False only for legacy rows that predate the explicit D-01 choice. */
  affectedAreaMeasurementExplicit?: boolean;
  affectedPortionPercent: number | null;
  affectedPortionMeasurement: MeasurementProvenance;
  /** False only for legacy rows that predate the explicit D-01 choice. */
  affectedPortionMeasurementExplicit?: boolean;
  locationUnavailableReason: LocationUnavailableReason | null;
  authorityReview: AuthorityReviewSnapshot | null;
  authoringState: FieldReportAuthoringState;
  barangay: string | null;
  caneClass: string | null;
  createdAt: string;
  cropAge: string | null;
  /** Backward-compatible field name; the value may be any usable farmer/farm reference. */
  farmerOrFarmOwnerName: string | null;
  fieldNotes: string | null;
  /** Client UUID of the boundary survey measured on this phone; sent with the upload (v3). */
  fieldSurveyClientUuid?: string | null;
  /** The registered farmer the inspector chose to link, with the name and barangay the lookup showed. */
  farmerUserUuid?: string | null;
  farmerUserName?: string | null;
  farmerUserBarangay?: string | null;
  /** Set when the office accepted the report but could not save the farmer link. */
  farmerLinkRejectedAt?: string | null;
  /** The server's farmer-link receipt from the upload. Null means unknown (never uploaded, or an older receipt). */
  farmerLinkStatus?: FarmerLinkStatus | null;
  farmerLinkReasonCode?: string | null;
  mismatchReported: boolean | null;
  reporterObservationText: string | null;
  reporterSuspectedCondition: string | null;
  finalLatitude: number | null;
  finalLongitude: number | null;
  gpsAccuracy: number | null;
  gpsAttemptAccuracy: number | null;
  gpsAttemptLatitude: number | null;
  gpsAttemptLongitude: number | null;
  gpsAttemptedAt: string | null;
  gpsCaptureOutcome: GpsCaptureOutcome | null;
  gpsOutcomeRecordedAt: string | null;
  id: string;
  locationSource: FieldReportLocationSource | null;
  lastSyncAttemptAt: string | null;
  lastSyncErrorCode: string | null;
  lastSyncedAt: string | null;
  manualLocationSelectedAt: string | null;
  municipality: string;
  observedAt: string;
  province: string;
  remoteId: string | null;
  scanRecordId: string;
  submittedAt: string | null;
  submitterIdentity: string | null;
  submitterRole: FieldReportSubmitterRole | null;
  sugarcaneVariety: string | null;
  syncAttemptCount: number;
  syncStatus: SyncStatus;
  updatedAt: string;
}

export interface CreateFieldReportDraftInput {
  createdAt: string;
  id: string;
  municipality?: string;
  province?: string;
  scanRecordId: string;
  submitterIdentity: string;
  submitterRole: FieldReportSubmitterRole;
}

export interface SaveFieldReportDraftInput {
  /** Total plot area from the attached boundary; never typed by hand. */
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: MeasurementProvenance;
  affectedAreaHectares?: number | null;
  affectedAreaMeasurement?: MeasurementProvenance;
  affectedPortionPercent?: number | null;
  affectedPortionMeasurement?: MeasurementProvenance;
  locationUnavailableReason?: LocationUnavailableReason | null;
  barangay?: string;
  caneClass?: string;
  cropAge?: string;
  /** Accepts a farmer/owner name, farm name, or usable local farm identifier. */
  farmerOrFarmOwnerName?: string;
  fieldNotes?: string | null;
  /** Client UUID of the saved boundary survey attached to this report; null detaches. */
  fieldSurveyClientUuid?: string | null;
  /** Omitted keeps the saved link; null removes it. Name and barangay travel with the uuid. */
  farmerUserUuid?: string | null;
  farmerUserName?: string | null;
  farmerUserBarangay?: string | null;
  mismatchReported?: boolean | null;
  reporterObservationText?: string | null;
  reporterSuspectedCondition?: string | null;
  municipality?: string;
  province?: string;
  sugarcaneVariety?: string;
  updatedAt: string;
}

export interface SaveManualMapLocationInput {
  latitude: number;
  longitude: number;
  selectedAt: string;
  updatedAt: string;
}

export interface FinalizeFieldReportInput {
  /**
   * Total plot area from the attached boundary. When a boundary is attached, finalize re-reads it and
   * replaces all three measurements with what it now measures; these only apply without a boundary.
   */
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: MeasurementProvenance;
  affectedAreaHectares: number | null;
  /**
   * D-01: optional on the wire so existing callers keep working; when omitted,
   * a number reads as measured and an empty value reads as not measured.
   */
  affectedAreaMeasurement?: MeasurementProvenance;
  affectedPortionPercent: number | null;
  affectedPortionMeasurement?: MeasurementProvenance;
  barangay: string;
  caneClass?: string;
  cropAge?: string;
  /** The account's district; an attached boundary is queued with this, not with the draft's stored value. */
  districtCode?: string | null;
  /** Accepts a farmer/owner name, farm name, or usable local farm identifier. */
  farmerOrFarmOwnerName: string;
  fieldNotes?: string | null;
  /** Client UUID of the saved boundary survey attached to this report; null detaches. */
  fieldSurveyClientUuid?: string | null;
  farmerUserUuid?: string | null;
  farmerUserName?: string | null;
  farmerUserBarangay?: string | null;
  mismatchReported?: boolean | null;
  reporterObservationText?: string | null;
  reporterSuspectedCondition?: string | null;
  /** Omitted keeps the saved region; a value replaces it (e.g. an accepted place suggestion). */
  municipality?: string;
  province?: string;
  /**
   * Frozen onto the report in the same transaction that finalizes it (NET-3).
   * Omitted only by callers that predate the session union; the screen always sends it.
   */
  provenance?: AuthoringProvenance | null;
  submittedAt: string;
  sugarcaneVariety?: string;
  updatedAt: string;
}

export const FIELD_REPORT_SUBMISSION_REQUIREMENTS = [
  'original_scan_image',
  'submission_image',
  'source_image_dimensions',
  'ai_supported_result',
  'confidence',
  'class_scores',
  'symptom_checklist',
  'farmer_or_farm_owner_name',
  'submitter_identity',
  'submitter_role',
  'province',
  'municipality',
  'barangay',
  'affected_area_hectares',
  'affected_portion_percent',
  'final_coordinates',
  'location_source',
  'location_unavailable_reason',
  'gps_accuracy',
  'observation_time',
  'attached_boundary',
] as const;

export type FieldReportSubmissionRequirement =
  (typeof FIELD_REPORT_SUBMISSION_REQUIREMENTS)[number];

export interface FieldReportSubmissionEvidence {
  checklistConsistency: string | null;
  classScores: { label: string; score: number }[];
  confidence: number | null;
  managedImageUri: string | null;
  managedImageAvailable: boolean;
  predictedLabel: string | null;
  sourceHeight: number | null;
  sourceWidth: number | null;
  submissionImageAvailable: boolean;
  expectedSubmissionImageUri?: string | null;
  submissionImageMimeType: string | null;
  submissionImageSizeBytes: number | null;
  submissionImageUri: string | null;
}

export type FinalizeFieldReportResult =
  | { report: FieldReport; status: 'finalized' }
  | {
      missingRequirements: FieldReportSubmissionRequirement[];
      report: FieldReport;
      status: 'invalid';
    };

export type GpsCaptureUnavailableReason =
  | 'location_services_disabled'
  | 'reading_unavailable';

export type SaveGpsCaptureInput =
  | {
      accuracy: number;
      capturedAt: string;
      /**
       * When the attempt started. A reading that returns after another
       * location choice or a newer attempt is dropped rather than overwriting
       * the newer state. Form-only edits do not invalidate the reading.
       */
      startedAt?: string;
      expectedAutomaticGpsAt?: string;
      latitude: number;
      longitude: number;
      outcome: 'low_accuracy' | 'resolved';
      updatedAt: string;
    }
  | {
      capturedAt: string;
      outcome: 'error' | 'permission_denied' | 'unavailable';
      startedAt?: string;
      reason?: GpsCaptureUnavailableReason;
      updatedAt: string;
    };
