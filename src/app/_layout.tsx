// react-native-gesture-handler must be the first import so its native gesture
// pipeline is installed before any other module runs.
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import {
  DarkTheme,
  DefaultTheme,
  router,
  Stack,
  ThemeProvider,
  useRootNavigationState,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';

import { MobileAttentionLifecycle } from '@/features/notifications/components/MobileAttentionLifecycle';
import { PushProvider } from '@/features/push/providers/PushProvider';
import { OfficeUpdatesProvider } from '@/features/notifications/providers/OfficeUpdatesProvider';
import { ScanSessionProvider } from '@/features/detection/context/ScanSessionProvider';
import { CaneGuardModelProvider } from '@/features/detection/model/useCaneGuardModel';
import { GuardModelProvider } from '@/features/detection/model/useGuardModel';
import { CaneGuardDatabaseProvider } from '@/database/DatabaseProvider';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { PickerLossNotice } from '@/features/farmer-care/components/PickerLossNotice';
import { FollowupPickerRecovery } from '@/features/farmer-care/components/FollowupPickerRecovery';
import { AuthProvider } from '@/features/auth/providers/AuthProvider';
import { SyncProvider } from '@/features/sync/providers/SyncProvider';
import { ToastProvider } from '@/components/ui/Toast';
import { LanguagePreferenceProvider } from '@/providers/LanguagePreferenceProvider';
import {
  ThemePreferenceProvider,
  useThemePreference,
} from '@/providers/ThemePreferenceProvider';
import { startCrashReporting } from '@/features/observability/startCrashReporting';
import { WebValidationSeed } from '../../validation/web-validation/WebValidationSeed';

if (__DEV__ && process.env.EXPO_PUBLIC_VALIDATION_WORKTREE_MARKER) {
  console.info('[android:validation]', process.env.EXPO_PUBLIC_VALIDATION_WORKTREE_MARKER);
}

// Crash and release-health reporting must be installed before the first screen
// renders. It stays disabled unless the build supplied EXPO_PUBLIC_SENTRY_DSN.
startCrashReporting();

void SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={styles.gestureRoot}>
      <ThemePreferenceProvider>
        <AuthProvider>
          <LanguagePreferenceProvider>
            <ToastProvider>
              <PickerLossNotice />
              <CaneGuardDatabaseProvider>
                <ScanSessionProvider>
                  <CaneGuardModelProvider>
                    <GuardModelProvider>
                      <SyncProvider>
                        <OfficeUpdatesProvider>
                          <WebValidationSeed />
                          <PushProvider>
                            <AppNavigator />
                          </PushProvider>
                        </OfficeUpdatesProvider>
                      </SyncProvider>
                    </GuardModelProvider>
                  </CaneGuardModelProvider>
                </ScanSessionProvider>
              </CaneGuardDatabaseProvider>
            </ToastProvider>
          </LanguagePreferenceProvider>
        </AuthProvider>
      </ThemePreferenceProvider>
    </GestureHandlerRootView>
  );
}

export function AppNavigator() {
  const { colorScheme, isHydrated } = useThemePreference();
  const { status } = useAuth();
  const previousStatusRef = useRef(status);
  const landingPendingRef = useRef(false);
  const navigatorReady = Boolean(useRootNavigationState()?.key);

  useEffect(() => {
    if (isHydrated && status !== 'restoring') {
      void SplashScreen.hideAsync();
    }
  }, [isHydrated, status]);

  useEffect(() => {
    const previousStatus = previousStatusRef.current;
    previousStatusRef.current = status;
    // Every successful sign-in lands on the dashboard unconditionally. The
    // login screen's own replace can be lost when the auth guard flips and
    // unmounts it, letting the router restore the pre-login route instead.
    if (previousStatus !== 'authenticated' && status === 'authenticated') {
      landingPendingRef.current = true;
    }
    // A cold-start biometric unlock goes restoring -> authenticated, so the
    // navigator only mounts in this same commit, at a route the sign-in guard
    // hides. Hold the landing until the navigator can take the replace.
    if (landingPendingRef.current && navigatorReady) {
      landingPendingRef.current = false;
      router.replace('/home');
    }
  }, [navigatorReady, status]);

  if (!isHydrated || status === 'restoring') {
    return null;
  }

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      {status === 'authenticated' ? <><MobileAttentionLifecycle /><FollowupPickerRecovery /></> : null}
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Protected guard={status === 'authenticated'}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="symptom-checklist" />
          <Stack.Screen name="analysis-result" />
          <Stack.Screen name="records" />
          <Stack.Screen name="record-details" />
          <Stack.Screen name="field-report" />
          <Stack.Screen name="field-validation" />
          <Stack.Screen name="manual-map" />
          <Stack.Screen name="field-survey" />
          <Stack.Screen name="my-boundaries" />
          <Stack.Screen name="reports" />
          <Stack.Screen name="notification-details" />
          <Stack.Screen name="farmer-advice" />
          <Stack.Screen name="farmer-requests" />
          <Stack.Screen name="farmer-respond" options={{ presentation: 'formSheet', sheetAllowedDetents: [0.85, 1], sheetGrabberVisible: true }} />
          <Stack.Screen name="notifications" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="notification-settings" />
          <Stack.Screen name="account-security" />
          <Stack.Screen
            name="account-password"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="account-email"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="account-device-enrollment"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="account-biometric"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="account-app-pin"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.65, 0.9],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="ask-office"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="field-report-details"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
          <Stack.Screen
            name="field-report-detail-request"
            options={{
              presentation: 'formSheet',
              sheetAllowedDetents: [0.85, 1],
              sheetGrabberVisible: true,
              gestureEnabled: false,
            }}
          />
        </Stack.Protected>
        {/*
          '/' is where a cold start opens. It stays registered while signed in
          (index redirects to /home); guarding it out leaves that start route
          unmatched.
        */}
        <Stack.Screen name="index" />
        <Stack.Protected guard={status === 'unauthenticated'}>
          <Stack.Screen name="login" />
        </Stack.Protected>
        <Stack.Screen name="forgot-password" />
        <Stack.Screen name="reset-password" />
        <Stack.Screen name="verify-email" />
        {/*
          Deliberately outside both sign-in groups: the field guide is readable
          with or without a session, exactly like the routes above.
        */}
        <Stack.Screen name="field-guide/index" />
        <Stack.Screen name="field-guide/[entryId]/index" />
        <Stack.Screen name="field-guide/[entryId]/guide" />
        <Stack.Screen
          name="field-guide/[entryId]/photo"
          options={{
            presentation: 'fullScreenModal',
            animation: 'fade',
            gestureEnabled: true,
          }}
        />
        <Stack.Protected guard={__DEV__}>
          <Stack.Screen name="model-smoke-test" />
          <Stack.Screen name="model-debug" />
          <Stack.Screen name="storage-debug" />
        </Stack.Protected>
      </Stack>
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  gestureRoot: { flex: 1 },
});
