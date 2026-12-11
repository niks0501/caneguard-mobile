import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

import { LEGACY_UNASSIGNED_OWNER_IDENTITY } from '@/database/ownerIdentity';
import type { MobileUserRole } from '@/features/auth/types';
import type { ChecklistConsistency } from '@/features/detection/checklist/checklistConsistency';
import type { ReportedSeverity, ScanSourceType } from '@/features/detection/types';

export const SYNC_STATUSES = [
  'local_only',
  'pending',
  'syncing',
  'synced',
  'failed',
] as const;

export type SyncStatus = (typeof SYNC_STATUSES)[number];

export const FIELD_REPORT_AUTHORING_STATES = [
  'draft',
  'ready_for_submission',
  'finalized',
] as const;

export type FieldReportAuthoringState =
  (typeof FIELD_REPORT_AUTHORING_STATES)[number];

export const FIELD_REPORT_LOCATION_SOURCES = [
  'gps',
  'manual_map',
  'unavailable',
] as const;

export type FieldReportLocationSource =
  (typeof FIELD_REPORT_LOCATION_SOURCES)[number];

/** D-02: why an inspector submitted without an exact coordinate. */
export const LOCATION_UNAVAILABLE_REASONS = [
  'permission_denied',
  'services_unavailable',
  'low_accuracy',
  'offline_no_map',
  'other',
] as const;

export type LocationUnavailableReason =
  (typeof LOCATION_UNAVAILABLE_REASONS)[number];

/** D-01: whether a reported measurement was actually taken. */
export const MEASUREMENT_PROVENANCES = ['measured', 'not_measured'] as const;

export type MeasurementProvenance =
  (typeof MEASUREMENT_PROVENANCES)[number];

export const GPS_CAPTURE_OUTCOMES = [
  'resolved',
  'low_accuracy',
  'permission_denied',
  'unavailable',
  'error',
] as const;

export type GpsCaptureOutcome = (typeof GPS_CAPTURE_OUTCOMES)[number];

export const FIELD_VALIDATION_ASSIGNMENT_STATES = [
  'unassigned',
  'assigned',
  'in_progress',
  'completed',
] as const;

export type FieldValidationAssignmentState =
  (typeof FIELD_VALIDATION_ASSIGNMENT_STATES)[number];

export const FIELD_VALIDATION_GPS_OUTCOMES = [
  'resolved',
  'low_accuracy',
  'permission_denied',
  'unavailable',
  'error',
] as const;

export type FieldValidationGpsOutcome =
  (typeof FIELD_VALIDATION_GPS_OUTCOMES)[number];

export const FIELD_VALIDATION_FOLLOW_UP_OUTCOMES = [
  'improved',
  'unchanged',
  'worsened',
  'unable_to_determine',
] as const;

export type FieldValidationFollowUpOutcome =
  (typeof FIELD_VALIDATION_FOLLOW_UP_OUTCOMES)[number];

export const scanRecords = sqliteTable(
  'scan_records',
  {
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity')
      .notNull()
      .default(LEGACY_UNASSIGNED_OWNER_IDENTITY),
    managedImageUri: text('managed_image_uri').notNull(),
    imageMimeType: text('image_mime_type'),
    imageSizeBytes: integer('image_size_bytes'),
    submissionImageUri: text('submission_image_uri'),
    submissionImageMimeType: text('submission_image_mime_type'),
    submissionImageSizeBytes: integer('submission_image_size_bytes'),
    imageSourceType: text('image_source_type').$type<ScanSourceType>().notNull(),
    sourceWidth: integer('source_width'),
    sourceHeight: integer('source_height'),
    predictedLabel: text('predicted_label').notNull(),
    confidence: real('confidence').notNull(),
    checklistConsistency: text('checklist_consistency')
      .$type<ChecklistConsistency>()
      .notNull(),
    reportedSeverity: text('reported_severity').$type<ReportedSeverity>(),
    barangay: text('barangay'),
    modelVersion: text('model_version').notNull(),
    decisionSupportWording: text('decision_support_wording').notNull(),
    preprocessMs: real('preprocess_ms').notNull(),
    inferenceMs: real('inference_ms').notNull(),
    totalMs: real('total_ms').notNull(),
    /** @deprecated Legacy mirror; scan rows written since migration 0013 stay local-only. */
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('local_only'),
    remoteId: text('remote_id'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    /** Check Again link: the first check this scan follows up. Cleared if that scan is deleted. */
    followsUpScanId: text('follows_up_scan_id').references(
      (): AnySQLiteColumn => scanRecords.id,
      { onDelete: 'set null' },
    ),
    /** The farmer's own words about what they see now on a follow-up check. */
    personalNote: text('personal_note'),
    /** Optional place in the farmer's own words; never GPS, never uploaded. */
    personalPlace: text('personal_place'),
    /** The farmer-facing `CG-P-xxxxxx` id, stored so a scan can be found by it. Derived from the id, never uploaded. */
    scanCardId: text('scan_card_id'),
    /**
     * True when this scan was saved only to start a Field Report (Report to office), so
     * discarding that unsent report discards the scan too. A scan the user saved on its own
     * is never flagged and always survives a report discard.
     */
    savedForReport: integer('saved_for_report', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('scan_records_owner_created_at_idx').on(
      table.ownerIdentity,
      table.createdAt,
    ),
    index('scan_records_created_at_idx').on(table.createdAt),
    index('scan_records_follows_up_idx').on(table.followsUpScanId),
    index('scan_records_owner_card_id_idx').on(table.ownerIdentity, table.scanCardId),
    index('scan_records_label_created_at_idx').on(table.predictedLabel, table.createdAt),
    index('scan_records_sync_created_at_idx').on(table.syncStatus, table.createdAt),
    index('scan_records_barangay_created_at_idx').on(table.barangay, table.createdAt),
    uniqueIndex('scan_records_remote_id_unique').on(table.remoteId),
    check(
      'scan_records_image_source_check',
      sql`${table.imageSourceType} in ('camera', 'gallery')`,
    ),
    check(
      'scan_records_confidence_check',
      sql`${table.confidence} >= 0 and ${table.confidence} <= 1`,
    ),
    check(
      'scan_records_consistency_check',
      sql`${table.checklistConsistency} in ('consistent', 'inconsistent', 'not-applicable', 'not-enough-information')`,
    ),
    check(
      'scan_records_severity_check',
      sql`${table.reportedSeverity} is null or ${table.reportedSeverity} in ('Mild', 'Moderate', 'Severe')`,
    ),
    check(
      'scan_records_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'scan_records_image_size_check',
      sql`${table.imageSizeBytes} is null or ${table.imageSizeBytes} >= 0`,
    ),
    check(
      'scan_records_width_check',
      sql`${table.sourceWidth} is null or ${table.sourceWidth} > 0`,
    ),
    check(
      'scan_records_height_check',
      sql`${table.sourceHeight} is null or ${table.sourceHeight} > 0`,
    ),
    check(
      'scan_records_timings_check',
      sql`${table.preprocessMs} >= 0 and ${table.inferenceMs} >= 0 and ${table.totalMs} >= 0`,
    ),
    check(
      'scan_records_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
  ],
);

export const fieldValidationAssignments = sqliteTable(
  'field_validation_assignments',
  {
    id: text('id').notNull(),
    ownerIdentity: text('owner_identity').notNull(),
    reportUuid: text('report_uuid').notNull(),
    reportClientUuid: text('report_client_uuid').notNull(),
    referenceCode: text('reference_code').notNull(),
    submitterUuid: text('submitter_uuid').notNull(),
    submitterName: text('submitter_name').notNull(),
    assigneeUuid: text('assignee_uuid').notNull(),
    assigneeName: text('assignee_name').notNull(),
    submitterIsAssignee: integer('submitter_is_assignee', { mode: 'boolean' }).notNull(),
    targetVisitDate: text('target_visit_date'),
    fieldValidationState: text('field_validation_state')
      .$type<FieldValidationAssignmentState>()
      .notNull(),
    assignedAt: text('assigned_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    cachedAt: text('cached_at').notNull(),
    barangay: text('barangay').notNull(),
    province: text('province'),
    municipality: text('municipality'),
    farmerOrFarmOwnerName: text('farmer_or_farm_owner_name'),
    affectedAreaHectares: real('affected_area_hectares'),
    affectedPortionPercent: real('affected_portion_percent'),
    capturedAt: text('captured_at').notNull(),
    observedAt: text('observed_at'),
    submittedAt: text('submitted_at').notNull(),
    predictedLabel: text('predicted_label').notNull(),
    confidence: real('confidence').notNull(),
    previousVisitJson: text('previous_visit_json'),
    officeCaseJson: text('office_case_json'),
    aerialCheckJson: text('aerial_check_json'),
    /** Position of this visit on its case; a case now holds sequential rounds. */
    roundNumber: integer('round_number').notNull().default(1),
    /** `initial_validation`, `advisory_follow_up` or `field_check`; unknown values read as a plain visit. */
    purpose: text('purpose').notNull().default('initial_validation'),
    /** Advisory or assistance the office sent with this round, frozen when it was sent. */
    advisoryContextJson: text('advisory_context_json'),
    /** Completed earlier rounds on the same case, whichever inspector made them. */
    priorRoundsJson: text('prior_rounds_json'),
  },
  (table) => [
    index('field_validation_assignments_owner_updated_at_idx').on(
      table.ownerIdentity,
      table.updatedAt,
    ),
    // Not unique: a case holds several rounds, keyed by the assignment id.
    index('field_validation_assignments_owner_report_uuid_idx').on(
      table.ownerIdentity,
      table.reportUuid,
    ),
    check(
      'field_validation_assignments_state_check',
      sql`${table.fieldValidationState} in ('unassigned', 'assigned', 'in_progress', 'completed')`,
    ),
    check(
      'field_validation_assignments_confidence_check',
      sql`${table.confidence} >= 0 and ${table.confidence} <= 1`,
    ),
    check(
      'field_validation_assignments_area_check',
      sql`${table.affectedAreaHectares} is null or ${table.affectedAreaHectares} >= 0`,
    ),
    check(
      'field_validation_assignments_portion_check',
      sql`${table.affectedPortionPercent} is null or (${table.affectedPortionPercent} >= 0 and ${table.affectedPortionPercent} <= 100)`,
    ),
    primaryKey({ columns: [table.ownerIdentity, table.id] }),
  ],
);

/**
 * One row per owner: how many assigned cases the last successful refresh left
 * out because this app version does not know their status. Kept next to the
 * assignment cache so a cold start still shows the banner.
 */
export const fieldValidationAssignmentSnapshots = sqliteTable(
  'field_validation_assignment_snapshots',
  {
    ownerIdentity: text('owner_identity').primaryKey(),
    skippedCount: integer('skipped_count').notNull().default(0),
  },
  (table) => [
    check(
      'field_validation_assignment_snapshots_skipped_check',
      sql`${table.skippedCount} >= 0`,
    ),
  ],
);

export const SYNC_CHECKPOINT_FEEDS = ['assignments', 'notifications', 'authority_status'] as const;
export type SyncCheckpointFeed = (typeof SYNC_CHECKPOINT_FEEDS)[number];

/**
 * The phone's memory of its last successful download of one feed: the server's
 * version stamp (null when the feed does not version), how many rows the server
 * reported, whether it cut the set short, and how many pages the download took.
 * Written in the same transaction that replaces the cached rows.
 */
export const syncCheckpoints = sqliteTable(
  'sync_checkpoints',
  {
    ownerIdentity: text('owner_identity').notNull(),
    feed: text('feed', { enum: SYNC_CHECKPOINT_FEEDS }).notNull(),
    version: text('version'),
    total: integer('total').notNull(),
    truncated: integer('truncated', { mode: 'boolean' }).notNull().default(false),
    pageCount: integer('page_count').notNull(),
    syncBefore: text('sync_before').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerIdentity, table.feed] }),
    check('sync_checkpoints_total_check', sql`${table.total} >= 0`),
    check('sync_checkpoints_page_count_check', sql`${table.pageCount} >= 0`),
  ],
);

export const fieldValidationCompletions = sqliteTable(
  'field_validation_completions',
  {
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    assignmentId: text('assignment_id').notNull(),
    reportUuid: text('report_uuid').notNull(),
    fieldObservation: text('field_observation').notNull(),
    fieldFinding: text('field_finding').notNull(),
    actionTaken: text('action_taken').notNull(),
    followUpOutcome: text('follow_up_outcome')
      .$type<FieldValidationFollowUpOutcome>(),
    visitedAt: text('visited_at').notNull(),
    gpsOutcome: text('gps_outcome')
      .$type<FieldValidationGpsOutcome>()
      .notNull(),
    gpsAttemptedAt: text('gps_attempted_at').notNull(),
    gpsLatitude: real('gps_latitude'),
    gpsLongitude: real('gps_longitude'),
    gpsAccuracy: real('gps_accuracy'),
    freshPhotoUri: text('fresh_photo_uri'),
    freshPhotoMimeType: text('fresh_photo_mime_type'),
    freshPhotoSizeBytes: integer('fresh_photo_size_bytes'),
    /** Frozen when the visit is saved (see field_reports.authorization_basis). */
    authorizationBasis: text('authorization_basis'),
    capabilitiesVerifiedAt: text('capabilities_verified_at'),
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('pending'),
    remoteId: text('remote_id'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('field_validation_completions_owner_status_idx').on(
      table.ownerIdentity,
      table.syncStatus,
      table.createdAt,
    ),
    uniqueIndex('field_validation_completions_owner_assignment_unique').on(
      table.ownerIdentity,
      table.assignmentId,
    ),
    check(
      'field_validation_completions_gps_outcome_check',
      sql`${table.gpsOutcome} in ('resolved', 'low_accuracy', 'permission_denied', 'unavailable', 'error')`,
    ),
    check(
      'field_validation_completions_follow_up_outcome_check',
      sql`${table.followUpOutcome} is null or ${table.followUpOutcome} in ('improved', 'unchanged', 'worsened', 'unable_to_determine')`,
    ),
    check(
      'field_validation_completions_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'field_validation_completions_gps_latitude_check',
      sql`${table.gpsLatitude} is null or ${table.gpsLatitude} between -90 and 90`,
    ),
    check(
      'field_validation_completions_gps_longitude_check',
      sql`${table.gpsLongitude} is null or ${table.gpsLongitude} between -180 and 180`,
    ),
    check(
      'field_validation_completions_gps_accuracy_check',
      sql`${table.gpsAccuracy} is null or ${table.gpsAccuracy} >= 0`,
    ),
    check(
      'field_validation_completions_photo_size_check',
      sql`${table.freshPhotoSizeBytes} is null or ${table.freshPhotoSizeBytes} > 0`,
    ),
    check(
      'field_validation_completions_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
  ],
);

export const mobileNotifications = sqliteTable(
  'notifications_cache',
  {
    id: text('id').notNull(),
    ownerIdentity: text('owner_identity').notNull(),
    eventType: text('event_type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    content: text('content'),
    advisoryJson: text('advisory_json'),
    caseUuid: text('case_uuid'),
    referenceCode: text('reference_code'),
    assignmentUuid: text('assignment_uuid'),
    isRead: integer('is_read', { mode: 'boolean' }).notNull(),
    readAt: text('read_at'),
    createdAt: text('created_at'),
    cachedAt: text('cached_at').notNull(),
    // Phase 2 server taxonomy. All nullable: rows cached before it, and
    // servers that do not send it, leave them null and the client map applies.
    category: text('category'),
    priority: text('priority'),
    titleKey: text('title_key'),
    paramsJson: text('params_json'),
    actionsJson: text('actions_json'),
    groupKey: text('group_key'),
    archivedAt: text('archived_at'),
    /** 1 when the server sent the `archived_at` key, the signal that it can archive and mark unread. */
    hasArchiveField: integer('has_archive_field'),
  },
  (table) => [
    index('notifications_cache_owner_created_at_idx').on(
      table.ownerIdentity,
      table.createdAt,
    ),
    primaryKey({ columns: [table.ownerIdentity, table.id] }),
    check(
      'notifications_cache_event_type_check',
      sql`${table.eventType} <> ''`,
    ),
    check(
      'notifications_cache_is_read_check',
      sql`${table.isRead} in (0, 1)`,
    ),
  ],
);

/**
 * Seen receipts for office advice: one row per opened advice update the office
 * has not been told about yet. A row is deleted only once the office has it, so
 * a Seen survives going offline, an app restart and a failed send.
 */
export const NOTIFICATION_SEEN_WAIT_REASONS = [
  'no_connection',
  'sign_in_needed',
  'office_not_ready',
] as const;
export type NotificationSeenWaitReason = (typeof NOTIFICATION_SEEN_WAIT_REASONS)[number];

export const notificationSeenOutbox = sqliteTable(
  'notification_seen_outbox',
  {
    ownerIdentity: text('owner_identity').notNull(),
    notificationId: text('notification_id').notNull(),
    seenAt: text('seen_at').notNull(),
    waitReason: text('wait_reason').$type<NotificationSeenWaitReason>(),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastAttemptAt: text('last_attempt_at'),
  },
  (table) => [
    primaryKey({ columns: [table.ownerIdentity, table.notificationId] }),
    check(
      'notification_seen_outbox_wait_reason_check',
      sql`${table.waitReason} is null or ${table.waitReason} in ('no_connection', 'sign_in_needed', 'office_not_ready')`,
    ),
    check('notification_seen_outbox_attempt_check', sql`${table.attemptCount} >= 0`),
  ],
);

export type NotificationSeenRow = typeof notificationSeenOutbox.$inferSelect;

/**
 * Read and archive changes made on the phone and not yet confirmed by the
 * server: one row per notification holding the latest wanted `is_read` and
 * `archived` (null means "not changed"). Sent as PATCH on reconnect; a row is
 * deleted only once the server has answered, and the server's answer wins.
 */
export const notificationStateOutbox = sqliteTable(
  'notification_state_outbox',
  {
    ownerIdentity: text('owner_identity').notNull(),
    notificationId: text('notification_id').notNull(),
    isRead: integer('is_read', { mode: 'boolean' }),
    archived: integer('archived', { mode: 'boolean' }),
    queuedAt: text('queued_at').notNull(),
    waitReason: text('wait_reason').$type<NotificationSeenWaitReason>(),
    attemptCount: integer('attempt_count').notNull().default(0),
    lastAttemptAt: text('last_attempt_at'),
  },
  (table) => [
    primaryKey({ columns: [table.ownerIdentity, table.notificationId] }),
    check(
      'notification_state_outbox_wait_reason_check',
      sql`${table.waitReason} is null or ${table.waitReason} in ('no_connection', 'sign_in_needed', 'office_not_ready')`,
    ),
    check('notification_state_outbox_attempt_check', sql`${table.attemptCount} >= 0`),
    check(
      'notification_state_outbox_change_check',
      sql`${table.isRead} is not null or ${table.archived} is not null`,
    ),
  ],
);

export type NotificationStateOutboxRow = typeof notificationStateOutbox.$inferSelect;

export const scanClassScores = sqliteTable(
  'scan_class_scores',
  {
    scanRecordId: text('scan_record_id')
      .notNull()
      .references(() => scanRecords.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    score: real('score').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scanRecordId, table.label] }),
    check(
      'scan_class_scores_score_check',
      sql`${table.score} >= 0 and ${table.score} <= 1`,
    ),
  ],
);

export const scanSymptoms = sqliteTable(
  'scan_symptoms',
  {
    scanRecordId: text('scan_record_id')
      .notNull()
      .references(() => scanRecords.id, { onDelete: 'cascade' }),
    symptomKey: text('symptom_key').notNull(),
  },
  (table) => [primaryKey({ columns: [table.scanRecordId, table.symptomKey] })],
);

export const scanQualityWarnings = sqliteTable(
  'scan_quality_warnings',
  {
    scanRecordId: text('scan_record_id')
      .notNull()
      .references(() => scanRecords.id, { onDelete: 'cascade' }),
    warningKey: text('warning_key').notNull(),
  },
  (table) => [primaryKey({ columns: [table.scanRecordId, table.warningKey] })],
);

export const fieldReports = sqliteTable(
  'field_reports',
  {
    id: text('id').primaryKey(),
    scanRecordId: text('scan_record_id')
      .notNull()
      .references(() => scanRecords.id, { onDelete: 'cascade' }),
    authoringState: text('authoring_state')
      .$type<FieldReportAuthoringState>()
      .notNull()
      .default('draft'),
    farmerOrFarmOwnerName: text('farmer_or_farm_owner_name'),
    province: text('province').notNull().default('Batangas'),
    municipality: text('municipality').notNull().default('Nasugbu'),
    barangay: text('barangay'),
    sugarcaneVariety: text('sugarcane_variety'),
    cropAge: text('crop_age'),
    caneClass: text('cane_class'),
    /** Total plot area in hectares, kept apart from the affected ground area (D1-A). */
    plotAreaHectares: real('plot_area_hectares'),
    plotAreaMeasurement: text('plot_area_measurement')
      .$type<MeasurementProvenance>(),
    affectedAreaHectares: real('affected_area_hectares'),
    affectedAreaMeasurement: text('affected_area_measurement')
      .$type<MeasurementProvenance>(),
    affectedPortionPercent: real('affected_portion_percent'),
    affectedPortionMeasurement: text('affected_portion_measurement')
      .$type<MeasurementProvenance>(),
    fieldNotes: text('field_notes'),
    fieldSurveyClientUuid: text('field_survey_client_uuid'),
    /**
     * Optional registered farmer the inspector chose to link (server `users.uuid`). The name and
     * barangay are display copies of what the lookup showed; the free-text farmer name above is
     * never overwritten by them.
     */
    farmerUserUuid: text('farmer_user_uuid'),
    farmerUserName: text('farmer_user_name'),
    farmerUserBarangay: text('farmer_user_barangay'),
    /** Set when the server accepted the report but did not save the farmer link (FARMER_LINK_REJECTED). */
    farmerLinkRejectedAt: text('farmer_link_rejected_at'),
    /** The upload receipt's farmer-link outcome (`linked`, `rejected`, `not_requested`); null is unknown. */
    farmerLinkStatus: text('farmer_link_status').$type<'linked' | 'rejected' | 'not_requested'>(),
    /** The receipt's reason code, or a marker for a null status: `legacy_unrecorded` (0048) or `receipt_missing`. */
    farmerLinkReasonCode: text('farmer_link_reason_code'),
    mismatchReported: integer('mismatch_reported', { mode: 'boolean' }),
    reporterSuspectedCondition: text('reporter_suspected_condition'),
    reporterObservationText: text('reporter_observation_text'),
    submitterIdentity: text('submitter_identity'),
    submitterRole: text('submitter_role'),
    finalLatitude: real('final_latitude'),
    finalLongitude: real('final_longitude'),
    locationSource: text('location_source').$type<FieldReportLocationSource>(),
    locationUnavailableReason: text('location_unavailable_reason')
      .$type<LocationUnavailableReason>(),
    gpsAccuracy: real('gps_accuracy'),
    gpsAttemptLatitude: real('gps_attempt_latitude'),
    gpsAttemptLongitude: real('gps_attempt_longitude'),
    gpsAttemptAccuracy: real('gps_attempt_accuracy'),
    gpsAttemptedAt: text('gps_attempted_at'),
    gpsCaptureOutcome: text('gps_capture_outcome').$type<GpsCaptureOutcome>(),
    gpsOutcomeRecordedAt: text('gps_outcome_recorded_at'),
    manualLocationSelectedAt: text('manual_location_selected_at'),
    observedAt: text('observed_at').notNull(),
    submittedAt: text('submitted_at'),
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('local_only'),
    remoteId: text('remote_id'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    /** Frozen when the report is finished: 'verified' or 'carryover', and the /me time it rested on. */
    authorizationBasis: text('authorization_basis'),
    capabilitiesVerifiedAt: text('capabilities_verified_at'),
    authorityStatusRaw: text('authority_status_raw'),
    authorityWorkflowStatus: text('authority_workflow_status'),
    authorityReferenceCode: text('authority_reference_code'),
    authorityFeedback: text('authority_feedback'),
    authorityReviewedAt: text('authority_reviewed_at'),
    authorityUpdatedAt: text('authority_updated_at'),
    authorityFetchedAt: text('authority_fetched_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('field_reports_scan_record_id_unique').on(table.scanRecordId),
    uniqueIndex('field_reports_remote_id_unique').on(table.remoteId),
    index('field_reports_authority_reference_code_idx').on(table.authorityReferenceCode),
    index('field_reports_authoring_updated_at_idx').on(
      table.authoringState,
      table.updatedAt,
    ),
    index('field_reports_sync_updated_at_idx').on(
      table.syncStatus,
      table.updatedAt,
    ),
    check(
      'field_reports_authoring_state_check',
      sql`${table.authoringState} in ('draft', 'ready_for_submission', 'finalized')`,
    ),
    check(
      'field_reports_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'field_reports_draft_sync_check',
      sql`${table.authoringState} <> 'draft' or ${table.syncStatus} = 'local_only'`,
    ),
    check(
      'field_reports_draft_submission_check',
      sql`${table.authoringState} <> 'draft' or ${table.submittedAt} is null`,
    ),
    check(
      'field_reports_location_check',
      sql`(
        ${table.locationSource} is null and
        ${table.finalLatitude} is null and
        ${table.finalLongitude} is null and
        ${table.gpsAccuracy} is null
      ) or (
        ${table.locationSource} = 'gps' and
        ${table.finalLatitude} between -90 and 90 and
        ${table.finalLongitude} between -180 and 180 and
        ${table.gpsAccuracy} >= 0
      ) or (
        ${table.locationSource} = 'manual_map' and
        ${table.finalLatitude} between -90 and 90 and
        ${table.finalLongitude} between -180 and 180 and
        ${table.gpsAccuracy} is null
      ) or (
        ${table.locationSource} = 'unavailable' and
        ${table.finalLatitude} is null and
        ${table.finalLongitude} is null and
        ${table.gpsAccuracy} is null and
        ${table.locationUnavailableReason} is not null
      )`,
    ),
    check(
      'field_reports_gps_attempt_check',
      sql`(
        ${table.gpsAttemptLatitude} is null and
        ${table.gpsAttemptLongitude} is null and
        ${table.gpsAttemptAccuracy} is null and
        ${table.gpsAttemptedAt} is null
      ) or (
        ${table.gpsAttemptLatitude} between -90 and 90 and
        ${table.gpsAttemptLongitude} between -180 and 180 and
        ${table.gpsAttemptAccuracy} >= 0 and
        ${table.gpsAttemptedAt} is not null
      )`,
    ),
    check(
      'field_reports_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
    check(
      'field_reports_affected_area_check',
      // 0 is a confirmed "no affected area found"; unmeasured stays null.
      sql`${table.affectedAreaHectares} is null or ${table.affectedAreaHectares} >= 0`,
    ),
    check(
      'field_reports_plot_area_check',
      sql`${table.plotAreaHectares} is null or ${table.plotAreaHectares} > 0`,
    ),
    check(
      'field_reports_plot_area_measurement_check',
      sql`(
        ${table.plotAreaMeasurement} = 'measured' and ${table.plotAreaHectares} is not null
      ) or (
        ${table.plotAreaMeasurement} = 'not_measured' and ${table.plotAreaHectares} is null
      ) or (
        ${table.plotAreaMeasurement} is null and ${table.plotAreaHectares} is null
      )`,
    ),
    check(
      'field_reports_affected_area_measurement_check',
      sql`(
        ${table.affectedAreaMeasurement} = 'measured' and ${table.affectedAreaHectares} is not null
      ) or (
        ${table.affectedAreaMeasurement} = 'not_measured' and ${table.affectedAreaHectares} is null
      ) or (
        /* Legacy rows written before D-01 carry no explicit provenance. */
        ${table.affectedAreaMeasurement} is null
      )`,
    ),
    check(
      'field_reports_affected_portion_measurement_check',
      sql`(
        ${table.affectedPortionMeasurement} = 'measured' and ${table.affectedPortionPercent} is not null
      ) or (
        ${table.affectedPortionMeasurement} = 'not_measured' and ${table.affectedPortionPercent} is null
      ) or (
        ${table.affectedPortionMeasurement} is null
      )`,
    ),
    check(
      'field_reports_affected_portion_check',
      sql`${table.affectedPortionPercent} is null or (${table.affectedPortionPercent} >= 0 and ${table.affectedPortionPercent} <= 100)`,
    ),
  ],
);

export const FIELD_SURVEY_STATUSES = [
  'draft',
  'pending',
  'syncing',
  'synced',
  'failed',
] as const;
export type FieldSurveyStatus = (typeof FIELD_SURVEY_STATUSES)[number];

/** Offline-first, owner-scoped plot boundary survey outbox. */
export const fieldSurveys = sqliteTable(
  'field_surveys',
  {
    clientUuid: text('client_uuid').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    districtCode: text('district_code').notNull(),
    /** Optional name the inspector typed; the office shows it as the map's name. */
    label: text('label'),
    /** Server id of the earlier map whose plot outline this one started from; sent as provenance only. */
    outlineFromRemoteId: text('outline_from_remote_id'),
    waypointsJson: text('waypoints_json').notNull(),
    polygonJson: text('polygon_json'),
    areaSqm: real('area_sqm'),
    affectedAreaPolygonsJson: text('affected_area_polygons_json'),
    affectedAreaSqm: real('affected_area_sqm'),
    /**
     * Whether the affected ground was assessed. Null on rows written before this column
     * existed: `[]` + 0 there is read as not_measured, since no earlier build could confirm zero.
     */
    affectedAreaMeasurement: text('affected_area_measurement').$type<MeasurementProvenance>(),
    affectedAreaWaypointsJson: text('affected_area_waypoints_json'),
    activeAffectedWaypointsJson: text('active_affected_waypoints_json'),
    measurementProvenanceJson: text('measurement_provenance_json'),
    capturedAt: text('captured_at').notNull(),
    status: text('status').$type<FieldSurveyStatus>().notNull().default('draft'),
    /**
     * Account role that saved the survey. Rows written before this column
     * existed take the `farmer` default, so legacy boundaries never raise the
     * farmer Home inspector-work-waiting flag.
     */
    authorRole: text('author_role').$type<MobileUserRole>().notNull().default('farmer'),
    /** Frozen when the boundary is queued (see field_reports.authorization_basis). */
    authorizationBasis: text('authorization_basis'),
    capabilitiesVerifiedAt: text('capabilities_verified_at'),
    /** Optional: what the farmer said the plot usually fills. Null when not asked or skipped; sent as is. */
    farmerReportedTruckloads: integer('farmer_reported_truckloads'),
    /** The cane reference version the phone showed when that was asked; sent so the office converts with it. */
    caneReferenceVersion: integer('cane_reference_version'),
    remoteId: text('remote_id'),
    fieldErrorsJson: text('field_errors_json'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncedAt: text('last_synced_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('field_surveys_owner_updated_idx').on(table.ownerIdentity, table.updatedAt),
    index('field_surveys_owner_status_updated_idx').on(
      table.ownerIdentity,
      table.status,
      table.updatedAt,
    ),
    uniqueIndex('field_surveys_remote_id_unique').on(table.remoteId),
    check(
      'field_surveys_status_check',
      sql`${table.status} in ('draft', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'field_surveys_author_role_check',
      sql`${table.authorRole} in ('field_reporter', 'farmer')`,
    ),
    check('field_surveys_area_check', sql`${table.areaSqm} is null or ${table.areaSqm} > 0`),
    check('field_surveys_affected_area_check', sql`${table.affectedAreaSqm} is null or ${table.affectedAreaSqm} >= 0`),
    check('field_surveys_sync_attempt_check', sql`${table.syncAttemptCount} >= 0`),
  ],
);

/**
 * The office's cane reference as the phone last received it: tonnes only, one row. It carries the set
 * version, the yield per hectare and the truckload size, and never a payment or any peso figure.
 */
export const caneReferenceCache = sqliteTable('cane_reference_cache', {
  id: text('id').primaryKey().default('current'),
  version: integer('version').notNull(),
  yieldTPerHa: real('yield_t_per_ha').notNull(),
  truckloadT: real('truckload_t').notNull(),
  fetchedAt: text('fetched_at').notNull(),
}, (table) => [
  check('cane_reference_cache_row_check', sql`${table.id} = 'current'`),
  check('cane_reference_cache_values_check', sql`${table.version} >= 0 and ${table.yieldTPerHa} > 0 and ${table.truckloadT} > 0`),
]);
export type CaneReferenceCacheRow = typeof caneReferenceCache.$inferSelect;

export type FieldSurveyRow = typeof fieldSurveys.$inferSelect;
export type NewFieldSurveyRow = typeof fieldSurveys.$inferInsert;

/** Private response drafts and their durable send state, scoped to one owner and round. */
export const farmerFollowupResponses = sqliteTable('farmer_followup_responses', {
  ownerIdentity: text('owner_identity').notNull(),
  inquiryId: text('inquiry_id').notNull(),
  roundId: text('round_id').notNull(),
  roundJson: text('round_json').notNull(),
  body: text('body').notNull().default(''),
  photoUri: text('photo_uri'),
  clientUuid: text('client_uuid').notNull(),
  sendState: text('send_state', { enum: ['draft', 'pending', 'sending', 'sent', 'failed'] }).notNull().default('draft'),
  attemptedAt: text('attempted_at'),
  errorCode: text('error_code'),
  updatedAt: text('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.ownerIdentity, table.inquiryId, table.roundId] }),
  index('farmer_followup_response_owner_state_idx').on(table.ownerIdentity, table.sendState),
]);

/**
 * D02: owner-scoped, versioned checkpoints for unfinished field work. These
 * rows are local-only recovery aids: nothing here is ever selected for upload,
 * and a stale version is discarded instead of migrated in place.
 */
export const LOCAL_DRAFT_KINDS = [
  'scan',
  'field_report',
  'field_validation',
] as const;

export type LocalDraftKind = (typeof LOCAL_DRAFT_KINDS)[number];

export const localDrafts = sqliteTable(
  'local_drafts',
  {
    ownerIdentity: text('owner_identity').notNull(),
    kind: text('kind').$type<LocalDraftKind>().notNull(),
    draftKey: text('draft_key').notNull(),
    version: integer('version').notNull().default(1),
    payloadJson: text('payload_json').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    primaryKey({
      columns: [table.ownerIdentity, table.kind, table.draftKey],
    }),
    index('local_drafts_owner_kind_updated_idx').on(
      table.ownerIdentity,
      table.kind,
      table.updatedAt,
    ),
    check(
      'local_drafts_kind_check',
      sql`${table.kind} in ('scan', 'field_report', 'field_validation')`,
    ),
    check('local_drafts_version_check', sql`${table.version} >= 1`),
  ],
);

export type LocalDraftRow = typeof localDrafts.$inferSelect;
export type NewLocalDraftRow = typeof localDrafts.$inferInsert;

/**
 * Offline queue for inspector drone gallery uploads attached to an assigned
 * case. Strictly additive to ground visit evidence; never alters hectares or
 * completion state.
 */
export const aerialAnalysisOutbox = sqliteTable(
  'aerial_analysis_outbox',
  {
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    assignmentId: text('assignment_id').notNull(),
    reportUuid: text('report_uuid').notNull(),
    imageUri: text('image_uri').notNull(),
    imageMimeType: text('image_mime_type').notNull(),
    imageSizeBytes: integer('image_size_bytes').notNull(),
    authorizationBasis: text('authorization_basis'),
    capabilitiesVerifiedAt: text('capabilities_verified_at'),
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('pending'),
    remoteId: text('remote_id'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('aerial_analysis_outbox_owner_status_idx').on(
      table.ownerIdentity,
      table.syncStatus,
      table.createdAt,
    ),
    index('aerial_analysis_outbox_owner_assignment_idx').on(
      table.ownerIdentity,
      table.assignmentId,
      table.createdAt,
    ),
    check(
      'aerial_analysis_outbox_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'aerial_analysis_outbox_image_size_check',
      sql`${table.imageSizeBytes} > 0`,
    ),
    check(
      'aerial_analysis_outbox_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
  ],
);

/**
 * A farmer's opt-in "ask the office to look" request. It is the farmer's own
 * record (never a Field Report): it queues here while offline, is sent once,
 * and then mirrors the office's status and replies. The photo is read from the
 * referenced scan at send time, so no second copy is kept on the device. Server-backed
 * history without a local scan uses empty scan IDs and is not queued for submission.
 */
export const farmerInquiries = sqliteTable(
  'farmer_inquiries',
  {
    /** Also the idempotency `client_uuid` the server de-duplicates on. */
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    scanRecordId: text('scan_record_id').notNull(),
    /** The first scan of the Check Again chain: one live request per plant. */
    scanChainId: text('scan_chain_id').notNull(),
    barangay: text('barangay').notNull(),
    landmark: text('landmark'),
    concern: text('concern'),
    aiLabel: text('ai_label'),
    aiConfidencePercent: integer('ai_confidence_percent'),
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('pending'),
    remoteId: text('remote_id'),
    /** The office's progress: new, reviewing or replied. Null until the first send is confirmed. */
    remoteStatus: text('remote_status'),
    /** Office replies as returned by the server, kept so they read offline. */
    repliesJson: text('replies_json'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    /**
     * A final refusal to a follow-up photo (PHOTO_LIMIT, INQUIRY_CLOSED, INQUIRY_GONE), kept on the
     * request so it outlives the removed photo row and an app restart. Cleared only when the office
     * shows it can take photos again; gone with the request.
     */
    photoRefusalCode: text('photo_refusal_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('farmer_inquiries_owner_created_idx').on(table.ownerIdentity, table.createdAt),
    index('farmer_inquiries_owner_status_idx').on(
      table.ownerIdentity,
      table.syncStatus,
      table.createdAt,
    ),
    index('farmer_inquiries_owner_chain_idx').on(table.ownerIdentity, table.scanChainId),
    check(
      'farmer_inquiries_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'farmer_inquiries_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
  ],
);

/**
 * A follow-up Check Again photo the farmer chose to add to a request the office
 * already holds. Queued here while offline and sent once the request has an
 * office id; the image is read from the referenced scan at send time, so no
 * second copy is kept on the device. A refusal the office will never change
 * (photo limit reached, request closed) ends as `failed` with its code.
 */
export const farmerInquiryPhotos = sqliteTable(
  'farmer_inquiry_photos',
  {
    /** Also the idempotency key the phone keeps for this attachment. */
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    inquiryId: text('inquiry_id')
      .notNull()
      .references(() => farmerInquiries.id, { onDelete: 'cascade' }),
    scanRecordId: text('scan_record_id')
      .notNull()
      .references(() => scanRecords.id, { onDelete: 'cascade' }),
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('pending'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('farmer_inquiry_photos_inquiry_scan_idx').on(table.inquiryId, table.scanRecordId),
    index('farmer_inquiry_photos_owner_status_idx').on(
      table.ownerIdentity,
      table.syncStatus,
      table.createdAt,
    ),
    check(
      'farmer_inquiry_photos_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'farmer_inquiry_photos_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
  ],
);

/** Office guidance downloaded for a farmer's home barangay, readable offline. */
export const farmerAdvisories = sqliteTable(
  'farmer_advisories',
  {
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    remoteId: text('remote_id').notNull(),
    headlineTl: text('headline_tl').notNull(),
    headlineEn: text('headline_en').notNull(),
    bodyTl: text('body_tl').notNull(),
    bodyEn: text('body_en').notNull(),
    publishedAt: text('published_at').notNull(),
    expiresAt: text('expires_at').notNull(),
    downloadedAt: text('downloaded_at').notNull(),
  },
  (table) => [
    uniqueIndex('farmer_advisories_owner_remote_idx').on(table.ownerIdentity, table.remoteId),
    index('farmer_advisories_owner_published_idx').on(table.ownerIdentity, table.publishedAt),
  ],
);

/**
 * An office request for optional report details, cached from the status feed.
 * Keyed by the request uuid; the report ids and place are kept so the sheet can
 * still open after the report itself was purged.
 */
export const fieldReportDetailRequests = sqliteTable(
  'field_report_detail_requests',
  {
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    reportClientId: text('report_client_id').notNull(),
    reportRemoteId: text('report_remote_id').notNull(),
    referenceCode: text('reference_code'),
    barangay: text('barangay'),
    /** JSON list of requested wire field names. */
    fieldsJson: text('fields_json').notNull(),
    message: text('message'),
    /** open, answered, withdrawn or closed_with_case. */
    status: text('status').notNull(),
    requestedAt: text('requested_at').notNull(),
    answeredAt: text('answered_at'),
    cachedAt: text('cached_at').notNull(),
  },
  (table) => [
    index('field_report_detail_requests_owner_status_idx').on(
      table.ownerIdentity,
      table.status,
      table.requestedAt,
    ),
    index('field_report_detail_requests_owner_report_idx').on(
      table.ownerIdentity,
      table.reportRemoteId,
    ),
    check(
      'field_report_detail_requests_status_check',
      sql`${table.status} in ('open', 'answered', 'withdrawn', 'closed_with_case')`,
    ),
  ],
);

/**
 * The inspector's answer to a detail request, waiting to reach the office.
 * `id` is the idempotency `client_uuid`. A refused-as-closed answer is kept as
 * `synced` with `last_sync_error_code = 'REQUEST_CLOSED'`.
 */
export const fieldReportDetailResponses = sqliteTable(
  'field_report_detail_responses',
  {
    id: text('id').primaryKey(),
    ownerIdentity: text('owner_identity').notNull(),
    requestUuid: text('request_uuid').notNull(),
    reportRemoteId: text('report_remote_id').notNull(),
    /** JSON: {field: {value} | {unknown: true}}. */
    answersJson: text('answers_json').notNull(),
    /** JSON: {field: {status: 'accepted' | 'ignored', value}} from the receipt; null before one arrives. */
    outcomesJson: text('outcomes_json'),
    syncStatus: text('sync_status')
      .$type<SyncStatus>()
      .notNull()
      .default('pending'),
    syncAttemptCount: integer('sync_attempt_count').notNull().default(0),
    lastSyncErrorCode: text('last_sync_error_code'),
    lastSyncAttemptAt: text('last_sync_attempt_at'),
    lastSyncedAt: text('last_synced_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('field_report_detail_responses_owner_request_unique').on(
      table.ownerIdentity,
      table.requestUuid,
    ),
    index('field_report_detail_responses_owner_status_idx').on(
      table.ownerIdentity,
      table.syncStatus,
      table.createdAt,
    ),
    check(
      'field_report_detail_responses_sync_status_check',
      sql`${table.syncStatus} in ('local_only', 'pending', 'syncing', 'synced', 'failed')`,
    ),
    check(
      'field_report_detail_responses_sync_attempt_count_check',
      sql`${table.syncAttemptCount} >= 0`,
    ),
  ],
);

export type FieldReportDetailRequestRow = typeof fieldReportDetailRequests.$inferSelect;
export type FieldReportDetailResponseRow = typeof fieldReportDetailResponses.$inferSelect;

export type FarmerInquiryRow = typeof farmerInquiries.$inferSelect;
export type FarmerInquiryPhotoRow = typeof farmerInquiryPhotos.$inferSelect;
export type FarmerAdvisoryRow = typeof farmerAdvisories.$inferSelect;

export type AerialAnalysisOutboxRow = typeof aerialAnalysisOutbox.$inferSelect;
export type NewAerialAnalysisOutboxRow = typeof aerialAnalysisOutbox.$inferInsert;

export type MobileNotificationRow = typeof mobileNotifications.$inferSelect;
export type NewMobileNotificationRow = typeof mobileNotifications.$inferInsert;
export type FieldValidationAssignmentRow = typeof fieldValidationAssignments.$inferSelect;
export type NewFieldValidationAssignmentRow = typeof fieldValidationAssignments.$inferInsert;
export type FieldValidationCompletionRow = typeof fieldValidationCompletions.$inferSelect;
export type NewFieldValidationCompletionRow = typeof fieldValidationCompletions.$inferInsert;
export type ScanRecordRow = typeof scanRecords.$inferSelect;
export type NewScanRecordRow = typeof scanRecords.$inferInsert;
export type ScanClassScoreRow = typeof scanClassScores.$inferSelect;
export type NewScanClassScoreRow = typeof scanClassScores.$inferInsert;
export type ScanSymptomRow = typeof scanSymptoms.$inferSelect;
export type NewScanSymptomRow = typeof scanSymptoms.$inferInsert;
export type ScanQualityWarningRow = typeof scanQualityWarnings.$inferSelect;
export type NewScanQualityWarningRow = typeof scanQualityWarnings.$inferInsert;
export type FieldReportRow = typeof fieldReports.$inferSelect;
export type NewFieldReportRow = typeof fieldReports.$inferInsert;
