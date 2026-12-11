---
name: android-emulator
description: Verify and debug native, React Native, Expo, or Flutter apps on an Android Emulator with agent-device. Use when an agent needs to launch an app, inspect its live UI, tap, type, scroll, validate a code change, collect failure evidence, or reproduce a workflow on an Android virtual device.
---

# Android Emulator

For this project, first establish explicit device intent and obtain the exclusive emulator lane.
Follow `docs/qa/live-validation.md`: start `npm run live:up`, then drive the bound session with `npm run live:ad`.
The supervisor uses the pinned Agent Device CLI and can start the local validation AVD on demand.
It stops only the emulator it started, and the app uses `10.0.2.2` for Metro and the selected test API without ADB reverse mappings.
Do not install or upgrade Agent Device, wipe an emulator, or operate another owner's session to recover a failure.

Only when the task is specialized or a command shape is unclear, read the relevant version-matched help topic:

```bash
agent-device help validate        # engineering validation and build freshness
agent-device help debugging       # screenshots, logs, traces, video, and failures
agent-device help react-native    # React Native and Expo runtime guidance
agent-device help react-devtools  # component tree, props/state/hooks, and renders
agent-device help scripting       # durable replay and CI workflows
```
