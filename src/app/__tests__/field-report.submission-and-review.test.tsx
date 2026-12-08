import { resetFieldReportState, REPORT_ID, SCAN_ID, draft, expectFormValues, goToStep, keepDraft, mockCtx, mockDeleteFormCheckpoint, mockDiscardDraft, mockFinalize, mockReadFormCheckpoint, mockRefresh, mockRetryReport, mockSave, mockSyncNow, mockUseLocalSearchParams, mockWriteFormCheckpoint, openTypedNumbers } from '../../../test/fieldReportHarness';
import FieldReportScreen from '@/app/field-report';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { ToastProvider } from '@/components/ui/Toast';

describe('FieldReportScreen: submission, sync, review status and recovery', () => {
  beforeEach(resetFieldReportState);

  it('acknowledges local finalization without waiting for foreground synchronization (CAW-109)', async () => {
    mockSyncNow.mockReturnValueOnce(new Promise(() => undefined));
    const finalized = draft({
      authoringState: 'finalized',
      syncStatus: 'pending',
      submittedAt: '2026-08-10T03:00:00.000Z',
    });
    mockFinalize.mockResolvedValueOnce(finalized);

    await render(<FieldReportScreen />);
    await goToStep(1);
    await openTypedNumbers();
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.5');
    });
    await act(async () => {
      fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '30');
    });
    await goToStep(3);
    mockRefresh.mockClear();
    await fireEvent.press(screen.getByLabelText('Finalize Field Report'));
    await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));

    expect(mockSyncNow).toHaveBeenCalledWith('after-save');
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(screen.getByTestId('field-report.authoring-status')).toHaveTextContent(/Finalized · Waiting to send/);
    expect(screen.queryByTestId('field-report.confirm-finalize-dialog')).not.toBeOnTheScreen();
  });


  it('finalizes locally while offline without starting synchronization', async () => {
    mockCtx.isOnline = false;
    mockFinalize.mockResolvedValueOnce(
      draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    );

    await render(<FieldReportScreen />);

    await goToStep(3);
    expect(screen.queryByTestId('field-report.offline-finalize-block')).not.toBeOnTheScreen();
    expect(screen.getByLabelText('Finalize Field Report')).not.toBeDisabled();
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
      }),
    );
    expect(mockSyncNow).not.toHaveBeenCalled();
    expect(screen.getByTestId('field-report.authoring-status')).toHaveTextContent(/Finalized · Waiting to send/);
  });


  it('shows a visible Save draft button that keeps the draft; one status line says entries are kept on the phone', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByTestId('field-report.save-draft')).toBeOnTheScreen();
    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.save-draft'));
    });
    expect(mockSave).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText(/Drafts are not sent/)).toHaveLength(1);
    expect(screen.queryByTestId('field-report.authoring-status')).not.toBeOnTheScreen();
  });


  it('shows actionable submission issues while retaining Draft status', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({ farmerOrFarmOwnerName: 'Maria Santos' }),
      saved: true,
      submissionIssues: ['barangay', 'final_coordinates', 'location_source'],
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(3);
    expect(screen.getByTestId('field-report.submission-issues')).toHaveTextContent(
      /Barangay.*Report location.*Location added.*latest entries were saved/s,
    );
  });


  it('shows the same report as finalized and pending without editable actions', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        barangay: 'Lumbangan',
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        finalLatitude: 14.0667,
        finalLongitude: 120.6319,
        gpsAccuracy: 4.2,
        locationSource: 'gps',
        submittedAt: '2026-08-10T03:00:00.000Z',
        syncStatus: 'pending',
      }),
    };

    const view = await render(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.getByText('Finalized · Waiting to send')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'This report is finalized and saved on this device. Status: Waiting to send.',
      ),
    ).toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.finalize')).not.toBeOnTheScreen();
    expect(screen.getByText('Location added · about ±4 m')).toBeOnTheScreen();
    expect(screen.getByText('0.5 ha')).toBeOnTheScreen();
    expect(screen.getByText('30%')).toBeOnTheScreen();

    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: { ...mockCtx.draftState.data!, syncStatus: 'synced' },
    };
    await view.rerender(<FieldReportScreen />);
    expect(
      screen.getByText(
        'This report is finalized and saved on this device. Status: Sent to office.',
      ),
    ).toBeOnTheScreen();
  });


  it('keeps delivery and authority review separate and renders cached feedback', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        remoteId: 'remote-report-1',
        submittedAt: '2026-08-10T03:00:00.000Z',
        authorityReview: {
          rawStatus: 'verified_by_staff',
          statusKind: 'verified_by_staff',
          statusLabel: 'Verified by staff',
          referenceCode: 'CG-100',
          feedback: {
            authorLabel: 'Authority staff',
            message: 'Please inspect the affected area.',
            updatedAt: '2026-08-13T12:00:00.000Z',
          },
          reviewedAt: '2026-08-13T12:00:00.000Z',
          statusUpdatedAt: '2026-08-13T12:00:00.000Z',
          fetchedAt: '2026-08-13T12:01:00.000Z',
        },
      }),
    };

    const view = await render(<FieldReportScreen />);

    expect(screen.getByTestId('field-report.submission-section')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.authority-review-section')).toBeOnTheScreen();
    expect(screen.getByText('Verified by staff')).toBeOnTheScreen();
    expect(screen.getByText('Please inspect the affected area.')).toBeOnTheScreen();
    expect(screen.getByText(/Authority staff · Updated/)).toBeOnTheScreen();
    expect(screen.getAllByText('CG-100').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText('Refresh authority review status')).toBeOnTheScreen();

    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: { ...mockCtx.draftState.data!, syncStatus: 'pending', authorityReview: null },
    };
    await view.rerender(<FieldReportScreen />);
    expect(screen.queryByTestId('field-report.authority-review-section')).not.toBeOnTheScreen();
    expect(screen.getByText('Finalized · Waiting to send')).toBeOnTheScreen();
  });


  it('keeps cached authority feedback visible when refresh fails', async () => {
    mockCtx.authorityError = 'Couldn’t refresh—showing the last update.';
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        remoteId: 'remote-report-1',
        submittedAt: '2026-08-10T03:00:00.000Z',
        authorityReview: {
          rawStatus: 'for_field_validation',
          statusKind: 'for_field_validation',
          statusLabel: 'Field validation needed',
          referenceCode: null,
          feedback: {
            authorLabel: 'Authority staff',
            message: 'Cached feedback remains available offline.',
            updatedAt: '2026-08-13T12:00:00.000Z',
          },
          reviewedAt: '2026-08-13T12:00:00.000Z',
          statusUpdatedAt: '2026-08-13T12:00:00.000Z',
          fetchedAt: '2026-08-13T12:01:00.000Z',
        },
      }),
    };

    await render(<FieldReportScreen />);

    expect(screen.getByText('Cached feedback remains available offline.')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.authority-refresh-error')).toHaveTextContent(
      'Couldn’t refresh—showing the last update.',
    );
  });


  it('shows a neutral unavailable state without inventing authority status', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        remoteId: 'remote-report-1',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);

    expect(screen.getByTestId('field-report.authority-status-unavailable')).toHaveTextContent(
      'Office review status is unavailable for this sent report.',
    );
    expect(screen.queryByText('Under review')).not.toBeOnTheScreen();
  });


  it('manually retries using Field Report identity', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'failed',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    };

    await render(<FieldReportScreen />);
    await fireEvent.press(screen.getByLabelText('Send Field Report'));

    expect(mockRetryReport).toHaveBeenCalledWith(REPORT_ID);
    expect(mockRefresh).toHaveBeenCalled();
  });


  it('recovers the retry action and surfaces a local retry failure', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'failed',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    };
    mockRetryReport.mockRejectedValueOnce(new Error('storage unavailable'));

    await render(<FieldReportScreen />);
    await fireEvent.press(screen.getByLabelText('Send Field Report'));

    expect(screen.getByTestId('field-report.retry-error')).toHaveTextContent(
      'The saved record could not be updated. Please try again.',
    );
    expect(screen.getByLabelText('Send Field Report')).toBeEnabled();
  });


  it('reopens persisted partial values under the same report identity', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        farmerOrFarmOwnerName: 'Maria Santos',
        affectedAreaHectares: 0.5,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 30,
        affectedPortionMeasurement: 'measured',
        updatedAt: '2026-08-10T01:05:00.000Z',
      }),
      saved: true,
    };

    await render(<FieldReportScreen />);

    await act(async () => undefined);

    await goToStep(1);
    expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
      'value',
      'Maria Santos',
    );
    await openTypedNumbers();
    expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp(
      'value',
      '0.5',
    );
    expect(screen.getByTestId('field-report.affected-portion-input')).toHaveProp(
      'value',
      '30',
    );
    // One status line tells the inspector entries are kept on the phone.
    expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
      /on this device/,
    );
  });


  it('opens the optional details as a sheet route and keeps the Draft save path', async () => {
    await render(<FieldReportScreen />);

    await goToStep(3);
    // Extras are folded on the Send step until opened.
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Show More you can add'));
    });
    await act(async () => {
      fireEvent.press(screen.getByLabelText('Show More field details'));
    });

    // F6: the optional details open as a native sheet route carrying the
    // current values; the review step keeps no inline fields.
    expect(router.push).toHaveBeenCalledWith({
      params: {
        caneClass: '',
        cropAge: '',
        notes: '',
        scanRecordId: SCAN_ID,
        variety: '',
      },
      pathname: '/field-report-details',
    });
    expect(screen.queryByTestId('field-report.variety-input')).toBeNull();
  });


  it('applies optional details returned from the sheet into the Draft save', async () => {
    mockUseLocalSearchParams.mockReturnValue({
      caneClass: 'Plant cane',
      cropAge: '~3 months',
      detailsSaved: '1',
      notes: 'Near the river',
      scanRecordId: SCAN_ID,
      variety: 'Phil 2000',
    });
    await render(<FieldReportScreen />);

    await goToStep(3);
    await keepDraft();

    expect(mockSave).toHaveBeenCalledWith(
      expectFormValues({
        caneClass: 'Plant cane',
        cropAge: '~3 months',
        fieldNotes: 'Near the river',
        sugarcaneVariety: 'Phil 2000',
      }),
    );
  });
  it('lists every real blocker in one Ready to submit checklist', async () => {
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        affectedAreaMeasurementExplicit: true,
        affectedPortionMeasurementExplicit: true,
        barangay: null,
        farmerOrFarmOwnerName: null,
        finalLatitude: null,
        finalLongitude: null,
        gpsAccuracy: null,
        locationSource: null,
        locationUnavailableReason: null,
      }),
    };

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(3);
    const checklist = screen.getByTestId('field-report.ready-to-submit');
    expect(checklist).toHaveTextContent(/Still needed/);
    expect(checklist).not.toHaveTextContent(/Ready to send/);
    expect(checklist).not.toHaveTextContent(/requirements still block finalizing/);
    expect(screen.getByTestId('field-report.ready.farmer_or_farm_owner_name')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.ready.barangay')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.ready.final_coordinates')).toBeOnTheScreen();
    // D-01 removes the measurement blockers once they are explicitly declared.
    expect(screen.queryByTestId('field-report.ready.affected_area_hectares')).not.toBeOnTheScreen();
    expect(screen.queryByTestId('field-report.ready.affected_portion_percent')).not.toBeOnTheScreen();
  });


  describe('result-based confirmations and recovery (M01, M02, M04, M13)', () => {
    it('keeps the form and names the offending step when Keep draft input is invalid', async () => {
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await goToStep(1);
      await openTypedNumbers();
      await act(async () => {
        fireEvent.changeText(
          screen.getByTestId('field-report.affected-area-input'),
          'not-a-number',
        );
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.cancel'));
      });

      expect(mockSave).not.toHaveBeenCalled();
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        /Step 1 of 3: Place/,
      );
      expect(screen.getByText(/fix the highlighted field first/i)).toBeOnTheScreen();
    });

    it('does not announce Draft saved or exit when the storage write returns null', async () => {
      mockSave.mockResolvedValueOnce(null as never);
      mockCtx.lastOperationError =
        'The saved record could not be updated. Please try again.';

      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await keepDraft();

      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('app-toast')).toHaveTextContent(
        'The saved record could not be updated. Please try again.',
      );
      expect(screen.queryByText('Draft saved')).not.toBeOnTheScreen();
    });

    it('does not claim a discard when deleting the draft fails', async () => {
      mockDiscardDraft.mockResolvedValueOnce(false);

      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.confirm'));
      });

      expect(mockDiscardDraft).toHaveBeenCalledTimes(1);
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(screen.getByText(/Could not discard the draft/i)).toBeOnTheScreen();
    });

    it('never reports Sent to office for another report’s success', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({
          authoringState: 'finalized',
          lastSyncErrorCode: 'API_VALIDATION_FAILED',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'pending',
        }),
      };
      mockRetryReport.mockResolvedValueOnce({
        attempted: 2,
        authRequired: false,
        failed: 1,
        haltReason: 'transient-blocker',
        results: [
          { remoteId: 'remote-other', reportId: 'another-report', status: 'synced' },
          {
            error: {
              code: 'API_VALIDATION_FAILED',
              detail: 'affected_area_hectares: Enter a number.',
              message: 'invalid',
              retryable: false,
            },
            reportId: REPORT_ID,
            status: 'failed',
          },
        ],
        source: 'manual',
        synced: 1,
      });

      await render(<FieldReportScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.retry-sync'));
      });

      expect(screen.getByTestId('field-report.retry-outcome')).toHaveTextContent(
        /needs attention/,
      );
      expect(screen.getByTestId('field-report.retry-detail')).toHaveTextContent(
        /affected_area_hectares: Enter a number./,
      );
      expect(screen.queryByText('Sent to office')).not.toBeOnTheScreen();
    });

    it('confirms Sent to office only when the target report is synced', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({
          authoringState: 'finalized',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'failed',
        }),
      };
      mockRetryReport.mockResolvedValueOnce({
        attempted: 1,
        authRequired: false,
        failed: 0,
        haltReason: 'empty',
        results: [
          { remoteId: 'remote-target', reportId: REPORT_ID, status: 'synced' },
        ],
        source: 'manual',
        synced: 1,
      });

      await render(<FieldReportScreen />);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.retry-sync'));
      });

      expect(screen.getByTestId('field-report.retry-outcome')).toHaveTextContent(
        'Sent to office',
      );
    });

    it('offers a support handoff instead of a blind resend for a permanent failure', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({
          authoringState: 'finalized',
          lastSyncErrorCode: 'API_VALIDATION_FAILED',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'failed',
        }),
      };

      await render(<FieldReportScreen />);

      const card = screen.getByTestId('field-report.needs-attention');
      expect(card).toHaveTextContent(/Needs office attention/);
      expect(card).toHaveTextContent(/Sending the identical report again cannot fix/i);
      expect(screen.getByTestId('field-report.support-reference')).toHaveTextContent(
        new RegExp(REPORT_ID),
      );
      expect(screen.queryByTestId('field-report.retry-sync')).not.toBeOnTheScreen();
      expect(
        screen.getByLabelText('Share the support reference (no photo or personal details)'),
      ).toBeOnTheScreen();
    });

    it('keeps an honest retry action for a transient failure', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({
          authoringState: 'finalized',
          lastSyncErrorCode: 'NETWORK_REQUEST_FAILED',
          submittedAt: '2026-08-10T03:00:00.000Z',
          syncStatus: 'failed',
        }),
      };

      await render(<FieldReportScreen />);

      expect(screen.getByTestId('field-report.needs-attention')).toHaveTextContent(
        /Waiting to send/,
      );
      expect(screen.getByLabelText('Try sending this Field Report again')).toBeOnTheScreen();
    });

    it('restores unsaved form inputs from the owner checkpoint', async () => {
      mockReadFormCheckpoint.mockReturnValue({
        checkpoint: {
          affectedAreaChoice: 'measured',
          affectedAreaText: '0.75',
          affectedPortionChoice: 'not_measured',
          affectedPortionText: '',
          barangay: 'Wawa',
          caneClass: 'Plant cane',
          cropAge: '~4 months',
          farmerName: 'Restored Farmer',
          mismatchReported: null,
          municipality: 'Nasugbu',
          notes: 'Note kept',
          province: 'Batangas',
          reporterObservationText: '',
          reporterSuspectedCondition: '',
          savedAt: '2026-10-23T08:00:00.000Z',
          step: 1,
          variety: 'Phil 2000',
        },
        updatedAt: '2026-10-23T08:00:00.000Z',
      });

      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.wizard-step-title')).toHaveTextContent(
        /Step 1 of 3: Place/,
      );
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp(
        'value',
        'Restored Farmer',
      );
      await openTypedNumbers();
      expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp(
        'value',
        '0.75',
      );
      expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
        /saved on this device/i,
      );
    });

    it('does not write a checkpoint for a Draft the inspector has not edited', async () => {
      jest.useFakeTimers();
      try {
        await render(<FieldReportScreen />);
        await act(async () => {
          jest.advanceTimersByTime(800);
        });

        expect(mockWriteFormCheckpoint).not.toHaveBeenCalled();
        expect(
          screen.getByTestId('field-report.form-draft-status'),
        ).not.toHaveTextContent(/Unsaved entries saved on this device/);
      } finally {
        jest.useRealTimers();
      }
    });

    it('checkpoints edits as the inspector types and clears it after an explicit save', async () => {
      jest.useFakeTimers();
      try {
        await render(<FieldReportScreen />);
        await goToStep(1);
        await act(async () => {
          fireEvent.changeText(
            screen.getByTestId('field-report.farmer-name-input'),
            'Maria Santos',
          );
        });
        await act(async () => {
          jest.advanceTimersByTime(800);
        });

        expect(mockWriteFormCheckpoint).toHaveBeenCalledWith(
          expect.anything(),
          'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
          REPORT_ID,
          expect.objectContaining({
            farmerName: 'Maria Santos',
            step: 1,
          }),
        );
        expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
          /saved on this device/i,
        );

        await keepDraft();
        expect(mockDeleteFormCheckpoint).toHaveBeenCalledWith(
          expect.anything(),
          'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
          REPORT_ID,
        );

        mockWriteFormCheckpoint.mockClear();
        await act(async () => {
          jest.advanceTimersByTime(800);
        });
        expect(mockWriteFormCheckpoint).not.toHaveBeenCalled();
      } finally {
        jest.useRealTimers();
      }
    });

    it('flushes the pending checkpoint on unmount before the debounce fires', async () => {
      jest.useFakeTimers();
      try {
        const view = await render(<FieldReportScreen />);
        await goToStep(1);
        await act(async () => {
          fireEvent.changeText(
            screen.getByTestId('field-report.farmer-name-input'),
            'Maria Santos',
          );
        });
        mockWriteFormCheckpoint.mockClear();

        await act(async () => {
          view.unmount();
        });

        expect(mockWriteFormCheckpoint).toHaveBeenCalledTimes(1);
        expect(mockWriteFormCheckpoint).toHaveBeenCalledWith(
          expect.anything(),
          'a66e3cc9-6c21-4c66-98e2-f63eb0b2ff17',
          REPORT_ID,
          expect.objectContaining({ farmerName: 'Maria Santos', step: 1 }),
        );
      } finally {
        jest.useRealTimers();
      }
    });

    it('reports an unsuccessful checkpoint instead of claiming it was saved', async () => {
      jest.useFakeTimers();
      mockWriteFormCheckpoint.mockRejectedValueOnce(new Error('disk full'));
      try {
        await render(<FieldReportScreen />);
        await goToStep(1);
        await act(async () => {
          fireEvent.changeText(
            screen.getByTestId('field-report.farmer-name-input'),
            'Maria Santos',
          );
        });
        await act(async () => {
          jest.advanceTimersByTime(800);
        });

        expect(screen.getByTestId('field-report.form-draft-status')).toHaveTextContent(
          /Not saved on this device/,
        );
      } finally {
        jest.useRealTimers();
      }
    });
  });

});
