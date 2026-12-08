import { LocationAccuracy } from '@/features/reports/components/LocationAccuracy';
import { DetailRequestCard } from '@/features/reports/components/DetailRequestCard';
import { Feather } from '@expo/vector-icons';
import { randomUUID } from 'expo-crypto';
import { Image as ExpoImage } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { SlideInLeft, SlideInRight } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionDock, dockSecondaryButtonStyle } from '@/components/ui/ActionDock';
import { AppButton } from '@/components/ui/AppButton';
import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DisclosureSection } from '@/components/ui/DisclosureSection';
import { HelpHintGroup } from '@/components/ui/HelpHint';
import { Notice } from '@/components/ui/Notice';
import { getSyncPresentation } from '@/components/ui/RecordCard';
import { Row } from '@/components/ui/Row';
import { TextField } from '@/components/ui/TextField';
import { useToast } from '@/components/ui/Toast';
import { withCleanup, withFailureHandler } from '@/lib/withCleanup';
import {
  ComponentTokens,
  Layout,
  Radius,
  Spacing,
  Typography,
} from '@/constants/theme';
import {
  FARMER_LINK_COPY,
  FIELD_REPORT_COPY,
  FIELD_REPORT_STEP_TITLES,
  FIELD_SURVEY_COPY,
  FINALIZE_DIALOG_COPY,
  LOCATION_ADDED,
  LOCATION_CLOSER_READING_ACTION,
  LOCATION_UNCONFIRMED,
  locationAddedWithAccuracy,
  locationKeptAfterRetry,
} from '@/constants/copy';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { getStorageErrorMessage, toStorageError } from '@/database/errors';
import type { FieldSurveyRow } from '@/database/schema';
import { CHECKLIST_OBSERVATIONS } from '@/features/detection/checklist/checklistConsistency';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { findOwnedFieldSurvey, listOwnedFieldSurveys } from '@/features/surveys/data/fieldSurveyRepository';
import { consumeReplacedReportSurvey } from '@/features/surveys/services/reportSurveyHandoff';
import {
  deriveReportMeasurementsFromSurvey,
  formatPercentAffected,
  hasOpenAffectedArea,
  planAttachedBoundarySend,
  surveyRevisionOf,
  UNMEASURED_REPORT_MEASUREMENTS,
} from '@/features/surveys/domain/attachedBoundary';
import { returnToTab } from '@/features/navigation/returnToTab';
import { BarangayPicker } from '@/features/reports/components/BarangayPicker';
import { ReportSurveyCard } from '@/features/reports/components/ReportSurveyCard';
import { FarmerLinkPicker } from '@/features/reports/components/FarmerLinkPicker';
import { farmerLinkStateOf, linkedFarmerOf, type LinkedFarmer } from '@/features/reports/domain/linkedFarmer';
import { PossibleRecentMatchWarning } from '@/features/reports/components/PossibleRecentMatchWarning';
import { RegionPicker } from '@/features/reports/components/RegionPicker';
import { formatDecimalInput, parseDecimalInput } from '@/features/reports/domain/decimalInput';
import type { PossibleMatchLookupInput } from '@/features/reports/domain/possibleMatch';
import {
  LOCATION_UNAVAILABLE_REASON_LABELS,
  REPORTER_OBSERVED_CONCERN_RSSI,
  type FieldReport,
  type FieldReportSubmissionRequirement,
  type LocationUnavailableReason,
  type MeasurementProvenance,
} from '@/features/reports/domain/fieldReportTypes';
import {
  getMissingSubmissionRequirements,
} from '@/features/reports/domain/fieldReportValidation';
import { useFieldReportDraft } from '@/features/reports/hooks/useFieldReportDraft';
import { PREFERRED_GPS_ACCURACY_METERS } from '@/features/reports/services/captureGpsLocation';
import {
  suggestPlaceFromCoordinates,
  type PlaceSuggestion,
} from '@/features/reports/services/suggestPlaceFromCoordinates';
import {
  deleteFieldReportFormCheckpoint,
  readFieldReportFormCheckpoint,
  writeFieldReportFormCheckpoint,
  type FieldReportFormCheckpoint,
} from '@/features/reports/drafts/fieldReportFormDraft';
import { usePossibleRecentMatch } from '@/features/reports/hooks/usePossibleRecentMatch';
import { useAuthorityReviewStatus } from '@/features/reports/hooks/useAuthorityReviewStatus';
import { useLocationReferenceData } from '@/features/reports/hooks/useLocationReferenceData';
import { canonicalResultName } from '@/features/records/domain/canonicalResultName';
import type { ScanRecordDetails } from '@/features/records/domain/recordTypes';
import {
  getSubmissionImageUri,
  managedImageExists,
} from '@/features/records/services/scanImageStorage';
import { useScanRecordDetails } from '@/features/records/hooks/useRecords';
import { useSync } from '@/features/sync/hooks/useSync';
import {
  getReportSyncAttemptOutcome,
  type ReportSyncAttemptOutcome,
} from '@/features/sync/utils/syncStatusCopy';
import {
  buildSupportReference,
  getSyncAttention,
  supportShareMessage,
} from '@/features/sync/utils/syncAttention';
import { useTheme } from '@/hooks/use-theme';
import { formatDateTime, formatTime } from '@/lib/formatters';

const MAX_AFFECTED_AREA_HECTARES = 10_000;
const ATTACHABLE_SURVEY_LIMIT = 20;

export const STEP_TITLES = [...FIELD_REPORT_STEP_TITLES];

const STEP_COUNT = STEP_TITLES.length;
const PLACE_STEP = 1;
const SAW_STEP = 2;
const SEND_STEP = 3;

const REQUIREMENT_OWNING_STEP: Record<FieldReportSubmissionRequirement, number> = {
  // Saved scan facts cannot be edited here; they are listed on the Send step.
  original_scan_image: SEND_STEP,
  submission_image: SEND_STEP,
  source_image_dimensions: SEND_STEP,
  ai_supported_result: SEND_STEP,
  confidence: SEND_STEP,
  class_scores: SEND_STEP,
  symptom_checklist: SEND_STEP,
  submitter_identity: SEND_STEP,
  submitter_role: SEND_STEP,
  province: PLACE_STEP,
  municipality: PLACE_STEP,
  barangay: PLACE_STEP,
  farmer_or_farm_owner_name: PLACE_STEP,
  affected_area_hectares: PLACE_STEP,
  affected_portion_percent: PLACE_STEP,
  final_coordinates: PLACE_STEP,
  location_source: PLACE_STEP,
  location_unavailable_reason: PLACE_STEP,
  gps_accuracy: PLACE_STEP,
  observation_time: SEND_STEP,
  attached_boundary: PLACE_STEP,
};

type ReporterConcernChoice = 'none' | 'rssi' | 'other';

const REPORTER_CONCERN_OPTIONS: {
  choice: ReporterConcernChoice;
  hint?: string;
  label: string;
}[] = [
  { choice: 'none', label: 'None' },
  {
    choice: 'rssi',
    hint: 'Your own field concern · the scan can also flag RSSI',
    label: 'RSSI',
  },
  { choice: 'other', label: 'Other' },
];

function getReporterConcernChoice(value: string): ReporterConcernChoice {
  const normalized = value.trim().toUpperCase();
  if (!normalized) {
    return 'none';
  }
  return normalized === REPORTER_OBSERVED_CONCERN_RSSI ? 'rssi' : 'other';
}

function concernValueForChoice(
  choice: ReporterConcernChoice,
  currentValue: string,
): string {
  if (choice === 'none') {
    return '';
  }
  if (choice === 'rssi') {
    return REPORTER_OBSERVED_CONCERN_RSSI;
  }
  return currentValue.trim().toUpperCase() === REPORTER_OBSERVED_CONCERN_RSSI
    ? ''
    : currentValue;
}

function sameSurveyRow(
  current: FieldSurveyRow | null,
  next: FieldSurveyRow | null,
): boolean {
  return (
    current === next ||
    (current !== null &&
      next !== null &&
      current.clientUuid === next.clientUuid &&
      current.updatedAt === next.updatedAt)
  );
}

interface FieldReportFormValues {
  plotAreaHectares?: number | null;
  plotAreaMeasurement?: MeasurementProvenance;
  affectedAreaHectares?: number | null;
  affectedAreaMeasurement?: MeasurementProvenance;
  affectedPortionPercent?: number | null;
  affectedPortionMeasurement?: MeasurementProvenance;
  barangay: string;
  caneClass?: string;
  cropAge?: string;
  farmerOrFarmOwnerName: string;
  fieldNotes?: string;
  fieldSurveyClientUuid?: string | null;
  farmerUserUuid?: string | null;
  farmerUserName?: string | null;
  farmerUserBarangay?: string | null;
  mismatchReported: boolean | null;
  reporterObservationText: string;
  reporterSuspectedCondition: string;
  municipality?: string;
  province?: string;
  sugarcaneVariety?: string;
}

type FinalizeFieldReportFormValues = FieldReportFormValues & {
  affectedAreaHectares: number | null;
  affectedAreaMeasurement: MeasurementProvenance;
  affectedPortionPercent: number | null;
  affectedPortionMeasurement: MeasurementProvenance;
};

export type FieldReportScreenProps = {
  initialStep?: number;
};

export default function FieldReportScreen({ initialStep: propsInitialStep }: FieldReportScreenProps = {}) {
  const database = useCaneGuardDatabase();
  const theme = useTheme();
  const { showToast } = useToast();
  const params = useLocalSearchParams<{
    caneClass?: string | string[];
    cropAge?: string | string[];
    detailsSaved?: string | string[];
    notes?: string | string[];
    scanRecordId?: string | string[];
    step?: string;
    variety?: string | string[];
  }>();
  const scanRecordId = Array.isArray(params.scanRecordId)
    ? params.scanRecordId[0]
    : (params.scanRecordId ?? null);
  const stepParam = params.step ? Number(params.step) : undefined;
  const resolvedInitialStep = propsInitialStep ?? stepParam ?? 1;

  const referenceData = useLocationReferenceData();
  const defaultRegion = useMemo(() => {
    const firstRegion = referenceData.data.regions[0];
    if (!firstRegion) {
      return undefined;
    }
    return {
      province: firstRegion.province,
      municipality: firstRegion.municipalities[0] ?? '',
    };
  }, [referenceData.data.regions]);

  const report = useFieldReportDraft(scanRecordId, true, defaultRegion);
  const record = useScanRecordDetails(scanRecordId);
  const { session, user } = useAuth();
  const sync = useSync();
  const authorityStatus = useAuthorityReviewStatus(
    report.data?.authoringState === 'finalized' &&
      report.data.syncStatus === 'synced',
  );
  const isFinalized = report.data?.authoringState === 'finalized';

  const [currentStep, setCurrentStep] = useState<number>(
    resolvedInitialStep >= 1 && resolvedInitialStep <= STEP_COUNT ? resolvedInitialStep : 1,
  );
  const [stepDirection, setStepDirection] = useState<'forward' | 'backward'>('forward');

  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [retryOutcome, setRetryOutcome] = useState<ReportSyncAttemptOutcome | null>(null);
  const [retryDetail, setRetryDetail] = useState<string | null>(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  // Opt-in: also delete the saved scan and photo when discarding the draft.
  const [alsoDeleteScan, setAlsoDeleteScan] = useState(false);
  const [pendingFinalizeValues, setPendingFinalizeValues] = useState<FinalizeFieldReportFormValues | null>(null);

  // Form values in component state so they survive step transitions
  const [loadedReportId, setLoadedReportId] = useState<string | null>(null);
  const [farmerName, setFarmerName] = useState(report.data?.farmerOrFarmOwnerName ?? '');
  // The optional registered farmer; the free-text name above is never overwritten by it.
  const [farmerUser, setFarmerUser] = useState<LinkedFarmer | null>(linkedFarmerOf(report.data));
  // '' stored on the report is the explicit "Owner not known" answer (sent as null).
  const [ownerUnknown, setOwnerUnknown] = useState(report.data?.farmerOrFarmOwnerName === '');
  const [barangay, setBarangay] = useState(report.data?.barangay ?? '');
  const [province, setProvince] = useState(report.data?.province ?? defaultRegion?.province ?? '');
  const [municipality, setMunicipality] = useState(report.data?.municipality ?? defaultRegion?.municipality ?? '');
  const [affectedAreaText, setAffectedAreaText] = useState(
    report.data?.affectedAreaHectares === null || report.data?.affectedAreaHectares === undefined
      ? ''
      : formatDecimalInput(report.data.affectedAreaHectares),
  );
  const [affectedPortionText, setAffectedPortionText] = useState(
    report.data?.affectedPortionPercent === null || report.data?.affectedPortionPercent === undefined
      ? ''
      : formatDecimalInput(report.data.affectedPortionPercent),
  );
  const [affectedAreaChoice, setAffectedAreaChoice] = useState<MeasurementProvenance | null>(
    report.data?.affectedAreaMeasurementExplicit === true
      ? report.data.affectedAreaMeasurement
      : report.data?.affectedAreaMeasurementExplicit === false
        ? null
        : report.data?.affectedAreaHectares !== null && report.data?.affectedAreaHectares !== undefined
          ? 'measured'
          : null,
  );
  const [affectedPortionChoice, setAffectedPortionChoice] = useState<MeasurementProvenance | null>(
    report.data?.affectedPortionMeasurementExplicit === true
      ? report.data.affectedPortionMeasurement
      : report.data?.affectedPortionMeasurementExplicit === false
        ? null
        : report.data?.affectedPortionPercent !== null && report.data?.affectedPortionPercent !== undefined
          ? 'measured'
          : null,
  );
  const [variety, setVariety] = useState(report.data?.sugarcaneVariety ?? '');
  const [cropAge, setCropAge] = useState(report.data?.cropAge ?? '');
  const [caneClass, setCaneClass] = useState(report.data?.caneClass ?? '');
  const [notes, setNotes] = useState(report.data?.fieldNotes ?? '');
  const attachedSurveyUuid = report.data?.fieldSurveyClientUuid ?? null;
  // The total plot area only ever comes from the attached boundary; it is never typed.
  const [plotAreaHectares, setPlotAreaHectares] = useState<number | null>(
    report.data?.fieldSurveyClientUuid ? (report.data.plotAreaHectares ?? null) : null,
  );
  // Which saved state of the attached boundary the measurement fields were last taken from.
  // A different revision (resized, cleared, edited elsewhere) means they are stale and are re-derived.
  const [measurementSource, setMeasurementSource] = useState<{ revision: string | null; uuid: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{
    affectedArea?: string;
    affectedPortion?: string;
  }>({});
  // Typed numbers fold under the map action; null follows the draft (open when numbers were typed without a map).
  const [manualAreaChoice, setManualAreaChoice] = useState<boolean | null>(null);
  const manualAreaOpen =
    manualAreaChoice ??
    (attachedSurveyUuid === null &&
      (affectedAreaText.trim() !== '' || affectedPortionText.trim() !== ''));
  const [formDraftStatus, setFormDraftStatus] = useState<
    'idle' | 'saving' | 'saved' | 'failed'
  >('idle');
  const [formDraftSavedAt, setFormDraftSavedAt] = useState<string | null>(null);
  const [formDraftSignature, setFormDraftSignature] = useState<string | null>(null);

  const [mismatchDraft, setMismatchDraft] = useState(() => ({
    reportId: report.data?.id ?? null,
    mismatchReported: report.data?.mismatchReported ?? null,
    reporterConcernChoice: getReporterConcernChoice(
      report.data?.reporterSuspectedCondition ?? '',
    ),
    reporterObservationText: report.data?.reporterObservationText ?? '',
    reporterSuspectedCondition: report.data?.reporterSuspectedCondition ?? '',
  }));

  // A finalized report must never keep draft-exit handling: the draft cancel
  // dialog is suppressed while finalized and cleared on finalize success.
  const handleBack = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
      return;
    }
    returnToTab('/home');
  }, []);

  const handleFinalizedBack = useCallback(() => {
    setShowCancelConfirm(false);
    returnToTab('/home');
  }, []);

  // Android hardware back must return home from a finalized report instead of
  // falling back to the draft exit path.
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS !== 'android' || !isFinalized) {
        return undefined;
      }
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        handleFinalizedBack();
        return true;
      });
      return () => subscription.remove();
    }, [handleFinalizedBack, isFinalized]),
  );

  // Hydrate state when draft loads or changes ID
  if (report.data && loadedReportId !== report.data.id) {
    setLoadedReportId(report.data.id);
    const persistedValues: Omit<FieldReportFormCheckpoint, 'savedAt'> = {
      affectedAreaChoice:
        report.data.affectedAreaMeasurementExplicit === true
          ? report.data.affectedAreaMeasurement
          : report.data.affectedAreaMeasurementExplicit === false
            ? null
            : report.data.affectedAreaHectares !== null
              ? 'measured'
              : null,
      affectedAreaText:
        report.data.affectedAreaHectares === null
          ? ''
          : formatDecimalInput(report.data.affectedAreaHectares),
      affectedPortionChoice:
        report.data.affectedPortionMeasurementExplicit === true
          ? report.data.affectedPortionMeasurement
          : report.data.affectedPortionMeasurementExplicit === false
            ? null
            : report.data.affectedPortionPercent !== null
              ? 'measured'
              : null,
      affectedPortionText:
        report.data.affectedPortionPercent === null
          ? ''
          : formatDecimalInput(report.data.affectedPortionPercent),
      barangay: report.data.barangay ?? '',
      caneClass: report.data.caneClass ?? '',
      cropAge: report.data.cropAge ?? '',
      farmerName: report.data.farmerOrFarmOwnerName ?? '',
      farmerUser: linkedFarmerOf(report.data),
      ownerUnknown: report.data.farmerOrFarmOwnerName === '',
      mismatchReported: report.data.mismatchReported,
      municipality: report.data.municipality ?? defaultRegion?.municipality ?? '',
      notes: report.data.fieldNotes ?? '',
      province: report.data.province ?? defaultRegion?.province ?? '',
      reporterObservationText: report.data.reporterObservationText ?? '',
      reporterSuspectedCondition: report.data.reporterSuspectedCondition ?? '',
      step: currentStep,
      variety: report.data.sugarcaneVariety ?? '',
    };
    setFarmerName(persistedValues.farmerName);
    setFarmerUser(persistedValues.farmerUser ?? null);
    setOwnerUnknown(persistedValues.ownerUnknown === true);
    setBarangay(persistedValues.barangay);
    setProvince(persistedValues.province);
    setMunicipality(persistedValues.municipality);
    setAffectedAreaText(persistedValues.affectedAreaText);
    setAffectedPortionText(persistedValues.affectedPortionText);
    setAffectedAreaChoice(persistedValues.affectedAreaChoice);
    setAffectedPortionChoice(persistedValues.affectedPortionChoice);
    setPlotAreaHectares(report.data.fieldSurveyClientUuid ? (report.data.plotAreaHectares ?? null) : null);
    setMeasurementSource(null);
    setVariety(persistedValues.variety);
    setCropAge(persistedValues.cropAge);
    setCaneClass(persistedValues.caneClass);
    setNotes(persistedValues.notes);
    setMismatchDraft({
      reportId: report.data.id,
      mismatchReported: persistedValues.mismatchReported,
      reporterConcernChoice: getReporterConcernChoice(
        persistedValues.reporterSuspectedCondition,
      ),
      reporterObservationText: persistedValues.reporterObservationText,
      reporterSuspectedCondition: persistedValues.reporterSuspectedCondition,
    });
    setFormDraftSignature(checkpointSignature(persistedValues));

    // D02: unsaved form inputs are recoverable for the same owner. The
    // checkpoint only wins over the persisted Draft because an explicit save
    // or finalize deletes it.
    const checkpoint =
      user === null
        ? null
        : readFieldReportFormCheckpoint(
            database,
            user.uuid,
            report.data.id,
            report.data.authoringState,
          );
    if (checkpoint) {
      const saved = checkpoint.checkpoint;
      // The checkpoint's numbers are only trusted for the boundary revision they came from; a boundary
      // that changed (or was attached or removed) since then keeps the saved draft's numbers until
      // they are re-derived from the boundary.
      let currentSurvey: FieldSurveyRow | null = null;
      if (user && report.data.fieldSurveyClientUuid) {
        try {
          currentSurvey = findOwnedFieldSurvey(database, report.data.fieldSurveyClientUuid, user.uuid);
        } catch {
          currentSurvey = null;
        }
      }
      const currentRevision = surveyRevisionOf(currentSurvey);
      const keepMeasurements = (saved.surveyRevision ?? null) === currentRevision;
      if (keepMeasurements) {
        setAffectedAreaText(saved.affectedAreaText);
        setAffectedPortionText(saved.affectedPortionText);
        setAffectedAreaChoice(saved.affectedAreaChoice);
        setAffectedPortionChoice(saved.affectedPortionChoice);
        if (currentSurvey) setMeasurementSource({ revision: currentRevision, uuid: currentSurvey.clientUuid });
      }
      setFarmerName(saved.farmerName);
      // A checkpoint from before the picker has no farmer; keep what the draft row holds.
      setFarmerUser(saved.farmerUser === undefined ? linkedFarmerOf(report.data) : saved.farmerUser);
      setOwnerUnknown(saved.ownerUnknown === true);
      setBarangay(saved.barangay);
      setProvince(saved.province || defaultRegion?.province || '');
      setMunicipality(saved.municipality || defaultRegion?.municipality || '');
      setVariety(saved.variety);
      setCropAge(saved.cropAge);
      setCaneClass(saved.caneClass);
      setNotes(saved.notes);
      setMismatchDraft({
        reportId: report.data.id,
        mismatchReported: saved.mismatchReported,
        reporterConcernChoice: getReporterConcernChoice(
          saved.reporterSuspectedCondition,
        ),
        reporterObservationText: saved.reporterObservationText,
        reporterSuspectedCondition: saved.reporterSuspectedCondition,
      });
      if (propsInitialStep === undefined && stepParam === undefined) {
        setCurrentStep(Math.max(1, Math.min(STEP_COUNT, saved.step)));
      }
      // A checkpoint with discarded numbers no longer matches the form, so it is rewritten with the right ones.
      if (keepMeasurements) setFormDraftSignature(checkpointSignature(saved));
      setFormDraftSavedAt(saved.savedAt);
      setFormDraftStatus('saved');
    }
  }

  // Debounced local checkpoint for the Draft form. It never uploads and is
  // deleted as soon as an explicit save or finalize owns the values.
  const activeReportId = report.data?.id ?? null;
  const activeAuthoringState = report.data?.authoringState ?? null;
  const ownerUuid = user?.uuid ?? null;

  const currentFormCheckpoint = useCallback(
    (): Omit<FieldReportFormCheckpoint, 'savedAt'> => ({
      affectedAreaChoice,
      affectedAreaText,
      affectedPortionChoice,
      affectedPortionText,
      barangay,
      caneClass,
      cropAge,
      farmerName: farmerName,
      farmerUser,
      ownerUnknown,
      mismatchReported: mismatchDraft.mismatchReported,
      municipality,
      notes,
      province,
      reporterObservationText: mismatchDraft.reporterObservationText,
      reporterSuspectedCondition: mismatchDraft.reporterSuspectedCondition,
      step: currentStep,
      surveyRevision: measurementSource?.uuid === attachedSurveyUuid ? measurementSource?.revision ?? null : null,
      variety,
    }),
    [
      attachedSurveyUuid,
      measurementSource,
      affectedAreaChoice,
      affectedAreaText,
      affectedPortionChoice,
      affectedPortionText,
      barangay,
      caneClass,
      cropAge,
      currentStep,
      farmerName,
      farmerUser,
      ownerUnknown,
      mismatchDraft.mismatchReported,
      mismatchDraft.reporterObservationText,
      mismatchDraft.reporterSuspectedCondition,
      municipality,
      notes,
      province,
      variety,
    ],
  );

  // Latest checkpoint still waiting on the debounce timer. Blur or unmount
  // flushes it so leaving mid-typing (Android back) keeps the last keystrokes.
  const pendingCheckpointRef = useRef<{
    checkpoint: Omit<FieldReportFormCheckpoint, 'savedAt'>;
    ownerUuid: string;
    reportId: string;
  } | null>(null);

  useEffect(() => {
    if (
      !ownerUuid ||
      !activeReportId ||
      activeAuthoringState !== 'draft' ||
      loadedReportId !== activeReportId
    ) {
      pendingCheckpointRef.current = null;
      return;
    }
    const checkpoint = currentFormCheckpoint();
    const signature = checkpointSignature(checkpoint);
    if (signature === formDraftSignature) {
      pendingCheckpointRef.current = null;
      return;
    }
    pendingCheckpointRef.current = {
      checkpoint,
      ownerUuid,
      reportId: activeReportId,
    };
    const timer = setTimeout(() => {
      pendingCheckpointRef.current = null;
      setFormDraftStatus('saving');
      void writeFieldReportFormCheckpoint(database, ownerUuid, activeReportId, {
        ...checkpoint,
        savedAt: new Date().toISOString(),
      })
        .then(() => {
          setFormDraftSignature(signature);
          setFormDraftStatus('saved');
          setFormDraftSavedAt(new Date().toISOString());
        })
        .catch(() => setFormDraftStatus('failed'));
    }, 700);
    return () => clearTimeout(timer);
  }, [
    activeAuthoringState,
    activeReportId,
    currentFormCheckpoint,
    database,
    formDraftSignature,
    loadedReportId,
    ownerUuid,
  ]);

  useFocusEffect(
    useCallback(
      () => () => {
        const pending = pendingCheckpointRef.current;
        if (!pending) {
          return;
        }
        pendingCheckpointRef.current = null;
        void writeFieldReportFormCheckpoint(database, pending.ownerUuid, pending.reportId, {
          ...pending.checkpoint,
          savedAt: new Date().toISOString(),
        }).catch(() => undefined);
      },
      [database],
    ),
  );

  const clearFormCheckpoint = useCallback(() => {
    pendingCheckpointRef.current = null;
    if (user && report.data) {
      deleteFieldReportFormCheckpoint(database, user.uuid, report.data.id);
      setFormDraftSignature(checkpointSignature(currentFormCheckpoint()));
    }
    setFormDraftStatus('idle');
    setFormDraftSavedAt(null);
  }, [currentFormCheckpoint, database, report.data, user]);

  // Values returned from the optional-details sheet route (F6). The sheet
  // passes the four fields back as params; applying them to this screen's
  // state keeps them in the same Draft save path. Applied once per returned
  // marker, mirroring the draft hydration pattern below.
  const returnedDetailsSaved = firstSearchParam(params.detailsSaved);
  const returnedVariety = firstSearchParam(params.variety);
  const returnedCropAge = firstSearchParam(params.cropAge);
  const returnedCaneClass = firstSearchParam(params.caneClass);
  const returnedNotes = firstSearchParam(params.notes);
  const [appliedDetailsMarker, setAppliedDetailsMarker] = useState<string | null>(null);
  const returnedDetailsMarker =
    returnedDetailsSaved === '1'
      ? [returnedVariety, returnedCropAge, returnedCaneClass, returnedNotes].join('|')
      : null;
  if (returnedDetailsMarker && returnedDetailsMarker !== appliedDetailsMarker) {
    setAppliedDetailsMarker(returnedDetailsMarker);
    if (returnedVariety !== undefined) {
      setVariety(returnedVariety);
    }
    if (returnedCropAge !== undefined) {
      setCropAge(returnedCropAge);
    }
    if (returnedCaneClass !== undefined) {
      setCaneClass(returnedCaneClass);
    }
    if (returnedNotes !== undefined) {
      setNotes(returnedNotes);
    }
  }


  const goToStep = (targetStep: number) => {
    const clamped = Math.max(1, Math.min(STEP_COUNT, targetStep));
    setStepDirection(clamped >= currentStep ? 'forward' : 'backward');
    setCurrentStep(clamped);
  };

  const handleMismatchReportedChange = (value: boolean) => {
    setMismatchDraft((current) => ({ ...current, mismatchReported: value }));
  };

  const handleReporterConcernChoiceChange = (choice: ReporterConcernChoice) => {
    setMismatchDraft((current) => ({
      ...current,
      reporterConcernChoice: choice,
      reporterSuspectedCondition: concernValueForChoice(
        choice,
        current.reporterSuspectedCondition,
      ),
    }));
  };

  const handleReporterConcernTextChange = (value: string) => {
    setMismatchDraft((current) => ({
      ...current,
      reporterConcernChoice: 'other',
      reporterSuspectedCondition: value,
    }));
  };

  const provinceOptions = referenceData.data.regions.map((r) => r.province);
  const municipalityOptions =
    referenceData.data.regions.find((r) => r.province === province)?.municipalities ?? [];

  // The farmer search is scoped to one barangay, so a linked farmer from another barangay no longer
  // fits: clear the link and say so, instead of silently sending a mismatched farmer.
  const changeBarangay = (nextBarangay: string) => {
    setBarangay(nextBarangay);
    if (
      farmerUser &&
      farmerUser.barangay.trim() !== '' &&
      farmerUser.barangay.trim().toLowerCase() !== nextBarangay.trim().toLowerCase()
    ) {
      setFarmerUser(null);
      showToast(FARMER_LINK_COPY.clearedOnBarangayChange(farmerUser.name), 'info');
    }
  };

  const changeProvince = (nextProvince: string) => {
    setProvince(nextProvince);
    const reg = referenceData.data.regions.find((entry) => entry.province === nextProvince);
    setMunicipality(reg?.municipalities[0] ?? municipality);
  };

  const collectValues = (): FieldReportFormValues | null => {
    const errors: { affectedArea?: string; affectedPortion?: string } = {};
    // A blank number is sent as Not measured; there is no separate choice to make.
    const areaMeasurement = measurementForText(affectedAreaText);
    const portionMeasurement = measurementForText(affectedPortionText);
    const affectedArea =
      areaMeasurement === 'not_measured' ? null : parseDecimalInput(affectedAreaText);
    const affectedPortion =
      portionMeasurement === 'not_measured' ? null : parseDecimalInput(affectedPortionText);

    if (areaMeasurement === 'measured') {
      if (affectedArea === null) {
        errors.affectedArea = 'Enter the affected area as a number, for example 0.5.';
      } else if (affectedArea < 0 || affectedArea > MAX_AFFECTED_AREA_HECTARES) {
        // 0 is allowed: it records that you checked and found no affected area.
        errors.affectedArea = `Enter an area of 0 or more and at most ${MAX_AFFECTED_AREA_HECTARES} hectares. Use 0 only if you checked and found none.`;
      }
    }

    if (portionMeasurement === 'measured') {
      if (affectedPortion === null) {
        errors.affectedPortion = 'Enter the affected portion as a number, for example 30.';
      } else if (affectedPortion < 0 || affectedPortion > 100) {
        errors.affectedPortion = 'Enter an estimated affected portion between 0 and 100 percent.';
      }
    }

    if (errors.affectedArea || errors.affectedPortion) {
      setFieldErrors(errors);
      setManualAreaChoice(true);
      return null;
    }
    setFieldErrors({});
    return {
      // The plot area only exists while a map supplies it; without one nothing is sent for it.
      ...(attachedSurveyUuid
        ? {
            plotAreaHectares,
            plotAreaMeasurement: plotAreaHectares !== null ? ('measured' as const) : ('not_measured' as const),
          }
        : {}),
      affectedAreaHectares: affectedArea,
      affectedAreaMeasurement: areaMeasurement,
      affectedPortionPercent: affectedPortion,
      affectedPortionMeasurement: portionMeasurement,
      barangay,
      farmerOrFarmOwnerName: ownerUnknown ? '' : farmerName,
      province,
      municipality,
      sugarcaneVariety: variety,
      cropAge,
      caneClass,
      fieldNotes: notes,
      fieldSurveyClientUuid: attachedSurveyUuid,
      // Only sent when a farmer is chosen, or to remove one the draft already holds.
      ...(farmerUser || report.data?.farmerUserUuid
        ? {
            farmerUserUuid: farmerUser?.uuid ?? null,
            farmerUserName: farmerUser?.name ?? null,
            farmerUserBarangay: farmerUser?.barangay ?? null,
          }
        : {}),
      mismatchReported: mismatchDraft.mismatchReported,
      reporterObservationText: mismatchDraft.reporterObservationText,
      reporterSuspectedCondition: mismatchDraft.reporterSuspectedCondition,
    };
  };

  const [savedSurveys, setSavedSurveys] = useState<FieldSurveyRow[]>([]);
  const [attachedSurvey, setAttachedSurvey] = useState<FieldSurveyRow | null>(null);
  // The boundary uuid the last focus read was for, so "not read yet" is never mistaken for "missing".
  const [surveyReadFor, setSurveyReadFor] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!user) {
        setSavedSurveys((current) => (current.length === 0 ? current : []));
        setAttachedSurvey((current) => (current === null ? current : null));
        return;
      }
      let surveys: FieldSurveyRow[] = [];
      try {
        surveys = listOwnedFieldSurveys(database, user.uuid, ATTACHABLE_SURVEY_LIMIT);
      } catch {
        // Attaching is optional; a failed read must never block the report.
        surveys = [];
      }
      setSavedSurveys((current) =>
        current.length === surveys.length &&
        current.every((row, index) => sameSurveyRow(row, surveys[index]))
          ? current
          : surveys,
      );
      let attached: FieldSurveyRow | null = null;
      if (attachedSurveyUuid) {
        try {
          attached = findOwnedFieldSurvey(database, attachedSurveyUuid, user.uuid);
        } catch {
          attached = null;
        }
      }
      setAttachedSurvey((current) => (sameSurveyRow(current, attached) ? current : attached));
      setSurveyReadFor(attachedSurveyUuid);
    }, [attachedSurveyUuid, database, user]),
  );

  // The attached boundary decides the plot, affected area and % figures: whenever its saved state
  // changes (attach, resize, delete every affected area, edit elsewhere) they are taken from it again,
  // and an unfinished or damaged boundary clears them instead of leaving the old ones.
  const applySurveyMeasurements = useCallback((row: FieldSurveyRow | null) => {
    const next = (row ? deriveReportMeasurementsFromSurvey(row) : null) ?? UNMEASURED_REPORT_MEASUREMENTS;
    setAffectedAreaText(next.affectedAreaHectares === null ? '' : formatDecimalInput(next.affectedAreaHectares));
    setAffectedAreaChoice(next.affectedAreaMeasurement);
    setAffectedPortionText(next.affectedPortionPercent === null ? '' : formatDecimalInput(next.affectedPortionPercent));
    setAffectedPortionChoice(next.affectedPortionMeasurement);
    setPlotAreaHectares(next.plotAreaHectares);
    setFieldErrors({});
    return next;
  }, []);
  const draftLoaded = report.data !== null && loadedReportId === report.data.id;
  if (!isFinalized && draftLoaded && attachedSurveyUuid && surveyReadFor === attachedSurveyUuid) {
    const revision = surveyRevisionOf(attachedSurvey);
    if (measurementSource?.uuid !== attachedSurveyUuid || measurementSource.revision !== revision) {
      applySurveyMeasurements(attachedSurvey);
      setMeasurementSource({ revision, uuid: attachedSurveyUuid });
      // The map filled the numbers, so they stay folded and show in the summary.
      setManualAreaChoice(false);
    }
  }
  // Once the link is gone, forget which revision the figures came from so attaching the same map again re-reads it.
  if (!attachedSurveyUuid && measurementSource !== null) setMeasurementSource(null);

  const handleAttachSurvey = (clientUuid: string | null) => {
    if (clientUuid === null && attachedSurvey && deriveReportMeasurementsFromSurvey(attachedSurvey) !== null) {
      // Removing the map removes the figures it supplied; numbers typed by hand never came from it.
      setAffectedAreaText('');
      setAffectedAreaChoice('not_measured');
      setAffectedPortionText('');
      setAffectedPortionChoice('not_measured');
      setPlotAreaHectares(null);
      setFieldErrors({});
    }
    // Persist at once so the link survives leaving the form before Save.
    void report.save({ fieldSurveyClientUuid: clientUuid });
  };

  // The map measurement this report opened. On return, its area fills the
  // report; a new map left without a single point is unlinked again.
  const measureTripRef = useRef<{ clientUuid: string; created: boolean; away: boolean } | null>(null);
  // Returning re-reads the report, so the unlink waits until the report is idle again.
  const [pendingUnlinkUuid, setPendingUnlinkUuid] = useState<string | null>(null);
  const handledUnlinkRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingUnlinkUuid || handledUnlinkRef.current === pendingUnlinkUuid) return;
    if (report.phase !== 'draft' && report.phase !== 'needs-fixes') return;
    handledUnlinkRef.current = pendingUnlinkUuid;
    if (attachedSurveyUuid === pendingUnlinkUuid) {
      void report.save({ fieldSurveyClientUuid: null });
    }
  }, [attachedSurveyUuid, pendingUnlinkUuid, report]);

  const handleOpenMeasure = async (clientUuid: string | null) => {
    if (isFinalized || !report.data) return;
    const target = clientUuid ?? randomUUID();
    if (!clientUuid) {
      // Linked before leaving so the map belongs to this report even if the app closes.
      const saved = await report.save({ fieldSurveyClientUuid: target });
      if (!saved) {
        showToast(report.getLastOperationError() ?? 'Draft not saved — please try again', 'error');
        return;
      }
    }
    measureTripRef.current = { clientUuid: target, created: clientUuid === null, away: false };
    router.push({ pathname: '/field-survey', params: { surveyId: target, forReport: '1', reportId: report.data.id } });
  };

  const finishMeasureTripRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    finishMeasureTripRef.current = () => {
      const trip = measureTripRef.current;
      measureTripRef.current = null;
      if (!trip || !user) return;
      const replacedUuid = consumeReplacedReportSurvey(trip.clientUuid);
      const activeClientUuid = replacedUuid ?? trip.clientUuid;
      let row: FieldSurveyRow | null = null;
      try {
        row = findOwnedFieldSurvey(database, activeClientUuid, user.uuid);
      } catch {
        row = null;
      }
      if (!row) {
        if (!replacedUuid && trip.created && attachedSurveyUuid === trip.clientUuid) {
          setPendingUnlinkUuid(trip.clientUuid);
        }
        return;
      }
      if (replacedUuid) {
        void report.save({ fieldSurveyClientUuid: replacedUuid });
      }
      // The figures themselves are applied from the saved boundary (see applySurveyMeasurements), so a
      // resized, cleared or unfinished map always replaces the old numbers; this only says what happened.
      const derived = deriveReportMeasurementsFromSurvey(row);
      if (!derived) {
        // Say why nothing filled in, instead of leaving a silent "not measured".
        if (hasOpenAffectedArea(row)) showToast(FIELD_SURVEY_COPY.affectedAreaOpenOnReport, 'error');
        return;
      }
      showToast(
        FIELD_SURVEY_COPY.linkFilled(
          formatDecimalInput(derived.plotAreaHectares ?? 0),
          derived.affectedAreaHectares === null ? null : formatDecimalInput(derived.affectedAreaHectares),
          derived.affectedPortionPercent === null
            ? null
            : formatPercentAffected(derived.affectedPortionPercent, {
                positiveArea: (derived.affectedAreaHectares ?? 0) > 0,
              }),
        ),
        'success',
      );
    };
  });

  // Stable focus effect: its cleanup runs only on blur, so it can tell the
  // trip to the map apart from re-renders while this screen stays in front.
  useFocusEffect(
    useCallback(() => {
      if (measureTripRef.current?.away) finishMeasureTripRef.current();
      return () => {
        if (measureTripRef.current) measureTripRef.current.away = true;
      };
    }, []),
  );

  const handleCancel = () => {
    if (isFinalized) {
      handleFinalizedBack();
      return;
    }
    setShowCancelConfirm(true);
  };

  const handleKeepDraft = async () => {
    setShowCancelConfirm(false);
    if (isFinalized) {
      returnToTab('/home');
      return;
    }
    if (!report.data) {
      showToast('Draft not saved — open the report again and retry', 'error');
      return;
    }
    const values = collectValues();
    if (!values) {
      // Invalid numeric input keeps the inspector on the form with the
      // offending step identified; nothing is announced as saved.
      showToast('Draft not saved — fix the highlighted field first', 'error');
      goToStep(PLACE_STEP);
      return;
    }
    const saved = await report.save(values);
    if (!saved) {
      showToast(
        report.getLastOperationError() ?? 'Draft not saved — please try again',
        'error',
      );
      return;
    }
    clearFormCheckpoint();
    showToast('Draft saved', 'success');
    returnToTab('/home');
  };

  const handleDiscardDraft = async () => {
    const deleteScanToo = alsoDeleteScan;
    setShowCancelConfirm(false);
    setAlsoDeleteScan(false);
    if (isFinalized) {
      returnToTab('/home');
      return;
    }
    if (report.data) {
      const discarded = await report.discardDraft({ alsoDeleteScan: deleteScanToo });
      if (!discarded) {
        showToast('Could not discard the draft — please try again', 'error');
        return;
      }
    }
    clearFormCheckpoint();
    showToast('Draft discarded', 'info');
    returnToTab('/home');
  };

  const handleFinalize = () => {
    const values = collectValues();
    if (values) {
      setPendingFinalizeValues({
        ...values,
        affectedAreaHectares: values.affectedAreaHectares ?? null,
        affectedAreaMeasurement: values.affectedAreaMeasurement ?? 'not_measured',
        affectedPortionPercent: values.affectedPortionPercent ?? null,
        affectedPortionMeasurement:
          values.affectedPortionMeasurement ?? 'not_measured',
      });
      report.openFinalizeConfirm();
    } else {
      // Numerical error on Step 2; navigate back to Step 2 so inspector sees it
      goToStep(PLACE_STEP);
    }
  };

  const confirmFinalize = async () => {
    if (!pendingFinalizeValues) {
      report.dismissFinalizeConfirm();
      return;
    }
    if (report.phase !== 'confirming') {
      return;
    }
    // A failed or busy finalize keeps the gate open with a message (the flow
    // stays `confirming` with a notice); only a confirmed success closes it.
    const outcome = await finalizeAndSync(pendingFinalizeValues);
    if (outcome === 'finalized') {
      setShowCancelConfirm(false);
      setPendingFinalizeValues(null);
    }
  };

  const finalizeAndSync = (
    values: FinalizeFieldReportFormValues,
  ): Promise<'finalized' | 'busy' | 'failed'> => withCleanup(() => withFailureHandler(async () => {
      const outcome = await report.finalizeWithOutcome(values);
      if (outcome.status === 'finalized') {
        clearFormCheckpoint();
        showToast('Report finalized — saved on this device', 'success');
        report.endSending();
        if (sync.isOnline === true) {
          void Promise.resolve().then(() => sync.syncNow('after-save')).catch(() => {
            showToast('Report saved on this device — check its sending status', 'info');
          });
        }
        await report.refresh().catch(() => {
          showToast('Report saved on this device — reopen it to view its status', 'info');
        });
        return 'finalized';
      }
      if (outcome.status === 'busy') {
        showToast(FINALIZE_DIALOG_COPY.refusedBusy, 'info');
        return 'busy';
      }
      showToast(
        report.errorMessage || 'Could not finalize report — check required fields',
        'error',
      );
      return 'failed';
    }, () => {
      showToast('Could not finalize report — please try again', 'error');
      return 'failed';
    }), () => {
    // Never leave the flow parked on `sending` if the hand-off threw.
    report.endSending();
  });

  const retrySync = async () => {
    if (!report.data || retrying) {
      return;
    }
    const targetReportId = report.data.id;
    const previousStatus = report.data.syncStatus;
    const previousErrorCode = report.data.lastSyncErrorCode;
    setRetrying(true);
    setRetryError(null);
    setRetryOutcome(null);
    setRetryDetail(null);
    await withCleanup(() => withFailureHandler(async () => {
      const result = await sync.retryReport(targetReportId);
      const refreshed = await report.refresh();
      // The confirmation belongs to this report: another report syncing in the
      // same batch, a null result, or an auth/validation failure is never
      // reported as "Sent to office".
      const targetResult =
        result?.results.find((entry) => entry.reportId === targetReportId) ??
        null;
      const outcome = getReportSyncAttemptOutcome({
        isOnline: sync.isOnline,
        lastSyncErrorCode:
          refreshed?.lastSyncErrorCode ?? previousErrorCode,
        reportSyncStatus: refreshed?.syncStatus ?? previousStatus,
        targetResult,
      });
      setRetryOutcome(outcome);
      // Bounded field detail from the office, shown for this attempt only.
      setRetryDetail(
        targetResult?.status === 'failed' ? targetResult.error.detail : null,
      );
      showToast(
        outcome.message,
        outcome.kind === 'sent'
          ? 'success'
          : outcome.kind === 'still-waiting'
            ? 'info'
            : 'error',
      );
    }, (error: unknown) => {
      setRetryError(
        getStorageErrorMessage(
          toStorageError(
            error,
            'UPDATE_FAILED',
            'Retrying sending the Field Report failed.',
          ),
        ),
      );
      showToast('Could not send — will try again', 'error');
    }), () => setRetrying(false));
  };

  const shareSupportReference = async (fieldReport: FieldReport) => {
    try {
      await Share.share({
        message: supportShareMessage({
          code: fieldReport.lastSyncErrorCode,
          reportId: fieldReport.id,
        }),
      });
    } catch {
      showToast('Could not open the share sheet — copy the reference above', 'error');
    }
  };

  const handleLocationCapture = async () => {
    const res = await report.captureLocation();
    if (!res) {
      const error = report.getLastOperationError();
      if (error) {
        showToast(error, 'error');
      }
      return;
    }
    if (res.gpsCaptureOutcome === 'resolved') {
      showToast(locationAddedWithAccuracy(res.gpsAccuracy), 'success');
      return;
    }
    if (res.gpsCaptureOutcome === 'low_accuracy' && hasSavedGpsCoordinates(res)) {
      showToast(locationAddedWithAccuracy(res.gpsAccuracy), 'success');
      return;
    }
    if (hasSavedGpsCoordinates(res)) {
      showToast(locationKeptAfterRetry(res.gpsAccuracy), 'info');
      return;
    }
    if (res.locationSource === 'unavailable') {
      showToast(
        `${LOCATION_UNCONFIRMED} — ${LOCATION_UNAVAILABLE_REASON_LABELS[res.locationUnavailableReason ?? 'other']}. Your draft is still saved.`,
        'info',
      );
      return;
    }
    showToast(`${LOCATION_UNCONFIRMED}. Your draft is still saved.`, 'error');
  };

  const handleClearUnavailable = async () => {
    const res = await report.clearLocationUnavailable();
    if (!res) {
      showToast(
        report.getLastOperationError() ?? 'Could not reset location — please try again',
        'error',
      );
      return;
    }
    showToast('Location reset', 'info');
  };

  const handleMarkUnavailable = async (reason: LocationUnavailableReason) => {
    const res = await report.markLocationUnavailable(reason);
    if (!res) {
      showToast(
        report.getLastOperationError() ?? 'Could not update location — please try again',
        'error',
      );
      return;
    }
    showToast('Location marked unavailable', 'info');
  };

  const openDeviceLocationSettings = () => {
    void Linking.openSettings().catch(() => {
      setRetryError(
        'Device settings could not be opened. Please open Settings and enable location services.',
      );
    });
  };

  const syncAttention = getSyncAttention(report.data?.lastSyncErrorCode ?? null);

  const possibleMatchInput = useMemo<PossibleMatchLookupInput>(
    () => ({
      barangay: barangay || null,
      finalLatitude: report.data?.finalLatitude ?? null,
      finalLongitude: report.data?.finalLongitude ?? null,
      farmerOrFarmOwnerName: farmerName || null,
      locationSource: report.data?.locationSource ?? null,
      municipality: municipality || null,
      observedAt: report.data?.observedAt ?? new Date().toISOString(),
      predictedLabel: record.data?.predictedLabel ?? null,
      province: province || null,
      reportId: report.data?.id ?? '',
      scanRecordId: report.data?.scanRecordId ?? '',
    }),
    [
      barangay,
      farmerName,
      municipality,
      province,
      record.data?.predictedLabel,
      report.data?.finalLatitude,
      report.data?.finalLongitude,
      report.data?.id,
      report.data?.locationSource,
      report.data?.observedAt,
      report.data?.scanRecordId,
    ],
  );
  const possibleRecentMatch = usePossibleRecentMatch(possibleMatchInput);

  const missingRequirements = useMemo(() => {
    if (!report.data) {
      return new Set<FieldReportSubmissionRequirement>();
    }
    const managedImageUri = record.data?.managedImageUri ?? null;
    const submissionImageUri = record.data?.submissionImageUri ?? null;
    const expectedSubmissionImageUri = report.data.submitterIdentity
      ? getSubmissionImageUri(report.data.scanRecordId, report.data.submitterIdentity)
      : null;

    const missing = new Set(
      getMissingSubmissionRequirements(
        {
          ...report.data,
          farmerOrFarmOwnerName: ownerUnknown ? '' : farmerName.trim() || null,
          barangay: barangay.trim() || null,
          province: province.trim(),
          municipality: municipality.trim(),
          affectedAreaHectares: previewMeasurementValue(affectedAreaText),
          affectedAreaMeasurement: measurementForText(affectedAreaText),
          affectedPortionPercent: previewMeasurementValue(affectedPortionText),
          affectedPortionMeasurement: measurementForText(affectedPortionText),
        },
        {
          checklistConsistency: record.data?.checklistConsistency ?? null,
          classScores: record.data?.classScores ?? [],
          confidence: record.data?.confidence ?? null,
          managedImageUri,
          managedImageAvailable: Boolean(managedImageUri && managedImageExists(managedImageUri)),
          predictedLabel: record.data?.predictedLabel ?? null,
          sourceHeight: record.data?.sourceHeight ?? null,
          sourceWidth: record.data?.sourceWidth ?? null,
          submissionImageAvailable: Boolean(
            submissionImageUri && managedImageExists(submissionImageUri),
          ),
          expectedSubmissionImageUri,
          submissionImageMimeType: record.data?.submissionImageMimeType ?? null,
          submissionImageSizeBytes: record.data?.submissionImageSizeBytes ?? null,
          submissionImageUri,
        },
        {
          affectedAreaMeasurement: measurementForText(affectedAreaText),
          affectedPortionMeasurement: measurementForText(affectedPortionText),
        },
      ),
    );
    // The upload photo is only prepared when the report is finalized (the
    // repository does the same before preparing it), so a scan whose source
    // needs a derivative has no prepared photo yet. Only the original scan
    // photo is a requirement the user can act on; a failed preparation is
    // reported by finalization itself.
    if (!missing.has('original_scan_image')) {
      missing.delete('submission_image');
    }
    if (
      attachedSurveyUuid &&
      (!attachedSurvey || planAttachedBoundarySend(attachedSurvey, user?.districtCode ?? '').status === 'blocked')
    ) {
      missing.add('attached_boundary');
    }
    return missing;
  }, [
    affectedAreaText,
    affectedPortionText,
    attachedSurvey,
    attachedSurveyUuid,
    barangay,
    farmerName,
    ownerUnknown,
    municipality,
    province,
    record.data,
    report.data,
    user?.districtCode,
  ]);

  // GPS or map coordinates suggest an address from the place list saved on the
  // phone. It is only a suggestion: nothing changes until the inspector taps Use.
  const finalLatitude = report.data?.finalLatitude ?? null;
  const finalLongitude = report.data?.finalLongitude ?? null;
  const coordinateKey =
    finalLatitude !== null && finalLongitude !== null
      ? `${finalLatitude},${finalLongitude}`
      : null;
  const [placeSuggestion, setPlaceSuggestion] = useState<{
    key: string;
    suggestion: PlaceSuggestion | null;
  } | null>(null);
  const [dismissedPlaceKey, setDismissedPlaceKey] = useState<string | null>(null);
  const referenceListData = referenceData.data;
  useEffect(() => {
    if (coordinateKey === null || finalLatitude === null || finalLongitude === null || isFinalized) {
      return;
    }
    let cancelled = false;
    void suggestPlaceFromCoordinates(finalLatitude, finalLongitude, referenceListData).then(
      (suggestion) => {
        if (!cancelled) {
          setPlaceSuggestion({ key: coordinateKey, suggestion });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [coordinateKey, finalLatitude, finalLongitude, isFinalized, referenceListData]);
  const currentPlaceSuggestion =
    !isFinalized && placeSuggestion !== null && placeSuggestion.key === coordinateKey
      ? placeSuggestion.suggestion
      : null;
  const visiblePlaceSuggestion =
    currentPlaceSuggestion !== null &&
    coordinateKey !== dismissedPlaceKey &&
    (currentPlaceSuggestion.barangay !== barangay ||
      currentPlaceSuggestion.municipality !== municipality ||
      currentPlaceSuggestion.province !== province)
      ? currentPlaceSuggestion
      : null;

  // What-you-saw starts from the scan answer already given, once per report.
  const [prefilledObservationFor, setPrefilledObservationFor] = useState<string | null>(null);
  if (
    report.data &&
    report.data.authoringState === 'draft' &&
    loadedReportId === report.data.id &&
    record.data &&
    prefilledObservationFor !== report.data.id
  ) {
    setPrefilledObservationFor(report.data.id);
    const answer = scanAnswerText(record.data.symptoms);
    if (answer && mismatchDraft.reporterObservationText.trim() === '') {
      // A prefill is not an edit: an untouched draft must not start a checkpoint.
      const untouched =
        formDraftSignature === checkpointSignature(currentFormCheckpoint());
      setMismatchDraft({ ...mismatchDraft, reporterObservationText: answer });
      if (untouched) {
        setFormDraftSignature(
          checkpointSignature({
            ...currentFormCheckpoint(),
            reporterObservationText: answer,
          }),
        );
      }
    }
  }

  const reporterDisplayName =
    user && user.uuid === report.data?.submitterIdentity
      ? user.name
      : report.data?.submitterIdentity ?? null;

  const showRetrySync =
    report.data?.authoringState === 'finalized' &&
    (report.data.syncStatus === 'pending' ||
      (report.data.syncStatus === 'failed' && syncAttention?.action !== 'support'));

  return (
    <SafeAreaView
      testID="field-report.screen"
      accessibilityValue={{
        text: `state=${report.phase}`,
      }}
      style={[styles.safe, { backgroundColor: theme.background }]}
      edges={['top', 'bottom']}>
      <View style={styles.root}>
        <BrandedScreenHeader
          title={
            report.data?.authoringState === 'finalized'
              ? 'Finalized Field Report'
              : 'Field Report Draft'
          }
          showClose={!isFinalized}
          onClosePress={handleCancel}
          onBackPress={isFinalized ? handleFinalizedBack : handleBack}
          closeTestID="field-report.header-close"
        />
        <LocationAccuracy />
        {report.phase === 'loading' && !report.data ? (
          <View style={styles.centered}>
            <ActivityIndicator
              accessibilityLabel="Opening Field Report draft"
              color={theme.primary}
            />
          </View>
        ) : report.phase === 'load-failed' ? (
          <View style={styles.centered}>
            <Text style={[styles.error, { color: theme.danger }]}>
              {report.errorMessage}
            </Text>
            <AppButton onPress={() => void report.refresh()} leadingIcon="refresh-cw">
              Try Again
            </AppButton>
            <AppButton
              testID="field-report.error-return-home"
              onPress={() => returnToTab('/home')}
              variant="secondary"
              leadingIcon="home">
              Return Home
            </AppButton>
          </View>
        ) : report.data ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'android' ? 'height' : 'padding'}
            style={styles.keyboardAvoiding}>
            <ScrollView
              automaticallyAdjustKeyboardInsets
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.scrollContent}>
              <HelpHintGroup>
              <View style={styles.content}>
                {/* A finalized report is a normal state: plain ink, no box. Drafts show one status line. */}
                {report.data.authoringState === 'finalized' ? (
                  <Notice
                    testID="field-report.authoring-status"
                    stateValue={`authoring=${report.data.authoringState};sync=${report.data.syncStatus}`}
                    icon="check-circle">
                    <View style={styles.statusCopy}>
                      <Text style={[styles.statusTitle, { color: theme.text }]}>
                        {`Finalized · ${getSyncPresentation(report.data.syncStatus, report.data.lastSyncErrorCode).label}`}
                      </Text>
                      <Text style={[styles.statusMessage, { color: theme.textSecondary }]}>
                        {`This report is finalized and saved on this device. Status: ${getSyncPresentation(report.data.syncStatus, report.data.lastSyncErrorCode).label}.`}
                      </Text>
                    </View>
                  </Notice>
                ) : null}

                {report.data.authoringState === 'draft' ? (
                  <Text
                    testID="field-report.form-draft-status"
                    accessibilityValue={{ text: `draft=${formDraftStatus}` }}
                    accessibilityLiveRegion="polite"
                    style={[styles.helpText, { color: theme.textSecondary }]}>
                    {formatFormDraftStatus(formDraftStatus, formDraftSavedAt)}
                  </Text>
                ) : null}

                {report.data.authoringState === 'finalized' ? (
                  // Rule 5: Finalized reports are not a wizard
                  <>
                    <FinalizedReportSummary fieldReport={report.data} />
                    {report.data.syncStatus === 'synced' ? (
                      <DetailRequestCard
                        reportClientId={report.data.id}
                        reportRemoteId={report.data.remoteId}
                      />
                    ) : null}
                    {report.data.syncStatus === 'synced' ? (
                      <AuthorityReviewSection
                        fieldReport={report.data}
                        status={authorityStatus}
                      />
                    ) : null}
                    {report.data.syncStatus === 'failed' && syncAttention ? (
                      <NeedsAttentionCard
                        attention={syncAttention}
                        fieldReport={report.data}
                        onShare={() => void shareSupportReference(report.data!)}
                      />
                    ) : null}

                    <InheritedScanEvidence
                      record={record.data}
                      loading={record.loading}
                      errorMessage={record.errorMessage}
                      onRetry={() => void record.refresh()}
                      editable={false}
                      mismatchReported={mismatchDraft.mismatchReported}
                      reporterConcernChoice={mismatchDraft.reporterConcernChoice}
                      reporterObservationText={mismatchDraft.reporterObservationText}
                      reporterSuspectedCondition={mismatchDraft.reporterSuspectedCondition}
                      onMismatchReportedChange={handleMismatchReportedChange}
                      onReporterConcernChoiceChange={handleReporterConcernChoiceChange}
                      onReporterConcernTextChange={handleReporterConcernTextChange}
                      onReporterObservationTextChange={(value) =>
                        setMismatchDraft((current) => ({
                          ...current,
                          reporterObservationText: value,
                        }))
                      }
                    />
                  </>
                ) : (
                  // 3-step wizard: Place, What you saw, Send
                  <>
                    {/* Stepper Navigation Pills */}
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={styles.stepPillsContainer}
                      style={styles.stepPillsScroll}>
                      {STEP_TITLES.map((label, index) => {
                        const stepNum = index + 1;
                        const isActive = currentStep === stepNum;
                        const incomplete = isStepIncomplete(stepNum, missingRequirements);
                        return (
                          <Pressable
                            key={stepNum}
                            testID={`field-report.step-${stepNum}`}
                            accessibilityRole="tab"
                            accessibilityLabel={`Step ${stepNum}: ${STEP_TITLES[index]}${incomplete ? ' (incomplete)' : ''}`}
                            accessibilityState={{ selected: isActive }}
                            onPress={() => goToStep(stepNum)}
                            style={({ pressed }) => [
                              styles.stepPill,
                              {
                                backgroundColor: isActive ? theme.primary : theme.surfaceElevated,
                                borderColor: isActive ? theme.primary : theme.border,
                              },
                              pressed && styles.pressed,
                            ]}>
                            <Text
                              style={[
                                styles.stepPillText,
                                { color: isActive ? theme.background : theme.text },
                              ]}>
                              {`${stepNum}. ${label}`}
                            </Text>
                            {incomplete ? (
                              <View
                                style={[
                                  styles.incompleteDot,
                                  { backgroundColor: isActive ? theme.warningBg : theme.warning },
                                ]}
                              />
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </ScrollView>

                    {/* Step Title */}
                    <Text
                      testID="field-report.wizard-step-title"
                      style={[styles.wizardStepTitle, { color: theme.text }]}>
                      Step {currentStep} of {STEP_COUNT}: {STEP_TITLES[currentStep - 1]}
                    </Text>

                    {/* Active Step with Slide Transition */}
                    <Animated.View
                      key={`wizard-step-${currentStep}`}
                      entering={
                        stepDirection === 'forward'
                          ? SlideInRight.duration(200)
                          : SlideInLeft.duration(200)
                      }
                      style={styles.stepContainer}>
                      {currentStep === PLACE_STEP ? (
                        /* Step 1: Place — location, address, farmer, area */
                        <>
                        <LocationCapture
                          fieldReport={report.data}
                          capturing={report.capturingLocation}
                          isOnline={sync.isOnline}
                          locationPermissionDenied={report.locationPermissionDenied}
                          locationServicesDisabled={report.locationServicesDisabled}
                          markingUnavailable={report.markingLocationUnavailable}
                          saveInProgress={report.saving || report.finalizing}
                          onCancelCapture={report.cancelLocationCapture}
                          onCapture={() => void handleLocationCapture()}
                          onClearUnavailable={() => void handleClearUnavailable()}
                          onMarkUnavailable={(reason) =>
                            void handleMarkUnavailable(reason)
                          }
                          onOpenLocationSettings={openDeviceLocationSettings}
                          onOpenMap={() =>
                            router.push({
                              pathname: './manual-map',
                              params: {
                                reportId: report.data!.id,
                                scanRecordId: report.data!.scanRecordId,
                              },
                            })
                          }
                        />
                          {visiblePlaceSuggestion ? (
                            <View
                              testID="field-report.address-suggestion"
                              accessibilityLiveRegion="polite"
                              style={[
                                styles.formCard,
                                { backgroundColor: theme.surfaceElevated, borderColor: theme.primary },
                              ]}>
                              <Text style={[styles.statusMessage, { color: theme.text }]}>
                                {FIELD_REPORT_COPY.addressSuggestion(
                                  visiblePlaceSuggestion.barangay,
                                  visiblePlaceSuggestion.municipality,
                                )}
                              </Text>
                              <AppButton
                                testID="field-report.address-suggestion-use"
                                leadingIcon="check"
                                onPress={() => {
                                  setProvince(visiblePlaceSuggestion.province);
                                  setMunicipality(visiblePlaceSuggestion.municipality);
                                  changeBarangay(visiblePlaceSuggestion.barangay);
                                  setDismissedPlaceKey(coordinateKey);
                                }}>
                                {FIELD_REPORT_COPY.addressSuggestionUse}
                              </AppButton>
                              <AppButton
                                testID="field-report.address-suggestion-dismiss"
                                variant="text"
                                onPress={() => setDismissedPlaceKey(coordinateKey)}>
                                {FIELD_REPORT_COPY.addressSuggestionDismiss}
                              </AppButton>
                            </View>
                          ) : null}
                          <View
                            style={[
                              styles.formCard,
                              { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                            ]}>
                            <View style={styles.sectionHeading}>
                              <Feather name="map" size={20} color={theme.primary} />
                              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                                Address
                              </Text>
                            </View>
                          <RegionPicker
                            province={province}
                            municipality={municipality}
                            provinces={provinceOptions}
                            municipalities={municipalityOptions}
                            onProvinceChange={changeProvince}
                            onMunicipalityChange={setMunicipality}
                          />
                          <BarangayPicker
                            barangays={referenceData.data.barangays}
                            value={barangay}
                            onChange={changeBarangay}
                          />
                          {referenceData.errorMessage ? (
                            <Text
                              testID="field-report.reference-data-error"
                              style={[styles.helpText, { color: theme.warning }]}>
                              {FIELD_REPORT_COPY.referenceListFallback}
                            </Text>
                          ) : null}
                          </View>
                          <View
                            style={[
                              styles.formCard,
                              { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                            ]}>
                            <View style={styles.sectionHeading}>
                              <Feather name="edit-3" size={20} color={theme.primary} />
                              <Text style={[styles.sectionTitle, { color: theme.text }]}>
                                Farmer
                              </Text>
                            </View>
                          <TextField
                            testID="field-report.farmer-name-input"
                            label="Farmer or farm reference"
                            value={farmerName}
                            onChangeText={setFarmerName}
                            placeholder="Farmer, farm name, or local farm ID"
                            autoCapitalize="words"
                            editable={!ownerUnknown}
                          />
                          <AppButton
                            testID="field-report.owner-unknown"
                            variant={ownerUnknown ? 'primary' : 'secondary'}
                            selected={ownerUnknown}
                            leadingIcon={ownerUnknown ? 'check-square' : 'square'}
                            // The typed name is kept while "Owner not known" is on, so turning it off restores it.
                            onPress={() => setOwnerUnknown(!ownerUnknown)}>
                            Owner not known
                          </AppButton>
                          <FarmerLinkPicker
                            barangay={barangay}
                            chosen={farmerUser}
                            disabled={isFinalized || report.saving || report.finalizing}
                            isOnline={sync.isOnline}
                            onChoose={setFarmerUser}
                            onRemove={() => setFarmerUser(null)}
                            token={session?.token ?? null}
                          />
                          </View>
                          <ReportSurveyCard
                            attachedSurvey={attachedSurvey}
                            attachedUuid={attachedSurveyUuid}
                            disabled={isFinalized || report.saving || report.finalizing}
                            onAttach={handleAttachSurvey}
                            onOpenMeasure={(clientUuid) => void handleOpenMeasure(clientUuid)}
                            reportLocation={finalLatitude !== null && finalLongitude !== null ? { latitude: finalLatitude, longitude: finalLongitude } : null}
                            surveys={savedSurveys}
                            manualExpanded={manualAreaOpen}
                            onManualExpandedChange={setManualAreaChoice}
                            manualSummary={
                              affectedAreaText.trim() === '' && affectedPortionText.trim() === ''
                                ? undefined
                                : FIELD_SURVEY_COPY.manualSummary(
                                    affectedAreaText.trim() || null,
                                    affectedPortionText.trim() || null,
                                  )
                            }
                            manualEntry={attachedSurveyUuid ? undefined : (
                              <View style={styles.numericRow}>
                                <View style={styles.numericField}>
                                  <TextField
                                    testID="field-report.affected-area-input"
                                    label={FIELD_SURVEY_COPY.manualAreaLabel}
                                    helpHintText={FIELD_SURVEY_COPY.manualAreaExample}
                                    value={affectedAreaText}
                                    onChangeText={(value) => {
                                      setAffectedAreaText(value);
                                      setAffectedAreaChoice(measurementForText(value));
                                      setManualAreaChoice(true);
                                    }}
                                    placeholder="0.5"
                                    keyboardType="decimal-pad"
                                  />
                                  {fieldErrors.affectedArea ? (
                                    <Text style={[styles.fieldError, { color: theme.danger }]}>
                                      {fieldErrors.affectedArea}
                                    </Text>
                                  ) : null}
                                </View>
                                <View style={styles.numericField}>
                                  <TextField
                                    testID="field-report.affected-portion-input"
                                    label={FIELD_SURVEY_COPY.manualPortionLabel}
                                    helpHintText={FIELD_SURVEY_COPY.manualPortionExample}
                                    value={affectedPortionText}
                                    onChangeText={(value) => {
                                      setAffectedPortionText(value);
                                      setAffectedPortionChoice(measurementForText(value));
                                      setManualAreaChoice(true);
                                    }}
                                    placeholder="30"
                                    keyboardType="decimal-pad"
                                  />
                                  {fieldErrors.affectedPortion ? (
                                    <Text style={[styles.fieldError, { color: theme.danger }]}>
                                      {fieldErrors.affectedPortion}
                                    </Text>
                                  ) : null}
                                </View>
                              </View>
                            )}
                          />
                        </>
                      ) : currentStep === SAW_STEP ? (
                        /* Step 2: What you saw — scan facts, then your observation */
                        <>
                          <AutomaticSummaryCard
                            fieldReport={report.data}
                            record={record.data}
                            reporterName={reporterDisplayName}
                          />
                        <View
                          style={[
                            styles.formCard,
                            { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
                          ]}>
                          <ReporterObservationSection
                            editable={true}
                            mismatchReported={mismatchDraft.mismatchReported}
                            onMismatchReportedChange={handleMismatchReportedChange}
                            onReporterConcernChoiceChange={handleReporterConcernChoiceChange}
                            onReporterConcernTextChange={handleReporterConcernTextChange}
                            onReporterObservationTextChange={(value) =>
                              setMismatchDraft((current) => ({
                                ...current,
                                reporterObservationText: value,
                              }))
                            }
                            reporterConcernChoice={mismatchDraft.reporterConcernChoice}
                            reporterObservationText={mismatchDraft.reporterObservationText}
                            reporterSuspectedCondition={mismatchDraft.reporterSuspectedCondition}
                          />
                        </View>
                        </>
                      ) : (
                        /* Step 3: Send — only what is still missing, extras folded */
                        <>
                          {report.submissionIssues.length > 0 ? (
                            <View
                              testID="field-report.submission-issues"
                              accessibilityLiveRegion="assertive"
                              style={[
                                styles.validationCard,
                                { backgroundColor: theme.dangerBg, borderColor: theme.danger },
                              ]}>
                              <Text style={[styles.validationTitle, { color: theme.danger }]}>
                                Complete these requirements before finalizing:
                              </Text>
                              {report.submissionIssues.map((issue) => (
                                <Text key={issue} style={[styles.statusMessage, { color: theme.text }]}>
                                  • {SUBMISSION_REQUIREMENT_LABELS[issue]}
                                </Text>
                              ))}
                              <Text style={[styles.helpText, { color: theme.textSecondary }]}>
                                Your latest entries were saved and this report remains a Draft.
                              </Text>
                            </View>
                          ) : null}

                          {possibleRecentMatch.match ? (
                            <PossibleRecentMatchWarning match={possibleRecentMatch.match} />
                          ) : null}

                          <ReadyToSubmitChecklist
                            missing={missingRequirements}
                            onJumpToStep={goToStep}
                          />

                          <DisclosureSection
                            testID="field-report.extras-disclosure"
                            title={FIELD_REPORT_COPY.sendExtrasTitle}
                            summary={FIELD_REPORT_COPY.sendExtrasSummary}>

                          <View style={[styles.detailsCard, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
                            <View style={styles.detailsHeader}>
                              <Text style={[styles.sectionTitle, { color: theme.primaryDark }]}>More field details</Text>
                              <Text style={[styles.helpText, { color: theme.textSecondary }]}>
                                {variety || cropAge || caneClass || notes
                                  ? 'Optional details saved on this step. Reopen the sheet to edit them.'
                                  : 'Sugarcane variety, crop age, cane class, and field notes (optional).'}
                              </Text>
                            </View>
                            <AppButton
                              testID="field-report.more-details"
                              variant="secondary"
                              accessibilityLabel="Show More field details"
                              onPress={() =>
                                router.push({
                                  params: {
                                    caneClass,
                                    cropAge,
                                    notes,
                                    scanRecordId: scanRecordId ?? undefined,
                                    variety,
                                  },
                                  pathname: '/field-report-details',
                                })
                              }>
                              {variety || cropAge || caneClass || notes ? 'Edit optional details' : 'Add optional details'}
                            </AppButton>
                          </View>
                          </DisclosureSection>
                        </>
                      )}
                    </Animated.View>

                    {/* Step navigation and Save Draft are docked below the scroll area. */}
                    <AppButton
                      testID="field-report.cancel"
                      onPress={handleCancel}
                      variant="text"
                      leadingIcon="x"
                      accessibilityLabel="Cancel field report and return home">
                      Cancel Report
                    </AppButton>
                  </>
                )}

                {report.errorMessage ? (
                  <Text
                    accessibilityLiveRegion="assertive"
                    style={[styles.error, { color: theme.danger }]}>
                    {report.errorMessage}
                  </Text>
                ) : null}
                {retryError ? (
                  <Text
                    testID="field-report.retry-error"
                    accessibilityLiveRegion="assertive"
                    style={[styles.error, { color: theme.danger }]}>
                    {retryError}
                  </Text>
                ) : null}
                {retryOutcome ? (
                  <Text
                    testID="field-report.retry-outcome"
                    accessibilityLiveRegion="polite"
                    style={[
                      styles.statusMessage,
                      {
                        color:
                          retryOutcome.kind === 'sent'
                            ? theme.success
                            : retryOutcome.kind === 'still-waiting'
                              ? theme.textSecondary
                              : theme.danger,
                      },
                    ]}>
                    {retryOutcome.message}
                  </Text>
                ) : null}
                {retryDetail ? (
                  <Text
                    testID="field-report.retry-detail"
                    style={[styles.helpText, { color: theme.textSecondary }]}>
                    {`Office detail: ${retryDetail}`}
                  </Text>
                ) : null}
              </View>
              </HelpHintGroup>
            </ScrollView>
            {report.data.authoringState === 'finalized' ? (
              <ActionDock
                primary={
                  showRetrySync ? (
                    <AppButton
                      testID="field-report.retry-sync"
                      onPress={() => void retrySync()}
                      busy={retrying}
                      disabled={
                        retrying || sync.isSyncing || sync.isOnline !== true
                      }
                      leadingIcon="refresh-cw"
                      accessibilityLabel={
                        retrying
                          ? 'Trying to send the Field Report again'
                          : syncAttention?.action === 'automatic-retry'
                            ? 'Try sending this Field Report again'
                            : 'Send Field Report'
                      }>
                      {retrying
                        ? 'Sending…'
                        : syncAttention?.action === 'automatic-retry'
                          ? 'Try Sending Again'
                          : 'Send Report'}
                    </AppButton>
                  ) : (
                    <AppButton
                      testID="field-report.return-home"
                      onPress={handleFinalizedBack}
                      leadingIcon="home">
                      Return Home
                    </AppButton>
                  )
                }
                secondary={
                  showRetrySync ? (
                    <AppButton
                      testID="field-report.return-home"
                      onPress={handleFinalizedBack}
                      variant="secondary"
                      style={dockSecondaryButtonStyle}
                      leadingIcon="home">
                      Return Home
                    </AppButton>
                  ) : null
                }
              />
            ) : (
              <ActionDock
                primary={
                  currentStep < STEP_COUNT ? (
                    <AppButton
                      testID="field-report.wizard-next"
                      onPress={() => goToStep(currentStep + 1)}
                      trailingIcon="arrow-right"
                      accessibilityLabel={`Go to step ${currentStep + 1}`}>
                      Next
                    </AppButton>
                  ) : (
                    <AppButton
                      testID="field-report.finalize"
                      busy={report.finalizing}
                      onPress={handleFinalize}
                      disabled={report.saving || report.capturingLocation || report.finalizing}
                      leadingIcon="check-circle"
                      accessibilityLabel={
                        report.finalizing ? 'Finalizing Field Report' : 'Finalize Field Report'
                      }>
                      {report.finalizing ? 'Finalizing Report…' : 'Finalize Report'}
                    </AppButton>
                  )
                }
                secondary={
                  <>
                    <AppButton
                      testID="field-report.save-draft"
                      onPress={() => void handleKeepDraft()}
                      disabled={report.saving || report.capturingLocation || report.finalizing}
                      variant="secondary"
                      leadingIcon="save"
                      style={dockSecondaryButtonStyle}
                      accessibilityLabel="Save this Field Report as a draft and return home">
                      Save draft
                    </AppButton>
                    {currentStep > 1 ? (
                      <AppButton
                        testID="field-report.wizard-prev"
                        onPress={() => goToStep(currentStep - 1)}
                        variant="secondary"
                        leadingIcon="arrow-left"
                        style={dockSecondaryButtonStyle}
                        accessibilityLabel={`Go back to step ${currentStep - 1}`}>
                        Previous
                      </AppButton>
                    ) : null}
                  </>
                }
              />
            )}
          </KeyboardAvoidingView>
        ) : null}
        <ConfirmDialog
          visible={showCancelConfirm && !isFinalized}
          title="Cancel field report?"
          message="Do you want to keep your field report as a draft or discard it before returning home? Your saved scan and photo stay in Records unless you choose to delete them too."
          cancelLabel="Keep draft"
          confirmLabel="Discard draft"
          destructive
          overlay
          onRequestClose={() => {
            setShowCancelConfirm(false);
            setAlsoDeleteScan(false);
          }}
          onCancel={() => {
            setAlsoDeleteScan(false);
            handleKeepDraft();
          }}
          onConfirm={handleDiscardDraft}
          testID="field-report.cancel-dialog">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: alsoDeleteScan }}
            accessibilityLabel="Also delete the saved scan and photo"
            onPress={() => setAlsoDeleteScan((current) => !current)}
            style={styles.discardScanOption}
            testID="field-report.cancel-dialog.delete-scan">
            <Feather
              name={alsoDeleteScan ? 'check-square' : 'square'}
              size={20}
              color={alsoDeleteScan ? theme.danger : theme.textSecondary}
            />
            <Text style={[styles.discardScanLabel, { color: theme.text }]}>
              Also delete the saved scan and photo
            </Text>
          </Pressable>
        </ConfirmDialog>
        <ConfirmDialog
          visible={
            report.phase === 'confirming' ||
            report.phase === 'finalizing' ||
            report.phase === 'sending'
          }
          title="Finalize this report?"
          message={
            report.confirmNotice?.kind === 'busy'
              ? `${finalizeConfirmMessage({ farmerName, record: record.data, report: report.data })} ${FINALIZE_DIALOG_COPY.refusedBusy}`
              : report.confirmNotice?.kind === 'failed'
                ? `${finalizeConfirmMessage({ farmerName, record: record.data, report: report.data })} Finalize failed: ${report.confirmNotice.message || 'Could not finalize report — check required fields'}`
                : finalizeConfirmMessage({ farmerName, record: record.data, report: report.data })
          }
          busy={report.phase === 'finalizing' || report.phase === 'sending'}
          busyLabel={FINALIZE_DIALOG_COPY.busyLabel}
          confirmLabel="Finalize report"
          confirmTestID="field-report.confirm-finalize"
          cancelLabel="Cancel"
          overlay
          testID="field-report.confirm-finalize-dialog"
          onConfirm={() => void confirmFinalize()}
          onCancel={report.dismissFinalizeConfirm}
        />
      </View>
    </SafeAreaView>
  );
}

function isStepIncomplete(
  stepNumber: number,
  missing: Set<FieldReportSubmissionRequirement>,
): boolean {
  if (stepNumber === SAW_STEP) {
    // What you saw is optional and never blocks finalization
    return false;
  }
  if (stepNumber === SEND_STEP) {
    return missing.size > 0;
  }
  for (const req of missing) {
    if (REQUIREMENT_OWNING_STEP[req] === stepNumber) {
      return true;
    }
  }
  return false;
}

function scanAnswerText(symptoms: string[]): string {
  return symptoms
    .map(
      (symptom) =>
        CHECKLIST_OBSERVATIONS.find((observation) => observation.id === symptom)?.label ??
        symptom,
    )
    .join(' · ');
}

function AutomaticSummaryCard({
  fieldReport,
  record,
  reporterName,
}: {
  fieldReport: FieldReport;
  record: ScanRecordDetails | null;
  reporterName: string | null;
}) {
  const theme = useTheme();

  return (
    <View
      testID="field-report.summary"
      style={[
        styles.formCard,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
      ]}>
      <View style={styles.sectionHeading}>
        <Feather name="check-circle" size={20} color={theme.success} />
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          Report summary
        </Text>
      </View>
      <Text style={[styles.helpText, { color: theme.textSecondary }]}>
        Everything below was saved from your completed scan and cannot be
        changed here.
      </Text>
      {record ? (
        <ExpoImage
          source={{ uri: record.managedImageUri }}
          accessibilityLabel="Original sugarcane scan image"
          cachePolicy="memory-disk"
          contentFit="cover"
          style={styles.summaryImage}
        />
      ) : null}
      {record ? (
        <>
          <View style={styles.summaryRows}>
            <Text style={[styles.automaticLabel, { color: theme.textSecondary }]}>
              Possible Condition
            </Text>
            <Text style={[styles.automaticValue, { color: theme.text }]}>
              {canonicalResultName(record.predictedLabel)}
            </Text>
          </View>
          {record.symptoms.length ? (
            <View style={styles.summaryRows}>
              <Text style={[styles.automaticLabel, { color: theme.textSecondary }]}>
                Symptoms observed
              </Text>
              <Text style={[styles.automaticValue, { color: theme.text }]}>
                {scanAnswerText(record.symptoms)}
              </Text>
            </View>
          ) : null}
        </>
      ) : (
        <Text style={[styles.error, { color: theme.danger }]}>
          The saved scan is unavailable.
        </Text>
      )}
      <View style={styles.summaryRows}>
        <Text style={[styles.automaticLabel, { color: theme.textSecondary }]}>
          Observed
        </Text>
        <Text testID="field-report.observed-at" style={[styles.automaticValue, { color: theme.text }]}>
          {formatTimestamp(fieldReport.observedAt)}
        </Text>
      </View>
      <View style={styles.summaryRows}>
        <Text style={[styles.automaticLabel, { color: theme.textSecondary }]}>
          Field Inspector
        </Text>
        <Text testID="field-report.submitter" style={[styles.automaticValue, { color: theme.text }]}>
          {reporterName ?? 'Authenticated Field Inspector'} · Field Inspector
        </Text>
      </View>
      <View style={styles.summaryRows}>
        <Text style={[styles.automaticLabel, { color: theme.textSecondary }]}>
          Area
        </Text>
        <Text style={[styles.automaticValue, { color: theme.text }]}>
          {fieldReport.municipality}, {fieldReport.province}
        </Text>
      </View>
    </View>
  );
}

function LocationCapture({
  capturing,
  fieldReport,
  isOnline,
  locationPermissionDenied,
  locationServicesDisabled,
  markingUnavailable,
  onCancelCapture,
  onCapture,
  onClearUnavailable,
  onMarkUnavailable,
  onOpenLocationSettings,
  onOpenMap,
  saveInProgress,
}: {
  capturing: boolean;
  fieldReport: FieldReport;
  isOnline: boolean | null;
  locationPermissionDenied: boolean;
  locationServicesDisabled: boolean;
  markingUnavailable: boolean;
  onCancelCapture: () => void;
  onCapture: () => void;
  onClearUnavailable: () => void;
  onMarkUnavailable: (reason: LocationUnavailableReason) => void;
  onOpenLocationSettings: () => void;
  onOpenMap: () => void;
  saveInProgress: boolean;
}) {
  const theme = useTheme();
  const presentation = getGpsPresentation(fieldReport);
  const locationConfirmed = isLocationConfirmed(fieldReport);
  const [pickedReason, setUnavailableReason] =
    useState<LocationUnavailableReason | null>(null);
  // The app often already knows why there is no location; start from that
  // reason and let the inspector change it.
  const unavailableReason =
    pickedReason ??
    knownUnavailableReason({
      fieldReport,
      isOnline,
      locationPermissionDenied,
      locationServicesDisabled,
    });
  const [showUnavailable, setShowUnavailable] = useState(
    fieldReport.locationSource === 'unavailable',
  );
  const [correcting, setCorrecting] = useState(false);
  const [pendingReplacement, setPendingReplacement] = useState<
    'gps' | 'map' | null
  >(null);
  const locationUnavailable = fieldReport.locationSource === 'unavailable';
  const editingLocation = !locationConfirmed || correcting;
  const currentLocationSummary = describeConfirmedLocation(fieldReport);
  const requestCapture = () => {
    if (locationConfirmed) {
      setPendingReplacement('gps');
      return;
    }
    onCapture();
  };
  const requestMap = () => {
    if (locationConfirmed) {
      setPendingReplacement('map');
      return;
    }
    onOpenMap();
  };

  return (
    <View
      style={[
        styles.formCard,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
      ]}>
      <View style={styles.sectionHeading}>
        <Feather name="map-pin" size={20} color={theme.primary} />
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Report location</Text>
      </View>
      <Text
        testID="field-report.gps-status"
        accessibilityLiveRegion="polite"
        style={[styles.statusMessage, { color: theme.textSecondary }]}>
        {presentation.message}
      </Text>
      {locationPermissionDenied ? (
        <View
          testID="field-report.location-permission-off"
          accessibilityLiveRegion="assertive"
          style={[
            styles.validationCard,
            { backgroundColor: theme.warningBg, borderColor: theme.warning },
          ]}>
          <Text style={[styles.validationTitle, { color: theme.warning }]}>
            Location permission is off
          </Text>
          <Text style={[styles.statusMessage, { color: theme.text }]}>
            Allow location for CaneGuard in device settings, then retry
            location. Your draft is still saved.
          </Text>
          <AppButton
            testID="field-report.open-location-permission-settings"
            accessibilityLabel="Open device settings to allow location"
            onPress={onOpenLocationSettings}
            leadingIcon="settings"
            variant="secondary">
            Open Settings
          </AppButton>
        </View>
      ) : null}
      {locationServicesDisabled ? (
        <View
          testID="field-report.location-services-off"
          accessibilityLiveRegion="assertive"
          style={[
            styles.validationCard,
            { backgroundColor: theme.warningBg, borderColor: theme.warning },
          ]}>
          <Text style={[styles.validationTitle, { color: theme.warning }]}>
            Location services are off
          </Text>
          <Text style={[styles.statusMessage, { color: theme.text }]}>
            Enable location services in device settings, then retry location.
            Your draft is still saved.
          </Text>
          <AppButton
            testID="field-report.open-location-settings"
            accessibilityLabel="Open device location settings"
            onPress={onOpenLocationSettings}
            leadingIcon="settings"
            variant="secondary">
            Open Location Settings
          </AppButton>
        </View>
      ) : null}
      {locationConfirmed && !correcting ? (
        <>
          <Text
            testID="field-report.confirmed-location"
            style={[styles.statusMessage, { color: theme.text }]}>
            {currentLocationSummary}
          </Text>
          <AppButton
            testID="field-report.correct-location"
            accessibilityLabel="Change the saved report location"
            onPress={() => setCorrecting(true)}
            disabled={saveInProgress || markingUnavailable}
            leadingIcon="edit-3"
            variant="text">
            Change location
          </AppButton>
          {needsCloserReading(fieldReport) && !capturing ? (
            <AppButton
              testID="field-report.closer-reading"
              accessibilityLabel={LOCATION_CLOSER_READING_ACTION}
              onPress={onCapture}
              disabled={saveInProgress || markingUnavailable}
              leadingIcon="crosshair"
              variant="secondary">
              {LOCATION_CLOSER_READING_ACTION}
            </AppButton>
          ) : null}
        </>
      ) : null}
      {capturing ? (
        <AppButton
          testID="field-report.stop-locating"
          accessibilityLabel="Stop locating and keep the current draft"
          onPress={onCancelCapture}
          leadingIcon="x-circle"
          variant="secondary">
          Stop locating
        </AppButton>
      ) : null}
      {editingLocation ? (
        <AppButton
          testID="field-report.capture-gps"
          onPress={requestCapture}
          busy={capturing}
          disabled={capturing || saveInProgress}
          leadingIcon="crosshair"
          accessibilityLabel={capturing ? 'Adding location' : presentation.actionLabel}>
          {capturing ? 'Adding location...' : presentation.actionLabel}
        </AppButton>
      ) : null}
      {editingLocation && canUseManualMap(fieldReport) ? (
        <>
          <AppButton
            testID="field-report.open-manual-map"
            accessibilityLabel="Choose location on map"
            onPress={requestMap}
            disabled={capturing || saveInProgress}
            leadingIcon="map"
            variant="secondary">
            Choose on map
          </AppButton>
          {isOnline !== true ? (
            <Text testID="field-report.manual-map-offline" style={[styles.helpText, { color: theme.textSecondary }]}>
              Offline, the map works only where its tiles were saved earlier. The draft is unchanged.
            </Text>
          ) : null}
        </>
      ) : null}
      {editingLocation ? (
        <Text style={[styles.helpText, { color: theme.textSecondary }]}>
          {correcting && locationConfirmed
            ? 'Choosing a new source replaces the saved location after you confirm. Cancel keeps it unchanged, and the earlier GPS attempt stays as evidence.'
            : 'Location is added to the report when it can be confirmed. You can retry location or choose on map at any time.'}
        </Text>
      ) : null}

      <View style={[styles.locationDivider, { borderTopColor: theme.divider }]} />

      {locationUnavailable ? (
        <View
          testID="field-report.location-unavailable"
          style={[
            styles.unavailableCard,
            { backgroundColor: theme.warningBg, borderColor: theme.warning },
          ]}>
          <View style={styles.unavailableHeading}>
            <Feather name="map-pin" size={18} color={theme.warning} />
            <Text style={[styles.validationTitle, { color: theme.warning }]}>
              Sending without an exact location
            </Text>
          </View>
          <Text style={[styles.statusMessage, { color: theme.text }]}>
            {fieldReport.locationUnavailableReason
              ? LOCATION_UNAVAILABLE_REASON_LABELS[
                  fieldReport.locationUnavailableReason
                ]
              : 'No reason recorded yet.'}{' '}
            Barangay {fieldReport.barangay ?? ''} still identifies this case.
          </Text>
          <AppButton
            testID="field-report.change-location"
            accessibilityLabel="Add a location instead"
            onPress={() => {
              setShowUnavailable(false);
              setUnavailableReason(null);
              onClearUnavailable();
            }}
            leadingIcon="crosshair"
            variant="secondary">
            Add Location Instead
          </AppButton>
        </View>
      ) : showUnavailable && editingLocation ? (
        <View testID="field-report.location-unavailable-picker" style={styles.unavailablePicker}>
          <Text style={[styles.helpText, { color: theme.textSecondary }]}>
            If no source works, record why. The report is sent with the barangay
            and an explicit unavailable-location reason instead of coordinates.
          </Text>
          <View style={styles.reasonList}>
            {(Object.keys(LOCATION_UNAVAILABLE_REASON_LABELS) as LocationUnavailableReason[]).map(
              (reason) => {
                const selected = unavailableReason === reason;
                return (
                  <Pressable
                    key={reason}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    accessibilityLabel={LOCATION_UNAVAILABLE_REASON_LABELS[reason]}
                    testID={`field-report.location-reason.${reason}`}
                    onPress={() => setUnavailableReason(reason)}
                    style={({ pressed }) => [
                      styles.reasonOption,
                      {
                        backgroundColor: selected
                          ? theme.warningBg
                          : theme.surfaceMuted,
                        borderColor: selected ? theme.warning : theme.border,
                      },
                      pressed && styles.pressed,
                    ]}>
                    <Feather
                      name={selected ? 'check-circle' : 'circle'}
                      size={16}
                      color={selected ? theme.warning : theme.textSecondary}
                    />
                    <Text style={[styles.statusMessage, { color: theme.text }]}>
                      {LOCATION_UNAVAILABLE_REASON_LABELS[reason]}
                    </Text>
                  </Pressable>
                );
              },
            )}
          </View>
          <AppButton
            testID="field-report.mark-location-unavailable"
            accessibilityLabel="Send without an exact location"
            onPress={() => {
              if (unavailableReason) {
                onMarkUnavailable(unavailableReason);
              }
            }}
            busy={markingUnavailable}
            disabled={!unavailableReason || markingUnavailable || saveInProgress}
            variant="secondary"
            leadingIcon="map-pin">
            {markingUnavailable
              ? 'Recording...'
              : 'Send Without Exact Location'}
          </AppButton>
        </View>
      ) : editingLocation ? (
        <AppButton
          testID="field-report.open-location-unavailable"
          accessibilityLabel="Continue without an exact location"
          onPress={() => {
            setShowUnavailable(true);
          }}
          disabled={saveInProgress}
          variant="text"
          leadingIcon="help-circle">
          Continue Without a Location
        </AppButton>
      ) : null}
      {correcting && locationConfirmed ? (
        <AppButton
          testID="field-report.cancel-location-change"
          accessibilityLabel="Cancel changing the saved location"
          onPress={() => {
            setCorrecting(false);
            setShowUnavailable(false);
            setUnavailableReason(null);
          }}
          variant="text"
          leadingIcon="arrow-left">
          Cancel location change
        </AppButton>
      ) : null}
      <ConfirmDialog
        visible={pendingReplacement !== null}
        title="Replace the saved location?"
        message={`The current location (${currentLocationSummary}) will be replaced. Cancel keeps it unchanged.`}
        cancelLabel="Keep current"
        confirmLabel={
          pendingReplacement === 'map' ? 'Choose on map' : 'Use new GPS reading'
        }
        confirmTestID="field-report.confirm-location-replacement"
        overlay
        onRequestClose={() => setPendingReplacement(null)}
        onConfirm={() => {
          const replacement = pendingReplacement;
          setPendingReplacement(null);
          setCorrecting(false);
          if (replacement === 'map') {
            onOpenMap();
          } else if (replacement === 'gps') {
            onCapture();
          }
        }}
        onCancel={() => {
          setPendingReplacement(null);
          setCorrecting(false);
        }}
        testID="field-report.location-replacement-dialog"
      />
    </View>
  );
}

function InheritedScanEvidence({
  editable,
  errorMessage,
  loading,
  mismatchReported,
  onMismatchReportedChange,
  onReporterConcernChoiceChange,
  onReporterConcernTextChange,
  onReporterObservationTextChange,
  onRetry,
  record,
  reporterConcernChoice,
  reporterObservationText,
  reporterSuspectedCondition,
}: {
  editable: boolean;
  errorMessage: string | null;
  loading: boolean;
  mismatchReported: boolean | null;
  onMismatchReportedChange: (value: boolean) => void;
  onReporterConcernChoiceChange: (value: ReporterConcernChoice) => void;
  onReporterConcernTextChange: (value: string) => void;
  onReporterObservationTextChange: (value: string) => void;
  onRetry: () => void;
  record: ScanRecordDetails | null;
  reporterConcernChoice: ReporterConcernChoice;
  reporterObservationText: string;
  reporterSuspectedCondition: string;
}) {
  const theme = useTheme();

  return (
    <View
      testID="field-report.inherited-evidence"
      style={[
        styles.formCard,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
      ]}>
      <View style={styles.sectionHeading}>
        <Feather name="shield" size={20} color={theme.primary} />
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Original scan</Text>
      </View>
      <Text style={[styles.helpText, { color: theme.textSecondary }]}>
        Saved from your completed scan. You cannot change it here.
      </Text>
      {loading ? (
        <ActivityIndicator accessibilityLabel="Loading saved scan" color={theme.primary} />
      ) : errorMessage || !record ? (
        <>
          <Text style={[styles.error, { color: theme.danger }]}>{errorMessage ?? 'The saved scan is unavailable.'}</Text>
          <AppButton onPress={onRetry} leadingIcon="refresh-cw">Try again</AppButton>
        </>
      ) : (
        <>
          <ExpoImage
            source={{ uri: record.managedImageUri }}
            accessibilityLabel="Original sugarcane scan image"
            cachePolicy="memory-disk"
            contentFit="cover"
            style={styles.evidenceImage}
          />
          <EvidenceRow label="Possible Condition" value={canonicalResultName(record.predictedLabel)} />
          <EvidenceRow
            label="Symptom checklist"
            value={record.symptoms.length ? record.symptoms.join(', ') : 'No symptoms selected'}
          />
          <ReporterObservationSection
            editable={editable}
            mismatchReported={mismatchReported}
            onMismatchReportedChange={onMismatchReportedChange}
            onReporterConcernChoiceChange={onReporterConcernChoiceChange}
            onReporterConcernTextChange={onReporterConcernTextChange}
            onReporterObservationTextChange={onReporterObservationTextChange}
            reporterConcernChoice={reporterConcernChoice}
            reporterObservationText={reporterObservationText}
            reporterSuspectedCondition={reporterSuspectedCondition}
          />
        </>
      )}
    </View>
  );
}

function getConcernOptionLabel(choice: ReporterConcernChoice): string {
  if (choice === 'none') {
    return 'No observed or suspected concern';
  }
  return choice === 'rssi'
    ? 'Report RSSI as a field concern'
    : 'Report another observed or suspected concern';
}

function getAgreementLabel(value: boolean | null): string {
  if (value === null) {
    return 'Not answered';
  }
  return value
    ? "The reporter's observation does not match the Possible Condition"
    : "The reporter's observation matches the Possible Condition";
}

function ReporterObservationSection({
  editable,
  mismatchReported,
  onMismatchReportedChange,
  onReporterConcernChoiceChange,
  onReporterConcernTextChange,
  onReporterObservationTextChange,
  reporterConcernChoice,
  reporterObservationText,
  reporterSuspectedCondition,
}: {
  editable: boolean;
  mismatchReported: boolean | null;
  onMismatchReportedChange: (value: boolean) => void;
  onReporterConcernChoiceChange: (value: ReporterConcernChoice) => void;
  onReporterConcernTextChange: (value: string) => void;
  onReporterObservationTextChange: (value: string) => void;
  reporterConcernChoice: ReporterConcernChoice;
  reporterObservationText: string;
  reporterSuspectedCondition: string;
}) {
  const theme = useTheme();

  if (!editable) {
    const concern = reporterSuspectedCondition.trim();
    const observation = reporterObservationText.trim();
    if (!concern && !observation && mismatchReported === null) {
      return null;
    }
    return (
      <View
        testID="field-report.observation-summary"
        style={[styles.mismatchSection, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
        <View style={styles.sectionHeading}>
          <Feather name="message-circle" size={20} color={theme.primary} />
          <Text style={[styles.sectionTitle, { color: theme.text }]}>Reporter observation</Text>
        </View>
        <EvidenceRow label="What do you see?" value={observation || 'Not recorded'} />
        <EvidenceRow label="Observed or suspected concern" value={concern || 'None reported'} />
        <EvidenceRow label="Observation match" value={getAgreementLabel(mismatchReported)} />
      </View>
    );
  }

  return (
    <View
      testID="field-report.observation-section"
      style={[styles.mismatchSection, { backgroundColor: theme.surfaceMuted, borderColor: theme.border }]}>
      <View style={styles.sectionHeading}>
        <Feather name="message-circle" size={20} color={theme.warning} />
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Your field observation</Text>
      </View>
      <Text style={[styles.helpText, { color: theme.textSecondary }]}>
        Your observation and concern are recorded separately from the Possible Condition, which is decision-support only.
      </Text>

      <TextField
        testID="field-report.reporter-observation-input"
        label="What do you observe?"
        value={reporterObservationText}
        onChangeText={onReporterObservationTextChange}
        placeholder="Describe what you see in the field (optional)"
        maxLength={1_000}
        multiline
        autoCapitalize="sentences"
      />

      <View testID="field-report.concern-group" style={styles.concernGroup}>
        <Text style={[styles.fieldGroupLabel, { color: theme.text }]}>Observed or suspected concern</Text>
        <Text style={[styles.helpText, { color: theme.textSecondary }]}>
          Report a concern on its own. Choosing one does not say the Possible Condition is wrong, and it is sent separately for office review.
        </Text>
        <View style={styles.mismatchOptions}>
          {REPORTER_CONCERN_OPTIONS.map((option) => {
            const selected = reporterConcernChoice === option.choice;
            const accent = option.choice === 'rssi' ? theme.info : theme.primary;
            return (
              <Pressable
                key={option.choice}
                testID={`field-report.concern-option-${option.choice}`}
                accessibilityRole="radio"
                accessibilityLabel={getConcernOptionLabel(option.choice)}
                accessibilityState={{ selected }}
                onPress={() => onReporterConcernChoiceChange(option.choice)}
                style={({ pressed }) => [
                  styles.mismatchOption,
                  { borderColor: selected ? accent : theme.border },
                  selected && { backgroundColor: theme.backgroundSelected },
                  pressed && styles.pressed,
                ]}>
                <Feather
                  name={selected ? 'check-circle' : 'circle'}
                  size={20}
                  color={selected ? accent : theme.textSecondary}
                />
                <View style={styles.rssiChoiceCopy}>
                  <Text style={[styles.mismatchOptionText, { color: theme.text }]}>{option.label}</Text>
                  {option.hint ? (
                    <Text style={[styles.helpText, { color: theme.textSecondary }]}>{option.hint}</Text>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        {reporterConcernChoice === 'other' ? (
          <TextField
            testID="field-report.reporter-condition-input"
            label="Other observed or suspected concern (free text)"
            value={reporterSuspectedCondition}
            onChangeText={onReporterConcernTextChange}
            placeholder="Describe the concern you observed"
            maxLength={120}
            autoCapitalize="sentences"
          />
        ) : null}
        {reporterConcernChoice === 'rssi' ? (
          <Text testID="field-report.rssi-not-model-copy" style={[styles.helpText, { color: theme.textSecondary }]}>
            RSSI can be reported as a field concern. It remains separate from the Possible Condition, which is the output of the scan model.
          </Text>
        ) : null}
        <Text style={[styles.helpText, { color: theme.textSecondary }]}>Optional. Reporting a concern never blocks finalization.</Text>
      </View>

      <View testID="field-report.agreement-group" style={styles.concernGroup}>
        <Text style={[styles.fieldGroupLabel, { color: theme.text }]}>Does the Possible Condition match what you observe?</Text>
        <View style={styles.mismatchOptions}>
          <Pressable
            accessibilityRole="radio"
            accessibilityLabel="The Possible Condition matches what I see"
            accessibilityState={{ selected: mismatchReported === false }}
            onPress={() => onMismatchReportedChange(false)}
            style={({ pressed }) => [
              styles.mismatchOption,
              { borderColor: mismatchReported === false ? theme.primary : theme.border },
              mismatchReported === false && { backgroundColor: theme.backgroundSelected },
              pressed && styles.pressed,
            ]}>
            <Feather
              name={mismatchReported === false ? 'check-circle' : 'circle'}
              size={20}
              color={mismatchReported === false ? theme.primary : theme.textSecondary}
            />
            <Text style={[styles.mismatchOptionText, { color: theme.text }]}>The Possible Condition matches what I see</Text>
          </Pressable>
          <Pressable
            testID="field-report.mismatch-toggle"
            accessibilityRole="radio"
            accessibilityLabel="The Possible Condition does not match what I see"
            accessibilityState={{ selected: mismatchReported === true }}
            onPress={() => onMismatchReportedChange(true)}
            style={({ pressed }) => [
              styles.mismatchOption,
              { borderColor: theme.warning },
              mismatchReported === true && { backgroundColor: theme.warningBg },
              pressed && styles.pressed,
            ]}>
            <Feather
              name={mismatchReported === true ? 'check-circle' : 'alert-circle'}
              size={20}
              color={theme.warning}
            />
            <Text style={[styles.mismatchOptionText, { color: theme.text }]}>The Possible Condition does not match what I see</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

function firstSearchParam(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function describeReportLocation(report: FieldReport | null): string {
  if (!report) {
    return 'No location saved yet';
  }
  if (report.locationSource === 'manual_map') {
    return 'Map location';
  }
  if (report.locationSource === 'unavailable') {
    return 'No location';
  }
  if (
    report.locationSource === 'gps' &&
    report.finalLatitude !== null &&
    report.finalLongitude !== null
  ) {
    return locationAddedWithAccuracy(report.gpsAccuracy);
  }
  return 'No location yet';
}

function finalizeConfirmMessage({
  farmerName,
  record,
  report,
}: {
  farmerName: string;
  record: ScanRecordDetails | null;
  report: FieldReport | null;
}): string {
  const farmer = farmerName.trim() || 'this Field Report';
  const condition = record
    ? canonicalResultName(record.predictedLabel)
    : 'unknown condition';
  return `Finalize the report for ${farmer}? Possible Condition: ${condition}. Location: ${describeReportLocation(report)}. A finalized report can no longer be edited.`;
}

function EvidenceRow({ label, value }: { label: string; value: string }) {
  return <Row label={label} value={value} />;
}

function getGpsPresentation(fieldReport: FieldReport): {
  actionLabel: string;
  message: string;
} {
  if (fieldReport.locationSource === 'unavailable') {
    return {
      actionLabel: 'Retry location',
      message: fieldReport.locationUnavailableReason
        ? `${LOCATION_UNCONFIRMED}: ${LOCATION_UNAVAILABLE_REASON_LABELS[fieldReport.locationUnavailableReason]}. You can retry location or choose on map.`
        : `${LOCATION_UNCONFIRMED}. You can retry location or choose on map.`,
    };
  }
  if (
    fieldReport.locationSource === 'manual_map' &&
    fieldReport.finalLatitude !== null &&
    fieldReport.finalLongitude !== null
  ) {
    return {
      actionLabel: 'Retry location',
      message: 'Location added from the map.',
    };
  }
  if (hasSavedGpsCoordinates(fieldReport)) {
    return {
      actionLabel: needsCloserReading(fieldReport)
        ? LOCATION_CLOSER_READING_ACTION
        : 'Retry location',
      message: locationAddedWithAccuracy(fieldReport.gpsAccuracy),
    };
  }
  if (fieldReport.gpsCaptureOutcome === 'low_accuracy') {
    return {
      actionLabel: 'Retry location',
      message: `${LOCATION_UNCONFIRMED}. You can retry location or choose on map.`,
    };
  }

  switch (fieldReport.gpsCaptureOutcome) {
    case 'resolved':
      return {
        actionLabel: 'Retry location',
        message: LOCATION_ADDED,
      };
    case 'permission_denied':
      return {
        actionLabel: 'Retry location',
        message: `${LOCATION_UNCONFIRMED}. Location permission was not given. The draft is still saved and you can try again.`,
      };
    case 'unavailable':
      return {
        actionLabel: 'Retry location',
        message: `${LOCATION_UNCONFIRMED}. The draft is unchanged.`,
      };
    case 'error':
      return {
        actionLabel: 'Retry location',
        message: `${LOCATION_UNCONFIRMED}. The draft is unchanged.`,
      };
    default:
      return {
        actionLabel: 'Add location',
        message: 'No location added yet.',
      };
  }
}

function knownUnavailableReason({
  fieldReport,
  isOnline,
  locationPermissionDenied,
  locationServicesDisabled,
}: {
  fieldReport: FieldReport;
  isOnline: boolean | null;
  locationPermissionDenied: boolean;
  locationServicesDisabled: boolean;
}): LocationUnavailableReason | null {
  if (fieldReport.locationUnavailableReason) {
    return fieldReport.locationUnavailableReason;
  }
  if (locationPermissionDenied || fieldReport.gpsCaptureOutcome === 'permission_denied') {
    return 'permission_denied';
  }
  if (locationServicesDisabled || fieldReport.gpsCaptureOutcome === 'unavailable') {
    return 'services_unavailable';
  }
  if (fieldReport.gpsCaptureOutcome === 'low_accuracy') {
    return 'low_accuracy';
  }
  if (isOnline === false && fieldReport.gpsCaptureOutcome !== null) {
    return 'offline_no_map';
  }
  return null;
}

function describeConfirmedLocation(fieldReport: FieldReport): string {
  if (fieldReport.locationSource === 'manual_map') {
    const selectedAt = fieldReport.manualLocationSelectedAt
      ? formatDateTime(fieldReport.manualLocationSelectedAt)
      : null;
    return selectedAt
      ? `Saved from the map on ${selectedAt}. GPS accuracy does not apply to a map pin.`
      : 'Saved from the map. GPS accuracy does not apply to a map pin.';
  }
  const attemptedAt = fieldReport.gpsAttemptedAt
    ? formatDateTime(fieldReport.gpsAttemptedAt)
    : null;
  const accuracy =
    fieldReport.gpsAccuracy !== null
      ? `±${fieldReport.gpsAccuracy.toFixed(1)} m`
      : 'accuracy not recorded';
  return attemptedAt
    ? `Saved from GPS on ${attemptedAt} (${accuracy}).`
    : `Saved from GPS (${accuracy}).`;
}

function isLocationConfirmed(fieldReport: FieldReport): boolean {
  if (fieldReport.locationSource === 'unavailable') {
    return false;
  }
  if (
    fieldReport.locationSource === 'manual_map' &&
    fieldReport.finalLatitude !== null &&
    fieldReport.finalLongitude !== null
  ) {
    return true;
  }
  if (hasSavedGpsCoordinates(fieldReport)) {
    return true;
  }
  return fieldReport.gpsCaptureOutcome === 'resolved';
}

function hasSavedGpsCoordinates(fieldReport: FieldReport): boolean {
  return (
    fieldReport.locationSource === 'gps' &&
    fieldReport.finalLatitude !== null &&
    fieldReport.finalLongitude !== null
  );
}

function needsCloserReading(fieldReport: FieldReport): boolean {
  return (
    hasSavedGpsCoordinates(fieldReport) &&
    fieldReport.gpsAccuracy !== null &&
    fieldReport.gpsAccuracy > PREFERRED_GPS_ACCURACY_METERS
  );
}

function canUseManualMap(fieldReport: FieldReport): boolean {
  // Any draft location can be corrected on the map; an explicit unavailable
  // choice first switches back through "Add Location Instead".
  return fieldReport.locationSource !== 'unavailable';
}

function formatMeasurementSummary(
  value: number | null,
  provenance: MeasurementProvenance,
  unit: string,
  options?: { positiveArea?: boolean },
): string {
  if (provenance === 'not_measured') {
    return 'Not measured';
  }
  if (value === null) {
    return 'Not provided';
  }
  return unit === '%' ? formatPercentAffected(value, options) : `${value} ${unit}`;
}

function formatLocationSummary(fieldReport: FieldReport): string {
  if (fieldReport.locationSource === 'unavailable') {
    return 'Not confirmed';
  }
  if (fieldReport.locationSource === 'manual_map') {
    return 'Added from map';
  }
  return fieldReport.locationSource === 'gps'
    ? locationAddedWithAccuracy(fieldReport.gpsAccuracy)
    : 'Not provided';
}

function measurementForText(value: string): MeasurementProvenance {
  return value.trim() === '' ? 'not_measured' : 'measured';
}

function previewMeasurementValue(value: string): number | null {
  return measurementForText(value) === 'not_measured' ? null : parseDecimalInput(value);
}

/**
 * M13/D03: a rejected or blocked report is not offered as a blind resend. The
 * card explains the safe reason, keeps the immutable evidence on this device,
 * and hands support a reference that carries no photo, token, GPS or farmer text.
 */
function NeedsAttentionCard({
  attention,
  fieldReport,
  onShare,
}: {
  attention: NonNullable<ReturnType<typeof getSyncAttention>>;
  fieldReport: FieldReport;
  onShare: () => void;
}) {
  const theme = useTheme();
  return (
    <View
      testID="field-report.needs-attention"
      accessibilityLiveRegion="polite"
      style={[
        styles.validationCard,
        { backgroundColor: theme.dangerBg, borderColor: theme.danger },
      ]}>
      <View style={styles.sectionHeading}>
        <Feather name="alert-triangle" size={20} color={theme.danger} />
        <Text style={[styles.validationTitle, { color: theme.danger }]}>
          {attention.title}
        </Text>
      </View>
      <Text style={[styles.statusMessage, { color: theme.text }]}>
        {attention.reason}
      </Text>
      <Text style={[styles.helpText, { color: theme.textSecondary }]}>
        {attention.action === 'support'
          ? 'This report and its saved image stay unchanged on this device. Sending it again is not offered until the office resolves the cause.'
          : attention.action === 'sign-in'
            ? 'This report and its saved image stay on this device. Signing in again sends this same report; nothing is duplicated.'
            : 'This report and its saved image stay on this device. CaneGuard retries automatically and keeps the same report identity.'}
      </Text>
      <Text
        testID="field-report.support-reference"
        selectable
        style={[styles.helpText, { color: theme.text }]}>
        {buildSupportReference({
          code: fieldReport.lastSyncErrorCode,
          reportId: fieldReport.id,
        })}
      </Text>
      <AppButton
        testID="field-report.share-support-reference"
        onPress={onShare}
        leadingIcon="share-2"
        variant="secondary"
        accessibilityLabel="Share the support reference (no photo or personal details)">
        Share Support Reference
      </AppButton>
    </View>
  );
}

function FinalizedReportSummary({ fieldReport }: { fieldReport: FieldReport }) {
  const theme = useTheme();
  const linkedFarmer = linkedFarmerOf(fieldReport);
  const linkState = farmerLinkStateOf(fieldReport);
  return (
    <View
      testID="field-report.submission-section"
      style={[styles.formCard, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <EvidenceRow label="Farmer or farm reference" value={fieldReport.farmerOrFarmOwnerName === '' ? 'Owner not known' : (fieldReport.farmerOrFarmOwnerName ?? 'Not provided')} />
      {linkedFarmer ? (
        <EvidenceRow
          label={FARMER_LINK_COPY.reviewLabel}
          value={linkedFarmer.barangay ? `${linkedFarmer.name}, ${linkedFarmer.barangay}` : linkedFarmer.name}
        />
      ) : null}
      {linkedFarmer && linkState === 'rejected' ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.helpText, { color: theme.warning }]}
          testID="field-report.farmer-link-rejected">
          {FARMER_LINK_COPY.rejectedNote}
        </Text>
      ) : null}
      {linkedFarmer && linkState === 'linked' ? (
        <Text style={[styles.helpText, { color: theme.textSecondary }]} testID="field-report.farmer-link-linked">
          {FARMER_LINK_COPY.linkedNote}
        </Text>
      ) : null}
      {linkedFarmer && linkState === 'unconfirmed' ? (
        <Text style={[styles.helpText, { color: theme.textSecondary }]} testID="field-report.farmer-link-unconfirmed">
          {FARMER_LINK_COPY.unconfirmedNote}
        </Text>
      ) : null}
      {linkedFarmer && linkState === 'not_recorded' ? (
        <Text style={[styles.helpText, { color: theme.textSecondary }]} testID="field-report.farmer-link-not-recorded">
          {FARMER_LINK_COPY.notRecordedNote}
        </Text>
      ) : null}
      <EvidenceRow label="Area" value={`${fieldReport.barangay ?? 'Not provided'}, ${fieldReport.municipality}, ${fieldReport.province}`} />
      <EvidenceRow
        label="Total plot"
        value={formatMeasurementSummary(
          fieldReport.plotAreaHectares ?? null,
          fieldReport.plotAreaMeasurement ?? 'not_measured',
          'ha',
        )}
      />
      <EvidenceRow
        label="Affected area"
        value={formatMeasurementSummary(
          fieldReport.affectedAreaHectares,
          fieldReport.affectedAreaMeasurement,
          'ha',
        )}
      />
      <EvidenceRow
        label="Estimated affected portion"
        value={formatMeasurementSummary(
          fieldReport.affectedPortionPercent,
          fieldReport.affectedPortionMeasurement,
          '%',
          { positiveArea: (fieldReport.affectedAreaHectares ?? 0) > 0 },
        )}
      />
      <EvidenceRow
        label="Location"
        value={formatLocationSummary(fieldReport)}
      />
      {fieldReport.locationSource === 'unavailable' && fieldReport.locationUnavailableReason ? (
        <EvidenceRow
          label="Location unavailable reason"
          value={LOCATION_UNAVAILABLE_REASON_LABELS[fieldReport.locationUnavailableReason]}
        />
      ) : null}
      <EvidenceRow label="Observation time" value={formatTimestamp(fieldReport.observedAt)} />
      <EvidenceRow label="Local submission time" value={fieldReport.submittedAt ? formatTimestamp(fieldReport.submittedAt) : 'Not submitted'} />
      <EvidenceRow
        label="Report status"
        value={getSyncPresentation(fieldReport.syncStatus, fieldReport.lastSyncErrorCode).label}
      />
      <EvidenceRow
        label="Office reference"
        value={fieldReport.authorityReview?.referenceCode ?? 'Not yet available'}
      />
      {fieldReport.lastSyncedAt ? (
        <EvidenceRow label="Sent to office" value={formatTimestamp(fieldReport.lastSyncedAt)} />
      ) : null}
    </View>
  );
}

function AuthorityReviewSection({
  fieldReport,
  status,
}: {
  fieldReport: FieldReport;
  status: ReturnType<typeof useAuthorityReviewStatus>;
}) {
  const theme = useTheme();
  const review = fieldReport.authorityReview;

  return (
    <View
      testID="field-report.authority-review-section"
      style={[
        styles.formCard,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
      ]}>
      <View style={styles.sectionHeading}>
        <Feather name="shield" size={20} color={theme.info} />
        <Text style={[styles.sectionTitle, { color: theme.text }]}>Office review</Text>
      </View>
      {review ? (
        <>
          <EvidenceRow label="Status" value={review.statusLabel} />
          {review.referenceCode ? (
            <EvidenceRow label="Reference" value={review.referenceCode} />
          ) : null}
          {review.feedback ? (
            <View style={styles.feedback}>
              <Text style={[styles.automaticLabel, { color: theme.textSecondary }]}>Latest feedback</Text>
              <Text selectable testID="field-report.authority-feedback" style={[styles.feedbackText, { color: theme.text }]}>
                {review.feedback.message}
              </Text>
              <Text style={[styles.helpText, { color: theme.textSecondary }]}>
                {review.feedback.authorLabel} · Updated {formatTimestamp(review.feedback.updatedAt)}
              </Text>
            </View>
          ) : null}
          <EvidenceRow label="Office update" value={formatTimestamp(review.statusUpdatedAt)} />
        </>
      ) : (
        <Text testID="field-report.authority-status-unavailable" style={[styles.statusMessage, { color: theme.textSecondary }]}>
          Office review status is unavailable for this sent report.
        </Text>
      )}
      {status.errorMessage ? (
        <Text
          testID="field-report.authority-refresh-error"
          accessibilityLiveRegion="assertive"
          style={[styles.error, { color: theme.danger }]}>
          {status.errorMessage}
        </Text>
      ) : null}
      <AppButton
        testID="field-report.refresh-authority-status"
        onPress={() => void status.refresh()}
        busy={status.refreshing}
        disabled={status.refreshing}
        leadingIcon="refresh-cw"
        variant="secondary"
        accessibilityLabel={status.refreshing ? 'Refreshing authority review status' : 'Refresh authority review status'}>
        {status.refreshing ? 'Refreshing status…' : 'Refresh status'}
      </AppButton>
    </View>
  );
}

const ALL_REQUIREMENT_GROUPS: { label: string; requirements: FieldReportSubmissionRequirement[] }[] = [
  {
    label: 'Report details',
    requirements: [
      'farmer_or_farm_owner_name',
      'barangay',
      'affected_area_hectares',
      'affected_portion_percent',
    ],
  },
  {
    label: 'Location',
    requirements: [
      'final_coordinates',
      'location_source',
      'location_unavailable_reason',
      'gps_accuracy',
    ],
  },
  {
    label: 'Plot boundary',
    requirements: ['attached_boundary'],
  },
  {
    label: 'Saved scan details',
    requirements: [
      'original_scan_image',
      'submission_image',
      'source_image_dimensions',
      'ai_supported_result',
      'confidence',
      'class_scores',
      'symptom_checklist',
      'submitter_identity',
      'submitter_role',
      'province',
      'municipality',
      'observation_time',
    ],
  },
];

const TOTAL_REQUIREMENTS_COUNT = ALL_REQUIREMENT_GROUPS.reduce(
  (count, group) => count + group.requirements.length,
  0,
);

/**
 * Send step: a truthful readiness checklist that lists only what is still
 * missing, each item jumping back to the step that owns it. The full
 * requirement list stays inside a disclosure.
 */
function ReadyToSubmitChecklist({
  missing,
  onJumpToStep,
}: {
  missing: Set<FieldReportSubmissionRequirement>;
  onJumpToStep: (step: number) => void;
}) {
  const theme = useTheme();
  const ready = missing.size === 0;

  // Find all missing requirements in defined order
  const missingList: FieldReportSubmissionRequirement[] = [];
  for (const group of ALL_REQUIREMENT_GROUPS) {
    for (const req of group.requirements) {
      if (missing.has(req)) {
        missingList.push(req);
      }
    }
  }

  return (
    <View
      testID="field-report.ready-to-submit"
      style={[
        styles.formCard,
        {
          backgroundColor: theme.surfaceElevated,
          borderColor: ready ? theme.success : theme.border,
        },
      ]}>
      <View style={styles.sectionHeading}>
        <Feather
          name={ready ? 'check-circle' : 'list'}
          size={20}
          color={ready ? theme.success : theme.primary}
        />
        <Text style={[styles.sectionTitle, { color: theme.text }]}>
          {ready ? FIELD_REPORT_COPY.sendReadyTitle : FIELD_REPORT_COPY.sendMissingTitle}
        </Text>
      </View>
      {ready ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.helpText, { color: theme.textSecondary }]}>
          {FIELD_REPORT_COPY.sendReadyBody}
        </Text>
      ) : (
        <View style={styles.readinessGroup}>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.helpText, { color: theme.textSecondary }]}>
            {FIELD_REPORT_COPY.sendMissingHint}
          </Text>
          {missingList.map((requirement) => {
            const targetStep = REQUIREMENT_OWNING_STEP[requirement];
            const fillsHere = targetStep === SEND_STEP;
            return (
              <Pressable
                key={requirement}
                testID={`field-report.ready.${requirement}`}
                onPress={() => onJumpToStep(targetStep)}
                accessibilityRole="button"
                accessibilityLabel={
                  fillsHere
                    ? SUBMISSION_REQUIREMENT_LABELS[requirement]
                    : `${SUBMISSION_REQUIREMENT_LABELS[requirement]}. Tap to go to ${STEP_TITLES[targetStep - 1]}`
                }
                style={({ pressed }) => [
                  styles.readinessRowPressable,
                  { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
                  pressed && styles.pressed,
                ]}>
                <Feather name="circle" size={16} color={theme.warning} />
                <Text style={[styles.statusMessage, { color: theme.text, flex: 1 }]}>
                  {SUBMISSION_REQUIREMENT_LABELS[requirement]}
                </Text>
                {fillsHere ? null : (
                  <View style={styles.stepBadge}>
                    <Text style={[styles.stepBadgeText, { color: theme.primary }]}>
                      {STEP_TITLES[targetStep - 1]}
                    </Text>
                    <Feather name="chevron-right" size={14} color={theme.primary} />
                  </View>
                )}
              </Pressable>
            );
          })}
        </View>
      )}

      {/* The full list stays available, folded away. */}
      <DisclosureSection
        testID="field-report.all-requirements-disclosure"
        title={`All requirements (${TOTAL_REQUIREMENTS_COUNT})`}>
        {ALL_REQUIREMENT_GROUPS.map((group) => (
          <View key={group.label} style={styles.readinessGroup}>
            <Text style={[styles.readinessGroupTitle, { color: theme.textSecondary }]}>
              {group.label}
            </Text>
            {group.requirements.map((req) => {
              const isMissing = missing.has(req);
              return (
                <View key={req} style={styles.readinessRow}>
                  <Feather
                    name={isMissing ? 'circle' : 'check-circle'}
                    size={16}
                    color={isMissing ? theme.warning : theme.success}
                  />
                  <Text
                    style={[
                      styles.statusMessage,
                      { color: isMissing ? theme.text : theme.textSecondary },
                    ]}>
                    {SUBMISSION_REQUIREMENT_LABELS[req]}
                  </Text>
                </View>
              );
            })}
          </View>
        ))}
      </DisclosureSection>
    </View>
  );
}

export const SUBMISSION_REQUIREMENT_LABELS: Record<
  FieldReportSubmissionRequirement,
  string
> = {
  original_scan_image: 'Original scan image',
  submission_image: 'Report photo',
  source_image_dimensions: 'Scan image details',
  ai_supported_result: 'Possible Condition',
  confidence: 'Complete scan result',
  class_scores: 'Full scan result',
  symptom_checklist: 'Symptom checklist',
  farmer_or_farm_owner_name: 'Farmer or farm reference',
  submitter_identity: 'Reporter name',
  submitter_role: 'Reporter role',
  province: 'Province',
  municipality: 'Municipality',
  barangay: 'Barangay',
  affected_area_hectares: 'Affected area (hectares)',
  affected_portion_percent: 'Estimated affected portion (%)',
  final_coordinates: 'Report location',
  location_source: 'Location added',
  location_unavailable_reason: 'Reason for missing location',
  gps_accuracy: 'Confirmed location',
  observation_time: 'Observation time',
  attached_boundary: 'Plot boundary ready to send',
};

function checkpointSignature(
  checkpoint: Omit<FieldReportFormCheckpoint, 'savedAt'>,
): string {
  return JSON.stringify([
    checkpoint.affectedAreaChoice,
    checkpoint.affectedAreaText,
    checkpoint.affectedPortionChoice,
    checkpoint.affectedPortionText,
    checkpoint.barangay,
    checkpoint.caneClass,
    checkpoint.cropAge,
    checkpoint.farmerName,
    checkpoint.farmerUser ? [checkpoint.farmerUser.uuid, checkpoint.farmerUser.name, checkpoint.farmerUser.barangay] : null,
    checkpoint.ownerUnknown ?? false,
    checkpoint.mismatchReported,
    checkpoint.municipality,
    checkpoint.notes,
    checkpoint.province,
    checkpoint.reporterObservationText,
    checkpoint.reporterSuspectedCondition,
    checkpoint.step,
    checkpoint.surveyRevision ?? null,
    checkpoint.variety,
  ]);
}

function formatFormDraftStatus(
  status: 'idle' | 'saving' | 'saved' | 'failed',
  savedAt: string | null,
): string {
  switch (status) {
    case 'saving':
      return 'Saving on this device…';
    case 'saved':
      return savedAt
        ? `Saved on this device · ${formatTime(savedAt)}. Drafts are not sent.`
        : FIELD_REPORT_COPY.draftSaved;
    case 'failed':
      return 'Not saved on this device. The last good draft is unchanged — keep this screen open or save again.';
    default:
      return FIELD_REPORT_COPY.draftSaved;
  }
}

function formatTimestamp(value: string): string {
  return formatDateTime(value, value);
}

const styles = StyleSheet.create({
  discardScanOption: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 44 },
  discardScanLabel: { ...Typography.body, flex: 1 },
  safe: { flex: 1 },
  root: { flex: 1 },
  keyboardAvoiding: { flex: 1 },
  centered: {
    flex: 1,
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.lg,
  },
  scrollContent: { alignItems: 'center' },
  content: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
    paddingVertical: Spacing.xl,
    gap: Spacing.lg,
  },
  statusCopy: { flex: 1, gap: Spacing.xs },
  statusTitle: { ...Typography.subheading, fontWeight: '800' },
  statusMessage: { ...Typography.bodySmall },
  stepPillsScroll: {
    width: '100%',
  },
  stepPillsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.xs,
    width: '100%',
    paddingVertical: 2,
  },
  stepPill: {
    minHeight: 36,
    minWidth: 36,
    borderRadius: Radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.sm,
  },
  stepPillText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  incompleteDot: {
    width: 6,
    height: 6,
    borderRadius: Radius.full,
  },
  wizardStepTitle: {
    ...Typography.subheading,
    fontWeight: '800',
  },
  stepContainer: {
    width: '100%',
    gap: Spacing.lg,
  },
  wizardNav: {
    gap: Spacing.md,
    width: '100%',
  },
  wizardNavRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    width: '100%',
  },
  wizardNavButton: {
    flex: 1,
  },
  formCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.lg,
  },
  automaticFields: { gap: Spacing.xs },
  automaticLabel: { ...Typography.caption, fontWeight: '700' },
  automaticValue: { ...Typography.body, fontWeight: '700' },
  summaryRows: { gap: Spacing.xs },
  summaryImage: {
    width: '100%',
    aspectRatio: 16 / 9,
    borderRadius: Radius.md,
  },
  numericRow: { flexDirection: 'row', gap: Spacing.md },
  numericField: { flex: 1, gap: Spacing.xs },
  locationDivider: { borderTopWidth: 1, marginVertical: Spacing.xs },
  unavailableCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.sm,
  },
  unavailableHeading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  unavailablePicker: { gap: Spacing.sm },
  reasonList: { gap: Spacing.xs },
  reasonOption: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  readinessGroup: { gap: Spacing.xs },
  readinessGroupTitle: { ...Typography.label, letterSpacing: 0.8 },
  readinessRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  readinessRowPressable: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  stepBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  stepBadgeText: {
    ...Typography.caption,
    fontWeight: '700',
  },
  fieldError: { ...Typography.caption, fontWeight: '700' },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  sectionTitle: { ...Typography.subheading, fontWeight: '800' },
  helpText: { ...Typography.caption },
  gpsEvidence: { ...Typography.bodySmall, fontWeight: '700' },
  evidenceImage: { width: '100%', aspectRatio: 16 / 9, borderRadius: Radius.md },
  evidenceRow: { gap: Spacing.xs },
  evidenceValue: { ...Typography.bodySmall, fontWeight: '600' },
  feedback: { gap: Spacing.xs },
  feedbackText: { ...Typography.body, fontWeight: '600' },
  mismatchSection: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    gap: Spacing.md,
  },
  mismatchOptions: { gap: Spacing.sm },
  mismatchOption: {
    minHeight: 52,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  mismatchOptionText: { ...Typography.bodySmall, fontWeight: '700', flex: 1 },
  concernGroup: { gap: Spacing.sm },
  fieldGroupLabel: { ...Typography.bodySmall, fontWeight: '800' },
  rssiChoiceCopy: { flex: 1, gap: Spacing.xs },
  pressed: { opacity: 0.74 },
  error: { ...Typography.bodySmall, fontWeight: '700' },
  saved: { ...Typography.bodySmall, fontWeight: '800', textAlign: 'center' },
  validationCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.sm,
  },
  detailsCard: {
    borderWidth: 1,
    borderRadius: Radius.lg,
    padding: Spacing.lg,
    gap: Spacing.md,
  },
  detailsHeader: {
    gap: Spacing.xs,
  },
  validationTitle: { ...Typography.bodySmall, fontWeight: '800' },
});
