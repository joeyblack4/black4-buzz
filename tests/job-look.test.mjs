// A job's state at a glance: one mark and word, a list's counts, a run's bar. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { jobLook, jobsStanding, goalLook, jobRunBars, jobRunsLine, jobsScreens } = new Function(["kit/buzz-ui.js", ...["home-model", "job-look-model", "home-data", "reviews-tab-model", "reports-tab-model", "context-model", "job-edit-model", "job-edit-ui", "job-agent-ui", "jobs-ui"].map((name) => `src/workspace/${name}.js`)]
  .map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).concat("const panelUnwrap = contextUnwrap; return { jobLook, jobsStanding, goalLook, jobRunBars, jobRunsLine, jobsScreens };").join("\n"))();
const job = (over = {}) => ({ id: "a", name: "Weekly sweep", kind: "recurring", status: "active", health: "on_time", skills: [], goalPaths: [], ...over });
const off = [{ name: "seo", state: "off" }];

test("a job's state: what is wrong wins, and an unknown state is never drawn as good", () => {
  const look = (over) => [jobLook(job(over)).tone, jobLook(job(over)).label];
  assert.deepEqual(look(), ["good", "On time"]);
  assert.deepEqual(look({ health: "failing" }), ["bad", "Not working"]);
  assert.deepEqual(look({ health: "late" }), ["attention", "Running late"]);
  assert.deepEqual(look({ health: "late", skills: off }), ["attention", "A skill is off"], "the reason, not the symptom");
  assert.deepEqual(look({ skills: off }), ["attention", "A skill is off"]);
  assert.deepEqual(look({ health: "running" }), ["moving", "Running now"]);
  assert.deepEqual(look({ health: "never_run" }), ["off", "Not run yet"]);
  for (const health of [undefined, "something_new"]) assert.deepEqual(look({ health }), ["off", "Not run yet"]);
  assert.deepEqual(look({ status: "paused", health: "failing" }), ["off", "Paused"]);
  assert.deepEqual(look({ kind: "project" }), ["moving", "Active"]);
  assert.deepEqual(look({ kind: "project", health: "never_run" }), ["moving", "Active"]);
  assert.deepEqual(look({ kind: "project", status: "blocked" }), ["attention", "Stuck"]);
  assert.deepEqual(look({ kind: "project", status: "done" }), ["good", "Done"]);
  assert.deepEqual(look({ health: "on_time", agent: { name: "Black 4 Ops", needs: "Needs Black 4's OK" } }), ["attention", "Needs Black 4's OK"]);
  assert.deepEqual(look({ health: "on_time", agent: { name: "Black 4 Ops", needs: "Needs help" } }), ["attention", "Needs help"]);
  assert.deepEqual(look({ status: "paused", health: "paused", agent: { needs: "Needs Black 4's OK" } }), ["off", "Paused"]);
  assert.deepEqual(look({ status: "done", health: "done", agent: { needs: "Needs Black 4's OK" } }), ["good", "Done"]);
});

test("a list's counts: each job under way once, what needs a person first, nothing for what's at rest", () => {
  const jobs = [job(), job({ health: "late" }), job({ health: "failing" }), job({ kind: "project" }), job({ health: "running" }), job({ health: "never_run" }), job({ status: "paused", health: "paused" }), job({ kind: "project", status: "done", health: "done" })];
  assert.deepEqual(jobsStanding(jobs).map((item) => [item.count, item.label]), [[2, "need attention"], [2, "active"], [1, "on time"], [1, "not run yet"]]);
  assert.equal(jobsStanding([job({ health: "late" })])[0].label, "needs attention");
});

test("a goal's card says how its jobs stand, never that the goal is being met", () => {
  const said = (jobs) => { const look = goalLook({ title: "Grow sales", jobs }); return [look.need, look.label, look.foot, look.bricks.reduce((sum, item) => sum + item.count, 0)]; };
  assert.deepEqual(said([job(), job({ health: "late" })]), [1, "1 job needs a look", "See its 2 jobs", 2]);
  assert.deepEqual(said([job(), job({ kind: "project" })]), [0, "", "See its 2 jobs", 2]);
  assert.deepEqual(said([job()]), [0, "", "See its job", 1]);
  assert.deepEqual(said([job(), job({ status: "paused", health: "paused" })]), [0, "", "See its 2 jobs", 1], "a paused job is listed but has no brick");
  assert.deepEqual(said([job({ status: "paused", health: "paused" })]), [0, "", "Jobs paused", 0]);
  assert.deepEqual(said([]), [0, "", "No jobs yet", 0]);
});

const run = (id, over = {}) => ({ id, state: "succeeded", startedAt: "2026-12-10T09:00:00Z", finishedAt: "2026-12-10T09:04:00Z", summary: `Note ${id}.`, ...over });
test("run bars read oldest to newest, and a run nobody knows the result of is not a good one", () => {
  const bars = jobRunBars([run("new", { state: "running", finishedAt: null }), run("odd", { state: "unknown" }), run("bad", { state: "failed" }), run("half", { state: "partial" }), run("skip", { state: "skipped" }), run("old")], "biz", Date.parse("2026-12-15T00:00:00Z"), { timeZone: "UTC" });
  assert.deepEqual(bars.map((bar) => [bar.id, bar.tone]), [["old", "good"], ["skip", "off"], ["half", "attention"], ["bad", "bad"], ["odd", "off"], ["new", "moving"]]);
  assert.equal(bars[0].label, "Completed, Dec 10, 9:04 AM");
  assert.equal(jobRunsLine(bars), "Last 6 runs: 1 went well, 1 failed, 1 partly done, 1 running, 2 skipped or not known");
});

// The job page over made-up answers, keeping each component's state between draws.
function page(detail) {
  const slots = new Map(); let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const h = (type, props, ...kids) => ({ type, props: { ...props, ...(kids.length ? { children: kids } : {}) } });
  const React = { createElement: h, Fragment: "fragment", Component: class {},
    useState: (v) => { const [mine, i] = cell(() => (typeof v === "function" ? v() : v)); return [mine.get(i), (next) => mine.set(i, typeof next === "function" ? next(mine.get(i)) : next)]; },
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); }, useEffect: (fn) => { cell(() => { fn(); return true; }); },
    useCallback: (fn) => fn, useMemo: (fn) => fn(), useLayoutEffect() {}, useId: () => "id" };
  const none = () => () => {}, done = async () => {}, changed = [];
  const store = { subscribe: none, goals: () => ({ data: { goals: [], unlinkedJobs: [detail.job] } }), skills: () => ({ data: null }), agents: () => ({ data: null }), job: () => ({ data: { links: [], threads: [], updates: [], runs: [], ...detail } }),
    loadGoals: done, loadSkills: done, loadJob: done, loadAgents: done, setJobStatus: async (_, id, status) => { changed.push(status); } };
  const { JobsView } = jobsScreens(React, store, { now: () => Date.parse("2026-12-11T12:00:00Z") });
  const expand = (node, path) => {
    if (Array.isArray(node)) return node.map((kid, i) => expand(kid, `${path}/${kid?.props?.key ?? i}`));
    if (!node || typeof node !== "object") return node;
    if (typeof node.type !== "function") return { type: node.type, props: node.props, children: expand([node.props.children].flat(), path) };
    const key = `${path}:${node.type.name}`, held = [slot, at];
    if (!slots.has(key)) slots.set(key, new Map());
    slot = slots.get(key); at = 0;
    let drawn; try { drawn = node.type(node.props); } finally { [slot, at] = held; }
    return expand(drawn, key);
  };
  return { changed, draw: () => expand(h(JobsView, { businessId: "biz-look", params: { job: "a" }, compact: true, openTab() {} }), "root") };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : node == null || typeof node === "boolean" ? "" : String(node);
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const buttons = (node) => Array.isArray(node) ? node.flatMap(buttons) : !node || typeof node !== "object" ? [] : [...(node.type === "button" ? [node] : []), ...buttons(node.children)];

test("a failed run says why once, at the top", () => {
  const view = page({ job: job({ health: "failing" }), runs: [run("r1", { state: "failed", summary: "Couldn't sign in." }), run("r0")] });
  const now = words(view.draw());
  assert.match(now, /Weekly sweep Not working.*The last run failed Couldn't sign in\..*Last finished/);
  assert.equal(now.match(/Couldn't sign in/g).length, 1);
});

test("a failed run with more to say keeps its result to open", () => {
  const view = page({ job: job({ health: "failing" }), runs: [run("r1", { state: "failed", summary: "Couldn't sign in.\n\n- The password changed" }), run("r0")] });
  assert.match(words(view.draw()), /The last run failed.*Latest result Couldn't sign in\./);
});

test("picking a bar reads that run, and picking it again goes back", () => {
  const view = page({ job: job(), runs: [run("r2"), run("r1"), run("r0")] });
  assert.match(words(view.draw()), /Latest result Note r2\./);
  const bar = () => buttons(view.draw()).filter((button) => button.props["aria-pressed"] !== undefined)[0];
  bar().props.onClick();
  assert.match(words(view.draw()), /This run Note r0\./);
  assert.equal(bar().props["aria-pressed"], true);
  bar().props.onClick();
  assert.match(words(view.draw()), /Latest result Note r2\./);
});

test("while a job runs, the page reads its last finished result", () => {
  const now = words(page({ job: job({ health: "running" }), runs: [run("r2", { state: "running", finishedAt: null, summary: "" }), run("r1")] }).draw());
  assert.match(now, /Running now Started .*Latest result Note r1\./);
});

test("a stuck job says so with the way out beside it", async () => {
  const view = page({ job: job({ kind: "project", status: "blocked", health: "blocked" }) });
  const out = buttons(view.draw()).find((button) => words(button) === "No longer stuck");
  await out.props.onClick();
  assert.deepEqual(view.changed, ["active"]);
});
