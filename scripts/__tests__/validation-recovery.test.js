/* global describe, expect, it */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { assertNoSessionReferences, assertOwnedStateDirectory, recoveryIdentity } = require('../validation-recovery');
const { privateStateRoot } = require('../validation-state-path');

describe('paired validation cleanup recovery ownership', () => {
  // The requested recovery must never archive a journal for another run or device.
  const session = 'validation-1adffd5a-598b-4847-a786-b706c10a1ec0';
  const journal = { serial: 'emulator-5554', session, driverAttempted: true };
  const record = { session, device: { serial: 'emulator-5554' }, worktree: '/work/project', stateDir: `/evidence/run/${session}`, supervisorPid: 12345, supervisorStart: '6873372' };

  it('refuses to recover while a command line or open file references the session', () => {
    expect(() => assertNoSessionReferences(`agent-device --session ${session}`, session, record.stateDir, 'A process')).toThrow();
    expect(() => assertNoSessionReferences(`n${record.stateDir}/socket`, session, record.stateDir, 'An open file')).toThrow();
    expect(() => assertNoSessionReferences('no matching process or open file', session, record.stateDir, 'A process')).not.toThrow();
  });

  it('accepts matching run provenance and rejects mismatched ownership', () => {
    expect(() => recoveryIdentity(journal, record, '/work/project', '/evidence/run')).not.toThrow();
    expect(() => recoveryIdentity(journal, { ...record, worktree: '/work/other' }, '/work/project', '/evidence/run')).toThrow();
    expect(() => recoveryIdentity(journal, { ...record, device: { serial: 'emulator-5556' } }, '/work/project', '/evidence/run')).toThrow();
    expect(() => recoveryIdentity(journal, { ...record, stateDir: '/elsewhere' }, '/work/project', '/evidence/run')).toThrow();
    const privateRecord = { ...record, stateDir: path.join(privateStateRoot('/work/project'), session) };
    expect(() => recoveryIdentity(journal, privateRecord, '/work/project', '/evidence/run')).not.toThrow();
    expect(() => recoveryIdentity(journal, { ...privateRecord, stateDir: path.join(privateStateRoot('/work/other'), session) }, '/work/project', '/evidence/run')).toThrow();
  });

  // CAW-143: the private state path must not be a symlink or have permissive ownership.
  it('refuses symlinked or non-private state directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-state-'));
    const parent = path.join(root, 'private');
    const state = path.join(parent, session);
    try {
      fs.mkdirSync(parent, { mode: 0o700 });
      fs.mkdirSync(state, { mode: 0o700 });
      expect(() => assertOwnedStateDirectory(state, parent)).not.toThrow();
      const link = path.join(parent, 'link');
      fs.symlinkSync(state, link);
      expect(() => assertOwnedStateDirectory(link, parent)).toThrow(/without symlinks/);
      fs.chmodSync(state, 0o755);
      expect(() => assertOwnedStateDirectory(state, parent)).toThrow(/private/);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
