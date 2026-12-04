/* global __dirname */

const { scriptsOwnedPattern, uiPattern, unitOwnedPattern } = require('./test/jest/projects');

const rootDir = __dirname;

const assetMocks = {
  '\\.css$': '<rootDir>/test/__mocks__/fileMock.js',
  '\\.tflite$': '<rootDir>/test/__mocks__/fileMock.js',
};

// Survey geometry deep-imports jsts classes; resolve them from the prebuilt bundle
// instead of transforming the ~1.5MB ESM sources in every worker. See the transformer.
const jstsBundleTransform = [
  '/node_modules/jsts/.+\\.js$',
  '<rootDir>/test/jest/jsts-bundle-transformer.js',
];

const ignoredEverywhere = ['<rootDir>/caneguard-web/'];

module.exports = {
  // Surface slow suites in verbose output (seconds).
  slowTestThreshold: 1,
  projects: [
    {
      // Pure Node: SWC transform, no jest-expo preset, no jest.setup.js, no native resolver.
      displayName: 'unit',
      rootDir,
      testEnvironment: 'node',
      testMatch: ['<rootDir>/src/**/*.test.ts', '<rootDir>/validation/**/*.test.ts'],
      testPathIgnorePatterns: ['/node_modules/', ...ignoredEverywhere, uiPattern(rootDir)],
      setupFiles: ['<rootDir>/test/jest/unit.env.js'],
      transform: {
        [jstsBundleTransform[0]]: jstsBundleTransform[1],
        '\\.ts$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' } }],
      },
      transformIgnorePatterns: ['/node_modules/(?!jsts/)'],
      moduleNameMapper: {
        ...assetMocks,
        '^@/assets/(.*)$': '<rootDir>/assets/$1',
        '^@/(.*)$': '<rootDir>/src/$1',
      },
      clearMocks: true,
    },
    {
      // Node CLI scripts: no Expo, no transform.
      displayName: 'scripts',
      rootDir,
      testEnvironment: 'node',
      testMatch: ['<rootDir>/scripts/__tests__/**/*.test.js'],
      testPathIgnorePatterns: ['/node_modules/', uiPattern(rootDir)],
      transform: {},
      clearMocks: true,
    },
    {
      // React Native / Expo: components, screens, hooks and native-coupled modules.
      displayName: 'ui',
      preset: 'jest-expo',
      rootDir,
      testPathIgnorePatterns: [
        '/node_modules/',
        ...ignoredEverywhere,
        unitOwnedPattern(rootDir),
        scriptsOwnedPattern(rootDir),
      ],
      transform: { [jstsBundleTransform[0]]: jstsBundleTransform[1] },
      transformIgnorePatterns: [
        '/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|jsts))/',
        '/node_modules/react-native-reanimated/plugin/',
        '/node_modules/@react-native/babel-preset/',
      ],
      clearMocks: true,
      setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
      moduleNameMapper: assetMocks,
      resolver: 'react-native-reanimated/jest/resolver',
    },
  ],
};
