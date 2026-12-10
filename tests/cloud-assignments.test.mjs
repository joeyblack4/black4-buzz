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
  revokeAgentAssignment,
  splitPendingAssignments,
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
