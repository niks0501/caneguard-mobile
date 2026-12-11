const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { publishCachedApk } = require('./validation-apk-cache');

const RELEASE_ROOT = 'https://github.com/niks0501/caneguard-mobile/releases/download/';
const HOSTS = new Set(['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com']);

async function assetResponse(url, signal) {
  for (let redirects = 0; redirects <= 4; redirects++) {
    const target = new URL(url);
    if (target.protocol !== 'https:' || !HOSTS.has(target.hostname) || target.username || target.password || target.port) {
      throw new Error('Validation APK download redirected outside the trusted release hosts.');
    }
    const response = await fetch(target, { redirect: 'manual', signal });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      if (!location) throw new Error('Validation APK download returned an incomplete redirect.');
      await response.body?.cancel();
      url = new URL(location, target).toString();
      continue;
    }
    if (!response.ok || !response.body) throw new Error('The matching validation APK release asset is unavailable (HTTP ' + response.status + ').');
    return response;
  }
  throw new Error('Validation APK download exceeded the redirect limit.');
}

function validateMetadata(metadata, expected) {
  if (metadata?.variant !== 'android-validation' || metadata.packageName !== expected.packageName || metadata.abi !== expected.abi ||
      metadata.fingerprint !== expected.fingerprint || metadata.certSha256 !== expected.certSha256 ||
      !/^[0-9a-f]{64}$/.test(metadata.sha256 || '') || !/^[0-9a-f]{40}$/.test(metadata.revision || '') ||
      !/^[0-9a-f]{40}$/.test(metadata.sourceTree || '')) throw new Error('Validation APK release metadata does not match the requested identity.');
}

async function downloadValidationApk({ cacheRoot, expected, signal = AbortSignal.timeout(180000) }) {
  if (!/^[0-9a-f]{32,128}$/.test(expected.fingerprint || '') || expected.abi !== 'x86_64') throw new Error('Invalid validation release identity.');
  const release = RELEASE_ROOT + 'validation-apk-' + expected.fingerprint + '/';
  const metaResponse = await assetResponse(release + 'metadata.json', signal);
  const chunks = [];
  let metaBytes = 0;
  for await (const chunk of metaResponse.body) {
    metaBytes += chunk.length;
    if (metaBytes > 16384) throw new Error('Validation APK metadata is too large.');
    chunks.push(chunk);
  }
  const metadata = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  validateMetadata(metadata, expected);
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'caneguard-validation-download-'));
  try {
    const file = path.join(scratch, 'validation.apk');
    const fd = fs.openSync(file, 'wx', 0o600);
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    try {
      const response = await assetResponse(release + 'validation.apk', signal);
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 512 * 1024 * 1024) throw new Error('Validation APK exceeds the download size limit.');
        hash.update(chunk);
        fs.writeFileSync(fd, chunk);
      }
    } finally { fs.closeSync(fd); }
    if (!bytes || hash.digest('hex') !== metadata.sha256) throw new Error('Validation APK download does not match its SHA-256 metadata.');
    return publishCachedApk(file, cacheRoot, expected, { revision: metadata.revision, sourceTree: metadata.sourceTree });
  } finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}

module.exports = { assetResponse, downloadValidationApk, validateMetadata };
