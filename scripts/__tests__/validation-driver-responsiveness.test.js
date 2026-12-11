/* global describe, expect, it */
const { makeAsyncRunner } = require('../live-up');
const { startStubServer } = require('../../validation/stub-api/server');
const { MOBILE_SCENARIO, REFERENCE_TIME } = require('../../validation/stub-api/mobile-scenario');

describe('CAW-189 driver responsiveness', () => {
  // The captain requires the real stub to answer while a driver command exceeds the app's 20-second timeout.
  it('answers a stub health request within one second during a long command', async () => {
    const stub = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO, today: REFERENCE_TIME.slice(0, 10) });
    const run = makeAsyncRunner({ log: () => {} });
    const child = run(process.execPath, ['-e', 'setTimeout(() => {}, 21000)'], { timeoutMs: 25000 });
    try {
      const response = await fetch(stub.baseUrl + '/__validation__/health', { signal: AbortSignal.timeout(1000) });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ service: 'caneguard-validation-stub' });
      expect((await child).ok).toBe(true);
    } finally { await child; await stub.close(); }
  }, 30000);
});
