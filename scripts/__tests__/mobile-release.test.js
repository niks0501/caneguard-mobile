/* global afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { awaitMerge, prepareRelease, verifyRevision } = require('../mobile-release');

const REPO = 'example/repo';
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const file = process.env.GH_STATE;
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
const args = process.argv.slice(2);
const save = () => fs.writeFileSync(file, JSON.stringify(state));
state.calls.push(args.slice(0, 2).join(' '));
const value = (flag) => args[args.indexOf(flag) + 1];
if (args[0] === 'pr' && args[1] === 'list') {
  console.log(JSON.stringify(state.prs.filter((pr) => pr.head === value('--head'))));
} else if (args[0] === 'pr' && args[1] === 'create') {
  if (state.createFails) { save(); console.error('GraphQL: simulated failure'); process.exit(1); }
  const number = 100 + state.prs.length;
  state.prs.push({ number, head: value('--head'), state: 'OPEN', url: 'https://github.com/example/repo/pull/' + number });
  save();
  console.log('https://github.com/example/repo/pull/' + number);
  process.exit(0);
} else if (args[0] === 'pr' && args[1] === 'view') {
  const status = state.views.length > 1 ? state.views.shift() : state.views[0];
  console.log(JSON.stringify(status));
} else if (args[0] === 'api' && args[1].includes('/compare/')) {
  console.log(state.compare);
} else if (args[0] === 'api') {
  if (state.runsError) { console.error('request failed'); save(); process.exit(1); }
  const runs = state.runSeq.length > 1 ? state.runSeq.shift() : state.runSeq[0];
  console.log(JSON.stringify({ workflow_runs: runs }));
} else { console.error('unexpected gh call ' + args.join(' ')); process.exit(2); }
save();
`;

function sh(cwd, command, ...args) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

describe('mobile-release', () => {
  let dir;
  let clone;
  let origin;
  let statePath;
  let baseSha;
  const originalEnv = { ...process.env };

  const git = (...args) => sh(clone, 'git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args);
  const setState = (patch) => {
    fs.writeFileSync(statePath, JSON.stringify({ ...JSON.parse(fs.readFileSync(statePath, 'utf8')), ...patch }));
  };
  const state = () => JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const prepare = (overrides = {}) =>
    prepareRelease({
      bump: 'minor', baseSha, repository: REPO, token: 'fake-token', dispatchRef: 'refs/heads/main', cwd: clone,
      ...overrides,
    });

  // Building the bare origin and the clone costs a handful of git processes, so it
  // happens once. Every test gets its own mutable copy of both repositories.
  let template;
  let templateBaseSha;

  beforeAll(() => {
    template = fs.mkdtempSync(path.join(os.tmpdir(), 'mobile-release-template-'));
    const templateOrigin = path.join(template, 'origin.git');
    const templateClone = path.join(template, 'clone');
    const templateGit = (...args) =>
      sh(templateClone, 'git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args);
    sh(template, 'git', 'init', '-q', '--bare', '-b', 'main', templateOrigin);
    sh(template, 'git', 'clone', '-q', templateOrigin, templateClone);
    fs.mkdirSync(path.join(templateClone, 'scripts'));
    for (const name of ['bump-version.js', 'version-guard.js']) {
      fs.copyFileSync(path.join(__dirname, '..', name), path.join(templateClone, 'scripts', name));
    }
    fs.writeFileSync(path.join(templateClone, 'app.json'), `${JSON.stringify({ expo: { name: 'CaneGuard', version: '2.6.0' } }, null, 2)}\n`);
    fs.writeFileSync(path.join(templateClone, 'package.json'), `${JSON.stringify({ name: 'caneguard-mobile', version: '2.6.0' }, null, 2)}\n`);
    templateGit('checkout', '-q', '-b', 'main');
    templateGit('add', '.');
    templateGit('commit', '-q', '-m', 'base');
    templateGit('push', '-q', 'origin', 'main');
    templateBaseSha = templateGit('rev-parse', 'HEAD');
  });

  afterAll(() => {
    fs.rmSync(template, { recursive: true, force: true });
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mobile-release-'));
    origin = path.join(dir, 'origin.git');
    clone = path.join(dir, 'clone');
    fs.cpSync(path.join(template, 'origin.git'), origin, { recursive: true });
    fs.cpSync(path.join(template, 'clone'), clone, { recursive: true });
    // The copied clone still points at the template's origin; repoint it at this test's own.
    sh(clone, 'git', 'remote', 'set-url', 'origin', origin);
    baseSha = templateBaseSha;

    const bin = path.join(dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'gh'), FAKE_GH, { mode: 0o755 });
    statePath = path.join(dir, 'state.json');
    fs.writeFileSync(statePath, JSON.stringify({ calls: [], prs: [], views: [], runSeq: [[]], compare: 'ahead', createFails: false }));
    process.env.PATH = `${bin}:${originalEnv.PATH}`;
    process.env.GH_STATE = statePath;
  });

  afterEach(() => {
    process.env.PATH = originalEnv.PATH;
    delete process.env.GH_STATE;
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe('prepare', () => {
    it('pushes a version-only release branch and opens the PR', () => {
      const result = prepare();
      expect(result).toMatchObject({ version: '2.7.0', branch: 'release/mobile-v2.7.0', number: 100 });
      expect(sh(dir, 'git', '--git-dir', origin, 'diff', '--name-only', 'main', 'release/mobile-v2.7.0').split('\n').sort())
        .toEqual(['app.json', 'package.json']);
      expect(state().prs).toHaveLength(1);
    });

    it('refuses a missing token before pushing anything', () => {
      expect(() => prepare({ token: '' })).toThrow(/RELEASE_PR_TOKEN is not configured/);
      expect(sh(dir, 'git', '--git-dir', origin, 'branch', '--list', 'release/*')).toBe('');
    });

    it('refuses to run outside main', () => {
      expect(() => prepare({ dispatchRef: 'refs/heads/feature' })).toThrow(/dispatched from main/);
    });

    it('keeps the pushed branch when PR creation fails and a retry resumes from it', () => {
      setState({ createFails: true });
      expect(() => prepare()).toThrow(/Could not open the release PR.*run the workflow again/s);
      expect(sh(dir, 'git', '--git-dir', origin, 'branch', '--list', 'release/*')).toContain('release/mobile-v2.7.0');
      expect(state().prs).toHaveLength(0);

      setState({ createFails: false });
      git('checkout', '-q', '--force', baseSha);
      const retry = prepare();
      expect(retry).toMatchObject({ number: 100, version: '2.7.0' });
      expect(state().prs).toHaveLength(1);
    });

    it('leaves the tree on the dispatch commit, even when resuming a branch that predates later scripts', () => {
      // A release branch pushed by an older run, before main gained a script.
      git('checkout', '-q', '-b', 'release/mobile-v2.7.0');
      sh(clone, 'node', 'scripts/bump-version.js', 'minor');
      git('add', 'app.json', 'package.json');
      git('commit', '-q', '-m', 'chore(release): 2.7.0');
      git('push', '-q', 'origin', 'release/mobile-v2.7.0');
      git('checkout', '-q', 'main');
      fs.writeFileSync(path.join(clone, 'scripts', 'mobile-release.js'), '// later script\n');
      git('add', '.');
      git('commit', '-q', '-m', 'main gains a script');
      git('push', '-q', 'origin', 'main');
      const dispatchSha = git('rev-parse', 'HEAD');

      prepare({ baseSha: dispatchSha });
      expect(git('rev-parse', 'HEAD')).toBe(dispatchSha);
      expect(fs.existsSync(path.join(clone, 'scripts', 'mobile-release.js'))).toBe(true);
      expect(git('status', '--porcelain')).toBe('');
    });

    it('restores the dispatch commit when prepare fails', () => {
      setState({ createFails: true });
      expect(() => prepare()).toThrow(/Could not open the release PR/);
      expect(git('rev-parse', 'HEAD')).toBe(baseSha);
    });

    it('reuses an open PR instead of creating another', () => {
      prepare();
      git('checkout', '-q', '--force', baseSha);
      const again = prepare();
      expect(again.number).toBe(100);
      expect(state().prs).toHaveLength(1);
    });

    it('fails on a release PR that was closed without merging', () => {
      prepare();
      setState({ prs: state().prs.map((pr) => ({ ...pr, state: 'CLOSED' })) });
      git('checkout', '-q', '--force', baseSha);
      expect(() => prepare()).toThrow(/closed without merging/);
    });

    it('rejects an existing release branch that is not a clean version bump', () => {
      git('checkout', '-q', '-b', 'release/mobile-v2.7.0');
      fs.writeFileSync(path.join(clone, 'extra.txt'), 'x');
      git('add', 'extra.txt');
      git('commit', '-q', '-m', 'dirty');
      git('push', '-q', 'origin', 'release/mobile-v2.7.0');
      git('checkout', '-q', '--force', baseSha);
      expect(() => prepare()).toThrow(/not a clean 2\.7\.0 release bump|only change app\.json/);
    });

    it('never prints the token', () => {
      const log = [];
      const spy = jest.spyOn(console, 'log').mockImplementation((m) => log.push(String(m)));
      try { prepare({ token: 'super-secret-token' }); } finally { spy.mockRestore(); }
      expect(log.join('\n')).not.toContain('super-secret-token');
    });
  });

  describe('await-merge', () => {
    function mergeRelease() {
      prepare();
      git('checkout', '-q', '--force', 'main');
      git('merge', '-q', '--ff-only', 'origin/release/mobile-v2.7.0');
      git('push', '-q', 'origin', 'main');
      const sha = git('rev-parse', 'HEAD');
      git('checkout', '-q', '--force', baseSha);
      return sha;
    }
    const merged = (sha, extra = {}) => ({ state: 'MERGED', baseRefName: 'main', mergeCommit: { oid: sha }, ...extra });
    const wait = (options = {}) =>
      awaitMerge({ pr: 100, version: '2.7.0', repository: REPO, cwd: clone, sleep: () => {}, ...options });

    it('waits through OPEN polls, then returns the verified merge commit', () => {
      const sha = mergeRelease();
      setState({ views: [{ state: 'OPEN' }, { state: 'OPEN' }, merged(sha)] });
      let sleeps = 0;
      expect(wait({ sleep: () => { sleeps += 1; } })).toBe(sha);
      expect(sleeps).toBe(2);
    });

    it('restores the checkout after verifying the merge commit', () => {
      const sha = mergeRelease();
      setState({ views: [merged(sha)] });
      git('checkout', '-q', '--force', baseSha);
      wait();
      expect(git('rev-parse', 'HEAD')).toBe(baseSha);
    });

    it('fails when the PR is closed without merging', () => {
      mergeRelease();
      setState({ views: [{ state: 'CLOSED' }] });
      expect(() => wait()).toThrow(/closed without merging/);
    });

    it('times out without building when nobody merges', () => {
      mergeRelease();
      setState({ views: [{ state: 'OPEN' }] });
      let clock = 0;
      expect(() => wait({ timeoutSeconds: 120, intervalSeconds: 60, now: () => clock, sleep: (ms) => { clock += ms; } }))
        .toThrow(/not merged within 2 minutes.*bump "none"/);
    });

    it('refuses a merge commit that is not on main', () => {
      const sha = mergeRelease();
      setState({ views: [merged(sha)], compare: 'diverged' });
      expect(() => wait()).toThrow(/is not on main/);
    });

    it('refuses a merge into another base branch', () => {
      const sha = mergeRelease();
      setState({ views: [merged(sha, { baseRefName: 'staging' })] });
      expect(() => wait()).toThrow(/not main/);
    });

    it('refuses a merge commit that changes more than the version', () => {
      mergeRelease();
      git('checkout', '-q', '--force', 'main');
      fs.writeFileSync(path.join(clone, 'extra.txt'), 'x');
      git('add', 'extra.txt');
      git('commit', '-q', '-m', 'squashed extras');
      fs.writeFileSync(path.join(clone, 'app.json'), `${JSON.stringify({ expo: { name: 'CaneGuard', version: '2.8.0' } }, null, 2)}\n`);
      git('commit', '-q', '-am', 'second bump');
      git('push', '-q', 'origin', 'main');
      const sha = git('rev-parse', 'HEAD');
      setState({ views: [merged(sha)] });
      expect(() => wait()).toThrow(/not a clean 2\.7\.0 release bump|do not match|only change|Version mismatch/);
    });
  });

  describe('verify-revision', () => {
    const sha = 'a'.repeat(40);
    const success = { head_sha: sha, head_branch: 'main', event: 'push', status: 'completed', conclusion: 'success', html_url: 'https://github.com/example/repo/actions/runs/1' };
    const verify = (options = {}) =>
      verifyRevision({ sha, dispatchRef: 'refs/heads/main', repository: REPO, sleep: () => {}, waitSeconds: 0, ...options });

    it('admits a main commit with a green push Verify run', () => {
      setState({ runSeq: [[success]] });
      expect(verify({ sha: ` ${sha.toUpperCase()} ` })).toBe(sha);
    });

    it.each([
      ['non-main dispatch', { dispatchRef: 'refs/heads/feature' }, {}, /dispatched from main/],
      ['short SHA', { sha: 'abc123' }, {}, /40-character hexadecimal/],
      ['SHA not on main', {}, { compare: 'diverged' }, /is not on main/],
      ['missing run', {}, { runSeq: [[]] }, /No main Verify run/],
      ['in-progress run', {}, { runSeq: [[{ ...success, status: 'in_progress', conclusion: null }]] }, /Verify must succeed/],
      ['failed run', {}, { runSeq: [[{ ...success, conclusion: 'failure' }]] }, /Verify must succeed/],
      ['cancelled run', {}, { runSeq: [[{ ...success, conclusion: 'cancelled' }]] }, /Verify must succeed/],
      ['wrong run SHA', {}, { runSeq: [[{ ...success, head_sha: 'b'.repeat(40) }]] }, /does not match/],
      ['wrong run branch', {}, { runSeq: [[{ ...success, head_branch: 'staging' }]] }, /does not match/],
      ['wrong run event', {}, { runSeq: [[{ ...success, event: 'pull_request' }]] }, /does not match/],
      ['unavailable API', {}, { runsError: true }, /request failed/],
    ])('rejects %s', (_label, options, patch, pattern) => {
      setState(patch);
      expect(() => verify(options)).toThrow(pattern);
    });

    it('waits for a run that has not started or is still going, then admits it', () => {
      setState({ runSeq: [[], [{ ...success, status: 'in_progress', conclusion: null }], [success]] });
      let sleeps = 0;
      let clock = 0;
      expect(verify({ waitSeconds: 600, intervalSeconds: 30, now: () => clock, sleep: (ms) => { sleeps += 1; clock += ms; } })).toBe(sha);
      expect(sleeps).toBe(2);
    });

    it('does not wait on a run that already failed', () => {
      setState({ runSeq: [[{ ...success, conclusion: 'failure' }]] });
      let sleeps = 0;
      expect(() => verify({ waitSeconds: 600, sleep: () => { sleeps += 1; } })).toThrow(/Verify must succeed/);
      expect(sleeps).toBe(0);
    });
  });
});
