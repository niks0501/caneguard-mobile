# CaneGuard Mobile — current capability and readiness index

**Status:** current guidance. Last reviewed: 19 November 2026.
**Applies to:** this repository (`caneguard-mobile`) at the revision recorded in
[`docs/RELEASE-EVIDENCE.md`](RELEASE-EVIDENCE.md).

This is the one place to check what the mobile app currently does, what depends
on deployment configuration, and which older plans are historical. When a
document disagrees with this index, this index and the source win.

## Model classes

The live scan flow can present **RSSI** (a pest) as a Possible Condition and
shows the model's class scores. RSSI also remains available as a separate
reporter observation; neither is proof of infestation. For result, storage,
recovery, and checklist details, see the [model contract](../PROJECT_CONTEXT.md#model-contract).

Source of truth for the V2 classifier: `MODEL_V2_LABELS` and `ACTIVE_MODEL_ID`
in `src/features/detection/constants/modelContract.ts`; model-version-specific
caution artifacts are `threshold/v1-confidence-caution-threshold.json` and
`threshold/v2-confidence-caution-threshold.json`. The required Guard V1
presence gate has its separate contract in
`src/features/detection/constants/guardContract.ts` and runs before V2. The V2
artifact records its selected-checkpoint, non-OOF provenance and remains
provisional. Contract field values, including the Guard/V2 relationship, the
deployed V2 SHA-256, and the V2 cutoff's derivation and provenance, are owned by
[`PROJECT_CONTEXT.md` — Model contract](../PROJECT_CONTEXT.md#model-contract).

The required Guard V1 presence gate runs on every captured or uploaded photo
before V2. A Guard rejection or fault blocks V2, result creation, saving and
reporting; an accepted photo proceeds to the unchanged five-class V2 classifier
once. The scan output is labelled **Possible Condition** and is decision support,
not a diagnosis. A farmer session uses the confidence caution cutoff for the
stored model version: V1 records keep the OOF-derived V1 cutoff, and V2 records
use the provisional V2 selected-checkpoint cutoff. Below the applicable cutoff,
a `farmer` session sees **Result uncertain** as the result title, with guided
retake steps, **Retake Photo**, **Review Signs**, and the closest match as a
smaller line; saving stays available and the model scores are unchanged. The
low-confidence, photo-quality, and checklist cautions stay visible to every
signed-in account and never alter the model scores. Fixed QA fixtures are
deterministic oracles, not evidence of field accuracy, and a browser or mocked
test is never native inference proof.

## Implemented mobile screens

These screens exist in this repository and are covered by component or unit
tests. "Implemented" does not mean "verified on a device":

- Sign-in, registration, forgot-password, reset-password, email verification.
- Protected unlock (strong biometric, or device PIN/pattern/password
  fallback), device enrollment, and password/email change (Account security).
- Scan capture from camera or gallery, image preview, on-device analysis,
  guided symptom checklist, and the result card (Possible Condition, or Result
  uncertain for a farmer below the cutoff).
- Saved scan records and record details, plus the farmer Check Again follow-up:
  a new photo beside the first photo with each check's own date and Possible
  Condition line, the farmer's own note, and the plant's checks in date order.
  No trend label, better/worse claim, score comparison, or reminder.
- A farmer-only **Scan Card** on the analysis result after a local save: scan
  photo, date, **Possible Condition**, and a `CG-P-` scan ID derived from the
  scan UUID. It renders from the local record with no server round-trip. A note
  appears when the saved record already carries one (a Check Again follow-up's
  personal note). The farmer may type an optional **place** in their own words
  (stored on-device in `scan_records.personal_place`; no GPS or location
  permission, never uploaded); the card omits it when empty, adds the AI-only
  decision-support line and a fixed footer (the farmer's own scan; the inspector
  decides if a report is needed), and never shows Check Again history.
- Field Report Draft (Field Inspector accounts holding the `report:submit`
  capability): five-step form, local autosave checkpoints, readiness checklist,
  finalization, foreground sync and manual retry. Affected area and affected
  portion are optional: a blank value is sent as **Not measured**. Under them,
  the Place step carries an optional **Measure on map** card. Measuring starts a
  new map whose identity the report saves first, opens the boundary screen in
  report mode (no separate send step; **Use in report** returns once the plot is
  measured and saved), and on return fills the affected area with the plot's
  hectares and, when affected areas were drawn, the affected portion with their
  share of the plot. A new map left without a point is unlinked again. The card
  can also reuse a map already saved on this phone (folded under **Use a map
  saved on this phone**), remove the link, and reopen the linked map. The card is
  locked once the report is finalized. Finalizing sends the attached boundary
  with the report, so the checklist carries **Plot boundary ready to send** (it
  jumps to the Place step) and blocks submission while the attachment cannot go;
  that rule is
  owned by
  [`PROJECT_CONTEXT.md` — Field Report authoring](../PROJECT_CONTEXT.md#field-report-authoring).
- Field validation visits: owner-scoped drafts, completion evidence, follow-up
  outcome, optional fresh photo, and an **Office case** card on a case born in
  the office showing the reporter's concern, the office status, the case
  version, and a guarded viewer for the case photo and the last visit's photo.
  After a refresh the phone keeps those photos on disk for the owner within a
  fixed budget, so a case whose photos are all downloaded shows a **Ready
  offline** badge and renders them with no session token; a photo that cannot
  load otherwise shows words instead of a broken image. A case born in the
  office with no AI scan still opens and shows its concern, status, and photo
  with no AI section. The downloaded
  visit list needs `assignment:read`; opening and completing a visit needs
  `assignment:complete`. Without it the screen shows an unavailable notice
  instead of the visit form.
- Offline field boundary surveys (authoring needs the `report:submit`
  capability): a large coordinate map with a **Walk / Tap** switch, a
  full-screen toggle (hardware back leaves it), a centre cross with **Add at +**
  for placing a point exactly without the finger hiding the spot, and one
  status line on the map. **Whole plot / Affected area** sits under the map with
  Undo and Remove; GPS capture, point lists and quality are behind
  **GPS point, point list and quality**. Taps are resolved in window
  coordinates, and a drag or pinch never also drops a point. Pinch follows the
  fingers and eases to a whole tile zoom; the map keeps its gesture position
  until the new view has rendered, so it does not flash back after a swipe. The
  district comes from the account (there is no typed district field), and an
  account without a district cannot submit or attach an unsent boundary. Plot
  and affected-area polygons are drawn on the coordinate map. Every point of
  the boundary being drawn is a touch target
  that can be tapped to select or dragged to move, each edge carries a **+**
  that inserts a point between its two neighbours, and selecting a finished
  area's chip makes its points editable the same way; **Undo** steps back
  through every kind of edit up to the last 50. Affected areas are accepted
  only when fully inside the plot (concave boundaries included), overlaps
  counted once, and unfinished affected points checkpointed with the draft so
  Submit stays blocked until they are finished or cleared. A finished area that
  a shrunken plot left outside stays repairable point by point, but Submit
  keeps refusing until every area is inside again. Each point captured with the
  tap button keeps the best reading from its own bounded GPS sample and is
  coloured by that reading's quality, while a point moved or inserted by hand is
  recorded as placed on the map with no GPS accuracy. **Walk the edge** drops
  boundary points automatically while the inspector walks the plot edge or an
  affected-area edge, as described under
  [Location behaviour](#location-behaviour); walked points are edited, undone
  and removed like any other. Every point is kept as measurement
  provenance, and a completed plot shows a **Boundary Quality** panel with plot
  area, boundary point count, affected area, and one GPS state: **Drawn on
  map** when every point was placed on the map, otherwise **Good** when every
  GPS point is 5 m or better, **Acceptable** when some are 5 to 10 m, and **Low
  accuracy** when any is worse than 10 m or unknown. Low accuracy names the
  worst point and offers one **Recapture** button for exactly that point; poor
  accuracy never blocks saving. A self-crossing plot edge, or an affected area
  outside the plot, is outlined in red with one line naming the problem. The map
  opens fitted to the boundary, and a **My location** button recentres it on the
  phone without placing a point. The server checks district membership when the
  boundary syncs. Opened from a report it restores that exact
  saved boundary rather than the open draft, shows a boundary that can no longer
  be edited read-only, and leaves the report card to say when the linked
  boundary is no longer saved on the phone.
- **Saved plot maps** (Settings → Field readiness; there is no Home tile, and
  measuring starts from the Field Report; authoring needs the `report:submit`
  capability): every
  boundary saved on this phone, newest first, each row showing its district and
  its measured hectares when the saved points measure (otherwise what is
  missing) and one state with a one-line what-to-do hint — **Draft**, **Waiting
  to send**, **Sending**, **Sent**, **Will retry**, **Needs a fix**, **Start
  again** (the office refused the identity, or the saved boundary is damaged on
  this phone), and **Not sent**. Draft and needs-a-fix boundaries reopen for
  editing; only a draft can be deleted, because queued work is still owed to the
  office. A failed read shows an error instead of an empty list. The state
  mapping is owned by `src/features/surveys/domain/boundaryState.ts` and its
  labels by `BOUNDARY_STATE_COPY` in `src/constants/copy.ts`.
- Unfinished work: report, visit and plot work saved on this phone but not
  finished is listed as **Not finished** on Home above **Up next** and in
  Activity, and opens in one tap. A finalized report is never offered as
  unfinished, a visit stays listed only while its assignment is still active
  here, and an unsent plot boundary is listed even while it is queued. On Home
  the Morning Note button reads **Resume** while unfinished work leads. The list
  is owned by `src/features/activity/data/unfinishedWorkRepository.ts` (query)
  and `src/features/activity/domain/needsAttention.ts` (ordering and
  destinations).
- Home: the Morning Note sentence and its one button, the greeting and date
  band with an Offline chip while offline, icon tool tiles, and the four-class
  "Know the signs" photo strip. The visits due today and overdue are counted
  once by that note, which owns the sentence: the counts join the headline when
  a visit leads, and otherwise move to the quiet line under the headline, so a
  leading office update never hides them. For visit-capable sessions, a failed
  check without a work headline shows an explanation that saved visits will
  appear after a successful check. For non-farmer sessions, a pending or
  unavailable check is not presented as an all-clear. A farmer session also
  sees one plain sentence when the phone holds saved inspector work that is
  waiting for an inspector to sign in; it never shows a count or detail.
- Visits, Activity, office updates, Field guide, Settings
  (including the farmer **Language / Wika** switch).

## Deployment-dependent behaviour

These paths exist in code but need configuration or a live service. They are
not proven by unit tests:

| Capability | Requirement |
| --- | --- |
| Sign-in, sync, office review status | Reachable CaneGuard API and a verified account |
| Registration, password recovery, email verification | API mail delivery plus a configured auth deep-link host; without the host, links cannot return to the app |
| Manual map location | A configured privacy-preserving tile proxy (`EXPO_PUBLIC_MAP_TILE_PROXY_URL`); viewed tiles can be reused offline, and uncached offline areas use a coordinate grid. A completely blank online map cannot place a new pin. |
| Protected unlock | Device with a lock screen (strong biometric, or PIN/pattern/password fallback); enabling it is an explicit user action |
| Android interrupted picker recovery | Android platform only; best-effort marker, not full draft recovery |

## Location behaviour

- Foreground GPS is the primary source.
  Location screens share a live stream while focused, and stop it on leaving or backgrounding the app.
  A fresh reading at 10 m or better returns immediately for reports, visits and the map picker; survey points keep the 5 m target.
  Otherwise a capture waits on the stream for up to 15 seconds, or 10 seconds for survey points, and retains the best reading.
  The screens show live accuracy, and a draft can upgrade a poor automatic GPS fix only with a nearby reading while preserving a manually selected location.
- **Walk the edge** on a boundary survey — for the plot boundary or while
  drawing an affected area — watches foreground fixes instead of taking one
  bounded sample: a reading whose reported accuracy is 10 m or better becomes a
  point once the walker is about 8 m from the previous point. Walking stops on
  its own when the app leaves the foreground, the boundary being edited changes,
  the draft is saved, or GPS stops reporting; points already added stay.
- In a Field Report Draft, a reading that saved final coordinates always reads
  as **Location added** with its device-reported accuracy, including one worse
  than the 5 m target; that worse-than-target fix also offers a one-tap **Try for
  a closer reading** retry.
- A later capture never replaces a saved GPS fix with a less accurate one, and a
  capture that returns nothing keeps the saved fix.
- If GPS is slow, denied, unusable, or services are off, the inspector can retry,
  choose a point on the map while online, or record an **explicit unavailable
  reason**. An unavailable location has null coordinates and no invented
  accuracy.
- A manual map pin has no GPS accuracy. The earlier GPS attempt stays as
  evidence on the report. Cached tiles and existing pins remain usable during partial recovery; uncached offline areas show a coordinate grid.
- Finalization commits the report locally before foreground delivery completes.
  A pending or failed delivery does not undo the saved report.
  Android restart, physical GPS and office receipt and deduplication still require their separate release checks.
- Correcting a saved draft location asks for an explicit replacement
  confirmation, while a closer-reading retry keeps GPS provenance and runs in one
  tap; finalized reports stay read-only.
- Location never blocks saving a Draft, and a pending reading cannot overwrite a
  newer manual or unavailable choice.

## Offline restart (readiness-first)

- A password-only sign-in is not stored: closing the app while offline returns
  to the sign-in screen.
- A protected session can restore the same unexpired owner offline.
  Until `/me` verifies, that session carries no capabilities, so inspector
  authoring stays unavailable; already-authored records stay readable. The
  capability contract is owned by
  [`PROJECT_CONTEXT.md` — Inspector capabilities](../PROJECT_CONTEXT.md#inspector-capabilities).
- Settings shows a **Ready for offline work** / **Not ready for offline work**
  readiness card that reads ready only when a protected session is configured,
  unexpired, and visits are downloaded. Sign-in explains the password-only
  limit.
- The device-credential fallback is the weakest accepted unlock method; no app
  password is stored. Any further offline-unlock design would need its own
  threat model and approval.

## Recovery and cleanup boundaries

- Scan, Field Report form, and validation visit drafts are checkpointed locally
  for their owner, with Saving / Saved on device / Not saved indicators.
- Drafts never enter an upload queue and are never presented as submissions.
- Routine cleanup removes only re-downloadable office data (visit assignments
  and office updates). Permanent owner-data removal previews every affected
  kind, re-checks counts, refuses while an upload is running, and requires an
  explicit acknowledgement of unsent work.
- Deleting one saved scan asks for confirmation. When the scan's finished Field
  Report has not reached the office yet — or the phone cannot read that state —
  that confirmation says the report will never arrive and its action reads
  **Delete anyway**, because the delete removes the unsent report from this
  device too. The wording is owned by `UNSYNCED_REPORT_DELETE_WARNING` in
  `src/features/sync/utils/syncStatusCopy.ts`.
- Permanent upload failures offer a safe reason, the preserved local evidence,
  and a support reference containing no photo, token, GPS, or farmer text. The
  app never clones or re-keys a rejected report to make a retry appear to work.

## Historical documents

These remain for their original acceptance evidence. They are **not** current
guidance:

- [`docs/features/caneguard-uiux-enhancement-handoff/00-FINAL-DECISIONS.md`](features/caneguard-uiux-enhancement-handoff/00-FINAL-DECISIONS.md)
  — records a three-class model decision that Model V1 has since superseded
  (Smut is a current supported class).
- [`docs/features/caneguard-uiux-enhancement-handoff/03-SCREEN-SPECS.md`](features/caneguard-uiux-enhancement-handoff/03-SCREEN-SPECS.md)
  — specifies a three-class Home education section (Healthy, Mosaic, Rust) and
  at most two secondary shortcuts, both since superseded by the current Home and
  the current model contract above.
- [`docs/features/caneGuard-p0-implementation-phases/P0-07-Field-Report-Synchronization-and-API.md`](features/caneGuard-p0-implementation-phases/P0-07-Field-Report-Synchronization-and-API.md)
  — records the P0 requirement for final coordinates; the current contract also
  supports an explicit unavailable-location reason with null coordinates.
- `docs/model-v0/` and `docs/model-v1/` — model-era evidence, not screen
  capability guidance.

## Evidence limits

This index describes the source. It does not claim native or cross-system
acceptance. Device-bound outcomes, their current status, and the alternative
evidence that was actually collected are recorded in
[`docs/RELEASE-EVIDENCE.md`](RELEASE-EVIDENCE.md).
