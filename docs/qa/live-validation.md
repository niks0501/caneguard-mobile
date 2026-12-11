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

`live:build` stages the clean committed tree and computes its Android fingerprint before generating the APK.
The repository's Git common directory holds the private validation cache and signer, so linked worktrees share both without sharing Metro caches.
The build records its source revision, source tree, native inputs and APK hash.
It verifies the package, ABI, debug signer, debug flag and disabled Expo Updates before caching or reuse.
It does not install an APK or start an emulator.
Run it only when the cache is missing or native inputs changed, and only after the device coordinator releases the lane.
Tracked changes and untracked inputs make the build fail closed.

`live:up` locks the harness lane, selects one boot-complete emulator and refuses existing foreign claims.
It checks the validation APK against the cache and installed package, starts a local stub and isolated Metro, verifies the Android bundle, and opens a private Agent Device session.
A matching installed APK requires neither an install nor a build.
A verified cached APK can be installed only under the separate validation package identity.
A mismatch, occupied port, ambiguous device, missing cache or unverified bundle stops the run.

The validation package is `com.niks0501.caneguard.validation`, with scheme `caneguard-validation` and Expo Updates disabled.
The ordinary app remains a separate package.
`live:ad` sends commands to the supervisor that owns the run.
The supervisor supplies the exact serial, session, state directory and environment; command-line overrides are not accepted.
The reload restarts only the validation package and explicitly opens its dev-client URL, rather than broadcasting through Metro.
Stopping or suspending `live:up` stops accepting commands before it closes the owned session, daemon, servers and known mappings.
The shared cleanup record blocks other worktrees if an interrupted run may still own a resource.
On the same serial, a later run can confirm a pending reverse is absent but must leave an uncertain mapping untouched.
Never claim a clean teardown when the run record reports a cleanup error.
Agent Device session state uses a private per-worktree directory under the user runtime directory, while transcripts and driver error output remain in the configured evidence directory.
To recover a cleanup journal after a stopped run, set `CANEGUARD_LIVE_EVIDENCE_DIR` and run `node scripts/live-up.js recover /absolute/path/to/run.json`.
Recovery takes the device lane, matches the run to this worktree, and refuses unless the recorded supervisor, session references, claims, emulator and runtime listeners are absent.
It also requires Metro and the journaled mode's fixture ports to be free: the paired fixture ports for a paired run, the default stub port for an ordinary run, and every candidate for an older journal that names no mode.
It records the same-user inspection scope and inaccessible process IDs, and archives the journal with the proof rather than deleting it.
Every run also saves a session-bound `run.json` under its own session folder in the evidence directory before it starts any resource, so a start interrupted before READY, even before the driver opened, can be recovered with that file; a later start of the same revision does not overwrite it.
A run that never opened its driver has no driver state, and recovery archives it without one.
The archive is staged first: a verified copy of the journal and driver state, then one completion record that binds the staged state to the session and its digest, and only then the original state and journal are removed.
If recovery is interrupted, or the state moves across filesystems, run the same recover command again; each retry checks the staged state against that record, and the original journal stays until the archive is complete.
It refuses inaccessible same-user processes that cannot be identified or could be the driver.

## Isolated paired runtime

For an explicitly approved paired journey, prepare a disposable Web checkout and fixture launcher first.
The launcher must own and clean up its processes, generated credentials, database and media, and must serve Web and API health on the fixed loopback ports.
Create a private empty cache inside the chosen `TMPDIR`; set `CANEGUARD_PAIRED_CACHE` to that directory so the validation-only debug signer stays disposable.
Set `CANEGUARD_PAIRED_LAUNCHER`, `CANEGUARD_PAIRED_WEB` and `CANEGUARD_PAIRED_SEED` to absolute paths to the reviewed disposable launcher, checkout and seed.
Set `PATH` to include the fixture's isolated PHP wrapper when needed.

A paired build is signed with its own temporary debug signer but shares the validation package name, so installing it on a shared emulator would block the normal validation APK there.
Before any paired install, set `CANEGUARD_PAIRED_DISPOSABLE_SERIAL` to the emulator's serial, only when this task owns that emulator and may replace its validation package signer.
The supervisor refuses the install otherwise, and the shared, non-paired path is unchanged.
Run `npm run live:build -- --paired` only if the paired cache lacks a matching validation build; the missing-build message names that same command.
Run `npm run live:up -- --paired` under the resource reservation and registered stop.
The supervisor owns the fixture process, verifies the fixture and Web health, uses the emulator's host-loopback API alias, and closes the fixture with its own session.
Teardown clears the cleanup journal only after both fixture ports are free, because the launcher can exit while its children still listen.
If an old cleanup journal is pending, either loopback port is occupied, the fixture exits, or cleanup cannot be confirmed, stop and coordinate rather than reusing another process.
Do not use this mode with real accounts, production services, or production data.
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
When the emulator is offline, the developer-only Storage diagnostics screen exposes **Create validation reports** for that account and validation package only.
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
