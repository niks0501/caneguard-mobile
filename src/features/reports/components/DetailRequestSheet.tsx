import { Feather } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useContext, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { ClampedText } from '@/components/ui/ClampedText';
import { HelpHintGroup } from '@/components/ui/HelpHint';
import { SheetScreen } from '@/components/ui/SheetScreen';
import { TextField } from '@/components/ui/TextField';
import { DETAIL_REQUEST_COPY } from '@/constants/copy';
import { Spacing, Typography } from '@/constants/theme';
import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { AuthContext } from '@/features/auth/providers/AuthProvider';
import {
  saveDetailResponse,
  type DetailResponse,
} from '@/features/reports/data/fieldReportDetailResponseRepository';
import {
  buildDetailAnswers,
  type DetailAnswerDraft,
} from '@/features/reports/domain/detailAnswerValidation';
import { isRequestClosedResponse } from '@/features/reports/domain/detailRequestAttention';
import {
  DETAIL_ANSWER_MAX_LENGTH,
  type DetailAnswer,
  type DetailRequestField,
} from '@/features/reports/domain/detailRequestTypes';
import { useDetailRequests } from '@/features/reports/hooks/useDetailRequests';
import { deriveOutboxState } from '@/features/sync/domain/outboxState';
import { useSync } from '@/features/sync/hooks/useSync';
import { getDetailResponseStateLabel } from '@/features/sync/utils/syncStatusCopy';
import { useTheme } from '@/hooks/use-theme';
import { withCleanup } from '@/lib/withCleanup';

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? '';
}

/**
 * Answers an office request for skipped optional details. Only the requested
 * fields are asked, each with a "Planter doesn't know" choice. The answer is
 * saved on this phone first (and written to the local report); sending is the
 * outbox's job, so it works offline.
 */
export function DetailRequestSheet() {
  const theme = useTheme();
  const params = useLocalSearchParams<{ requestUuid?: string | string[] }>();
  const requestUuid = firstParam(params.requestUuid);
  const database = useCaneGuardDatabase();
  const ownerIdentity = useContext(AuthContext)?.session?.user.uuid ?? null;
  const { isOnline, syncNow } = useSync();
  const { ready, requests, responses } = useDetailRequests();
  const request = requests.find((candidate) => candidate.uuid === requestUuid) ?? null;
  const saved = responses.find((response) => response.requestUuid === requestUuid) ?? null;

  const [drafts, setDrafts] = useState<Partial<Record<DetailRequestField, DetailAnswerDraft>>>({});
  const [showProblems, setShowProblems] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [justSaved, setJustSaved] = useState<DetailResponse | null>(null);

  const close = () => router.back();

  if (!ready) {
    return (
      <SheetScreen title={DETAIL_REQUEST_COPY.sheetTitle(null)} onCancel={close} cancelLabel="Close">
        {null}
      </SheetScreen>
    );
  }
  if (!request) {
    return (
      <SheetScreen
        title={DETAIL_REQUEST_COPY.sheetTitle(null)}
        testID="detail-request.sheet"
        onCancel={close}
        cancelLabel="Close">
        <Text style={[styles.body, { color: theme.textSecondary }]}>{DETAIL_REQUEST_COPY.unavailable}</Text>
      </SheetScreen>
    );
  }

  const title = DETAIL_REQUEST_COPY.sheetTitle(request.referenceCode);
  const response = saved ?? justSaved;

  if (response) {
    return (
      <SheetScreen title={title} testID="detail-request.sheet" onCancel={close} cancelLabel="Done" cancelTestID="detail-request.done">
        <SentState response={response} isOnline={isOnline} fields={request.fields} />
      </SheetScreen>
    );
  }
  if (request.status !== 'open') {
    return (
      <SheetScreen title={title} testID="detail-request.sheet" onCancel={close} cancelLabel="Close">
        <Text testID="detail-request.closed" style={[styles.heading, { color: theme.text }]}>
          {DETAIL_REQUEST_COPY.noLongerNeeded}
        </Text>
      </SheetScreen>
    );
  }

  const { answers, problems } = buildDetailAnswers(request, drafts);
  const dirty = Object.values(drafts).some((draft) => draft && (draft.unknown || draft.value.length > 0));

  const update = (field: DetailRequestField, patch: Partial<DetailAnswerDraft>) =>
    setDrafts((current) => ({
      ...current,
      [field]: { unknown: false, value: '', ...current[field], ...patch },
    }));

  const submit = async () => {
    if (saving) return;
    if (Object.keys(problems).length > 0) {
      setShowProblems(true);
      return;
    }
    if (!ownerIdentity || !database || database === EMPTY_DATABASE) {
      setSaveError(DETAIL_REQUEST_COPY.saveFailed);
      return;
    }
    setSaving(true);
    setSaveError(null);
    await withCleanup(async () => {
      try {
        const row = await saveDetailResponse(database, {
          answers,
          id: randomUUID(),
          ownerIdentity,
          request,
        });
        setJustSaved(row);
        // Best effort: offline, the outbox simply keeps it until a connection returns.
        void syncNow('after-save').catch(() => undefined);
      } catch {
        setSaveError(DETAIL_REQUEST_COPY.saveFailed);
      }
    }, () => setSaving(false));
  };

  return (
    <SheetScreen
      title={title}
      testID="detail-request.sheet"
      isDirty={dirty}
      onCancel={close}
      onSubmit={() => void submit()}
      submitLabel={DETAIL_REQUEST_COPY.submit}
      submitLoading={saving}
      submitLoadingLabel={DETAIL_REQUEST_COPY.submitting}
      submitTestID="detail-request.submit"
      errorMessage={saveError}>
      <View style={styles.fields}>
        {request.message ? (
          <ClampedText
            testID="detail-request.message"
            text={`“${request.message}”`}
            style={[styles.body, { color: theme.textSecondary }]}
          />
        ) : null}
        <HelpHintGroup>
          {request.fields.map((field) => {
            const draft = drafts[field];
            const unknown = draft?.unknown ?? false;
            const problem = showProblems ? problems[field] : undefined;
            return (
              <View key={field} style={styles.field}>
                <TextField
                  testID={`detail-request.${field}-input`}
                  label={DETAIL_REQUEST_COPY.fieldLabels[field]}
                  hint={DETAIL_REQUEST_COPY.fieldDefinitions[field]}
                  helpHintText={DETAIL_REQUEST_COPY.fieldHints[field]}
                  value={unknown ? '' : (draft?.value ?? '')}
                  onChangeText={(value) => update(field, { unknown: false, value })}
                  editable={!unknown}
                  maxLength={DETAIL_ANSWER_MAX_LENGTH}
                  placeholder={DETAIL_REQUEST_COPY.fieldPlaceholders[field]}
                  autoCapitalize="words"
                />
                {problem ? (
                  <Text
                    testID={`detail-request.${field}-error`}
                    accessibilityLiveRegion="polite"
                    style={[styles.body, { color: theme.danger }]}>
                    {problem === 'too_long'
                      ? DETAIL_REQUEST_COPY.tooLongError
                      : DETAIL_REQUEST_COPY.missingError}
                  </Text>
                ) : null}
                <Pressable
                  testID={`detail-request.${field}-unknown`}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: unknown }}
                  onPress={() => update(field, { unknown: !unknown, value: '' })}
                  style={styles.toggle}>
                  <Feather
                    name={unknown ? 'check-square' : 'square'}
                    size={22}
                    color={unknown ? theme.primary : theme.textSecondary}
                  />
                  <Text style={[styles.toggleLabel, { color: theme.text }]}>
                    {DETAIL_REQUEST_COPY.unknownToggle}
                  </Text>
                </Pressable>
              </View>
            );
          })}
        </HelpHintGroup>
        <Text style={[styles.body, { color: theme.textSecondary }]}>{DETAIL_REQUEST_COPY.savedNote}</Text>
      </View>
    </SheetScreen>
  );
}

function SentState({
  fields,
  isOnline,
  response,
}: {
  fields: readonly DetailRequestField[];
  isOnline: boolean | null;
  response: DetailResponse;
}) {
  const theme = useTheme();
  const closed = isRequestClosedResponse(response);
  const state = deriveOutboxState({
    isOnline,
    lastAttemptAt: response.lastSyncAttemptAt,
    lastSyncErrorCode: response.lastSyncErrorCode,
    status: response.syncStatus === 'local_only' ? 'pending' : response.syncStatus,
  });
  return (
    <View style={styles.fields}>
      {closed ? (
        <>
          <Text testID="detail-request.closed" style={[styles.heading, { color: theme.text }]}>
            {DETAIL_REQUEST_COPY.noLongerNeeded}
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            {DETAIL_REQUEST_COPY.noLongerNeededNote}
          </Text>
        </>
      ) : (
        <>
          <Text testID="detail-request.state" style={[styles.heading, { color: theme.text }]}>
            {getDetailResponseStateLabel(state)}
          </Text>
          <Text style={[styles.body, { color: theme.textSecondary }]}>
            {state.kind === 'sent' ? DETAIL_REQUEST_COPY.sentNote : DETAIL_REQUEST_COPY.savedNote}
          </Text>
        </>
      )}
      {fields.map((field) => {
        const answer: DetailAnswer | undefined = response.answers[field];
        if (!answer) return null;
        return (
          <View key={field} style={styles.answerRow}>
            <Text style={[styles.body, { color: theme.textSecondary }]}>
              {DETAIL_REQUEST_COPY.fieldLabels[field]}
            </Text>
            <Text style={[styles.body, { color: theme.text }]}>
              {'unknown' in answer ? DETAIL_REQUEST_COPY.unknownAnswer : answer.value}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  answerRow: { gap: Spacing.xs },
  body: { ...Typography.body },
  field: { gap: Spacing.sm },
  fields: { gap: Spacing.lg },
  heading: { ...Typography.body, fontWeight: '700' },
  toggle: { alignItems: 'center', flexDirection: 'row', gap: Spacing.sm, minHeight: 44 },
  toggleLabel: { ...Typography.body },
});
