/* global afterEach, beforeEach, describe, expect, it, jest */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  EXIT,
  buildValidationEnv,
  validationEnvForMode,
  decideClientAction,
  describeDeviceSelectionFailure,
  evidencePaths,
  formatCommand,
  installedApkIdentity,
  launchValidationAsync,
  waitForFirstScreen,
  parseAdbDevices,
  build,
  cleanupJournalEntry,
  planValidationClient,
  requirePortsReleased,
  recordDriverError,
  pickDevice,
  readyDevices,
  waitFor,
} = require('../live-up');

describe('live-up device selection', () => {
  const output = [
    'List of devices attached',
    '* daemon started successfully',
    'emulator-5554          device product:sdk model:Pixel_8 transport_id:1',
    'R58M1234ABC            unauthorized transport_id:2',
    'R58M9999XYZ            offline transport_id:3',
    '',
  ].join('\n');

  it('parses adb devices -l and treats only state "device" as ready', () => {
    const devices = parseAdbDevices(output);
    expect(devices.map((d) => [d.serial, d.state])).toEqual([
      ['emulator-5554', 'device'],
      ['R58M1234ABC', 'unauthorized'],
      ['R58M9999XYZ', 'offline'],
    ]);
    expect(readyDevices(devices).map((d) => d.serial)).toEqual(['emulator-5554']);
  });

  it('finds no target when the list is empty or nothing is ready', () => {
    expect(pickDevice(parseAdbDevices('List of devices attached\n\n'))).toBeNull();
    expect(pickDevice(parseAdbDevices('List of devices attached\nabc offline\n'))).toBeNull();
  });

  it('uses only the requested ready emulator and refuses ambiguous or missing targets', () => {
    const devices = parseAdbDevices('List of devices attached\nemulator-5554 device\nemulator-5556 device\nR58M1234ABC device\n');
    expect(pickDevice(devices, 'emulator-5556').serial).toBe('emulator-5556');
    expect(pickDevice(devices, 'missing')).toBeNull();
    expect(pickDevice(devices, 'R58M1234ABC')).toBeNull();
    expect(pickDevice(devices)).toBeNull();
    expect(pickDevice(devices.slice(0, 1)).serial).toBe('emulator-5554');
    expect(describeDeviceSelectionFailure(devices)).toContain('More than one emulator');
    expect(describeDeviceSelectionFailure(devices, 'R58M1234ABC')).toContain('not an Android emulator');
    expect(describeDeviceSelectionFailure(parseAdbDevices('List of devices attached\nemulator-5554 offline\n'), 'emulator-5554')).toContain('offline');
  });
});

// The paired runtime must reach its verified APK check without undefined identifiers.
describe('live-up paired supervisor', () => {
  it('keeps failed Agent Device stderr for open and cleanup diagnosis', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'driver-errors-'));
    const file = path.join(root, 'driver-errors.log');
    try {
      recordDriverError(file, 'open', { ok: false, status: 1, stderr: 'Unable to open the validation session.' });
      recordDriverError(file, 'close', { ok: false, status: 1, stderr: 'Session was not found.' });
      recordDriverError(file, 'daemon stop', { ok: false, status: 1, stderr: 'Daemon was not running.' });
      expect(fs.readFileSync(file, 'utf8')).toContain('Unable to open the validation session.');
      expect(fs.readFileSync(file, 'utf8')).toContain('Session was not found.');
      expect(fs.readFileSync(file, 'utf8')).toContain('Daemon was not running.');
      expect(fs.statSync(file).mode & 0o077).toBe(0);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

// Paired validation is restricted to the emulator's loopback alias, never a production host.
describe('live-up paired API origin', () => {
  it('uses only the fixed isolated origin when paired mode is selected', () => {
    const env = buildValidationEnv({ apiBaseUrl: 'http://10.0.2.2:8089', today: '2026-12-10', baseEnv: {}, paired: true });
    expect(env.EXPO_PUBLIC_API_BASE_URL).toBe('http://10.0.2.2:8089');
    expect(() => buildValidationEnv({ apiBaseUrl: 'https://example.com', today: '2026-12-10', baseEnv: {}, paired: true })).toThrow();
    expect(() => buildValidationEnv({ apiBaseUrl: 'http://10.0.2.2:8089', today: '2026-12-10', baseEnv: {} })).toThrow();
  });

  it('uses the same Metro host alias for stub and paired validation', () => {
    expect(validationEnvForMode(false, {}).REACT_NATIVE_PACKAGER_HOSTNAME).toBe('10.0.2.2');
    expect(validationEnvForMode(true, {}).REACT_NATIVE_PACKAGER_HOSTNAME).toBe('10.0.2.2');
  });
});

// CAW-143 review: the paired build and the paired start must agree on the client they use.
describe('live-up paired build and start boundary', () => {
  const serial = 'emulator-5554';
  const fakeRun = (seen) => (command, args, options = {}) => {
    if (command.endsWith('fingerprint')) {
      const env = options.env ?? {};
      seen.push(env);
      return { ok: true, stdout: JSON.stringify({ hash: 'a'.repeat(40) }), stderr: '' };
    }
    if (args.includes('path')) return { ok: false, stdout: '', stderr: 'Error: package com.niks0501.caneguard.validation not found' };
    return { ok: true, stdout: '', stderr: '' };
  };
  const withCache = async (body) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'paired-boundary-'));
    const cache = path.join(root, 'cache');
    fs.mkdirSync(cache, { mode: 0o700 });
    try { return await body(root, cache); } finally { fs.rmSync(root, { recursive: true, force: true }); }
  };

  it('uses the same verified cached APK for the paired build and start', () => withCache(async (root, cache) => {
    const built = [];
    const buildSeen = [];
    const startSeen = [];
    const baseEnv = { TMPDIR: root, CANEGUARD_PAIRED_CACHE: cache, PATH: process.env.PATH };
    expect(build(true, {
      env: baseEnv,
      cacheRoot: cache,
      revision: { sha: 'a'.repeat(40), short: 'aaaaaaaaaaaa', branch: 'test', dirty: false },
      evidenceRoot: path.join(root, 'evidence'),
      run: fakeRun(buildSeen),
      buildApk: ({ cacheRoot, env, fingerprintFor }) => {
        const fingerprint = fingerprintFor(path.join(__dirname, '..', '..'));
        built.push({ cacheRoot, fingerprint, api: env.EXPO_PUBLIC_API_BASE_URL });
        return { sha: 'apk-sha', metadata: { fingerprint } };
      },
    })).toBe(EXIT.OK);
    expect(built).toHaveLength(1);
    expect(built[0]).toMatchObject({ cacheRoot: fs.realpathSync(cache), api: 'http://10.0.2.2:8089' });

    const deps = {
      templateSignerDigest: () => 'cert',
      listVerifiedApks: (cacheRoot, expected) => (cacheRoot === built[0].cacheRoot && expected.fingerprint === built[0].fingerprint
        ? [{ file: '/cache/app.apk', sha: 'apk-sha', mtimeMs: 1 }] : []),
    };
    const plan = await planValidationClient({ run: fakeRun(startSeen), serial, paired: true, cacheRoot: built[0].cacheRoot, baseEnv, deps });
    expect(plan.fingerprint).toBe(built[0].fingerprint);
    expect(plan.decision).toMatchObject({ action: 'install-cached', apk: { sha: 'apk-sha' } });
    expect(startSeen[0].EXPO_PUBLIC_API_BASE_URL).toBe(buildSeen[0].EXPO_PUBLIC_API_BASE_URL);
    expect(startSeen[0].CANEGUARD_ANDROID_PAIRED_VALIDATION).toBe('1');

  }));

  // The captain requires installed bytes to match the locally signer-verified APK before reuse.
  it('refuses an installed APK whose on-device hash is not in the verified cache', () => withCache(async (_root, cache) => {
    const apk = '/data/app/~~AhHe51PcN-Re4wRBA-oK_Q==/com.niks0501.caneguard.validation-ub8jSecoOYq1GTxZrIh8QA==/base.apk';
    const sha = '0934b007808373ceea9d45c59489b0ccae0eae62b0340ba3b44284f1154e19d9';
    const run = (command, args) => {
      if (command.endsWith('fingerprint')) return { ok: true, stdout: JSON.stringify({ hash: 'a'.repeat(40) }), stderr: '' };
      if (args.includes('path')) return { ok: true, stdout: `package:${apk}\n`, stderr: '' };
      return { ok: true, stdout: `${sha}  ${apk}\n`, stderr: '' };
    };
    const deps = { templateSignerDigest: () => 'cert', listVerifiedApks: () => [{ file: '/cache/app.apk', sha: 'different', mtimeMs: 1 }] };
    await expect(planValidationClient({ run, serial, paired: false, cacheRoot: cache, deps })).rejects.toMatchObject({ code: 'INSTALLED_IDENTITY_MISMATCH' });
  }));

  it('offers the offline build when no matching release can be downloaded', () => withCache(async (_root, cache) => {
    await expect(planValidationClient({ run: fakeRun([]), serial, paired: true, cacheRoot: cache, baseEnv: {}, deps: {
      templateSignerDigest: () => 'cert', listVerifiedApks: () => [], downloadValidationApk: async () => { throw new Error('release missing'); },
    } })).rejects.toMatchObject({ code: 'ASSET_UNAVAILABLE', fix: 'npm run live:build' });
  }));

  it('proves fixture release only when the ports are free', async () => {
    const net = require('node:net');
    const server = net.createServer();
    await new Promise((resolve) => server.listen({ host: '127.0.0.1', port: 0 }, resolve));
    const { port } = server.address();
    try {
      await expect(requirePortsReleased([port], { attempts: 2, delayMs: 5 })).rejects.toThrow();
    } finally { await new Promise((resolve) => server.close(resolve)); }
    await expect(requirePortsReleased([port], { attempts: 2, delayMs: 5 })).resolves.toBeUndefined();
  });
});

// CAW-143 review: the journal must name a resource before its process exists.
describe('live-up cleanup journal intent', () => {
  const base = { serial: 'emulator-5554', manifest: { session: 'validation-x' }, paired: true, sessionAttempted: false, metro: undefined, fixture: undefined };
  it('marks the fixture and Metro attempted from intent alone', () => {
    expect(cleanupJournalEntry({ ...base, metroIntent: false, fixtureIntent: false })).toMatchObject({ fixtureAttempted: false, metroAttempted: false });
    expect(cleanupJournalEntry({ ...base, metroIntent: false, fixtureIntent: true })).toMatchObject({ fixtureAttempted: true, metroAttempted: false });
    expect(cleanupJournalEntry({ ...base, metroIntent: true, fixtureIntent: true })).toMatchObject({ fixtureAttempted: true, metroAttempted: true, paired: true });
  });
});

describe('live-up dev client decision', () => {
  const cached = [
    { file: '/c/old.apk', sha: 'old', mtimeMs: 1 },
    { file: '/c/new.apk', sha: 'new', mtimeMs: 2 },
  ];

  it('reuses the installed client when its sha is in the fingerprint cache', () => {
    expect(decideClientAction({ cached, installedSha: 'old' })).toMatchObject({ action: 'reuse', apk: { sha: 'old' } });
  });

  // The captain requires a mismatch to stop instead of replacing another installed APK.
  it('refuses a mismatched installed client and installs only when absent', () => {
    expect(decideClientAction({ cached, installedSha: 'other' })).toMatchObject({ action: 'refuse' });
    expect(decideClientAction({ cached, installedSha: null })).toMatchObject({ action: 'install-cached', apk: { sha: 'new' } });
  });

  it('asks for a local rebuild only when nothing is cached for the fingerprint', () => {
    expect(decideClientAction({ cached: [], installedSha: 'x' }).action).toBe('build');
    expect(decideClientAction({ cached: [], installedSha: null }).action).toBe('build');
  });
});

describe('live-up evidence and environment', () => {
  it('uses one fixed directory per revision and marks a dirty tree', () => {
    const clean = evidencePaths({ short: 'abc123', dirty: false }, '/r/live');
    const dirty = evidencePaths({ short: 'abc123', dirty: true }, '/r/live');
    expect(clean.dir).toBe('/r/live/abc123');
    expect(dirty.dir).toBe('/r/live/abc123-dirty');
    expect(clean).toMatchObject({
      screenshots: '/r/live/abc123/screenshots',
      db: '/r/live/abc123/db',
      transcript: '/r/live/abc123/transcript.md',
      manifest: '/r/live/abc123/run.json',
      latest: '/r/live/latest',
    });
  });

  it('reaches verified cached install when Android reports package not found and confirms absence', () => {
    const run = jest.fn()
      .mockReturnValueOnce({ ok: false, stdout: '', stderr: 'Error: package com.niks0501.caneguard.validation not found' })
      .mockReturnValueOnce({ ok: true, stdout: '', stderr: '' });
    const installed = installedApkIdentity(run, 'emulator-5554');
    expect(decideClientAction({ cached: [{ file: 'app.apk', sha: 'verified' }], installedSha: installed?.sha256 })).toMatchObject({ action: 'install-cached' });
    expect(run.mock.calls.map(([, args]) => args)).toEqual([
      ['-s', 'emulator-5554', 'shell', 'pm', 'path', '--user', 'current', 'com.niks0501.caneguard.validation'],
      ['-s', 'emulator-5554', 'shell', 'pm', 'list', 'packages', '--user', 'current', 'com.niks0501.caneguard.validation'],
    ]);
  });

  // The captain requested on-device hashing, with unreadable and mismatched results refused.
  it('reads the installed APK hash on the device and rejects invalid hash output', () => {
    const apk = '/data/app/~~AhHe51PcN-Re4wRBA-oK_Q==/com.niks0501.caneguard.validation-ub8jSecoOYq1GTxZrIh8QA==/base.apk';
    const sha = '0934b007808373ceea9d45c59489b0ccae0eae62b0340ba3b44284f1154e19d9';
    const response = (output, ok = true) => jest.fn()
      .mockReturnValueOnce({ ok: true, stdout: `package:${apk}\n`, stderr: '' })
      .mockReturnValueOnce({ ok, stdout: output, stderr: '' });
    const run = response(`${sha}  ${apk}\n`);
    expect(installedApkIdentity(run, 'emulator-5554')).toEqual({ sha256: sha });
    expect(run.mock.calls[1][1]).toEqual(['-s', 'emulator-5554', 'shell', 'sha256sum', apk]);
    expect(() => installedApkIdentity(response('permission denied', false), 'emulator-5554')).toThrow(/verify/);
    expect(() => installedApkIdentity(response(`${sha}  /data/app/other/base.apk\n`), 'emulator-5554')).toThrow(/verify/);
    expect(() => installedApkIdentity(response(`not-a-hash  ${apk}\n`), 'emulator-5554')).toThrow(/verify/);
  });

  it('refuses to treat an unavailable device or a contradicted path response as an absent APK', () => {
    const unavailable = () => ({ ok: false, stdout: '', stderr: 'adb: device offline' });
    expect(() => installedApkIdentity(unavailable, 'emulator-5554')).toThrow(/inspect one base APK/);
    const listed = jest.fn()
      .mockReturnValueOnce({ ok: false, stdout: '', stderr: '' })
      .mockReturnValueOnce({ ok: true, stdout: 'package:com.niks0501.caneguard.validation\n', stderr: '' });
    expect(() => installedApkIdentity(listed, 'emulator-5554')).toThrow(/inspect one base APK/);
  });

  // The captain requires READY to wait for a real app screen, including a previously signed-in session.
  it('accepts the signed-in home screen after rejecting absent earlier screens', async () => {
    const binding = { serial: 'emulator-5554', session: 'validation-session', stateDir: '/run/validation' };
    const run = jest.fn(async () => ({ ok: true, stdout: JSON.stringify({ data: { nodes: [{ identifier: 'home.screen' }] } }) }));
    await expect(waitForFirstScreen(run, binding, () => false)).resolves.toBe('home.screen');
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][1].slice(0, 2)).toEqual(['snapshot', '--json']);
  });

  it('keeps a bounded redacted tree and timing when the first-screen check times out', async () => {
    const binding = { serial: 'emulator-5554', session: 'validation-session', stateDir: '/run/validation' };
    const now = jest.spyOn(Date, 'now').mockReturnValueOnce(0).mockReturnValueOnce(0).mockReturnValue(180001);
    const nodes = Array.from({ length: 120 }, () => ({ type: 'android.widget.TextView', identifier: 'private-id', label: 'private text', depth: 3 }));
    const run = jest.fn(async () => ({ ok: true, stdout: JSON.stringify({ data: { nodes } }) }));
    const capture = jest.fn();
    try {
      await expect(waitForFirstScreen(run, binding, () => false, capture)).resolves.toBeNull();
      const diagnostic = capture.mock.calls[0][0];
      expect(diagnostic.snapshots).toBe(1);
      expect(diagnostic.elapsedMs).toBeGreaterThanOrEqual(0);
      expect(diagnostic.tree.truncated).toBe(true);
      expect(diagnostic.tree.nodes).toHaveLength(100);
      expect(diagnostic.tree.nodes[0]).toEqual({ type: 'android.widget.TextView', identifier: 'redacted', depth: 3 });
      expect(JSON.stringify(diagnostic)).not.toContain('private text');
      expect(JSON.stringify(diagnostic)).not.toContain('private-id');
    } finally {
      now.mockRestore();
    }
  });

  it('reloads only the validation package on the pinned Android serial', async () => {
    const run = jest.fn(async () => ({ ok: true, stdout: 'Status: ok\n', stderr: '' }));
    await launchValidationAsync(run, 'emulator-5554', { url: 'exp+caneguard-mobile-validation://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081', restart: true });
    expect(run.mock.calls.map(([, args]) => args)).toEqual([
      ['-s', 'emulator-5554', 'shell', 'am force-stop com.niks0501.caneguard.validation'],
      ['-s', 'emulator-5554', 'shell', "am start -W -a android.intent.action.VIEW -d 'exp+caneguard-mobile-validation://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081' -p com.niks0501.caneguard.validation"],
    ]);
  });

  it('quotes only arguments that need it so logged commands replay verbatim', () => {
    expect(formatCommand('agent-device', ['click', 'id="scan.choose-gallery"'])).toBe(
      "agent-device click 'id=\"scan.choose-gallery\"'",
    );
    expect(formatCommand('adb', ['devices', '-l'])).toBe('adb devices -l');
  });

  it('exposes a distinct device-unavailable exit code', () => {
    expect(EXIT.DEVICE_UNAVAILABLE).toBe(3);
    expect(new Set(Object.values(EXIT)).size).toBe(Object.values(EXIT).length);
  });
});

describe('live-up bounded waits', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => { jest.clearAllTimers(); jest.useRealTimers(); });

  it('returns the truthy value as soon as the check passes', async () => {
    let calls = 0;
    const result = waitFor(async () => (++calls >= 2 ? 'up' : null), { timeoutMs: 1000, intervalMs: 5 });
    await jest.advanceTimersByTimeAsync(5);
    await expect(result).resolves.toBe('up');
  });

  it('gives up with null at the timeout instead of hanging', async () => {
    const result = waitFor(async () => false, { timeoutMs: 60, intervalMs: 10 });
    await jest.advanceTimersByTimeAsync(60);
    await expect(result).resolves.toBeNull();
  });
});
