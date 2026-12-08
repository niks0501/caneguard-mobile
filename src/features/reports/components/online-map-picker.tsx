import { useWarmLocation } from '@/features/reports/hooks/useWarmLocation';
import { LocationAccuracy } from '@/features/reports/components/LocationAccuracy';
import { warmForegroundLocationClient } from '@/features/reports/services/warmLocation';
import { Feather } from '@expo/vector-icons';
import { Image as ExpoImage } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type HostInstance,
  type LayoutChangeEvent,
  type NativeSyntheticEvent,
  type NativeTouchEvent,
} from 'react-native';
import { GestureDetector, type GestureType } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MANUAL_MAP_COPY } from '@/constants/copy';
import { Radius, Spacing, Typography } from '@/constants/theme';
import {
  DEFAULT_MANUAL_MAP_ZOOM,
  MAP_TILE_SIZE,
  MAX_MANUAL_MAP_ZOOM,
  MIN_MANUAL_MAP_ZOOM,
  coordinateAtViewportPoint,
  getConfiguredMapTileUrlTemplate,
  coordinateToViewportPoint,
  getMapTiles,
  moveMapCenter,
  type MapCoordinate,
} from '@/features/reports/domain/manualMap';
import { useManualMapGestures } from '@/features/reports/components/use-manual-map-gestures';
import { captureGpsLocation } from '@/features/reports/services/captureGpsLocation';
import { OfflineMapGridLayer } from '@/features/reports/components/OfflineMapGridLayer';
import { TileFallbackImage } from '@/features/reports/tiles/TileFallbackImage';
import { useTileSources } from '@/features/reports/tiles/useTileSources';
import { useTheme } from '@/hooks/use-theme';
import { withCleanup, withFailureHandler } from '@/lib/withCleanup';

const MAP_HEIGHT = 360;
const PAN_DISTANCE = 120;
// Request one extra tile around the viewport so a drag or pinch does not
// expose blank map edges before the gesture commits the new center/zoom.
const TILE_OVERSCAN = MAP_TILE_SIZE;
// Screen space reserved for the floating Confirm/Keep-Draft actions rendered
// below the map by manual-map.tsx while the map is fullscreen.
const FULLSCREEN_ACTIONS_OFFSET = 136;
// Fullscreen control rail: 6 buttons of 48 + 5 gaps of 8, vertically centered.
const FULLSCREEN_CONTROLS_OFFSET = 3 * 48 + 2.5 * 8;

function clampZoom(zoom: number): number {
  return Math.min(MAX_MANUAL_MAP_ZOOM, Math.max(MIN_MANUAL_MAP_ZOOM, zoom));
}

/**
 * Resolves a press event to a point relative to the map viewport.
 *
 * `locationX/locationY` are not reliably viewport-relative on all platforms
 * (they can be reported relative to a parent or the window), so when the
 * viewport's window origin has been measured we derive the point from the
 * window-relative `pageX/pageY` instead. Falls back to `locationX/locationY`
 * where measurement is unavailable (e.g. web, tests).
 */
export function viewportPointFromPressEvent(
  event: NativeSyntheticEvent<NativeTouchEvent>,
  viewportWindowOrigin: { x: number; y: number } | null,
): { x: number; y: number } {
  const { locationX, locationY, pageX, pageY } = event.nativeEvent;
  if (viewportWindowOrigin) {
    return {
      x: pageX - viewportWindowOrigin.x,
      y: pageY - viewportWindowOrigin.y,
    };
  }
  return { x: locationX, y: locationY };
}

export function OnlineMapPicker({
  authToken,
  blocksScrollGesture,
  fullscreen = false,
  initialCenter,
  hasSavedLocation = false,
  isOnline,
  onSelectionChange,
  onToggleFullscreen,
}: {
  authToken?: string | null;
  blocksScrollGesture?: GestureType;
  fullscreen?: boolean;
  initialCenter: MapCoordinate;
  hasSavedLocation?: boolean;
  isOnline: boolean | null;
  onSelectionChange: (coordinate: MapCoordinate | null) => void;
  onToggleFullscreen?: () => void;
}) {
  const warmReading = useWarmLocation();
  const autoCentered = useRef(hasSavedLocation);
  const theme = useTheme();
  const window = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [center, setCenter] = useState(initialCenter);
  useEffect(() => {
    if (!autoCentered.current && warmReading) {
      autoCentered.current = true;
      setCenter({ latitude: warmReading.latitude, longitude: warmReading.longitude });
    }
  }, [warmReading]);
  const [selection, setSelection] = useState<MapCoordinate | null>(null);
  const [zoom, setZoom] = useState(DEFAULT_MANUAL_MAP_ZOOM);
  const [viewport, setViewport] = useState({
    height: MAP_HEIGHT,
    width: Math.max(240, Math.min(window.width - Spacing.xl * 2, 390)),
  });
  const [tileLoadState, setTileLoadState] = useState<{
    failed: string[];
    loaded: string[];
  }>({ failed: [], loaded: [] });
  const viewportRef = useRef<HostInstance>(null);
  const mapTileUrlTemplate = getConfiguredMapTileUrlTemplate();
  const tiles = useMemo(
    () =>
      getMapTiles(
        center,
        zoom,
        viewport.width + TILE_OVERSCAN * 2,
        viewport.height + TILE_OVERSCAN * 2,
        mapTileUrlTemplate,
      ),
    [center, mapTileUrlTemplate, viewport.height, viewport.width, zoom],
  );
  const mapTileSourceConfigured = Boolean(mapTileUrlTemplate);
  const { diagnostic, fallbacks, missing, reportTileError, sources } = useTileSources(
    tiles,
    mapTileUrlTemplate,
    { authToken, isOnline },
  );
  const visibleTileKeys = new Set(tiles.map(({ key }) => key));
  const activeLoadState = {
    failed: tileLoadState.failed.filter((key) => visibleTileKeys.has(key)),
    loaded: tileLoadState.loaded.filter((key) => visibleTileKeys.has(key)),
  };
  const online = isOnline === true;
  // Online, every tile must load. Offline, saved tiles are enough: tiles that
  // were never saved stay a neutral background and must not block the picker.
  const mapLoaded =
    tiles.length > 0 &&
    (online
      ? activeLoadState.loaded.length === tiles.length
      : activeLoadState.loaded.length > 0 &&
        activeLoadState.loaded.length + missing.size >= tiles.length);
  const mapFailed =
    mapTileSourceConfigured &&
    online &&
    tiles.length > 0 &&
    (activeLoadState.failed.length > 0 || missing.size > 0);
  // Offline never blocks the map: saved areas show (other zooms stand in where
  // a tile itself was not saved), the rest stays neutral, and the pin works.
  const offlineNothingSaved =
    !online &&
    tiles.length > 0 &&
    missing.size >= tiles.length &&
    fallbacks.size === 0;
  const offlinePartial =
    !online && missing.size > 0 && !offlineNothingSaved;
  const interactive = mapTileSourceConfigured && (mapLoaded || !online);
  const [locating, setLocating] = useState(false);
  const [locateFailed, setLocateFailed] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const pinPoint = selection
    ? coordinateToViewportPoint(
        center,
        selection,
        zoom,
        viewport.width,
        viewport.height,
      )
    : null;

  function updateSelection(coordinate: MapCoordinate | null) {
    setSelection(coordinate);
    onSelectionChange(coordinate);
  }

  function selectAtEventLocation(
    event: NativeSyntheticEvent<NativeTouchEvent>,
  ) {
    const point = viewportPointFromPressEvent(event, null);
    updateSelection(
      coordinateAtViewportPoint(
        center,
        zoom,
        viewport.width,
        viewport.height,
        point.x,
        point.y,
      ),
    );
  }

  function onMapPress(event: NativeSyntheticEvent<NativeTouchEvent>) {
    if (!interactive) return;
    autoCentered.current = true;
    const viewportNode = viewportRef.current;
    // The jest test renderer's measureInWindow is a no-op that never calls
    // back, so skip it in tests (same env check react-native-gesture-handler
    // uses) and use the deterministic locationX/locationY fallback.
    const canMeasure =
      process.env.NODE_ENV !== 'test' &&
      viewportNode &&
      typeof viewportNode.measureInWindow === 'function';
    if (canMeasure) {
      // Measure at press time: pageX/pageY are window-relative and the
      // viewport's window origin moves when the surrounding ScrollView
      // scrolls or when fullscreen resizes the map, so a cached origin could
      // go stale. The measured size also keeps the tap math in sync with the
      // actual map size right after a fullscreen toggle.
      viewportNode.measureInWindow((x, y, width, height) => {
        if (width <= 0 || height <= 0) {
          selectAtEventLocation(event);
          return;
        }
        setViewport((current) =>
          current.width === width && current.height === height
            ? current
            : { height, width },
        );
        const point = viewportPointFromPressEvent(event, { x, y });
        updateSelection(
          coordinateAtViewportPoint(
            center,
            zoom,
            width,
            height,
            point.x,
            point.y,
          ),
        );
      });
      return;
    }
    selectAtEventLocation(event);
  }

  function onLayout(event: LayoutChangeEvent) {
    const { height, width } = event.nativeEvent.layout;
    if (width > 0 && height > 0) setViewport({ height, width });
  }

  async function centerOnMyLocation() {
    if (locating) return;
    autoCentered.current = true;
    setLocating(true);
    setLocateFailed(false);
    await withCleanup(() => withFailureHandler(async () => {
      const result = await captureGpsLocation(warmForegroundLocationClient, undefined, { acceptAccuracyMeters: 10 });
      if (!mounted.current) return;
      if (result.outcome === 'resolved' || result.outcome === 'low_accuracy') {
        setCenter({ latitude: result.latitude, longitude: result.longitude });
      } else {
        setLocateFailed(true);
      }
    }, () => {
      if (mounted.current) setLocateFailed(true);
    }), () => {
      if (mounted.current) setLocating(false);
    });
  }

  function pan(deltaX: number, deltaY: number) {
    autoCentered.current = true;
    setCenter((current) => moveMapCenter(current, zoom, deltaX, deltaY));
  }

  const gesturesEnabled = interactive;
  const handleGestureCommit = useCallback(
    (nextCenter: MapCoordinate, nextZoom: number) => {
      autoCentered.current = true;
      setCenter(nextCenter);
      setZoom(nextZoom);
    },
    [],
  );
  const { gesture, layerStyle } = useManualMapGestures({
    blocksScrollGesture,
    center,
    enabled: gesturesEnabled,
    onCommit: handleGestureCommit,
    viewport,
    zoom,
  });

  return (
    <View style={[styles.wrapper, fullscreen && styles.wrapperFullscreen]}>
      <LocationAccuracy inset={false} />
      <GestureDetector gesture={gesture}>
        <Pressable
          ref={viewportRef}
          testID="manual-map.viewport"
          accessibilityRole="imagebutton"
          accessibilityLabel="Privacy-preserving manual map. Tap to place the report location pin."
          disabled={!interactive}
          onLayout={onLayout}
          onPress={onMapPress}
          style={[
            fullscreen ? styles.mapFullscreen : styles.map,
            { backgroundColor: theme.surfaceMuted, borderColor: theme.border },
          ]}>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.mapLayer,
              {
                height: viewport.height + TILE_OVERSCAN * 2,
                width: viewport.width + TILE_OVERSCAN * 2,
              },
              layerStyle,
            ]}>
            {tiles.map((tile) => {
              const source = sources.get(tile.key);
              const fallback = fallbacks.get(tile.key);
              if (!source && fallback) {
                return (
                  <TileFallbackImage
                    key={tile.key}
                    testID="manual-map.tile-fallback"
                    fallback={fallback}
                    style={{ left: tile.left, top: tile.top }}
                  />
                );
              }
              if (!source) return null;
              return (
                  <ExpoImage
                    key={tile.key}
                    testID="manual-map.tile"
                    pointerEvents="none"
                    source={source}
                    // Local files are already our cache; a provider-direct
                    // fallback must not grow expo-image's unbounded disk cache.
                    cachePolicy="memory"
                    contentFit="fill"
                    onLoad={() =>
                      setTileLoadState((current) => {
                        return {
                          ...current,
                          failed: current.failed.filter(
                            (key) => key !== tile.key,
                          ),
                          loaded: current.loaded.includes(tile.key)
                            ? current.loaded
                            : [...current.loaded, tile.key],
                        };
                      })
                    }
                    onError={() => {
                      setTileLoadState((current) => {
                        return current.failed.includes(tile.key)
                          ? current
                          : {
                              ...current,
                              failed: [...current.failed, tile.key],
                            };
                      });
                      // A corrupted cached file is discarded and downloaded again.
                      reportTileError(tile.key);
                    }}
                    style={[styles.tile, { left: tile.left, top: tile.top }]}
                  />
              );
            })}

            {!online || missing.size > 0 ? (
              <OfflineMapGridLayer
                center={center}
                zoom={zoom}
                width={viewport.width + TILE_OVERSCAN * 2}
                height={viewport.height + TILE_OVERSCAN * 2}
                color={theme.textSecondary}
              />
            ) : null}

            {pinPoint ? (
              <View
                testID="manual-map.pin"
                pointerEvents="none"
                style={[
                  styles.pin,
                  {
                    left: pinPoint.x - 16 + TILE_OVERSCAN,
                    top: pinPoint.y - 32 + TILE_OVERSCAN,
                  },
                ]}>
                <Feather name="map-pin" size={32} color={theme.danger} />
              </View>
            ) : null}
          </Animated.View>

          {onToggleFullscreen ? (
            <Pressable
              testID="manual-map.fullscreen-toggle"
              accessibilityRole="button"
              accessibilityLabel={
                fullscreen ? 'Exit fullscreen map' : 'Expand map to fullscreen'
              }
              accessibilityHint={
                fullscreen
                  ? 'Returns to the inline map view.'
                  : 'Fills the screen with the map.'
              }
              hitSlop={8}
              onPress={onToggleFullscreen}
              style={({ pressed }) => [
                styles.fullscreenToggle,
                {
                  top: fullscreen ? insets.top + Spacing.sm : Spacing.sm,
                  backgroundColor: theme.surfaceElevated,
                  borderColor: theme.border,
                },
                pressed && styles.pressed,
              ]}>
              <Feather
                name={fullscreen ? 'minimize' : 'maximize'}
                size={18}
                color={theme.primary}
              />
            </Pressable>
          ) : null}

          {mapTileSourceConfigured ? (
            <Pressable
              testID="manual-map.my-location"
              accessibilityRole="button"
              accessibilityLabel="Center map on my location"
              accessibilityState={{ busy: locating, disabled: locating }}
              disabled={locating}
              hitSlop={8}
              onPress={() => void centerOnMyLocation()}
              style={({ pressed }) => [
                styles.fullscreenToggle,
                {
                  top:
                    (fullscreen ? insets.top + Spacing.sm : Spacing.sm) +
                    (onToggleFullscreen ? 36 + Spacing.sm : 0),
                  backgroundColor: theme.surfaceElevated,
                  borderColor: theme.border,
                },
                pressed && styles.pressed,
              ]}>
              {locating ? (
                <ActivityIndicator size="small" color={theme.primary} />
              ) : (
                <Feather name="crosshair" size={18} color={theme.primary} />
              )}
            </Pressable>
          ) : null}

          {mapTileSourceConfigured && !online ? (
            <View
              testID="manual-map.offline-badge"
              pointerEvents="none"
              style={[
                styles.offlineBadge,
                {
                  top: fullscreen ? insets.top + Spacing.sm : Spacing.sm,
                  backgroundColor: theme.surfaceElevated,
                },
              ]}>
              <Feather name="wifi-off" size={12} color={theme.warning} />
              <Text style={[styles.mapAttributionText, { color: theme.text }]}>
                {offlineNothingSaved
                  ? MANUAL_MAP_COPY.offlineNothingSaved
                  : MANUAL_MAP_COPY.offlineBadge}
              </Text>
            </View>
          ) : null}

          {!mapTileSourceConfigured ? (
            <MapOverlay
              icon="shield"
              message="Manual map tiles are temporarily unavailable. Your Draft is unchanged."
            />
          ) : !online ? null : mapFailed ? (
            <MapOverlay
              icon="alert-triangle"
              message={`The online map could not load. Keep this report as a Draft and try again later.${diagnostic ? ` [dev: ${diagnostic}]` : ''}`}
            />
          ) : !mapLoaded ? (
            <View style={styles.loadingOverlay}>
              <ActivityIndicator color={theme.primary} />
              <Text style={[styles.overlayText, { color: theme.text }]}>
                Loading online map…
              </Text>
            </View>
          ) : null}

          {mapTileSourceConfigured ? (
            <View
              pointerEvents="none"
              style={[
                styles.mapAttribution,
                fullscreen
                  ? styles.mapAttributionFullscreen
                  : styles.mapAttributionInline,
                {
                  top: fullscreen ? insets.top + Spacing.sm : undefined,
                  backgroundColor: theme.surfaceElevated,
                },
              ]}>
              <Text
                style={[styles.mapAttributionText, { color: theme.text }]}>
                © OpenStreetMap contributors
              </Text>
            </View>
          ) : null}
        </Pressable>
      </GestureDetector>

      {!fullscreen ? (
        <View testID="manual-map.controls" style={styles.controls}>
          <MapControl
            label="Pan west"
            icon="arrow-left"
            onPress={() => pan(-PAN_DISTANCE, 0)}
            disabled={!interactive}
          />
          <MapControl
            label="Pan north"
            icon="arrow-up"
            onPress={() => pan(0, -PAN_DISTANCE)}
            disabled={!interactive}
          />
          <MapControl
            label="Pan south"
            icon="arrow-down"
            onPress={() => pan(0, PAN_DISTANCE)}
            disabled={!interactive}
          />
          <MapControl
            label="Pan east"
            icon="arrow-right"
            onPress={() => pan(PAN_DISTANCE, 0)}
            disabled={!interactive}
          />
          <MapControl
            label="Zoom out"
            icon="minus"
            onPress={() => setZoom((current) => clampZoom(current - 1))}
            disabled={!interactive || zoom === MIN_MANUAL_MAP_ZOOM}
          />
          <MapControl
            label="Zoom in"
            icon="plus"
            onPress={() => setZoom((current) => clampZoom(current + 1))}
            disabled={!interactive || zoom === MAX_MANUAL_MAP_ZOOM}
          />
        </View>
      ) : null}

      {!fullscreen ? (
        <Text style={[styles.attribution, { color: theme.textSecondary }]}>
          {locateFailed
            ? MANUAL_MAP_COPY.locateFailed
            : offlineNothingSaved
              ? MANUAL_MAP_COPY.offlineNothingSavedHint
              : offlinePartial
                ? MANUAL_MAP_COPY.offlinePartial
                : 'Tiles load for the visible online map. Use GPS location capture when offline.'}
        </Text>
      ) : null}
      <Text
        testID="manual-map.coordinates"
        selectable
        style={[
          styles.coordinates,
          fullscreen && styles.coordinatesFullscreen,
          fullscreen && {
            backgroundColor: theme.surfaceElevated,
            bottom: insets.bottom + FULLSCREEN_ACTIONS_OFFSET,
          },
          { color: theme.text },
        ]}>
        {selection
          ? `${selection.latitude.toFixed(6)}, ${selection.longitude.toFixed(6)}`
          : 'Tap the loaded map to choose the final report coordinates.'}
      </Text>
    </View>
  );
}

function MapOverlay({
  icon,
  message,
}: {
  icon: keyof typeof Feather.glyphMap;
  message: string;
}) {
  const theme = useTheme();
  return (
    <View
      style={[
        styles.loadingOverlay,
        { backgroundColor: theme.surfaceElevated },
      ]}>
      <Feather name={icon} size={28} color={theme.warning} />
      <Text style={[styles.overlayText, { color: theme.text }]}>{message}</Text>
    </View>
  );
}

function MapControl({
  disabled,
  icon,
  label,
  onPress,
}: {
  disabled: boolean;
  icon: keyof typeof Feather.glyphMap;
  label: string;
  onPress: () => void;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.control,
        { backgroundColor: theme.surfaceElevated, borderColor: theme.border },
        disabled && styles.disabled,
        pressed && !disabled && styles.pressed,
      ]}>
      <Feather name={icon} size={20} color={theme.primary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: { gap: Spacing.md },
  wrapperFullscreen: { flex: 1 },
  map: {
    width: '100%',
    height: MAP_HEIGHT,
    borderRadius: Radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  mapFullscreen: {
    ...StyleSheet.absoluteFill,
    borderRadius: Radius.none,
    borderWidth: 0,
    overflow: 'hidden',
  },
  mapLayer: {
    position: 'absolute',
    left: -TILE_OVERSCAN,
    top: -TILE_OVERSCAN,
  },
  fullscreenToggle: {
    position: 'absolute',
    right: Spacing.sm,
    zIndex: 6,
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tile: {
    position: 'absolute',
    height: MAP_TILE_SIZE,
    width: MAP_TILE_SIZE,
  },
  pin: { position: 'absolute', zIndex: 3 },
  mapAttribution: {
    position: 'absolute',
    zIndex: 5,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
    opacity: 0.88,
  },
  mapAttributionInline: {
    right: Spacing.xs,
    bottom: Spacing.xs,
  },
  mapAttributionFullscreen: {
    right: Spacing.xs,
  },
  mapAttributionText: { ...Typography.caption },
  offlineBadge: {
    position: 'absolute',
    left: Spacing.sm,
    zIndex: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    maxWidth: '70%',
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
    opacity: 0.92,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 4,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  overlayText: {
    ...Typography.bodySmall,
    fontWeight: '700',
    textAlign: 'center',
  },
  controls: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  controlsFullscreen: {
    position: 'absolute',
    right: Spacing.sm,
    top: '50%',
    marginTop: -FULLSCREEN_CONTROLS_OFFSET,
    flexDirection: 'column',
    flexWrap: 'nowrap',
    zIndex: 6,
  },
  control: {
    width: 48,
    height: 48,
    borderRadius: Radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: { opacity: 0.45 },
  pressed: { opacity: 0.75 },
  attribution: { ...Typography.caption },
  coordinates: { ...Typography.bodySmall, fontWeight: '800' },
  coordinatesFullscreen: {
    position: 'absolute',
    left: '7%',
    right: '7%',
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs,
    textAlign: 'center',
  },
});
