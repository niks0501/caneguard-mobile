import { screen } from '@testing-library/react-native';

import { renderWithGestures } from '../../../../../test/render-with-gestures';
import { OnlineMapPicker } from '@/features/reports/components/online-map-picker';

jest.mock('@/features/reports/hooks/useWarmLocation', () => ({
  useWarmLocation: () => ({ latitude: 14.0667, longitude: 120.6319, accuracy: 8, timestamp: Date.now() }),
}));
jest.mock('@/features/reports/tiles/useTileSources', () => ({
  useTileSources: (tiles: { key: string }[]) => ({
    diagnostic: null,
    fallbacks: new Map(),
    missing: new Set(),
    reportTileDisplayed: jest.fn(),
    reportTileError: jest.fn(),
    sources: new Map(tiles.map((tile) => [tile.key, { uri: `https://tiles.example/${tile.key}` }])),
  }),
}));

it('centres the picker near the current position without selecting a map pin', async () => {
  const onSelectionChange = jest.fn();
  await renderWithGestures(<OnlineMapPicker initialCenter={{ latitude: 0, longitude: 0 }} isOnline onSelectionChange={onSelectionChange} />);
  const tiles = screen.getAllByTestId('manual-map.tile');
  expect(tiles.some((tile) => String(tile.props.source.uri).includes('27364'))).toBe(true);
  expect(onSelectionChange).not.toHaveBeenCalled();
});

it('keeps the saved map center when correcting a location', async () => {
  const onSelectionChange = jest.fn();
  await renderWithGestures(<OnlineMapPicker initialCenter={{ latitude: 0, longitude: 0 }} hasSavedLocation isOnline onSelectionChange={onSelectionChange} />);
  const tiles = screen.getAllByTestId('manual-map.tile');
  expect(tiles.some((tile) => String(tile.props.source.uri).includes('16384'))).toBe(true);
  expect(onSelectionChange).not.toHaveBeenCalled();
});
