import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';

import { EMPTY_DATABASE, useCaneGuardDatabase } from '@/database/DatabaseProvider';
import { listFieldValidationCompletionSummaries } from '@/features/assignments/data/fieldValidationCompletionRepository';
import { useFieldValidationAssignments } from '@/features/assignments/hooks/useFieldValidationAssignments';
import { useLocalVisitDate } from '@/features/assignments/hooks/useLocalVisitDate';
import {
  getLocalDateKey,
  selectTodayVisits,
} from '@/features/assignments/domain/todayVisits';
import { toPhoneCompletionState } from '@/features/assignments/domain/fieldValidationCompletionTypes';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { subscribeSyncRecords } from '@/features/sync/services/syncEvents';

export function useTodayVisits() {
  const database = useCaneGuardDatabase();
  const { session } = useAuth();
  const assignments = useFieldValidationAssignments();
  const owner = session?.user.uuid;
  const [snapshot, setSnapshot] = useState<{
    owner: string;
    completions: Awaited<ReturnType<typeof listFieldValidationCompletionSummaries>>;
  } | null>(null);
  const today = useLocalVisitDate();

  useFocusEffect(
    useCallback(() => {
      if (!owner || !database || database === EMPTY_DATABASE) return;
      let current = true;
      let latestRead = 0;
      const load = () => {
        const read = ++latestRead;
        void listFieldValidationCompletionSummaries(database, owner).then(
          (completions) => { if (current && read === latestRead) setSnapshot({ owner, completions }); },
          () => { if (current && read === latestRead) setSnapshot(null); },
        );
      };
      load();
      // A sync result can move a visit to or from "needs outcome": re-read then.
      const unsubscribe = subscribeSyncRecords(load);
      return () => { current = false; unsubscribe(); };
    }, [database, owner]),
  );

  // A visit the office refused until its follow-up outcome is filled in is still
  // the inspector's to finish: it is neither done nor counted as completed.
  const completions = useMemo(
    () => (snapshot?.owner === owner ? snapshot?.completions : undefined)?.filter(
      (completion) => toPhoneCompletionState(completion) !== 'needs-outcome',
    ),
    [owner, snapshot],
  );
  const visits = useMemo(() => selectTodayVisits(
    assignments.assignments,
    new Set(completions?.map((completion) => completion.assignmentId)),
  ), [assignments.assignments, completions]);
  const completedTodayCount = completions?.filter(
    (completion) => getLocalDateKey(new Date(completion.visitedAt)) === today,
  ).length ?? 0;

  return {
    ...assignments,
    completedTodayCount,
    today,
    visits,
  };
}
