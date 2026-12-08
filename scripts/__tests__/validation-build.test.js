/* global describe, expect, it */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { projectCacheRoot } = require('../validation-apk-cache');
const { stageBuildSource } = require('../validation-build');

const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function withProject(check) {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'validation-git-'));
  try {
    const root = fs.mkdirSync(path.join(scratch, 'main'), { recursive: true });
    git(root, 'init', '--quiet');
    fs.writeFileSync(path.join(root, 'app.json'), '{"expo":{"name":"CaneGuard"}}\n');
    git(root, 'add', 'app.json');
    git(root, '-c', 'user.name=Validation Test', '-c', 'user.email=validation@example.invalid', 'commit', '-qm', 'Track app config');
    check(root, scratch);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

describe('approved validation APK cache and source provenance', () => {
  it('resolves the same private cache and signer home from two linked worktrees', () => {
    withProject((root, scratch) => {
      const linked = path.join(scratch, 'linked');
      git(root, 'worktree', 'add', '--detach', '--quiet', linked, 'HEAD');
      expect(projectCacheRoot(linked)).toBe(projectCacheRoot(root));
      expect(path.dirname(projectCacheRoot(linked))).toBe(path.join(root, '.git'));
    });
  });

  it('archives the committed tree and refuses tracked or untracked changes at that revision', () => {
    withProject((root, scratch) => {
      const staged = fs.mkdirSync(path.join(scratch, 'staged'), { recursive: true });
      const revision = git(root, 'rev-parse', 'HEAD');
      const source = path.join(root, 'app.json');
      const bytes = fs.readFileSync(source, 'utf8');
      expect(stageBuildSource(root, staged, revision)).toBe(git(root, 'rev-parse', 'HEAD^{tree}'));
      expect(fs.readFileSync(path.join(staged, 'app.json'), 'utf8')).toBe(bytes);
      fs.writeFileSync(source, '{}');
      expect(() => stageBuildSource(root, staged, revision)).toThrow('Commit tracked changes');
      fs.writeFileSync(source, bytes);
      fs.writeFileSync(path.join(root, 'untracked.js'), 'throw new Error();\n');
      expect(() => stageBuildSource(root, staged, revision)).toThrow('Commit tracked changes');
    });
  });
});
