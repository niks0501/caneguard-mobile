const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { requireUnclaimedEmulator } = require('./validation-device-claims');
const crypto = require('node:crypto');
const { privateStateRoot } = require('./validation-state-path');
const { DEFAULT_STUB_API_PORT } = require('../validation/stub-api/server');

function checked(command, args, allowed = [0], execute = spawnSync) {
  const result = execute(command, args, { encoding: 'utf8', timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
  if (!allowed.includes(result.status) || result.stderr || result.error) throw new Error(`Could not verify ${command} safely.`);
  return result.stdout;
}

function recoveryIdentity(journal, record, worktree, evidenceRoot) {
  if (!/^validation-[0-9a-f-]{36}$/.test(journal.session || '') || !/^emulator-\d+$/.test(journal.serial || '') ||
      record.session !== journal.session || record.device?.serial !== journal.serial || record.worktree !== worktree ||
      typeof record.stateDir !== 'string' || ![path.join(evidenceRoot, journal.session), path.join(privateStateRoot(worktree), journal.session)].includes(record.stateDir) ||
      !Number.isInteger(record.supervisorPid) || !/^\d+$/.test(record.supervisorStart || '') ||
      (journal.ownedEmulator !== undefined && record.ownedEmulator !== journal.ownedEmulator) ||
      (journal.avdName !== undefined && record.avdName !== journal.avdName)) {
    throw new Error('The cleanup journal does not match this worktree and its run evidence.');
  }
}

function assertOwnedStateDirectory(stateDir, parent) {
  for (const dir of [parent, stateDir]) {
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700 || fs.realpathSync(dir) !== dir) {
      throw new Error('The driver state directory and its parent must be private, owned directories without symlinks.');
    }
  }
}

/** The recovery command, and the shells and package runner above it, name the session in their own arguments. */
function ownProcessChain(pid = process.pid) {
  const chain = new Set();
  let current = pid;
  while (Number.isInteger(current) && current > 1 && !chain.has(current)) {
    chain.add(current);
    try {
      const stat = fs.readFileSync(`/proc/${current}/stat`, 'utf8');
      current = Number(stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[1]);
    } catch { break; }
  }
  return chain;
}

/** Removes only the recovery run record's path from this process and its parents' command lines; any other mention of the session still blocks. */
function withoutOwnArgument(output, pids, argument) {
  return output.split('\n').map((line) => (pids.has(Number(line.trim().split(/\s+/)[0])) ? line.split(argument).join('') : line)).join('\n');
}

function assertNoSessionReferences(output, session, stateDir, description) {
  if (output.includes(session) || output.includes(stateDir)) throw new Error(`${description} still names the recorded session or state directory.`);
}

function isAbsent(target) {
  try {
    fs.lstatSync(target);
    return false;
  } catch (error) {
    if (error.code === 'ENOENT') return true;
    throw error;
  }
}

function verifyRebootStateLoss({ journalPath, recordPath, record, journal, worktree }) {
  const privateRoot = privateStateRoot(worktree);
  if (record.stateDir !== path.join(privateRoot, journal.session) || !isAbsent(privateRoot)) {
    throw new Error('The missing driver state is not proven to be lost on reboot.');
  }
  const runtime = path.dirname(privateRoot);
  const stat = fs.lstatSync(runtime);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700 ||
      fs.realpathSync(runtime) !== runtime || fs.statfsSync(runtime).type !== 0x01021994) {
    throw new Error('The driver runtime is not a private owned tmpfs.');
  }
  const match = fs.readFileSync('/proc/stat', 'utf8').match(/^btime (\d+)$/m);
  const bootMs = match && Number(match[1]) * 1000;
  if (!Number.isSafeInteger(bootMs) || bootMs <= 0 || [journalPath, recordPath].some((file) => {
    const fileStat = fs.lstatSync(file);
    return !fileStat.isFile() || fileStat.uid !== process.getuid() || (fileStat.mode & 0o077) ||
      fileStat.mtimeMs >= bootMs || fileStat.ctimeMs >= bootMs;
  })) throw new Error('The journal and run record do not prove a prior boot.');
}

function verifyRebootArchive({ archive, journalPath, session, expectedDriverPid }) {
  if (!fs.existsSync(archive)) return false;
  assertPrivateOwned(archive, 'archive');
  const readPrivate = (name) => {
    const file = path.join(archive, name);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error('The staged recovery archive is not private and owned.');
    return fs.readFileSync(file);
  };
  const stagedJournal = readPrivate('journal.json');
  const proof = JSON.parse(readPrivate('proof.json'));
  const stage = JSON.parse(readPrivate('stage.json'));
  if (!stagedJournal.equals(fs.readFileSync(journalPath)) || !['prepared', 'complete'].includes(proof.status) || proof.session !== session || proof.expectedDriverPid !== expectedDriverPid ||
      stage.session !== session || stage.stateDigest !== null || fs.existsSync(path.join(archive, 'driver-state'))) {
    throw new Error('The staged reboot archive does not match this recovery.');
  }
  return true;
}

async function recoverJournal({ journalPath, recordPath, evidenceRoot, worktree, requireFreePort, rebootRecovery = false, expectedDriverPid, preflight = false, checkClaims, execute = spawnSync }) {
  const runDir = fs.realpathSync(path.dirname(recordPath));
  const root = fs.realpathSync(evidenceRoot);
  if (!runDir.startsWith(root + path.sep) || path.basename(recordPath) !== 'run.json' || !fs.lstatSync(recordPath).isFile()) throw new Error('Run evidence is not inside this task evidence root.');
  if (!fs.lstatSync(journalPath).isFile()) throw new Error('Cleanup journal must be a regular file.');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  recoveryIdentity(journal, record, worktree, runDir);
  const archive = path.join(runDir, `cleanup-archive-${journal.session}`);
  const archivedState = path.join(archive, 'driver-state');
  const stateExists = fs.existsSync(record.stateDir);
  const lostOnReboot = rebootRecovery && !stateExists && !fs.existsSync(archivedState) && journal.driverAttempted === true;
  if (rebootRecovery && !lostOnReboot) throw new Error('Reboot recovery requires missing driver state from an attempted run.');
  let rebootArchiveStaged = false;
  if (lostOnReboot) {
    verifyRebootStateLoss({ journalPath, recordPath, record, journal, worktree });
    rebootArchiveStaged = verifyRebootArchive({ archive, journalPath, session: journal.session, expectedDriverPid });
  } else requireRecoverableState({ stateExists, staged: fs.existsSync(archivedState), driverAttempted: journal.driverAttempted });
  const privateRoot = privateStateRoot(worktree);
  if (stateExists && record.stateDir === path.join(privateRoot, journal.session)) {
    assertOwnedStateDirectory(record.stateDir, privateRoot);
    const runtime = fs.lstatSync(path.dirname(privateRoot));
    if (!runtime.isDirectory() || runtime.uid !== process.getuid() || (runtime.mode & 0o777) !== 0o700 || fs.realpathSync(path.dirname(privateRoot)) !== path.dirname(privateRoot)) throw new Error('The user runtime directory must be private and owned.');
  } else if (stateExists) {
    const state = fs.lstatSync(record.stateDir);
    if (!state.isDirectory() || state.uid !== process.getuid() || (state.mode & 0o777) !== 0o700 || fs.realpathSync(record.stateDir) !== record.stateDir) throw new Error('The legacy driver state directory must be private and owned.');
  }
  try {
    const stat = fs.readFileSync(`/proc/${record.supervisorPid}/stat`, 'utf8');
    if (stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19] === record.supervisorStart) throw new Error('The recorded supervisor is still running.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const uid = String(process.getuid());
  const processes = checked('ps', ['-u', uid, '-o', 'pid=,args='], [0], execute);
  const own = ownProcessChain();
  assertNoSessionReferences(withoutOwnArgument(processes, own, recordPath), journal.session, record.stateDir, 'A process');
  const openFiles = checked('lsof', ['-nP', '-u', uid], [0], execute);
  const unreadable = [...new Set(openFiles.split('\n').filter((line) => /\bunknown\b|permission denied/i.test(line)).map((line) => line.trim().split(/\s+/)[1]))];
  for (const pid of unreadable) {
    if (!/^\d+$/.test(pid)) throw new Error('Could not identify an inaccessible same-user process.');
    let identity;
    try { identity = fs.readFileSync(`/proc/${pid}/comm`, 'utf8') + ' ' + fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') continue; throw new Error('Could not identify an inaccessible same-user process.'); }
    if (/node|agent.device/i.test(identity)) throw new Error('A possible same-user driver process has inaccessible open files.');
  }
  assertNoSessionReferences(openFiles, journal.session, record.stateDir, 'An open file');
  const run = (command, args) => { const result = execute(command, args, { encoding: 'utf8', timeout: 30000 }); return { ok: result.status === 0, stdout: result.stdout }; };
  if (checkClaims) checkClaims(run, journal.serial, record, rebootArchiveStaged);
  else requireUnclaimedEmulator(run, journal.serial);
  const devices = checked('adb', ['devices'], [0], execute);
  const borrowed = journal.ownedEmulator === false;
  const emulatorListed = devices.split('\n').some((line) => line.trim().startsWith(journal.serial + '\t'));
  if (!borrowed && emulatorListed) throw new Error('The recorded emulator is still listed.');
  if (borrowed && emulatorListed && journal.pendingCleanup) {
    if (journal.pendingCleanup.serial !== journal.serial || !Array.isArray(journal.pendingCleanup.mappings)) throw new Error('The previous mapping record is ambiguous.');
    const mappings = checked('adb', ['-s', journal.serial, 'reverse', '--list'], [0], execute);
    if (mappings.split('\n').some((line) => journal.pendingCleanup.mappings.includes(line.trim().split(/\s+/)[1]))) {
      throw new Error('A previous reverse mapping remains and its current ownership is not proven.');
    }
  }
  const port = Number(journal.serial.slice('emulator-'.length));
  const ports = [...(borrowed ? [] : [port, port + 1]), ...recoveryPorts(journal)];
  const listeners = checked('ss', ['-H', '-ltn'], [0], execute);
  if (listeners.split('\n').some((line) => ports.some((p) => new RegExp(`(?:^|\\s)\\S+:${p}\\s`).test(line)))) throw new Error('An emulator or paired runtime port is still listening.');
  for (const p of ports) await requireFreePort(p);
  const proof = path.join(archive, 'proof.json');
  const proofBody = JSON.stringify({ session: journal.session, serial: journal.serial, ...(lostOnReboot ? { expectedDriverPid } : {}), processScope: `uid ${uid}`, unreadableSameUserPids: unreadable, checks: ['matching worktree and run record', lostOnReboot ? 'private tmpfs state absent after recorded prior boot' : 'owned private driver state directory without symlinks', 'recorded supervisor absent', 'no same-user process command line or open file names the session or state directory', 'no active or stale claims', borrowed ? 'borrowed emulator left untouched' : 'owned emulator absent', borrowed ? 'Metro and fixture ports free' : 'emulator, Metro and fixture ports free'] }, null, 2) + '\n';
  const archiveOptions = { journalPath, archive, stateDir: record.stateDir, session: journal.session, proofBody, missingStateOnly: lostOnReboot };
  const stage = () => archiveJournal({ ...archiveOptions, stageOnly: true });
  const finish = () => {
    archiveJournal(archiveOptions);
    return { archive, proof };
  };
  if (preflight) return { archive, proof, stage, finish, rebootArchiveStaged };
  return finish();
}

/** Ports the journaled mode could still hold: Metro, plus paired fixture or default stub. An old journal names no mode, so every candidate is checked. */
function recoveryPorts(journal) {
  const paired = [8089, 4179];
  const stub = [DEFAULT_STUB_API_PORT];
  return [8081, ...(journal.paired === true ? paired : journal.paired === false ? stub : [...paired, ...stub])];
}

function treeDigest(root) {
  const hash = crypto.createHash('sha256');
  const walk = (dir, prefix) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const rel = `${prefix}/${name}`;
      const stat = fs.lstatSync(full);
      if (stat.isDirectory()) { hash.update(`d ${rel}\n`); walk(full, rel); }
      else if (stat.isSymbolicLink()) hash.update(`l ${rel} ${fs.readlinkSync(full)}\n`);
      else if (stat.isFile()) hash.update(`f ${rel} ${crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex')}\n`);
      else hash.update(`s ${rel}\n`);
    }
  };
  walk(root, '');
  return hash.digest('hex');
}

/** Publishes a file only whole: a stop mid-write leaves no partial record for a retry to trust. */
function writeFileAtomic(file, content) {
  const staging = `${file}.${crypto.randomUUID()}`;
  try {
    fs.writeFileSync(staging, content, { flag: 'wx', mode: 0o600 });
    fs.renameSync(staging, file);
  } finally { fs.rmSync(staging, { force: true }); }
}

/** A run stopped before its driver opened never created driver state, so only that case may lack it. */
function requireRecoverableState({ stateExists, staged, driverAttempted }) {
  if (stateExists || staged || driverAttempted !== true) return;
  throw new Error('The recorded driver state directory is missing and no staged archive holds it.');
}

function assertPrivateOwned(target, what) {
  const stat = fs.lstatSync(target);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o700) throw new Error(`The staged ${what} must be a private directory owned by this user.`);
}

/**
 * Stages a complete archive before the original journal is removed, so an interrupted
 * run, or a copy across filesystems, can be retried from the same journal. stage.json is
 * the single completion record: it binds the staged state to the session and its digest,
 * and every retry checks it before the source or journal is removed.
 */
function archiveJournal({ journalPath, archive, stateDir, session, proofBody, missingStateOnly = false, stageOnly = false, ops = {} }) {
  if (stageOnly && !missingStateOnly) throw new Error('Only absent reboot state can be staged before claim release.');
  if (missingStateOnly && !isAbsent(path.dirname(stateDir))) throw new Error('The supposedly missing private runtime has appeared.');
  const rename = ops.rename ?? fs.renameSync;
  const copyTree = ops.copyTree ?? ((from, to) => checked('cp', ['-a', '--', from, to]));
  fs.mkdirSync(archive, { recursive: true, mode: 0o700 });
  assertPrivateOwned(archive, 'archive');
  const proof = path.join(archive, 'proof.json');
  if (missingStateOnly) {
    const proofRecord = JSON.parse(proofBody);
    writeFileAtomic(proof, JSON.stringify({ ...proofRecord, status: stageOnly ? 'prepared' : 'complete' }, null, 2) + '\n');
  } else if (!fs.existsSync(proof)) writeFileAtomic(proof, proofBody);
  const staged = path.join(archive, 'journal.json');
  writeFileAtomic(staged, fs.readFileSync(journalPath));
  if (!fs.readFileSync(journalPath).equals(fs.readFileSync(staged))) throw new Error('The staged journal copy does not match the original.');
  const archivedState = path.join(archive, 'driver-state');
  const stage = path.join(archive, 'stage.json');
  const recorded = fs.existsSync(stage) ? JSON.parse(fs.readFileSync(stage, 'utf8')) : null;
  if (recorded && recorded.session !== session) throw new Error('The staged archive belongs to a different session.');
  const stateNow = fs.existsSync(stateDir);
  if (missingStateOnly && (stateNow || !isAbsent(path.dirname(stateDir)))) throw new Error('The supposedly missing private runtime has appeared.');
  const writeStage = (stateDigest) => writeFileAtomic(stage, JSON.stringify({ session, stateDigest }) + '\n');
  if (fs.existsSync(archivedState)) {
    assertPrivateOwned(archivedState, 'driver state');
    const digest = treeDigest(archivedState);
    if (recorded) {
      if (recorded.stateDigest !== digest) throw new Error('The staged driver state does not match its completion record.');
    } else if (stateNow && treeDigest(stateDir) === digest) {
      writeStage(digest);
    } else {
      throw new Error('The staged driver state cannot be verified against the original.');
    }
  } else if (stateNow) {
    // Record the digest before the only copy moves, so a retry can verify it afterwards.
    const digest = treeDigest(stateDir);
    writeStage(digest);
    const partial = path.join(archive, 'driver-state.partial');
    fs.rmSync(partial, { recursive: true, force: true });
    try {
      rename(stateDir, archivedState);
    } catch (error) {
      if (error.code !== 'EXDEV') throw error;
      copyTree(stateDir, partial);
      if (treeDigest(partial) !== digest) throw new Error('The staged driver state copy does not match the original.');
      fs.renameSync(partial, archivedState);
    }
    if (treeDigest(archivedState) !== digest) throw new Error('The staged driver state does not match the original.');
  } else {
    if (recorded && recorded.stateDigest !== null) throw new Error('The staged driver state recorded for this session is missing.');
    writeStage(null);
  }
  if (stageOnly) return;
  if (missingStateOnly) {
    if (!isAbsent(path.dirname(stateDir))) throw new Error('The supposedly missing private runtime has appeared.');
  } else {
    fs.rmSync(stateDir, { recursive: true, force: true });
  }
  fs.rmSync(journalPath);
}

module.exports = { writeFileAtomic, ownProcessChain, withoutOwnArgument, archiveJournal, requireRecoverableState, recoveryPorts, assertNoSessionReferences, assertOwnedStateDirectory, recoverJournal, recoveryIdentity, verifyRebootStateLoss, verifyRebootArchive };
