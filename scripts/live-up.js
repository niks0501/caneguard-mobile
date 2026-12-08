#!/usr/bin/env node

/**
 * One command for live (device) validation.
 *
 *   npm run live:up                  # check device, reuse dev client, start stub API + Metro, print READY
 *   npm run live:up -- --exit-after-ready   # same checks, then tear down (dry run / CI)
 *   npm run live:ad -- <args>        # run one agent-device command and log it verbatim
 *   npm run live:build               # local-only dev client rebuild (native delta only; never EAS)
 *
 * Order (every wait is bounded; a failure prints one fixing command and exits):
 *   1. adb devices: no ready native target -> record DEVICE_UNAVAILABLE, exit 3,
 *      and name the web fallback (npm run web:validate). That is inconclusive, not pass.
 *   2. expo fingerprint -> .apk-cache/<fingerprint>/<sha>.apk. The installed dev client is
 *      reused when its APK sha matches a cached build; a cached build is installed when it
 *      does not; no cached build means a native delta -> npm run live:build.
 *   3. stub API (:8210) and Metro (:8081), each waited on its health endpoint.
 *   4. adb reverse for both ports, verified against adb reverse --list.
 *   5. READY with the connection facts, then hold the servers until SIGINT/SIGTERM.
 *
 * Evidence lives at a fixed path per revision, .agent-device/test-artifacts/live/<rev>/
 * (screenshots/, db/, transcript.md, run.json, stub.log, metro.log); live/latest points at
 * the newest run. docs/qa/live-validation.md owns the runbook.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

const {
  DEFAULT_STUB_API_HOST,
  DEFAULT_STUB_API_PORT,
  startStubServer,
} = require('../validation/stub-api/server');
const { MOBILE_SCENARIO, REFERENCE_TIME } = require('../validation/stub-api/mobile-scenario');
const { acquireDeviceLane } = require('./validation-device-lane');
const { requireUnclaimedEmulator } = require('./validation-device-claims');
const { buildValidationApk, nativeBuildInputs, signerDigest } = require('./validation-build');
const { inspectApk, listVerifiedApks, VALIDATION_PACKAGE } = require('./validation-apk-cache');

const REPO_ROOT = path.join(__dirname, '..');
const METRO_PORT = 8081;
const METRO_HOST = '127.0.0.1';
const APP_PACKAGE = 'com.niks0501.caneguard.validation';
const ADB = process.env.LIVE_UP_ADB || 'adb';
const DRIVER = 'agent-device';
const EXIT = { OK: 0, FAILED: 1, DEVICE_UNAVAILABLE: 3, USAGE: 64 };
/**
 * Fingerprint source skips: the 'balanced' preset (57347) plus PackageJsonScriptsAll (1024)
 * and GitIgnore (2048), so tooling edits to package.json scripts or .gitignore, such as this
 * command itself, never read as a native delta and force a rebuild.
 */
const FINGERPRINT_SOURCE_SKIPS = 57347 | 1024 | 2048;
const TIMEOUT_MS = {
  adb: 30_000,
  boot: 60_000,
  fingerprint: 180_000,
  install: 180_000,
  stubHealth: 10_000,
  metroHealth: 120_000,
  androidBundle: 240_000,
  build: 40 * 60_000,
  driver: 120_000,
};

class LiveUpError extends Error {
  constructor(code, message, fix, exitCode = EXIT.FAILED) {
    super(message);
    this.code = code;
    this.fix = fix;
    this.exitCode = exitCode;
  }
}

/** Parses 'adb devices -l' output. Only state 'device' is a ready native target. */
function parseAdbDevices(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('List of devices') && !line.startsWith('*'))
    .map((line) => {
      const [serial, state, ...detail] = line.split(/\s+/);
      return { serial, state, detail: detail.join(' ') };
    });
}

function readyDevices(devices) {
  return devices.filter((device) => device.state === 'device');
}

function pickDevice(devices, preferredSerial) {
  const ready = readyDevices(devices).filter((device) => /^emulator-\d+$/.test(device.serial));
  if (preferredSerial) {
    return ready.find((device) => device.serial === preferredSerial) ?? null;
  }
  return ready.length === 1 ? ready[0] : null;
}

/**
 * Decides what to do with the installed dev client. installedSha is the sha256 of the
 * installed base APK (null when not installed); cached lists .apk-cache/<fingerprint>/ builds.
 */
function decideClientAction({ installedSha, cached }) {
  const match = installedSha ? cached.find((apk) => apk.sha === installedSha) : null;
  if (match) {
    return { action: 'reuse', apk: match, reason: 'installed dev client matches the cached build for this fingerprint' };
  }
  if (cached.length > 0) {
    const newest = [...cached].sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    return {
      action: 'install-cached',
      apk: newest,
      reason: installedSha
        ? 'installed dev client differs from the cached build for this fingerprint'
        : 'dev client is not installed; cached build exists for this fingerprint',
    };
  }
  return {
    action: 'build',
    apk: null,
    reason: 'no cached dev client for this fingerprint (native delta or first build)',
  };
}

function describeDeviceSelectionFailure(devices, preferredSerial) {
  if (preferredSerial) {
    if (!/^emulator-\d+$/.test(preferredSerial)) return 'The requested serial is not an Android emulator.';
    const requested = devices.find((device) => device.serial === preferredSerial);
    return requested ? 'Requested emulator is ' + requested.state + '.' : 'Requested emulator is not listed.';
  }
  const emulators = devices.filter((device) => /^emulator-\d+$/.test(device.serial));
  const ready = readyDevices(emulators);
  if (ready.length > 1) return 'More than one emulator is ready; select a serial explicitly.';
  if (!emulators.length) return 'No emulator is listed.';
  return 'No emulator is ready: ' + emulators.map((device) => device.serial + ':' + device.state).join(', ') + '.';
}

function processStartTime(pid) {
  const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
  const close = stat.lastIndexOf(')');
  if (close < 0) throw new Error('The supervisor process identity is unavailable.');
  const startTime = stat.slice(close + 1).trim().split(/\s+/)[19];
  if (!/^\d+$/.test(startTime ?? '')) throw new Error('The supervisor process identity is incomplete.');
  return startTime;
}

function revisionStamp(cwd = REPO_ROOT) {
  const git = (args) => spawnSync('git', ['-C', cwd, ...args], { encoding: 'utf8' });
  const sha = git(['rev-parse', 'HEAD']).stdout?.trim() || 'unknown';
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).stdout?.trim() || 'unknown';
  const dirty = (git(['status', '--short']).stdout ?? '').trim().length > 0;
  return { sha, short: sha.slice(0, 12), branch, dirty };
}

/** Fixed evidence layout for one revision. */
function evidencePaths(revision, root = process.env.CANEGUARD_LIVE_EVIDENCE_DIR || path.join(REPO_ROOT, '.agent-device', 'test-artifacts', 'live')) {
  const dir = path.join(root, revision.dirty ? revision.short + '-dirty' : revision.short);
  return {
    root,
    dir,
    latest: path.join(root, 'latest'),
    screenshots: path.join(dir, 'screenshots'),
    db: path.join(dir, 'db'),
    transcript: path.join(dir, 'transcript.md'),
    manifest: path.join(dir, 'run.json'),
    stubLog: path.join(dir, 'stub.log'),
    metroLog: path.join(dir, 'metro.log'),
  };
}

/** The app talks to the stub; an inherited API base URL is overridden on purpose. */
function buildMetroEnv({ apiBaseUrl, today, baseEnv = process.env }) {
  return {
    ...baseEnv,
    CI: '1',
    CANEGUARD_WEB_VALIDATE_TODAY: today,
    EXPO_NO_TELEMETRY: '1',
    EXPO_PUBLIC_API_BASE_URL: apiBaseUrl,
  };
}

function buildValidationEnv({ apiBaseUrl, today, baseEnv = process.env }) {
  const url = new URL(apiBaseUrl);
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port ||
      url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Android validation requires an explicit loopback HTTP API origin.');
  }
  const env = {};
  for (const key of ['PATH', 'HOME', 'JAVA_HOME', 'ANDROID_HOME', 'ANDROID_SDK_ROOT', 'TMPDIR', 'LANG', 'AGENT_DEVICE_HOME', 'AGENT_DEVICE_CLAIMS_DIR']) {
    if (baseEnv[key]) env[key] = baseEnv[key];
  }
  return {
    ...env,
    CI: '1',
    NODE_ENV: 'development',
    CANEGUARD_ANDROID_VALIDATION: '1',
    CANEGUARD_WEB_VALIDATE_TODAY: today,
    EXPO_NO_DOTENV: '1',
    EXPO_NO_TELEMETRY: '1',
    EXPO_PUBLIC_API_BASE_URL: url.origin,
    EXPO_PUBLIC_ANDROID_VALIDATION: '1',
    EXPO_PUBLIC_VALIDATION_WORKTREE_MARKER: 'caneguard-validation-' + crypto.createHash('sha256').update(fs.realpathSync(REPO_ROOT)).digest('hex'),
  };
}

function shellQuote(value) {
  return /^[A-Za-z0-9_@%+=:,./-]+$/.test(value) ? value : "'" + value.replace(/'/g, "'\\''") + "'";
}

function formatCommand(command, args) {
  return [command, ...args].map(shellQuote).join(' ');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Polls check() until it returns truthy or the timeout elapses. Never unbounded. */
async function waitFor(check, { timeoutMs, intervalMs = 500, interrupted = () => false }) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline && !interrupted()) {
    try {
      last = await check();
      if (last) {
        return last;
      }
    } catch (error) {
      if (error instanceof LiveUpError) throw error;
      last = null;
    }
    await sleep(intervalMs);
  }
  return null;
}

function httpGet(url, timeoutMs = 3000) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        body += chunk.slice(0, 200);
      });
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
  });
}

async function prewarmAndroidBundle(metroUrl, marker, interruption) {
  const origin = new URL(metroUrl);
  const signal = AbortSignal.any([interruption, AbortSignal.timeout(TIMEOUT_MS.androidBundle)]);
  const manifestResponse = await fetch(origin, {
    headers: { 'expo-platform': 'android', accept: 'application/expo+json' },
    redirect: 'error', signal,
  });
  if (!manifestResponse.ok) throw new Error('Metro did not return an Android development manifest.');
  const manifest = await manifestResponse.json();
  if (typeof manifest.launchAsset?.url !== 'string') throw new Error('The development manifest has no bundle URL.');
  const bundleUrl = new URL(manifest.launchAsset.url, origin);
  if (bundleUrl.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(bundleUrl.hostname) ||
      bundleUrl.port !== origin.port || bundleUrl.username || bundleUrl.password ||
      bundleUrl.searchParams.get('platform') !== 'android') {
    throw new Error('The development manifest points outside the owned Android Metro origin.');
  }
  bundleUrl.hostname = origin.hostname;
  const bundle = await fetch(bundleUrl, { redirect: 'error', signal });
  if (!bundle.ok || !bundle.body) throw new Error('The Android bundle request failed.');
  let bytes = 0;
  let tail = '';
  let found = false;
  const decoder = new TextDecoder();
  for await (const chunk of bundle.body) {
    bytes += chunk.length;
    if (bytes > 128 * 1024 * 1024) throw new Error('The Android bundle exceeded the size limit.');
    const text = tail + decoder.decode(chunk, { stream: true });
    found ||= text.includes(marker);
    tail = text.slice(-marker.length);
  }
  if (!found) throw new Error('The Android bundle does not contain this worktree marker.');
  return { url: bundleUrl.toString(), bytes };
}

function createTranscript(paths, revision) {
  fs.mkdirSync(paths.screenshots, { recursive: true });
  fs.mkdirSync(paths.db, { recursive: true });
  if (!fs.existsSync(paths.transcript)) {
    fs.writeFileSync(
      paths.transcript,
      [
        '# Live validation transcript',
        '',
        '- revision: ' + revision.sha + (revision.dirty ? ' (dirty worktree)' : ''),
        '- branch: ' + revision.branch,
        '- driver: ' + DRIVER + ' (every navigation/input command is logged below verbatim)',
        '',
        '| time (UTC) | command | exit |',
        '| --- | --- | --- |',
        '',
      ].join('\n'),
    );
  }
  return {
    log(command, exit) {
      const cell = command.replace(/\|/g, '\\|').replace(/\n/g, ' ');
      fs.appendFileSync(paths.transcript, '| ' + new Date().toISOString() + ' | ' + '`' + cell + '`' + ' | ' + exit + ' |\n');
    },
    note(text) {
      fs.appendFileSync(paths.transcript, '\n' + text + '\n\n');
    },
  };
}

function writeManifest(paths, data) {
  fs.mkdirSync(paths.dir, { recursive: true });
  fs.writeFileSync(paths.manifest, JSON.stringify(data, null, 2) + '\n');
  try {
    const current = fs.lstatSync(paths.latest);
    if (current.isSymbolicLink() && /^[0-9a-f]{12}(?:-dirty)?$/.test(fs.readlinkSync(paths.latest))) {
      fs.unlinkSync(paths.latest);
    } else {
      return;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') return;
  }
  try {
    fs.symlinkSync(path.basename(paths.dir), paths.latest);
  } catch {
    // The fixed per-revision path is authoritative if the convenience link cannot be created.
  }
}

function makeRunner(transcript) {
  return function run(command, args, { timeoutMs = TIMEOUT_MS.adb, cwd = REPO_ROOT, env } = {}) {
    const result = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: env ?? process.env,
      maxBuffer: 64 * 1024 * 1024,
      timeout: timeoutMs,
    });
    const timedOut = result.error && result.error.code === 'ETIMEDOUT';
    const exit = timedOut ? 'timeout ' + timeoutMs + 'ms' : result.status === null ? 'error' : result.status;
    transcript.log(formatCommand(command, args), exit);
    return {
      ok: result.status === 0,
      missing: result.error && result.error.code === 'ENOENT',
      timedOut: Boolean(timedOut),
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  };
}

function generateFingerprint(run, env) {
  const bin = path.join(REPO_ROOT, 'node_modules', '.bin', 'fingerprint');
  if (!fs.existsSync(bin)) {
    throw new LiveUpError('NO_DEPENDENCIES', 'node_modules is missing, so the expo fingerprint cannot be computed.', 'npm ci');
  }
  const result = run(bin, ['fingerprint:generate', '--platform', 'android', '--source-skips', String(FINGERPRINT_SOURCE_SKIPS)], { env, timeoutMs: TIMEOUT_MS.fingerprint });
  const hash = (() => {
    try {
      return JSON.parse(result.stdout).hash;
    } catch {
      return null;
    }
  })();
  if (!result.ok || !hash) {
    throw new LiveUpError('FINGERPRINT_FAILED', 'The expo fingerprint could not be computed: ' + (result.stderr || result.stdout).slice(0, 300), 'npm run live:up -- --help');
  }
  return hash;
}

function installedApkIdentity(run, serial, paths) {
  const pm = run(ADB, ['-s', serial, 'shell', 'pm', 'path', APP_PACKAGE]);
  if (!pm.ok) throw new Error('Could not inspect the installed validation package.');
  const remote = pm.stdout
    .split('\n')
    .map((line) => line.trim().replace(/^package:/, ''))
    .find((line) => line.endsWith('base.apk'));
  if (!remote) return null;
  const local = path.join(paths.dir, 'installed-base.apk');
  const pull = run(ADB, ['-s', serial, 'pull', remote, local], { timeoutMs: TIMEOUT_MS.install });
  if (!pull.ok || !fs.existsSync(local)) throw new Error('Could not read the installed validation APK.');
  return inspectApk(local);
}

function reverseMappings(run, serial) {
  const result = run(ADB, ['-s', serial, 'reverse', '--list']);
  if (!result.ok) throw new Error('Could not inspect the selected emulator reverse mappings.');
  return result.stdout.split('\n').map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 3)
    .map(([device, local, remote]) => ({ device, local, remote }));
}

function verifyReverses(run, serial, ports, owned, beforeCreate) {
  const before = reverseMappings(run, serial);
  for (const port of ports) {
    const socket = 'tcp:' + port;
    if (before.some((mapping) => mapping.local === socket)) {
      throw new LiveUpError('REVERSE_BUSY', 'The emulator already has a mapping for ' + socket + '.', 'Coordinate the existing mapping with its owner.');
    }
    beforeCreate(socket);
    const result = run(ADB, ['-s', serial, 'reverse', '--no-rebind', socket, socket]);
    if (!result.ok) throw new LiveUpError('REVERSE_FAILED', 'Could not create the owned mapping for ' + socket + '.', 'Inspect the selected emulator mappings.');
    owned.push(socket);
  }
  const after = reverseMappings(run, serial);
  if (owned.some((socket) => !after.some((mapping) => mapping.local === socket && mapping.remote === socket))) {
    throw new LiveUpError('REVERSE_MISSING', 'An owned emulator mapping did not match its requested port.', 'Inspect the selected emulator mappings.');
  }
  return after;
}

function removeOwnedReverses(run, serial, owned) {
  if (!serial || !owned.length) return [];
  const current = reverseMappings(run, serial);
  const pending = [];
  for (const socket of owned) {
    const mapping = current.find((entry) => entry.local === socket);
    if (!mapping) continue;
    if (mapping.remote !== socket || !run(ADB, ['-s', serial, 'reverse', '--remove', socket]).ok) pending.push(socket);
  }
  return pending;
}

async function stopOwnedMetro(child) {
  if (!child || !child.pid || child.exitCode !== null || child.signalCode !== null || child.startError) return;
  const exited = new Promise((resolve) => child.once('exit', () => resolve(true)));
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch (error) {
    if (error.code === 'ESRCH') return;
    throw error;
  }
  let timer;
  const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve(false), 5000); });
  const stopped = await Promise.race([exited, deadline]);
  clearTimeout(timer);
  if (!stopped) throw new Error('The owned Metro process did not exit.');
}

function startMetro(env, logFile) {
  const expo = path.join(REPO_ROOT, 'node_modules', '.bin', 'expo');
  if (!fs.existsSync(expo)) {
    throw new LiveUpError('NO_DEPENDENCIES', 'node_modules is missing, so Metro cannot start.', 'npm ci');
  }
  const out = fs.openSync(logFile, 'w');
  try {
    const child = spawn(expo, ['start', '--dev-client', '--host', 'localhost', '--port', String(METRO_PORT)], {
      cwd: REPO_ROOT,
      detached: true,
      env,
      stdio: ['ignore', out, out],
    });
    child.on('error', (error) => { child.startError = error; });
    return child;
  } finally {
    fs.closeSync(out);
  }
}

async function up(argv, deps = {}) {
  const exitAfterReady = argv.includes('--exit-after-ready');
  const revision = revisionStamp();
  const paths = evidencePaths(revision, deps.evidenceRoot);
  let previousManifest;
  try {
    let previousPath = paths.manifest;
    try {
      const target = fs.readlinkSync(paths.latest);
      if (!/^[0-9a-f]{12}(?:-dirty)?$/.test(target)) throw new Error('Invalid previous run link.');
      previousPath = path.join(paths.root, target, 'run.json');
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'EINVAL') throw error;
    }
    previousManifest = JSON.parse(fs.readFileSync(previousPath, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('The previous validation run record cannot be read.');
  }
  const transcript = createTranscript(paths, revision);
  const run = makeRunner(transcript);
  const manifest = {
    driver: DRIVER,
    revision: revision.sha,
    branch: revision.branch,
    dirty: revision.dirty,
    startedAt: new Date().toISOString(),
    result: 'FAILED',
    evidence: path.relative(REPO_ROOT, paths.dir),
    supervisorPid: process.pid,
    supervisorStart: processStartTime(process.pid),
    session: 'validation-' + crypto.randomUUID(),
    package: APP_PACKAGE,
  };
  manifest.stateDir = path.join(paths.dir, manifest.session);
  if (previousManifest?.pendingCleanup) manifest.pendingCleanup = previousManifest.pendingCleanup;
  if (previousManifest?.cleanupError) manifest.cleanupError = previousManifest.cleanupError;
  const stubUrl = 'http://' + DEFAULT_STUB_API_HOST + ':' + DEFAULT_STUB_API_PORT;
  const metroUrl = 'http://' + METRO_HOST + ':' + METRO_PORT;
  let stub;
  let metro;
  let lane;
  let serial;
  let driverEnv;
  let sessionAttempted = false;
  let interrupted = false;
  const controller = new AbortController();
  const onSignal = () => { interrupted = true; controller.abort(); };
  const checkInterrupted = () => {
    if (interrupted) throw new LiveUpError('INTERRUPTED', 'Validation preparation was interrupted.', 'Restart preparation after owned resources are released.');
  };
  process.on('SIGINT', onSignal);
  process.on('SIGTERM', onSignal);
  process.on('SIGTSTP', onSignal);
  const ownedReverses = [];
  const teardown = async () => {
    if (sessionAttempted) {
      const close = run(DRIVER, ['close', '--session', manifest.session, '--state-dir', manifest.stateDir], { timeoutMs: TIMEOUT_MS.driver, env: driverEnv });
      const stop = run(DRIVER, ['daemon', 'stop', '--state-dir', manifest.stateDir], { timeoutMs: TIMEOUT_MS.driver, env: driverEnv });
      if (!close.ok || !stop.ok) manifest.cleanupError = 'The owned driver session or daemon did not close cleanly.';
    }
    try {
      const pending = removeOwnedReverses(run, serial, ownedReverses);
      if (ownedReverses.length && manifest.pendingCleanup?.serial === serial) {
        const uncertain = manifest.pendingCleanup.mappings.filter((socket) => !ownedReverses.includes(socket));
        const mappings = [...new Set([...uncertain, ...pending])];
        if (mappings.length) manifest.pendingCleanup = { serial, mappings };
        else delete manifest.pendingCleanup;
      }
    } catch {
      if (serial && ownedReverses.length) manifest.pendingCleanup = { serial, mappings: [...ownedReverses] };
    }
    try {
      await stopOwnedMetro(metro);
    } catch {
      manifest.cleanupError = 'The owned Metro process did not close cleanly.';
    }
    if (stub) {
      try {
        await stub.close();
      } catch {
        manifest.cleanupError = 'The owned stub server could not be closed.';
      }
    }
    if (lane) {
      const heldLane = lane;
      lane = undefined;
      try {
        await heldLane.release();
      } catch {
        manifest.cleanupError = 'The validation lane did not close cleanly.';
      }
    }
  };

  try {
    lane = await acquireDeviceLane();
    checkInterrupted();
    // 1. Device. No ready native target is a recorded outcome, not a pass.
    const devicesRun = run(ADB, ['devices', '-l']);
    if (devicesRun.missing) {
      throw new LiveUpError('ADB_MISSING', 'adb is not on PATH.', 'npm run web:validate  # fallback only; record device-unavailable, then install platform-tools for the phone route', EXIT.DEVICE_UNAVAILABLE);
    }
    const devices = parseAdbDevices(devicesRun.stdout);
    const device = pickDevice(devices, process.env.ANDROID_SERIAL);
    if (!device) {
      throw new LiveUpError('DEVICE_UNAVAILABLE', describeDeviceSelectionFailure(devices, process.env.ANDROID_SERIAL), 'npm run web:validate', EXIT.DEVICE_UNAVAILABLE);
    }
    manifest.device = device;
    serial = device.serial;
    driverEnv = buildValidationEnv({ apiBaseUrl: stubUrl, today: REFERENCE_TIME.slice(0, 10) });
    try {
      requireUnclaimedEmulator((command, args) => run(command, args, { env: driverEnv }), device.serial);
    } catch (error) {
      throw new LiveUpError('DEVICE_CLAIMED', error.message, 'Coordinate claim release with the device owner.');
    }
    if (previousManifest?.cleanupError) {
      throw new LiveUpError('CLEANUP_PENDING', 'A previous run did not close an owned resource cleanly.', 'Coordinate cleanup with the resource owner.');
    }
    if (previousManifest?.pendingCleanup) {
      const pending = previousManifest.pendingCleanup;
      if (pending.serial !== device.serial || !Array.isArray(pending.mappings)) {
        throw new LiveUpError('CLEANUP_PENDING', 'A previous run has unresolved cleanup for a different or unknown emulator.', 'Coordinate cleanup with the emulator owner.');
      }
      const current = reverseMappings(run, device.serial);
      if (current.some((mapping) => pending.mappings.includes(mapping.local))) {
        throw new LiveUpError('CLEANUP_PENDING', 'A previous run left a mapping whose ownership cannot be confirmed.', 'Coordinate cleanup with the emulator owner.');
      }
      delete manifest.pendingCleanup;
    }
    const booted = await waitFor(() => {
      const result = run(ADB, ['-s', device.serial, 'shell', 'getprop', 'sys.boot_completed']);
      return result.ok && result.stdout.trim() === '1';
    }, { timeoutMs: TIMEOUT_MS.boot, interrupted: () => interrupted });
    checkInterrupted();
    if (!booted) {
      throw new LiveUpError('BOOT_TIMEOUT', 'The selected emulator did not report boot completion within the bound.', 'Coordinate with the emulator owner; do not restart it.', EXIT.DEVICE_UNAVAILABLE);
    }

    // 2. Verify the validation signer and cache before selecting an APK.
    const validationEnv = driverEnv;
    const fingerprint = generateFingerprint(run, validationEnv);
    manifest.fingerprint = fingerprint;
    const cacheRoot = deps.cacheRoot ?? path.join(REPO_ROOT, '.apk-cache');
    const signerHome = path.join(cacheRoot, 'validation-debug-home');
    const keystore = path.join(signerHome, '.android', 'debug.keystore');
    const installed = installedApkIdentity(run, device.serial, paths);
    let cached = [];
    if (fs.existsSync(keystore)) {
      for (const component of [cacheRoot, signerHome, path.dirname(keystore)]) {
        if (!fs.lstatSync(component).isDirectory()) throw new Error('The validation signer path must contain only directories.');
      }
      if (!fs.lstatSync(keystore).isFile()) throw new Error('The validation signer must be a regular file.');
      const certSha256 = signerDigest(run, keystore, { ...validationEnv, HOME: signerHome, LC_ALL: 'C' });
      if (installed && (installed.packageName !== VALIDATION_PACKAGE || installed.certSha256 !== certSha256 ||
          installed.abis.length !== 1 || installed.abis[0] !== 'x86_64')) {
        throw new LiveUpError('INSTALLED_IDENTITY_MISMATCH', 'The installed validation APK has an unexpected package, signer or ABI.', 'Coordinate the existing validation app with its owner; do not uninstall it.');
      }
      cached = listVerifiedApks(cacheRoot, {
        packageName: VALIDATION_PACKAGE,
        abi: 'x86_64',
        fingerprint,
        buildInputs: nativeBuildInputs(REPO_ROOT, 'x86_64'),
        certSha256,
      });
    } else if (installed) {
      throw new LiveUpError('SIGNER_UNAVAILABLE', 'The installed validation APK cannot be matched to this worktree signer.', 'Coordinate the existing validation app with its owner; do not uninstall it.');
    }
    const decision = decideClientAction({ cached, installedSha: installed?.sha256 ?? null });
    manifest.devClient = { action: decision.action, reason: decision.reason, apkSha: decision.apk?.sha ?? null };
    if (decision.action === 'build') {
      throw new LiveUpError('NATIVE_DELTA', decision.reason + '. Fingerprint ' + fingerprint + '.', 'npm run live:build');
    }
    if (decision.action === 'install-cached') {
      const install = run(ADB, ['-s', device.serial, 'install', '-r', decision.apk.file], { timeoutMs: TIMEOUT_MS.install });
      if (!install.ok) {
        throw new LiveUpError('INSTALL_FAILED', 'Installing the verified validation APK failed: ' + install.stderr.trim().slice(0, 200), 'Inspect the validation package and signer; do not uninstall the ordinary app.');
      }
      const installedAfter = installedApkIdentity(run, device.serial, paths);
      if (!installedAfter || installedAfter.sha256 !== decision.apk.sha || installedAfter.packageName !== VALIDATION_PACKAGE) {
        throw new LiveUpError('INSTALL_IDENTITY_MISMATCH', 'The installed validation APK does not match the verified cached bytes.', 'Stop and coordinate package inspection.');
      }
    }

    checkInterrupted();
    // 3. Stub API and Metro on fixed ports, each waited on its health endpoint.
    const today = REFERENCE_TIME.slice(0, 10);
    try {
      stub = await startStubServer({
        host: DEFAULT_STUB_API_HOST,
        log: (line) => fs.appendFileSync(paths.stubLog, line + '\n'),
        port: DEFAULT_STUB_API_PORT,
        scenario: MOBILE_SCENARIO,
        today,
      });
    } catch (error) {
      throw new LiveUpError('STUB_PORT', 'The stub API could not start on :' + DEFAULT_STUB_API_PORT + ': ' + error.message, "ss -ltnp '( sport = :" + DEFAULT_STUB_API_PORT + ' or sport = :' + METRO_PORT + " )'");
    }
    if ((await httpGet(metroUrl + '/status')) !== null) {
      throw new LiveUpError('METRO_PORT', 'Something already answers on :' + METRO_PORT + '; a fixed-port Metro must be the one this command starts.', "ss -ltnp '( sport = :" + METRO_PORT + " )'");
    }
    metro = startMetro(buildValidationEnv({ apiBaseUrl: stub.baseUrl, today }), paths.metroLog);
    transcript.log('expo start --dev-client --host localhost --port ' + METRO_PORT + ' (EXPO_PUBLIC_API_BASE_URL=' + stub.baseUrl + ')', 'started');
    const stubUp = await waitFor(async () => {
      const res = await httpGet(stubUrl + '/__validation__/health');
      try {
        const body = JSON.parse(res?.body ?? '');
        return res.status === 200 && body.service === 'caneguard-validation-stub' && body.scenario === MOBILE_SCENARIO;
      } catch {
        return false;
      }
    }, { timeoutMs: TIMEOUT_MS.stubHealth, interrupted: () => interrupted });
    checkInterrupted();
    if (!stubUp) {
      throw new LiveUpError('STUB_UNHEALTHY', 'The stub API did not answer on ' + stubUrl + ' within ' + TIMEOUT_MS.stubHealth + 'ms.', 'tail ' + paths.stubLog);
    }
    const metroUp = await waitFor(async () => {
      if (metro.startError || metro.exitCode !== null) {
        throw new LiveUpError('METRO_EXITED', 'Metro exited or failed to start.', 'Inspect the owned Metro log.');
      }
      const res = await httpGet(metroUrl + '/status');
      return res && res.body.includes('packager-status:running');
    }, { timeoutMs: TIMEOUT_MS.metroHealth, interrupted: () => interrupted });
    checkInterrupted();
    if (!metroUp) {
      throw new LiveUpError('METRO_UNHEALTHY', 'Metro did not report packager-status:running on ' + metroUrl + ' within ' + TIMEOUT_MS.metroHealth + 'ms.', 'tail -40 ' + paths.metroLog);
    }

    // 4. Reverses so the phone reaches both servers on 127.0.0.1.
    manifest.reverse = verifyReverses(run, device.serial, [METRO_PORT, DEFAULT_STUB_API_PORT], ownedReverses, (socket) => {
      manifest.pendingCleanup = { serial: device.serial, mappings: [...ownedReverses, socket] };
      writeManifest(paths, manifest);
    });
    try {
      manifest.bundle = await prewarmAndroidBundle(metroUrl, validationEnv.EXPO_PUBLIC_VALIDATION_WORKTREE_MARKER, controller.signal);
      checkInterrupted();
    } catch (error) {
      throw new LiveUpError('ANDROID_BUNDLE_FAILED', error.message, 'Inspect the owned Metro log and Android manifest.');
    }

    fs.mkdirSync(manifest.stateDir);
    sessionAttempted = true;
    const opened = run(DRIVER, ['open', APP_PACKAGE, '--foreground', '--platform', 'android', '--serial', device.serial, '--session', manifest.session, '--state-dir', manifest.stateDir, '--metro-host', METRO_HOST, '--metro-port', String(METRO_PORT)], { timeoutMs: TIMEOUT_MS.driver, env: validationEnv });
    if (!opened.ok) throw new LiveUpError('DRIVER_OPEN_FAILED', 'The validation app session did not open.', 'Inspect the owned driver session and emulator state.');
    checkInterrupted();

    // 5. READY.
    manifest.result = 'READY';
    manifest.stub = stubUrl;
    manifest.metro = metroUrl;
    manifest.readyAt = new Date().toISOString();
    writeManifest(paths, manifest);
    transcript.note('READY at ' + manifest.readyAt + ' on ' + device.serial + '; all later commands are agent-device commands logged via npm run live:ad.');
    console.log('READY');
    console.log('  revision    ' + revision.sha + (revision.dirty ? ' (dirty)' : ''));
    console.log('  device      ' + device.serial + ' (' + device.detail + ')');
    console.log('  dev client  ' + decision.action + ' ' + (decision.apk?.sha ?? '') + ' fingerprint ' + fingerprint);
    console.log('  stub API    ' + stubUrl + '  (fake accounts only; reversed to the phone)');
    console.log('  Metro       ' + metroUrl + '  (reversed; API base URL = stub)');
    console.log('  driver      ' + DRIVER + ' via: npm run live:ad -- <agent-device args>');
    console.log('  evidence    ' + path.relative(REPO_ROOT, paths.dir) + '/ (screenshots/, db/, transcript.md, run.json)');
    console.log('  connect     adb -s ' + device.serial + " shell am start -a android.intent.action.VIEW -d 'exp://127.0.0.1:" + METRO_PORT + "'");

    if (exitAfterReady) {
      await teardown();
      manifest.result = manifest.pendingCleanup || manifest.cleanupError ? 'CLEANUP_PENDING' : 'STOPPED';
      writeManifest(paths, manifest);
      return manifest.pendingCleanup || manifest.cleanupError ? EXIT.FAILED : EXIT.OK;
    }
    return await new Promise((resolve) => {
      let stopping = false;
      const stop = (result) => {
        if (stopping) return;
        stopping = true;
        void teardown().then(() => {
          manifest.result = manifest.pendingCleanup || manifest.cleanupError ? 'CLEANUP_PENDING' : 'STOPPED';
          writeManifest(paths, manifest);
          resolve(manifest.pendingCleanup || manifest.cleanupError ? EXIT.FAILED : result);
        }).catch(() => resolve(EXIT.FAILED));
      };
      process.once('SIGINT', () => stop(EXIT.OK));
      process.once('SIGTERM', () => stop(EXIT.OK));
      metro.once('exit', () => {
        console.error('live:up: Metro exited; stopping.');
        stop(EXIT.FAILED);
      });
    });
  } catch (error) {
    await teardown();
    if (!(error instanceof LiveUpError)) {
      throw error;
    }
    manifest.result = error.exitCode === EXIT.DEVICE_UNAVAILABLE ? 'DEVICE_UNAVAILABLE' : 'FAILED';
    manifest.failureCode = error.code;
    manifest.reason = error.message;
    manifest.fix = error.fix;
    if (manifest.result === 'DEVICE_UNAVAILABLE') {
      manifest.verdict = 'inconclusive: no ready native target; web fallback (npm run web:validate) is device-unavailable, not pass';
      manifest.fallback = 'npm run web:validate';
    }
    writeManifest(paths, manifest);
    console.error('live:up ' + manifest.result + ': ' + error.message);
    if (manifest.verdict) {
      console.error('live:up ' + manifest.verdict);
    }
    console.error('live:up fix: ' + error.fix);
    console.error('live:up record: ' + path.relative(REPO_ROOT, paths.manifest));
    return error.exitCode;
  } finally {
    process.removeListener('SIGINT', onSignal);
    process.removeListener('SIGTERM', onSignal);
    process.removeListener('SIGTSTP', onSignal);
  }
}

function ad(args) {
  const allowed = new Set(['snapshot', 'click', 'press', 'fill', 'type', 'scroll', 'back', 'wait', 'is', 'get', 'find', 'screenshot']);
  const forbidden = /^--(?:session|state-dir|platform|serial|device|udid|target|physical|force|overwrite)(?:=|$)/;
  const reload = args.length === 2 && args[0] === 'metro' && args[1] === 'reload';
  const seedRoute = args.length === 2 && args[0] === 'route' && args[1] === 'storage-debug';
  if ((!allowed.has(args[0]) && !reload && !seedRoute) || args.some((arg) => forbidden.test(arg))) {
    console.error('live:ad requires a navigation, inspection, or scoped Metro reload command without device or session overrides.');
    return EXIT.USAGE;
  }
  if (reload) args = ['metro', 'reload', '--metro-host', '127.0.0.1', '--metro-port', String(METRO_PORT)];
  if (seedRoute) args = ['open', APP_PACKAGE, '--launch-url', 'caneguard-validation://storage-debug'];
  const revision = revisionStamp();
  const currentPaths = evidencePaths(revision);
  let paths;
  let manifest;
  try {
    const latest = fs.readlinkSync(currentPaths.latest);
    if (!/^[0-9a-f]{12}(?:-dirty)?$/.test(latest)) throw new Error('Invalid run record link.');
    paths = evidencePaths({ short: latest.slice(0, 12), dirty: latest.endsWith('-dirty') }, currentPaths.root);
    manifest = JSON.parse(fs.readFileSync(paths.manifest, 'utf8'));
    if (manifest.result !== 'READY' || manifest.package !== APP_PACKAGE ||
        !/^emulator-\d+$/.test(manifest.device?.serial ?? '') ||
        !/^validation-[0-9a-f-]{36}$/.test(manifest.session ?? '') ||
        manifest.stateDir !== path.join(paths.dir, manifest.session) ||
        !Number.isInteger(manifest.supervisorPid) || manifest.supervisorPid <= 0 ||
        processStartTime(manifest.supervisorPid) !== manifest.supervisorStart) {
      throw new Error('The current validation supervisor is not ready.');
    }
  } catch {
    console.error('live:ad requires the current ready validation supervisor.');
    return EXIT.FAILED;
  }
  const transcript = createTranscript(paths, revision);
  const driverArgs = [...args, '--session', manifest.session, '--state-dir', manifest.stateDir];
  const env = buildValidationEnv({ apiBaseUrl: manifest.stub, today: REFERENCE_TIME.slice(0, 10) });
  const result = spawnSync(DRIVER, driverArgs, { cwd: REPO_ROOT, env, stdio: 'inherit', timeout: TIMEOUT_MS.driver });
  const timedOut = result.error && result.error.code === 'ETIMEDOUT';
  transcript.log(formatCommand(DRIVER, driverArgs), timedOut ? 'timeout ' + TIMEOUT_MS.driver + 'ms' : result.status ?? 'error');
  return timedOut || result.status === null ? EXIT.FAILED : result.status;
}

function build() {
  const revision = revisionStamp();
  const paths = evidencePaths(revision);
  const run = makeRunner(createTranscript(paths, revision));
  try {
    const env = buildValidationEnv({ apiBaseUrl: 'http://127.0.0.1:' + DEFAULT_STUB_API_PORT, today: REFERENCE_TIME.slice(0, 10) });
    const fingerprint = generateFingerprint(run, env);
    const result = buildValidationApk({
      root: REPO_ROOT,
      cacheRoot: path.join(REPO_ROOT, '.apk-cache'),
      env,
      run,
      fingerprint,
      revision: revision.sha,
      timeoutMs: TIMEOUT_MS.build,
    });
    console.log('live:build OK fingerprint ' + fingerprint + ' apk sha ' + result.sha);
    return EXIT.OK;
  } catch (error) {
    console.error('live:build FAILED: ' + error.message);
    return EXIT.FAILED;
  }
}

async function main(argv = process.argv.slice(2)) {
  const [command, ...rest] = argv;
  if (command === 'ad') {
    return ad(rest);
  }
  if (command === 'build') {
    const cacheRoot = path.join(REPO_ROOT, '.apk-cache');
    fs.mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(cacheRoot).isDirectory()) throw new Error('The validation cache root must not be a link.');
    const buildLock = path.join(cacheRoot, 'validation-build.lock');
    const lane = await acquireDeviceLane({ lockPath: buildLock });
    try {
      return build();
    } finally {
      await lane.release();
    }
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('npm run live:up [-- --exit-after-ready] | live:ad -- <agent-device args> | live:build. See docs/qa/live-validation.md.');
    return EXIT.OK;
  }
  return await up(argv);
}

if (require.main === module) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error('live:up crashed: ' + (error && error.stack ? error.stack : error));
      process.exitCode = EXIT.FAILED;
    },
  );
}

module.exports = {
  EXIT,
  METRO_PORT,
  buildMetroEnv,
  buildValidationEnv,
  decideClientAction,
  describeDeviceSelectionFailure,
  evidencePaths,
  formatCommand,
  main,
  parseAdbDevices,
  pickDevice,
  readyDevices,
  waitFor,
};
