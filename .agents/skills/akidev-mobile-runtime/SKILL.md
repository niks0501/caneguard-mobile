---
name: akidev-mobile-runtime
description: Load before planning or running explicitly requested device/runtime inspection, mobile UI reproduction, or native inference verification; route agent-device, ADB, the deterministic .ad suite, or static checks without racing a shared device. Loading this skill does not authorize device use.
---

<!-- Managed by AkiDev integration: akidev-mobile-runtime -->
# AkiDev mobile runtime routing

This skill is an explicit-user-intent router.
Read `.akidev/config` before any selected mobile runtime work.
When `agent-device` is selected, also read the canonical `akidev-mobile-verification` policy skill for the intent gate, operating modes, freshness rules, and evidence boundaries.

## Choose the layer

1. Use source inspection and static tests when runtime state is not needed.
2. Use `agent-device` interactively (Mode A) for unfamiliar-flow exploration, reproduction, logs, network or crash investigation, and deep runtime state: open a session, inspect the current UI, act, re-inspect, and continue from the existing session rather than restarting the journey.
3. Use shared `adb` for transport, package/process, logs, reverse ports, or facts that higher-level tools cannot provide.
4. Use the selected `agent-device-mcp` integration only when a structured MCP interface is explicitly useful; it exposes the same command contracts as the CLI and never replaces the CLI as the acceptance gate.
5. Use the deterministic `.ad` suite through the project npm commands (Mode B) for regression and acceptance evidence.

The `akidev-mobile-verification` skill owns the evidence-driven policy, failure classification, selector guidance, and evidence boundaries.
The `akidev-e2e-verification` skill owns the project command interface and the deterministic PASS/FAIL gate.
This router owns only capability choice and the one-device boundary.

## Android validation preflight

After explicit device intent and exclusive lane assignment, use `npm run live:up` and the scoped `npm run live:ad` commands in `docs/qa/live-validation.md`.
The harness starts the local validation AVD on demand and stops only an emulator it started.
The app uses `10.0.2.2` for Metro and the selected test API, without new ADB reverse mappings.
Do not wipe, recreate, or repair an AVD, reconfigure ADB networking, stop another owner's emulator, or fall back to a physical phone.
A foreign live claim or ambiguous owner blocks the run.

## One-device owner

The Android emulator is mutable shared state.
Only one agent or worktree may control a physical device or emulator at a time.
Serialize `agent-device` sessions, device-oriented ADB, and MCP sessions through the designated verification lane.
`agent-device` device claims block a second `open` while a foreign live claim exists; named sessions are for intentional sharing only.
Do not start device tooling because a task is difficult or because a command happens to be available.
