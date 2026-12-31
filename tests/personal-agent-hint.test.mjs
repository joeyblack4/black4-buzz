import test from "node:test";
import assert from "node:assert/strict";
import {
  bindingOwnerDisplayName,
  bindingWorksFor,
  fleetTeamMarks,
  fleetTeamSession,
  personalAgentMentionHints,
  personalHintMentionKeys,
} from "../plugins/black4/plugin.js";

const KEY = (hex) => hex.repeat(64);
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
  {
    agentKey: FRONT_DESK,
    worksFor: "team",
    label: "Front Desk",
    businessIds: ["biz-larkfield"],
    organizationId: "org_larkfield",
    inEffect: true,
    revokedAt: null,
  },
  {
    agentKey: REVOKED_TEAM_AGENT,
    worksFor: "team",
    label: "Old Desk",
    businessIds: ["biz-larkfield"],
    organizationId: "org_larkfield",
    inEffect: false,
    revokedAt: "2026-12-01T00:00:00Z",
  },
  {
    agentKey: DANA_AGENT,
    worksFor: "person",
    label: "Dana's assistant",
    principal: { email: "dana@larkfield.example" },
    businessIds: ["biz-larkfield"],
    organizationId: "org_larkfield",
    inEffect: true,
    revokedAt: null,
  },
  {
    agentKey: MAYA_AGENT,
    worksFor: "person",
    label: "Maya's helper",
    principal: { email: "maya@larkfield.example" },
    businessIds: ["biz-larkfield"],
    organizationId: "org_larkfield",
    inEffect: true,
    revokedAt: null,
  },
  {
    agentKey: STAFF_AGENT,
    worksFor: "staff",
    label: "Black 4 Ops",
    principal: { email: "alex@black4.example" },
    businessIds: [],
    organizationId: "org_black4",
    inEffect: true,
    revokedAt: null,
  },
  {
    agentKey: OUTSIDER_AGENT,
    worksFor: "person",
    label: "Sam's assistant",
    principal: { email: "sam@otherco.example" },
    businessIds: ["biz-otherco"],
    organizationId: "org_otherco",
    inEffect: true,
    revokedAt: null,
  },
];

const MAYA_VIEWER = {
  email: "maya@larkfield.example",
  staff: false,
  admin: false,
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

test("1h: bindingOwnerDisplayName stays the single shared source with bindingWorksFor", () => {
  const wf = bindingWorksFor(BINDINGS[2], { people: PEOPLE, businesses: BUSINESSES, viewerEmail: MAYA_VIEWER.email });
  assert.equal(bindingOwnerDisplayName(wf, false), "Dana Patel");
  const wfSelf = bindingWorksFor(BINDINGS[3], { people: PEOPLE, businesses: BUSINESSES, viewerEmail: MAYA_VIEWER.email });
  assert.equal(bindingOwnerDisplayName(wfSelf), "you");
});

test("1h (Q3): coworker mentioning a personal agent sees owner name and team agent to ask instead", () => {
  const hints = personalAgentMentionHints({
    mentions: [DANA_AGENT],
    bindings: BINDINGS,
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
  });
  assert.deepEqual(hints, ["Dana's assistant works only for Dana Patel. Ask Front Desk instead."]);
});

test("1h (Q3): own personal agent and team agent produce no hint", () => {
  const own = personalAgentMentionHints({
    mentions: [MAYA_AGENT, FRONT_DESK],
    bindings: BINDINGS,
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
  });
  assert.deepEqual(own, []);
});

test("1h (Q3): person outside the company never sees the personal owner's name", () => {
  const hints = personalAgentMentionHints({
    mentions: [OUTSIDER_AGENT],
    bindings: BINDINGS,
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
  });
  assert.deepEqual(hints, ["Sam's assistant works only for its owner. Ask Front Desk instead."]);
  assert.doesNotMatch(hints[0], /Sam Other|sam@otherco/);
});

test("1h (Q2): Black 4 staff may direct staff agents; customers get one line saying staff-only", () => {
  const staffHints = personalAgentMentionHints({
    mentions: [STAFF_AGENT],
    bindings: BINDINGS,
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: STAFF_VIEWER,
    viewerPubkey: VIEWER_KEY,
  });
  assert.deepEqual(staffHints, []);

  const customerHints = personalAgentMentionHints({
    mentions: [STAFF_AGENT],
    bindings: BINDINGS,
    people: PEOPLE,
    businesses: BUSINESSES,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
  });
  assert.deepEqual(customerHints, ["Black 4 Ops works only for Black 4 staff. Ask Front Desk instead."]);
});

test("1h (Q2 & Q3): unbound laptop personal agents follow same-company, outsider, and staff rules", () => {
  const ownerMap = new Map([
    [LAPTOP_COWORKER_AGENT, LAPTOP_COWORKER_OWNER],
    [LAPTOP_OUTSIDER_AGENT, LAPTOP_OUTSIDER_OWNER],
    [LAPTOP_STAFF_AGENT, LAPTOP_STAFF_OWNER],
  ]);
  const teamMap = new Map([
    [LAPTOP_COWORKER_OWNER, { staff: false, businessId: "biz-larkfield" }],
    [LAPTOP_OUTSIDER_OWNER, { staff: false, businessId: "biz-otherco" }],
    [LAPTOP_STAFF_OWNER, { staff: true }],
  ]);
  const names = new Map([
    [LAPTOP_COWORKER_AGENT, "Dana Laptop"],
    [LAPTOP_COWORKER_OWNER, "Dana Patel"],
    [LAPTOP_OUTSIDER_AGENT, "Outsider Bot"],
    [LAPTOP_OUTSIDER_OWNER, "Secret Person"],
    [LAPTOP_STAFF_AGENT, "Staff Coder"],
  ]);

  const coworker = personalAgentMentionHints({
    mentions: [LAPTOP_COWORKER_AGENT],
    bindings: BINDINGS,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
    ownerOf: (k) => ownerMap.get(k),
    ownerTeam: (k) => teamMap.get(k) ?? null,
    profileName: (k) => names.get(k) ?? null,
  });
  assert.deepEqual(coworker, ["Dana Laptop works only for Dana Patel. Ask Front Desk instead."]);

  const outsider = personalAgentMentionHints({
    mentions: [LAPTOP_OUTSIDER_AGENT],
    bindings: BINDINGS,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
    ownerOf: (k) => ownerMap.get(k),
    ownerTeam: (k) => teamMap.get(k) ?? null,
    profileName: (k) => names.get(k) ?? null,
  });
  assert.deepEqual(outsider, ["Outsider Bot works only for its owner. Ask Front Desk instead."]);
  assert.doesNotMatch(outsider[0], /Secret Person/);

  const staffToStaff = personalAgentMentionHints({
    mentions: [LAPTOP_STAFF_AGENT],
    bindings: BINDINGS,
    viewer: STAFF_VIEWER,
    viewerPubkey: VIEWER_KEY,
    ownerOf: (k) => ownerMap.get(k),
    ownerTeam: (k) => teamMap.get(k) ?? null,
    profileName: (k) => names.get(k) ?? null,
  });
  assert.deepEqual(staffToStaff, []);

  const customerToStaff = personalAgentMentionHints({
    mentions: [LAPTOP_STAFF_AGENT],
    bindings: BINDINGS,
    viewer: MAYA_VIEWER,
    viewerPubkey: VIEWER_KEY,
    communityBusinessId: "biz-larkfield",
    ownerOf: (k) => ownerMap.get(k),
    ownerTeam: (k) => teamMap.get(k) ?? null,
    profileName: (k) => names.get(k) ?? null,
  });
  assert.deepEqual(customerToStaff, ["Staff Coder works only for Black 4 staff. Ask Front Desk instead."]);
});

test("1h: private message accessory renders only for the message author and never for other readers or agents", () => {
  const accessories = [];
  const teams = fleetTeamSession();
  teams.use({
    subscribe: () => () => {},
    teamOf: () => null,
    ownerOf: () => null,
    ownerTeam: () => null,
    viewer: () => MAYA_VIEWER,
    communityBusinessId: () => "biz-larkfield",
    bindingsSnapshot: () => ({ supported: true, bindings: BINDINGS, people: PEOPLE }),
  });
  const ctx = {
    relay: { snapshot: () => ({ viewer: VIEWER_KEY }) },
    agents: { snapshot: () => ({ running: [], agents: [] }), subscribe: () => () => {} },
    react: {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
      useState: (init) => [typeof init === "function" ? init() : init, () => {}],
      useEffect: () => {},
      useLayoutEffect: () => {},
      useRef: (v) => ({ current: v }),
    },
    conversation: {
      registerAccessory: (spec) => accessories.push(spec),
    },
  };
  fleetTeamMarks(ctx, teams);
  const acc = accessories.find((a) => a.id === "black4-personal-agent-hint");
  assert.ok(acc, "registers black4-personal-agent-hint accessory");
  assert.equal(acc.placement, "message");

  // Other person's message -> null (private to author only)
  assert.equal(acc.component({ message: { authorId: OTHER_AUTHOR_KEY, mentions: [DANA_AGENT] }, session: {} }), null);
  // Agent message -> null
  assert.equal(acc.component({ message: { authorId: VIEWER_KEY, agentEnvelope: true, mentions: [DANA_AGENT] }, session: {} }), null);
  // Author's own message mentioning Dana's agent -> renders hint body
  const tree = acc.component({ message: { authorId: VIEWER_KEY, mentions: [DANA_AGENT] }, session: {} });
  assert.ok(tree, "renders hint component for author");
  const rendered = tree.type(tree.props);
  assert.equal(rendered.children[0].children[0], "Dana's assistant works only for Dana Patel. Ask Front Desk instead.");

  // Mention key extractor handles string mentions and object mentionReferences cleanly.
  assert.deepEqual(
    personalHintMentionKeys({ mentions: [DANA_AGENT.toUpperCase()], mentionReferences: [{ pubkey: FRONT_DESK }] }),
    [DANA_AGENT, FRONT_DESK],
  );
});
