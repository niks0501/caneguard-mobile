import { act, render, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import { AppNavigator } from '@/app/_layout';
import { useAuth } from '@/features/auth/hooks/useAuth';
import type { AuthStatus } from '@/features/auth/types';

jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: jest.fn(),
}));

// expo-router is globally mocked in jest.setup.js without navigator
// primitives. This suite renders the real AppNavigator, so it replaces that
// mock with a faithful-enough stand-in: Stack.Protected hides its screens
// while its guard is false (as expo-router's useFilterScreenChildren does),
// and restores the last focused protected route when the guard flips back to
// true (the preserved route state that survives across a login).
jest.mock(
  'expo-router',
  () => {
    const React = jest.requireActual('react');

    const navigationState = {
      route: '/login',
      lastProtectedRoute: '/records',
      // Whether the root navigator has mounted and can take a navigation.
      navigatorMounted: true,
    };
    const navigationListeners = new Set<() => void>();

    const routerMock = {
      back: jest.fn(),
      dismissTo: jest.fn(),
      navigate: jest.fn(),
      push: jest.fn((href: string) => {
        navigationState.route = href;
      }),
      replace: jest.fn((href: string) => {
        // A replace sent before the navigator mounts is dropped.
        if (navigationState.navigatorMounted) {
          navigationState.route = href;
        }
      }),
      setParams: jest.fn(),
    };

    // Screens that are registered (not filtered out by a closed guard) this render.
    const registeredScreens = new Set<string>();

    function Screen({ name }: { name: string }) {
      registeredScreens.add(name);
      return null;
    }

    function Protected({
      guard,
      children,
    }: {
      guard: boolean;
      children: React.ReactNode;
    }) {
      const previousGuard = React.useRef(guard);
      if (previousGuard.current !== guard) {
        previousGuard.current = guard;
        if (guard) {
          // Guard re-enabled: the router restores the preserved protected
          // route instead of the initial route.
          navigationState.route = navigationState.lastProtectedRoute;
        }
      }
      return guard ? <>{children}</> : null;
    }

    function Redirect({ href }: { href: string }) {
      React.useEffect(() => {
        routerMock.replace(href);
      }, [href]);
      return null;
    }

    const Stack = Object.assign(({ children }: { children: React.ReactNode }) => <>{children}</>, {
      Protected,
      Screen,
    });

    function useRootNavigationState() {
      const [, rerender] = React.useReducer((n: number) => n + 1, 0);
      React.useEffect(() => {
        navigationListeners.add(rerender);
        return () => {
          navigationListeners.delete(rerender);
        };
      }, []);
      return navigationState.navigatorMounted ? { key: 'root' } : undefined;
    }

    return {
      __mountNavigator: () => {
        navigationState.navigatorMounted = true;
        navigationListeners.forEach((notify) => notify());
      },
      __navigationState: navigationState,
      __registeredScreens: registeredScreens,
      Redirect,
      useRootNavigationState,
      router: routerMock,
      DarkTheme: {},
      DefaultTheme: {},
      Stack,
      ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    };
  },
  { virtual: false },
);

jest.mock('expo-splash-screen', () => ({
  hideAsync: jest.fn(async () => undefined),
  preventAutoHideAsync: jest.fn(async () => undefined),
}));

jest.mock('expo-status-bar', () => ({
  StatusBar: () => null,
}));

// AppNavigator shares its route file with the provider composition root, so
// stub the native-heavy providers it never renders itself.
jest.mock('@/database/DatabaseProvider', () => {
  const React = jest.requireActual('react');
  return {
    CaneGuardDatabaseProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});
jest.mock('@/features/detection/context/ScanSessionProvider', () => {
  const React = jest.requireActual('react');
  return {
    ScanSessionContext: React.createContext(null),
    ScanSessionProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});
jest.mock('@/features/detection/model/useCaneGuardModel', () => {
  const React = jest.requireActual('react');
  return {
    CaneGuardModelProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});
jest.mock('@/features/sync/providers/SyncProvider', () => {
  const React = jest.requireActual('react');
  return {
    SyncProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});
jest.mock('@/components/ui/Toast', () => {
  const React = jest.requireActual('react');
  return {
    ToastProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

jest.mock('@/features/notifications/components/MobileAttentionLifecycle', () => ({
  MobileAttentionLifecycle: () => null,
}));

// The rest of the root layout's imports only compose RootLayout, which this suite
// never renders. Stubbing them keeps Jest from evaluating the whole app tree
// (auth, push, sync, model, crash reporting) just to reach AppNavigator.
jest.mock('@/features/farmer-care/components/FollowupPickerRecovery', () => ({ FollowupPickerRecovery: () => null }));
jest.mock('@/features/push/providers/PushProvider', () => ({ PushProvider: () => null }));
jest.mock('@/features/notifications/providers/OfficeUpdatesProvider', () => ({
  OfficeUpdatesProvider: () => null,
}));
jest.mock('@/features/detection/model/useGuardModel', () => ({ GuardModelProvider: () => null }));
jest.mock('@/features/auth/providers/AuthProvider', () => ({ AuthProvider: () => null }));
jest.mock('@/providers/LanguagePreferenceProvider', () => ({
  LanguagePreferenceProvider: () => null,
}));
jest.mock('@/features/observability/startCrashReporting', () => ({
  startCrashReporting: jest.fn(),
}));
jest.mock('../../../validation/web-validation/WebValidationSeed', () => ({
  WebValidationSeed: () => null,
}));

const mockUseAuth = jest.mocked(useAuth);
const mockReplace = jest.mocked(router.replace);
const navigationState = (jest.requireMock('expo-router') as {
  __navigationState: { route: string; lastProtectedRoute: string; navigatorMounted: boolean };
}).__navigationState;
const registeredScreens = (jest.requireMock('expo-router') as { __registeredScreens: Set<string> })
  .__registeredScreens;
const mountNavigator = (jest.requireMock('expo-router') as { __mountNavigator: () => void }).__mountNavigator;

function setAuthStatus(status: AuthStatus) {
  mockUseAuth.mockReturnValue({ status } as unknown as ReturnType<typeof useAuth>);
}

describe('post-login landing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    navigationState.route = '/login';
    navigationState.lastProtectedRoute = '/records';
    navigationState.navigatorMounted = true;
    setAuthStatus('unauthenticated');
  });

  it('lands on the dashboard when a leftover protected destination survives the login', async () => {
    navigationState.lastProtectedRoute = '/records';

    const { rerender } = await render(<AppNavigator />);
    expect(navigationState.route).toBe('/login');

    setAuthStatus('authenticated');
    await rerender(<AppNavigator />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(navigationState.route).toBe('/home');
  });

  it('lands on the dashboard regardless of which stale page was left open', async () => {
    navigationState.lastProtectedRoute = '/reports';

    const { rerender } = await render(<AppNavigator />);

    setAuthStatus('authenticated');
    await rerender(<AppNavigator />);

    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/home'));
    expect(navigationState.route).toBe('/home');
  });

  it('lands a cold-start biometric unlock on the dashboard once the navigator mounts', async () => {
    // Cold start: restoring -> authenticated, so the navigator is not mounted
    // yet when the status flips, and its initial route is the guarded '/'.
    navigationState.navigatorMounted = false;
    navigationState.route = '/';
    setAuthStatus('restoring');
    const { rerender } = await render(<AppNavigator />);

    setAuthStatus('authenticated');
    await rerender(<AppNavigator />);
    expect(navigationState.route).toBe('/');

    await act(async () => {
      mountNavigator();
    });

    await waitFor(() => expect(navigationState.route).toBe('/home'));
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/home');
  });

  it('keeps the cold-start route registered when authenticated so it is never unmatched', async () => {
    // Cold start opens at '/'. If the signed-in tree hides that route the
    // router reports it unmatched instead of landing on the dashboard.
    registeredScreens.clear();
    setAuthStatus('authenticated');
    await render(<AppNavigator />);

    expect(registeredScreens.has('index')).toBe(true);
    expect(registeredScreens.has('(tabs)')).toBe(true);
    expect(registeredScreens.has('login')).toBe(false);
  });

  it('does not yank the route again once the session is stable', async () => {
    const { rerender } = await render(<AppNavigator />);

    setAuthStatus('authenticated');
    await rerender(<AppNavigator />);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledTimes(1));

    await rerender(<AppNavigator />);
    expect(mockReplace).toHaveBeenCalledTimes(1);
  });
});
