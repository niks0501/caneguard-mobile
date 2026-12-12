/* global describe, expect, it, jest */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { privateStateRoot } = require('../validation-state-path');
const { reconcileRebootOwner } = require('../validation-reconcile');
const { recoverJournal } = require('../validation-recovery');
const { spawnSync } = require('node:child_process');

describe('reboot recovery integration', () => {
  it('archives the matching owned journal and releases only its staged dead claim', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-reboot-integration-'));
    const worktree = path.join(root, 'worktree');
    const evidenceRoot = path.join(root, 'evidence');
    const runDir = path.join(evidenceRoot, 'run');
    const recordPath = path.join(runDir, 'run.json');
    const journalPath = path.join(root, 'journal.json');
    const bin = path.join(root, 'bin');
    const claimFile = path.join(root, 'claim');
    const session = 'validation-1adffd5a-598b-4847-a786-b706c10a1ec0';
    const stateDir = path.join(privateStateRoot(worktree), session);
    const runtime = path.dirname(privateStateRoot(worktree));
    const archive = path.join(runDir, `cleanup-archive-${session}`);
    const record = { session, device: { serial: 'emulator-5554' }, worktree, stateDir, supervisorPid: 2147483647, supervisorStart: '1', ownedEmulator: true };
    const journal = { session, serial: 'emulator-5554', driverAttempted: true, ownedEmulator: true, paired: false, recoveryRecord: recordPath };
    const claim = { classification: 'owner-process-dead', owner: { session, stateDir, workspace: worktree, pid: 12345 } };
    fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(bin);
    fs.writeFileSync(recordPath, JSON.stringify(record), { mode: 0o600 });
    fs.writeFileSync(journalPath, JSON.stringify(journal), { mode: 0o600 });
    fs.writeFileSync(claimFile, 'present');
    for (const command of ['ps', 'lsof', 'ss', 'adb']) fs.writeFileSync(path.join(bin, command), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    const active = JSON.stringify({ success: true, data: { devices: [], hiddenStaleClaims: 1, claims: [] } });
    const stale = JSON.stringify({ success: true, data: { devices: [], claims: [claim] } });
    const empty = JSON.stringify({ success: true, data: { devices: [], hiddenStaleClaims: 0, claims: [] } });
    const driver = `#!/bin/sh\nif [ "$2" = release ]; then\n  test -f "$TEST_ARCHIVE/stage.json" || exit 1\n  rm "$TEST_CLAIM"\n  exit 0\nfi\nif [ ! -f "$TEST_CLAIM" ]; then printf '%s' '$EMPTY'; exit 0; fi\ncase " $* " in *' --stale '*) printf '%s' '$STALE';; *) printf '%s' '$ACTIVE';; esac\n`
      .replace('$EMPTY', empty).replace('$STALE', stale).replace('$ACTIVE', active);
    fs.writeFileSync(path.join(bin, 'agent-device'), driver, { mode: 0o700 });
    const execute = (command, args, options) => {
      if (!['ps', 'lsof', 'ss', 'adb', 'agent-device'].includes(command)) throw new Error('Unexpected command');
      return spawnSync(path.join(bin, command), args, { ...options, env: { PATH: '/usr/bin:/bin', TEST_ARCHIVE: archive, TEST_CLAIM: claimFile } });
    };
    const readFile = fs.readFileSync.bind(fs);
    const lstat = fs.lstatSync.bind(fs);
    const realpath = fs.realpathSync.bind(fs);
    const readSpy = jest.spyOn(fs, 'readFileSync').mockImplementation((file, ...args) => file === '/proc/stat' ? `btime ${Math.ceil(Date.now() / 1000) + 10}\n` : readFile(file, ...args));
    const lstatSpy = jest.spyOn(fs, 'lstatSync').mockImplementation((file, ...args) => file === runtime ? { isDirectory: () => true, uid: process.getuid(), mode: 0o700 } : lstat(file, ...args));
    const realpathSpy = jest.spyOn(fs, 'realpathSync').mockImplementation((file, ...args) => file === runtime ? runtime : realpath(file, ...args));
    const statfsSpy = jest.spyOn(fs, 'statfsSync').mockReturnValue({ type: 0x01021994 });
    const run = (command, args) => { const result = execute(command, args, { encoding: 'utf8' }); return { ok: result.status === 0, stdout: result.stdout }; };
    const recover = (options) => recoverJournal({ ...options, execute });
    try {
      const result = await reconcileRebootOwner({ journalPath, recordPath, evidenceRoot, worktree, expectedDriverPid: 12345, requireFreePort: async () => {}, run, recover });
      expect(result.archive).toBe(archive);
      expect(fs.existsSync(claimFile)).toBe(false);
      expect(fs.existsSync(journalPath)).toBe(false);
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'journal.json')))).toEqual(journal);
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'proof.json')))).toMatchObject({ session, expectedDriverPid: 12345, status: 'complete' });
      expect(fs.existsSync(stateDir)).toBe(false);
    } finally {
      readSpy.mockRestore(); lstatSpy.mockRestore(); realpathSpy.mockRestore(); statfsSpy.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
