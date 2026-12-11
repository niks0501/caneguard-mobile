/* global describe, expect, it */
const fs = require('node:fs');
const { inspectOwnedClaims, recordedProcessAlive } = require('../validation-reconcile');

function replies(active, stale) {
  return (_command, args) => ({ ok: true, stdout: JSON.stringify({ success: true, data: args.includes('--stale') ? stale : active }) });
}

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
