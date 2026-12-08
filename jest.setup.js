process.env.EXPO_PUBLIC_API_BASE_URL ??= 'http://127.0.0.1:8000';

// The download coordinator watches reconnects through NetInfo; the native module does not exist under Jest.
jest.mock('@react-native-community/netinfo', () =>
  require('@react-native-community/netinfo/jest/netinfo-mock.js'),
);

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

// Haptics and the wake lock are native; tests observe the calls instead.
jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));
jest.mock('expo-keep-awake', () => ({
  activateKeepAwakeAsync: jest.fn(async () => undefined),
  deactivateKeepAwake: jest.fn(async () => undefined),
}));

// Push notifications are native; tests drive the mocked module and its listeners.
jest.mock('expo-notifications', () => {
  const subscription = () => ({ remove: jest.fn() });
  return {
    AndroidImportance: { MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 },
    IosAuthorizationStatus: {
      NOT_DETERMINED: 0,
      DENIED: 1,
      AUTHORIZED: 2,
      PROVISIONAL: 3,
      EPHEMERAL: 4,
    },
    addNotificationReceivedListener: jest.fn(subscription),
    addNotificationResponseReceivedListener: jest.fn(subscription),
    addPushTokenListener: jest.fn(subscription),
    clearLastNotificationResponse: jest.fn(),
    getExpoPushTokenAsync: jest.fn(async () => ({ data: 'ExponentPushToken[test-token]', type: 'expo' })),
    getLastNotificationResponse: jest.fn(() => null),
    getPermissionsAsync: jest.fn(async () => ({ canAskAgain: true, granted: false, status: 'undetermined' })),
    requestPermissionsAsync: jest.fn(async () => ({ canAskAgain: true, granted: true, status: 'granted' })),
    setNotificationChannelAsync: jest.fn(async () => null),
    setNotificationHandler: jest.fn(),
  };
});

// FlashList v2 measures its own viewport and rows. Under Jest those measurements
// never resolve, so the list falls back to rendering every row and no test can
// observe windowing. Pin a 400x900 viewport with 100px rows instead: the window
// is then deterministic (about ten rows) regardless of the data length.
// `@shopify/flash-list/jestSetup` is not used because it maps the `FlashList`
// export to a `RecyclerView` the package stopped re-exporting, which makes every
// FlashList render fail with an invalid element type.
jest.mock('@shopify/flash-list/dist/recyclerview/utils/measureLayout', () => ({
  ...jest.requireActual('@shopify/flash-list/dist/recyclerview/utils/measureLayout'),
  measureFirstChildLayout: jest.fn(() => ({ height: 900, width: 400, x: 0, y: 0 })),
  measureItemLayout: jest.fn(() => ({ height: 100, width: 400, x: 0, y: 0 })),
  measureParentSize: jest.fn(() => ({ height: 900, width: 400, x: 0, y: 0 })),
}));

jest.mock('@expo/vector-icons', () => {
  const React = require('react');

  function Feather(props) {
    return React.createElement('FeatherIcon', props);
  }

  Feather.glyphMap = {};

  function MaterialCommunityIcons(props) {
    return React.createElement('MaterialCommunityIcon', props);
  }

  MaterialCommunityIcons.glyphMap = {};

  return { Feather, MaterialCommunityIcons };
});

jest.mock('expo-image', () => {
  const React = require('react');

  return {
    Image: (props) => React.createElement('ExpoImage', props),
  };
});

// The on-device tile cache is covered by its own unit tests. Screens get a
// stand-in that serves the provider URL while online and nothing offline.
jest.mock('@/features/reports/tiles', () => ({
  tileCache: {
    discard: jest.fn(async () => undefined),
    lastFailure: jest.fn(() => undefined),
    retryDelay: jest.fn(async () => 60_000),
    resolveFallback: jest.fn(async () => null),
    resolve: jest.fn(async (request, online) =>
      online ? { headers: request.headers, kind: 'remote', uri: request.url } : null,
    ),
    subscribe: jest.fn(() => () => undefined),
  },
}));

jest.mock('expo-router', () => {
  const React = require('react');

  const mockRouter = {
      back: jest.fn(),
      canGoBack: jest.fn(() => true),
      dismissTo: jest.fn(),
      navigate: jest.fn(),
      push: jest.fn(),
      replace: jest.fn(),
      setParams: jest.fn(),
  };

  return {
    router: mockRouter,
    // Like the real component, a redirect replaces the route once mounted.
    Redirect: ({ href }) => {
      React.useEffect(() => {
        mockRouter.replace(href);
      }, [href]);
      return null;
    },
    // The real hook runs the callback from an effect once the screen is focused.
    // Running it during render turns an ordinary state update into a render-phase
    // update, which React retries until it throws "Too many re-renders".
    useFocusEffect: (callback) => React.useEffect(() => callback(), [callback]),
    useLocalSearchParams: jest.fn(() => ({})),
    useRootNavigationState: jest.fn(() => ({ key: 'root' })),
  };
});

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');

  return {
    SafeAreaView: ({ children, ...props }) =>
      React.createElement('SafeAreaView', props, children),
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('@/hooks/use-theme', () => {
  const theme = new Proxy(
    {},
    {
      get: (_target, property) => String(property),
    },
  );

  return {
    useTheme: () => theme,
  };
});

jest.mock('@/providers/ThemePreferenceProvider', () => ({
  useThemePreference: () => ({
    colorScheme: 'light',
    isDarkMode: false,
    isHydrated: true,
    setDarkMode: jest.fn(),
  }),
}));
// react-native-gesture-handler ships a jestSetup that mocks its native module.
// react-native-reanimated 4 and react-native-worklets cannot load their native
// bindings under Jest, so both are replaced with their shipped JS mocks; the
// reanimated mock's runOnJS is an identity, so runOnJS-wrapped callbacks run
// synchronously in tests.
require('react-native-gesture-handler/jestSetup');
jest.mock('react-native-worklets', () => require('react-native-worklets/src/mock.ts'));
jest.mock('react-native-reanimated', () => require('react-native-reanimated/mock.js'));

// ReanimatedSwipeable needs shared values with listeners, which the Reanimated JS mock does not provide.
// Rows are rendered inside it under Jest, so it becomes a plain wrapper; tests that exercise the swipe
// callbacks mock it themselves.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Swipeable = React.forwardRef((props, ref) => {
    React.useImperativeHandle(ref, () => ({
      close: () => undefined,
      openLeft: () => undefined,
      openRight: () => undefined,
      reset: () => undefined,
    }));
    return React.createElement(View, { testID: props.testID }, props.children);
  });
  return { __esModule: true, default: Swipeable, SwipeDirection: { LEFT: 'left', RIGHT: 'right' } };
});
