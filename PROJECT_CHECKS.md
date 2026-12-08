# Project Verification Commands

## Fast checks

- lint: `npm run lint`
- typecheck/static analysis: `npm run typecheck`
- pure-Node unit tier (sub-second inner loop, SWC, no Expo setup): `npm run test:unit -- --bail=1 [<test-file>]`
- focused, fail-fast test (any tier, inner loop while editing): `npm test -- --bail=1 <test-file>`
- agent-facing fast gate: `npm run verify:fast`

`verify:fast` composes lint, TypeScript, and the whole Jest suite (`jest --maxWorkers=50%`, parallel) across all three Jest projects defined in `jest.config.js`: `unit` (pure-Node `.test.ts`, `@swc/jest`, no `jest.setup.js`, no native resolver), `scripts` (Node CLI tests in `scripts/__tests__`) and `ui` (`jest-expo`, the catch-all for `.test.tsx` and native-coupled suites). `test/jest/uiSuites.js` pins the `.test.ts`/script suites that must stay in `ui` (all frozen T3 golden suites among them); a new `.test.ts` runs in `unit` by default and fails fast there if it needs the React Native runtime, which is the signal to add it to that list. `jsts` deep imports resolve to its prebuilt bundle through `test/jest/jsts-bundle-transformer.js` (test-only; Metro is unchanged). `slowTestThreshold` is 1 second: a suite or test beyond it is flagged in verbose output and should be split or have its real timers faked. It is the outer gate: run it once after edits settle, not on every edit. `npm run lint` uses Expo's ESLint cache (`.expo/cache/eslint/`), `npm run typecheck` is incremental (build info in `node_modules/.tmp/`), and its `pretypecheck` step skips Expo Router type generation when the route inventory and generator versions are unchanged (`node scripts/generate-expo-router-types.js --force` regenerates). These caches are local and untracked; a cold first run is slower. Coverage is not a gate or a quality signal; `npm run test:coverage` is an on-demand report. The gate itself starts no Metro, emulator, Agent Device, or E2E flow; the tiered validation around it starts them whenever the tier calls for it.

## Adaptive validation tiers

Classify each task by intent and changed paths. Record exactly one tier line in the report and status, such as `Tier: T1-fast`. Changes touching `src/features/detection/**`, `src/database/**`, `drizzle/**`, `src/features/sync/**`, or `src/features/auth/**` are T3.

- **T0 — Docs-Only:** For Markdown and `docs/**` changes only, or comments/docstrings with no executable changes. Run `git diff --check` and review the document's location, links, and ownership. There is no configured Markdown linter; do not run the app test suite or a browser.
- **T1 — Fast Lane:** For copy, non-critical configuration, styling, or dead code, run `npm run lint && npm run typecheck && npm test -- --bail=1 <test-file>`. No browser or server startup.
- **T2 — Feature:** Run `npm run verify:fast`. Add exactly one targeted browser/live check only when browser-compatible user-visible UI or a live HTTP contract changed; skip it for non-visual and native-only changes.
- **T3 — High-Stakes:** For detection/inference, database, sync, or authentication changes, run `npm run verify:fast && npm run db:check` and the relevant existing critical-path tests (for example, `npm test -- --bail=1 <test-file>`). Obtain an independent adversarial review. Only human-owned or Secondmate-blessed tests are proof; worker-written tests remain supplemental until blessed. Follow the [frozen T3 golden suite matrix](#frozen-t3-golden-suite-matrix).

### Frozen T3 golden suite matrix

The suites and oracle below are frozen. A T3 claim is proved only by human-owned or explicitly Secondmate-blessed tests; worker-written tests are supplemental until blessed. Do not modify, delete, weaken, rename, or replace a frozen suite or its fixtures without explicit Captain sign-off.

| T3 area | Frozen suite and golden evidence |
| --- | --- |
| Detection / inference | `src/features/detection/model/__tests__/v1Qa.test.ts` (runs `scripts/tests/test_tflite_model_shapes.py`); oracle `qa/expected-v1-outputs.json`, documented in [`docs/model-v1/model-v1-integration-handoff.md` — Frozen QA expected outputs](docs/model-v1/model-v1-integration-handoff.md#frozen-qa-expected-outputs). |
| Database / migrations | `src/database/__tests__/migrations.test.ts` |
| Sync / local outbox | `src/features/reports/data/__tests__/fieldReportRepository.test.ts`, `src/features/sync/services/__tests__/syncFieldReport.test.ts`, and `src/features/sync/services/__tests__/syncPendingFieldReports.test.ts` |

Device, emulator, ADB, Agent Device, and staging checks run whenever the tier or task justifies them. Browser checks cannot prove native behavior.

## Broader checks

- test suite: `npm test`
- coverage: `npm run test:coverage`
- database schema: `npm run db:check`
- browser validation route: `npm run web:validate` (stub API on `:8210`, web dev server on `:8199`) — see [`docs/qa/web-validation.md`](docs/qa/web-validation.md) for what it can and cannot prove
- E2E: `npm run e2e` (separate escalated native/device gate)
- live device validation: `npm run live:up` (stub API, Metro, adb reverse, fingerprint-gated dev client; READY or one fix command), driven by agent-device via `npm run live:ad -- <args>`; no ready device is recorded as device-unavailable with `npm run web:validate` as the fallback. See [`docs/qa/live-validation.md`](docs/qa/live-validation.md)

## Guard V1 (required, bundled)

Guard V1 is a required, bundled sugarcane-presence gate in front of V2 (see `docs/model-guard-v1/IMPLEMENTATION_NOTES.md`). Its detection/inference files are T3.

- Targeted tests: `npm test -- --bail=1 src/features/detection/analysis src/features/detection/model/__tests__ src/features/detection/preprocessing/__tests__/guardPreprocess.test.ts src/features/detection/preprocessing/__tests__/guardNativeBridge.test.ts src/features/detection/preprocessing/__tests__/nativeGuardPhoto.android.test.ts src/app/__tests__/symptom-checklist.guard.test.tsx`. The TFLite runtime is mocked.
- Real binary behavioral oracle: `python3 scripts/verify_guard_v1_assets.py` and `python3 scripts/tests/test_guard_v1_model.py` (needs `pip install numpy pillow ai-edge-litert`; CI invokes it explicitly after the package-independent Jest suite).
- Then `npm run verify:fast && npm run db:check`. Real Android camera/gallery, offline, EXIF, latency and memory scenarios (listed in the notes) are acceptance criteria for the pipeline test phase: run web first, then the attached phone, using the test instructions in `.no-mistakes.yaml` (including local dev-APK reuse), not a separate manual pass.

## Manual verification

Native-boundary behavior such as biometrics, image picker, permissions, secure storage, notifications, TFLite, and device persistence uses the existing mock/abstraction tests for ordinary verification. Use a small representative native/device check only when the E2E decision gate justifies it.

## Rules

- Two loops: while editing, run only the narrowest scoped, fail-fast command (`npm test -- --bail=1 <file>`); run the full gate (`npm run verify:fast`) once after edits settle.
- Run targeted tests before `npm run verify:fast`.
- Run E2E alongside `verify:fast` when the tier justifies it (T2 and above), using the emulator or an attached device.
- Mirror tests are not behavior evidence: tests that copy or reimplement production source or structure do not prove production behavior.
- Run only commands that actually exist in `package.json` or project scripts.
- Prefer deterministic emulator/ADB mechanisms over repeated attempts to fight native dialogs.
