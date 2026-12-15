// Jobs for a person with many of them: the same filters in every business,
// and agents' long notes as one line each, in full when asked. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { jobsFilterCounts, jobsFilterFrom, jobsNoteLine, jobsSanitizeLine, jobsScheduleWords, jobsWithoutIds } from "../plugins/black4/plugin.js";

const { jobsScreens, workResultText, reviewsTabStore, reportsStore } = new Function(["kit/buzz-ui.js", ...["home-model", "home-data", "reviews-tab-model", "reports-tab-model", "context-model", "reviews-tab-data", "reports-tab-data", "jobs-ui", "part"].map((name) => `src/workspace/${name}.js`)]
  .map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).concat("return { jobsScreens, workResultText, reviewsTabStore, reportsStore };").join("\n"))();
const job = (id, kind, extra = {}) => ({ id, name: `Job ${id}`, kind, status: "active", health: "on_time", goalPaths: [], skills: [], ...extra });
const NOTE = "## Weekly sweep result\n\n**Done:** checked 214 pages and fixed 9 titles. Two pages still return 404 after the redirect rule `/breads/*` was removed.\n\n- run_id=8f2c19d0";

test("filter counts: how many jobs of each type", () => {
  const jobs = [job("a", "project"), job("b", "recurring", { health: "late" }), job("c", "recurring", { status: "paused" })];
  assert.deepEqual(jobsFilterCounts(jobs), { all: 3, projects: 1, recurring: 2 });
  assert.deepEqual(jobsFilterCounts([]), { all: 0, projects: 0, recurring: 0 });
});

test("a filter remembered from an earlier version never hides jobs", () => {
  assert.deepEqual(jobsFilterFrom(null), { type: "all" });
  assert.deepEqual(jobsFilterFrom({ filter: "attention" }), { type: "all" });
  assert.deepEqual(jobsFilterFrom({ filter: "projects" }), { type: "projects" });
  assert.deepEqual(jobsFilterFrom({ type: "recurring", state: "paused" }), { type: "recurring" }, "a status filter has no control any more, so it can't apply unseen");
  assert.deepEqual(jobsFilterFrom({ type: "nonsense", state: 4 }), { type: "all" });
});

test("a note's line is plain words; `more` says when there is something left to open", () => {
  assert.deepEqual(jobsNoteLine(NOTE), { line: "Done: checked 214 pages and fixed 9 titles.", more: true });
  assert.deepEqual(jobsNoteLine("Titles drafted."), { line: "Titles drafted.", more: false });
  assert.deepEqual(jobsNoteLine("## Only a heading"), { line: "Only a heading", more: true });
  assert.equal(jobsNoteLine("Moved to v2.1 on example.com today. Next: Friday.").line, "Moved to v2.1 on example.com today.", "a dot inside a word ends nothing");
  assert.equal(jobsNoteLine("- see [the plan](https://example.com/plan)").line, "see the plan");
  assert.deepEqual(jobsNoteLine(null), { line: "", more: false });
  const long = jobsNoteLine("word ".repeat(80), 60);
  assert.ok(long.line.length <= 60 && long.line.endsWith("…") && long.more);
});

// The Jobs screen over a store that already has its answers. `draw` renders it whole, keeping each component's state.
function screen(jobs, { details = {}, reviews = [], compact = true, params = {}, businessId = `biz-${Math.random()}`, helpers = {}, session = null, recordActivity } = {}) {
  const slots = new Map();
  let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const h = (type, props, ...kids) => ({ type, props: { ...props, ...(kids.length ? { children: kids } : {}) } });
  const React = { createElement: h, Fragment: "fragment", Component: class {},
    useState: (v) => { const [mine, i] = cell(() => (typeof v === "function" ? v() : v)); return [mine.get(i), (next) => mine.set(i, typeof next === "function" ? next(mine.get(i)) : next)]; },
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
    useEffect: (fn) => { cell(() => { fn(); return true; }); },
    useCallback: (fn) => fn, useMemo: (fn) => fn(), useLayoutEffect() {}, useId: () => "id" };
  const none = () => () => {}, done = async () => {};
  const work = { subscribe: none, recordActivity, goals: () => ({ data: { goals: [], unlinkedJobs: jobs } }), skills: () => ({ data: null }), agents: () => ({ data: null }),
    job: (_, id) => ({ data: details[id] ?? null }), loadGoals: done, loadSkills: done, loadJob: done, loadAgents: done };
  const opened = [];
  const { JobsView } = jobsScreens(React, work, { reviewsStore: { subscribe: none, load: done, stateOf: () => ({ loaded: true, reviews }) }, openCoreReview: (url, id) => opened.push(id), ...helpers });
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
  const draw = () => expand(h(JobsView, { businessId, params, compact, session, openTab() {} }), "root");
  return { draw, opened };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : node === null || node === undefined || node === false || node === true ? "" : String(node);
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const buttons = (node) => Array.isArray(node) ? node.flatMap(buttons) : !node || typeof node !== "object" ? [] : [...(node.type === "button" ? [node] : []), ...buttons(node.children)];
const press = (node, name) => { const hit = buttons(node).find((button) => words(button).startsWith(name)); assert.ok(hit, `a "${name}" button`); hit.props.onClick(); };

for (const compact of [true, false]) {
  const place = compact ? "side panel" : "full page";
  const tabs = (view) => buttons(view.draw()).map(words).filter((name) => /^(All|Ongoing|Recurring)$/.test(name));
  test(`${place}: a business with one job has the same tabs as one with every kind`, () => {
    for (const jobs of [[job("a", "recurring")], [job("a", "recurring", { health: "late" }), job("b", "project"), job("c", "recurring", { status: "paused" })]]) {
      assert.deepEqual(tabs(screen(jobs, { compact })), ["All", "Ongoing", "Recurring"]);
    }
  });

  test(`${place}: what needs a person comes first, what's over is folded, and nothing is lost`, () => {
    const view = screen([job("ok", "recurring"), job("over", "project", { status: "done", health: "done" }), job("late", "recurring", { health: "late" }), job("open", "project"), job("rest", "recurring", { status: "paused", health: "paused" })], { compact });
    const now = words(view.draw());
    assert.match(now, /Needs attention 1 Job late.*Ongoing Job open.*Recurring Job ok.*Paused and finished \(2\)/);
    assert.doesNotMatch(now, /Job over|Job rest/, "folded");
    press(view.draw(), "Paused and finished (2)");
    assert.match(words(view.draw()), /Paused and finished \(2\).*Job (over|rest).*Job (over|rest)/);
  });

  test(`${place}: a tab shows only its kind, and an empty one says so with a way back`, () => {
    const view = screen([job("a", "recurring", { health: "late" }), job("c", "recurring")], { compact });
    press(view.draw(), "Ongoing");
    const now = words(view.draw());
    assert.doesNotMatch(now, /Job a|Job c/);
    assert.match(now, /No ongoing jobs/);
    press(view.draw(), "Show all jobs");
    assert.match(words(view.draw()), /Job a.*Job c/);
  });
}

test("a job's long notes are one line each until opened, and its reviews are named in one place", () => {
  const sweep = job("a", "recurring");
  const review = (id, title, pendingDecisions, pendingExecution) => ({ id, title, pendingDecisions, pendingExecution, jobId: "a", standingWorkId: "a", job: { id: "a" }, latestNote: NOTE, updatedAt: "2026-12-13T00:00:00Z" });
  const view = screen([sweep], { params: { job: "a" }, reviews: [review("rv_1", "Publish the menu", 1, 0), review("rv_2", "Restore the redirect", 0, 1), review("rv_3", "Old titles", 0, 0)],
    details: { a: { job: sweep, links: [], threads: [], updates: [{ id: "u1", kind: "moving", body: NOTE, createdAt: "2026-12-13T00:00:00Z" }],
      runs: [1, 2, 3, 4, 5].map((n) => ({ id: `run${n}`, state: "succeeded", summary: NOTE, finishedAt: "2026-12-13T00:00:00Z" })) } } });
  let now = words(view.draw());
  assert.doesNotMatch(now, /run_id|##|\*\*/, "no raw note on the page");
  // Split as the Reviews page splits them, each one a click away from its job.
  assert.match(now, /Reviews To decide · 1 Not finished · 1 Decided · 1 Publish the menu/);
  assert.doesNotMatch(now, /Old titles|Restore the redirect/);
  press(view.draw(), "Not finished · 1");
  assert.match(words(view.draw()), /Decided · 1 Restore the redirect/);
  press(view.draw(), "Decided · 1");
  assert.match(words(view.draw()), /Decided · 1 Old titles/);
  press(view.draw(), "To decide · 1");
  press(view.draw(), "History (4)"); // four older runs
  assert.match(words(view.draw()), /History \(4\) Earlier results/);
  press(view.draw(), "History (4)");
  press(view.draw(), "Publish the menu");
  assert.deepEqual(view.opened, ["rv_1"]);
  press(view.draw(), "Done: checked 214 pages"); // the update
  now = words(view.draw());
  assert.equal(now.match(/Two pages still return 404/g).length, 1, "only the opened note shows in full");
  assert.doesNotMatch(now, /run_id|8f2c19d0/, "and without its record IDs");
  press(view.draw(), "Done: checked 214 pages");
  assert.doesNotMatch(words(view.draw()), /Two pages still/);
});

test("the recurring index labels a start time and makes no claim outside its history window", () => {
  const now = Date.parse("2026-12-10T12:00Z");
  const recurring = job("a","recurring");
  assert.match(workResultText(recurring, now), /Open it to see past runs/);
  const lastResult = { state:"done", at:"2026-12-10T09:45Z", agent:"Menu agent" };
  assert.equal(workResultText({ ...recurring, lastResult }, now), "Ran 2 hours ago");
  assert.match(workResultText({ ...recurring, lastResult:{ state:"unknown" } }, now), /Result not known/);
});

test("record IDs leave an agent's words, and links keep theirs", () => {
  assert.equal(jobsSanitizeLine("Published the daily report for Friday as rv_h1q-vVgfydpA ('Daily report - Fri', sent to Sam)."), "Published the daily report for Friday.");
  assert.equal(jobsSanitizeLine("Saved rv_Ab12cd34 and swr_Zz99-x1 for review."), "Saved and for review.");
  assert.equal(jobsSanitizeLine("Published it as rv_h1q-vVgfydpA ('Sales - December 14 (Sam)', report only). 784 of 784 rows read."), "Published it. 784 of 784 rows read.");
  assert.equal(jobsWithoutIds("Open [the report](https://example.com/r/rv_h1q-vVgfydpA) now"), "Open [the report](https://example.com/r/rv_h1q-vVgfydpA) now");
  assert.equal(jobsWithoutIds("The run_rate and act_now flags stay"), "The run_rate and act_now flags stay");
  assert.equal(jobsWithoutIds("Done.\n\n- run_id=8f2c19d0\n- fixed 3 pages"), "Done.\n\n-\n- fixed 3 pages");
});

test("a schedule reads as a person says it, and names a zone only when it isn't theirs", () => {
  assert.equal(jobsScheduleWords("weekdays at 07:30 (America/Los_Angeles)", { timeZone: "America/Los_Angeles" }), "Weekdays at 7:30 AM");
  assert.equal(jobsScheduleWords("weekdays at 17:05 (America/Los_Angeles)", { timeZone: "America/New_York" }), "Weekdays at 5:05 PM Los Angeles time");
  assert.equal(jobsScheduleWords("Every day at 9:00 AM", { timeZone: "UTC" }), "Every day at 9:00 AM");
  assert.equal(jobsScheduleWords(null), "");
});

test("the word Project is gone from what people read in Goals and Jobs", () => {
  for (const name of ["jobs-ui", "home-ui", "home-model"]) {
    const code = readFileSync(new URL(`../src/workspace/${name}.js`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const said = [...code.matchAll(/"([^"\n]*)"|`([^`\n]*)`/g)].map((m) => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, "")).filter((words) => /\bprojects?\b/i.test(words) && !/^(projects?)$/.test(words));
    assert.deepEqual(said, [], name);
  }
});

test("a job whose reviews are all decided still shows them, and leads to Reviews", () => {
  const sweep = job("a", "recurring");
  const view = screen([sweep], { params: { job: "a" }, details: { a: { job: sweep, links: [], threads: [], updates: [], runs: [] } },
    reviews: [{ id: "rv_3", title: "Old titles", pendingDecisions: 0, pendingExecution: 0, job: { id: "a" }, updatedAt: "2026-12-13T00:00:00Z" }] });
  assert.match(words(view.draw()), /Reviews Open all Reviews Decided 1 Old titles /);
  press(view.draw(), "Old titles");
  assert.deepEqual(view.opened, ["rv_3"]);
});

test("a job left open shows new reviews and decisions without reopening it", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const settle = () => new Promise((done) => setImmediate(done));
  const row = (id, title, pendingDecisions = 1) => ({ id, title, kind: "review", pendingDecisions, pendingExecution: 0, job: { id: "a" }, updatedAt: "2026-12-13T00:00:00Z" });
  let rows = [row("rv_1", "Publish the menu")], down = false, decided;
  const call = async (name, args) => {
    assert.equal(name, "list_reviews");
    if (down) throw new Error("offline");
    return { reviews: args.kind === "report" ? [] : rows };
  };
  const view = screen([job("a", "recurring")], { params: { job: "a" }, details: { a: { job: job("a", "recurring"), links: [], threads: [], updates: [], runs: [] } },
    helpers: { reviewsStore: reviewsTabStore(call), reportsStore: reportsStore(call), onReviewDecided: (fn) => { decided = fn; } } });
  view.draw(); await settle();
  assert.match(words(view.draw()), /Publish the menu/);

  rows = [...rows, row("rv_2", "Send the newsletter")];
  t.mock.timers.tick(20_000); await settle();
  assert.match(words(view.draw()), /Send the newsletter/, "a new review arrives on its own");

  down = true;
  t.mock.timers.tick(20_000); await settle();
  const offline = words(view.draw());
  assert.match(offline, /Send the newsletter/, "a passing failure keeps what is shown");
  assert.doesNotMatch(offline, /Couldn't refresh/, "and says nothing");

  down = false;
  rows = [row("rv_1", "Publish the menu", 0), rows[1]];
  decided(); await settle();
  assert.match(words(view.draw()), /To decide · 1.*Decided · 1/, "a decision shows at once");
});

test("a job's review names the system it changes, with Reviews' own mark beside it", () => {
  const sweep = job("a", "recurring");
  const one = (id, title) => ({ id, title, latestNote: "Two new keywords.", pendingDecisions: 1, pendingExecution: 0, job: { id: "a" }, updatedAt: "2026-12-13T00:00:00Z" });
  const view = screen([sweep], { params: { job: "a" }, details: { a: { job: sweep, links: [], threads: [], updates: [], runs: [] } },
    reviews: [one("rv_1", "Add two keywords"), one("rv_2", "Something else")],
    helpers: { reviewMark: (review) => review.id === "rv_1" ? { tile: "LOGO", system: "Google Ads" } : { tile: "MARK", system: null } } });
  assert.match(words(view.draw()), /Reviews .*LOGO Add two keywords .*Google Ads · Two new keywords\. MARK Something else [^·]*Two new keywords\./);
});

const rootId = "a".repeat(64);
const question = {
  id: "q1", kind: "question", body: "Can we start preparing the launch?\n\nThe draft is ready to review.",
  threadUrl: `buzz://message?channel=plans&id=${"b".repeat(64)}&thread=${rootId}`,
};
function questionScreen(update, options, threads = []) {
  const plan = job("plan", "project");
  return screen([plan], { params: { job: plan.id }, businessId: "bakery",
    details: { plan: { job: plan, threads, updates: [update] } }, ...options });
}

test("Reply in thread keeps the job beside the exact conversation and never resolves the question", async () => {
  const requests = [], writes = [];
  const view = questionScreen(question, {
    helpers: { openChannelBesidePanel: async (req) => { requests.push(req); return { ok: false }; } },
    recordActivity: (...args) => writes.push(args),
  });
  const before = words(view.draw());
  assert.match(before, /Can we start preparing the launch.*The draft is ready to review/);
  assert.doesNotMatch(before, /Show more|Your answer|Is this answered/);
  press(view.draw(), "Reply in thread");
  await Promise.resolve();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].channelId, "plans");
  assert.equal(requests[0].messageId, rootId);
  assert.equal(new URL(requests[0].panelUrl).searchParams.get("job"), "plan");
  assert.match(words(view.draw()), /Couldn't open that conversation.*Retry.*Needs an answer/);
  assert.deepEqual(writes, []);
});

test("the full page opens the native thread for a blocker without adding job activity", () => {
  const writes = [];
  const view = questionScreen({ ...question, kind: "blocker" }, {
    compact: false, session: {}, helpers: { Thread: ({ channelId, messageId }) => `Composer in ${channelId} ${messageId}` },
    recordActivity: (...args) => writes.push(args),
  }, [{ channelId: "other", threadId: "f".repeat(64) }]);
  assert.match(words(view.draw()), /Composer in other/);
  press(view.draw(), "Reply in thread");
  assert.ok(words(view.draw()).includes(`Composer in plans ${rootId}`));
  assert.deepEqual(writes, []);
});

test("a missing, channel-only or invalid thread cannot send people to another conversation", () => {
  for (const threadUrl of [null, "buzz://channel/plans", "buzz://message?channel=plans&id=broken"]) {
    const view = questionScreen({ ...question, threadUrl }, { helpers: { openChannelBesidePanel: assert.fail } });
    assert.doesNotMatch(words(view.draw()), /Reply in thread/);
    assert.match(words(view.draw()), /No thread linked.*Mark resolved/);
  }
});

test("resolution requires confirmation and closes only the question, without a Decision or a reply", async () => {
  const writes = [];
  const view = questionScreen(question, { recordActivity: async (...args) => writes.push(args) });
  press(view.draw(), "Mark resolved");
  assert.match(words(view.draw()), /without sending a reply/);
  press(view.draw(), "Cancel");
  assert.deepEqual(writes, []);
  press(view.draw(), "Mark resolved");
  press(view.draw(), "Move to history");
  await Promise.resolve();
  assert.deepEqual(writes, [["bakery", "plan", { resolveUpdateId: "q1" }]]);
  assert.match(words(view.draw()), /Reopen/);
});
