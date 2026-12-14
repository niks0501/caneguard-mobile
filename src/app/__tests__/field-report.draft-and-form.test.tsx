import { resetFieldReportState, REPORT_ID, SCAN_ANSWER_TEXT, draft, expectFormValues, goToStep, keepDraft, mockCtx, mockFinalize, mockFinalizeWithOutcome, mockSave, mockScan, openTypedNumbers } from '../../../test/fieldReportHarness';
import FieldReportScreen from '@/app/field-report';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { FIELD_SURVEY_COPY } from '@/constants/copy';
import type { FieldReport } from '@/features/reports/domain/fieldReportTypes';

describe('FieldReportScreen: draft, form fields and the three-step wizard', () => {
  beforeEach(resetFieldReportState);

  it('provides an exit from the no-data error state', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: null,
      errorMessage: 'Opening the Field Report draft failed.',
      loading: false,
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByText('Opening the Field Report draft failed.')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.error-return-home')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.error-return-home'));
    });

    expect(router.dismissTo).toHaveBeenCalledWith('/home');
  });


  it('shows the automatic summary prefilled and saves incomplete values as a Draft', async () => {
    await render(<FieldReportScreen />);

    await act(async () => undefined);

    expect(screen.getByText('Field Report Draft')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
      /Drafts are not sent/,
    );
    await goToStep(2);
    expect(screen.getByTestId('field-report.summary')).toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.possible-match-warning')).not.toBeOnTheScreen();
    expect(screen.getByText('Nasugbu, Batangas')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.submitter')).toHaveTextContent(
      'Ana Reyes · Field Inspector',
    );
    // The label is not doubled: one "Possible Condition" label, value is just the name.
    expect(screen.queryByText(/Possible Condition: Possible Condition/)).not.toBeOnTheScreen();
    expect(screen.getByText('Rust')).toBeOnTheScreen();
    // What you saw starts from the scan answer.
    expect(screen.getByTestId('field-report.reporter-observation-input')).toHaveProp(
      'value',
      SCAN_ANSWER_TEXT,
    );

    await goToStep(1);
    expect(screen.getByLabelText('Planter or farm reference')).toHaveProp(
      'placeholder',
      'Planter, farm name, or local farm ID',
    );

    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ farmerOrFarmOwnerName: 'Maria Santos' }),
    );

    await goToStep(3);
    expect(screen.getByTestId('field-report.ready-to-submit')).toHaveTextContent(
      /Still needed/,
    );
  });


  it('saves an empty owner name when Planter not known is chosen', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.owner-unknown'));
    });
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'editable',
      false,
    );
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ farmerOrFarmOwnerName: '' }),
    );
  });


  it('keeps the typed planter name when Planter not known is switched on and off again', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'Maria Santos',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.owner-unknown'));
    });
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.owner-unknown'));
    });
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('editable', true);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
  });


  it('accepts a local farm reference in place of a farmer name', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.farmer-name-input'),
        'North Block Farm 12',
      );
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0.5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        farmerOrFarmOwnerName: 'North Block Farm 12',
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
      }),
    );
  });


  it('reports an observed concern without declaring the Possible Condition wrong', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    expect(screen.getByText('Rust')).toBeOnTheScreen();
    expect(screen.queryByText('healthy: 8% · mosaic: 10% · rust: 82%')).not.toBeOnTheScreen();

    await goToStep(2);
    // The concern choices are independent of the Possible Condition agreement
    // question, so they are available before it is answered.
    expect(screen.getByTestId('field-report.concern-option-none')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.concern-option-rssi')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.concern-option-other')).toBeOnTheScreen();

    await act(async () => {
      fireEvent.press(screen.getByLabelText('Report RSSI as a field concern'));
    });

    expect(screen.getByTestId('field-report.rssi-not-model-copy')).toHaveTextContent(
      /RSSI can be reported as a field concern\. It remains separate from the Possible Condition/,
    );
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-observation-input'),
        'Leaves show suspected rust-like symptoms and RSSI concern in the field.',
      );
    });
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '30');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        mismatchReported: null,
        reporterSuspectedCondition: 'RSSI',
        reporterObservationText: 'Leaves show suspected rust-like symptoms and RSSI concern in the field.',
      }),
    );
    expect(mockScan.predictedLabel).toBe('rust');
    expect(mockScan.classScores).toEqual([
      { label: 'healthy', score: 0.08 },
      { label: 'mosaic', score: 0.1 },
      { label: 'rust', score: 0.82 },
    ]);
  });


  it('maps the concern choices to the stored reporter value', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-rssi'));
    });
    // Switching to Other starts from an empty free-text value instead of
    // silently inheriting the RSSI concern.
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-other'));
    });
    expect(screen.getByTestId('field-report.reporter-condition-input')).toHaveProp('value', '');

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-none'));
    });
    expect(screen.queryByTestId('field-report.reporter-condition-input')).not.toBeOnTheScreen();
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ reporterSuspectedCondition: '', mismatchReported: null }),
    );
  });


  it("keeps the reporter's observation and concern when the Possible Condition matches", async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-observation-input'),
        'Long whip-like growth near the stalk.',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-other'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-condition-input'),
        'Local field observation',
      );
    });
    await act(async () => {
      fireEvent.press(
        screen.getByLabelText('The Possible Condition matches what I see'),
      );
    });
    await keepDraft();

    expect(screen.getByTestId('field-report.reporter-observation-input')).toBeOnTheScreen();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({
        mismatchReported: false,
        reporterObservationText: 'Long whip-like growth near the stalk.',
        reporterSuspectedCondition: 'Local field observation',
      }),
    );
  });


  it('finalizes fresh observation, concern, and agreement together without blocking', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(2);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.mismatch-toggle'));
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.concern-option-other'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-observation-input'),
        'Long whip-like growth near the stalk.',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.reporter-condition-input'),
        'Local field observation',
      );
    });
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0.5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        mismatchReported: true,
        reporterObservationText: 'Long whip-like growth near the stalk.',
        reporterSuspectedCondition: 'Local field observation',
      }),
    );
  });


  it('selects a barangay from the searchable picker', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.barangay-input-search'),
        'Lumb',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Lumbangan'));
    });

    await keepDraft();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ barangay: 'Lumbangan' }),
    );
  });


  it('keeps a legacy free-text barangay that is not in the reference list', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({ barangay: 'Old Barrio' }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.barangay-input')).toHaveTextContent(
      'Old Barrio',
    );

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Keep “Old Barrio”'));
    });
    await keepDraft();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ barangay: 'Old Barrio' }),
    );
  });


  it('saves a typed barangay that matches nothing as-is', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.barangay-input-search'),
        'San Isidro Norte',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Use “San Isidro Norte” as typed'));
    });
    await keepDraft();
    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({ barangay: 'San Isidro Norte' }),
    );
  });


  it('saves affected numbers with locale-safe decimal parsing', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '0,5',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '30',
      );
    });
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
      }),
    );
  });


  it('blocks Draft save with an inline error when a number is invalid', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '-2',
      );
    });
    await keepDraft();

    expect(mockSave).not.toHaveBeenCalled();
    expect(
      screen.getByText(/Enter an area of 0 or more/),
    ).toBeOnTheScreen();
  });


  // D2-A: a typed 0 is an explicit "checked and found none", saved as a measured zero, never dropped.
  it('saves a typed 0 as a measured zero affected area', async () => {
    await render(<FieldReportScreen />);

    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0');
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '0');
    });
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expect.objectContaining({
        affectedAreaHectares: 0,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 0,
        affectedPortionMeasurement: 'measured',
      }),
    );
  });


  it('cancels the finalize confirmation without saving anything', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });

    // C1: pressing finalize saves nothing yet; the gate lists the facts.
    expect(mockFinalize).not.toHaveBeenCalled();
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(/Maria Santos/);
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(/can no longer be edited/);

    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize-dialog.cancel'));

    expect(mockFinalize).not.toHaveBeenCalled();
    expect(screen.queryByTestId('field-report.confirm-finalize-dialog')).toBeNull();
    // The report is still a Draft with its finalize action available.
    expect(screen.getByLabelText('Finalize Field Report')).toBeOnTheScreen();
  });


  it('shows the saved GPS accuracy in the finalize confirmation', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        farmerOrFarmOwnerName: 'Maria Santos',
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 38,
        gpsCaptureOutcome: 'low_accuracy',
        gpsOutcomeRecordedAt: '2026-08-10T01:04:00.000Z',
        gpsAttemptedAt: '2026-08-10T01:04:00.000Z',
        locationSource: 'gps',
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });

    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(
      /Location: Location added · about ±38 m\./,
    );
  });


  it('keeps the finalize gate open with the error when finalization fails', async () => {
    mockFinalize.mockResolvedValueOnce(null);
    mockCtx.draftState = {
      ...mockCtx.draftState,
      errorMessage: 'Only a Draft Field Report can be finalized.',
    };
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    await waitFor(() => expect(mockFinalize).toHaveBeenCalledTimes(1));
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.confirm-finalize-dialog')).toHaveTextContent(
      /Only a Draft Field Report can be finalized/,
    );
  });


  it('says the finalize was refused as busy, not failed, and keeps the gate open', async () => {
    mockCtx.finalizeBusy = true;
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '1.25');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '40');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    await waitFor(() => expect(mockFinalizeWithOutcome).toHaveBeenCalledTimes(1));
    const dialog = screen.getByTestId('field-report.confirm-finalize-dialog');
    expect(dialog).toHaveTextContent(/Another save is still running/);
    expect(dialog).not.toHaveTextContent(/Finalize failed/);
    // The gate is idle again so the inspector can retry.
    expect(screen.getByTestId('field-report.confirm-finalize')).toBeEnabled();
  });


  it('shows the finalize dialog busy while finalization is running', async () => {
    let finish!: (value: FieldReport | null) => void;
    mockFinalize.mockImplementationOnce(
      () =>
        new Promise<FieldReport | null>((resolve) => {
          finish = resolve;
        }),
    );
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '1.25');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '40');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(screen.getByTestId('field-report.confirm-finalize').props.accessibilityState).toEqual(
      expect.objectContaining({ busy: true, disabled: true }),
    );
    expect(screen.getByTestId('field-report.confirm-finalize-dialog.cancel')).toBeDisabled();

    await act(async () => {
      finish(null);
    });
    expect(screen.getByTestId('field-report.confirm-finalize')).toBeEnabled();
  });


  it('finalizes using the latest form values including affected numbers', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
    });
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.barangay-input'));
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.barangay-input-search'),
        'Wawa',
      );
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Wawa'));
    });
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-area-input'),
        '1.25',
      );
    });
    await act(async () => {
      fireEvent.changeText(
        screen.getByTestId('field-report.affected-portion-input'),
        '40',
      );
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expectFormValues({
        affectedAreaHectares: 1.25,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 40,
        affectedPortionMeasurement: 'measured',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: 'Maria Santos',
      }),
    );
  });


  it('lets an inspector finalize without measuring: blank area is sent as Not measured', async () => {
    mockFinalize.mockResolvedValueOnce(
      draft({ authoringState: 'finalized', syncStatus: 'pending' }),
    );
    await render(<FieldReportScreen />);
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
      }),
    );
  });


  it('sends a typed-then-cleared number as Not measured', async () => {
    mockFinalize.mockResolvedValueOnce(
      draft({ authoringState: 'finalized', syncStatus: 'pending' }),
    );
    await render(<FieldReportScreen />);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '');
    });
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockFinalize).toHaveBeenCalledWith(
      expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
      }),
    );
  });


  it('leads with the map and folds the typed numbers away on a new draft', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);

    expect(screen.getByTestId('field-report.survey-open')).toHaveTextContent(
      FIELD_SURVEY_COPY.linkMeasure,
    );
    expect(screen.queryByTestId('field-report.affected-area-input')).toBeNull();
    expect(screen.getByTestId('field-report.area-manual.summary')).toHaveTextContent(
      FIELD_SURVEY_COPY.manualEmpty,
    );
  });


  it('opens the typed numbers and shows the error when a typed number is invalid at finalize', async () => {
    await render(<FieldReportScreen />);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), 'abc');
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText(`Hide ${FIELD_SURVEY_COPY.manualTitle}`));
    });
    expect(screen.queryByTestId('field-report.affected-area-input')).toBeNull();
    await goToStep(3);
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    });

    expect(mockFinalize).not.toHaveBeenCalled();
    await goToStep(1);
    expect(screen.getByTestId('field-report.affected-area-input')).toBeOnTheScreen();
    expect(
      screen.getByText('Enter the affected area as a number, for example 0.5.'),
    ).toBeOnTheScreen();
  });


  it('keeps a restored not-measured draft editable and folded', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        affectedAreaMeasurement: 'not_measured',
        affectedAreaMeasurementExplicit: true,
        affectedPortionMeasurement: 'not_measured',
        affectedPortionMeasurementExplicit: true,
      }),
    };

    await render(<FieldReportScreen />);

    await goToStep(1);
    expect(screen.queryByTestId('field-report.affected-area-input')).toBeNull();
    await openTypedNumbers();
    expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp('editable', true);
    expect(screen.getByTestId('field-report.affected-portion-input')).toHaveProp('editable', true);
  });


  describe('three-step wizard: Place, What you saw, Send', () => {
    it('supports sequential navigation between steps with Next and Previous buttons', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 1 of 3: Place',
      );
      expect(screen.queryByTestId('field-report.wizard-prev')).not.toBeOnTheScreen();
      expect(screen.queryByTestId('field-report.step-4')).not.toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.wizard-next'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 2 of 3: What you saw',
      );
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.wizard-next'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 3 of 3: Send',
      );
      expect(screen.queryByTestId('field-report.wizard-next')).not.toBeOnTheScreen();
      expect(screen.getByTestId('field-report.finalize')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.wizard-prev'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 2 of 3: What you saw',
      );
    });

    it('puts location, address (province, town, barangay), farmer and area on the Place step', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.capture-gps')).toBeOnTheScreen();
      expect(screen.getByTestId('field-report.province-input')).toBeOnTheScreen();
      expect(screen.getByTestId('field-report.farmer-name-input')).toBeOnTheScreen();
      await openTypedNumbers();
      expect(screen.getByTestId('field-report.affected-area-input')).toBeOnTheScreen();
      // Province comes before town, town before barangay.
      const order = ['province-input', 'municipality-input', 'barangay-input'].map((id) =>
        JSON.stringify(screen.toJSON()).indexOf(`field-report.${id}`),
      );
      expect(order[0]).toBeGreaterThan(-1);
      expect(order[0]).toBeLessThan(order[1]);
      expect(order[1]).toBeLessThan(order[2]);
    });

    it('indicates incomplete steps on the step pills', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.step-1')).toHaveProp(
        'accessibilityLabel',
        'Step 1: Place (incomplete)',
      );
      expect(screen.getByTestId('field-report.step-2')).toHaveProp(
        'accessibilityLabel',
        'Step 2: What you saw',
      );
      expect(screen.getByTestId('field-report.step-3')).toHaveProp(
        'accessibilityLabel',
        'Step 3: Send (incomplete)',
      );
    });

    it('jumps directly to the owning step when tapping a missing item on Send', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.ready.farmer_or_farm_owner_name'));
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 1 of 3: Place',
      );
      expect(screen.getByTestId('field-report.farmer-name-input')).toBeOnTheScreen();
    });

    it('holds all 21 submission requirements inside disclosure on Send', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Show All requirements (21)'));
      });

      const disclosure = within(screen.getByTestId('field-report.all-requirements-disclosure'));
      expect(disclosure.getByText('Original scan image')).toBeOnTheScreen();
      expect(disclosure.getByText('Planter or farm reference')).toBeOnTheScreen();
      expect(disclosure.getByText('Report location')).toBeOnTheScreen();
      expect(disclosure.getByText('Observation time')).toBeOnTheScreen();
      expect(disclosure.getByText('Affected area (hectares)')).toBeOnTheScreen();
      expect(disclosure.getByText('Confirmed location')).toBeOnTheScreen();
    });

    it('lists only missing items on Send, with no count that contradicts the headline', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      const checklist = screen.getByTestId('field-report.ready-to-submit');
      expect(checklist).toHaveTextContent(/Still needed/);
      expect(checklist).not.toHaveTextContent(/Ready to/);
      expect(checklist).not.toHaveTextContent(/of 21/);
    });

    it('keeps field details folded on Send', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await goToStep(3);
      expect(screen.getByTestId('field-report.extras-disclosure')).toBeOnTheScreen();
      expect(screen.queryByTestId('field-report.more-details')).not.toBeOnTheScreen();
    });

    it('surfaces an attached boundary that is gone from this phone as a blocking requirement', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({ fieldSurveyClientUuid: 'survey-no-longer-saved' }),
      };

      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(3);

      const blocked = screen.getByTestId('field-report.ready.attached_boundary');
      expect(blocked).toHaveTextContent(/Plot boundary ready to send/);

      // Its fix lives with the area fields on the Place step.
      await act(async () => {
        fireEvent.press(blocked);
      });
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        'Step 1 of 3: Place',
      );
      expect(screen.getByTestId('field-report.survey-attached')).toHaveTextContent(
        /no longer saved on this phone/,
      );
    });

    it('never shows report UUIDs in the normal workflow (E11)', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByText(REPORT_ID)).not.toBeOnTheScreen();

      await goToStep(3);
      expect(screen.queryByText(REPORT_ID)).not.toBeOnTheScreen();
      expect(screen.queryByText('Report identifiers')).not.toBeOnTheScreen();
    });
  });

});
