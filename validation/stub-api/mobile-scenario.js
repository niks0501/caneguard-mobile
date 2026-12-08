const MOBILE_SCENARIO = 'android-reconnect-v1';
const REFERENCE_TIME = '2026-11-01T02:00:00.000Z';
const REPORT_IDS = Object.freeze([
  '019a0000-0000-4000-8000-000000000001',
  '019a0000-0000-4000-8000-000000000002',
  '019a0000-0000-4000-8000-000000000003',
  '019a0000-0000-4000-8000-000000000004',
  '019a0000-0000-4000-8000-000000000005',
]);

function createMobileScenario() {
  const receipts = new Map();
  return { id: MOBILE_SCENARIO, referenceTime: REFERENCE_TIME, reportIds: REPORT_IDS, receipts };
}

function fixtureScanId(reportId) {
  return reportId.replace('019a0000', '019a0001');
}

module.exports = { MOBILE_SCENARIO, REFERENCE_TIME, REPORT_IDS, createMobileScenario, fixtureScanId };
