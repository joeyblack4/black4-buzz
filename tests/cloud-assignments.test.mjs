import test from "node:test";
import assert from "node:assert/strict";
import {
  acceptAssignedCloudAgent,
  assignableCloudHosts,
  buildPersonalAssignmentPayload,
  createAgentAssignment,
  defaultAssistantName,
  fetchAgentAssignments,
  hardwareProvider,
  normalizeAgentHost,
  personalAssignmentScreens,
  revokeAgentAssignment,
  scopeAssignmentsToHosts,
  splitPendingAssignments,
  teammatePickerOptions,
} from "../plugins/black4/plugin.js";

test("normalizeAgentHost preserves granular capabilities from Platform Control", () => {
  const host = normalizeAgentHost({
    hostId: "meadowlark",
    label: "Meadowlark Cloud",
    kind: "cloud",
    transport: "vpc_proxy",
    businessId: "biz-meadowlark",
    businessName: "Meadowlark Co",
    communityHost: "meadowlark.communities.buzz.xyz",
    canManage: true,
    capabilities: {
      canUse: true,
      canBuildSelf: true,
      canAssign: false,
      canPublishTeam: false,
      canManagePool: false,
    },
  });
  assert.equal(host.id, "meadowlark");
  assert.deepEqual(host.capabilities, {
    canUse: true,
    canBuildSelf: true,
    canAssign: false,
    canPublishTeam: false,
    canManagePool: false,
  });
});

test("fetchAgentAssignments queries /v1/agent-hosts/assignments with Bearer token", async () => {
  const calls = [];
  const rows = await fetchAgentAssignments({
    apiOrigin: "https://api.black4.ai",
    session: { accessToken: async () => "tok-123" },
    request: async (req) => {
      calls.push(req);
      return {
        status: 200,
        body: JSON.stringify({
          assignments: [{ assignmentId: "caa_12345678", hostId: "meadowlark", name: "Sam Assistant" }],
        }),
      };
    },
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.black4.ai/v1/agent-hosts/assignments?status=pending");
  assert.equal(calls[0].headers.authorization, "Bearer tok-123");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].assignmentId, "caa_12345678");
});

test("acceptAssignedCloudAgent creates the cloud agent under the user's Buzz identity and posts accept", async () => {
  const createdCalls = [];
  const httpCalls = [];
  const pubkey = "a".repeat(64);
  const result = await acceptAssignedCloudAgent({
    apiOrigin: "https://api.black4.ai",
    session: { accessToken: async () => "tok-sam" },
    agents: {
      types: () => [{ key: "ai.black4/cloud-meadowlark", id: "cloud-meadowlark" }],
      create: async (opts) => {
        createdCalls.push(opts);
        return { pubkey };
      },
    },
    request: async (req) => {
      httpCalls.push(req);
      return { status: 200, body: JSON.stringify({ assignment: { status: "accepted", agentPubkey: pubkey } }) };
    },
    assignment: {
      assignmentId: "caa_assign1234",
      hostId: "meadowlark",
      name: "Sam Assistant",
      harness: "claude",
      model: "claude-sonnet-4-5",
      effort: "medium",
      instructions: "Help Sam prepare quotes.",
      billingMode: "business_pool",
      respondTo: "owner-only",
      dmRespondTo: "owner-only",
    },
  });
  assert.equal(result.pubkey, pubkey);
  assert.equal(createdCalls.length, 1);
  assert.equal(createdCalls[0].type, "ai.black4/cloud-meadowlark");
  assert.equal(createdCalls[0].name, "Sam Assistant");
  assert.equal(createdCalls[0].config.assignmentId, "caa_assign1234");
  assert.equal(createdCalls[0].config.billingAccount, "business-pool");
  assert.equal(createdCalls[0].config.pays, "key");
  assert.equal(httpCalls.length, 1);
  assert.equal(httpCalls[0].url, "https://api.black4.ai/v1/agent-hosts/meadowlark/assignments/caa_assign1234/accept");
  assert.deepEqual(JSON.parse(httpCalls[0].body), { agentPubkey: pubkey });
});

test("hardwareProvider forwards assignmentId at the top level on provision and activate", async () => {
  const payloads = [];
  const pubkey = "b".repeat(64);
  const hosts = [{ id: "meadowlark", label: "Meadowlark Cloud", kind: "cloud", transport: "vpc_proxy", businessId: "biz-meadowlark" }];
  const provider = hardwareProvider(
    async (_machine, payload) => {
      payloads.push(payload);
      return { ok: true, pubkey };
    },
    () => "req-1",
    undefined,
    hosts,
  );
  await provider.provision({
    name: "Sam Assistant",
    community: "wss://meadowlark.communities.buzz.xyz",
    config: { machine: "meadowlark", assignmentId: "caa_assign1234", harness: "claude", billingAccount: "business-pool", pays: "key" },
  });
  await provider.activate({
    pubkey,
    community: "wss://meadowlark.communities.buzz.xyz",
    auth: ["auth", "1".repeat(64), "0", "f".repeat(128)],
    config: { machine: "meadowlark", assignmentId: "caa_assign1234", harness: "claude", billingAccount: "business-pool", pays: "key" },
  });
  assert.equal(payloads[0].op, "provision");
  assert.equal(payloads[0].assignmentId, "caa_assign1234");
  assert.equal("assignmentId" in payloads[0].config, false);
  assert.equal(payloads[1].op, "activate");
  assert.equal(payloads[1].assignmentId, "caa_assign1234");
  assert.equal("assignmentId" in payloads[1].config, false);
});

test("createAgentAssignment and revokeAgentAssignment call Platform Control with Bearer token", async () => {
  const calls = [];
  const created = await createAgentAssignment({
    apiOrigin: "https://api.black4.ai",
    session: { accessToken: async () => "tok-admin" },
    hostId: "meadowlark",
    assignment: { assigneeEmail: "sam@meadowlark.example", name: "Sam's Assistant" },
    request: async (req) => {
      calls.push(req);
      return { status: 201, body: JSON.stringify({ assignment: { assignmentId: "caa_new1234567", status: "pending", name: "Sam's Assistant" } }) };
    },
  });
  assert.equal(created.assignmentId, "caa_new1234567");
  assert.equal(calls[0].method, "POST");
  assert.equal(calls[0].url, "https://api.black4.ai/v1/agent-hosts/meadowlark/assignments");
  assert.deepEqual(JSON.parse(calls[0].body), { assigneeEmail: "sam@meadowlark.example", name: "Sam's Assistant" });

  const revoked = await revokeAgentAssignment({
    apiOrigin: "https://api.black4.ai",
    session: { accessToken: async () => "tok-admin" },
    hostId: "meadowlark",
    assignmentId: "caa_new1234567",
    request: async (req) => {
      calls.push(req);
      return { status: 200, body: JSON.stringify({ assignment: { assignmentId: "caa_new1234567", status: "revoked" } }) };
    },
  });
  assert.equal(revoked.status, "revoked");
  assert.equal(calls[1].method, "DELETE");
  assert.equal(calls[1].url, "https://api.black4.ai/v1/agent-hosts/meadowlark/assignments/caa_new1234567");
});

test("splitPendingAssignments keeps viewer's own offers separate from teammates waiting to accept", () => {
  const list = [
    { assignmentId: "caa_mine", status: "pending", assigneeEmail: "admin@meadowlark.example", name: "Admin Bot" },
    { assignmentId: "caa_other", status: "pending", assigneeEmail: "sam@meadowlark.example", name: "Sam's Assistant" },
    { assignmentId: "caa_done", status: "accepted", assigneeEmail: "admin@meadowlark.example", name: "Old Bot" },
  ];
  const split = splitPendingAssignments(list, { email: "Admin@Meadowlark.example" });
  assert.deepEqual(split.mine.map((a) => a.assignmentId), ["caa_mine"]);
  assert.deepEqual(split.waiting.map((a) => a.assignmentId), ["caa_other"]);
});

test("assignableCloudHosts respects staff, admin, and per-member canAssign capabilities", () => {
  const hosts = [
    { id: "meadowlark", kind: "cloud", businessId: "biz-ml", capabilities: { canAssign: true } },
    { id: "ridgeway", kind: "cloud", businessId: "biz-rw", capabilities: { canAssign: false } },
    { id: "mac-mini", kind: "hardware", businessId: null },
  ];
  assert.deepEqual(assignableCloudHosts(hosts, { staff: true }).map((h) => h.id), ["meadowlark", "ridgeway"]);
  assert.deepEqual(assignableCloudHosts(hosts, { staff: false, admin: false }).map((h) => h.id), ["meadowlark"]);
  assert.deepEqual(
    assignableCloudHosts([{ id: "meadowlark", kind: "cloud", businessId: "biz-ml" }], { staff: false, admin: true }).map((h) => h.id),
    ["meadowlark"],
  );
  assert.deepEqual(
    assignableCloudHosts([{ id: "meadowlark", kind: "cloud", businessId: "biz-ml" }], { staff: false, admin: false }).map((h) => h.id),
    [],
  );
});

test("defaultAssistantName and buildPersonalAssignmentPayload validate and format personal offers", () => {
  assert.equal(defaultAssistantName({ name: "Sam Rivera", email: "sam@meadowlark.example" }), "Sam's Assistant");
  assert.equal(defaultAssistantName({ email: "alex.lee@meadowlark.example" }), "Alex's Assistant");

  const full = buildPersonalAssignmentPayload({
    assigneeEmail: "Sam@Meadowlark.example",
    assigneeWorkosUserId: "user_sam1",
    name: "Sam's Assistant",
    instructions: "Help Sam prepare quotes.",
    allTools: true,
  });
  assert.deepEqual(full, {
    assigneeWorkosUserId: "user_sam1",
    assigneeEmail: "sam@meadowlark.example",
    name: "Sam's Assistant",
    instructions: "Help Sam prepare quotes.",
    harness: "claude",
    billingMode: "business_pool",
    respondTo: "owner-only",
    dmRespondTo: "owner-only",
  });

  assert.throws(() => buildPersonalAssignmentPayload({ assigneeEmail: "not-an-email", name: "Bot" }), /valid work email/i);
  assert.throws(() => buildPersonalAssignmentPayload({ assigneeEmail: "sam@meadowlark.example", name: "" }), /name/i);
});

test("scopeAssignmentsToHosts separates active-community offers from other communities for a two-community member", () => {
  const offers = [
    { assignmentId: "caa_ml", hostId: "meadowlark", status: "pending", assigneeEmail: "sam@example.com", name: "Meadowlark Helper" },
    { assignmentId: "caa_rw", hostId: "ridgeway", status: "pending", assigneeEmail: "sam@example.com", name: "Ridgeway Helper" },
  ];
  const inMeadowlark = scopeAssignmentsToHosts(offers, [{ id: "meadowlark", kind: "cloud" }]);
  assert.deepEqual(inMeadowlark.inCommunity.map((a) => a.assignmentId), ["caa_ml"]);
  assert.deepEqual(inMeadowlark.otherCommunity.map((a) => a.assignmentId), ["caa_rw"]);

  const inRidgeway = scopeAssignmentsToHosts(offers, [{ id: "ridgeway", kind: "cloud" }]);
  assert.deepEqual(inRidgeway.inCommunity.map((a) => a.assignmentId), ["caa_rw"]);
  assert.deepEqual(inRidgeway.otherCommunity.map((a) => a.assignmentId), ["caa_ml"]);
});

test("teammatePickerOptions excludes self and Black 4 staff so a delegated canAssign builder falls back to manual email entry", () => {
  // Non-admin with canAssign: shared directory loader only seeds the signed-in user.
  const selfOnly = [{ email: "builder@meadowlark.example", name: "Alex", staff: false }];
  assert.deepEqual(teammatePickerOptions(selfOnly, "Builder@Meadowlark.example"), []);

  // Admin / staff directory includes teammates plus self and staff; only non-staff teammates appear.
  const full = [
    { email: "admin@meadowlark.example", name: "Admin", staff: false },
    { email: "ops@black4.ai", name: "Ops", staff: true },
    { email: "sam@meadowlark.example", name: "Sam Rivera", workosUserId: "user_sam1", role: "Viewer", staff: false },
  ];
  const options = teammatePickerOptions(full, "admin@meadowlark.example");
  assert.deepEqual(options.map((o) => o.email), ["sam@meadowlark.example"]);
  assert.equal(options[0].workosUserId, "user_sam1");
});

test("personalAssignmentScreens render errors, other-community offers, back navigation, and dynamic funding copy without invalid React children", () => {
  const states = [];
  let cursor = 0;
  const fakeReact = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
    useState: (init) => {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      return [states[idx], (v) => { states[idx] = typeof v === "function" ? v(states[idx]) : v; }];
    },
    useMemo: (fn) => fn(),
    useRef: (current) => ({ current }),
    useId: () => "id",
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    Component: class {},
  };
  const renderTree = (node, out = []) => {
    if (node == null || typeof node === "boolean") return out;
    if (typeof node === "string" || typeof node === "number") { out.push(String(node)); return out; }
    if (Array.isArray(node)) { for (const c of node) renderTree(c, out); return out; }
    if (typeof node === "object" && "type" in node) {
      if (typeof node.type === "function") return renderTree(node.type(node.props ?? {}), out);
      if (node.props?.children) renderTree(node.props.children, out);
      return out;
    }
    throw new Error(`Invalid React child object: ${JSON.stringify(node)}`);
  };

  const screens = personalAssignmentScreens(fakeReact);

  const pendingText = renderTree(screens.PendingAssignmentsSection({
    items: [{ assignmentId: "caa_1", hostId: "meadowlark", name: "Sam's Assistant", billingMode: "business_pool", createdByEmail: "admin@meadowlark.example" }],
    otherCommunity: [{ assignmentId: "caa_2", hostId: "ridgeway", name: "Ridgeway Helper", billingMode: "business_pool" }],
    accepted: [{ assignmentId: "caa_3", name: "Ready Bot", pubkey: "a".repeat(64) }],
    error: "Couldn't accept Sam's Assistant",
  })).join(" | ");
  assert.match(pendingText, /Couldn't accept Sam's Assistant/);
  assert.match(pendingText, /Other community/);
  assert.match(pendingText, /Make my bestie/);

  const waitingText = renderTree(screens.WaitingAssignmentsSection({
    items: [{ assignmentId: "caa_w", hostId: "meadowlark", name: "Karen's Assistant", assigneeEmail: "karen@meadowlark.example" }],
    hosts: [{ id: "meadowlark", label: "Meadowlark Cloud" }],
    error: "Couldn't cancel Karen's Assistant",
  })).join(" | ");
  assert.match(waitingText, /Couldn't cancel Karen's Assistant/);
  assert.match(waitingText, /Waiting/);

  cursor = 0;
  states.length = 0;
  const createPoolTree = screens.CreatePersonalAssistant({
    hosts: [{ id: "meadowlark", businessId: "biz-ml", label: "Meadowlark Cloud", kind: "cloud" }],
    viewer: { email: "builder@meadowlark.example", staff: false, admin: false },
    onCreate: async () => ({}),
    onClose: () => {},
  });
  const createPoolText = renderTree(createPoolTree).join(" | ");
  assert.match(createPoolText, /funded by the company cloud pool/);
  assert.match(createPoolText, /uses their existing Black 4 account access/);
  assert.match(createPoolText, /answer DMs from your teammate and from other agents they own/);
  assert.doesNotMatch(createPoolText, /only the company tools/);
  assert.doesNotMatch(createPoolText, /harness/i);

  for (const [email, expected] of [
    ["builder@meadowlark.example", "your connected personal email and calendar on first use"],
    ["sam@meadowlark.example", "your teammate to allow it in My profile → AI apps"],
  ]) {
    states[4] = email;
    cursor = 0;
    const text = renderTree(screens.CreatePersonalAssistant({
      hosts: [{ id: "meadowlark", businessId: "biz-ml", label: "Meadowlark Cloud", kind: "cloud" }],
      viewer: { email: "builder@meadowlark.example" },
    })).join(" ");
    assert.ok(text.includes(expected), text);
  }

  // Switch billingMode state to "personal" and error state to a non-empty message.
  // States order in CreatePersonalAssistant: hostId(0), people(1), loadingContext(2), manualEmail(3),
  // assigneeEmail(4), assigneeWorkosUserId(5), name(6), nameTouched(7), instructions(8), harness(9), billingMode(10), busy(11), error(12).
  states[10] = "personal";
  states[12] = "Give the assistant a name.";
  cursor = 0;
  const createPersonalText = renderTree(screens.CreatePersonalAssistant({
    hosts: [{ id: "meadowlark", businessId: "biz-ml", label: "Meadowlark Cloud", kind: "cloud" }],
    viewer: { email: "builder@meadowlark.example", staff: false, admin: false },
    onCreate: async () => ({}),
    onClose: () => {},
  })).join(" | ");
  assert.match(createPersonalText, /own model credentials/);
  assert.match(createPersonalText, /Give the assistant a name\./);
});

test("acceptAssignedCloudAgent resumes /accept without re-creating after a failed final POST or on a server-activated offer", async () => {
  const pubkey = "e".repeat(64);
  let createCalls = 0;
  let acceptCalls = 0;
  const agents = {
    types: () => [{ key: "ai.black4/cloud-meadowlark", id: "cloud-meadowlark" }],
    async create() {
      createCalls += 1;
      if (createCalls > 1) throw new Error("Agent key already exists in Buzz");
      return { pubkey };
    },
  };
  const session = { accessToken: async () => "tok" };
  const assignment = {
    assignmentId: "caa_retry_1",
    hostId: "meadowlark",
    name: "Karen's Assistant",
    harness: "claude",
    billingMode: "business_pool",
  };
  const request = async ({ url, method, body }) => {
    if (method === "POST" && url.endsWith("/accept")) {
      acceptCalls += 1;
      assert.equal(JSON.parse(body).agentPubkey, pubkey);
      if (acceptCalls === 1) return { status: 503, body: JSON.stringify({ error: "temporary_outage", message: "Try again." }) };
      return { status: 200, body: JSON.stringify({ assignment: { ...assignment, status: "accepted", agentPubkey: pubkey } }) };
    }
    return { status: 404, body: "{}" };
  };

  // First attempt: agents.create succeeds, final /accept fails with 503.
  await assert.rejects(() => acceptAssignedCloudAgent({ agents, request, session, assignment }), /Try again/);
  assert.equal(createCalls, 1);
  assert.equal(acceptCalls, 1);

  // Immediate retry: skips agents.create and completes /accept with the exact same pubkey.
  const resumed = await acceptAssignedCloudAgent({ agents, request, session, assignment });
  assert.equal(resumed.pubkey, pubkey);
  assert.equal(createCalls, 1);
  assert.equal(acceptCalls, 2);

  // Cold-start retry with server-recorded provisionedAgentPubkey + activatedAt skips agents.create ONLY when Buzz has listed that exact agent.
  let coldCreateCalls = 0;
  let coldAcceptBody = null;
  const coldResult = await acceptAssignedCloudAgent({
    agents: {
      snapshot: () => ({ agents: [{ pubkey, place: "hosted", unfinished: false }] }),
      create: async () => { coldCreateCalls += 1; throw new Error("should not call create"); },
    },
    session,
    assignment: { ...assignment, assignmentId: "caa_retry_2", provisionedAgentPubkey: pubkey, activatedAt: "2026-12-10T21:50:00Z" },
    request: async ({ body }) => { coldAcceptBody = JSON.parse(body); return { status: 200, body: JSON.stringify({ assignment: { status: "accepted" } }) }; },
  });
  assert.equal(coldCreateCalls, 0);
  assert.equal(coldResult.pubkey, pubkey);
  assert.equal(coldAcceptBody.agentPubkey, pubkey);

  // Interruption after host activation (activatedAt set) and BEFORE Buzz lists the agent (still unfinished):
  // MUST NOT call /accept prematurely; continues setup via agents.finish (or agents.create) and leaves offer pending if setup fails.
  let unfinishedAcceptCalls = 0;
  let finishCalls = 0;
  const unfinishedAgents = {
    snapshot: () => ({ agents: [{ pubkey, place: "hosted", unfinished: true }] }),
    finish: async (key) => {
      finishCalls += 1;
      assert.equal(key, pubkey);
      if (finishCalls === 1) throw new Error("Finish sign-in to start this agent");
      return { pubkey };
    },
    create: async () => { throw new Error("should continue unfinished setup via finish()"); },
  };
  const unfinishedRequest = async ({ url, method, body }) => {
    if (method === "GET" && url.includes("/v1/agent-hosts/assignments")) {
      return { status: 200, body: JSON.stringify({ assignments: [{ ...assignment, assignmentId: "caa_unfinished", provisionedAgentPubkey: pubkey, activatedAt: "2026-12-10T21:50:30Z" }] }) };
    }
    if (method === "POST" && url.endsWith("/accept")) {
      unfinishedAcceptCalls += 1;
      return { status: 200, body: JSON.stringify({ assignment: { status: "accepted", agentPubkey: JSON.parse(body).agentPubkey } }) };
    }
    return { status: 404, body: "{}" };
  };
  await assert.rejects(
    () => acceptAssignedCloudAgent({
      agents: unfinishedAgents,
      session,
      assignment: { ...assignment, assignmentId: "caa_unfinished", provisionedAgentPubkey: pubkey, activatedAt: "2026-12-10T21:50:30Z" },
      request: unfinishedRequest,
    }),
    /Finish sign-in/,
  );
  assert.equal(finishCalls, 1);
  assert.equal(unfinishedAcceptCalls, 0);

  // Once Buzz finishes setup and returns the listed agent, /accept succeeds.
  const completedUnfinished = await acceptAssignedCloudAgent({
    agents: unfinishedAgents,
    session,
    assignment: { ...assignment, assignmentId: "caa_unfinished", provisionedAgentPubkey: pubkey, activatedAt: "2026-12-10T21:50:30Z" },
    request: unfinishedRequest,
  });
  assert.equal(finishCalls, 2);
  assert.equal(unfinishedAcceptCalls, 1);
  assert.equal(completedUnfinished.pubkey, pubkey);

  // Stale offer where Buzz Desktop ALREADY listed the agent and refuses duplicate create falls back to fresh server pending state and completes /accept.
  let fallbackAcceptBody = null;
  const staleResult = await acceptAssignedCloudAgent({
    agents: {
      types: () => [],
      snapshot: () => ({ agents: [{ pubkey, place: "hosted", unfinished: false }] }),
      create: async () => { throw new Error("The provider returned a key that is already in use"); },
    },
    session,
    assignment: { ...assignment, assignmentId: "caa_retry_3" },
    request: async ({ url, method, body }) => {
      if (method === "GET" && url.includes("/v1/agent-hosts/assignments")) {
        return { status: 200, body: JSON.stringify({ assignments: [{ ...assignment, assignmentId: "caa_retry_3", provisionedAgentPubkey: pubkey, activatedAt: "2026-12-10T21:51:00Z" }] }) };
      }
      if (method === "POST" && url.endsWith("/accept")) {
        fallbackAcceptBody = JSON.parse(body);
        return { status: 200, body: JSON.stringify({ assignment: { status: "accepted" } }) };
      }
      return { status: 404, body: "{}" };
    },
  });
  assert.equal(staleResult.pubkey, pubkey);
  assert.equal(fallbackAcceptBody.agentPubkey, pubkey);

  // Unlinked Buzz identity stops before agents.create so no orphaned agent is provisioned.
  let orphanCreateCalls = 0;
  await assert.rejects(
    () => acceptAssignedCloudAgent({
      agents: { create: async () => { orphanCreateCalls += 1; return { pubkey }; } },
      session,
      assignment: { ...assignment, assignmentId: "caa_unlinked" },
      ensureLinked: async () => { throw new Error("Link your Buzz identity first."); },
      request,
    }),
    /Link your Buzz identity first/,
  );
  assert.equal(orphanCreateCalls, 0);
});
