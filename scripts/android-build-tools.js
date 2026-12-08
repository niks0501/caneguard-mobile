const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function findAndroidBuildTools({ androidHome = process.env.ANDROID_HOME, home = os.homedir() } = {}) {
  const roots = [...new Set([androidHome, path.join(home, 'Android', 'Sdk')].filter(Boolean))];
  for (const root of roots) {
    const directory = path.join(root, 'build-tools');
    let versions;
    try {
      versions = fs.readdirSync(directory, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^\d+(?:\.\d+)*$/.test(entry.name))
        .map((entry) => entry.name)
        .sort((a, b) => b.localeCompare(a, 'en', { numeric: true }));
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw error;
    }
    for (const version of versions) {
      const aapt = path.join(directory, version, 'aapt');
      const apksigner = path.join(directory, version, 'apksigner');
      try {
        fs.accessSync(aapt, fs.constants.X_OK);
        fs.accessSync(apksigner, fs.constants.X_OK);
        return { aapt, apksigner, version };
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'EACCES') throw error;
      }
    }
  }
  throw new Error('Android build-tools with executable aapt and apksigner were not found.');
}

module.exports = { findAndroidBuildTools };
