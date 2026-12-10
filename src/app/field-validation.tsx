import { LocationAccuracy } from '@/features/reports/components/LocationAccuracy';
import { abandonPickerLaunch, beginPickerLaunch, endPickerLaunch } from '@/features/detection/imagePicker/pickerLaunchRecord';
import { Feather } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ActionDock } from '@/components/ui/ActionDock';
import { AppButton } from '@/components/ui/AppButton';
import { canonicalResultName } from '@/features/records/domain/canonicalResultName';
import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DisclosureSection } from '@/components/ui/DisclosureSection';
import { HelpHintGroup } from '@/components/ui/HelpHint';
import { Row } from '@/components/ui/Row';
import { TextField } from '@/components/ui/TextField';
import { CASE_CLOSE_NOTICE, DECISION_SUPPORT_DISCLAIMER, FIELD_VALIDATION_UNAVAILABLE, FOLLOW_UP_ROUND_COPY, NAMING, VISIT_CHIPS } from '@/constants/copy';
import { OfficeAdvisoryRelayCard } from '@/features/assignments/components/OfficeAdvisoryRelayCard';
import { PriorRoundsCard } from '@/features/assignments/components/PriorRoundsCard';
import {
  isFollowUpRound,
  requiresFollowUpOutcome,
  roundNumberOf,
} from '@/features/assignments/domain/followUpRound';
import { FollowUpOutcomeControl, OUTCOME_LABELS } from '@/features/assignments/components/FollowUpOutcomeControl';
import { OfficeAerialCheckCard } from '@/features/assignments/components/OfficeAerialCheckCard';
import { OfficeCaseCard } from '@/features/assignments/components/OfficeCaseCard';
import { OfficeFieldMapCard } from '@/features/assignments/components/OfficeFieldMapCard';
import { SentenceChips } from '@/features/assignments/components/SentenceChips';
import { toggleSentence } from '@/features/assignments/domain/visitSentenceChips';
import { PreviousVisitCard } from '@/features/assignments/components/PreviousVisitCard';
import { ComponentTokens, Layout, Radius, Spacing, Typography } from '@/constants/theme';
import type { FieldValidationAssignment } from '@/features/assignments/domain/assignmentTypes';
import type { FieldValidationFollowUpOutcome } from '@/database/schema';
import { toPhoneCompletionState, type FieldValidationCompletion } from '@/features/assignments/domain/fieldValidationCompletionTypes';
import { getSyncErrorMessage } from '@/features/sync/errors/syncErrors';
import type { PreviousVisitContext as PreviousVisitContextValue } from '@/features/assignments/domain/previousVisit';
import { FIELD_VALIDATION_TEXT_MAX_LENGTH } from '@/features/assignments/domain/fieldValidationCompletionValidation';
import { useFieldValidationAssignment } from '@/features/assignments/hooks/useFieldValidationAssignment';
import type { FieldValidationPhotoArtifact } from '@/features/assignments/services/fieldValidationPhotoStorage';
import { deleteFieldValidationPhoto } from '@/features/assignments/services/fieldValidationPhotoStorage';
import { useToast } from '@/components/ui/Toast';
import { withFailureHandler } from '@/lib/withCleanup';
import { useTheme } from '@/hooks/use-theme';
import { formatDateKey, formatDateTime, formatTime } from '@/lib/formatters';

interface ValidationPhotoSelection {
  /** The URI rendered on screen (managed draft photo when it is saved). */
  artifact: FieldValidationPhotoArtifact | null;
  /** The picker asset, kept only while the managed copy is pending. */
  asset: ImagePicker.ImagePickerAsset | null;
  uri: string;
}

/** Field Validation has no recovery; its launch is recorded so no other flow claims its result. */
async function trackPickerLaunch<T>(launch: () => Promise<T>): Promise<T | { canceled: true; assets: null }> {
  let token: string | null = null;
  try { token = await beginPickerLaunch({ flow: 'validation' }); } catch {
    // The earlier native result could not be cleared, so do not open a picker whose result could be mixed up.
    return { canceled: true, assets: null };
  }
  try { return await launch(); } catch (error) {
    await abandonPickerLaunch(token).catch(() => undefined);
    throw error;
  } finally { try { if (token) await endPickerLaunch(token); } catch { /* Best effort. */ } }
}

export default function FieldValidationScreen() {
  const theme = useTheme();
  const { showToast } = useToast();
  const params = useLocalSearchParams<{ assignmentId?: string | string[] }>();
  const assignmentId = Array.isArray(params.assignmentId) ? params.assignmentId[0] : params.assignmentId ?? null;
  const state = useFieldValidationAssignment(assignmentId);
  const [observation, setObservation] = useState('');
  const [finding, setFinding] = useState('');
  const [action, setAction] = useState('');
  const [followUpOutcome, setFollowUpOutcome] = useState<FieldValidationFollowUpOutcome | null>(null);
  const [photo, setPhoto] = useState<ValidationPhotoSelection | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [hydratedAssignmentId, setHydratedAssignmentId] = useState<string | null>(null);
  const photoAttempt = useRef(0);
  const assignmentIdForDraft = state.assignment?.id ?? null;
  const completionForDraft = state.completion;
  const saveDraftCheckpoint = state.saveDraftCheckpoint;
  const formDraft = state.formDraft;
  // Round 2 and later exist to record whether the advice worked, so the outcome is required there.
  const outcomeRequired = state.assignment
    ? requiresFollowUpOutcome({ ...state.assignment, previousVisit: state.previousVisit })
    : false;
  const comparedWithAt =
    state.previousVisit?.visitedAt ??
    state.assignment?.priorRounds?.at(-1)?.visitedAt ??
    null;

  // Restore the owner-scoped checkpoint once per assignment. A completed visit
  // is immutable and never hydrates a draft over its evidence. State is
  // adjusted during render (the supported "derive from props" pattern) so the
  // inputs are ready on the first frame that has a checkpoint.
  if (
    assignmentIdForDraft &&
    !completionForDraft &&
    hydratedAssignmentId !== assignmentIdForDraft
  ) {
    setHydratedAssignmentId(assignmentIdForDraft);
    if (formDraft) {
      setObservation(formDraft.observation);
      setFinding(formDraft.finding);
      setAction(formDraft.action);
      setFollowUpOutcome(formDraft.followUpOutcome);
      setPhoto(
        formDraft.photo
          ? { artifact: formDraft.photo, asset: null, uri: formDraft.photo.uri }
          : null,
      );
    }
  }

  // Leaving the screen inside the autosave delay must not lose the last typed text: flush it once.
  const pendingDraft = useRef<Parameters<typeof saveDraftCheckpoint>[0] | null>(null);
  const saveDraftRef = useRef(saveDraftCheckpoint);
  useEffect(() => {
    saveDraftRef.current = saveDraftCheckpoint;
  }, [saveDraftCheckpoint]);
  useEffect(
    () => () => {
      const pending = pendingDraft.current;
      pendingDraft.current = null;
      if (pending) void saveDraftRef.current(pending);
    },
    [],
  );

  // Autosave an unfinished visit as a local checkpoint. Drafts never upload;
  // completion stays an explicit action.
  useEffect(() => {
    if (!assignmentIdForDraft || completionForDraft) {
      pendingDraft.current = null;
      return;
    }
    if (!observation && !finding && !action && !followUpOutcome && !photo) {
      pendingDraft.current = null;
      return;
    }
    const pending = {
      action,
      finding,
      followUpOutcome,
      observation,
      photo: photo?.artifact ?? null,
    };
    pendingDraft.current = pending;
    const timer = setTimeout(() => {
      pendingDraft.current = null;
      void saveDraftCheckpoint(pending);
    }, 700);
    return () => clearTimeout(timer);
  }, [
    action,
    assignmentIdForDraft,
    completionForDraft,
    finding,
    followUpOutcome,
    observation,
    photo,
    saveDraftCheckpoint,
  ]);

  const pickAerialPhoto = () => withFailureHandler(async () => {
      const result = await trackPickerLaunch(() => ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        selectionLimit: 1,
        base64: false,
        exif: false,
        quality: 1,
      }));
      const asset = !result.canceled ? result.assets[0] : null;
      if (!asset) return;
      const queued = await state.attachAerialPhoto(asset);
      if (!queued.queued) {
        showToast(queued.errorMessage ?? 'Could not save the drone photo on this device.', 'error');
        return;
      }
      showToast(
        state.isOnline === true
          ? 'Drone photo queued and sending for aerial check'
          : 'Drone photo saved on this device · sends when online',
        'success',
      );
    }, () => {
      showToast('Could not open drone photos from gallery', 'error');
    });

  const capturePhoto = async () => {
    setFieldError(null);
    await withFailureHandler(async () => {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        const msg = 'Camera access was not granted. You can complete the visit without a fresh photo.';
        setFieldError(msg);
        showToast('Camera access denied', 'error');
        return;
      }
      const result = await trackPickerLaunch(() => ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
        selectionLimit: 1,
        base64: false,
        exif: false,
        quality: 1,
        cameraType: ImagePicker.CameraType.back,
      }));
      const asset = !result.canceled ? result.assets[0] : null;
      if (!asset) {
        return;
      }
      const attempt = ++photoAttempt.current;
      setPhoto({ artifact: null, asset, uri: asset.uri });
      // Copy into owner-scoped managed storage before promising recovery.
      const artifact = await state.persistDraftPhoto(asset);
      if (photoAttempt.current !== attempt) {
        if (artifact && state.ownerIdentity) {
          deleteFieldValidationPhoto(artifact.uri, state.ownerIdentity);
        }
        return;
      }
      if (!artifact) {
        const msg = 'The photo could not be saved on this device. It is attached for this visit only; recovery will not include it.';
        setFieldError(msg);
        showToast('Photo not saved on this device', 'error');
        return;
      }
      setPhoto({ artifact, asset, uri: artifact.uri });
      showToast('Photo attached and saved on this device', 'success');
    }, () => {
      const msg = 'The camera could not be opened. You can complete the visit without a fresh photo.';
      setFieldError(msg);
      showToast('Camera could not be opened', 'error');
    });
  };

  const removePhoto = () => {
    photoAttempt.current += 1;
    const removedArtifact = photo?.artifact ?? null;
    const checkpointPhoto = formDraft?.photo ?? null;
    setPhoto(null);
    if (
      removedArtifact &&
      state.ownerIdentity &&
      removedArtifact.uri !== checkpointPhoto?.uri
    ) {
      deleteFieldValidationPhoto(removedArtifact.uri, state.ownerIdentity);
    }
    if (checkpointPhoto) {
      void saveDraftCheckpoint({
        action,
        finding,
        followUpOutcome,
        observation,
        photo: null,
      });
    }
    showToast('Photo removed', 'info');
  };

  const reviewSubmit = () => {
    if (!observation.trim() || !finding.trim() || !action.trim()) {
      const msg = 'Field observation, field finding, and action taken are required.';
      setFieldError(msg);
      showToast(msg, 'error');
      return false;
    }
    if ([observation, finding, action].some((value) => value.trim().length > FIELD_VALIDATION_TEXT_MAX_LENGTH)) {
      const msg = 'Each entry must be no more than 2,000 characters.';
      setFieldError(msg);
      showToast(msg, 'error');
      return false;
    }
    if (!followUpOutcome && outcomeRequired) {
      const msg = FOLLOW_UP_ROUND_COPY.outcomeRequired;
      setFieldError(msg);
      showToast(msg, 'error');
      return false;
    }
    setFieldError(null);
    return true;
  };

  const confirmSubmit = async () => {
    if (!followUpOutcome && outcomeRequired) {
      return;
    }
    photoAttempt.current += 1;
    await withFailureHandler(async () => {
      const result = await state.complete({
        fieldObservation: observation,
        fieldFinding: finding,
        actionTaken: action,
        followUpOutcome,
        ...(photo?.artifact ? { savedFreshPhoto: photo.artifact } : {}),
        freshPhoto:
          photo && !photo.artifact ? photo.asset ?? undefined : null,
      });
      if (result) {
        showToast('Visit recorded', 'success');
      } else {
        showToast(state.errorMessage || 'Could not save visit — please try again', 'error');
      }
    }, () => {
      showToast('Could not save visit — please try again', 'error');
    });
  };

  if (!state.canComplete) {
    return (
      <SafeAreaView testID="field-validation.unavailable" accessibilityValue={{ text: 'state=unavailable' }} style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
        <View style={styles.root}>
          <BrandedScreenHeader title={NAMING.visit} />
          <View style={styles.centered}>
            <Text style={[styles.help, { color: theme.textSecondary }]}>{FIELD_VALIDATION_UNAVAILABLE}</Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView
      testID="field-validation.screen"
      accessibilityValue={{
        text: `state=${state.loading && !state.assignment ? 'loading' : state.completion ? (state.completion.syncStatus === 'synced' ? 'completed-sent' : 'completed-waiting') : 'editing'}`,
      }}
      style={[styles.safe, { backgroundColor: theme.background }]} edges={['top', 'bottom']}>
      <View style={styles.root}>
        <BrandedScreenHeader title={state.assignment && isFollowUpRound(state.assignment) ? FOLLOW_UP_ROUND_COPY.headerTitle(roundNumberOf(state.assignment)) : NAMING.visit} />
        <LocationAccuracy />
        {state.loading && !state.assignment ? (
          <View style={styles.centered}><ActivityIndicator accessibilityLabel="Opening visit" color={theme.primary} /></View>
        ) : state.errorMessage && !state.assignment ? (
          <View style={styles.centered}>
            <Text style={[styles.error, { color: theme.danger }]}>{state.errorMessage}</Text>
            <AppButton onPress={() => void state.refresh()} leadingIcon="refresh-cw">Try Again</AppButton>
          </View>
        ) : state.assignment ? (
          <KeyboardAvoidingView
            behavior={Platform.OS === 'android' ? 'height' : 'padding'}
            style={styles.root}>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollContent}>
            <View style={styles.content}>
              <VisitContext assignment={state.assignment} />
              <CaseUnderCheck assignment={state.assignment} />
              <OfficeAdvisoryRelayCard assignment={state.assignment} />
              <OfficeCaseCard
                accessToken={state.photoAccessToken}
                assignment={state.assignment}
                lastVisitPhotoUrl={state.previousVisitPhotoUrl}
              />
              <OfficeAerialCheckCard
                accessToken={state.photoAccessToken}
                assignment={state.assignment}
                canUpload={state.canComplete && !state.completion}
                isOnline={state.isOnline}
                onAttachPhoto={() => void pickAerialPhoto()}
                onRemoveQueued={() => void state.removeQueuedAerialPhoto()}
                onRetryUpload={() => void state.retryAerialPhoto()}
                queuedUpload={state.aerialUpload}
                uploading={state.aerialSaving}
              />
              {state.completion ? (
                <CompletionStatus
                  comparedWithAt={comparedWithAt}
                  completion={state.completion}
                  onResubmitWithOutcome={state.resubmitWithOutcome}
                  onRetry={() => void state.retry()}
                  saving={state.saving}
                />
              ) : (
                <>
                <OfficeFieldMapCard accessToken={state.photoAccessToken} assignmentId={state.assignment.id} />
                <Text
                  testID="field-validation.draft-status"
                  accessibilityValue={{ text: `draft=${state.draftStatus}` }}
                  accessibilityLiveRegion="polite"
                  style={[styles.help, { color: theme.textSecondary }]}>
                  {formatDraftStatus(state.draftStatus, state.draftSavedAt)}
                </Text>
                <EvidenceForm
                  observation={observation}
                  finding={finding}
                  action={action}
                  followUpOutcome={followUpOutcome}
                  showOutcome={outcomeRequired}
                  previousVisitAt={comparedWithAt}
                  photo={photo}
                  onObservationChange={setObservation}
                  onFindingChange={setFinding}
                  onActionChange={setAction}
                  onFollowUpOutcomeChange={setFollowUpOutcome}
                  onCapturePhoto={() => void capturePhoto()}
                  onRemovePhoto={removePhoto}
                />
                </>
              )}
              {/* History stays reachable but never leads the visit, so the
                  inspector records fresh evidence first. Previous visit and
                  submitted case evidence share one disclosure. */}
              <VisitHistory
                assignment={state.assignment}
                completion={state.completion}
                currentReporterConcern={state.currentReporterConcern}
                photoAccessToken={state.photoAccessToken}
                previousVisit={state.previousVisit}
                previousVisitPhotoUrl={state.previousVisitPhotoUrl}
              />
              {state.completion ? null : (
                <Text style={[styles.help, { color: theme.textSecondary }]}>{CASE_CLOSE_NOTICE}</Text>
              )}
              <View style={styles.footnotes}>
                <Text style={[styles.help, { color: theme.textSecondary }]}>{DECISION_SUPPORT_DISCLAIMER}</Text>
                <Text style={[styles.help, { color: theme.textSecondary }]}>Location is added automatically when available and never blocks saving. A fresh field photo is recommended but optional.</Text>
              </View>
            </View>
          </ScrollView>
          {state.completion ? null : (
            <CompletionActions
              saving={state.saving}
              fieldError={fieldError ?? state.errorMessage}
              followUpOutcome={followUpOutcome}
              outcomeApplicable={outcomeRequired}
              hasPhoto={photo !== null}
              targetVisitDate={state.assignment.targetVisitDate}
              onReview={reviewSubmit}
              onConfirm={() => void confirmSubmit()}
            />
          )}
          </KeyboardAvoidingView>
        ) : null}
      </View>
    </SafeAreaView>
  );
}

// testID is kept from the shipped assignment screen because the deterministic
// .agent-device flows use it as the field-validation screen-loaded marker.
function VisitContext({ assignment }: { assignment: FieldValidationAssignment }) {
  const theme = useTheme();
  return (
    <View testID="field-validation.assignment-summary" style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <View style={styles.heading}><Feather name="clipboard" size={20} color={theme.primary} /><Text style={[styles.title, { color: theme.text }]}>Visit context</Text></View>
      <Row label="Farm or farmer" value={assignment.case.farmerOrFarmOwnerName ?? ''} />
      <Row label="Location" value={[assignment.case.barangay, assignment.case.municipality, assignment.case.province].filter(Boolean).join(', ')} />
      <Row label="Case" value={assignment.referenceCode} />
      <Row
        label="Target visit"
        value={assignment.targetVisitDate ? formatDateKey(assignment.targetVisitDate) : 'No target date'}
      />
      {assignment.submitterIsAssignee ? <Text style={[styles.samePerson, { color: theme.warning }]}>You submitted this case and are its validator.</Text> : null}
    </View>
  );
}

/** The case being checked comes first, so the inspector knows what the visit is about. */
function CaseUnderCheck({ assignment }: { assignment: FieldValidationAssignment }) {
  const theme = useTheme();
  return (
    <View testID="field-validation.case-under-check" style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <View style={styles.heading}><Feather name="search" size={20} color={theme.primary} /><Text style={[styles.title, { color: theme.text }]}>{VISIT_CHIPS.caseTitle}</Text></View>
      {assignment.case.predictedLabel === null ? null : (
        <Row label="Possible Condition" value={canonicalResultName(assignment.case.predictedLabel)} />
      )}
      <Row label="Submitted by" value={assignment.submitter.name} />
    </View>
  );
}

function VisitHistory({
  assignment,
  completion,
  currentReporterConcern,
  photoAccessToken,
  previousVisit,
  previousVisitPhotoUrl,
}: {
  assignment: FieldValidationAssignment;
  completion?: FieldValidationCompletion | null;
  currentReporterConcern?: string | null;
  photoAccessToken?: string | null;
  previousVisit?: PreviousVisitContextValue | null;
  previousVisitPhotoUrl?: string | null;
}) {
  const theme = useTheme();
  return (
    <DisclosureSection
      testID="field-validation.submitted-evidence"
      title="Previous visit and original report"
      summary={previousVisit || assignment.priorRounds?.length ? 'Previous visits · original report' : 'No previous visit · original report'}>
      <Text style={[styles.help, { color: theme.textSecondary }]}>Recorded before this visit and submitted by the reporter. It is decision-support only, cannot be changed here, and is kept separate from your field findings.</Text>
      {completion ? <Row label="Visit time" value={formatTimestamp(completion.visitedAt)} /> : null}
      <PriorRoundsCard priorRounds={assignment.priorRounds} />
      <PreviousVisitCard
        currentReporterConcern={currentReporterConcern}
        photoAccessToken={photoAccessToken}
        previousVisit={previousVisit}
        previousVisitPhotoUrl={previousVisitPhotoUrl}
      />
    </DisclosureSection>
  );
}

function CompletionActions({
  fieldError,
  followUpOutcome,
  outcomeApplicable,
  hasPhoto,
  onConfirm,
  onReview,
  saving,
  targetVisitDate,
}: {
  fieldError: string | null;
  followUpOutcome: FieldValidationFollowUpOutcome | null;
  /** False on a first visit, where there is no earlier visit to compare with. */
  outcomeApplicable: boolean;
  hasPhoto: boolean;
  onConfirm: () => void;
  onReview: () => boolean;
  saving: boolean;
  targetVisitDate: string | null;
}) {
  const theme = useTheme();
  const [showConfirm, setShowConfirm] = useState(false);
  return (
    <>
      <ActionDock
        testID="field-validation.actions"
        note={
          fieldError ? (
            <Text testID="field-validation.error" accessibilityLiveRegion="assertive" style={[styles.error, { color: theme.danger }]}>{fieldError}</Text>
          ) : null
        }
        primary={
          <AppButton
            testID="field-validation.complete"
            busy={saving}
            onPress={() => {
              if (onReview()) {
                setShowConfirm(true);
              }
            }}
            disabled={saving}
            leadingIcon="check-circle">
            {saving ? 'Saving visit...' : 'Complete visit'}
          </AppButton>
        }
      />
      <ConfirmDialog
        visible={showConfirm}
        title="Complete this visit?"
        message={completeConfirmMessage({ followUpOutcome, outcomeApplicable, hasPhoto, targetVisitDate })}
        confirmLabel="Complete visit"
        confirmTestID="field-validation.confirm-complete"
        cancelLabel="Cancel"
        overlay
        testID="field-validation.confirm-complete-dialog"
        onConfirm={() => {
          setShowConfirm(false);
          onConfirm();
        }}
        onCancel={() => setShowConfirm(false)}
      />
    </>
  );
}

function completeConfirmMessage({
  followUpOutcome,
  outcomeApplicable,
  hasPhoto,
  targetVisitDate,
}: {
  followUpOutcome: FieldValidationFollowUpOutcome | null;
  outcomeApplicable: boolean;
  hasPhoto: boolean;
  targetVisitDate: string | null;
}): string {
  const visit = targetVisitDate ? formatDateKey(targetVisitDate) : 'No target date';
  // A first visit has no earlier visit to compare with, so no outcome line appears at all.
  const outcomeLine = outcomeApplicable
    ? ` Follow-up outcome: ${followUpOutcome ? OUTCOME_LABELS[followUpOutcome] : 'No outcome chosen'}.`
    : '';
  return `Complete the visit for ${visit}?${outcomeLine} Fresh photo: ${hasPhoto ? 'attached' : 'not attached'}. The completed visit can no longer be edited, and the case stays open.`;
}

function EvidenceForm({
  observation, finding, action, followUpOutcome, showOutcome, previousVisitAt, photo, onObservationChange, onFindingChange, onActionChange, onCapturePhoto, onRemovePhoto, onFollowUpOutcomeChange,
}: {
  observation: string; finding: string; action: string; followUpOutcome: FieldValidationFollowUpOutcome | null; showOutcome: boolean; previousVisitAt: string | null; photo: ValidationPhotoSelection | null;
  onObservationChange: (value: string) => void; onFindingChange: (value: string) => void; onActionChange: (value: string) => void; onCapturePhoto: () => void; onRemovePhoto: () => void; onFollowUpOutcomeChange: (value: FieldValidationFollowUpOutcome) => void;
}) {
  const theme = useTheme();
  const hasObservation = observation.trim().length > 0;
  const hasFinding = finding.trim().length > 0;
  return (
    <View testID="field-validation.form" style={[styles.card, { backgroundColor: theme.surfaceElevated, borderColor: theme.border }]}>
      <HelpHintGroup>
      {showOutcome ? (
        <FollowUpOutcomeControl previousVisitAt={previousVisitAt} value={followUpOutcome} onChange={onFollowUpOutcomeChange} />
      ) : null}
      <View style={styles.heading}><Feather name="edit-3" size={20} color={theme.primary} /><Text style={[styles.title, { color: theme.text }]}>What did you record on this visit?</Text></View>
      <TextField testID="field-validation.observation-input" label="Fresh field observation" hint="What you physically saw on this visit." helpHintText="For example: “Orange-brown pustules on the lower leaves of about a fifth of the block.”" helpHintTestID="field-validation.observation-help" value={observation} onChangeText={onObservationChange} placeholder="What did you see during this visit?" maxLength={FIELD_VALIDATION_TEXT_MAX_LENGTH} multiline />
      <SentenceChips testIDPrefix="field-validation.observation" sentences={VISIT_CHIPS.observation} currentText={observation} onToggle={(sentence) => onObservationChange(toggleSentence(observation, sentence, FIELD_VALIDATION_TEXT_MAX_LENGTH))} />
      <TextField testID="field-validation.finding-input" label="Field finding" hint="Your own assessment of what those observations mean here." helpHintText="For example: “Lesions consistent with Rust; no smut whip seen in the sampled rows.”" helpHintTestID="field-validation.finding-help" value={finding} onChangeText={onFindingChange} placeholder="Describe the field finding needed by the office." maxLength={FIELD_VALIDATION_TEXT_MAX_LENGTH} multiline />
      <SentenceChips testIDPrefix="field-validation.finding" sentences={VISIT_CHIPS.finding} currentText={finding} onToggle={(sentence) => onFindingChange(toggleSentence(finding, sentence, FIELD_VALIDATION_TEXT_MAX_LENGTH))} />
      <Pressable
        testID="field-validation.copy-observation"
        accessibilityRole="button"
        accessibilityLabel={hasFinding ? 'Replace the field finding with the fresh field observation' : 'Copy the fresh field observation into the field finding'}
        accessibilityHint={hasObservation ? undefined : 'Enter a fresh field observation first.'}
        accessibilityState={{ disabled: !hasObservation }}
        disabled={!hasObservation}
        onPress={() => onFindingChange(observation)}
        style={({ pressed }) => [styles.copyAction, pressed && hasObservation ? styles.pressed : null]}>
        <Feather name="copy" size={16} color={hasObservation ? theme.primary : theme.textSecondary} />
        <Text style={[styles.copyActionText, { color: hasObservation ? theme.primary : theme.textSecondary }]}>
          {hasFinding ? 'Replace finding with observation' : 'Copy observation into finding'}
        </Text>
      </Pressable>
      <TextField testID="field-validation.action-input" label="Action taken" hint="What you actually did or told the farmer." helpHintText="For example: “Advised removal of affected leaves and a follow-up visit in 7 days.”" helpHintTestID="field-validation.action-help" value={action} onChangeText={onActionChange} placeholder="What action or guidance was provided?" maxLength={FIELD_VALIDATION_TEXT_MAX_LENGTH} multiline />
      <SentenceChips testIDPrefix="field-validation.action" sentences={VISIT_CHIPS.action} currentText={action} onToggle={(sentence) => onActionChange(toggleSentence(action, sentence, FIELD_VALIDATION_TEXT_MAX_LENGTH))} />
      {photo ? (
        <View style={styles.photoContainer}>
          <ExpoImage source={{ uri: photo.uri }} accessibilityLabel="Fresh visit photo" cachePolicy="memory-disk" contentFit="cover" style={styles.photo} />
          <AppButton testID="field-validation.remove-photo" onPress={onRemovePhoto} leadingIcon="trash-2" variant="secondary">Remove photo</AppButton>
        </View>
      ) : null}
      <AppButton testID="field-validation.capture-photo" onPress={onCapturePhoto} leadingIcon="camera" variant="secondary">{photo ? 'Replace fresh photo' : 'Add fresh field photo (recommended)'}</AppButton>
      </HelpHintGroup>
    </View>
  );
}

function CompletionStatus({ comparedWithAt, completion, onResubmitWithOutcome, onRetry, saving }: {
  comparedWithAt: string | null;
  completion: FieldValidationCompletion;
  onResubmitWithOutcome: (outcome: FieldValidationFollowUpOutcome) => Promise<boolean>;
  onRetry: () => void;
  saving: boolean;
}) {
  const theme = useTheme();
  const { showToast } = useToast();
  const [pickedOutcome, setPickedOutcome] = useState<FieldValidationFollowUpOutcome | null>(null);
  const pending = completion.syncStatus !== 'synced';

  // Queued before the app asked for the outcome: the office refused only that, and the saved visit is kept.
  if (toPhoneCompletionState(completion) === 'needs-outcome') {
    const handleResubmit = async () => {
      if (!pickedOutcome) return;
      const resubmitted = await onResubmitWithOutcome(pickedOutcome);
      showToast(resubmitted ? FOLLOW_UP_ROUND_COPY.outcomeNeededSent : FOLLOW_UP_ROUND_COPY.outcomeNeededFailed, resubmitted ? 'info' : 'error');
    };
    return (
      <View testID="field-validation.outcome-needed" accessibilityValue={{ text: 'sync=needs-outcome' }} style={[styles.card, { backgroundColor: theme.warningBg, borderColor: theme.warning }]}>
        <Feather name="alert-circle" size={24} color={theme.warning} />
        <Text style={[styles.title, { color: theme.text }]}>{FOLLOW_UP_ROUND_COPY.outcomeNeededTitle}</Text>
        <Text style={[styles.help, { color: theme.textSecondary }]}>{FOLLOW_UP_ROUND_COPY.outcomeNeededBody}</Text>
        <Row label="Visit time" value={formatTimestamp(completion.visitedAt)} />
        <FollowUpOutcomeControl previousVisitAt={comparedWithAt} value={pickedOutcome} onChange={setPickedOutcome} />
        <AppButton testID="field-validation.resubmit-outcome" onPress={() => void handleResubmit()} disabled={!pickedOutcome || saving} leadingIcon="send">{FOLLOW_UP_ROUND_COPY.outcomeNeededSend}</AppButton>
      </View>
    );
  }

  // The office refused this visit for good (moved, closed, done, cancelled): say exactly why and
  // offer no "Try Again", which could never succeed. The saved visit stays on the phone.
  const refusal = toPhoneCompletionState(completion);
  const refused = refusal === 'moved' || refusal === 'case-closed' || refusal === 'done-by-someone' || refusal === 'visit-cancelled';
  const locationLabel = formatCompletionLocation(completion);

  const handleRetry = async () => {
    try {
      await onRetry();
      showToast('Trying to send again', 'info');
    } catch {
      showToast('Could not send — will try again', 'error');
    }
  };

  return (
    <View testID="field-validation.completion-status" accessibilityValue={{ text: `sync=${completion.syncStatus}` }} style={[styles.card, { backgroundColor: pending ? theme.warningBg : theme.successBg, borderColor: pending ? theme.warning : theme.success }]}>
      <Feather name={pending ? 'clock' : 'check-circle'} size={24} color={pending ? theme.warning : theme.success} />
      <Text style={[styles.title, { color: theme.text }]}>{refused ? 'The office could not take this visit' : pending ? 'Saved on this device' : 'Sent to office'}</Text>
      <Text style={[styles.help, { color: theme.textSecondary }]}>{refused ? `${getSyncErrorMessage(completion.lastSyncErrorCode) ?? 'The office refused this visit.'} Your saved visit and photos stay on this phone, and it will not be sent again.` : pending ? 'The completed visit is saved on this device and will retry automatically when connectivity returns. Visit time is recorded automatically.' : 'The office can now review your field findings. Visit time is recorded automatically.'}</Text>
      <Row label="Visit time" value={formatTimestamp(completion.visitedAt)} />
      <Row label="Location" value={locationLabel} />
      {pending && !refused ? <AppButton testID="field-validation.retry" onPress={() => void handleRetry()} disabled={completion.syncStatus === 'syncing'} leadingIcon="refresh-cw" variant="secondary">Try Again</AppButton> : null}
    </View>
  );
}


/** A fix over 5 m is still a real location: it is added, with its accuracy noted. */
function formatCompletionLocation(completion: FieldValidationCompletion): string {
  if (completion.gpsOutcome === 'resolved') return 'Location added';
  if (
    completion.gpsOutcome === 'low_accuracy' &&
    completion.gpsLatitude !== null &&
    completion.gpsLongitude !== null
  ) {
    return completion.gpsAccuracy !== null
      ? `Location added (accuracy about ${Math.round(completion.gpsAccuracy)} m)`
      : 'Location added (accuracy was lower than usual)';
  }
  return 'Location could not be confirmed';
}

function formatDraftStatus(
  status: 'idle' | 'saving' | 'saved' | 'failed',
  savedAt: string | null,
): string {
  switch (status) {
    case 'saving':
      return 'Saving draft on this device…';
    case 'saved':
      return savedAt
        ? `Draft saved on this device · ${formatTime(savedAt)}. You can leave this screen and resume later.`
        : 'Draft saved on this device. You can leave this screen and resume later.';
    case 'failed':
      return 'Draft not saved on this device. Your entries stay on this screen — keep it open or try completing the visit.';
    default:
      return 'Draft not saved on this device yet.';
  }
}

function formatTimestamp(value: string): string {
  return formatDateTime(value, value);
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  root: { flex: 1 },
  centered: { flex: 1, justifyContent: 'center', padding: Spacing.xl, gap: Spacing.lg },
  scrollContent: { alignItems: 'center' },
  content: { width: '100%', maxWidth: Layout.mobileMaxWidth, paddingHorizontal: ComponentTokens.screen.horizontalPadding, paddingVertical: Spacing.xl, gap: Spacing.lg },
  card: { borderWidth: 1, borderRadius: Radius.lg, padding: Spacing.lg, gap: Spacing.lg },
  heading: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  title: { ...Typography.subheading, fontWeight: '800' },
  help: { ...Typography.bodySmall },
  footnotes: { gap: Spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.md },
  rowLabel: { ...Typography.caption, flexShrink: 0 },
  rowValue: { ...Typography.bodySmall, fontWeight: '700', textAlign: 'right', flex: 1 },
  samePerson: { ...Typography.caption, fontWeight: '800' },
  photoContainer: { gap: Spacing.sm },
  photo: { width: '100%', height: 220, borderRadius: Radius.md },
  copyAction: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    alignSelf: 'flex-start',
  },
  copyActionText: { ...Typography.caption, fontWeight: '800' },
  pressed: { opacity: 0.72 },
  error: { ...Typography.bodySmall },
});
