import { Feather } from '@expo/vector-icons';
import { FlashList, type ListRenderItemInfo } from '@shopify/flash-list';
import { router, type Href } from 'expo-router';
import { useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AssignmentCard } from '@/features/activity/components/AssignmentCard';
import { DisclosureSection } from '@/components/ui/DisclosureSection';
import {
  describeRefreshAllResult,
  type RefreshAllTarget,
} from '@/features/activity/domain/refreshAll';
import { PlotDraftRow } from '@/features/activity/components/PlotDraftRow';
import { useUnfinishedDrafts } from '@/features/activity/hooks/useUnfinishedDrafts';
import { useRefreshAll } from '@/features/activity/hooks/useRefreshAll';
import type { FieldValidationAssignment } from '@/features/assignments/domain/assignmentTypes';
import { RecordCard } from '@/components/ui/RecordCard';
import { AppButton } from '@/components/ui/AppButton';
import {
  assignmentsSkippedMessage,
  NAMING,
  OFFICE_UPDATES_OPEN_LABEL,
  RECORD_DELETE_COPY,
} from '@/constants/copy';
import { BrandedScreenHeader } from '@/components/ui/BrandedScreenHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { SyncStatusPanel } from '@/components/ui/SyncStatusPanel';
import {
  ComponentTokens,
  Layout,
  Radius,
  Spacing,
  Typography,
} from '@/constants/theme';
import {
  ACTIVITY_FILTERS,
  getActivityItemKind,
  type CurrentActivityFilter,
} from '@/features/activity/domain/activityTypes';
import { useFieldValidationAssignments } from '@/features/assignments/hooks/useFieldValidationAssignments';
import { usePhoneCompletionStates } from '@/features/assignments/hooks/usePhoneCompletionStates';
import { DEFAULT_RECORD_PAGE_SIZE } from '@/features/records/domain/recordTypes';
import { usePaginatedScanRecords } from '@/features/records/hooks/useRecords';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { RecordSelectionBar } from '@/features/records/components/RecordSelectionBar';
import { useDeleteSelectedRecords } from '@/features/records/hooks/useDeleteSelectedRecords';
import { useRecordSelection } from '@/features/records/hooks/useRecordSelection';
import { useAuthorityReviewStatus } from '@/features/reports/hooks/useAuthorityReviewStatus';
import { useMobileNotifications } from '@/features/notifications/hooks/useMobileNotifications';
import { useOfficeUpdates } from '@/features/notifications/providers/OfficeUpdatesProvider';
import { useSync } from '@/features/sync/hooks/useSync';
import type { UnfinishedDraft } from '@/features/activity/domain/needsAttention';
import type { ScanRecordListItem } from '@/features/records/domain/recordTypes';
import { AuthContext } from '@/features/auth/providers/AuthProvider';
import MyScansScreen from '@/features/activity/components/MyScansScreen';
import { useTheme } from '@/hooks/use-theme';

const NO_PLOT_DRAFTS: UnfinishedDraft[] = [];

type TimelineItem =
  | {
      assignment: FieldValidationAssignment;
      id: string;
      kind: 'assignment';
      timestamp: string;
    }
  | {
      id: string;
      kind: 'plot';
      timestamp: string;
    }
  | {
      id: string;
      kind: 'record';
      record: ScanRecordListItem;
      timestamp: string;
    };

const NO_ASSIGNMENTS: FieldValidationAssignment[] = [];
const NO_RECORDS: ScanRecordListItem[] = [];

/**
 * Spacing between two history rows. FlashList measures the separator as part of
 * the row that owns it, so the row heights stay stable while scrolling.
 */
function TimelineSeparator() {
  return <View style={styles.timelineSeparator} />;
}

/** Farmers see My Scans; every other role keeps the inspector Activity screen. */
export default function ActivityScreen() {
  const role = useContext(AuthContext)?.user?.role;
  return role === 'farmer' ? <MyScansScreen /> : <InspectorActivityScreen />;
}

function InspectorActivityScreen() {
  const theme = useTheme();
  const [activeFilter, setActiveFilter] = useState<CurrentActivityFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [submittedSearch, setSubmittedSearch] = useState('');
  const hasFieldReport =
    activeFilter === 'reports'
      ? true
      : activeFilter === 'scans'
        ? false
        : undefined;
  const records = usePaginatedScanRecords(
    {
      hasFieldReport,
      search: submittedSearch || undefined,
    },
    DEFAULT_RECORD_PAGE_SIZE,
  );
  const authorityStatus = useAuthorityReviewStatus(activeFilter !== 'assignments');
  const { user } = useAuth();
  const selection = useRecordSelection();
  const { active: selecting, selected, toggle } = selection;
  const deletion = useDeleteSelectedRecords(user?.uuid ?? null, RECORD_DELETE_COPY, () => {
    selection.exit();
    void records.refresh({ force: true });
  });
  const assignments = useFieldValidationAssignments();
  const phoneCompletionStates = usePhoneCompletionStates();
  const unfinishedDrafts = useUnfinishedDrafts();
  const unfinishedVisitIds = useMemo(
    () => new Set(unfinishedDrafts.filter((draft) => draft.kind === 'visit').map((draft) => draft.id)),
    [unfinishedDrafts],
  );
  const notifications = useMobileNotifications();
  const { isOpen: officeUpdatesOpen, open: openOfficeUpdates } = useOfficeUpdates();
  const sync = useSync();
  const visibleAssignments = useMemo(
    () =>
      activeFilter === 'all' || activeFilter === 'assignments'
        ? assignments.assignments.filter((assignment) =>
            matchesSearch(assignment, submittedSearch),
          )
        : NO_ASSIGNMENTS,
    [activeFilter, assignments.assignments, submittedSearch],
  );
  const visiblePlotDrafts = useMemo(
    () =>
      activeFilter === 'all' && !submittedSearch
        ? unfinishedDrafts.filter((draft) => draft.kind === 'plot')
        : NO_PLOT_DRAFTS,
    [activeFilter, submittedSearch, unfinishedDrafts],
  );
  const visibleRecords = activeFilter === 'assignments' ? NO_RECORDS : records.data;
  // The merged, sorted history is derived once per input change so a repeated
  // virtualization pass never re-sorts the whole timeline.
  const timeline = useMemo<TimelineItem[]>(() =>
    [
      ...visibleAssignments.map((assignment) => ({
        assignment,
        id: assignment.id,
        kind: 'assignment' as const,
        timestamp: assignment.updatedAt,
      })),
      ...visiblePlotDrafts.map((draft) => ({
        id: draft.id,
        kind: 'plot' as const,
        timestamp: draft.updatedAt,
      })),
      ...visibleRecords.map((record) => ({
        id: record.id,
        kind: 'record' as const,
        record,
        timestamp: record.createdAt,
      })),
    ].sort(
      (first, second) =>
        Date.parse(second.timestamp) - Date.parse(first.timestamp) ||
        second.id.localeCompare(first.id),
    ),
  [visibleAssignments, visiblePlotDrafts, visibleRecords]);
  const deletableIds = useMemo(
    () => visibleRecords.filter((record) => record.deletable === true).map((record) => record.id),
    [visibleRecords],
  );
  const hasFilters = activeFilter !== 'all' || Boolean(submittedSearch);
  const latestVisibleRecordId = timeline.find((item) => item.kind === 'record')?.id;
  const activityCount = timeline.length;
  const buildRefreshTargets = (): RefreshAllTarget[] => {
    const targets: RefreshAllTarget[] = [
      { key: 'notifications', run: () => notifications.refresh({ force: true }) },
      { key: 'officeReview', run: () => authorityStatus.refresh({ force: true }) },
      { key: 'assignments', run: () => assignments.refreshOutcome({ force: true }) },
      { key: 'records', run: () => records.refresh({ force: true }) },
    ];
    if (sync.isOnline === true) {
      targets.unshift({
        key: 'sync',
        run: async () => {
          const result = await sync.syncNow('manual');
          return Boolean(result && !result.authRequired && result.failed === 0);
        },
      });
    }
    return targets;
  };
  const { refreshAll, refreshing: refreshingAll, result: refreshAllResult } =
    useRefreshAll();
  const refreshMessage = describeRefreshAllResult(refreshAllResult);
  const subsystemErrors = [
    authorityStatus.errorMessage,
    assignments.errorMessage,
  ].filter((message): message is string => Boolean(message));

  const keyExtractor = useCallback(
    (item: TimelineItem) =>
      item.kind === 'assignment' ? `assignment-${item.id}` : item.kind === 'plot' ? `plot-${item.id}` : item.id,
    [],
  );
  // Separate recycling pools per row type. FlashList v2 measures item sizes
  // itself, so item types are the sizing hint it accepts instead of the v1
  // `estimatedItemSize` estimate.
  const getItemType = useCallback((item: TimelineItem) => item.kind, []);
  const renderTimelineItem = useCallback(
    ({ item }: ListRenderItemInfo<TimelineItem>) => (
      <View style={styles.listRow}>
        {item.kind === 'assignment' ? (
          <AssignmentCard
            testID={`activity.assignment.${item.assignment.id}`}
            assignment={item.assignment}
            phoneCompletion={phoneCompletionStates.get(item.assignment.id)}
            unfinished={unfinishedVisitIds.has(item.assignment.id)}
            onPress={() =>
              router.push({
                pathname: '/field-validation',
                params: { assignmentId: item.assignment.id },
              } as never)
            }
          />
        ) : item.kind === 'plot' ? (
          <PlotDraftRow
            testID={`activity.plot-draft.${item.id}`}
            onPress={() =>
              router.push({
                pathname: '/field-survey',
                params: { surveyId: item.id },
              } as unknown as Href)
            }
          />
        ) : (
          <RecordCard
            testID={
              item.id === latestVisibleRecordId
                ? 'activity.latest-record'
                : `activity.item.${item.record.id}`
            }
            activityType={getActivityItemKind(item.record.hasFieldReport)}
            record={item.record}
            selection={
              selecting
                ? {
                    deletable: item.record.deletable === true,
                    lockedLabel: RECORD_DELETE_COPY.locked,
                    selected: selected.has(item.record.id),
                  }
                : undefined
            }
            onPress={() =>
              selecting
                ? toggle(item.record.id)
                : router.push({
                    pathname: '/record-details',
                    params: { id: item.record.id },
                  } as unknown as Href)
            }
          />
        )}
      </View>
    ),
    [latestVisibleRecordId, phoneCompletionStates, selected, selecting, toggle, unfinishedVisitIds],
  );

  const submitSearch = () => {
    setSubmittedSearch(searchInput.trim());
  };

  const clearFilters = () => {
    setActiveFilter('all');
    setSearchInput('');
    setSubmittedSearch('');
  };

  const activityState: ReactNode =
    activeFilter !== 'assignments' && records.loading && records.data.length === 0 ? (
      <StateCard
        icon="loader"
        title="Loading activity"
        message="Reading reports and scans from this device."
        liveRegion="polite">
        <ActivityIndicator
          accessibilityLabel="Loading activity"
          color={theme.primary}
        />
      </StateCard>
    ) : activeFilter !== 'assignments' && records.errorMessage ? (
      <StateCard
        icon="alert-triangle"
        title="Activity unavailable"
        message={records.errorMessage}
        liveRegion="assertive">
        <AppButton onPress={() => void records.refresh()} leadingIcon="refresh-cw">
          Try Again
        </AppButton>
      </StateCard>
    ) : (records.loading || assignments.refreshing) && activityCount === 0 ? (
      <StateCard
        icon="loader"
        title="Loading activity"
        message={`Reading saved reports, scans, and ${NAMING.visits.toLowerCase()} from this device.`}
        liveRegion="polite">
        <ActivityIndicator accessibilityLabel="Loading activity" color={theme.primary} />
      </StateCard>
    ) : activityCount === 0 ? (
      <StateCard
        icon={hasFilters ? 'search' : 'activity'}
        title={getEmptyTitle(hasFilters)}
        message={getEmptyMessage(hasFilters)}>
        {hasFilters ? (
          <AppButton onPress={clearFilters} variant="secondary">
            Clear Filters
          </AppButton>
        ) : (
          <AppButton onPress={() => router.push('/scan')} leadingIcon="camera">
            Start Scan
          </AppButton>
        )}
      </StateCard>
    ) : null;

  const listHeader = (
    <View style={styles.content}>
      <View style={styles.searchRow}>
        <View
          style={[
            styles.search,
            {
              backgroundColor: theme.surfaceElevated,
              borderColor: theme.border,
            },
          ]}>
          <Feather name="search" size={20} color={theme.textSecondary} />
          <TextInput
            accessibilityLabel="Search activity"
            placeholder="Search result or barangay"
            placeholderTextColor={theme.textSecondary}
            value={searchInput}
            onChangeText={setSearchInput}
            onSubmitEditing={submitSearch}
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.text }]}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Submit activity search"
          onPress={submitSearch}
          style={({ pressed }) => [
            styles.searchButton,
            { backgroundColor: theme.primary },
            pressed && styles.pressed,
          ]}>
          <Feather name="arrow-right" size={20} color={theme.background} />
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.filters}>
        {ACTIVITY_FILTERS.map((filter) => {
          const selected = activeFilter === filter.key;
          return (
            <Pressable
              key={filter.key}
              testID={`activity.filter.${filter.key}`}
              accessibilityRole="button"
              accessibilityLabel={`Filter activity by ${filter.label}`}
              accessibilityState={{ selected }}
              onPress={() => setActiveFilter(filter.key)}
              style={({ pressed }) => [
                styles.filter,
                {
                  backgroundColor: selected
                    ? theme.primary
                    : theme.surfaceMuted,
                  borderColor: selected ? theme.primary : theme.border,
                },
                pressed && styles.pressed,
              ]}>
              <Text
                style={[
                  styles.filterText,
                  {
                    color: selected
                      ? theme.background
                      : theme.primaryDark,
                  },
                ]}>
                {filter.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {selecting ? (
        <RecordSelectionBar
          copy={RECORD_DELETE_COPY}
          selectedCount={selected.size}
          deletableCount={deletableIds.length}
          onSelectAll={() => selection.selectAll(deletableIds)}
          onClear={selection.clear}
          onDelete={deletion.ask}
          onCancel={selection.exit}
        />
      ) : visibleRecords.length > 0 ? (
        <AppButton
          testID="activity.select"
          variant="secondary"
          leadingIcon="check-square"
          onPress={selection.enter}>
          {RECORD_DELETE_COPY.select}
        </AppButton>
      ) : null}

      {activityState ?? (
        <Text testID="activity.count" style={[styles.count, { color: theme.textSecondary }]}>
          {formatActivityCount(activityCount, activeFilter)}
        </Text>
      )}
    </View>
  );

  const listFooter = (
    <View style={styles.footer}>
      {records.hasMore ? (
        <AppButton
          onPress={() => void records.loadMore()}
          busy={records.loadingMore}
          disabled={records.loadingMore}
          variant="secondary">
          {records.loadingMore ? 'Loading...' : 'Load More'}
        </AppButton>
      ) : null}
      {activeFilter !== 'scans' ? (
        <DisclosureSection
          testID="activity.sync"
          title="Report status"
          summary={syncSummary(sync)}>
          <View testID="activity.refresh-scope" style={styles.refreshScope}>
            <SyncStatusPanel showAction={false} />
            <AppButton
              testID="activity.refresh-all"
              onPress={() => void refreshAll(buildRefreshTargets())}
              busy={refreshingAll}
              disabled={refreshingAll}
              variant="secondary"
              leadingIcon="refresh-cw"
              accessibilityLabel={
                refreshingAll ? 'Refreshing all activity' : 'Refresh all activity'
              }>
              {refreshingAll ? 'Refreshing...' : 'Refresh all'}
            </AppButton>
            {refreshMessage ? (
              <Text
                accessibilityLiveRegion="polite"
                style={[styles.refreshMessage, { color: theme.textSecondary }]}>
                {refreshMessage}
              </Text>
            ) : null}
            {assignments.skippedCount > 0 ? (
              <Text
                testID="activity.assignments-skipped"
                accessibilityLiveRegion="polite"
                style={[styles.refreshMessage, { color: theme.warning }]}>
                {assignmentsSkippedMessage(assignments.skippedCount)}
              </Text>
            ) : null}
            {subsystemErrors.map((message) => (
              <Text
                key={message}
                accessibilityLiveRegion="assertive"
                style={[styles.refreshMessage, { color: theme.danger }]}>
                {message}
              </Text>
            ))}
          </View>
        </DisclosureSection>
      ) : null}
      <View style={styles.bottomSpace} />
    </View>
  );

  return (
    <SafeAreaView
      testID="activity.screen"
      style={[styles.safe, { backgroundColor: theme.background }]}
      edges={['top']}>
      <View style={styles.root}>
        <BrandedScreenHeader
          title="Activity"
          showBack={false}
          subtitle="Reports and scans on this device."
          action={
            <Pressable
              testID="activity.notifications-open"
              accessibilityRole="button"
              accessibilityLabel={OFFICE_UPDATES_OPEN_LABEL}
              accessibilityState={{ expanded: officeUpdatesOpen }}
              onPress={openOfficeUpdates}
              style={({ pressed }) => [
                styles.bell,
                {
                  backgroundColor: theme.surfaceElevated,
                  borderColor: theme.border,
                },
                pressed && styles.pressed,
              ]}>
              <Feather name="bell" size={21} color={theme.primaryDark} />
              {notifications.unreadCount > 0 ? (
                <View style={[styles.badge, { backgroundColor: theme.danger }]}>
                  <Text style={[styles.badgeText, { color: theme.background }]}>
                    {notifications.unreadCount > 9 ? '9+' : notifications.unreadCount}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          }
        />
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboardAvoiding}>
          <FlashList
            testID="activity.timeline"
            data={timeline}
            getItemType={getItemType}
            ItemSeparatorComponent={TimelineSeparator}
            keyExtractor={keyExtractor}
            extraData={selected}
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={listFooter}
            ListHeaderComponent={listHeader}
            renderItem={renderTimelineItem}
            showsVerticalScrollIndicator={false}
          />
        </KeyboardAvoidingView>
        <ConfirmDialog
          visible={deletion.confirming}
          overlay
          destructive
          busy={deletion.busy}
          busyLabel={RECORD_DELETE_COPY.deleting}
          title={RECORD_DELETE_COPY.confirmTitle(selected.size)}
          message={RECORD_DELETE_COPY.confirmMessage(selected.size)}
          confirmLabel={RECORD_DELETE_COPY.confirmAction}
          cancelLabel={RECORD_DELETE_COPY.cancel}
          onConfirm={() => deletion.confirm([...selected])}
          onCancel={deletion.cancel}
          testID="activity.confirm-delete"
        />
      </View>
    </SafeAreaView>
  );
}

function syncSummary(sync: { isOnline: boolean | null; isSyncing: boolean; pendingCount: number }): string {
  if (sync.isSyncing) {
    return 'Sending';
  }
  if (sync.isOnline === false) {
    return 'Offline';
  }
  if (sync.pendingCount > 0) {
    return `${sync.pendingCount} waiting to send`;
  }
  return 'All sent';
}

const ACTIVITY_FILTER_NOUNS: Record<
  Exclude<CurrentActivityFilter, 'all'>,
  { one: string; other: string }
> = {
  reports: { one: NAMING.report.toLowerCase(), other: NAMING.reports.toLowerCase() },
  assignments: { one: NAMING.visit.toLowerCase(), other: NAMING.visits.toLowerCase() },
  scans: { one: NAMING.scan.toLowerCase(), other: NAMING.scans.toLowerCase() },
};

function formatActivityCount(
  count: number,
  filter: CurrentActivityFilter,
): string {
  if (filter === 'all') {
    return `${count} ${count === 1 ? 'activity item' : 'activity items'}`;
  }
  const noun = ACTIVITY_FILTER_NOUNS[filter];
  return `${count} ${count === 1 ? noun.one : noun.other}`;
}

function matchesSearch(
  assignment: FieldValidationAssignment,
  search: string,
): boolean {
  const query = search.trim().toLowerCase();
  if (!query) return true;
  return [
    assignment.referenceCode,
    assignment.case.barangay,
    assignment.case.predictedLabel,
    assignment.submitter.name,
  ].some((value) => value?.toLowerCase().includes(query));
}

function getEmptyTitle(hasFilters: boolean): string {
  return hasFilters ? 'No matching activity' : 'No activity yet';
}

function getEmptyMessage(hasFilters: boolean): string {
  return hasFilters
    ? 'No field activity matches the current search and filter.'
    : 'Complete a scan to start building your field activity.';
}

function StateCard({
  children,
  icon,
  liveRegion,
  message,
  title,
}: {
  children: ReactNode;
  icon: keyof typeof Feather.glyphMap;
  liveRegion?: 'none' | 'polite' | 'assertive';
  message: string;
  title: string;
}) {
  return (
    <EmptyState
      icon={icon}
      title={title}
      message={message}
      liveRegion={liveRegion}>
      {children}
    </EmptyState>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  root: { flex: 1 },
  keyboardAvoiding: { flex: 1 },
  content: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
    paddingVertical: Spacing.lg,
    gap: Spacing.lg,
  },
  footer: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
    paddingBottom: Spacing.lg,
    gap: Spacing.lg,
  },
  listRow: {
    width: '100%',
    maxWidth: Layout.mobileMaxWidth,
    alignSelf: 'center',
    paddingHorizontal: ComponentTokens.screen.horizontalPadding,
  },
  timelineSeparator: { height: Spacing.md },
  bell: {
    width: 44,
    height: 44,
    borderWidth: 1,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 20,
    height: 20,
    borderRadius: Radius.full,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.xs,
  },
  badgeText: { ...Typography.caption, fontWeight: '800' },
  refreshScope: { gap: Spacing.sm },
  refreshMessage: { ...Typography.caption },
  searchRow: { flexDirection: 'row', gap: Spacing.sm },
  search: {
    minHeight: 54,
    borderWidth: 1,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  searchInput: { ...Typography.body, flex: 1 },
  searchButton: {
    width: 54,
    height: 54,
    borderRadius: Radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filters: { gap: Spacing.sm },
  filter: {
    minHeight: 40,
    borderRadius: Radius.full,
    borderWidth: 1,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterText: { ...Typography.bodySmall, fontWeight: '800' },
  count: { ...Typography.label, letterSpacing: 0.8 },
  stateCard: {
    minHeight: 220,
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  stateTitle: { ...Typography.subheading, textAlign: 'center' },
  stateMessage: { ...Typography.bodySmall, textAlign: 'center' },
  stateAction: { width: '100%', marginTop: Spacing.sm },
  bottomSpace: { height: Layout.bottomNavHeight + Spacing['3xl'] },
  pressed: { opacity: 0.72 },
});
