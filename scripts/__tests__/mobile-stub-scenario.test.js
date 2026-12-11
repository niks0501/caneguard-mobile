/* global describe, expect, it */

const fs = require('node:fs');
const path = require('node:path');
const { startStubServer } = require('../../validation/stub-api/server');
const { FAKE_ACCOUNT, FAKE_FARMER_ACCOUNT, FAKE_FARMER_TOKEN, FAKE_PASSWORD, FAKE_TOKEN } = require('../../validation/stub-api/fixtures');
const { MOBILE_SCENARIO, REFERENCE_TIME, REPORT_IDS } = require('../../validation/stub-api/mobile-scenario');

const REPORTER = { Authorization: `Bearer ${FAKE_TOKEN}` };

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

  it('cuts and restores the owned mobile stub HTTP path for the approved offline check', async () => {
    const stub = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO });
    try {
      const health = `${stub.baseUrl}/__validation__/health`;
      expect((await fetch(health)).status).toBe(200);
      stub.setOffline(true);
      await expect(fetch(health)).rejects.toThrow();
      stub.setOffline(false);
      expect((await fetch(health)).status).toBe(200);
    } finally { await stub.close(); }
  });

  it('allows the approved fake farmer and staff to sign in without granting farmer report access', async () => {
    const stub = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO });
    try {
      for (const account of [FAKE_FARMER_ACCOUNT, FAKE_ACCOUNT]) {
        const response = await fetch(`${stub.baseUrl}/api/v1/mobile/auth/login`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: account.email, password: FAKE_PASSWORD }),
        });
        expect(response.status).toBe(200);
        const session = await response.json();
        expect(session.user).toEqual(account);
        const logout = await fetch(`${stub.baseUrl}/api/v1/mobile/auth/logout`, {
          method: 'DELETE', headers: { Authorization: `Bearer ${session.token}` },
        });
        expect(logout.status).toBe(200);
      }
      expect((await fetch(`${stub.baseUrl}/api/v3/mobile/reports/statuses`, { headers: { Authorization: `Bearer ${FAKE_FARMER_TOKEN}` } })).status).toBe(403);
    } finally { await stub.close(); }
  });

  it('records one stable receipt per seeded report and rejects unexpected uploads', async () => {
    const stub = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO });
    try {
      const image = fs.readFileSync(path.join(__dirname, '../../dev-assets/model-fixtures/v1-mosaic.jpg'));
      const upload = async (id, { scanId = id.replace('019a0000', '019a0001'), headers = REPORTER, duplicate = false } = {}) => {
        const form = new FormData();
        form.set('client_uuid', id);
        form.set('scan_record_client_uuid', scanId);
        form.set('captured_at', REFERENCE_TIME);
        if (duplicate) form.append('client_uuid', id);
        form.set('image', new Blob([image], { type: 'image/jpeg' }), 'mosaic.jpg');
        return fetch(`${stub.baseUrl}/api/v3/mobile/reports`, {
          method: 'POST', headers, body: form,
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
      expect((await upload(REPORT_IDS[0], { scanId: REPORT_IDS[0] })).status).toBe(400);
      expect((await upload(REPORT_IDS[0], { duplicate: true })).status).toBe(400);
      const farmer = { Authorization: `Bearer ${FAKE_FARMER_TOKEN}` };
      expect((await upload(REPORT_IDS[0], { headers: farmer })).status).toBe(403);
      expect((await fetch(`${stub.baseUrl}/api/v3/mobile/reports/statuses`, { headers: farmer })).status).toBe(403);
      expect((await fetch(`${stub.baseUrl}/__validation__/receipts`)).status).toBe(401);
      const receipts = await (await fetch(`${stub.baseUrl}/__validation__/receipts`, { headers: REPORTER })).json();
      expect(receipts.receipts).toEqual(REPORT_IDS.map((id) => ({ client_uuid: id, uuid: id })));
    } finally {
      await stub.close();
    }
    const fresh = await startStubServer({ port: 0, scenario: MOBILE_SCENARIO });
    try {
      const receipts = await (await fetch(`${fresh.baseUrl}/__validation__/receipts`, { headers: REPORTER })).json();
      expect(receipts.receipts).toEqual([]);
    } finally {
      await fresh.close();
    }
  });
});
