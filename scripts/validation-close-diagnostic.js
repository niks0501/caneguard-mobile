const fs = require('node:fs');
const path = require('node:path');

const LIMIT = 256 * 1024;

function saveCloseDiagnostic({ result, stateDir, session, evidenceDir, serial, laneHeld, run, adb, packageName }) {
  const logs = [...String(result.stderr || '').matchAll(/^Log: (.+)$/gm)].map((match) => match[1].trim());
  if (logs.length !== 1) throw new Error('Close diagnostic path is missing or ambiguous.');
  const requests = path.join(stateDir, 'sessions', session, 'requests');
  const file = logs[0];
  if (path.dirname(file) !== requests || !/^[a-f0-9]+\.ndjson$/.test(path.basename(file))) throw new Error('Close diagnostic is outside the owned session.');
  for (const dir of [stateDir, path.join(stateDir, 'sessions'), path.join(stateDir, 'sessions', session), requests]) {
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.uid !== process.getuid() || fs.realpathSync(dir) !== dir) throw new Error('Close diagnostic directory is not owned.');
  }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  let bytes;
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.uid !== process.getuid() || stat.size > LIMIT) throw new Error('Close diagnostic is not a bounded owned regular file.');
    bytes = Buffer.alloc(stat.size);
    if (fs.readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) throw new Error('Close diagnostic changed while reading.');
    const first = JSON.parse(bytes.toString('utf8').split('\n')[0]);
    if (first.command !== 'close' || first.session !== session || first.requestId !== path.basename(file, '.ndjson')) throw new Error('Close diagnostic identity does not match.');
  } finally { fs.closeSync(fd); }
  const dir = path.join(evidenceDir, session);
  try { fs.mkdirSync(dir, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077)) throw new Error('Close evidence directory is not private.');
  fs.writeFileSync(path.join(dir, 'close.ndjson'), bytes, { mode: 0o600, flag: 'wx' });
  if (String(result.stderr).includes(`Android app ${packageName} remained foreground after close`)) {
    if (!laneHeld() || !/^emulator-\d+$/.test(serial)) throw new Error('Cannot safely snapshot the owned device.');
    const probes = {};
    for (const [name, args] of Object.entries({ focus: ['shell', 'dumpsys', 'window'], resumed: ['shell', 'dumpsys', 'activity', 'activities'], pid: ['shell', 'pidof', packageName] })) {
      if (!laneHeld()) throw new Error('The validation lane was lost.');
      const started = process.hrtime.bigint();
      const probe = run(adb, ['-s', serial, ...args], { timeoutMs: 5000 });
      const output = name === 'focus' ? probe.stdout.split('\n').filter((line) => /mCurrentFocus|mFocusedApp/.test(line)).join('\n') : name === 'resumed' ? probe.stdout.split('\n').filter((line) => /mResumedActivity|topResumedActivity/.test(line)).join('\n') : probe.stdout;
      probes[name] = { ok: probe.ok, status: probe.status, timedOut: probe.timedOut, durationMs: Number(process.hrtime.bigint() - started) / 1e6, stdout: output.slice(0, 16384), stderr: (probe.stderr || '').slice(0, 4096) };
    }
    fs.writeFileSync(path.join(dir, 'close-snapshot.json'), JSON.stringify(probes, null, 2), { mode: 0o600, flag: 'wx' });
  }
}

module.exports = { saveCloseDiagnostic };
