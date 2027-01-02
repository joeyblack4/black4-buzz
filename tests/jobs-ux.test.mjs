// Jobs for a person with many of them: the same filters in every business,
// and agents' long notes as one line each, in full when asked. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { jobsFilterCounts, jobsFilterFrom, jobsNoteLine, jobsSanitizeLine, jobsScheduleWords, jobsWithoutIds } from "../plugins/black4/plugin.js";

const { jobsScreens, jobsAttention, workResultText, reviewsTabStore, reportsStore } = new Function(["kit/buzz-ui.js", ...["home-model", "home-data", "reviews-tab-model", "reports-tab-model", "context-model", "reviews-tab-data", "reports-tab-data", "job-edit-model", "job-edit-ui", "job-agent-ui", "job-look-model", "jobs-ui"].map((name) => `src/workspace/${name}.js`)]
  .map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).concat("const panelUnwrap = contextUnwrap; return { jobsScreens, jobsAttention, workResultText, reviewsTabStore, reportsStore };").join("\n"))();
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
  assert.deepEqual(jobsFilterFrom({ type: "recurring", state: "paused" }), { type: "recurring" }, "status belongs only to this visit");
  assert.deepEqual(jobsFilterFrom({ type: "nonsense", state: 4 }), { type: "all" });
  assert.deepEqual(jobsFilterFrom({ type: "projects", whose: "mine" }), { type: "projects", whose: "mine" });
  assert.deepEqual(jobsFilterFrom({ whose: "all" }), { type: "all", whose: "all" });
  assert.deepEqual(jobsFilterFrom({ whose: "nonsense" }), { type: "all" });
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
function screen(jobs, { jobState, details = {}, reviews = [], compact = true, params = {}, businessId = `biz-${Math.random()}`, helpers = {} } = {}) {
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
  const work = { subscribe: none, goals: () => ({ data: { goals: [], unlinkedJobs: jobs } }), skills: () => ({ data: null }), agents: () => ({ data: null }),
    job: (_, id) => ({ data: details[id] ?? null }), loadGoals: done, loadSkills: done, loadJob: done, loadAgents: done };
  const opened = [];
  const build = () => jobsScreens(React, work, { reviewsStore: { subscribe: none, load: done, stateOf: () => ({ loaded: true, reviews }) }, openCoreReview: (url, id) => opened.push(id), ...helpers }).JobsView;
  let JobsView = build();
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
  const draw = () => expand(h(JobsView, { businessId, jobState, params, compact, openTab() {} }), "root");
  return { draw, opened, // Opening a review drops these screens, and Back builds them again, as part.js does.
    leave: () => { slots.clear(); JobsView = build(); } };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : node === null || node === undefined || node === false || node === true ? "" : String(node);
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const buttons = (node) => Array.isArray(node) ? node.flatMap(buttons) : !node || typeof node !== "object" ? [] : [...(node.type === "button" ? [node] : []), ...buttons(node.children)];
const press = (node, name) => { const hit = buttons(node).find((button) => words(button).startsWith(name)); assert.ok(hit, `a "${name}" button`); hit.props.onClick(); };

for (const compact of [true, false]) {
  const place = compact ? "side panel" : "full page";
  const tabs = (view) => buttons(view.draw()).map(words).map((name) => name.replace(/ · \d+$/, "")).filter((name) => /^(All|On-demand|Recurring)$/.test(name));
  test(`${place}: a business with one job has the same tabs as one with every kind`, () => {
    for (const jobs of [[job("a", "recurring")], [job("a", "recurring", { health: "late" }), job("b", "project"), job("c", "recurring", { status: "paused" })]]) {
      assert.deepEqual(tabs(screen(jobs, { compact })), ["All", "On-demand", "Recurring"]);
    }
  });

  test(`${place}: what needs a person comes first, what's over is folded, and nothing is lost`, () => {
    const view = screen([job("ok", "recurring"), job("over", "project", { status: "done", health: "done" }), job("late", "recurring", { health: "late" }), job("open", "project"), job("rest", "recurring", { status: "paused", health: "paused" })], { compact });
    const now = words(view.draw());
    assert.match(now, /Needs attention 1 Job late.*On-demand Job open.*Recurring Job ok.*Paused and finished \(2\)/);
    assert.doesNotMatch(now, /Job over|Job rest/, "folded");
    press(view.draw(), "Paused and finished (2)");
    assert.match(words(view.draw()), /Paused and finished \(2\).*Job (over|rest).*Job (over|rest)/);
  });

  test(`${place}: a tab shows only its kind, and an empty one says so with a way back`, () => {
    const view = screen([job("a", "recurring", { health: "late" }), job("c", "recurring")], { compact });
    press(view.draw(), "On-demand");
    const now = words(view.draw());
    assert.doesNotMatch(now, /Job a|Job c/);
    assert.match(now, /No on-demand jobs/);
    press(view.draw(), "Show all jobs");
    assert.match(words(view.draw()), /Job a.*Job c/);
  });

  test(`${place}: Jobs opens on yours, with any type, and Everyone's stays chosen on the next visit`, () => {
    const businessId = `biz-mine-${compact}`;
    const jobs = [job("a", "recurring", { mine: true }), job("b", "recurring", { mine: false, health: "late" }), job("c", "project", { mine: false })];
    const view = screen(jobs, { compact, businessId });
    const data = { goals: [], unlinkedJobs: jobs };
    assert.match(words(view.draw()), /My jobs · 1 Everyone's.*Job a/, "yours to start with");
    assert.doesNotMatch(words(view.draw()), /Job b|Job c/);
    assert.equal(jobsAttention(businessId, data), 0, "the sidebar counts what the list shows");
    press(view.draw(), "On-demand");
    assert.match(words(view.draw()), /On-demand · 0 Recurring · 1 .*You have no on-demand jobs Your team has 1\. Yours are the ones assigned to you/, "the tab says it is empty, and where the others are");
    press(view.draw(), "Show everyone's");
    assert.match(words(view.draw()), /On-demand · 1 Recurring · 2 .*Job c/, "still on-demand, now everyone's");
    assert.doesNotMatch(words(view.draw()), /Job a|Job b/);
    press(view.draw(), "All");
    assert.match(words(view.draw()), /Job b.*Job c.*Job a/);
    assert.equal(jobsAttention(businessId, data), 1);
    const next = screen(jobs, { compact, businessId, params: { view: "list" } });
    assert.match(words(next.draw()), /Job b.*Job c.*Job a/, "still everyone's");
    press(next.draw(), "My jobs");
    assert.doesNotMatch(words(next.draw()), /Job b|Job c/);
  });

  test(`${place}: My jobs counts the open ones, like the tiles above the list`, () => {
    const jobs = [job("a", "recurring", { mine: true }), job("over", "project", { mine: true, status: "done", health: "done" }), job("rest", "recurring", { mine: true, status: "paused", health: "paused" })];
    assert.match(words(screen(jobs, { compact, businessId: `biz-open-${compact}` }).draw()), /My jobs · 1 Everyone's/);
  });

  test(`${place}: with no open job of your own, or under a goal, Jobs opens on everyone's`, () => {
    const none = [job("a", "recurring", { mine: false }), job("b", "recurring", { mine: true, status: "done", health: "done" })];
    assert.match(words(screen(none, { compact, businessId: `biz-none-${compact}` }).draw()), /Job a/);
    const jobs = [job("a", "recurring", { mine: true }), job("b", "recurring", { mine: false })].map((row) => ({ ...row, goalPaths: ["goals/grow.md"] }));
    assert.match(words(screen(jobs, { compact, businessId: `biz-goal-${compact}`, params: { goal: "goals/grow.md" } }).draw()), /Job a.*Job b/);
  });

  test(`${place}: a server that doesn't say whose jobs they are gets no My jobs filter, and nothing is hidden`, () => {
    const now = words(screen([job("a", "recurring"), job("b", "project")], { compact, params: { whose: "mine" } }).draw());
    assert.doesNotMatch(now, /My jobs/);
    assert.match(now, /Job b.*Job a/);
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
  // One closed line on the job: Reviews is where they are decided.
  assert.match(now, /Reviews 1 to decide · 1 not finished/);
  assert.match(now, /Open review Publish the menu Waiting for a decision/);
  assert.equal(now.match(/Publish the menu|Restore the redirect|Old titles/g).length, 1, "only the newest is named before Reviews is opened");
  press(view.draw(), "Reviews");
  now = words(view.draw());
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
  for (const name of ["jobs-ui", "job-edit-ui", "job-agent-ui", "home-ui", "home-model"]) {
    const code = readFileSync(new URL(`../src/workspace/${name}.js`, import.meta.url), "utf8").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    const said = [...code.matchAll(/"([^"\n]*)"|`([^`\n]*)`/g)].map((m) => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, "")).filter((words) => /\bprojects?\b/i.test(words) && !/^(projects?)$/.test(words));
    assert.deepEqual(said, [], name);
  }
});

test("a job whose reviews are all decided still shows them", () => {
  const sweep = job("a", "recurring");
  const view = screen([sweep], { params: { job: "a" }, details: { a: { job: sweep, links: [], threads: [], updates: [], runs: [] } },
    reviews: [{ id: "rv_3", title: "Old titles", pendingDecisions: 0, pendingExecution: 0, job: { id: "a" }, updatedAt: "2026-12-13T00:00:00Z" }] });
  assert.match(words(view.draw()), /Reviews 1 decided/);
  press(view.draw(), "Reviews");
  assert.match(words(view.draw()), /Decided 1 Old titles /);
  press(view.draw(), "Old titles");
  assert.deepEqual(view.opened, ["rv_3"]);
});

test("going back from a review finds the job's list as it was left, once", () => {
  const row = (id, title, pendingDecisions, pendingExecution, jobId = "a") => ({ id, title, pendingDecisions, pendingExecution, job: { id: jobId }, updatedAt: "2026-12-13T00:00:00Z" });
  const decided = [1, 2, 3, 4, 5, 6, 7].map((n) => row(`rv_d${n}`, `Old title ${n}`, 0, 0));
  const reviews = [row("rv_1", "Publish the menu", 1, 0), ...decided, row("rv_b1", "Send the newsletter", 1, 0, "b"), row("rv_b2", "Old newsletter", 0, 0, "b")];
  const blank = (id) => ({ job: job(id, "recurring"), links: [], threads: [], updates: [], runs: [] });
  const params = { job: "a" };
  const view = screen([job("a", "recurring"), job("b", "recurring")], { params, details: { a: blank("a"), b: blank("b") }, reviews });
  press(view.draw(), "Reviews");
  press(view.draw(), "Decided · 7");
  press(view.draw(), "Show all 7");
  press(view.draw(), "Old title 7");
  assert.deepEqual(view.opened, ["rv_d7"]);

  view.leave(); view.draw();
  assert.match(words(view.draw()), /To decide · 1 Decided · 7 Old title 1 .*Old title 7/, "the same tab, with every row still shown");

  view.leave(); view.draw();
  assert.doesNotMatch(words(view.draw()), /Decided · 7/, "opened again later, it starts folded");

  // A review opened from a job says nothing about another job.
  press(view.draw(), "Reviews");
  press(view.draw(), "Decided · 7");
  press(view.draw(), "Old title 1");
  view.leave(); params.job = "b"; view.draw();
  assert.match(words(view.draw()), /Reviews 1 to decide/);
  assert.doesNotMatch(words(view.draw()), /Decided · 1/, "the other job starts folded");
  view.leave(); params.job = "a"; view.draw();
  assert.doesNotMatch(words(view.draw()), /Decided · 7/);

  // Latest work opens a review too: a folded list stays folded, an open one stays open.
  press(view.draw(), "Publish the menu");
  view.leave(); view.draw();
  assert.doesNotMatch(words(view.draw()), /Decided · 7/);
  press(view.draw(), "Reviews");
  press(view.draw(), "Publish the menu");
  view.leave(); view.draw();
  assert.match(words(view.draw()), /To decide · 1 Decided · 7 Publish the menu/);
  press(view.draw(), "Reviews"); // folded by hand after coming back
  press(view.draw(), "Publish the menu");
  view.leave(); view.draw();
  assert.doesNotMatch(words(view.draw()), /Decided · 7/);
});

test("a job left open shows new reviews and decisions without reopening it", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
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
  press(view.draw(), "Reviews");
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
  press(view.draw(), "Reviews");
  assert.match(words(view.draw()), /Reviews .*LOGO Add two keywords .*Google Ads · Two new keywords\. · [^·]*MARK Something else Two new keywords\./);
});

test("a job's newest report says its finding, never the agent's note to itself", () => {
  const sweep = job("a", "recurring");
  const drawnWith = (takeaway) => {
    const report = { id: "rv_9", title: "Weekly sales", kind: "report", takeaway, latestNote: "v14 update: 89 waiting, narrow layout fixed.", pendingDecisions: 1, job: { id: "a", name: "Job a" }, updatedAt: "2026-12-13T00:00:00Z" };
    const view = screen([sweep], { params: { job: "a" }, details: { a: { job: sweep, links: [], threads: [], updates: [], runs: [] } },
      helpers: { reportsStore: { subscribe: () => () => {}, load: async () => {}, stateOf: () => ({ loaded: true, reports: [report] }) } } });
    return words(view.draw());
  };
  assert.match(drawnWith("Sales were up 8% on last week."), /Latest report .*Weekly sales .*Sales were up 8% on last week\./);
  assert.doesNotMatch(drawnWith("Sales were up 8% on last week.") + drawnWith(null), /v14 update/);
});

test("a job says its review was partly sent back, not that it was approved, and asks once", async () => {
  const settle = () => new Promise((done) => setImmediate(done)), asked = [];
  const row = { id: "rv_1", title: "Win back phone orders", kind: "review", latestVersion: 1, pendingDecisions: 0, pendingExecution: 1, job: { id: "a" }, updatedAt: "2026-12-13T00:00:00Z" };
  const item = (key, verdict, executionStatus) => ({ key, decision: { verdict, executionStatus } });
  const call = async (name, args) => {
    if (name === "list_reviews") return { reviews: args.kind === "report" ? [] : [row] };
    asked.push([name, args]);
    return { kind: "black4_review", businessId: "biz-back", assetId: "rv_1", items: [item("offer", "approved", "completed"), item("email", "changes_requested", "pending")] };
  };
  const reviewsStore = reviewsTabStore(call), reports = reportsStore(call);
  await reviewsStore.load("biz-back", { filters: { job: "a" } }); await reports.load("biz-back", { who: "all", job: "a" });
  const view = screen([job("a", "recurring")], { businessId: "biz-back", params: { job: "a" }, details: { a: { job: job("a", "recurring"), links: [], threads: [], updates: [], runs: [] } }, helpers: { reviewsStore, reportsStore: reports } });
  assert.match(words(view.draw()), /Review, decided and not finished/, "until it is read it claims nothing");
  await settle();
  assert.match(words(view.draw()), /Win back phone orders.*Review, 1 approved, 1 sent back for changes/);
  await reviewsStore.readOutcome("biz-back", row);
  assert.deepEqual(asked, [["open_review", { businessId: "biz-back", assetId: "rv_1" }]]);
});

for (const compact of [true, false]) {
  test(`Jobs counts a waiting job once and keeps its run status (${compact ? "panel" : "page"})`, () => {
    const businessId = `bakery-${compact}`;
    const jobs = [job("bread", "recurring"), job("menu", "project"), job("stock", "recurring", { health: "late" }), job("plain", "project")];
    // Server counts include Reviews beyond the first page of cards.
    const queue = { businessId, truncated: true, reviews: [], jobs: [{ id: "bread", reviews: 2 }, { id: "menu", reviews: 1 },
      { id: "stock", reviews: 1 }, { id: "plain", reviews: 0 }] };
    const reviewQueue = { subscribe: () => () => {}, scopedQueue: () => queue, readScoped: async () => queue };
    const view = screen(jobs, { businessId, compact, helpers: { reviewQueue } });
    const data = { goals: [{ jobs }], unlinkedJobs: [jobs[0]] };
    assert.equal(jobsAttention(businessId, data, queue), 3);
    assert.match(words(view.draw()), /Needs attention 3 .*Running late.*1 review pending.*Job menu.*1 review pending.*Job bread.*2 reviews pending.*On-demand Job plain/);
    press(view.draw(), "Recurring");
    assert.doesNotMatch(words(view.draw()), /Job menu/);
    queue.jobs = [];
    assert.equal(jobsAttention(businessId, data, queue), 1);
    assert.match(words(view.draw()), /Needs attention 1 .*Recurring Job bread/);
    queue.businessId = "elsewhere";
    queue.jobs = [{ id: "bread", reviews: 2 }];
    assert.doesNotMatch(words(view.draw()), /reviews pending/);
    assert.equal(jobsAttention(businessId, data, queue), 1);
  });
}

test("a waiting Review stays directly reachable above newer work and opens the right asset", () => {
  const menu = job("menu", "project");
  const review = (id, title, pendingDecisions, day) => ({ id, title, pendingDecisions, job: { id: menu.id }, updatedAt: `2026-12-${day}T00:00:00Z` });
  const reviews = [review("a", "Confirm prices", 3, 10), review("b", "New packaging", 0, 11),
    { ...review("c", "Old prices", 1, 12), voided: true }, { ...review("d", "Stock report", 1, 13), kind: "report" }];
  const view = screen([menu], { params: { job: menu.id }, reviews, details: { menu: { job: menu, links: [], threads: [], updates: [], runs: [] } } });
  assert.match(words(view.draw()), /Open review Confirm prices 3 decisions pending.*Latest work New packaging/);
  press(view.draw(), "Confirm prices");
  assert.deepEqual(view.opened, ["a"]);
  reviews[0].pendingDecisions = 0;
  assert.doesNotMatch(words(view.draw()), /Waiting for a decision|decisions pending/);
});

test("the direct link prioritizes a decision in this viewer's queue, and survives a newer report", () => {
  const sweep = job("daily", "recurring");
  const row = (id, title, pendingDecisions, day) => ({ id, title, pendingDecisions, job: { id: sweep.id }, updatedAt: `2026-12-${day}T00:00:00Z` });
  const reviews = [row("other", "Holiday hours", 1, 15), row("mine", "Weekend prices", 1, 10)];
  const report = { ...row("report", "Sales report", 0, 18), kind: "report" };
  const view = screen([sweep], { businessId: "shop", params: { job: sweep.id }, reviews, details: { daily: { job: sweep } },
    helpers: { reviewQueue: { subscribe: () => () => {}, scopedQueue: () => ({ businessId: "shop", reviews: [{ assetId: "mine" }] }), readScoped: async () => {} },
      reportsStore: { subscribe: () => () => {}, load: async () => {}, stateOf: () => ({ loaded: true, reports: [report] }) } } });
  assert.match(words(view.draw()), /Open review Weekend prices Waiting for a decision.*Latest work Sales report/);
  for (const review of reviews) review.pendingDecisions = 0;
  reviews[1].pendingExecution = 1;
  assert.match(words(view.draw()), /Open review Weekend prices Decided and not finished.*Latest work Sales report/);
  press(view.draw(), "Weekend prices");
  assert.deepEqual(view.opened, ["mine"]);
});

test("a job held up on a reply or a problem needs attention and says why in one line", () => {
  const thread = `buzz://message?channel=kitchen&id=${"a".repeat(64)}`;
  const said = (kind, body, extra = {}) => ({ id: "u1", kind, body, agent: "Scout", threadUrl: thread, resolvedAt: null, createdAt: "2026-12-10T00:00:00Z", ...extra });
  const jobs = [
    job("ask", "recurring", { latestUpdate: said("question", "Which flour should we order?") }),
    job("stuck", "project", { latestUpdate: said("blocker", "The supplier login stopped working.") }),
    job("answered", "recurring", { latestUpdate: said("question", "Old question", { resolvedAt: "2026-12-11T00:00:00Z" }) }),
    job("moving", "project", { latestUpdate: said("moving", "Titles drafted.") }),
    job("finished", "project", { status: "done", health: "done", latestUpdate: said("question", "Never answered") }),
    job("resting", "recurring", { status: "paused", health: "paused", latestUpdate: said("blocker", "Never fixed") }),
  ];
  const businessId = "held-up";
  assert.equal(jobsAttention(businessId, { goals: [], unlinkedJobs: jobs }), 2);
  const now = words(screen(jobs, { businessId }).draw());
  assert.match(now, /Needs attention 2 /);
  assert.match(now, /Waiting for a reply: Which flour should we order\?/);
  assert.match(now, /Stuck: The supplier login stopped working/);
  assert.match(now, /Paused and finished \(2\)/);
  assert.doesNotMatch(now, /Old question|Never answered|Never fixed/);
});

test("why a job needs attention: what stops the work comes before a late run or a review", () => {
  const line = (extra) => words(screen([job("one", "recurring", extra)]).draw());
  const latestUpdate = { id: "u", kind: "question", body: "Which day?", createdAt: "2026-12-10T00:00:00Z" };
  assert.match(line({ health: "failing", latestUpdate, lastResult: { state: "failed" } }), /Last run failed/);
  assert.match(line({ skills: [{ name: "menu-check", state: "off" }], latestUpdate }), /Can't run until menu-check is on/);
  assert.match(line({ health: "late", latestUpdate }), /Waiting for a reply: Which day\?/);
  assert.match(line({ health: "late", lastResult: { state: "done" } }), /Missed its usual time\. Ran/);
  assert.match(line({ status: "blocked", health: "blocked" }), /Marked as stuck, waiting on something/);
});

test("a job's page leads with what it waits for, and stops once that is resolved", () => {
  const menu = job("menu", "recurring", { latestUpdate: { id: "u1", kind: "question", body: "Which cover photo?", agent: "Scout", resolvedAt: null, createdAt: "2026-12-10T00:00:00Z" } });
  const view = screen([menu], { params: { job: menu.id }, details: { menu: { job: menu, links: [], threads: [], updates: [menu.latestUpdate], runs: [] } } });
  assert.match(words(view.draw()), /Waiting for a reply Which cover photo\? Scout/);
  menu.latestUpdate.resolvedAt = "2026-12-11T00:00:00Z";
  assert.doesNotMatch(words(view.draw()), /Waiting for a reply/);
});

test("a saved next step says what happens now and who it waits on; whatever was said last wins", () => {
  const step = (text, waitingOn = null, extra = {}) => ({ text, waitingOn, threadUrl: `buzz://message?channel=kitchen&id=${"b".repeat(64)}`, at: "2026-12-10T00:00:00Z", ...extra });
  const asked = (createdAt) => ({ id: "u", kind: "question", body: "Which day?", agent: "Scout", threadUrl: null, resolvedAt: null, createdAt });
  const line = (extra, kind = "project") => words(screen([job("one", kind, extra)]).draw());
  assert.match(line({ nextStep: step("Pick the cover photo.", "Robin") }), /Needs attention 1 .*Waiting on Robin: Pick the cover photo/);
  assert.match(line({ nextStep: step("Pick the cover photo.", "Robin") }, "recurring"), /Waiting on Robin: Pick the cover photo/);
  const own = line({ nextStep: step("Draft the titles.") });
  assert.match(own, /Next: Draft the titles/);
  assert.doesNotMatch(own, /Needs attention/);
  assert.doesNotMatch(line({ nextStep: step("Draft the titles."), latestUpdate: asked("2026-12-09T00:00:00Z") }), /Waiting for a reply/);
  assert.match(line({ nextStep: step("Draft the titles.", "Robin"), latestUpdate: asked("2026-12-11T00:00:00Z") }), /Waiting for a reply: Which day\?/);
  assert.doesNotMatch(line({ status: "paused", health: "paused", nextStep: step("Pick one.", "Robin") }), /Waiting on|Next:/);

  const page = (extra) => { const one = job("one", "project", extra); return words(screen([one], { params: { job: one.id }, details: { one: { job: one, links: [], threads: [], updates: [], runs: [] } } }).draw()); };
  assert.match(page({ nextStep: step("Pick the cover photo.", "Robin") }), /Waiting on Robin Pick the cover photo/);
  assert.match(page({ nextStep: step("Draft the titles.") }), /Next step Draft the titles/);
  assert.doesNotMatch(page({ status: "done", health: "done", nextStep: step("Draft the titles.") }), /Next step/);
  assert.doesNotMatch(page({ status: "paused", health: "paused", nextStep: step("Draft the titles.") }), /Next step/);

  // Either one opens the conversation it was said in.
  for (const [who, label] of [[null, "Draft the titles."], ["Robin", "Draft the titles."]]) {
    const went = [], url = `buzz://message?channel=11111111-2222-4333-8444-555555555555&id=${"b".repeat(64)}`;
    const one = job("one", "project", { nextStep: step("Draft the titles.", who, { threadUrl: url }) });
    const view = screen([one], { params: { job: one.id }, details: { one: { job: one, links: [], threads: [], updates: [], runs: [] } }, helpers: { openChannel: (...args) => went.push(JSON.stringify(args)) } });
    press(view.draw(), label);
    assert.equal(went.length, 1);
    assert.match(went[0], /11111111-2222-4333-8444-555555555555/);
  }
});

// Jobs beside a conversation and on the page use the same business-scoped rows.
const field = (node, label) => {
  if (Array.isArray(node)) return node.map(child => field(child, label)).find(Boolean);
  if (!node || typeof node !== "object") return null;
  if (node.props["aria-label"] === label && node.props.onChange) return node;
  return field(node.children, label);
};
const changeField = (view, label, value) => field(view.draw(), label).props.onChange({ target: { value } });

for (const compact of [true, false]) {
  const place = compact ? "beside chat" : "full page";
  test(`${place}: search a large list by owner and agent and narrow it to work that needs someone`, () => {
    const jobs = Array.from({ length: 200 }, (_, i) => job(String(i), "recurring", {
      name: `Check pages ${i}`,
      assigneeUserId: i % 2 ? "sam" : "jo",
      assigneeName: i % 2 ? "Sam Lee" : "Jo Rae",
      agent: i < 2 ? { needs: "Needs an agent" } : { name: "Storefront Ops" },
    }));
    const view = screen(jobs, { compact });
    assert.match(words(view.draw()), /Needs attention 2 Check pages 0 Needs an agent/);
    changeField(view, "Owner", "sam");
    changeField(view, "Job status", "attention");
    assert.match(words(view.draw()), /Check pages 1 Needs an agent/);
    assert.doesNotMatch(words(view.draw()), /Check pages (0|3|19)/);
    changeField(view, "Search jobs", "Ops Lee");
    assert.match(words(view.draw()), /No matching jobs/);
    press(view.draw(), "Clear filters");
    changeField(view, "Search jobs", "Ops Lee");
    assert.match(words(view.draw()), /Check pages 199/);
    assert.doesNotMatch(words(view.draw()), /Check pages (198|0)\b/);
  });
  test(`${place}: only name a different worker and keep one finish time on the latest result`, () => {
    for (const agent of ["Storefront Ops", "Sam"]) {
      const run = { id: "r", state: "succeeded", summary: "Checked 214 pages.", finishedAt: "2026-12-13T00:00:00Z", agent };
      const a = job("a", "recurring", { agent: { name: "Storefront Ops", id: "a".repeat(64) }, lastRun: run });
      const updates = [{ id: "later", kind: "moving", body: "Checked the report.", agent: "Lee", createdAt: "2026-12-14T00:00:00Z" }];
      const view = screen([a], { compact, params: { job: a.id }, details: { a: { job: a, runs: [run], updates } } });
      const content = words(view.draw());
      assert.match(content, /Last finished .*Latest result Checked 214 pages/);
      assert.doesNotMatch(content, /Latest work|Nothing to open yet|Checked 214 pages. Finished/);
      if (agent === "Sam") assert.match(content, /Done by Sam/);
      else assert.doesNotMatch(content, /Done by/);
    }
  });
  test(`${place}: put the approver and agent above the schedule, leading with the blocker if needed`, () => {
    for (const needs of [null, "Needs an agent"]) {
      const businessId = `biz-order-${compact}-${!!needs}`;
      const a = job("a", "recurring", {
        businessApprovers: { [businessId]: { kind: "person", id: "sam", name: "Sam Lee", can: true } },
        agent: needs ? { needs } : { name: "Storefront Ops", id: "a".repeat(64) },
      });
      const view = screen([a], { compact, businessId, params: { job: a.id }, details: { a: { job: a, runs: [] } } });
      assert.match(words(view.draw()), needs ? /No active agent.*Who approves.*Sam Lee.*Schedule/ : /Who approves.*Sam Lee.*Agent Storefront Ops.*Last finished/);
    }
  });
}

test("Back restores the filtered panel and selection across a remount, only for this visit", () => {
  const jobs = Array.from({ length: 6 }, (_, i) => job(String(i), "recurring", {
    assigneeName: i % 2 ? "Pat" : "Lee", health: i < 4 ? "late" : "on_time",
  }));
  const jobState = { list: { top: 0 } };
  const view = screen(jobs, { jobState, details: { 1: { job: jobs[1], runs: [] } } });
  changeField(view, "Owner", "Pat");
  changeField(view, "Job status", "attention");
  changeField(view, "Search jobs", "Job");
  press(view.draw(), "Job 1");
  press(view.draw(), "All jobs");
  view.leave();
  const list = view.draw();
  assert.equal(field(list, "Search jobs").props.value, "Job");
  assert.match(words(list), /Job 3/);
  assert.doesNotMatch(words(list), /Job [0245]/);
  assert.equal(buttons(list).find(row => words(row).startsWith("Job 1")).props["aria-current"], "true");
  assert.equal(field(screen(jobs).draw(), "Search jobs").props.value, "");
});

for (const compact of [true, false]) {
  const place = compact ? "beside chat" : "full page";
  test(`${place}: counts running jobs missing an agent across everyone and Show switches to them`, () => {
    const mine = job("mine-1", "recurring", {
      name: "My weekly ads check",
      mine: true,
      assigneeUserId: "me",
      assigneeName: "Pat",
      agent: { id: "a".repeat(64), name: "Storefront Ops" },
    });
    const colleagueMissing = job("col-1", "recurring", {
      name: "Colleague inventory watch",
      mine: false,
      assigneeUserId: "sam",
      assigneeName: "Sam Lee",
      agent: { needs: "Needs an agent" },
    });
    const colleagueProjectMissing = job("col-2", "project", {
      name: "Colleague seasonal audit",
      mine: false,
      assigneeUserId: "sam",
      assigneeName: "Sam Lee",
      agent: { needs: "Needs an agent" },
    });
    const doneMissing = job("done-1", "project", {
      name: "Old finished work",
      mine: false,
      status: "done",
      health: "done",
      agent: { needs: "Needs an agent" },
    });
    const pausedMissing = job("paused-1", "recurring", {
      name: "Paused work without agent",
      mine: false,
      status: "paused",
      health: "paused",
      agent: { needs: "Needs an agent" },
    });
    const needsBlack4Ok = job("ok-1", "recurring", {
      name: "Customer-edited job waiting OK",
      mine: false,
      status: "active",
      health: "on_time",
      agent: { id: "b".repeat(64), name: "Black 4 Ops", needs: "Needs Black 4's OK" },
    });

    // Opens on My jobs: colleague's jobs are hidden, yet the top line counts only active jobs needing an agent
    // (leaving out paused jobs, finished jobs, and jobs with other agent.needs reasons like "Needs Black 4's OK").
    const view = screen([mine, colleagueMissing, colleagueProjectMissing, doneMissing, pausedMissing, needsBlack4Ok], {
      compact,
      businessId: `biz-missing-agent-${compact}`,
      params: { type: "recurring" },
    });
    const before = words(view.draw());
    assert.match(before, /My weekly ads check/);
    assert.doesNotMatch(before, /Colleague inventory watch/);
    assert.match(before, /2 jobs need an agent Show/);

    // Show switches to Everyone's, All types, and Needs an agent, listing both missing-agent jobs and hiding the line.
    press(view.draw(), "Show");
    const after = words(view.draw());
    assert.match(after, /Colleague inventory watch/);
    assert.match(after, /Colleague seasonal audit/);
    assert.doesNotMatch(after, /My weekly ads check/);
    assert.doesNotMatch(after, /Old finished work/);
    assert.doesNotMatch(after, /Paused work without agent/);
    assert.doesNotMatch(after, /Customer-edited job waiting OK/);
    assert.doesNotMatch(after, /2 jobs need an agent/);
    assert.equal(field(view.draw(), "Job status").props.value, "needs_agent");

    // Returning to All statuses brings the line back; choosing Needs an agent in Job status filters again.
    changeField(view, "Job status", "all");
    assert.match(words(view.draw()), /2 jobs need an agent Show/);
    changeField(view, "Job status", "needs_agent");
    assert.doesNotMatch(words(view.draw()), /2 jobs need an agent/);
    assert.match(words(view.draw()), /Colleague inventory watch/);

    // Singular grammar when exactly one job needs an agent.
    const single = screen([mine, colleagueMissing], { compact, businessId: `biz-missing-agent-one-${compact}` });
    assert.match(words(single.draw()), /1 job needs an agent Show/);
  });
}
