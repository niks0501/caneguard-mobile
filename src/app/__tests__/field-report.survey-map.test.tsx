import { resetFieldReportState, AFFECTED_HALF, AFFECTED_QUARTER, FormValues, SURVEY_PLOT, attachSurvey, corner, draft, expectFormValues, expectReadouts, goToStep, installFocusHarness, keepDraft, mockCtx, mockFinalize, mockReadFormCheckpoint, mockSave, mockSyncNow, mockWriteFormCheckpoint, openTypedNumbers, possibleRecentMatch, surveyRow } from '../../../test/fieldReportHarness';
import FieldReportScreen from '@/app/field-report';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { FIELD_SURVEY_COPY } from '@/constants/copy';
import { buildWholePlotAffectedArea, subdividePlot } from '@/features/surveys/domain/plotSubdivision';
import { clearReplacedReportSurveys, recordReplacedReportSurvey } from '@/features/surveys/services/reportSurveyHandoff';
import type { SurveyWaypoint } from '@/features/surveys/domain/fieldSurvey';

describe('FieldReportScreen: attached survey map and measurements', () => {
  beforeEach(resetFieldReportState);

  it('shows a possible recent match without blocking a new submission', async () => {
    mockCtx.possibleRecentMatchState = {
      match: possibleRecentMatch,
      unavailable: false,
      loading: false,
    };
    mockFinalize.mockResolvedValueOnce(
      draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
        submittedAt: '2026-08-10T03:00:00.000Z',
      }),
    );

    await render(<FieldReportScreen />);
    await act(async () => undefined);

    await goToStep(3);
    expect(screen.getByTestId('field-report.possible-match-warning')).toHaveTextContent(
      /Possible recent match.*only a possible match, not a duplicate decision/s,
    );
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
    expect(mockSyncNow).toHaveBeenCalledWith('after-save');
  });


  it('keeps survey attach controls off a finalized report', async () => {
    mockCtx.savedSurveys = [
      {
        clientUuid: 'survey-2',
        districtCode: 'D1',
        waypointsJson: JSON.stringify([
          { latitude: 14, longitude: 121, accuracyMeters: null, capturedAt: '2026-01-01T00:00:00.000Z', source: 'map' },
          { latitude: 14, longitude: 121.0021, accuracyMeters: null, capturedAt: '2026-01-01T00:00:01.000Z', source: 'map' },
          { latitude: 14.001, longitude: 121.0021, accuracyMeters: null, capturedAt: '2026-01-01T00:00:02.000Z', source: 'map' },
          { latitude: 14.001, longitude: 121, accuracyMeters: null, capturedAt: '2026-01-01T00:00:03.000Z', source: 'map' },
        ]),
        status: 'synced',
      },
    ];
    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({ fieldSurveyClientUuid: 'survey-1' }),
    };

    const view = await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);

    // Baseline on the Place step: on a Draft the controls are live, so the
    // absence below cannot be a card that never rendered.
    expect(screen.getByTestId('field-report.survey-card')).toBeOnTheScreen();
    expect(screen.getByTestId('field-report.survey-open')).toBeEnabled();
    expect(screen.getByTestId('field-report.survey-remove')).toBeEnabled();

    mockCtx.draftState = {
      ...mockCtx.draftState,
      data: draft({
        authoringState: 'finalized',
        syncStatus: 'pending',
        fieldSurveyClientUuid: 'survey-1',
      }),
    };
    await view.rerender(<FieldReportScreen />);
    await act(async () => undefined);

    expect(screen.queryByTestId('field-report.survey-card')).toBeNull();
    expect(screen.queryByTestId('field-report.survey-attach.survey-2')).toBeNull();
    expect(screen.queryByTestId('field-report.survey-remove')).toBeNull();
  });


  it('fills plot, affected area and percent separately from the map when the inspector comes back', async () => {
    const React = jest.requireActual<typeof import('react')>('react');
    const expoRouter = jest.requireMock('expo-router') as { useFocusEffect: (callback: () => void | (() => void)) => void };
    const screens = new Set<{ blur: () => void; focus: () => void }>();
    const focusSpy = jest.spyOn(expoRouter, 'useFocusEffect').mockImplementation((callback) => {
      React.useEffect(() => {
        let cleanup = callback();
        const entry = {
          blur: () => { if (typeof cleanup === 'function') cleanup(); cleanup = undefined; },
          focus: () => { cleanup = callback(); },
        };
        screens.add(entry);
        return () => { screens.delete(entry); if (typeof cleanup === 'function') cleanup(); };
      }, [callback]);
    });
    try {
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-open'));
      });

      // The inspector draws a ~1.2 ha plot with a quarter of it affected, then returns. The report was
      // linked to the new map before leaving, so its draft now holds that link.
      mockCtx.foundSurvey = surveyRow({ clientUuid: 'new-map-uuid', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) });
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ fieldSurveyClientUuid: 'new-map-uuid' }) };
      await view.rerender(<FieldReportScreen />);
      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });
      await act(async () => undefined);

      // Plot, affected ground and share stay separate: the plot is never written into the affected area.
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: expect.closeTo(0.3, 1),
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 25,
        plotAreaHectares: expect.closeTo(1.2, 1),
        plotAreaMeasurement: 'measured',
      }));
    } finally {
      focusSpy.mockRestore();
    }
  });


  it('unlinks a new map the inspector left without drawing a point', async () => {
    const React = jest.requireActual<typeof import('react')>('react');
    const expoRouter = jest.requireMock('expo-router') as { useFocusEffect: (callback: () => void | (() => void)) => void };
    const screens = new Set<{ blur: () => void; focus: () => void }>();
    const focusSpy = jest.spyOn(expoRouter, 'useFocusEffect').mockImplementation((callback) => {
      React.useEffect(() => {
        let cleanup = callback();
        const entry = {
          blur: () => { if (typeof cleanup === 'function') cleanup(); cleanup = undefined; },
          focus: () => { cleanup = callback(); },
        };
        screens.add(entry);
        return () => { screens.delete(entry); if (typeof cleanup === 'function') cleanup(); };
      }, [callback]);
    });
    try {
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-open'));
      });
      // The saved link is what the report now holds while the map is open.
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ fieldSurveyClientUuid: 'new-map-uuid' }) };
      await view.rerender(<FieldReportScreen />);
      mockSave.mockClear();

      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });

      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: null });
    } finally {
      focusSpy.mockRestore();
    }
  });


  it('re-links and fills plot and affected area when a locked whole-plot map transitions to a new affected-area draft', async () => {
    clearReplacedReportSurveys();
    const React = jest.requireActual<typeof import('react')>('react');
    const expoRouter = jest.requireMock('expo-router') as { useFocusEffect: (callback: () => void | (() => void)) => void };
    const screens = new Set<{ blur: () => void; focus: () => void }>();
    const focusSpy = jest.spyOn(expoRouter, 'useFocusEffect').mockImplementation((callback) => {
      React.useEffect(() => {
        let cleanup = callback();
        const entry = {
          blur: () => { if (typeof cleanup === 'function') cleanup(); cleanup = undefined; },
          focus: () => { cleanup = callback(); },
        };
        screens.add(entry);
        return () => { screens.delete(entry); if (typeof cleanup === 'function') cleanup(); };
      }, [callback]);
    });
    try {
      mockCtx.draftState = {
        ...mockCtx.draftState,
        data: draft({ fieldSurveyClientUuid: 'sent-plot-uuid' }),
      };
      const corner = (latitude: number, longitude: number) => ({ latitude, longitude, accuracyMeters: null, capturedAt: '2026-10-05T09:00:00.000Z', source: 'map' });
      const sentPlot = {
        clientUuid: 'sent-plot-uuid',
        status: 'synced',
        districtCode: 'D1',
        remoteId: 'remote-42',
        lastSyncErrorCode: null,
        capturedAt: '2026-10-05T09:00:00.000Z',
        waypointsJson: JSON.stringify([corner(14, 120), corner(14, 120.001), corner(14.001, 120.001), corner(14.001, 120)]),
        affectedAreaPolygonsJson: '[]',
        affectedAreaWaypointsJson: '[]',
        activeAffectedWaypointsJson: '[]',
      };
      mockCtx.savedSurveys = [sentPlot];
      mockCtx.foundSurvey = sentPlot;

      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-open'));
      });
      mockSave.mockClear();

      // Field Survey transitioned the locked plot into a new draft with a closed affected area.
      recordReplacedReportSurvey('sent-plot-uuid', 'replacement-draft-uuid');
      mockCtx.foundSurvey = {
        clientUuid: 'replacement-draft-uuid',
        status: 'draft',
        districtCode: 'D1',
        remoteId: null,
        outlineFromRemoteId: 'remote-42',
        lastSyncErrorCode: null,
        capturedAt: '2026-10-05T09:10:00.000Z',
        waypointsJson: JSON.stringify([corner(14, 120), corner(14, 120.001), corner(14.001, 120.001), corner(14.001, 120)]),
        affectedAreaPolygonsJson: JSON.stringify([{ type: 'Polygon', coordinates: [[[120, 14], [120.0005, 14], [120.0005, 14.0005], [120, 14.0005], [120, 14]]] }]),
        affectedAreaWaypointsJson: '[]',
        activeAffectedWaypointsJson: '[]',
      };

      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });

      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: 'replacement-draft-uuid' });
      // The report now links the replacement draft.
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ fieldSurveyClientUuid: 'replacement-draft-uuid' }) };
      await act(async () => { screens.forEach((entry) => entry.blur()); });
      await act(async () => { screens.forEach((entry) => entry.focus()); });
      await act(async () => undefined);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
    } finally {
      clearReplacedReportSurveys();
      focusSpy.mockRestore();
    }
  });


  it('offers measuring on the map inside the Place step and links the new map first', async () => {
    await render(<FieldReportScreen />);
    await act(async () => undefined);
    await goToStep(1);

    await act(async () => {
      fireEvent.press(screen.getByTestId('field-report.survey-open'));
    });

    // The new map's identity is saved on the report before the map opens.
    expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: 'new-map-uuid' });
    expect(router.push).toHaveBeenCalledWith({
      pathname: '/field-survey',
      params: { surveyId: 'new-map-uuid', forReport: '1', reportId: '7ea3e6f0-b893-4fd3-b414-0b797e62ec8e' },
    });
  });


  describe('measurements taken from the attached map (no stale values)', () => {
    let harness: ReturnType<typeof installFocusHarness>;
    beforeEach(() => { harness = installFocusHarness(); });
    afterEach(() => harness.restore());

    // (1) Resizing the affected polygons while away updates hectares and percent on return.
    it('updates the affected hectares and percent when the map was resized', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      mockCtx.foundSurvey = surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_HALF]), updatedAt: '2026-10-05T10:00:00.000Z' });
      await harness.refocus();
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.6 ha$/, portion: '50%' });

      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: expect.closeTo(0.6, 1),
        affectedPortionPercent: 50,
      }));
    });

    // (2) Deleting every affected polygon resets both figures to not measured, never to 0 or the old values.
    it('resets hectares and percent to not measured when every affected area was deleted', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      mockCtx.foundSurvey = surveyRow({ updatedAt: '2026-10-05T10:00:00.000Z' });
      await harness.refocus();
      expectReadouts({ plot: /^1\.2 ha$/, affected: FIELD_SURVEY_COPY.notMeasured, portion: FIELD_SURVEY_COPY.notMeasured });

      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        affectedPortionMeasurement: 'not_measured',
        plotAreaHectares: expect.closeTo(1.2, 1),
      }));
    });

    // (3) An unclosed or invalid shape clears the derived values and blocks finalize.
    it('clears the derived values and blocks finalize when the map was edited into an unfinished shape', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      mockCtx.foundSurvey = surveyRow({
        affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]),
        activeAffectedWaypointsJson: JSON.stringify([corner(14.0002, 120.0002)]),
        updatedAt: '2026-10-05T10:00:00.000Z',
      });
      await harness.refocus();
      expect(screen.queryByTestId('field-report.survey-readouts')).toBeNull();
      expect(screen.getByTestId('field-report.survey-attached')).toHaveTextContent(FIELD_SURVEY_COPY.linkAreaOpen);

      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        affectedPortionPercent: null,
        plotAreaHectares: null,
        plotAreaMeasurement: 'not_measured',
      }));
      await goToStep(3);
      expect(screen.getByTestId('field-report.ready.attached_boundary')).toBeOnTheScreen();
    });

    // (4) Attaching a saved survey fills plot, affected ground and percent.
    it('fills plot, affected area and percent when a saved map is attached', async () => {
      mockCtx.savedSurveys = [surveyRow({ status: 'synced', remoteId: 'remote-1', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) })];
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      await act(async () => {
        fireEvent.press(screen.getByLabelText(`Show ${FIELD_SURVEY_COPY.linkSavedTitle}`));
      });
      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-attach.survey-1'));
      });
      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: 'survey-1' });

      attachSurvey(surveyRow({ status: 'synced', remoteId: 'remote-1', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await view.rerender(<FieldReportScreen />);
      await harness.refocus();
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: expect.closeTo(0.3, 1),
        affectedPortionPercent: 25,
        plotAreaHectares: expect.closeTo(1.2, 1),
        fieldSurveyClientUuid: 'survey-1',
      }));
    });

    // (5) Detaching removes exactly the figures the map supplied.
    it('clears the figures that came from the map when it is detached', async () => {
      attachSurvey(surveyRow({ affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      const view = await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      await act(async () => {
        fireEvent.press(screen.getByTestId('field-report.survey-remove'));
      });
      expect(mockSave).toHaveBeenCalledWith({ fieldSurveyClientUuid: null });
      mockCtx.foundSurvey = null;
      mockCtx.draftState = { ...mockCtx.draftState, data: draft({ fieldSurveyClientUuid: null }) };
      await view.rerender(<FieldReportScreen />);
      await harness.refocus();

      expect(screen.queryByTestId('field-report.survey-readouts')).toBeNull();
      await openTypedNumbers();
      expect(screen.getByTestId('field-report.affected-area-input')).toHaveProp('value', '');
      expect(screen.getByTestId('field-report.affected-portion-input')).toHaveProp('value', '');
      mockSave.mockClear();
      await keepDraft();
      const saved = (mockSave.mock.calls.at(-1) as unknown[])[0] as FormValues;
      expect(saved).toMatchObject({ affectedAreaHectares: null, affectedAreaMeasurement: 'not_measured', affectedPortionPercent: null });
      expect(saved).not.toHaveProperty('plotAreaHectares');
    });

    // Intent: numbers typed by hand with no map keep working exactly as before.
    it('keeps numbers typed without a map', async () => {
      await render(<FieldReportScreen />);
      await goToStep(1);
      await openTypedNumbers();
      await act(async () => {
        fireEvent.changeText(screen.getByTestId('field-report.affected-area-input'), '0.8');
        fireEvent.changeText(screen.getByTestId('field-report.affected-portion-input'), '40');
      });
      await keepDraft();
      const saved = (mockSave.mock.calls.at(-1) as unknown[])[0] as FormValues;
      expect(saved).toMatchObject({ affectedAreaHectares: 0.8, affectedPortionPercent: 40, affectedAreaMeasurement: 'measured' });
      expect(saved).not.toHaveProperty('plotAreaHectares');
    });

    // (6) A map edited elsewhere (My Boundaries) re-syncs the report when this screen is focused again.
    it('re-syncs from a map edited elsewhere when the report screen is focused again', async () => {
      attachSurvey(surveyRow({ status: 'draft', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });

      // Edited from My Boundaries: a different plot shape and no affected area, so every figure moves.
      mockCtx.foundSurvey = surveyRow({
        waypointsJson: JSON.stringify([corner(14, 120), corner(14, 120.002), corner(14.001, 120.002), corner(14.001, 120)]),
        updatedAt: '2026-10-06T08:00:00.000Z',
      });
      await harness.refocus();
      expectReadouts({ plot: /^2\.39 ha$/, affected: FIELD_SURVEY_COPY.notMeasured, portion: FIELD_SURVEY_COPY.notMeasured });
    });

    // (7) A stale checkpoint cannot restore numbers from an earlier map revision.
    it('does not restore checkpoint numbers taken from an older map revision', async () => {
      attachSurvey(surveyRow({ updatedAt: '2026-10-05T10:00:00.000Z', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
      mockReadFormCheckpoint.mockReturnValue({
        checkpoint: {
          affectedAreaChoice: 'measured',
          affectedAreaText: '9.5',
          affectedPortionChoice: 'measured',
          affectedPortionText: '88',
          barangay: 'Wawa',
          caneClass: '',
          cropAge: '',
          farmerName: 'Restored Farmer',
          mismatchReported: null,
          municipality: 'Nasugbu',
          notes: '',
          province: 'Batangas',
          reporterObservationText: '',
          reporterSuspectedCondition: '',
          savedAt: '2026-10-05T09:30:00.000Z',
          step: 1,
          surveyRevision: 'survey-1@2026-10-05T09:00:00.000Z',
          variety: '',
        },
        updatedAt: '2026-10-05T09:30:00.000Z',
      });
      await render(<FieldReportScreen />);
      await act(async () => undefined);

      // Other fields still restore; the old numbers do not.
      expect(screen.getByTestId('field-report.farmer-name-input')).toHaveProp('value', 'Restored Farmer');
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.3 ha$/, portion: '25%' });
      await keepDraft();
      const saved = (mockSave.mock.calls.at(-1) as unknown[])[0] as FormValues;
      expect(saved.affectedAreaHectares).not.toBe(9.5);
      expect(saved.affectedPortionPercent).toBe(25);
    });

    it('writes the map revision into the checkpoint so a later change is noticed', async () => {
      jest.useFakeTimers();
      try {
        attachSurvey(surveyRow({ updatedAt: '2026-10-05T10:00:00.000Z', affectedAreaPolygonsJson: JSON.stringify([AFFECTED_QUARTER]) }));
        await render(<FieldReportScreen />);
        await act(async () => undefined);
        await act(async () => {
          fireEvent.changeText(screen.getByTestId('field-report.farmer-name-input'), 'Maria Santos');
        });
        await act(async () => { jest.advanceTimersByTime(800); });
        expect(mockWriteFormCheckpoint).toHaveBeenCalled();
        const written = mockWriteFormCheckpoint.mock.calls.at(-1) as unknown[];
        expect(written[written.length - 1]).toMatchObject({ surveyRevision: 'survey-1@2026-10-05T10:00:00.000Z' });
      } finally {
        jest.useRealTimers();
      }
    });

    // AC-2: a plot-only map shows Not measured and saves no affected area.
    it('shows Not measured and saves no affected area for a plot-only map', async () => {
      attachSurvey(surveyRow());
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: FIELD_SURVEY_COPY.notMeasured, portion: FIELD_SURVEY_COPY.notMeasured });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: null,
        affectedAreaMeasurement: 'not_measured',
        plotAreaHectares: expect.closeTo(1.2, 1),
      }));
    });

    // AC-4(b): an explicitly confirmed zero on the map reads and saves as 0 ha and 0%.
    it('saves a confirmed no-affected-area map as measured 0 ha and 0%', async () => {
      attachSurvey(surveyRow({ affectedAreaMeasurement: 'measured', affectedAreaSqm: 0 }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: '0 ha', portion: '0%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        affectedAreaHectares: 0,
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 0,
        affectedPortionMeasurement: 'measured',
      }));
    });

    it('fills exact hectares and percentage from subdivided plot pieces', async () => {
      const plotWaypoints = SURVEY_PLOT as SurveyWaypoint[];
      const split = subdividePlot(plotWaypoints, [[
        { latitude: 13.9999, longitude: 120.0005 },
        { latitude: 14.0011, longitude: 120.0005 },
      ]]);
      expect(split.ok).toBe(true);
      if (!split.ok) return;

      attachSurvey(surveyRow({
        affectedAreaPolygonsJson: JSON.stringify([split.pieces[0].polygon]),
        affectedAreaWaypointsJson: JSON.stringify([split.pieces[0].waypoints]),
        affectedAreaSqm: split.pieces[0].areaSqm,
        affectedAreaMeasurement: 'measured',
      }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^0\.6 ha$/, portion: '50%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        plotAreaHectares: expect.closeTo(1.2, 1),
        affectedAreaHectares: expect.closeTo(0.6, 1),
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 50,
        affectedPortionMeasurement: 'measured',
      }));
    });

    it('fills exact hectares and 100% from a whole-plot affected survey', async () => {
      const plotWaypoints = SURVEY_PLOT as SurveyWaypoint[];
      const whole = buildWholePlotAffectedArea(plotWaypoints);
      expect(whole.ok).toBe(true);
      if (!whole.ok) return;
      attachSurvey(surveyRow({
        affectedAreaPolygonsJson: JSON.stringify([whole.piece.polygon]),
        affectedAreaWaypointsJson: JSON.stringify([whole.piece.waypoints]),
        affectedAreaSqm: whole.piece.areaSqm,
        affectedAreaMeasurement: 'measured',
      }));
      await render(<FieldReportScreen />);
      await act(async () => undefined);
      await goToStep(1);
      expectReadouts({ plot: /^1\.2 ha$/, affected: /^1\.2 ha$/, portion: '100%' });
      await keepDraft();
      expect(mockSave).toHaveBeenLastCalledWith(expect.objectContaining({
        plotAreaHectares: expect.closeTo(1.2, 1),
        affectedAreaHectares: expect.closeTo(1.2, 1),
        affectedAreaMeasurement: 'measured',
        affectedPortionPercent: 100,
        affectedPortionMeasurement: 'measured',
      }));
    });
  });

});
