import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react-native';
import { renderWithGestures } from '../../../../../test/render-with-gestures';
import { StyleSheet } from 'react-native';
import type {
  GestureStateChangeEvent,
  GestureUpdateEvent,
  PanGestureHandlerEventPayload,
  PinchGestureHandlerEventPayload,
} from 'react-native-gesture-handler';

import {
  OnlineMapPicker,
  viewportPointFromPressEvent,
} from '@/features/reports/components/online-map-picker';
import { useManualMapGestures } from '@/features/reports/components/use-manual-map-gestures';
import {
  DEFAULT_MANUAL_MAP_CENTER,
  DEFAULT_MANUAL_MAP_ZOOM,
  MAP_TILE_SIZE,
  MAX_MANUAL_MAP_ZOOM,
  MIN_MANUAL_MAP_ZOOM,
  coordinateAtViewportPoint,
  coordinateToViewportPoint,
  moveMapCenter,
  zoomMapAtPoint,
  type MapCoordinate,
} from '@/features/reports/domain/manualMap';

const LAYER_OFFSET = MAP_TILE_SIZE;

jest.mock('@/features/reports/services/captureGpsLocation', () => ({
  captureGpsLocation: jest.fn(),
}));
jest.mock('@/features/reports/services/expoForegroundLocationClient', () => ({
  expoForegroundLocationClient: {},
}));

function mockTileCache() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require('@/features/reports/tiles').tileCache as {
    discard: jest.Mock;
    resolve: jest.Mock;
    resolveFallback: jest.Mock;
  };
}

describe('OnlineMapPicker', () => {
  const previousApiBaseUrl = process.env.EXPO_PUBLIC_API_BASE_URL;
  const originalDev = (global as any).__DEV__;

  beforeEach(() => {
    (global as any).__DEV__ = true;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'https://proxy.example.test';
    process.env.EXPO_PUBLIC_MAP_TILE_PROXY_URL =
      'https://proxy.example.test/api/v1/mobile/map-tiles/{z}/{x}/{y}.png';
  });

  afterEach(() => {
    const cache = mockTileCache();
    cache.resolve.mockImplementation(async (request: any, online: boolean) =>
      online ? { headers: request.headers, kind: 'remote', uri: request.url } : null,
    );
    if (previousApiBaseUrl === undefined) {
      delete process.env.EXPO_PUBLIC_API_BASE_URL;
    } else {
      process.env.EXPO_PUBLIC_API_BASE_URL = previousApiBaseUrl;
    }
    delete process.env.EXPO_PUBLIC_MAP_TILE_PROXY_URL;
    (global as any).__DEV__ = originalDev;
  });

  it('falls back to direct OpenStreetMap tiles in dev when no proxy is configured and allows tap-to-pin', async () => {
    delete process.env.EXPO_PUBLIC_MAP_TILE_PROXY_URL;
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:8000';
    const onSelectionChange = jest.fn();

    await renderWithGestures(
      <OnlineMapPicker
        authToken="secret-dev-token"
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    const tiles = screen.getAllByTestId('manual-map.tile');
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles[0].props.source.uri).toMatch(
      /^https:\/\/tile\.openstreetmap\.org\/15\/\d+\/\d+\.png$/,
    );
    // Ensure auth token is NOT leaked to third-party OSM
    expect(tiles[0].props.source.headers.Authorization).toBeUndefined();
    expect(tiles[0].props.source.headers['User-Agent']).toBe(
      'CaneGuard-Mobile/1.0',
    );

    const viewport = screen.getByTestId('manual-map.viewport');
    await act(async () => {
      viewport.props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });
    for (const tile of tiles) {
      await act(async () => {
        tile.props.onDisplay();
      });
    }

    const loadedViewport = screen.getByTestId('manual-map.viewport');
    expect(loadedViewport).not.toBeDisabled();
    await fireEvent(loadedViewport, 'press', {
      nativeEvent: { locationX: 195, locationY: 180 },
    });

    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: expect.closeTo(DEFAULT_MANUAL_MAP_CENTER.latitude, 6),
        longitude: expect.closeTo(DEFAULT_MANUAL_MAP_CENTER.longitude, 6),
      }),
    );
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();
  });

  it('renders unconfigured overlay and keeps picker disabled in production when no proxy is configured', async () => {
    (global as any).__DEV__ = false;
    delete process.env.EXPO_PUBLIC_MAP_TILE_PROXY_URL;
    delete process.env.EXPO_PUBLIC_API_BASE_URL;
    const onSelectionChange = jest.fn();

    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    expect(
      screen.getByText(
        'Manual map tiles are temporarily unavailable. Your Draft is unchanged.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryAllByTestId('manual-map.tile')).toHaveLength(0);
    expect(screen.getByTestId('manual-map.viewport')).toBeDisabled();
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('accepts an http localhost proxy in dev and attaches auth token', async () => {
    process.env.EXPO_PUBLIC_API_BASE_URL = 'http://127.0.0.1:8000';
    process.env.EXPO_PUBLIC_MAP_TILE_PROXY_URL =
      'http://127.0.0.1:8000/api/v1/mobile/map-tiles/{z}/{x}/{y}.png';
    const onSelectionChange = jest.fn();

    await renderWithGestures(
      <OnlineMapPicker
        authToken="local-dev-token"
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    const tiles = screen.getAllByTestId('manual-map.tile');
    expect(tiles.length).toBeGreaterThan(0);
    expect(tiles[0].props.source.uri).toMatch(
      /^http:\/\/127\.0\.0\.1:8000\/api\/v1\/mobile\/map-tiles\/15\/\d+\/\d+\.png$/,
    );
    expect(tiles[0].props.source.headers).toEqual({
      Authorization: 'Bearer local-dev-token',
      'User-Agent': 'CaneGuard-Mobile/1.0',
    });

    const viewport = screen.getByTestId('manual-map.viewport');
    await act(async () => {
      viewport.props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });
    for (const tile of tiles) {
      await act(async () => {
        tile.props.onDisplay();
      });
    }

    expect(screen.getByTestId('manual-map.viewport')).not.toBeDisabled();
  });

  it('keeps the map and pin usable online while some tiles are unavailable (CAW-109)', async () => {
    const cache = mockTileCache();
    cache.resolve.mockImplementation(async (request: any) =>
      request.x % 2 === 0 ? { kind: 'cached', uri: `file:///tiles/${request.x}` } : null,
    );
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} onSelectionChange={onSelectionChange} />,
    );
    await act(async () => undefined);
    const partialTiles = screen.getAllByTestId('manual-map.tile');
    expect(partialTiles.length).toBeGreaterThan(0);
    await act(async () => partialTiles.forEach((tile) => tile.props.onDisplay()));
    expect(screen.getByTestId('manual-map.viewport')).not.toBeDisabled();
    expect(screen.getByLabelText('Pan north')).not.toBeDisabled();
    const position = partialTiles.find((tile) => {
      const p = tile.props.style[1];
      return p.left < 646 && p.left + 256 > 256 && p.top < 616 && p.top + 256 > 256;
    })!.props.style[1];
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), {
      nativeEvent: { locationX: Math.max(0, position.left - 256) + 1, locationY: Math.max(0, position.top - 256) + 1 },
    });
    expect(onSelectionChange).toHaveBeenCalledWith(expect.objectContaining({ latitude: expect.any(Number), longitude: expect.any(Number) }));
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();
  });

  // CAW-109: one displayed tile must not make a blank area safe for a new pin.
  it.each([false, true])('rejects a blank-area pin while preserving a valid pin (fullscreen: %s)', async (fullscreen) => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(<OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} fullscreen={fullscreen} onSelectionChange={onSelectionChange} />);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({ nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } } });
    });
    await act(async () => undefined);
    const centerTile = screen.getAllByTestId('manual-map.tile').find((image) => {
      const p = image.props.style[1];
      return p.left <= 451 && p.left + 256 > 451 && p.top <= 436 && p.top + 256 > 436;
    })!;
    await act(async () => centerTile.props.onDisplay());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    const position = centerTile.props.style[1];
    const blankX = position.left - 256 > 0 ? 0 : 389;
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: blankX, locationY: 180 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();
  });

  it.each([false, true])('does not place a new online pin without a rendered reference (fullscreen: %s)', async (fullscreen) => {
    const cache = mockTileCache();
    cache.resolve.mockResolvedValue(null);
    cache.resolveFallback.mockResolvedValue(null);
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} fullscreen={fullscreen} onSelectionChange={onSelectionChange} />,
    );
    await act(async () => undefined);
    expect(screen.getByText(/Map unavailable here/)).toBeOnTheScreen();
    if (!fullscreen) expect(screen.getByLabelText('Pan north')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).not.toHaveBeenCalled();
  });

  it('does not treat an image load as a displayed online map reference (CAW-109)', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(<OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} onSelectionChange={onSelectionChange} />);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({ nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } } });
    });
    await act(async () => undefined);
    const visible = screen.getAllByTestId('manual-map.tile').find((image) => {
      const position = image.props.style[1];
      return position.left <= 451 && position.left + 256 > 451 && position.top <= 436 && position.top + 256 > 436;
    })!;
    await fireEvent(visible, 'load', {});
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).not.toHaveBeenCalled();
    await act(async () => visible.props.onDisplay());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('requires the current displayed image after a tile replacement (fullscreen: %s)', async (fullscreen) => {
    const cache = mockTileCache();
    let version = 1;
    cache.resolve.mockImplementation(async (request: { x: number; y: number }) => ({ kind: 'cached', uri: `file:///tiles/${version}/${request.x}/${request.y}` }));
    const onSelectionChange = jest.fn();
    await renderWithGestures(<OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} fullscreen={fullscreen} onSelectionChange={onSelectionChange} />);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({ nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } } });
    });
    await act(async () => undefined);
    const oldTile = screen.getAllByTestId('manual-map.tile').find((image) => {
      const position = image.props.style[1];
      return position.left <= 451 && position.left + 256 > 451 && position.top <= 436 && position.top + 256 > 436;
    })!;
    const oldLoad = oldTile.props.onDisplay;
    const oldUri = oldTile.props.source.uri as string;
    await act(async () => oldLoad());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    version = 2;
    await act(async () => oldTile.props.onError());
    const nextUri = oldUri.replace('/1/', '/2/');
    await waitFor(() => expect(screen.getAllByTestId('manual-map.tile').some((image) => image.props.source.uri === nextUri)).toBe(true));
    await act(async () => oldLoad());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 180, locationY: 160 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();
    const replacement = screen.getAllByTestId('manual-map.tile').find((image) => image.props.source.uri === nextUri)!;
    await act(async () => replacement.props.onDisplay());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 180, locationY: 160 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(2);
  });

  it('does not credit a late load from an unmounted tile after returning to it (CAW-109)', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(<OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} onSelectionChange={onSelectionChange} />);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({ nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } } });
    });
    await act(async () => undefined);
    const oldTile = screen.getAllByTestId('manual-map.tile').find((image) => {
      const position = image.props.style[1];
      return position.left <= 451 && position.left + 256 > 451 && position.top <= 436 && position.top + 256 > 436;
    })!;
    const oldLoad = oldTile.props.onDisplay;
    const oldUri = oldTile.props.source.uri as string;
    await act(async () => oldLoad());
    for (let i = 0; i < 6; i += 1) await fireEvent.press(screen.getByLabelText('Pan east'));
    expect(screen.getAllByTestId('manual-map.tile').some((image) => image.props.source.uri === oldUri)).toBe(false);
    for (let i = 0; i < 6; i += 1) await fireEvent.press(screen.getByLabelText('Pan west'));
    await waitFor(() => expect(screen.getAllByTestId('manual-map.tile').some((image) => image.props.source.uri === oldUri)).toBe(true));
    await act(async () => oldLoad());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).not.toHaveBeenCalled();
    const current = screen.getAllByTestId('manual-map.tile').find((image) => image.props.source.uri === oldUri)!;
    await act(async () => current.props.onDisplay());
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
  });

  it('does not treat loaded overscan tiles outside the viewport as a map reference (CAW-109)', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} onSelectionChange={onSelectionChange} />,
    );
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({ nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } } });
    });
    await act(async () => undefined);
    const overscan = screen.getAllByTestId('manual-map.tile').filter((tile) => {
      const position = tile.props.style[1];
      return position.left + 256 <= 256 || position.left >= 256 + 390 || position.top + 256 <= 256 || position.top >= 256 + 360;
    });
    expect(overscan.length).toBeGreaterThan(0);
    await act(async () => overscan.forEach((tile) => tile.props.onDisplay()));
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(screen.getByText(/Map unavailable here/)).toBeOnTheScreen();
  });

  it('uses a visible fallback only after its image renders (CAW-109)', async () => {
    const cache = mockTileCache();
    cache.resolve.mockResolvedValue(null);
    cache.resolveFallback.mockResolvedValue({ kind: 'overzoom', column: 0, row: 0, scale: 2, uri: 'file:///tiles/saved.png' });
    try {
      const onSelectionChange = jest.fn();
      await renderWithGestures(
        <OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} onSelectionChange={onSelectionChange} />,
      );
      await act(async () => {
        screen.getByTestId('manual-map.viewport').props.onLayout({ nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } } });
      });
      await act(async () => undefined);
      await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
      expect(onSelectionChange).not.toHaveBeenCalled();
      const visible = screen.getAllByTestId('manual-map.tile-fallback').find((image) => {
        const position = image.props.style[1];
        return position.left <= 451 && position.left + 256 > 451 && position.top <= 436 && position.top + 256 > 436;
      });
      expect(visible).toBeDefined();
      const fallbackImage = within(visible!).getByTestId('manual-map.tile-fallback.image');
      await fireEvent(fallbackImage, 'load', {});
      await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
      expect(onSelectionChange).not.toHaveBeenCalled();
      await act(async () => fallbackImage.props.onDisplay());
      await fireEvent.press(screen.getByTestId('manual-map.viewport'), { nativeEvent: { locationX: 195, locationY: 180 } });
      expect(onSelectionChange).toHaveBeenCalledTimes(1);
    } finally {
      cache.resolveFallback.mockResolvedValue(null);
    }
  });

  it('retries visible unavailable tiles after their cooldown without reopening the map (CAW-109)', async () => {
    jest.useFakeTimers();
    try {
      const cache = mockTileCache();
      let available = false;
      cache.resolve.mockImplementation(async (request: any) => available
        ? { kind: 'cached', uri: `file:///tiles/${request.x}` }
        : null);
      await renderWithGestures(
        <OnlineMapPicker initialCenter={DEFAULT_MANUAL_MAP_CENTER} isOnline={true} onSelectionChange={jest.fn()} />,
      );
      await act(async () => undefined);
      expect(screen.queryAllByTestId('manual-map.tile')).toHaveLength(0);
      available = true;
      await act(async () => { await jest.advanceTimersByTimeAsync(60_000); });
      expect(screen.getAllByTestId('manual-map.tile').length).toBeGreaterThan(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('stays interactive offline with nothing saved: non-blocking badge, pan, zoom and pin work', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    expect(screen.queryByText(/Connect to the internet/)).toBeNull();
    expect(screen.getByTestId('manual-map.offline-badge')).toBeOnTheScreen();
    expect(screen.getByTestId('manual-map.offline-badge').props.pointerEvents).toBe('none');
    expect(screen.queryAllByTestId('manual-map.tile')).toHaveLength(0);
    expect(screen.getByTestId('manual-map.viewport')).not.toBeDisabled();
    expect(screen.getByLabelText('Zoom in')).not.toBeDisabled();
    expect(screen.getByLabelText('Pan north')).not.toBeDisabled();

    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: 195, locationY: 180 },
    });
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange.mock.calls[0][0]).toEqual({
      latitude: expect.any(Number),
      longitude: expect.any(Number),
    });
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();
  });

  it('draws a saved tile from another zoom where the exact tile is not saved offline', async () => {
    const cache = mockTileCache() as unknown as { resolveFallback: jest.Mock };
    cache.resolveFallback.mockImplementation(async () => ({
      column: 1,
      kind: 'overzoom',
      row: 0,
      scale: 2,
      uri: 'file:///tiles/parent.tile',
    }));
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={jest.fn()}
      />,
    );
    await act(async () => undefined);
    expect(screen.getAllByTestId('manual-map.tile-fallback').length).toBeGreaterThan(0);
    expect(screen.queryByText(/no saved map here/)).toBeNull();
    cache.resolveFallback.mockImplementation(async () => null);
  });

  it('centers the map on the device location without moving the pin or leaving the screen', async () => {
    const gps = jest.requireMock('@/features/reports/services/captureGpsLocation') as {
      captureGpsLocation: jest.Mock;
    };
    gps.captureGpsLocation.mockResolvedValueOnce({
      accuracy: 4,
      capturedAt: '2026-01-01T00:00:00.000Z',
      latitude: 10.5,
      longitude: 123.25,
      outcome: 'resolved',
    });
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('manual-map.my-location'));
    await act(async () => undefined);

    expect(gps.captureGpsLocation).toHaveBeenCalledTimes(1);
    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: 195, locationY: 180 },
    });
    const picked = onSelectionChange.mock.calls[0][0] as MapCoordinate;
    expect(Math.abs(picked.latitude - 10.5)).toBeLessThan(0.05);
    expect(Math.abs(picked.longitude - 123.25)).toBeLessThan(0.05);
  });

  it('keeps the map where it is and explains when the location cannot be read', async () => {
    const gps = jest.requireMock('@/features/reports/services/captureGpsLocation') as {
      captureGpsLocation: jest.Mock;
    };
    gps.captureGpsLocation.mockResolvedValueOnce({
      canAskAgain: false,
      capturedAt: '2026-01-01T00:00:00.000Z',
      outcome: 'permission_denied',
    });
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={jest.fn()}
      />,
    );
    await act(async () => undefined);
    await fireEvent.press(screen.getByTestId('manual-map.my-location'));
    await act(async () => undefined);
    expect(screen.getByText(/Could not get your location/)).toBeOnTheScreen();
  });

  it('shows saved tiles offline and still allows pinning when some areas were never saved', async () => {
    const cache = mockTileCache();
    let calls = 0;
    cache.resolve.mockImplementation(async () =>
      // Every other tile is saved on the device; the rest were never fetched.
      calls++ % 2 === 0
        ? { kind: 'cached', uri: `file:///tiles/${calls}.tile` }
        : null,
    );
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    const tiles = screen.getAllByTestId('manual-map.tile');
    expect(tiles[0].props.source.uri).toMatch(/^file:\/\/\/tiles\//);
    for (const tile of tiles) {
      await act(async () => tile.props.onDisplay());
    }
    expect(screen.queryByText(/Connect to the internet/)).toBeNull();
    expect(screen.getByText(/map areas saved on this phone/)).toBeOnTheScreen();
    expect(screen.getByTestId('manual-map.viewport')).not.toBeDisabled();
    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: 195, locationY: 180 },
    });
    expect(onSelectionChange).toHaveBeenCalled();
  });

  it('discards a corrupted saved tile and downloads it again', async () => {
    const cache = mockTileCache();
    cache.resolve.mockImplementation(async () => ({
      kind: 'cached',
      uri: 'file:///tiles/bad.tile',
    }));
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={jest.fn()}
      />,
    );
    await act(async () => undefined);
    cache.discard.mockClear();

    await act(async () => {
      screen.getAllByTestId('manual-map.tile')[0].props.onError();
    });
    expect(cache.discard).toHaveBeenCalledTimes(1);
  });

  it('attaches the mobile bearer token to privacy-proxy tile requests', async () => {
    await renderWithGestures(
      <OnlineMapPicker
        authToken="test-session-token"
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={jest.fn()}
      />,
    );
    await act(async () => undefined);

    expect(
      screen.getAllByTestId('manual-map.tile')[0].props.source.headers,
    ).toEqual({
      Authorization: 'Bearer test-session-token',
      'User-Agent': 'CaneGuard-Mobile/1.0',
    });
  });

  it('selects precise coordinates after online tiles load', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    const viewport = screen.getByTestId('manual-map.viewport');
    await act(async () => {
      viewport.props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });
    for (const tile of screen.getAllByTestId('manual-map.tile')) {
      await act(async () => {
        tile.props.onDisplay();
      });
    }
    const loadedViewport = screen.getByTestId('manual-map.viewport');
    expect(loadedViewport).not.toBeDisabled();
    await fireEvent(loadedViewport, 'press', {
      nativeEvent: { locationX: 195, locationY: 180 },
    });

    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: expect.closeTo(DEFAULT_MANUAL_MAP_CENTER.latitude, 6),
        longitude: expect.closeTo(DEFAULT_MANUAL_MAP_CENTER.longitude, 6),
      }),
    );
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();
    expect(screen.getByTestId('manual-map.coordinates')).toHaveTextContent(
      '14.066700, 120.631900',
    );
  });

  it('keeps the picker usable when an online tile fails (CAW-109)', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);

    const tiles = screen.getAllByTestId('manual-map.tile');
    await act(async () => {
      tiles[0].props.onError();
      tiles.slice(1).forEach((tile) => tile.props.onDisplay());
    });
    expect(screen.queryByText(/online map could not load/)).toBeNull();
    expect(screen.getByTestId('manual-map.viewport')).not.toBeDisabled();
    await fireEvent.press(screen.getByTestId('manual-map.viewport'), {
      nativeEvent: { locationX: 195, locationY: 180 },
    });
    expect(onSelectionChange).toHaveBeenCalled();
  });

  it('records the exact tapped viewport point when the tap lands on a tile', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });
    for (const tile of screen.getAllByTestId('manual-map.tile')) {
      await act(async () => tile.props.onDisplay());
    }

    // The root cause of the old tap offset: absolutely-positioned tile images
    // intercepted touches, so locationX/locationY were relative to the tile
    // under the finger instead of the map viewport. Tiles (and the layer that
    // wraps them) must be pointer-transparent so the press event targets the
    // viewport itself.
    const tiles = screen.getAllByTestId('manual-map.tile');
    expect(tiles.length).toBeGreaterThan(0);
    for (const tile of tiles) {
      expect(tile.props.pointerEvents).toBe('none');
    }

    // Tap a viewport point that lies inside a tile (not the viewport center).
    const tapX = 300;
    const tapY = 100;
    // The tile layer is offset by one tile so tiles can overscan the viewport
    // during drags; a viewport point (x, y) lives at (x + LAYER_OFFSET,
    // y + LAYER_OFFSET) inside the layer.
    const coveringTile = tiles.find((tile) => {
      const tileStyle = Array.isArray(tile.props.style)
        ? Object.assign({}, ...tile.props.style)
        : tile.props.style;
      return (
        tileStyle.left <= tapX + LAYER_OFFSET &&
        tapX + LAYER_OFFSET < tileStyle.left + MAP_TILE_SIZE &&
        tileStyle.top <= tapY + LAYER_OFFSET &&
        tapY + LAYER_OFFSET < tileStyle.top + MAP_TILE_SIZE
      );
    });
    expect(coveringTile).toBeTruthy();

    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: tapX, locationY: tapY },
    });

    const expected = coordinateAtViewportPoint(
      DEFAULT_MANUAL_MAP_CENTER,
      DEFAULT_MANUAL_MAP_ZOOM,
      390,
      360,
      tapX,
      tapY,
    );
    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: expect.closeTo(expected.latitude, 8),
        longitude: expect.closeTo(expected.longitude, 8),
      }),
    );
    // The pin must render at the tapped viewport spot (inside the offset
    // layer), with its tip anchored to the tap point.
    const expectedPin = coordinateToViewportPoint(
      DEFAULT_MANUAL_MAP_CENTER,
      expected,
      DEFAULT_MANUAL_MAP_ZOOM,
      390,
      360,
    );
    expect(screen.getByTestId('manual-map.pin')).toHaveStyle({
      left: expectedPin.x - 16 + LAYER_OFFSET,
      top: expectedPin.y - 32 + LAYER_OFFSET,
    });
  });

  it('hides navigation controls in fullscreen and restores them on exit', async () => {
    const onToggleFullscreen = jest.fn();
    const view = await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={jest.fn()}
        onToggleFullscreen={onToggleFullscreen}
      />,
    );
    await act(async () => undefined);

    const toggle = screen.getByTestId('manual-map.fullscreen-toggle');
    expect(screen.getByLabelText('Expand map to fullscreen')).toBeOnTheScreen();
    expect(screen.getByTestId('manual-map.controls')).toBeOnTheScreen();
    await fireEvent.press(toggle);
    expect(onToggleFullscreen).toHaveBeenCalledTimes(1);

    await view.rerender(
      <OnlineMapPicker
        fullscreen
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={jest.fn()}
        onToggleFullscreen={onToggleFullscreen}
      />,
    );
    expect(screen.getByLabelText('Exit fullscreen map')).toBeOnTheScreen();
    // Fullscreen: the map covers the whole wrapper...
    expect(screen.getByTestId('manual-map.viewport')).toHaveStyle({
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
    // ...the navigation controls are hidden so the map fills the screen,
    // leaving only the fullscreen toggle over it.
    expect(screen.queryByTestId('manual-map.controls')).not.toBeOnTheScreen();
    // ...and the below-map prose is hidden, but the coordinates stay visible.
    expect(
      screen.queryByText(/Tiles load only for the visible online map/),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId('manual-map.coordinates')).toBeOnTheScreen();

    await view.rerender(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={false}
        onSelectionChange={jest.fn()}
        onToggleFullscreen={onToggleFullscreen}
      />,
    );
    expect(screen.getByTestId('manual-map.controls')).toBeOnTheScreen();
  });

  it('keeps selection and center across the fullscreen toggle', async () => {
    const onSelectionChange = jest.fn();
    const view = await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });
    for (const tile of screen.getAllByTestId('manual-map.tile')) {
      await act(async () => tile.props.onDisplay());
    }
    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: 300, locationY: 100 },
    });
    const selected = onSelectionChange.mock.calls[0][0] as MapCoordinate;

    await view.rerender(
      <OnlineMapPicker
        fullscreen
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    // Selection and pin survive the toggle.
    expect(screen.getByTestId('manual-map.coordinates')).toHaveTextContent(
      `${selected.latitude.toFixed(6)}, ${selected.longitude.toFixed(6)}`,
    );
    expect(screen.getByTestId('manual-map.pin')).toBeOnTheScreen();

    await view.rerender(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    expect(screen.getByTestId('manual-map.coordinates')).toHaveTextContent(
      `${selected.latitude.toFixed(6)}, ${selected.longitude.toFixed(6)}`,
    );
  });

  it('places the pin exactly under the finger in fullscreen', async () => {
    const onSelectionChange = jest.fn();
    await renderWithGestures(
      <OnlineMapPicker
        fullscreen
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);
    // Fullscreen layout: the map covers the full device screen.
    const fullscreenWidth = 390;
    const fullscreenHeight = 844;
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({
        nativeEvent: {
          layout: {
            height: fullscreenHeight,
            width: fullscreenWidth,
            x: 0,
            y: 0,
          },
        },
      });
    });
    for (const tile of screen.getAllByTestId('manual-map.tile')) {
      await act(async () => tile.props.onDisplay());
    }

    const tapX = 300;
    const tapY = 100;
    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: tapX, locationY: tapY },
    });

    const expected = coordinateAtViewportPoint(
      DEFAULT_MANUAL_MAP_CENTER,
      DEFAULT_MANUAL_MAP_ZOOM,
      fullscreenWidth,
      fullscreenHeight,
      tapX,
      tapY,
    );
    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: expect.closeTo(expected.latitude, 8),
        longitude: expect.closeTo(expected.longitude, 8),
      }),
    );
    const expectedPin = coordinateToViewportPoint(
      DEFAULT_MANUAL_MAP_CENTER,
      expected,
      DEFAULT_MANUAL_MAP_ZOOM,
      fullscreenWidth,
      fullscreenHeight,
    );
    expect(screen.getByTestId('manual-map.pin')).toHaveStyle({
      left: expectedPin.x - 16 + LAYER_OFFSET,
      top: expectedPin.y - 32 + LAYER_OFFSET,
    });
  });

  it('recomputes tiles for the new viewport size when fullscreen resizes the map', async () => {
    const onSelectionChange = jest.fn();
    const view = await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => undefined);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });
    const inlineTiles = screen.getAllByTestId('manual-map.tile');
    expect(inlineTiles.length).toBeGreaterThan(6);
    // Tiles overscan the viewport so drags do not expose blank edges: some
    // tiles must extend beyond the left/top edges of the viewport.
    const hasOverscan = inlineTiles.some((tile) => {
      const tileStyle = Array.isArray(tile.props.style)
        ? Object.assign({}, ...tile.props.style)
        : tile.props.style;
      return tileStyle.left < 0 || tileStyle.top < 0;
    });
    expect(hasOverscan).toBe(true);

    await view.rerender(
      <OnlineMapPicker
        fullscreen
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={onSelectionChange}
      />,
    );
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({
        nativeEvent: { layout: { height: 844, width: 390, x: 0, y: 0 } },
      });
    });
    const fullscreenTiles = screen.getAllByTestId('manual-map.tile');
    expect(fullscreenTiles.length).toBeGreaterThan(inlineTiles.length);
    const fullscreenTileBounds = fullscreenTiles.map((tile) => {
      const tileStyle = Array.isArray(tile.props.style)
        ? Object.assign({}, ...tile.props.style)
        : tile.props.style;
      return {
        left: tileStyle.left - LAYER_OFFSET,
        right: tileStyle.left - LAYER_OFFSET + MAP_TILE_SIZE,
      };
    });
    expect(Math.min(...fullscreenTileBounds.map(({ left }) => left))).toBeLessThanOrEqual(0);
    expect(Math.max(...fullscreenTileBounds.map(({ right }) => right))).toBeGreaterThanOrEqual(390);

    const fullscreenAttribution = screen.getByText(/OpenStreetMap/).parent;
    expect(fullscreenAttribution).not.toBeNull();
    expect(
      StyleSheet.flatten(fullscreenAttribution?.props.style),
    ).not.toHaveProperty('bottom');
    expect(
      StyleSheet.flatten(fullscreenAttribution?.props.style),
    ).toHaveProperty('top', expect.any(Number));

    for (const tile of fullscreenTiles) {
      await act(async () => tile.props.onDisplay());
    }

    // A tap after the resize must resolve against the fullscreen viewport.
    const tapX = 60;
    const tapY = 700;
    await fireEvent(screen.getByTestId('manual-map.viewport'), 'press', {
      nativeEvent: { locationX: tapX, locationY: tapY },
    });
    const expected = coordinateAtViewportPoint(
      DEFAULT_MANUAL_MAP_CENTER,
      DEFAULT_MANUAL_MAP_ZOOM,
      390,
      844,
      tapX,
      tapY,
    );
    expect(onSelectionChange).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: expect.closeTo(expected.latitude, 8),
        longitude: expect.closeTo(expected.longitude, 8),
      }),
    );
  });

  it('retains loaded overlap after panning into a new tile set', async () => {
    await renderWithGestures(
      <OnlineMapPicker
        initialCenter={DEFAULT_MANUAL_MAP_CENTER}
        isOnline={true}
        onSelectionChange={jest.fn()}
      />,
    );
    await act(async () => undefined);
    await act(async () => {
      screen.getByTestId('manual-map.viewport').props.onLayout({
        nativeEvent: { layout: { height: 360, width: 390, x: 0, y: 0 } },
      });
    });

    for (const tile of screen.getAllByTestId('manual-map.tile')) {
      await act(async () => tile.props.onDisplay());
    }
    const initialTileUrls = new Set(
      screen
        .getAllByTestId('manual-map.tile')
        .map((tile) => tile.props.source.uri),
    );

    const cache = mockTileCache();
    cache.resolve.mockClear().mockImplementation(() => new Promise(() => undefined));
    await act(async () => {
      await fireEvent.press(screen.getByLabelText('Pan east'));
    });
    expect(cache.resolve.mock.calls.some(([request]) => !initialTileUrls.has(request.url))).toBe(true);
    const overlappingTiles = screen.getAllByTestId('manual-map.tile')
      .filter((tile) => initialTileUrls.has(tile.props.source.uri));
    expect(overlappingTiles.length).toBeGreaterThan(0);
  });
});

describe('viewportPointFromPressEvent', () => {
  it('derives the viewport point from pageX/pageY and the measured window origin', () => {
    const event = {
      nativeEvent: {
        locationX: 999,
        locationY: 999,
        pageX: 310,
        pageY: 460,
      },
    } as Parameters<typeof viewportPointFromPressEvent>[0];
    expect(
      viewportPointFromPressEvent(event, { x: 12, y: 380 }),
    ).toEqual({ x: 298, y: 80 });
  });

  it('falls back to locationX/locationY when the origin is unknown', () => {
    const event = {
      nativeEvent: {
        locationX: 298,
        locationY: 80,
        pageX: 310,
        pageY: 460,
      },
    } as Parameters<typeof viewportPointFromPressEvent>[0];
    expect(viewportPointFromPressEvent(event, null)).toEqual({
      x: 298,
      y: 80,
    });
  });
});

describe('useManualMapGestures', () => {
  const CENTER: MapCoordinate = { latitude: 14.0667, longitude: 120.6319 };
  const VIEWPORT = { height: 360, width: 390 };
  const ZOOM = DEFAULT_MANUAL_MAP_ZOOM;

  function renderGestures(onCommit = jest.fn()) {
    return renderHook(() =>
      useManualMapGestures({
        center: CENTER,
        enabled: true,
        onCommit,
        viewport: VIEWPORT,
        zoom: ZOOM,
      }),
    );
  }

  function panStart(handlers: {
    onStart?: (event: GestureStateChangeEvent<PanGestureHandlerEventPayload>) => void;
    onUpdate?: (event: GestureUpdateEvent<PanGestureHandlerEventPayload>) => void;
    onEnd?: (
      event: GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      success: boolean,
    ) => void;
    onFinalize?: (
      event: GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      success: boolean,
    ) => void;
  }) {
    handlers.onStart?.({} as GestureStateChangeEvent<PanGestureHandlerEventPayload>);
    return handlers;
  }

  it('commits a pan once on gesture end, moving the center opposite the finger', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pan = result.current.panGesture.handlers;

    panStart(pan);
    pan.onUpdate?.({
      translationX: 120,
      translationY: 60,
    } as GestureUpdateEvent<PanGestureHandlerEventPayload>);
    expect(onCommit).not.toHaveBeenCalled();
    pan.onEnd?.(
      {} as GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      false,
    );

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(
      moveMapCenter(CENTER, ZOOM, -120, -60),
      ZOOM,
    );
  });

  it('does not commit on a tap (gesture never starts)', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pan = result.current.panGesture.handlers;

    // A tap fails the pan gesture without it ever starting: only onFinalize
    // fires, with neutral transform values, so nothing commits.
    pan.onFinalize?.(
      {} as GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      false,
    );
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('settles a small pinch back on the same zoom level without a jump', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pinch = result.current.pinchGesture.handlers;

    pinch.onStart?.({} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>);
    pinch.onUpdate?.({
      scale: 1.2,
      focalX: 195,
      focalY: 180,
    } as GestureUpdateEvent<PinchGestureHandlerEventPayload>);
    pinch.onEnd?.({} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>, false);
    pinch.onFinalize?.({} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>, false);

    // 1.2x rounds to the current level at the same center: nothing to commit.
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('reports when a drag starts and ends so the tap that ends it can be ignored', async () => {
    const onGestureActiveChange = jest.fn();
    const { result } = await renderHook(() =>
      useManualMapGestures({
        center: CENTER,
        enabled: true,
        onCommit: jest.fn(),
        onGestureActiveChange,
        viewport: VIEWPORT,
        zoom: ZOOM,
      }),
    );
    const pan = result.current.panGesture.handlers;

    panStart(pan);
    expect(onGestureActiveChange).toHaveBeenLastCalledWith(true);
    pan.onUpdate?.({ translationX: 30, translationY: 0 } as GestureUpdateEvent<PanGestureHandlerEventPayload>);
    pan.onEnd?.({} as GestureStateChangeEvent<PanGestureHandlerEventPayload>, true);
    expect(onGestureActiveChange).toHaveBeenLastCalledWith(false);

    // A plain tap never starts the pan, so it reports nothing.
    onGestureActiveChange.mockClear();
    pan.onFinalize?.({} as GestureStateChangeEvent<PanGestureHandlerEventPayload>, false);
    expect(onGestureActiveChange).not.toHaveBeenCalled();
  });

  it('commits once when both onEnd and onFinalize fire', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pan = result.current.panGesture.handlers;

    panStart(pan);
    pan.onUpdate?.({ translationX: 40, translationY: 0 } as GestureUpdateEvent<PanGestureHandlerEventPayload>);
    pan.onEnd?.({} as GestureStateChangeEvent<PanGestureHandlerEventPayload>, true);
    pan.onFinalize?.({} as GestureStateChangeEvent<PanGestureHandlerEventPayload>, true);

    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('commits a pinch with clamped, integer zoom and focal-stable center', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pan = result.current.panGesture.handlers;
    const pinch = result.current.pinchGesture.handlers;

    panStart(pan);
    pinch.onStart?.({} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>);
    pinch.onUpdate?.({
      scale: 2,
      focalX: 195,
      focalY: 180,
    } as GestureUpdateEvent<PinchGestureHandlerEventPayload>);
    // Pinch ending first (finger lifted) must not commit while the pan is
    // still active.
    pinch.onEnd?.(
      {} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>,
      false,
    );
    expect(onCommit).not.toHaveBeenCalled();
    pan.onEnd?.(
      {} as GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      false,
    );

    // Doubling the finger spread is one zoom level in, not a jump to the maximum.
    const nextZoom = ZOOM + 1;
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(
      moveMapCenter(
        zoomMapAtPoint(
          CENTER,
          ZOOM,
          nextZoom,
          195,
          180,
          VIEWPORT.width,
          VIEWPORT.height,
        ),
        nextZoom,
        0,
        0,
      ),
      nextZoom,
    );
  });

  it('clamps pinch zoom to the 11..18 range', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pan = result.current.panGesture.handlers;
    const pinch = result.current.pinchGesture.handlers;

    panStart(pan);
    pinch.onStart?.({} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>);
    pinch.onUpdate?.({
      scale: 100,
      focalX: 195,
      focalY: 180,
    } as GestureUpdateEvent<PinchGestureHandlerEventPayload>);
    pan.onEnd?.(
      {} as GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      false,
    );
    expect(onCommit).not.toHaveBeenCalled();
    pinch.onEnd?.(
      {} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>,
      false,
    );
    expect(onCommit.mock.calls[0][1]).toBe(MAX_MANUAL_MAP_ZOOM);

    const again = await renderGestures(onCommit);
    panStart(again.result.current.panGesture.handlers);
    again.result.current.pinchGesture.handlers.onStart?.(
      {} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>,
    );
    again.result.current.pinchGesture.handlers.onUpdate?.({
      scale: 0.001,
      focalX: 195,
      focalY: 180,
    } as GestureUpdateEvent<PinchGestureHandlerEventPayload>);
    again.result.current.pinchGesture.handlers.onEnd?.(
      {} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>,
      false,
    );
    again.result.current.panGesture.handlers.onEnd?.(
      {} as GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      false,
    );
    expect(onCommit.mock.calls[1][1]).toBe(MIN_MANUAL_MAP_ZOOM);
  });

  it('combines pan translation and pinch in one commit at the end', async () => {
    const onCommit = jest.fn();
    const { result } = await renderGestures(onCommit);
    const pan = result.current.panGesture.handlers;
    const pinch = result.current.pinchGesture.handlers;

    panStart(pan);
    pinch.onStart?.({} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>);
    pan.onUpdate?.({
      translationX: 50,
      translationY: 30,
    } as GestureUpdateEvent<PanGestureHandlerEventPayload>);
    pinch.onUpdate?.({
      scale: 1.5,
      focalX: 100,
      focalY: 80,
    } as GestureUpdateEvent<PinchGestureHandlerEventPayload>);
    // Pan cancelled (e.g. by the system) while the pinch is still running:
    // no commit yet, and the pinch keeps its accumulated values.
    pan.onFinalize?.(
      {} as GestureStateChangeEvent<PanGestureHandlerEventPayload>,
      false,
    );
    expect(onCommit).not.toHaveBeenCalled();
    pinch.onEnd?.(
      {} as GestureStateChangeEvent<PinchGestureHandlerEventPayload>,
      false,
    );

    const nextZoom = ZOOM + 1; // 15 + log2(1.5) = 15.58 -> 16
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(
      moveMapCenter(
        zoomMapAtPoint(
          CENTER,
          ZOOM,
          nextZoom,
          100,
          80,
          VIEWPORT.width,
          VIEWPORT.height,
        ),
        nextZoom,
        -50,
        -30,
      ),
      nextZoom,
    );
  });

  it('starts with a neutral layer transform', async () => {
    const { result } = await renderGestures();
    expect(result.current.layerStyle).toEqual({
      transform: [
        { translateX: 0 },
        { translateY: 0 },
        { translateX: 0 },
        { translateY: 0 },
        { scale: 1 },
        { translateX: 0 },
        { translateY: 0 },
      ],
    });
  });

  it('disables the gestures when enabled is false', async () => {
    const { result } = await renderHook(() =>
      useManualMapGestures({
        center: CENTER,
        enabled: false,
        onCommit: jest.fn(),
        viewport: VIEWPORT,
        zoom: ZOOM,
      }),
    );
    expect(result.current.panGesture.config.enabled).toBe(false);
    expect(result.current.pinchGesture.config.enabled).toBe(false);
  });
});
