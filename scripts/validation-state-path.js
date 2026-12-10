const crypto = require('node:crypto');
const path = require('node:path');

function privateStateRoot(worktree, uid = process.getuid()) {
  return path.join(`/run/user/${uid}`, 'caneguard-validation-' + crypto.createHash('sha256').update(worktree).digest('hex').slice(0, 16));
}

module.exports = { privateStateRoot };
