import { resetFieldReportState, draft, expectFormValues, goToStep, keepDraft, mockCtx, mockDiscardDraft, mockFinalize, mockLookup, mockSave, openTypedNumbers } from '../../../test/fieldReportHarness';
import FieldReportScreen from '@/app/field-report';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { BackHandler, Platform } from 'react-native';
import { FARMER_LINK_COPY } from '@/constants/copy';
import { ToastProvider } from '@/components/ui/Toast';

describe('FieldReportScreen: navigation, exit and farmer link', () => {
  beforeEach(resetFieldReportState);

  describe('back navigation', () => {
    it('returns to the previous screen when the report was pushed onto navigation history', async () => {
      jest.mocked(router.canGoBack).mockReturnValue(true);
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Go back'));
      });

      expect(router.canGoBack).toHaveBeenCalled();
      expect(router.back).toHaveBeenCalledTimes(1);
      expect(router.dismissTo).not.toHaveBeenCalled();
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
    });

    it('returns home without dispatching an unhandled back action when history is empty', async () => {
      jest.mocked(router.canGoBack).mockReturnValue(false);
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Go back'));
      });

      expect(router.canGoBack).toHaveBeenCalled();
      expect(router.back).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });
  });


  describe('cancel and return home', () => {
    it('opens cancel dialog from header close button', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.header-close'));
      });

      expect(screen.getByTestId('field-report.cancel-dialog')).toBeOnTheScreen();
      expect(screen.getByText('Cancel field report?')).toBeOnTheScreen();
      expect(screen.getByText('Keep draft')).toBeOnTheScreen();
      expect(screen.getByText('Discard draft')).toBeOnTheScreen();
    });

    it('opens cancel dialog from on-screen Cancel Report button', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });

      expect(screen.getByTestId('field-report.cancel-dialog')).toBeOnTheScreen();
    });

    it('saves draft and routes home when Keep draft is chosen', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.cancel'));
      });

      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(mockDiscardDraft).not.toHaveBeenCalled();
      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });

    it('discards draft and routes home when Discard draft is chosen', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.confirm'));
      });

      expect(mockDiscardDraft).toHaveBeenCalledTimes(1);
      expect(mockDiscardDraft).toHaveBeenCalledWith({ alsoDeleteScan: false });
      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });

    it('also deletes the saved scan and photo only when the opt-in is ticked', async () => {
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.delete-scan'));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.cancel-dialog.confirm'));
      });

      expect(mockDiscardDraft).toHaveBeenCalledWith({ alsoDeleteScan: true });
    });

    it('displays visible confirmation toast when draft is saved with barangay only', async () => {
      mockCtx.draftState.data = draft({
        authoringState: 'draft',
        barangay: 'Wawa',
        farmerOrFarmOwnerName: null,
      });
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => undefined);

      await keepDraft();

      expect(mockSave).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('app-toast')).toBeOnTheScreen();
      expect(screen.getByTestId('app-toast')).toHaveTextContent('Draft saved');
    });

    it('hides the header close button when the report is finalized', async () => {
      mockCtx.draftState.data = draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
      });
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.header-close')).toBeNull();
    });
  });


  describe('finalized exit navigation', () => {
    const finalizedReport = () =>
      draft({
        authoringState: 'finalized',
        syncStatus: 'synced',
        submittedAt: '2026-08-10T03:00:00.000Z',
      });

    it('offers a Return Home action on the finalized view', async () => {
      mockCtx.draftState.data = finalizedReport();
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.getByTestId('field-report.return-home')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.return-home'));
      });

      expect(router.dismissTo).toHaveBeenCalledWith('/home');
    });

    it('routes home from the header back action on a finalized report', async () => {
      mockCtx.draftState.data = finalizedReport();
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByLabelText('Go back'));
      });

      expect(router.dismissTo).toHaveBeenCalledWith('/home');
      expect(router.back).not.toHaveBeenCalled();
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
    });

    it('routes home from the hardware back action on a finalized report', async () => {
      const platformOS = jest.replaceProperty(Platform, 'OS', 'android');
      const addEventListener = jest.spyOn(BackHandler, 'addEventListener');
      try {
        mockCtx.draftState.data = finalizedReport();
        await render(<FieldReportScreen />);
        await act(async () => undefined);

        const backPressCalls = addEventListener.mock.calls.filter(
          ([eventName]) => eventName === 'hardwareBackPress',
        );
        const handler = backPressCalls[backPressCalls.length - 1]?.[1];
        expect(handler).toBeDefined();

        let handled: boolean | null | undefined;
        await act(async () => {
          handled = handler?.({ timeStamp: 0, type: 'hardwareBackPress' });
        });

        expect(handled).toBe(true);
        expect(router.dismissTo).toHaveBeenCalledWith('/home');
      } finally {
        addEventListener.mockRestore();
        platformOS.restore();
      }
    });

    it('has no draft exit affordances on a finalized report', async () => {
      mockCtx.draftState.data = finalizedReport();
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      expect(screen.queryByTestId('field-report.header-close')).toBeNull();
      expect(screen.queryByTestId('field-report.cancel')).toBeNull();
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
    });

    it('suppresses the draft dialog and never discards when a report finalizes', async () => {
      const finalized = finalizedReport();
      mockFinalize.mockImplementationOnce(async () => {
        mockCtx.draftState.data = finalized;
        return finalized;
      });

      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await act(async () => undefined);

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.header-close'));
      });
      expect(screen.getByTestId('field-report.cancel-dialog')).toBeOnTheScreen();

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
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));
      });

      expect(mockFinalize).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('field-report.authoring-status')).toHaveTextContent(/Finalized/);
      expect(screen.queryByTestId('field-report.cancel-dialog')).not.toBeOnTheScreen();
      expect(mockDiscardDraft).not.toHaveBeenCalled();
    });
  });


  describe('Link a registered farmer', () => {
    const ANA = { uuid: '0b6f5a3e-4d6a-4a83-9f1e-3f6d2c1a9b10', name: 'Ana Reyes', barangay: 'Wawa' };
    const LINKED = {
      farmerUserUuid: ANA.uuid,
      farmerUserName: ANA.name,
      farmerUserBarangay: ANA.barangay,
    };

    beforeEach(() => {
      mockLookup.mockReset();
      mockLookup.mockResolvedValue([ANA]);
    });

    async function searchAndChoose(): Promise<void> {
      jest.useFakeTimers();
      try {
        await act(async () => {
          fireEvent.changeText(screen.getByTestId('field-report.farmer-link.search'), 'Ana');
        });
        await act(async () => {
          jest.advanceTimersByTime(500);
        });
      } finally {
        jest.useRealTimers();
      }
      await act(async () => {
        fireEvent.press(screen.getByTestId(`field-report.farmer-link.result.${ANA.uuid}`));
      });
    }

    it('sits beside the free-text farmer field and searches only the report barangay', async () => {
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ barangay: 'Wawa' }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      expect(screen.getByTestId('field-report.farmer-name-input')).toBeOnTheScreen();
      expect(screen.getByTestId('field-report.farmer-link')).toBeOnTheScreen();

      await searchAndChoose();
      expect(mockLookup).toHaveBeenCalledWith(
        expect.objectContaining({ barangay: 'Wawa', query: 'Ana', token: 'inspector-token' }),
      );
      expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
    });

    it('saves the chosen farmer and never overwrites the typed farmer name', async () => {
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ barangay: 'Wawa' }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
      });
      await searchAndChoose();
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('value', 'Maria Santos');
      await keepDraft();

      expect(mockSave).toHaveBeenCalledWith(
        expectFormValues({ barangay: 'Wawa', farmerOrFarmOwnerName: 'Maria Santos', ...LINKED }),
      );
    });

    it('removes the linked farmer and says so when the barangay is changed', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({ barangay: 'Wawa', farmerOrFarmOwnerName: 'Maria Santos', ...LINKED }),
      };
      await render(
        <ToastProvider>
          <FieldReportScreen />
        </ToastProvider>,
      );
      await goToStep(1);
      expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.barangay-input'));
      });
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.barangay-input-search'), 'Lumb');
      });
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Lumbangan'));
      });

      expect(screen.queryByTestId('field-report.farmer-link.chip')).not.toBeOnTheScreen();
      expect(screen.getByTestId('app-toast')).toHaveTextContent(
        FARMER_LINK_COPY.clearedOnBarangayChange(ANA.name),
      );
      // The typed name is the inspector's own words and stays.
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('value', 'Maria Santos');
    });

    it('sends no farmer fields when none was chosen', async () => {
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ barangay: 'Wawa' }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      await keepDraft();
      const saved = (mockSave.mock.calls[0] as unknown as [Record<string, unknown>])[0];
      expect(saved).not.toHaveProperty('farmerUserUuid');
    });

    it('restores a farmer kept in the draft and removes it with the chip', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({ barangay: 'Wawa', farmerOrFarmOwnerName: 'Maria Santos', ...LINKED }),
      };
      await render(<FieldReportScreen />);
      await goToStep(1);
      expect(screen.getByLabelText('Linked Farmer account: Ana Reyes, Wawa')).toBeOnTheScreen();

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.farmer-link.remove'));
      });
      await keepDraft();
      expect(mockSave).toHaveBeenCalledWith(
        expectFormValues({
          barangay: 'Wawa',
          farmerOrFarmOwnerName: 'Maria Santos',
          farmerUserUuid: null,
          farmerUserName: null,
          farmerUserBarangay: null,
        }),
      );
    });

    it('does not block finishing offline and keeps a farmer chosen while online', async () => {
      mockCtx.isOnline = false;
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ barangay: 'Wawa', ...LINKED }) };
      await render(<FieldReportScreen />);
      await goToStep(1);
      expect(screen.getByTestId('field-report.farmer-link.chip')).toBeOnTheScreen();
      await keepDraft();
      expect(mockSave).toHaveBeenCalledWith(expect.objectContaining(LINKED));
    });

    it('sends the farmer with finalize', async () => {
      mockFinalize.mockResolvedValueOnce(draft({ authoringState: 'finalized', syncStatus: 'pending' }));
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ barangay: 'Wawa', ...LINKED }) };
      await render(<FieldReportScreen />);
      await goToStep(3);
      await act(async () => {
        fireEvent.press(screen.getByLabelText('Finalize Field Report'));
      });
      await fireEvent.press(screen.getByTestId('field-report.confirm-finalize'));
      expect(mockFinalize).toHaveBeenCalledWith(expect.objectContaining(LINKED));
    });

    it('shows the chosen farmer on the review of a finished report', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({ authoringState: 'finalized', syncStatus: 'pending', barangay: 'Wawa', ...LINKED }),
      };
      await render(<FieldReportScreen />);
      expect(screen.getByText('Registered Farmer account')).toBeOnTheScreen();
      expect(screen.getByText('Ana Reyes, Wawa')).toBeOnTheScreen();
      expect(screen.queryByTestId('field-report.farmer-link-rejected')).not.toBeOnTheScreen();
    });

    it('shows a non-blocking note on the sent report when the server did not save the link', async () => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({
          authoringState: 'finalized',
          syncStatus: 'synced',
          barangay: 'Wawa',
          farmerLinkRejectedAt: '2026-08-10T04:00:02.000Z',
          ...LINKED,
        }),
      };
      await render(<FieldReportScreen />);
      expect(screen.getByTestId('field-report.farmer-link-rejected')).toHaveTextContent(
        'Report sent. Office needs to link the Farmer account.',
      );
    });

    it.each([
      ['rejected receipt', { farmerLinkStatus: 'rejected' as const }, 'field-report.farmer-link-rejected', 'Report sent. Office needs to link the Farmer account.'],
      ['linked receipt', { farmerLinkStatus: 'linked' as const }, 'field-report.farmer-link-linked', 'Report sent. Farmer account linked.'],
      ['not_requested receipt', { farmerLinkStatus: 'not_requested' as const }, 'field-report.farmer-link-unconfirmed', 'Report sent. We could not confirm the Farmer account link; the office can check it.'],
      ['missing receipt on this build', { farmerLinkReasonCode: 'receipt_missing' }, 'field-report.farmer-link-unconfirmed', 'Report sent. We could not confirm the Farmer account link; the office can check it.'],
      ['legacy report sent before receipts', { farmerLinkReasonCode: 'legacy_unrecorded' }, 'field-report.farmer-link-not-recorded', "Farmer account chosen on this phone. Link status wasn't recorded for reports sent before this update."],
    ])('shows the right state on a sent report for a %s', async (_name, receipt, testId, text) => {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({ authoringState: 'finalized', syncStatus: 'synced', barangay: 'Wawa', ...receipt, ...LINKED }),
      };
      await render(<FieldReportScreen />);
      expect(screen.getByTestId(testId)).toHaveTextContent(text);
      for (const other of ['rejected', 'linked', 'unconfirmed', 'not-recorded']) {
        if (`field-report.farmer-link-${other}` !== testId) {
          expect(screen.queryByTestId(`field-report.farmer-link-${other}`)).not.toBeOnTheScreen();
        }
      }
    });
  });

});
