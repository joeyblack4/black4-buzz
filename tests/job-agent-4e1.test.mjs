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
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { workStore, workAgentDirectory, jobsScreens, jobAgentControls, myWorkStore };`,
);
const { workStore, workAgentDirectory, jobsScreens, jobAgentControls, jobAgentState, jobNeedsAgent, jobAgentAssignError, workspaceCall, myWorkStore, jobAgentMessenger, jobAgentCanTellNow, jobAgentToTell } = await import(pathToFileURL(copy));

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

const VIEWER = "d".repeat(64);
const ORIGIN = "https://example.communities.buzz.xyz";
const LOCAL = { relay: ORIGIN, key: "nudge", pubkey: "e".repeat(64), name: "Scout", place: "here", owner: VIEWER };
const PERSONAL = sampleChoice({ agents: [{ id: SCOUT, name: "Scout", worksFor: "person", can: true }] });
const PICKED = { id: SCOUT, name: LOCAL.name, needs: null };
const AT = Date.parse("2027-01-04T17:00:00Z");

test("the Tell action requires a unique, locally owned agent and a due recurring slot", () => {
  const roster = { agents: [LOCAL], running: [LOCAL] };
  assert.equal(jobAgentToTell(PERSONAL, PICKED, roster, VIEWER, ORIGIN).running, true);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { ...roster, running: [] }, VIEWER, ORIGIN).running, false);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, roster, "f".repeat(64), ORIGIN), null);
  assert.equal(jobAgentToTell(sampleChoice(), PICKED, roster, VIEWER, ORIGIN), null);
  const ambiguous = { ...PERSONAL, agents: [...PERSONAL.agents, { ...PERSONAL.agents[0], id: TWIN }] };
  assert.equal(jobAgentToTell(ambiguous, PICKED, roster, VIEWER, ORIGIN), null);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { agents: [{ ...LOCAL, place: "hosted" }] }, VIEWER, ORIGIN), null);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { ...roster, agents: [LOCAL, { ...LOCAL, key: "twin", pubkey: TWIN }] }, VIEWER, ORIGIN), null);
  const remote = { ...LOCAL, key: "other-membership", relay: "https://other.example" };
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { agents: [], running: [remote] }, VIEWER, ORIGIN), null);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { agents: [LOCAL], running: [remote] }, VIEWER, ORIGIN).running, false);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { agents: [LOCAL], running: [{ ...remote, relay: ORIGIN, name: "Different agent" }] }, VIEWER, ORIGIN).running, false);
  assert.equal(jobAgentToTell(PERSONAL, PICKED, { agents: [LOCAL], running: [LOCAL, { ...remote, pubkey: TWIN }] }, VIEWER, ORIGIN).key, LOCAL.key);
  const job = sampleJob({ schedule: { everyMinutes: 60 }, slotAt: new Date(AT).toISOString(),
    dueBy: new Date(AT + 30 * 60_000).toISOString(), nextSlotAt: new Date(AT + 60 * 60_000).toISOString(), slotCovered: false });
  assert.equal(jobAgentCanTellNow(job, AT), true);
  assert.equal(jobAgentCanTellNow(job, AT - 1), false);
  assert.equal(jobAgentCanTellNow({ ...job, slotCovered: true }, AT), false);
  assert.equal(jobAgentCanTellNow({ ...job, dueBy: new Date(AT + 90 * 60_000).toISOString() }, AT), false);
  assert.equal(jobAgentCanTellNow({ ...job, status: "paused" }, AT), false);
  assert.equal(jobAgentCanTellNow({ ...job, lastRun: { state: "running" } }, AT), false);
});

function tellOutbox({ members = [VIEWER, LOCAL.pubkey], chatMembers = [VIEWER, LOCAL.pubkey] } = {}) {
  const sent = [], opened = [];
  const channel = { name: "#pricing", viewerMembership: { joined: true, pubkey: VIEWER }, members };
  const chat = { channelType: "dm", members: chatMembers };
  const session = { channels: { get: (id) => id === "job-room" ? channel : chat }, directMessages: { open: async (ids, signal, includeHistory) => {
    assert.ok(signal instanceof AbortSignal);
    opened.push([ids, includeHistory]);
    return "agent-chat";
  } },
  channelWrites: { delivered: async () => {} },
  outbox: { supports: (kind) => kind === 9, send: (message) => { sent.push(message); return "sent-id"; },
    recovery: async () => null, snapshot: () => [], retry() {}, dismiss() {}, acknowledge() {} } };
  const messages = myWorkStore(async () => { throw new Error("Posting must use Buzz."); });
  const config = { messages, here: () => ({ origin: ORIGIN, viewer: VIEWER, session }), roster: () => ({ agents: [LOCAL], running: [LOCAL] }),
    valid: () => true, originOf: () => ORIGIN, openThread: () => {}, now: () => AT };
  return { sent, opened, session, config, messenger: jobAgentMessenger(config) };
}

const sourceThreadUrl = `buzz://message?channel=job-room&id=${"f".repeat(64)}`;
const tellBusiness = "biz_alder";
test("Tell uses the Work outbox once, preferring the job thread and opening a direct chat when needed", async () => {
  for (const mode of ["member", "whole channel", "absent", "private", "extra participant"]) {
    const { messenger, sent, opened } = tellOutbox({
      members: mode === "absent" ? [VIEWER] : [VIEWER, LOCAL.pubkey],
      chatMembers: mode === "extra participant" ? [VIEWER, LOCAL.pubkey, TWIN] : [VIEWER, LOCAL.pubkey],
    });
    const job = sampleJob({ kind: "project", sourceThreadUrl: mode === "whole channel" ? "buzz://channel?id=job-room" : sourceThreadUrl,
      private: mode === "private" || mode === "extra participant" });
    const request = { businessId: tellBusiness, jobId: job.id, id: SCOUT, assignment: 1, job,
      latest: () => ({ job, choice: PERSONAL, assigned: PICKED, assignment: 1 }) };
    assert.deepEqual(sent, []);
    if (mode === "extra participant") {
      await assert.rejects(messenger.askAgent(request), /only you and this agent/);
      assert.deepEqual(sent, []);
      continue;
    }
    await Promise.all([messenger.askAgent(request), messenger.askAgent(request)]);
    await messenger.askAgent(request);
    assert.equal(sent.length, 1);
    const usesThread = mode === "member" || mode === "whole channel";
    assert.deepEqual(opened, usesThread ? [] : [[[LOCAL.pubkey], undefined]]);
    assert.deepEqual(sent[0].tags, [["h", usesThread ? "job-room" : "agent-chat"], ...(mode === "member" ? [["e", "f".repeat(64), "", "reply"]] : []), ["p", LOCAL.pubkey]]);
    assert.match(sent[0].content, /^@Scout you have the job “Weekly pricing check”\. Please start it now\.\nhttps:\/\/app\.black4\.ai\/businesses\/biz_alder\?zoom=jobs&item=job%3Asw_weekly01$/);
    assert.equal(messenger.posted(tellBusiness, job, SCOUT, 1).place, usesThread ? "#pricing" : "chat with Scout");
  }
});

test("Tell starts a fresh receipt after reassignment or a new recurring slot", async () => {
  const slot = (start) => ({ slotCovered: false, slotAt: new Date(start).toISOString(),
    dueBy: new Date(start + 30 * 60_000).toISOString(), nextSlotAt: new Date(start + 60 * 60_000).toISOString() });
  for (const failed of [false, true]) {
    const { sent, session, config } = tellOutbox();
    let now = AT, job = sampleJob({ ...slot(now), schedule: { everyMinutes: 60 }, sourceThreadUrl });
    const messenger = jobAgentMessenger({ ...config, now: () => now });
    const ask = (assignment, retry = false) => messenger.askAgent({ businessId: tellBusiness, id: SCOUT, assignment, job, retry,
      latest: () => ({ job, choice: PERSONAL, assigned: PICKED, assignment }) });
    if (failed) session.outbox.recovery = async () => { throw new Error("Disconnected"); };
    await ask(1);
    assert.equal(messenger.posted(tellBusiness, job, SCOUT, 1).state, failed ? "failed" : "sent");
    assert.equal(sent.length, failed ? 0 : 1);

    session.outbox.recovery = async () => null;
    job = { ...job, private: true };
    assert.equal(messenger.posted(tellBusiness, job, SCOUT, 2), undefined);
    await Promise.all([ask(2), ask(2)]);
    assert.equal(sent.length, failed ? 1 : 2);
    assert.deepEqual(sent.at(-1).tags, [["h", "agent-chat"], ["p", LOCAL.pubkey]]);

    now += 60 * 60_000;
    job = { ...job, ...slot(now) };
    assert.equal(messenger.posted(tellBusiness, job, SCOUT, 2), undefined);
    await Promise.all([ask(2), ask(2)]);
    assert.equal(sent.length, failed ? 2 : 3);
  }
});

test("Try again retries the same outbox event and checks the destination again", async () => {
  const { messenger, sent, session } = tellOutbox();
  let job = sampleJob({ kind: "project", sourceThreadUrl });
  const ask = (retry) => messenger.askAgent({ businessId: tellBusiness, id: SCOUT, assignment: 1, job, retry,
    latest: () => ({ job, choice: PERSONAL, assigned: PICKED, assignment: 1 }) });
  const retries = [];
  session.outbox.retry = (id) => { retries.push(id); };
  session.channelWrites.delivered = async () => { throw new Error("Disconnected"); };
  session.outbox.snapshot = () => [{ event: { id: "sent-id" }, delivery: "failed" }];
  await ask(false);
  assert.equal(sent.length, 1);
  assert.equal(messenger.posted(tellBusiness, job, SCOUT, 1).eventId, "sent-id");

  job = { ...job, private: true };
  await assert.rejects(ask(true), /confirm a chat/);
  assert.deepEqual(retries, []);
  job = { ...job, private: false };
  session.channelWrites.delivered = async () => {};
  await Promise.all([ask(true), ask(true)]);
  assert.deepEqual(retries, ["sent-id"]);
  assert.equal(sent.length, 1);
  assert.equal(messenger.posted(tellBusiness, job, SCOUT, 1).state, "sent");
});

test("Tell is available on an assigned job and shows the sent destination", async () => {
  const sends = [], opened = [];
  const props = { agent: { id: null, name: null, needs: "Needs an agent" }, choice: PERSONAL, tell: null,
    onAssign: async () => {
      props.agent = PICKED;
      props.tell = { recipient: { ...LOCAL, running: true }, due: true, post: null, open: (thread) => opened.push(thread), send: async () => {
        sends.push(true);
        props.tell.post = { state: "sent", place: "#pricing", thread: { channelId: "job-room" } };
      } };
      return { status: "changed", agent: PICKED };
    } };
  const view = drawn((React) => jobAgentControls(React).JobAgentControl, props);
  assert.doesNotMatch(await view.text(), /Tell Scout now/);
  await view.click("Choose an agent");
  const row = (await view.settle()).find((node) => node.type === "button" && node.props?.["data-variant"] === "row");
  assert.ok(row, "Scout can be picked");
  row.props.onClick();
  assert.match(await view.text(), /Tell Scout now/);
  props.tell.recipient.running = false;
  assert.match(await view.text(), /Scout isn't running/);
  assert.doesNotMatch(await view.text(), /Tell Scout now/);
  props.tell.recipient.running = true;
  props.tell.due = false;
  props.tell.repeating = true;
  assert.match(await view.text(), /Scout takes it at the next time, if this computer is on/);
  assert.doesNotMatch(await view.text(), /Tell Scout now/);
  props.tell.due = true;
  assert.deepEqual(sends, []);
  await view.click("Tell Scout now");
  assert.match(await view.text(), /Sent to #pricing/);
  await view.click("Open conversation");
  assert.deepEqual(opened, [{ channelId: "job-room" }]);
  assert.deepEqual(sends, [true]);
  props.tell.post = null;
  const reopened = drawn((React) => jobAgentControls(React).JobAgentControl, props);
  assert.match(await reopened.text(), /Tell Scout now/);
  props.tell.post = { state: "failed", error: "Disconnected" };
  props.tell.send = async (retry) => sends.push(retry);
  assert.match(await reopened.text(), /Disconnected/);
  await reopened.click("Try again");
  assert.deepEqual(sends, [true, true]);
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

test("4e.1: the list holds only agents you can pick; the others stand in a card below, under a heading of the same kind", async () => {
  const view = drawn((React) => jobAgentControls(React).JobAgentControl, {
    agent: { id: null, name: null, needs: "Needs an agent" },
    choice: sampleChoice(),
    onAssign: async () => ({ status: "changed" }),
  });
  await view.click("Choose an agent");
  const nodes = await view.settle();
  const titles = (node) => [node.props.children].flat(9).filter(Boolean).map((row) => row.props?.title);

  const lists = nodes.filter((n) => n.type === "ul");
  assert.equal(lists.length, 1);
  assert.deepEqual(titles(lists[0]), ["Scout"]);
  const cards = nodes.filter((n) => n.props?.className === "buzz-settings-group");
  assert.deepEqual(cards.map(titles), [["Twin", "Black 4 Ops"]]);
  const headings = nodes.filter((n) => n.props?.className === "buzz-content-header-title").map((n) => [n.props.children].flat(9).join(""));
  assert.deepEqual(headings, ["Available agents", "Can't take this job"]);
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

  assert.doesNotMatch(conflictText, /Available agents/);
  await view.click("Refresh");
  await view.click("Choose an agent");
  await pickScout();
  const offText = await view.text();
  assert.match(offText, /Scout was turned off and can no longer take this job\. Choose another agent\./);

  await view.click("Refresh");
  assert.equal(refreshed, 2);
});

test("4e.1: today's JobDetail shows Needs an agent and calls assign_owner with expectedAgent, then refreshes", async () => {
  const calls = [], told = [];
  const tellAgent = {
    agentFor: (choice, assigned) => jobAgentToTell(choice, assigned, { agents: [LOCAL], running: [LOCAL] }, VIEWER, ORIGIN),
    posted: () => null,
    askAgent: ({ latest }) => { told.push(latest()); },
  };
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
        job: sampleJob({ kind: "project", businessAgents: { biz_alder: assigned } }),
        agentChoice: PERSONAL,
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

  const view = drawn((React) => jobsScreens(React, store, { tellAgent }).JobDetail, {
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
  assert.match(after, /Tell Scout now/);
  assert.deepEqual(told, []);
  await view.click("Tell Scout now");
  assert.equal(told.length, 1);
  assert.deepEqual(told[0].assigned, PICKED);
  assert.deepEqual(told[0].choice, PERSONAL);
  const initialAssignment = told[0].assignment;
  await store.loadJob("biz_alder", "sw_weekly01", { force: true });
  assert.equal(store.job("biz_alder", "sw_weekly01").assignment, initialAssignment);
  await store.setJobAgent("biz_alder", "sw_weekly01", null, SCOUT);
  await store.setJobAgent("biz_alder", "sw_weekly01", SCOUT, null);
  assert.notEqual(store.job("biz_alder", "sw_weekly01").assignment, initialAssignment);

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
  await call("assign_owner", { approver: "ann@alder.test", jobIds: ["sw_weekly01"], businessId: "biz_alder" });
  assert.equal(sent.length, 3);

  // Refuses other business, unknown job, multiple jobs, reviewIds, person, or both/neither agent & approver.
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_weekly01"], businessId: "biz_other" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_unknown"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_weekly01", "sw_other"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, jobIds: ["sw_weekly01"], reviewIds: ["rv_1"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { person: "me", jobIds: ["sw_weekly01"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { agent: SCOUT, approver: "ann@alder.test", jobIds: ["sw_weekly01"], businessId: "biz_alder" }), /Business changed/);
  await assert.rejects(() => call("assign_owner", { jobIds: ["sw_weekly01"], businessId: "biz_alder" }), /Business changed/);
});

test("4e.1: job_agent_changed keeps its explanation and Refresh button through store refresh for both unassigned->assigned and assigned->reassigned transitions in panel and page", async () => {
  const ALEX = "d".repeat(64);
  for (const compact of [true, false]) {
    for (const startAssigned of [false, true]) {
      let current = startAssigned
        ? { id: SCOUT, name: "Scout", needs: null }
        : { id: null, name: null, needs: "Needs an agent" };
      let getJobCalls = 0;
      const store = workStore(async (name, args) => {
        if (name === "get_goals_and_jobs") {
          return {
            businessId: args.businessId,
            goals: [],
            unlinkedJobs: [{ id: "sw_weekly01", name: "Weekly pricing check", status: "active", health: "healthy", kind: "recurring", agent: current, skills: [], goalPaths: [], lastResult: null }],
            gaps: { goalsWithoutJobs: [], jobsMissingSkills: [], jobsNotHealthy: [] },
          };
        }
        if (name === "get_standing_work") {
          getJobCalls += 1;
          return {
            job: sampleJob({ businessAgents: { biz_alder: current } }),
            agentChoice: sampleChoice({
              agents: [
                { id: SCOUT, name: "Scout", worksFor: "everyone", can: true, why: null },
                { id: ALEX, name: "Alex", worksFor: "everyone", can: true, why: null },
                { id: TWIN, name: "Twin", worksFor: "everyone", can: true, why: null },
              ],
            }),
            reach: [],
            runs: [],
            models: [],
            threads: [],
            updates: [],
            links: [],
          };
        }
        if (name === "assign_owner") {
          // Another person already assigned Alex; store refreshes before returning refusal.
          current = { id: ALEX, name: "Alex", needs: null };
          return {
            changed: 0,
            unchanged: 0,
            refused: 1,
            results: [{
              kind: "job",
              id: "sw_weekly01",
              status: "refused",
              code: "job_agent_changed",
              reason: "Someone else just assigned this job to Alex. Refresh before changing it.",
            }],
          };
        }
        return {};
      });

      await store.loadGoals("biz_alder", { force: true });
      await store.loadJob("biz_alder", "sw_weekly01", { force: true });

      const view = drawn((React) => jobsScreens(React, store).JobDetail, {
        businessId: "biz_alder",
        jobId: "sw_weekly01",
        compact,
        onBack: () => {},
      });

      await view.click(startAssigned ? "Change agent" : "Choose an agent");
      const targetName = startAssigned ? "Twin" : "Scout";
      const nodes = await view.settle();
      const targetRow = nodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row" && JSON.stringify(n.props?.children ?? "").includes(targetName));
      assert.ok(targetRow, `${targetName} row renders (compact=${compact}, startAssigned=${startAssigned})`);
      targetRow.props.onClick();

      const afterConflict = await view.text();
      assert.match(afterConflict, /Alex/, `refreshed agent Alex is shown (compact=${compact}, startAssigned=${startAssigned})`);
      assert.match(afterConflict, /Couldn't change agent/, `refusal title stays visible (compact=${compact}, startAssigned=${startAssigned})`);
      assert.match(afterConflict, /Someone else just assigned this job to Alex\. Refresh before changing it\./, `refusal reason stays visible (compact=${compact}, startAssigned=${startAssigned})`);
      assert.match(afterConflict, /Refresh/, `Refresh button stays visible (compact=${compact}, startAssigned=${startAssigned})`);

      const callsBeforeRefresh = getJobCalls;
      await view.click("Refresh");
      const afterRefresh = await view.text();
      assert.ok(getJobCalls > callsBeforeRefresh, "Refresh reloads the job");
      assert.doesNotMatch(afterRefresh, /Couldn't change agent/, "Refresh clears the stale refusal");
    }
  }
});

test("4e.1: Open looks up the assigned agent strictly by public key and hides Open when only another agent shares the name", async () => {
  const IMPOSTOR = "f".repeat(64);
  const opened = [];
  const makeDir = (agentsList) => workAgentDirectory({
    agents: { snapshot: () => ({ agents: agentsList }), subscribe: () => () => {} },
    navigation: { open: (target) => { opened.push(target); } },
  });

  const makeStore = () => workStore(async (name, args) => {
    if (name === "get_goals_and_jobs") {
      return {
        businessId: args.businessId,
        goals: [],
        unlinkedJobs: [{ id: "sw_weekly01", name: "Weekly pricing check", status: "active", health: "healthy", kind: "recurring", agent: { id: SCOUT, name: "Scout", needs: null }, skills: [], goalPaths: [], lastResult: null }],
        gaps: { goalsWithoutJobs: [], jobsMissingSkills: [], jobsNotHealthy: [] },
      };
    }
    if (name === "get_standing_work") {
      return {
        job: sampleJob({ businessAgents: { biz_alder: { id: SCOUT, name: "Scout", needs: null } } }),
        agentChoice: sampleChoice(),
        reach: [],
        runs: [],
        models: [],
        threads: [],
        updates: [],
        links: [],
      };
    }
    return {};
  });

  // 1. Directory only has a different agent who happens to share the name "Scout": Open MUST be hidden.
  const storeNoMatch = makeStore();
  await storeNoMatch.loadGoals("biz_alder", { force: true });
  await storeNoMatch.loadJob("biz_alder", "sw_weekly01", { force: true });
  const dirNoMatch = makeDir([{ pubkey: IMPOSTOR, name: "Scout" }]);
  assert.equal(dirNoMatch.findByPubkey(SCOUT), null);

  const viewHidden = drawn((React) => jobsScreens(React, storeNoMatch, { agents: dirNoMatch }).JobDetail, {
    businessId: "biz_alder",
    jobId: "sw_weekly01",
    compact: true,
    onBack: () => {},
  });
  const hiddenText = await viewHidden.text();
  assert.match(hiddenText, /Scout/);
  assert.doesNotMatch(hiddenText, /\bOpen\b/, "Open is hidden when no directory agent matches the assigned public key");

  // 2. Directory has BOTH the assigned pubkey and a same-name impostor: Open shows and opens the exact assigned pubkey.
  const storeMatch = makeStore();
  await storeMatch.loadGoals("biz_alder", { force: true });
  await storeMatch.loadJob("biz_alder", "sw_weekly01", { force: true });
  const dirMatch = makeDir([{ pubkey: IMPOSTOR, name: "Scout" }, { pubkey: SCOUT, name: "Scout" }]);
  assert.equal(dirMatch.findByPubkey(SCOUT)?.pubkey, SCOUT);

  const viewShown = drawn((React) => jobsScreens(React, storeMatch, { agents: dirMatch }).JobDetail, {
    businessId: "biz_alder",
    jobId: "sw_weekly01",
    compact: true,
    onBack: () => {},
  });
  await viewShown.click("Open");
  assert.equal(opened.length, 1);
  assert.equal(opened[0]?.route?.params?.agent, SCOUT, "Open navigates to the assigned agent's exact public key");
});

test("an open picker never adopts an intervening assignment from a quiet refresh", async () => {
  const businessId = "biz_alder", jobId = "sw_weekly01";
  for (const compact of [true, false]) for (const initial of [null, SCOUT]) {
    let agent = { id: initial, name: initial ? "Scout" : null, needs: null };
    const writes = [];
    const store = workStore(async (name, args) => {
      if (name === "get_goals_and_jobs") return { businessId, goals: [], unlinkedJobs: [sampleJob({ agent })] };
      if (name === "get_standing_work") return {
        job: sampleJob({ businessAgents: { [businessId]: agent } }),
        agentChoice: sampleChoice({ agents: [{ id: STAFF_AGENT, name: "Robin", can: true }] }),
        runs: [], updates: [], threads: [], links: [],
      };
      if (name === "assign_owner") {
        writes.push(args);
        return { results: [{ status: "changed" }] };
      }
      return {};
    });
    await store.loadGoals(businessId);
    await store.loadJob(businessId, jobId);
    const view = drawn(React => jobsScreens(React, store).JobDetail, { businessId, jobId, compact });
    const target = async () => (await view.settle()).find(n => n.type === "button"
      && n.props["data-variant"] === "row" && JSON.stringify(n.props.children).includes("Robin"));
    await view.click(initial ? "Change agent" : "Choose an agent");
    assert.ok(await target());
    agent = { id: TWIN, name: "Twin", needs: null };
    await store.loadJob(businessId, jobId, { quiet: true });
    (await target())?.props.onClick();
    assert.match(await view.text(), /Someone else just changed/);
    assert.equal(await target(), undefined);
    assert.deepEqual(writes, []);
    await view.click("Change agent");
    (await target()).props.onClick();
    await view.settle();
    assert.deepEqual(writes.map(w => [w.expectedAgent, w.agent]), [[TWIN, STAFF_AGENT]]);
  }
});

test("Black 4's OK: agent.needs wins over On time in list and detail, staff allows against the version on screen, stale version saves nothing, and customers see no button", async () => {
  const businessId = "biz_alder";
  const jobId = "sw_weekly01";

  // 1. Staff view: job has health "on_time" + agent.needs "Needs Black 4's OK" + customerWords: true + business note.
  let serverJob = sampleJob({
    id: jobId,
    health: "on_time",
    version: 4,
    customerWords: true,
    instructions: "Check holiday margins and post daily summary to #ops.",
    businessNotes: { [businessId]: "Focus on top 20 SKUs and skip gift cards." },
    agent: { id: STAFF_AGENT, name: "Black 4 Ops", needs: "Needs Black 4's OK" },
    businessAgents: { [businessId]: { id: STAFF_AGENT, name: "Black 4 Ops", needs: "Needs Black 4's OK" } },
  });
  const calls = [];
  const makeStore = () => workStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_goals_and_jobs") {
      return {
        businessId,
        goals: [],
        unlinkedJobs: [{
          id: serverJob.id,
          name: serverJob.name,
          status: serverJob.status,
          health: serverJob.health,
          kind: serverJob.kind,
          customerWords: serverJob.customerWords,
          agent: serverJob.agent,
          skills: [],
          goalPaths: [],
          lastResult: null,
        }],
        gaps: { goalsWithoutJobs: [], jobsMissingSkills: [], jobsNotHealthy: [] },
      };
    }
    if (name === "get_standing_work") {
      return {
        job: { ...serverJob },
        agentChoice: sampleChoice(),
        reach: [],
        runs: [],
        models: [],
        threads: [],
        updates: [],
        links: [],
      };
    }
    if (name === "update_standing_work") {
      if (args.expectedVersion !== serverJob.version) {
        throw new Error("This job changed elsewhere. Read it again before saving.");
      }
      if (args.clearCustomerWords) {
        serverJob = {
          ...serverJob,
          version: serverJob.version + 1,
          customerWords: false,
          agent: { id: STAFF_AGENT, name: "Black 4 Ops", needs: null },
          businessAgents: { [businessId]: { id: STAFF_AGENT, name: "Black 4 Ops", needs: null } },
        };
      }
      return { job: { ...serverJob } };
    }
    return {};
  });

  const store = makeStore();
  await store.loadGoals(businessId, { force: true });
  await store.loadJob(businessId, jobId, { force: true });

  // List + opened job read "Needs Black 4's OK" (never "On time") and sit under Needs attention.
  const staffList = drawn((React) => jobsScreens(React, store, { access: { staff: true, manage: true, create: true, run: true } }).JobsView, {
    businessId,
    compact: false,
    params: { job: jobId },
  });
  const staffText = await staffList.text();
  assert.match(staffText, /Needs attention/);
  assert.match(staffText, /Needs Black 4's OK/);
  assert.doesNotMatch(staffText, /\bOn time\b/);
  assert.match(staffText, /A customer changed this job/);
  assert.match(staffText, /Black 4's agents won't run it until someone at Black 4 has read it\./);
  assert.match(staffText, /Check holiday margins and post daily summary to #ops\./, "instructions visible right below callout without opening Settings");
  assert.match(staffText, /Focus on top 20 SKUs and skip gift cards\./, "customer note for this business shown below instructions");
  assert.ok(
    staffText.indexOf("Check holiday margins and post daily summary to #ops.") < staffText.indexOf("Focus on top 20 SKUs and skip gift cards."),
    "business note renders below instructions",
  );
  assert.match(staffText, /I've read it, allow/);

  // 2. Stale version on screen: server moved to v5 with new words; pressing sends v4, saves nothing, shows new text.
  serverJob = {
    ...serverJob,
    version: 5,
    instructions: "Updated customer instructions that staff must read first.",
    businessNotes: { [businessId]: "Updated business note for Alder." },
  };
  await staffList.click("I've read it, allow");
  const afterStale = await staffList.text();
  const staleCall = calls.find(([n]) => n === "update_standing_work");
  assert.deepEqual(staleCall, ["update_standing_work", { standingWorkId: jobId, expectedVersion: 4, clearCustomerWords: true }]);
  assert.equal(serverJob.customerWords, true, "stale version must not clear customerWords on server");
  assert.match(afterStale, /Updated customer instructions that staff must read first\./, "fresh instructions shown after stale conflict");
  assert.match(afterStale, /Updated business note for Alder\./, "fresh business note shown after stale conflict");
  assert.match(afterStale, /A customer changed this job/);

  // 3. Pressing again now sends v5 (the new version on screen), clears customerWords, and rereads.
  calls.length = 0;
  await staffList.click("I've read it, allow");
  const afterAllow = await staffList.text();
  const allowCall = calls.find(([n]) => n === "update_standing_work");
  assert.deepEqual(allowCall, ["update_standing_work", { standingWorkId: jobId, expectedVersion: 5, clearCustomerWords: true }]);
  assert.equal(serverJob.customerWords, false);
  assert.doesNotMatch(afterAllow, /A customer changed this job/);
  assert.doesNotMatch(afterAllow, /Needs Black 4's OK/);

  // 4. Customer sees the explanation, instructions, and note, WITHOUT the allow button.
  serverJob = {
    ...serverJob,
    version: 7,
    customerWords: true,
    instructions: "Customer-edited steps waiting on Black 4.",
    businessNotes: { [businessId]: "Customer business note waiting on Black 4." },
    agent: { id: STAFF_AGENT, name: "Black 4 Ops", needs: "Needs Black 4's OK" },
    businessAgents: { [businessId]: { id: STAFF_AGENT, name: "Black 4 Ops", needs: "Needs Black 4's OK" } },
  };
  const customerStore = makeStore();
  await customerStore.loadGoals(businessId, { force: true });
  await customerStore.loadJob(businessId, jobId, { force: true });
  const customerView = drawn((React) => jobsScreens(React, customerStore, { access: { staff: false, manage: true, create: true, run: true } }).JobDetail, {
    businessId,
    jobId,
    compact: false,
  });
  const customerText = await customerView.text();
  assert.match(customerText, /Needs Black 4's OK/);
  assert.doesNotMatch(customerText, /\bOn time\b/);
  assert.match(customerText, /A customer changed this job/);
  assert.match(customerText, /Black 4's agents won't run it until someone at Black 4 has read it\./);
  assert.match(customerText, /Customer-edited steps waiting on Black 4\./);
  assert.match(customerText, /Customer business note waiting on Black 4\./);
  assert.doesNotMatch(customerText, /I've read it, allow/);

  // 5. Customer-written job with NO agent yet: staff sees the top notice + allow button; customer does NOT.
  serverJob = {
    ...serverJob,
    version: 8,
    customerWords: true,
    instructions: "New customer job awaiting an agent.",
    businessNotes: { [businessId]: "Run only on weekdays." },
    agent: { needs: "Needs an agent" },
    businessAgents: {},
  };
  const unassignedStore = makeStore();
  await unassignedStore.loadGoals(businessId, { force: true });
  await unassignedStore.loadJob(businessId, jobId, { force: true });
  const staffUnassigned = drawn((React) => jobsScreens(React, unassignedStore, { access: { staff: true, manage: true, create: true, run: true } }).JobDetail, {
    businessId,
    jobId,
    compact: false,
  });
  const staffUnassignedText = await staffUnassigned.text();
  assert.match(staffUnassignedText, /A customer changed this job/);
  assert.match(staffUnassignedText, /New customer job awaiting an agent\./);
  assert.match(staffUnassignedText, /Run only on weekdays\./);
  assert.match(staffUnassignedText, /I've read it, allow/);

  const customerUnassigned = drawn((React) => jobsScreens(React, unassignedStore, { access: { staff: false, manage: true, create: true, run: true } }).JobDetail, {
    businessId,
    jobId,
    compact: false,
  });
  const customerUnassignedText = await customerUnassigned.text();
  assert.doesNotMatch(customerUnassignedText, /A customer changed this job/);
  assert.doesNotMatch(customerUnassignedText, /I've read it, allow/);

  // 6. Customer-edited job run by their own agent: NO top notice, "On time" stays,
  // customers see no button, and Black 4 staff can still allow it inside Settings.
  serverJob = {
    ...serverJob,
    version: 9,
    health: "on_time",
    customerWords: true,
    instructions: "Check my own storefront daily.",
    businessNotes: { [businessId]: "Alder-only note for customer agent." },
    agent: { id: SCOUT, name: "Alder Local", needs: null },
    businessAgents: { [businessId]: { id: SCOUT, name: "Alder Local", needs: null } },
  };
  calls.length = 0;
  const ownAgentStore = makeStore();
  await ownAgentStore.loadGoals(businessId, { force: true });
  await ownAgentStore.loadJob(businessId, jobId, { force: true });

  const customerOwn = drawn((React) => jobsScreens(React, ownAgentStore, { access: { staff: false, manage: true, create: true, run: true } }).JobsView, {
    businessId,
    compact: false,
    params: { job: jobId },
  });
  const customerOwnText = await customerOwn.text();
  assert.match(customerOwnText, /\bOn time\b/);
  assert.doesNotMatch(customerOwnText, /A customer changed this job/);
  assert.doesNotMatch(customerOwnText, /Needs Black 4's OK/);
  assert.doesNotMatch(customerOwnText, /I've read it, allow/);

  const staffOwn = drawn((React) => jobsScreens(React, ownAgentStore, { access: { staff: true, manage: true, create: true, run: true } }).JobsView, {
    businessId,
    compact: false,
    params: { job: jobId },
  });
  const staffOwnBeforeSettings = await staffOwn.text();
  assert.match(staffOwnBeforeSettings, /\bOn time\b/);
  assert.doesNotMatch(staffOwnBeforeSettings, /Black 4's agents won't run it until someone at Black 4 has read it\./, "no top callout when customer's own agent runs the job");

  // Staff opens Settings, sees instructions + business note + "I've read it, allow", and presses it.
  await staffOwn.click("Settings");
  const staffOwnSettings = await staffOwn.text();
  assert.match(staffOwnSettings, /Check my own storefront daily\./);
  assert.match(staffOwnSettings, /Alder-only note for customer agent\./);
  assert.match(staffOwnSettings, /I've read it, allow/);
  await staffOwn.click("I've read it, allow");
  const settingsAllowCall = calls.find(([n]) => n === "update_standing_work");
  assert.deepEqual(settingsAllowCall, ["update_standing_work", { standingWorkId: jobId, expectedVersion: 9, clearCustomerWords: true }]);
  assert.equal(serverJob.customerWords, false);
});
