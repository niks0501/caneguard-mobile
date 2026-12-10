const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { findAndroidBuildTools } = require('./android-build-tools');

const { VALIDATION_PACKAGE } = require('./android-validation-identity');

function projectCacheRoot(root) {
  const git = spawnSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  const common = git.stdout?.trim();
  if (git.status !== 0 || !common || !path.isAbsolute(common)) throw new Error('Could not locate the shared Git directory for the validation cache.');
  return path.join(fs.realpathSync(common), 'caneguard-validation-apk-cache');
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function verifiedSigner(signature) {
  const counts = [...signature.matchAll(/^Number of signers: (\d+)\r?$/gm)];
  const certificates = [...signature.matchAll(/^([^\r\n]*certificate SHA-256 digest): ([0-9a-f]{64})\r?$/gmi)];
  const supported = /^(?:Signer #1|V2 Signer:) certificate SHA-256 digest$/i;
  return counts.length === 1 && counts[0][1] === '1' && certificates.length === 1 && supported.test(certificates[0][1])
    ? certificates[0][2].toLowerCase() : null;
}

function inspectApk(file, tools = findAndroidBuildTools()) {
  const run = (command, args) => {
    const result = spawnSync(command, args, { encoding: 'utf8', timeout: 30000 });
    if (result.status !== 0) throw new Error('APK inspection failed: ' + (result.stderr || result.error?.message || command));
    return result.stdout;
  };
  const badging = run(tools.aapt, ['dump', 'badging', file]);
  const signature = run(tools.apksigner, ['verify', '--verbose', '--print-certs', file]);
  const manifest = run(tools.aapt, ['dump', 'xmltree', file, 'AndroidManifest.xml']);
  const packageName = /^package: name='([^']+)'/m.exec(badging)?.[1];
  const abiLine = /^native-code: (.+)$/m.exec(badging)?.[1] || '';
  const abis = [...abiLine.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  const certSha256 = verifiedSigner(signature);
  if (!packageName || !certSha256 || !abis.length) throw new Error('APK identity is incomplete or has multiple signers.');
  const updatesDisabled = /E: meta-data[^\n]*\n\s+A: android:name[^\n]*="expo\.modules\.updates\.ENABLED"[^\n]*\n\s+A: android:value[^\n]*=\(type 0x12\)0x0(?:\s|$)/.test(manifest);
  const hasUpdatesCredentials = /expo\.modules\.updates\.EXPO_UPDATE_URL|expo\.modules\.updates\.CODE_SIGNING_/.test(manifest);
  const debuggable = /A: android:debuggable[^\n]*=\(type 0x12\)0xffffffff(?:\s|$)/.test(manifest);
  return { packageName, certSha256, abis, sha256: sha256(file), updatesDisabled: updatesDisabled && !hasUpdatesCredentials, debuggable };
}

function verifyCachedApk(file, metadata, expected, tools) {
  if (!metadata || !expected || !expected.abi || !expected.fingerprint || !expected.buildInputs ||
      !/^[0-9a-f]{64}$/.test(expected.certSha256 || '') || metadata.variant !== 'android-validation' ||
      metadata.packageName !== VALIDATION_PACKAGE || expected.packageName !== VALIDATION_PACKAGE ||
      metadata.abi !== expected.abi || metadata.fingerprint !== expected.fingerprint ||
      metadata.buildInputs !== expected.buildInputs || metadata.certSha256 !== expected.certSha256 ||
      !/^[0-9a-f]{40}$/.test(metadata.revision || '') || !/^[0-9a-f]{64}$/.test(metadata.sha256 || '') ||
      !/^[0-9a-f]{40}$/.test(metadata.sourceTree || '')) {
    throw new Error('Cached APK metadata does not match the requested validation build.');
  }
  const actual = inspectApk(file, tools);
  if (actual.packageName !== VALIDATION_PACKAGE || actual.sha256 !== metadata.sha256 ||
      actual.certSha256 !== expected.certSha256 || actual.abis.length !== 1 || actual.abis[0] !== expected.abi ||
      !actual.updatesDisabled || !actual.debuggable) {
    throw new Error('Cached APK bytes or identity do not match their metadata.');
  }
  return actual;
}

function cacheDirectory(root, expected) {
  if (!['x86_64', 'arm64-v8a'].includes(expected.abi) ||
      !/^[0-9a-f]{32,128}$/.test(expected.fingerprint || '') ||
      !/^[0-9a-f]{64}$/.test(expected.buildInputs || '')) {
    throw new Error('Invalid validation cache identity.');
  }
  return path.join(root, 'android-validation', expected.abi, expected.fingerprint, expected.buildInputs);
}

function ensureCacheDirectory(root, expected) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(root).isDirectory()) throw new Error('The validation cache root must be a directory, not a link.');
  let directory = root;
  for (const part of path.relative(root, cacheDirectory(root, expected)).split(path.sep)) {
    directory = path.join(directory, part);
    try {
      fs.mkdirSync(directory, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (!fs.lstatSync(directory).isDirectory()) throw new Error('A validation cache component is not a directory.');
  }
  return directory;
}

function readEntry(directory, expected, tools) {
  const metadataFile = path.join(directory, 'metadata.json');
  const file = path.join(directory, 'app.apk');
  if (!fs.lstatSync(metadataFile).isFile() || !fs.lstatSync(file).isFile()) {
    throw new Error('Validation cache entries must be regular files.');
  }
  const metadata = JSON.parse(fs.readFileSync(metadataFile, 'utf8'));
  const identity = verifyCachedApk(file, metadata, expected, tools);
  if (path.basename(directory) !== identity.sha256) throw new Error('Validation cache directory does not match its APK hash.');
  return { file, sha: identity.sha256, metadata, mtimeMs: fs.statSync(file).mtimeMs };
}

function publishCachedApk(file, root, expected, { revision, sourceTree, tools } = {}) {
  if (!/^[0-9a-f]{40}$/.test(revision || '')) throw new Error('A full source revision is required for APK provenance.');
  const identity = inspectApk(file, tools);
  const metadata = {
    variant: 'android-validation',
    packageName: VALIDATION_PACKAGE,
    abi: expected.abi,
    fingerprint: expected.fingerprint,
    buildInputs: expected.buildInputs,
    certSha256: expected.certSha256,
    sha256: identity.sha256,
    revision,
    sourceTree,
  };
  verifyCachedApk(file, metadata, expected, tools);
  const directory = ensureCacheDirectory(root, expected);
  const staging = fs.mkdtempSync(path.join(directory, '.stage-'));
  const destination = path.join(directory, identity.sha256);
  try {
    const copy = path.join(staging, 'app.apk');
    fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
    if (sha256(copy) !== identity.sha256) throw new Error('The staged APK hash changed during caching.');
    fs.writeFileSync(path.join(staging, 'metadata.json'), JSON.stringify(metadata, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    try {
      fs.renameSync(staging, destination);
    } catch (error) {
      if (error.code !== 'EEXIST' && error.code !== 'ENOTEMPTY') throw error;
      readEntry(destination, expected, tools);
    }
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return readEntry(destination, expected, tools);
}

function listVerifiedApks(root, expected, tools) {
  const directory = cacheDirectory(root, expected);
  let entries;
  try {
    let current = root;
    if (!fs.lstatSync(current).isDirectory()) throw new Error('The validation cache root is not a directory.');
    for (const part of path.relative(root, directory).split(path.sep)) {
      current = path.join(current, part);
      if (!fs.lstatSync(current).isDirectory()) throw new Error('A validation cache component is not a directory.');
    }
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries.filter((entry) => /^[0-9a-f]{64}$/.test(entry.name)).map((entry) => {
    if (!entry.isDirectory()) throw new Error('A validation cache entry is not a directory.');
    return readEntry(path.join(directory, entry.name), expected, tools);
  });
}

module.exports = { inspectApk, listVerifiedApks, projectCacheRoot, publishCachedApk, verifiedSigner, verifyCachedApk };
