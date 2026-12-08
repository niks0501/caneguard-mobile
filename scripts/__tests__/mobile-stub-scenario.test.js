/* global describe, expect, it */

const fs = require('node:fs');
const path = require('node:path');
const { startStubServer } = require('../../validation/stub-api/server');
const { FAKE_TOKEN } = require('../../validation/stub-api/fixtures');
const { MOBILE_SCENARIO, REFERENCE_TIME, REPORT_IDS } = require('../../validation/stub-api/mobile-scenario');

describe('approved local Android reconnect scenario', () => {
  it('refuses non-loopback hosts and a different fixture date', () => {
    expect(() => startStubServer({ host: '0.0.0.0', scenario: MOBILE_SCENARIO })).toThrow();
    expect(() => startStubServer({ scenario: MOBILE_SCENARIO, today: '2026-11-02' })).toThrow();
  });

  it('keeps the default web fixture behavior without the mobile scenario', async () => {
    const stub = await startStubServer({ port: 0 });
    try {
      const response = await fetch(`${stub.baseUrl}/api/v3/mobile/reports/statuses`);
      expect(response.status).toBe(200);
      expect((await response.json()).data).toEqual([]);
    } finally {
      await stub.close();
    }
  });

  it('records one stable receipt per seeded report and rejects unexpected uploads', async () => {
    const stub = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO });
    try {
      const image = fs.readFileSync(path.join(__dirname, '../../dev-assets/model-fixtures/v1-mosaic.jpg'));
      const upload = async (id) => {
        const form = new FormData();
        form.set('client_uuid', id);
        form.set('image', new Blob([image], { type: 'image/jpeg' }), 'mosaic.jpg');
        return fetch(`${stub.baseUrl}/api/v3/mobile/reports`, {
          method: 'POST', headers: { Authorization: `Bearer ${FAKE_TOKEN}` }, body: form,
        });
      };
      const health = await (await fetch(`${stub.baseUrl}/__validation__/health`)).json();
      expect(health.scenario).toBe(MOBILE_SCENARIO);
      expect(health.referenceTime).toBe(REFERENCE_TIME);
      expect(REPORT_IDS).toHaveLength(5);
      for (const id of REPORT_IDS) {
        const first = await upload(id);
        const replay = await upload(id);
        expect(first.status).toBe(201);
        expect(replay.status).toBe(200);
        expect((await first.json()).data.identity).toEqual((await replay.json()).data.identity);
      }
      expect((await upload('019a0000-0000-4000-8000-000000000099')).status).toBe(400);
      const receipts = await (await fetch(`${stub.baseUrl}/__validation__/receipts`)).json();
      expect(receipts.receipts).toHaveLength(5);
    } finally {
      await stub.close();
    }
    const fresh = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO });
    try {
      const receipts = await (await fetch(`${fresh.baseUrl}/__validation__/receipts`)).json();
      expect(receipts.receipts).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
});
