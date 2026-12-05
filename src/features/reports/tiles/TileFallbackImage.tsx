import { Image as ExpoImage } from 'expo-image';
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
  style,
  testID,
}: {
  fallback: TileFallback;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  return (
    <View testID={testID} pointerEvents="none" style={[styles.tile, style]}>
      {fallback.kind === 'overzoom' ? (
        <ExpoImage
          source={{ uri: fallback.uri }}
          cachePolicy="memory"
          contentFit="fill"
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
              source={{ uri: part.uri }}
              cachePolicy="memory"
              contentFit="fill"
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
