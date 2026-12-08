# Android live validation

The Android validation harness uses a separate local debug app and a loopback stub.
It does not prove ordinary release packaging, production services, or a web flow.

## Prerequisites

1. Coordinate exclusive use of the already-running Android emulator before using Gradle, ADB, or the device.
2. Install the locked project dependencies and Android SDK build tools.
3. Reserve sufficient CPU and memory for a build or a cold Metro bundle using the local scheduler.
4. Set `ANDROID_HOME` when the SDK is not at `~/Android/Sdk`.
5. If evidence must live outside the working copy, set `CANEGUARD_LIVE_EVIDENCE_DIR` to a private task evidence directory in every harness shell.

Do not restart or repair the emulator, uninstall the ordinary app, or clear its data.
A foreign or stale Agent Device claim blocks the run: report its owner and session to the device coordinator.
The harness never explicitly releases that claim.
The upstream Agent Device CLI can automatically reclaim a stale claim during open or daemon startup, so the separate status check cannot prevent a claim racing with acquisition.
The device coordinator must serialize all emulator users across that interval; the harness lock only coordinates harness runs.

## Prepare and drive the isolated app

```bash
npm run live:build              # explicitly build a missing or changed native APK
npm run live:up                 # hold the validation session, stub and Metro until stopped
npm run live:ad -- snapshot -i  # inspect the bound validation session
npm run live:ad -- metro reload # reload JavaScript from this supervisor's Metro
npm run live:ad -- route storage-debug # open the validation fixture control
```

`live:build` stages tracked project inputs and a disposable debug signer in a private cache.
It verifies the resulting package, ABI, signature and APK hash before reuse.
It does not install an APK or start an emulator.
Run it only when the cache is missing or native inputs changed, and only after the device coordinator releases the lane.
Untracked project inputs make the build fail closed.

`live:up` locks the harness lane, selects one boot-complete emulator and refuses existing foreign claims.
It checks the validation APK against the cache and installed package, starts a local stub and isolated Metro, verifies the Android bundle, and opens a private Agent Device session.
A matching installed APK requires neither an install nor a build.
A verified cached APK can be installed only under the separate validation package identity.
A mismatch, occupied port, ambiguous device, missing cache or unverified bundle stops the run.

The validation package is `com.niks0501.caneguard.validation`, with scheme `caneguard-validation` and Expo Updates disabled.
The ordinary app remains a separate package.
`live:ad` accepts navigation and inspection commands bound to the active supervisor, a scoped Metro reload and the fixed storage diagnostics route.
It refuses device and session overrides.
Stopping `live:up` closes its own session, processes and ADB reverses; any uncertain reverse mapping remains recorded for safe reconciliation.
Never claim a clean teardown when the run record reports a cleanup error.

## Local report scenario

The stub's mobile scenario is opt-in and loopback-only.
It provides a fake field reporter and five fixed report identities with stable local receipts.
Sign in to the validation app with the fake account configured for the stub.
When the emulator is offline, the developer-only Storage diagnostics screen exposes **Create validation reports** for that account and validation package only.
The button creates finalized pending reports using the app's database and managed image storage.
Reconnect and observe the app's normal sync and the stub's receipts.
After recording the results, disconnect again and use **Remove validation reports** to remove only the fixture identities and their owned media.
The control refuses unexpected related data or reports still syncing.
Record the original connectivity state, restore it after the check, and do not change another device's network state.

A screen or stub response alone does not prove the complete reconnect journey.
Follow the project's Mode A inspection before creating or updating a focused Mode B flow, and report any unavailable device step as inconclusive.

## Evidence and interpretation

By default, run records live under `.agent-device/test-artifacts/live/<revision>[-dirty]/` and `live/latest` points to the most recent record.
`CANEGUARD_LIVE_EVIDENCE_DIR` moves this root to a private evidence directory.
The record and transcript name the selected device, package, fingerprint, APK hash, bundle check, owned mappings and command outcomes.
Keep screenshots and other proof with that run, and do not commit evidence or generated caches.

Record cold preparation, each warm reload and scheduler queue time separately.
Confirm from the run and build logs that warm JavaScript-only reloads ran no Gradle build and no install.
An unavailable device, failed cleanup, stale claim, missing proof or incomplete journey is inconclusive, not a pass.
The separate web validation route remains available for web behavior, but it cannot establish native Android behavior.
