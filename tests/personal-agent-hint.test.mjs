// 1h: Private one-line hint when mentioning someone else's personal or staff agent.
// Tests both pure classification and end-to-end fleetTeamDirectory + message accessory
// against real wrapped MCP tools/call envelopes (structuredContent + content) and
// real BIP-340 Schnorr NIP-OA owner attestations.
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
const LAPTOP_COWORKER_AGENT = KEY("6");
const LAPTOP_COWORKER_OWNER = KEY("7");
const LAPTOP_OUTSIDER_AGENT = KEY("8");
const LAPTOP_OUTSIDER_OWNER = KEY("9");
const LAPTOP_STAFF_AGENT = KEY("c");
const LAPTOP_STAFF_OWNER = KEY("d");
const REVOKED_TEAM_AGENT = KEY("e");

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

test("1h (Q2/Q3): bound personal, team, staff, and outsider agents classify accurately", () => {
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

test("1h: unbound agents fail closed unless bindingsComplete, directoryReady, and not on a host", () => {
  const ownerMap = new Map([
    [LAPTOP_COWORKER_AGENT, LAPTOP_COWORKER_OWNER],
    [LAPTOP_OUTSIDER_AGENT, LAPTOP_OUTSIDER_OWNER],
    [LAPTOP_STAFF_AGENT, LAPTOP_STAFF_OWNER],
  ]);
  const teamMap = new Map([
    [LAPTOP_COWORKER_OWNER, { staff: false, businessId: "biz-larkfield" }],
    [LAPTOP_STAFF_OWNER, { staff: true }],
  ]);
  const names = new Map([
    [LAPTOP_COWORKER_AGENT, "Dana Laptop"],
    [LAPTOP_COWORKER_OWNER, "Dana Patel"],
    [LAPTOP_OUTSIDER_AGENT, "Outsider Bot"],
    [LAPTOP_OUTSIDER_OWNER, "Secret Person"],
    [LAPTOP_STAFF_AGENT, "Staff Coder"],
  ]);
  const base = {
    bindings: BINDINGS,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
    ownerOf: (k) => ownerMap.get(k),
    ownerTeam: (k) => teamMap.get(k) ?? null,
    profileName: (k) => names.get(k) ?? null,
  };

  const confirmedUnbound = () => ({ bound: false, binding: null });

  // Defaults fail closed: missing bindingsComplete, directoryReady, or bindingLookup yields nothing.
  assert.deepEqual(personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT] }), []);
  assert.deepEqual(personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT], bindingsComplete: true, directoryReady: false, bindingLookup: confirmedUnbound }), []);
  assert.deepEqual(personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT], bindingsComplete: false, directoryReady: true, bindingLookup: confirmedUnbound }), []);
  assert.deepEqual(personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT], bindingsComplete: true, directoryReady: true }), [], "without targeted per-key lookup, absent row never falls back to NIP-OA owner");
  // Cloud-hosted or newer-than-hosts unbound agent also yields nothing.
  assert.deepEqual(personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT], bindingsComplete: true, directoryReady: true, bindingLookup: confirmedUnbound, hostOf: () => ({ kind: "cloud" }) }), []);
  assert.deepEqual(personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT], bindingsComplete: true, directoryReady: true, bindingLookup: confirmedUnbound, newerThanHosts: () => true }), []);

  // Only with complete bindings, ready directory, no host, and confirmed-unbound lookup does the laptop fallback speak.
  assert.deepEqual(
    personalAgentMentionHints({ ...base, mentions: [LAPTOP_COWORKER_AGENT], bindingsComplete: true, directoryReady: true, bindingLookup: confirmedUnbound }),
    ["Dana Laptop works only for Dana Patel. Ask Front Desk instead."],
  );
  const outsider = personalAgentMentionHints({ ...base, mentions: [LAPTOP_OUTSIDER_AGENT], bindingsComplete: true, directoryReady: true, bindingLookup: confirmedUnbound });
  assert.deepEqual(outsider, ["Outsider Bot works only for its owner. Ask Front Desk instead."]);
  assert.doesNotMatch(outsider[0], /Secret Person/);
  assert.deepEqual(
    personalAgentMentionHints({ ...base, mentions: [LAPTOP_STAFF_AGENT], viewer: STAFF_VIEWER, bindingsComplete: true, directoryReady: true, bindingLookup: confirmedUnbound }),
    [],
  );
  assert.deepEqual(
    personalAgentMentionHints({ ...base, mentions: [LAPTOP_STAFF_AGENT], bindingsComplete: true, directoryReady: true, bindingLookup: confirmedUnbound }),
    ["Staff Coder works only for Black 4 staff. Ask Front Desk instead."],
  );
});

test("1h end-to-end with raw wrapped MCP replies: team agent signed by Dana never names Dana; cold start waits for businessId", async () => {
  const maya = keypair();
  const dana = keypair();
  const desk = keypair();
  const danaPersonal = keypair();
  const danaLaptop = keypair();

  let clock = 1_800_000_000_000;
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
          const all = [
            { agentKey: desk.pubkey, worksFor: "team", label: "Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
            { agentKey: danaPersonal.pubkey, worksFor: "person", label: "Dana's assistant", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null },
          ];
          return mcpOk({ bindings: args?.agentKey ? all.filter((b) => b.agentKey === args.agentKey) : all });
        }
        // Without businessId, server returns only Maya's own personal bindings (empty).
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

  // Cold start: before list_businesses resolves, accessory shows nothing and NEVER asks for
  // bindings with businessId: null (so it cannot cache an incomplete answer for 5 minutes).
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null);
  await flush();
  assert.equal(calls.some(([name]) => name === "list_agent_bindings"), false, "waits for business resolution before reading bindings");
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null);

  // Resolve list_businesses -> directory resolves businessId and automatically fetches bindings with it.
  releaseBusinesses();
  await flush();
  await flush();

  assert.ok(
    calls.some(([name, args]) => name === "list_agent_bindings" && args?.businessId === "biz-larkfield"),
    "reads business-scoped bindings once list_businesses resolves",
  );
  // Warm: Desk is a team agent (even though Dana signed its NIP-OA profile!) -> NEVER shows a hint.
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null);
  // Warm: Dana's bound personal agent decodes bindings + list_customer_access from wrapped MCP replies.
  assert.deepEqual(
    renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session),
    ["Dana's assistant works only for Dana Patel. Ask Desk instead."],
  );
  // Warm: Dana's unbound laptop agent (verified NIP-OA, not on cloud host) -> waits for targeted
  // per-key confirmation ({ agentKey, businessId, includeRevoked: true }) before showing hint.
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaLaptop.pubkey] }, session), null, "waits for per-key binding confirmation before laptop fallback");
  await flush();
  assert.ok(
    calls.some(([name, args]) => name === "list_agent_bindings" && args?.agentKey === danaLaptop.pubkey && args?.businessId === "biz-larkfield" && args?.includeRevoked === true),
    "confirms specific agentKey with businessId and includeRevoked: true before inferring laptop owner",
  );
  // First render after per-key confirmation loads ownerOf -> next flush yields hint.
  renderHint({ authorId: maya.pubkey, mentions: [danaLaptop.pubkey] }, session);
  await flush();
  assert.deepEqual(
    renderHint({ authorId: maya.pubkey, mentions: [danaLaptop.pubkey] }, session),
    ["Dana Laptop works only for Dana Patel. Ask Desk instead."],
  );
  // Private to author only: another reader or agent envelope sees nothing.
  assert.equal(renderHint({ authorId: OTHER_AUTHOR_KEY, mentions: [danaPersonal.pubkey] }, session), null);
  assert.equal(renderHint({ authorId: maya.pubkey, agentEnvelope: true, mentions: [danaPersonal.pubkey] }, session), null);
});

test("1h fail-closed: failed business bindings (MCP isError) and non-Admin viewers never misclassify a team agent", async () => {
  const maya = keypair();
  const dana = keypair();
  const desk = keypair();

  let clock = 1_800_000_000_000;
  let failBizBindings = true;
  let bizBindingCalls = 0;

  const profilesMap = new Map([
    [dana.pubkey, { name: "Dana Patel", isAgent: false }],
    [desk.pubkey, { name: "Desk", isAgent: true }],
  ]);
  const relay = { readRemote: async () => [attested(desk, dana)] };
  const session = { readRemote: relay.readRemote, profiles: { snapshot: () => profilesMap } };

  // 1) Customer Admin whose list_agent_bindings({ businessId }) fails with MCP isError: true.
  const adminAccount = {
    kind: "customer",
    email: "maya@larkfield.example",
    name: "Maya Brooks",
    organizationId: "org_larkfield",
    businesses: [{ businessId: "biz-larkfield", name: "Larkfield", organizationId: "org_larkfield" }],
    screens: { "biz-larkfield": { views: ["work", "company"], can: ["users:manage"] } },
  };
  const adminDir = fleetTeamDirectory({
    call: async (name, args) => {
      if (name === "list_businesses") return mcpOk({ businesses: [{ businessId: "biz-larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.org" } }] });
      if (name === "get_buzz_audience") return mcpOk({ keys: [{ pubkey: dana.pubkey, kind: "customer", businessId: "biz-larkfield" }] });
      if (name === "list_agent_bindings") {
        if (args?.businessId === "biz-larkfield") {
          bizBindingCalls += 1;
          if (failBizBindings) return mcpErr("internal_error", "temporary failure");
          return mcpOk({ bindings: [{ agentKey: desk.pubkey, worksFor: "team", label: "Desk", businessIds: ["biz-larkfield"], inEffect: true, revokedAt: null }] });
        }
        return mcpOk({ bindings: [] });
      }
      if (name === "list_customer_access") return mcpOk({ memberships: [], toolAccess: { tools: [] } });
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
  const adminTeams = fleetTeamSession();
  adminTeams.use(adminDir);
  const adminHarness = makeAccessoryHarness(adminTeams, maya.pubkey);
  adminDir.ownerOf(desk.pubkey, relay);
  adminHarness.renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session);
  await flush();
  await flush();
  assert.equal(bizBindingCalls, 1);
  assert.equal(adminTeams.bindingsSnapshot()?.businessBindingsComplete, false);
  assert.equal(adminHarness.renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, "failed business query never blames Dana for Desk");

  // Retries after 60s (not stuck for 5 minutes) and recovers cleanly.
  failBizBindings = false;
  clock += 61_000;
  adminHarness.renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session);
  await flush();
  assert.equal(bizBindingCalls, 2);
  assert.equal(adminTeams.bindingsSnapshot()?.businessBindingsComplete, true);
  assert.equal(adminHarness.renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null);

  // 2) Plain non-Admin Teammate: Platform Control only returns their own bindings, never team bindings.
  const teammateAccount = {
    kind: "customer",
    email: "maya@larkfield.example",
    name: "Maya Brooks",
    organizationId: "org_larkfield",
    businesses: [{ businessId: "biz-larkfield", name: "Larkfield", organizationId: "org_larkfield" }],
    screens: { "biz-larkfield": { views: ["work"], can: [] } },
  };
  const teammateDir = fleetTeamDirectory({
    call: async (name) => {
      if (name === "list_businesses") return mcpOk({ businesses: [{ businessId: "biz-larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.org" } }] });
      if (name === "get_buzz_audience") return mcpOk({ keys: [{ pubkey: dana.pubkey, kind: "customer", businessId: "biz-larkfield" }] });
      if (name === "list_agent_bindings") return mcpOk({ bindings: [] });
      throw new Error(`unexpected tool: ${name}`);
    },
    hosts: () => [],
    community: () => "wss://larkfield.example.org",
    session: () => relay,
    account: () => teammateAccount,
    now: () => clock,
    later: (fn) => setTimeout(fn, 0),
  });
  const teammateTeams = fleetTeamSession();
  teammateTeams.use(teammateDir);
  const teammateHarness = makeAccessoryHarness(teammateTeams, maya.pubkey);
  teammateDir.ownerOf(desk.pubkey, relay);
  teammateHarness.renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session);
  await flush();
  await flush();
  assert.equal(teammateTeams.bindingsSnapshot()?.businessBindingsComplete, false);
  assert.equal(teammateHarness.renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, "non-Admin Teammate never sees a false coworker hint on a team agent");

  // Mention key extractor handles string mentions and object mentionReferences cleanly.
  assert.deepEqual(
    personalHintMentionKeys({ mentions: [DANA_AGENT.toUpperCase()], mentionReferences: [{ pubkey: FRONT_DESK }] }),
    [DANA_AGENT, FRONT_DESK],
  );
});

test("1h fail-closed: unaccepted delegated, inactive, and revoked bindings suppress the key entirely (including owner fallback)", () => {
  const PENDING_DESK = KEY("f");
  const INACTIVE_STAFF = KEY("0");
  const ownerMap = new Map([
    [PENDING_DESK, LAPTOP_COWORKER_OWNER],
    [REVOKED_TEAM_AGENT, LAPTOP_COWORKER_OWNER],
    [INACTIVE_STAFF, LAPTOP_STAFF_OWNER],
  ]);
  const teamMap = new Map([
    [LAPTOP_COWORKER_OWNER, { staff: false, businessId: "biz-larkfield" }],
    [LAPTOP_STAFF_OWNER, { staff: true }],
  ]);
  const names = new Map([
    [PENDING_DESK, "Desk"],
    [REVOKED_TEAM_AGENT, "Old Desk"],
    [INACTIVE_STAFF, "Recorded Staff"],
    [LAPTOP_COWORKER_OWNER, "Dana Patel"],
  ]);

  const shared = {
    bindingsComplete: true,
    directoryReady: true,
    bindingLookup: () => ({ bound: false, binding: null }),
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
    ownerOf: (k) => ownerMap.get(k),
    ownerTeam: (k) => teamMap.get(k) ?? null,
    profileName: (k) => names.get(k) ?? null,
  };

  // Unaccepted delegated assignment (Platform Control: delegated: true, acceptedAt: null, inEffect: false).
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DESK],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DESK, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", delegated: true, acceptedAt: null, inEffect: false, revokedAt: null },
      ],
    }),
    [],
    "unaccepted delegated binding never names Dana or falls back to NIP-OA owner",
  );

  // Even if inEffect is omitted, delegated: true + acceptedAt: null is still suppressed.
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DESK],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DESK, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", delegated: true, acceptedAt: null, revokedAt: null },
      ],
    }),
    [],
  );

  // Once Dana accepts (acceptedAt set, inEffect: true), the personal hint applies.
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [PENDING_DESK],
      bindings: [
        ...BINDINGS,
        { agentKey: PENDING_DESK, worksFor: "person", label: "Desk", principal: { email: "dana@larkfield.example" }, businessIds: ["biz-larkfield"], organizationId: "org_larkfield", delegated: true, acceptedAt: "2026-12-31T00:00:00Z", inEffect: true, revokedAt: null },
      ],
    }),
    ["Desk works only for Dana Patel. Ask Front Desk instead."],
  );

  // Recorded-but-not-in-effect staff binding and revoked bindings also suppress owner fallback.
  assert.deepEqual(
    personalAgentMentionHints({
      ...shared,
      mentions: [INACTIVE_STAFF, REVOKED_TEAM_AGENT],
      bindings: [
        ...BINDINGS,
        { agentKey: INACTIVE_STAFF, worksFor: "staff", label: "Recorded Staff", principal: { email: "alex@black4.example" }, businessIds: [], organizationId: "org_black4", inEffect: false, revokedAt: null },
      ],
    }),
    [],
  );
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
  // Immediately hidden during refresh (even before remote or bindings settle).
  assert.equal(renderHint({ authorId: maya.pubkey, mentions: [danaPersonal.pubkey] }, session), null, "hides expired hint immediately when refresh starts");
  assert.equal(teams.bindingsSnapshot(), null, "bindingsSnapshot never serves expired evidence during refresh");
  await flush();
  // Still hidden once remote finishes refreshing while both binding calls are still in flight.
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

test("1h fail-closed: missing bindings field, omitted revoked team binding, and 500-capped bulk list never misclassify Desk as Dana's", async () => {
  const maya = keypair();
  const dana = keypair();
  const desk = keypair();
  const clock = 1_800_000_000_000;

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
  ]);
  const relay = { readRemote: async () => [attested(desk, dana)] };
  const session = { readRemote: relay.readRemote, profiles: { snapshot: () => profilesMap } };

  const runCase = async (name, handleBindings) => {
    const calls = [];
    const dir = fleetTeamDirectory({
      call: async (tool, args) => {
        calls.push([tool, args]);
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
      account: () => adminAccount,
      now: () => clock,
      later: (fn) => setTimeout(fn, 0),
    });
    const teams = fleetTeamSession();
    teams.use(dir);
    const { renderHint } = makeAccessoryHarness(teams, maya.pubkey);
    dir.ownerOf(desk.pubkey, relay);
    assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, `${name}: initial render`);
    await flush();
    await flush();
    assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, `${name}: after bulk load`);
    await flush();
    assert.equal(renderHint({ authorId: maya.pubkey, mentions: [desk.pubkey] }, session), null, `${name}: after per-key confirmation`);
    return { calls, teams };
  };

  // 1) Missing `bindings` field on business list (or own list) is treated as a failed read, never empty.
  const missingField = await runCase("missing bindings field", (args) => (args?.businessId ? mcpOk({}) : mcpOk({ bindings: [] })));
  assert.equal(missingField.teams.bindingsSnapshot()?.businessBindingsComplete, false);
  assert.equal(missingField.teams.bindingsSnapshot()?.businessBindingsFailed, true);

  // 2) Revoked team binding omitted from default bulk list, caught by per-key lookup with includeRevoked: true.
  const revokedDesk = { agentKey: desk.pubkey, worksFor: "team", label: "Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: false, revokedAt: "2026-12-01T00:00:00Z" };
  const revokedCase = await runCase("revoked team assignment omitted by default", (args) => {
    if (args?.agentKey === desk.pubkey && args?.businessId === "biz-larkfield" && args?.includeRevoked === true) {
      return mcpOk({ bindings: [revokedDesk] });
    }
    return mcpOk({ bindings: [] });
  });
  assert.ok(
    revokedCase.calls.some(([tool, args]) => tool === "list_agent_bindings" && args?.agentKey === desk.pubkey && args?.businessId === "biz-larkfield" && args?.includeRevoked === true),
    "queries per-key with includeRevoked: true before inferring laptop owner",
  );

  // 3) Bulk list capped at 500 omits Desk; targeted per-key lookup finds Desk's team binding.
  const fiveHundred = Array.from({ length: 500 }, (_, i) => ({
    agentKey: i.toString(16).padStart(64, "0"),
    worksFor: "team",
    label: `Other ${i}`,
    businessIds: ["biz-larkfield"],
    organizationId: "org_larkfield",
    inEffect: true,
    revokedAt: null,
  }));
  const activeDesk = { agentKey: desk.pubkey, worksFor: "team", label: "Desk", businessIds: ["biz-larkfield"], organizationId: "org_larkfield", inEffect: true, revokedAt: null };
  const cappedCase = await runCase("bulk list capped at 500", (args) => {
    if (args?.agentKey === desk.pubkey && args?.businessId === "biz-larkfield" && args?.includeRevoked === true) {
      return mcpOk({ bindings: [activeDesk] });
    }
    if (args?.businessId === "biz-larkfield") return mcpOk({ bindings: fiveHundred });
    return mcpOk({ bindings: [] });
  });
  assert.ok(
    cappedCase.calls.some(([tool, args]) => tool === "list_agent_bindings" && args?.agentKey === desk.pubkey && args?.businessId === "biz-larkfield" && args?.includeRevoked === true),
    "confirms specific agentKey even when bulk list hit 500",
  );

  // 4) Malformed per-key lookup (missing `bindings` field) also fails closed.
  await runCase("missing bindings field on per-key lookup", (args) => (args?.agentKey ? mcpOk({}) : mcpOk({ bindings: [] })));
});
