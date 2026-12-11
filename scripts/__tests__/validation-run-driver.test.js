/* global describe, expect, it */
const { ownedDriverCloseArgs, scopedRequest, startRunDriver, requestRunDriver } = require('../validation-run-driver');

const binding = {
  serial: 'emulator-5554',
  session: 'validation-ddbcfb6b-045e-4a0b-869b-6a22a265ced9',
  stateDir: '/validation/run-ddbcfb6b',
  metro: 'http://127.0.0.1:8081',
};

describe('approved exact-run validation driver', () => {
  it('runs navigation and teardown with the supervisor serial, session and daemon, never with caller overrides', () => {
    const pinned = ['--platform', 'android', '--serial', 'emulator-5554', '--session', binding.session, '--state-dir', binding.stateDir];
    expect(scopedRequest(['snapshot', '-i'], binding, {}).args).toEqual(['snapshot', '-i', ...pinned]);
    // CAW-143: Android's ANR prompt requires the bound session's Wait action.
    expect(scopedRequest(['alert', 'accept'], binding, {}).args).toEqual(['alert', 'accept', ...pinned]);
    expect(() => scopedRequest(['alert', 'dismiss'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['alert', 'accept', '--serial', 'emulator-5556'], binding, {})).toThrow(/without app, device, session/);
    expect(scopedRequest(['route', 'storage-debug'], binding, {})).toEqual({ url: 'caneguard-validation://storage-debug' });
    // The captain requires dev-client onboarding to stay out of the first screen.
    expect(scopedRequest(['metro', 'reload'], binding, {}).url).toBe('exp+caneguard-mobile-validation://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1&disableAutoLaunch=1');
    expect(ownedDriverCloseArgs(binding)).toEqual([['close', ...pinned], ['daemon', 'stop', '--state-dir', binding.stateDir]]);
    expect(() => scopedRequest(['snapshot', '--serial', 'emulator-5556'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['snapshot', '--device=emulator-5556'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['snapshot', '--app', 'com.niks0501.caneguard'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['replay', '.agent-device/flows/t10/04-mobile-connectivity-recovery-sync.ad'], binding, {})).toThrow(/without app, device, session/);
  });

  it('accepts only the owned photo fixture command', () => {
    expect(scopedRequest(['photo', 'add'], binding, {})).toEqual({ photo: 'add' });
    expect(() => scopedRequest(['photo', 'add', '/sdcard/other.jpg'], binding, {})).toThrow();
  });

  it('limits the offline command to the owned stub session', () => {
    expect(scopedRequest(['offline', 'on'], binding, { paired: false })).toEqual({ offline: 'on' });
    expect(scopedRequest(['offline', 'off'], binding, { paired: false })).toEqual({ offline: 'off' });
    expect(() => scopedRequest(['offline', 'on'], binding, { paired: true })).toThrow(/isolated mobile stub/);
    expect(() => scopedRequest(['offline', 'on', '--serial', 'emulator-5556'], binding, {})).toThrow();
  });

  it('binds approved fake sign-in replay to the active session and refuses paired credentials', () => {
    const path = require('node:path');
    const { FAKE_ACCOUNT, FAKE_FARMER_ACCOUNT, FAKE_PASSWORD } = require('../../validation/stub-api/fixtures');
    const root = path.resolve(__dirname, '../..');
    const options = { root, paired: false };
    const farmer = scopedRequest(['replay', 'sign-in', 'farmer'], binding, options);
    const staff = scopedRequest(['replay', 'sign-in', 'staff'], binding, options);
    expect(farmer.env).toEqual({ AD_VAR_VALIDATION_EMAIL: FAKE_FARMER_ACCOUNT.email, AD_VAR_VALIDATION_PASSWORD: FAKE_PASSWORD });
    expect(staff.env.AD_VAR_VALIDATION_EMAIL).toBe(FAKE_ACCOUNT.email);
    expect(farmer.args).toContain(binding.session);
    expect(() => scopedRequest(['replay', 'sign-in', 'farmer'], binding, { ...options, paired: true })).toThrow(/isolated stub/);
    expect(() => scopedRequest(['replay', 'sign-in', 'other'], binding, options)).toThrow(/farmer or staff/);
  });

  it('accepts private stdin only for a fill on a snapshot reference', () => {
    expect(scopedRequest(['fill', '@e3', '--text-stdin'], binding, {}).args).toContain('--text-stdin');
    expect(() => scopedRequest(['snapshot', '--text-stdin'], binding, {})).toThrow(/only supported for fill/);
    expect(() => scopedRequest(['fill', '@e3', 'visible', '--text-stdin'], binding, {})).toThrow(/only supported for fill/);
  });

  it('stops an owned stand-in only after acknowledging the requested supervisor stop', async () => {
    const { spawn } = require('node:child_process');
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const exited = new Promise((resolve) => child.once('exit', (_code, signal) => resolve(signal)));
    const server = await startRunDriver({
      session: binding.session,
      run(args) {
        const request = scopedRequest(args, binding, {});
        return request.stop ? { code: 0, stdout: 'Stopping', stopSupervisor: true } : { code: 1 };
      },
      onStop() { child.kill('SIGTERM'); },
    });
    try {
      const result = await requestRunDriver({ session: binding.session, socketPath: server.socketPath }, ['supervisor', 'stop'], 2000);
      expect(result).toEqual({ code: 0, stdout: 'Stopping' });
      expect(await exited).toBe('SIGTERM');
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
      await exited;
      await server.close();
    }
  });

  it('does not admit a stale or different run at the supervisor command boundary', async () => {
    const requests = [];
    const server = await startRunDriver({ session: binding.session, run(args) {
      requests.push(args);
      return { code: 0, stdout: 'Snapshot from the bound run' };
    } });
    try {
      const target = { session: binding.session, socketPath: server.socketPath };
      await expect(requestRunDriver({ ...target, session: 'validation-older-run' }, ['snapshot'], 1000)).rejects.toThrow(/no longer accepting/);
      await expect(requestRunDriver(target, ['snapshot', '-i'], 1000)).resolves.toMatchObject({ stdout: 'Snapshot from the bound run' });
    } finally {
      await server.close();
    }
    await expect(requestRunDriver({ session: binding.session, socketPath: server.socketPath }, ['snapshot'], 1000)).rejects.toThrow();
    expect(requests).toEqual([['snapshot', '-i']]);
  });
});
