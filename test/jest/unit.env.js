// Runs before each pure-Node unit suite. These are the only globals the unit
// project sets, both mirroring what the UI project already provides: the React
// Native `__DEV__` flag (true under Jest, as in the RN preset) and the API base
// URL default that jest.setup.js applies. No Expo, React Native or native-module
// mocks are installed here; a suite that needs them belongs to the UI project.
globalThis.__DEV__ = true;
process.env.EXPO_PUBLIC_API_BASE_URL ??= 'http://127.0.0.1:8000';
