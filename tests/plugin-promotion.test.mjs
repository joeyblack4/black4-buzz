import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const checkPromotion = fileURLToPath(new URL("../scripts/check-plugin-promotion.sh", import.meta.url));

test("production only advances to the exact staged commit", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "black4-promotion-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const check = (channel, commit) => spawnSync("bash", [checkPromotion, channel, commit], {
    cwd: directory, encoding: "utf8",
  });

  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "current release");
  const released = git("rev-parse", "HEAD");
  git("branch", "stable");
  git("init", "--bare", "origin");
  git("remote", "add", "origin", join(directory, "origin"));
  git("push", "origin", "main", "stable");

  // A first staging release can use today's stable commit and must create its own ref.
  const initialStaging = check("staging", released);
  assert.equal(initialStaging.status, 0, initialStaging.stderr);
  assert.equal(initialStaging.stdout.trim(), "");

  git("commit", "--allow-empty", "-m", "candidate");
  const candidate = git("rev-parse", "HEAD");
  git("push", "origin", "main");
  assert.match(check("stable", candidate).stderr, /on staging first/);

  assert.notEqual(check("staging-and-stable", candidate).status, 0);
  git("push", "origin", "HEAD:staging");
  assert.match(check("stable", released).stderr, /on staging first/);
  git("commit", "--allow-empty", "-m", "new untested change");
  const untested = git("rev-parse", "HEAD");
  git("push", "origin", "main");
  assert.match(check("stable", untested).stderr, /on staging first/);
  assert.match(check("staging", released).stderr, /must fast-forward/);
  const promotion = check("stable", candidate);
  assert.equal(promotion.status, 0, promotion.stderr);
  assert.equal(promotion.stdout.trim(), released);

  git("switch", "-c", "feature");
  git("commit", "--allow-empty", "-m", "branch commit");
  const branchCommit = git("rev-parse", "HEAD");
  git("switch", "main");
  git("merge", "--no-ff", "-m", "merge tested result", "feature");
  git("push", "origin", "main");
  assert.match(check("staging", branchCommit).stderr, /on origin\/main/);
});

test("hotfix lane fast-forwards stable without staging, blocks staging commits, and stays fast-forwardable after back-merge", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "black4-hotfix-promotion-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd: directory, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const check = (channel, commit) => spawnSync("bash", [checkPromotion, channel, commit], {
    cwd: directory, encoding: "utf8",
  });

  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "prod release");
  const prod = git("rev-parse", "HEAD");
  git("branch", "stable");
  git("commit", "--allow-empty", "-m", "big staging redesign");
  const staged = git("rev-parse", "HEAD");
  git("branch", "staging");
  git("init", "--bare", "origin");
  git("remote", "add", "origin", join(directory, "origin"));
  git("push", "origin", "main", "stable", "staging");

  // Hotfix lane refuses commits that include unpromoted staging changes.
  assert.match(check("hotfix-stable", staged).stderr, /includes unpromoted staging/);
  assert.match(check("hotfix-preview", staged).stderr, /includes unpromoted staging/);

  git("branch", "hotfix/old-stage", staged);
  git("switch", "main");
  git("commit", "--allow-empty", "-m", "next staged change");
  git("push", "origin", "main", "HEAD:staging", "hotfix/old-stage");
  assert.match(check("hotfix-stable", staged).stderr, /includes unpromoted staging/);

  // A hotfix branched directly off stable passes preview and production checks.
  git("switch", "-c", "hotfix/urgent-fix", prod);
  git("commit", "--allow-empty", "-m", "urgent prod fix");
  const hotfix = git("rev-parse", "HEAD");
  git("push", "origin", `${hotfix}:refs/heads/topic/urgent-fix`);
  assert.match(check("hotfix-stable", hotfix).stderr, /published hotfix/);
  git("push", "origin", "hotfix/urgent-fix");
  const preview = check("hotfix-preview", hotfix);
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(preview.stdout.trim(), prod);
  const ship = check("hotfix-stable", hotfix);
  assert.equal(ship.status, 0, ship.stderr);
  assert.equal(ship.stdout.trim(), prod);
  git("push", "origin", `${hotfix}:refs/heads/stable`);

  // Before back-merging stable into main, normal staging promotion is blocked so the hotfix isn't lost.
  assert.match(check("stable", git("rev-parse", "origin/staging")).stderr, /contain the current stable commit/);

  // After back-merging stable into main with a merge commit and staging that commit, normal promotion fast-forwards cleanly.
  git("switch", "main");
  git("merge", "--no-ff", "-m", "back-merge hotfix into main", hotfix);
  const merged = git("rev-parse", "HEAD");
  git("push", "origin", "main", `${merged}:refs/heads/staging`);
  const nextRelease = check("stable", merged);
  assert.equal(nextRelease.status, 0, nextRelease.stderr);
  assert.equal(nextRelease.stdout.trim(), hotfix);
});

test("the installer always opens production, even with a branch override", () => {
  const installer = fileURLToPath(new URL("../install.sh", import.meta.url));
  const output = execFileSync("sh", [installer], {
    encoding: "utf8", env: { ...process.env, BLACK4_NO_OPEN: "1", BLACK4_BUZZ_REF: "main", BLACK4_BUZZ_REPOSITORY: "example/fork" },
  });
  assert.ok(output.includes("https://app.black4.ai/api/v1/agent-hosts/buzz/plugins/core"));
  assert.doesNotMatch(output, /repository=|ref=|example/);
});
