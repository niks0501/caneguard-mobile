---
name: akidev-e2e-verification
description: Run targeted or deterministic Expo/agent-device verification only for explicit E2E/device requests; use project npm scripts as authoritative PASS/FAIL evidence.
---

<!-- Managed by AkiDev integration: akidev-e2e-verification -->
# AkiDev E2E verification

This skill owns the project command interface and deterministic acceptance result.
Load it only after explicit E2E, device, or mobile verification intent.
The task difficulty alone does not activate this skill.
The `akidev-mobile-verification` policy skill owns operating modes, runtime freshness, failure classification, and evidence boundaries.

## Android emulator preflight

After explicit device intent and exclusive lane assignment, follow `docs/qa/live-validation.md`.
Use `npm run live:up` and `npm run live:ad` for isolated validation; the supervisor starts the local AVD on demand and stops only what it started.
It uses `10.0.2.2` for Metro and the selected test API, without creating ADB reverse mappings.
Foreign claims and ambiguous ownership block the run.
Never wipe or repair the emulator, reconfigure ADB, or fall back to a physical phone.

## Project interface

```bash
npm run e2e:doctor
agent-device replay .agent-device/flows/<flow>.ad
npm run e2e:flow -- .agent-device/flows/<flow>.ad
npm run e2e
```

Run relevant lint, typecheck, unit, and integration checks before interpreting mobile results.
Use the project's native-build freshness guidance before treating a device result as an app result.
For an existing checked-in regression or acceptance flow, plain `agent-device replay <script>` is the normal focused Mode B path, and the project flow action is its package-script form.
For newly implemented or materially changed behavior whose successful path is not yet established, route to `akidev-mobile-verification` Mode A first.
Do not use this skill as the default discovery loop for a fresh feature.
`npm run e2e` runs the deterministic `.ad` suite under `.agent-device/flows/`, and `npm run e2e:doctor` delegates to `agent-device doctor` for device/toolchain readiness.

For existing or newly promoted Mode B flows, use this focused-to-broad progression:

1. Run the focused script with `agent-device replay <script>`.
2. Preserve the exact failing interaction, device/build identity, logs, screenshots, and other artifacts.
3. Diagnose the smallest failing interaction using the structured divergence report (step, file, line, post-failure snapshot digest, ranked selector suggestions).
4. Make one evidence-backed change.
5. Rerun the focused script.
6. Run broader or full E2E with `npm run e2e` only when the task or an acceptance gate requires it.

Do not add automatic retries, rebuilds, emulator wipes, ADB or Metro recovery, or blind reruns around agent-device.
The guarded `replay --from <step> --plan-digest <digest>` resume is allowed only with an unchanged plan and understood, repaired state.
A failed replay command proves that the command failed; it does not by itself prove an application defect.

MCP sessions, snapshots, and interactive results are diagnostic evidence.
The project npm or agent-device CLI result is the deterministic PASS or FAIL gate.
Keep one active owner per physical device or emulator and return any failure to the canonical evidence lifecycle before another full-flow run.
