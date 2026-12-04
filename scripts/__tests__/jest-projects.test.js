/* global describe, expect, it */

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..', '..');
const { UI_SUITES, scriptsOwnedPattern, uiPattern, unitOwnedPattern } = require('../../test/jest/projects');

const FROZEN_SUITES = [
  'src/features/detection/model/__tests__/v1Qa.test.ts',
  'src/database/__tests__/migrations.test.ts',
  'src/features/reports/data/__tests__/fieldReportRepository.test.ts',
  'src/features/sync/services/__tests__/syncFieldReport.test.ts',
  'src/features/sync/services/__tests__/syncPendingFieldReports.test.ts',
];

describe('jest project routing', () => {
  it('pins only suites that exist, each once', () => {
    expect(new Set(UI_SUITES).size).toBe(UI_SUITES.length);
    for (const suite of UI_SUITES) {
      expect(fs.existsSync(path.join(root, suite))).toBe(true);
    }
  });

  it('keeps the frozen golden suites in the jest-expo project', () => {
    for (const suite of FROZEN_SUITES) {
      expect(UI_SUITES).toContain(suite);
    }
  });

  it('gives every pinned suite to ui and no other project', () => {
    for (const suite of UI_SUITES) {
      const absolute = path.join(root, suite);
      expect(new RegExp(uiPattern(root)).test(absolute)).toBe(true);
      expect(new RegExp(unitOwnedPattern(root)).test(absolute)).toBe(false);
      expect(new RegExp(scriptsOwnedPattern(root)).test(absolute)).toBe(false);
    }
  });

  it('assigns unpinned .test.ts and script suites to exactly one project', () => {
    const unitSuite = path.join(root, 'src/features/surveys/domain/__tests__/fieldSurvey.test.ts');
    expect(new RegExp(unitOwnedPattern(root)).test(unitSuite)).toBe(true);
    expect(new RegExp(uiPattern(root)).test(unitSuite)).toBe(false);

    const scriptSuite = path.join(root, 'scripts/__tests__/bump-version.test.js');
    expect(new RegExp(scriptsOwnedPattern(root)).test(scriptSuite)).toBe(true);
    expect(new RegExp(unitOwnedPattern(root)).test(scriptSuite)).toBe(false);
  });
});
