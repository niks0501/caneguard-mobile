const { spawn } = require('node:child_process');
const ADB = process.env.LIVE_UP_ADB || 'adb';
const HEALTH = 'http://10.0.2.2:8210/__validation__/health';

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

function setConnectivity(run, serial, state) {
  if (!state || ['airplane', 'wifi', 'data'].some((key) => typeof state[key] !== 'boolean')) throw new Error('Invalid saved connectivity state.');
  const commands = [
    ['cmd', 'connectivity', 'airplane-mode', state.airplane ? 'enable' : 'disable'],
    ['svc', 'wifi', state.wifi ? 'enable' : 'disable'],
    ['svc', 'data', state.data ? 'enable' : 'disable'],
  ];
  for (const args of commands) {
    if (!run(ADB, ['-s', serial, 'shell', ...args]).ok) throw new Error('Could not apply the emulator connectivity settings.');
  }
  const actual = snapshotConnectivity(run, serial);
  if (['airplane', 'wifi', 'data'].some((key) => actual[key] !== state[key])) throw new Error('The emulator connectivity state did not match the requested settings.');
}

function probeStub(serial) {
  return new Promise((resolve) => {
    const child = spawn(ADB, ['-s', serial, 'shell', 'toybox', 'wget', '-q', '-O', '/dev/null', HEALTH], { stdio: 'ignore' });
    const timer = setTimeout(() => child.kill(), 10000);
    child.once('error', () => { clearTimeout(timer); resolve(false); });
    child.once('close', (code) => { clearTimeout(timer); resolve(code === 0); });
  });
}

module.exports = { probeStub, setConnectivity, snapshotConnectivity };
