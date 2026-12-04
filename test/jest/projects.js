'use strict';

/**
 * Jest project routing for caneguard-mobile.
 *
 * Every suite belongs to exactly one project, decided here and nowhere else:
 *
 *  - `scripts`: Node CLI tests in scripts/__tests__ (plain Node, no transform).
 *  - `unit`: `.test.ts` files that run in plain Node with SWC and no Expo setup.
 *  - `ui`: everything else (`jest-expo`): `.test.tsx`, plus the suites listed in
 *    UI_SUITES (./uiSuites.js) because they need the React Native runtime,
 *    native-module mocks from jest.setup.js, Expo ESM packages, or bundled assets.
 *
 * `ui` is the catch-all, so a new suite can never go undiscovered. A new
 * `.test.ts` runs in `unit` by default; if it needs the React Native runtime it
 * fails fast there, and its path belongs in UI_SUITES.
 */

const UI_SUITES = require('./uiSuites');

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Regex source matching the `.test.ts` suites pinned to `ui` (ignored by `unit`). */
function uiPattern(rootDir) {
  return `^${escapeRegExp(rootDir)}/(?:${UI_SUITES.map(escapeRegExp).join('|')})$`;
}

/** Regex source matching, from the repo root, any `.test.ts` that `unit` owns. */
function unitOwnedPattern(rootDir) {
  const uiTs = UI_SUITES.map(escapeRegExp).join('|');
  return `^${escapeRegExp(rootDir)}/(?!(?:${uiTs})$)(?:src|validation)/.+\\.test\\.ts$`;
}

/** Regex source matching any suite that `scripts` owns. */
function scriptsOwnedPattern(rootDir) {
  const ui = UI_SUITES.map(escapeRegExp).join('|');
  return `^${escapeRegExp(rootDir)}/(?!(?:${ui})$)scripts/__tests__/.+\\.test\\.js$`;
}

module.exports = { UI_SUITES, uiPattern, unitOwnedPattern, scriptsOwnedPattern };
