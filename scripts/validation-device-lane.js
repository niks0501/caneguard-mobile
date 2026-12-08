const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

function acquireDeviceLane({ lockPath = path.join(os.homedir(), '.cache', 'caneguard-mobile', 'android-validation.lock'), timeoutMs = 5000 } = {}) {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true, mode: 0o700 });
  return new Promise((resolve, reject) => {
    const child = spawn('flock', [
      '--nonblock', lockPath, process.execPath, '-e',
      'process.stdout.write("locked\\n"); process.stdin.resume();',
    ], { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    let settled = false;
    let exited = false;
    let output = '';
    let markLost;
    const lost = new Promise((resolveLost) => { markLost = resolveLost; });
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.stdin.end();
        child.kill('SIGTERM');
        reject(new Error('Timed out acquiring the Android validation lane.'));
      }
    }, timeoutMs);
    child.once('error', (error) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(error);
      }
    });
    child.once('exit', (code) => {
      exited = true;
      markLost();
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error('Android validation lane is unavailable (flock exit ' + code + ').'));
      }
    });
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (!settled && output.includes('locked\n')) {
        settled = true;
        clearTimeout(timer);
        resolve({
          lost,
          held: () => !exited,
          release: () => new Promise((released, failed) => {
            if (exited) return failed(new Error('Android validation lane was lost before release.'));
            child.once('exit', (code) => code === 0 ? released() : failed(new Error('Android validation lane release failed.')));
            child.stdin.end();
          }),
        });
      }
    });
  });
}

module.exports = { acquireDeviceLane };
