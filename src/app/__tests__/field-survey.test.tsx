import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderWithGestures } from '../../../test/render-with-gestures';
import { createGestureController, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';
import { router, useLocalSearchParams } from 'expo-router';
import { StyleSheet } from 'react-native';

import FieldSurveyScreen from '@/app/field-survey';
import { AUTHORING_WINDOW_COPY, FIELD_SURVEY_COPY } from '@/constants/copy';
import {
  findOwnedFieldSurvey,
  listEarlierMapRows,
  listOwnedFieldSurveys,
  markFieldSurveyPending,
  saveFieldSurveyDraft,
} from '@/features/surveys/data/fieldSurveyRepository';
import type { FieldSurveyRow } from '@/database/schema';
import { validateSurveyWaypoints, type SurveyWaypoint } from '@/features/surveys/domain/fieldSurvey';
import { fetchAssignmentFieldMap } from '@/features/surveys/api/fieldSurveysApi';
import { captureSurveyWaypoint } from '@/features/surveys/services/captureSurveyWaypoint';
import { warmLocation } from '@/features/reports/services/warmLocation';
import { clearReplacedReportSurveys, consumeReplacedReportSurvey } from '@/features/surveys/services/reportSurveyHandoff';
import { FIELD_SURVEY_SYNC_COPY } from '@/features/sync/utils/syncStatusCopy';

// The map is full height; affected areas, GPS capture and the point lists sit behind More.
async function renderOpen() {
  const view = await renderWithGestures(<FieldSurveyScreen />);
  await fireEvent.press(screen.getByTestId('field-survey.more'));
  return view;
}

jest.mock('expo-crypto', () => ({
  randomUUID: () => '3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10',
}));
jest.mock('@/database/DatabaseProvider', () => {
  const database = {};
  return {
    EMPTY_DATABASE: null,
    useDatabaseState: () => ({ database, ready: true }),
  };
});
let mockIsOnline = true;
let mockAccountDistrict: string | undefined = 'D9';
let mockAuthoringProvenance: { basis: string; verifiedAt: string } | null = { basis: 'verified', verifiedAt: '2026-11-12T08:00:00.000Z' };
jest.mock('@/features/auth/hooks/useAuth', () => ({
  useAuth: () => ({ getAuthoringProvenance: () => mockAuthoringProvenance, session: { token: 'test-session-token', user: { capabilities: ['report:submit'], districtCode: mockAccountDistrict, role: 'field_reporter', uuid: 'owner-1' } } }),
}));
jest.mock('@/features/sync/hooks/useSync', () => ({
  useSync: () => ({ isOnline: mockIsOnline, syncNow: jest.fn(async () => ({ results: [] })) }),
}));
jest.mock('@/features/surveys/api/fieldSurveysApi', () => ({
  fetchAssignmentFieldMap: jest.fn(),
}));
jest.mock('@/features/surveys/services/captureSurveyWaypoint', () => ({
  captureSurveyWaypoint: jest.fn(),
}));
jest.mock('@/features/surveys/data/fieldSurveyRepository', () => ({
  findOwnedFieldSurvey: jest.fn(),
  listEarlierMapRows: jest.fn(),
  listOwnedFieldSurveys: jest.fn(),
  saveFieldSurveyDraft: jest.fn(),
  markFieldSurveyPending: jest.fn(),
}));

const mockSaveDraft = jest.mocked(saveFieldSurveyDraft);
const mockFindSurvey = jest.mocked(findOwnedFieldSurvey);
const mockListSurveys = jest.mocked(listOwnedFieldSurveys);
const mockEarlierMaps = jest.mocked(listEarlierMapRows);
const mockMarkPending = jest.mocked(markFieldSurveyPending);
const mockCaptureWaypoint = jest.mocked(captureSurveyWaypoint);
const mockFetchAssignmentMap = jest.mocked(fetchAssignmentFieldMap);
const mockUseLocalSearchParams = jest.mocked(useLocalSearchParams);

const PLOT_WAYPOINTS: SurveyWaypoint[] = [
  { latitude: 14.1, longitude: 121.1, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:00:00.000Z' },
  { latitude: 14.1, longitude: 121.102, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:01:00.000Z' },
  { latitude: 14.102, longitude: 121.102, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:02:00.000Z' },
  { latitude: 14.102, longitude: 121.1, source: 'gps', accuracyMeters: 4, capturedAt: '2026-10-31T01:03:00.000Z' },
];

const ACTIVE_AFFECTED_WAYPOINTS: SurveyWaypoint[] = [
  { latitude: 14.1005, longitude: 121.1005, source: 'gps', accuracyMeters: 3.5, capturedAt: '2026-10-31T02:00:00.000Z' },
  { latitude: 14.1005, longitude: 121.1015, source: 'gps', accuracyMeters: 3.5, capturedAt: '2026-10-31T02:01:00.000Z' },
  { latitude: 14.1015, longitude: 121.1015, source: 'gps', accuracyMeters: 6, capturedAt: '2026-10-31T02:02:00.000Z' },
];

// The rejection replacePoint returns for a point that would leave the plot.
const AFFECTED_OUTSIDE_PLOT = 'Every affected area must remain within the plot boundary.';

function draftRow(overrides: Partial<FieldSurveyRow> = {}): FieldSurveyRow {
  return {
    clientUuid: '3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10',
    ownerIdentity: 'owner-1',
    districtCode: 'DISTRICT-1',
    waypointsJson: JSON.stringify(PLOT_WAYPOINTS),
    polygonJson: null,
    areaSqm: null,
    affectedAreaPolygonsJson: JSON.stringify([]),
    affectedAreaSqm: 0,
    affectedAreaWaypointsJson: JSON.stringify([]),
    activeAffectedWaypointsJson: JSON.stringify([]),
    measurementProvenanceJson: null,
    capturedAt: '2026-10-31T01:03:00.000Z',
    status: 'draft',
    fieldErrorsJson: null,
    lastSyncErrorCode: null,
    remoteId: null,
    lastSyncedAt: null,
    syncAttemptCount: 0,
    createdAt: '2026-10-31T01:00:00.000Z',
    updatedAt: '2026-10-31T01:03:00.000Z',
    ...overrides,
  } as unknown as FieldSurveyRow;
}

async function pressMap(locationX: number, locationY: number) {
  await fireEvent.press(screen.getByTestId('field-survey.map'), {
    nativeEvent: { locationX, locationY },
  });
}

function submitButton() {
  return screen.getByTestId('field-survey.submit');
}

function submitDisabled() {
  return submitButton().props.accessibilityState.disabled as boolean;
}

type RenderedNode = {
  type: string;
  props: Record<string, unknown>;
  children: (RenderedNode | string)[];
};

function collectTestIds(node: unknown, collected: string[] = []): string[] {
  if (Array.isArray(node)) {
    node.forEach((child) => collectTestIds(child, collected));
    return collected;
  }
  if (!node || typeof node !== 'object') return collected;
  const element = node as RenderedNode;
  if (typeof element.props?.testID === 'string') collected.push(element.props.testID);
  element.children?.forEach((child) => collectTestIds(child, collected));
  return collected;
}

function findRenderedNode(
  node: RenderedNode | string | null | undefined,
  predicate: (node: RenderedNode) => boolean,
): RenderedNode | null {
  if (!node || typeof node === 'string') return null;
  if (predicate(node)) return node;
  for (const child of node.children) {
    const match = findRenderedNode(child, predicate);
    if (match) return match;
  }
  return null;
}

function findRenderedParent(
  root: RenderedNode,
  target: RenderedNode,
): RenderedNode | null {
  for (const child of root.children) {
    if (typeof child === 'string') continue;
    if (child === target) return root;
    const match = findRenderedParent(child, target);
    if (match) return match;
  }
  return null;
}

beforeEach(() => {
  mockIsOnline = true;
  mockAccountDistrict = 'D9';
  mockAuthoringProvenance = { basis: 'verified', verifiedAt: '2026-11-12T08:00:00.000Z' };
  mockListSurveys.mockReturnValue([]);
  mockEarlierMaps.mockReturnValue([]);
  mockFindSurvey.mockReturnValue(null);
  mockSaveDraft.mockResolvedValue(draftRow());
  mockMarkPending.mockReturnValue(undefined);
  mockCaptureWaypoint.mockReset();
  mockCaptureWaypoint.mockResolvedValue({ status: 'unavailable' });
  mockUseLocalSearchParams.mockReturnValue({});
  mockFetchAssignmentMap.mockReset();
});

it('shows the live survey position without adding a point', async () => {
  const listeners: ((reading: ReturnType<typeof warmLocation.getFresh>) => void)[] = [];
  const reading = { latitude: 14.0667, longitude: 120.6319, accuracy: 8, timestamp: Date.now() };
  const subscribe = jest.spyOn(warmLocation, 'subscribe').mockImplementation((listener) => {
    listeners.push(listener);
    return () => undefined;
  });
  const fresh = jest.spyOn(warmLocation, 'getFresh').mockReturnValue(reading);
  try {
    await renderWithGestures(<FieldSurveyScreen />);
    await act(async () => { listeners.forEach((listener) => listener(reading)); });
    expect(screen.getByTestId('field-survey.current-position')).toBeTruthy();
    expect(screen.queryAllByTestId(/^field-survey\.point\./)).toHaveLength(0);
    expect(mockCaptureWaypoint).not.toHaveBeenCalled();
  } finally {
    subscribe.mockRestore();
    fresh.mockRestore();
  }
});

// Intent: "the 72-hour authoring window": finishing a survey locks once the window is exceeded, and still finishes inside it.
it('refuses to finish a survey past the authoring window and finishes it inside the window', async () => {
  mockListSurveys.mockReturnValue([draftRow()]);
  await renderOpen();
  await waitFor(() => expect(submitDisabled()).toBe(false));

  mockAuthoringProvenance = null;
  await fireEvent.press(submitButton());
  await waitFor(() => expect(screen.getByText(AUTHORING_WINDOW_COPY.ended)).toBeTruthy());
  expect(mockMarkPending).not.toHaveBeenCalled();

  mockAuthoringProvenance = { basis: 'carryover', verifiedAt: '2026-11-12T08:00:00.000Z' };
  await fireEvent.press(submitButton());
  await waitFor(() => expect(mockMarkPending).toHaveBeenCalledTimes(1));
  expect(mockMarkPending.mock.calls[0].at(-1)).toEqual({ basis: 'carryover', verifiedAt: '2026-11-12T08:00:00.000Z' });
});

it('recaptures the named point even when a point ahead of it is removed while sampling', async () => {
  const boundary: SurveyWaypoint[] = [
    PLOT_WAYPOINTS[0],
    { ...PLOT_WAYPOINTS[1], accuracyMeters: 22 },
    PLOT_WAYPOINTS[2],
    PLOT_WAYPOINTS[3],
  ];
  mockListSurveys.mockReturnValue([draftRow({ waypointsJson: JSON.stringify(boundary) })]);

  await renderOpen();
  await waitFor(() => expect(screen.getByText(FIELD_SURVEY_COPY.recapturePoint(2))).toBeTruthy());

  let resolveCapture!: (value: Awaited<ReturnType<typeof captureSurveyWaypoint>>) => void;
  mockCaptureWaypoint.mockImplementation(() => new Promise((resolve) => { resolveCapture = resolve; }));
  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.recapturePoint(2)));
  });

  await act(async () => {
    fireEvent.press(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`));
  });
  await act(async () => {
    fireEvent.press(screen.getByLabelText(FIELD_SURVEY_COPY.selectPoint(1)));
  });
  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.removeSelected));
  });
  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (3)`)).toBeTruthy());

  await act(async () => {
    resolveCapture({
      status: 'captured',
      waypoint: { latitude: 14.1004, longitude: 121.1004, accuracyMeters: 3, capturedAt: '2026-10-31T03:00:00.000Z', source: 'gps' },
    });
  });

  await waitFor(() => {
    const saved = mockSaveDraft.mock.lastCall?.[1];
    expect(saved?.waypoints.map((point) => [point.latitude, point.longitude, point.accuracyMeters])).toEqual([
      [14.1004, 121.1004, 3],
      [PLOT_WAYPOINTS[2].latitude, PLOT_WAYPOINTS[2].longitude, 4],
      [PLOT_WAYPOINTS[3].latitude, PLOT_WAYPOINTS[3].longitude, 4],
    ]);
  });
});

it('drops a boundary capture when the affected-area mode is opened while sampling', async () => {
  mockListSurveys.mockReturnValue([draftRow()]);

  await renderOpen();
  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

  let resolveCapture!: (value: Awaited<ReturnType<typeof captureSurveyWaypoint>>) => void;
  mockCaptureWaypoint.mockImplementation(() => new Promise((resolve) => { resolveCapture = resolve; }));
  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.addGpsPoint));
  });
  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.affectedAreaBoundary));
  });

  await act(async () => {
    resolveCapture({
      status: 'captured',
      waypoint: { latitude: 14.0995, longitude: 121.0995, accuracyMeters: 3, capturedAt: '2026-10-31T04:00:00.000Z', source: 'gps' },
    });
  });

  expect(await screen.findByText(FIELD_SURVEY_COPY.gpsCaptureCancelled)).toBeTruthy();
  expect(mockSaveDraft).not.toHaveBeenCalled();
});

it('reports a cancelled recapture when the named point is removed while sampling', async () => {
  const boundary: SurveyWaypoint[] = [
    PLOT_WAYPOINTS[0],
    { ...PLOT_WAYPOINTS[1], accuracyMeters: 22 },
    PLOT_WAYPOINTS[2],
    PLOT_WAYPOINTS[3],
  ];
  mockListSurveys.mockReturnValue([draftRow({ waypointsJson: JSON.stringify(boundary) })]);

  await renderOpen();
  await waitFor(() => expect(screen.getByText(FIELD_SURVEY_COPY.recapturePoint(2))).toBeTruthy());

  let resolveCapture!: (value: Awaited<ReturnType<typeof captureSurveyWaypoint>>) => void;
  mockCaptureWaypoint.mockImplementation(() => new Promise((resolve) => { resolveCapture = resolve; }));
  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.recapturePoint(2)));
  });
  await act(async () => {
    fireEvent.press(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`));
  });
  await act(async () => {
    fireEvent.press(screen.getByLabelText(FIELD_SURVEY_COPY.selectPoint(2)));
  });
  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.removeSelected));
  });
  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (3)`)).toBeTruthy());

  await act(async () => {
    resolveCapture({
      status: 'captured',
      waypoint: { latitude: 14.1009, longitude: 121.1009, accuracyMeters: 25, capturedAt: '2026-10-31T05:00:00.000Z', source: 'gps' },
    });
  });

  expect(await screen.findByText(FIELD_SURVEY_COPY.gpsCaptureCancelled)).toBeTruthy();
  expect(screen.queryByText(FIELD_SURVEY_COPY.gpsAccuracyWeak(25))).toBeNull();
  const saved = mockSaveDraft.mock.lastCall?.[1];
  expect(saved?.waypoints.map((point) => [point.latitude, point.longitude, point.accuracyMeters])).toEqual([
    [PLOT_WAYPOINTS[0].latitude, PLOT_WAYPOINTS[0].longitude, 4],
    [PLOT_WAYPOINTS[2].latitude, PLOT_WAYPOINTS[2].longitude, 4],
    [PLOT_WAYPOINTS[3].latitude, PLOT_WAYPOINTS[3].longitude, 4],
  ]);
});

it('labels a boundary drawn only on the map "Drawn on map", not low GPS accuracy, with nothing to recapture', async () => {
  const mapped = PLOT_WAYPOINTS.map((point) => ({ ...point, accuracyMeters: null, source: 'map' as const }));
  mockListSurveys.mockReturnValue([draftRow({ waypointsJson: JSON.stringify(mapped) })]);

  await renderOpen();

  await waitFor(() => expect(screen.getByText(FIELD_SURVEY_COPY.qualityState.drawn_on_map)).toBeTruthy());
  expect(screen.queryByText(FIELD_SURVEY_COPY.qualityState.low_accuracy)).toBeNull();
  expect(screen.queryByText(FIELD_SURVEY_COPY.recapturePoint(1))).toBeNull();
});

it('adds a finite vertex when a web-shaped map press has no locationX/locationY', async () => {
  await renderOpen();

  await fireEvent.press(screen.getByTestId('field-survey.map'), {
    nativeEvent: { locationX: undefined, locationY: undefined, offsetX: 180, offsetY: 190, pageX: 200, pageY: 300 },
  });

  await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
  const saved = mockSaveDraft.mock.calls.at(-1)![1].waypoints;
  expect(saved).toHaveLength(1);
  expect(Number.isFinite(saved[0].latitude)).toBe(true);
  expect(Number.isFinite(saved[0].longitude)).toBe(true);
});

it('ignores a map press with no usable coordinates and drops non-finite vertices on load', async () => {
  const damaged = [PLOT_WAYPOINTS[0], { ...PLOT_WAYPOINTS[1], latitude: null, longitude: null }, ...PLOT_WAYPOINTS.slice(2)];
  mockListSurveys.mockReturnValue([draftRow({ waypointsJson: JSON.stringify(damaged) })]);
  await renderOpen();

  await fireEvent.press(screen.getByTestId('field-survey.map'), { nativeEvent: { locationX: undefined, locationY: undefined, pageX: 5, pageY: 5 } });

  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (3)`)).toBeTruthy());
  expect(mockSaveDraft).not.toHaveBeenCalled();
});

it('keeps captured affected-waypoint provenance when the affected mode button is tapped again', async () => {
  await renderOpen();
  await waitFor(() => expect(mockListSurveys).toHaveBeenCalled());

  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.affectedAreaBoundary));
  await pressMap(140, 130);
  await pressMap(170, 150);
  await pressMap(200, 130);

  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreaBoundary} (3)`)).toBeTruthy());

  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.affectedAreaBoundary));

  expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreaBoundary} (3)`)).toBeTruthy();
  await waitFor(() => {
    const saved = mockSaveDraft.mock.lastCall?.[1];
    expect(saved?.activeAffectedWaypoints).toHaveLength(3);
    expect(saved?.activeAffectedWaypoints?.[0]).toMatchObject({
      accuracyMeters: null,
      capturedAt: expect.any(String),
      source: 'map',
    });
  });
  expect(submitDisabled()).toBe(true);
  expect(mockMarkPending).not.toHaveBeenCalled();
});

it('keeps restored unfinished affected waypoints and blocks submit until they are undone', async () => {
  mockListSurveys.mockReturnValue([
    draftRow({ activeAffectedWaypointsJson: JSON.stringify(ACTIVE_AFFECTED_WAYPOINTS) }),
  ]);

  await renderOpen();

  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreaBoundary} (3)`)).toBeTruthy());
  expect(submitDisabled()).toBe(true);

  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.affectedAreaBoundary));

  expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreaBoundary} (3)`)).toBeTruthy();
  expect(submitDisabled()).toBe(true);
  expect(screen.getByTestId('field-survey.point.active.0')).toBeTruthy();
  expect(screen.getByTestId('field-survey.point.active.2')).toBeTruthy();
  expect(mockSaveDraft).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo));
  await pressMap(210, 135);
  expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreaBoundary} (3)`)).toBeTruthy();
  expect(submitDisabled()).toBe(true);

  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo));
  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo));
  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo));

  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreaBoundary} (0)`)).toBeTruthy());
  await waitFor(() => expect(submitDisabled()).toBe(false));
});

it('keeps the in-screen Close control available beside the docked submit', async () => {
  await renderOpen();
  await waitFor(() => expect(mockListSurveys).toHaveBeenCalled());

  await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.close));

  expect(router.back).toHaveBeenCalledTimes(1);
});

it('gives the open details panel a readable minimum height by shrinking the map, not the panel', async () => {
  await renderWithGestures(<FieldSurveyScreen />);
  const mapSection = () => StyleSheet.flatten(screen.getByTestId('field-survey.map-section').props.style);
  expect(mapSection().minHeight).toBe(320);

  await fireEvent.press(screen.getByTestId('field-survey.more'));
  expect(mapSection().minHeight).toBe(180);
  const panel = StyleSheet.flatten(screen.getByTestId('field-survey.more-panel').props.style);
  expect(panel.minHeight).toBeGreaterThanOrEqual(128);
});

it('keeps the map first and the docked actions outside the details scroll', async () => {
  await renderOpen();
  await waitFor(() => expect(mockListSurveys).toHaveBeenCalled());

  const tree = screen.toJSON() as unknown as RenderedNode;
  const order = collectTestIds(tree);
  expect(order).toContain('field-survey.map');

  // The map owns the top of the screen; the More panel scrolls beneath it.
  expect(order.indexOf('field-survey.map')).toBeLessThan(
    order.indexOf('field-survey.more-panel'),
  );
  expect(order).not.toContain('field-survey.district-code');

  const scroll = findRenderedNode(tree, (node) => node.type === 'RCTScrollView');
  const dock = findRenderedNode(tree, (node) => node.props.testID === 'action-dock');
  expect(scroll).not.toBeNull();
  expect(dock).not.toBeNull();

  // Submit stays on the thumb line: a sibling rendered after the scroll
  // content, never inside it.
  expect(findRenderedParent(tree, dock!)).toBe(findRenderedParent(tree, scroll!));
  const siblings = findRenderedParent(tree, dock!)!.children;
  expect(siblings.indexOf(dock!)).toBeGreaterThan(siblings.indexOf(scroll!));
  expect(collectTestIds(scroll!)).not.toContain('field-survey.submit');
  expect(collectTestIds(dock)).toContain('field-survey.submit');
});

it('keeps a synced boundary saved instead of autosaving it again', async () => {
  const synced = draftRow({ status: 'synced', remoteId: 'remote-1' });
  mockFindSurvey.mockReturnValue(synced);
  mockUseLocalSearchParams.mockReturnValue({ surveyId: synced.clientUuid });
  mockSaveDraft.mockRejectedValue(new Error('A submitted field survey cannot be edited.'));

  await renderOpen();
  await waitFor(() => expect(screen.getByText(FIELD_SURVEY_SYNC_COPY.savedOffline)).toBeTruthy());

  expect(mockFindSurvey).toHaveBeenCalledWith(expect.anything(), synced.clientUuid, 'owner-1');
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(screen.queryByText(FIELD_SURVEY_COPY.savingOffline)).toBeNull();
  expect(submitDisabled()).toBe(true);
});

it('still allows resubmitting a boundary that is only waiting to send', async () => {
  const pending = draftRow({ status: 'pending' });
  mockFindSurvey.mockReturnValue(pending);
  mockUseLocalSearchParams.mockReturnValue({ surveyId: pending.clientUuid });

  await renderOpen();
  await waitFor(() => expect(screen.getByText(FIELD_SURVEY_SYNC_COPY.savedOffline)).toBeTruthy());

  expect(submitDisabled()).toBe(false);
});

it('does not resume another boundary or save a draft when the requested survey is missing', async () => {
  mockListSurveys.mockReturnValue([draftRow({ clientUuid: 'other-draft' })]);
  mockFindSurvey.mockReturnValue(null);
  mockUseLocalSearchParams.mockReturnValue({ surveyId: 'requested-but-gone' });

  await renderOpen();
  await waitFor(() => expect(mockFindSurvey).toHaveBeenCalled());
  await act(async () => undefined);

  expect(mockListSurveys).not.toHaveBeenCalled();
  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(screen.queryByText(FIELD_SURVEY_SYNC_COPY.savedOffline)).toBeNull();
  expect(screen.queryByText(FIELD_SURVEY_COPY.savingOffline)).toBeNull();
  expect(screen.queryByText(FIELD_SURVEY_COPY.resumedSurvey)).toBeNull();
  expect(screen.getByText(FIELD_SURVEY_COPY.intro)).toBeTruthy();
  expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (0)`)).toBeTruthy();
});

it('only saves a missing linked survey after the user edits the new boundary', async () => {
  mockFindSurvey.mockReturnValue(null);
  mockUseLocalSearchParams.mockReturnValue({ surveyId: 'requested-but-gone' });

  await renderOpen();
  await waitFor(() => expect(mockFindSurvey).toHaveBeenCalled());
  await act(async () => undefined);

  await act(async () => {
    await pressMap(10, 10);
  });
  await act(async () => undefined);

  expect(mockSaveDraft).not.toHaveBeenCalled();
  expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (0)`)).toBeTruthy();

  await act(async () => {
    fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.newSurvey));
  });

  expect(mockSaveDraft).not.toHaveBeenCalled();

  await act(async () => {
    await pressMap(10, 10);
  });

  await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
});

// Intent (item 8): the district comes from the account with no typed field, and an account without one cannot send.
it('has no district field and blocks sending when the account carries no district', async () => {
  mockAccountDistrict = undefined;
  mockListSurveys.mockReturnValue([draftRow()]);
  await renderOpen();
  await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());
  expect(screen.queryByTestId('field-survey.district-code')).toBeNull();

  await fireEvent.press(submitButton());
  expect(screen.getByText(FIELD_SURVEY_COPY.districtMissing)).toBeTruthy();
  expect(mockMarkPending).not.toHaveBeenCalled();
});

// Intent (item 8): a boundary drawn by an account with a district is saved under that district.
it('saves the account district with the boundary', async () => {
  await renderOpen();
  await waitFor(() => expect(mockListSurveys).toHaveBeenCalled());
  await pressMap(100, 100);
  await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
  expect(mockSaveDraft.mock.lastCall?.[1]).toMatchObject({ districtCode: 'D9' });
});

describe('drawing tool (phone)', () => {
  // Intent: every point is touchable, every edit can be undone, and a resumed boundary opens on its shape.
  beforeEach(() => {
    mockListSurveys.mockReturnValue([draftRow()]);
  });

  it('draws a touch target for the first point of an affected area', async () => {
    await renderOpen();
    await waitFor(() => expect(mockListSurveys).toHaveBeenCalled());
    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.affectedAreaBoundary));
    expect(screen.queryByTestId('field-survey.point.active.0')).toBeNull();

    mockCaptureWaypoint.mockResolvedValue({ status: 'captured', waypoint: ACTIVE_AFFECTED_WAYPOINTS[0] });
    await act(async () => { fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.addGpsPoint)); });

    await waitFor(() => expect(screen.getByTestId('field-survey.point.active.0')).toBeTruthy());
  });

  it('adds a point between two others from the + on an edge', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    await fireEvent.press(screen.getByTestId('field-survey.insert.plot.0'));

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (5)`)).toBeTruthy());
    expect(screen.getByTestId('field-survey.tool-state').props.accessibilityValue.text).toBe('tool=plot.move');
  });

  it('saves the first edit when it is a dragged point', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());
    expect(mockSaveDraft).not.toHaveBeenCalled();

    const drag = createGestureController(getByGestureTestId('field-survey.point.plot.0.drag'));
    await act(async () => { drag.begin(); drag.activate(); drag.update({ translationX: 20, translationY: 0 }); drag.end(); });

    await waitFor(() => {
      const saved = mockSaveDraft.mock.lastCall?.[1];
      expect(saved?.waypoints).toHaveLength(4);
      expect([saved?.waypoints[0].latitude, saved?.waypoints[0].longitude]).not.toEqual(
        [PLOT_WAYPOINTS[0].latitude, PLOT_WAYPOINTS[0].longitude],
      );
    });
  });

  // Intent: the inspector can name the field; the name rides in the autosaved draft.
  it('saves the typed field name with the draft', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    await act(async () => { fireEvent.changeText(screen.getByTestId('field-survey.label'), 'North lot'); });

    await waitFor(() => expect(mockSaveDraft.mock.lastCall?.[1].label).toBe('North lot'));
  });

  // Intent: a resumed map comes back with the name it was saved with.
  it('shows the saved field name when a boundary is resumed', async () => {
    mockListSurveys.mockReturnValue([draftRow({ label: 'North lot' })]);
    await renderOpen();

    await waitFor(() => expect(screen.getByTestId('field-survey.label').props.value).toBe('North lot'));
  });

  // Intent: a field measured before is not walked again: its plot edge is copied into a NEW map, never its damage,
  // and the earlier map is remembered as provenance.
  it('starts a new map from an earlier outline without its damage', async () => {
    mockListSurveys.mockReturnValue([]);
    mockEarlierMaps.mockReturnValue([draftRow({
      clientUuid: 'earlier-map', status: 'synced', remoteId: '41', label: 'North lot',
      affectedAreaPolygonsJson: JSON.stringify([{ type: 'Polygon', coordinates: [[[121.1005, 14.1005], [121.1015, 14.1005], [121.1015, 14.1015], [121.1005, 14.1005]]] }]),
    })]);
    await renderOpen();

    await act(async () => { fireEvent.press(await screen.findByTestId('field-survey.outline.earlier-map')); });

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());
    await waitFor(() => {
      const saved = mockSaveDraft.mock.lastCall?.[1];
      expect(saved?.outlineFromRemoteId).toBe('41');
      expect(saved?.label).toBe('North lot');
      expect(saved?.affectedAreaPolygons).toEqual([]);
      expect(saved?.clientUuid).not.toBe('earlier-map');
    });
    expect(screen.getByText(FIELD_SURVEY_COPY.outlineUsed)).toBeTruthy();
    expect(screen.queryByTestId('field-survey.outlines')).toBeNull();
  });

  // Intent: the earlier-outline choice never appears over a plot that is already drawn.
  it('offers no earlier outline once the plot has points', async () => {
    mockListSurveys.mockReturnValue([draftRow()]);
    mockEarlierMaps.mockReturnValue([draftRow({ clientUuid: 'earlier-map', status: 'synced', remoteId: '41' })]);
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    expect(screen.queryByTestId('field-survey.outlines')).toBeNull();
  });

  // Intent: a visit hands over the assigned case's map; its outline seeds a new map and the office id is kept as provenance.
  it('starts from the outline of the assigned case\'s map', async () => {
    mockListSurveys.mockReturnValue([]);
    mockUseLocalSearchParams.mockReturnValue({ outlineFrom: 'assignment-1' });
    mockFetchAssignmentMap.mockResolvedValue({
      fieldSurveyId: 77, source: 'confirmed', label: 'South lot', areaSqm: 5000, inspectorName: 'Ana',
      polygon: { type: 'Polygon', coordinates: [[[121.1, 14.1], [121.102, 14.1], [121.102, 14.102], [121.1, 14.102], [121.1, 14.1]]] },
    });
    await renderOpen();

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());
    expect(mockFetchAssignmentMap).toHaveBeenCalledTimes(1);
    expect(mockFetchAssignmentMap).toHaveBeenCalledWith('assignment-1', 'test-session-token');
    await waitFor(() => {
      const saved = mockSaveDraft.mock.lastCall?.[1];
      expect(saved?.outlineFromRemoteId).toBe('77');
      expect(saved?.label).toBe('South lot');
      expect(saved?.affectedAreaPolygons).toEqual([]);
    });
  });

  // Intent: when the case's map cannot be loaded the inspector is told and can simply measure the plot.
  it('says so and leaves the map empty when the assigned case\'s map cannot be loaded', async () => {
    mockListSurveys.mockReturnValue([]);
    mockUseLocalSearchParams.mockReturnValue({ outlineFrom: 'assignment-1' });
    mockFetchAssignmentMap.mockRejectedValue(new Error('offline'));
    await renderOpen();

    expect(await screen.findByText(FIELD_SURVEY_COPY.outlineFetchFailed)).toBeTruthy();
    expect(screen.queryByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeNull();
    expect(mockSaveDraft).not.toHaveBeenCalled();
  });

  // Intent: standing at a field measured before offers its plot edge, and choosing it starts a new map without the damage.
  it('offers the plot of a field measured before when My location is at it', async () => {
    mockListSurveys.mockReturnValue([]);
    mockEarlierMaps.mockReturnValue([draftRow({ clientUuid: 'earlier-map', status: 'synced', remoteId: '41', label: 'North lot' })]);
    mockCaptureWaypoint.mockResolvedValue({ status: 'captured', waypoint: { latitude: 14.101, longitude: 121.101, accuracyMeters: 5, capturedAt: '2026-11-10T00:00:00.000Z', source: 'gps' } });
    await renderOpen();
    expect(screen.queryByTestId('field-survey.measured-before')).toBeNull();

    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.my-location')); });

    expect(await screen.findByText(FIELD_SURVEY_COPY.measuredBeforeTitle)).toBeTruthy();
    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.measured-before.use')); });

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());
    await waitFor(() => expect(mockSaveDraft.mock.lastCall?.[1].outlineFromRemoteId).toBe('41'));
    expect(screen.queryByTestId('field-survey.measured-before')).toBeNull();
  });

  // Intent: "Walk it again" ends the offer and leaves the map empty; another place never gets the offer.
  it('lets the inspector walk it again, and offers nothing at a different place', async () => {
    mockListSurveys.mockReturnValue([]);
    mockEarlierMaps.mockReturnValue([draftRow({ clientUuid: 'earlier-map', status: 'synced', remoteId: '41' })]);
    const at = (latitude: number, longitude: number) => ({ status: 'captured' as const, waypoint: { latitude, longitude, accuracyMeters: 5, capturedAt: '2026-11-10T00:00:00.000Z', source: 'gps' as const } });
    mockCaptureWaypoint.mockResolvedValue(at(14.5, 121.5));
    await renderOpen();
    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.my-location')); });
    await waitFor(() => expect(mockCaptureWaypoint).toHaveBeenCalled());
    expect(screen.queryByTestId('field-survey.measured-before')).toBeNull();

    mockCaptureWaypoint.mockResolvedValue(at(14.101, 121.101));
    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.my-location')); });
    await act(async () => { fireEvent.press(await screen.findByTestId('field-survey.measured-before.walk')); });

    expect(screen.queryByTestId('field-survey.measured-before')).toBeNull();
    expect(screen.queryByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeNull();
    expect(mockSaveDraft).not.toHaveBeenCalled();
  });

  it('undoes a removal, not just the last added point', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    await fireEvent.press(screen.getByTestId('field-survey.point.plot.1'));
    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.removeSelected));
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (3)`)).toBeTruthy());

    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo));

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());
    expect(mockSaveDraft.mock.lastCall?.[1].waypoints).toEqual(PLOT_WAYPOINTS);
  });

  it('removes a chosen affected area from its own button', async () => {
    mockListSurveys.mockReturnValue([]);
    await renderOpen();
    await waitFor(() => expect(mockListSurveys).toHaveBeenCalled());
    for (const [x, y] of [[100, 100], [260, 100], [260, 240], [100, 240]]) await pressMap(x, y);
    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.affectedAreaBoundary));
    for (const [x, y] of [[140, 130], [170, 150], [200, 130]]) await pressMap(x, y);
    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.finishAffectedArea));
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreas} (1)`)).toBeTruthy());

    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.removeAffectedAreaNumber(1)));

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreas} (0)`)).toBeTruthy());
  });

  // Intent: repairing the affected areas after a refused submit clears the old rejection text, not only the validity banner.
  it('clears the refused-submit message once the affected areas are repaired', async () => {
    const outside: SurveyWaypoint[] = [
      { latitude: 14.2, longitude: 121.2, source: 'map', accuracyMeters: null, capturedAt: '2026-10-31T02:00:00.000Z' },
      { latitude: 14.2, longitude: 121.201, source: 'map', accuracyMeters: null, capturedAt: '2026-10-31T02:01:00.000Z' },
      { latitude: 14.201, longitude: 121.201, source: 'map', accuracyMeters: null, capturedAt: '2026-10-31T02:02:00.000Z' },
    ];
    mockListSurveys.mockReturnValue([draftRow({
      affectedAreaPolygonsJson: JSON.stringify([{ type: 'Polygon', coordinates: [[...outside, outside[0]].map((w) => [w.longitude, w.latitude])] }]),
      affectedAreaWaypointsJson: JSON.stringify([outside]),
    })]);
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.affectedAreas} (1)`)).toBeTruthy());

    await fireEvent.press(screen.getByTestId('field-survey.submit'));
    await waitFor(() => expect(screen.getByTestId('field-survey.sync-status')).toBeTruthy());

    await fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.removeAffectedAreaNumber(1)));

    await waitFor(() => expect(screen.queryByTestId('field-survey.sync-status')).toBeNull());
  });

  it('shows where a boundary crosses itself', async () => {
    const bowtie = [PLOT_WAYPOINTS[0], PLOT_WAYPOINTS[2], PLOT_WAYPOINTS[3], PLOT_WAYPOINTS[1]];
    mockListSurveys.mockReturnValue([draftRow({ waypointsJson: JSON.stringify(bowtie) })]);

    await renderOpen();

    expect((await screen.findByTestId('field-survey.validity')).props.children).toBe(FIELD_SURVEY_COPY.validity.crosses_itself);
  });

  it('opens a resumed boundary with its shape on screen', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    await act(async () => {
      fireEvent(screen.getByTestId('field-survey.map'), 'layout', { nativeEvent: { layout: { width: 360, height: 380 } } });
    });

    for (let index = 0; index < 4; index += 1) {
      const style = screen.getByTestId(`field-survey.point.plot.${index}`).props.style as { left: number; top: number };
      const x = style.left + 22 - 256;
      const y = style.top + 22 - 256;
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThanOrEqual(360);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThanOrEqual(380);
    }
  });

  it('moves the map to my location without adding a point', async () => {
    mockCaptureWaypoint.mockResolvedValue({ status: 'captured', waypoint: { latitude: 14.5, longitude: 121.5, accuracyMeters: 5, capturedAt: '2026-11-10T00:00:00.000Z', source: 'gps' } });
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.my-location')); });

    await waitFor(() => expect(mockCaptureWaypoint).toHaveBeenCalled());
    expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy();
  });

  it('keeps a GPS point captured while another point is being dragged', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    let resolveCapture!: (value: Awaited<ReturnType<typeof captureSurveyWaypoint>>) => void;
    mockCaptureWaypoint.mockImplementation(() => new Promise((resolve) => { resolveCapture = resolve; }));
    await act(async () => { fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.addGpsPoint)); });

    const drag = createGestureController(getByGestureTestId('field-survey.point.plot.0.drag'));
    await act(async () => { drag.begin(); drag.activate(); drag.update({ translationX: 30, translationY: 0 }); });

    await act(async () => {
      resolveCapture({
        status: 'captured',
        waypoint: { latitude: 14.0995, longitude: 121.0995, accuracyMeters: 3, capturedAt: '2026-11-10T06:00:00.000Z', source: 'gps' },
      });
    });

    await act(async () => { drag.update({ translationX: 40, translationY: 10 }); drag.end(); });

    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (5)`)).toBeTruthy());
    await waitFor(() => {
      const saved = mockSaveDraft.mock.lastCall?.[1];
      expect(saved?.waypoints).toHaveLength(5);
      expect(saved?.waypoints.at(-1)).toMatchObject({ latitude: 14.0995, longitude: 121.0995 });
    });
  });

  it('undoes a GPS capture committed mid-drag before the drag itself', async () => {
    await renderOpen();
    await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

    let resolveCapture!: (value: Awaited<ReturnType<typeof captureSurveyWaypoint>>) => void;
    mockCaptureWaypoint.mockImplementation(() => new Promise((resolve) => { resolveCapture = resolve; }));
    await act(async () => { fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.addGpsPoint)); });

    const drag = createGestureController(getByGestureTestId('field-survey.point.plot.0.drag'));
    await act(async () => { drag.begin(); drag.activate(); drag.update({ translationX: 30, translationY: 0 }); });
    await act(async () => {
      resolveCapture({
        status: 'captured',
        waypoint: { latitude: 14.0995, longitude: 121.0995, accuracyMeters: 3, capturedAt: '2026-11-10T06:00:00.000Z', source: 'gps' },
      });
    });
    await act(async () => { drag.end(); });

    await act(async () => { fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo)); });

    await waitFor(() => {
      const saved = mockSaveDraft.mock.lastCall?.[1];
      expect(saved?.waypoints).toHaveLength(4);
      expect(saved?.waypoints.some((point) => point.latitude === 14.0995 && point.longitude === 121.0995)).toBe(false);
      expect([saved?.waypoints[0].latitude, saved?.waypoints[0].longitude]).not.toEqual([PLOT_WAYPOINTS[0].latitude, PLOT_WAYPOINTS[0].longitude]);
    });

    await act(async () => { fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.undo)); });

    await waitFor(() => expect(mockSaveDraft.mock.lastCall?.[1].waypoints).toEqual(PLOT_WAYPOINTS));
  });

  it('keeps a refused GPS replacement of a finished area point from reading as a capture success', async () => {
    const area = validateSurveyWaypoints(ACTIVE_AFFECTED_WAYPOINTS);
    if (!area.valid) throw new Error('fixture invalid');
    mockListSurveys.mockReturnValue([draftRow({
      affectedAreaPolygonsJson: JSON.stringify([area.polygon]),
      affectedAreaWaypointsJson: JSON.stringify([ACTIVE_AFFECTED_WAYPOINTS]),
    })]);
    mockCaptureWaypoint.mockResolvedValue({ status: 'captured', waypoint: { latitude: 14.5, longitude: 121.5, accuracyMeters: 25, capturedAt: '2026-11-10T06:00:00.000Z', source: 'gps' } });

    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.area-chip.0')).toBeTruthy());

    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.area-chip.0')); });
    await act(async () => { fireEvent.press(screen.getByTestId('field-survey.point.area-0.0')); });
    await act(async () => { fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.addGpsPoint)); });

    expect(await screen.findByText(AFFECTED_OUTSIDE_PLOT)).toBeTruthy();
    expect(screen.queryByText(FIELD_SURVEY_COPY.gpsAccuracyWeak(25))).toBeNull();
    expect(screen.getByTestId('field-survey.point.area-0.0').props.accessibilityState.selected).toBe(true);
    expect(mockSaveDraft).not.toHaveBeenCalled();
  });

  // Intent: a drag keeps its vertex under the finger even when the map moves mid-drag (GPS capture or My location).
  it('keeps a dragged point under the finger when the map moves mid-drag', async () => {
    async function droppedFirstPoint(recenterMidDrag: boolean): Promise<SurveyWaypoint> {
      mockCaptureWaypoint.mockResolvedValue({
        status: 'captured',
        waypoint: { latitude: 14.5, longitude: 121.5, accuracyMeters: 5, capturedAt: '2026-11-10T00:00:00.000Z', source: 'gps' },
      });
      const view = await renderOpen();
      await waitFor(() => expect(screen.getByText(`${FIELD_SURVEY_COPY.pointsHeading} (4)`)).toBeTruthy());

      const drag = createGestureController(getByGestureTestId('field-survey.point.plot.0.drag'));
      await act(async () => { drag.begin(); drag.activate(); drag.update({ translationX: 20, translationY: 0 }); });
      if (recenterMidDrag) {
        await act(async () => { fireEvent.press(screen.getByTestId('field-survey.my-location')); });
        await waitFor(() => expect(mockCaptureWaypoint).toHaveBeenCalled());
      }
      await act(async () => { drag.update({ translationX: 40, translationY: 10 }); drag.end(); });

      await waitFor(() => {
        const saved = mockSaveDraft.mock.lastCall?.[1];
        expect(saved?.waypoints[0].latitude).not.toBe(PLOT_WAYPOINTS[0].latitude);
      });
      const dropped = mockSaveDraft.mock.lastCall?.[1].waypoints.at(0);
      if (!dropped) throw new Error('the dragged point was never saved');
      await view.unmount();
      return dropped;
    }

    const still = await droppedFirstPoint(false);
    const recentered = await droppedFirstPoint(true);

    expect(recentered.latitude).toBeCloseTo(still.latitude, 9);
    expect(recentered.longitude).toBeCloseTo(still.longitude, 9);
  });

  // Intent: a finished area keeps the per-point GPS quality it was drawn with.
  it('keeps the quality of each finished affected-area point visible', async () => {
    const mixedArea: SurveyWaypoint[] = [
      { ...ACTIVE_AFFECTED_WAYPOINTS[0], source: 'map', accuracyMeters: null },
      ACTIVE_AFFECTED_WAYPOINTS[1],
      ACTIVE_AFFECTED_WAYPOINTS[2],
    ];
    const mixedPolygon = validateSurveyWaypoints(mixedArea);
    if (!mixedPolygon.valid) throw new Error('fixture invalid');
    mockListSurveys.mockReturnValue([draftRow({
      affectedAreaPolygonsJson: JSON.stringify([mixedPolygon.polygon]),
      affectedAreaWaypointsJson: JSON.stringify([mixedArea]),
    })]);

    await renderOpen();

    const mapPoint = await screen.findByTestId('field-survey.area-point.0.0');
    const gpsPoint = screen.getByTestId('field-survey.area-point.0.1');
    expect(mapPoint.props.fill).not.toBe(gpsPoint.props.fill);
  });

  // Intent: an affected area the plot no longer contains is measured on its own geometry, not reported as 0 m².
  it('measures a finished affected area that the plot no longer contains', async () => {
    const outside: SurveyWaypoint[] = [
      { latitude: 14.2, longitude: 121.2, source: 'map', accuracyMeters: null, capturedAt: '2026-10-31T02:00:00.000Z' },
      { latitude: 14.2, longitude: 121.201, source: 'map', accuracyMeters: null, capturedAt: '2026-10-31T02:01:00.000Z' },
      { latitude: 14.201, longitude: 121.201, source: 'map', accuracyMeters: null, capturedAt: '2026-10-31T02:02:00.000Z' },
    ];
    const polygon = validateSurveyWaypoints(outside);
    if (!polygon.valid) throw new Error('fixture invalid');
    mockListSurveys.mockReturnValue([draftRow({
      affectedAreaPolygonsJson: JSON.stringify([polygon.polygon]),
      affectedAreaWaypointsJson: JSON.stringify([outside]),
    })]);

    await renderOpen();

    const row = await screen.findByText(/^Area 1 · /);
    const shownSqm = Number(String(row.props.children).replace(/^Area 1 · /, '').replace(/[^\d.]/g, ''));
    expect(shownSqm).toBeGreaterThan(0);
  });
});

describe('completed whole-plot transition & recovery', () => {
  beforeEach(() => {
    clearReplacedReportSurveys();
  });

  it('transitions from a sent whole-plot survey to a new affected-area draft in one tap without mutating the synced record', async () => {
    const synced = draftRow({
      clientUuid: 'sent-plot-uuid',
      status: 'synced',
      remoteId: 'remote-42',
      label: 'East lot',
    });
    mockFindSurvey.mockReturnValue(synced);
    mockUseLocalSearchParams.mockReturnValue({ surveyId: synced.clientUuid });

    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.measure-affected-from-plot')).toBeTruthy());
    expect(mockSaveDraft).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-survey.measure-affected-from-plot.action'));
    });

    await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
    const saved = mockSaveDraft.mock.lastCall?.[1];
    expect(saved?.clientUuid).toBe('3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10');
    expect(saved?.clientUuid).not.toBe('sent-plot-uuid');
    expect(saved?.outlineFromRemoteId).toBe('remote-42');
    expect(saved?.label).toBe('East lot');
    expect(saved?.waypoints).toEqual(PLOT_WAYPOINTS);
    expect(saved?.affectedAreaPolygons).toEqual([]);
    expect(screen.queryByTestId('field-survey.measure-affected-from-plot')).toBeNull();
    expect(screen.getByTestId('field-survey.tool-state').props.accessibilityValue.text).toBe('tool=affected.add');
    expect(screen.getByTestId('field-survey.feedback')).toHaveTextContent(FIELD_SURVEY_COPY.completedPlotAffectedStarted);
    expect(screen.queryByTestId('field-survey.point.plot.0')).toBeNull();
  });

  it('also transitions from a waiting_to_send (pending) whole-plot survey in one tap', async () => {
    const pending = draftRow({
      clientUuid: 'pending-plot-uuid',
      status: 'pending',
      remoteId: null,
      outlineFromRemoteId: 'orig-9',
      label: 'West lot',
    });
    mockFindSurvey.mockReturnValue(pending);
    mockUseLocalSearchParams.mockReturnValue({ surveyId: pending.clientUuid });

    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.measure-affected-from-plot.action')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-survey.measure-affected-from-plot.action'));
    });

    await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
    const saved = mockSaveDraft.mock.lastCall?.[1];
    expect(saved?.clientUuid).toBe('3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10');
    expect(saved?.outlineFromRemoteId).toBe('orig-9');
    expect(saved?.waypoints).toEqual(PLOT_WAYPOINTS);
    expect(screen.getByTestId('field-survey.tool-state').props.accessibilityValue.text).toBe('tool=affected.add');
  });

  it('records a replacement handoff for Field Report when transitioning from a completed plot in forReport mode', async () => {
    const synced = draftRow({
      clientUuid: 'sent-plot-uuid',
      status: 'synced',
      remoteId: 'remote-42',
    });
    mockFindSurvey.mockReturnValue(synced);
    mockUseLocalSearchParams.mockReturnValue({ surveyId: synced.clientUuid, forReport: '1', reportId: 'report-99' });

    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.measure-affected-from-plot.action')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-survey.measure-affected-from-plot.action'));
    });

    await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
    expect(consumeReplacedReportSurvey('sent-plot-uuid')).toBe('3f1de2d8-2ca9-4c26-9e37-2f4c5f6f7a10');
    expect(mockSaveDraft.mock.lastCall?.[1]?.relinkReport).toEqual({
      reportId: 'report-99',
      replacedSurveyUuid: 'sent-plot-uuid',
    });
  });

  it('keeps the Save failed retry action visible in forReport mode when draft autosave fails', async () => {
    mockUseLocalSearchParams.mockReturnValue({ surveyId: 'report-map-1', forReport: '1' });
    mockSaveDraft.mockRejectedValueOnce(new Error('disk full'));

    await renderWithGestures(<FieldSurveyScreen />);
    await waitFor(() => expect(screen.getByTestId('field-survey.report-unfinished')).toBeTruthy());

    await pressMap(100, 100);
    await waitFor(() => expect(screen.getByTestId('field-survey.save-failed')).toBeTruthy());
    expect(screen.queryByTestId('field-survey.report-unfinished')).toBeNull();

    mockSaveDraft.mockResolvedValueOnce(draftRow({ clientUuid: 'report-map-1' }));
    await fireEvent.press(screen.getByTestId('field-survey.save-failed'));
    await waitFor(() => expect(screen.queryByTestId('field-survey.save-failed')).toBeNull());
  });

  it('resets the drawing target back to Whole plot when Start a new field map is pressed', async () => {
    mockListSurveys.mockReturnValue([draftRow({
      activeAffectedWaypointsJson: JSON.stringify(ACTIVE_AFFECTED_WAYPOINTS),
    })]);

    await renderOpen();
    await waitFor(() => expect(screen.getByTestId('field-survey.finish-area')).toBeTruthy());

    await act(async () => {
      fireEvent.press(screen.getByText(FIELD_SURVEY_COPY.newSurvey));
    });

    await waitFor(() => expect(screen.queryByTestId('field-survey.finish-area')).toBeNull());
    expect(screen.getByTestId('field-survey.target-plot').props.accessibilityState.selected).toBe(true);
    expect(screen.queryByTestId('field-survey.feedback')).toBeNull();
  });
});

// ---- Explicit "no affected area found" (D2-A) ---------------------------------------------------------
// Intent: a plot-only map reads Not measured everywhere; zero is only ever the inspector's explicit choice.
it('reads Not measured for a plot-only map and offers an explicit no-affected-area choice', async () => {
  mockListSurveys.mockReturnValue([draftRow()]);
  await renderOpen();
  await waitFor(() => expect(submitDisabled()).toBe(false));

  // The More panel never shows the old "0 m² affected (0.0%)" for a plot that was only outlined.
  expect(screen.getByTestId('field-survey.quality-affected')).toHaveTextContent(FIELD_SURVEY_COPY.qualityAffectedNotMeasured);
  expect(screen.queryByText(/0 m² affected/)).toBeNull();
  expect(screen.getByTestId('field-survey.area').props.children.toString()).not.toMatch(/affected/);
  expect(screen.getByTestId('field-survey.no-affected.action')).toHaveTextContent(FIELD_SURVEY_COPY.noAffectedFoundAction);

  // Nothing was chosen, so the draft is saved as not confirmed and an unfinished plot-only map submits as null.
  await waitFor(() => expect(mockSaveDraft).not.toHaveBeenCalled());
  await fireEvent.press(submitButton());
  await waitFor(() => expect(mockMarkPending).toHaveBeenCalledTimes(1));
  const args = mockMarkPending.mock.calls[0];
  expect(args[7]).toEqual([]);
  expect(args[8]).toBeNull();
});

it('confirms no affected area as 0 ha and 0%, saves it with the draft and submits a measured zero', async () => {
  mockListSurveys.mockReturnValue([draftRow()]);
  await renderOpen();
  await waitFor(() => expect(submitDisabled()).toBe(false));

  await fireEvent.press(screen.getByTestId('field-survey.no-affected.action'));

  await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
  expect(mockSaveDraft.mock.calls.at(-1)?.[1]).toMatchObject({ affectedZeroConfirmed: true, affectedAreaPolygons: [] });
  expect(screen.getByTestId('field-survey.area').props.children.toString()).toContain(FIELD_SURVEY_COPY.noAffectedFoundReadout);
  expect(screen.getByTestId('field-survey.quality-affected')).toHaveTextContent(FIELD_SURVEY_COPY.noAffectedFoundReadout);

  await fireEvent.press(submitButton());
  await waitFor(() => expect(mockMarkPending).toHaveBeenCalledTimes(1));
  expect(mockMarkPending.mock.calls[0][7]).toEqual([]);
  expect(mockMarkPending.mock.calls[0][8]).toBe(0);
});

it('returns to Not measured when the no-affected-area choice is taken back', async () => {
  mockListSurveys.mockReturnValue([draftRow({ affectedAreaMeasurement: 'measured', affectedAreaSqm: 0 })]);
  await renderOpen();
  await waitFor(() => expect(submitDisabled()).toBe(false));
  // A saved confirmation is restored when the draft is reopened.
  expect(screen.getByTestId('field-survey.quality-affected')).toHaveTextContent(FIELD_SURVEY_COPY.noAffectedFoundReadout);

  await fireEvent.press(screen.getByTestId('field-survey.no-affected.action'));
  await waitFor(() => expect(mockSaveDraft).toHaveBeenCalled());
  expect(mockSaveDraft.mock.calls.at(-1)?.[1]).toMatchObject({ affectedZeroConfirmed: false });
  expect(screen.getByTestId('field-survey.quality-affected')).toHaveTextContent(FIELD_SURVEY_COPY.qualityAffectedNotMeasured);
});

// Intent: an older draft that stored a forced 0 is not a confirmed zero.
it('does not treat an older stored 0 on a plot-only draft as a confirmed zero', async () => {
  mockListSurveys.mockReturnValue([draftRow({ affectedAreaSqm: 0 })]);
  await renderOpen();
  await waitFor(() => expect(submitDisabled()).toBe(false));
  expect(screen.getByTestId('field-survey.quality-affected')).toHaveTextContent(FIELD_SURVEY_COPY.qualityAffectedNotMeasured);
});

// Intent: offline, saved tiles from other zooms stand in, the grid and scale bar keep the map readable, and other saved plots show faintly.
describe('offline survey basemap', () => {
  it('draws saved tiles from other zooms, the grid, scale bar, North and nearby saved plots without blocking touches', async () => {
    mockIsOnline = false;
    const cache = jest.requireMock('@/features/reports/tiles').tileCache as { resolveFallback: jest.Mock };
    cache.resolveFallback.mockImplementation(async () => ({ column: 1, kind: 'overzoom', row: 0, scale: 2, uri: 'file:///tiles/parent.tile' }));
    mockListSurveys.mockReturnValue([draftRow()]);
    mockEarlierMaps.mockReturnValue([
      draftRow({ clientUuid: 'other-plot', waypointsJson: JSON.stringify(PLOT_WAYPOINTS) }),
      draftRow(),
    ]);
    try {
      await renderOpen();
      await act(async () => { fireEvent(screen.getByTestId('field-survey.map'), 'layout', { nativeEvent: { layout: { width: 360, height: 380 } } }); });
      await waitFor(() => expect(screen.getAllByTestId('field-survey.tile-fallback').length).toBeGreaterThan(0));
      expect(screen.getByTestId('map.grid').props.pointerEvents).toBe('none');
      expect(screen.getByTestId('map.scale-bar').props.pointerEvents).toBe('none');
      expect(screen.getByTestId('map.north').props.pointerEvents).toBe('none');
      expect(screen.getAllByTestId('map.saved-plot')).toHaveLength(1);
      // Reads well beyond the 30 most recent maps.
      expect(mockEarlierMaps).toHaveBeenCalledWith(expect.anything(), 'owner-1', 200);
    } finally {
      cache.resolveFallback.mockImplementation(async () => null);
    }
  });

  it('keeps saved imagery until the exact online tile displays, not merely loads (CAW-109)', async () => {
    const cache = jest.requireMock('@/features/reports/tiles').tileCache as { resolveFallback: jest.Mock };
    cache.resolveFallback.mockImplementation(async () => ({ column: 1, kind: 'overzoom', row: 0, scale: 2, uri: 'file:///tiles/parent.tile' }));
    try {
      mockListSurveys.mockReturnValue([draftRow()]);
      await renderOpen();
      await act(async () => { fireEvent(screen.getByTestId('field-survey.map'), 'layout', { nativeEvent: { layout: { width: 360, height: 380 } } }); });
      await waitFor(() => expect(screen.getAllByTestId('field-survey.tile-fallback').length).toBeGreaterThan(0));
      const count = screen.getAllByTestId('field-survey.tile-fallback').length;
      const image = screen.getAllByTestId('field-survey.tile')[0];
      expect(image).toBeDefined();
      await fireEvent(image, 'load', {});
      expect(screen.getAllByTestId('field-survey.tile-fallback')).toHaveLength(count);
      await act(async () => image.props.onDisplay());
      expect(screen.queryAllByTestId('field-survey.tile-fallback')).toHaveLength(count - 1);
    } finally {
      cache.resolveFallback.mockReset().mockResolvedValue(null);
    }
  });

  it('keeps the scale bar but not the grid while every tile is loaded online', async () => {
    mockListSurveys.mockReturnValue([draftRow()]);
    await renderOpen();
    await waitFor(() => expect(screen.getAllByTestId('map.scale-bar').length).toBe(1));
    await waitFor(() => expect(screen.queryByTestId('map.grid')).toBeNull());
  });
});
