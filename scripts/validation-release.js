#!/usr/bin/env node
// CI uses the same fingerprint, signer and verified cache contract as live:up.
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { generateFingerprint, validationEnvForMode } = require('./live-up');
const { templateSignerDigest } = require('./validation-build');
const { listVerifiedApks, projectCacheRoot } = require('./validation-apk-cache');
const { VALIDATION_PACKAGE } = require('./android-validation-identity');

const root = path.resolve(__dirname, '..');
const run = (command, args, options = {}) => {
  const result = spawnSync(command, args, { encoding: 'utf8', cwd: options.cwd, env: options.env, timeout: options.timeoutMs, maxBuffer: 32 * 1024 * 1024 });
  return { ok: result.status === 0, stdout: result.stdout || '', stderr: result.stderr || '' };
};
const env = validationEnvForMode(false);
const fingerprint = generateFingerprint(run, env, root);
if (process.argv[2] === 'fingerprint') {
  console.log(fingerprint);
} else if (process.argv[2] === 'export' && path.isAbsolute(process.argv[3] || '')) {
  const expected = { packageName: VALIDATION_PACKAGE, abi: 'x86_64', fingerprint, certSha256: templateSignerDigest(root, run, env) };
  const entries = listVerifiedApks(projectCacheRoot(root), expected).sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (!entries.length) throw new Error('No verified APK matches the current Android fingerprint.');
  const destination = process.argv[3];
  fs.mkdirSync(destination, { recursive: true, mode: 0o700 });
  fs.copyFileSync(entries[0].file, path.join(destination, 'validation.apk'), fs.constants.COPYFILE_EXCL);
  fs.writeFileSync(path.join(destination, 'metadata.json'), JSON.stringify(entries[0].metadata, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(fingerprint);
} else {
  throw new Error('Use fingerprint or export with an absolute destination.');
}
