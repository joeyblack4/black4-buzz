// Jobs for a person with many of them: the same filters in every business,
// and agents' long notes as one line each, in full when asked. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { jobsFilterCounts, jobsFilterFrom, jobsNoteLine } from "../plugins/black4/plugin.js";

const { jobsScreens, workResultText } = new Function(["kit/buzz-ui.js", ...["home-model", "home-data", "reviews-tab-model", "reports-tab-model", "context-model", "jobs-ui"].map((name) => `src/workspace/${name}.js`)]
  .map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).concat("return { jobsScreens, workResultText };").join("\n"))();
const job = (id, kind, extra = {}) => ({ id, name: `Job ${id}`, kind, status: "active", health: "on_time", goalPaths: [], skills: [], ...extra });
const NOTE = "## Weekly sweep result\n\n**Done:** checked 214 pages and fixed 9 titles. Two pages still return 404 after the redirect rule `/breads/*` was removed.\n\n- run_id=8f2c19d0";

test("filter counts: type totals never move, and states count within the chosen type", () => {
  const jobs = [job("a", "project"), job("b", "recurring", { health: "late" }), job("c", "recurring", { status: "paused" })];
  assert.deepEqual(jobsFilterCounts(jobs), { all: 3, projects: 1, recurring: 2, attention: 1, paused: 1 });
  assert.deepEqual(jobsFilterCounts(jobs, "projects"), { all: 3, projects: 1, recurring: 2, attention: 0, paused: 0 });
  assert.deepEqual(jobsFilterCounts([]), { all: 0, projects: 0, recurring: 0, attention: 0, paused: 0 });
});

test("a filter remembered from before type and state were apart still applies", () => {
  assert.deepEqual(jobsFilterFrom(null), { type: "all", state: "any" });
  assert.deepEqual(jobsFilterFrom({ filter: "attention" }), { type: "all", state: "attention" });
  assert.deepEqual(jobsFilterFrom({ filter: "projects" }), { type: "projects", state: "any" });
  assert.deepEqual(jobsFilterFrom({ type: "recurring", state: "paused" }), { type: "recurring", state: "paused" });
  assert.deepEqual(jobsFilterFrom({ type: "nonsense", state: 4 }), { type: "all", state: "any" });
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
function screen(jobs, { details = {}, reviews = [], compact = true, params = {}, businessId = `biz-${Math.random()}` } = {}) {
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
  const { JobsView } = jobsScreens(React, work, { reviewsStore: { subscribe: none, load: done, stateOf: () => ({ loaded: true, reviews }) }, openCoreReview: (url, id) => opened.push(id) });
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
  const draw = () => expand(h(JobsView, { businessId, params, compact, openTab() {} }), "root");
  return { draw, opened };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : node === null || node === undefined || node === false || node === true ? "" : String(node);
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const buttons = (node) => Array.isArray(node) ? node.flatMap(buttons) : !node || typeof node !== "object" ? [] : [...(node.type === "button" ? [node] : []), ...buttons(node.children)];
const press = (node, name) => { const hit = buttons(node).find((button) => words(button).startsWith(name)); assert.ok(hit, `a "${name}" button`); hit.props.onClick(); };

for (const compact of [true, false]) {
  const place = compact ? "side panel" : "full page";
  test(`${place}: a business with one job has the same filters as one with every kind`, () => {
    const names = (jobs) => buttons(screen(jobs, { compact }).draw()).map(words).filter((name) => /^((All|Projects|Recurring|Needs attention|Paused) \(\d+\)|Any status)$/.test(name)).map((name) => name.replace(/ \(\d+\)/, ""));
    const expected = ["All", "Projects", "Recurring", "Any status", "Needs attention", "Paused"];
    assert.deepEqual(names([job("a", "recurring")]), expected);
    assert.deepEqual(names([job("a", "recurring", { health: "late" }), job("b", "project"), job("c", "recurring", { status: "paused" })]), expected);
  });

  test(`${place}: type and status work together, and an empty answer says what it means`, () => {
    const view = screen([job("a", "recurring", { health: "late" }), job("b", "project"), job("c", "recurring")], { compact });
    press(view.draw(), "Needs attention (1)");
    let now = words(view.draw());
    assert.match(now, /Recurring jobs 1 Job a/);
    assert.doesNotMatch(now, /Job c/);
    press(view.draw(), "Projects (1)");
    now = words(view.draw());
    assert.match(now, /No projects need attention/);
    assert.match(now, /Needs attention \(0\)/);
    press(view.draw(), "Show all jobs");
    assert.match(words(view.draw()), /Job b.*Job a.*Job c/);
    press(view.draw(), "Paused (0)");
    assert.match(words(view.draw()), /No paused jobs/);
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
  assert.match(now, /Reviews to decide 1 Publish the menu/);
  assert.match(now, /Approved, not finished 1 Restore the redirect/);
  assert.doesNotMatch(now, /Old titles/);
  press(view.draw(), "Show decided reviews (1)");
  assert.match(words(view.draw()), /Decided reviews 1 Old titles/);
  press(view.draw(), "Publish the menu");
  assert.deepEqual(view.opened, ["rv_1"]);
  assert.match(now, /Earlier runs \(2\)/, "three runs show, the rest fold");
  press(view.draw(), "Done: checked 214 pages"); // the update
  now = words(view.draw());
  assert.equal(now.match(/run_id=8f2c19d0/g).length, 1, "only the opened note shows in full");
  press(view.draw(), "Done: checked 214 pages");
  assert.doesNotMatch(words(view.draw()), /run_id/);
});

test("the recurring index labels a start time and makes no claim outside its history window", () => {
  const now = Date.parse("2026-12-10T12:00Z");
  const recurring = job("a","recurring");
  assert.match(workResultText(recurring, now), /Run history in details/);
  const lastResult = { state:"done", at:"2026-12-10T09:45Z", agent:"Menu agent" };
  assert.equal(workResultText({ ...recurring, lastResult }, now), "Completed · Started 2 h ago · Menu agent");
  assert.match(workResultText({ ...recurring, lastResult:{ state:"unknown" } }, now), /Result unknown/);
});
