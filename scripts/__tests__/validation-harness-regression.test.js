/* global describe, it, expect, jest */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { requireLockedDependencies } = require('../validation-dependencies');
const { saveCloseDiagnostic } = require('../validation-close-diagnostic');
const { generateFingerprint, stopOwnedDriver } = require('../live-up');

describe('validation harness regressions', () => {
  it('reports the stale installed package and locked version with npm ci before fingerprinting', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'locked-deps-'));
    try {
      fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ packages: { 'node_modules/expo-sqlite': { version: '58.0.18' }, 'node_modules/optional-native': { version: '1.0.0', optional: true } } }));
      fs.mkdirSync(path.join(root, 'node_modules/expo-sqlite'), { recursive: true });
      fs.writeFileSync(path.join(root, 'node_modules/expo-sqlite/package.json'), JSON.stringify({ name: 'expo-sqlite', version: '58.0.15' }));
      const fingerprintRunner = jest.fn();
      expect(() => generateFingerprint(fingerprintRunner, {}, root)).toThrow('Installed expo-sqlite is 58.0.15; package-lock.json requires 58.0.18. Run npm ci.');
      expect(fingerprintRunner).not.toHaveBeenCalled();
      fs.writeFileSync(path.join(root, 'node_modules/expo-sqlite/package.json'), JSON.stringify({ name: 'expo-sqlite', version: '58.0.18' }));
      expect(() => requireLockedDependencies(root)).not.toThrow();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('keeps the close record and bounded read-only snapshots after daemon state disappears', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'close-proof-'));
    const session = 'validation-test';
    const stateDir = path.join(root, 'state');
    const requests = path.join(stateDir, 'sessions', session, 'requests');
    const evidenceDir = path.join(root, 'evidence');
    fs.mkdirSync(requests, { recursive: true });
    fs.mkdirSync(evidenceDir);
    const file = path.join(requests, '57f442e525fe32e5.ndjson');
    const record = JSON.stringify({ session, command: 'close', requestId: '57f442e525fe32e5' }) + '\n';
    fs.writeFileSync(file, record);
    const calls = [];
    const options = { result: { stderr: `Android app com.niks0501.caneguard.validation remained foreground after close\nLog: ${file}\n` }, stateDir, session, evidenceDir, serial: 'emulator-5554', laneHeld: () => true, adb: 'adb', packageName: 'com.niks0501.caneguard.validation', run: (_cmd, args) => { calls.push(args); return { ok: true, status: 0, stdout: 'mCurrentFocus=example\n', stderr: '' }; } };
    try {
      const result = stopOwnedDriver({ ...options, paths: { dir: evidenceDir, driverErrorLog: path.join(evidenceDir, 'driver-errors.log') }, run: (command, args) => {
        if (args[0] === 'close') return { ok: false, status: 1, stderr: options.result.stderr };
        if (args[0] === 'daemon') { fs.rmSync(stateDir, { recursive: true }); return { ok: true }; }
        return options.run(command, args);
      } });
      expect(result.sessionAttempted).toBe(true);
      expect(result.cleanupError).toBeTruthy();
      expect(fs.readFileSync(path.join(evidenceDir, session, 'close.ndjson'), 'utf8')).toBe(record);
      expect(JSON.parse(fs.readFileSync(path.join(evidenceDir, session, 'close-snapshot.json')))).toHaveProperty('pid.status', 0);
      expect(calls.map((args) => args.slice(2, 4))).toEqual([['shell', 'dumpsys'], ['shell', 'dumpsys'], ['shell', 'pidof']]);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('refuses a close record outside the owned session', () => {
    expect(() => saveCloseDiagnostic({ result: { stderr: 'Log: /tmp/other.ndjson\n' }, stateDir: '/tmp/state', session: 'validation-test' })).toThrow('outside the owned session');
  });
});
