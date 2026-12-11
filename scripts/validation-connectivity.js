const { spawn } = require('node:child_process');
const ADB = process.env.LIVE_UP_ADB || 'adb';
const PROBE_COMMAND = "printf 'GET /__validation__/health HTTP/1.0\\r\\n\\r\\n' | toybox nc -w 5 10.0.2.2 8210";

function validProbeResponse(output) {
  const parts = output.split(/\r?\n\r?\n/);
  if (parts.length !== 2 || !/^HTTP\/1\.[01] 200(?:\s|$)/.test(parts[0])) return false;
  try { return JSON.parse(parts[1]).service === 'caneguard-validation-stub'; } catch { return false; }
}

function snapshotConnectivity(run, serial) {
  const state = {};
  for (const [key, setting] of [['airplane', 'airplane_mode_on'], ['wifi', 'wifi_on'], ['data', 'mobile_data']]) {
    const result = run(ADB, ['-s', serial, 'shell', 'settings', 'get', 'global', setting]);
    const value = result.stdout.trim();
    if (!result.ok || !['0', '1'].includes(value)) throw new Error('Cannot read the emulator ' + key + ' setting safely.');
    state[key] = value === '1';
  }
  return state;
}

async function setConnectivity(run, serial, state, { timeoutMs = 30000 } = {}) {
  if (!state || ['airplane', 'wifi', 'data'].some((key) => typeof state[key] !== 'boolean')) throw new Error('Invalid saved connectivity state.');
  const commands = [
    ['cmd', 'connectivity', 'airplane-mode', state.airplane ? 'enable' : 'disable'],
    ['svc', 'wifi', state.wifi ? 'enable' : 'disable'],
    ['svc', 'data', state.data ? 'enable' : 'disable'],
  ];
  for (const args of commands) {
    if (!run(ADB, ['-s', serial, 'shell', ...args]).ok) throw new Error('Could not apply the emulator connectivity settings.');
  }
  const deadline = Date.now() + timeoutMs;
  do {
    const actual = snapshotConnectivity(run, serial);
    if (['airplane', 'wifi', 'data'].every((key) => actual[key] === state[key])) return;
    if (Date.now() >= deadline) break;
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, deadline - Date.now())));
  } while (Date.now() < deadline);
  throw new Error('The emulator connectivity state did not match the requested settings.');
}

function probeStub(serial) {
  return new Promise((resolve) => {
    const child = spawn(ADB, ['-s', serial, 'shell', PROBE_COMMAND], { stdio: ['ignore', 'pipe', 'ignore'] });
    let output = '';
    let tooLarge = false;
    child.stdout.on('data', (chunk) => {
      if (output.length + chunk.length > 32768) { tooLarge = true; child.kill(); return; }
      output += chunk.toString('utf8');
    });
    const timer = setTimeout(() => child.kill(), 10000);
    child.once('error', () => { clearTimeout(timer); resolve(false); });
    child.once('close', (code) => { clearTimeout(timer); resolve(code === 0 && !tooLarge && validProbeResponse(output)); });
  });
}

module.exports = { probeStub, setConnectivity, snapshotConnectivity, validProbeResponse };
