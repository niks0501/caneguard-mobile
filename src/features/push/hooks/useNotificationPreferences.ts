import { useCallback, useEffect, useRef, useState } from 'react';

import { useToast } from '@/components/ui/Toast';
import { PUSH_COPY } from '@/constants/copy';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { net } from '@/features/net/reconnectCoordinator';
import {
  fetchNotificationPreferences,
  patchNotificationPreferences,
  PushApiError,
  type NotificationPreferences,
  type NotificationPreferencesPatch,
} from '@/features/push/api/mobilePushApi';
import { readCachedPreferences, writeCachedPreferences } from '@/features/push/data/pushStorage';
import { useOptionalLanguage } from '@/providers/LanguagePreferenceProvider';

export type PreferencesStatus =
  | 'loading'
  /** Editable, fresh from the server. */
  | 'ready'
  /** The server cannot be reached: the last saved choices, read-only. */
  | 'offline'
  /** 403: push is not available for this account. */
  | 'unavailable'
  /** Nothing saved and the server did not answer. */
  | 'error';

export function applyPatch(
  current: NotificationPreferences,
  patch: NotificationPreferencesPatch,
): NotificationPreferences {
  const categories = { ...current.categories };
  for (const [id, change] of Object.entries(patch.categories ?? {})) {
    const key = id as keyof typeof categories;
    categories[key] = { ...categories[key], ...change };
  }
  return { categories, quietHours: { ...current.quietHours, ...patch.quietHours } };
}

/** The patch that undoes `patch` against `before`. */
function inverseOf(before: NotificationPreferences, patch: NotificationPreferencesPatch): NotificationPreferencesPatch {
  const inverse: NotificationPreferencesPatch = {};
  if (patch.categories) {
    inverse.categories = {};
    for (const id of Object.keys(patch.categories) as (keyof typeof before.categories)[]) {
      inverse.categories[id] = { push: before.categories[id].push };
    }
  }
  if (patch.quietHours) {
    const quiet: NonNullable<NotificationPreferencesPatch['quietHours']> = {};
    for (const key of Object.keys(patch.quietHours) as ('enabled' | 'start' | 'end')[]) {
      (quiet as Record<string, unknown>)[key] = before.quietHours[key];
    }
    inverse.quietHours = quiet;
  }
  return inverse;
}

export function useNotificationPreferences() {
  const { session } = useAuth();
  const language = useOptionalLanguage();
  const { showToast } = useToast();
  const copy = PUSH_COPY[language].settings;
  const token = session?.token ?? null;
  const ownerUuid = session?.user.uuid ?? null;

  const [preferences, setPreferences] = useState<NotificationPreferences | null>(null);
  const [status, setStatus] = useState<PreferencesStatus>('loading');
  const current = useRef<NotificationPreferences | null>(null);
  useEffect(() => {
    current.current = preferences;
  }, [preferences]);

  const load = useCallback(async () => {
    if (!token || !ownerUuid) return;
    const cached = await readCachedPreferences(ownerUuid);
    if (cached) {
      setPreferences(cached);
    }
    if (net.isOnline === false) {
      setStatus(cached ? 'offline' : 'error');
      return;
    }
    try {
      const fresh = await fetchNotificationPreferences(token);
      setPreferences(fresh);
      setStatus('ready');
      void writeCachedPreferences(ownerUuid, fresh);
    } catch (error: unknown) {
      if (error instanceof PushApiError && error.code === 'UNAVAILABLE') {
        setStatus('unavailable');
      } else {
        setStatus(cached ? 'offline' : 'error');
      }
    }
  }, [ownerUuid, token]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  const change = useCallback(
    async (patch: NotificationPreferencesPatch) => {
      const before = current.current;
      if (!token || !ownerUuid || !before || status !== 'ready') return;
      const inverse = inverseOf(before, patch);
      setPreferences(applyPatch(before, patch));
      try {
        const saved = await patchNotificationPreferences(token, patch);
        setPreferences(saved);
        void writeCachedPreferences(ownerUuid, saved);
      } catch (error: unknown) {
        // Roll only the fields this change touched back; other edits stay.
        setPreferences((latest) => (latest ? applyPatch(latest, inverse) : latest));
        if (error instanceof PushApiError && error.code === 'UNAVAILABLE') {
          setStatus('unavailable');
        } else if (error instanceof PushApiError && error.code === 'REJECTED') {
          showToast(copy.saveInvalid, 'error');
        } else {
          showToast(copy.saveFailed, 'error');
        }
      }
    },
    [copy.saveFailed, copy.saveInvalid, ownerUuid, showToast, status, token],
  );

  const reload = useCallback(async () => {
    setStatus('loading');
    await load();
  }, [load]);

  return { change, preferences, reload, status };
}
