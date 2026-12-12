#!/usr/bin/env node

// Local Android preparation, driving and APK build. See docs/qa/live-validation.md.

const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { execFile, spawn, spawnSync } = require('node:child_process');

const {
  DEFAULT_STUB_API_HOST,
  DEFAULT_STUB_API_PORT,
  startStubServer,
} = require('../validation/stub-api/server');
const { MOBILE_SCENARIO, REFERENCE_TIME, REPORT_IDS } = require('../validation/stub-api/mobile-scenario');
const { acquireDeviceLane } = require('./validation-device-lane');
const { requireUnclaimedEmulator } = require('./validation-device-claims');
const { buildValidationApk, templateSignerDigest } = require('./validation-build');
const { downloadValidationApk } = require('./validation-apk-download');
const { listVerifiedApks, projectCacheRoot } = require('./validation-apk-cache');
const { VALIDATION_API, PAIRED_API, VALIDATION_PACKAGE: APP_PACKAGE } = require('./android-validation-identity');
const { ownedDriverCloseArgs, scopedRequest, startRunDriver, requestRunDriver } = require('./validation-run-driver');
const { recoverJournal } = require('./validation-recovery');
const { reconcileDeadOwner, reconcileRebootOwner } = require('./validation-reconcile');
const { privateStateRoot } = require('./validation-state-path');
const { probeStub, setConnectivity, snapshotConnectivity } = require('./validation-connectivity');
const { addPhoto, photoIdentity, photoState, removePhoto } = require('./validation-photo');
const { DEFAULT_AVD, resolveValidationAvd } = require('./validation-avd');
const { requireLockedDependencies } = require('./validation-dependencies');
const { saveCloseDiagnostic } = require('./validation-close-diagnostic');

const REPO_ROOT = fs.realpathSync(path.join(__dirname, '..'));
const METRO_PORT = 8081;
const METRO_HOST = '127.0.0.1';
const EMULATOR_HOST = '10.0.2.2';
const PAIRED_HOST_API = 'http://127.0.0.1:8089';
const PAIRED_WEB = 'http://127.0.0.1:4179';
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
  if (installedSha && cached.length > 0) return { action: 'refuse', reason: 'installed dev client differs from the verified cached build' };
  if (cached.length > 0) {
    const newest = [...cached].sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
    return {
      action: 'install-cached',
      apk: newest,
      reason: 'dev client is not installed; cached build exists for this fingerprint',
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
  root = path.resolve(root);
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
    driverErrorLog: path.join(dir, 'driver-errors.log'),
  };
}

function buildValidationEnv({ apiBaseUrl, today, baseEnv = process.env, paired = false }) {
  const url = new URL(apiBaseUrl);
  if (apiBaseUrl !== (paired ? PAIRED_API : VALIDATION_API)) {
    throw new Error('Android validation requires the selected fixed emulator-host API origin.');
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
    ...(paired ? { CANEGUARD_ANDROID_PAIRED_VALIDATION: '1' } : {}),
    CANEGUARD_WEB_VALIDATE_TODAY: today,
    EXPO_NO_DOTENV: '1',
    EXPO_NO_TELEMETRY: '1',
    REACT_NATIVE_PACKAGER_HOSTNAME: EMULATOR_HOST,
    EXPO_PUBLIC_API_BASE_URL: url.origin,
    EXPO_PUBLIC_ANDROID_VALIDATION: '1',
    EXPO_PUBLIC_VALIDATION_WORKTREE_MARKER: 'caneguard-validation-' + crypto.createHash('sha256').update(fs.realpathSync(REPO_ROOT)).digest('hex'),
  };
}

async function requireFreeLoopbackPort(port) {
  await new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => server.close(resolve));
  });
}

const PAIRED_PORTS = [8089, 4179];

async function requirePortsReleased(ports, { attempts = 25, delayMs = 200 } = {}) {
  for (const port of ports) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await requireFreeLoopbackPort(port);
        break;
      } catch (error) {
        if (attempt >= attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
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
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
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
    headers: { 'expo-platform': 'android', accept: 'application/expo+json', host: EMULATOR_HOST + ':' + origin.port },
    redirect: 'error', signal,
  });
  if (!manifestResponse.ok) throw new Error('Metro did not return an Android development manifest.');
  const manifest = await manifestResponse.json();
  if (typeof manifest.launchAsset?.url !== 'string') throw new Error('The development manifest has no bundle URL.');
  const bundleUrl = new URL(manifest.launchAsset.url, origin);
  if (bundleUrl.protocol !== 'http:' || bundleUrl.hostname !== EMULATOR_HOST ||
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
  writeJsonAtomic(paths.manifest, data);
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

function writeJsonAtomic(file, value) {
  const staging = file + '.' + crypto.randomUUID();
  try {
    fs.writeFileSync(staging, JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    fs.renameSync(staging, file);
  } finally {
    fs.rmSync(staging, { force: true });
  }
}

function makeRunner(transcript) {
  return function run(command, args, { timeoutMs = TIMEOUT_MS.adb, cwd = REPO_ROOT, env, input } = {}) {
    const result = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: env ?? process.env,
      input,
      maxBuffer: 64 * 1024 * 1024,
      timeout: timeoutMs,
    });
    const timedOut = result.error && result.error.code === 'ETIMEDOUT';
    const exit = timedOut ? 'timeout ' + timeoutMs + 'ms' : result.status === null ? 'error' : result.status;
    transcript.log(formatCommand(command, args), exit);
    return {
      ok: result.status === 0,
      status: result.status,
      missing: result.error && result.error.code === 'ENOENT',
      timedOut: Boolean(timedOut),
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  };
}

function makeAsyncRunner(transcript) {
  return function runAsync(command, args, { timeoutMs = TIMEOUT_MS.adb, cwd = REPO_ROOT, env, input } = {}) {
    return new Promise((resolve) => {
      const child = execFile(command, args, { cwd, env: env ?? process.env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs }, (error, stdout, stderr) => {
        const timedOut = Boolean(error?.killed && error?.signal === 'SIGTERM');
        const status = error ? (typeof error.code === 'number' ? error.code : null) : 0;
        transcript.log(formatCommand(command, args), timedOut ? 'timeout ' + timeoutMs + 'ms' : status === null ? 'error' : status);
        resolve({ ok: !error, status, missing: error?.code === 'ENOENT', timedOut, stdout: stdout ?? '', stderr: stderr ?? '' });
      });
      child.stdin?.end(input);
    });
  };
}

function driverStateRoot(worktree = REPO_ROOT) {
  const parent = `/run/user/${process.getuid()}`;
  const stat = fs.lstatSync(parent);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error('The user runtime directory must be private.');
  const root = privateStateRoot(worktree);
  try { fs.mkdirSync(root, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.uid !== process.getuid() || (rootStat.mode & 0o077)) throw new Error('The validation driver state root must be private.');
  return root;
}

function recordDriverError(file, operation, result) {
  if (result.ok) return;
  const fd = fs.openSync(file, fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, 0o600);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || (stat.mode & 0o077)) throw new Error('The driver error log must be a private regular file.');
    fs.writeFileSync(fd, `${operation} (status ${result.status ?? 'unavailable'}):\n${(result.stderr || '(no stderr)').slice(0, 16384)}\n`);
  } finally { fs.closeSync(fd); }
}

function stopOwnedDriver({ run, serial, session, stateDir, driverEnv, paths, laneHeld }) {
  const [closeArgs, stopArgs] = ownedDriverCloseArgs({ serial, session, stateDir });
  const close = run(DRIVER, closeArgs, { timeoutMs: TIMEOUT_MS.driver, env: driverEnv });
  let cleanupError;
  if (!close.ok) {
    try {
      saveCloseDiagnostic({ result: close, stateDir, session, evidenceDir: paths.dir, serial, laneHeld, run, adb: ADB, packageName: APP_PACKAGE });
    } catch {
      cleanupError = 'The driver close diagnostics could not be saved safely.';
    }
  }
  const stop = run(DRIVER, stopArgs, { timeoutMs: TIMEOUT_MS.driver, env: driverEnv });
  try {
    recordDriverError(paths.driverErrorLog, 'close', close);
    recordDriverError(paths.driverErrorLog, 'daemon stop', stop);
  } catch {
    cleanupError = 'The driver cleanup diagnostics could not be saved safely.';
  }
  if (!close.ok || !stop.ok) cleanupError ||= 'The owned driver session or daemon did not close cleanly.';
  return { cleanupError, sessionAttempted: !close.ok || !stop.ok };
}

function validationEnvForMode(paired, baseEnv = process.env) {
  return buildValidationEnv({ apiBaseUrl: paired ? PAIRED_API : VALIDATION_API, today: REFERENCE_TIME.slice(0, 10), baseEnv, paired });
}

function generateFingerprint(run, env, cwd = REPO_ROOT) {
  requireLockedDependencies(cwd);
  const bin = path.join(cwd, 'node_modules', '.bin', 'fingerprint');
  if (!fs.existsSync(bin)) {
    throw new LiveUpError('NO_DEPENDENCIES', 'node_modules is missing, so the expo fingerprint cannot be computed.', 'npm ci');
  }
  const result = run(bin, ['fingerprint:generate', '--platform', 'android', '--concurrent-io-limit', '2', '--source-skips', String(FINGERPRINT_SOURCE_SKIPS)], { cwd, env, timeoutMs: TIMEOUT_MS.fingerprint });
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

function installedApkIdentity(run, serial) {
  const pm = run(ADB, ['-s', serial, 'shell', 'pm', 'path', '--user', 'current', APP_PACKAGE]);
  const reply = [pm.stdout, pm.stderr].filter(Boolean).join('\n').trim();
  const packageMissing = [
    '', 'Error: package ' + APP_PACKAGE + ' not found', 'Error: package ' + APP_PACKAGE + ' was not found',
    'Error: package not found', 'Error: package not found: ' + APP_PACKAGE, 'Unknown package: ' + APP_PACKAGE,
  ].includes(reply);
  if (packageMissing && !pm.missing && !pm.timedOut) {
    const packages = run(ADB, ['-s', serial, 'shell', 'pm', 'list', 'packages', '--user', 'current', APP_PACKAGE]);
    const lines = packages.stdout.trim().split('\n').filter(Boolean);
    if (packages.ok && !packages.stderr.trim() && lines.every((line) => /^package:[a-zA-Z0-9_.]+$/.test(line)) &&
        !lines.includes('package:' + APP_PACKAGE)) return null;
  }
  const match = /^package:(\/data\/app\/[a-zA-Z0-9_~.+=\/-]+\/base\.apk)\s*$/.exec(pm.stdout);
  if (!pm.ok || !match || pm.stderr.trim()) throw new Error('Could not inspect one base APK for the installed validation package.');
  const hash = run(ADB, ['-s', serial, 'shell', 'sha256sum', match[1]], { timeoutMs: TIMEOUT_MS.install });
  const parsed = /^([a-f0-9]{64})\s+([^\s]+)\s*$/.exec(hash.stdout);
  if (!hash.ok || hash.stderr.trim() || !parsed || parsed[2] !== match[1]) throw new Error('Could not verify the installed validation APK hash.');
  return { sha256: parsed[1] };
}

function firstScreenFromSnapshot(text) {
  const screens = new Set(['welcome.screen', 'auth.login-screen', 'home.screen']);
  let root;
  try { root = JSON.parse(text); } catch { return null; }
  function find(value) {
    if (!value || typeof value !== 'object') return null;
    for (const key of ['identifier', 'resourceId', 'testID']) if (screens.has(value[key])) return value[key];
    for (const child of Object.values(value)) { const found = find(child); if (found) return found; }
    return null;
  }
  return find(root);
}

function redactedFirstScreenTree(text) {
  let nodes;
  try { nodes = JSON.parse(text)?.data?.nodes; } catch { return { available: false, nodes: [] }; }
  if (!Array.isArray(nodes)) return { available: false, nodes: [] };
  const allowedIds = new Set(['welcome.screen', 'auth.login-screen', 'home.screen']);
  return {
    available: true,
    truncated: nodes.length > 100,
    nodes: nodes.slice(0, 100).map((node) => ({
      type: typeof node.type === 'string' && /^(android|androidx)\.[a-zA-Z0-9_.]{1,100}$/.test(node.type) ? node.type : 'redacted',
      identifier: allowedIds.has(node.identifier) ? node.identifier : 'redacted',
      depth: Number.isInteger(node.depth) && node.depth >= 0 && node.depth <= 100 ? node.depth : null,
    })),
  };
}

async function waitForFirstScreen(run, binding, interrupted, onTimeout = () => {}) {
  const pinned = ['--platform', 'android', '--serial', binding.serial, '--session', binding.session, '--state-dir', binding.stateDir];
  const started = process.hrtime.bigint();
  let lastTree = { available: false, nodes: [] };
  let snapshots = 0;
  const screen = await waitFor(async () => {
    const result = await run(DRIVER, ['snapshot', '--json', ...pinned], { timeoutMs: 15000, env: binding.env });
    snapshots += 1;
    if (result.ok) lastTree = redactedFirstScreenTree(result.stdout);
    return result.ok ? firstScreenFromSnapshot(result.stdout) : null;
  }, { timeoutMs: 180000, intervalMs: 250, interrupted });
  if (!screen && !interrupted()) onTimeout({ elapsedMs: Number(process.hrtime.bigint() - started) / 1e6, snapshots, tree: lastTree });
  return screen;
}

async function launchValidationAsync(run, serial, { url, restart }) {
  const shell = (...args) => run(ADB, ['-s', serial, 'shell', formatCommand(args[0], args.slice(1))]);
  if (restart && !(await shell('am', 'force-stop', APP_PACKAGE)).ok) throw new Error('Could not stop the validation package for reload.');
  const opened = await shell('am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', url, '-p', APP_PACKAGE);
  if (!opened.ok || /(^|\n)Error:/i.test(opened.stdout + '\n' + opened.stderr) || !/^Status: ok$/m.test(opened.stdout)) {
    throw new Error('Android did not confirm the package-scoped validation launch.');
  }
}

function reverseMappings(run, serial) {
  const result = run(ADB, ['-s', serial, 'reverse', '--list']);
  if (!result.ok) throw new Error('Could not inspect the selected emulator reverse mappings.');
  return result.stdout.split('\n').map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length === 3)
    .map(([device, local, remote]) => ({ device, local, remote }));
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
    const child = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'validation-owned-command.js'), expo, 'start', '--dev-client', '--host', 'localhost', '--port', String(METRO_PORT), '--max-workers', '2'], {
      cwd: REPO_ROOT,
      detached: true,
      env,
      stdio: ['pipe', out, out],
    });
    child.on('error', (error) => { child.startError = error; });
    return child;
  } finally {
    fs.closeSync(out);
  }
}

/** A resource counts as attempted once its start is intended, not only once its process exists. */
function cleanupJournalEntry({ serial, manifest, paired, sessionAttempted, metro, metroIntent, fixture, fixtureIntent }) {
  return { serial, session: manifest.session, recoveryRecord: manifest.recoveryRecord, ownedEmulator: manifest.ownsEmulator, avdName: manifest.avdName, driverAttempted: sessionAttempted, metroAttempted: Boolean(metro) || metroIntent, paired,
    fixtureAttempted: Boolean(fixture) || fixtureIntent, pendingCleanup: manifest.pendingCleanup, connectivity: manifest.connectivity, photo: manifest.photo, cleanupError: manifest.cleanupError };
}

async function up(argv, deps = {}) {
  const exitAfterReady = argv.includes('--exit-after-ready');
  const paired = argv.includes('--paired');
  const revision = revisionStamp();
  const paths = evidencePaths(revision, deps.evidenceRoot);
  const transcript = createTranscript(paths, revision);
  const run = makeRunner(transcript);
  const runAsync = makeAsyncRunner(transcript);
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
    worktree: REPO_ROOT,
    package: APP_PACKAGE,
  };
  const started = process.hrtime.bigint();
  let phaseStarted = started;
  manifest.timingsMs = {};
  const finishPhase = (name) => {
    const now = process.hrtime.bigint();
    manifest.timingsMs[name] = Number(now - phaseStarted) / 1e6;
    phaseStarted = now;
  };
  manifest.stateDir = path.join(driverStateRoot(), manifest.session);
  const stubUrl = paired ? PAIRED_API : VALIDATION_API;
  const metroUrl = 'http://' + METRO_HOST + ':' + METRO_PORT;
  let stub;
  let fixture;
  let metro;
  let emulatorOwner;
  let emulatorStartedAt;
  let lane;
  let serial;
  let driverEnv;
  let driverControl;
  let journal;
  let ownsJournal = false;
  const checkpoint = () => {
    if (ownsJournal) writeJsonAtomic(journal, cleanupJournalEntry({ serial, manifest, paired, sessionAttempted, metro, metroIntent, fixture, fixtureIntent }));
  };
  let sessionAttempted = false;
  // Intent is journaled before a process is spawned, so a stop between spawn and checkpoint still blocks the lane.
  let fixtureIntent = false;
  let metroIntent = false;
  let interrupted = false;
  const controller = new AbortController();
  let laneLost = false;
  const signals = ['SIGINT', 'SIGTERM', 'SIGTSTP', 'SIGHUP'];
  const onSignal = () => { interrupted = true; controller.abort(); };
  const checkInterrupted = () => {
    if (interrupted) throw new LiveUpError('INTERRUPTED', 'Validation preparation was interrupted.', 'Restart preparation after owned resources are released.');
  };
  for (const signal of signals) process.on(signal, onSignal);
  const ownedReverses = [];
  const teardown = async () => {
    if (!lane) return;
    manifest.result = 'STOPPING';
    if (driverControl) {
      try {
        await driverControl.close();
      } catch {
        manifest.cleanupError = 'The owned driver listener did not close cleanly.';
      }
    }
    if (manifest.photo) {
      try {
        if (!lane.held()) throw new Error('The validation lane was lost.');
        removePhoto(run, serial, manifest.photo, manifest.session);
        delete manifest.photo;
        checkpoint();
      } catch {
        manifest.cleanupError = 'The owned validation photo could not be removed.';
      }
    }
    if (manifest.connectivity) {
      try {
        if (!lane.held()) throw new Error('The validation lane was lost.');
        stub?.setOffline(false);
        await setConnectivity(run, serial, manifest.connectivity);
        delete manifest.connectivity;
        checkpoint();
      } catch {
        manifest.cleanupError = 'The emulator connectivity state could not be restored.';
      }
    }
    if (sessionAttempted) {
      const result = stopOwnedDriver({ run, serial, session: manifest.session, stateDir: manifest.stateDir, driverEnv, paths, laneHeld: () => lane.held() });
      manifest.cleanupError ||= result.cleanupError;
      sessionAttempted = result.sessionAttempted;
    }
    try {
      if (!lane.held()) throw new Error('The validation lane was lost.');
      const pending = removeOwnedReverses(run, serial, ownedReverses);
      if (ownedReverses.length && manifest.pendingCleanup?.serial === serial) {
        const uncertain = manifest.pendingCleanup.mappings.filter((socket) => !ownedReverses.includes(socket));
        const mappings = [...new Set([...uncertain, ...pending])];
        if (mappings.length) manifest.pendingCleanup = { serial, mappings };
        else delete manifest.pendingCleanup;
      }
    } catch {
      // Keep every journaled socket if the emulator disappears, including a
      // mapping that may have been created before adb's result arrived.
    }
    try {
      await stopOwnedMetro(metro);
      metro = undefined;
    } catch {
      manifest.cleanupError = 'The owned Metro process did not close cleanly.';
    }
    if (emulatorOwner) {
      try {
        if (emulatorOwner.exitCode === null && emulatorOwner.signalCode === null) {
          const exited = new Promise((resolve) => emulatorOwner.once('exit', resolve));
          emulatorOwner.stdin.end();
          let timer;
          try {
            await Promise.race([exited, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Emulator did not stop.')), 90000); })]);
          } finally { clearTimeout(timer); }
        }
      } catch {
        manifest.cleanupError = 'The owned emulator did not stop cleanly.';
      }
    }
    if (stub) {
      try {
        await stub.close();
      } catch {
        manifest.cleanupError = 'The owned stub server could not be closed.';
      }
    }
    if (fixture) {
      try {
        await stopOwnedMetro(fixture);
        // The launcher can exit while its children still listen, so only free ports prove release.
        await requirePortsReleased(PAIRED_PORTS);
        fixture = undefined;
      } catch {
        manifest.cleanupError = 'The owned paired fixture did not close cleanly.';
      }
    }
    try {
      if (ownsJournal) {
        if (manifest.pendingCleanup || manifest.cleanupError) checkpoint();
        else fs.rmSync(journal, { force: true });
        ownsJournal = false;
      }
      manifest.result = manifest.pendingCleanup || manifest.cleanupError ? 'CLEANUP_PENDING' : manifest.failureCode ? manifest.failureResult : 'STOPPED';
      writeManifest(paths, manifest);
    } finally {
      const heldLane = lane;
      lane = undefined;
      if (heldLane.held()) await heldLane.release();
    }
  };

  try {
    requireLockedDependencies(REPO_ROOT);
    const avdName = resolveValidationAvd();
    manifest.avdName = avdName;
    lane = await acquireDeviceLane();
    const heldLane = lane;
    void lane.lost.then(() => {
      if (lane === heldLane) {
        laneLost = true;
        manifest.cleanupError = 'The validation lane ended before cleanup.';
        onSignal();
      }
    });
    checkInterrupted();
    const sharedRoot = deps.cacheRoot ?? projectCacheRoot(REPO_ROOT);
    fs.mkdirSync(sharedRoot, { recursive: true, mode: 0o700 });
    const sharedStat = fs.lstatSync(sharedRoot);
    if (!sharedStat.isDirectory() || (sharedStat.mode & 0o077)) throw new Error('The shared validation cache must be a private directory.');
    const cacheRoot = sharedRoot;
    const cacheStat = fs.lstatSync(cacheRoot);
    if (!cacheStat.isDirectory() || (cacheStat.mode & 0o077)) throw new Error('The shared validation cache must be a private directory.');
    journal = path.join(sharedRoot, 'device-cleanup.json');
    let previousManifest;
    try {
      previousManifest = JSON.parse(fs.readFileSync(journal, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('The shared validation cleanup record cannot be read.');
    }
    if (previousManifest?.recoveryRecord) {
      try {
        await reconcileDeadOwner({ journalPath: journal, evidenceRoot: paths.root, worktree: REPO_ROOT, run, requireFreePort: requireFreeLoopbackPort, waitFor });
        previousManifest = undefined;
      } catch (error) {
        throw new LiveUpError('CLEANUP_PENDING', 'The prior run could not be safely reconciled: ' + error.message, 'Inspect the owned cleanup record.');
      }
    }
    if (previousManifest?.pendingCleanup) manifest.pendingCleanup = previousManifest.pendingCleanup;
    if (previousManifest?.cleanupError) manifest.cleanupError = previousManifest.cleanupError;
    if (previousManifest?.cleanupError || previousManifest?.driverAttempted || previousManifest?.metroAttempted || previousManifest?.fixtureAttempted) {
      throw new LiveUpError('CLEANUP_PENDING', 'A previous run may still own a driver, Metro or paired fixture process.', 'Coordinate cleanup with the resource owner before preparing a new run.');
    }
    // 1. Device. No ready native target is a recorded outcome, not a pass.
    const devicesRun = run(ADB, ['devices', '-l']);
    if (devicesRun.missing) {
      throw new LiveUpError('ADB_MISSING', 'adb is not on PATH.', 'npm run web:validate  # fallback only; record device-unavailable, then install platform-tools for the phone route', EXIT.DEVICE_UNAVAILABLE);
    }
    if (!devicesRun.ok) throw new LiveUpError('ADB_FAILED', 'ADB could not list available devices.', 'Coordinate with the emulator owner.');
    let devices = parseAdbDevices(devicesRun.stdout);
    let device = pickDevice(devices, process.env.ANDROID_SERIAL);
    if (!device && !devices.some((item) => /^emulator-\d+$/.test(item.serial)) && !process.env.ANDROID_SERIAL) {
      const candidate = 'emulator-5554';
      requireUnclaimedEmulator((command, args) => run(command, args, { env: validationEnvForMode(paired) }), candidate);
      const processes = run('ps', ['-eo', 'comm=']);
      if (!processes.ok || processes.stdout.split('\n').some((name) => /^(?:qemu-system|emulator)/.test(name.trim()))) {
        throw new LiveUpError('EMULATOR_BUSY', 'An emulator process may already be running.', 'Coordinate the emulator lane.');
      }
      await requireFreeLoopbackPort(5554);
      await requireFreeLoopbackPort(5555);
      const out = fs.openSync(path.join(paths.dir, 'emulator.log'), 'w', 0o600);
      emulatorStartedAt = process.hrtime.bigint();
      try {
        emulatorOwner = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'validation-owned-command.js'), 'emulator',
          '-avd', avdName, '-port', '5554', '-no-window', '-no-audio', '-no-boot-anim',
          ...(avdName === DEFAULT_AVD ? ['-read-only', '-no-snapshot-save'] : [])], {
          stdio: ['pipe', out, out], env: { ...process.env, ANDROID_EMULATOR_WAIT_TIME_BEFORE_KILL: '60' },
        });
      } finally { fs.closeSync(out); }
      const ready = await waitFor(() => {
        if (emulatorOwner.exitCode !== null || emulatorOwner.signalCode !== null) throw new Error('The owned emulator exited before it became available.');
        const listed = run(ADB, ['devices', '-l']);
        if (!listed.ok) return false;
        devices = parseAdbDevices(listed.stdout);
        return pickDevice(devices, candidate);
      }, { timeoutMs: 180000, interrupted: () => interrupted });
      checkInterrupted();
      device = ready;
    }
    if (!device) {
      throw new LiveUpError('DEVICE_UNAVAILABLE', describeDeviceSelectionFailure(devices, process.env.ANDROID_SERIAL), 'Coordinate the emulator lane.', EXIT.DEVICE_UNAVAILABLE);
    }
    const avd = run(ADB, ['-s', device.serial, 'emu', 'avd', 'name']);
    if (!avd.ok || avd.stdout.trim().split(/\r?\n/)[0] !== avdName) {
      throw new LiveUpError('WRONG_AVD', 'The selected emulator is not the validation AVD.', 'Coordinate the emulator lane.');
    }
    manifest.device = device;
    manifest.ownsEmulator = Boolean(emulatorOwner);
    serial = device.serial;
    driverEnv = validationEnvForMode(paired);
    try {
      requireUnclaimedEmulator((command, args) => run(command, args, { env: driverEnv }), device.serial);
    } catch (error) {
      throw new LiveUpError('DEVICE_CLAIMED', error.message, 'Coordinate claim release with the device owner.');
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
      fs.rmSync(journal);
    }
    ownsJournal = true;
    // Session-bound provenance, saved before any resource starts, so recovery never depends on
    // the per-revision run record that a later start overwrites.
    const recoveryDir = path.join(paths.dir, manifest.session);
    fs.mkdirSync(recoveryDir, { recursive: true, mode: 0o700 });
    manifest.recoveryRecord = path.join(recoveryDir, 'run.json');
    writeJsonAtomic(manifest.recoveryRecord, { session: manifest.session, device: { serial: device.serial }, worktree: REPO_ROOT,
      stateDir: manifest.stateDir, supervisorPid: manifest.supervisorPid, supervisorStart: manifest.supervisorStart, ownedEmulator: manifest.ownsEmulator, avdName });
    checkpoint();
    const booted = await waitFor(() => {
      const result = run(ADB, ['-s', device.serial, 'shell', 'getprop', 'sys.boot_completed']);
      return result.ok && result.stdout.trim() === '1';
    }, { timeoutMs: TIMEOUT_MS.boot, interrupted: () => interrupted });
    checkInterrupted();
    if (!booted) {
      throw new LiveUpError('BOOT_TIMEOUT', 'The selected emulator did not report boot completion within the bound.', 'Coordinate with the emulator owner; do not restart it.', EXIT.DEVICE_UNAVAILABLE);
    }

    if (emulatorStartedAt) manifest.timingsMs.snapshotBoot = Number(process.hrtime.bigint() - emulatorStartedAt) / 1e6;
    finishPhase('device');
    // 2. Verify the validation signer and cache before selecting an APK.
    const { fingerprint, decision } = await planValidationClient({ run, serial: device.serial, paired, cacheRoot, checkInterrupted, signal: controller.signal });
    manifest.fingerprint = fingerprint;
    manifest.devClient = { action: decision.action, reason: decision.reason, apkSha: decision.apk?.sha ?? null };
    if (decision.action === 'install-cached') {
      const install = run(ADB, ['-s', device.serial, 'install', '-r', decision.apk.file], { timeoutMs: TIMEOUT_MS.install });
      if (!install.ok) {
        throw new LiveUpError('INSTALL_FAILED', 'Installing the verified validation APK failed: ' + install.stderr.trim().slice(0, 200), 'Inspect the validation package and signer; do not uninstall the ordinary app.');
      }
      const installedAfter = installedApkIdentity(run, device.serial);
      if (!installedAfter || installedAfter.sha256 !== decision.apk.sha) {
        throw new LiveUpError('INSTALL_IDENTITY_MISMATCH', 'The installed validation APK does not match the verified cached bytes.', 'Stop and coordinate package inspection.');
      }
    }

    finishPhase('apk');
    checkInterrupted();
    // 3. Own either the fixed stub or the disposable paired fixture for this session.
    const today = REFERENCE_TIME.slice(0, 10);
    if (paired) {
      const args = [process.env.CANEGUARD_PAIRED_LAUNCHER, process.env.CANEGUARD_PAIRED_WEB, process.env.CANEGUARD_PAIRED_SEED];
      if (args.some((value) => !value || !path.isAbsolute(value) || !fs.existsSync(value))) {
        throw new LiveUpError('PAIRED_CONFIG', 'The paired fixture paths are missing or not absolute.', 'Supply the disposable launcher, checkout and seed paths.');
      }
      for (const port of PAIRED_PORTS) await requireFreeLoopbackPort(port);
      const out = fs.openSync(paths.stubLog, 'w', 0o600);
      try {
        fixtureIntent = true;
        checkpoint();
        fixture = spawn(process.execPath, [path.join(REPO_ROOT, 'scripts', 'validation-owned-command.js'), 'bash', ...args], { cwd: REPO_ROOT, detached: true, env: driverEnv, stdio: ['pipe', out, out] });
        const ownedFixture = fixture;
        ownedFixture.on('error', (error) => { ownedFixture.startError = error; });
        checkpoint();
      } finally { fs.closeSync(out); }
    } else {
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
    }
    if ((await httpGet(metroUrl + '/status')) !== null) {
      throw new LiveUpError('METRO_PORT', 'Something already answers on :' + METRO_PORT + '; a fixed-port Metro must be the one this command starts.', "ss -ltnp '( sport = :" + METRO_PORT + " )'");
    }
    const metroEnv = { ...driverEnv, CANEGUARD_VALIDATION_METRO_RUN: manifest.session };
    metroIntent = true;
    checkpoint();
    metro = startMetro(metroEnv, paths.metroLog);
    checkpoint();
    transcript.log('expo start --dev-client --host localhost --port ' + METRO_PORT + ' (EXPO_PUBLIC_API_BASE_URL=' + stubUrl + ')', 'started');
    const stubUp = await waitFor(async () => {
      if (paired) {
        if (fixture.startError || fixture.exitCode !== null || fixture.signalCode !== null) throw new LiveUpError('PAIRED_EXITED', 'The paired fixture exited before readiness.', 'Inspect the private fixture logs.');
        const ready = fs.readFileSync(paths.stubLog, 'utf8').includes('Fixture ready;');
        const api = await httpGet(PAIRED_HOST_API + '/api/health');
        const web = await httpGet(PAIRED_WEB + '/');
        return ready && api?.status === 200 && web?.status === 200;
      }
      const res = await httpGet('http://127.0.0.1:' + DEFAULT_STUB_API_PORT + '/__validation__/health');
      try {
        const body = JSON.parse(res?.body ?? '');
        return res.status === 200 && body.service === 'caneguard-validation-stub' && body.scenario === MOBILE_SCENARIO && body.referenceTime === REFERENCE_TIME;
      } catch {
        return false;
      }
    }, { timeoutMs: paired ? TIMEOUT_MS.metroHealth : TIMEOUT_MS.stubHealth, interrupted: () => interrupted });
    checkInterrupted();
    if (!stubUp) {
      throw new LiveUpError('STUB_UNHEALTHY', paired ? 'The owned paired fixture did not become healthy.' : 'The stub API did not become healthy.', 'Inspect the private validation log.');
    }
    const metroUp = await waitFor(async () => {
      if (metro.startError || metro.exitCode !== null) {
        throw new LiveUpError('METRO_EXITED', 'Metro exited or failed to start.', 'Inspect the owned Metro log.');
      }
      const res = await httpGet(metroUrl + '/status');
      if (res?.status !== 200 || !res.body.includes('packager-status:running') ||
          res.headers['x-react-native-project-root'] !== encodeURI(REPO_ROOT)) return false;
      const owner = await httpGet(metroUrl + '/__caneguard_validation_metro');
      return owner?.status === 200 && owner.body === manifest.session;
    }, { timeoutMs: TIMEOUT_MS.metroHealth, interrupted: () => interrupted });
    checkInterrupted();
    if (!metroUp) {
      throw new LiveUpError('METRO_UNHEALTHY', 'Metro did not report packager-status:running on ' + metroUrl + ' within ' + TIMEOUT_MS.metroHealth + 'ms.', 'tail -40 ' + paths.metroLog);
    }

    finishPhase('services');
    // The emulator reaches the loopback-bound host services through its host alias.
    try {
      const bundleStarted = Date.now();
      manifest.bundle = await prewarmAndroidBundle(metroUrl, driverEnv.EXPO_PUBLIC_VALIDATION_WORKTREE_MARKER, controller.signal);
      manifest.bundle.durationMs = Date.now() - bundleStarted;
      checkInterrupted();
    } catch (error) {
      throw new LiveUpError('ANDROID_BUNDLE_FAILED', error.message, 'Inspect the owned Metro log and Android manifest.');
    }

    finishPhase('bundle');
    // Check again immediately before opening; the emulator must remain under
    // the external device coordinator as well as the harness lane.
    requireUnclaimedEmulator((command, args) => run(command, args, { env: driverEnv }), serial);
    fs.mkdirSync(manifest.stateDir, { mode: 0o700 });
    sessionAttempted = true;
    checkpoint();
    const binding = { serial, session: manifest.session, stateDir: manifest.stateDir, metro: 'http://' + EMULATOR_HOST + ':' + METRO_PORT };
    const launchRequest = scopedRequest(['metro', 'reload'], binding, {});
    const opened = await runAsync(DRIVER, ['open', APP_PACKAGE, '--launch-url', launchRequest.url, '--platform', 'android', '--serial', serial, '--session', manifest.session, '--state-dir', manifest.stateDir, '--metro-host', EMULATOR_HOST, '--metro-port', String(METRO_PORT)], { timeoutMs: TIMEOUT_MS.driver, env: driverEnv });
    recordDriverError(paths.driverErrorLog, 'open', opened);
    if (!opened.ok) throw new LiveUpError('DRIVER_OPEN_FAILED', 'The validation app session did not open.', 'Inspect the owned driver session and emulator state.');
    checkInterrupted();
    const firstScreen = await waitForFirstScreen(runAsync, { ...binding, env: driverEnv }, () => interrupted, (diagnostic) => {
      writeJsonAtomic(path.join(paths.dir, 'first-screen-timeout.json'), { timingsMs: manifest.timingsMs, ...diagnostic });
    });
    if (!firstScreen) throw new LiveUpError('FIRST_SCREEN_UNAVAILABLE', 'The validation app did not reach a usable first screen.', 'Inspect the owned app session.');
    manifest.firstScreen = firstScreen;
    driverControl = await startRunDriver({ session: manifest.session, onStop: () => controller.abort(), run: async (payload) => {
      const args = Array.isArray(payload) ? payload : payload?.args;
      const input = Array.isArray(payload) ? undefined : payload?.input;
      if (input !== undefined && (typeof input !== 'string' || !args?.includes('--text-stdin') || Buffer.byteLength(input) > 8192)) throw new Error('Invalid private input.');
      if (args?.includes('--text-stdin') && input === undefined) throw new Error('Private input is required.');
      if (manifest.result !== 'READY' || interrupted || !lane?.held() || metro?.exitCode !== null || metro?.signalCode !== null || (paired && (fixture?.exitCode !== null || fixture?.signalCode !== null))) {
        throw new Error('The validation supervisor is not accepting commands.');
      }
      const request = scopedRequest(args, binding, { root: REPO_ROOT, scenario: MOBILE_SCENARIO, reportIds: REPORT_IDS, paired });
      if (request.stop) return { code: 0, stdout: 'Stopping the owned validation supervisor.\n', stopSupervisor: true };
      if (request.photo) {
        if (manifest.photo) throw new Error('This run already added a validation photo.');
        const photo = photoIdentity(REPO_ROOT, manifest.session);
        if (photoState(run, serial, photo, manifest.session) !== 'absent') throw new Error('The validation photo destination already exists.');
        manifest.photo = photo;
        checkpoint();
        try { addPhoto(run, serial, photo, manifest.session); }
        catch (error) {
          if (error.code === 'PHOTO_NOT_CREATED') { delete manifest.photo; checkpoint(); }
          throw error;
        }
        return { code: 0, stdout: 'The validation photo was copied and indexed.\n' };
      }
      if (request.offline) {
        if (request.offline === 'on') {
          if (manifest.connectivity) throw new Error('The offline check is already active.');
          if (!await probeStub(serial)) throw new Error('The emulator cannot reach the stub before the offline check.');
          manifest.connectivity = snapshotConnectivity(run, serial);
          checkpoint();
          try {
            await setConnectivity(run, serial, { airplane: true, wifi: false, data: false });
            stub.setOffline(true);
            if (await probeStub(serial)) throw new Error('The emulator can still reach the offline stub.');
          } catch (error) {
            stub.setOffline(false);
            try { await setConnectivity(run, serial, manifest.connectivity); delete manifest.connectivity; checkpoint(); } catch { checkpoint(); }
            throw error;
          }
          return { code: 0, stdout: 'The emulator cannot reach the isolated stub.\n' };
        }
        if (!manifest.connectivity) throw new Error('No offline check is active.');
        stub.setOffline(false);
        const reconnectDeadline = Date.now() + 30000;
        await setConnectivity(run, serial, manifest.connectivity, { timeoutMs: Math.max(0, reconnectDeadline - Date.now()) });
        if (!await waitFor(() => probeStub(serial), { timeoutMs: Math.max(0, reconnectDeadline - Date.now()), intervalMs: 500, interrupted: () => interrupted })) {
          throw new Error('The emulator cannot reach the restored stub.');
        }
        delete manifest.connectivity;
        checkpoint();
        return { code: 0, stdout: 'The emulator can reach the restored stub.\n' };
      }
      if (request.url) {
        const start = Date.now();
        await launchValidationAsync(runAsync, serial, request);
        return { code: 0, stdout: 'Validation package launched in ' + (Date.now() - start) + 'ms.\n' };
      }
      const result = await runAsync(DRIVER, request.args, { timeoutMs: TIMEOUT_MS.driver, env: { ...driverEnv, ...request.env }, input });
      if (result.timedOut) setImmediate(onSignal);
      if (input !== undefined) return { code: result.ok ? 0 : (result.status || 1), stdout: result.ok ? 'Private input sent.\n' : '', stderr: result.ok ? '' : 'Private input failed.\n' };
      return { code: result.ok ? 0 : (result.status || 1), stdout: result.stdout, stderr: result.stderr };
    } });
    checkInterrupted();
    manifest.socketPath = driverControl.socketPath;
    manifest.result = 'READY';
    manifest.stub = stubUrl;
    manifest.metro = metroUrl;
    manifest.fixtureScenario = paired ? 'paired-local' : MOBILE_SCENARIO;
    manifest.readyAt = new Date().toISOString();
    finishPhase('driver');
    manifest.timingsMs.totalToReady = Number(process.hrtime.bigint() - started) / 1e6;
    writeManifest(paths, manifest);
    transcript.note('READY at ' + manifest.readyAt + ' on ' + device.serial + '; all later commands are agent-device commands logged via npm run live:ad.');
    console.log('READY');
    console.log('  revision    ' + revision.sha + (revision.dirty ? ' (dirty)' : ''));
    console.log('  device      ' + device.serial + ' (' + device.detail + ')');
    console.log('  dev client  ' + decision.action + ' ' + (decision.apk?.sha ?? '') + ' fingerprint ' + fingerprint);
    console.log('  API         ' + stubUrl + (paired ? '  (owned disposable paired fixture)' : '  (fake accounts only)'));
    console.log('  Metro       http://' + EMULATOR_HOST + ':' + METRO_PORT + '  (emulator host alias)');
    console.log('  driver      ' + DRIVER + ' via: npm run live:ad -- <agent-device args>');
    console.log('  evidence    ' + path.relative(REPO_ROOT, paths.dir) + '/ (screenshots/, db/, transcript.md, run.json)');
    if (exitAfterReady) {
      await teardown();
      return manifest.pendingCleanup || manifest.cleanupError ? EXIT.FAILED : EXIT.OK;
    }
    const result = await new Promise((resolve) => {
      controller.signal.addEventListener('abort', () => resolve(laneLost ? EXIT.FAILED : EXIT.OK), { once: true });
      metro.once('exit', () => {
        console.error('live:up: Metro exited; stopping.');
        resolve(EXIT.FAILED);
      });
      fixture?.once('exit', () => {
        console.error('live:up: Paired fixture exited; stopping.');
        resolve(EXIT.FAILED);
      });
      if (interrupted || metro.exitCode !== null || metro.signalCode !== null || (fixture && (fixture.exitCode !== null || fixture.signalCode !== null))) resolve(EXIT.FAILED);
    });
    await teardown();
    return manifest.pendingCleanup || manifest.cleanupError ? EXIT.FAILED : result;
  } catch (failure) {
    const error = failure instanceof LiveUpError ? failure : new LiveUpError('PREPARATION_FAILED', failure.message, 'Inspect the validation run record.');
    manifest.result = error.exitCode === EXIT.DEVICE_UNAVAILABLE ? 'DEVICE_UNAVAILABLE' : 'FAILED';
    manifest.failureResult = manifest.result;
    manifest.failureCode = error.code;
    manifest.reason = error.message;
    manifest.fix = error.fix;
    if (manifest.failureResult === 'DEVICE_UNAVAILABLE') {
      manifest.verdict = 'inconclusive: no ready native target; web fallback (npm run web:validate) is device-unavailable, not pass';
      manifest.fallback = 'npm run web:validate';
    }
    if (lane) await teardown();
    console.error('live:up ' + manifest.result + ': ' + error.message);
    if (manifest.verdict) {
      console.error('live:up ' + manifest.verdict);
    }
    console.error('live:up fix: ' + error.fix);
    console.error('live:up record: ' + path.relative(REPO_ROOT, paths.manifest));
    return error.exitCode;
  } finally {
    for (const signal of signals) process.removeListener(signal, onSignal);
  }
}

async function ad(args) {
  const root = evidencePaths(revisionStamp()).root;
  try {
    const latest = fs.readlinkSync(path.join(root, 'latest'));
    if (!/^[0-9a-f]{12}(?:-dirty)?$/.test(latest)) throw new Error('Invalid run record link.');
    const manifest = JSON.parse(fs.readFileSync(path.join(root, latest, 'run.json'), 'utf8'));
    if (manifest.result !== 'READY' || manifest.worktree !== REPO_ROOT || manifest.package !== APP_PACKAGE ||
        !/^validation-[0-9a-f-]{36}$/.test(manifest.session ?? '') ||
        !Number.isInteger(manifest.supervisorPid) || manifest.supervisorPid <= 0 ||
        processStartTime(manifest.supervisorPid) !== manifest.supervisorStart) {
      throw new Error('The current validation supervisor is not ready.');
    }
    const input = args.includes('--text-stdin') ? fs.readFileSync(0, 'utf8') : undefined;
    const result = await requestRunDriver(manifest, args, TIMEOUT_MS.driver + TIMEOUT_MS.adb * 2, input);
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    return result.code;
  } catch (error) {
    console.error('live:ad requires the current ready validation supervisor: ' + error.message);
    return EXIT.FAILED;
  }
}

/**
 * Chooses the validation client for the effective environment: computes the fingerprint,
 * checks the installed APK against the template signer, and downloads a verified cache miss.
 */
async function planValidationClient({ run, serial, paired, cacheRoot, baseEnv = process.env, checkInterrupted = () => {}, signal, deps = {} }) {
  const env = validationEnvForMode(paired, baseEnv);
  const fingerprint = generateFingerprint(run, env);
  const certSha256 = (deps.templateSignerDigest ?? templateSignerDigest)(REPO_ROOT, run, env);
  const installed = installedApkIdentity(run, serial);
  const expected = { packageName: APP_PACKAGE, abi: 'x86_64', fingerprint, certSha256 };
  let cached = (deps.listVerifiedApks ?? listVerifiedApks)(cacheRoot, expected);
  if (!cached.length) {
    try {
      const downloadSignal = signal ? AbortSignal.any([signal, AbortSignal.timeout(180000)]) : AbortSignal.timeout(180000);
      const downloaded = await (deps.downloadValidationApk ?? downloadValidationApk)({ cacheRoot, expected, signal: downloadSignal });
      cached = [downloaded];
    } catch (error) {
      checkInterrupted();
      throw new LiveUpError('ASSET_UNAVAILABLE', 'The matching verified validation APK is unavailable: ' + error.message, 'npm run live:build');
    }
  }
  checkInterrupted();
  const decision = decideClientAction({ cached, installedSha: installed?.sha256 ?? null });
  if (installed && decision.action !== 'reuse') {
    throw new LiveUpError('INSTALLED_IDENTITY_MISMATCH', 'The installed validation APK differs from the verified cached bytes.', 'Coordinate the existing validation app with its owner.');
  }
  return { fingerprint, installed, decision };
}

function build(paired = false, deps = {}) {
  const revision = deps.revision ?? revisionStamp();
  const paths = evidencePaths(revision, deps.evidenceRoot);
  const run = deps.run ?? makeRunner(createTranscript(paths, revision));
  try {
    requireLockedDependencies(REPO_ROOT);
    const env = validationEnvForMode(paired, deps.env);
    const result = (deps.buildApk ?? buildValidationApk)({
      root: REPO_ROOT,
      cacheRoot: deps.cacheRoot ?? projectCacheRoot(REPO_ROOT),
      env,
      run,
      fingerprintFor: (cwd) => generateFingerprint(run, env, cwd),
      revision: revision.sha,
      timeoutMs: TIMEOUT_MS.build,
    });
    console.log('live:build OK fingerprint ' + result.metadata.fingerprint + ' apk sha ' + result.sha);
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
  if (command === 'recover') {
    const rebootRecovery = rest[0] === '--after-reboot';
    const recordPath = rebootRecovery ? rest[1] : rest[0];
    if (rest.length !== (rebootRecovery ? 3 : 1) || !path.isAbsolute(recordPath || '') || !process.env.CANEGUARD_LIVE_EVIDENCE_DIR ||
        (rebootRecovery && !/^[1-9]\d*$/.test(rest[2]))) throw new Error('Recovery requires an absolute run record, an explicit evidence root, and the dead driver PID after reboot.');
    const sharedRoot = projectCacheRoot(REPO_ROOT);
    const journalPath = path.join(sharedRoot, 'device-cleanup.json');
    const lane = await acquireDeviceLane();
    try {
      let worktree = REPO_ROOT;
      if (rebootRecovery) {
        const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
        const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
        if (journal.recoveryRecord !== recordPath || journal.ownedEmulator !== true || journal.driverAttempted !== true ||
            typeof record.worktree !== 'string' || fs.realpathSync(record.worktree) !== record.worktree ||
            projectCacheRoot(record.worktree) !== sharedRoot) throw new Error('The reboot recovery record is not owned by this repository.');
        worktree = record.worktree;
        const run = (command, args) => {
          const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30000 });
          return { ok: result.status === 0, stdout: result.stdout };
        };
        const result = await reconcileRebootOwner({ journalPath, recordPath, evidenceRoot: process.env.CANEGUARD_LIVE_EVIDENCE_DIR, worktree, requireFreePort: requireFreeLoopbackPort, expectedDriverPid: Number(rest[2]), run });
        console.log('Archived the verified cleanup journal and its proof:', result.archive, result.proof);
      } else {
        const result = await recoverJournal({ journalPath, recordPath, evidenceRoot: process.env.CANEGUARD_LIVE_EVIDENCE_DIR, worktree, requireFreePort: requireFreeLoopbackPort });
        console.log('Archived the verified cleanup journal and its proof:', result.archive, result.proof);
      }
      return EXIT.OK;
    } finally { await lane.release(); }
  }
  if (command === 'build') {
    requireLockedDependencies(REPO_ROOT);
    const paired = rest.includes('--paired');
    const cacheRoot = projectCacheRoot(REPO_ROOT);
    fs.mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(cacheRoot).isDirectory()) throw new Error('The validation cache root must not be a link.');
    const buildLock = path.join(cacheRoot, 'validation-build.lock');
    const lane = await acquireDeviceLane({ lockPath: buildLock });
    try {
      return build(paired);
    } finally {
      await lane.release();
    }
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('npm run live:up [-- --paired] [-- --exit-after-ready] | live:ad -- <agent-device args> | live:build. See docs/qa/live-validation.md.');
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
  buildValidationEnv,
  validationEnvForMode,
  decideClientAction,
  describeDeviceSelectionFailure,
  evidencePaths,
  formatCommand,
  generateFingerprint,
  installedApkIdentity,
  launchValidationAsync,
  makeAsyncRunner,
  waitForFirstScreen,
  firstScreenFromSnapshot,
  main,
  build,
  cleanupJournalEntry,
  planValidationClient,
  requirePortsReleased,
  recordDriverError,
  stopOwnedDriver,
  parseAdbDevices,
  pickDevice,
  readyDevices,
  waitFor,
};
