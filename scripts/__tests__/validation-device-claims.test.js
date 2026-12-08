/* global describe, expect, it */

const { requireUnclaimedEmulator } = require('../validation-device-claims');

function status({ claims = [], hiddenStaleClaims = 0, devices = [] } = {}) {
  return { ok: true, stdout: JSON.stringify({ success: true, data: { claims, hiddenStaleClaims, devices } }) };
}

function runner(active, stale) {
  const commands = [];
  return {
    commands,
    run(command, args) {
      commands.push([command, ...args]);
      return args.includes('--stale') ? stale : active;
    },
  };
}

describe('validation emulator claim policy', () => {
  it('accepts an unclaimed emulator without issuing a release', () => {
    const fake = runner(status(), status());
    expect(() => requireUnclaimedEmulator(fake.run, 'emulator-5554')).not.toThrow();
    expect(fake.commands).toEqual([
      ['agent-device', 'device', 'status', '--platform', 'android', '--serial', 'emulator-5554', '--json'],
      ['agent-device', 'device', 'status', '--platform', 'android', '--serial', 'emulator-5554', '--stale', '--json'],
    ]);
  });

  it('refuses a live claim and reports its owner', () => {
    const claim = { classification: 'live-owner', owner: { session: 'field-session', pid: 281, stateDir: '/tmp/ad-state', workspace: '/tmp/project' } };
    const fake = runner(status({ claims: [claim] }), status());
    expect(() => requireUnclaimedEmulator(fake.run, 'emulator-5554')).toThrow(/live-owner.*field-session.*281/);
    expect(fake.commands.every((command) => !command.includes('release'))).toBe(true);
  });

  it('refuses an observed stale claim instead of reclaiming it', () => {
    const claim = { classification: 'owner-process-exited', owner: { session: 'old-session', pid: 381 } };
    const fake = runner(status({ hiddenStaleClaims: 1 }), status({ claims: [claim] }));
    expect(() => requireUnclaimedEmulator(fake.run, 'emulator-5554')).toThrow(/old-session/);
    expect(fake.commands.every((command) => !command.includes('release'))).toBe(true);
  });

  it('refuses unreadable or changing status and physical-device targets', () => {
    expect(() => requireUnclaimedEmulator(runner({ ok: false }, status()).run, 'emulator-5554')).toThrow(/could not inspect/);
    expect(() => requireUnclaimedEmulator(runner(status({ hiddenStaleClaims: 1 }), status()).run, 'emulator-5554')).toThrow(/changed or is ambiguous/);
    expect(() => requireUnclaimedEmulator(runner(status(), status()).run, 'R58M1234ABC')).toThrow(/emulator serial/);
  });
});
