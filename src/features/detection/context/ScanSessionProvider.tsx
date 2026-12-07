import { randomUUID } from 'expo-crypto';
import { AppState } from 'react-native';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type PropsWithChildren,
} from 'react';

import { clearScanAnalysisWork } from '@/features/detection/analysis/scanAnalysisWork';
import { useCaneGuardDatabase } from '@/database/DatabaseProvider';
import type { CaneGuardDatabase } from '@/database/database';
import { AuthContext } from '@/features/auth/providers/AuthProvider';
import {
  initialScanSessionState,
  resetAppliesToSession,
  scanSessionReducer,
} from '@/features/detection/context/scanSessionReducer';
import {
  buildScanDraftCheckpoint,
  deleteScanDraftCheckpoint,
  readScanDraftCheckpoint,
  writeScanDraftCheckpoint,
  type ScanDraftCheckpoint,
} from '@/features/detection/drafts/scanDraftCheckpoint';
import type {
  ScanSessionAction,
  ScanSessionState,
  ScanSourceType,
} from '@/features/detection/types';
import {
  copyScanImageToManagedStorage,
  deleteManagedScanImage,
  type ManagedImage,
} from '@/features/records/services/scanImageStorage';
import {
  holdLiveScanImage,
  releaseLiveScanImage,
} from '@/features/records/services/liveScanImages';

export type ScanSessionContextValue = {
  state: ScanSessionState;
  dispatch: Dispatch<ScanSessionAction>;
};

export const ScanSessionContext = createContext<ScanSessionContextValue | null>(null);

let nextSessionOwnerId = 0;

function nextScanSessionIdentity() {
  return `scan-session-${++nextSessionOwnerId}`;
}

/** Honest recovery state for the in-progress scan draft. */
export type ScanDraftStatus = 'idle' | 'saving' | 'saved' | 'failed';

export interface ScanDraftContextValue {
  /** Discards the saved draft and clears visible session state. */
  discardSavedDraft: () => Promise<boolean>;
  draftSavedAt: string | null;
  draftStatus: ScanDraftStatus;
  /**
   * Removes the resumable checkpoint of a session whose scan record is already
   * saved, keeping the live session and its image on screen.
   */
  finalizeSavedDraft: () => void;
  /** Persists the latest state now and reports whether it is on the device. */
  flushSavedDraft: () => Promise<boolean>;
  /** True while `owner` is still the signed-in owner for this process. */
  isOwnerCurrent: (owner: string | null) => boolean;
  /** True while the app is not backgrounded. */
  appActive?: boolean;
  /** Resolves when the app can safely start a native scan call. */
  waitForAppActive?: () => Promise<void>;
  isSessionCurrent: (sourceUri: string, generation: number) => boolean;
  ownerIdentity: string | null;
  sessionGeneration: number;
  sessionIdentity: string;
}

export const ScanDraftContext = createContext<ScanDraftContextValue | null>(null);

interface ScanImageSelection {
  sourceHeight: number | null;
  sourceType: ScanSourceType;
  sourceUri: string;
  sourceWidth: number | null;
}

interface StoredDraftImage {
  draftId: string;
  imageMimeType: string | null;
  imageSizeBytes: number | null;
  managedImageUri: string;
  sourceUri: string;
}

export function ScanSessionProvider({ children }: PropsWithChildren) {
  const database = useCaneGuardDatabase();
  // Optional so a screen or provider suite can render in isolation; the app
  // always mounts this provider under AuthProvider.
  const auth = useContext(AuthContext);
  const ownerIdentity =
    auth?.status === 'authenticated' ? auth.user?.uuid ?? null : null;

  // Keying by owner makes an owner change a fresh session: no state from the
  // previous inspector can survive, and the previous owner's saved draft is
  // never deleted or reassigned.
  return (
    <ScanSessionOwner
      key={ownerIdentity ?? 'signed-out'}
      database={database}
      ownerIdentity={ownerIdentity}>
      {children}
    </ScanSessionOwner>
  );
}

function restoredSessionState(checkpoint: ScanDraftCheckpoint): ScanSessionState {
  return {
    ...initialScanSessionState,
    followUpOf: checkpoint.followUpOf,
    personalNote: checkpoint.personalNote,
    personalPlace: checkpoint.personalPlace,
    preprocessMs: checkpoint.preprocessMs,
    qualityAssessment: checkpoint.qualityAssessment,
    reportedSeverity: checkpoint.reportedSeverity,
    result: checkpoint.result,
    selectedSymptoms: checkpoint.selectedSymptoms,
    sourceHeight: checkpoint.sourceHeight,
    sourceType: checkpoint.sourceType,
    sourceUri: checkpoint.managedImageUri,
    sourceWidth: checkpoint.sourceWidth,
    status: checkpoint.status,
  };
}

function storedImageFrom(checkpoint: ScanDraftCheckpoint): StoredDraftImage {
  return {
    draftId: checkpoint.draftId,
    imageMimeType: checkpoint.imageMimeType,
    imageSizeBytes: checkpoint.imageSizeBytes,
    managedImageUri: checkpoint.managedImageUri,
    sourceUri: checkpoint.managedImageUri,
  };
}

function ScanSessionOwner({
  children,
  database,
  ownerIdentity,
}: PropsWithChildren<{
  database: CaneGuardDatabase;
  ownerIdentity: string | null;
}>) {
  const [initialDraft] = useState(() =>
    ownerIdentity ? readScanDraftCheckpoint(database, ownerIdentity) : null,
  );
  const [state, rawDispatch] = useReducer(
    scanSessionReducer,
    initialDraft?.checkpoint ?? null,
    (checkpoint) =>
      checkpoint ? restoredSessionState(checkpoint) : initialScanSessionState,
  );
  const [draftStatus, setDraftStatus] = useState<ScanDraftStatus>(
    initialDraft ? 'saved' : 'idle',
  );
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(
    initialDraft?.checkpoint.savedAt ?? null,
  );
  const [appActive, setAppActive] = useState(AppState.currentState !== 'background');
  const appActiveRef = useRef(appActive);
  const appActiveWaiters = useRef(new Set<() => void>());

  const stateRef = useRef(state);
  const draftImageRef = useRef<StoredDraftImage | null>(
    initialDraft ? storedImageFrom(initialDraft.checkpoint) : null,
  );
  const imageOperation = useRef(0);
  /** The managed image of a guard-rejected photo, kept until the photo is replaced or discarded. */
  const rejectedImageUri = useRef<string | null>(null);
  const trackRejectedImage = useCallback((uri: string | null) => {
    if (rejectedImageUri.current) releaseLiveScanImage(rejectedImageUri.current);
    rejectedImageUri.current = uri;
    if (uri) holdLiveScanImage(uri);
  }, []);
  useEffect(() => () => trackRejectedImage(null), [trackRejectedImage]);
  const lastSelectionAttempt = useRef<{
    promise: Promise<boolean>;
    selection: ScanImageSelection;
  } | null>(null);
  const saveChain = useRef<Promise<void>>(Promise.resolve());
  const lastSignature = useRef<string | null>(
    initialDraft ? checkpointSignature(initialDraft.checkpoint) : null,
  );
  const mounted = useRef(true);
  const finalized = useRef(false);
  const sessionGeneration = useRef(0);
  const [sessionGenerationValue, setSessionGenerationValue] = useState(0);
  const [sessionIdentity] = useState(nextScanSessionIdentity);

  useEffect(() => () => clearScanAnalysisWork(sessionIdentity), [sessionIdentity]);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const waiters = appActiveWaiters.current;
    const subscription = AppState.addEventListener('change', (nextState) => {
      const nextActive = nextState !== 'background';
      appActiveRef.current = nextActive;
      setAppActive(nextActive);
      if (nextActive) {
        for (const resolve of waiters) resolve();
        waiters.clear();
      }
    });
    return () => {
      subscription.remove();
      for (const resolve of waiters) resolve();
      waiters.clear();
    };
  }, []);

  const waitForAppActive = useCallback((): Promise<void> => {
    // A closed provider can never be resumed by a listener, so new waits settle at once;
    // callers re-check session freshness afterwards.
    if (appActiveRef.current || !mounted.current) return Promise.resolve();
    return new Promise<void>((resolve) => {
      appActiveWaiters.current.add(resolve);
    });
  }, []);

  const persistCheckpoint = useCallback(
    (owner: string): Promise<boolean> => {
      const draft = draftImageRef.current;
      const currentState = stateRef.current;
      if (finalized.current || !draft || !owner) {
        return Promise.resolve(false);
      }
      if (draft.sourceUri !== currentState.sourceUri) {
        return Promise.resolve(false);
      }
      const checkpoint = buildScanDraftCheckpoint({
        draftId: draft.draftId,
        imageMimeType: draft.imageMimeType,
        imageSizeBytes: draft.imageSizeBytes,
        managedImageUri: draft.managedImageUri,
        savedAt: new Date().toISOString(),
        state: currentState,
      });
      if (!checkpoint) {
        return Promise.resolve(false);
      }
      const signature = checkpointSignature(checkpoint);
      if (lastSignature.current === signature) {
        return Promise.resolve(true);
      }
      if (mounted.current) {
        setDraftStatus('saving');
      }
      const write = saveChain.current.then(async (): Promise<boolean> => {
        try {
          await writeScanDraftCheckpoint(database, owner, checkpoint);
          lastSignature.current = signature;
          if (mounted.current) {
            setDraftStatus('saved');
            setDraftSavedAt(checkpoint.savedAt);
          }
          return true;
        } catch {
          if (mounted.current) {
            setDraftStatus('failed');
          }
          return false;
        }
      });
      saveChain.current = write.then(() => undefined);
      return write;
    },
    [database],
  );

  const copySelectedImage = useCallback(
    async (payload: ScanImageSelection): Promise<boolean> => {
      if (!ownerIdentity) {
        return false;
      }
      const operation = ++imageOperation.current;
      if (mounted.current) {
        setDraftStatus('saving');
      }
      let managed: ManagedImage;
      try {
        managed = await copyScanImageToManagedStorage({
          ownerIdentity,
          recordId: randomUUID(),
          sourceHeight: payload.sourceHeight,
          sourceType: payload.sourceType,
          sourceUri: payload.sourceUri,
          sourceWidth: payload.sourceWidth,
        });
      } catch {
        if (mounted.current) {
          setDraftStatus('failed');
        }
        return false;
      }

      // A newer selection or unmount makes this copy stale.
      if (!mounted.current || imageOperation.current !== operation) {
        try {
          deleteManagedScanImage(managed.managedUri, ownerIdentity);
        } catch {
          // An orphaned owner-partitioned file is better than deleting nothing.
        }
        return false;
      }

      const previous = draftImageRef.current;
      draftImageRef.current = {
        draftId: randomUUID(),
        imageMimeType: managed.mimeType,
        imageSizeBytes: managed.sizeBytes,
        managedImageUri: managed.managedUri,
        sourceUri: payload.sourceUri,
      };
      const written = await persistCheckpoint(ownerIdentity);
      // A rejected photo's image is kept with no checkpoint pointing at it, so replacing it
      // removes it even when the new checkpoint is written a moment later by the effect.
      const previousIsUnreferenced = previous?.managedImageUri === rejectedImageUri.current;
      trackRejectedImage(null);
      if ((written || previousIsUnreferenced) && previous && previous.managedImageUri !== managed.managedUri) {
        try {
          deleteManagedScanImage(previous.managedImageUri, ownerIdentity);
        } catch {
          // Best effort: the checkpoint now points at the replacement image.
        }
      }
      return written;
    },
    [ownerIdentity, persistCheckpoint, trackRejectedImage],
  );

  const persistSelectedImage = useCallback(
    (payload: ScanImageSelection): Promise<boolean> => {
      const attempt = copySelectedImage(payload);
      lastSelectionAttempt.current = {
        promise: attempt,
        selection: payload,
      };
      return attempt;
    },
    [copySelectedImage],
  );

  const dispatch = useCallback(
    (action: ScanSessionAction) => {
      if (action.type === 'SELECT_IMAGE') {
        clearScanAnalysisWork(sessionIdentity);
        finalized.current = false;
        sessionGeneration.current += 1;
        setSessionGenerationValue(sessionGeneration.current);
        rawDispatch(action);
        void persistSelectedImage(action.payload);
        return;
      }
      if (action.type === 'RESET_SCAN' || action.type === 'START_FOLLOW_UP') {
        const applies =
          action.type === 'START_FOLLOW_UP'
            ? true
            : resetAppliesToSession(stateRef.current, action.payload);
        if (applies) {
          clearScanAnalysisWork(sessionIdentity);
          sessionGeneration.current += 1;
          setSessionGenerationValue(sessionGeneration.current);
        }
        finalized.current = false;
        rawDispatch(action);
        if (!applies) {
          return;
        }
        const trackedImage = draftImageRef.current;
        draftImageRef.current = null;
        trackRejectedImage(null);
        imageOperation.current += 1;
        if (mounted.current) {
          setDraftStatus('idle');
          setDraftSavedAt(null);
        }
        if (ownerIdentity) {
          saveChain.current = saveChain.current.then(async () => {
            try {
              deleteScanDraftCheckpoint(database, ownerIdentity);
              if (trackedImage) {
                deleteManagedScanImage(trackedImage.managedImageUri, ownerIdentity);
              }
            } catch {
              // Best effort cleanup after an explicit reset.
            }
          });
        }
        return;
      }
      if (action.type === 'SET_ERROR' && action.guardFailure === 'rejected') {
        // The photo was auto-saved when picked, before the guard ran. Drop only the checkpoint so
        // resume never restores a rejected photo. The managed image stays on disk (and tracked)
        // until the user discards or replaces it, so "Use this photo anyway" still has a file,
        // including on a draft restored after a restart.
        lastSignature.current = null;
        trackRejectedImage(draftImageRef.current?.managedImageUri ?? null);
        if (mounted.current) {
          setDraftStatus('idle');
          setDraftSavedAt(null);
        }
        if (ownerIdentity) {
          saveChain.current = saveChain.current.then(async () => {
            try {
              deleteScanDraftCheckpoint(database, ownerIdentity, { keepManagedImage: true });
            } catch {
              // Best effort: an explicit discard retries this cleanup.
            }
          });
        }
      }
      if (action.type === 'OVERRIDE_GUARD' && stateRef.current.guardFailure === 'rejected') {
        // The image was kept through the rejection; the checkpoint effect saves it again. Only a
        // session with no tracked image (a failed copy) needs the original selection copied anew.
        trackRejectedImage(null);
        const selection = lastSelectionAttempt.current?.selection;
        if (!draftImageRef.current && selection) {
          void persistSelectedImage(selection);
        }
      }
      rawDispatch(action);
    },
    [database, ownerIdentity, persistSelectedImage, sessionIdentity, trackRejectedImage],
  );

  // Checkpoint each settled state change (selection, analysis result, guided
  // answers). In-flight pipeline statuses are intentionally skipped.
  useEffect(() => {
    if (!ownerIdentity || !draftImageRef.current) {
      return;
    }
    if (
      state.status === 'preprocessing' ||
      state.status === 'running' ||
      state.status === 'finalizing'
    ) {
      return;
    }
    void persistCheckpoint(ownerIdentity);
  }, [
    ownerIdentity,
    persistCheckpoint,
    state.followUpOf,
    state.guardFailure,
    state.personalNote,
    state.personalPlace,
    state.reportedSeverity,
    state.result,
    state.selectedSymptoms,
    state.sourceUri,
    state.status,
  ]);

  const discardSavedDraft = useCallback(async () => {
    if (!ownerIdentity) {
      return false;
    }
    const trackedImage = draftImageRef.current;
    try {
      deleteScanDraftCheckpoint(database, ownerIdentity);
    } catch {
      return false;
    }
    clearScanAnalysisWork(sessionIdentity);
    if (trackedImage) {
      try {
        deleteManagedScanImage(trackedImage.managedImageUri, ownerIdentity);
      } catch {
        // Best effort: the checkpoint that named this image is already gone.
      }
    }
    draftImageRef.current = null;
    trackRejectedImage(null);
    imageOperation.current += 1;
    finalized.current = false;
    sessionGeneration.current += 1;
    setSessionGenerationValue(sessionGeneration.current);
    rawDispatch({ type: 'RESET_SCAN' });
    setDraftStatus('idle');
    setDraftSavedAt(null);
    return true;
  }, [database, ownerIdentity, sessionIdentity, trackRejectedImage]);

  const finalizeSavedDraft = useCallback(() => {
    if (!ownerIdentity) {
      return;
    }
    try {
      deleteScanDraftCheckpoint(database, ownerIdentity, {
        keepManagedImage: true,
      });
    } catch {
      // Best effort: the explicit reset on leave retries this cleanup.
    }
    finalized.current = true;
  }, [database, ownerIdentity]);

  const flushSavedDraft = useCallback(async () => {
    if (!ownerIdentity) {
      return true;
    }
    const selection = stateRef.current.sourceUri;
    if (selection === null) {
      return true;
    }
    if (draftImageRef.current?.sourceUri !== selection) {
      const attempt = lastSelectionAttempt.current;
      if (attempt?.selection.sourceUri === selection) {
        await attempt.promise;
      }
    }
    let persisted: boolean;
    if (draftImageRef.current?.sourceUri === selection) {
      persisted = await persistCheckpoint(ownerIdentity);
    } else {
      const sourceType = stateRef.current.sourceType;
      if (!sourceType) {
        return false;
      }
      persisted = await persistSelectedImage({
        sourceHeight: stateRef.current.sourceHeight,
        sourceType,
        sourceUri: selection,
        sourceWidth: stateRef.current.sourceWidth,
      });
    }
    if (!persisted) {
      return false;
    }
    return readScanDraftCheckpoint(database, ownerIdentity) !== null;
  }, [database, ownerIdentity, persistCheckpoint, persistSelectedImage]);

  const isOwnerCurrent = useCallback(
    (owner: string | null) => owner !== null && owner === ownerIdentity,
    [ownerIdentity],
  );

  const isSessionCurrent = useCallback(
    (sourceUri: string, generation: number) =>
      mounted.current &&
      sessionGeneration.current === generation &&
      stateRef.current.sourceUri === sourceUri,
    [],
  );

  const sessionValue = useMemo(() => ({ dispatch, state }), [dispatch, state]);
  const draftValue = useMemo<ScanDraftContextValue>(
    () => ({
      discardSavedDraft,
      draftSavedAt,
      draftStatus,
      finalizeSavedDraft,
      flushSavedDraft,
      appActive,
      isOwnerCurrent,
      isSessionCurrent,
      ownerIdentity,
      sessionGeneration: sessionGenerationValue,
      sessionIdentity,
      waitForAppActive,
    }),
    [
      discardSavedDraft,
      draftSavedAt,
      draftStatus,
      appActive,
      finalizeSavedDraft,
      flushSavedDraft,
      isOwnerCurrent,
      isSessionCurrent,
      ownerIdentity,
      sessionGenerationValue,
      sessionIdentity,
      waitForAppActive,
    ],
  );

  return (
    <ScanSessionContext.Provider value={sessionValue}>
      <ScanDraftContext.Provider value={draftValue}>
        {children}
      </ScanDraftContext.Provider>
    </ScanSessionContext.Provider>
  );
}

function checkpointSignature(checkpoint: {
  draftId: string;
  followUpOf: string | null;
  personalNote: string | null;
  personalPlace: string | null;
  qualityAssessment: unknown;
  reportedSeverity: string | null;
  result: { confidence: number; predictedLabel: string } | null;
  selectedSymptoms: readonly string[];
  status: string;
}): string {
  return JSON.stringify([
    checkpoint.draftId,
    checkpoint.status,
    checkpoint.result?.predictedLabel ?? null,
    checkpoint.result?.confidence ?? null,
    checkpoint.selectedSymptoms,
    checkpoint.reportedSeverity,
    checkpoint.qualityAssessment,
    checkpoint.followUpOf,
    checkpoint.personalNote,
    checkpoint.personalPlace,
  ]);
}

/**
 * Draft recovery helpers are optional for screens rendered in isolation (and
 * for older suites that only provide the session context).
 */
export function useScanDraft(): ScanDraftContextValue {
  const value = useContext(ScanDraftContext);
  if (value) {
    return value;
  }
  return NO_DRAFT;
}

const NO_DRAFT: ScanDraftContextValue = {
  discardSavedDraft: async () => false,
  draftSavedAt: null,
  draftStatus: 'idle',
  finalizeSavedDraft: () => undefined,
  flushSavedDraft: async () => true,
  isOwnerCurrent: () => true,
  isSessionCurrent: () => false,
  ownerIdentity: null,
  sessionGeneration: 0,
  sessionIdentity: 'no-scan-session',
};
