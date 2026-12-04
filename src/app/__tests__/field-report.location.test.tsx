import { resetFieldReportState, REPORT_ID, SCAN_ID, draft, goToStep, mockCancelLocationCapture, mockCaptureLocation, mockClearLocationUnavailable, mockCtx, mockMarkLocationUnavailable } from '../../../test/fieldReportHarness';
import FieldReportScreen from '@/app/field-report';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Linking } from 'react-native';
import { ToastProvider } from '@/components/ui/Toast';

describe('FieldReportScreen: location capture, correction and unavailable reasons', () => {
  beforeEach(resetFieldReportState);

  it('captures GPS without discarding unsaved form values', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
    await goToStep(1);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
  });


  it('reports a failed retry without claiming the saved location was lost', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }),
    };
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'unavailable',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.confirm-location-replacement'));
    });

    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Could not get a new reading. Your saved location is kept · about ±4 m.',
    );
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent(
      /Location could not be confirmed/,
    );
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent('Location added');
  });


  it('lets a confirmed location be replaced by an explicit unavailable reason', async () => {
    mockMarkLocationUnavailable.mockResolvedValueOnce(true as never);
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    expect(
      screen.queryByTestId('field-report.location-unavailable-picker'),
    ).not.toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Continue without an exact location'),
      );
    });

    expect(
      screen.getByTestId('field-report.location-unavailable-picker'),
    ).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(
        screen.getByTestId('field-report.location-reason.services_unavailable'),
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send without an exact location'));
    });
    expect(mockMarkLocationUnavailable).toHaveBeenCalledWith(
      'services_unavailable',
    );
  });


  it('stops locating without reporting a location failure', async () => {
    let resolveCapture!: (value: null) => void;
    mockCaptureLocation.mockReturnValueOnce(
      new Promise<null>((resolve) => {
        resolveCapture = resolve;
      }),
    );

    const view = await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });
    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);

    mockCtx.draftState = { ...mockCtx.draftState, capturingLocation: true };
    await view.rerender(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Stop locating and keep the current draft'),
      );
    });
    expect(mockCancelLocationCapture).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCapture(null);
    });

    expect(screen.queryByTestId('app-toast')).not.toBeOnTheScreen();
    expect(
      screen.queryByText(/Location could not be confirmed/),
    ).not.toBeOnTheScreen();
  });


  it('still reports a location attempt that recorded a failure', async () => {
    mockCtx.lastOperationError = 'Saving the GPS result failed.';
    mockCaptureLocation.mockResolvedValueOnce(null);

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Saving the GPS result failed.',
    );
  });


  it('shows retained poor GPS evidence and offers retry', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        gpsAttemptAccuracy: 38,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location could not be confirmed/,
    );
    expect(screen.queryByTestId('field-report.gps-evidence')).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
  });


  it('shows a saved low-accuracy GPS fix as Location added with its accuracy and offers a closer reading', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 38,
        gpsAttemptAccuracy: 38,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      'Location added · about ±38 m',
    );
    expect(screen.queryByText(/Location could not be confirmed/)).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirmed-location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Try for a closer reading')).toBeOnTheScreen();

    await goToStep(3);
    expect(screen.queryByTestId('field-report.ready.final_coordinates')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.ready.location_source')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.ready.gps_accuracy')).not.toBeOnTheScreen();
  });


  it('runs the closer-reading retry for a saved fix in one tap', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 38,
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0668,
        finalLongitude: 120.632,
        gpsAccuracy: 6,
        gpsCaptureOutcome: 'low_accuracy',
        gpsAttemptedAt: '2026-08-10T01:09:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Try for a closer reading'));
    });

    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByTestId('field-report.location-replacement-dialog'),
    ).not.toBeOnTheScreen();
    expect(screen.getByTestId('app-toast')).toHaveTextContent(
      'Location added · about ±6 m',
    );
  });


  it('does not offer a closer reading once the saved fix meets the target accuracy', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 5,
        gpsCaptureOutcome: 'resolved',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      'Location added · about ±5 m',
    );
    expect(screen.getByTestId('field-report.confirmed-location')).toBeOnTheScreen();
    expect(
      screen.queryByLabelText('Try for a closer reading'),
    ).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Change the saved report location')).toBeOnTheScreen();
  });


  it('toasts Location added with accuracy when a capture saves a low-accuracy fix', async () => {
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 8,
        gpsCaptureOutcome: 'low_accuracy',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(screen.getByTestId('app-toast')).toHaveTextContent('Location added · about ±8 m');
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent(/could not be confirmed/);
  });


  it('toasts Location added with accuracy when a capture resolves a GPS fix', async () => {
    mockCaptureLocation.mockResolvedValueOnce(
      draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }) as never,
    );

    await render(
      <ToastProvider>
        <FieldReportScreen />
      </ToastProvider>,
    );
    await act(async () => undefined);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Add location'));
    });

    expect(screen.getByTestId('app-toast')).toHaveTextContent('Location added · about ±4 m');
    expect(screen.getByTestId('app-toast')).not.toHaveTextContent(/could not be confirmed/);
  });


  it('prompts to enable location services and opens device settings', async () => {
    const openSettings = jest
      .spyOn(Linking, 'openSettings')
      .mockResolvedValue(undefined);
    mockCtx.draftState = {
      ...mockCtx.draftState,
      locationServicesDisabled: true,
      data: draft({
        gpsCaptureOutcome: 'unavailable',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.location-services-off')).toHaveTextContent(
      /Location services are off/,
    );
    expect(
      screen.getByText(/Enable location services in device settings, then retry location/),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location could not be confirmed\. The draft is unchanged\./,
    );

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open device location settings'));
    });
    expect(openSettings).toHaveBeenCalledTimes(1);
  });


  it('offers device settings when location permission is denied', async () => {
    const openSettings = jest
      .spyOn(Linking, 'openSettings')
      .mockResolvedValue(undefined);
    mockCtx.draftState = {
      ...mockCtx.draftState,
      locationPermissionDenied: true,
      data: draft({
        gpsCaptureOutcome: 'permission_denied',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.location-permission-off')).toHaveTextContent(
      /Location permission is off/,
    );
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Open device settings to allow location'));
    });
    expect(openSettings).toHaveBeenCalledTimes(1);
  });


  it('hides the location-services prompt when capture is possible again', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      locationServicesDisabled: false,
      data: draft({
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.queryByTestId('field-report.location-services-off')).not.toBeOnTheScreen();
    expect(screen.queryByLabelText('Open device location settings')).not.toBeOnTheScreen();
  });


  it('shows permission denial as retryable while preserving the Draft', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        farmerOrFarmOwnerName: 'Maria Santos',
        gpsCaptureOutcome: 'permission_denied',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /permission was not given/,
    );
    await goToStep(1);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
    await goToStep(1);
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Choose location on map'));
    });
    expect(router.push).toHaveBeenCalledWith({
      pathname: './manual-map',
      params: { reportId: REPORT_ID, scanRecordId: SCAN_ID },
    });
  });


  it('shows manual-map provenance without inventing GPS accuracy', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.071,
        finalLongitude: 120.635,
        locationSource: 'manual_map',
        manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
        gpsCaptureOutcome: 'low_accuracy',
        gpsAttemptAccuracy: 38,
        gpsAttemptLatitude: 14.0667,
        gpsAttemptLongitude: 120.6319,
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location added from the map/,
    );
    expect(screen.queryByTestId('field-report.manual-location')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.gps-evidence')).not.toBeOnTheScreen();
  });


  it('lets a confirmed GPS location be corrected with explicit confirmation', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        locationSource: 'gps',
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location added/,
    );
    // The quiet correction affordance replaces the always-on action set.
    expect(screen.getByTestId('field-report.confirmed-location')).toHaveTextContent(
      /Saved from GPS/,
    );
    expect(screen.getByTestId('field-report.confirmed-location')).toHaveTextContent(
      /±4\.2 m/,
    );
    expect(screen.queryByTestId('field-report.capture-gps')).not.toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry location'));
    });
    expect(
      screen.getByTestId('field-report.location-replacement-dialog'),
    ).toBeOnTheScreen();
    expect(
      screen.getByTestId('field-report.location-replacement-dialog'),
    ).toHaveTextContent(/will be replaced/);
    expect(mockCaptureLocation).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.confirm-location-replacement'));
    });
    expect(mockCaptureLocation).toHaveBeenCalledTimes(1);
  });


  it('cancelling a location correction keeps the saved GPS location', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        gpsCaptureOutcome: 'resolved',
        locationSource: 'gps',
      }),
    };

    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Retry location'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.location-replacement-dialog.cancel'));
    });

    expect(mockCaptureLocation).not.toHaveBeenCalled();
    expect(screen.queryByTestId('field-report.location-replacement-dialog')).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirmed-location')).toBeOnTheScreen();
  });


  it('lets a confirmed map location be corrected while offline', async () => {
    mockCtx.isOnline = false;
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.071,
        finalLongitude: 120.635,
        gpsAttemptAccuracy: 38,
        gpsCaptureOutcome: 'low_accuracy',
        locationSource: 'manual_map',
        manualLocationSelectedAt: '2026-08-10T02:00:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.confirmed-location')).toHaveTextContent(
      /Saved from the map/,
    );
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Change the saved report location'));
    });
    // GPS retry and an explicit unavailable reason stay available offline.
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    // The map stays available offline (saved tiles); the helper says it depends on them.
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.manual-map-offline')).toBeOnTheScreen();
    expect(screen.getByLabelText('Continue without an exact location')).toBeOnTheScreen();
  });


  it('keeps retry and map actions while the location is unconfirmed', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        gpsCaptureOutcome: 'error',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.gps-status')).toHaveTextContent(
      /Location could not be confirmed/,
    );
    expect(screen.getByLabelText('Retry location')).toBeOnTheScreen();
    expect(screen.getByLabelText('Choose location on map')).toBeOnTheScreen();
  });


  it('shows the in-progress capture action while adding the location', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      capturingLocation: true,
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByLabelText('Adding location')).toBeOnTheScreen();
    expect(screen.getByText('Adding location...')).toBeOnTheScreen();
    // A bounded wait still lets the inspector stop or save without GPS.
    expect(screen.getByLabelText('Stop locating and keep the current draft')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.open-location-unavailable')).toBeEnabled();
  });


  it('records an unavailable location with a reason instead of forcing coordinates', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Continue without an exact location'));
    });

    expect(screen.getByTestId('field-report.mark-location-unavailable')).toBeDisabled();

    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('Offline, so the online map could not be used'),
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send without an exact location'));
    });

    expect(mockMarkLocationUnavailable).toHaveBeenCalledWith('offline_no_map');
  });


  it('preselects the no-location reason the app already knows, and it stays editable', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({ gpsCaptureOutcome: 'permission_denied' }),
      locationPermissionDenied: true,
    };
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Continue without an exact location'));
    });

    expect(
      screen.getByLabelText('Location permission was denied'),
    ).toHaveProp('accessibilityState', { selected: true });
    expect(screen.getByTestId('field-report.mark-location-unavailable')).toBeEnabled();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Another reason'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Send without an exact location'));
    });
    expect(mockMarkLocationUnavailable).toHaveBeenCalledWith('other');
  });


  it('suggests an address from GPS and only applies it when the inspector accepts', async () => {
    mockCtx.placeSuggestion = {
      barangay: 'Wawa',
      municipality: 'Nasugbu',
      province: 'Batangas',
    };
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 5,
        locationSource: 'gps',
      }),
    };
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByTestId('field-report.address-suggestion')).toHaveTextContent(
      /Your location looks like Wawa, Nasugbu\./,
    );
    // Nothing is filled in until Use this address is tapped.
    expect(screen.getByTestId('field-report.barangay-input')).toHaveTextContent(
      'Select barangay',
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.address-suggestion-use'));
    });
    expect(screen.queryByTestId('field-report.address-suggestion')).not.toBeOnTheScreen();
    expect(screen.getByTestId('field-report.barangay-input')).toHaveTextContent('Wawa');
  });


  it('shows no address suggestion when the lookup finds nothing in the saved list', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 5,
        locationSource: 'gps',
      }),
    };
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.queryByTestId('field-report.address-suggestion')).not.toBeOnTheScreen();
  });


  it('can recover from unavailable provenance into location capture', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        locationSource: 'unavailable',
        locationUnavailableReason: 'offline_no_map',
      }),
    };

    await render(<FieldReportScreen />);
    await goToStep(1);
    await fireEvent.press(screen.getByLabelText('Add a location instead'));

    expect(mockClearLocationUnavailable).toHaveBeenCalledTimes(1);
  });


  it('shows the recorded unavailable location with its reason', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        finalLatitude: null,
        finalLongitude: null,
        gpsAccuracy: null,
        locationSource: 'unavailable',
        locationUnavailableReason: 'low_accuracy',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.location-unavailable')).toHaveTextContent(
      /The location could not be confirmed/,
    );
    expect(screen.getByLabelText('Add a location instead')).toBeOnTheScreen();
  });

});
