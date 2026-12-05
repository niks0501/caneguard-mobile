import { render, screen } from '@testing-library/react-native';

import { MapNorthIndicator, MapScaleBar } from '../MapScaleBar';
import { OfflineMapGridLayer, SavedPlotOutlinesLayer } from '../OfflineMapGridLayer';
import Svg from 'react-native-svg';

const CENTER = { latitude: 14.0667, longitude: 120.6319 };

describe('map overlays', () => {
  it('never take touches', async () => {
    await render(
      <>
        <MapScaleBar latitude={14} zoom={18} color="#000" backgroundColor="#fff" />
        <MapNorthIndicator color="#000" backgroundColor="#fff" />
        <OfflineMapGridLayer center={CENTER} zoom={18} width={400} height={400} color="#444" />
      </>,
    );
    expect(screen.getByTestId('map.scale-bar').props.pointerEvents).toBe('none');
    expect(screen.getByTestId('map.north').props.pointerEvents).toBe('none');
    expect(screen.getByTestId('map.grid').props.pointerEvents).toBe('none');
  });

  it('labels the scale bar in metres and kilometres', async () => {
    const { rerender } = await render(<MapScaleBar latitude={14} zoom={18} color="#000" backgroundColor="#fff" />);
    expect(screen.getByText('50 m')).toBeTruthy();
    await rerender(<MapScaleBar latitude={14} zoom={12} color="#000" backgroundColor="#fff" />);
    expect(screen.getByText('2 km')).toBeTruthy();
  });

  it('draws one non-interactive outline per saved plot', async () => {
    await render(
      <Svg>
        <SavedPlotOutlinesLayer
          outlines={[
            { key: 'a', points: [{ latitude: 1, longitude: 1 }, { latitude: 1, longitude: 2 }, { latitude: 2, longitude: 2 }] },
            { key: 'b', points: [{ latitude: 3, longitude: 3 }, { latitude: 3, longitude: 4 }, { latitude: 4, longitude: 4 }] },
          ]}
          project={(point) => ({ x: point.longitude, y: point.latitude })}
          stroke="#888"
        />
      </Svg>,
    );
    const plots = screen.getAllByTestId('map.saved-plot');
    expect(plots).toHaveLength(2);
    expect(plots[0].props.pointerEvents).toBe('none');
  });
});
