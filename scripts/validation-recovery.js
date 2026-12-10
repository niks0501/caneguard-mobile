const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { requireUnclaimedEmulator } = require('./validation-device-claims');
const { privateStateRoot } = require('./validation-state-path');

function checked(command, args, allowed = [0]) {
  const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30000, maxBuffer: 32 * 1024 * 1024 });
  if (!allowed.includes(result.status) || result.stderr || result.error) throw new Error(`Could not verify ${command} safely.`);
  return result.stdout;
}

function recoveryIdentity(journal, record, worktree, evidenceRoot) {
  if (!/^validation-[0-9a-f-]{36}$/.test(journal.session || '') || !/^emulator-\d+$/.test(journal.serial || '') ||
      record.session !== journal.session || record.device?.serial !== journal.serial || record.worktree !== worktree ||
      typeof record.stateDir !== 'string' || ![path.join(evidenceRoot, journal.session), path.join(privateStateRoot(worktree), journal.session)].includes(record.stateDir) ||
      !Number.isInteger(record.supervisorPid) || !/^\d+$/.test(record.supervisorStart || '')) {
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

function assertNoSessionReferences(output, session, stateDir, description) {
  if (output.includes(session) || output.includes(stateDir)) throw new Error(`${description} still names the recorded session or state directory.`);
}

async function recoverJournal({ journalPath, recordPath, evidenceRoot, worktree, requireFreePort }) {
  const runDir = fs.realpathSync(path.dirname(recordPath));
  const root = fs.realpathSync(evidenceRoot);
  if (!runDir.startsWith(root + path.sep) || path.basename(recordPath) !== 'run.json' || !fs.lstatSync(recordPath).isFile()) throw new Error('Run evidence is not inside this task evidence root.');
  if (!fs.lstatSync(journalPath).isFile()) throw new Error('Cleanup journal must be a regular file.');
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8'));
  const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
  recoveryIdentity(journal, record, worktree, runDir);
  const privateRoot = privateStateRoot(worktree);
  if (record.stateDir === path.join(privateRoot, journal.session)) {
    assertOwnedStateDirectory(record.stateDir, privateRoot);
    const runtime = fs.lstatSync(path.dirname(privateRoot));
    if (!runtime.isDirectory() || runtime.uid !== process.getuid() || (runtime.mode & 0o777) !== 0o700 || fs.realpathSync(path.dirname(privateRoot)) !== path.dirname(privateRoot)) throw new Error('The user runtime directory must be private and owned.');
  } else {
    const state = fs.lstatSync(record.stateDir);
    if (!state.isDirectory() || state.uid !== process.getuid() || (state.mode & 0o777) !== 0o700 || fs.realpathSync(record.stateDir) !== record.stateDir) throw new Error('The legacy driver state directory must be private and owned.');
  }
  try {
    const stat = fs.readFileSync(`/proc/${record.supervisorPid}/stat`, 'utf8');
    if (stat.slice(stat.lastIndexOf(')') + 1).trim().split(/\s+/)[19] === record.supervisorStart) throw new Error('The recorded supervisor is still running.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const uid = String(process.getuid());
  const processes = checked('ps', ['-u', uid, '-o', 'pid=,args=']);
  assertNoSessionReferences(processes, journal.session, record.stateDir, 'A process');
  const openFiles = checked('lsof', ['-nP', '-u', uid]);
  const unreadable = [...new Set(openFiles.split('\n').filter((line) => /\bunknown\b|permission denied/i.test(line)).map((line) => line.trim().split(/\s+/)[1]))];
  for (const pid of unreadable) {
    if (!/^\d+$/.test(pid)) throw new Error('Could not identify an inaccessible same-user process.');
    let identity;
    try { identity = fs.readFileSync(`/proc/${pid}/comm`, 'utf8') + ' ' + fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') continue; throw new Error('Could not identify an inaccessible same-user process.'); }
    if (/node|agent.device/i.test(identity)) throw new Error('A possible same-user driver process has inaccessible open files.');
  }
  assertNoSessionReferences(openFiles, journal.session, record.stateDir, 'An open file');
  const run = (command, args) => { const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30000 }); return { ok: result.status === 0, stdout: result.stdout }; };
  requireUnclaimedEmulator(run, journal.serial);
  const devices = checked('adb', ['devices']);
  if (devices.split('\n').some((line) => line.trim().startsWith(journal.serial + '\t'))) throw new Error('The recorded emulator is still listed.');
  const port = Number(journal.serial.slice('emulator-'.length));
  const ports = [port, port + 1, 8081, 8089, 4179];
  const listeners = checked('ss', ['-H', '-ltn']);
  if (listeners.split('\n').some((line) => ports.some((p) => new RegExp(`(?:^|\\s)\\S+:${p}\\s`).test(line)))) throw new Error('An emulator or paired runtime port is still listening.');
  for (const p of ports) await requireFreePort(p);
  const archive = path.join(runDir, `cleanup-archive-${journal.session}`);
  fs.mkdirSync(archive, { mode: 0o700 });
  const proof = path.join(archive, 'proof.json');
  fs.writeFileSync(proof, JSON.stringify({ session: journal.session, serial: journal.serial, processScope: `uid ${uid}`, unreadableSameUserPids: unreadable, checks: ['matching worktree and run record', 'owned private driver state directory without symlinks', 'recorded supervisor absent', 'no same-user process command line or open file names the session or state directory', 'no active or stale claims', 'emulator absent', 'emulator and paired ports free'] }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  checked('mv', ['--', record.stateDir, path.join(archive, 'driver-state')]);
  fs.renameSync(journalPath, path.join(archive, 'journal.json'));
  return { archive, proof };
}

module.exports = { assertNoSessionReferences, assertOwnedStateDirectory, recoverJournal, recoveryIdentity };
