// 4e.1: "Needs an agent" and choosing another one — one reusable part for today's
// JobDetail and the new Jobs screen (#473), strictly obeying server state, permissions,
// pickable/unpickable choices, and conflict / turned-off sentences.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "job-agent-4e1-")), "plugin.mjs");
writeFileSync(
  copy,
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { workStore, jobsScreens, jobAgentControls };`,
);
const { workStore, jobsScreens, jobAgentControls, jobAgentState, jobNeedsAgent, jobAgentAssignError, workspaceCall } = await import(pathToFileURL(copy));

const SCOUT = "a".repeat(64);
const TWIN = "b".repeat(64);
const STAFF_AGENT = "c".repeat(64);

const sampleJob = (over = {}) => ({
  id: "sw_weekly01",
  kind: "recurring",
  name: "Weekly pricing check",
  summary: "Checks pricing gaps every Monday.",
  instructions: "Check weekly prices.",
  status: "active",
  health: "healthy",
  approval: "review",
  version: 2,
  allActive: false,
  businessIds: ["biz_alder"],
  goalPaths: [],
  skills: [],
  businessAgents: {
    biz_alder: { id: null, name: null, needs: "Needs an agent" },
  },
  ...over,
});

const sampleChoice = (over = {}) => ({
  businessId: "biz_alder",
  mayAssign: true,
  agents: [
    { id: SCOUT, name: "Scout", worksFor: "everyone", can: true, why: null },
    { id: TWIN, name: "Twin", worksFor: "everyone", can: false, why: "This agent is turned off." },
    { id: STAFF_AGENT, name: "Black 4 Ops", worksFor: "staff", can: false, why: "A customer wrote this job: Black 4 staff need to review it before a Black 4 agent can run it." },
  ],
  ...over,
});

test("4e.1: pure helpers obey only server state and never infer Needs an agent locally", () => {
  assert.equal(jobAgentState({ id: "sw_1" }, "biz_alder"), null);
  assert.equal(jobNeedsAgent({ id: "sw_1", status: "active" }, "biz_alder"), false);
  assert.equal(jobNeedsAgent({ id: "sw_1", businessAgents: { biz_alder: { id: null, name: null, needs: null } } }, "biz_alder"), false);
  assert.equal(jobNeedsAgent({ id: "sw_1", businessAgents: { biz_alder: { id: null, name: null, needs: "Needs an agent" } } }, "biz_alder"), true);
  assert.equal(jobNeedsAgent({ id: "sw_1", agent: { id: null, name: null, needs: "Needs an agent" } }, "biz_alder"), true);
  assert.match(jobAgentAssignError({ code: "job_agent_changed" }), /Someone else just changed/);
  assert.match(jobAgentAssignError({ code: "agent_not_here" }), /turned off or no longer works/);
});

test("4e.1: JobAgentControl works standalone (ready unchanged for #473) with pickable vs unpickable agents and server reasons", async () => {
  const calls = [];
  const view = drawn((React) => jobAgentControls(React).JobAgentControl, {
    agent: { id: null, name: null, needs: "Needs an agent" },
    choice: sampleChoice(),
    onAssign: async (agentId, expectedAgentId) => {
      calls.push({ agentId, expectedAgentId });
      return { status: "changed", agent: { id: agentId, name: "Scout", needs: null } };
    },
  });

  const initial = await view.text();
  assert.match(initial, /Needs an agent/);
  assert.match(initial, /Choose an agent/);

  await view.click("Choose an agent");
  const openText = await view.text();
  assert.match(openText, /Available agents/);
  assert.match(openText, /Scout/);
  assert.match(openText, /Can't take this job/);
  assert.match(openText, /Twin/);
  assert.match(openText, /This agent is turned off\./);
  assert.match(openText, /Black 4 Ops/);
  assert.match(openText, /A customer wrote this job: Black 4 staff need to review it/);

  // Only pickable agents render as clickable SelectRows; unpickable ones are non-interactive rows.
  const nodes = await view.settle();
  const rowButtons = nodes.filter((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  assert.equal(rowButtons.length, 1, "only Scout is clickable");
  rowButtons[0].props.onClick();
  await view.settle();

  assert.deepEqual(calls, [{ agentId: SCOUT, expectedAgentId: null }]);
});

test("4e.1: read-only viewer (mayAssign: false) never sees Choose or Change controls", async () => {
  const view = drawn((React) => jobAgentControls(React).JobAgentControl, {
    agent: { id: null, name: null, needs: "Needs an agent" },
    choice: { businessId: "biz_alder", mayAssign: false, agents: [] },
    onAssign: async () => ({ status: "changed" }),
  });

  const text = await view.text();
  assert.match(text, /Needs an agent/);
  assert.match(text, /Ask an admin to choose one/);
  assert.doesNotMatch(text, /Choose an agent|Change agent|Unassign agent/);
});

test("4e.1: concurrent assignment conflict and turned-off agent each end in a clear sentence with Refresh", async () => {
  let refreshed = 0;
  const responses = [
    { status: "refused", code: "job_agent_changed", reason: "Someone else just assigned this job to Scout. Refresh before changing it." },
    { status: "refused", code: "agent_not_here", reason: "Scout was turned off and can no longer take this job. Choose another agent." },
  ];
  const view = drawn((React) => jobAgentControls(React).JobAgentControl, {
    agent: { id: null, name: null, needs: "Needs an agent" },
    choice: sampleChoice(),
    onAssign: async () => responses.shift(),
    onRefresh: () => { refreshed += 1; },
  });

  await view.click("Choose an agent");
  const pickScout = async () => {
    const nodes = await view.settle();
    const rowBtn = nodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row");
    assert.ok(rowBtn, "Scout row rendered");
    rowBtn.props.onClick();
  };

  await pickScout();
  const conflictText = await view.text();
  assert.match(conflictText, /Couldn't change agent/);
  assert.match(conflictText, /Someone else just assigned this job to Scout\. Refresh before changing it\./);

  await pickScout();
  const offText = await view.text();
  assert.match(offText, /Scout was turned off and can no longer take this job\. Choose another agent\./);

  await view.click("Refresh");
  assert.equal(refreshed, 1);
});

test("4e.1: today's JobDetail shows Needs an agent and calls assign_owner with expectedAgent, then refreshes", async () => {
  const calls = [];
  let assigned = { id: null, name: null, needs: "Needs an agent" };
  const store = workStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_goals_and_jobs") {
      return {
        businessId: "biz_alder",
        goals: [],
        unlinkedJobs: [{ id: "sw_weekly01", name: "Weekly pricing check", status: "active", health: "healthy", kind: "recurring", agent: assigned, skills: [], goalPaths: [], lastResult: null }],
        gaps: { goalsWithoutJobs: [], jobsMissingSkills: [], jobsNotHealthy: [] },
      };
    }
    if (name === "get_standing_work") {
      return {
        job: sampleJob({ businessAgents: { biz_alder: assigned } }),
        agentChoice: sampleChoice(),
        reach: [],
        runs: [],
        models: [],
        threads: [],
        updates: [],
        links: [],
      };
    }
    if (name === "assign_owner") {
      assigned = { id: args.agent, name: args.agent === SCOUT ? "Scout" : null, needs: args.agent ? null : "Needs an agent" };
      return {
        changed: 1,
        unchanged: 0,
        refused: 0,
        results: [{ kind: "job", id: "sw_weekly01", status: "changed", agents: { biz_alder: assigned } }],
      };
    }
    return {};
  });

  await store.loadGoals("biz_alder", { force: true });
  await store.loadJob("biz_alder", "sw_weekly01", { force: true });

  const view = drawn((React) => jobsScreens(React, store).JobDetail, {
    businessId: "biz_alder",
    jobId: "sw_weekly01",
    compact: true,
    onBack: () => {},
  });

  const before = await view.text();
  assert.match(before, /Needs an agent/);
  assert.match(before, /Choose an agent/);

  await view.click("Choose an agent");
  const nodes = await view.settle();
  const scoutBtn = nodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row" && JSON.stringify(n.props?.children ?? "").includes("Scout"));
  assert.ok(scoutBtn, "Scout selectable inside JobDetail");
  scoutBtn.props.onClick();

  const after = await view.text();
  assert.match(after, /Scout/);
  assert.match(after, /Change agent/);
  assert.doesNotMatch(after, /No active agent is assigned/);

  const assignCall = calls.find(([name]) => name === "assign_owner");
  assert.deepEqual(assignCall, [
    "assign_owner",
    { agent: SCOUT, expectedAgent: null, jobIds: ["sw_weekly01"], businessId: "biz_alder" },
  ]);
});

test("4e.1: workspaceCall scopes assign_owner to the active business and a single known job", async () => {
  const sent = [];
  const scope = { valid: () => true };
  const current = { current: { businessId: "biz_alder", name: "Alder" }, account: { email: "admin@alder.test", name: "Admin" }, staff: false };
  const call = workspaceCall(scope, current, async (name, args) => {
    sent.push([name, args]);
    if (name === "get_goals_and_jobs") {
      return { businessId: "biz_alder", goals: [], unlinkedJobs: [{ id: "sw_weekly01", name: "Weekly pricing check" }] };
    }
    return { changed: 1, unchanged: 0, refused: 0, results: [{ kind: "job", id: "sw_weekly01", status: "changed" }] };
  });

  await call("get_goals_and_jobs", { businessId: "biz_alder" });
  await call("assign_owner", { agent: SCOUT, expectedAgent: null, jobIds: ["sw_weekly01"], businessId: "biz_alder" });
  assert.equal(sent.length, 2);

  // Refuses other business, unknown job, multiple jobs, reviewIds, or person changes.
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_weekly01"], businessId: "biz_other" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_unknown"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_weekly01", "sw_other"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_weekly01"], reviewIds: ["rv_1"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { person: "me", jobIds: ["sw_weekly01"], businessId: "biz_alder" }), /Business changed/);
});
