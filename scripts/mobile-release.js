#!/usr/bin/env node
/**
 * Release orchestration for the `Mobile build` workflow, so one manual
 * dispatch can take a version bump from release PR to verified build.
 *
 *   prepare         Bump the version on release/mobile-v<version>, push it and
 *                   open (or reuse) the version-only release PR. Safe to retry.
 *   await-merge     Wait for that PR to be merged by a human (branch protection
 *                   and required approvals still apply), then prove the merge
 *                   commit is a clean release bump that is on main.
 *   verify-revision Require the build commit to be on main with a green push
 *                   `Verify` run (waiting for a run that is still going).
 *
 * Nothing here merges, approves or pushes to main, and no command prints a
 * token. `gh` and `git` are called through `execFileSync` so tests can put a
 * fake `gh` on PATH and use real throwaway repositories.
 */

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const { checkVersionGuard } = require('./version-guard');

const SHA_RE = /^[0-9a-f]{40}$/;
const ROOT = path.resolve(__dirname, '..');

function defaultRun(command, args, options = {}) {
  return execFileSync(command, args, {
    cwd: options.cwd ?? ROOT,
    env: process.env,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function defaultSleep(milliseconds) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

function fail(message) {
  throw new Error(message);
}

function setOutput(name, value) {
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `${name}=${value}\n`);
  }
}

function summarize(lines) {
  const text = `${lines.join('\n')}\n`;
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
  }
}

function requireMainDispatch(ref) {
  if (ref !== 'refs/heads/main') {
    fail(`Mobile builds and release PRs must be dispatched from main; received ${ref}.`);
  }
}

function ghJson(run, args) {
  return JSON.parse(run('gh', args));
}

// ---------------------------------------------------------------- prepare

function parseDryRunVersion(output) {
  const match = /->\s*(\d+\.\d+\.\d+)/.exec(output);
  if (!match) {
    fail(`Could not read the next version from bump-version.js (${output.slice(0, 80)}).`);
  }
  return match[1];
}

/**
 * Creates or resumes the release PR. Returns { number, url, version, branch }.
 * A failed earlier attempt can leave a pushed branch with no PR, an open PR, or
 * nothing at all; each of those is handled, and anything that does not look
 * like an unmerged version-only bump fails with a message instead of guessing.
 */
function prepareRelease(options) {
  const { baseSha, run = defaultRun, cwd = ROOT } = options;
  try {
    return prepareReleaseInner(options);
  } finally {
    // Later workflow steps run scripts from the dispatch commit. Resuming an
    // older release branch (or committing the bump) must not leave the tree
    // on a branch that predates them.
    if (SHA_RE.test(baseSha ?? '')) {
      run('git', ['checkout', '--detach', '--force', baseSha], { cwd });
    }
  }
}

function prepareReleaseInner({ bump, baseSha, repository, token, dispatchRef, run = defaultRun, cwd = ROOT }) {
  requireMainDispatch(dispatchRef);
  if (!['patch', 'minor', 'major'].includes(bump)) {
    fail(`Unsupported bump "${bump}".`);
  }
  if (!SHA_RE.test(baseSha ?? '')) {
    fail('The dispatch commit is not a 40-character SHA.');
  }
  if (!token) {
    fail(
      'RELEASE_PR_TOKEN is not configured. A release PR opened with the default GITHUB_TOKEN never starts the required Verify checks, so the release would wait forever. Add the secret as described in docs/qa/mobile-candidate.md.',
    );
  }

  const git = (...args) => run('git', args, { cwd });
  const node = (...args) => run('node', args, { cwd });

  const version = parseDryRunVersion(node('scripts/bump-version.js', bump, '--dry-run'));
  const branch = `release/mobile-v${version}`;

  const existing = ghJson(run, [
    'pr', 'list', '--repo', repository, '--head', branch, '--state', 'all',
    '--json', 'number,state,url',
  ]);
  const merged = existing.find((pr) => pr.state === 'MERGED');
  if (merged) {
    fail(`${branch} was already merged in #${merged.number}, yet main would still bump to ${version}. Reconcile the version or delete the stale branch before retrying.`);
  }
  const open = existing.find((pr) => pr.state === 'OPEN');
  if (!open && existing.length > 0) {
    fail(`The previous release PR #${existing[0].number} for ${branch} was closed without merging. Delete the ${branch} branch (or reopen the PR) and run the workflow again.`);
  }

  const remoteBranch = run('git', ['ls-remote', '--heads', 'origin', branch], { cwd });
  if (remoteBranch) {
    // Resume: the branch exists from a failed or interrupted attempt. Trust
    // nothing; prove it is a version-only bump of the expected version.
    git('fetch', '--no-tags', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`);
    git('checkout', '--detach', '--force', `origin/${branch}`);
    const mergeBase = git('merge-base', baseSha, `origin/${branch}`);
    const result = checkVersionGuard({ cwd, baseSha: mergeBase });
    if (result.kind !== 'release-bump' || result.to !== version) {
      fail(`Existing ${branch} is not a clean ${version} release bump. Delete it and run the workflow again.`);
    }
  } else {
    node('scripts/bump-version.js', bump);
    git('checkout', '-b', branch);
    git('add', 'app.json', 'package.json');
    git('-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com',
      'commit', '-m', `chore(release): ${version}`);
    const result = checkVersionGuard({ cwd, baseSha });
    if (result.kind !== 'release-bump' || result.to !== version) {
      fail(`The ${bump} bump did not produce a clean ${version} release commit.`);
    }
    git('push', 'origin', `${branch}:refs/heads/${branch}`);
  }

  let pr = open;
  if (!pr) {
    try {
      const url = run('gh', [
        'pr', 'create', '--repo', repository, '--base', 'main', '--head', branch,
        '--title', `chore(release): ${version}`,
        '--body',
        `Version-only release PR for ${version} (${bump} bump), opened by the Mobile build workflow. Only app.json and package.json change. Merge it after the required checks and approvals; the workflow run that opened it then builds the merge commit once Verify passes on main.`,
      ]);
      pr = { number: Number(url.split('/').pop()), url };
    } catch (error) {
      // The branch is already pushed, so a retry resumes from it.
      fail(`Could not open the release PR for ${branch}: ${String(error.stderr ?? error.message).trim().split('\n')[0]}. The branch was kept; run the workflow again to retry.`);
    }
  }
  if (!Number.isInteger(pr.number)) {
    fail('Could not determine the release PR number.');
  }

  setOutput('pr', pr.number);
  setOutput('version', version);
  setOutput('branch', branch);
  summarize([
    `### Release PR for ${version}`,
    `- Pull request: ${pr.url}`,
    '- This run now waits for the PR to be merged, then builds the merge commit once Verify passes on main.',
  ]);
  return { number: pr.number, url: pr.url, version, branch };
}

// -------------------------------------------------------------- await-merge

/** True when `sha` is on main (an ancestor of, or equal to, its head). */
function isOnMain({ repository, sha, run }) {
  const status = run('gh', ['api', `repos/${repository}/compare/${sha}...main`, '--jq', '.status']);
  return status === 'ahead' || status === 'identical';
}

/**
 * Waits for the release PR to merge and returns the merge commit SHA after
 * proving it is a clean release bump of the expected version that is on main.
 */
function awaitMerge(options) {
  const { run = defaultRun, cwd = ROOT } = options;
  const original = run('git', ['rev-parse', 'HEAD'], { cwd });
  try {
    return awaitMergeInner(options);
  } finally {
    run('git', ['checkout', '--detach', '--force', original], { cwd });
  }
}

function awaitMergeInner({
  pr, version, repository, run = defaultRun, sleep = defaultSleep, cwd = ROOT,
  timeoutSeconds = 19800, intervalSeconds = 60, now = Date.now,
}) {
  const deadline = now() + timeoutSeconds * 1000;
  let sha;
  for (;;) {
    const view = ghJson(run, [
      'pr', 'view', String(pr), '--repo', repository, '--json', 'state,baseRefName,mergeCommit',
    ]);
    if (view.state === 'MERGED') {
      if (view.baseRefName !== 'main') {
        fail(`Release PR #${pr} merged into ${view.baseRefName}, not main.`);
      }
      sha = view.mergeCommit?.oid;
      break;
    }
    if (view.state === 'CLOSED') {
      fail(`Release PR #${pr} was closed without merging. Nothing was built; run the workflow again.`);
    }
    if (now() >= deadline) {
      fail(`Release PR #${pr} was not merged within ${Math.round(timeoutSeconds / 60)} minutes. Nothing was built. After it merges, run Mobile build again with bump "none".`);
    }
    sleep(intervalSeconds * 1000);
  }

  if (!SHA_RE.test(sha ?? '')) {
    fail(`Release PR #${pr} has no usable merge commit.`);
  }
  if (!isOnMain({ repository, sha, run })) {
    fail(`Merge commit ${sha} is not on main.`);
  }
  run('git', ['fetch', '--no-tags', 'origin', sha], { cwd });
  run('git', ['checkout', '--detach', '--force', sha], { cwd });
  const parent = run('git', ['rev-parse', `${sha}^1`], { cwd });
  const result = checkVersionGuard({ cwd, baseSha: parent });
  if (result.kind !== 'release-bump' || result.to !== version) {
    fail(`Merge commit ${sha} is not a clean ${version} release bump; refusing to build it.`);
  }

  setOutput('sha', sha);
  summarize([`- Release PR #${pr} merged as \`${sha}\`; waiting for Verify on main.`]);
  return sha;
}

// --------------------------------------------------------- verify-revision

/**
 * Requires `sha` to be on main with a successful push Verify run for exactly
 * that commit. A run that is queued or in progress (or not yet visible right
 * after a merge) is waited for; a failed or cancelled one is not.
 */
function verifyRevision({
  sha, dispatchRef, repository, run = defaultRun, sleep = defaultSleep,
  waitSeconds = 1800, intervalSeconds = 30, now = Date.now,
}) {
  requireMainDispatch(dispatchRef);
  const normalized = String(sha ?? '').trim().toLowerCase();
  if (!SHA_RE.test(normalized)) {
    fail(`Expected a 40-character hexadecimal main commit SHA; received "${sha}".`);
  }
  if (!isOnMain({ repository, sha: normalized, run })) {
    fail(`Commit ${normalized} is not on main.`);
  }

  const deadline = now() + waitSeconds * 1000;
  for (;;) {
    const { workflow_runs: runs = [] } = ghJson(run, [
      'api',
      `repos/${repository}/actions/workflows/verify.yml/runs?event=push&branch=main&head_sha=${normalized}&per_page=1`,
    ]);
    const [latest] = runs;
    if (latest) {
      if (latest.head_sha !== normalized || latest.head_branch !== 'main' || latest.event !== 'push') {
        fail('The Verify run does not match the requested main commit.');
      }
      if (latest.status === 'completed') {
        if (latest.conclusion !== 'success') {
          fail(`Verify must succeed for ${normalized}. See ${latest.html_url}, fix it on main, then dispatch again.`);
        }
        console.log(`Verified ${normalized} in ${latest.html_url}`);
        setOutput('sha', normalized);
        return normalized;
      }
    }
    if (now() >= deadline) {
      fail(
        latest
          ? `Verify must succeed for ${normalized}; it was still ${latest.status} after ${Math.round(waitSeconds / 60)} minutes. See ${latest.html_url}, then dispatch again.`
          : `No main Verify run found for ${normalized}. Wait for CI, then dispatch again.`,
      );
    }
    sleep(intervalSeconds * 1000);
  }
}

// -------------------------------------------------------------------- CLI

function main(argv = process.argv.slice(2), env = process.env) {
  const [command] = argv;
  const repository = env.GITHUB_REPOSITORY;
  if (command === 'prepare') {
    prepareRelease({
      bump: env.BUMP,
      baseSha: env.GITHUB_SHA,
      repository,
      token: env.GH_TOKEN,
      dispatchRef: env.DISPATCH_REF,
    });
  } else if (command === 'await-merge') {
    awaitMerge({
      pr: env.RELEASE_PR,
      version: env.RELEASE_VERSION,
      repository,
      timeoutSeconds: Number(env.MERGE_WAIT_SECONDS ?? 19800),
    });
  } else if (command === 'verify-revision') {
    verifyRevision({
      sha: env.TARGET_SHA,
      dispatchRef: env.DISPATCH_REF,
      repository,
      waitSeconds: Number(env.VERIFY_WAIT_SECONDS ?? 1800),
    });
  } else {
    fail('Usage: mobile-release.js <prepare|await-merge|verify-revision>');
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}

module.exports = { awaitMerge, isOnMain, main, prepareRelease, verifyRevision };
