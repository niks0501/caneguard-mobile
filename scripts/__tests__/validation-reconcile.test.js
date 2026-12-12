/* global describe, expect, it */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { inspectOwnedClaims, recordedProcessAlive, reconcileDeadOwner, reconcileRebootOwner } = require('../validation-reconcile');
const { privateStateRoot } = require('../validation-state-path');

function replies(active, stale) {
  return (_command, args) => ({ ok: true, stdout: JSON.stringify({ success: true, data: args.includes('--stale') ? stale : active }) });
}

describe('reboot recovery claim safety', () => {
  it('keeps the claim when automatic recovery finds missing driver state', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-auto-reboot-'));
    const evidenceRoot = path.join(root, 'evidence');
    const runDir = path.join(evidenceRoot, 'run');
    const recordPath = path.join(runDir, 'run.json');
    const journalPath = path.join(root, 'journal.json');
    const worktree = path.join(root, 'worktree');
    const session = 'validation-7b7353fd-564f-4a97-95e3-1fe0f1b8c1b1';
    fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(recordPath, JSON.stringify({ session, device: { serial: 'emulator-5554' }, worktree, stateDir: path.join(privateStateRoot(worktree), session), supervisorPid: 2147483647, supervisorStart: '1' }), { mode: 0o600 });
    fs.writeFileSync(journalPath, JSON.stringify({ session, serial: 'emulator-5554', recoveryRecord: recordPath, driverAttempted: true }), { mode: 0o600 });
    let calls = 0;
    try {
      await expect(reconcileDeadOwner({ journalPath, evidenceRoot, worktree, run: () => { calls++; }, requireFreePort: async () => {}, waitFor: async () => true })).rejects.toThrow('driver state directory is missing');
      expect(calls).toBe(0);
      expect(fs.existsSync(journalPath)).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('keeps the stale claim when a guard refuses or the owner is foreign', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-reboot-'));
    const recordPath = path.join(root, 'run.json');
    const journalPath = path.join(root, 'journal.json');
    const owner = { session: 'validation-7b7353fd-564f-4a97-95e3-1fe0f1b8c1b1', stateDir: '/tmp/driver', worktree: '/worktree' };
    const claim = { classification: 'owner-process-dead', owner: { session: owner.session, stateDir: owner.stateDir, workspace: owner.worktree, pid: 12345 } };
    fs.writeFileSync(recordPath, JSON.stringify(owner));
    fs.writeFileSync(journalPath, JSON.stringify({ recoveryRecord: recordPath, session: owner.session, serial: 'emulator-5554', driverAttempted: true, ownedEmulator: true }));
    let releases = 0;
    let stale = claim;
    const run = (command, args) => {
      if (args[1] === 'release') { releases++; stale = null; return { ok: true }; }
      return { ok: true, stdout: JSON.stringify({ success: true, data: { devices: [], hiddenStaleClaims: Number(Boolean(stale)), claims: args.includes('--stale') && stale ? [stale] : [] } }) };
    };
    const options = { journalPath, recordPath, evidenceRoot: root, worktree: owner.worktree, requireFreePort: async () => {}, expectedDriverPid: 12345, run };
    try {
      await expect(reconcileRebootOwner({ ...options, recover: async () => { throw new Error('port is busy'); } })).rejects.toThrow('port is busy');
      expect(releases).toBe(0);
      stale = { ...claim, owner: { ...claim.owner, session: 'foreign' } };
      await expect(reconcileRebootOwner({ ...options, recover: async ({ checkClaims }) => checkClaims(run, 'emulator-5554', owner) })).rejects.toThrow('foreign');
      expect(releases).toBe(0);
      expect(fs.existsSync(journalPath)).toBe(true);
      stale = claim;
      await expect(reconcileRebootOwner({ ...options, recover: async ({ checkClaims }) => {
        checkClaims(run, 'emulator-5554', owner);
        return { stage: () => { throw new Error('archive is not writable'); }, finish: () => {} };
      } })).rejects.toThrow('archive is not writable');
      expect(releases).toBe(0);
      const phases = [];
      const recover = async ({ checkClaims }) => {
        phases.push('preflight');
        checkClaims(run, 'emulator-5554', owner);
        return { stage: () => phases.push('stage'), finish: () => { phases.push('archive'); return { archive: 'verified' }; } };
      };
      await expect(reconcileRebootOwner({ ...options, recover })).resolves.toEqual({ archive: 'verified' });
      expect(releases).toBe(1);
      expect(phases).toEqual(['preflight', 'stage', 'archive']);
      const retry = async ({ checkClaims }) => {
        checkClaims(run, 'emulator-5554', owner, true);
        return { rebootArchiveStaged: true, stage: () => {}, finish: () => ({ archive: 'resumed' }) };
      };
      await expect(reconcileRebootOwner({ ...options, recover: retry })).resolves.toEqual({ archive: 'resumed' });
      expect(releases).toBe(1);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('approved dead-owner reconciliation', () => {
  const record = { session: 'validation-7b7353fd-564f-4a97-95e3-1fe0f1b8c1b1', stateDir: '/run/user/1000/caneguard-validation-a/validation-7b7353fd-564f-4a97-95e3-1fe0f1b8c1b1', worktree: '/work/caneguard-mobile' };
  const own = { owner: { session: record.session, stateDir: record.stateDir, workspace: record.worktree } };
  it('accepts only claims matching the recorded session, state directory and worktree', () => {
    const active = { claims: [own], hiddenStaleClaims: 0, devices: [] };
    expect(inspectOwnedClaims(replies(active, { claims: [], devices: [] }), 'emulator-5554', record).active).toEqual([own]);
    const foreign = { owner: { ...own.owner, session: 'other-run' } };
    expect(() => inspectOwnedClaims(replies({ claims: [foreign], hiddenStaleClaims: 0, devices: [] }, { claims: [], devices: [] }), 'emulator-5554', record)).toThrow('foreign');
  });
  it('refuses inconsistent active and stale readings', () => {
    expect(() => inspectOwnedClaims(replies({ claims: [], hiddenStaleClaims: 1, devices: [] }, { claims: [], devices: [] }), 'emulator-5554', record)).toThrow('changed');
  });
  it('compares the live supervisor process start time rather than PID alone', () => {
    const stat = fs.readFileSync(`/proc/${process.pid}/stat`, 'utf8');
    const start = stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19];
    expect(recordedProcessAlive(process.pid, start)).toBe(true);
    expect(recordedProcessAlive(process.pid, '0')).toBe(false);
  });
});
