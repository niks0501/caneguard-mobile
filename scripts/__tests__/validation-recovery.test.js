/* global describe, expect, it */
const { assertNoSessionReferences, recoveryIdentity } = require('../validation-recovery');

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
  });
});
