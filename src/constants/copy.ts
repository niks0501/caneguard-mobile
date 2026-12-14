import { WORKFLOW_STATUS_LABELS } from '@/features/reports/domain/reportReviewTypes';

/**
 * Single source of truth for canonical user-facing copy strings.
 */

/**
 * The four words the app uses for its core things, so a screen title, a tab, a
 * filter and an accessibility label all call the same thing by the same name.
 * Routes and stored data keep their technical names.
 */
export const NAMING = {
  visit: 'Visit',
  visits: 'Visits',
  report: 'Report',
  reports: 'Reports',
  scan: 'Scan',
  scans: 'Scans',
  plot: 'Plot',
  plots: 'Plots',
} as const;

export const ANDROID_VALIDATION_SEED_COPY = {
  title: 'Android validation fixtures',
  description: 'Prepare the image online, then disconnect before creating five local reports.',
  prepare: 'Prepare validation image',
  prepared: 'Validation image is ready.',
  action: 'Create validation reports',
  clean: 'Remove validation reports',
  complete: 'Five validation reports are ready.',
  cleaned: 'Validation reports were removed.',
  failed: 'Validation reports could not be changed.',
} as const;

export const DECISION_SUPPORT_DISCLAIMER =
  'This result is for decision support only. It does not confirm a disease.';

export const CASE_CLOSE_NOTICE =
  'Completing this visit saves your field findings. It does not verify or close the case.';

/** Advisory follow-up rounds on a visit: relay the office advice, then check whether it worked. */
export const FOLLOW_UP_ROUND_COPY = {
  roundBadge: (round: number) => `Follow-up · Round ${round}`,
  headerTitle: (round: number) => `Follow-up visit · Round ${round}`,
  relayTitle: 'Office Advisory to Relay & Verify',
  relayTitleAssistance: 'Office Assistance to Relay & Verify',
  assistanceSent: 'The office asked you to give technical assistance.',
  step1Label: 'Step 1 · Relay to the planter',
  step1Body: 'Share this guidance with the planter before you check the field.',
  step1BodyAssistance: 'Give the planter the help the office described in its note.',
  step2Label: (date: string | null) => (date ? `Step 2 · Check on ${date}` : 'Step 2 · Check whether it worked'),
  step2Body: 'Revisit the field and record whether the guidance worked, then choose the follow-up outcome below.',
  reviewerNote: 'Office note',
  offlineNote: 'Saved on this phone, so you can read it without a signal.',
  sentOn: (date: string) => `Sent ${date}`,
  priorRoundsTitle: 'Earlier rounds on this case',
  priorRoundsSummary: (count: number) => `${count} earlier ${count === 1 ? 'round' : 'rounds'}`,
  priorRoundLine: (round: number, name: string | null, date: string) =>
    `Round ${round} · ${date}${name ? ` · ${name}` : ''}`,
  priorOutcome: 'Outcome',
  priorFinding: 'Finding',
  priorPhotoNote: 'A photo was recorded on this visit.',
  outcomeRequired: 'Choose the follow-up outcome before completing this visit.',
  outcomeComparedWith: 'Compared with the earlier visit',
  outcomeNeededTitle: 'Pick the follow-up outcome',
  outcomeNeededBody:
    'The office needs to know whether the advice worked before it can take this visit. Your saved visit and photos are safe on this phone. Pick the outcome and send it again.',
  outcomeNeededSend: 'Send visit again',
  outcomeNeededSent: 'Outcome saved. Sending the visit again.',
  outcomeNeededFailed: 'The outcome could not be saved. Try again.',
} as const;

/**
 * Visit form chips: each one writes a plain sentence into its field. The
 * inspector can edit the sentence; observation, finding and action stay apart.
 */
export const VISIT_CHIPS = {
  caseTitle: 'The case you are checking',
  chipHint: 'Tap to add a sentence. You can edit it.',
  observation: [
    'Orange-brown pustules on the leaves.',
    'Yellow or pale streaks along the leaf midrib.',
    'Black whip-like shoots from the top of the stalk.',
    'Spots or lesions on the leaves.',
    'Leaves wilting or drying.',
    'No visible symptoms in the sampled rows.',
  ],
  finding: [
    'The signs match the original report.',
    'The signs do not match the original report.',
    'Not enough to tell yet; a closer look or a later visit is needed.',
    'No sign of disease found.',
  ],
  action: [
    'Advised the planter to remove the affected leaves.',
    'Advised the planter to watch the field and report any change.',
    'Recommended a follow-up visit.',
    'Took photos for the office to review.',
    'No action was needed.',
  ],
} as const;

export const ACCOUNT_REQUEST_HINT =
  'Need an account? Ask your municipal agriculture office.';

export const LOCATION_ADDED = 'Location added';

export const LOCATION_CLOSER_READING_ACTION = 'Try for a closer reading';

function formatSavedAccuracy(accuracyMeters: number): string {
  return `about ±${Math.max(1, Math.round(accuracyMeters))} m`;
}

export function locationAddedWithAccuracy(accuracyMeters: number | null): string {
  return accuracyMeters === null
    ? LOCATION_ADDED
    : `${LOCATION_ADDED} · ${formatSavedAccuracy(accuracyMeters)}`;
}

export function locationKeptAfterRetry(accuracyMeters: number | null): string {
  return accuracyMeters === null
    ? 'Could not get a new reading. Your saved location is kept.'
    : `Could not get a new reading. Your saved location is kept · ${formatSavedAccuracy(accuracyMeters)}.`;
}

export const LOCATION_UNCONFIRMED = 'Location could not be confirmed';

export const PERSONAL_SCAN_LOCAL_STATUS = 'On this device · not sent';

/**
 * Unfinished report, visit and plot work saved on this phone: listed on Home and
 * Activity and resumed in one tap. A report or visit draft is never sent before
 * it is finished; an unsent plot boundary is listed even while it is queued.
 */
export const UNFINISHED_COPY = {
  label: 'Not finished',
  meta: 'Not finished · saved on this device',
  reportLead: 'Finish your field report',
  visitLead: (referenceCode: string) => `Finish your visit for ${referenceCode}`,
  plotLead: 'Finish your plot boundary',
} as const;

/**
 * Linking a registered Farmer account to a report (inspector screens are English only). The
 * account holder's name and barangay are the only things ever shown; the free-text planter
 * field is separate.
 */
export const FARMER_LINK_COPY = {
  title: 'Link a registered Farmer account (optional)',
  hint: 'Search by name. That account then gets the office advice for this visit.',
  searchLabel: 'Search registered Farmer accounts',
  searchPlaceholder: 'Type at least 3 letters of the name',
  needBarangay: 'Choose the barangay first. The search only looks in that barangay.',
  keepTyping: 'Type at least 3 letters to search.',
  searching: 'Searching…',
  noResults: 'No registered Farmer account found in this barangay. You can still type the name above.',
  offline: 'You can link a Farmer account later; the office can also do it.',
  throttled: 'Too many searches. Wait a moment and try again.',
  unavailable: 'The search is not available right now. You can link a Farmer account later; the office can also do it.',
  resultLabel: (name: string, barangay: string) => `${name}, ${barangay}. Link this Farmer account`,
  chipLabel: (name: string, barangay: string) => `Linked Farmer account: ${name}, ${barangay}`,
  removeLabel: (name: string) => `Remove linked Farmer account ${name}`,
  clearedOnBarangayChange: (name: string) =>
    `Barangay changed, so the linked Farmer account ${name} was removed. Search again in the new barangay if needed.`,
  linkedHeading: 'Linked Farmer account',
  reviewLabel: 'Registered Farmer account',
  rejectedNote: 'Report sent. Office needs to link the Farmer account.',
  linkedNote: 'Report sent. Farmer account linked.',
  unconfirmedNote: 'Report sent. We could not confirm the Farmer account link; the office can check it.',
  notRecordedNote: "Farmer account chosen on this phone. Link status wasn't recorded for reports sent before this update.",
} as const;

/** Office requests for details the inspector skipped on a sent report. */
export const DETAIL_REQUEST_COPY = {
  cardTitle: 'The office asked for details',
  cardAction: 'Add details',
  sheetTitle: (referenceCode: string | null) =>
    referenceCode ? `Add details for ${referenceCode}` : 'Add details',
  attentionTitle: (count: number) =>
    `Office needs ${count} ${count === 1 ? 'detail' : 'details'}`,
  attentionMeta: 'Add details',
  /** Lower-case names for the one-line summaries. */
  fieldNames: {
    sugarcane_variety: 'variety',
    crop_age: 'crop age',
    cane_class: 'cane class',
  },
  fieldLabels: {
    sugarcane_variety: 'Sugarcane variety',
    crop_age: 'Crop age',
    cane_class: 'Cane class',
  },
  fieldDefinitions: {
    sugarcane_variety: 'The planted variety.',
    crop_age: 'How old the crop is.',
    cane_class: 'Plant cane or ratoon.',
  },
  fieldHints: {
    sugarcane_variety: 'For example Phil 2000, if the planter knows it.',
    crop_age: 'For example 7 months.',
    cane_class: 'For example Ratoon, if known.',
  },
  fieldPlaceholders: {
    sugarcane_variety: 'e.g. Phil 2000',
    crop_age: 'e.g. 7 months',
    cane_class: 'e.g. Ratoon',
  },
  unknownToggle: "Planter doesn't know",
  unknownAnswer: "Planter doesn't know",
  missingError: "Type an answer, or choose “Planter doesn't know”.",
  tooLongError: 'Keep this to 100 characters or fewer.',
  submit: 'Send to office',
  submitting: 'Saving...',
  savedNote: "Saved on this phone. Sends when you're online.",
  saveFailed: 'These details could not be saved on this phone. Try again.',
  sentNote: 'The office has your answer.',
  noLongerNeeded: 'The office no longer needs this',
  noLongerNeededNote: 'Your answers stay saved on this phone.',
  unavailable: 'This request is no longer on this phone.',
} as const;

export const FIELD_VALIDATION_UNAVAILABLE =
  `${NAMING.visits} need an active inspector assignment to the pilot district. Ask your office to check your account.`;

/** Manual-map picker wording that is not shared with the survey map. */
export const MANUAL_MAP_COPY = {
  locateFailed: 'Could not get your location. Check that Location is on and allowed, then try again.',
  loading: 'Map tiles are loading. Place a pin once a map area is visible.',
  offlineBadge: 'Offline',
  onlineNoReference: 'Map unavailable here. Pan to a saved area before placing a new pin.',
  offlineNothingSaved: 'Offline: no saved map here',
  offlineNothingSavedHint:
    'Offline: no map is saved for this area. You can still pin a location, or pan to an area you saved earlier.',
  offlinePartial:
    'Offline: showing map areas saved on this phone. Blank areas are not saved. You can still pin a location.',
  partialRecovery: 'Some map areas are unavailable. Saved areas remain visible.',
} as const;

export const FIELD_SURVEY_COPY = {
  // Truckload cross-check (inspector only). Tonnes and truckloads only: no peso figure appears on the phone.
  caneEstimate: (tonnes: string, truckloads: string, yieldPerHa: string) => `About ${tonnes} t of cane (≈ ${truckloads} truckloads) at ${yieldPerHa} t/ha.`,
  farmerTruckloadsLabel: 'Planter says this plot usually fills',
  farmerTruckloadsUnit: 'truckloads',
  farmerTruckloadsEmpty: 'Not asked',
  farmerTruckloadsSkip: 'Skip',
  farmerTruckloadsLess: 'Fewer truckloads',
  farmerTruckloadsMore: 'More truckloads',
  farmerTruckloadsValue: (count: number) => `Planter says ${count} ${count === 1 ? 'truckload' : 'truckloads'}`,
  farmerTruckloadsHelp: 'Optional. Ask the planter; this is their own figure and is not weighed.',
  farmerTruckloadsCheck: 'Check the plot outline matches the field',
  linkTitle: 'Affected area (optional)',
  linkHelp: 'Walk or draw the plot on a map. The area and % affected fill in for you.',
  linkOutsidePlot: 'This report\'s location is outside the field map. Check it is the right field before you send.',
  measuredBeforeTitle: 'You measured this field before',
  measuredBeforeBody: (name: string | null, hectares: string) => `${name ?? 'Earlier map'} · ${hectares} ha. Reuse its plot outline and draw today's affected areas, or walk the plot again.`,
  measuredBeforeUse: 'Use that plot',
  measuredBeforeWalk: 'Walk it again',
  officeMapTitle: 'Field map for this case',
  officeMapSummary: (name: string, hectares: string, inspector: string) => `${name} · ${hectares} ha plot · measured by ${inspector}`,
  officeMapHelp: 'Start from this outline to skip walking the plot again. You draw today\'s affected areas yourself.',
  officeMapUse: 'Start from this outline',
  outlineTitle: 'Start from an earlier outline',
  outlineHelp: 'Reuse the plot edge of a field you measured before. You draw today\'s affected areas yourself.',
  outlineUse: (name: string | null, hectares: string) => `${name ?? 'Earlier map'} · ${hectares} ha`,
  outlineFetchFailed: 'The field map for this case could not be loaded. Measure the plot instead.',
  outlineUsed: 'Started from an earlier outline. Check it matches the field, then draw the affected areas.',
  fieldNameLabel: 'Field name (optional)',
  fieldNameHint: 'The office shows this instead of a number.',
  fieldNamePlaceholder: 'For example, North lot',
  manualTitle: 'Type the numbers instead',
  manualEmpty: 'Leave blank if not measured',
  manualSummary: (hectares: string | null, percent: string | null) =>
    `${hectares === null ? 'Area not measured' : `${hectares} ha`} · ${percent === null ? '% not measured' : `${percent}% affected`}`,
  manualAreaLabel: 'Affected area (ha)',
  manualAreaExample: 'For example 0.5. Enter 0 only if you checked and found none. A comma works too: 0,5.',
  manualPortionLabel: 'Affected portion (%)',
  manualPortionExample: 'Your best estimate, for example 30.',
  linkNone: 'Not measured on a map',
  linkEmpty: 'Not measured on a map',
  linkAttached: 'Measured on map',
  linkPlotLabel: 'Total plot',
  linkAffectedLabel: 'Affected ground',
  linkPortionLabel: '% of plot',
  notMeasured: 'Not measured',
  // Shown to two decimals, or all four below 0.01 ha so a small patch never reads as 0; the report keeps the exact figure.
  readoutHectares: (hectares: number) => `${hectares >= 0.01 ? Number(hectares.toFixed(2)) : hectares} ha`,
  readoutPercent: (percent: number, positiveArea = false) =>
    percent === 0
      ? (positiveArea ? '<0.01%' : '0%')
      : percent > 0 && percent < 0.01
        ? '<0.01%'
        : `${Number(percent.toFixed(2))}%`,
  noAffectedFoundAction: 'No affected area found — 0 ha / 0%',
  noAffectedFoundBody: 'Tap only if you checked the plot and found nothing affected. Leave it off if you did not check: it then stays Not measured.',
  noAffectedFoundConfirmed: 'Confirmed: you checked and found no affected area. This will read 0 ha and 0%.',
  noAffectedFoundReadout: 'No affected area found (0 ha · 0%)',
  qualityAffectedNotMeasured: 'Affected area: Not measured',
  linkAttach: 'Use',
  linkSavedTitle: 'Use a map saved on this phone',
  linkSavedSummary: (count: number) => `${count} saved ${count === 1 ? 'map' : 'maps'}`,
  linkRemove: 'Remove map measurement',
  linkOpen: 'Edit map measurement',
  linkMeasure: 'Measure on map',
  linkMissing: 'The map measurement is no longer saved on this phone. Remove it or measure again.',
  linkAreaOpen: 'The affected area on this map is not closed yet. Open the map and tap Finish area.',
  linkUnfinished: 'The map is not finished yet. Open it to finish the plot, or remove it.',
  linkFilled: (plotHectares: string, affectedHectares: string | null, percent: string | null) =>
    affectedHectares === null
      ? `Filled from your map: ${plotHectares} ha plot. Affected area not measured.`
      : `Filled from your map: ${plotHectares} ha plot, ${affectedHectares} ha affected${percent === null ? '' : ` (${percent.endsWith('%') ? percent : `${percent}%`})`}.`,
  linkOption: (district: string, hectares: string, status: string) => `${district} · ${hectares} ha · ${status}`,
  reportDone: 'Use in report',
  reportUnfinished: 'Add at least 3 plot points and finish any affected area to use this map.',
  unavailable: 'Field maps need an active inspector assignment to the pilot district. Ask your office to check your account.',
  title: 'Measure a field map',
  newSurvey: 'Start a new field map',
  startNewBoundaryAfterRejection: 'Start a new field map with a fresh identity',
  surveyIdentityRejected: 'This field map identity was rejected. Start a new field map with a fresh identity before sending again.',
  resumedSurvey: 'Resumed your saved field map draft on this device.',
  intro: 'Draw the plot outline on the map or walk it with GPS. Your points and area stay on this device until you sync while signed in.',
  districtMissing: 'Your account has no district yet, so this field map cannot be sent. Ask your office to check your account.',
  modeWalk: 'Walk',
  modeTap: 'Tap',
  more: 'More',
  moreOpen: 'Hide more',
  mapHeading: 'Field map',
  mapHelp: 'Choose a plot or affected-area boundary, then tap to add points. Drag a dot to move it, tap a dot to select it, and tap a + on an edge to add a point between two others. Map drawing also works without tiles.',
  plotBoundary: 'Whole plot',
  affectedAreaBoundary: 'Affected area',
  finishAffectedArea: 'Finish area',
  dividePlot: 'Divide plot',
  wholePlotAffected: 'Whole plot (100%)',
  divideAddCut: 'Add cut',
  divideClearCuts: 'Clear',
  divideCancel: 'Cancel',
  divideApply: (count: number) => (count > 0 ? `Apply (${count})` : 'Apply'),
  divideAddAtCenter: 'Cut at +',
  divideAddAtCenterLabel: 'Place a divide-line point where the cross is in the middle of the map',
  divideStarted: 'Tap two points across the plot (or tap Cut at +) to slice it.',
  divideSecondPoint: 'Tap a second point across the plot to finish the cut line.',
  divideAddCutPrompt: 'Tap two points across the plot to add another divide line.',
  dividePiecesReady: (count: number) => `Split into ${count} portions. Tap shaded regions to select affected areas.`,
  divideApplied: (count: number) => `Added ${count} subdivided ${count === 1 ? 'portion' : 'portions'} to affected areas.`,
  divideAlreadyApplied: 'Selected portions are already marked affected.',
  divideCloseOpenFirst: 'Finish or undo your open affected area before dividing the plot.',
  dividePieceChip: (id: string, percent: number, sqm: number, selected: boolean) =>
    `Portion ${id}, ${percent.toFixed(1)}% (${Math.round(sqm).toLocaleString()} m²), ${selected ? 'selected' : 'not selected'}`,
  divideBendHandle: (cutNumber: number, segmentNumber: number) =>
    `Add bend point on divide line ${cutNumber}, segment ${segmentNumber}`,
  divideCutHandle: (cutNumber: number, pointNumber: number) =>
    `Divide line ${cutNumber} point ${pointNumber}. Drag to adjust cut.`,
  wholePlotMarked: 'Whole plot marked affected (100.0%).',
  wholePlotReplaced: 'Whole plot marked affected (100.0%). Tap Undo to restore previous areas.',
  wholePlotAlreadyMarked: 'Whole plot is already marked affected (100.0%).',
  affectedAreas: 'Affected areas',
  removeAffectedAreaNumber: (number: number) => `Remove affected area ${number}`,
  affectedAreaChip: (number: number, sqm: number) => `Area ${number} · ${Math.round(sqm).toLocaleString()} m²`,
  affectedOutsidePlot: 'The affected area must stay inside the plot boundary.',
  unfinishedAffectedArea: 'Finish or clear the affected-area boundary before syncing.',
  mapAccessibility: 'Tap to add or move a boundary vertex',
  pointHandle: (number: number, quality: string) => `Boundary point ${number}, ${quality}. Drag to move, tap to select.`,
  insertHandle: (number: number) => `Add a point after point ${number}`,
  myLocation: 'My location',
  expandMap: 'Show the map full screen',
  collapseMap: 'Leave full screen map',
  expandedDone: 'Done',
  addAtCenter: 'Add at +',
  moveToCenter: 'Move to +',
  addAtCenterLabel: 'Add a point where the cross is in the middle of the map',
  moreDetails: 'GPS point, point list and quality',
  myLocationBusy: 'Finding you…',
  mapTileError: 'Some map tiles are missing. Drawing still works.',
  mapAttribution: '© OpenStreetMap contributors',
  offlineMap: 'No saved map offline. Drawing still works.',
  offlineMapSaved: 'Offline: showing the saved map. Drawing still works.',
  drawMode: 'Draw boundary',
  addGpsPoint: 'Capture GPS point',
  capturingGps: 'Getting GPS…',
  walkStart: 'Walk',
  walkStop: 'Stop walking',
  walkResume: 'Resume walk',
  walkHudAccuracy: 'GPS',
  walkHudPoints: 'Points',
  walkHudWalked: 'Walked',
  walkHudToStart: 'To start',
  walkRecenter: 'Follow me again',
  walkLocking: 'Getting a GPS lock. Stand at your starting corner and wait for the GPS reading to reach ±10 m, then start walking.',
  walkMarkCorner: 'Mark corner',
  walkCornerMarked: 'Corner marked.',
  walkNoCornerFix: 'No good GPS reading in the last few seconds. Wait for GPS within ±10 m, then mark the corner again.',
  walkBackAtStart: 'Back at the start. Tap Finish to close the boundary, or keep walking.',
  walkFinish: 'Finish',
  walkInterrupted: (count: number) => `Walk paused because CaneGuard left the screen. ${count} ${count === 1 ? 'point' : 'points'} kept. Tap Resume walk to carry on.`,
  walkGuideTitle: 'Your first walk',
  walkGuideSteps: [
    'Stand on a corner of the field.',
    'Wait until GPS reads ±10 m or better.',
    'Walk the edge. A point is added about every 8 m.',
    'Tap Mark corner at each corner.',
    'Come back to the start and tap Finish.',
  ],
  walkTidied: (count: number) => ` Tidied ${count} extra ${count === 1 ? 'point' : 'points'} on straight edges. Undo brings them back.`,
  walkFinished: (count: number) => `Walk finished. ${count} ${count === 1 ? 'point' : 'points'} added; the boundary closes back to the start.`,
  walkActive: 'Walking: a point is added about every 8 m once GPS is within ±10 m. Keep the phone out in the open and stop at the starting corner.',
  walkWeakSignal: 'Waiting for a stronger GPS signal (within ±10 m). Move to open sky and keep walking.',
  affectedAreaStillOpen: 'The affected area is not closed yet, so it is not measured. Tap Finish area below.',
  affectedAreaClosed: 'Affected area closed and measured.',
  affectedAreaTooFewToClose: 'Walk stopped with fewer than 3 affected-area points. Add points or walk the affected area again, then tap Finish area.',
  plotRequiredForAffected: 'Complete the whole plot first (at least 3 points) before finishing an affected area.',
  completedPlotAffectedTitle: 'Measure affected areas on this plot',
  completedPlotAffectedBody: (hectares: string) =>
    `Starts a new draft keeping your ${hectares} ha plot outline intact, without changing the saved record.`,
  completedPlotAffectedAction: 'Measure affected area from this plot',
  completedPlotAffectedStarted: 'Kept your plot outline in a new draft. Tap or walk the affected area now.',
  affectedAreaOpenOnReport: 'The affected area on the map is not closed, so nothing was filled in from it. Open the map and tap Finish area.',
  affectedAreaOutsidePlot: (count: number, meters: number) =>
    `${count} ${count === 1 ? 'point is' : 'points are'} up to ${Math.max(1, Math.round(meters))} m outside the plot. Move ${count === 1 ? 'it' : 'them'} inside the plot, or walk the area again.`,
  walkAreaClosed: ' The affected area is closed and measured.',
  walkStopped: (count: number) => `Stopped walking. ${count} ${count === 1 ? 'point' : 'points'} added.`,
  walkStarting: 'Starting walk… allow location access if asked.',
  walkPermissionDenied: 'Location permission is off, so walking did not start. Allow location for CaneGuard in Settings, or tap points on the map.',
  walkServicesDisabled: 'Device location is off, so walking did not start. Turn on Location and tap Walk again.',
  walkUnavailable: 'Could not start GPS, so walking did not start. Try again, or tap points on the map.',
  walkLost: 'GPS stopped reporting, so walking stopped. Your points so far are kept.',
  undo: 'Undo',
  removeSelected: 'Remove',
  pointsHeading: 'Boundary points',
  selectPoint: (number: number) => `Select boundary point ${number} to move or remove it`,
  gps: 'GPS',
  map: 'Map',
  accuracy: 'Accuracy',
  accuracyUnknown: 'Accuracy unknown',
  gpsAccuracyUnknown: 'GPS point saved; device accuracy was not reported.',
  gpsAccuracyWeak: (meters: number) => `GPS accuracy is about ±${meters.toFixed(1)} m. Review this point before syncing.`,
  gpsPermissionDenied: 'Location permission is off. You can continue by drawing on the map.',
  gpsDisabled: 'Turn on device location to capture a GPS point. Your draft is unchanged.',
  gpsUnavailable: 'Could not read a GPS point. Your draft is unchanged.',
  gpsCaptureCancelled: 'The field map changed during the GPS reading. Your draft is unchanged.',
  boundaryQualityTitle: 'Boundary Quality',
  qualityPlotArea: 'Plot area',
  qualityPoints: 'Boundary points',
  qualityAffected: (sqm: number, percent: number) =>
    `${Math.round(sqm).toLocaleString()} m² affected (${percent > 0 && percent < 0.01 ? '<0.01%' : percent > 0 && percent < 0.1 ? `${percent.toFixed(2)}%` : `${percent.toFixed(1)}%`})`,
  qualityState: { good: 'GPS: Good', acceptable: 'GPS: Acceptable', low_accuracy: 'GPS: Low accuracy', drawn_on_map: 'Drawn on map' },
  pointQuality: { map: 'placed on the map', good: 'GPS good', acceptable: 'GPS acceptable', weak: 'GPS weak', unknown: 'GPS accuracy unknown' },
  toolState: {
    idle: 'Drawing is locked',
    'plot.add': 'Plot: tap the map to add a point',
    'plot.move': 'Plot: tap the map or drag the point to move it',
    'affected.add': 'Affected area: tap the map to add points',
    'affected.closable': 'Affected area: add more points or finish it',
    'affected.move': 'Affected area: tap the map or drag the point to move it',
    'divide.draw': 'Divide plot: tap two points across the plot to slice it',
    'divide.select': 'Divide plot: tap shaded portions to select affected areas',
  },
  validity: {
    too_few_points: 'Add at least three boundary points.',
    too_many_points: 'This boundary has too many points to validate.',
    invalid_point: 'A boundary point is outside valid coordinates.',
    crosses_itself: 'The boundary crosses itself. Move or remove a point at the red edge.',
    no_area: 'The boundary has no measurable area. Move or remove a point.',
    affected_outside: 'An affected area is outside the plot. Move it inside the plot or remove it.',
  },
  moveRefused: 'That move would break the affected area, so the point stayed where it was.',
  qualityWorst: (point: number, meters: number | null) => meters === null
    ? `Worst point: ${point} · accuracy unknown`
    : `Worst point: ${point} · ±${meters.toFixed(1)} m`,
  recapturePoint: (point: number) => `Recapture point ${point}`,
  tapToDraw: 'Tap the map to add points. Drag a dot to move it.',
  savingOffline: 'Saving field map draft…',
  unsavedChanges: 'Changes not saved yet.',
  saveRetry: 'Try again',
  saveFailed: 'The field map could not be saved. Your previous draft is unchanged.',
  close: 'Close',
  myBoundariesTitle: 'My field maps',
  myBoundariesLink: 'Saved plot maps',
  myBoundariesLinkDescription: 'Maps measured from field reports on this phone',
  myBoundariesSubtitle: 'Field maps saved on this phone',
  myBoundariesEmptyTitle: 'No field maps yet',
  myBoundariesEmptyBody: 'Maps you measure from a field report are listed here, newest first.',
  myBoundariesOpen: 'Open',
  myBoundariesView: 'View',
  myBoundariesDelete: 'Delete',
  myBoundariesNoPoints: 'No points yet',
  myBoundariesLoadFailed: 'Your field maps could not be read from this phone.',
  myBoundariesDeleteTitle: 'Delete this field map?',
  myBoundariesDeleteBody: 'It is removed from this phone and cannot be recovered. A report that links to it will say the field map is no longer saved.',
  myBoundariesDeleteFailed: 'This field map could not be deleted.',
  myBoundariesRowOpenLabel: (summary: string) => `Open field map ${summary}`,
  myBoundariesRowDeleteLabel: (summary: string) => `Delete field map ${summary}`,
} as const;

/** One label and one "what to do" line per stored boundary state (see boundaryState). */
export const BOUNDARY_STATE_COPY = {
  draft: { label: 'Draft', hint: 'Not sent yet. Open it to keep drawing, then save and sync.' },
  waiting_to_send: { label: 'Waiting to send', hint: 'Saved. It sends on its own when you are online.' },
  sending: { label: 'Sending', hint: 'Sending to the office now.' },
  sent: { label: 'Sent', hint: 'The office has this field map.' },
  will_retry: { label: 'Will retry', hint: 'The office could not be reached. It tries again on its own.' },
  needs_fix: { label: 'Needs a fix', hint: 'The office needs a correction. Open it, fix the points, then sync again.' },
  identity_rejected: { label: 'Start again', hint: 'The office will not take this one. Measure the field map again as a new field map.' },
  damaged: { label: 'Start again', hint: 'This saved field map is damaged on this phone. Measure it again as a new field map.' },
  refused: { label: 'Not sent', hint: 'The office did not accept it. Open it and press Save and sync to try again, or ask the office to check your account.' },
} as const;

/** What the office decided about a map the inspector sent; shown beside its sending state. */
export const OFFICE_VERDICT_COPY = {
  confirmed: { label: 'Office confirmed', hint: 'The office confirmed this map for its case.' },
  wrong_field: { label: 'Wrong field', hint: 'The office linked a different map to this case. Measure the right field again if you are asked to.' },
  pending: { label: 'Waiting for office', hint: 'The office has not reviewed this map yet.' },
} as const;

/** A map used on several cases that the office did not decide the same way on each (M4). */
export const OFFICE_CASE_DECISION_COPY = {
  mixedLabel: 'Decided differently',
  replacedOn: (n: number) => `Replaced on ${n} ${n === 1 ? 'case' : 'cases'}`,
  confirmedOn: (n: number) => `Confirmed on ${n} ${n === 1 ? 'case' : 'cases'}`,
  waitingOn: (n: number) => `Waiting on ${n} ${n === 1 ? 'case' : 'cases'}`,
  historyTitle: 'Decision by case',
  historySummary: (n: number) => `${n} ${n === 1 ? 'case' : 'cases'}`,
  caseName: (n: number) => `Case ${n}`,
  entry: {
    confirmed: 'Confirmed',
    wrong_field: 'Replaced',
    pending: 'Waiting for office',
  },
  decidedAt: (when: string) => `Decided ${when}`,
} as const;

/** One line per boundary screen mode; the status strip shows exactly one of them. */
export const FIELD_SURVEY_MODE_COPY = {
  loading: 'Opening your field map…',
  waiting_to_start: 'The field map linked to this report is not on this phone. Start a new field map to measure it again.',
  drawing_new: FIELD_SURVEY_COPY.tapToDraw,
  drawing_resumed: FIELD_SURVEY_COPY.resumedSurvey,
  fixing: 'The office needs a correction. Fix the points or the messages below, then sync again.',
  sending: BOUNDARY_STATE_COPY.sending.hint,
  waiting_to_send: 'Saved on this phone. Not sent yet: it sends when you are online, or press Save and sync to try again.',
  sent: BOUNDARY_STATE_COPY.sent.hint,
  identity_rejected: FIELD_SURVEY_COPY.surveyIdentityRejected,
} as const;

/** Offline readiness (D01) — calm status for offline work on any phone. */
export const OFFLINE_READINESS_COPY = {
  readyTitle: 'Ready for offline work',
  notReadyTitle: 'Not ready for offline work',
  explanation:
    'Your account stays signed in offline on this phone — no biometrics required. CaneGuard never stores your password and still honors server revocation when you reconnect.',
  loginReadyNote:
    'Works offline after sign-in. Sign in once while online — no biometrics needed to keep working in the field.',
  zeroVisitsDetail:
    '0 office visits assigned — you can still scan and file field reports offline.',
} as const;

/**
 * The one reader of the offline-unlock wording. `FARMER_COPY[language].unlock`
 * owns every string; this only picks the per-capability variant (device PIN
 * fallback when no strong biometric exists, biometric otherwise). Surfaces
 * that are not farmer-language pass nothing and get English.
 */
export function getOfflineUnlockCopy(
  strongBiometricsAvailable: boolean | null | undefined,
  deviceCredentialAvailable = false,
  language: FarmerLanguage = 'en',
) {
  const unlock = FARMER_COPY[language].unlock;
  return strongBiometricsAvailable === false && deviceCredentialAvailable
    ? unlock.deviceCredential
    : unlock.biometric;
}

/** NET-3: shown when a record cannot be finished because the offline access window has closed. */
export const AUTHORING_WINDOW_COPY = {
  ended:
    'Your offline access window ended. Your saved work is safe. Connect to the internet so your office can confirm your access, then finish this.',
} as const;

/**
 * NET-3: the one missing step named when this device is not ready for offline
 * work. Keys are the `MissingStep` values from the session domain.
 */
export const MISSING_STEP_COPY = {
  'sign-in': 'Sign in again while you are online.',
  'turn-on-biometric': 'Turn on protected unlock in Account security.',
  'confirm-access':
    'Connect to the internet so your office can confirm your access. Your saved work is safe.',
  'wait-for-check': 'Checking your inspector access…',
  'ask-office': 'Your access changed. Ask your office to restore it. Your saved work is safe.',
  'download-visits': 'Download your visits while you are online.',
} as const;

export function getMissingStepCopy(
  step: keyof typeof MISSING_STEP_COPY,
  unlockCopy: { readinessTurnOn: string },
): string {
  return step === 'turn-on-biometric'
    ? unlockCopy.readinessTurnOn
    : MISSING_STEP_COPY[step];
}

/** Quiet Home readiness fallback line for inspectors. */
export const READY_FOR_FIELD_COPY = {
  homeLineOther: 'Not ready for offline work. Check your visits and sign-in.',
} as const;

/** Floating office-updates pill on Home. */
export function officeUpdatesPillLabel(count: number): string {
  return `${count} office ${count === 1 ? 'update' : 'updates'}`;
}

export const OFFICE_UPDATES_OPEN_LABEL = 'Open office updates';

export const OFFICE_UPDATES_DISMISS_LABEL = 'Hide office updates for now';

/** Floating office-updates panel. */
export const OFFICE_UPDATES_PANEL_CLOSE_LABEL = 'Close office updates';

export const OFFICE_UPDATES_MARKED_READ = 'Updates marked as read';
export const OFFICE_UPDATE_STILL_OPENING = 'Still getting this update ready. Try again in a moment.';
/** Notification whose case is not stored on this phone: say why, point to the web. */
export const OFFICE_UPDATE_NOT_ON_PHONE = 'Not on this phone: open on the web';

/** Assignment card photo block when no case picture is stored on this device. */
export const ASSIGNMENT_PHOTO_PLACEHOLDER = 'No photo';

/** Activity tab, with the unread count when there is one. */
export function activityTabLabel(count: number): string {
  return count > 0 ? `Activity, ${officeUpdatesPillLabel(count)} unread` : 'Activity';
}

/** Field guide — the open reading surface for sugarcane diseases and pests. */
export const FIELD_GUIDE_TITLE = 'Field guide';

export const FIELD_GUIDE_INTRO =
  'Short reading pages for each sugarcane condition, written for recognition, monitoring, sanitation and reporting.';

export const FIELD_GUIDE_ENTRY_TITLE = 'Field guide — diseases and pests';

export const FIELD_GUIDE_SECTION_SIGNS = 'Signs';
export const FIELD_GUIDE_SECTION_WHERE_TO_LOOK = 'Where to look';
export const FIELD_GUIDE_SECTION_IMPACT = 'Why it matters';
export const FIELD_GUIDE_SECTION_PREVENTION = 'Prevention';
export const FIELD_GUIDE_SECTION_MANAGEMENT = 'What you can do';
export const FIELD_GUIDE_SECTION_DETAIL = 'More detail';
export const FIELD_GUIDE_SECTION_SOURCES_AND_CREDITS = 'Sources and photo credits';
export const FIELD_GUIDE_SECTION_SOURCES_AND_CREDITS_SUMMARY =
  'Where this page comes from and who took the photos';

/** The long-form, offline reading page behind every entry. */
export const FIELD_GUIDE_READ_FULL_GUIDE = 'Read the full guide';
export const FIELD_GUIDE_GUIDE_TITLE = 'Full guide';
export const FIELD_GUIDE_GUIDE_SOURCES_TITLE = 'Sources for this guide';
export const FIELD_GUIDE_SCIENTIFIC_NAME_LABEL = 'Scientific name';

/**
 * Gallery disclaimer. Distinct from `DECISION_SUPPORT_DISCLAIMER`, which is
 * phrased for a scan result; the gallery is education, never a diagnosis.
 */
export const FIELD_GUIDE_EDUCATION_DISCLAIMER =
  'This guide is for education. It does not confirm a diagnosis — ask your agriculture officer to confirm what you see.';

/** Source rows. A missing document says so instead of showing a dead link. */
export const FIELD_GUIDE_SOURCE_OPEN_LABEL = 'Read the original source';
export const FIELD_GUIDE_SOURCE_INTERNET_REQUIRED =
  'Opens in your browser. Internet is required.';
export const FIELD_GUIDE_SOURCE_OPEN_FAILED =
  'Could not open the link. The guide still works offline.';
export const FIELD_GUIDE_SOURCE_AWAITING_SUPPLY = 'Not supplied yet';
export const FIELD_GUIDE_SOURCE_AWAITING_SUPPLY_NOTE =
  'The office has requested this document. This page will cite the exact pages once it arrives.';

/** Photo credits. A blank record is labelled, never filled in by guesswork. */
export const FIELD_GUIDE_CREDIT_MISSING =
  'Creator and licence are not recorded for this photo yet.';
export const FIELD_GUIDE_CREDIT_CREATOR_LABEL = 'Photo by';
export const FIELD_GUIDE_CREDIT_LICENSE_LABEL = 'Licence';
export const FIELD_GUIDE_CREDIT_SOURCE_LABEL = 'Original page';

/** Full-screen photo viewer. */
export const FIELD_GUIDE_PHOTO_VIEWER_HINT = 'Pinch to zoom, then drag to move around the photo.';
export const FIELD_GUIDE_PHOTO_VIEWER_RESET = 'Reset zoom';
export const FIELD_GUIDE_PHOTO_VIEWER_CLOSE = 'Close photo';
export const FIELD_GUIDE_PHOTO_VIEWER_MISSING_TITLE = 'Photo not available';
export const FIELD_GUIDE_PHOTO_VIEWER_MISSING_MESSAGE =
  'This photo is not bundled on this device.';
export const FIELD_GUIDE_PHOTO_VIEWER_MISSING_ACTION = 'Back to the entry';

/** Accessible label for a tappable photo thumbnail. */
export function fieldGuidePhotoOpenLabel(caption: string): string {
  return `Open the photo: ${caption}`;
}

/** Per-entry app-capability line. */
export const FIELD_GUIDE_APP_CAN_CHECK = 'The app can check this one';
export const FIELD_GUIDE_APP_CANNOT_CHECK =
  'The app cannot check this one — record it as something you saw';

/** Static label for the app's own observational wording on a model-linked entry. */
export const FIELD_GUIDE_APP_OBSERVATION_LABEL = 'What the app looks for';

export const FIELD_GUIDE_NOT_FOUND_TITLE = 'Entry not found';
export const FIELD_GUIDE_NOT_FOUND_MESSAGE =
  'This field guide entry is not available on this device.';
export const FIELD_GUIDE_NOT_FOUND_ACTION = 'Back to field guide';

/**
 * Field guide chrome in both languages. The English values are the constants
 * above (single-sourced); the Tagalog block is plain words a farmer uses. The
 * guide screens read this through `useOptionalLanguage()` because they are
 * readable with no session. The reading content itself is in
 * `fieldGuideEntryContentTl.ts`.
 */
export type FieldGuideUiCopy = {
  title: string;
  intro: string;
  eyebrow: string;
  categoryHeadings: { healthy: string; disease: string; pest: string };
  sectionSigns: string;
  sectionWhereToLook: string;
  sectionImpact: string;
  sectionPrevention: string;
  sectionManagement: string;
  sectionDetail: string;
  sectionSourcesAndCredits: string;
  sectionSourcesAndCreditsSummary: string;
  readFullGuide: string;
  guideTitle: string;
  guideSourcesTitle: string;
  scientificNameLabel: string;
  disclaimer: string;
  sourceOpenLabel: string;
  sourceInternetRequired: string;
  sourceOpenFailed: string;
  sourceAwaitingSupply: string;
  sourceAwaitingSupplyNote: string;
  creditMissing: string;
  creditCreatorLabel: string;
  creditLicenseLabel: string;
  creditSourceLabel: string;
  photoHint: string;
  photoReset: string;
  photoClose: string;
  photoMissingTitle: string;
  photoMissingMessage: string;
  photoMissingAction: string;
  photoOpenLabel: (caption: string) => string;
  openEntryLabel: (name: string) => string;
  appCanCheck: string;
  appCannotCheck: string;
  appObservationLabel: string;
  notFoundTitle: string;
  notFoundMessage: string;
  notFoundAction: string;
};

export const FIELD_GUIDE_UI: Record<FarmerLanguage, FieldGuideUiCopy> = {
  en: {
    title: FIELD_GUIDE_TITLE,
    intro: FIELD_GUIDE_INTRO,
    eyebrow: 'OBSERVATIONAL GUIDE',
    categoryHeadings: { healthy: 'Baseline', disease: 'Diseases', pest: 'Pests' },
    sectionSigns: FIELD_GUIDE_SECTION_SIGNS,
    sectionWhereToLook: FIELD_GUIDE_SECTION_WHERE_TO_LOOK,
    sectionImpact: FIELD_GUIDE_SECTION_IMPACT,
    sectionPrevention: FIELD_GUIDE_SECTION_PREVENTION,
    sectionManagement: FIELD_GUIDE_SECTION_MANAGEMENT,
    sectionDetail: FIELD_GUIDE_SECTION_DETAIL,
    sectionSourcesAndCredits: FIELD_GUIDE_SECTION_SOURCES_AND_CREDITS,
    sectionSourcesAndCreditsSummary: FIELD_GUIDE_SECTION_SOURCES_AND_CREDITS_SUMMARY,
    readFullGuide: FIELD_GUIDE_READ_FULL_GUIDE,
    guideTitle: FIELD_GUIDE_GUIDE_TITLE,
    guideSourcesTitle: FIELD_GUIDE_GUIDE_SOURCES_TITLE,
    scientificNameLabel: FIELD_GUIDE_SCIENTIFIC_NAME_LABEL,
    disclaimer: FIELD_GUIDE_EDUCATION_DISCLAIMER,
    sourceOpenLabel: FIELD_GUIDE_SOURCE_OPEN_LABEL,
    sourceInternetRequired: FIELD_GUIDE_SOURCE_INTERNET_REQUIRED,
    sourceOpenFailed: FIELD_GUIDE_SOURCE_OPEN_FAILED,
    sourceAwaitingSupply: FIELD_GUIDE_SOURCE_AWAITING_SUPPLY,
    sourceAwaitingSupplyNote: FIELD_GUIDE_SOURCE_AWAITING_SUPPLY_NOTE,
    creditMissing: FIELD_GUIDE_CREDIT_MISSING,
    creditCreatorLabel: FIELD_GUIDE_CREDIT_CREATOR_LABEL,
    creditLicenseLabel: FIELD_GUIDE_CREDIT_LICENSE_LABEL,
    creditSourceLabel: FIELD_GUIDE_CREDIT_SOURCE_LABEL,
    photoHint: FIELD_GUIDE_PHOTO_VIEWER_HINT,
    photoReset: FIELD_GUIDE_PHOTO_VIEWER_RESET,
    photoClose: FIELD_GUIDE_PHOTO_VIEWER_CLOSE,
    photoMissingTitle: FIELD_GUIDE_PHOTO_VIEWER_MISSING_TITLE,
    photoMissingMessage: FIELD_GUIDE_PHOTO_VIEWER_MISSING_MESSAGE,
    photoMissingAction: FIELD_GUIDE_PHOTO_VIEWER_MISSING_ACTION,
    photoOpenLabel: fieldGuidePhotoOpenLabel,
    openEntryLabel: (name) => `Open the ${name} field guide entry`,
    appCanCheck: FIELD_GUIDE_APP_CAN_CHECK,
    appCannotCheck: FIELD_GUIDE_APP_CANNOT_CHECK,
    appObservationLabel: FIELD_GUIDE_APP_OBSERVATION_LABEL,
    notFoundTitle: FIELD_GUIDE_NOT_FOUND_TITLE,
    notFoundMessage: FIELD_GUIDE_NOT_FOUND_MESSAGE,
    notFoundAction: FIELD_GUIDE_NOT_FOUND_ACTION,
  },
  tl: {
    title: 'Gabay sa bukid',
    intro:
      'Maiikling babasahin tungkol sa bawat problema ng tubo: kung paano ito makilala, bantayan, linisin at iulat.',
    eyebrow: 'GABAY SA PAGTINGIN',
    categoryHeadings: { healthy: 'Batayan ng malusog', disease: 'Mga sakit', pest: 'Mga peste' },
    sectionSigns: 'Mga palatandaan',
    sectionWhereToLook: 'Saan titingin',
    sectionImpact: 'Bakit mahalaga',
    sectionPrevention: 'Pag-iwas',
    sectionManagement: 'Ano ang magagawa mo',
    sectionDetail: 'Dagdag na detalye',
    sectionSourcesAndCredits: 'Pinagmulan at kredito ng larawan',
    sectionSourcesAndCreditsSummary: 'Kung saan galing ang pahinang ito at sino ang kumuha ng mga larawan',
    readFullGuide: 'Basahin ang buong gabay',
    guideTitle: 'Buong gabay',
    guideSourcesTitle: 'Mga pinagmulan ng gabay na ito',
    scientificNameLabel: 'Siyentipikong pangalan',
    disclaimer:
      'Pang-edukasyon lang ang gabay na ito. Hindi nito kinukumpirma ang sakit — hilingin sa agriculture officer na kumpirmahin ang nakikita mo.',
    sourceOpenLabel: 'Basahin ang orihinal na pinagmulan',
    sourceInternetRequired: 'Bubukas sa browser. Kailangan ng internet.',
    sourceOpenFailed: 'Hindi mabuksan ang link. Gumagana pa rin ang gabay kahit walang internet.',
    sourceAwaitingSupply: 'Wala pa',
    sourceAwaitingSupplyNote: 'Hiniling na ng opisina ang dokumentong ito.',
    creditMissing: 'Hindi pa naitatala kung sino ang kumuha at ang lisensya ng larawang ito.',
    creditCreatorLabel: 'Kuha ni',
    creditLicenseLabel: 'Lisensya',
    creditSourceLabel: 'Orihinal na pahina',
    photoHint: 'I-pinch para palakihin, saka i-drag para igalaw ang larawan.',
    photoReset: 'I-reset ang zoom',
    photoClose: 'Isara ang larawan',
    photoMissingTitle: 'Walang larawan',
    photoMissingMessage: 'Wala sa telepono mo ang larawang ito.',
    photoMissingAction: 'Bumalik sa pahina',
    photoOpenLabel: (caption) => `Buksan ang larawan: ${caption}`,
    openEntryLabel: (name) => `Buksan ang pahina ng gabay: ${name}`,
    appCanCheck: 'Kaya itong suriin ng app',
    appCannotCheck: 'Hindi ito kayang suriin ng app — itala ito bilang nakita mo',
    appObservationLabel: 'Hinahanap ng app',
    notFoundTitle: 'Walang nahanap na pahina',
    notFoundMessage: 'Wala sa telepono mo ang pahinang ito ng gabay.',
    notFoundAction: 'Bumalik sa gabay sa bukid',
  },
};

/**
 * Home wording: the "Morning Note" sentences, plus the header band and signs
 * strip labels. The sentences are proposals awaiting owner review; the
 * app has no i18n layer, so any Filipino or Tagalog wording is a separate
 * decision. Sync-derived sentences live in `syncStatusCopy.ts`.
 */
export const HOME_NOTE_COPY = {
  allClear: 'All clear.',
  visitsCheckFailed: "Couldn't check your visits.",
  visitsCheckFailedDetail: 'Nothing is lost — they will appear when the check succeeds.',
  visitsCheckPending: 'Checking your visits…',
  nothingDueToday: 'Nothing due today.',
  openNextVisit: 'Open next visit',
  resumeDraft: 'Resume',
  readOfficeUpdate: 'Read office update',
  startScan: 'Start a scan',
  upNext: 'Up next',
  fieldGuideLink: 'Field guide',
  fieldGuideLabel: 'Open the field guide for sugarcane diseases and pests',
  visitsToday: (count: string) => `${count} ${count === 'One' ? 'visit' : 'visits'} today.`,
  visitsOverdue: (count: string) =>
    `${count} ${count === 'One' ? 'visit is' : 'visits are'} overdue.`,
  alsoOverdue: (count: string) => `${count} ${count === 'One' ? 'is' : 'are'} overdue.`,
  officeUpdates: (count: string) =>
    `${count} office ${count === 'One' ? 'update' : 'updates'} to read.`,
  greeting: {
    morning: 'Good morning',
    afternoon: 'Good afternoon',
    evening: 'Good evening',
  },
  offlineChip: 'Offline',
  signsHeading: 'Know the signs',
  referencePhoto: 'Reference photo',
  signPhrases: {
    healthy: 'Even green leaves',
    mosaic: 'Pale green mottling',
    rust: 'Orange pustules beneath',
    smut: 'Dark whip on the shoot',
    rssi: 'Red-striped insects',
  },
} as const;

/** One capability's offline-unlock wording; `FARMER_COPY[language].unlock` owns it. */
export type OfflineUnlockVariantCopy = {
  title: string; on: string; disable: string; disableToast: string;
  enable: string; enabling: string; enableToast: string; enabledMessage: string;
  sessionExpires: (date: string) => string;
  loginButton: string; loginAccessibility: string; loading: string;
  passwordOnlyRestartLimit: string; readySheetBody: string; readySheetSetUp: string;
  readinessTurnOn: string; homeLine: string;
  protectedSessionLabel: string; protectedSessionOff: string;
};

/** Words for selecting and deleting unsent scans and draft reports from a list. */
export interface RecordDeleteCopy {
  select: string;
  cancelSelect: string;
  selectAll: string;
  clearAll: string;
  selectedCount: (count: number) => string;
  deleteSelected: (count: number) => string;
  /** Why a card cannot be ticked, read aloud on the locked card. */
  locked: string;
  /** One line under the list header explaining what can be deleted. */
  hint: string;
  confirmTitle: (count: number) => string;
  confirmMessage: (count: number) => string;
  confirmAction: string;
  cancel: string;
  deleting: string;
  deleted: (count: number) => string;
  partlyDeleted: (deleted: number, refused: number) => string;
  deleteFailed: string;
}

export const RECORD_DELETE_COPY: RecordDeleteCopy = {
  select: 'Select',
  cancelSelect: 'Cancel',
  selectAll: 'Select all',
  clearAll: 'Clear',
  selectedCount: (count) => `${count} selected`,
  deleteSelected: (count) => `Delete (${count})`,
  locked: 'Already sent or waiting to send, so it cannot be deleted',
  hint: 'You can delete scans and unfinished report drafts. Reports that are sent or waiting to send stay.',
  confirmTitle: (count) => (count === 1 ? 'Delete 1 item?' : `Delete ${count} items?`),
  confirmMessage: (count) =>
    `${count === 1 ? 'This removes 1 scan' : `This removes ${count} scans`} from this phone, with their saved photos and any unfinished report drafts and plot maps made from them. Reports already sent to the office are not affected. This cannot be undone.`,
  confirmAction: 'Delete',
  cancel: 'Cancel',
  deleting: 'Deleting…',
  deleted: (count) => (count === 1 ? '1 item deleted' : `${count} items deleted`),
  partlyDeleted: (deleted, refused) =>
    `${deleted} deleted. ${refused} could not be deleted because they were sent or are waiting to send.`,
  deleteFailed: 'Could not delete — please try again',
};

export type FarmerLanguage = 'en' | 'tl';

export type FarmerResultName = 'healthy' | 'mosaic' | 'rust' | 'smut' | 'rssi' | 'unknown';

/**
 * Farmer-facing copy in both supported languages. `FarmerCopyBlock` is the one
 * shared shape for these per-screen blocks, so a string missing from either
 * language fails the type check. Sync status wording is the exception: it is
 * bilingual but single-sourced in
 * `src/features/sync/utils/syncStatusCopy.ts`.
 * Inspector screens and Field Guide entry text stay English. Farmer model
 * decision-support wording lives here. Words such as "Validated", "Confirmed",
 * "Resolved" and "Diagnosis" (and their Tagalog equivalents) never appear in
 * farmer copy; `farmerCopy.test.ts` enforces this for both languages.
 */
export type FarmerCopyBlock = {
  greeting: { morning: string; afternoon: string; evening: string };
  home: {
    headline: string;
    updatesEntry: string;
    updatesEntryUnread: (count: number) => string;
    updatesEntryHint: string;
    offline: string;
    knowSigns: string;
    referencePhoto: string;
    fieldGuideLabel: string;
    signPhrases: { healthy: string; mosaic: string; rust: string; smut: string; rssi: string };
  };
  tabs: { home: string; scan: string; myScans: string; activityWithUpdates: (count: number) => string };
  officeUpdates: {
    pill: (count: number) => string;
    open: string;
    dismiss: string;
    close: string;
    title: string;
    unread: (count: number) => string;
    allRead: string;
    markAllRead: string;
    markAllReadLabel: string;
    loadError: string;
    readError: string;
    partial: string;
    empty: string;
    /** The farmer variant: no visit wording. */
    farmerEmpty: string;
    farmerFilterEmpty: { all: string; advisories: string; unread: string };
    unreadLabel: string;
    notOnPhone: string;
    markedRead: string;
    caseActivity: string;
    recently: string;
    screenTitle: string;
    seeAll: string;
    seeAllLabel: string;
    undo: string;
    undoLabel: string;
    filtersLabel: string;
    filters: { all: string; todo: string; advisories: string; unread: string };
    filterLabel: (label: string, count: number) => string;
    filterEmpty: { all: string; todo: string; advisories: string; unread: string };
    groups: { today: string; yesterday: string; thisWeek: string; older: string };
    relative: {
      justNow: string;
      minutes: (count: number) => string;
      hours: (count: number) => string;
      yesterday: string;
      days: (count: number) => string;
    };
    /** Row actions on a server that can archive and mark unread (Phase 2). */
    markRead: string;
    markUnread: string;
    archive: string;
    archived: string;
    undoArchiveLabel: string;
    cancel: string;
    rowMenuLabel: (title: string) => string;
    rowMenuHint: string;
    moreCount: (count: number) => string;
    moreLabel: (count: number) => string;
    showLess: string;
    showLessLabel: string;
    categories: { action_needed: string; advisory: string; update: string; reminder: string };
    actions: {
      open_assignment: string;
      answer_request: string;
      review_case: string;
      finish_review: string;
      read_answer: string;
      read_advisory: string;
      view_result: string;
      open_weekly_report: string;
      open_inquiry: string;
    };
    /** "Why am I seeing this?" in the row's action sheet. `{reference_code}` is the case code. */
    why: {
      item: string;
      itemLabel: string;
      title: string;
      settings: string;
      settingsLabel: string;
      thisCase: string;
      fallback: { farmer: string; inspector: string };
      inquiryFollowup: { farmer: string; inspector: string };
      reasons: Record<string, { inspector: string; farmer?: string }>;
    };
    /** The quiet "Updated 5m ago" line above the inbox. */
    freshness: {
      justNow: string;
      minutes: (count: number) => string;
      hours: (count: number) => string;
      days: (count: number) => string;
      never: string;
      offline: (time: string) => string;
      offlineNoTime: string;
      failed: (time: string) => string;
      failedNoTime: string;
      retry: string;
      retryLabel: string;
      refreshing: string;
    };
    /** Localized wording for known event types; `{name}` is filled from the notification's params. */
    eventText: Record<string, { title: string; message?: string }>;
  };
  record: {
    title: string;
    loading: string;
    unavailable: string;
    unavailableMessage: string;
    tryAgain: string;
    imageUnavailable: string;
    backLabel: string;
    deleteAction: string;
    deleting: string;
    deleteConfirmTitle: string;
    deleteConfirmMessage: string;
    deleteConfirm: string;
    cancel: string;
    deleteHint: string;
    deleted: string;
    deleteFailed: string;
    imageCleanupFailed: string;
  };
  result: {
    saveFailed: string;
    saved: string;
    discardFailed: string;
    discarded: string;
    recoveryTitle: string;
    recoveryMessage: string;
    recoveryAction: string;
    imageLabel: string;
    closeLabel: string;
    decisionSupport: Record<FarmerResultName, string>;
    aboutTitle: string;
    scoresTitle: string;
    explanations: Record<FarmerResultName, { message: string; description: string }>;
    consistency: Record<'consistent' | 'inconsistent' | 'not-applicable' | 'not-enough-information', { title: string; message: string }>;
    qualityTitle: string;
    qualityIndependence: string;
    qualityWarnings: Record<'low-resolution' | 'too-dark' | 'too-bright' | 'low-contrast', string>;
    headerTitle: string;
    pill: string;
    cautionTitle: string;
    lowConfidence: string;
    cautionNote: string;
    mismatch: string;
    outcomeSaved: string;
    outcomeChoose: string;
    outcomeFailed: string;
    outcomeSavedMessage: string;
    outcomeChooseMessage: string;
    scanAgain: string;
    whyTitle: string;
    moreActions: string;
    fieldGuide: string;
    cancelScan: string;
    openSaved: string;
    cancelTitle: string;
    cancelMessage: string;
    keepDraft: string;
    discardDraft: string;
  };
  actions: {
    startScan: string;
    fieldGuide: string;
    openSettings: string;
  };
  settings: { languageLabel: string; languageDescription: string; english: string; tagalog: string };
  settingsScreen: {
    title: string; displaySection: string; darkMode: string; darkModeDescription: string;
    fieldGuideSection: string; fieldGuideTitle: string; fieldGuideDescription: string;
    accountSection: string; fallbackName: string; fallbackAccount: string;
    accountSecurity: string; accountSecurityDescription: string; logout: string;
    logoutAccessibility: string; clearCached: string; clearingCached: string;
    clearCachedAccessibility: string; removeLocal: string; removingLocal: string;
    removeLocalAccessibility: string; aboutSection: string; appName: string; version: string;
    logoutDialogTitle: string; logoutDialogMessage: string; logoutDialogConfirm: string;
    loggingOut: string; signingOutMessage: string; logoutIncomplete: string;
    logoutIncompleteMessage: string; signedOutLocally: string; remoteLogoutMessage: string;
    signedOut: string; clearCachedTitle: string; clearCachedMessage: string; cancel: string;
    clearCachedConfirm: string; cachedCleared: string; cachedClearFailed: string;
    removeLocalTitle: string; removeLocalMessage: string; removeLocalConfirm: string;
    continueLocalRemoval: string; localItemsTitle: string; keepWork: string; deleteLocalItems: string;
    removeLocalBusy: string; removeLocalFailed: string; removeLocalWarning: string;
    removedWithWarnings: string; removed: string;
    localItemsNote: (count: number) => string;
    cachedClearedMessage: (count: number) => string;
    removalCounts: (counts: { reports: number; visits: number; boundaries: number; scans: number; drafts: number; assignments: number; notifications: number; requests?: number; followups?: number; guidance?: number }) => string;
    /** Logout warning: office requests saved on this phone that have not been sent yet. */
    unsentRequestsNote: (count: number) => string;
    localItemsWarning: (count: number) => string;
    localItemsDeletionMessage: (count: number) => string;
  };
  accountSecurityScreen: {
    title: string; subtitle: string; fallbackName: string; fallbackEmail: string; defaultInstallationName: string;
    expiresUnavailable: string; sessionExpiryUnavailable: string;
    biometricAvailable: string; biometricAvailableDeviceCredential: string;
    biometricNotEnrolled: string; biometricUnsupported: string; biometricUnavailable: string;
    offlineAccessTitle: string;
    offlineAccessOn: string;
    offlineAccessGrace: string;
    appLockTitle: string;
    appLockOffDescription: string;
    appLockDeviceBiometricOn: string;
    appLockDeviceCredentialOn: string;
    appLockPinOn: string;
    appLockTurnOff: string;
    appLockTurningOff: string;
    appLockTurnedOffToast: string;
    appLockTurnedOffMessage: string;
    appLockSetPin: string;
    appLockChangePin: string;
    appLockUseDevice: string;
    changePassword: string; changePasswordDescription: string; openChangePassword: string;
    changeEmail: string; changeEmailDescription: (email: string) => string; openChangeEmail: string;
    deviceEnrollment: string; deviceEnrollmentDescription: (name: string) => string;
    openDeviceEnrollment: string; enrollmentSuccess: string;
  };
  accountSecurityForms: {
    common: { close: string; cancel: string; discardTitle: string; discardMessage: string; keepEditing: string; discard: string };
    password: { title: string; currentPassword: string; newPassword: string; submit: string; updating: string; confirmTitle: string; confirmMessage: string; confirm: string; toast: string };
    email: { title: string; newEmail: string; currentPassword: string; confirmPassword: string; submit: string; updating: string; confirmTitle: string; confirmMessage: string; confirm: string; toast: string };
    enrollment: { title: string; name: string; nameHelp: string; namePlaceholder: string; currentPassword: string; confirmPassword: string; submit: string; submitting: string; confirmTitle: string; confirmMessage: string; confirm: string; toast: string };
    disableUnlock: { currentPassword: string; confirmPassword: string; submitting: string };
    appPin: {
      title: string;
      onboardingTitle: string;
      onboardingHint: string;
      pinLabel: string;
      pinPlaceholder: string;
      confirmLabel: string;
      confirmPlaceholder: string;
      mismatchError: string;
      invalidError: string;
      submit: string;
      saving: string;
      skip: string;
      savedToast: string;
      unlockTitle: string;
      unlockSubtitle: string;
      unlockButton: string;
      unlocking: string;
      passwordInstead: string;
    };
  };
  offlineStatus: {
    sectionLabel: string;
    readyTitle: string;
    readyBody: string;
    graceTitle: string;
    graceBody: string;
    graceHomeNotice: string;
    signIn: string;
    signInAccessibility: string;
    signInFailed: string;
    /** Shown on a row that needs the office while the phone is in offline grace. */
    needsSignIn: string;
  };
  /** Offline-unlock wording, the single owner for every unlock surface. */
  unlock: { biometric: OfflineUnlockVariantCopy; deviceCredential: OfflineUnlockVariantCopy };
  notificationDetails: {
    headerTitle: string; headerSubtitle: string; advisoryLabel: string; officeMessageLabel: string;
    openRelated: string; openRelatedAccessibility: string; loading: string; unavailableTitle: string;
    unavailableMessage: string; retry: string; referenceFallback: string; recently: string;
  };
  /** The read-only advice page a farmer opens from an office update. */
  farmerAdvice: {
    headerTitle: string; headerSubtitle: string; adviceLabel: string; updateLabel: string;
    referenceLabel: string; loading: string; unavailableTitle: string; unavailableMessage: string;
    retry: string; backToUpdates: string;
  };
  /** Privacy notice about the office linking a farmer's account to a visit. */
  caseLinkNotice: { title: string; body: string };
  authErrors: {
    generic: string; invalidCredentials: string; emailNotVerified: string; forbiddenRole: string;
    invalidResetLink: string; invalidVerificationLink: string; invalidResponse: string;
    rateLimited: string; registrationDisabled: string; serverUnavailable: string;
    sessionExpired: string; stepUpRequired: string; validationError: string; signInAgain: string;
    signInForBiometric: string; biometricUnavailable: string; biometricNotEnrolled: string;
    biometricCancelled: string; biometricVerificationFailed: string; biometricEnableFailed: string;
    biometricRevokeWarning: string; secureStorageUnavailable: string;
    appLockUpdateFailed: string; appPinSaveFailed: string; appPinUnavailable: string;
    appPinLockedOut: string; appPinInvalid: string; appPinUnlockFailed: string;
  };
  imagePreview: {
    title: string; noImageTitle: string; noImageMessage: string; chooseImage: string;
    camera: string; gallery: string; dimensionsUnavailable: string; pixels: string;
    imageAccessibility: (source: string) => string; loadingImage: string; loading: string;
    imageUnavailable: string; imageLoadFailed: string; source: string; size: string;
    checkingNotice: string; replaceSection: string; replaceSummary: string;
    replacementHelp: string; replaceShow: string; replaceHide: string; expandedSummary: string;
    replaceCameraAccessibility: string; replaceCamera: string;
    replaceGalleryAccessibility: string; replaceGallery: string;
    replacementSelected: string; imageReplaced: string;
    permissionCanAsk: string; permissionBlocked: string; pickerFailedCamera: string;
    pickerFailedGallery: string; invalidImage: string; unsupportedImage: string;
    preparingResult: string; checkingImage: string; preparingImage: string;
    modelLoading: string; modelError: string; analysisComplete: string;
    imageReady: string; analysisWaiting: string; analysisFailed: string;
    statusIdle: string; statusImageSelected: string; statusPreprocessing: string;
    statusAnalyzing: string; statusPreparingResult: string; statusCompleted: string; statusError: string;
    imagePreparationFailed: string; cancelAccessibility: string;
    cancel: string; startNew: string; viewResultAccessibility: string; viewResult: string;
    analyzeAccessibility: string; analyzing: string; prepareImage: string; analyze: string;
    retrySetupAccessibility: string; retrySetup: string; cancelTitle: string;
    cancelMessage: string; keepDraft: string; discardDraft: string;
    proceedAnyway: string; proceedAnywayHint: string; usedAnywayNotice: string;
  };
  /** Step 2 of a scan: the "which picture looks like your plant" screen, in plain words. */
  checklist: {
    title: string; question: string; questionHint: string; questionLocked: string;
    checking: string; yourPhoto: string;
    continue: string; continueWaiting: string; continueNeedsChoice: string;
    continueAccessibility: string; cancelAccessibility: string;
    pictureNames: Record<'mosaic' | 'rust' | 'smut' | 'rssi' | 'none' | 'something-else' | 'unable-to-tell', string>;
    optionLabels: Record<'mosaic' | 'rust' | 'smut' | 'rssi' | 'none' | 'something-else' | 'unable-to-tell', string>;
    states: Record<
      | 'no-photo' | 'checking-photo' | 'photo-rejected' | 'waiting-model' | 'checking-sugarcane'
      | 'not-sugarcane' | 'photo-unusable' | 'model-failed' | 'check-failed' | 'analysing'
      | 'result' | 'result-doubtful',
      { title: string; detail: string }
    >;
    qualityWarnings: Record<'low-resolution' | 'too-dark' | 'too-bright' | 'low-contrast', string>;
    failedTitle: string; failedHint: string; tryAgain: string; goHome: string;
    discardAccessibility: string;
    notSugarcaneTitle: string; notSugarcaneBody: string; notSugarcaneTip: string;
    notSugarcaneHint: string; notSugarcaneUseAnyway: string;
    keptToast: string; keepFailedToast: string; discardFailedToast: string; discardedToast: string;
  };
  scanScreen: {
    title: string;
    intro: string;
    errorTitle: string;
    photoNotUsable: string;
    recoveryUnverified: string;
    recoveryFailed: string;
    deviceSettingsFailed: string;
    permissionCanAsk: string;
    permissionBlocked: string;
    cameraFailed: string;
    galleryFailed: string;
    invalidImage: string;
    unsupportedImage: string;
    savingDraft: string;
    savedDraftTimed: (time: string) => string;
    savedDraft: string;
    failedDraft: string;
    idleDraft: string;
    cameraBusy: string;
    takePhoto: string;
    galleryBusy: string;
    chooseFromDevice: string;
    cancelTitle: string;
    cancelMessage: string;
    keepDraft: string;
    discardDraft: string;
    selectedImage: string;
    imageSelected: string;
    selectedImageHelp: string;
    checkingImage: string;
    checkingRecovery: string;
    noImage: string;
    photoTip: string;
    cameraSettings: string;
    tryCamera: string;
    takeAnother: string;
    replaceImage: string;
    chooseAnother: string;
    clearAndStart: string;
    startNew: string;
    photoGuide: string;
    guideFocus: string;
    guideLighting: string;
    guideSubject: string;
    returnPreview: string;
    resumeSaved: string;
    viewSelected: string;
    captureAccessibility: string;
    galleryAccessibility: string;
    draftNotSaved: string;
    draftKept: string;
    draftDiscarded: string;
  };
  resultUncertain: {
    title: string;
    intro: string;
    stepCloser: string;
    stepLight: string;
    stepLeafInView: string;
    stepCompare: string;
    retakePhoto: string;
    reviewSigns: string;
    closestMatchLabel: string;
  };
  checkAgain: {
    action: string;
    actionHint: string;
    historyHeading: string;
    firstCheck: string;
    thisCheck: string;
    compareHeading: string;
    firstPhoto: string;
    newPhoto: string;
    firstPhotoUnavailable: string;
    possibleCondition: string;
    compareNotice: string;
    noteLabel: string;
    notePlaceholder: string;
    saveFollowUp: string;
    savingFollowUp: string;
    retrySaveFollowUp: string;
    followUpSaved: string;
  };
  whatNow: {
    title: string;
    checkSigns: string;
    comparePhotos: string;
    saveScan: string;
    saving: string;
    saved: string;
    checkAgain: string;
  };
  scanCard: {
    title: string;
    photoLabel: string;
    dateLabel: string;
    possibleConditionLabel: string;
    noteLabel: string;
    placeLabel: string;
    placeCardLabel: string;
    placePlaceholder: string;
    aiOnlyLine: string;
    footer: string;
    scanIdLabel: string;
    loading: string;
    loadError: string;
    retryLoad: string;
  };
  myScans: {
    title: string;
    subtitle: string;
    searchLabel: string;
    searchPlaceholder: string;
    filterAll: string;
    stateNeedsChecking: string;
    stateFollowedUp: string;
    stateSaved: string;
    countOne: string;
    countMany: string;
    emptyTitle: string;
    emptyMessage: string;
    openScan: string;
    noMatchTitle: string;
    noMatchMessage: string;
    clearFilters: string;
    loading: string;
    loadError: string;
    retryLoad: string;
    loadMore: string;
    startScan: string;
    deleteRecords: RecordDeleteCopy;
  };
  care: {
    requests: { title: string; empty: string; loading: string; unavailable: string; retry: string; open: string; back: string };
    followup: { respond: string; answer: string; camera: string; gallery: string; remove: string; send: string; cancel: string; queued: string; sent: string; failed: string; saveFailed: string; missingInfo: string; missingPhoto: string; withdrawn: string; rejected: string; unsentResponse: string; roundLabel: string; photoLabel: string; requestedInformation: string; requestedPhoto: string; requestedBoth: string; photoNotSaved: string };
    ask: {
      action: string;
      actionHint: string;
      /** One line on a saved scan: what Check again does and what asking the office does. */
      difference: string;
      title: string;
      reassurance: string;
      willSee: string;
      barangayNeeded: string;
      barangayUnsupported: string;
      landmarkLabel: string;
      landmarkPlaceholder: string;
      concernLabel: string;
      concerns: { spreading: string; changed_since_last: string; new_leaves: string; want_to_be_sure: string };
      send: string;
      sending: string;
      cancel: string;
      saved: string;
      limitReached: string;
      sentNow: string;
      saveFailed: string;
    };
    track: {
      heading: string;
      steps: { sent: string; looking: string; advice: string };
      queued: string;
      limitReached: string;
      sent: string;
      looking: string;
      advice: string;
      officeSays: string;
      replyAdviceLabel: string;
      replyNoteLabel: string;
      failed: string;
      askAgain: string;
      removeUnsent: string;
    };
    /** A later Check again photo added to a request the office already holds. */
    photo: {
      action: string; hint: string; pending: string; sent: string;
      limit: string; closed: string; gone: string; failed: string; addFailed: string;
      retry: string; dismiss: string;
      /** Shown in place of the add action while a final refusal stands for the request. */
      noMoreLimit: string; noMoreClosed: string; noMoreGone: string;
    };
    advisories: {
      heading: string;
      forBarangay: string;
      setBarangay: string;
      setBarangayAction: string;
      /** The saved barangay is not one the office covers yet. */
      unsupportedBarangay: string;
      unsupportedBarangayAction: string;
      /** Phone notifications are not on, so new guidance would not be announced. */
      pushOffEmpty: string;
      pushOffWithGuidance: string;
      pushOffAction: string;
      empty: string;
      open: string;
      close: string;
      refresh: string;
      refreshing: string;
      updatedAt: (when: string) => string;
      dates: (published: string, expires: string) => string;
    };
    settings: {
      homeBarangayLabel: string;
      homeBarangayDescription: string;
      homeBarangayNotSet: string;
      homeBarangaySaved: string;
      homeBarangayLocalOnly: string;
      homeBarangayPendingSync: string;
      homeBarangayUnsupported: string;
      homeBarangayInvalid: string;
    };
  };
};

export const FARMER_COPY: Record<FarmerLanguage, FarmerCopyBlock> = {
  en: {
    greeting: {
      morning: 'Good morning',
      afternoon: 'Good afternoon',
      evening: 'Good evening',
    },
    home: {
      headline: 'Check your plants today.',
      updatesEntry: 'Updates from the office',
      updatesEntryUnread: (count) => `${count} new`,
      updatesEntryHint: 'Open advice and review updates',
      offline: 'Offline',
      knowSigns: 'Know the signs',
      referencePhoto: 'Reference photo',
      fieldGuideLabel: 'Open the field guide for sugarcane diseases and pests',
      signPhrases: {
        healthy: 'Even green leaves',
        mosaic: 'Pale green mottling',
        rust: 'Orange pustules beneath',
        smut: 'Dark whip on the shoot',
        rssi: 'Red-striped insects',
      },
    },
    tabs: {
      home: 'Home', scan: 'Scan', myScans: 'My Scans',
      activityWithUpdates: (count) => `My Scans, ${count} unread office ${count === 1 ? 'update' : 'updates'}`,
    },
    officeUpdates: {
      pill: (count) => `${count} office ${count === 1 ? 'update' : 'updates'}`,
      open: 'Open office updates', dismiss: 'Hide office updates for now', close: 'Close office updates',
      title: 'Office updates', unread: (count) => `${count} unread item${count === 1 ? '' : 's'} from the office.`,
      allRead: 'Every office update has been read.', markAllRead: 'Mark all read', markAllReadLabel: 'Mark all office updates as read',
      loadError: 'Office updates could not be loaded.', readError: 'This update could not be marked as read.',
      partial: 'Some office updates could not be loaded.',
      empty: 'Office review results and visits appear here after a refresh.',
      farmerEmpty: 'Advice and review updates from the office appear here.',
      farmerFilterEmpty: {
        all: 'Advice and review updates from the office appear here.',
        advisories: 'No advice from the office yet.',
        unread: 'You have read every update.',
      },
      unreadLabel: 'Unread', notOnPhone: 'Not on this phone: open on the web',
      markedRead: 'Updates marked as read', caseActivity: 'Case activity', recently: 'Recently',
      screenTitle: 'Updates', seeAll: 'See all updates', seeAllLabel: 'See all updates from the office',
      undo: 'Undo', undoLabel: 'Undo marking all updates as read',
      filtersLabel: 'Filter updates',
      filters: { all: 'All', todo: 'To do', advisories: 'Advisories', unread: 'Unread' },
      filterLabel: (label, count) => `${label}, ${count}`,
      filterEmpty: {
        all: 'Office review results and visits appear here after a refresh.',
        todo: 'Nothing needs your action right now.',
        advisories: 'No advisories from the office yet.',
        unread: 'You have read every update.',
      },
      groups: { today: 'Today', yesterday: 'Yesterday', thisWeek: 'Earlier this week', older: 'Older' },
      relative: {
        justNow: 'Just now',
        minutes: (count) => `${count}m ago`,
        hours: (count) => `${count}h ago`,
        yesterday: 'Yesterday',
        days: (count) => `${count}d ago`,
      },
      markRead: 'Mark as read', markUnread: 'Mark as unread', archive: 'Archive', archived: 'Update archived',
      undoArchiveLabel: 'Undo archiving this update', cancel: 'Cancel',
      rowMenuLabel: (title) => `More actions for ${title}`, rowMenuHint: 'Opens mark as read and archive',
      moreCount: (count) => `+${count} more`,
      moreLabel: (count) => `Show ${count} more ${count === 1 ? 'update' : 'updates'} for this case`,
      showLess: 'Show less', showLessLabel: 'Show fewer updates for this case',
      categories: { action_needed: 'Needs action', advisory: 'Advisory', update: 'Update', reminder: 'Reminder' },
      actions: {
        open_assignment: 'Open visit', answer_request: 'Answer request', review_case: 'Review case',
        finish_review: 'Finish review', read_answer: 'Read answer', read_advisory: 'Read advisory',
        view_result: 'View result', open_weekly_report: 'Open weekly report', open_inquiry: 'Open request',
      },
      why: {
        item: 'Why am I seeing this?', itemLabel: 'Why am I seeing this update?',
        title: 'Why you got this', settings: 'Notification settings', settingsLabel: 'Open notification settings',
        thisCase: 'this case',
        inquiryFollowup: { farmer: 'The office asked for more information about your request.', inspector: 'The office asked for more information.' },
        fallback: {
          inspector: "You got this because it's about a case you're linked to.",
          farmer: "The office sent this about a case you're linked to as the farmer.",
        },
        reasons: {
          farmer_inquiry_reply: { inspector: 'The office replied to a farmer request.', farmer: 'The office replied to your request.' },
          follow_up_due: { inspector: "You're assigned to visit {reference_code}, and its target date has passed." },
          follow_up_reminder: { inspector: "You're assigned to visit {reference_code} soon, to check whether the office advice worked." },
          field_validation_assigned: { inspector: "You're assigned to visit {reference_code}." },
          details_requested: { inspector: 'You sent the report for {reference_code}, so the office asked you for the details.' },
          new_case_submitted: { inspector: 'A new case, {reference_code}, came in for review.' },
          field_validation_completed: { inspector: 'The field visit for {reference_code} was finished.' },
          details_received: { inspector: 'The details you asked for on {reference_code} came in.' },
          advisory_available: {
            inspector: 'You sent the report for {reference_code}, so the office advice comes to you.',
            farmer: "Advice for {reference_code}, a case you're linked to as the farmer.",
          },
          office_review_completed: {
            inspector: 'You reported or visited {reference_code}, so you get the review result.',
            farmer: "The office finished reviewing {reference_code}, a case you're linked to as the farmer.",
          },
          field_validation_assignment_changed: { inspector: "You're assigned to visit {reference_code}, and the office changed the visit." },
          field_validation_assignment_reassigned: { inspector: 'You were assigned to visit {reference_code}. It has been given to someone else.' },
          details_request_withdrawn: { inspector: 'You sent the report for {reference_code}, and the office no longer needs the details it asked for.' },
          weekly_report_reminder: { inspector: "It's time to send your weekly report." },
        },
      },
      freshness: {
        justNow: 'Updated just now',
        minutes: (count) => `Updated ${count}m ago`,
        hours: (count) => `Updated ${count}h ago`,
        days: (count) => `Updated ${count}d ago`,
        never: 'Not updated yet',
        offline: (time) => `Offline · showing saved updates from ${time}`,
        offlineNoTime: 'Offline · showing saved updates',
        failed: (time) => `Couldn't refresh · showing saved updates from ${time}`,
        failedNoTime: "Couldn't refresh · showing saved updates",
        retry: 'Retry', retryLabel: 'Try refreshing updates again', refreshing: 'Updating…',
      },
      eventText: {
        follow_up_due: { title: 'Follow-up visit due: {reference_code}', message: 'Visit this field again by {target_visit_date}.' },
        follow_up_reminder: { title: 'Follow-up visit coming up: {reference_code}', message: 'Check whether the advice worked by {target_visit_date}.' },
        field_validation_assigned: { title: 'New field visit assigned: {reference_code}' },
        details_requested: { title: 'The office needs more details: {reference_code}' },
        new_case_submitted: { title: 'New case to review: {reference_code}' },
        field_validation_completed: { title: 'Field visit finished: {reference_code}' },
        details_received: { title: 'Details received: {reference_code}' },
        advisory_available: { title: 'Advice from the office: {reference_code}' },
        office_review_completed: { title: 'Office review finished: {reference_code}' },
        field_validation_assignment_changed: { title: 'Field visit changed: {reference_code}' },
        field_validation_assignment_reassigned: { title: 'Field visit reassigned: {reference_code}' },
        details_request_withdrawn: { title: 'Request withdrawn: {reference_code}' },
        weekly_report_reminder: { title: 'Weekly report reminder', message: 'Send your weekly report for {week}.' },
      },
    },
    record: {
      title: 'Saved scan',
      loading: 'Loading your scan',
      unavailable: 'Scan unavailable',
      unavailableMessage: 'This scan could not be found on this phone.',
      tryAgain: 'Try again',
      imageUnavailable: 'Saved photo unavailable',
      backLabel: 'Go back',
      deleteAction: 'Delete this scan',
      deleting: 'Deleting...',
      deleteConfirmTitle: 'Delete this scan?',
      deleteConfirmMessage:
        'This removes the scan and its photo from this phone. It cannot be undone.',
      deleteConfirm: 'Delete',
      cancel: 'Cancel',
      deleteHint: 'Delete this scan and its saved photo',
      deleted: 'Scan deleted',
      deleteFailed: 'Could not delete the scan — please try again',
      imageCleanupFailed: 'The scan was deleted, but its photo could not be removed from this phone.',
    },
    result: {
      saveFailed: 'The scan could not be saved on this phone. Try again.',
      saved: 'Scan saved',
      discardFailed: 'Could not discard the saved scan — try again',
      discarded: 'Scan discarded',
      recoveryTitle: 'No completed scan result',
      recoveryMessage: 'The scan result is unavailable. Return to Scan and try again.',
      recoveryAction: 'Return to Scan',
      imageLabel: 'Selected sugarcane image used for analysis',
      closeLabel: 'Cancel and return home',
      decisionSupport: {
        healthy: 'Possible Condition only. The model did not assign its highest score to Mosaic, Rust, Smut, or RSSI. This output does not decide what is wrong with your crop.',
        rssi: 'Possible Condition only. Check the underside of the lower leaves for small red-striped insects, sticky honeydew, or black sooty mold, but do not treat this observation or the model output as proof. Ask your agriculture officer before acting.',
        mosaic: 'Possible Condition only. Mosaic may appear as irregular light and dark discoloration or mottling. This output does not decide what is wrong with your crop.',
        rust: 'Possible Condition only. Rust may appear as orange-brown or rust-colored spots or pustules. This output does not decide what is wrong with your crop.',
        smut: 'Possible Condition only. Look for a dark, whip-like growth emerging from the central shoot or stalk, but do not treat this observation or the model output as proof.',
        unknown: 'This result is for decision support only. It does not decide what is wrong with your crop.',
      },
      aboutTitle: 'About this result',
      scoresTitle: 'Model scores',
      explanations: {
        healthy: { message: 'The model assigned its highest score to Healthy based on the submitted image.', description: 'The model did not assign its highest score to Mosaic, Rust, Smut, or RSSI.' },
        rssi: { message: 'The model assigned its highest score to RSSI based on the submitted image.', description: 'RSSI is a sap-sucking insect pest, not a leaf disease. It may be associated with small red-striped insects, sticky honeydew, or black sooty mold, mostly on the underside of lower leaves. This visible pattern is observational and does not prove an infestation.' },
        mosaic: { message: 'The model assigned its highest score to Mosaic based on the submitted image.', description: 'Mosaic can appear as irregular light and dark discoloration or mottling on the leaf.' },
        rust: { message: 'The model assigned its highest score to Rust based on the submitted image.', description: 'Rust can appear as orange-brown or rust-colored spots and pustules on the leaf.' },
        smut: { message: 'The model assigned its highest score to Smut based on the submitted image.', description: 'Smut may be associated with a dark, whip-like growth emerging from the central shoot or stalk. This visible pattern is observational and does not tell you what is wrong with your crop.' },
        unknown: { message: 'The app could not identify this result.', description: 'This result is not recognized by this app version.' },
      },
      consistency: {
        consistent: { title: 'Checklist consistent', message: 'The selected observations are consistent with the Possible Condition.' },
        inconsistent: { title: 'Checklist inconsistent', message: 'Your observations do not match the Possible Condition. Both are kept separately.' },
        'not-applicable': { title: 'Checklist cannot be compared', message: 'More than one pattern was chosen for this scan.' },
        'not-enough-information': { title: 'Not enough checklist information', message: 'No clear symptom observation was provided, so checklist consistency cannot be determined.' },
      },
      qualityTitle: 'Image quality notice',
      qualityIndependence: 'These warnings did not change the result.',
      qualityWarnings: {
        'low-resolution': 'The image resolution is low. Move closer and keep the affected area in focus.',
        'too-dark': 'The image may be too dark. Retake the photo in better lighting for a clearer image.',
        'too-bright': 'The image may be too bright. Avoid glare and direct overexposure when retaking it.',
        'low-contrast': 'The image has low contrast. Use even lighting and keep the affected area clearly visible.',
      },
      headerTitle: 'Scan result',
      pill: 'App check result',
      cautionTitle: 'Check before you save',
      lowConfidence:
        'This result is not conclusive. You can still keep it as a scan, or scan again for a clearer image.',
      cautionNote:
        'This caution does not change the result. You can scan again for a clearer image or keep this scan.',
      mismatch:
        'Your selected symptom observations do not match this Possible Condition. Both are kept separately.',
      outcomeSaved: 'Scan saved on this phone',
      outcomeChoose: 'Choose what happens next',
      outcomeFailed: 'Choose another action',
      outcomeSavedMessage: 'This scan is saved on this phone.',
      outcomeChooseMessage: 'Save Scan keeps this scan on this phone.',
      scanAgain: 'Scan again',
      whyTitle: 'Why this result?',
      moreActions: 'More actions',
      fieldGuide: 'Field guide',
      cancelScan: 'Cancel scan',
      openSaved: 'Open saved scan',
      cancelTitle: 'Cancel scan?',
      cancelMessage: 'Keep your unfinished scan to continue later, or discard it?',
      keepDraft: 'Keep it',
      discardDraft: 'Discard it',
    },
    actions: {
      startScan: 'Start a scan',
      fieldGuide: 'Field guide',
      openSettings: 'Settings',
    },
    settings: {
      languageLabel: 'Language / Wika',
      languageDescription: 'Choose the language for farmer screens',
      english: 'English',
      tagalog: 'Tagalog',
    },
    settingsScreen: {
      title: 'Settings', displaySection: 'DISPLAY & ACCESSIBILITY', darkMode: 'Dark Mode',
      darkModeDescription: 'Use a darker appearance throughout CaneGuard', fieldGuideSection: 'FIELD GUIDE',
      fieldGuideTitle: 'Field guide', fieldGuideDescription: 'Read about sugarcane diseases and pests',
      accountSection: 'ACCOUNT & SECURITY', fallbackName: 'Farmer', fallbackAccount: 'Authenticated mobile account',
      accountSecurity: 'Account security', accountSecurityDescription: 'Password, email, device, and biometric controls',
      logout: 'Logout', logoutAccessibility: 'Log out of your account', clearCached: 'Clear downloaded office data',
      clearingCached: 'Clearing downloaded data…', clearCachedAccessibility: 'Clear downloaded office data only',
      removeLocal: 'Remove all local records', removingLocal: 'Removing local records…',
      removeLocalAccessibility: 'Remove all local records for this account', aboutSection: 'ABOUT', appName: 'App Name', version: 'Version',
      logoutDialogTitle: 'Log out?', logoutDialogMessage: 'Logging out revokes the server session and removes the protected credential. Saved and unfinished scans remain on this phone; remove local records before handing it to someone else.',
      logoutDialogConfirm: 'Log out', loggingOut: 'Signing out…', signingOutMessage: 'Signing out. Please keep CaneGuard open.',
      logoutIncomplete: 'Logout incomplete', logoutIncompleteMessage: 'CaneGuard could not clear secure session storage. Restart the app and try again.',
      signedOutLocally: 'Signed out locally', remoteLogoutMessage: 'The server could not be reached, so the remote session may remain active until it expires or is revoked later.',
      signedOut: 'Signed out', clearCachedTitle: 'Clear downloaded office data?',
      clearCachedMessage: 'This removes visits and office updates that can be downloaded again. Saved scans, drafts, reports, field maps and completed visits stay on this device.',
      cancel: 'Cancel', clearCachedConfirm: 'Clear downloaded data', cachedCleared: 'Downloaded office data cleared',
      cachedClearFailed: 'Could not clear downloaded data', removeLocalTitle: 'Remove all local records?',
      removeLocalMessage: 'This cannot be undone. Server data and other accounts are not changed.',
      removeLocalConfirm: 'Remove local records', continueLocalRemoval: 'Continue to delete local-only items',
      localItemsTitle: 'Delete items stored only on this phone?', keepWork: 'Keep my work', deleteLocalItems: 'Delete local-only items',
      removeLocalBusy: 'An upload is still running. Wait for it to finish, then review local records again.',
      removeLocalFailed: 'Could not remove local records', removeLocalWarning: 'Local records removed with cleanup warnings',
      removedWithWarnings: 'Your local records were removed, but one or more saved images could not be deleted yet.',
      removed: 'Saved scans, drafts, reports, field maps, visits, and cached account data were removed from this device.',
      localItemsNote: (count) => `${count} saved item${count === 1 ? ' remains' : 's remain'} only on this phone.`,
      cachedClearedMessage: (count) => `${count} downloaded ${count === 1 ? 'item was' : 'items were'} removed. Saved scans and drafts were kept.`,
      removalCounts: (counts) => `${counts.reports} reports · ${counts.visits} visits · ${counts.boundaries} field maps · ${counts.scans} scans · ${counts.drafts} drafts · ${counts.assignments} downloaded visits · ${counts.notifications} office updates${counts.requests ? ` · ${counts.requests} office ${counts.requests === 1 ? 'request' : 'requests'}` : ''}${counts.followups ? ` · ${counts.followups} follow-up ${counts.followups === 1 ? 'round' : 'rounds'}` : ''}${counts.guidance ? ` · ${counts.guidance} barangay ${counts.guidance === 1 ? 'advisory' : 'advisories'}` : ''}.`,
      unsentRequestsNote: (count) => `${count} request${count === 1 ? '' : 's'} to the office ${count === 1 ? 'has' : 'have'} not been sent yet. ${count === 1 ? 'It stays' : 'They stay'} on this phone and will send when you sign in again with signal.`,
      localItemsWarning: (count) => `Removing these ${count} local-only item${count === 1 ? '' : 's'} will permanently erase them from this phone.`,
      localItemsDeletionMessage: (count) => `This will permanently delete ${count} item${count === 1 ? '' : 's'} stored only on this phone.`,
    },
    accountSecurityScreen: {
      title: 'Account & security',
      subtitle: 'Protect your account without changing the offline reports and scans saved on this device.',
      fallbackName: 'Farmer', fallbackEmail: 'Authenticated mobile account', defaultInstallationName: 'CaneGuard mobile device',
      expiresUnavailable: 'Local session safety expiry unavailable; sign in again before continuing.',
      sessionExpiryUnavailable: 'Session expiry is unavailable. Sign in again to establish a server session.',
      biometricAvailable: 'Your phone’s biometric or screen lock can protect CaneGuard when opening offline.',
      biometricAvailableDeviceCredential: 'Your phone’s PIN, pattern, or password can protect CaneGuard when opening offline.',
      biometricNotEnrolled: 'No phone screen lock detected. You can protect CaneGuard with a 4-digit CaneGuard PIN.',
      biometricUnsupported: 'No phone screen lock detected. You can protect CaneGuard with a 4-digit CaneGuard PIN.',
      biometricUnavailable: 'Phone lock is unavailable on this device. You can protect CaneGuard with a 4-digit CaneGuard PIN.',
      offlineAccessTitle: 'Offline access',
      offlineAccessOn: 'On — your account stays signed in offline after restarting the app.',
      offlineAccessGrace: 'Working offline (personal scans) — sign in when online for account changes.',
      appLockTitle: 'App lock',
      appLockOffDescription: 'Off — opens directly into CaneGuard. Turn on if you share this phone.',
      appLockDeviceBiometricOn: 'On — uses your phone’s fingerprint or screen lock when opening the app.',
      appLockDeviceCredentialOn: 'On — uses your phone’s PIN, pattern, or password when opening the app.',
      appLockPinOn: 'On — uses your 4-digit CaneGuard Quick PIN when opening the app.',
      appLockTurnOff: 'Turn off app lock',
      appLockTurningOff: 'Updating…',
      appLockTurnedOffToast: 'App lock turned off',
      appLockTurnedOffMessage: 'App lock is off. Your account stays signed in for offline work.',
      appLockSetPin: 'Set up 4-digit PIN',
      appLockChangePin: 'Change 4-digit PIN',
      appLockUseDevice: 'Use phone lock',
      changePassword: 'Change password',
      changePasswordDescription: 'Password protection is on. Changing your password signs out every active session.',
      openChangePassword: 'Open the change password form', changeEmail: 'Change email',
      changeEmailDescription: (email) => `Current email: ${email}. Changing it signs out every active session and requires verification of the new address.`,
      openChangeEmail: 'Open the change email form', deviceEnrollment: 'Device enrollment',
      deviceEnrollmentDescription: (name) => `Installation identity: ${name}.`,
      openDeviceEnrollment: 'Open the device enrollment form',
      enrollmentSuccess: 'This installation is enrolled with a fresh server session. Existing sessions on other device identities are unchanged.',
    },
    accountSecurityForms: {
      common: { close: 'Close', cancel: 'Cancel', discardTitle: 'Discard changes?', discardMessage: 'You have unsaved changes. Do you want to discard them?', keepEditing: 'Keep editing', discard: 'Discard' },
      password: { title: 'Change password', currentPassword: 'Current password', newPassword: 'New password', submit: 'Change password', updating: 'Updating…', confirmTitle: 'Change password?', confirmMessage: 'Changing your password signs out every active session. You will need to sign in again with your new password.', confirm: 'Yes, change it', toast: 'Password updated' },
      email: { title: 'Change email', newEmail: 'New email', currentPassword: 'Current password', confirmPassword: 'Enter your password to change email', submit: 'Change email', updating: 'Updating…', confirmTitle: 'Change email?', confirmMessage: 'Changing your email signs out every active session and requires verification of the new address.', confirm: 'Yes, change it', toast: 'Email updated' },
      enrollment: { title: 'Device enrollment', name: 'Installation name', nameHelp: 'A name for this installation on the office system. It is stored securely and is not a hardware identifier.', namePlaceholder: 'CaneGuard mobile device', currentPassword: 'Current password', confirmPassword: 'Enter your password to enroll this device', submit: 'Enroll this installation', submitting: 'Enrolling…', confirmTitle: 'Enroll this installation?', confirmMessage: 'This installation will be enrolled with a fresh server session. Existing sessions on other device identities are unchanged.', confirm: 'Enroll', toast: 'Device enrolled' },
      disableUnlock: { currentPassword: 'Current password', confirmPassword: 'Enter your password to disable', submitting: 'Disabling…' },
      appPin: {
        title: '4-digit Quick PIN',
        onboardingTitle: 'Set a 4-digit Quick PIN',
        onboardingHint: 'Your phone has no screen lock. Add a 4-digit PIN to protect office data while working offline, or skip for now.',
        pinLabel: '4-digit PIN',
        pinPlaceholder: 'Enter 4 digits',
        confirmLabel: 'Repeat 4-digit PIN',
        confirmPlaceholder: 'Re-enter 4 digits',
        mismatchError: 'The two PINs do not match.',
        invalidError: 'Enter exactly 4 numbers.',
        submit: 'Save PIN',
        saving: 'Saving…',
        skip: 'Not now',
        savedToast: 'Quick PIN saved',
        unlockTitle: 'Enter your 4-digit PIN',
        unlockSubtitle: 'Unlock CaneGuard offline without needing signal.',
        unlockButton: 'Unlock',
        unlocking: 'Unlocking…',
        passwordInstead: 'Sign in with password instead',
      },
    },
    offlineStatus: {
      sectionLabel: 'OFFLINE ACCESS',
      readyTitle: 'Ready offline',
      readyBody: 'Your account stays signed in and your scans work without signal.',
      graceTitle: 'Working offline (personal scans)',
      graceBody: 'You can keep scanning and viewing your saved scans offline. Sign in when online for account changes.',
      graceHomeNotice: 'Working offline for personal scans. Sign in when online to refresh your account.',
      signIn: 'Sign in',
      signInAccessibility: 'Sign in again to refresh your account. Your saved scans stay on this phone.',
      signInFailed: 'Could not start sign in. Please try again.',
      needsSignIn: 'Sign in first to use this.',
    },
    unlock: {
      biometric: {
        title: 'Biometric unlock',
        on: 'Biometric unlock is on for this installation.',
        disable: 'Disable biometric unlock',
        disableToast: 'Biometrics disabled',
        enable: 'Enable biometric unlock',
        enabling: 'Enabling…',
        enableToast: 'Biometrics enabled',
        enabledMessage:
          'Biometric unlock is enabled on this installation. It unlocks the stored session after a cold start and never extends the server expiry.',
        sessionExpires: (date: string) =>
          `Session expires ${date}. Biometric unlock does not extend it.`,
        loginButton: 'Unlock with biometrics',
        loginAccessibility: 'Unlock with biometrics',
        loading: 'Unlocking...',
        passwordOnlyRestartLimit:
          'Password-only sign-in: if CaneGuard closes while you are offline, you must sign in again when a connection returns. Turn on biometric unlock in Account security before visits to resume offline after a restart.',
        readySheetBody:
          'Without a signal, closing CaneGuard signs you out. Turn on biometric unlock so you can keep working offline.',
        readySheetSetUp: 'Set up biometric unlock',
        readinessTurnOn: 'Turn on biometric unlock in Account security.',
        homeLine: 'Not ready for offline work. Turn on biometric unlock.',
        protectedSessionLabel: 'Biometric-protected session',
        protectedSessionOff:
          'Off — the protected session cannot restore after a restart. Turn on biometric unlock in Account security.',
      },
      deviceCredential: {
        title: 'Device unlock',
        on: 'Device unlock is on for this installation.',
        disable: 'Disable device unlock',
        disableToast: 'Device unlock disabled',
        enable: 'Enable device unlock',
        enabling: 'Enabling…',
        enableToast: 'Device unlock enabled',
        enabledMessage:
          'Device unlock is enabled on this installation. It uses your device PIN, pattern, or password to unlock the stored session after a cold start and never extends the server expiry.',
        sessionExpires: (date: string) =>
          `Session expires ${date}. Device unlock does not extend it.`,
        loginButton: 'Unlock with device credentials',
        loginAccessibility: 'Unlock with device credentials',
        loading: 'Unlocking...',
        passwordOnlyRestartLimit:
          'Password-only sign-in: if CaneGuard closes while you are offline, you must sign in again when a connection returns. Turn on device unlock in Account security before visits to resume offline after a restart.',
        readySheetBody:
          'Without a signal, closing CaneGuard signs you out. Turn on device unlock so you can keep working offline.',
        readySheetSetUp: 'Set up device unlock',
        readinessTurnOn: 'Turn on device unlock in Account security.',
        homeLine: 'Not ready for offline work. Turn on device unlock.',
        protectedSessionLabel: 'Device-unlock-protected session',
        protectedSessionOff:
          'Off — the protected session cannot restore after a restart. Turn on device unlock in Account security.',
      },
    },
    notificationDetails: {
      headerTitle: 'Office update', headerSubtitle: 'Advice from the CaneGuard office',
      advisoryLabel: 'Advisory', officeMessageLabel: 'Office message',
      openRelated: 'Open related activity', openRelatedAccessibility: 'Open related activity',
      loading: 'Loading office update', unavailableTitle: 'Office update unavailable',
      unavailableMessage: 'This office update is no longer available on this device.',
      retry: 'Try again', referenceFallback: 'Office update', recently: 'Recently',
    },
    farmerAdvice: {
      headerTitle: 'Advice from the office', headerSubtitle: 'From the CaneGuard office',
      adviceLabel: 'Advice', updateLabel: 'Update', referenceLabel: 'Reference code',
      loading: 'Loading update', unavailableTitle: 'Update not found',
      unavailableMessage: 'This update is no longer available. It disappears if the office removes the connection.',
      retry: 'Try again', backToUpdates: 'Back to updates',
    },
    caseLinkNotice: {
      title: 'Connection to a visit',
      body: "Your inspector or the office may connect your account to a visit. When they do, you get the office's advice and review updates for that visit. You can ask the office to remove the connection.",
    },
    authErrors: {
      generic: 'Authentication could not be completed. Please try again.',
      invalidCredentials: 'The email or password is incorrect.',
      emailNotVerified: 'Verify your email address before signing in to CaneGuard.',
      forbiddenRole: 'This account type cannot sign in to CaneGuard Mobile.',
      invalidResetLink: 'This recovery link is invalid, expired, or already used. Request a new link.',
      invalidVerificationLink: 'This email-verification link is invalid or expired. Request a new link.',
      invalidResponse: 'CaneGuard could not complete authentication.',
      rateLimited: 'Too many requests. Wait a moment and try again.',
      registrationDisabled: 'Public self-registration is disabled. Contact your CaneGuard administrator to request an authorized account.',
      serverUnavailable: 'CaneGuard could not reach the server. Please check your connection and try again.',
      sessionExpired: 'Your CaneGuard session is no longer valid.',
      stepUpRequired: 'Enter your current password to continue.',
      validationError: 'Check the highlighted fields and try again.',
      signInAgain: 'Sign in again before continuing this account action.',
      signInForBiometric: 'Sign in with your password before enabling device unlock.',
      biometricUnavailable: 'Device unlock is unavailable. Sign in with your password.',
      biometricNotEnrolled: 'Set up a strong biometric before enabling biometric unlock.',
      biometricCancelled: 'Device unlock was cancelled. Sign in with your password.',
      biometricVerificationFailed: 'CaneGuard could not verify this device. Sign in with your password.',
      biometricEnableFailed: 'Device unlock could not be enabled. Your password session is still active.',
      biometricRevokeWarning: 'Device unlock was disabled on this device, but the server token could not be revoked.',
      secureStorageUnavailable: 'Secure session storage is unavailable. Device enrollment was cancelled.',
      appLockUpdateFailed: 'CaneGuard could not update app lock right now. Try again.',
      appPinSaveFailed: 'CaneGuard could not save your Quick PIN on this device.',
      appPinUnavailable: 'Quick PIN is unavailable. Sign in with your password.',
      appPinLockedOut: 'Too many incorrect PIN attempts. Sign in with your password.',
      appPinInvalid: 'Incorrect PIN. Try again or sign in with your password.',
      appPinUnlockFailed: 'Could not unlock with Quick PIN. Sign in with your password.',
    },
    imagePreview: {
      title: 'Image preview', noImageTitle: 'No image selected',
      noImageMessage: 'Choose a gallery image or capture a photo before opening the preview.',
      chooseImage: 'Choose an image', camera: 'Camera', gallery: 'Gallery',
      dimensionsUnavailable: 'Dimensions unavailable', pixels: 'pixels',
      imageAccessibility: (source) => `Selected sugarcane image from ${source.toLowerCase()}`,
      loadingImage: 'Loading selected image', loading: 'Loading image…',
      imageUnavailable: 'Image preview unavailable',
      imageLoadFailed: 'The selected image could not be displayed. Please replace it.',
      source: 'Source', size: 'Size',
      checkingNotice: 'Your image will be checked on this device before analysis.',
      replaceSection: 'Retake / Replace image', replaceSummary: 'Camera or gallery',
      replacementHelp: 'The current image stays in place until you choose a replacement. A replacement clears the previous result and symptom answers.',
      replaceShow: 'Show image replacement options', replaceHide: 'Hide image replacement options', expandedSummary: 'Hide replacement options',
      replaceCameraAccessibility: 'Take another photo with the camera', replaceCamera: 'Take another photo',
      replaceGalleryAccessibility: 'Choose another image from the gallery', replaceGallery: 'Choose another image',
      replacementSelected: 'New image selected. The previous analysis result and symptom answers were cleared; the previous scan draft was replaced.',
      imageReplaced: 'Image replaced',
      permissionCanAsk: 'Camera access is needed to take a sugarcane photo. You can try the camera again.',
      permissionBlocked: 'Camera access is turned off. Open device settings to allow CaneGuard to use the camera.',
      pickerFailedCamera: 'The camera could not be opened. Please try again.',
      pickerFailedGallery: 'The gallery could not be opened. Please try again.',
      invalidImage: 'That selection did not contain a usable local image. Please choose another photo.',
      unsupportedImage: 'Unsupported image format. Please choose a JPEG, PNG, or WebP image.',
      preparingResult: 'Preparing analysis result', checkingImage: 'Checking image',
      preparingImage: 'Preparing image', modelLoading: 'Getting ready before analysis…',
      modelError: 'The on-device model could not load. Restart the app and try again.',
      analysisComplete: 'Analysis complete. Open the result to review it and save this scan.',
      imageReady: 'The image is ready. Retry analysis to continue.',
      analysisWaiting: 'Analysis stays on this screen until the check succeeds.',
      analysisFailed: 'The on-device analysis could not finish. Please try again.',
      statusIdle: 'No image selected', statusImageSelected: 'Image selected',
      statusPreprocessing: 'Preparing image', statusAnalyzing: 'Analyzing image',
      statusPreparingResult: 'Preparing result', statusCompleted: 'Analysis complete', statusError: 'Analysis error',
      imagePreparationFailed: 'The selected image could not be prepared. Please replace it and try again.',
      cancelAccessibility: 'Cancel scan and return home',
      cancel: 'Cancel Scan', startNew: 'Start New Scan',
      viewResultAccessibility: 'View the analysis result', viewResult: 'View Analysis Result',
      analyzeAccessibility: 'Analyze selected image', analyzing: 'Analyzing…',
      prepareImage: 'Preparing Image…', analyze: 'Analyze',
      retrySetupAccessibility: 'Retry analysis setup', retrySetup: 'Retry analysis setup',
      cancelTitle: 'Cancel scan?',
      cancelMessage: 'Do you want to keep your in-progress scan draft or discard it before returning home?',
      keepDraft: 'Keep draft', discardDraft: 'Discard draft',
      proceedAnyway: 'Use this photo anyway (with quality warning)',
      proceedAnywayHint: 'Strong sun or deep shade is hard to avoid in the field. The warning is saved with this scan and the result may be less sure.',
      usedAnywayNotice: 'You chose to use this photo even with its quality warning. The warning is kept with this scan.',
    },
    checklist: {
      title: 'Check your photo',
      question: 'Which picture looks most like your plant?',
      questionHint: 'Your choice is saved with this scan. It does not change the result.',
      questionLocked: 'You can choose once the app sees that the photo is sugarcane.',
      checking: 'Checking your photo…',
      yourPhoto: 'Your sugarcane photo',
      continue: 'Continue', continueWaiting: 'Checking photo…', continueNeedsChoice: 'Choose a picture',
      continueAccessibility: 'Continue to the result',
      cancelAccessibility: 'Cancel the scan and go back to Home',
      pictureNames: {
        mosaic: 'Mosaic', rust: 'Rust', smut: 'Smut', rssi: 'RSSI', none: 'Looks healthy',
        'something-else': 'Something else', 'unable-to-tell': 'Not sure',
      },
      optionLabels: {
        mosaic: 'Patches of pale green or yellow between normal green on the leaf',
        rust: 'Orange-brown spots on the leaf, mostly underneath',
        smut: 'A long, thin black growth coming out of the top of the plant',
        rssi: 'Small insects with red stripes, in clusters under the lower leaves',
        none: 'None of the pictures match what I see',
        'something-else': 'Something else',
        'unable-to-tell': 'Not sure',
      },
      states: {
        'no-photo': { title: 'No photo selected', detail: 'Take or choose a sugarcane photo to start.' },
        'checking-photo': { title: 'Checking your photo…', detail: 'Checking light and sharpness…' },
        'photo-rejected': { title: 'Photo not used', detail: 'This photo was not checked. Please use a new photo.' },
        'waiting-model': { title: 'Checking your photo…', detail: 'Getting ready…' },
        'checking-sugarcane': { title: 'Checking your photo…', detail: 'Checking that this is sugarcane…' },
        'not-sugarcane': {
          title: 'Photo not used',
          detail: 'We could not see sugarcane in this photo, so it was not checked. Take a new photo of a sugarcane leaf, stalk or shoot and fill most of the picture with the plant.',
        },
        'photo-unusable': { title: "This photo can't be checked", detail: 'This photo could not be used.' },
        'model-failed': { title: 'The check did not finish', detail: 'The check could not finish. Your photo was not checked. Please try again.' },
        'check-failed': { title: 'Photo could not be used', detail: 'This photo was not checked. Please use a new photo.' },
        analysing: { title: 'Checking your photo…', detail: 'Sugarcane found. Reading the photo…' },
        result: { title: 'Photo checked', detail: 'Photo checked. Choose a picture, then continue.' },
        'result-doubtful': { title: 'Photo checked', detail: 'Photo checked. Choose a picture, then continue.' },
      },
      qualityWarnings: {
        'low-resolution': 'The photo is not sharp enough. Move closer and keep the affected part in focus.',
        'too-dark': 'The photo may be too dark. Take it again where there is more light.',
        'too-bright': 'The photo may be too bright. Avoid glare and direct sun when you take it again.',
        'low-contrast': 'The photo looks flat. Use even light and keep the affected part clearly in view.',
      },
      failedTitle: 'This photo may be hard to read',
      failedHint: 'A new photo usually gives a clearer result.',
      tryAgain: 'Try again', goHome: 'Go to Home',
      discardAccessibility: 'Throw away this scan and go to Home',
      notSugarcaneTitle: 'This does not look like sugarcane',
      notSugarcaneBody: 'This photo was not checked. Nothing was saved or sent.',
      notSugarcaneTip: 'Take a close, well-lit photo of a sugarcane leaf, stalk or shoot. Fill most of the picture.',
      notSugarcaneHint: 'The check can be wrong. If this is sugarcane, continue with this photo.',
      notSugarcaneUseAnyway: 'Use this photo anyway',
      keptToast: 'Scan kept for later',
      keepFailedToast: 'Could not keep the scan on this phone — try again',
      discardFailedToast: 'Could not remove the saved scan — try again',
      discardedToast: 'Scan thrown away',
    },
    scanScreen: {
      title: 'Scan sugarcane', intro: 'Add a clear photo of the affected leaf, stalk, or central shoot.',
      errorTitle: 'Image not added', photoNotUsable: "This photo can't be used. Take or choose a new one.", recoveryUnverified: 'An interrupted image selection was found, but its source could not be verified. Please choose the image again.',
      recoveryFailed: 'An interrupted image selection could not be recovered. Please try again.',
      deviceSettingsFailed: 'Device settings could not be opened. Open Settings and allow camera access.',
      permissionCanAsk: 'Camera access is needed to take a sugarcane photo. Try the camera again.',
      permissionBlocked: 'Camera access is turned off. Open device settings to allow CaneGuard to use the camera.',
      cameraFailed: 'The camera could not be opened. Please try again.', galleryFailed: 'The gallery could not be opened. Please try again.',
      invalidImage: 'That selection did not contain a usable local image. Please choose another photo.',
      unsupportedImage: 'Unsupported image format. Please choose a JPEG, PNG, or WebP image.',
      savingDraft: 'Saving on this device…',
      savedDraftTimed: (time) => `Saved on this device · ${time}. You can close CaneGuard and resume this scan.`,
      savedDraft: 'Saved on this device. You can close CaneGuard and resume this scan.',
      failedDraft: 'Not saved on this device. Your photo is still open here — try replacing it or keep this screen open.',
      idleDraft: 'Not saved on this device yet.', cameraBusy: 'Opening camera…', takePhoto: 'Take photo',
      galleryBusy: 'Opening gallery…', chooseFromDevice: 'Choose from device',
      cancelTitle: 'Cancel scan?', cancelMessage: 'Do you want to keep your in-progress scan or discard it before returning home?',
      keepDraft: 'Keep draft', discardDraft: 'Discard draft', selectedImage: 'Currently selected sugarcane image',
      imageSelected: 'Image selected', selectedImageHelp: 'View the selected image or start a new scan.',
      checkingImage: 'Checking for a selected image', checkingRecovery: 'CaneGuard is checking whether Android interrupted the last picker.',
      noImage: 'No image added yet', photoTip: 'Use a well-lit, focused photo for a more helpful result.',
      cameraSettings: 'Open Settings', tryCamera: 'Try Camera Again', takeAnother: 'Take Another Photo',
      replaceImage: 'Take another photo to replace the selected image', chooseAnother: 'Choose Another Image',
      clearAndStart: 'Clear the current scan and start again', startNew: 'Start New Scan',
      photoGuide: 'Photo quality guide', guideFocus: 'Keep the symptom clear and focused',
      guideLighting: 'Avoid dark, blurry, or distant images', guideSubject: 'Capture the affected leaf, stalk, or shoot',
      returnPreview: 'Return to selected image preview', resumeSaved: 'Resume Saved Scan', viewSelected: 'View Selected Image',
      captureAccessibility: 'Capture a photo with the camera', galleryAccessibility: 'Choose one image from the gallery',
      draftNotSaved: 'Draft not saved on this device — try again', draftKept: 'Draft kept', draftDiscarded: 'Draft discarded',
    },
    resultUncertain: {
      title: 'Result uncertain',
      intro: 'Try these steps for a clearer photo. You can still save this scan.',
      stepCloser: 'Take a closer photo',
      stepLight: 'Use better light',
      stepLeafInView: 'Keep the leaf in view',
      stepCompare: 'Compare with the Field Guide',
      retakePhoto: 'Retake Photo',
      reviewSigns: 'Review Signs',
      closestMatchLabel: 'Closest match:',
    },
    checkAgain: {
      action: 'Check again',
      actionHint: 'Take a new photo of this plant and keep it with this scan.',
      historyHeading: 'Your checks',
      firstCheck: 'First check',
      thisCheck: 'Viewing now',
      compareHeading: 'Compare with your first photo',
      firstPhoto: 'First photo',
      newPhoto: 'New photo',
      firstPhotoUnavailable: 'The first photo is not on this device.',
      possibleCondition: 'Possible Condition',
      compareNotice:
        'The two photos are shown side by side for you to look at. CaneGuard does not compare the two results for you.',
      noteLabel: 'What do you see now?',
      notePlaceholder: 'Write it in your own words',
      saveFollowUp: 'Save Follow-Up',
      savingFollowUp: 'Saving follow-up...',
      retrySaveFollowUp: 'Retry and Save Follow-Up',
      followUpSaved: 'Follow-up saved on this device.',
    },
    whatNow: {
      title: 'What now?',
      checkSigns: 'Check the signs',
      comparePhotos: 'Compare photos',
      saveScan: 'Save Scan',
      saving: 'Saving scan...',
      saved: 'Saved',
      checkAgain: 'Check again in a few days',
    },
    scanCard: {
      title: 'Scan Card',
      photoLabel: 'Scan photo',
      dateLabel: 'Date',
      possibleConditionLabel: 'Possible Condition',
      noteLabel: 'Your note',
      placeLabel: 'Place (optional)',
      placeCardLabel: 'Place',
      placePlaceholder: 'Where you scanned, in your own words',
      aiOnlyLine: 'This result is for decision support only. It does not decide what is wrong with your crop.',
      footer:
        'This is your own scan. The inspector decides if a report is needed.',
      scanIdLabel: 'Scan ID',
      loading: 'Loading your Scan Card…',
      loadError: 'We could not load your Scan Card from this device.',
      retryLoad: 'Try again',
    },
    myScans: {
      title: 'My Scans',
      subtitle: 'Your saved scans on this phone.',
      searchLabel: 'Search my scans',
      searchPlaceholder: 'Search result, place or note',
      filterAll: 'All',
      stateNeedsChecking: 'Needs checking',
      stateFollowedUp: 'Followed up',
      stateSaved: 'Saved',
      countOne: '1 scan',
      countMany: '{count} scans',
      openScan: 'Open scan',
      emptyTitle: 'No scans yet',
      emptyMessage: 'Scan a leaf and it will be saved here.',
      noMatchTitle: 'No matching scans',
      noMatchMessage: 'Try a different search or show all scans.',
      clearFilters: 'Show all scans',
      loading: 'Getting your scans…',
      loadError: 'We could not read your scans on this phone.',
      retryLoad: 'Try again',
      loadMore: 'Show more',
      startScan: 'Start a scan',
      deleteRecords: {
        select: 'Select',
        cancelSelect: 'Cancel',
        selectAll: 'Select all',
        clearAll: 'Clear',
        selectedCount: (count) => `${count} selected`,
        deleteSelected: (count) => `Delete (${count})`,
        locked: 'This one is already with the office, so it cannot be deleted',
        hint: 'You can delete scans you have not sent. Ones already with the office stay.',
        confirmTitle: (count) => (count === 1 ? 'Delete 1 scan?' : `Delete ${count} scans?`),
        confirmMessage: (count) =>
          `${count === 1 ? 'This removes 1 scan' : `This removes ${count} scans`} and their photos from this phone. Anything already sent to the office is not affected. This cannot be undone.`,
        confirmAction: 'Delete',
        cancel: 'Cancel',
        deleting: 'Deleting…',
        deleted: (count) => (count === 1 ? '1 scan deleted' : `${count} scans deleted`),
        partlyDeleted: (deleted, refused) =>
          `${deleted} deleted. ${refused} could not be deleted because they are with the office.`,
        deleteFailed: 'Could not delete — please try again',
      },
    },
    care: {
      requests: { title: 'Your requests', empty: 'You have no requests yet.', loading: 'Loading request', unavailable: 'This request is not available. Check your connection and try again.', retry: 'Try again', open: 'View request', back: 'All requests' },
      followup: { respond: 'Respond', answer: 'Your response', camera: 'Take photo', gallery: 'Choose photo', remove: 'Remove photo', send: 'Send', cancel: 'Close', queued: 'Waiting to send', sent: 'Sent to the office', failed: 'This response could not be sent. The request may have changed.', saveFailed: 'Could not save your response. Try again.', missingInfo: 'Information not provided', missingPhoto: 'Photo not provided', withdrawn: 'The office withdrew this request.', rejected: 'The photo or response could not be accepted. Change it and send again.', unsentResponse: 'Your unsent response', roundLabel: 'Follow-up round', photoLabel: 'Follow-up photo', requestedInformation: 'Information requested', requestedPhoto: 'Photo requested', requestedBoth: 'Information and photo requested', photoNotSaved: 'The photo was not saved. Please take it again.'  },
      ask: {
        action: 'Ask the office to look',
        actionHint: 'Optional. Your scan stays on your phone until you ask.',
        difference: 'Check again keeps a new photo of this plant for you to compare. Ask the office to look sends this scan to the office.',
        title: 'Ask the office to look',
        reassurance: 'This is not an official report. There are no wrong answers.',
        willSee: 'The office will see this photo, your barangay and what you choose below. Nothing else.',
        barangayNeeded: 'Choose your barangay so the office knows where to look.',
        barangayUnsupported: 'Choose a barangay from the Nasugbu list.',
        landmarkLabel: 'Near (optional)',
        landmarkPlaceholder: 'e.g. near the creek',
        concernLabel: 'What worries you? (optional)',
        concerns: {
          spreading: 'It is spreading',
          changed_since_last: 'It changed since my last check',
          new_leaves: 'New leaves are affected',
          want_to_be_sure: 'I want to be sure',
        },
        send: 'Ask the office',
        sending: 'Saving…',
        cancel: 'Cancel',
        saved: 'Saved. It will be sent when there is signal.',
        limitReached: 'Saved on your phone. The office already has several of your questions open, so this one will be sent after they are answered.',
        sentNow: 'Sent to the office.',
        saveFailed: 'We could not save your request on this phone. Try again.',
      },
      track: {
        heading: 'Your question to the office',
        steps: { sent: 'Sent', looking: 'Looking', advice: 'Advice ready' },
        queued: 'Saved on your phone. It will be sent when there is signal.',
        limitReached: 'The office already has several of your questions open. This one is saved and will be sent after they are answered.',
        sent: 'The office has your question.',
        looking: 'The office is looking at your photo.',
        advice: 'The office replied.',
        officeSays: 'From the office',
        replyAdviceLabel: 'Advice',
        replyNoteLabel: 'Note from the officer',
        failed: 'This question could not be sent. You can ask again.',
        askAgain: 'Ask again',
        removeUnsent: 'Remove this question',
      },
      photo: {
        action: 'Add this photo to my request',
        hint: 'The office is already looking at this plant. Add this new photo so they can see how it changed.',
        pending: 'Photo saved. It will be sent when you have signal.',
        sent: 'Photo sent to the office.',
        limit: 'The office already has enough photos for this request, so this one was not added.',
        closed: 'The office has finished with this request, so this photo was not added.',
        gone: 'The office no longer has this request, so this photo was not added.',
        failed: 'This photo could not be added.',
        retry: 'Try again',
        dismiss: 'Remove photo',
        addFailed: 'Could not save the photo. Try again.',
        noMoreLimit: 'The office already has two photos for this request.',
        noMoreClosed: 'The office already replied to this request.',
        noMoreGone: 'This request is no longer at the office.',
      },
      advisories: {
        heading: 'From the office',
        forBarangay: 'For your barangay',
        setBarangay: 'Set your barangay to get guidance for your area.',
        setBarangayAction: 'Set barangay',
        unsupportedBarangay: 'So far the office has guidance only for barangays in Nasugbu. Check or change your barangay in Settings.',
        unsupportedBarangayAction: 'Open Settings',
        pushOffEmpty: 'No new guidance right now. Turn on notifications to be told when the office shares some.',
        pushOffWithGuidance: 'Turn on notifications to be told when new guidance arrives.',
        pushOffAction: 'Turn on notifications',
        empty: 'No new guidance from the office right now.',
        open: 'Read',
        close: 'Close',
        refresh: 'Refresh',
        refreshing: 'Refreshing…',
        updatedAt: (when) => `Updated ${when}`,
        dates: (published, expires) => `Published ${published} · Until ${expires}`,
      },
      settings: {
        homeBarangayLabel: 'Home barangay',
        homeBarangayDescription: 'Used for guidance from the office. Only the barangay is shared, never your exact location.',
        homeBarangayNotSet: 'Not set',
        homeBarangaySaved: 'Home barangay saved.',
        homeBarangayLocalOnly: 'Saved on this phone. It will update when there is signal.',
        homeBarangayPendingSync: 'Pending sync — will update the office when signal returns.',
        homeBarangayUnsupported: 'This barangay is not on the Nasugbu list. Pick your barangay above so office guidance reaches you.',
        homeBarangayInvalid: 'Please pick a barangay from the Nasugbu list.',
      },
    },
  },
  tl: {
    greeting: {
      morning: 'Magandang umaga',
      afternoon: 'Magandang hapon',
      evening: 'Magandang gabi',
    },
    home: {
      headline: 'Suriin ang iyong mga halaman ngayon.',
      updatesEntry: 'Mga update mula sa opisina',
      updatesEntryUnread: (count) => `${count} bago`,
      updatesEntryHint: 'Buksan ang mga payo at update sa pagsusuri',
      offline: 'Walang internet',
      knowSigns: 'Kilalanin ang mga palatandaan',
      referencePhoto: 'Litrato bilang gabay',
      fieldGuideLabel: 'Buksan ang gabay sa bukid para sa mga sakit at peste ng tubo',
      signPhrases: {
        healthy: 'Pantay na luntiang dahon',
        mosaic: 'Mapusyaw na berdeng batik',
        rust: 'Kulay-kahel na butlig sa ilalim',
        smut: 'Maitim na latigo sa usbong',
        rssi: 'Insektong may pulang guhit',
      },
    },
    tabs: {
      home: 'Tahanan', scan: 'Mag-scan', myScans: 'Aking mga Scan',
      activityWithUpdates: (count) => `Aking mga Scan, ${count} hindi pa nababasang update sa opisina`,
    },
    officeUpdates: {
      pill: (count) => `${count} update sa opisina`,
      open: 'Buksan ang mga update sa opisina', dismiss: 'Itago muna ang mga update sa opisina', close: 'Isara ang mga update sa opisina',
      title: 'Mga update mula sa opisina', unread: (count) => `${count} hindi pa nababasang update mula sa opisina.`,
      allRead: 'Nabasa na ang lahat ng update sa opisina.', markAllRead: 'Markahang nabasa ang lahat', markAllReadLabel: 'Markahang nabasa ang lahat ng update sa opisina',
      loadError: 'Hindi makuha ang mga update sa opisina.', readError: 'Hindi mamarkahang nabasa ang update na ito.',
      partial: 'May ilang update sa opisina na hindi nakuha.',
      empty: 'Lalabas dito ang mga resulta ng pagsusuri ng opisina at mga pagbisita matapos mag-refresh.',
      farmerEmpty: 'Lalabas dito ang mga payo at update ng opisina sa pagsusuri.',
      farmerFilterEmpty: {
        all: 'Lalabas dito ang mga payo at update ng opisina sa pagsusuri.',
        advisories: 'Wala pang payo mula sa opisina.',
        unread: 'Nabasa na ninyo ang lahat ng update.',
      },
      unreadLabel: 'Hindi pa nababasa', notOnPhone: 'Wala sa teleponong ito: buksan sa web',
      markedRead: 'Namarkahang nabasa ang mga update', caseActivity: 'Aktibidad sa kaso', recently: 'Kamakailan',
      screenTitle: 'Mga update', seeAll: 'Tingnan ang lahat ng update', seeAllLabel: 'Tingnan ang lahat ng update mula sa opisina',
      undo: 'I-undo', undoLabel: 'I-undo ang pagmarka na nabasa ang lahat ng update',
      filtersLabel: 'I-filter ang mga update',
      filters: { all: 'Lahat', todo: 'Gagawin', advisories: 'Mga payo', unread: 'Hindi pa nabasa' },
      filterLabel: (label, count) => `${label}, ${count}`,
      filterEmpty: {
        all: 'Lalabas dito ang mga resulta ng pagsusuri ng opisina at mga pagbisita matapos mag-refresh.',
        todo: 'Walang kailangang gawin ngayon.',
        advisories: 'Wala pang payo mula sa opisina.',
        unread: 'Nabasa mo na ang lahat ng update.',
      },
      groups: { today: 'Ngayon', yesterday: 'Kahapon', thisWeek: 'Mas maaga ngayong linggo', older: 'Mas luma' },
      relative: {
        justNow: 'Ngayon lang',
        minutes: (count) => `${count}m ang nakalipas`,
        hours: (count) => `${count}h ang nakalipas`,
        yesterday: 'Kahapon',
        days: (count) => `${count}d ang nakalipas`,
      },
      markRead: 'Markahang nabasa', markUnread: 'Markahang hindi pa nabasa', archive: 'I-archive', archived: 'Na-archive ang update',
      undoArchiveLabel: 'I-undo ang pag-archive ng update na ito', cancel: 'Kanselahin',
      rowMenuLabel: (title) => `Iba pang aksyon para sa ${title}`, rowMenuHint: 'Bubuksan ang markahang nabasa at i-archive',
      moreCount: (count) => `+${count} pa`,
      moreLabel: (count) => `Ipakita ang ${count} pang update para sa kasong ito`,
      showLess: 'Ipakita nang kaunti', showLessLabel: 'Ipakita ang mas kaunting update para sa kasong ito',
      categories: { action_needed: 'Kailangang gawin', advisory: 'Payo', update: 'Update', reminder: 'Paalala' },
      actions: {
        open_assignment: 'Buksan ang pagbisita', answer_request: 'Sagutin ang hiling', review_case: 'Suriin ang kaso',
        finish_review: 'Tapusin ang pagsusuri', read_answer: 'Basahin ang sagot', read_advisory: 'Basahin ang payo',
        view_result: 'Tingnan ang resulta', open_weekly_report: 'Buksan ang lingguhang ulat', open_inquiry: 'Buksan ang hiling',
      },
      why: {
        item: 'Bakit ko ito nakikita?', itemLabel: 'Bakit ko nakikita ang update na ito?',
        title: 'Bakit ito dumating', settings: 'Mga setting ng abiso', settingsLabel: 'Buksan ang mga setting ng abiso',
        thisCase: 'kasong ito',
        inquiryFollowup: { farmer: 'Humingi ang opisina ng dagdag na impormasyon tungkol sa hiling mo.', inspector: 'Humingi ng dagdag na impormasyon ang opisina.' },
        fallback: {
          inspector: 'Dumating ito dahil tungkol ito sa kasong konektado sa iyo.',
          farmer: 'Ipinadala ito ng opisina tungkol sa kasong konektado sa inyo bilang magsasaka.',
        },
        reasons: {
          farmer_inquiry_reply: { inspector: 'Sumagot ang opisina sa hiling ng magsasaka.', farmer: 'Sumagot ang opisina sa iyong hiling.' },
          follow_up_due: { inspector: 'Nakatalaga sa iyo ang pagbisita sa {reference_code}, at lumampas na ang target na petsa.' },
          follow_up_reminder: { inspector: 'Nakatalaga sa iyo ang malapit nang pagbisita sa {reference_code} para tingnan kung gumana ang payo ng opisina.' },
          field_validation_assigned: { inspector: 'Nakatalaga ka na bumisita sa {reference_code}.' },
          details_requested: { inspector: 'Ikaw ang nagpadala ng ulat para sa {reference_code}, kaya sa iyo humingi ng detalye ang opisina.' },
          new_case_submitted: { inspector: 'May bagong kaso, {reference_code}, na kailangang suriin.' },
          field_validation_completed: { inspector: 'Tapos na ang pagbisita sa bukid para sa {reference_code}.' },
          details_received: { inspector: 'Dumating na ang dagdag na detalye para sa {reference_code}.' },
          advisory_available: {
            inspector: 'Ikaw ang nagpadala ng ulat para sa {reference_code}, kaya sa iyo dumarating ang payo ng opisina.',
            farmer: 'Payo para sa {reference_code}, kasong konektado sa inyo bilang magsasaka.',
          },
          office_review_completed: {
            inspector: 'Ikaw ang nag-ulat o bumisita sa {reference_code}, kaya ipinapaalam sa iyo ang resulta ng pagsusuri.',
            farmer: 'Natapos na ng opisina ang pagsusuri sa {reference_code}, kasong konektado sa inyo bilang magsasaka.',
          },
          field_validation_assignment_changed: { inspector: 'Nakatalaga sa iyo ang pagbisita sa {reference_code}, at may binago rito ang opisina.' },
          field_validation_assignment_reassigned: { inspector: 'Ikaw dati ang nakatalagang bumisita sa {reference_code}. Ibinigay na ito sa iba.' },
          details_request_withdrawn: { inspector: 'Ikaw ang nagpadala ng ulat para sa {reference_code}, at hindi na kailangan ng opisina ang detalyeng hiningi nito.' },
          weekly_report_reminder: { inspector: 'Oras na para ipadala ang lingguhang ulat mo.' },
        },
      },
      freshness: {
        justNow: 'Na-update ngayon lang',
        minutes: (count) => `Na-update ${count}m ang nakalipas`,
        hours: (count) => `Na-update ${count}h ang nakalipas`,
        days: (count) => `Na-update ${count}d ang nakalipas`,
        never: 'Wala pang update',
        offline: (time) => `Walang internet · ipinapakita ang mga naka-save na update mula ${time}`,
        offlineNoTime: 'Walang internet · ipinapakita ang mga naka-save na update',
        failed: (time) => `Hindi ma-refresh · ipinapakita ang mga naka-save na update mula ${time}`,
        failedNoTime: 'Hindi ma-refresh · ipinapakita ang mga naka-save na update',
        retry: 'Subukan muli', retryLabel: 'Subukang i-refresh muli ang mga update', refreshing: 'Nag-a-update…',
      },
      eventText: {
        follow_up_due: { title: 'Kailangan nang balikan: {reference_code}', message: 'Bisitahin muli ang bukid bago ang {target_visit_date}.' },
        follow_up_reminder: { title: 'Malapit na ang balik-pagbisita: {reference_code}', message: 'Tingnan kung gumana ang payo bago ang {target_visit_date}.' },
        field_validation_assigned: { title: 'May bagong pagbisita sa bukid: {reference_code}' },
        details_requested: { title: 'Humihingi ng dagdag na detalye ang opisina: {reference_code}' },
        new_case_submitted: { title: 'Bagong kasong dapat suriin: {reference_code}' },
        field_validation_completed: { title: 'Tapos na ang pagbisita sa bukid: {reference_code}' },
        details_received: { title: 'Natanggap na ang mga detalye: {reference_code}' },
        advisory_available: { title: 'May payo mula sa opisina: {reference_code}' },
        office_review_completed: { title: 'Tapos na ang pagsusuri ng opisina: {reference_code}' },
        field_validation_assignment_changed: { title: 'Nabago ang pagbisita sa bukid: {reference_code}' },
        field_validation_assignment_reassigned: { title: 'Inilipat sa iba ang pagbisita sa bukid: {reference_code}' },
        details_request_withdrawn: { title: 'Binawi ang hiling na detalye: {reference_code}' },
        weekly_report_reminder: { title: 'Paalala sa lingguhang ulat', message: 'Ipadala ang lingguhang ulat para sa {week}.' },
      },
    },

    record: {
      title: 'Na-save na scan',
      loading: 'Kinukuha ang iyong scan',
      unavailable: 'Hindi makita ang scan',
      unavailableMessage: 'Hindi makita ang scan na ito sa teleponong ito.',
      tryAgain: 'Subukan muli',
      imageUnavailable: 'Wala ang na-save na litrato',
      backLabel: 'Bumalik',
      deleteAction: 'Burahin ang scan na ito',
      deleting: 'Binubura...',
      deleteConfirmTitle: 'Burahin ang scan na ito?',
      deleteConfirmMessage:
        'Aalisin nito ang scan at ang litrato nito sa teleponong ito. Hindi na ito maibabalik.',
      deleteConfirm: 'Burahin',
      cancel: 'Kanselahin',
      deleteHint: 'Burahin ang scan na ito at ang na-save na litrato',
      deleted: 'Nabura ang scan',
      deleteFailed: 'Hindi nabura ang scan — subukan muli',
      imageCleanupFailed: 'Nabura ang scan, pero hindi naalis ang litrato nito sa teleponong ito.',
    },
    result: {
      saveFailed: 'Hindi na-save ang scan sa teleponong ito. Subukan muli.',
      saved: 'Na-save ang scan',
      discardFailed: 'Hindi maitapon ang na-save na scan — subukan muli',
      discarded: 'Itinapon ang scan',
      recoveryTitle: 'Walang kumpletong resulta ng scan',
      recoveryMessage: 'Hindi makita ang resulta ng scan. Bumalik sa Scan at subukan muli.',
      recoveryAction: 'Bumalik sa Scan',
      imageLabel: 'Larawan ng tubo na sinuri',
      closeLabel: 'Kanselahin at bumalik sa home',
      decisionSupport: {
        healthy: 'Posibleng Kondisyon lamang ito. Hindi pinakamataas ang marka ng app sa Mosaic, Rust, Smut, o RSSI. Hindi nito sinasabi kung ano ang tiyak na sakit.',
        mosaic: 'Posibleng Kondisyon lamang ito. Maaaring makita ang Mosaic bilang hindi pantay na mapusyaw at maitim na kulay o batik sa dahon. Hindi nito sinasabi kung ano ang tiyak na sakit.',
        rust: 'Posibleng Kondisyon lamang ito. Maaaring makita ang Rust bilang mga batik o butlig na kahel-kayumanggi o kulay-kalawang. Hindi nito sinasabi kung ano ang tiyak na sakit.',
        smut: 'Posibleng Kondisyon lamang ito. Tingnan kung may maitim at parang latigong tubo mula sa gitnang usbong o tangkay, ngunit huwag ituring na tiyak ang nakikita o resulta ng app.',
        rssi: 'Posibleng Kondisyon lamang ito. Tingnan ang ilalim ng mga mababang dahon para sa maliliit na insektong may pulang guhit, malagkit na likidong parang pulot, o itim na amag, ngunit huwag ituring na tiyak ang nakikita o resulta ng app. Magtanong sa agriculture officer bago kumilos.',
        unknown: 'Pantulong lamang sa pagpapasya ang resultang ito. Hindi nito sinasabi kung ano ang tiyak na sakit.',
      },
      aboutTitle: 'Tungkol sa resultang ito',
      scoresTitle: 'Mga marka ng app',
      explanations: {
        healthy: { message: 'Pinakamataas ang markang ibinigay ng app sa Healthy batay sa isinumiteng larawan.', description: 'Hindi Mosaic, Rust, Smut, o RSSI ang may pinakamataas na marka.' },
        rssi: { message: 'Pinakamataas ang markang ibinigay ng app sa RSSI batay sa isinumiteng larawan.', description: 'Ang RSSI ay peste na sumisipsip ng katas, hindi sakit sa dahon. Maaaring may maliliit na insektong may pulang guhit, malagkit na likidong parang pulot, o itim na amag, higit sa ilalim ng mga mababang dahon. Paglalarawan lamang ito ng nakikita at hindi pagpapatunay ng pagkakaroon ng peste.' },
        mosaic: { message: 'Pinakamataas ang markang ibinigay ng app sa Mosaic batay sa isinumiteng larawan.', description: 'Maaaring magpakita ang Mosaic ng hindi pantay na mapusyaw at maitim na kulay o batik sa dahon.' },
        rust: { message: 'Pinakamataas ang markang ibinigay ng app sa Rust batay sa isinumiteng larawan.', description: 'Maaaring magpakita ang Rust ng kahel-kayumanggi o kulay-kalawang na batik at butlig sa dahon.' },
        smut: { message: 'Pinakamataas ang markang ibinigay ng app sa Smut batay sa isinumiteng larawan.', description: 'Maaaring may maitim at parang latigong tubo mula sa gitnang usbong o tangkay. Paglalarawan lamang ito ng nakikita at hindi pagpapatunay ng sakit.' },
        unknown: { message: 'Hindi matukoy ng app ang resultang ito.', description: 'Hindi kinikilala ng bersyong ito ng app ang resulta.' },
      },
      consistency: {
        consistent: { title: 'Tugma ang checklist', message: 'Tugma sa Posibleng Kondisyon ang mga napiling palatandaan.' },
        inconsistent: { title: 'Hindi tugma ang checklist', message: 'Hindi tugma sa Posibleng Kondisyon ang mga napili mong palatandaan. Magkahiwalay na itinatabi ang dalawa.' },
        'not-applicable': { title: 'Hindi maihahambing ang checklist', message: 'Higit sa isang pattern ang napili para sa scan na ito.' },
        'not-enough-information': { title: 'Kulang ang impormasyon sa checklist', message: 'Walang malinaw na palatandaan ng sintomas kaya hindi matukoy kung tugma ang checklist.' },
      },
      qualityTitle: 'Paunawa sa kalidad ng larawan',
      qualityIndependence: 'Hindi binago ng mga paunawang ito ang resulta.',
      qualityWarnings: {
        'low-resolution': 'Mababa ang linaw ng larawan. Lumapit at ituon ang apektadong bahagi.',
        'too-dark': 'Maaaring madilim ang larawan. Kunan muli sa mas maliwanag na lugar.',
        'too-bright': 'Maaaring masyadong maliwanag ang larawan. Iwasan ang silaw kapag kumukuha muli.',
        'low-contrast': 'Mahina ang pagkakaiba ng liwanag sa larawan. Gumamit ng pantay na ilaw at tiyaking kita ang apektadong bahagi.',
      },
      headerTitle: 'Resulta ng scan',
      pill: 'Resulta ng app',
      cautionTitle: 'Suriin bago i-save',
      lowConfidence:
        'Hindi tiyak ang resultang ito. Puwede mo pa ring itago ito bilang scan, o mag-scan ulit para sa mas malinaw na litrato.',
      cautionNote:
        'Hindi binabago ng babalang ito ang resulta. Puwede kang mag-scan ulit para sa mas malinaw na litrato o itago ang scan na ito.',
      mismatch:
        'Hindi tugma ang mga napili mong palatandaan sa Posibleng Kondisyon na ito. Magkahiwalay na itinatabi ang dalawa.',
      outcomeSaved: 'Na-save ang scan sa teleponong ito',
      outcomeChoose: 'Piliin ang susunod na gagawin',
      outcomeFailed: 'Pumili ng ibang gagawin',
      outcomeSavedMessage: 'Na-save ang scan na ito sa teleponong ito.',
      outcomeChooseMessage: 'Itinatago ng I-save ang Scan ang scan na ito sa teleponong ito.',
      scanAgain: 'Mag-scan ulit',
      whyTitle: 'Bakit ito ang resulta?',
      moreActions: 'Iba pang gagawin',
      fieldGuide: 'Gabay sa bukid',
      cancelScan: 'Kanselahin ang scan',
      openSaved: 'Buksan ang na-save na scan',
      cancelTitle: 'Kanselahin ang scan?',
      cancelMessage: 'Itago ang hindi pa tapos na scan para ituloy mamaya, o itapon ito?',
      keepDraft: 'Itago',
      discardDraft: 'Itapon',
    },
    actions: {
      startScan: 'Magsimula ng pag-scan',
      fieldGuide: 'Gabay sa bukid',
      openSettings: 'Mga setting',
    },
    settings: {
      languageLabel: 'Language / Wika',
      languageDescription: 'Piliin ang wika para sa mga screen ng magsasaka',
      english: 'Ingles',
      tagalog: 'Tagalog',
    },
    settingsScreen: {
      title: 'Mga setting', displaySection: 'ITSURA AT ACCESSIBILITY', darkMode: 'Madilim na itsura',
      darkModeDescription: 'Gumamit ng mas madilim na itsura sa buong CaneGuard', fieldGuideSection: 'GABAY SA BUKID',
      fieldGuideTitle: 'Gabay sa bukid', fieldGuideDescription: 'Alamin ang tungkol sa mga sakit at peste ng tubo',
      accountSection: 'ACCOUNT AT SEGURIDAD', fallbackName: 'Magsasaka', fallbackAccount: 'Authenticated na mobile account',
      accountSecurity: 'Seguridad ng account', accountSecurityDescription: 'Password, email, device, at biometric na mga kontrol',
      logout: 'Mag-log out', logoutAccessibility: 'Mag-log out sa iyong account', clearCached: 'Burahin ang na-download na datos ng opisina',
      clearingCached: 'Binubura ang na-download na datos…', clearCachedAccessibility: 'Burahin lamang ang na-download na datos ng opisina',
      removeLocal: 'Alisin ang lahat ng lokal na tala', removingLocal: 'Inaalis ang mga lokal na tala…',
      removeLocalAccessibility: 'Alisin ang lahat ng lokal na tala para sa account na ito', aboutSection: 'TUNGKOL SA APP', appName: 'Pangalan ng app', version: 'Bersyon',
      logoutDialogTitle: 'Mag-log out?', logoutDialogMessage: 'Isinasara ng pag-log out ang session sa server at inaalis ang protektadong kredensyal. Mananatili sa teleponong ito ang mga na-save at hindi pa tapos na scan; alisin ang mga lokal na tala bago ito ipagamit sa iba.',
      logoutDialogConfirm: 'Mag-log out', loggingOut: 'Nagla-log out…', signingOutMessage: 'Nagla-log out. Panatilihing bukas ang CaneGuard.',
      logoutIncomplete: 'Hindi kumpleto ang pag-log out', logoutIncompleteMessage: 'Hindi naalis ng CaneGuard ang ligtas na imbakan ng session. I-restart ang app at subukan muli.',
      signedOutLocally: 'Naka-log out sa device', remoteLogoutMessage: 'Hindi makontak ang server, kaya maaaring manatiling aktibo ang remote session hanggang mag-expire o mabawi ito.',
      signedOut: 'Naka-log out', clearCachedTitle: 'Burahin ang na-download na datos ng opisina?',
      clearCachedMessage: 'Aalisin nito ang mga pagbisita at update sa opisina na maaaring i-download muli. Mananatili sa teleponong ito ang mga na-save na scan, scan na hindi pa tapos, ulat, hangganan at kumpletong pagbisita.',
      cancel: 'Kanselahin', clearCachedConfirm: 'Burahin ang na-download na datos', cachedCleared: 'Nabura ang na-download na datos ng opisina',
      cachedClearFailed: 'Hindi nabura ang na-download na datos', removeLocalTitle: 'Alisin ang lahat ng lokal na tala?',
      removeLocalMessage: 'Hindi na ito maibabalik. Hindi mababago ang datos sa server at ng ibang account.',
      removeLocalConfirm: 'Alisin ang mga lokal na tala', continueLocalRemoval: 'Magpatuloy sa pagbura ng mga item sa teleponong ito lamang',
      localItemsTitle: 'Burahin ang mga item na nasa teleponong ito lamang?', keepWork: 'Panatilihin ang aking gawain', deleteLocalItems: 'Burahin ang mga item sa teleponong ito lamang',
      removeLocalBusy: 'May ipinapadalang datos. Hintaying matapos ito, saka suriin muli ang mga lokal na tala.',
      removeLocalFailed: 'Hindi naalis ang mga lokal na tala', removeLocalWarning: 'Naalis ang mga lokal na tala ngunit may babala sa paglilinis',
      removedWithWarnings: 'Naalis ang mga lokal na tala, ngunit may isa o higit pang litrato na hindi pa mabura.',
      removed: 'Inalis sa teleponong ito ang mga na-save na scan, scan na hindi pa tapos, ulat, hangganan, pagbisita at naka-cache na datos ng account.',
      localItemsNote: (count) => `Nasa teleponong ito lamang ang ${count} na-save na item.`,
      cachedClearedMessage: (count) => `Inalis ang ${count} na-download na item. Napanatili ang mga na-save na scan at scan na hindi pa tapos.`,
      removalCounts: (counts) => `${counts.reports} ulat · ${counts.visits} pagbisita · ${counts.boundaries} hangganan · ${counts.scans} scan · ${counts.drafts} hindi pa tapos · ${counts.assignments} na-download na pagbisita · ${counts.notifications} update sa opisina${counts.requests ? ` · ${counts.requests} tanong sa opisina` : ''}${counts.followups ? ` · ${counts.followups} yugto ng follow-up` : ''}${counts.guidance ? ` · ${counts.guidance} payo para sa barangay` : ''}.`,
      unsentRequestsNote: (count) => `${count} tanong sa opisina ang hindi pa naipapadala. Mananatili ito sa teleponong ito at ipapadala kapag nag-sign in ka ulit at may signal.`,
      localItemsWarning: (count) => `Permanenteng mabubura sa teleponong ito ang ${count} item na dito lamang naka-save.`,
      localItemsDeletionMessage: (count) => `Permanenteng mabubura ang ${count} item na naka-save lamang sa teleponong ito.`
    },
    accountSecurityScreen: {
      title: 'Seguridad ng account',
      subtitle: 'Protektahan ang iyong account nang hindi binabago ang mga ulat at scan na naka-save sa device na ito.',
      fallbackName: 'Magsasaka', fallbackEmail: 'Naka-sign in na mobile account', defaultInstallationName: 'Mobile device ng CaneGuard',
      expiresUnavailable: 'Hindi makuha ang lokal na takdang oras ng session; mag-sign in muli bago magpatuloy.',
      sessionExpiryUnavailable: 'Hindi makuha ang takdang oras ng session. Mag-sign in muli para magkaroon ng server session.',
      biometricAvailable: 'Magagamit ang biometric o screen lock ng telepono para protektahan ang CaneGuard.',
      biometricAvailableDeviceCredential: 'Magagamit ang PIN, pattern o password ng telepono para buksan ang CaneGuard offline.',
      biometricNotEnrolled: 'Walang screen lock ang telepono. Maaari kang gumamit ng 4-digit na Quick PIN ng CaneGuard.',
      biometricUnsupported: 'Walang screen lock ang telepono. Maaari kang gumamit ng 4-digit na Quick PIN ng CaneGuard.',
      biometricUnavailable: 'Hindi magagamit ang lock ng telepono. Maaari kang gumamit ng 4-digit na Quick PIN ng CaneGuard.',
      offlineAccessTitle: 'Paggamit offline',
      offlineAccessOn: 'Naka-on — mananatiling naka-sign in ang account mo kahit walang signal.',
      offlineAccessGrace: 'Gumagana offline (personal na scan) — mag-sign in kapag may signal para sa mga pagbabago sa account.',
      appLockTitle: 'Lock ng app',
      appLockOffDescription: 'Naka-off — direktang bubukas ang CaneGuard. I-on kung may iba pang gumagamit ng teleponong ito.',
      appLockDeviceBiometricOn: 'Naka-on — ginagamit ang fingerprint o screen lock ng telepono kapag binubuksan ang app.',
      appLockDeviceCredentialOn: 'Naka-on — ginagamit ang PIN, pattern o password ng telepono kapag binubuksan ang app.',
      appLockPinOn: 'Naka-on — ginagamit ang iyong 4-digit na Quick PIN ng CaneGuard kapag binubuksan ang app.',
      appLockTurnOff: 'I-off ang lock ng app',
      appLockTurningOff: 'Ina-update…',
      appLockTurnedOffToast: 'Naka-off ang lock ng app',
      appLockTurnedOffMessage: 'Naka-off na ang lock ng app. Mananatiling naka-sign in ang iyong account offline.',
      appLockSetPin: 'Maglagay ng 4-digit na PIN',
      appLockChangePin: 'Palitan ang 4-digit na PIN',
      appLockUseDevice: 'Gamitin ang lock ng telepono',
      changePassword: 'Palitan ang password',
      changePasswordDescription: 'Protektado ang account ng password. Kapag pinalitan ito, mala-log out ang lahat ng aktibong session.',
      openChangePassword: 'Buksan ang form para palitan ang password', changeEmail: 'Palitan ang email',
      changeEmailDescription: (email) => `Kasalukuyang email: ${email}. Kapag pinalitan ito, mala-log out ang lahat ng aktibong session at kailangang beripikahin ang bagong address.`,
      openChangeEmail: 'Buksan ang form para palitan ang email', deviceEnrollment: 'Pag-enroll ng device',
      deviceEnrollmentDescription: (name) => `Pagkakakilanlan ng installation: ${name}.`,
      openDeviceEnrollment: 'Buksan ang form para mag-enroll ng device',
      enrollmentSuccess: 'Na-enroll ang installation na ito gamit ang bagong server session. Hindi nagbago ang ibang session sa iba pang device.',
    },
    accountSecurityForms: {
      common: { close: 'Isara', cancel: 'Kanselahin', discardTitle: 'Itapon ang mga pagbabago?', discardMessage: 'May mga pagbabagong hindi pa nase-save. Itapon ang mga ito?', keepEditing: 'Ipagpatuloy ang pag-edit', discard: 'Itapon' },
      password: { title: 'Palitan ang password', currentPassword: 'Kasalukuyang password', newPassword: 'Bagong password', submit: 'Palitan ang password', updating: 'Ina-update…', confirmTitle: 'Palitan ang password?', confirmMessage: 'Mala-log out ang lahat ng aktibong session kapag pinalitan ang password. Mag-sign in muli gamit ang bagong password.', confirm: 'Kumpirmahin ang pagpapalit', toast: 'Na-update ang password' },
      email: { title: 'Palitan ang email', newEmail: 'Bagong email', currentPassword: 'Kasalukuyang password', confirmPassword: 'Kumpirmahin para palitan ang email', submit: 'Palitan ang email', updating: 'Ina-update…', confirmTitle: 'Palitan ang email?', confirmMessage: 'Mala-log out ang lahat ng aktibong session kapag pinalitan ang email. Kailangang beripikahin ang bagong address.', confirm: 'Kumpirmahin ang pagpapalit', toast: 'Na-update ang email' },
      enrollment: { title: 'Pag-enroll ng device', name: 'Pangalan ng installation', nameHelp: 'Pangalan ng installation na ito sa system ng opisina. Ligtas itong itinatago at hindi ito pagkakakilanlan ng hardware.', namePlaceholder: 'Mobile device ng CaneGuard', currentPassword: 'Kasalukuyang password', confirmPassword: 'Kumpirmahin ang installation na ito', submit: 'I-enroll ang installation na ito', submitting: 'Nag-e-enroll…', confirmTitle: 'I-enroll ang installation na ito?', confirmMessage: 'Gagamit ang installation na ito ng bagong server session. Hindi mababago ang ibang session sa iba pang device.', confirm: 'I-enroll', toast: 'Na-enroll ang device' },
      disableUnlock: { currentPassword: 'Kasalukuyang password', confirmPassword: 'Kumpirmahin para i-off', submitting: 'Ino-off…' },
      appPin: {
        title: '4-digit na Quick PIN',
        onboardingTitle: 'Maglagay ng 4-digit na Quick PIN',
        onboardingHint: 'Walang screen lock ang telepono. Maglagay ng 4-digit na PIN para protektahan ang datos offline, o laktawan muna.',
        pinLabel: '4-digit na PIN',
        pinPlaceholder: 'Ilagay ang 4 na numero',
        confirmLabel: 'Ulitin ang 4-digit na PIN',
        confirmPlaceholder: 'Ilagay muli ang 4 na numero',
        mismatchError: 'Hindi magkatugma ang dalawang PIN.',
        invalidError: 'Maglagay ng eksaktong 4 na numero.',
        submit: 'I-save ang PIN',
        saving: 'Sine-save…',
        skip: 'Hindi muna',
        savedToast: 'Na-save ang Quick PIN',
        unlockTitle: 'Ilagay ang iyong 4-digit na PIN',
        unlockSubtitle: 'Buksan ang CaneGuard offline kahit walang signal.',
        unlockButton: 'Buksan',
        unlocking: 'Binubuksan…',
        passwordInstead: 'Mag-sign in gamit ang password',
      },
    },
    offlineStatus: {
      sectionLabel: 'PAGGAMIT OFFLINE',
      readyTitle: 'Handa offline',
      readyBody: 'Mananatiling naka-sign in ang account mo at magagamit ang iyong mga scan kahit walang signal.',
      graceTitle: 'Gumagana offline (personal na scan)',
      graceBody: 'Maaari ka pa ring mag-scan at tumingin ng mga na-save na scan offline. Mag-sign in kapag may signal para sa mga pagbabago sa account.',
      graceHomeNotice: 'Gumagana offline para sa mga personal na scan. Mag-sign in kapag may signal para i-refresh ang account.',
      signIn: 'Mag-sign in',
      signInAccessibility: 'Mag-sign in ulit para i-refresh ang account mo. Mananatili sa teleponong ito ang mga na-save mong scan.',
      signInFailed: 'Hindi masimulan ang pag-sign in. Subukan muli.',
      needsSignIn: 'Mag-sign in muna para magamit ito.',
    },
    unlock: {
      biometric: {
        title: 'Pagbukas gamit ang biometrics',
        on: 'Naka-on ang pagbukas gamit ang biometrics sa installation na ito.',
        disable: 'I-off ang pagbukas gamit ang biometrics',
        disableToast: 'Naka-off ang biometrics',
        enable: 'I-on ang pagbukas gamit ang biometrics',
        enabling: 'Ino-on…',
        enableToast: 'Naka-on ang biometrics',
        enabledMessage:
          'Naka-on ang pagbukas gamit ang biometrics sa installation na ito. Binubuksan nito ang nakaimbak na session matapos magsara at muling magbukas ang app, pero hindi nito pinahahaba ang bisa ng server session.',
        sessionExpires: (date) =>
          `Mag-e-expire ang session sa ${date}. Hindi ito pinahahaba ng pagbukas gamit ang biometrics.`,
        loginButton: 'Buksan gamit ang biometrics',
        loginAccessibility: 'Buksan gamit ang biometrics',
        loading: 'Binubuksan…',
        passwordOnlyRestartLimit:
          'Password lang ang ginamit sa pag-sign in: kung magsara ang CaneGuard habang offline ka, kailangan mong mag-sign in muli pagbalik ng koneksyon. I-on ang pagbukas gamit ang biometrics sa Seguridad ng account bago ang mga pagbisita para makapagpatuloy offline matapos magsara ang app.',
        readySheetBody:
          'Kapag walang signal, mala-log out ka kapag isinara ang CaneGuard. I-on ang pagbukas gamit ang biometrics para makapagtrabaho ka pa rin offline.',
        readySheetSetUp: 'I-set up ang pagbukas gamit ang biometrics',
        readinessTurnOn: 'I-on ang pagbukas gamit ang biometrics sa Seguridad ng account.',
        homeLine: 'Hindi pa handa para sa offline na trabaho. I-on ang pagbukas gamit ang biometrics.',
        protectedSessionLabel: 'Session na protektado ng biometrics',
        protectedSessionOff:
          'Off — hindi maibabalik ang protektadong session matapos magsara ang app. I-on ang pagbukas gamit ang biometrics sa Seguridad ng account.',
      },
      deviceCredential: {
        title: 'Pagbukas gamit ang device',
        on: 'Naka-on ang pagbukas gamit ang device sa installation na ito.',
        disable: 'I-off ang pagbukas gamit ang device',
        disableToast: 'Naka-off ang pagbukas gamit ang device',
        enable: 'I-on ang pagbukas gamit ang device',
        enabling: 'Ino-on…',
        enableToast: 'Naka-on ang pagbukas gamit ang device',
        enabledMessage:
          'Naka-on ang pagbukas gamit ang device sa installation na ito. Gagamit ito ng PIN, pattern o password ng device para buksan ang nakaimbak na session matapos magsara at muling magbukas ang app, pero hindi nito pinahahaba ang bisa ng server session.',
        sessionExpires: (date) =>
          `Mag-e-expire ang session sa ${date}. Hindi ito pinahahaba ng pagbukas gamit ang device.`,
        loginButton: 'Buksan gamit ang device',
        loginAccessibility: 'Buksan gamit ang device',
        loading: 'Binubuksan…',
        passwordOnlyRestartLimit:
          'Password lang ang ginamit sa pag-sign in: kung magsara ang CaneGuard habang offline ka, kailangan mong mag-sign in muli pagbalik ng koneksyon. I-on ang pagbukas gamit ang device sa Seguridad ng account bago ang mga pagbisita para makapagpatuloy offline matapos magsara ang app.',
        readySheetBody:
          'Kapag walang signal, mala-log out ka kapag isinara ang CaneGuard. I-on ang pagbukas gamit ang device para makapagtrabaho ka pa rin offline.',
        readySheetSetUp: 'I-set up ang pagbukas gamit ang device',
        readinessTurnOn: 'I-on ang pagbukas gamit ang device sa Seguridad ng account.',
        homeLine: 'Hindi pa handa para sa offline na trabaho. I-on ang pagbukas gamit ang device.',
        protectedSessionLabel: 'Session na protektado ng pagbukas gamit ang device',
        protectedSessionOff:
          'Off — hindi maibabalik ang protektadong session matapos magsara ang app. I-on ang pagbukas gamit ang device sa Seguridad ng account.',
      },
    },
    notificationDetails: {
      headerTitle: 'Update mula sa opisina', headerSubtitle: 'Payo mula sa tanggapan ng CaneGuard',
      advisoryLabel: 'Payo', officeMessageLabel: 'Mensahe ng opisina',
      openRelated: 'Buksan ang kaugnay na aktibidad', openRelatedAccessibility: 'Buksan ang kaugnay na aktibidad',
      loading: 'Kinukuha ang update mula sa opisina', unavailableTitle: 'Hindi makita ang update mula sa opisina',
      unavailableMessage: 'Hindi na available sa device na ito ang update mula sa opisina.',
      retry: 'Subukan muli', referenceFallback: 'Update mula sa opisina', recently: 'Kamakailan',
    },
    farmerAdvice: {
      headerTitle: 'Payo mula sa opisina', headerSubtitle: 'Mula sa tanggapan ng CaneGuard',
      adviceLabel: 'Payo', updateLabel: 'Update', referenceLabel: 'Reference code',
      loading: 'Kinukuha ang update', unavailableTitle: 'Hindi makita ang update',
      unavailableMessage: 'Hindi na available ang update na ito. Nawawala ito kapag inalis ng opisina ang koneksyon.',
      retry: 'Subukan muli', backToUpdates: 'Bumalik sa mga update',
    },
    caseLinkNotice: {
      title: 'Koneksyon sa pagbisita',
      body: 'Maaaring ikonekta ng inyong inspektor o ng opisina ang inyong account sa isang pagbisita. Kapag nagawa nila ito, matatanggap ninyo ang mga payo at update ng opisina para sa pagbisitang iyon. Maaari ninyong hilingin sa opisina na alisin ang koneksyon.',
    },
    authErrors: {
      generic: 'Hindi nakumpleto ang pagpapatotoo. Subukan muli.',
      invalidCredentials: 'Hindi tama ang email o password.',
      emailNotVerified: 'Beripikahin ang iyong email bago mag-sign in sa CaneGuard.',
      forbiddenRole: 'Hindi maaaring mag-sign in sa CaneGuard Mobile ang ganitong uri ng account.',
      invalidResetLink: 'Hindi wasto, paso na, o nagamit na ang recovery link. Humiling ng bagong link.',
      invalidVerificationLink: 'Hindi wasto o paso na ang link ng beripikasyon sa email. Humiling ng bagong link.',
      invalidResponse: 'Hindi nakumpleto ng CaneGuard ang pagpapatotoo.',
      rateLimited: 'Masyadong maraming kahilingan. Maghintay sandali at subukan muli.',
      registrationDisabled: 'Hindi bukas ang pagpaparehistro sa publiko. Makipag-ugnayan sa tagapangasiwa ng CaneGuard para humiling ng awtorisadong account.',
      serverUnavailable: 'Hindi makakonekta ang CaneGuard sa server. Suriin ang koneksyon at subukan muli.',
      sessionExpired: 'Hindi na wasto ang iyong session sa CaneGuard.',
      stepUpRequired: 'Ilagay ang kasalukuyang password para magpatuloy.',
      validationError: 'Suriin ang mga naka-highlight na field at subukan muli.',
      signInAgain: 'Mag-sign in muli bago ipagpatuloy ang pagkilos na ito sa account.',
      signInForBiometric: 'Mag-sign in gamit ang password bago i-on ang pagbukas gamit ang device.',
      biometricUnavailable: 'Hindi magagamit ang pagbukas gamit ang device. Mag-sign in gamit ang password.',
      biometricNotEnrolled: 'Mag-set up muna ng malakas na biometric bago ito gamitin.',
      biometricCancelled: 'Kinansela ang pagbukas gamit ang device. Mag-sign in gamit ang password.',
      biometricVerificationFailed: 'Hindi ma-verify ng CaneGuard ang pagbukas gamit ang device. Mag-sign in gamit ang password.',
      biometricEnableFailed: 'Hindi na-on ang pagbukas gamit ang device. Nananatiling aktibo ang session gamit ang password.',
      biometricRevokeWarning: 'Na-off ang pagbukas gamit ang device sa device na ito, pero hindi nabawi ang token sa server.',
      secureStorageUnavailable: 'Hindi magagamit ang ligtas na imbakan ng session. Kinansela ang pag-enroll ng device.',
      appLockUpdateFailed: 'Hindi ma-update ng CaneGuard ang lock ng app ngayon. Subukan muli.',
      appPinSaveFailed: 'Hindi mai-save ng CaneGuard ang iyong 4-digit na Quick PIN sa device na ito.',
      appPinUnavailable: 'Hindi magagamit ang Quick PIN. Mag-sign in gamit ang password.',
      appPinLockedOut: 'Masyadong maraming maling pagsubok ng PIN. Mag-sign in gamit ang password.',
      appPinInvalid: 'Mali ang PIN. Subukan muli o mag-sign in gamit ang password.',
      appPinUnlockFailed: 'Hindi mabuksan gamit ang Quick PIN. Mag-sign in gamit ang password.',
    },
    imagePreview: {
      title: 'Preview ng larawan', noImageTitle: 'Walang napiling larawan',
      noImageMessage: 'Pumili ng larawan mula sa gallery o kumuha ng litrato bago buksan ang preview.',
      chooseImage: 'Pumili ng larawan', camera: 'Camera', gallery: 'Gallery',
      dimensionsUnavailable: 'Hindi makuha ang sukat', pixels: 'pixel',
      imageAccessibility: (source) => `Napiling larawan ng tubo mula sa ${source.toLowerCase()}`,
      loadingImage: 'Kinukuha ang napiling larawan', loading: 'Kinukuha ang larawan…',
      imageUnavailable: 'Hindi makita ang preview ng larawan',
      imageLoadFailed: 'Hindi maipakita ang napiling larawan. Palitan ito at subukan muli.',
      source: 'Pinagmulan', size: 'Sukat',
      checkingNotice: 'Susuriin sa device na ito ang larawan bago ito suriin.',
      replaceSection: 'Kumuha muli / Palitan ang larawan', replaceSummary: 'Camera o gallery',
      replacementHelp: 'Mananatili ang kasalukuyang larawan hanggang pumili ka ng ipapalit. Buburahin ng pamalit ang dating resulta at mga sagot tungkol sa sintomas.',
      replaceShow: 'Ipakita ang mga opsyon sa pagpapalit ng larawan', replaceHide: 'Itago ang mga opsyon sa pagpapalit ng larawan', expandedSummary: 'Itago ang mga opsyon sa pagpapalit',
      replaceCameraAccessibility: 'Kumuha ng ibang litrato gamit ang camera', replaceCamera: 'Kumuha ng ibang litrato',
      replaceGalleryAccessibility: 'Pumili ng ibang larawan mula sa gallery', replaceGallery: 'Pumili ng ibang larawan',
      replacementSelected: 'Napili ang bagong larawan. Inalis ang dating resulta, mga sagot tungkol sa sintomas, at scan na hindi pa tapos.',
      imageReplaced: 'Napaltan ang larawan',
      permissionCanAsk: 'Kailangan ng pahintulot sa camera para kumuha ng larawan ng tubo. Subukang muli.',
      permissionBlocked: 'Naka-off ang pahintulot sa camera. Buksan ang settings ng device para payagan ang CaneGuard.',
      pickerFailedCamera: 'Hindi mabuksan ang camera. Subukan muli.',
      pickerFailedGallery: 'Hindi mabuksan ang gallery. Subukan muli.',
      invalidImage: 'Walang magagamit na lokal na larawan sa pinili mo. Pumili ng ibang litrato.',
      unsupportedImage: 'Hindi suportado ang format ng larawan. Pumili ng JPEG, PNG o WebP na larawan.',
      preparingResult: 'Inihahanda ang resulta ng pagsusuri', checkingImage: 'Sinusuri ang larawan',
      preparingImage: 'Inihahanda ang larawan', modelLoading: 'Inihahanda bago suriin…',
      modelError: 'Hindi maihanda ang pagsusuri sa teleponong ito. I-restart ang app at subukan muli.',
      analysisComplete: 'Tapos na ang pagsusuri. Buksan ang resulta para repasuhin at i-save ang scan.',
      imageReady: 'Handa na ang larawan. Subukang muli ang pagsusuri para magpatuloy.',
      analysisWaiting: 'Mananatili rito ang pagsusuri hanggang matapos ito.',
      analysisFailed: 'Hindi natapos ang pagsusuri sa device. Subukan muli.',
      statusIdle: 'Walang napiling larawan', statusImageSelected: 'Napili ang larawan',
      statusPreprocessing: 'Inihahanda ang larawan', statusAnalyzing: 'Sinusuri ang larawan',
      statusPreparingResult: 'Inihahanda ang resulta', statusCompleted: 'Tapos na ang pagsusuri', statusError: 'May error sa pagsusuri',
      imagePreparationFailed: 'Hindi naihanda ang napiling larawan. Palitan ito at subukan muli.',
      cancelAccessibility: 'Kanselahin ang scan at bumalik sa home',
      cancel: 'Kanselahin ang scan', startNew: 'Bagong scan',
      viewResultAccessibility: 'Tingnan ang resulta ng pagsusuri', viewResult: 'Tingnan ang resulta',
      analyzeAccessibility: 'Suriin ang napiling larawan', analyzing: 'Sinusuri…',
      prepareImage: 'Inihahanda ang larawan…', analyze: 'Suriin',
      retrySetupAccessibility: 'Subukang muli ang paghahanda ng pagsusuri', retrySetup: 'Subukang muli ang paghahanda',
      cancelTitle: 'Kanselahin ang scan?',
      cancelMessage: 'Itago ang scan na ito para ituloy mamaya, o itapon ito bago bumalik sa Home?',
      keepDraft: 'Itago para ituloy', discardDraft: 'Itapon ang scan',
      proceedAnyway: 'Gamitin pa rin ang larawan (may babala sa kalidad)',
      proceedAnywayHint: 'Mahirap iwasan ang matinding sikat ng araw o dilim sa bukid. Naka-save ang babala kasama ng scan na ito, at maaaring hindi gaanong sigurado ang resulta.',
      usedAnywayNotice: 'Pinili mong gamitin ang larawang ito kahit may babala sa kalidad. Naka-save ang babala kasama ng scan na ito.',
    },
    checklist: {
      title: 'Suriin ang larawan',
      question: 'Alin sa mga larawan ang pinakakamukha ng halaman mo?',
      questionHint: 'Naka-save ang pinili mo kasama ng scan na ito. Hindi nito binabago ang resulta.',
      questionLocked: 'Makakapili ka kapag nakita ng app na tubo ang larawan.',
      checking: 'Sinusuri ang larawan mo…',
      yourPhoto: 'Ang larawan mo ng tubo',
      continue: 'Magpatuloy', continueWaiting: 'Sinusuri ang larawan…', continueNeedsChoice: 'Pumili ng larawan',
      continueAccessibility: 'Magpatuloy sa resulta',
      cancelAccessibility: 'Kanselahin ang scan at bumalik sa Tahanan',
      pictureNames: {
        mosaic: 'Mosaic', rust: 'Kalawang (Rust)', smut: 'Smut (itim na latigo)', rssi: 'RSSI (peste)',
        none: 'Mukhang malusog', 'something-else': 'Iba pa', 'unable-to-tell': 'Hindi sigurado',
      },
      optionLabels: {
        mosaic: 'Mapusyaw na berde o madilaw na tagpi sa gitna ng normal na berdeng dahon',
        rust: 'Kulay-kahel na kayumangging batik sa dahon, higit sa ilalim',
        smut: 'Mahaba, manipis at itim na tumutubo sa dulo ng halaman',
        rssi: 'Maliliit na insektong may pulang guhit na nagkukumpulan sa ilalim ng ibabang dahon',
        none: 'Walang tugma sa nakikita ko ang mga larawan',
        'something-else': 'Iba pa',
        'unable-to-tell': 'Hindi sigurado',
      },
      states: {
        'no-photo': { title: 'Walang napiling larawan', detail: 'Kumuha o pumili ng larawan ng tubo para magsimula.' },
        'checking-photo': { title: 'Sinusuri ang larawan mo…', detail: 'Tinitingnan ang liwanag at linaw…' },
        'photo-rejected': { title: 'Hindi nagamit ang larawan', detail: 'Hindi nasuri ang larawang ito. Gumamit ng bagong larawan.' },
        'waiting-model': { title: 'Sinusuri ang larawan mo…', detail: 'Inihahanda ang pagsusuri…' },
        'checking-sugarcane': { title: 'Sinusuri ang larawan mo…', detail: 'Tinitiyak na tubo ito…' },
        'not-sugarcane': {
          title: 'Hindi nagamit ang larawan',
          detail: 'Walang nakitang tubo sa larawang ito, kaya hindi ito nasuri. Kumuha ng bagong larawan ng dahon, tangkay o usbong ng tubo at punuin ng halaman ang larawan.',
        },
        'photo-unusable': { title: 'Hindi masuri ang larawang ito', detail: 'Hindi magamit ang larawang ito.' },
        'model-failed': { title: 'Hindi natapos ang pagsusuri', detail: 'Hindi natapos ang pagsusuri. Hindi nasuri ang larawan mo. Subukan muli.' },
        'check-failed': { title: 'Hindi magamit ang larawan', detail: 'Hindi nasuri ang larawang ito. Gumamit ng bagong larawan.' },
        analysing: { title: 'Sinusuri ang larawan mo…', detail: 'May nakitang tubo. Binabasa ang larawan…' },
        result: { title: 'Nasuri na ang larawan', detail: 'Nasuri na ang larawan. Pumili ng larawan, saka magpatuloy.' },
        'result-doubtful': { title: 'Nasuri na ang larawan', detail: 'Nasuri na ang larawan. Pumili ng larawan, saka magpatuloy.' },
      },
      qualityWarnings: {
        'low-resolution': 'Hindi sapat ang linaw ng larawan. Lumapit at itutok ang kamera sa apektadong bahagi.',
        'too-dark': 'Maaaring masyadong madilim ang larawan. Kumuha ulit kung saan mas maliwanag.',
        'too-bright': 'Maaaring masyadong maliwanag ang larawan. Iwasan ang silaw at diretsong sikat ng araw kapag kukuha ulit.',
        'low-contrast': 'Mukhang malabo ang larawan. Gumamit ng pantay na liwanag at ipakita nang malinaw ang apektadong bahagi.',
      },
      failedTitle: 'Mahirap basahin ang larawang ito',
      failedHint: 'Mas malinaw ang resulta ng bagong larawan.',
      tryAgain: 'Subukan muli', goHome: 'Pumunta sa Tahanan',
      discardAccessibility: 'Itapon ang scan na ito at pumunta sa Tahanan',
      notSugarcaneTitle: 'Mukhang hindi ito tubo',
      notSugarcaneBody: 'Hindi nasuri ang larawang ito. Walang na-save o naipadala.',
      notSugarcaneTip: 'Kumuha ng malapit at maliwanag na larawan ng dahon, tangkay o usbong ng tubo. Punuin ng halaman ang larawan.',
      notSugarcaneHint: 'Maaaring mali ang pagsusuri. Kung tubo ito, ituloy gamit ang larawang ito.',
      notSugarcaneUseAnyway: 'Gamitin pa rin ang larawang ito',
      keptToast: 'Itinago ang scan para ituloy mamaya',
      keepFailedToast: 'Hindi maitago ang scan sa telepono — subukan muli',
      discardFailedToast: 'Hindi maalis ang naitagong scan — subukan muli',
      discardedToast: 'Itinapon ang scan',
    },
    scanScreen: {
      title: 'Mag-scan ng tubo', intro: 'Magdagdag ng malinaw na litrato ng apektadong dahon, tangkay o gitnang usbong.',
      errorTitle: 'Hindi naidagdag ang larawan', photoNotUsable: "Hindi magagamit ang larawang ito. Kumuha o pumili ng bago.", recoveryUnverified: 'May naantalang pagpili ng larawan pero hindi matiyak ang pinagmulan nito. Piliin muli ang larawan.',
      recoveryFailed: 'Hindi maibalik ang naantalang pagpili ng larawan. Subukan muli.',
      deviceSettingsFailed: 'Hindi mabuksan ang settings ng device. Buksan ang Settings at payagan ang paggamit ng camera.',
      permissionCanAsk: 'Kailangan ang pahintulot sa camera para kunan ng tubo. Subukang muli.',
      permissionBlocked: 'Naka-off ang pahintulot sa camera. Buksan ang settings ng device para payagan ang CaneGuard.',
      cameraFailed: 'Hindi mabuksan ang camera. Subukan muli.', galleryFailed: 'Hindi mabuksan ang gallery. Subukan muli.',
      invalidImage: 'Walang magagamit na lokal na larawan sa pinili mo. Pumili ng ibang litrato.',
      unsupportedImage: 'Hindi suportado ang format ng larawan. Pumili ng JPEG, PNG o WebP na larawan.',
      savingDraft: 'Sine-save sa device…',
      savedDraftTimed: (time) => `Na-save sa device · ${time}. Puwede mong isara ang CaneGuard at ituloy ang scan na ito.`,
      savedDraft: 'Na-save sa device. Puwede mong isara ang CaneGuard at ituloy ang scan na ito.',
      failedDraft: 'Hindi na-save sa device. Nananatiling bukas ang larawan — palitan ito o panatilihing bukas ang screen.',
      idleDraft: 'Hindi pa na-save sa device.', cameraBusy: 'Binubuksan ang camera…', takePhoto: 'Kumuha ng litrato',
      galleryBusy: 'Binubuksan ang gallery…', chooseFromDevice: 'Pumili mula sa device',
      cancelTitle: 'Kanselahin ang scan?', cancelMessage: 'Itago ang kasalukuyang scan o itapon ito bago bumalik sa home?',
      keepDraft: 'Itago para ituloy', discardDraft: 'Itapon ang scan', selectedImage: 'Kasalukuyang piniling larawan ng tubo',
      imageSelected: 'Napili ang larawan', selectedImageHelp: 'Tingnan ang napiling larawan o magsimula ng bagong scan.',
      checkingImage: 'Sinusuri kung may napiling larawan', checkingRecovery: 'Sinusuri ng CaneGuard kung naputol ang huling pagpili ng larawan sa Android.',
      noImage: 'Wala pang naidagdag na larawan', photoTip: 'Gumamit ng maliwanag at malinaw na larawan para sa mas kapaki-pakinabang na resulta.',
      cameraSettings: 'Buksan ang Settings', tryCamera: 'Subukan muli ang camera', takeAnother: 'Kumuha ng ibang litrato',
      replaceImage: 'Kumuha ng ibang litrato para palitan ang napili', chooseAnother: 'Pumili ng ibang larawan',
      clearAndStart: 'Burahin ang kasalukuyang scan at magsimula muli', startNew: 'Bagong scan',
      photoGuide: 'Gabay sa kalidad ng larawan', guideFocus: 'Panatilihing malinaw at nakatutok ang sintomas',
      guideLighting: 'Iwasan ang madilim, malabo o malayong larawan', guideSubject: 'Kunan ang apektadong dahon, tangkay o usbong',
      returnPreview: 'Bumalik sa preview ng napiling larawan', resumeSaved: 'Ituloy ang na-save na scan', viewSelected: 'Tingnan ang napiling larawan',
      captureAccessibility: 'Kumuha ng larawan gamit ang camera', galleryAccessibility: 'Pumili ng isang larawan mula sa gallery',
      draftNotSaved: 'Hindi na-save sa telepono — subukan muli', draftKept: 'Naitago ang scan para ituloy', draftDiscarded: 'Naitapon ang scan',
    },
    resultUncertain: {
      title: 'Hindi tiyak ang resulta',
      intro: 'Subukan ang mga hakbang na ito para sa mas malinaw na litrato. Puwede mo pa ring i-save ang scan na ito.',
      stepCloser: 'Kumuha ng mas malapit na litrato',
      stepLight: 'Gumamit ng mas maliwanag na ilaw',
      stepLeafInView: 'Panatilihing kita ang dahon',
      stepCompare: 'Ihambing sa Gabay sa bukid',
      retakePhoto: 'Kunin Muli ang Litrato',
      reviewSigns: 'Suriin ang mga Palatandaan',
      closestMatchLabel: 'Pinakamalapit na tugma:',
    },
    checkAgain: {
      action: 'Suriin muli',
      actionHint: 'Kumuha ng bagong litrato ng halamang ito at itabi ito sa scan na ito.',
      historyHeading: 'Mga pagsusuri mo',
      firstCheck: 'Unang pagsusuri',
      thisCheck: 'Tinitingnan ngayon',
      compareHeading: 'Ihambing sa unang litrato mo',
      firstPhoto: 'Unang litrato',
      newPhoto: 'Bagong litrato',
      firstPhotoUnavailable: 'Wala na sa device na ito ang unang litrato.',
      possibleCondition: 'Posibleng kondisyon',
      compareNotice:
        'Magkatabi ang dalawang litrato para tingnan mo. Hindi pinaghahambing ng CaneGuard ang dalawang resulta para sa iyo.',
      noteLabel: 'Ano ang nakikita mo ngayon?',
      notePlaceholder: 'Isulat sa sarili mong salita',
      saveFollowUp: 'I-save ang pagsusuri',
      savingFollowUp: 'Sine-save ang pagsusuri...',
      retrySaveFollowUp: 'Subukang muli at i-save ang pagsusuri',
      followUpSaved: 'Na-save sa telepono mo ang pagsusuring ito.',
    },
    whatNow: {
      title: 'Ano ang susunod?',
      checkSigns: 'Suriin ang mga palatandaan',
      comparePhotos: 'Ihambing ang mga litrato',
      saveScan: 'I-save ang Scan',
      saving: 'Sine-save ang scan...',
      saved: 'Na-save',
      checkAgain: 'Suriin muli sa loob ng ilang araw',
    },
    scanCard: {
      title: 'Scan Card',
      photoLabel: 'Litrato ng scan',
      dateLabel: 'Petsa',
      possibleConditionLabel: 'Posibleng Kondisyon',
      noteLabel: 'Iyong tala',
      placeLabel: 'Lugar (opsyonal)',
      placeCardLabel: 'Lugar',
      placePlaceholder: 'Kung saan ka nag-scan, sa sarili mong salita',
      aiOnlyLine:
        'Pantulong lamang sa pasya ang resultang ito. Hindi nito sinasabi kung ano ang tiyak na sakit.',
      footer:
        'Ito ang sarili mong scan. Ang inspektor ang magpapasya kung kailangan ng ulat.',
      scanIdLabel: 'Scan ID',
      loading: 'Kinukuha ang iyong Scan Card…',
      loadError: 'Hindi namin makuha ang iyong Scan Card sa device na ito.',
      retryLoad: 'Subukan muli',
    },
    myScans: {
      title: 'Aking mga Scan',
      subtitle: 'Ang mga na-save mong scan sa teleponong ito.',
      searchLabel: 'Hanapin ang aking mga scan',
      searchPlaceholder: 'Hanapin ang resulta, lugar o tala',
      filterAll: 'Lahat',
      stateNeedsChecking: 'Kailangang suriin',
      stateFollowedUp: 'Nasundan na',
      stateSaved: 'Na-save',
      countOne: '1 scan',
      countMany: '{count} scan',
      openScan: 'Buksan ang scan',
      emptyTitle: 'Wala pang scan',
      emptyMessage: 'Mag-scan ng dahon at mase-save ito dito.',
      noMatchTitle: 'Walang tugmang scan',
      noMatchMessage: 'Subukan ang ibang hanap o ipakita ang lahat ng scan.',
      clearFilters: 'Ipakita ang lahat ng scan',
      loading: 'Kinukuha ang iyong mga scan…',
      loadError: 'Hindi namin mabasa ang iyong mga scan sa teleponong ito.',
      retryLoad: 'Subukan muli',
      loadMore: 'Magpakita pa',
      startScan: 'Mag-scan',
      deleteRecords: {
        select: 'Pumili',
        cancelSelect: 'Kanselahin',
        selectAll: 'Piliin lahat',
        clearAll: 'Alisin',
        selectedCount: (count) => `${count} ang napili`,
        deleteSelected: (count) => `Burahin (${count})`,
        locked: 'Nasa opisina na ito, kaya hindi na mabubura',
        hint: 'Mabubura mo ang mga scan na hindi pa naipapadala. Ang mga nasa opisina na ay mananatili.',
        confirmTitle: (count) => (count === 1 ? 'Burahin ang 1 scan?' : `Burahin ang ${count} scan?`),
        confirmMessage: (count) =>
          `Aalisin nito ang ${count} scan at ang mga litrato nito sa teleponong ito. Hindi maaapektuhan ang anumang naipadala na sa opisina. Hindi na ito maibabalik.`,
        confirmAction: 'Burahin',
        cancel: 'Kanselahin',
        deleting: 'Binubura…',
        deleted: (count) => `${count} scan ang nabura`,
        partlyDeleted: (deleted, refused) =>
          `${deleted} ang nabura. ${refused} ang hindi nabura dahil nasa opisina na.`,
        deleteFailed: 'Hindi nabura — subukan muli',
      },
    },
    care: {
      requests: { title: 'Mga hiling mo', empty: 'Wala ka pang hiling.', loading: 'Kinukuha ang hiling', unavailable: 'Hindi available ang hiling na ito. Suriin ang koneksyon at subukan muli.', retry: 'Subukan muli', open: 'Tingnan ang hiling', back: 'Lahat ng hiling' },
      followup: { respond: 'Sumagot', answer: 'Sagot mo', camera: 'Kumuha ng larawan', gallery: 'Pumili ng larawan', remove: 'Alisin ang larawan', send: 'Ipadala', cancel: 'Isara', queued: 'Naghihintay na maipadala', sent: 'Naipadala sa opisina', failed: 'Hindi naipadala ang sagot. Maaaring nagbago ang hiling.', saveFailed: 'Hindi na-save ang sagot. Subukan muli.', missingInfo: 'Walang ibinigay na impormasyon', missingPhoto: 'Walang ibinigay na larawan', withdrawn: 'Binawi ng opisina ang hiling na ito.', rejected: 'Hindi tinanggap ang larawan o sagot. Baguhin ito at ipadala muli.', unsentResponse: 'Hindi mo pa naipadalang sagot', roundLabel: 'Yugto ng follow-up', photoLabel: 'Larawang ipinadala', requestedInformation: 'Impormasyon ang hinihingi', requestedPhoto: 'Larawan ang hinihingi', requestedBoth: 'Impormasyon at larawan ang hinihingi', photoNotSaved: 'Hindi na-save ang larawan. Pakikuha ulit.'  },
      ask: {
        action: 'Humingi ng tulong sa opisina',
        actionHint: 'Opsyonal. Nasa telepono mo lang ang scan hangga\u2019t hindi ka humihingi ng tulong.',
        difference: 'Ang Suriin muli ay para ikumpara ang bagong larawan ng halamang ito. Ang Humingi ng tulong sa opisina ay nagpapadala ng scan na ito sa opisina.',
        title: 'Humingi ng tulong sa opisina',
        reassurance: 'Hindi ito opisyal na ulat. Walang maling sagot.',
        willSee: 'Makikita ng opisina ang larawang ito, ang iyong barangay, at ang pipiliin mo sa ibaba. Wala nang iba.',
        barangayNeeded: 'Piliin ang iyong barangay para malaman ng opisina kung saan titingin.',
        barangayUnsupported: 'Pumili ng barangay mula sa listahan ng Nasugbu.',
        landmarkLabel: 'Malapit sa (opsyonal)',
        landmarkPlaceholder: 'hal. malapit sa sapa',
        concernLabel: 'Ano ang ikinababahala mo? (opsyonal)',
        concerns: {
          spreading: 'Kumakalat ito',
          changed_since_last: 'Nagbago mula sa huling check',
          new_leaves: 'May bagong dahong apektado',
          want_to_be_sure: 'Gusto kong makasiguro',
        },
        send: 'Humingi ng tulong',
        sending: 'Sine-save\u2026',
        cancel: 'Kanselahin',
        saved: 'Naka-save. Ipapadala pag may signal.',
        limitReached: 'Naka-save sa telepono mo. Marami nang bukas na tanong mo sa opisina, kaya ipapadala ito pagkatapos masagot ang mga iyon.',
        sentNow: 'Naipadala na sa opisina.',
        saveFailed: 'Hindi namin ma-save ang iyong hiling sa telepono. Subukan muli.',
      },
      track: {
        heading: 'Ang tanong mo sa opisina',
        steps: { sent: 'Naipadala', looking: 'Tinitingnan', advice: 'May payo na' },
        queued: 'Naka-save sa telepono mo. Ipapadala pag may signal.',
        limitReached: 'Marami nang bukas na tanong mo sa opisina. Naka-save ito at ipapadala pagkatapos masagot ang mga iyon.',
        sent: 'Natanggap na ng opisina ang tanong mo.',
        looking: 'Tinitingnan ng opisina ang larawan mo.',
        advice: 'Sumagot na ang opisina.',
        officeSays: 'Mula sa opisina',
        replyAdviceLabel: 'Payo',
        replyNoteLabel: 'Tala mula sa opisyal',
        failed: 'Hindi naipadala ang tanong na ito. Maaari kang magtanong muli.',
        askAgain: 'Magtanong muli',
        removeUnsent: 'Alisin ang tanong na ito',
      },
      photo: {
        action: 'Idagdag ang larawang ito sa hiling ko',
        hint: 'Tinitingnan na ng opisina ang halamang ito. Idagdag ang bagong larawan para makita nila ang pagbabago.',
        pending: 'Naka-save ang larawan. Ipapadala ito kapag may signal.',
        sent: 'Naipadala na ang larawan sa opisina.',
        limit: 'Sapat na ang larawan ng opisina para sa hiling na ito, kaya hindi naidagdag ang isang ito.',
        closed: 'Tapos na ang opisina sa hiling na ito, kaya hindi naidagdag ang larawang ito.',
        gone: 'Wala na sa opisina ang hiling na ito, kaya hindi naidagdag ang larawang ito.',
        failed: 'Hindi naidagdag ang larawang ito.',
        retry: 'Subukan muli',
        dismiss: 'Alisin ang larawan',
        addFailed: 'Hindi na-save ang larawan. Subukan muli.',
        noMoreLimit: 'Dalawang larawan na ang hawak ng opisina para sa hiling na ito.',
        noMoreClosed: 'Sumagot na ang opisina sa hiling na ito.',
        noMoreGone: 'Wala na sa opisina ang hiling na ito.',
      },
      advisories: {
        heading: 'Mula sa opisina',
        forBarangay: 'Para sa iyong barangay',
        setBarangay: 'Itakda ang iyong barangay para makuha ang payo para sa inyong lugar.',
        setBarangayAction: 'Itakda ang barangay',
        unsupportedBarangay: 'Sa ngayon, may gabay lang ang opisina para sa mga barangay sa Nasugbu. Tingnan o palitan ang iyong barangay sa Settings.',
        unsupportedBarangayAction: 'Buksan ang Settings',
        pushOffEmpty: 'Walang bagong gabay ngayon. I-on ang mga abiso para malaman kapag may ibinahagi ang opisina.',
        pushOffWithGuidance: 'I-on ang mga abiso para malaman kapag may bagong gabay.',
        pushOffAction: 'I-on ang mga abiso',
        empty: 'Wala pang bagong payo mula sa opisina.',
        open: 'Basahin',
        close: 'Isara',
        refresh: 'I-refresh',
        refreshing: 'Nire-refresh…',
        updatedAt: (when) => `Na-update ${when}`,
        dates: (published, expires) => `Inilathala ${published} · Hanggang ${expires}`,
      },
      settings: {
        homeBarangayLabel: 'Barangay mo',
        homeBarangayDescription: 'Para sa payo mula sa opisina. Barangay lang ang ibinabahagi, hindi ang eksaktong lokasyon mo.',
        homeBarangayNotSet: 'Hindi pa naitakda',
        homeBarangaySaved: 'Na-save ang barangay mo.',
        homeBarangayLocalOnly: 'Naka-save sa telepono. Maa-update kapag may signal.',
        homeBarangayPendingSync: 'Naghihintay ng signal — ia-update sa opisina pag may signal.',
        homeBarangayUnsupported: 'Wala ang barangay na ito sa listahan ng Nasugbu. Piliin ang iyong barangay sa itaas para makatanggap ng payo mula sa opisina.',
        homeBarangayInvalid: 'Pumili ng barangay mula sa listahan ng Nasugbu.',
      },
    },
  },
};

/** Field Report steps, in order: where, what you saw, then send. */
export const FIELD_REPORT_STEP_TITLES = ['Place', 'What you saw', 'Send'] as const;

export const FIELD_REPORT_COPY = {
  draftSaved: 'Saved on this device as you go. Drafts are not sent.',
  placeTitle: 'Where is this?',
  addressSuggestion: (barangay: string, municipality: string) =>
    `Your location looks like ${barangay}, ${municipality}.`,
  addressSuggestionUse: 'Use this address',
  addressSuggestionDismiss: 'Not this',
  referenceListFallback: 'Using the place list saved on this phone.',
  scanAnswerHint: 'Filled in from your scan answer. Change it if it is not right.',
  sendReadyTitle: 'Ready to send',
  sendReadyBody: 'Everything needed is filled in. You can finalize this report.',
  sendMissingTitle: 'Still needed',
  sendMissingHint: 'Tap an item to fill it in.',
  sendExtrasTitle: 'More you can add',
  sendExtrasSummary: 'Variety, crop age, cane class, and notes (optional)',
} as const;

/** Finalize confirmation: a refusal because other work is running is not a failure. */
export const FINALIZE_DIALOG_COPY = {
  busyLabel: 'Finalizing…',
  refusedBusy: 'Another save is still running on this report. Wait a moment, then finalize again.',
} as const;

/** Log out confirmation, including the busy state while the server session is revoked. */
export const LOGOUT_DIALOG_COPY = {
  title: 'Log out?',
  message:
    'Logging out revokes the server session and removes the protected credential. Pending scans remain owner-scoped on this device; use Remove all local records before handing the device to another user.',
  confirmLabel: 'Log out',
  busyLabel: 'Signing out…',
  busyMessage:
    'Signing out. This can take up to 20 seconds when the connection is slow. Please keep CaneGuard open.',
  pendingNote: (count: number) =>
    `${count} saved ${count === 1 ? 'item has' : 'items have'} not reached the office yet. ${count === 1 ? 'It stays' : 'They stay'} on this device.`,
} as const;

/** Banner shown when some assigned cases were left out because this app version cannot read them yet. */
export function assignmentsSkippedMessage(count: number): string {
  return `${count} assigned ${count === 1 ? 'case' : 'cases'} could not be shown because this app version does not recognize ${count === 1 ? 'its' : 'their'} status. Update the app to see ${count === 1 ? 'it' : 'them'}.`;
}

/** Shown wherever a predicted_label from the office is not one this app version knows. */
export const UNRECOGNIZED_LABEL_TEXT = 'Not recognized by this app version';

/** Office-born case card on the visit screen. */
export const OFFICE_CASE_COPY = {
  title: 'Office case',
  badge: 'Created at the office',
  concernLabel: 'Reporter concern',
  concernNone: 'No concern was recorded for this case.',
  statusLabel: 'Office status',
  reportPhotoLabel: 'Case photo',
  lastVisitPhotoLabel: 'Last visit photo',
  noReportPhoto: 'The office did not attach a photo to this case.',
  noLastVisitPhoto: 'No photo was taken on the last visit.',
  photoUnavailable:
    'This photo is not available right now. Connect to the internet and open the case again.',
  readyOffline: 'Ready offline',
  viewerClose: 'Close photo',
  viewerOpen: (label: string) => `Open ${label.toLowerCase()}`,
  version: (version: number) => `Version ${version}`,
} as const;

/** Read-only office aerial brief card on the Field Validation screen. */
export const OFFICE_AERIAL_COPY = {
  title: 'Office aerial brief',
  badge: 'Photo estimate',
  readyOffline: 'Ready offline',
  overlayTab: 'Problem areas',
  photoTab: 'Original photo',
  overlayLabel: 'Aerial photo with problem areas highlighted',
  photoLabel: 'Original aerial photo',
  overlaySwatchLabel: 'Highlighted canopy',
  abnormalLabel: 'Visible problem canopy',
  canopyLabel: 'Canopy in frame',
  checkedLabel: 'Checked',
  lowCanopyNotice: 'Not enough cane visible to estimate',
  guardrail: 'Aerial photo estimate · not a ground hectare measurement.',
  unavailable:
    'This aerial brief is not available right now. Connect to the internet and open the visit again.',
  attachAction: 'Attach drone photo',
  replaceAction: 'Upload another drone photo',
  pendingStatus: 'Queued on this device · uploads automatically when online',
  syncingStatus: 'Uploading drone photo for aerial canopy check…',
  syncedStatus: 'Drone photo checked — aerial brief updated',
  retryAction: 'Retry upload',
  removeAction: 'Remove queued photo',
  pickingLabel: 'Selecting drone photo…',
} as const;

/** Plain-words chip text for the six server `workflow_status` values; one table shared with the report status. */
export const OFFICE_CASE_WORKFLOW_LABELS: Readonly<Record<string, string>> = WORKFLOW_STATUS_LABELS;

/**
 * Scan path words shown right after the photo. English only for now: Tagalog
 * labels for farmer screens ship after a reviewer approves them, so none are
 * guessed here. Nothing on this path mentions sync state.
 */
export const SCAN_CHECK_COPY = {
  title: 'Check your photo',
  question: 'Which picture looks most like what you see?',
  questionHint: 'Your choice is kept with this scan and never changes the result.',
  questionLocked: 'You can answer once the photo is confirmed as sugarcane.',
  checking: 'Checking your photo…',
  checkedTitle: 'Photo checked',
  notAnalysed: 'This photo was not analysed. Please use a new photo.',
  ready: 'Photo checked. Choose a picture, then continue.',
  continue: 'Continue',
  continueWaiting: 'Checking photo…',
  continueNeedsChoice: 'Choose a picture',
  rssiDescription: 'Small red-striped scale insects clustered on the underside of lower leaves',
  noPicturedSigns: 'None of the pictured signs are visible',
  failedTitle: 'This photo may be hard to read',
  failedHint: 'A new photo usually gives a clearer result.',
  proceedAnyway: 'Use photo anyway (with quality warning)',
  proceedAnywayHint:
    'Glare or deep shade can be hard to avoid outdoors. The warning is saved with this scan and the result may be less reliable.',
  usedAnywayNotice:
    'You chose to use this photo despite its quality warning. The warning is kept with this scan.',
  retakeCamera: 'Take another photo',
  retakeGallery: 'Choose another photo',
  tryAgain: 'Try again',
  cancel: 'Cancel Scan',
} as const;

/**
 * Guard V1 (required sugarcane-presence check). A rejection means the photo was
 * judged and does not look like sugarcane; a fault means the file could not be
 * used (too large, transparent, unreadable) or the check itself could not
 * finish. Rejection and the two fault kinds are never worded alike.
 */
export const GUARD_COPY = {
  unusableTitle: "This photo can't be checked",
  rejectedTitle: 'This does not look like sugarcane',
  rejectedStatus:
    'CaneGuard could not see sugarcane in this photo, so it was not analysed. Take a new photo of a sugarcane leaf, stalk, or shoot and fill most of the frame with the plant.',
  rejectedBody: 'This photo was not analysed. Nothing was saved or sent.',
  rejectedTip:
    'Take a close, well-lit photo of a sugarcane leaf, stalk, or shoot. Fill most of the frame.',
  retakeCamera: 'Take a new photo',
  proceedAnyway: 'Use this photo anyway',
  proceedAnywayHint: 'The check can be wrong. If this is sugarcane, continue with this photo.',
  goHome: 'Go to Home',
  discardTitle: 'Discard this scan?',
  discardMessage: 'This photo was not used and nothing was saved. Discard it and return home?',
  discardConfirm: 'Discard',
  keepScanning: 'Keep scanning',
  discarded: 'Scan discarded',
  failed: 'The sugarcane photo check could not finish. Your photo was not analysed. Please try again.',
  photoTooLarge:
    'This photo is too large for the sugarcane photo check. Choose a smaller photo or take a new one.',
  photoUnreadable:
    'This photo could not be read. It may be damaged or transparent. Choose another photo or take a new one.',
  unusableRetakeCamera: 'Take a new photo',
  unavailable:
    'The sugarcane photo check is not available on this phone, so scans are paused. Update or reinstall the app, then try again.',
} as const;

/**
 * Heading and status line per scan check state; the `no-photo` entry also fills
 * the no-photo recovery card. "Photo checked" is only for the two result
 * states; every other state names what is happening or what failed. An `error`
 * state shows the session's own message when it has one.
 */
export const SCAN_STATE_COPY = {
  'no-photo': {
    title: 'No photo selected',
    detail: 'Take or choose a sugarcane photo to start a scan.',
  },
  'checking-photo': { title: 'Checking your photo…', detail: 'Checking light and focus…' },
  'photo-rejected': { title: 'Photo not used', detail: SCAN_CHECK_COPY.notAnalysed },
  'waiting-model': {
    title: 'Checking your photo…',
    detail: 'Getting the photo check ready…',
  },
  'checking-sugarcane': {
    title: 'Checking your photo…',
    detail: 'Checking that this is sugarcane…',
  },
  'not-sugarcane': {
    title: 'Photo not used',
    detail: GUARD_COPY.rejectedStatus,
  },
  'photo-unusable': {
    title: GUARD_COPY.unusableTitle,
    detail: 'This photo could not be used.',
  },
  'model-failed': {
    title: 'Check did not finish',
    detail: 'The photo check could not finish. Your photo was not analysed. Please try again.',
  },
  'check-failed': { title: 'Photo could not be used', detail: SCAN_CHECK_COPY.notAnalysed },
  analysing: { title: 'Checking your photo…', detail: 'Sugarcane found. Reading the photo…' },
  result: { title: SCAN_CHECK_COPY.checkedTitle, detail: SCAN_CHECK_COPY.ready },
  'result-doubtful': { title: SCAN_CHECK_COPY.checkedTitle, detail: SCAN_CHECK_COPY.ready },
} as const;

/** Short names under the pictures. */
export const SCAN_PICTURE_NAMES = {
  mosaic: 'Mosaic',
  rust: 'Rust',
  smut: 'Smut',
  rssi: 'RSSI',
  none: 'Looks healthy',
  'something-else': 'Something else',
  'unable-to-tell': 'Not sure',
} as const;

/**
 * Shown on the reset form to everyone: the sign-in screens run before the app knows
 * who is signing in, so the Tagalog example sits beside the English rule.
 */
export const PASSPHRASE_TIP_TL =
  'Gumamit ng 3 madaling salita (hal. tubo sa bukid 2026) \u2014 15 letra o higit pa, walang kailangang simbolo.';

export type PushCategoryId = 'action_needed' | 'advisory' | 'update' | 'reminder';

export type PushCopy = {
  channels: Record<PushCategoryId, { name: string; description: string }>;
  primer: {
    title: string;
    body: string;
    turnOn: string;
    turnOnLabel: string;
    notNow: string;
    notNowLabel: string;
  };
  settings: {
    entryTitle: string;
    entryDescription: string;
    screenTitle: string;
    categoriesSection: string;
    categories: Record<PushCategoryId, { title: string; description: string }>;
    inAppAlwaysOn: string;
    pushSwitch: string;
    inAppLabel: (category: string) => string;
    pushLabel: (category: string) => string;
    quietSection: string;
    quietEnabled: string;
    quietEnabledDescription: string;
    quietStart: string;
    quietEnd: string;
    quietEarlier: (label: string) => string;
    quietLater: (label: string) => string;
    quietTimezone: (timezone: string) => string;
    osOffTitle: string;
    osOffBody: string;
    openSettings: string;
    openSettingsLabel: string;
    osOnlyQuietNote: string;
    offlineNote: string;
    loading: string;
    loadFailed: string;
    retry: string;
    unavailableAccount: string;
    saveFailed: string;
    saveInvalid: string;
    saved: string;
  };
  tap: { notOnPhone: string };
  /**
   * What a farmer sees instead: no field visits, follow-ups or assignments, only the office's
   * advice and replies. The other categories stay as the server has them but are not shown.
   */
  farmer: {
    primerTitle: string;
    primerBody: string;
    categories: Partial<Record<PushCategoryId, { title: string; description: string }>>;
  };
};

export const PUSH_COPY: Record<FarmerLanguage, PushCopy> = {
  en: {
    channels: {
      action_needed: { name: 'Action needed', description: 'Field visits and follow-ups waiting for you' },
      advisory: { name: 'Advisories', description: 'Advice from the office' },
      update: { name: 'Updates', description: 'Office review results and assignment changes' },
      reminder: { name: 'Reminders', description: 'Gentle reminders about open work' },
    },
    primer: {
      title: 'Stay in the loop',
      body: 'Get new field visits and overdue follow-ups even when the app is closed.',
      turnOn: 'Turn on',
      turnOnLabel: 'Turn on notifications',
      notNow: 'Not now',
      notNowLabel: 'Not now, ask me again in a week',
    },
    settings: {
      entryTitle: 'Notifications',
      entryDescription: 'Choose which updates reach you outside the app',
      screenTitle: 'Notifications',
      categoriesSection: 'WHAT TO SEND',
      categories: {
        action_needed: { title: 'Action needed', description: 'New field visits, requests for details and follow-ups that are due' },
        advisory: { title: 'Advisories', description: 'Advice the office shares with you' },
        update: { title: 'Updates', description: 'Review results and assignment changes' },
        reminder: { title: 'Reminders', description: 'Reminders about open work, such as a follow-up visit coming up' },
      },
      inAppAlwaysOn: 'Always on',
      pushSwitch: 'Push',
      inAppLabel: (category) => `${category} in the app: always on`,
      pushLabel: (category) => `${category} push notifications`,
      quietSection: 'QUIET HOURS',
      quietEnabled: 'Quiet hours',
      quietEnabledDescription: 'Hold push notifications and send them when quiet hours end',
      quietStart: 'Starts',
      quietEnd: 'Ends',
      quietEarlier: (label) => `${label}: 30 minutes earlier`,
      quietLater: (label) => `${label}: 30 minutes later`,
      quietTimezone: (timezone) => `Time zone: ${timezone}`,
      osOffTitle: 'Notifications are off for CaneGuard',
      osOffBody: 'Turn them on in your phone settings to get push notifications. Your updates still appear in the app.',
      openSettings: 'Open settings',
      openSettingsLabel: 'Open phone settings for CaneGuard notifications',
      osOnlyQuietNote: 'Quiet hours apply once push notifications are on.',
      offlineNote: 'You are offline. These are your last saved choices and cannot be changed right now.',
      loading: 'Loading your choices…',
      loadFailed: 'Your notification choices could not be loaded.',
      retry: 'Try again',
      unavailableAccount: 'Push notifications are not available for this account.',
      saveFailed: 'Could not save that change. It was undone.',
      saveInvalid: 'That choice was not accepted. It was undone.',
      saved: 'Saved',
    },
    tap: { notOnPhone: 'Not on this phone: open on the web' },
    farmer: {
      primerTitle: 'Get advice from the office',
      primerBody: "Get the office's advice and replies to your requests, even when the app is closed.",
      categories: {
        advisory: { title: 'Advice', description: 'Advice the office sends for your area' },
        update: { title: 'Replies and updates', description: "The office's replies and changes to your requests" },
      },
    },
  },
  tl: {
    channels: {
      action_needed: { name: 'Kailangan ng aksyon', description: 'Mga field visit at follow-up na naghihintay sa iyo' },
      advisory: { name: 'Mga payo', description: 'Payo mula sa opisina' },
      update: { name: 'Mga update', description: 'Resulta ng review at pagbabago sa atas' },
      reminder: { name: 'Mga paalala', description: 'Banayad na paalala tungkol sa mga bukas na gawain' },
    },
    primer: {
      title: 'Manatiling updated',
      body: 'Makatanggap ng bagong field visit at lampas-na-sa-takdang follow-up kahit sarado ang app.',
      turnOn: 'I-on',
      turnOnLabel: 'I-on ang mga abiso',
      notNow: 'Hindi muna',
      notNowLabel: 'Hindi muna, itanong ulit sa isang linggo',
    },
    settings: {
      entryTitle: 'Mga abiso',
      entryDescription: 'Piliin kung anong update ang aabot sa iyo sa labas ng app',
      screenTitle: 'Mga abiso',
      categoriesSection: 'ANO ANG IPAPADALA',
      categories: {
        action_needed: { title: 'Kailangan ng aksyon', description: 'Bagong field visit, hiling na detalye at follow-up na due na' },
        advisory: { title: 'Mga payo', description: 'Payong ibinabahagi ng opisina' },
        update: { title: 'Mga update', description: 'Resulta ng review at pagbabago sa atas' },
        reminder: { title: 'Mga paalala', description: 'Paalala tungkol sa mga bukas na gawain, tulad ng paparating na balik-pagbisita' },
      },
      inAppAlwaysOn: 'Laging naka-on',
      pushSwitch: 'Push',
      inAppLabel: (category) => `${category} sa app: laging naka-on`,
      pushLabel: (category) => `Mga push na abiso para sa ${category}`,
      quietSection: 'TAHIMIK NA ORAS',
      quietEnabled: 'Tahimik na oras',
      quietEnabledDescription: 'Ipagpaliban ang mga push na abiso at ipadala pagkatapos ng tahimik na oras',
      quietStart: 'Magsisimula',
      quietEnd: 'Matatapos',
      quietEarlier: (label) => `${label}: 30 minuto nang mas maaga`,
      quietLater: (label) => `${label}: 30 minuto nang mas huli`,
      quietTimezone: (timezone) => `Time zone: ${timezone}`,
      osOffTitle: 'Naka-off ang mga abiso para sa CaneGuard',
      osOffBody: 'I-on ito sa settings ng telepono para makatanggap ng push na abiso. Makikita pa rin ang mga update sa app.',
      openSettings: 'Buksan ang settings',
      openSettingsLabel: 'Buksan ang settings ng telepono para sa mga abiso ng CaneGuard',
      osOnlyQuietNote: 'Gagana ang tahimik na oras kapag naka-on na ang mga push na abiso.',
      offlineNote: 'Offline ka. Ito ang huling na-save mong mga pagpili at hindi mababago ngayon.',
      loading: 'Kinukuha ang iyong mga pagpili…',
      loadFailed: 'Hindi makuha ang iyong mga pagpili sa abiso.',
      retry: 'Subukan ulit',
      unavailableAccount: 'Hindi available ang mga push na abiso para sa account na ito.',
      saveFailed: 'Hindi ma-save ang pagbabago. Ibinalik ito.',
      saveInvalid: 'Hindi tinanggap ang pagpiling iyon. Ibinalik ito.',
      saved: 'Na-save',
    },
    tap: { notOnPhone: 'Wala sa teleponong ito: buksan sa web' },
    farmer: {
      primerTitle: 'Tumanggap ng payo mula sa opisina',
      primerBody: 'Makatanggap ng payo ng opisina at sagot sa mga hiling mo kahit sarado ang app.',
      categories: {
        advisory: { title: 'Mga payo', description: 'Payong ipinapadala ng opisina para sa inyong lugar' },
        update: { title: 'Mga sagot at update', description: 'Sagot ng opisina at mga pagbabago sa hiling mo' },
      },
    },
  },
};

/** Map overlays shared by the survey map and the map picker: scale bar, North arrow, saved plots. */
export const MAP_OVERLAY_COPY = {
  north: 'N',
  northAccessibility: 'North is up',
  scaleAccessibility: (distance: string) => `Map scale: ${distance}`,
  meters: (value: number) => `${value} m`,
  kilometers: (value: number) => `${value} km`,
} as const;

export const LOCATION_LIVE_COPY = {
  accuracy: (meters: number) => `GPS ±${meters} m`,
  waiting: 'Waiting for GPS',
  precise: 'Allow precise location in Settings for a more accurate GPS reading.',
};
