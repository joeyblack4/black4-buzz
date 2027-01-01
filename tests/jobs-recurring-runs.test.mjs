// Recurring Jobs completion clarity, honest run outcomes, and recent run rows:
// obvious human local Last finished (separate from Next run), never implying
// completion/success from scheduled/started/updated times, zero raw IDs, and
// explicit chat-thread cues. Synthetic data only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

const mod = new Function(
  "panelUrlFor",
  [
    "kit/buzz-ui.js",
    ...["home-model", "home-data", "reviews-tab-model", "reports-tab-model", "context-model", "job-edit-model", "job-edit-ui", "job-agent-ui", "job-look-model", "jobs-ui"].map((name) => `src/workspace/${name}.js`),
  ]
    .map((path) => read(path).replace(/^import .*$/gm, "").replace(/^export /gm, ""))
    .concat("return { jobsScreens, jobsSanitizeLine, jobsFormatLocalTime, jobsRunOutcome, jobsListSubtitle, jobsRecurringStatus, jobsRunRowInfo };")
    .join("\n"),
)(({ tab, businessId, params = {} }) => `https://app.black4.ai/buzz-workspace?${new URLSearchParams({ ...params, tab, business: businessId })}`);

const {
  jobsScreens,
  jobsSanitizeLine,
  jobsFormatLocalTime,
  jobsRunOutcome,
  jobsListSubtitle,
  jobsRecurringStatus,
  jobsRunRowInfo,
} = mod;

const NOW = Date.parse("2026-12-14T18:00:00Z");

test("src/workspace/jobs-ui.js strictly obeys Buzz UI kit rules (no homemade UI)", () => {
  const homemade = /\bclassName\s*:|\bstyle\s*:|\b(?:h|createElement)\(\s*["'](?:button|input|select|textarea|style)["']/g;
  const matches = (read("src/workspace/jobs-ui.js") + read("src/workspace/job-edit-ui.js") + read("src/workspace/job-agent-ui.js")).match(homemade) ?? [];
  assert.deepEqual(matches, [], "jobs-ui.js must draw strictly with kit/buzz-ui.js");
});

test("jobsFormatLocalTime formats human dates relative to local calendar day and rejects invalid values", () => {
  const tz = { timeZone: "UTC" };
  assert.match(jobsFormatLocalTime("2026-12-14T15:04:00Z", NOW, tz), /^Today, 3:04\s?PM$/);
  assert.match(jobsFormatLocalTime("2026-12-13T09:15:00Z", NOW, tz), /^Yesterday, 9:15\s?AM$/);
  assert.match(jobsFormatLocalTime("2026-12-15T09:00:00Z", NOW, tz), /^Tomorrow, 9:00\s?AM$/);
  assert.match(jobsFormatLocalTime("2026-12-10T14:30:00Z", NOW, tz), /^Dec 10, 2:30\s?PM$/);
  assert.match(jobsFormatLocalTime("2025-11-02T08:05:00Z", NOW, tz), /^Nov 2, 2025, 8:05\s?AM$/);
  assert.equal(jobsFormatLocalTime(null, NOW, tz), null);
  assert.equal(jobsFormatLocalTime("not-a-date", NOW, tz), null);
});

test("jobsSanitizeLine strips raw internal IDs, UUIDs, and hex hashes from at-a-glance lines", () => {
  assert.equal(
    jobsSanitizeLine("Checked 214 pages (run_id=8f2c19d0, sw_Fictional123, 12345678-1234-1234-1234-123456789abc) and fixed 9 titles."),
    "Checked 214 pages and fixed 9 titles.",
  );
  assert.equal(
    jobsSanitizeLine(`Posted update in #seo-updates ${"a".repeat(64)} rv_98a7bc65`),
    "Posted update in #seo-updates",
  );
  assert.equal(jobsSanitizeLine("run_id=8f2c19d0 sw_Fictional123"), "");
});

test("jobsRunOutcome scopes to the selected business and never implies success for non-completed states", () => {
  const multiBizRun = {
    id: "swr_1",
    state: "partial",
    businesses: [
      { businessId: "biz-cedar", decision: "run", outcome: "done", skipReason: null },
      { businessId: "biz-harbor", decision: "run", outcome: "failed", skipReason: null },
      { businessId: "biz-maple", decision: "skip", outcome: null, skipReason: "skills_off" },
    ],
  };
  assert.equal(jobsRunOutcome(multiBizRun, "biz-cedar").label, "Partly completed");
  assert.equal(jobsRunOutcome(multiBizRun, "biz-harbor").label, "Failed");
  assert.equal(jobsRunOutcome(multiBizRun, "biz-harbor").completed, false);
  assert.equal(jobsRunOutcome(multiBizRun, "biz-maple").label, "Skipped (a skill it needs is off)");
  assert.equal(jobsRunOutcome(multiBizRun, "biz-maple").completed, false);

  const noAction = { id: "swr_2", state: "succeeded", businesses: [{ businessId: "biz-cedar", decision: "run", outcome: "no_action" }] };
  assert.equal(jobsRunOutcome(noAction, "biz-cedar").label, "Completed · nothing needed");
  assert.equal(jobsRunOutcome(noAction, "biz-cedar").succeeded, true);

  const running = { id: "swr_3", state: "running", businesses: [] };
  assert.equal(jobsRunOutcome(running, "biz-cedar").completed, false);
  assert.equal(jobsRunOutcome({ id: "swr_4", state: "expired" }, "biz-cedar").failed, true);
});

test("jobsListSubtitle treats lastResult.at honestly as a start time unless finishedAt is present", () => {
  // get_goals_and_jobs returns lastResult.at = started_at (not finished_at): must say "started ...", never "Done 9 h ago" or "Finished 9 h ago"
  const doneStartOnly = jobsListSubtitle(
    { id: "sw_1", kind: "recurring", status: "active", lastResult: { state: "done", at: "2026-12-14T09:00:00Z", agent: "Cedar SEO" } },
    NOW,
    { label: "#seo-updates" },
  );
  assert.equal(doneStartOnly, "Ran 9 hours ago");
  assert.doesNotMatch(doneStartOnly, /Done|Finished|Completed/);

  const unknownState = jobsListSubtitle(
    { id: "sw_u", kind: "recurring", status: "active", lastResult: { state: "unknown", at: "2026-12-14T15:00:00Z" } },
    NOW,
  );
  assert.equal(unknownState, "Started 3 hours ago, result not known");
  assert.doesNotMatch(unknownState, /Finished/);

  const failedStartOnly = jobsListSubtitle(
    { id: "sw_f", kind: "recurring", status: "active", lastResult: { state: "failed", at: "2026-12-14T16:00:00Z", agent: "Cedar Ops" } },
    NOW,
  );
  assert.equal(failedStartOnly, "Last run failed 2 hours ago");

  const withExplicitFinishedAt = jobsListSubtitle(
    { id: "sw_fin", kind: "recurring", status: "active", lastResult: { state: "done", at: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T12:00:00Z", agent: "Cedar SEO" } },
    NOW,
  );
  assert.equal(withExplicitFinishedAt, "Ran 6 hours ago");

  assert.equal(jobsListSubtitle({ id: "sw_none", kind: "recurring", status: "active", lastResult: null }, NOW), "Open it to see past runs");
  assert.equal(jobsListSubtitle({ id: "sw_paused", kind: "recurring", status: "paused", lastResult: null }, NOW), "Open it to see past runs");
});

test("jobsRecurringStatus shows obvious Last finished separate from Next run and NEVER implies success or absolute absence", () => {
  const tz = { timeZone: "UTC" };

  // 1. Happy path: completed run with real finishedAt + separate Next run
  const happy = jobsRecurringStatus(
    { id: "sw_1", kind: "recurring", status: "active", health: "on_time", updatedAt: "2026-12-14T17:55:00Z" },
    { scheduleText: "Every day at 9:00 AM", nextSlotAt: "2026-12-15T09:00:00Z", lastRun: { id: "r1", state: "succeeded", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:04:00Z" } },
    [{ id: "r1", state: "succeeded", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:04:00Z", summary: "Audited 18 campaigns (run_id=abc12345).", businesses: [{ businessId: "biz-cedar", decision: "run", outcome: "done" }] }],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.match(happy.lastFinished.value, /^Today, 9:04\s?AM$/);
  assert.match(happy.lastFinished.description, /^9 hours ago$/, "what it did is the latest run's own line, not said twice");
  assert.doesNotMatch(happy.lastFinished.description, /run_id/);
  assert.equal(happy.latestAttempt, null);
  assert.match(happy.nextRun.value, /^Tomorrow, 9:00\s?AM$/);
  assert.equal(happy.nextRun.description, "Every day at 9:00 AM");

  // 2. Scheduled + updatedAt ONLY (no runs): must say Not yet, never use updatedAt or slotAt!
  const neverRan = jobsRecurringStatus(
    { id: "sw_2", kind: "recurring", status: "active", health: "never_run", updatedAt: "2026-12-14T17:00:00Z" },
    { scheduleText: "Every Monday at 9:00 AM", slotAt: "2026-12-14T09:00:00Z", nextSlotAt: "2026-12-21T09:00:00Z", lastRun: null },
    [],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(neverRan.lastFinished.value, "Not yet");
  assert.doesNotMatch(neverRan.lastFinished.description, /Today|Dec 14|Completed|Done/);
  assert.match(neverRan.nextRun.value, /^Dec 21, 9:00\s?AM$/);

  // 3. Started ONLY (finishedAt: null): must NEVER show startedAt as Last finished!
  const startedOnly = jobsRecurringStatus(
    { id: "sw_3", kind: "recurring", status: "active", health: "on_time" },
    { scheduleText: "Every day", nextSlotAt: "2026-12-15T09:00:00Z", lastRun: { id: "r2", state: "succeeded", startedAt: "2026-12-14T09:00:00Z", finishedAt: null } },
    [{ id: "r2", state: "succeeded", startedAt: "2026-12-14T09:00:00Z", finishedAt: null }],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(startedOnly.lastFinished.value, "Time not recorded");
  assert.match(startedOnly.lastFinished.description, /Started Today, 9:00\s?AM/);

  // 4. get_goals_and_jobs lastResult.at (which is started_at) without full runs: must NEVER claim finished time or absolute absence!
  const summaryOnlyFailed = jobsRecurringStatus(
    { id: "sw_4", kind: "recurring", status: "active", health: "failing", lastResult: { state: "failed", at: "2026-12-14T09:00:00Z", agent: "Cedar SEO" } },
    null,
    [],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(summaryOnlyFailed.lastFinished.value, "Not in latest run");
  assert.equal(summaryOnlyFailed.lastFinished.alert, true);
  assert.match(summaryOnlyFailed.lastFinished.description, /Failed · Started Today, 9:00\s?AM · Earlier runs not loaded/);
  assert.doesNotMatch(summaryOnlyFailed.lastFinished.value + summaryOnlyFailed.lastFinished.description, /None recorded|No completed run recorded/);

  // 4b. Full history (< 20 runs) with only failed runs -> honest "None yet" (never absolute "None recorded")
  const shortFailedOnly = jobsRecurringStatus(
    { id: "sw_4b", kind: "recurring", status: "active", health: "failing" },
    { scheduleText: "Every hour", nextSlotAt: "2026-12-14T19:00:00Z" },
    [
      { id: "r-f1", state: "failed", startedAt: "2026-12-14T16:00:00Z", finishedAt: "2026-12-14T16:01:00Z", summary: "API timeout" },
      { id: "r-f2", state: "skipped", startedAt: "2026-12-14T15:00:00Z", finishedAt: "2026-12-14T15:00:05Z", skipReason: "skills_off" },
    ],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(shortFailedOnly.lastFinished.value, "None yet");
  assert.match(shortFailedOnly.lastFinished.description, /^Failed · Ended/);

  // 4c. 20-run capped window with no completed runs -> MUST qualify as recent runs, NEVER say "None recorded" or "None yet"!
  const twentyFailed = Array.from({ length: 20 }, (_, i) => ({
    id: `r-cap-${i}`,
    state: "failed",
    startedAt: new Date(NOW - (i + 1) * 3600000).toISOString(),
    finishedAt: new Date(NOW - (i + 1) * 3600000 + 60000).toISOString(),
    summary: "Rate limit exceeded",
  }));
  const cappedWindow = jobsRecurringStatus(
    { id: "sw_4c", kind: "recurring", status: "active", health: "failing" },
    { scheduleText: "Every hour", nextSlotAt: "2026-12-14T19:00:00Z" },
    twentyFailed,
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(cappedWindow.lastFinished.value, "None in recent runs");
  assert.match(cappedWindow.lastFinished.description, /No completed run in the last 20 runs/);
  assert.doesNotMatch(cappedWindow.lastFinished.value + cappedWindow.lastFinished.description, /None recorded|None yet|No completed run yet/);

  // 4d. 20-run capped window where newest is running and other 19 failed -> still scopes to last 20 runs!
  const cappedRunning = jobsRecurringStatus(
    { id: "sw_4d", kind: "recurring", status: "active", health: "running" },
    { scheduleText: "Every hour", nextSlotAt: "2026-12-14T19:00:00Z" },
    [{ id: "r-now", state: "running", startedAt: "2026-12-14T17:55:00Z", finishedAt: null }, ...twentyFailed.slice(0, 19)],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(cappedRunning.lastFinished.value, "In progress");
  assert.match(cappedRunning.lastFinished.description, /No completed run in the last 20 runs/);

  // 5. Latest run FAILED while an earlier run succeeded -> shows BOTH Latest run (Failed) AND Last finished (Yesterday)!
  const failedAfterOk = jobsRecurringStatus(
    { id: "sw_5", kind: "recurring", status: "active", health: "failing" },
    { scheduleText: "Every day", nextSlotAt: "2026-12-15T09:00:00Z" },
    [
      { id: "r-fail", state: "failed", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:02:00Z", summary: "API timeout" },
      { id: "r-ok", state: "succeeded", startedAt: "2026-12-13T09:00:00Z", finishedAt: "2026-12-13T09:05:00Z", summary: "Synced all SKUs." },
    ],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.equal(failedAfterOk.latestAttempt.title, "Latest run");
  assert.equal(failedAfterOk.latestAttempt.value, "Failed");
  assert.equal(failedAfterOk.latestAttempt.alert, true);
  assert.match(failedAfterOk.lastFinished.value, /^Yesterday, 9:05\s?AM$/);
  assert.equal(failedAfterOk.lastFinished.description, "1 day ago");

  // 6. Paused job with past completion
  const paused = jobsRecurringStatus(
    { id: "sw_6", kind: "recurring", status: "paused", health: "paused" },
    { scheduleText: "Every Monday", nextSlotAt: null, lastRun: { id: "r-prev", state: "succeeded", startedAt: "2026-12-10T09:00:00Z", finishedAt: "2026-12-10T09:04:00Z" } },
    [],
    "biz-cedar",
    NOW,
    tz,
  );
  assert.match(paused.lastFinished.value, /^Dec 10, 9:04\s?AM$/);
  assert.equal(paused.nextRun.value, "Paused");
});

test("jobsRunRowInfo omits raw model/run IDs and never says the same thing twice", () => {
  const tz = { timeZone: "UTC" };

  // No summary, has raw model ID -> must show readable outcome, NOT model ID
  const noSummary = jobsRunRowInfo(
    { id: "swr_9999", state: "succeeded", model: "claude-opus-4-6", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:03:00Z", summary: "", threads: [] },
    "biz-cedar",
    NOW,
    { agentName: "Cedar SEO", canOpenThread: true, timeZone: tz.timeZone },
  );
  assert.equal(noSummary.title, "Completed");
  assert.doesNotMatch(noSummary.subtitle, /claude-opus|swr_9999/);
  assert.match(noSummary.subtitle, /^Finished Today, 9:03\s?AM$/);
  assert.deepEqual(noSummary.chips, [], "nothing said twice");

  // A failed run with a note carries one chip; without one, its title already says so.
  const failed = (summary) => jobsRunRowInfo({ id: "swr_1", state: "failed", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:01:00Z", summary }, "biz-cedar", NOW, tz);
  assert.deepEqual(failed("Could not reach the till.").chips.map((c) => c.label), ["Failed"]);
  assert.equal(failed("").title, "Failed");
  assert.deepEqual(failed("").chips, []);
  const noted = jobsRunRowInfo({ id: "swr_1001", state: "succeeded", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:05:00Z",
    summary: "## Weekly result\n\nChecked 120 pages.\n\n- Fixed 4 broken links\n- run_id=deadbeef" }, "biz-cedar", NOW, tz);
  assert.equal(noted.title, "Checked 120 pages.");
  assert.equal(noted.hasMore, true);
});

test("compact and wide recurring job views show Last finished, Next run, clean run rows, Markdown detail, direct chat thread opens, filters, and Back", () => {
  const rootA = "a".repeat(64);
  const rootB = "b".repeat(64);
  const jobRec = { id: "sw_rec", name: "Daily SEO watch", kind: "recurring", status: "active", health: "on_time", goalPaths: [], skills: [] };
  const jobProj = { id: "sw_proj", name: "Checkout polish", kind: "project", status: "active", health: "on_time", goalPaths: [], skills: [] };
  const fullDetail = {
    job: {
      ...jobRec,
      scheduleText: "Every day at 9:00 AM",
      nextSlotAt: "2026-12-15T09:00:00Z",
      lastRun: { id: "swr_1", state: "succeeded", startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:04:00Z", agent: "Cedar SEO", model: "claude-opus-4-6" },
    },
    links: [],
    threads: [],
    updates: [],
    runs: [
      {
        id: "swr_1", state: "succeeded", agent: "Cedar SEO", model: "claude-opus-4-6",
        startedAt: "2026-12-14T09:00:00Z", finishedAt: "2026-12-14T09:04:00Z",
        summary: `## Daily audit\n\nChecked 90 pages and flagged 2 redirects (sw_Fictional123).\n\n- Detail bullet 1\n- buzz://message?channel=ch-seo&id=${rootA}`,
        businesses: [{ businessId: "biz-cedar", decision: "run", outcome: "done", reviewIds: [] }],
      },
      {
        id: "swr_2", state: "succeeded", agent: "Cedar SEO", model: "gpt-5.4",
        startedAt: "2026-12-13T09:00:00Z", finishedAt: "2026-12-13T09:02:00Z",
        summary: `Posted clean report buzz://message?channel=ch-seo&id=${rootB}`,
        businesses: [{ businessId: "biz-cedar", decision: "run", outcome: "no_action", reviewIds: [] }],
      },
      {
        id: "swr_3", state: "failed", agent: "Cedar SEO", model: "gpt-5.4",
        startedAt: "2026-12-12T09:00:00Z", finishedAt: "2026-12-12T09:01:00Z",
        summary: "",
        businesses: [{ businessId: "biz-cedar", decision: "run", outcome: "failed", reviewIds: [] }],
      },
    ],
  };

  for (const compact of [true, false]) {
    const openedThreads = [];
    const markdownRendered = [];
    const slots = new Map();
    let slot = null, at = 0;
    const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
    const h = (type, props, ...kids) => ({ type, props: { ...props, ...(kids.length ? { children: kids } : {}) } });
    const React = {
      createElement: h, Fragment: "fragment", Component: class {},
      useState: (v) => { const [mine, i] = cell(() => (typeof v === "function" ? v() : v)); return [mine.get(i), (next) => mine.set(i, typeof next === "function" ? next(mine.get(i)) : next)]; },
      useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
      useEffect: (fn) => { cell(() => { fn(); return true; }); },
      useCallback: (fn) => fn, useMemo: (fn) => fn(), useLayoutEffect() {}, useId: () => "id",
    };
    const none = () => () => {}, done = async () => {};
    const work = {
      subscribe: none,
      goals: () => ({ data: { goals: [], unlinkedJobs: [jobRec, jobProj] } }),
      skills: () => ({ data: null }),
      agents: () => ({ data: null }),
      job: (_, id) => ({ data: id === "sw_rec" ? fullDetail : null, loading: false }),
      loadGoals: done, loadSkills: done, loadJob: done, loadAgents: done,
    };
    const session = { channels: { get: (id) => (id === "ch-seo" ? { id: "ch-seo", name: "seo-updates" } : null) } };
    const Markdown = ({ content }) => { markdownRendered.push(content); return h("div", { "data-md": true }, content); };
    const { JobsView } = jobsScreens(React, work, {
      now: () => NOW,
      Markdown,
      openChannelBesidePanel: async (req) => { openedThreads.push(req); return { ok: true }; },
      reviewsStore: { subscribe: none, load: done, stateOf: () => ({ loaded: true, reviews: [] }) },
    });
    const expand = (node, path) => {
      if (Array.isArray(node)) return node.map((kid, i) => expand(kid, `${path}/${kid?.props?.key ?? i}`));
      if (!node || typeof node !== "object") return node;
      if (typeof node.type !== "function") return { type: node.type, props: node.props, children: expand([node.props.children].flat(), path) };
      const key = `${path}:${node.type.name}`, held = [slot, at];
      if (!slots.has(key)) slots.set(key, new Map());
      slot = slots.get(key); at = 0;
      let drawn;
      try { drawn = node.type(node.props); } finally { [slot, at] = held; }
      return expand(drawn, key);
    };
    const textOf = (n) => Array.isArray(n) ? n.map(textOf).join(" ") : n && typeof n === "object" ? textOf(n.children) : (n == null || typeof n === "boolean") ? "" : String(n);
    const words = (n) => textOf(n).replace(/\s+/g, " ").trim();
    const buttons = (n) => Array.isArray(n) ? n.flatMap(buttons) : !n || typeof n !== "object" ? [] : [...(n.type === "button" ? [n] : []), ...buttons(n.children)];
    const jobState = {};
    const draw = (path = "root") => expand(h(JobsView, { businessId: "biz-cedar", params: { job: "sw_rec" }, compact, session, jobState, openTab() {} }), path);

    let tree = draw();
    const out = words(tree);
    assert.match(out, /Last finished/, `${compact ? "compact" : "wide"} shows Last finished`);
    assert.match(out, /Next run/, `${compact ? "compact" : "wide"} shows Next run separately`);
    assert.match(out, /Every day at 9:00 AM/);
    assert.doesNotMatch(out, /claude-opus-4-6|gpt-5\.4|sw_Fictional123|swr_1|swr_2/, "zero raw model or internal IDs in collapsed view");
    assert.match(out, /Latest result Checked 90 pages/, "one run shows");
    const fold = buttons(tree).find((b) => /^History \(2\)$/.test(words(b)));
    assert.ok(fold, "the rest fold");
    fold.props.onClick();
    tree = draw();
    const unfolded = words(tree);
    assert.doesNotMatch(unfolded, /claude-opus-4-6|gpt-5\.4|sw_Fictional123|swr_1|swr_2/, "no raw IDs in the folded runs either");
    assert.match(unfolded, /Failed/, "failed run row shows readable Failed outcome without raw model ID");
    assert.match(unfolded, /Posted clean report Finished/, "a raw conversation link is not read out");

    // Clicking the multi-line Markdown run expands full Markdown via Buzz's Markdown helper and shows Open chat in #seo-updates
    const mdRowBtn = buttons(tree).find((b) => words(b).includes("Checked 90 pages"));
    assert.ok(mdRowBtn);
    mdRowBtn.props.onClick();
    tree = draw();
    assert.ok(markdownRendered.some((m) => m.includes("Detail bullet 1")), "expanded run renders full Markdown");
    assert.match(words(tree), /Open the conversation in #seo-updates/);

    // A one-line result unfolds the same way, and the conversation it names is a row inside.
    const named = () => buttons(draw()).filter((b) => words(b).startsWith("Open the conversation in #seo-updates"));
    const before = openedThreads.length;
    buttons(tree).filter((b) => words(b).includes("Posted clean report Finished")).at(-1).props.onClick();
    assert.equal(openedThreads.length, before, "a result row never jumps away");
    named().at(-1).props.onClick();
    assert.equal(openedThreads.at(-1)?.channelId, "ch-seo");
    assert.equal(openedThreads.at(-1)?.messageId, rootB);
    assert.equal(openedThreads.at(-1)?.jobThread, true);
    assert.equal(jobState.talk.jobId, "sw_rec");
    assert.ok(jobState.talk.expandedRun);
    draw("back");
    assert.match(words(draw("back")), /Open the conversation in #seo-updates/);

    // The completion may fall outside the five or ten visible rows.
    const savedRuns = fullDetail.runs;
    const savedLast = fullDetail.job.lastRun;
    const failures = Array.from({ length: 20 }, (_, n) => ({ id: "attempt" + n, state: "failed",
      finishedAt: "2026-12-14T13:00:00Z" }));
    fullDetail.job.lastRun = failures[0];
    fullDetail.runs = [...failures.slice(0, 12), { ...savedRuns[0], summary: "Older successful run" }];
    assert.match(words(draw()), /Last finished [^.]{4,20} 9 hours ago/);
    fullDetail.runs = failures;
    assert.match(words(draw()), /No completed run in the last 20 runs/);
    fullDetail.runs = savedRuns;
    fullDetail.job.lastRun = savedLast;
    tree = draw();

    // In compact mode, Back returns to the Jobs list with filters working!
    if (compact) {
      const backBtn = buttons(tree).find((b) => words(b) === "All jobs");
      assert.ok(backBtn, "a labelled way back in compact mode");
      backBtn.props.onClick();
      tree = draw();
      assert.match(words(tree), /All On-demand · 1 Recurring · 1.*Checkout polish.*Daily SEO watch/);
    }
  }
});

test("JobsView: list visit stays unselected on expand with Choose a job while explicit selection carries job and filters", () => {
  const jobLateRec = {
    id: "sw_late", name: "Daily inventory check", kind: "recurring", status: "active", health: "late",
    summary: "Flags low stock SKUs.", goalPaths: [], skills: [], threadCount: 0,
  };
  const jobOkRec = {
    id: "sw_ok", name: "Weekly SEO sweep", kind: "recurring", status: "active", health: "on_time",
    summary: "Checks titles and broken links.", goalPaths: [], skills: [], threadCount: 0,
  };
  const jobProj = {
    id: "sw_proj", name: "Spring launch pages", kind: "project", status: "active", health: "on_time",
    summary: "Build campaign landing pages.", goalPaths: [], skills: [], threadCount: 0,
  };
  const details = {
    sw_late: { job: jobLateRec, links: [], threads: [], updates: [], runs: [] },
    sw_ok: { job: jobOkRec, links: [], threads: [], updates: [], runs: [] },
    sw_proj: { job: jobProj, links: [], threads: [], updates: [], runs: [] },
  };

  function mount({ businessId, params = {}, compact = true }) {
    const slots = new Map();
    const kept = [];
    let cmds = null;
    let slot = null, at = 0;
    const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
    const h = (type, props, ...kids) => ({ type, props: { ...props, ...(kids.length ? { children: kids } : {}) } });
    const React = {
      createElement: h, Fragment: "fragment", Component: class {},
      useState: (v) => { const [mine, i] = cell(() => (typeof v === "function" ? v() : v)); return [mine.get(i), (next) => mine.set(i, typeof next === "function" ? next(mine.get(i)) : next)]; },
      useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
      useEffect: (fn) => { cell(() => { fn(); return true; }); },
      useCallback: (fn) => fn, useMemo: (fn) => fn(), useLayoutEffect() {}, useId: () => "id",
    };
    const none = () => () => {}, done = async () => {};
    const work = {
      subscribe: none,
      goals: () => ({ data: { goals: [], unlinkedJobs: [jobLateRec, jobOkRec, jobProj] } }),
      skills: () => ({ data: null }),
      agents: () => ({ data: null }),
      job: (_, id) => ({ data: details[id] ?? null, loading: false }),
      loadGoals: done, loadSkills: done, loadJob: done, loadAgents: done,
    };
    const { JobsView } = jobsScreens(React, work, {
      now: () => NOW,
      keepPanel: (url) => kept.push(url),
      reviewsStore: { subscribe: none, load: done, stateOf: () => ({ loaded: true, reviews: [] }) },
    });
    const expand = (node, path) => {
      if (Array.isArray(node)) return node.map((kid, i) => expand(kid, `${path}/${kid?.props?.key ?? i}`));
      if (!node || typeof node !== "object") return node;
      if (typeof node.type !== "function") return { type: node.type, props: node.props, children: expand([node.props.children].flat(), path) };
      const key = `${path}:${node.type.name}`, held = [slot, at];
      if (!slots.has(key)) slots.set(key, new Map());
      slot = slots.get(key); at = 0;
      let drawn;
      try { drawn = node.type(node.props); } finally { [slot, at] = held; }
      return expand(drawn, key);
    };
    const textOf = (n) => Array.isArray(n) ? n.map(textOf).join(" ") : n && typeof n === "object" ? textOf(n.children) : (n == null || typeof n === "boolean") ? "" : String(n);
    const words = (n) => textOf(n).replace(/\s+/g, " ").trim();
    const buttons = (n) => Array.isArray(n) ? n.flatMap(buttons) : !n || typeof n !== "object" ? [] : [...(n.type === "button" ? [n] : []), ...buttons(n.children)];
    const draw = () => expand(h(JobsView, { businessId, params, compact, openTab() {}, registerCommands: (c) => { cmds = c; } }), "root");
    return { draw, words, buttons, kept, getParams: () => cmds?.getParams?.() };
  }

  const biz = `biz-expand-${Math.random()}`;

  // 1) Compact list visit + filters -> Expand stays unselected with "Choose a job" and keeps filters
  const compactList = mount({ businessId: biz, params: { view: "list" }, compact: true });
  let tree = compactList.draw();
  compactList.buttons(tree).find((b) => compactList.words(b).startsWith("Recurring")).props.onClick();
  tree = compactList.draw();
  const expandedListParams = compactList.getParams();
  assert.deepEqual(expandedListParams, { view: "list", type: "recurring" });

  const wideFromList = mount({ businessId: biz, params: expandedListParams, compact: false });
  tree = wideFromList.draw();
  const wideListOut = wideFromList.words(tree);
  assert.match(wideListOut, /Choose a job/, "wide list visit shows Choose a job empty state");
  assert.match(wideListOut, /Daily inventory check.*Weekly SEO sweep/, "the tab's jobs are in the left list");
  assert.doesNotMatch(wideListOut, /Spring launch pages/, "the tab carries across Expand");
  assert.doesNotMatch(wideListOut, /Last finished|Next run|Recent runs/, "does NOT silently open first job's detail");
  assert.deepEqual(wideFromList.getParams(), { view: "list", type: "recurring" });

  // 2) Explicit selection in compact mode carries BOTH the job and active filters across Expand
  const compactPick = mount({ businessId: biz, params: { view: "list" }, compact: true });
  tree = compactPick.draw();
  compactPick.buttons(tree).find((b) => compactPick.words(b).startsWith("Recurring")).props.onClick();
  tree = compactPick.draw();
  compactPick.buttons(tree).find((b) => compactPick.words(b).includes("Weekly SEO sweep")).props.onClick();
  tree = compactPick.draw();
  const pickedParams = compactPick.getParams();
  assert.deepEqual(pickedParams, { job: "sw_ok", type: "recurring" });
  assert.match(compactPick.kept.at(-1), /job=sw_ok/, "keepPanel stores explicit job");
  assert.match(compactPick.kept.at(-1), /type=recurring/, "keepPanel preserves filter");

  const widePicked = mount({ businessId: biz, params: pickedParams, compact: false });
  tree = widePicked.draw();
  const widePickedOut = widePicked.words(tree);
  assert.doesNotMatch(widePickedOut, /Choose a job/, "explicitly picked job opens its details");
  assert.match(widePickedOut, /Last finished|Next run/, "JobDetail renders for explicitly selected job");
  assert.doesNotMatch(widePickedOut, /Spring launch pages/, "Recurring filter still applied on wide view");
  assert.deepEqual(widePicked.getParams(), { job: "sw_ok", type: "recurring" });

  // 3) Context -> Jobs link ({ view: "list" }) stays unselected even after sw_ok was remembered!
  const wideFromContext = mount({ businessId: biz, params: { view: "list" }, compact: false });
  tree = wideFromContext.draw();
  const ctxOut = wideFromContext.words(tree);
  assert.match(ctxOut, /Choose a job/, "Context -> Jobs list visit stays unselected despite remembered job");
  assert.match(ctxOut, /Daily inventory check.*Spring launch pages.*Weekly SEO sweep/, "all jobs listed cleanly");
  assert.doesNotMatch(ctxOut, /Last finished|Next run/, "remembered job is NOT silently opened on a list visit");
  assert.deepEqual(wideFromContext.getParams(), { view: "list" });

  // 4) Clicking a job from unselected wide view selects it and carries it to side panel
  wideFromContext.buttons(tree).find((b) => wideFromContext.words(b).includes("Spring launch pages")).props.onClick();
  tree = wideFromContext.draw();
  assert.doesNotMatch(wideFromContext.words(tree), /Choose a job/);
  assert.deepEqual(wideFromContext.getParams(), { job: "sw_proj" });
});

test("a deadline is not a scheduled slot, and missing detail says nothing about a schedule", () => {
  const status = (full, loading = false) => jobsRecurringStatus({ status: "active", kind: "recurring" },
    full, [], "biz", NOW, { timeZone: "UTC", loading }).nextRun;
  const due = status({ nextSlotAt: null, dueBy: "2026-12-14T20:00:00Z" });
  assert.equal(due.title, "Due by");
  assert.match(due.value, /^Today, 8:00\s?PM$/);
  assert.doesNotMatch(due.description ?? "", /Scheduled run/);
  assert.equal(status(null, true).value, "Loading…");
  assert.equal(status(null).value, "Unavailable");
  assert.equal(status({ schedule: null, nextSlotAt: null }).value, "No schedule");
  assert.equal(status({ scheduleText: "Every Monday" }).title, "Schedule");
});
