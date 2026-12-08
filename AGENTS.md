## Engineering Practice

- Inspect the repository and existing patterns before making changes.
- Prefer the simplest complete solution and avoid unnecessary abstractions or dependencies.
- Keep changes focused, readable, deterministic, and maintainable. A report, audit, or plan is not authorization to implement fixes or publish issues; deliver the requested findings and wait for explicit authorization.
- Preserve unrelated user work and never overwrite, reset, stash, delete, or rewrite unrelated changes. Before deleting a path the task did not explicitly name, inspect it and confirm it is task-created residue; preserve it if ownership is uncertain.
- Treat secrets, credentials, tokens, environment values, production data, and personal data as sensitive.
- Do not expose sensitive values in output, logs, commits, examples, or generated files.
- Ask before destructive actions, production changes, deployments, publishing, force operations, dependency changes, credential access, or other externally consequential actions. Approval must be explicit and received before the action starts.
- Resolve facts that can be discovered from the repository before asking the user.
- Ask only when a genuine product decision, missing credential, destructive behavior, or material tradeoff requires user input.
- Before stopping a process, verify its exact PID or owned session and target only that process; do not use broad name-pattern kills such as `pkill -f`.

## Graphify

When `graphify-out/graph.json` exists, use Graphify as the first source for understanding repository structure and relationships.

- For codebase questions, start with `graphify query "<question>"`.
- Use `graphify path "<A>" "<B>"` to understand relationships between components.
- Use `graphify explain "<concept>"` for focused explanations of a component or concept.
- Prefer these scoped commands over reading the full graph or performing broad source searches.
- If `graphify-out/wiki/index.md` exists, use it for broad repository navigation.
- Read `graphify-out/GRAPH_REPORT.md` only for broad architecture review or when `query`, `path`, and `explain` do not provide enough context.
- `graphify-out/` is generated local-only output and is ignored; no hooks refresh it. Do not stage or commit its contents.
- After modifying code, run `npm run graphify:refresh` for local use; generated `graphify-out/` outputs are ignored and must remain untracked. Stage task paths explicitly rather than including generated changes.
- When the user explicitly invokes `/graphify`, follow the installed Graphify skill or instructions before doing anything else.

## Verification

- Match verification effort to the risk and scope of the change.
- Start with the smallest relevant automated checks, such as targeted unit tests, integration tests, type checks, and lint.
- Expand to broader tests, builds, E2E, browser, or device verification only when justified.
- Never claim a check passed unless it actually ran and succeeded.
- Never hide failures by deleting tests, weakening assertions, or disabling validation.

## Failure Handling

- Read the actual error before attempting a fix.
- After an unexpected command failure, investigate it before continuing; if it remains unresolved, report it. Inspect failure details and relevant prerequisites; do not silently skip the failed step. This applies to navigation tools, dependency-source inspection, and verification helpers too; if evidence remains unavailable, name the resulting inspection gap in the report.
- Report blockers clearly when further progress requires user action or an unsafe assumption.

## No-Mistakes Test Policy

During no-mistakes validation, run live verification alongside the fast automated checks whenever the change justifies it: E2E, UI, browser, device, or interactive acceptance tests such as agent-device, Playwright, Appium, Detox, Cypress, or Selenium.

This includes smoke checks and rechecks of implementation-phase behavior; launch the emulator or attach the device for that phase.

Start with fast non-interactive automated checks, including targeted unit tests, integration tests, type checks, lint, and static validation, then run the live checks the tier calls for.

E2E validation belongs to both the implementation phase and no-mistakes validation.

Required live checks are acceptance criteria, not optional follow-up: passing unit, type, and lint checks does not replace them. If a required browser/device flow cannot run, report the specific blocker and leave that acceptance unverified.

## Android validation ownership

- Coordinate the exclusive emulator lane before device commands or Android builds.
- Never start, restart, stop, wipe, or repair the shared emulator, or use a physical phone as an automatic fallback.
- Treat any foreign or stale Agent Device claim as a blocker: report its owner and session for coordination, and do not release it automatically.
- Never uninstall the ordinary app or clear its data to resolve validation package or signing conflicts.
- Drive the isolated run with `npm run live:ad` so commands use the supervisor's exact session. See [the Android validation runbook](docs/qa/live-validation.md).
- Launcher readiness is not an Android test pass, and web fallback is not native evidence.

## Phone UI patterns

- Canonical user copy lives in `src/constants/copy.ts`; screens take those words from it rather than restating them.
- Short forms open as native sheet routes (`presentation: 'formSheet'` in `src/app/_layout.tsx`) rendering the shared `src/components/ui/SheetScreen.tsx` shell; read-only content uses `DisclosureSection`, never a sheet.
- Long free text uses `src/components/ui/ClampedText.tsx` (3-line clamp with Show more); field examples use `src/components/ui/HelpHint.tsx` (short definition visible, example behind the icon).
- Sync wording is single-sourced in `src/features/sync/utils/syncStatusCopy.ts`.

## Completion

- Report what changed, what verification actually ran, and any remaining meaningful risks or gaps.
- Keep reports proportional to the task.

## Maintaining this file

Keep this file focused on durable project-wide guidance. Prefer pointers to authoritative files and commands over duplicating details that can drift.
