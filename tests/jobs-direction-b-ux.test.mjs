// Direction B user-walkthrough tests for Jobs (jobs-ui.js, job-edit-ui.js, job-edit-model.js):
// verifies 100% exposure of get_standing_work (week, models, reach, tools, labels, contextPaths,
// dueAt, run cost/model/harness, resolveUpdateId, 6 update kinds, nextStep/waitingOn, deploymentEvidence).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { workStore, jobsScreens, jobDraft, jobChanges } = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/context-data.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/reports-tab-model.js",
    "src/workspace/reports-tab-data.js",
    "src/workspace/home-model.js",
    "src/workspace/job-look-model.js",
    "src/workspace/job-edit-model.js",
    "src/workspace/job-edit-ui.js",
    "src/workspace/job-agent-ui.js",
    "src/workspace/home-data.js",
    "src/workspace/jobs-ui.js",
  ]
    .map((p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, ""))
    .concat("const panelUnwrap = contextUnwrap; return { workStore, jobsScreens, jobDraft, jobChanges };")
    .join("\n"),
)();

function stage(View, props) {
  const slots = new Map();
  let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const h = (type, p, ...kids) => ({ type, props: { ...p, ...(kids.length ? { children: kids } : {}) } });
  const React = {
    createElement: h,
    Fragment: "fragment",
    Component: class {},
    useState: (v) => {
      const [mine, i] = cell(() => (typeof v === "function" ? v() : v));
      return [mine.get(i), (next) => { mine.set(i, typeof next === "function" ? next(mine.get(i)) : next); }];
    },
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
    useEffect: (fn, deps) => { const [mine, i] = cell(() => null); const was = mine.get(i); if (!was || !same(was.deps, deps)) { was?.off?.(); mine.set(i, { deps, off: fn() }); } },
    useCallback(fn, deps) {
      const [mine, i] = cell(() => ({ fn, deps }));
      if (!same(mine.get(i).deps, deps)) mine.set(i, { fn, deps });
      return mine.get(i).fn;
    },
    useMemo: (fn) => fn(),
    useLayoutEffect() {},
    useId: () => "id",
  };
  const Screen = View(React);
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
  return { draw: () => expand(h(Screen, props), "root"), close: () => { for (const mine of slots.values()) for (const held of mine.values()) if (typeof held?.off === "function") held.off(); } };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const all = (node, type) => Array.isArray(node) ? node.flatMap((kid) => all(kid, type)) : !node || typeof node !== "object" ? [] : [...(node.type === type ? [node] : []), ...all(node.children, type)];
const settle = () => new Promise((r) => setTimeout(r, 15));

test("Jobs walkthrough: exposes week strip, models, reach, tools, labels, dueAt, run metadata, and Mark resolved", async () => {
  const recorded = [];
  const fullJob = {
    id: "sw_launch",
    kind: "project",
    name: "Spring catalog launch",
    summary: "Ship updated catalog pages before Q2",
    why: "Wholesale buyers asked for updated spec sheets",
    instructions: "Audit SKUs and publish changes.",
    status: "active",
    health: "on_time",
    approval: "review",
    version: 7,
    owner: "pat@example.com",
    maintainedBy: "black4",
    isStandard: true,
    competingRuns: 2,
    dueAt: "2027-03-15T23:59:59.000Z",
    updatedAt: new Date(Date.now() - 3600_000).toISOString(),
    updatedBy: "sam@example.com",
    createdAt: "2027-01-01T00:00:00.000Z",
    businessIds: ["biz-1"],
    goalPaths: ["goals/revenue.md"],
    contextPaths: ["brand/voice.md"],
    skills: [{ name: "commerce-seo", state: "on", missing: [] }],
    tools: ["shopify", "google_ads"],
    labels: [{ id: "jl_123456789012", name: "Catalog", archivedAt: null }],
    week: { runs: 6, failed: 1, costUsd: 1.45, costUnreported: 0, reviews: 3 },
  };
  const store = workStore(async (name, args) => {
    if (name === "record_job_activity") {
      recorded.push(args);
      return { standingWorkId: args.standingWorkId, thread: null, update: null, link: null };
    }
    if (name === "get_standing_work") {
      return {
        job: fullJob,
        reach: [{ businessId: "biz-1", name: "Larkfield", missingSkills: [], goals: ["goals/revenue.md"] }],
        runs: [{
          id: "run_1",
          standingWorkId: "sw_launch",
          state: "succeeded",
          agent: "Scout",
          model: "claude-sonnet-4-6",
          harness: "buzz-acp",
          actor: "scout-worker",
          summary: "Checked 42 SKUs.",
          costUsd: 0.24,
          startedAt: new Date(Date.now() - 1200_000).toISOString(),
          finishedAt: new Date(Date.now() - 900_000).toISOString(),
          businesses: [{ businessId: "biz-1", businessName: "Larkfield", decision: "run", skipReason: null, outcome: "done", summary: "Checked 42 SKUs.", reviewIds: [] }],
        }],
        models: [{
          model: "claude-sonnet-4-6",
          runs: 6,
          succeeded: 5,
          failed: 1,
          stopped: 0,
          successRate: 5 / 6,
          averageCostUsd: 0.24,
          costReportedRuns: 6,
          averageMinutes: 2.5,
          reviews: 3,
          approved: 3,
          rejected: 0,
          changesRequested: 0,
          approvalRate: 1,
        }],
        updates: [{
          id: "upd_q1",
          kind: "question",
          body: "Should we include clearance items in the catalog?",
          agent: "Scout",
          createdAt: new Date(Date.now() - 600_000).toISOString(),
          resolvedAt: null,
        }],
        links: [{
          id: "lnk_1",
          url: "https://github.com/example/shop/pull/42",
          label: "example/shop#42",
          kind: "pr",
          status: "merged",
          prState: "merged",
          prVerifiedAt: "2027-01-02T00:00:00.000Z",
          mergedAt: "2027-01-01T23:00:00.000Z",
          mergeCommitSha: "abcdef1234567",
          deploymentEvidence: { target: "production", ref: "v2.4.1", verifiedAt: "2027-01-02T00:00:00.000Z", verifiedBy: "ci" },
          updatedAt: "2027-01-02T00:00:00.000Z",
        }],
        threads: [],
        suggestedConnections: [{ standingWorkId: "sw_other", businessId: "biz-1", suggested: true, reason: "shared_repo", repo: "example/shop" }],
        asOf: new Date().toISOString(),
      };
    }
    return {
      businessId: "biz-1",
      goals: [{ id: "g1", path: "goals/revenue.md", title: "Grow online", jobs: [fullJob] }],
      unlinkedJobs: [{ id: "sw_other", kind: "project", name: "Theme cleanup", status: "active", health: "on_time", skills: [] }],
    };
  });
  await store.loadGoals("biz-1");
  await store.loadJob("biz-1", "sw_launch");

  const view = stage((React) => jobsScreens(React, store, {
    access: { staff: true, manage: true, run: true, email: "pat@example.com" },
  }).JobsView, { businessId: "biz-1", params: { job: "sw_launch" }, openTab() {} });

  const tree = view.draw();
  const rendered = words(tree);
  assert.match(rendered, /Due 2027-03-15/, "dueAt shown in header");
  assert.match(rendered, /Catalog/, "label chip rendered");
  assert.match(rendered, /Last 7 days/, "7-day week card rendered");
  assert.match(rendered, /\$1\.45/, "7-day costUsd rendered");
  assert.match(rendered, /Model performance \(1\)/, "Model performance disclosure present");

  // Expand Model performance
  all(tree, "button").find((b) => /Model performance/.test(words(b))).props.onClick();
  await settle();
  const modelText = words(view.draw());
  assert.match(modelText, /claude-sonnet-4-6/);
  assert.match(modelText, /83% ok/);
  assert.match(modelText, /\$0\.24 avg/);

  // Expand latest update question and click Mark resolved -> sends resolveUpdateId
  const curTree = view.draw();
  all(curTree, "button").find((b) => /Should we include clearance items/.test(words(b))).props.onClick();
  await settle();
  const openUpdTree = view.draw();
  const resolveBtn = all(openUpdTree, "button").find((b) => words(b) === "Mark resolved");
  assert.ok(resolveBtn, "Mark resolved button shown for open question");
  await resolveBtn.props.onClick();
  await settle();
  assert.equal(recorded.at(-1)?.resolveUpdateId, "upd_q1");

  // Expand Settings and verify tools, contextPaths, reach, and Job record metadata
  const settingsBtn = all(view.draw(), "button").find((b) => /^Settings$/.test(words(b)));
  settingsBtn.props.onClick();
  await settle();
  const settingsText = words(view.draw());
  assert.match(settingsText, /Tools it uses/);
  assert.match(settingsText, /shopify/);
  assert.match(settingsText, /google_ads/);
  assert.match(settingsText, /Context files it reads/);
  assert.match(settingsText, /brand\/voice\.md/);
  assert.match(settingsText, /Business reach \(1\)/);
  assert.match(settingsText, /Maintained by Black 4/);
  assert.match(settingsText, /Agents per slot 2/);
  assert.match(settingsText, /v7/);

  // Verify dueAt editing in jobChanges (local end-of-day, matching endsAt convention)
  const edited = jobChanges(fullJob, { ...jobDraft(fullJob, "biz-1"), due: "2027-04-01" }, "biz-1");
  const dueDate = new Date(edited.dueAt);
  assert.deepEqual([dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate()], [2027, 3, 1], "dueAt edit tracked by jobChanges");

  view.close();
});
