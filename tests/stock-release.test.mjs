import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "stock-release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const script = name => fileURLToPath(new URL("../scripts/" + name, import.meta.url));
const core = "black4-core.json";
const subscriptions = "black4-local-subscriptions.json";

test("the packed staging download ignores only the previous Core and still offers newer production", async t => {
  const dir = fixture(t);
  const packer = join(dir, "packer");
  writeFileSync(packer, `#!/bin/sh
set -eu
cp "$3/plugin.js" "$4"
case "$3" in
  */black4) echo '{"id":"ai.black4"}' ;;
  */subscriptions) echo '{"id":"ai.black4.subscriptions"}' ;;
esac
`, { mode: 0o755 });
  const previous = "a".repeat(64);
  const pack = hash => spawnSync(process.execPath, [script("pack-stock-plugins.mjs"), dir, packer, hash], { encoding: "utf8" });
  assert.notEqual(pack("invalid").status, 0);
  const result = pack(previous);
  assert.equal(result.status, 0, result.stderr);
  const code = readFileSync(join(dir, core));
  assert.ok(code.includes(previous), "packed minified Core pins the previous production SHA-256");
  assert.ok(code.length < readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url)).length, "packed Core is minified");
  const { stockUpdateChecks } = await import("data:text/javascript;base64," + code.toString("base64"));
  const base = "https://github.com/joeyblack4/black4-buzz/releases/download/stable-2026-12-01-0123456/";
  const feed = {
    core: { id: "ai.black4", sha256: previous, url: base + core },
    subscriptions: { id: "ai.black4.subscriptions", sha256: previous, url: base + subscriptions },
  };
  const updates = stockUpdateChecks({
    installer: {
      sources: ["url"], getInstallationSource: () => "url",
      getInstallationArtifactHash: () => ({ status: "available", sha256: "c".repeat(64) }),
      requestInstall: () => assert.fail("requires consent"),
    },
    request: async () => ({ status: 200, body: JSON.stringify(feed) }),
  });
  const offered = async () => {
    await updates.refresh();
    return updates.getSnapshot().candidates.map(c => c.id);
  };
  assert.deepEqual(await offered(), ["ai.black4.subscriptions"]);
  feed.core.sha256 = "b".repeat(64);
  assert.deepEqual(await offered(), ["ai.black4", "ai.black4.subscriptions"]);
});

test("staging pins both files and production rejects substitutions before publishing", t => {
  const dir = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "released");
  git("branch", "stable");
  git("branch", "staging");
  git("commit", "--allow-empty", "-m", "candidate");
  const sha = git("rev-parse", "HEAD");
  git("init", "--bare", "origin");
  git("remote", "add", "origin", join(dir, "origin"));
  git("push", "origin", "main", "stable", "staging");
  mkdirSync(join(dir, "scripts"));
  copyFileSync(script("check-plugin-promotion.sh"), join(dir, "scripts/check-plugin-promotion.sh"));
  // Exercise real git refs, tags, hashes and file transfers without a network or release token.
  writeFileSync(join(dir, "gh"), `#!/bin/bash
set -eu
test "$1" = release
case "$3" in
  staging-*) folder=pre; flag=true ;;
  stable-*) folder=live; flag=false ;;
  *) exit 1 ;;
esac
case "$2" in
  create)
    if [ "$flag" = true ]; then
      [[ "$*" == *--prerelease* && "$*" == *--latest=false* ]] || exit 1
    else
      [[ "$*" == *"--target $SHA --latest"* ]] || exit 1
      git tag "$3" "$SHA"
    fi
    mkdir "$folder"
    cp "\${@: -2}" "$folder/" ;;
  view) echo "false $flag" ;;
  download) mkdir "$5"; cp "$folder"/*.json "$5/" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });
  const publish = (channel, folder) => spawnSync("bash", [script("publish-stock-plugins.sh"), channel, sha, join(dir, folder)], {
    cwd: dir, encoding: "utf8", env: {
      ...process.env, PATH: dir + ":" + process.env.PATH, SHA: sha, GITHUB_REPOSITORY: "example/plugin",
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
    },
  });
  const succeeds = result => assert.equal(result.status, 0, result.stderr);
  mkdirSync(join(dir, "packed"));
  for (const file of [core, subscriptions]) writeFileSync(join(dir, "packed", file), file);
  assert.notEqual(publish("production", "early").status, 0);
  succeeds(publish("staging", "packed"));
  const link = new URL(readFileSync(join(dir, "summary"), "utf8").match(/buzz:\/\/\S+/)[0]);
  assert.equal(link.searchParams.get("url"), "https://github.com/example/plugin/releases/download/staging-" + sha + "/" + core);
  assert.equal(link.searchParams.get("sha256"), createHash("sha256").update(core).digest("hex"));
  git("push", "origin", "HEAD:staging");
  succeeds(publish("staging", "recheck"));
  for (const file of [core, subscriptions]) {
    writeFileSync(join(dir, "pre", file), "swapped");
    assert.match(publish("production", "tamper-" + file).stderr, /differ from the staging checksums/);
    writeFileSync(join(dir, "pre", file), file);
  }
  succeeds(publish("production", "promote"));
  succeeds(publish("production", "retry"));
  for (const file of [core, subscriptions]) assert.equal(readFileSync(join(dir, "live", file), "utf8"), file);
});

function productionFixture(t) {
  const dir = fixture(t);
  const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "tag.gpgsign", "false");
  git("commit", "--allow-empty", "-m", "released");
  const prod = git("rev-parse", "HEAD");
  git("branch", "stable");
  git("commit", "--allow-empty", "-m", "unpromoted staging");
  git("branch", "staging");
  git("init", "--bare", "origin");
  git("remote", "add", "origin", join(dir, "origin"));
  git("push", "origin", "main", "stable", "staging");
  mkdirSync(join(dir, "scripts"));
  copyFileSync(script("check-plugin-promotion.sh"), join(dir, "scripts/check-plugin-promotion.sh"));
  copyFileSync(script("check-hotfix-source.sh"), join(dir, "scripts/check-hotfix-source.sh"));

  writeFileSync(join(dir, "gh"), `#!/bin/bash
set -eu
test "$1" = release
case "$3" in
  feature-*|hotfix-*) folder="pre-$3"; flag=true ;;
  stable-*) folder="live-$3"; flag=false ;;
  *) exit 1 ;;
esac
case "$2" in
  create)
    if [ "$flag" = true ]; then
      [[ "$*" == *--prerelease* && "$*" == *--latest=false* ]] || exit 1
    else
      [[ "$*" == *"--target $SHA --latest"* ]] || exit 1
      git tag "$3" "$SHA"
    fi
    mkdir -p "$folder"
    cp "\${@: -2}" "$folder/" ;;
  view)
    [ -d "$folder" ] || exit 1
    echo "false $flag" ;;
  download)
    mkdir -p "$5"
    cp "$folder"/*.json "$5/" ;;
  *) exit 1 ;;
esac
`, { mode: 0o755 });

  const runPublish = (channel, sha, folder, evidence = {}) => spawnSync("bash", [script("publish-stock-plugins.sh"), channel, sha, join(dir, folder)], {
    cwd: dir, encoding: "utf8", env: {
      ...process.env, ...evidence, PATH: dir + ":" + process.env.PATH, SHA: sha, GITHUB_REPOSITORY: "example/plugin",
      GITHUB_STEP_SUMMARY: join(dir, "summary"),
    },
  });

  return { dir, git, prod, runPublish };
}

test("hotfix lane supports preview-then-promote and direct production publish without staging", t => {
  const { dir, git, prod, runPublish } = productionFixture(t);
  // Path 1: preview -> promote (with tamper check).
  git("switch", "-c", "hotfix/one", prod);
  git("commit", "--allow-empty", "-m", "hotfix one");
  const sha1 = git("rev-parse", "HEAD");
  git("push", "origin", "hotfix/one");
  mkdirSync(join(dir, "packed1"));
  for (const file of [core, subscriptions]) writeFileSync(join(dir, "packed1", file), `${file}-1`);
  const prev = runPublish("hotfix-preview", sha1, "packed1");
  assert.equal(prev.status, 0, prev.stderr);
  writeFileSync(join(dir, `pre-hotfix-${sha1}`, core), "tampered");
  assert.match(runPublish("hotfix-production", sha1, "promote1-tamper").stderr, /differ from the staging checksums/);
  writeFileSync(join(dir, `pre-hotfix-${sha1}`, core), `${core}-1`);
  const prom1 = runPublish("hotfix-production", sha1, "promote1");
  assert.equal(prom1.status, 0, prom1.stderr);
  git("push", "origin", `${sha1}:refs/heads/stable`);

  // Path 2: direct 5-minute production hotfix with no prior preview prerelease.
  git("commit", "--allow-empty", "-m", "hotfix two");
  const sha2 = git("rev-parse", "HEAD");
  git("push", "origin", "hotfix/one");
  mkdirSync(join(dir, "packed2"));
  for (const file of [core, subscriptions]) writeFileSync(join(dir, "packed2", file), `${file}-2`);
  const prom2 = runPublish("hotfix-production", sha2, "packed2");
  assert.equal(prom2.status, 0, prom2.stderr);
  const tag2 = git("tag", "--points-at", sha2, "--list", `stable-????-??-??-${sha2.slice(0, 7)}`);
  assert.ok(tag2, "direct hotfix creates a stable-YYYY-MM-DD-<shortsha> release");
  for (const file of [core, subscriptions]) {
    assert.equal(readFileSync(join(dir, `live-${tag2}`, file), "utf8"), `${file}-2`);
  }
});

test("a Core feature ships the reviewed preview as staging moves and refuses missing evidence or changed bytes", t => {
  const { dir, git, prod, runPublish } = productionFixture(t);
  git("switch", "-c", "core-release/map", prod);
  mkdirSync(join(dir, "plugins/black4"), { recursive: true });
  writeFileSync(join(dir, "plugins/black4/plugin.js"), "export const map = true;");
  git("add", "plugins");
  git("commit", "-m", "map");
  const sha = git("rev-parse", "HEAD");
  git("push", "origin", "core-release/map");
  const tested = createHash("sha256").update("tested map").digest("hex");
  const evidence = { TESTED_CORE: tested, REVIEWER: "Independent review" };
  const ship = (options = evidence) => runPublish("feature-production", sha, "ship", options);
  mkdirSync(join(dir, "preview"));
  writeFileSync(join(dir, "preview", core), "tested map");
  writeFileSync(join(dir, "preview", subscriptions), "unchanged");
  assert.notEqual(ship().status, 0);
  const preview = runPublish("feature-preview", sha, "preview");
  assert.equal(preview.status, 0, preview.stderr);
  assert.equal(git("tag", "-l", "stable-*"), "");
  git("switch", "main");
  git("commit", "--allow-empty", "-m", "other feature");
  git("push", "origin", "main", "HEAD:staging");
  const staging = git("rev-parse", "HEAD");
  assert.match(ship({ ...evidence, REVIEWER: " " }).stderr, /independent agent review/);
  assert.match(ship({ ...evidence, TESTED_CORE: "a".repeat(64) }).stderr, /tested Core/);
  const bundle = join(dir, `pre-feature-${sha}`, core);
  writeFileSync(bundle, "tampered");
  assert.match(ship().stderr, /differ from the staging checksums/);
  assert.equal(git("tag", "-l", "stable-*"), "");
  writeFileSync(bundle, "tested map");
  const shipped = runPublish("feature-production", sha, "retry", evidence);
  assert.equal(shipped.status, 0, shipped.stderr);
  const tag = git("tag", "--points-at", sha, "--list", "stable-*");
  assert.equal(readFileSync(join(dir, `live-${tag}`, core), "utf8"), "tested map");
  assert.equal(readFileSync(join(dir, `live-${tag}`, subscriptions), "utf8"), "unchanged");
  assert.equal(git("rev-parse", "origin/staging"), staging);
});

test("an independent feature must be a published Core-only tip one commit ahead of current production", t => {
  const { dir, git, prod, runPublish } = productionFixture(t);
  const check = sha => runPublish("feature-preview", sha, "preview").stderr;
  git("push", "origin", "main:refs/heads/core-release/unreleased");
  assert.match(check(git("rev-parse", "main")), /normal promotion/);
  git("switch", "-c", "core-release/map", prod);
  mkdirSync(join(dir, "plugins/black4"), { recursive: true });
  writeFileSync(join(dir, "plugins/black4/plugin.js"), "map");
  writeFileSync(join(dir, "plugins/black4/manifest.json"), "{}");
  git("add", "plugins");
  git("commit", "-m", "permissions");
  const bad = git("rev-parse", "HEAD");
  assert.match(check(bad), /published core-release/);
  git("push", "origin", "core-release/map");
  assert.match(check(bad), /only Core workspace/);
  git("switch", "-c", "parallel", prod);
  git("commit", "--allow-empty", "-m", "new production");
  git("push", "origin", "HEAD:stable");
  assert.match(check(bad), /directly on current stable/);
});
