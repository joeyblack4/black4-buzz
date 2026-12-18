import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const checkMachine = fileURLToPath(new URL("../scripts/check-machine-promotion.sh", import.meta.url));

test("machine-stable promotes independently of desktop staging and supports hotfix branches", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "black4-machine-promotion-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  const check = (channel, commit, reviewer = "") => spawnSync("bash", [checkMachine, channel, commit, reviewer], {
    cwd: dir, encoding: "utf8",
  });

  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "initial stable");
  const base = git("rev-parse", "HEAD");
  git("branch", "stable");
  git("branch", "staging");
  git("init", "--bare", "origin");
  git("remote", "add", "origin", join(dir, "origin"));
  git("push", "origin", "main", "stable", "staging");

  // First bootstrap works before machine-stable / machine-staging exist.
  const firstStable = check("machine-stable", base, "Fixture reviewer");
  assert.equal(firstStable.status, 0, firstStable.stderr);
  assert.equal(firstStable.stdout.trim(), "");
  git("push", "origin", `${base}:refs/heads/machine-stable`);

  // Desktop UI commits advance main + staging while desktop stable stays pinned at base.
  git("commit", "--allow-empty", "-m", "desktop ui redesign");
  const uiCommit = git("rev-parse", "HEAD");
  git("push", "origin", "main", `${uiCommit}:refs/heads/staging`);

  // A new machine fix on main promotes to machine-stable even when desktop staging != that commit
  // and desktop stable is still behind.
  git("commit", "--allow-empty", "-m", "machine fix on main");
  const mainFix = git("rev-parse", "HEAD");
  git("push", "origin", "main");
  assert.match(check("machine-stable", mainFix, "  ").stderr, /agent review is required/);
  const promoteFromMain = check("machine-stable", mainFix, "Fixture reviewer");
  assert.equal(promoteFromMain.status, 0, promoteFromMain.stderr);
  assert.equal(promoteFromMain.stdout.trim(), base);
  git("push", "origin", `${mainFix}:refs/heads/machine-stable`);

  // Non-fast-forward is rejected.
  assert.match(check("machine-stable", base).stderr, /must fast-forward/);
  assert.notEqual(check("invalid", mainFix).status, 0);

  // An off-main hotfix branched from machine-stable is accepted for machine-stable, rejected for machine-staging.
  git("switch", "-c", "hotfix/bridge-fix", mainFix);
  git("commit", "--allow-empty", "-m", "urgent bridge hotfix");
  const hotfix = git("rev-parse", "HEAD");
  assert.match(check("machine-staging", hotfix).stderr, /must be on origin\/main/);
  git("push", "origin", `${hotfix}:refs/heads/topic/bridge-fix`);
  assert.match(check("machine-stable", hotfix).stderr, /published hotfix/);
  git("push", "origin", "hotfix/bridge-fix");
  const promoteHotfix = check("machine-stable", hotfix);
  assert.equal(promoteHotfix.status, 0, promoteHotfix.stderr);
  assert.equal(promoteHotfix.stdout.trim(), mainFix);
  git("push", "origin", `${hotfix}:refs/heads/machine-stable`);

  // After back-merging machine-stable into main with a merge commit, subsequent main commits fast-forward cleanly.
  git("switch", "main");
  git("commit", "--allow-empty", "-m", "unrelated main work");
  git("merge", "--no-ff", "-m", "back-merge machine-stable", hotfix);
  const afterBackmerge = git("rev-parse", "HEAD");
  git("push", "origin", "main");
  const nextPromote = check("machine-stable", afterBackmerge, "Fixture reviewer");
  assert.equal(nextPromote.status, 0, nextPromote.stderr);
  assert.equal(nextPromote.stdout.trim(), hotfix);
});
