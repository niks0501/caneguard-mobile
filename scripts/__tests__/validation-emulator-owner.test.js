/* global describe, expect, it */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

describe('approved owned emulator lifecycle', () => {
  it('stops its child when the supervisor pipe closes', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-emulator-owner-'));
    const executable = path.join(dir, 'emulator');
    fs.writeFileSync(executable, '#!/bin/sh\necho "started $$"\nexec node -e \'require("net").createServer().listen(0)\'\n', { mode: 0o700 });
    const owner = spawn(process.execPath, [path.join(__dirname, '..', 'validation-owned-command.js'), 'emulator', '-avd', 'caneguard-api35'], {
      env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    try {
      const pid = await new Promise((resolve, reject) => {
        owner.once('error', reject);
        owner.stdout.once('data', (chunk) => {
          const match = /^started (\d+)/.exec(chunk.toString());
          if (!match) reject(new Error('Emulator process did not start.'));
          else resolve(Number(match[1]));
        });
      });
      expect(() => process.kill(pid, 0)).not.toThrow();
      const exited = new Promise((resolve) => owner.once('exit', resolve));
      owner.stdin.end();
      expect(await exited).toBe(0);
      expect(() => process.kill(pid, 0)).toThrow();
    } finally {
      owner.stdin.end();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 10000);
});
