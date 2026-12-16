// Updates nobody can miss (src/updates/watch.js): the notice comes back after
// it is closed, sooner once overdue; the overdue clock lives on the device by
// installed revision; and the watch is inert on a Buzz without the services.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";

const HOUR = 60 * 60 * 1000;
const { createUpdateWatch, stockUpdateChecks, parseStagingFeed, stagingStanding, UPDATE_SEEN_KEY } = await freshPlugin();

function world({ candidate = { token: "t1", id: "ai.black4", installedRevision: "old", candidateRevision: "new" }, stored, pluginId = "ai.black4", label, deferInitialNotice } = {}) {
  let clock = 1_000_000;
  const timers = new Map();
  let nextTimer = 1;
  const values = new Map(stored ? [[UPDATE_SEEN_KEY, JSON.stringify(stored)]] : []);
  const shown = [];
  let close = null;
  const listeners = new Set();
  let current = candidate;
  const queued = [];
  const updates = {
    getSnapshot: () => ({ candidates: current ? [current] : [] }),
    subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    refresh: async () => {},
    queueUpdates: (tokens) => { queued.push(tokens); return { id: "q" }; },
  };
  const notices = { show: (content) => { shown.push(content); return new Promise((resolve) => { close = resolve; }); } };
  const changes = []; // what Settings would draw after each onChange
  const watch = createUpdateWatch({
    pluginId, label, deferInitialNotice, updates, notices,
    storage: { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
    now: () => clock,
    onChange: () => changes.push(watch.status()),
    timers: {
      setTimeout: (fn, ms) => { const id = nextTimer++; timers.set(id, { fn, at: clock + ms }); return id; },
      clearTimeout: (id) => timers.delete(id),
      setInterval: () => 0, clearInterval: () => {},
    },
  });
  return {
    watch, shown, queued, values, changes,
    close: async (action) => { close(action); await settle(); },
    later: (ms) => { clock += ms; for (const [id, timer] of [...timers]) if (timer.at <= clock) { timers.delete(id); timer.fn(); } },
    publish: (next) => { current = next; for (const listener of listeners) listener(); },
  };
}

test("shown at once, back an hour after Later, never twice at a time", async () => {
  const w = world();
  w.watch.start();
  assert.equal(w.shown.length, 1);
  w.later(5 * 60 * 1000);
  assert.equal(w.shown.length, 1, "one notice while it is on screen");
  await w.close("later");
  w.later(59 * 60 * 1000);
  assert.equal(w.shown.length, 1);
  w.later(2 * 60 * 1000);
  assert.equal(w.shown.length, 2, "closed: served again an hour later");
  await w.close(undefined); // dismissed with ×
  w.later(HOUR + 1);
  assert.equal(w.shown.length, 3, "dismissing it is the same as Later");
});

test("Update now opens Buzz's Update review for this plugin's candidate", async () => {
  const w = world();
  w.watch.start();
  await w.close("update");
  assert.deepEqual(w.queued, [["t1"]]);
});

test("stock Core offers the pinned release to an HTTPS install and opens native review only on request", async () => {
  const root = "https://github.com/joeyblack4/black4-buzz/releases/download/stable-2026-12-08-0c28f9c";
  const core = { id: "ai.black4", url: `${root}/black4-core.json`, sha256: "a".repeat(64) };
  const subscriptions = { id: "ai.black4.subscriptions", url: `${root}/black4-local-subscriptions.json`, sha256: "b".repeat(64) };
  const reviewed = [];
  let payload = { core, subscriptions };
  let hash = "0".repeat(64);
  let source = "url";
  const checks = stockUpdateChecks({
    installer: {
      sources: ["git", "url"],
      getInstallationSource: (id) => id === core.id ? source : "absent",
      getInstallationArtifactHash: () => ({ status: "available", sha256: hash }),
      requestInstall: async (pin) => { reviewed.push(pin); hash = pin.sha256; },
    },
    request: async ({ url, headers }) => {
      if (url === "https://api.black4.ai/api/v1/agent-hosts/buzz/plugins/staging") return { status: 404, body: "" };
      assert.equal(url, "https://api.black4.ai/api/v1/agent-hosts/buzz/plugins");
      assert.equal(headers, undefined);
      return { status: 200, body: JSON.stringify(payload) };
    },
  });
  payload = { core: { ...core, url: "https://wrong.example/black4-core.json" }, subscriptions };
  await checks.refresh();
  assert.deepEqual(checks.getSnapshot().candidates, []);
  payload = { core, subscriptions };
  await checks.refresh();
  assert.deepEqual(reviewed, []);
  const [candidate] = checks.getSnapshot().candidates;
  assert.equal(candidate.id, core.id);
  assert.equal(candidate.candidateRevision, core.sha256);
  assert.equal(checks.queueUpdates([candidate.token]), true);
  assert.equal(checks.queueUpdates([candidate.token]), false);
  await settle();
  assert.deepEqual(reviewed, [core]);
  assert.deepEqual(checks.getSnapshot().candidates, []);
  hash = "0".repeat(64);
  source = "git";
  assert.deepEqual(checks.getSnapshot().candidates, []);
});

test("overdue after a day on this device: the notice turns urgent and returns every 15 minutes, and never claims the tools are paused", async () => {
  const w = world({ stored: { installed: "old", since: 1_000_000 - 25 * HOUR } });
  w.watch.start();
  assert.equal(w.watch.status().overdue, true);
  assert.equal(w.watch.refusal, undefined, "the watch has no way to pause agent tools");
  assert.equal(w.shown[0].title, "Update Black 4 Core now");
  assert.doesNotMatch(w.shown[0].description, /pause/i);
  await w.close("later");
  w.later(16 * 60 * 1000);
  assert.equal(w.shown.length, 2);
});

test("the clock starts at the first update seen for the installed revision, and a newer release does not restart it", () => {
  const w = world();
  w.watch.start();
  assert.equal(w.watch.status().overdue, false);
  w.later(23 * HOUR);
  w.publish({ token: "t2", id: "ai.black4", installedRevision: "old", candidateRevision: "newer" });
  assert.equal(w.watch.status().overdue, false);
  w.later(2 * HOUR);
  assert.equal(w.watch.status().overdue, true, "a day from the first sight, not from the newer release");
  // Updated to the release, with another one already out: a new day starts.
  w.publish({ token: "t3", id: "ai.black4", installedRevision: "newer", candidateRevision: "newest" });
  assert.equal(w.watch.status().overdue, false);
});

test("no candidate for this plugin: nothing shown; another plugin's update is not ours", () => {
  const w = world({ candidate: { token: "x", id: "someone.else", installedRevision: "a", candidateRevision: "b" } });
  w.watch.start();
  assert.equal(w.shown.length, 0);
  assert.equal(w.watch.status(), null);
});

test("the day runs out while Buzz is open: the notice on screen turns urgent and Settings redraws, without a restart", async () => {
  const w = world();
  w.watch.start();
  assert.equal(w.shown[0].title, "Update Black 4 Core");
  assert.deepEqual(w.changes.map((status) => status.overdue), [false], "Settings drew Update ready when the update appeared");
  w.later(23 * HOUR);
  assert.equal(w.watch.status().overdue, false, "still within the day");
  assert.equal(w.shown.length, 1);
  w.later(HOUR + 1);
  assert.deepEqual(w.changes.map((status) => status.overdue), [false, true], "Settings is told at that moment");
  assert.equal(w.shown.length, 2, "the notice on screen is replaced");
  assert.equal(w.shown[1].title, "Update Black 4 Core now");
  assert.doesNotMatch(w.shown[1].description, /pause/i);
  // Closed earlier, waiting for its hourly return: the flip still redraws Settings.
  const closed = world();
  closed.watch.start();
  await closed.close("later");
  closed.later(24 * HOUR + 1);
  assert.deepEqual(closed.changes.map((status) => status.overdue), [false, true]);
  assert.equal(closed.shown.at(-1).title, "Update Black 4 Core now");
  // Updated in time: the clock is dropped with the candidate, nothing flips later.
  const current = world();
  current.watch.start();
  current.publish(null);
  assert.equal(current.changes.length, 2);
  current.later(25 * HOUR);
  assert.equal(current.changes.length, 2);
  assert.equal(current.watch.status(), null);
  current.watch.stop();
});

test("an older Buzz without the update or notice services: the watch does nothing", () => {
  const watch = createUpdateWatch({ pluginId: "ai.black4", updates: undefined, notices: undefined, storage: undefined });
  watch.start();
  assert.equal(watch.status(), null);
  watch.stop();
});

test("optional plugin reminders use their own clock", () => {
  const id = "ai.black4.subscriptions";
  const w = world({
    pluginId: id, label: "Black 4 Local Subscriptions",
    candidate: { id, token: "t1", installedRevision: "old", candidateRevision: "new" },
    stored: { installed: "old", since: 1_000_000 - 25 * HOUR },
  });
  const coreStored = w.values.get(UPDATE_SEEN_KEY);
  w.watch.start();
  assert.equal(w.values.get(UPDATE_SEEN_KEY), coreStored);
  assert.equal(w.shown[0].title, "Update Black 4 Local Subscriptions");
  w.later(25 * HOUR);
  assert.doesNotMatch(w.shown.at(-1).description, /pause/i);
});

test("deferInitialNotice skips the duplicate t=0 toast on Git installs, reminds after an hour, and still shows immediately when overdue", () => {
  const w = world({ deferInitialNotice: true });
  w.watch.start();
  assert.equal(w.shown.length, 0, "does not duplicate Buzz's native Git toast at first sight");
  w.later(59 * 60 * 1000);
  assert.equal(w.shown.length, 0);
  w.later(2 * 60 * 1000);
  assert.equal(w.shown.length, 1, "reminds after an hour if still unupdated");

  const overdue = world({ deferInitialNotice: true, stored: { installed: "old", since: 1_000_000 - 25 * HOUR } });
  overdue.watch.start();
  assert.equal(overdue.shown.length, 1, "overdue updates still show immediately");
});

// ---- staging Core: a newer staging build and what changed (src/updates/stock.js) ----
const PRODUCTION_FEED = "https://api.black4.ai/api/v1/agent-hosts/buzz/plugins";
const STAGING_FEED = "https://api.black4.ai/api/v1/agent-hosts/buzz/plugins/staging";
const stableRoot = "https://github.com/joeyblack4/black4-buzz/releases/download/stable-2026-12-08-0c28f9c";
const sha = (c) => c.repeat(64);
const commitOf = (c) => c.repeat(40);
const pull = (number, notice = `Change ${number}`) => ({ number, url: `https://github.com/joeyblack4/black4-buzz/pull/${number}`, notice });
const build = (c, changes = []) => ({
  commit: commitOf(c), publishedAt: "2026-12-16T10:00:00Z",
  core: { id: "ai.black4", url: `https://github.com/joeyblack4/black4-buzz/releases/download/staging-${commitOf(c)}/black4-core.json`, sha256: sha(c) },
  changes,
});
const productionFeed = (core = sha("f")) => ({
  core: { id: "ai.black4", url: `${stableRoot}/black4-core.json`, sha256: core },
  subscriptions: { id: "ai.black4.subscriptions", url: `${stableRoot}/black4-local-subscriptions.json`, sha256: sha("e") },
});
// Newest first: 3 is newest, then 2, then 1, then the production build f.
const stagingFeed = () => ({
  production: { sha256: sha("f") },
  builds: [build("3", [pull(330, "Faster Reviews"), pull(329)]), build("2", [pull(329), pull(328, "Tidier Settings")]), build("1", [pull(327)]), build("f", [pull(300)])],
});

/** Stock Core over HTTPS with the given installed Core digest and feeds. */
function memoryStorage(entries = {}) {
  const map = new Map(Object.entries(entries));
  return { getItem: (key) => map.get(key) ?? null, setItem: (key, value) => { map.set(key, String(value)); }, map };
}

function stock({ installed, production = productionFeed(), staging = stagingFeed(), stagingResponse, storage = memoryStorage() } = {}) {
  const asked = [];
  const reviewed = [];
  const checks = stockUpdateChecks({
    storage,
    installer: {
      sources: ["url"],
      getInstallationSource: (id) => id === "ai.black4" ? "url" : "absent",
      getInstallationArtifactHash: () => ({ status: "available", sha256: installed }),
      requestInstall: async (pin) => { reviewed.push(pin); },
    },
    request: async ({ url }) => {
      asked.push(url);
      if (url === PRODUCTION_FEED) return { status: 200, body: JSON.stringify(production) };
      if (url === STAGING_FEED) return stagingResponse ? stagingResponse() : { status: 200, body: JSON.stringify(staging) };
      throw new Error(`unexpected ${url}`);
    },
  });
  return { checks, asked, reviewed, core: () => checks.getSnapshot().candidates.find((c) => c.id === "ai.black4") };
}

test("staging channel: a Core whose digest is a staging build (not production) is offered the newest staging build with what changed", async () => {
  const s = stock({ installed: sha("1") });
  await s.checks.refresh();
  const candidate = s.core();
  assert.equal(candidate.candidateRevision, sha("3"));
  assert.equal(candidate.token, `ai.black4:${sha("3")}`);
  assert.deepEqual(candidate.staging.changes.map((c) => [c.number, c.notice]), [[330, "Faster Reviews"], [329, "Change 329"], [328, "Tidier Settings"]],
    "builds newer than the installed one, newest first, one line per pull request");
  assert.equal(candidate.staging.more, 0);
  assert.equal(candidate.source, undefined, "the pin stays inside the checker");
  assert.equal(s.checks.queueUpdates([candidate.token]), true);
  await settle();
  assert.deepEqual(s.reviewed, [build("3").core], "Update now opens Buzz's review with the staging pin");
});

test("staging channel: the newest staging build installed is current, and production is never offered to it", async () => {
  const s = stock({ installed: sha("3"), production: productionFeed(sha("9")) });
  await s.checks.refresh();
  assert.equal(s.core(), undefined);
});

test("production and unknown digests keep today's production behavior", async () => {
  // On the production build: the staging feed is not even asked.
  const current = stock({ installed: sha("f") });
  await current.checks.refresh();
  assert.equal(current.core(), undefined);
  assert.deepEqual(current.asked, [PRODUCTION_FEED]);
  // An older production build: production is offered, as before, with no staging lines.
  const older = stock({ installed: sha("a") });
  await older.checks.refresh();
  assert.equal(older.core().candidateRevision, sha("f"));
  assert.equal(older.core().staging, undefined);
  // The feed's production digest is never a staging install, even when listed as a build.
  const promoted = stock({ installed: sha("2"), production: productionFeed(sha("9")), staging: { ...stagingFeed(), production: { sha256: sha("2") } } });
  await promoted.checks.refresh();
  assert.equal(promoted.core().candidateRevision, sha("9"));
  assert.equal(promoted.core().staging, undefined);
});

test("a Core this device ever saw as production is never taken for staging, even when the staging feed lists it", async () => {
  // Production named build 2 once (on this device); later the feed lags or a stable release was deleted,
  // so production says 9 and the staging feed lists 2 as a plain staging build.
  const storage = memoryStorage();
  const first = stock({ installed: sha("a"), production: productionFeed(sha("2")), storage });
  await first.checks.refresh();
  assert.deepEqual(JSON.parse(storage.map.get("ai.black4.production-cores")), [sha("2")]);
  const later = stock({ installed: sha("2"), production: productionFeed(sha("9")), storage });
  await later.checks.refresh();
  assert.equal(later.core().candidateRevision, sha("9"), "production is offered, as today");
  assert.equal(later.core().staging, undefined);
  assert.deepEqual(later.asked, [PRODUCTION_FEED], "the staging feed is not even asked");
  // A device that never saw it as production still follows staging.
  const tester = stock({ installed: sha("2"), production: productionFeed(sha("9")) });
  await tester.checks.refresh();
  assert.equal(tester.core().candidateRevision, sha("3"));
});

test("staging feed failure falls back to the production behavior", async () => {
  for (const stagingResponse of [
    () => { throw new Error("offline"); },
    () => ({ status: 404, body: "" }),
    () => ({ status: 200, body: "not json" }),
    () => ({ status: 200, body: JSON.stringify({ builds: [] }) }),
  ]) {
    const s = stock({ installed: sha("1"), stagingResponse });
    await s.checks.refresh();
    assert.equal(s.core().candidateRevision, sha("f"), "the production check still offers production");
    assert.equal(s.core().staging, undefined);
  }
  // No working production feed: staging is not asked at all.
  const s = stock({ installed: sha("1"), production: { core: { id: "ai.black4" } } });
  await s.checks.refresh();
  assert.deepEqual(s.asked, [PRODUCTION_FEED]);
  assert.deepEqual(s.checks.getSnapshot().candidates, []);
});

test("what's new: deduped by pull request, newest first, capped at eight with a count of the rest", () => {
  const builds = [];
  for (let i = 0; i < 6; i++) builds.push(build(String(9 - i), [pull(400 - 2 * i), pull(399 - 2 * i), pull(380)]));
  builds.push(build("1", [pull(1)]));
  const feed = parseStagingFeed(JSON.stringify({ production: null, builds }));
  const standing = stagingStanding({ installed: sha("1"), feed, productionCore: sha("f") });
  assert.equal(standing.newest.core.sha256, sha("9"));
  assert.deepEqual(standing.changes.map((c) => c.number), [400, 399, 380, 398, 397, 396, 395, 394]);
  assert.equal(standing.more, 13 - 8);
  assert.equal(stagingStanding({ installed: sha("0"), feed, productionCore: sha("f") }), null, "unknown digest: not staging");
  assert.equal(stagingStanding({ installed: sha("1"), feed, productionCore: sha("1") }), null, "the production digest: not staging");
  assert.deepEqual(stagingStanding({ installed: sha("9"), feed, productionCore: sha("f") }).changes, [], "newest installed: nothing new");
});

test("the staging feed is validated strictly: off-contract addresses, notices and sizes reject it", () => {
  const ok = stagingFeed();
  assert.ok(parseStagingFeed(JSON.stringify(ok)));
  const coreUrl = (url) => { const feed = stagingFeed(); feed.builds[1].core.url = url; return feed; };
  const asset = `staging-${commitOf("2")}/black4-core.json`;
  const bad = [
    coreUrl(`https://github.com/someone/black4-buzz/releases/download/${asset}`),
    coreUrl(`https://github.com/joeyblack4/other/releases/download/${asset}`),
    coreUrl(`https://example.com/joeyblack4/black4-buzz/releases/download/${asset}`),
    coreUrl(`http://github.com/joeyblack4/black4-buzz/releases/download/${asset}`),
    coreUrl(`https://user@github.com/joeyblack4/black4-buzz/releases/download/${asset}`),
    coreUrl(`https://github.com/joeyblack4/black4-buzz/releases/download/${asset}?x=1`),
    coreUrl(`https://github.com/joeyblack4/black4-buzz/releases/download/${asset}#x`),
    coreUrl(`https://github.com/joeyblack4/black4-buzz/releases/download/staging-${commitOf("3")}/black4-core.json`),
    coreUrl(`https://github.com/joeyblack4/black4-buzz/releases/download/stable-2026-12-08-0c28f9c/black4-core.json`),
    coreUrl(`https://github.com/joeyblack4/black4-buzz/releases/download/staging-${commitOf("2")}/black4-local-subscriptions.json`),
    coreUrl(`https://github.com/joeyblack4/black4-buzz/releases/download/${asset}/extra`),
    (() => { const feed = stagingFeed(); feed.builds[0].changes[0].url = "https://github.com/joeyblack4/black4-buzz/pull/331"; return feed; })(),
    (() => { const feed = stagingFeed(); feed.builds[0].changes[0].url = "https://evil.example/joeyblack4/black4-buzz/pull/330"; return feed; })(),
    (() => { const feed = stagingFeed(); feed.builds[0].changes[0].notice = { html: "<b>x</b>" }; return feed; })(),
    (() => { const feed = stagingFeed(); feed.builds[0].core.sha256 = "A".repeat(64); return feed; })(),
    (() => { const feed = stagingFeed(); feed.builds[0].core.id = "ai.black4.subscriptions"; return feed; })(),
    (() => { const feed = stagingFeed(); feed.production = { sha256: "short" }; return feed; })(),
    { production: null, builds: Array.from({ length: 31 }, () => build("3")) },
  ];
  for (const feed of bad) assert.equal(parseStagingFeed(JSON.stringify(feed)), null, JSON.stringify(feed).slice(0, 200));
  assert.equal(parseStagingFeed(JSON.stringify({ ...ok, padding: "x".repeat(64 * 1024) })), null, "over 64 KB");
  // Notices are plain text on one line, capped.
  const long = stagingFeed();
  long.builds[0].changes[0].notice = `Line one\nline two\t<b>${"x".repeat(400)}`;
  const [first] = parseStagingFeed(JSON.stringify(long)).builds[0].changes;
  assert.ok(first.notice.startsWith("Line one line two <b>"));
  assert.ok(first.notice.length <= 200 && first.notice.endsWith("…"));
});

/** A watch over a staging candidate that a test can swap. */
function stagingCandidate(revision, changes = [pull(330, "Faster Reviews")], more = 0, installed = sha("1")) {
  return { id: "ai.black4", token: `ai.black4:${revision}`, installedRevision: installed, candidateRevision: revision, staging: { changes, more } };
}

test("production notice text and timing are unchanged", async () => {
  const w = world();
  w.watch.start();
  assert.deepEqual(w.shown[0], {
    title: "Update Black 4 Core",
    description: "A new version of Black 4 Core is ready. Update now so you and your team work on the same version. It takes a few seconds.",
    actions: [{ id: "update", label: "Update now", prominent: true }, { id: "later", label: "Later" }],
  });
  assert.equal(w.watch.status().staging, undefined);
  assert.ok(w.values.has(UPDATE_SEEN_KEY), "production keeps its overdue clock on the device");
});

test("staging notice: says a newer staging build is ready, counts the changes, and never turns overdue or touches the production clock", async () => {
  const w = world({ candidate: stagingCandidate(sha("3"), [pull(330), pull(329)], 2) });
  w.watch.start();
  assert.equal(w.shown[0].title, "Staging update ready");
  assert.equal(w.shown[0].description, "A newer staging build of Black 4 Core is ready with 4 changes. See what's new in Black 4 Settings.");
  assert.deepEqual(w.shown[0].actions.map((a) => a.label), ["Update now", "Later"]);
  assert.deepEqual(w.watch.status().staging, { changes: [pull(330), pull(329)], more: 2 });
  assert.equal(w.values.has(UPDATE_SEEN_KEY), false);
  w.later(25 * HOUR);
  assert.equal(w.watch.status().overdue, false);
  assert.equal(w.shown.length, 1, "no urgent replacement");
  await w.close("update");
  assert.deepEqual(w.queued, [[`ai.black4:${sha("3")}`]]);

  const quiet = world({ candidate: stagingCandidate(sha("3"), []) });
  quiet.watch.start();
  assert.equal(quiet.shown[0].description, "A newer staging build of Black 4 Core is ready. Fixes and tidy-up.");
  const one = world({ candidate: stagingCandidate(sha("3"), [pull(330)]) });
  one.watch.start();
  assert.match(one.shown[0].description, /with 1 change\./);
});

test("staging cadence: once closed, the notice comes back only for a newer build, and no sooner than an hour", async () => {
  const w = world({ candidate: stagingCandidate(sha("3")) });
  w.watch.start();
  assert.equal(w.shown.length, 1);
  await w.close("later");
  w.later(5 * HOUR);
  assert.equal(w.shown.length, 1, "the same build is not served again");
  w.publish(stagingCandidate(sha("4")));
  assert.equal(w.shown.length, 2, "a newer build, an hour or more after closing: shown");
  await w.close("later");
  w.later(10 * 60 * 1000);
  w.publish(stagingCandidate(sha("5")));
  assert.equal(w.shown.length, 2, "a newer build within the hour waits");
  w.later(HOUR);
  assert.equal(w.shown.length, 3);
});
