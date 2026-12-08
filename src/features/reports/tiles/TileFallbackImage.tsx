import { Image as ExpoImage } from 'expo-image';
import { useLayoutEffect, useRef } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { MAP_TILE_SIZE } from '@/features/reports/domain/manualMap';

import type { TileFallback } from './tileCache';

/**
 * Draws a tile from saved tiles at other zooms (see `TileFallback`): one saved
 * ancestor cropped and enlarged, or saved descendants laid side by side. The
 * parent view clips, so it needs no image processing and no extra files.
 */
export function TileFallbackImage({
  fallback,
  onImageError,
  onImageLoad,
  style,
  testID,
}: {
  fallback: TileFallback;
  onImageError?: (uri: string, column: number, row: number) => void;
  onImageLoad?: (uri: string, column: number, row: number) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const active = useRef(false);
  const errorCallback = useRef(onImageError);
  useLayoutEffect(() => { errorCallback.current = onImageError; }, [onImageError]);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (fallback.kind === 'overzoom') errorCallback.current?.(fallback.uri, 0, 0);
      else fallback.parts.forEach((part) => errorCallback.current?.(part.uri, part.column, part.row));
    };
  }, [fallback]);
  return (
    <View testID={testID} pointerEvents="none" style={[styles.tile, style]}>
      {fallback.kind === 'overzoom' ? (
        <ExpoImage
          testID={testID ? `${testID}.image` : undefined}
          source={{ uri: fallback.uri }}
          cachePolicy="memory"
          contentFit="fill"
          onError={() => { if (active.current) onImageError?.(fallback.uri, 0, 0); }}
          onDisplay={() => { if (active.current) onImageLoad?.(fallback.uri, 0, 0); }}
          style={{
            height: MAP_TILE_SIZE * fallback.scale,
            left: -fallback.column * MAP_TILE_SIZE,
            position: 'absolute',
            top: -fallback.row * MAP_TILE_SIZE,
            width: MAP_TILE_SIZE * fallback.scale,
          }}
        />
      ) : (
        fallback.parts.map((part) => {
          const size = MAP_TILE_SIZE / fallback.grid;
          return (
            <ExpoImage
              key={`${part.column}-${part.row}`}
              testID={testID ? `${testID}.image` : undefined}
              source={{ uri: part.uri }}
              cachePolicy="memory"
              contentFit="fill"
              onError={() => { if (active.current) onImageError?.(part.uri, part.column, part.row); }}
              onDisplay={() => { if (active.current) onImageLoad?.(part.uri, part.column, part.row); }}
              style={{
                height: size,
                left: part.column * size,
                position: 'absolute',
                top: part.row * size,
                width: size,
              }}
            />
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: { height: MAP_TILE_SIZE, overflow: 'hidden', position: 'absolute', width: MAP_TILE_SIZE },
});
