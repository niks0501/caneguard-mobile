const fs = require('node:fs');
const path = require('node:path');
const { readStatus, requireUnclaimedEmulator } = require('./validation-device-claims');
const { setConnectivity } = require('./validation-connectivity');
const { removePhoto } = require('./validation-photo');
const { DEFAULT_AVD, validAvdName } = require('./validation-avd');
const { assertOwnedStateDirectory, recoveryIdentity, recoveryPorts, recoverJournal, requireRecoverableState } = require('./validation-recovery');
const { privateStateRoot } = require('./validation-state-path');

function recordedProcessAlive(pid, start) {
  try {
    const stat = fs.readFileSync(`/proc/${pid}/stat`, 'utf8');
    return stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19] === start;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function inspectOwnedClaims(run, serial, record) {
  const active = readStatus(run, serial, false);
  const stale = readStatus(run, serial, true);
  if (!Number.isInteger(active.hiddenStaleClaims) || active.hiddenStaleClaims !== stale.claims.length) {
    throw new Error('The emulator claims changed during reconciliation.');
  }
  const claims = [...active.claims, ...stale.claims];
  if (claims.some(({ owner = {} }) => owner.session !== record.session || owner.stateDir !== record.stateDir || owner.workspace !== record.worktree)) {
    throw new Error('A foreign emulator claim blocks reconciliation.');
  }
  return { active: active.claims, stale: stale.claims };
}

async function reconcileDeadOwner({ journalPath, evidenceRoot, worktree, run, requireFreePort, waitFor }) {
  const journalStat = fs.lstatSync(journalPath);
  if (!journalStat.isFile() || journalStat.uid !== process.getuid() || (journalStat.mode & 0o077)) throw new Error('The prior journal is not a private owned file.');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const recordPath = journal.recoveryRecord;
  if (typeof recordPath !== 'string' || path.basename(recordPath) !== 'run.json') throw new Error('The prior journal has no owned run record.');
  const root = fs.realpathSync(evidenceRoot);
  const runDir = fs.realpathSync(path.dirname(recordPath));
  const recordStat = fs.lstatSync(recordPath);
  if (!runDir.startsWith(root + path.sep) || !recordStat.isFile() || recordStat.uid !== process.getuid() || (recordStat.mode & 0o077)) throw new Error('The prior run record is not a private owned file inside the evidence root.');
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  recoveryIdentity(journal, record, worktree, runDir);
  if (recordedProcessAlive(record.supervisorPid, record.supervisorStart)) throw new Error('The prior supervisor is still running.');
  if (fs.existsSync(record.stateDir)) {
    if (record.stateDir !== path.join(privateStateRoot(worktree), record.session)) throw new Error('Legacy driver state requires manual recovery.');
    assertOwnedStateDirectory(record.stateDir, privateStateRoot(worktree));
  }
  const archive = path.join(runDir, `cleanup-archive-${journal.session}`, 'driver-state');
  requireRecoverableState({ stateExists: fs.existsSync(record.stateDir), staged: fs.existsSync(archive), driverAttempted: journal.driverAttempted });
  let claims = inspectOwnedClaims(run, journal.serial, record);
  if (claims.active.length || claims.stale.length) {
    await recoverJournal({ journalPath, recordPath, evidenceRoot: root, worktree, requireFreePort, preflight: true,
      checkClaims: (claimRun, serial, owner) => inspectOwnedClaims(claimRun, serial, owner) });
  }
  if (claims.active.length) {
    const stopped = run('agent-device', ['daemon', 'stop', '--state-dir', record.stateDir]);
    if (!stopped.ok) throw new Error('The prior owned Agent Device daemon could not be stopped.');
    claims = inspectOwnedClaims(run, journal.serial, record);
    if (claims.active.length) throw new Error('The prior Agent Device claim is still live.');
  }
  if (claims.stale.length) {
    const released = run('agent-device', ['device', 'release', '--platform', 'android', '--serial', journal.serial, '--stale', '--json']);
    if (!released.ok) throw new Error('The prior owned stale claim could not be reconciled.');
    claims = inspectOwnedClaims(run, journal.serial, record);
    if (claims.active.length || claims.stale.length) throw new Error('An emulator claim remains after reconciliation.');
  }
  if ((journal.connectivity || journal.photo) && journal.ownedEmulator === false) {
    requireUnclaimedEmulator(run, journal.serial);
    const expectedAvd = record.avdName || DEFAULT_AVD;
    if (!validAvdName(expectedAvd)) throw new Error('The recorded validation AVD name is invalid.');
    const avd = run('adb', ['-s', journal.serial, 'emu', 'avd', 'name']);
    if (!avd.ok || avd.stdout.trim().split(/\r?\n/)[0] !== expectedAvd) throw new Error('The borrowed validation emulator is unavailable for restoration.');
    if (journal.connectivity) await setConnectivity(run, journal.serial, journal.connectivity);
    if (journal.photo) removePhoto(run, journal.serial, journal.photo, journal.session);
  }
  const released = await waitFor(async () => {
    const devices = run('adb', ['devices']);
    if (!devices.ok) return false;
    if (journal.ownedEmulator !== false && devices.stdout.split('\n').some((line) => line.trim().startsWith(journal.serial + '\t'))) return false;
    try {
      for (const port of recoveryPorts(journal)) await requireFreePort(port);
      return true;
    } catch { return false; }
  }, { timeoutMs: 30000 });
  if (!released) throw new Error('The prior owned processes did not release their resources.');
  return recoverJournal({ journalPath, recordPath, evidenceRoot: root, worktree, requireFreePort });
}

async function reconcileRebootOwner({ journalPath, recordPath, evidenceRoot, worktree, requireFreePort, expectedDriverPid, run, recover = recoverJournal }) {
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  if (journal.recoveryRecord !== recordPath || journal.ownedEmulator !== true || journal.driverAttempted !== true) {
    throw new Error('The reboot recovery record does not match an owned run.');
  }
  const options = { journalPath, recordPath, evidenceRoot, worktree, requireFreePort, rebootRecovery: true, expectedDriverPid };
  const checkClaims = (claimRun, serial, owner, staged) => {
    const claims = inspectOwnedClaims(claimRun, serial, owner);
    if (!Number.isSafeInteger(expectedDriverPid) || expectedDriverPid <= 0 || claims.active.length ||
        (claims.stale.length === 0 ? !staged : claims.stale.length !== 1 ||
          claims.stale[0].classification !== 'owner-process-dead' || claims.stale[0].owner?.pid !== expectedDriverPid)) {
      throw new Error('The exact dead owner claim is not available for reboot recovery.');
    }
    return claims;
  };
  const prepared = await recover({ ...options, preflight: true, checkClaims });
  if (typeof prepared.stage !== 'function' || typeof prepared.finish !== 'function') throw new Error('Recovery did not prepare the journal archive.');
  const claims = checkClaims(run, journal.serial, record, prepared.rebootArchiveStaged);
  prepared.stage();
  if (claims.stale.length) {
    checkClaims(run, journal.serial, record, false);
    const released = run('agent-device', ['device', 'release', '--platform', 'android', '--serial', journal.serial, '--stale', '--json']);
    if (!released.ok) throw new Error('The prior owned stale claim could not be reconciled.');
  }
  const remaining = inspectOwnedClaims(run, journal.serial, record);
  if (remaining.active.length || remaining.stale.length) throw new Error('An emulator claim remains after reconciliation.');
  return prepared.finish();
}

module.exports = { inspectOwnedClaims, reconcileDeadOwner, recordedProcessAlive, reconcileRebootOwner };
