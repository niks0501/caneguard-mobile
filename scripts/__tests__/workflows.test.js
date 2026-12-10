/* global describe, expect, it */

const fs = require("node:fs");
const path = require("node:path");
const yaml = require("js-yaml");

const workflowsDir = path.resolve(__dirname, "..", "..", ".github", "workflows");

function readWorkflow(name) {
  return fs.readFileSync(path.join(workflowsDir, name), "utf8");
}

function triggerBlock(source) {
  const start = source.indexOf("on:");
  const end = source.indexOf("\npermissions:");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Could not locate top-level on: block");
  }
  return source.slice(start, end);
}

describe("GitHub Actions workflow triggers and safety gates", () => {
  it("runs verify.yml on pull requests targeting any branch including base branch changes", () => {
    const verify = readWorkflow("verify.yml");
    const onBlock = triggerBlock(verify);

    const pullRequestMatch = onBlock.match(/\n  pull_request:[\s\S]*?(?=\n  [a-z_]+:|$)/);
    expect(pullRequestMatch).not.toBeNull();
    const pullRequestBlock = pullRequestMatch[0];

    expect(pullRequestBlock).toMatch(
      /pull_request:\s*\n\s+types:\s*\n\s+- opened\s*\n\s+- synchronize\s*\n\s+- reopened\s*\n\s+- edited/,
    );
    expect(pullRequestBlock).not.toMatch(/\n\s+branches(-ignore)?:/);
    expect(pullRequestBlock).not.toMatch(/\n\s+paths(-ignore)?:/);
    expect(onBlock).toMatch(/\n\s+push:\s*\n\s+branches:\s*\n\s+- main\b/);
    expect(onBlock).toMatch(/\n  workflow_call:/);

    expect(verify).toContain("format('dispatch-{0}', github.run_id)");
    expect(verify).toContain("github.event.pull_request.number || github.ref");
    expect(verify).toMatch(/cancel-in-progress: true/);

    const verifyJobStart = verify.indexOf("\n  verify:");
    const versionGuardStart = verify.indexOf("\n  version-guard:");
    expect(verifyJobStart).toBeGreaterThan(-1);
    expect(versionGuardStart).toBeGreaterThan(verifyJobStart);

    const verifyJobBlock = verify.slice(verifyJobStart, versionGuardStart);
    expect(verifyJobBlock).not.toMatch(/\n\s+if:/);
    expect(verifyJobBlock).not.toMatch(/\n\s+continue-on-error:/);
    expect(verifyJobBlock).toContain("refs/heads/main");
    expect(verifyJobBlock).toContain("npm run verify:fast");
    expect(verifyJobBlock).toContain("python3 scripts/tests/test_guard_v1_model.py");
    expect(verifyJobBlock).toContain("EXPO_NO_DOTENV: '1'");
    expect(verifyJobBlock).toContain("expo export --platform android");

    const versionGuardBlock = verify.slice(versionGuardStart);
    expect(versionGuardBlock).toMatch(/\n\s+if: github\.event_name == 'pull_request'/);
    expect(versionGuardBlock).not.toMatch(/\n\s+continue-on-error:/);
    expect(versionGuardBlock).toMatch(/BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/);
    expect(versionGuardBlock).toContain("node scripts/version-guard.js");
  });

  it("keeps OTA release workflows restricted to main and out of pull requests", () => {
    for (const file of ["update.yml", "update-production.yml"]) {
      const source = readWorkflow(file);
      const onBlock = triggerBlock(source);

      expect(onBlock).toMatch(/\n\s+workflow_dispatch:/);
      expect(onBlock).not.toMatch(/\n\s+pull_request(_target)?:/);
      expect(onBlock).not.toMatch(/\n\s+push:/);
      expect(source).toMatch(/cancel-in-progress: false/);
      expect(source).toMatch(/\n  verify:[\s\S]*?\n    uses: \.\/\.github\/workflows\/verify\.yml/);
      expect(source).toMatch(/\n  publish:\s*\n    needs: verify/);
      expect(source).not.toContain("npm run verify:fast");
    }
    expect(readWorkflow("update.yml")).toContain("if: needs.classify.outputs.publish == 'true'");
  });

  it("allows a verified no-bump build without allowing cancellation or failed verification", () => {
    // The job condition is a GitHub Actions scheduling contract, not a step condition.
    const { jobs } = yaml.load(readWorkflow("build.yml"));
    expect(jobs.release.if).toBe("inputs.bump != 'none'");
    expect(jobs["verify-revision"].needs).toBe("release");
    expect(jobs.build.needs).toBe("verify-revision");
    expect(jobs.build.if).toBe("${{ !cancelled() && needs.verify-revision.result == 'success' }}");
    expect(jobs.build.env.BUILD_SHA).toBe("${{ needs.verify-revision.outputs.sha }}");
    expect(jobs.build.steps[0].with.ref).toBe("${{ needs.verify-revision.outputs.sha }}");
  });

  it("runs a bump end to end from one dispatch: release PR, merge wait, verified build, tag after success", () => {
    const build = readWorkflow("build.yml");
    const onBlock = triggerBlock(build);

    expect(onBlock).toMatch(/\n\s+workflow_dispatch:/);
    expect(onBlock).not.toMatch(/\n\s+pull_request(_target)?:/);
    expect(onBlock).not.toMatch(/\n\s+push:/);
    // No manual SHA and no second dispatch.
    expect(onBlock).not.toContain("expected_sha");
    expect(onBlock).toMatch(
      /bump:[\s\S]*?default: none\s*\n\s+options:\s*\n\s+- none\s*\n\s+- patch\s*\n\s+- minor\s*\n\s+- major/,
    );
    expect(build).toMatch(/\npermissions:\s*\n  contents: read/);
    expect(build).toMatch(/cancel-in-progress: false/);

    const releaseStart = build.indexOf("\n  release:");
    const verifyStart = build.indexOf("\n  verify-revision:");
    const buildStart = build.indexOf("\n  build:");
    expect(releaseStart).toBeGreaterThan(-1);
    expect(verifyStart).toBeGreaterThan(releaseStart);
    expect(buildStart).toBeGreaterThan(verifyStart);
    const release = build.slice(releaseStart, verifyStart);
    const verify = build.slice(verifyStart, buildStart);
    const buildJob = build.slice(buildStart);

    // release: only for bumps, read-only token for the workflow, PAT for PR creation, never merges or builds.
    expect(release).toContain("if: inputs.bump != 'none'");
    expect(release).toMatch(/permissions:\s*\n\s+contents: read\s*\n\s+actions: read\s*\n\s+pull-requests: read/);
    expect(release).toContain("secrets.RELEASE_PR_TOKEN");
    expect(release).not.toContain("github.token");
    expect(release).toContain("node scripts/mobile-release.js prepare");
    expect(release).toContain("node scripts/mobile-release.js await-merge");
    expect(release.indexOf("prepare")).toBeLessThan(release.indexOf("await-merge"));
    expect(release).not.toMatch(/gh pr merge|--auto|--admin|--approve|HEAD:main|origin main|eas build|git tag/);

    // verify-revision: runs after a skipped (none) or successful release, targets the merge commit or the dispatch commit.
    expect(verify).toMatch(/needs: release/);
    expect(verify).toContain("needs.release.result == 'success' || needs.release.result == 'skipped'");
    expect(verify).toContain("TARGET_SHA: ${{ needs.release.outputs.sha || github.sha }}");
    expect(verify).toContain("node scripts/mobile-release.js verify-revision");
    expect(verify.match(/\n\s+continue-on-error:/)).toBeNull();
    expect(verify).toMatch(/permissions:\s*\n\s+contents: read\s*\n\s+actions: read/);

    // build: only the verified SHA, never the dispatch ref, and no pushes to main.
    expect(buildJob).toMatch(/\n\s+needs: verify-revision/);
    expect(buildJob).toContain("ref: ${{ needs.verify-revision.outputs.sha }}");
    expect(buildJob).not.toContain("GITHUB_SHA");
    expect(buildJob).not.toContain("github.sha");
    expect(buildJob).not.toContain("bump-version.js");
    expect(buildJob).not.toContain("HEAD:main");
    expect(buildJob).toContain("Record source SHA and EAS build ID");
    expect(buildJob.indexOf("Prove production APK is finished and installable")).toBeLessThan(
      buildJob.indexOf("Tag verified production commit"),
    );
    expect(buildJob.indexOf("Upload production APK")).toBeLessThan(
      buildJob.indexOf("Tag verified production commit"),
    );
  });

  it("keeps OTA runtime compatibility and EAS remote version management intact", () => {
    const root = path.resolve(__dirname, "..", "..");
    const app = JSON.parse(fs.readFileSync(path.join(root, "app.json"), "utf8"));
    const eas = JSON.parse(fs.readFileSync(path.join(root, "eas.json"), "utf8"));
    // runtimeVersion follows expo.version, so a bump deliberately starts a new OTA runtime;
    // the release PR only edits the version fields and never the policy.
    expect(app.expo.runtimeVersion).toEqual({ policy: "appVersion" });
    expect(eas.cli.appVersionSource).toBe("remote");
    expect(eas.build.production.autoIncrement).toBe(true);
  });
});
