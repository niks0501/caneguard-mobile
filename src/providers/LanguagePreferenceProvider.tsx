import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  type PropsWithChildren,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';

import { updateFarmerProfile } from '@/features/farmer-care/api/farmerCareApi';

import { FARMER_COPY, type FarmerCopyBlock, type FarmerLanguage } from '@/constants/copy';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { withCleanup, withFailureHandler } from '@/lib/withCleanup';

export type { FarmerLanguage };

type LanguagePreferenceContextValue = {
  /**
   * Effective language: English for every non-farmer session; for farmers the saved
   * choice, else Tagalog.
   */
  language: FarmerLanguage;
  isHydrated: boolean;
  setLanguage: (language: FarmerLanguage) => void;
};

export const LANGUAGE_STORAGE_KEY = 'caneguard.language';
/** A Wika change the office has not been told about yet: `{ owner, language }` as JSON. */
export const LANGUAGE_PENDING_SYNC_KEY = 'caneguard.language.pendingSync';

const LanguagePreferenceContext = createContext<LanguagePreferenceContextValue | null>(null);

export function isFarmerLanguage(value: string | null): value is FarmerLanguage {
  return value === 'en' || value === 'tl';
}

export function LanguagePreferenceProvider({ children }: PropsWithChildren) {
  const { user, session } = useAuth();
  const ownerUuid = user?.uuid ?? null;
  const token = session?.token ?? null;
  const [pendingTick, setPendingTick] = useState(0);
  const [preferredLanguage, setPreferredLanguage] = useState<FarmerLanguage | null>(null);
  const [isHydrated, setIsHydrated] = useState(false);
  const persistenceQueue = useRef<Promise<void>>(Promise.resolve());
  const hasSelectedLanguage = useRef(false);
  const language: FarmerLanguage =
    user?.role === 'farmer' ? preferredLanguage ?? 'tl' : 'en';

  useEffect(() => {
    let isMounted = true;

    async function restoreLanguagePreference() {
      await withCleanup(() => withFailureHandler(async () => {
        const storedLanguage = await AsyncStorage.getItem(LANGUAGE_STORAGE_KEY);

        if (isMounted && !hasSelectedLanguage.current && isFarmerLanguage(storedLanguage)) {
          setPreferredLanguage(storedLanguage);
        }
      }, (error: unknown) => {
        console.warn('Unable to restore the saved language preference.', error);
      }), () => {
        if (isMounted) {
          setIsHydrated(true);
        }
      });
    }

    void restoreLanguagePreference();

    return () => {
      isMounted = false;
    };
  }, []);

  // Tells the office the farmer's Wika. Offline-safe: the change stays stored as pending and is
  // retried whenever a live token is available; a failure never blocks or reverts the local choice.
  useEffect(() => {
    if (user?.role !== 'farmer' || !ownerUuid || !token) return;
    let cancelled = false;
    void withFailureHandler(async () => {
        const raw = await AsyncStorage.getItem(LANGUAGE_PENDING_SYNC_KEY);
        const pending = raw ? (JSON.parse(raw) as { owner?: unknown; language?: unknown }) : null;
        if (!pending || pending.owner !== ownerUuid || typeof pending.language !== 'string' || !isFarmerLanguage(pending.language)) return;
        await updateFarmerProfile({ preferredLanguage: pending.language }, token);
        // A newer choice made meanwhile stays pending for the next push.
        if ((await AsyncStorage.getItem(LANGUAGE_PENDING_SYNC_KEY)) === raw) {
          await AsyncStorage.removeItem(LANGUAGE_PENDING_SYNC_KEY);
        }
    }, (error: unknown) => {
      if (!cancelled) console.warn('Unable to sync the language preference yet.', error);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.role, ownerUuid, token, pendingTick]);

  function setLanguage(nextLanguage: FarmerLanguage) {
    hasSelectedLanguage.current = true;
    setPreferredLanguage(nextLanguage);

    persistenceQueue.current = persistenceQueue.current
      .catch(() => undefined)
      .then(() => AsyncStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage))
      .then(async () => {
        if (user?.role !== 'farmer' || !ownerUuid) return;
        await AsyncStorage.setItem(
          LANGUAGE_PENDING_SYNC_KEY,
          JSON.stringify({ owner: ownerUuid, language: nextLanguage }),
        );
        setPendingTick((tick) => tick + 1);
      })
      .catch((error: unknown) => {
        console.warn('Unable to save the language preference.', error);
      });
  }

  return (
    <LanguagePreferenceContext.Provider value={{ language, isHydrated, setLanguage }}>
      {children}
    </LanguagePreferenceContext.Provider>
  );
}

export function useLanguagePreference(): LanguagePreferenceContextValue {
  const context = useContext(LanguagePreferenceContext);

  if (!context) {
    throw new Error('useLanguagePreference must be used within LanguagePreferenceProvider.');
  }

  return context;
}

export function useOptionalLanguage(): FarmerLanguage {
  const context = useContext(LanguagePreferenceContext);
  return context?.language ?? 'en';
}

/** Returns the farmer copy block for the active language. */
export function useFarmerCopy(): FarmerCopyBlock {
  return FARMER_COPY[useLanguagePreference().language];
}
