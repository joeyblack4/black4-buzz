// 1h: Private one-line hint when mentioning someone else's personal or staff agent.
// Speaks ONLY when the server's own fresh answer holds an active, in-effect binding
// for that exact agent key, for a person or for Black 4 staff. Never infers from an
// absent row or a laptop NIP-OA signature.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import {
  bindingOwnerDisplayName,
  bindingWorksFor,
  fleetTeamDirectory,
  fleetTeamMarks,
  fleetTeamSession,
  personalAgentMentionHints,
  personalHintMentionKeys,
} from "../plugins/black4/plugin.js";

const NOBLE = new URL("../bridge/black4-agent-mcp/node_modules/@noble/curves/secp256k1.js", import.meta.url);
if (!existsSync(NOBLE)) throw new Error("Run  npm ci --prefix bridge/black4-agent-mcp  (signing test attestations needs @noble/curves)");
const { schnorr } = await import(NOBLE.href);
const hex = (bytes) => Buffer.from(bytes).toString("hex");
const keypair = () => { const secret = randomBytes(32); return { secret, pubkey: hex(schnorr.getPublicKey(secret)) }; };
function attested(agent, owner, { conditions = "kind=0", created_at = 1_700_000_000 } = {}) {
  const digest = createHash("sha256").update(`nostr:agent-auth:${agent.pubkey}:${conditions}`).digest();
  return { kind: 0, pubkey: agent.pubkey, created_at, content: "{}", tags: [["auth", owner.pubkey, conditions, hex(schnorr.sign(digest, owner.secret))]] };
}

/** Real Platform Control MCP tools/call envelope (never pre-decoded). */
const mcpOk = (data) => ({
  content: [{ type: "text", text: JSON.stringify(data) }],
  structuredContent: { data },
});
const mcpErr = (code, message) => ({
  isError: true,
  content: [{ type: "text", text: JSON.stringify({ error: { code, message } }) }],
  structuredContent: { error: { code, message } },
});

const KEY = (c) => c.repeat(64);
const VIEWER_KEY = KEY("a");
const OTHER_AUTHOR_KEY = KEY("b");
const DANA_AGENT = KEY("1");
const FRONT_DESK = KEY("2");
const MAYA_AGENT = KEY("3");
const STAFF_AGENT = KEY("4");
const OUTSIDER_AGENT = KEY("5");
const UNBOUND_LAPTOP_AGENT = KEY("6");
const REVOKED_TEAM_AGENT = KEY("e");
const PENDING_DELEGATED_AGENT = KEY("f");
const INACTIVE_STAFF_AGENT = KEY("0");

const PEOPLE = [
  { email: "dana@larkfield.example", name: "Dana Patel" },
  { email: "maya@larkfield.example", name: "Maya Brooks" },
  { email: "sam@otherco.example", name: "Sam Other" },
];
const BUSINESSES = [{ id: "biz-larkfield", name: "Larkfield" }];
const BINDINGS = [
  { agentKey: FRONT_DESK, worksFor: "team", label: "Front Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
  { agentKey: REVOKED_TEAM_AGENT, worksFor: "team", label: "Old Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: false, revokedAt: "2026-12-01T00:00:00Z" },
  { agentKey: DANA_AGENT, worksFor: "person", label: "Dana's assistant", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
  { agentKey: MAYA_AGENT, worksFor: "person", label: "Maya's helper", principal: { email: "maya@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
  { agentKey: STAFF_AGENT, worksFor: "staff", label: "Black 4 Ops", principal: { email: "alex@black4.example" }, businessIds: [], organizationId: "org_black4", inEffect: true, revokedAt: null },
  { agentKey: OUTSIDER_AGENT, worksFor: "person", label: "Sam's assistant", principal: { email: "sam@otherco.example" }, businessIds: ["biz-otherco"], organizationId: "org_otherco", inEffect: true, revokedAt: null },
];

const MAYA_VIEWER = {
  email: "maya@larkfield.example",
  staff: false,
  admin: true,
  organizationId: "org_larkfield",
  businesses: [{ businessId: "biz-larkfield", name: "Larkfield", organizationId: "org_larkfield" }],
};
const STAFF_VIEWER = {
  email: "alex@black4.example",
  staff: true,
  admin: true,
  organizationId: "org_black4",
  businesses: [],
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 25));

function makeAccessoryHarness(teams, viewerKey) {
  const accessories = [];
  const ctx = {
    relay: { snapshot: () => ({ viewer: viewerKey }) },
    agents: { snapshot: () => ({ running: [], agents: [] }), subscribe: () => () => {} },
    react: {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
      useState: (init) => [typeof init === "function" ? init() : init, () => {}],
      useEffect: () => {},
      useLayoutEffect: () => {},
      useRef: (v) => ({ current: v }),
    },
    conversation: { registerAccessory: (spec) => accessories.push(spec) },
  };
  fleetTeamMarks(ctx, teams);
  const acc = accessories.find((a) => a.id === "black4-personal-agent-hint");
  assert.ok(acc, "registers black4-personal-agent-hint accessory");
  const renderHint = (message, session) => {
    const outer = acc.component({ message, session });
    if (!outer) return null;
    const body = outer.type(outer.props);
    if (!body) return null;
    return body.children.map((node) => node.children[0]);
  };
  return { acc, renderHint };
}

test("1h: bindingOwnerDisplayName stays the single shared source with bindingWorksFor", () => {
  const wf = bindingWorksFor(BINDINGS[2], { people: PEOPLE, businesses: BUSINESSES, viewerEmail: MAYA_VIEWER.email });
  assert.equal(bindingOwnerDisplayName(wf, false), "Dana Patel");
  const wfSelf = bindingWorksFor(BINDINGS[3], { people: PEOPLE, businesses: BUSINESSES, viewerEmail: MAYA_VIEWER.email });
  assert.equal(bindingOwnerDisplayName(wfSelf), "you");
});

test("1h (Q2/Q3): active in-effect bindings for person, team, staff, and outsider classify accurately", () => {
  assert.deepEqual(
    personalAgentMentionHints({
      mentions: [DANA_AGENT],
      bindings: BINDINGS,
      people: PEOPLE,
      businesses: BUSINESSES,
      viewer: MAYA_VIEWER,
      viewerPubkey: VIEWER_KEY,
      communityBusinessId: "biz-larkfield",
    }),
    ["Dana's assistant works only for Dana Patel. Ask Front Desk instead."],
  );
  assert.deepEqual(
    personalAgentMentionHints({ mentions: [MAYA_AGENT, FRONT_DESK], bindings: BINDINGS, people: PEOPLE, businesses: BUSINESSES, viewer: MAYA_VIEWER, viewerPubkey: VIEWER_KEY }),
    [],
  );
  assert.deepEqual(
    personalAgentMentionHints({ mentions: [STAFF_AGENT], bindings: BINDINGS, people: PEOPLE, businesses: BUSINESSES, viewer: STAFF_VIEWER, viewerPubkey: VIEWER_KEY }),
    [],
  );
  assert.deepEqual(
    personalAgentMentionHints({ mentions: [STAFF_AGENT], bindings: BINDINGS, people: PEOPLE, businesses: BUSINESSES, viewer: MAYA_VIEWER, viewerPubkey: VIEWER_KEY, communityBusinessId: "biz-larkfield" }),
    ["Black 4 Ops works only for Black 4 staff. Ask Front Desk instead."],
  );
  const outsider = personalAgentMentionHints({ mentions: [OUTSIDER_AGENT], bindings: BINDINGS, people: PEOPLE, businesses: BUSINESSES, viewer: MAYA_VIEWER, viewerPubkey: VIEWER_KEY, communityBusinessId: "biz-larkfield" });
  assert.deepEqual(outsider, ["Sam's assistant works only for its owner. Ask Front Desk instead."]);
  assert.doesNotMatch(outsider[0], /Sam Other/);
});

test("1h: missing rows, unaccepted delegated, inactive, and revoked bindings show nothing", () => {
  const shared = {
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
  };

  // Absent row: never infer a hint from a missing binding.
  assert.deepEqual(personalAgentMentionHints({ ...shared, mentions: [UNBOUND_LAPTOP_AGENT], bindings: BINDINGS }), []);

  // Unaccepted delegated assignment (Platform Control: delegated: true, acceptedAt: null, inEffect: false).
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DELEGATED_AGENT],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DELEGATED_AGENT, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", delegated: true, acceptedAt: null, inEffect: false, revokedAt: null },
      ],
    }),
    [],
  );

  // Even if inEffect is omitted or true, delegated: true + acceptedAt: null stays suppressed.
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DELEGATED_AGENT],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DELEGATED_AGENT, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", delegated: true, acceptedAt: null, inEffect: true, revokedAt: null },
      ],
    }),
    [],
  );

  // Binding missing inEffect: true (undefined or false) stays suppressed.
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DELEGATED_AGENT, INACTIVE_STAFF_AGENT, REVOKED_TEAM_AGENT],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DELEGATED_AGENT, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", revokedAt: null },
        { agentKey: INACTIVE_STAFF_AGENT, worksFor: "staff", label: "Recorded Staff", principal: { email: "alex@black4.example" }, businessIds: [], organizationId: "org_black4", inEffect: false, revokedAt: null },
      ],
    }),
    [],
  );

  // Once Dana accepts and inEffect is true, the personal hint applies.
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DELEGATED_AGENT],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DELEGATED_AGENT, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", delegated: true, acceptedAt: "2026-12-31T00:00:00Z", inEffect: true, revokedAt: null },
      ],
    }),
    ["Desk works only for Dana Patel. Ask Front Desk instead."],
  );
});

test("1h end-to-end with raw wrapped MCP replies: cold start waits for businessId; only active server bindings speak; laptop signatures never infer", async () => {
  const maya = keypair();
  const dana = keypair();
  const desk = keypair();
  const danaPersonal = keypair();
  const danaLaptop = keypair();

  const clock = 1_800_000_000_000;
  const calls = [];
  let releaseBusinesses;
  const businessesReady = new Promise((resolve) => { releaseBusinesses = resolve; });

  const adminAccount = {
    kind: "customer",
    email: "maya@larkfield.example",
    name: "Maya Brooks",
    organizationId: "org_larkfield",
    businesses: [{ businessId: "biz-larkfield", name: "Larkfield", organizationId: "org_larkfield" }],
    screens: { "biz-larkfield": { views: ["work", "company"], can: ["users:manage", "agents:build"] } },
  };
  const profilesMap = new Map([
    [dana.pubkey, { name: "Dana Patel", isAgent: false }],
    [desk.pubkey, { name: "Desk", isAgent: true }],
    [danaPersonal.pubkey, { name: "Dana's assistant", isAgent: true }],
    [danaLaptop.pubkey, { name: "Dana Laptop", isAgent: true }],
  ]);
  const relay = {
    readRemote: async () => [
      attested(desk, dana),
      attested(danaLaptop, dana),
    ],
  };
  const session = {
    readRemote: relay.readRemote,
    profiles: { snapshot: () => profilesMap },
  };

  const dir = fleetTeamDirectory({
    call: async (name, args) => {
      calls.push([name, args]);
      if (name === "list_businesses") {
        await businessesReady;
        return mcpOk({ businesses: [{ businessId: "biz-larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.org" } }] });
      }
      if (name === "get_buzz_audience") {
        return mcpOk({ keys: [{ pubkey: dana.pubkey, kind: "customer", businessId: "biz-larkfield" }] });
      }
      if (name === "list_agent_bindings") {
        if (args?.businessId === "biz-larkfield") {
          return mcpOk({
            bindings: [
              { agentKey: desk.pubkey, worksFor: "team", label: "Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
              { agentKey: danaPersonal.pubkey, worksFor: "person", label: "Dana's assistant", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
            ],
          });
        }
        return mcpOk({ bindings: [] });
      }
      if (name === "list_customer_access") {
        return mcpOk({
          memberships: [
            { email: "dana@larkfield.example", name: "Dana Patel", roleSlug: "business-teammate", status: "active" },
            { email: "maya@larkfield.example", name: "Maya Brooks", roleSlug: "business-admin", status: "active" },
          ],
          toolAccess: { tools: [] },
        });
      }
      if (name === "discover_business_tools") return mcpOk({ tools: [] });
      throw new Error(`unexpected tool: ${name}`);
    },
    hosts: () => [{ id: "cloud-1", kind: "cloud", businessId: "biz-larkfield" }],
    askMachine: async () => ({ ok: true, agents: [{ pubkey: desk.pubkey, name: "Desk", respondTo: "business", businessId: "biz-larkfield" }] }),
    community: () => "wss://larkfield.example.org",
    session: () => relay,
    account: () => adminAccount,
    now: () => clock,
    later: (fn) => setTimeout(fn, 0),
  });

  const teams = fleetTeamSession();
  teams.use(dir);
  const { renderHint } = makeAccessoryHarness(teams, maya.pubkey);

  // Cold start: before list_businesses resolves, accessory shows nothing and never calls list_agent_bindings.
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null);
  await flush();
  assert.equal(calls.some(([name]) => name === "list_agent_bindings"), false, "waits for business resolution before reading bindings");

  // Resolve list_businesses -> directory resolves businessId and fetches bindings with it.
  releaseBusinesses();
  await flush();
  await flush();

  assert.ok(
    calls.some(([name, args]) => name === "list_agent_bindings" && args?.businessId === "biz-larkfield"),
    "reads business-scoped bindings once list_businesses resolves",
  );
  // Warm: Desk is a team agent -> never shows a hint.
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null);
  // Warm: Dana's bound in-effect personal agent decodes bindings + list_customer_access from wrapped MCP replies.
  assert.deepEqual(
    renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session),
    ["Dana's assistant works only for Dana Patel. Ask Desk instead."],
  );
  // Warm: Unbound laptop agent (even with Dana's valid NIP-OA signature) shows nothing — no fallback from absent row.
  dir.ownerOf(danaLaptop.pubkey, relay);
  await flush();
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaLaptop.pubkey] }, session), null);
  // Private to author only: another reader or agent envelope sees nothing.
  assert.equal(renderHint({ authorId: OTHER_AUTHOR_KEY, mentions: [danaPersonal.pubkey] }, session), null);
  assert.equal(renderHint({ authorId: maya.pubkey, agentEnvelope: true, mentions: [danaPersonal.pubkey] }, session), null);

  // Mention key extractor handles string mentions and object mentionReferences cleanly.
  assert.deepEqual(
    personalHintMentionKeys({ mentions: [DANA_AGENT.toUpperCase()], mentionReferences: [{ pubkey: FRONT_DESK }] }),
    [DANA_AGENT, FRONT_DESK],
  );
});

test("1h fail-closed: missing bindings field, MCP errors, omitted revoked rows, 500-capped lists, and non-Admin viewers never misclassify Desk", async () => {
  const maya = keypair();
  const dana = keypair();
  const desk = keypair();
  let clock = 1_800_000_000_000;

  const adminAccount = {
    kind: "customer",
    email: "maya@larkfield.example",
    name: "Maya Brooks",
    organizationId: "org_larkfield",
    businesses: [{ businessId: "biz-larkfield", name: "Larkfield", organizationId: "org_larkfield" }],
    screens: { "biz-larkfield": { views: ["work", "company"], can: ["users:manage"] } },
  };
  const teammateAccount = {
    ...adminAccount,
    screens: { "biz-larkfield": { views: ["work"], can: [] } },
  };
  const profilesMap = new Map([
    [dana.pubkey, { name: "Dana Patel", isAgent: false }],
    [desk.pubkey, { name: "Desk", isAgent: true }],
  ]);
  const relay = { readRemote: async () => [attested(desk, dana)] };
  const session = { readRemote: relay.readRemote, profiles: { snapshot: () => profilesMap } };

  const runCase = async (label, account, handleBindings) => {
    const dir = fleetTeamDirectory({
      call: async (tool, args) => {
        if (tool === "list_businesses") return mcpOk({ businesses: [{ businessId: "biz-larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.org" } }] });
        if (tool === "get_buzz_audience") return mcpOk({ keys: [{ pubkey: dana.pubkey, kind: "customer", businessId: "biz-larkfield" }] });
        if (tool === "list_agent_bindings") return handleBindings(args);
        if (tool === "list_customer_access") return mcpOk({ memberships: [{ email: "dana@larkfield.example", name: "Dana Patel", roleSlug: "business-teammate", status: "active" }], toolAccess: { tools: [] } });
        if (tool === "discover_business_tools") return mcpOk({ tools: [] });
        throw new Error(`unexpected tool: ${tool}`);
      },
      hosts: () => [],
      community: () => "wss://larkfield.example.org",
      session: () => relay,
      account: () => account,
      now: () => clock,
      later: (fn) => setTimeout(fn, 0),
    });
    const teams = fleetTeamSession();
    teams.use(dir);
    const { renderHint } = makeAccessoryHarness(teams, maya.pubkey);
    dir.ownerOf(desk.pubkey, relay);
    assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, `${label}: initial`);
    await flush();
    await flush();
    assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, `${label}: loaded`);
    return teams;
  };

  // 1) Missing `bindings` field -> treated as failed read, never empty.
  const missing = await runCase("missing bindings field", adminAccount, (args) => (args?.businessId ? mcpOk({}) : mcpOk({ bindings: [] })));
  assert.equal(missing.bindingsSnapshot()?.businessBindingsFailed, true);

  // 2) MCP isError on business bindings -> marked failed for 60s retry, shows nothing.
  const failed = await runCase("MCP isError", adminAccount, (args) => (args?.businessId ? mcpErr("internal_error", "temp") : mcpOk({ bindings: [] })));
  assert.equal(failed.bindingsSnapshot()?.businessBindingsFailed, true);

  // 3) Revoked team assignment omitted from default list -> absent row shows nothing.
  await runCase("revoked team omitted", adminAccount, () => mcpOk({ bindings: [] }));

  // 4) Bulk list capped at 500 omitting Desk -> absent row shows nothing.
  const fiveHundred = Array.from({ length: 500 }, (_, i) => ({
    agentKey: i.toString(16).padStart(64, "0"),
    worksFor: "team",
    label: `Other ${i}`,
    businessIds: ["biz-larkfield"],
    organizationId: "org_larkfield",
    inEffect: true,
    revokedAt: null,
  }));
  await runCase("500-capped list", adminAccount, (args) => mcpOk({ bindings: args?.businessId ? fiveHundred : [] }));

  // 5) Non-Admin Teammate -> shows nothing on Desk.
  await runCase("non-Admin teammate", teammateAccount, () => mcpOk({ bindings: [] }));
});

test("1h fail-closed: expired evidence (>300s) hides hints during refresh and after binding failures until fresh answers succeed", async () => {
  const maya = keypair();
  const dana = keypair();
  const desk = keypair();
  const danaPersonal = keypair();

  let clock = 1_800_000_000_000;
  let bindingsMode = "ok"; // "ok" | "deferred-fail" | "fail"
  const pendingBindFails = [];
  let bindingCalls = 0;

  const adminAccount = {
    kind: "customer",
    email: "maya@larkfield.example",
    name: "Maya Brooks",
    organizationId: "org_larkfield",
    businesses: [{ businessId: "biz-larkfield", name: "Larkfield", organizationId: "org_larkfield" }],
    screens: { "biz-larkfield": { views: ["work", "company"], can: ["users:manage"] } },
  };
  const profilesMap = new Map([
    [dana.pubkey, { name: "Dana Patel", isAgent: false }],
    [desk.pubkey, { name: "Desk", isAgent: true }],
    [danaPersonal.pubkey, { name: "Dana's assistant", isAgent: true }],
  ]);
  const relay = { readRemote: async () => [attested(danaPersonal, dana)] };
  const session = { readRemote: relay.readRemote, profiles: { snapshot: () => profilesMap } };

  const dir = fleetTeamDirectory({
    call: async (name, args) => {
      if (name === "list_businesses") return mcpOk({ businesses: [{ businessId: "biz-larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.org" } }] });
      if (name === "get_buzz_audience") return mcpOk({ keys: [{ pubkey: dana.pubkey, kind: "customer", businessId: "biz-larkfield" }] });
      if (name === "list_agent_bindings") {
        bindingCalls += 1;
        if (bindingsMode === "deferred-fail") {
          return await new Promise((resolve) => {
            pendingBindFails.push(() => resolve(mcpErr("internal_error", "offline")));
          });
        }
        if (bindingsMode === "fail") return mcpErr("internal_error", "offline");
        if (args?.businessId === "biz-larkfield") {
          return mcpOk({
            bindings: [
              { agentKey: desk.pubkey, worksFor: "team", label: "Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
              { agentKey: danaPersonal.pubkey, worksFor: "person", label: "Dana's assistant", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
            ],
          });
        }
        return mcpOk({ bindings: [] });
      }
      if (name === "list_customer_access") {
        return mcpOk({
          memberships: [
            { email: "dana@larkfield.example", name: "Dana Patel", roleSlug: "business-teammate", status: "active" },
            { email: "maya@larkfield.example", name: "Maya Brooks", roleSlug: "business-admin", status: "active" },
          ],
          toolAccess: { tools: [] },
        });
      }
      if (name === "discover_business_tools") return mcpOk({ tools: [] });
      throw new Error(`unexpected tool: ${name}`);
    },
    hosts: () => [],
    community: () => "wss://larkfield.example.org",
    session: () => relay,
    account: () => adminAccount,
    now: () => clock,
    later: (fn) => setTimeout(fn, 0),
  });

  const teams = fleetTeamSession();
  teams.use(dir);
  const { renderHint } = makeAccessoryHarness(teams, maya.pubkey);

  // Warm the personal hint.
  renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session);
  await flush();
  await flush();
  assert.deepEqual(
    renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session),
    ["Dana's assistant works only for Dana Patel. Ask Desk instead."],
  );

  // Advance clock 301s and make both binding calls stall then fail.
  clock += 301_000;
  bindingsMode = "deferred-fail";
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session), null, "hides expired hint immediately when refresh starts");
  assert.equal(teams.bindingsSnapshot(), null, "bindingsSnapshot never serves expired evidence during refresh");
  await flush();
  assert.equal(pendingBindFails.length, 2, "both own and business binding refresh calls are in flight");
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session), null, "keeps hint hidden while binding refresh is in flight");

  // Both binding calls fail -> hint stays hidden.
  bindingsMode = "fail";
  while (pendingBindFails.length) pendingBindFails.shift()();
  await flush();
  assert.equal(teams.bindingsSnapshot(), null, "failed refresh clears expired bindings snapshot");
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session), null, "keeps hint hidden after both binding calls fail");

  // Advance past the 60s retry window and restore live answers -> hint returns.
  clock += 61_000;
  bindingsMode = "ok";
  const callsBeforeRetry = bindingCalls;
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session), null, "stays hidden until retry succeeds");
  await flush();
  assert.ok(bindingCalls > callsBeforeRetry, "retries after 60s backoff");
  assert.deepEqual(
    renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session),
    ["Dana's assistant works only for Dana Patel. Ask Desk instead."],
  );
});
