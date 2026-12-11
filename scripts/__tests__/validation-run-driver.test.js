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
    expect(ownedDriverCloseArgs(binding)).toEqual([['close', ...pinned], ['daemon', 'stop', '--state-dir', binding.stateDir]]);
    expect(() => scopedRequest(['snapshot', '--serial', 'emulator-5556'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['snapshot', '--device=emulator-5556'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['snapshot', '--app', 'com.niks0501.caneguard'], binding, {})).toThrow(/without app, device, session/);
    expect(() => scopedRequest(['replay', '.agent-device/flows/t10/04-mobile-connectivity-recovery-sync.ad'], binding, {})).toThrow(/without app, device, session/);
  });

  it('accepts private stdin only for a fill on a snapshot reference', () => {
    expect(scopedRequest(['fill', '@e3', '--text-stdin'], binding, {}).args).toContain('--text-stdin');
    expect(() => scopedRequest(['snapshot', '--text-stdin'], binding, {})).toThrow(/only supported for fill/);
    expect(() => scopedRequest(['fill', '@e3', 'visible', '--text-stdin'], binding, {})).toThrow(/only supported for fill/);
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
