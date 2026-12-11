---
name: akidev-tool-routing
description: Route UI design, unfamiliar, cross-cutting, debugging, runtime, and verification work to the smallest selected AkiDev capability; use shared CLIs without installing workstation tools.
---

<!-- Managed by AkiDev integration: akidev-tool-routing -->
# AkiDev tool routing

This react-native-expo project declares these AkiDev integrations/capabilities: `expo-skills,agent-device,context7,agent-device-mcp`.
Read `.akidev/config` as the source of truth.
Availability alone does not mandate use, and it never overrides an explicit request or authoritative project/global instruction.
When a trigger applies, follow that capability's documented transport or fallback rather than suppressing it because the integration is optional.

## Choose the smallest sufficient path

1. Start with direct source inspection, existing tests, and normal static checks.
2. Use a selected structural-analysis capability only for unfamiliar or cross-cutting impact questions; do not run Graphify on every task.
3. Use mobile runtime capabilities only after explicit user intent to inspect, reproduce, verify, or interact with a device, emulator, or running app.
4. For mobile verification policy, read `akidev-mobile-verification` once and follow its intent gate, operating modes, freshness, and evidence rules.
5. Use the project npm commands and shared agent-device CLI for the deterministic final gate.

## UI guidance and browser verification

For a selected `taste` integration, load `design-taste-frontend` for visual direction, aesthetics, landing pages, portfolios, and marketing redesigns.
For a selected `impeccable` integration, load `impeccable` for UI implementation refinement: layout, typography, interaction, consistency, audit, or polish.
Choose the skill matching the current phase; do not auto-load both, and do not apply marketing taste to native mobile or data-heavy product screens.
Existing frontend, accessibility, security, and stack rules still apply.
Firstmate owns orchestration; these skills supply guidance, not a new coordination framework.

For justified web UI verification, use the shared `chrome-devtools-axi` from PATH.
Its verified CLI provides `snapshot`, `screenshot`, `eval`, `console`, `network`, and `lighthouse`; inspect `--help` and command help for the installed version.
Use snapshots for accessible names/roles and keyboard checks, screenshots for visual evidence, and Lighthouse where supported for accessibility diagnostics.
These are not equivalent to the application's existing accessibility test suite; preserve and run app-owned tests when relevant.
Never install browser/a11y dependencies merely because AkiDev is selected.

## Shared prerequisite policy

Use `agent-device`, `adb`, and other selected shared commands from the active shell `PATH`.
If a prerequisite is missing, report it and use a safe static fallback where possible.
AkiDev does not install, upgrade, repair, wrap, or register workstation tools from the project.

## Android emulator preflight

After explicit device intent and exclusive lane assignment, follow `docs/qa/live-validation.md`.
Use `npm run live:up` and `npm run live:ad` for the isolated validation session.
The supervisor can boot the local AVD on demand and stops only the emulator it started.
The app uses `10.0.2.2` for Metro and the selected test API without ADB reverse mappings.
Foreign claims and ambiguous ownership block the run.
Do not wipe or repair the emulator, reconfigure ADB, or fall back to a physical phone.

## Explicit mobile intent and ownership

`akidev-mobile-runtime`, `akidev-mobile-verification`, `akidev-e2e-verification`, `agent-device`, and device-oriented ADB are explicit-user-intent capabilities.
Only one agent or worktree may actively control a given physical device or emulator.
The Android emulator is mutable state, so route active device work through the designated serialized verification lane.
