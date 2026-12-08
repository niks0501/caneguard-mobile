const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { VALIDATION_PACKAGE } = require('./android-validation-identity');
const { publishCachedApk } = require('./validation-apk-cache');
const { findAndroidBuildTools } = require('./android-build-tools');

function nativeBuildInputs(root, abi) {
  const hash = crypto.createHash('sha256').update('android-validation-v2\0' + abi);
  for (const name of ['package-lock.json', '.npmrc', 'app.json', 'app.config.js', 'scripts/android-validation-identity.js',
    'scripts/qa-env.js', 'scripts/validation-build.js', 'plugins/withSecurityAndroid.js']) {
    hash.update(name + '\0').update(fs.readFileSync(path.join(root, name)));
  }
  return hash.digest('hex');
}

function stageBuildSource(root, project, revision) {
  if (!/^[0-9a-f]{40}$/.test(revision ?? '')) throw new Error('A full source revision is required.');
  const git = (args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 60000 });
  const head = git(['rev-parse', 'HEAD']);
  const status = git(['status', '--porcelain', '--untracked-files=normal']);
  if (head.status !== 0 || head.stdout.trim() !== revision || status.status !== 0 || status.stdout) {
    throw new Error('Commit tracked changes and move untracked inputs before building a validation APK.');
  }
  const tree = git(['rev-parse', revision + '^{tree}']);
  if (tree.status !== 0 || !/^[0-9a-f]{40}$/.test(tree.stdout.trim())) throw new Error('Could not resolve the validation source tree.');
  const archive = path.join(path.dirname(project), 'source.tar');
  if (git(['archive', '--format=tar', '--output=' + archive, revision]).status !== 0 ||
      spawnSync('tar', ['-xf', archive, '-C', project], { timeout: 60000 }).status !== 0) {
    throw new Error('Could not stage the committed validation build inputs.');
  }
  fs.unlinkSync(archive);
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(project, 'node_modules'), 'dir');
  return tree.stdout.trim();
}

function signerDigest(run, keystore, env) {
  const result = run('keytool', ['-list', '-v', '-keystore', keystore, '-alias', 'androiddebugkey', '-storepass:env', 'VALIDATION_DEBUG_STOREPASS'], {
    env: { ...env, VALIDATION_DEBUG_STOREPASS: 'android' },
    timeoutMs: 30000,
  });
  const digest = /^\s*SHA256:\s*([0-9A-F:]+)\s*$/mi.exec(result.stdout)?.[1]?.replaceAll(':', '').toLowerCase();
  if (!result.ok || !/^[0-9a-f]{64}$/.test(digest || '')) throw new Error('The disposable debug signer certificate could not be inspected.');
  return digest;
}

function buildValidationApk({ root, cacheRoot, env, run, fingerprintFor, revision, abi = 'x86_64', timeoutMs }) {
  if (abi !== 'x86_64') throw new Error('This validation build currently supports x86_64 only.');
  const signerHome = path.join(cacheRoot, 'validation-debug-home');
  if (/\s/.test(signerHome)) throw new Error('The validation signer home cannot contain whitespace.');
  fs.mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
  if (!fs.lstatSync(cacheRoot).isDirectory()) throw new Error('The validation cache root must not be a link.');
  try {
    fs.mkdirSync(signerHome, { mode: 0o700 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const signerStat = fs.lstatSync(signerHome);
  if (!signerStat.isDirectory() || (signerStat.mode & 0o077)) throw new Error('The validation signer home must be a private directory.');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'caneguard-validation-build-'));
  try {
    const project = path.join(scratch, 'project');
    fs.mkdirSync(project);
    const sourceTree = stageBuildSource(root, project, revision);
    const fingerprint = fingerprintFor(project);
    const buildInputs = nativeBuildInputs(project, abi);
    const sdkRoot = path.dirname(path.dirname(path.dirname(findAndroidBuildTools().aapt)));
    const buildEnv = { ...env, HOME: signerHome, LC_ALL: 'C', ANDROID_HOME: sdkRoot, ANDROID_SDK_ROOT: sdkRoot, JAVA_TOOL_OPTIONS: '-Duser.home=' + signerHome };
    const androidHome = path.join(signerHome, '.android');
    try {
      fs.mkdirSync(androidHome, { mode: 0o700 });
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    if (!fs.lstatSync(androidHome).isDirectory()) throw new Error('The disposable signing directory must not be a link.');
    const keystore = path.join(androidHome, 'debug.keystore');
    let hasKeystore = false;
    try {
      hasKeystore = fs.lstatSync(keystore).isFile();
      if (!hasKeystore) throw new Error('The disposable validation signer must be a regular file.');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (!hasKeystore) {
      const generate = run('keytool', ['-genkeypair', '-keystore', keystore, '-alias', 'androiddebugkey', '-storepass:env', 'VALIDATION_DEBUG_STOREPASS', '-keypass:env', 'VALIDATION_DEBUG_STOREPASS', '-dname', 'CN=Android Debug,O=Android,C=US', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000'], {
        env: { ...buildEnv, VALIDATION_DEBUG_STOREPASS: 'android' }, timeoutMs: 30000,
      });
      if (!generate.ok) throw new Error('Could not generate the disposable validation debug signer.');
    }
    if (!fs.lstatSync(keystore).isFile()) throw new Error('The disposable validation signer must be a regular file.');
    const certSha256 = signerDigest(run, keystore, buildEnv);
    const prebuild = run('npx', ['--no-install', 'expo', 'prebuild', '--platform', 'android', '--no-install'], { cwd: project, env: buildEnv, timeoutMs });
    if (!prebuild.ok) throw new Error('Validation Expo prebuild failed: ' + (prebuild.stderr || prebuild.stdout).slice(-300));
    const android = path.join(project, 'android');
    const templateKeystore = path.join(android, 'app', 'debug.keystore');
    if (!fs.lstatSync(templateKeystore).isFile()) throw new Error('The generated debug signer destination is not a regular file.');
    fs.copyFileSync(keystore, templateKeystore);
    const gradle = run('./gradlew', [':app:assembleDebug', '--no-daemon', '--max-workers=2', '-Dorg.gradle.jvmargs=-Xmx2048m', '-PreactNativeArchitectures=' + abi], { cwd: android, env: buildEnv, timeoutMs });
    if (!gradle.ok) throw new Error('Validation Gradle build failed: ' + (gradle.stderr || gradle.stdout).slice(-300));
    const apk = path.join(android, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
    const expected = {
      packageName: VALIDATION_PACKAGE,
      abi,
      fingerprint,
      buildInputs,
      certSha256,
    };
    return publishCachedApk(apk, cacheRoot, expected, { revision, sourceTree });
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

module.exports = { buildValidationApk, nativeBuildInputs, signerDigest, stageBuildSource };
