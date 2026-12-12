/* global describe, expect, it, jest */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { writeFileAtomic, ownProcessChain, withoutOwnArgument, archiveJournal, requireRecoverableState, recoveryPorts, assertNoSessionReferences, assertOwnedStateDirectory, recoveryIdentity, verifyRebootStateLoss, verifyRebootArchive } = require('../validation-recovery');
const { privateStateRoot } = require('../validation-state-path');

describe('reboot recovery proof', () => {
  it('requires prior-boot private records and the exact absent private tmpfs root', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-boot-'));
    const journalPath = path.join(root, 'journal.json');
    const recordPath = path.join(root, 'run.json');
    const worktree = path.join(root, 'worktree');
    const session = 'validation-1adffd5a-598b-4847-a786-b706c10a1ec0';
    const journal = { session };
    const record = { stateDir: path.join(privateStateRoot(worktree), session) };
    const archive = path.join(root, 'archive');
    fs.writeFileSync(journalPath, '{}', { mode: 0o600 });
    fs.writeFileSync(recordPath, '{}', { mode: 0o600 });
    const runtime = path.dirname(privateStateRoot(worktree));
    const realRead = fs.readFileSync.bind(fs);
    const realLstat = fs.lstatSync.bind(fs);
    const realRealpath = fs.realpathSync.bind(fs);
    const read = jest.spyOn(fs, 'readFileSync').mockImplementation((file, ...args) => file === '/proc/stat' ? `btime ${Math.ceil(Date.now() / 1000) + 10}\n` : realRead(file, ...args));
    const lstat = jest.spyOn(fs, 'lstatSync').mockImplementation((file, ...args) => file === runtime ? { isDirectory: () => true, uid: process.getuid(), mode: 0o700 } : realLstat(file, ...args));
    const realpath = jest.spyOn(fs, 'realpathSync').mockImplementation((file, ...args) => file === runtime ? runtime : realRealpath(file, ...args));
    const statfs = jest.spyOn(fs, 'statfsSync').mockReturnValue({ type: 0x01021994 });
    try {
      const args = { journalPath, recordPath, record, journal, worktree, archive };
      expect(() => verifyRebootStateLoss(args)).not.toThrow();
      expect(() => verifyRebootStateLoss({ ...args, record: { stateDir: path.join(root, session) } })).toThrow();
      lstat.mockImplementation((file, ...rest) => file === privateStateRoot(worktree) ? { isDirectory: () => false } : file === runtime ? { isDirectory: () => true, uid: process.getuid(), mode: 0o700 } : realLstat(file, ...rest));
      expect(() => verifyRebootStateLoss(args)).toThrow();
      lstat.mockImplementation((file, ...rest) => file === runtime ? { isDirectory: () => true, uid: process.getuid(), mode: 0o700 } : realLstat(file, ...rest));
      statfs.mockReturnValue({ type: 0x1234 });
      expect(() => verifyRebootStateLoss(args)).toThrow();
      statfs.mockReturnValue({ type: 0x01021994 });
      read.mockImplementation((file, ...rest) => file === '/proc/stat' ? 'btime 1\n' : realRead(file, ...rest));
      expect(() => verifyRebootStateLoss(args)).toThrow();
      fs.chmodSync(recordPath, 0o644);
      read.mockImplementation((file, ...rest) => file === '/proc/stat' ? `btime ${Math.ceil(Date.now() / 1000) + 10}\n` : realRead(file, ...rest));
      expect(() => verifyRebootStateLoss(args)).toThrow();
    } finally {
      read.mockRestore();
      lstat.mockRestore();
      realpath.mockRestore();
      statfs.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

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
    expect(() => recoveryIdentity({ ...journal, ownedEmulator: false }, { ...record, ownedEmulator: true }, '/work/project', '/evidence/run')).toThrow();
    // Dedicated AVD recovery must not act on a different emulator with the same serial.
    expect(() => recoveryIdentity({ ...journal, avdName: 'caneguard-validation-one' }, { ...record, avdName: 'caneguard-validation-two' }, '/work/project', '/evidence/run')).toThrow();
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

// CAW-143 review: recovery must check the ports of the mode the journal records.
describe('recovery port checks by journaled mode', () => {
  it('checks the paired fixture ports for a paired run and the stub port for an ordinary run', () => {
    expect(recoveryPorts({ paired: true })).toEqual([8081, 8089, 4179]);
    expect(recoveryPorts({ paired: false })).toEqual([8081, 8210]);
    expect(recoveryPorts({})).toEqual([8081, 8089, 4179, 8210]);
  });
});

// CAW-143 review: an interrupted archive, even across filesystems, keeps the journal and resumes.
describe('journal archive staging', () => {
  const session = 'validation-1adffd5a-598b-4847-a786-b706c10a1ec0';
  const setup = () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-archive-'));
    const stateDir = path.join(root, 'state', session);
    fs.mkdirSync(stateDir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(stateDir, 'daemon.json'), '{"pid":1}\n');
    fs.mkdirSync(path.join(stateDir, 'sessions'));
    fs.writeFileSync(path.join(stateDir, 'sessions', 'one.json'), '{}\n');
    const journalPath = path.join(root, 'device-cleanup.json');
    fs.writeFileSync(journalPath, JSON.stringify({ session, serial: 'emulator-5554' }));
    return { root, stateDir, journalPath, archive: path.join(root, 'run', `cleanup-archive-${session}`) };
  };
  const crossDevice = () => { throw Object.assign(new Error('cross-device link'), { code: 'EXDEV' }); };

  it('stages a reboot archive before release and resumes it without recreating driver state', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      fs.rmSync(stateDir, { recursive: true });
      fs.rmdirSync(path.dirname(stateDir));
      const proofBody = JSON.stringify({ session, expectedDriverPid: 12345 });
      const options = { journalPath, archive, stateDir, session, proofBody, missingStateOnly: true };
      archiveJournal({ ...options, stageOnly: true });
      expect(fs.existsSync(journalPath)).toBe(true);
      expect(verifyRebootArchive({ archive, journalPath, session, expectedDriverPid: 12345 })).toBe(true);
      expect(() => verifyRebootArchive({ archive, journalPath, session, expectedDriverPid: 54321 })).toThrow();
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'proof.json'))).status).toBe('prepared');
      archiveJournal(options);
      expect(fs.existsSync(journalPath)).toBe(false);
      expect(fs.existsSync(stateDir)).toBe(false);
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'proof.json'))).status).toBe('complete');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('keeps the journal and a retryable stage when a cross-filesystem copy is interrupted', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      const interrupted = (from, to) => { fs.mkdirSync(to); throw new Error('copy interrupted'); };
      expect(() => archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n', ops: { rename: crossDevice, copyTree: interrupted } })).toThrow(/copy interrupted/);
      expect(fs.existsSync(journalPath)).toBe(true);
      expect(fs.existsSync(path.join(stateDir, 'daemon.json'))).toBe(true);
      expect(fs.existsSync(path.join(archive, 'driver-state'))).toBe(false);
      archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n', ops: { rename: crossDevice, copyTree: (from, to) => fs.cpSync(from, to, { recursive: true }) } });
      expect(fs.readFileSync(path.join(archive, 'driver-state', 'sessions', 'one.json'), 'utf8')).toBe('{}\n');
      expect(fs.existsSync(stateDir)).toBe(false);
      expect(fs.existsSync(journalPath)).toBe(false);
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'journal.json'), 'utf8')).session).toBe(session);
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'stage.json'), 'utf8')).session).toBe(session);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('finishes when only the final removals were interrupted', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' });
      fs.mkdirSync(stateDir, { recursive: true });
      fs.writeFileSync(journalPath, JSON.stringify({ session, serial: 'emulator-5554' }));
      archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' });
      expect(fs.existsSync(journalPath)).toBe(false);
      expect(fs.existsSync(path.join(archive, 'driver-state', 'daemon.json'))).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  // CAW-143 review: a resumed archive must not trust a directory it cannot verify.
  it('refuses to remove the source when the staged state was altered', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' });
      fs.mkdirSync(stateDir, { recursive: true });
      fs.writeFileSync(journalPath, JSON.stringify({ session, serial: 'emulator-5554' }));
      fs.writeFileSync(path.join(archive, 'driver-state', 'daemon.json'), 'tampered');
      expect(() => archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' })).toThrow(/completion record/);
      expect(fs.existsSync(stateDir)).toBe(true);
      expect(fs.existsSync(journalPath)).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  // CAW-143 review: the only copy may already have moved when a retry starts.
  it('resumes after a same-filesystem move that stopped before completion', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      const interrupted = (from, to) => { fs.renameSync(from, to); throw new Error('stopped after the move'); };
      expect(() => archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n', ops: { rename: interrupted } })).toThrow(/stopped after the move/);
      expect(fs.existsSync(stateDir)).toBe(false);
      archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' });
      expect(fs.existsSync(path.join(archive, 'driver-state', 'daemon.json'))).toBe(true);
      expect(fs.existsSync(journalPath)).toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('refuses an unrecorded stage that differs from the original state', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      fs.mkdirSync(path.join(archive, 'driver-state'), { recursive: true, mode: 0o700 });
      expect(() => archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' })).toThrow(/cannot be verified/);
      expect(fs.existsSync(path.join(stateDir, 'daemon.json'))).toBe(true);
      expect(fs.existsSync(journalPath)).toBe(true);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  // A startup interrupted before the driver opened has no driver state to archive.
  it('archives a run interrupted before the driver opened and retries once the journal remains', () => {
    const { root, stateDir, journalPath, archive } = setup();
    try {
      fs.rmSync(stateDir, { recursive: true });
      expect(() => requireRecoverableState({ stateExists: false, staged: false, driverAttempted: false })).not.toThrow();
      expect(() => requireRecoverableState({ stateExists: false, staged: false, driverAttempted: true })).toThrow(/missing/);
      archiveJournal({ journalPath, archive, stateDir, session, proofBody: '{}\n' });
      expect(JSON.parse(fs.readFileSync(path.join(archive, 'stage.json'), 'utf8'))).toEqual({ session, stateDigest: null });
      expect(fs.existsSync(journalPath)).toBe(false);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

// CAW-143 review: the documented command names the session only through its own run record path.
describe('recovery ignores only its own run record argument', () => {
  const session = 'validation-1adffd5a-598b-4847-a786-b706c10a1ec0';
  const record = `/ev/${session}/run.json`;
  it('strips the record path from this process chain but keeps every other reference', () => {
    const own = ownProcessChain();
    expect(own.has(process.pid)).toBe(true);
    const ps = [`${process.pid} node scripts/live-up.js recover ${record}`, `99999 agent-device --session ${session}`, `99998 tail ${record}`].join('\n');
    const cleaned = withoutOwnArgument(ps, own, record);
    expect(cleaned).not.toContain(`${process.pid} node scripts/live-up.js recover ${record}`);
    expect(() => assertNoSessionReferences(cleaned.split('\n')[0], session, `/state/${session}`, 'A process')).not.toThrow();
    expect(() => assertNoSessionReferences(cleaned, session, `/state/${session}`, 'A process')).toThrow();
    // The same path in another process, or the state directory in its own command, still blocks.
    expect(() => assertNoSessionReferences(cleaned.split('\n')[2], session, `/state/${session}`, 'A process')).toThrow();
    expect(() => assertNoSessionReferences(withoutOwnArgument(`${process.pid} cat /state/${session}/daemon.json`, own, record), session, `/state/${session}`, 'A process')).toThrow();
  });
});

// CAW-143 review: stage.json and proof.json are trusted by a retry, so they appear whole or not at all.
describe('atomic archive records', () => {
  it('leaves no partial file when publication stops, and a retry publishes it whole', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-atomic-'));
    const target = path.join(root, 'stage.json');
    const rename = jest.spyOn(fs, 'renameSync').mockImplementationOnce(() => { throw new Error('stopped before publication'); });
    try {
      expect(() => writeFileAtomic(target, '{"session":"s","stateDigest":null}\n')).toThrow(/stopped before publication/);
      expect(fs.readdirSync(root)).toEqual([]);
      writeFileAtomic(target, '{"session":"s","stateDigest":null}\n');
      expect(JSON.parse(fs.readFileSync(target, 'utf8'))).toEqual({ session: 's', stateDigest: null });
      expect(fs.statSync(target).mode & 0o077).toBe(0);
    } finally { rename.mockRestore(); fs.rmSync(root, { recursive: true, force: true }); }
  });
});
