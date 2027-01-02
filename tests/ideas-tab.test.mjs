// Ideas tab in Jobs (34_IDEAS.md, 696 server contract):
// - Pure backlog model, status/health safety (ideas never show Needs an agent / Late / Not working)
// - Store reads/writes (list_standing_work, create_standing_work, update_standing_work, assign_owner)
// - workspaceCall scope guard (ideaIds survive get_goals_and_jobs refreshes; fail-closed on foreign ids)
// - Buzz UI kit rendering (Ideas tab beside Jobs, backlog cards, drag/keyboard reorder, Start, Join, Not doing)
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "ideas-tab-")), "plugin.mjs");
writeFileSync(
  copy,
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { workStore, jobsScreens, workHealth, workMissingAgent, workNeedsAttention, workHeldUpOn };`,
);
const {
  workStore,
  jobsScreens,
  ideasScreens,
  jobLook,
  jobsStanding,
  workHealth,
  workMissingAgent,
  workNeedsAttention,
  workHeldUpOn,
  workIsIdea,
  ideasList,
  ideasCount,
  ideasSubtitle,
  ideasReorderTarget,
  ideasMoveStep,
  ideasApplyOrder,
  ideasFilter,
  ideasJoinCandidates,
  ideasMayManage,
  ideasMayAct,
  workspaceCall,
} = await import(pathToFileURL(copy));

const BIZ = "biz_meadow";

const sampleIdea = (over = {}) => ({
  id: "sw_idea01",
  kind: "project",
  name: "Launch seasonal referral offer",
  summary: "Reward repeat buyers who share with a friend.",
  why: "Word of mouth is our highest-margin channel.",
  instructions: "",
  status: "idea",
  health: "late",
  version: 3,
  ideaPosition: 100,
  allActive: false,
  businessIds: [BIZ],
  goalPaths: ["goals/grow-repeat.md"],
  skills: [],
  agent: { id: null, name: null, needs: "Needs an agent" },
  businessAgents: { [BIZ]: { id: null, name: null, needs: "Needs an agent" } },
  ...over,
});

const sampleGoalsData = (over = {}) => ({
  businessId: BIZ,
  ideaCount: 2,
  goals: [
    {
      id: "goal_1",
      path: "goals/grow-repeat.md",
      title: "Grow repeat orders",
      jobs: [
        {
          id: "sw_job01",
          kind: "project",
          name: "Referral landing page refresh",
          summary: "Updates referral hero copy.",
          status: "active",
          health: "on_time",
          version: 4,
          goalPaths: ["goals/grow-repeat.md"],
        },
      ],
    },
  ],
  unlinkedJobs: [
    {
      id: "sw_job02",
      kind: "recurring",
      name: "Weekly margin report",
      summary: "Summarizes gross margin each Monday.",
      status: "active",
      health: "on_time",
      version: 2,
    },
    {
      id: "sw_done01",
      kind: "project",
      name: "Archived campaign",
      status: "done",
      health: "done",
      version: 1,
    },
  ],
  ...over,
});

test("ideas never display Needs an agent, Running late, Not working, or attention cues", () => {
  const idea = sampleIdea({
    health: "failing",
    waitingReviews: 2,
    latestUpdate: { kind: "blocker", body: "Blocked", createdAt: "2027-01-01T10:00:00Z" },
  });
  assert.equal(workIsIdea(idea), true);
  assert.deepEqual(jobLook(idea), { tone: "off", label: "Idea" });
  assert.equal(workHealth(idea).word, "Idea");
  assert.equal(workMissingAgent(idea), false);
  assert.equal(workNeedsAttention(idea), false);
  assert.equal(workHeldUpOn(idea), null);

  const standing = jobsStanding([idea]);
  assert.equal(standing.reduce((sum, item) => sum + item.count, 0), 0);
});

test("ideasCount prefers loaded ideas list, falls back to goalsData.ideaCount, and defaults to 0 pre-696", () => {
  assert.equal(ideasCount({ ideaCount: 5 }, null), 5);
  assert.equal(ideasCount({ ideaCount: 5 }, { jobs: [{ id: "a" }, { id: "b" }], ideaCount: 2 }), 2);
  assert.equal(ideasCount({}, null), 0);
  assert.equal(ideasCount(null, null), 0);
});

test("drag and keyboard reorder helpers compute exact beforeIdeaId targets", () => {
  const items = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  // Drag a down onto c -> places right after c (before d)
  assert.deepEqual(ideasReorderTarget(items, "a", "c"), { changed: true, beforeIdeaId: "d" });
  // Drag a down onto last item d -> moves to end (beforeIdeaId: null)
  assert.deepEqual(ideasReorderTarget(items, "a", "d"), { changed: true, beforeIdeaId: null });
  // Drag d up onto b -> places right before b
  assert.deepEqual(ideasReorderTarget(items, "d", "b"), { changed: true, beforeIdeaId: "b" });
  // No-op on self
  assert.deepEqual(ideasReorderTarget(items, "b", "b"), { changed: false, beforeIdeaId: null });

  // Keyboard / menu steps
  assert.deepEqual(ideasMoveStep(items, "a", -1), { changed: false, beforeIdeaId: null });
  assert.deepEqual(ideasMoveStep(items, "b", -1), { changed: true, beforeIdeaId: "a" });
  assert.deepEqual(ideasMoveStep(items, "b", 1), { changed: true, beforeIdeaId: "d" });
  assert.deepEqual(ideasMoveStep(items, "c", 1), { changed: true, beforeIdeaId: null });
  assert.deepEqual(ideasMoveStep(items, "d", 1), { changed: false, beforeIdeaId: null });
  assert.deepEqual(ideasMoveStep(items, "d", "top"), { changed: true, beforeIdeaId: "a" });
  assert.deepEqual(ideasMoveStep(items, "a", "bottom"), { changed: true, beforeIdeaId: null });

  // Optimistic array ordering matches server beforeIdeaId contract
  assert.deepEqual(ideasApplyOrder(items, "a", "d").map((x) => x.id), ["b", "c", "a", "d"]);
  assert.deepEqual(ideasApplyOrder(items, "a", null).map((x) => x.id), ["b", "c", "d", "a"]);
  assert.deepEqual(ideasApplyOrder(items, "d", "b").map((x) => x.id), ["a", "d", "b", "c"]);
});

test("ideasFilter, ideasSubtitle, ideasJoinCandidates, and permissions", () => {
  const goalsData = sampleGoalsData();
  const a = sampleIdea({ id: "i1", name: "Referral offer", businessAgents: { [BIZ]: { id: "ag1", name: "Scout" } } });
  const b = sampleIdea({ id: "i2", name: "Holiday lookbook", why: "Seasonal catalog", goalPaths: [], businessAgents: {} });

  assert.match(ideasSubtitle(a, goalsData, BIZ), /Word of mouth.*Planned for Scout/);
  assert.doesNotMatch(ideasSubtitle(a, goalsData, BIZ), /Needs an agent/i);
  assert.deepEqual(ideasFilter([a, b], { search: "scout", goalsData, businessId: BIZ }).map((x) => x.id), ["i1"]);
  assert.deepEqual(ideasFilter([a, b], { goalPath: "goals/grow-repeat.md", goalsData, businessId: BIZ }).map((x) => x.id), ["i1"]);

  // Join candidates exclude done jobs and rank overlapping words first
  const candidates = ideasJoinCandidates(goalsData, a, "");
  assert.deepEqual(candidates.map((j) => j.id), ["sw_job01", "sw_job02"]);

  // Permissions: same as job permissions today
  assert.equal(ideasMayManage({ staff: false, manage: false, create: false }), false);
  assert.equal(ideasMayManage({ staff: false, manage: false, create: true }), true);
  assert.equal(ideasMayAct(a, BIZ, { staff: false, manage: true, create: true }), true);
  assert.equal(ideasMayAct(sampleIdea({ personal: true, owner: "alex@example.com" }), BIZ, { staff: false, manage: false, create: true, email: "alex@example.com" }), true);
  assert.equal(ideasMayAct(sampleIdea({ personal: true, owner: "alex@example.com" }), BIZ, { staff: false, manage: false, create: true, email: "other@example.com" }), false);
});

test("workStore executes exact 696 calls for list, create, reorder, start, dismiss, and join", async () => {
  const calls = [];
  const idea1 = sampleIdea({ id: "sw_idea01", version: 3 });
  const idea2 = sampleIdea({ id: "sw_idea02", name: "Second idea", version: 5, ideaPosition: 200 });
  const store = workStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 2, jobs: [idea1, idea2] };
    if (name === "get_goals_and_jobs") return sampleGoalsData();
    if (name === "get_standing_work") return { job: args.standingWorkId === "sw_idea02" ? idea2 : idea1 };
    if (name === "create_standing_work") return { job: sampleIdea({ id: "sw_idea03", name: args.name, version: 1 }) };
    if (name === "update_standing_work") return { job: { ...idea1, status: args.status ?? "idea", version: (args.expectedVersion ?? 3) + 1 } };
    if (name === "assign_owner") return { changed: 1, refused: 0, results: [{ id: "sw_idea01", status: "changed", agents: { [BIZ]: { id: "ag1", name: "Scout" } } }] };
    return {};
  });

  const loaded = await store.loadIdeas(BIZ);
  assert.deepEqual(ideasList(loaded).map((j) => j.id), ["sw_idea01", "sw_idea02"]);
  assert.deepEqual(calls[0], { name: "list_standing_work", args: { businessId: BIZ, status: "idea" } });

  // Create idea with title alone (no instructions required)
  calls.length = 0;
  await store.createIdea(BIZ, { name: "Test newsletter" });
  const createCall = calls.find((c) => c.name === "create_standing_work");
  assert.deepEqual(createCall.args, { kind: "project", status: "idea", name: "Test newsletter", businessIds: [BIZ] });

  // Reorder idea to end (beforeIdeaId: null)
  calls.length = 0;
  await store.reorderIdea(BIZ, "sw_idea01", null, 3);
  const reorderCall = calls.find((c) => c.name === "update_standing_work");
  assert.deepEqual(reorderCall.args, { standingWorkId: "sw_idea01", expectedVersion: 3, beforeIdeaId: null });

  // Start idea + assign agent: saves edits while STILL an idea, then uses assign_owner({ start: true })
  calls.length = 0;
  await store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, kind: "project", instructions: "Ship the referral flow", agentId: "ag1", expectedAgentId: null });
  const editCall = calls.find((c) => c.name === "update_standing_work");
  assert.deepEqual(editCall.args, { standingWorkId: "sw_idea01", expectedVersion: 3, instructions: "Ship the referral flow" });
  assert.equal(editCall.args.status, undefined, "edits save while job is still an idea (never pre-activates)");
  const assignCall = calls.find((c) => c.name === "assign_owner");
  assert.deepEqual(assignCall.args, { businessId: BIZ, jobIds: ["sw_idea01"], agent: "ag1", expectedAgent: null, start: true });

  // Start alone (no agent): activates via update_standing_work({ status: "active" })
  calls.length = 0;
  await store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, kind: "project", instructions: "Ship solo" });
  const soloStart = calls.find((c) => c.name === "update_standing_work");
  assert.deepEqual(soloStart.args, { standingWorkId: "sw_idea01", expectedVersion: 3, status: "active", instructions: "Ship solo" });
  assert.equal(calls.some((c) => c.name === "assign_owner"), false);

  // Not doing
  calls.length = 0;
  await store.dismissIdea(BIZ, "sw_idea01", 3);
  const dismissCall = calls.find((c) => c.name === "update_standing_work");
  assert.deepEqual(dismissCall.args, { standingWorkId: "sw_idea01", expectedVersion: 3, status: "done" });

  // Join another job
  calls.length = 0;
  await store.joinIdea(BIZ, "sw_idea01", "sw_job01", 3);
  const joinCall = calls.find((c) => c.name === "update_standing_work");
  assert.deepEqual(joinCall.args, { standingWorkId: "sw_idea01", expectedVersion: 3, status: "done", joinJobId: "sw_job01" });
});

test("workspaceCall keeps ideaIds across get_goals_and_jobs refreshes and fails closed on foreign ids", async () => {
  const scope = { valid: () => true };
  const current = { current: { businessId: BIZ }, account: { name: "Alex", email: "alex@example.com" }, staff: false };
  const invoked = [];
  const call = workspaceCall(scope, current, async (name, args) => {
    invoked.push({ name, args });
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 2, jobs: [sampleIdea({ id: "sw_idea01" }), sampleIdea({ id: "sw_idea02" })] };
    if (name === "get_goals_and_jobs") return sampleGoalsData();
    if (name === "update_standing_work") return { job: { id: args.standingWorkId, status: args.status ?? "idea" } };
    if (name === "assign_owner") return { changed: 1, results: [{ id: args.jobIds[0], status: "changed" }] };
    return {};
  });

  await call("list_standing_work", { businessId: BIZ, status: "idea" });
  // Background goals refresh clears `jobs` but MUST NOT wipe `ideaIds`
  await call("get_goals_and_jobs", { businessId: BIZ });

  // Reorder known idea ahead of another known idea -> allowed
  await call("update_standing_work", { standingWorkId: "sw_idea01", expectedVersion: 3, beforeIdeaId: "sw_idea02" });
  // Reorder known idea to end -> allowed
  await call("update_standing_work", { standingWorkId: "sw_idea01", expectedVersion: 3, beforeIdeaId: null });
  // Join known idea into known job in same business -> allowed
  await call("update_standing_work", { standingWorkId: "sw_idea01", expectedVersion: 3, status: "done", joinJobId: "sw_job01" });
  // Pre-assign agent on known idea -> allowed
  await call("assign_owner", { businessId: BIZ, jobIds: ["sw_idea01"], agent: "ag1", expectedAgent: null });
  // Assign and start known idea -> allowed
  await call("assign_owner", { businessId: BIZ, jobIds: ["sw_idea01"], agent: "ag1", expectedAgent: null, start: true });
  // assign_owner with start: true on approver or non-boolean start -> rejected
  await assert.rejects(
    () => call("assign_owner", { businessId: BIZ, jobIds: ["sw_idea01"], approver: "anyone", start: true }),
    /Business changed/,
  );

  // Foreign beforeIdeaId -> rejected
  await assert.rejects(
    () => call("update_standing_work", { standingWorkId: "sw_idea01", expectedVersion: 3, beforeIdeaId: "sw_foreign_idea" }),
    /Business changed/,
  );
  // Foreign joinJobId -> rejected
  await assert.rejects(
    () => call("update_standing_work", { standingWorkId: "sw_idea01", expectedVersion: 3, status: "done", joinJobId: "sw_foreign_job" }),
    /Business changed/,
  );
  // Cross-business list_standing_work -> rejected
  await assert.rejects(
    () => call("list_standing_work", { businessId: "biz_other", status: "idea" }),
    /Business changed/,
  );
});

test("JobsView shows Ideas tab with count badge and IdeasView renders backlog, actions, and drag reorder", async () => {
  const idea1 = sampleIdea({ id: "sw_idea01", name: "First priority idea" });
  const idea2 = sampleIdea({ id: "sw_idea02", name: "Second priority idea", why: "Customers ask often" });
  const calls = [];
  const store = workStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "get_goals_and_jobs") return sampleGoalsData({ ideaCount: 2 });
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 2, jobs: [idea1, idea2] };
    if (name === "get_standing_work") return { job: args.standingWorkId === "sw_idea02" ? idea2 : idea1, agentChoice: { mayAssign: true, agents: [{ id: "ag1", name: "Scout", worksFor: "team", can: true }] } };
    if (name === "update_standing_work") return { job: { ...idea1, status: args.status ?? "idea", version: (args.expectedVersion ?? 3) + 1 } };
    if (name === "get_business_skills") return { folders: [] };
    return {};
  });
  await store.loadGoals(BIZ);
  await store.loadIdeas(BIZ);
  const access = { staff: false, manage: true, create: true, run: true, people: true, email: "alex@example.com" };

  // 1. JobsView renders Ideas tab with count badge beside Jobs
  const jobsScreen = drawn((React) => jobsScreens(React, store, { access }).JobsView, { businessId: BIZ, compact: false, params: {} });
  const jobsText = await jobsScreen.text();
  assert.match(jobsText, /Ideas · 2/);

  // 2. IdeasView renders ordered backlog with Start, New idea, drag caption, and zero "Needs an agent"
  let openedJob = null;
  const ideasScreen = drawn(
    (React) => ideasScreens(React, store, { access }).IdeasView,
    { businessId: BIZ, goalsData: store.goals(BIZ).data, compact: false, onOpenJob: (id) => { openedJob = id; } },
  );
  const text = await ideasScreen.text();
  assert.match(text, /First priority idea/);
  assert.match(text, /Second priority idea/);
  assert.match(text, /New idea/);
  assert.match(text, /Start/);
  assert.match(text, /Drag ideas to set priority/);
  assert.doesNotMatch(text, /Needs an agent/i);

  // 3. Clicking Start opens the Start form and starting calls update_standing_work(status: "active")
  await ideasScreen.click("Start");
  const startFormText = await ideasScreen.text();
  assert.match(startFormText, /Start: First priority idea/);
  assert.match(startFormText, /Start job/);
  await ideasScreen.click("Start job");
  await ideasScreen.settle();
  const startCall = calls.find((c) => c.name === "update_standing_work" && c.args.status === "active");
  assert.ok(startCall, `Start job called update_standing_work with status: active (got: ${JSON.stringify(calls.map((c) => c.name))})`);
  assert.equal(startCall.args.standingWorkId, "sw_idea01");
  assert.equal(openedJob, "sw_idea01");
});

test("done job endings show Not doing, Joined (with link), or Done, and only Not doing returns to Ideas", async () => {
  const notDoing = { id: "sw_nd01", kind: "project", name: "Skipped campaign", status: "done", ending: "not_doing", version: 4, businessIds: [BIZ] };
  const joined = { id: "sw_jn01", kind: "project", name: "Duplicate referral idea", status: "done", ending: "joined", joinedJobId: "sw_job01", version: 5, businessIds: [BIZ] };
  const finished = { id: "sw_fin01", kind: "project", name: "Shipped campaign", status: "done", ending: "finished", version: 6, businessIds: [BIZ] };
  const legacyDone = { id: "sw_old01", kind: "project", name: "Old done job", status: "done", version: 2, businessIds: [BIZ] };

  assert.deepEqual(jobLook(notDoing), { tone: "off", label: "Not doing" });
  assert.deepEqual(jobLook(joined), { tone: "off", label: "Joined" });
  assert.deepEqual(jobLook(finished), { tone: "good", label: "Done" });
  assert.deepEqual(jobLook(legacyDone), { tone: "good", label: "Done" });
  assert.equal(workHealth(notDoing).word, "Not doing");
  assert.equal(workHealth(joined).word, "Joined");
  assert.equal(jobsStanding([notDoing, joined, finished]).reduce((sum, item) => sum + item.count, 0), 0);

  const calls = [];
  const goalsData = sampleGoalsData({
    unlinkedJobs: [...sampleGoalsData().unlinkedJobs, notDoing, joined, finished],
  });
  const byId = { sw_nd01: notDoing, sw_jn01: joined, sw_fin01: finished };
  const store = workStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "get_goals_and_jobs") return goalsData;
    if (name === "get_standing_work") return { job: byId[args.standingWorkId] ?? finished };
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 0, jobs: [] };
    if (name === "update_standing_work") return { job: { ...notDoing, status: args.status, version: (args.expectedVersion ?? 4) + 1 } };
    return {};
  });
  await store.loadGoals(BIZ);
  const access = { staff: false, manage: true, create: true, run: true, people: true, email: "alex@example.com" };

  // 1. Not doing detail offers "Back to ideas" and calls update_standing_work(status: "idea")
  let restoredId = null;
  const ndScreen = drawn(
    (React) => jobsScreens(React, store, { access }).JobDetail,
    { businessId: BIZ, jobId: "sw_nd01", compact: false, onRestoredIdea: (id) => { restoredId = id; } },
  );
  const ndText = await ndScreen.text();
  assert.match(ndText, /Not doing/);
  assert.match(ndText, /Back to ideas/);
  await ndScreen.click("Back to ideas");
  await ndScreen.settle();
  const restoreCall = calls.find((c) => c.name === "update_standing_work" && c.args.status === "idea");
  assert.ok(restoreCall, "Back to ideas called update_standing_work with status: idea");
  assert.equal(restoreCall.args.standingWorkId, "sw_nd01");
  assert.equal(restoreCall.args.expectedVersion, 4);
  assert.equal(restoredId, "sw_nd01");

  // 2. Joined detail shows "Joined", links to target job, and does NOT offer "Back to ideas" or "Reopen"
  let openedTarget = null;
  const jnScreen = drawn(
    (React) => jobsScreens(React, store, { access }).JobDetail,
    { businessId: BIZ, jobId: "sw_jn01", compact: false, onSelectJob: (id) => { openedTarget = id; } },
  );
  const jnText = await jnScreen.text();
  assert.match(jnText, /Joined/);
  assert.match(jnText, /Referral landing page refresh/);
  assert.doesNotMatch(jnText, /Back to ideas/);
  assert.doesNotMatch(jnText, /\bReopen\b/);
  await jnScreen.click("Open Referral landing page refresh");
  assert.equal(openedTarget, "sw_job01");

  // 3. Finished job shows Done / Reopen and never offers "Back to ideas"
  const finScreen = drawn(
    (React) => jobsScreens(React, store, { access }).JobDetail,
    { businessId: BIZ, jobId: "sw_fin01", compact: false },
  );
  const finText = await finScreen.text();
  assert.match(finText, /Reopen/);
  assert.doesNotMatch(finText, /Back to ideas/);
});

test("startIdea with an agent refuses cleanly on person-required or agent refusal and blocks stale concurrent starts", async () => {
  const PERSON_REQUIRED = "Press Start in Ideas, or ask again in a new chat message. A scheduled run cannot start an idea.";
  const idea1 = sampleIdea({ id: "sw_idea01", version: 3, instructions: "" });
  const calls = [];
  let currentJob = idea1;
  let refusalReason = PERSON_REQUIRED;
  let concurrentStartAfterRead = false;

  const store = workStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "get_goals_and_jobs") return sampleGoalsData({ ideaCount: 1 });
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 1, jobs: [currentJob] };
    if (name === "get_standing_work") {
      const snapshot = currentJob;
      if (concurrentStartAfterRead) {
        // Simulate another person starting the idea right after the form's read, before our write lands.
        concurrentStartAfterRead = false;
        currentJob = { ...currentJob, status: "active", version: snapshot.version + 1, businessAgents: { [BIZ]: { id: "ag1", name: "Scout" } } };
      }
      return {
        job: snapshot,
        agentChoice: {
          mayAssign: true,
          agents: [
            { id: "ag1", name: "Scout", worksFor: "team", can: true },
            { id: "ag2", name: "Relay", worksFor: "team", can: true },
          ],
        },
      };
    }
    if (name === "update_standing_work") {
      if (typeof args.expectedVersion === "number" && args.expectedVersion !== currentJob.version) {
        throw new Error("Version conflict: this job was updated by someone else.");
      }
      currentJob = { ...currentJob, ...args, status: args.status ?? currentJob.status, version: (args.expectedVersion ?? 3) + 1 };
      return { job: currentJob };
    }
    if (name === "assign_owner") {
      return {
        changed: 0,
        unchanged: 0,
        refused: 1,
        results: [{ id: "sw_idea01", status: "refused", code: "person_required", reason: refusalReason }],
      };
    }
    return {};
  });
  await store.loadGoals(BIZ);
  await store.loadIdeas(BIZ);

  // 1. UI Start with pre-assigned agent hides "Choose later", shows the existing agent,
  // propagates the exact 696 person-required refusal, and never calls onStarted
  let openedJob = null;
  currentJob = sampleIdea({ id: "sw_idea01", version: 3, instructions: "", businessAgents: { [BIZ]: { id: "ag1", name: "Scout" } } });
  await store.loadIdeas(BIZ, { force: true });
  const access = { staff: false, manage: true, create: true, run: true, people: true, email: "alex@example.com" };
  const ideasScreen = drawn(
    (React) => ideasScreens(React, store, { access }).IdeasView,
    { businessId: BIZ, goalsData: store.goals(BIZ).data, compact: false, onOpenJob: (id) => { openedJob = id; } },
  );
  await ideasScreen.click("Start");
  await ideasScreen.settle();
  const formWithAgentText = await ideasScreen.text();
  assert.match(formWithAgentText, /Scout/);
  assert.doesNotMatch(formWithAgentText, /Choose later/, "Start form omits Choose later when an idea already has a planned agent");
  await ideasScreen.click("Start job");
  await ideasScreen.settle();
  const uiAfterRefusal = await ideasScreen.text();
  assert.match(uiAfterRefusal, /Press Start in Ideas, or ask again in a new chat message\. A scheduled run cannot start an idea\./);
  assert.equal(openedJob, null, "refused UI start never reports success or opens the job");
  assert.ok(calls.some((c) => c.name === "assign_owner" && c.args.start === true), "UI Start with agent called assign_owner({ start: true })");

  // 1b. UI Start on an idea with NO planned agent keeps "Choose later"
  currentJob = sampleIdea({ id: "sw_idea01", version: 3, instructions: "" });
  await store.loadIdeas(BIZ, { force: true });
  await store.loadJob(BIZ, "sw_idea01", { force: true });
  const unassignedScreen = drawn(
    (React) => ideasScreens(React, store, { access }).IdeasView,
    { businessId: BIZ, goalsData: store.goals(BIZ).data, compact: false },
  );
  await unassignedScreen.click("Start");
  await unassignedScreen.settle();
  const formWithoutAgentText = await unassignedScreen.text();
  assert.match(formWithoutAgentText, /Choose later/, "Start form offers Choose later when an idea has no agent yet");

  // Also assert store-level refusal with edits: edits stay status="idea", assign_owner({ start: true }) fails with person-required text
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", version: 3, instructions: "" });
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, instructions: "Draft plan", agentId: "ag1", expectedAgentId: null }),
    (err) => {
      assert.equal(err.message, PERSON_REQUIRED);
      return true;
    },
  );
  const editCall = calls.find((c) => c.name === "update_standing_work");
  assert.equal(editCall.args.status, undefined, "form edits must NOT activate before assign_owner");
  assert.equal(editCall.args.expectedVersion, 3);
  const startAssignCall = calls.find((c) => c.name === "assign_owner");
  assert.equal(startAssignCall.args.start, true);
  assert.equal(currentJob.status, "idea", "refused assign_owner leaves the job as an idea");
  assert.equal(openedJob, null, "refused start never reports success or opens the job");

  // 2. Agent-specific refusal reason is surfaced verbatim
  refusalReason = "Scout can't run this job until staff review it.";
  currentJob = sampleIdea({ id: "sw_idea01", version: 3 });
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, agentId: "ag1", expectedAgentId: null }),
    (err) => {
      assert.equal(err.message, refusalReason);
      return true;
    },
  );

  // 2b. Explicit expectedAgentId: null is preserved even when someone else concurrently assigned an agent
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", version: 3, businessAgents: { [BIZ]: { id: "ag2", name: "Relay" } } });
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, agentId: "ag1", expectedAgentId: null }),
    () => true,
  );
  const preserveNullCall = calls.find((c) => c.name === "assign_owner");
  assert.equal(preserveNullCall.args.expectedAgent, null, "explicit expectedAgentId: null must not fall back to a concurrently assigned agent");

  // 3. Start NEVER clears an existing planned agent (even if someone tries agentId: null or races with another person's Start)
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", version: 3, businessAgents: { [BIZ]: { id: "ag1", name: "Scout" } } });
  concurrentStartAfterRead = true;
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, agentId: null, expectedAgentId: "ag1" }),
    /Remove the agent on the idea/i,
  );
  assert.equal(calls.some((c) => c.name === "assign_owner"), false, "Start never calls assign_owner to clear a planned agent");
  assert.equal(calls.some((c) => c.name === "update_standing_work"), false, "Start never writes when trying to clear a planned agent");
  assert.equal(currentJob.status, "active");
  assert.equal(currentJob.businessAgents[BIZ].id, "ag1", "concurrently started active job keeps its agent intact");

  // 3b. Race after form read when starting an unassigned idea ("Choose later"): another person starts and assigns ag1
  // between get_standing_work and update_standing_work -> update_standing_work fails on expectedVersion, assign_owner is never called
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", version: 3 });
  concurrentStartAfterRead = true;
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, agentId: null, expectedAgentId: null }),
    /Version conflict/i,
  );
  assert.equal(calls.some((c) => c.name === "assign_owner"), false, "Choose later Start never calls assign_owner");
  assert.equal(currentJob.status, "active");
  assert.equal(currentJob.businessAgents[BIZ].id, "ag1", "active job keeps the agent assigned by the winning Start");

  // 4. Another person already started the idea while the form was open -> refuses without writing edits to the active job
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", status: "active", version: 4 });
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, instructions: "Stale form edit", agentId: "ag1", expectedAgentId: null }),
    /already started or closed/i,
  );
  assert.equal(calls.some((c) => c.name === "update_standing_work"), false, "never writes edits to an already-active job");
  assert.equal(calls.some((c) => c.name === "assign_owner"), false, "never reassigns an already-active job");

  // 5. Another person edited the idea (still status="idea", version bumped 3 -> 4) -> refuses on original form version
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", status: "idea", version: 4 });
  await assert.rejects(
    () => store.startIdea(BIZ, "sw_idea01", { expectedVersion: 3, instructions: "Stale edit", agentId: "ag1", expectedAgentId: null }),
    /changed this idea/i,
  );
  assert.equal(calls.some((c) => c.name === "update_standing_work"), false);
});

test("panel degrades cleanly on a pre-696 server without ideaCount or status=idea", async () => {
  const store = workStore(async (name) => {
    if (name === "get_goals_and_jobs") return sampleGoalsData({ ideaCount: undefined });
    if (name === "list_standing_work") throw new Error("Unknown status: idea");
    if (name === "get_business_skills") return { folders: [] };
    return {};
  });
  await store.loadGoals(BIZ);
  const access = { staff: false, manage: true, create: true, run: true, people: true, email: "alex@example.com" };
  const jobsScreen = drawn((React) => jobsScreens(React, store, { access }).JobsView, { businessId: BIZ, compact: false, params: {} });
  const text = await jobsScreen.text();
  assert.match(text, /Referral landing page refresh/);
  assert.match(text, /Ideas/);
  assert.doesNotMatch(text, /Ideas · /);
});

test("opening an idea via a Jobs link offers Start, Join another job, and Not doing — never Mark done or Mark as stuck", async () => {
  const idea1 = sampleIdea({ id: "sw_idea01", name: "Explore referral rewards", why: "Customers asked for a share link." });
  const store = workStore(async (name, args) => {
    if (name === "get_goals_and_jobs") return sampleGoalsData({ ideaCount: 1 });
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 1, jobs: [idea1] };
    if (name === "get_standing_work" && args.standingWorkId === "sw_idea01") {
      return { job: idea1, agentChoice: { mayAssign: true, agents: [] }, runs: [], threads: [], updates: [], links: [], reach: [], models: [] };
    }
    return {};
  });
  await store.loadGoals(BIZ);
  await store.loadIdeas(BIZ);
  await store.loadJob(BIZ, "sw_idea01");
  const access = { staff: false, manage: true, create: true, run: true, people: true, email: "alex@example.com" };

  for (const compact of [false, true]) {
    const view = drawn(
      (React) => jobsScreens(React, store, { access }).JobsView,
      { businessId: BIZ, compact, params: { job: "sw_idea01" } },
    );
    const text = await view.text();
    assert.match(text, /Explore referral rewards/);
    assert.match(text, /\bStart\b/);
    assert.match(text, /Join another job/);
    assert.match(text, /Not doing/);
    assert.doesNotMatch(text, /Mark done/);
    assert.doesNotMatch(text, /Mark as stuck/);
    assert.doesNotMatch(text, /Repeat on a schedule/);
  }
});

test("dismissIdea, joinIdea, and restoreIdea require matching version, status, and ending with zero writes on refusal", async () => {
  const calls = [];
  let currentJob = sampleIdea({ id: "sw_idea01", status: "idea", version: 3 });
  const store = workStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "get_standing_work") return { job: currentJob };
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 1, jobs: currentJob.status === "idea" ? [currentJob] : [] };
    if (name === "get_goals_and_jobs") return sampleGoalsData();
    if (name === "update_standing_work") return { job: { ...currentJob, status: args.status, version: (args.expectedVersion ?? currentJob.version) + 1 } };
    return {};
  });

  // dismissIdea refuses missing version, newly started active v4, blocked, paused, and edited idea v4 — zero writes.
  for (const [label, nextJob, version, pattern] of [
    ["missing version", sampleIdea({ id: "sw_idea01", status: "idea", version: 3 }), null, /Reload this idea/i],
    ["started active v4", sampleIdea({ id: "sw_idea01", status: "active", version: 4 }), 3, /already started or closed/i],
    ["blocked v3", sampleIdea({ id: "sw_idea01", status: "blocked", version: 3 }), 3, /already started or closed/i],
    ["paused v3", sampleIdea({ id: "sw_idea01", status: "paused", version: 3 }), 3, /already started or closed/i],
    ["edited idea v4", sampleIdea({ id: "sw_idea01", status: "idea", version: 4 }), 3, /changed while you had it open/i],
  ]) {
    calls.length = 0;
    currentJob = nextJob;
    await assert.rejects(() => store.dismissIdea(BIZ, "sw_idea01", version), pattern, `dismissIdea: ${label}`);
    assert.equal(calls.some((c) => c.name === "update_standing_work"), false, `dismissIdea zero writes on ${label}`);
  }

  // joinIdea refuses the exact same cases — zero writes.
  for (const [label, nextJob, version, pattern] of [
    ["missing version", sampleIdea({ id: "sw_idea01", status: "idea", version: 3 }), null, /Reload this idea/i],
    ["started active v4", sampleIdea({ id: "sw_idea01", status: "active", version: 4 }), 3, /already started or closed/i],
    ["blocked v3", sampleIdea({ id: "sw_idea01", status: "blocked", version: 3 }), 3, /already started or closed/i],
    ["paused v3", sampleIdea({ id: "sw_idea01", status: "paused", version: 3 }), 3, /already started or closed/i],
    ["edited idea v4", sampleIdea({ id: "sw_idea01", status: "idea", version: 4 }), 3, /changed while you had it open/i],
  ]) {
    calls.length = 0;
    currentJob = nextJob;
    await assert.rejects(() => store.joinIdea(BIZ, "sw_idea01", "sw_job01", version), pattern, `joinIdea: ${label}`);
    assert.equal(calls.some((c) => c.name === "update_standing_work"), false, `joinIdea zero writes on ${label}`);
  }

  // restoreIdea requires status === "done", ending === "not_doing", and exact matching version — zero writes on any mismatch.
  for (const [label, nextJob, version, pattern] of [
    ["missing version", sampleIdea({ id: "sw_idea01", status: "done", ending: "not_doing", version: 3 }), null, /Reload this job/i],
    ["completed ending", sampleIdea({ id: "sw_idea01", status: "done", ending: "completed", version: 3 }), 3, /no longer closed as Not doing/i],
    ["joined ending", sampleIdea({ id: "sw_idea01", status: "done", ending: "joined", version: 3 }), 3, /no longer closed as Not doing/i],
    ["missing ending", sampleIdea({ id: "sw_idea01", status: "done", version: 3 }), 3, /no longer closed as Not doing/i],
    ["restarted active v4", sampleIdea({ id: "sw_idea01", status: "active", version: 4 }), 3, /no longer closed as Not doing/i],
    ["version mismatch v4", sampleIdea({ id: "sw_idea01", status: "done", ending: "not_doing", version: 4 }), 3, /changed while you had it open/i],
  ]) {
    calls.length = 0;
    currentJob = nextJob;
    await assert.rejects(() => store.restoreIdea(BIZ, "sw_idea01", version), pattern, `restoreIdea: ${label}`);
    assert.equal(calls.some((c) => c.name === "update_standing_work"), false, `restoreIdea zero writes on ${label}`);
  }

  // restoreIdea happy path: status "done", ending "not_doing", matching version 3 -> writes expectedVersion 3.
  calls.length = 0;
  currentJob = sampleIdea({ id: "sw_idea01", status: "done", ending: "not_doing", version: 3 });
  await store.restoreIdea(BIZ, "sw_idea01", 3);
  const restoreCall = calls.find((c) => c.name === "update_standing_work");
  assert.deepEqual(restoreCall.args, { standingWorkId: "sw_idea01", expectedVersion: 3, status: "idea" });
});

test("IdeaDetail Not doing confirmation locks v3 and refuses with zero writes if the idea becomes active v4", async () => {
  const calls = [];
  let serverJob = sampleIdea({ id: "sw_idea01", name: "Test offer", status: "idea", version: 3 });
  const store = workStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "get_standing_work") return { job: serverJob };
    if (name === "list_standing_work") return { businessId: BIZ, ideaCount: 1, jobs: [serverJob] };
    if (name === "get_goals_and_jobs") return sampleGoalsData();
    if (name === "update_standing_work") return { job: { ...serverJob, status: args.status, version: (args.expectedVersion ?? 3) + 1 } };
    return {};
  });
  await store.loadJob(BIZ, "sw_idea01");
  const access = { staff: false, manage: true, create: true, run: true, people: true, email: "alex@example.com" };
  let removed = false;
  const view = drawn(
    (React) => ideasScreens(React, store, { access }).IdeaDetail,
    {
      businessId: BIZ,
      idea: serverJob,
      rank: 1,
      goalsData: sampleGoalsData(),
      initialMode: "dismiss",
      onRemoved: () => { removed = true; },
    },
  );
  assert.match(await view.text(), /Confirm not doing/);

  // Someone else starts the idea (v3 -> active v4) before the user clicks Confirm not doing.
  serverJob = sampleIdea({ id: "sw_idea01", name: "Test offer", status: "active", version: 4 });
  calls.length = 0;
  await view.click("Confirm not doing");
  assert.equal(calls.some((c) => c.name === "update_standing_work"), false, "no write when active v4 arrives on refresh");
  assert.equal(removed, false);
  assert.match(await view.text(), /already started or closed/i);
});
