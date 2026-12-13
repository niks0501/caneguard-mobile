# Android live validation

The Android validation harness uses Agent Device, a separate debug package, and an isolated loopback API.
It does not establish release packaging, production behavior, or a web journey.

## Prerequisites

1. Obtain the exclusive Android validation lane before device commands or builds.
2. Install the locked project dependencies, Android SDK, the `caneguard-api35` AVD, and the project's pinned Agent Device version.
3. Reserve enough CPU and memory for emulator startup, Metro, and any fallback build.
4. Set `ANDROID_HOME` if the SDK is not at `~/Android/Sdk`.
5. Set `CANEGUARD_LIVE_EVIDENCE_DIR` to a private evidence directory in each harness shell when evidence must stay outside the worktree.

Do not wipe or repair an emulator, uninstall the ordinary app, clear its data, or use a physical phone as a fallback.
Foreign live claims block the run; coordinate with their owner rather than releasing them.
The lane coordinator must serialize emulator users because upstream Agent Device can reclaim stale claims during acquisition.

## Quick start

```bash
npm run live:up                             # holds the session until stopped
npm run live:ad -- snapshot -i              # inspect the bound validation app
npm run live:ad -- replay sign-in farmer    # fake farmer, from the sign-in screen
npm run live:ad -- replay sign-in staff     # fake field reporter, from the sign-in screen
npm run live:ad -- offline on               # cut the owned stub path and device radios
npm run live:ad -- offline off              # restore the saved radio state and stub path
npm run live:ad -- photo add                # copy and index the checked-in fixture
npm run live:ad -- metro reload             # reopen the validation app with its Metro URL
npm run live:ad -- route storage-debug      # validation-only fixture controls
npm run live:ad -- supervisor stop          # stop this run and its owned resources
```

Run one sign-in replay for the desired role from a signed-out screen.
The credentials are fake and only work against the isolated stub, not the paired API.
Use `--settle` when supported to observe the result of an interaction before the next action.
The supervisor pins `live:ad` to its exact device, session, and state directory; callers cannot override them.

`live:up` checks for foreign claims, boots the named emulator when none is running, and stops it only if this run started it.
It does not start a second ADB server or create reverse mappings.
The app reaches Metro and the selected API through Android's host alias `10.0.2.2`; host health checks remain on loopback.
Old reverse mappings are left alone unless their ownership can be demonstrated.
An occupied port, uncertain owner, ambiguous emulator, or failed identity check stops the run.
An installed validation package is reused only when its on-device SHA-256 matches the verified cached APK, including its signer.
A mismatch or unreadable hash stops the run without replacing or removing the package.
For a dedicated disposable AVD, create it under an owned `ANDROID_AVD_HOME`, name it `caneguard-validation-<name>`, and set `CANEGUARD_VALIDATION_AVD` to that name before `live:up`.
Keep both variables set for that run, and remove only the disposable AVD after all of its processes have stopped.
A dedicated AVD may save its own state and snapshot so later runs can reuse its installed APK.
The supervisor refuses a different running emulator rather than changing it or bypassing the exclusive lane.
This lets a separate validation AVD use the shared-signer APK without altering another AVD's apps or data.

The validation package is `com.niks0501.caneguard.validation`, with Expo Updates disabled.
The ordinary package and its data are not used as cleanup targets.
`live:up` computes the Expo Android fingerprint and ABI, reuses a matching installed APK, or downloads and verifies the matching prerelease asset.
The shared cache uses the standard React Native template debug signer.
JavaScript and API-address changes are Metro configuration and do not themselves require an APK build or install.
When the matching published asset is unavailable, `npm run live:build` builds the same validation APK locally as an explicit offline fallback.
The build requires a clean committed source tree and does not install the APK or start an emulator.

`offline on` saves the current airplane, Wi-Fi and mobile-data settings, verifies the stub is reachable from the emulator, disables the radios, and makes the owned stub reject connections.
It verifies the device-to-stub path is unreachable; `offline off` restores the saved settings and checks reachability again.
This command applies only to the isolated stub, not the paired runtime.
`photo add` uses one session-named fixture and removes it at cleanup only when its identity still matches.
Stopping the supervisor closes its driver and services, restores its connectivity changes, and removes its owned photo.
Never treat a cleanup error as a successful teardown.

Each run records its fingerprint, package, outcomes and startup phase timings in `run.json` under the evidence root.
A new start reconciles a dead supervisor's recorded resources, but refuses foreign or ambiguous claims.
It archives the prior journal and driver state only after ownership and cleanup checks; it does not remove an uncertain reverse mapping.
If automatic recovery refuses, preserve the evidence and coordinate the reported owner or resource instead of deleting a claim or journal.
For an owned run whose private driver state was lost after a host reboot, the recovery-only command can inspect the exact recorded run from another checkout of the same repository:

```bash
CANEGUARD_LIVE_EVIDENCE_DIR=<original-evidence-root> npm run live:up -- recover --after-reboot <absolute-run-record> <dead-driver-pid>
```

The command takes the shared lane lock and requires a private run record and journal from before the current boot, an absent private runtime root on tmpfs, an absent supervisor and owned emulator, free recorded ports, and one matching dead Agent Device claim.
The caller supplies the dead driver PID from the observed claim; the session, workspace, state directory and PID must all match.
It refuses foreign claims and preserves the journal when its checks fail.
It archives proof and the original journal before clearing the journal; it does not recreate missing driver state or start an emulator.
A missing directory alone is not evidence of a reboot, and ambiguous or inaccessible resources still require coordination.

## Isolated paired runtime

Use paired mode only for an approved journey with a disposable Web checkout and fixture.
The launcher must own its processes, generated credentials, database, and media and serve Web and API health on the expected loopback ports.
Set `CANEGUARD_PAIRED_LAUNCHER`, `CANEGUARD_PAIRED_WEB`, and `CANEGUARD_PAIRED_SEED` to the reviewed launcher, checkout, and seed paths.
Include the fixture's isolated PHP wrapper on `PATH` when needed.

Run `npm run live:up -- --paired` under the resource reservation.
Paired and stub modes use the same fingerprinted validation APK and template signer; the API address comes from Metro.
The supervisor owns the fixture process, verifies fixture and Web health, uses the emulator host alias for the API, and closes the fixture with its session.
Use disposable accounts and data only.
A paired SQLite journey does not prove MySQL locking or production database configuration.

### Approved paired scenarios for the farmer follow-up proof round

Run these after code clearance, never before the review decision, on a disposable emulator and the disposable fixture only:

1. Native camera: check three cases separately, and record for each whether the app process was the same or a fresh one.
   - Ordinary return: take a follow-up photo with the camera on a slow emulator, let it return after several seconds, and confirm the photo attaches to the original draft with its text and the launch is never treated as lost.
   - Fresh process: Android ends the app process while the camera is open. Confirm that when Android hands back a result for the launch, it returns to the original draft with its text. If it hands back no result, confirm nothing is attached.
   - Same runtime, activity recreated (turn on Don't keep activities and restore it afterwards): Android destroys and recreates the activity in the same JavaScript runtime. If the pending slot holds a Respond photo the app copies it into managed storage and records which farmer, request and round it belongs to before any other picker can open (on healthy storage; if the copy fails the entry keeps the picker's cache file, which Android may delete before the next start, and if the index write fails the link is held in memory only until it can be written, so a process stop then loses it), for that farmer, request and round only and apart from other pickers, until it is on the draft, with no message; a Scan launch and its result are left for the claim of the farmer who started it (a marker naming no owner is only reported as unverified), never another account's, and a Field Validation photo is not retained; if the slot is empty (what the emulator showed) this is confirmed photo loss, not recovery. Confirm the app shows "The photo was not saved. Please take it again." (or the Tagalog wording) once, only to the signed-in farmer who took it, in their language, no draft is given a photo, same-runtime cancellation is recorded, the saved draft text is still there, and the first retry actually opens the camera (native refuses one launch after a loss, after its permission step whatever the grant, so the permission screen has already paused the app; the app retries that one launch). Check this once with the camera already granted and once with a one-time grant. Count a retake only for this confirmed loss.

2. Gallery: attach one gallery photo to the same kind of draft and confirm the preview and managed copy.
3. A fresh reviewer ask, answered offline and sent after a restart: send one new ask from the Web office side, then open it on Android from Office Updates, in the app, as the farmer. Confirm it opens the original request while that request stays open. On that same ask, go offline and answer it with text and a photo, confirm the queued label, restart the app, then reconnect and confirm one acknowledged send reusing one idempotency key.
4. The same fresh ask on the Web side: confirm the same Web row shows the farmer's text and photo once, and the request stays open until the final Web reply closes it.

The seeded fixture row cannot prove scenarios 3 and 4 because the ask was created before the run.
Web and API acceptance, and the reviewer viewer, belong to the Web project's own proof.

## Local report scenario

The stub's mobile scenario is opt-in and loopback-only.
It provides a fake field reporter and five fixed report identities with stable local receipts.
Sign in to the validation app with the fake account configured for the stub.
While online, open Storage diagnostics, select **Prepare validation image**, and confirm **Validation image is ready.**
This downloads and verifies the local JPEG before the radios are disabled; prepare it again if the disposable cache is cleared.
The fixture image remains in the validation app's cache and may be cleared by Android.
After disconnecting, the developer-only Storage diagnostics screen exposes **Create validation reports** for that account and validation package only.
Bounded `[android:validation]` stage markers identify the last completed network, ownership, image verification, media copy, or report phase without logging fixture data.
The button creates finalized pending reports using the app's database and managed image storage.
Confirm the five reports remain pending and that there are no receipts while offline.
Reconnect and observe the app's normal sync and the stub's receipts.
Read `/__validation__/receipts` with the fake reporter's bearer token; other accounts cannot inspect or create receipts.
After recording the results, disconnect again and use **Remove validation reports** to remove only the fixture identities and their owned media.
The control refuses unexpected related data or reports still syncing.
Record the original connectivity state, restore it after the check, and do not change another device's network state.
If interrupted, clean the same fixtures before seeding a fresh replay; do not clear app data to recover them.

A screen or stub response alone does not prove the complete reconnect journey.
Establish the journey interactively in Mode A before adding `.agent-device/flows/android-validation/reconnect.ad`.
The focused Mode B entry point is `npm run live:ad -- replay reconnect` once that flow is checked in.
It uses the active validation session and supplies `VALIDATION_PACKAGE`, `VALIDATION_SERIAL`, `VALIDATION_SCENARIO` and `VALIDATION_REPORT_IDS`.
Do not use the general `e2e:flow` runner, which does not bind that validation session.
The scoped flow may assert or navigate, but does not open or close the session, change connectivity, or replace another app's data.
Stage and confirm connectivity with the emulator owner, and check the receipt result separately.
After a divergence, resume once with **the reported step and plan digest** if the plan is unchanged and the state is understood.
Report an unavailable device step as inconclusive.

## Evidence and interpretation

By default, run records live under `.agent-device/test-artifacts/live/<revision>[-dirty]/` and `live/latest` points to the most recent record.
`CANEGUARD_LIVE_EVIDENCE_DIR` moves this root to a private evidence directory.
The record and transcript name the selected device, package, fingerprint, APK hash, bundle check, owned mappings and command outcomes.
Keep screenshots and other proof with that run, and do not commit evidence or generated caches.

Record cold preparation, each warm reload and scheduler queue time separately.
Confirm from the run and build logs that warm JavaScript-only reloads ran no Gradle build and no install.
An unavailable device, failed cleanup, stale claim, missing proof or incomplete journey is inconclusive, not a pass.
The separate web validation route remains available for web behavior, but it cannot establish native Android behavior.
