import type { ChecklistConsistency } from '@/features/detection/checklist/checklistConsistency';
import type { ModelLabel } from '@/features/detection/constants/modelContract';
import type { ClassScore, ReportedSeverity, ScanSourceType } from '@/features/detection/types';
import type { QualityWarning } from '@/features/detection/validation/assessImageQuality';
import type { SyncStatus } from '@/database/schema';
import type { AuthorityReviewSnapshot } from '@/features/reports/domain/reportReviewTypes';

export const DEFAULT_RECORD_PAGE_SIZE = 25;
export const MAX_RECORD_PAGE_SIZE = 100;

export interface DateRange {
  from?: string;
  to?: string;
}

export interface ScanRecordQuery {
  barangay?: string;
  dateRange?: DateRange;
  hasFieldReport?: boolean;
  limit?: number;
  offset?: number;
  predictedLabel?: string;
  /** Restrict to these scan ids (an empty list matches nothing); lets a computed state filter run in SQLite. */
  recordIds?: readonly string[];
  search?: string;
  /** Labels whose displayed (localized) condition name matches the search text. */
  searchPredictedLabels?: readonly string[];
  syncStatus?: SyncStatus;
}

export interface ScanRecordListItem {
  authorityReview: AuthorityReviewSnapshot | null;
  barangay: string | null;
  confidence: number;
  createdAt: string;
  /** Never sent and no finalized report: the only scans a person may delete on this phone. */
  deletable?: boolean;
  hasFieldReport?: boolean;
  /** Why the last send failed; lets a calm automatic retry read as waiting instead of failed. */
  lastSyncErrorCode?: string | null;
  /** The farmer's own place name for this scan, shown on the card. */
  personalPlace?: string | null;
  /** The linked Field Report is still an unfinished draft on this device. */
  reportDraft?: boolean;
  id: string;
  managedImageUri: string;
  predictedLabel: string;
  syncStatus: SyncStatus;
}

export interface StoredClassScore {
  label: string;
  score: number;
}

export const MAX_PERSONAL_NOTE_LENGTH = 500;
export const MAX_PERSONAL_PLACE_LENGTH = 120;

export interface ScanRecordDetails extends ScanRecordListItem {
  followsUpScanId?: string | null;
  personalNote?: string | null;
  personalPlace?: string | null;
  hasLinkedFieldReport: boolean;
  ownerIdentity: string;
  checklistConsistency: ChecklistConsistency;
  classScores: StoredClassScore[];
  decisionSupportWording: string;
  imageMimeType: string | null;
  imageSizeBytes: number | null;
  imageSourceType: ScanSourceType;
  submissionImageMimeType: string | null;
  submissionImageSizeBytes: number | null;
  submissionImageUri: string | null;
  inferenceMs: number;
  lastSyncAttemptAt: string | null;
  lastSyncErrorCode: string | null;
  lastSyncedAt: string | null;
  modelVersion: string;
  preprocessMs: number;
  qualityWarnings: QualityWarning[];
  remoteId: string | null;
  reportedSeverity: ReportedSeverity | null;
  sourceHeight: number | null;
  sourceWidth: number | null;
  syncAttemptCount: number;
  symptoms: string[];
  totalMs: number;
  updatedAt: string;
}

/** One check in a scan's Check Again history, in date order. */
export interface ScanCheckHistoryItem {
  createdAt: string;
  id: string;
  managedImageUri: string;
  personalNote?: string | null;
  predictedLabel: string;
  /** True for the first check that later checks follow up. */
  isOriginal: boolean;
}

export interface RecordsByLabel {
  count: number;
  label: string;
}

export interface LocalReportSummary {
  healthyPredictions: number;
  pendingSyncRecords: number;
  lowScorePredictions: number;
  possibleDiseasePredictions: number;
  recordsByLabel: RecordsByLabel[];
  recentRecords: ScanRecordListItem[];
  totalSavedScans: number;
}

export interface CompletedScanDraft {
  barangay: string;
  checklistConsistency: ChecklistConsistency;
  classScores: ClassScore[];
  confidence: number;
  createdAt: string;
  decisionSupportWording: string;
  followsUpScanId?: string | null;
  id: string;
  imageSourceType: ScanSourceType;
  inferenceMs: number;
  modelVersion: string;
  predictedLabel: ModelLabel;
  personalNote?: string | null;
  personalPlace?: string | null;
  preprocessMs: number;
  qualityWarnings: QualityWarning[];
  reportedSeverity: ReportedSeverity | null;
  sourceHeight: number | null;
  sourceUri: string;
  sourceWidth: number | null;
  symptoms: string[];
  totalMs: number;
  updatedAt: string;
}

export interface SaveCompletedScanInput
  extends Omit<CompletedScanDraft, 'sourceUri'> {
  ownerIdentity: string;
  imageMimeType: string | null;
  imageSizeBytes: number | null;
  managedImageUri: string;
  submissionImageMimeType?: string | null;
  submissionImageSizeBytes?: number | null;
  submissionImageUri?: string | null;
}
