const fs = require('node:fs');
const path = require('node:path');

// Check the installed identities, not npm's platform-specific optional inventory.
function requireLockedDependencies(root) {
  const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
  for (const [location, entry] of Object.entries(lock.packages)) {
    if (!location.includes('node_modules/') || entry.link || !entry.version) continue;
    const name = entry.name || location.split('node_modules/').pop();
    let installed;
    try {
      installed = JSON.parse(fs.readFileSync(path.join(root, location, 'package.json'), 'utf8')).version;
    } catch (error) {
      if (error.code === 'ENOENT' && entry.optional) continue;
      installed = 'missing or unreadable';
    }
    if (installed !== entry.version) {
      throw new Error(`Installed ${name} is ${installed}; package-lock.json requires ${entry.version}. Run npm ci.`);
    }
  }
}

module.exports = { requireLockedDependencies };
