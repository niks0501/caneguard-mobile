const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { VALIDATION_PACKAGE, VALIDATION_SCHEME, VALIDATION_SLUG } = require('./android-validation-identity');
const { FAKE_ACCOUNT, FAKE_FARMER_ACCOUNT, FAKE_PASSWORD } = require('../validation/stub-api/fixtures');

const MAX_REQUEST_BYTES = 16 * 1024;
const NAVIGATION = new Set(['snapshot', 'click', 'press', 'fill', 'type', 'scroll', 'back', 'wait', 'is', 'get', 'find', 'screenshot']);
const NAVIGATION_FLAGS = new Set(['-i', '--settle', '--json', '--first', '--last', '--full', '--overlay', '--text-stdin']);

function scopedRequest(args, binding, { root, scenario, reportIds, paired = false }) {
  if (!Array.isArray(args) || !args.length || args.some((arg) => typeof arg !== 'string' || arg.includes('\0'))) {
    throw new Error('Expected a validation navigation, launch or replay command.');
  }
  const pinned = ['--platform', 'android', '--serial', binding.serial, '--session', binding.session, '--state-dir', binding.stateDir];
  if (args.length === 2 && args[0] === 'supervisor' && args[1] === 'stop') return { stop: true };
  if (args.length === 2 && args[0] === 'photo' && args[1] === 'add') return { photo: 'add' };
  if (args.length === 2 && args[0] === 'offline' && ['on', 'off'].includes(args[1])) {
    if (paired) throw new Error('Offline control is restricted to the isolated mobile stub.');
    return { offline: args[1] };
  }
  if (args.length === 2 && args[0] === 'metro' && args[1] === 'reload') {
    return { restart: true, url: `exp+${VALIDATION_SLUG}://expo-development-client/?url=${encodeURIComponent(binding.metro)}&disableOnboarding=1&disableAutoLaunch=1` };
  }
  if (args.length === 2 && args[0] === 'route' && args[1] === 'storage-debug') {
    return { url: `${VALIDATION_SCHEME}://storage-debug` };
  }
  if (args[0] === 'replay' && args[1] === 'sign-in') {
    if (args.length !== 3 || !['farmer', 'staff'].includes(args[2]) || paired) throw new Error('Sign-in replay requires farmer or staff with the isolated stub.');
    const flow = path.join(root, '.agent-device', 'flows', 'android-validation', 'sign-in.ad');
    if (!fs.existsSync(flow) || fs.realpathSync(flow) !== flow || !fs.lstatSync(flow).isFile()) throw new Error('The validation sign-in replay is unavailable.');
    const steps = fs.readFileSync(flow, 'utf8').split(/\r?\n/).map((line) => line.trim());
    if (steps.some((line) => line && !line.startsWith('#') &&
        (!NAVIGATION.has(line.split(/\s+/, 1)[0]) || /(^|\s)--(?:session|state-dir|platform|serial|device|app|target-app)\b/.test(line)))) {
      throw new Error('The sign-in replay may only navigate in the already-open validation session.');
    }
    const account = args[2] === 'farmer' ? FAKE_FARMER_ACCOUNT : FAKE_ACCOUNT;
    return { args: ['replay', flow, ...pinned], env: { AD_VAR_VALIDATION_EMAIL: account.email, AD_VAR_VALIDATION_PASSWORD: FAKE_PASSWORD } };
  }
  if (args[0] === 'replay' && args[1] === 'reconnect') {
    const resume = args.slice(2);
    if (resume.length && !(resume.length === 4 && resume[0] === '--from' && /^[1-9]\d*$/.test(resume[1]) &&
        resume[2] === '--plan-digest' && /^[a-f0-9]{64}$/.test(resume[3]))) {
      throw new Error('Resume only with the exact step and plan digest from a prior divergence.');
    }
    const flow = path.join(root, '.agent-device', 'flows', 'android-validation', 'reconnect.ad');
    if (!fs.existsSync(flow) || fs.realpathSync(flow) !== flow || !fs.lstatSync(flow).isFile()) {
      throw new Error('Establish the Android reconnect journey in Mode A before adding its dedicated replay.');
    }
    // This one trusted, operator-authored flow may assert or navigate within
    // the active session, but may not open, close, include or select a target.
    const steps = fs.readFileSync(flow, 'utf8').split(/\r?\n/).map((line) => line.trim());
    if (steps.some((line) => line && !line.startsWith('#') &&
        (!NAVIGATION.has(line.split(/\s+/, 1)[0]) || /(^|\s)--(?:session|state-dir|platform|serial|device|app|target-app)\b/.test(line)))) {
      throw new Error('The reconnect replay may only navigate or assert in the already-open validation session.');
    }
    return { args: ['replay', flow, ...pinned, ...resume,
      '-e', `VALIDATION_PACKAGE=${VALIDATION_PACKAGE}`, '-e', `VALIDATION_SERIAL=${binding.serial}`,
      '-e', `VALIDATION_SCENARIO=${scenario}`, '-e', `VALIDATION_REPORT_IDS=${reportIds.join(',')}`] };
  }
  if (args.includes('--text-stdin') && !(args.length === 3 && args[0] === 'fill' && /^@e[0-9]+(?:-s[0-9]+)?$/.test(args[1]) && args[2] === '--text-stdin')) {
    throw new Error('Private input is only supported for fill on a snapshot reference.');
  }
  if (args[0] === 'alert' && args.length === 2 && args[1] === 'accept') {
    return { args: [...args, ...pinned] };
  }
  if (!NAVIGATION.has(args[0]) || args.slice(1).some((arg) => arg.startsWith('-') && !NAVIGATION_FLAGS.has(arg))) {
    throw new Error('Use a supported navigation command without app, device, session, or driver overrides.');
  }
  return { args: [...args, ...pinned] };
}

function ownedDriverCloseArgs(binding) {
  return [
    ['close', '--platform', 'android', '--serial', binding.serial, '--session', binding.session, '--state-dir', binding.stateDir],
    ['daemon', 'stop', '--state-dir', binding.stateDir],
  ];
}

// Run driver requests in the supervisor, not in the caller's environment. The
// supervisor accepts at most one synchronous command at a time and closes this
// listener before touching its private daemon or releasing the lane.
async function startRunDriver({ session, run, onStop }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cgv-'));
  const socketPath = path.join(dir, 'driver.sock');
  let busy = false;
  let active;
  const server = http.createServer(async (req, res) => {
    try {
      if (req.method !== 'POST' || req.url !== '/' || req.headers['x-validation-session'] !== session) {
        res.writeHead(409).end();
        return;
      }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > MAX_REQUEST_BYTES) throw new Error('Driver request is too large.');
        chunks.push(chunk);
      }
      if (busy) throw new Error('The validation driver is already handling a command.');
      busy = true;
      let result;
      try {
        active = Promise.resolve().then(() => run(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
        result = await active;
      } finally { busy = false; active = undefined; }
      const { stopSupervisor, ...response } = result;
      res.end(JSON.stringify(response), () => { if (stopSupervisor && onStop) onStop(); });
    } catch (error) {
      res.end(JSON.stringify({ code: 1, stderr: error.message + '\n' }));
    }
  });
  server.requestTimeout = 5000;
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(socketPath, resolve);
    });
  } catch (error) {
    fs.rmdirSync(dir);
    throw error;
  }
  return {
    socketPath,
    async close() {
      await new Promise((resolve, reject) => {
        server.close((error) => error ? reject(error) : resolve());
        server.closeAllConnections();
      });
      if (active) await active.catch(() => {});
      fs.rmdirSync(dir);
    },
  };
}

function requestRunDriver({ socketPath, session }, args, timeoutMs, input) {
  const body = JSON.stringify(input === undefined ? args : { args, input });
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, agent: false, method: 'POST', path: '/', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'x-validation-session': session, 'content-length': Buffer.byteLength(body) } }, async (res) => {
      try {
        if (res.statusCode !== 200) throw new Error('The requested validation run is no longer accepting commands.');
        const chunks = [];
        for await (const chunk of res) chunks.push(chunk);
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (error) {
        reject(error);
      }
    });
    req.on('error', reject);
    req.end(body);
  });
}

module.exports = { ownedDriverCloseArgs, scopedRequest, startRunDriver, requestRunDriver };
