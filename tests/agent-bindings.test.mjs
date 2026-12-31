// Who an agent works for: the words the screens show, the operations they make, and what each viewer may choose.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BINDING_OPERATIONS, BINDING_CHANGED_MESSAGE, bindingsClient, bindingChanged, bindingUnavailable, bindingActorEmail,
  bindingStatus, bindingWorksFor, bindingToolLogo, bindingToolEntries, bindingCanUse, bindingPersonalAccess, bindingView, bindingWorksForChoices,
  bindingAskedByChoices, bindingAudienceOptions, bindingRunsOn, bindingDraftToOperation, bindingNextSteps,
  bindingViewerOf, pendingBindingsFor, loadLiveBindings, bindingShouldUpdate, agentBuilderScreens, buzzUi,
  fleetHostsForBusiness, fleetAgentBelongsToBusiness, fleetRetainedProfiles, fleetResolveAgentPicture, fleetAgentCardDetail,
  machineOf, askMachine,
} from "../plugins/black4/plugin.js";
import { larkfieldFixture, fixtureBindingsCall } from "../src/fleet/bindings-fixtures.js";

const fixture = (options) => larkfieldFixture(options);
const by = (f, label) => f.bindings.find((b) => b.label === label);
// Third-person wording is checked as staff sees it; Maya and Dana read their own agents as "you".
const context = (f, viewer = f.viewers.staff) => ({ people: f.people, businesses: f.businesses, seatTools: f.seatTools, viewerEmail: viewer.email });

function stubReact() {
  return {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
    useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    useMemo: (fn) => fn(), useRef: (current) => ({ current }), useId: () => "id", useEffect: () => {}, useLayoutEffect: () => {}, useCallback: (fn) => fn,
  };
}
function walkText(node, out = []) {
  if (node == null || typeof node === "boolean") return out;
  if (typeof node === "string" || typeof node === "number") { out.push(String(node)); return out; }
  if (Array.isArray(node)) { for (const c of node) walkText(c, out); return out; }
  if (typeof node === "object") {
    if (typeof node.type === "function") return walkText(node.type(node.props ?? {}), out);
    for (const key of ["children", "title", "description", "label", "lead", "summary", "detail", "subtitle"]) if (key in (node.props ?? {})) walkText(node.props[key], out);
    for (const opt of node.props?.options ?? []) { walkText(opt.title, out); walkText(opt.description, out); }
  }
  return out;
}
const JARGON = /\b(binding|principal|owner key|seat|inEffect|workos|agentKey|delegated)\b/i;

test("each Larkfield agent reads as the spec says: Working, waiting, recorded, revoked", () => {
  const f = fixture();
  const c = context(f);
  assert.equal(bindingStatus(by(f, "Front Desk"), c).label, "Working");
  assert.equal(bindingStatus(by(f, "Dana's assistant"), c).label, "Waiting for Dana to accept");
  const helper = bindingStatus(by(f, "Maya's helper"), c);
  assert.equal(helper.label, "Recorded");
  assert.equal(helper.detail, "Saved, but not in effect yet.");
  assert.equal(helper.more, "For now it acts as Maya everywhere Maya works.");
  assert.equal(helper.rowNote, "for now it acts as Maya everywhere Maya works");
  // The viewer is "you", never their own name in the third person.
  const mine = bindingStatus(by(f, "Maya's helper"), context(f, f.viewers.admin));
  assert.equal(mine.more, "For now it acts as you everywhere you work.");
  assert.equal(bindingStatus(by(f, "Dana's assistant"), context(f, f.viewers.dana)).label, "Waiting for you to accept");
  assert.equal(bindingWorksFor(by(f, "Dana's assistant"), context(f, f.viewers.dana)).sentence, "Works for you at Larkfield");
  assert.equal(bindingStatus(by(f, "Front Desk"), c).detail, null);
  assert.ok(f.people.find((p) => p.name === "Maya Okafor").businessIds.length > 1, "Maya works somewhere besides Larkfield, so 'everywhere Maya works' is true");
  // No copy guesses a pronoun from a name.
  const danaPersonal = bindingPersonalAccess(by(f, "Dana's assistant"), c);
  for (const screenText of [helper.more, ...(danaPersonal ? Object.values(danaPersonal) : [])]) assert.doesNotMatch(String(screenText), /\b(her|his|she|he)\b/i);
  // A staff agent is recorded but inert until Platform Control enforces the new permissions.
  const coder = bindingStatus(by(f, "Coder"), context(f, f.viewers.dana));
  assert.equal(coder.label, "Recorded");
  assert.equal(coder.more, "For now it acts as Alex.");
  assert.equal(bindingStatus(by(f, "Coder"), c).more, "For now it acts as you.");
  assert.equal(bindingStatus(by(fixture({ enforce: true }), "Coder"), c).label, "Working");
  assert.equal(bindingStatus(by(f, "Old intake bot"), c).label, "Revoked");
  // A wait is never a warning colour; red is only for broken.
  for (const b of f.bindings) assert.ok(!["down", "warning"].includes(bindingStatus(b, c).tone), `${b.label} is not broken`);
});

test("works for and can use, in Buzz's words", () => {
  const f = fixture();
  const c = context(f);
  assert.equal(bindingWorksFor(by(f, "Front Desk"), c).sentence, "Works for the team at Larkfield");
  assert.equal(bindingWorksFor(by(f, "Front Desk"), c).chip, "Team agent");
  assert.equal(bindingWorksFor(by(f, "Dana's assistant"), c).sentence, "Works for Dana at Larkfield");
  assert.equal(bindingWorksFor(by(f, "Coder"), c).chip, "Black 4 staff");
  assert.equal(bindingCanUse(by(f, "Dana's assistant"), c).line, "Within Dana's access: Shopify (read), Google Analytics (read)");
  assert.equal(bindingCanUse(by(f, "Dana's assistant"), c).readOnly, true);
  // Read-only is per tool: tools.readOnly lists the tool ids it may only read.
  const mixed = { ...by(f, "Dana's assistant"), tools: { all: false, allowed: ["shopify", "ga"], readOnly: ["shopify"] } };
  assert.equal(bindingCanUse(mixed, c).line, "Within Dana's access: Shopify (read), Google Analytics");
  assert.equal(bindingCanUse(mixed, c).readOnly, false);
  assert.equal(bindingCanUse(by(f, "Dana's assistant"), context(f, f.viewers.dana)).line, "Within your access: Shopify (read), Google Analytics (read)");
  assert.equal(bindingCanUse(by(f, "Coder"), c).line, "Answers Black 4 staff only.");
  assert.match(bindingCanUse(by(f, "Front Desk"), c).line, /^Uses the team's tools/);
  assert.equal(bindingCanUse(by(f, "Maya's helper"), c).line, "All company tools Maya can use");
});

test("accepting is not approving personal accounts: the two stay separate steps, and null never reads as 'not approved' to Admins", () => {
  const f = fixture();
  f.viewer = f.viewers.dana;
  const dana = by(f, "Dana's assistant");
  // Platform Control returns personalAccess: null before acceptance (and to anyone other than Dana).
  assert.equal(bindingPersonalAccess(dana, { people: f.people, you: true }), null);
  const forAdmin = bindingPersonalAccess(dana, { people: f.people, you: false });
  assert.equal(forAdmin.id, "private");
  assert.equal(forAdmin.line, "Dana's own accounts: only Dana sees or approves these");
  assert.ok(!forAdmin.line.includes("not approved"));
  // Once Dana has an explicit personalAccess state, her own view shows it accurately.
  assert.equal(bindingPersonalAccess({ ...dana, personalAccess: "pending" }, { people: f.people, you: true }).line, "Your own accounts: waiting for you to approve");
  assert.equal(bindingPersonalAccess({ ...dana, personalAccess: "allowed" }, { people: f.people, you: true }).line, "Your own accounts: allowed");
  assert.equal(bindingPersonalAccess({ ...dana, personalAccess: "revoked" }, { people: f.people, you: true }).line, "Your own accounts: closed");
  const calls = [];
  const client = bindingsClient(async (name, args) => { calls.push([name, args]); return fixtureBindingsCall(f)(name, args); });
  return client.accept(dana).then((result) => {
    assert.equal(calls[0][0], BINDING_OPERATIONS.set);
    // Exactly what the person saw: the record's revision, nothing else.
    assert.deepEqual(calls[0][1], { agentKey: dana.agentKey, worksFor: "person", accept: true, revision: 2 });
    assert.equal(dana.personalAccess, null, "Accept never touches personal accounts");
    // Platform Control's answer says whether it is in effect: not until the new permissions are enabled.
    assert.equal(result.binding.inEffect, false);
    assert.equal(bindingStatus(result.binding, context(f)).label, "Recorded");
    assert.equal(bindingStatus(result.binding, context(f)).detail, "Saved, but not in effect yet.");
  });
});

test("a stale Accept reads as one sentence: the assistant changed since it was opened", async () => {
  const f = fixture({ enforce: true });
  f.viewer = f.viewers.dana;
  const dana = by(f, "Dana's assistant");
  const client = bindingsClient(fixtureBindingsCall(f));
  const stale = { ...dana, revision: dana.revision - 1 };
  await assert.rejects(client.accept(stale), (error) => error.code === "agent_binding_changed" && error.message === BINDING_CHANGED_MESSAGE);
  assert.equal((await client.one(dana.agentKey)).revision, dana.revision);
  const accepted = await client.accept(dana);
  assert.equal(accepted.binding.inEffect, true, "under enforce, an accepted assistant is in effect");
  assert.equal(bindingStatus(accepted.binding, context(f)).label, "Working");
  // Accept never bumps the revision: the server bumps it only on edits, revoke and restore.
  assert.equal(accepted.binding.revision, dana.revision);
  // A repeat Accept, even over a stale copy, returns the current state unchanged.
  const again = await client.accept(stale);
  assert.deepEqual(again.binding, accepted.binding);
  // Revoke and restore do bump it.
  const base = accepted.binding.revision;
  const revoked = await client.revoke(dana.agentKey);
  assert.equal(revoked.binding.revision, base + 1);
  const restored = await client.restore(dana.agentKey);
  assert.equal(restored.binding.revision, base + 2);
});

test("a customer Admin never sees the staff choice; the team comes first and is the default", () => {
  const admin = bindingWorksForChoices({ staff: false, admin: true, businessName: "Larkfield" });
  assert.deepEqual(admin.map((c) => c.id), ["team", "person"]);
  // Anyone who isn't an Admin only ever makes their own assistant.
  assert.deepEqual(bindingWorksForChoices({ staff: false, admin: false }).map((c) => c.id), ["person"]);
  assert.deepEqual(bindingAudienceOptions({ id: "biz_larkfield", name: "Larkfield" }).map((o) => o.id), ["business:biz_larkfield", "anyone", "staff"]);
  assert.equal(admin[0].title, "The team at Larkfield");
  assert.match(admin[0].description, /stays when people leave/);
  assert.match(admin[1].description, /ends when they leave/);
  assert.deepEqual(bindingWorksForChoices({ staff: true }).map((c) => c.id), ["team", "person", "staff"]);
  const asked = bindingAskedByChoices("Larkfield");
  assert.deepEqual(asked.map((c) => c.id), ["team"]);
  assert.match(asked[0].description, /can see what those tools can see/);
});

test("the draft becomes set_agent_binding's shape, and a person's assistant needs a cap", async () => {
  const f = fixture();
  const key = f.newAgent.key;
  const teamOp = bindingDraftToOperation({ agentKey: key, label: "Stockroom", worksFor: "team", businessId: "biz_larkfield" });
  assert.deepEqual(teamOp,
    { agentKey: key, worksFor: "team", businessId: "biz_larkfield", label: "Stockroom", tools: { all: false, allowed: [] } });
  assert.deepEqual(bindingDraftToOperation({ agentKey: key, label: "Stockroom", worksFor: "team", businessId: "biz_larkfield", allTools: true }).tools, { all: true });
  assert.deepEqual(bindingDraftToOperation({ agentKey: key, label: "Stockroom", worksFor: "team", businessId: "biz_larkfield", allTools: false, tools: ["shopify", "ga"] }),
    { agentKey: key, worksFor: "team", businessId: "biz_larkfield", label: "Stockroom", tools: { all: false, allowed: ["shopify", "ga"] } });
  assert.deepEqual(bindingDraftToOperation({ agentKey: key, label: "Stockroom", worksFor: "team", businessId: "biz_larkfield", allTools: false, tools: [] }),
    { agentKey: key, worksFor: "team", businessId: "biz_larkfield", label: "Stockroom", tools: { all: false, allowed: [] } });
  // Platform Control requires explicit tools on a new team binding; fixtureBindingsCall enforces the same contract.
  const client = bindingsClient(fixtureBindingsCall(f));
  await assert.rejects(client.set({ agentKey: key, worksFor: "team", businessId: "biz_larkfield", label: "Stockroom" }), (err) => err.code === "customer_tools_required");
  const created = await client.set(teamOp);
  assert.equal(created.created, true);
  assert.deepEqual(created.binding.tools, { all: false, allowed: [] });
  assert.deepEqual(bindingDraftToOperation({ agentKey: key, label: "Stockroom", worksFor: "person", businessId: "biz_larkfield", personEmail: "dana@larkfield.example", tools: ["shopify", "ga"], readOnly: true }),
    { agentKey: key, worksFor: "person", businessId: "biz_larkfield", personEmail: "dana@larkfield.example", label: "Stockroom", tools: { all: false, allowed: ["shopify", "ga"], readOnly: ["shopify", "ga"] } });
  assert.deepEqual(bindingDraftToOperation({ agentKey: key, label: "Stockroom", worksFor: "person", businessId: "biz_larkfield", personEmail: "dana@larkfield.example", tools: ["shopify"], readOnly: false }).tools,
    { all: false, allowed: ["shopify"] });
  assert.deepEqual(bindingDraftToOperation({ agentKey: key, label: "Coder 2", worksFor: "staff" }), { agentKey: key, worksFor: "staff", label: "Coder 2" });
  assert.throws(() => bindingDraftToOperation({ agentKey: key, label: "X", worksFor: "person", businessId: "biz_larkfield", personEmail: "dana@larkfield.example", tools: [] }), /at least one thing/);
  assert.throws(() => bindingDraftToOperation({ agentKey: key, label: "", worksFor: "team", businessId: "biz_larkfield" }), /name/);
});

test("what happens next names the person and keeps personal accounts apart; the subscription line follows the company's policy", () => {
  const f = fixture();
  const draft = { worksFor: "person", personEmail: "dana@larkfield.example", businessId: "biz_larkfield", label: "Stockroom", tools: ["shopify", "ga"], readOnly: true };
  const lines = bindingNextSteps(draft, context(f));
  assert.equal(lines[0], "Dana gets a request to accept. Until then it keeps working as it does now.");
  assert.equal(lines[2], "To use connected personal email and calendar, this assistant needs Dana to allow it in My profile → AI apps. It can use them only on requests from Dana.");
  // Nobody accepts for themselves.
  const own = bindingNextSteps(draft, context(f, f.viewers.dana));
  assert.equal(own[0], "It's yours: nobody needs to accept it.");
  assert.ok(!own.join(" ").includes("accept."), own.join(" "));
  assert.equal(bindingRunsOn(draft, "byo", context(f, f.viewers.dana)).line, "Runs on your own Claude subscription");
  assert.equal(bindingRunsOn(draft, "byo", context(f)).line, "Runs on Dana's own Claude subscription");
  assert.equal(bindingRunsOn({ ...draft, worksFor: "team" }, "byo", context(f)).line, "Runs on Larkfield's Claude subscription");
  assert.equal(bindingRunsOn(draft, "black4", context(f)).line, "Runs on Black 4, on Larkfield's monthly invoice");
  const mix = bindingRunsOn(draft, "mix", context(f));
  assert.equal(mix.choice.length, 2);
  assert.equal(mix.chosen, null);
  assert.equal(bindingRunsOn({ ...draft, runsOn: "own" }, "mix", context(f)).line, "Runs on Dana's own Claude subscription");
});

test("opening a new team seat on a business grants no tools until the admin chooses them", async () => {
  const f = fixture();
  for (const tools of [[], f.tools]) {
    const saves = [];
    const { AgentBuilder } = agentBuilderScreens(stubReact(), {
      viewer: f.viewers.admin, people: f.people, businesses: f.businesses, tools, policy: "black4",
      client: { set: async (operation) => { saves.push(operation); return {}; } },
    });
    const screen = AgentBuilder({
      agent: { key: f.newAgent.key, name: "Stockroom" },
      initial: { step: 3, draft: { worksFor: "team", businessId: "biz_larkfield" } },
    });
    assert.match(walkText(screen).join(" "), /No connected tools/);
    const save = screen.props.footer.props.children.find((button) => button.props?.children.includes("Save"));
    assert.equal(save.props.disabled, false);
    await save.props.onClick();
    assert.deepEqual(saves.map((operation) => operation.tools), [{ all: false, allowed: [] }]);
  }
});

test("the screens draw with the kit only and never say binding, principal, seat or inEffect", () => {
  const f = fixture();
  const React = stubReact();
  const source = { client: bindingsClient(fixtureBindingsCall(f)), viewer: f.viewers.admin, people: f.people, businesses: f.businesses, tools: f.tools, seatTools: f.seatTools, policy: "mix",
    agentOf: (key) => ({ key, name: f.agents[key]?.name ?? "Agent" }) };
  const { AgentBuilder, AgentRequestCard, AgentWorksForCard, AgentsWorksForList } = agentBuilderScreens(React, source);
  const h = React.createElement;
  const agent = { key: f.newAgent.key, name: "Stockroom" };
  const person = { worksFor: "person", personEmail: "dana@larkfield.example", tools: ["shopify", "ga"], readOnly: true };
  const screens = [
    h(AgentBuilder, { agent, initial: { step: 1 } }),
    h(AgentBuilder, { agent, initial: { step: 2, draft: { worksFor: "team" } } }),
    h(AgentBuilder, { agent, initial: { step: 2, draft: { worksFor: "team", allTools: false, tools: ["shopify"] } } }),
    h(AgentBuilder, { agent, initial: { step: 3, draft: { worksFor: "team", allTools: false, tools: [] } } }),
    h(AgentBuilder, { agent, initial: { step: 2, draft: person } }),
    h(AgentBuilder, { agent, initial: { step: 3, draft: person } }),
    h(AgentRequestCard, { binding: by(f, "Dana's assistant") }),
    h(AgentRequestCard, { binding: by(f, "Dana's assistant"), state: "accepted" }),
    ...f.bindings.map((binding) => h(AgentWorksForCard, { binding })),
    h(AgentsWorksForList, { bindings: f.bindings }),
  ];
  for (const screen of screens) {
    const text = walkText(screen).join(" ");
    assert.ok(text.length > 20);
    assert.doesNotMatch(text, JARGON, text.slice(0, 200));
  }
  const stepOne = walkText(screens[0]).join(" ");
  assert.ok(!stepOne.includes("Black 4 staff only"), "a customer Admin never sees the staff choice");
  const staffScreens = agentBuilderScreens(React, { ...source, viewer: f.viewers.staff });
  assert.ok(walkText(h(staffScreens.AgentBuilder, { agent, initial: { step: 1 } })).join(" ").includes("Black 4 staff only"));
  const list = walkText(screens.at(-1)).join(" ");
  for (const expected of ["Working", "Waiting for Dana to accept", "Recorded", "Works for you at Larkfield · for now it acts as you everywhere you work", "Revoked", "Answers Black 4 staff only · by Alex", "Shopify (read), Google Analytics (read) · by Maya"]) assert.ok(list.includes(expected), expected);
  const request = walkText(screens[6]).join(" ");
  assert.ok(request.includes("set up an assistant for you") && request.includes("Accept") && request.includes("Not now"));
  assert.ok(request.includes("Accept to let the assistant use the company tools shown here. To use your connected personal email and calendar, it also needs your approval in My profile → AI apps."));
  assert.ok(!request.includes("Your own accounts"), "nothing about personal accounts to manage before it is accepted");
  // An Admin who didn't build it may still stop it; the person's own waiting profile shows no personal-accounts row.
  const sam = { email: "sam@larkfield.example", name: "Sam Ortega", staff: false, admin: true };
  const asAdmin = walkText(h(agentBuilderScreens(React, { ...source, viewer: sam }).AgentWorksForCard, { binding: by(f, "Dana's assistant") })).join(" ");
  assert.ok(asAdmin.includes("Stop this agent"));
  const danaScreens = agentBuilderScreens(React, { ...source, viewer: f.viewers.dana });
  const asDana = walkText(h(danaScreens.AgentWorksForCard, { binding: by(f, "Dana's assistant") })).join(" ");
  assert.ok(asDana.includes("Works for you at Larkfield") && asDana.includes("Waiting for you to accept") && !asDana.includes("Your own accounts"), asDana);
  // Someone who isn't an Admin opens the builder on their own assistant: no who-it-works-for step.
  const ownBuilder = walkText(h(danaScreens.AgentBuilder, { agent })).join(" ");
  assert.ok(ownBuilder.includes("Step 1 of 2") && ownBuilder.includes("within your access") && !ownBuilder.includes("Who does it work for?"), ownBuilder.slice(0, 300));
  const ownConfirm = walkText(h(danaScreens.AgentBuilder, { agent, initial: { step: 3 } })).join(" ");
  assert.ok(ownConfirm.includes("It's yours: nobody needs to accept it.") && !ownConfirm.includes("Waiting for") && ownConfirm.includes("Save") && !ownConfirm.includes("New agent"), ownConfirm.slice(0, 300));
  for (const selfStep of [ownBuilder, ownConfirm]) {
    assert.match(selfStep, /your connected personal email and calendar on first use/);
    assert.match(selfStep, /If you revoked its access, it stays blocked/);
  }
  assert.match(walkText(screens[4]).join(" "), /Dana to allow it in My profile → AI apps/);
  for (const [personalAccess, expected] of [[null, "Manage this assistant’s access"], ["pending", "waiting for you to approve"], ["allowed", "Your own accounts: allowed"], ["revoked", "Your own accounts: closed"]]) {
    const accepted = { ...by(f, "Dana's assistant"), acceptedAt: new Date(0).toISOString(), personalAccess };
    const text = walkText(h(danaScreens.AgentRequestCard, { binding: accepted })).join(" ");
    assert.ok(text.includes(expected), text);
  }
  // A person's assistant opens on whoever is setting it up, with everything they can use; limiting it says what that costs.
  const drawn = (viewer, draft) => { const built = []; const spy = { ...React, createElement: (type, props, ...children) => { const node = React.createElement(type, props, ...children); built.push(node); return node; } };
    const text = walkText(spy.createElement(agentBuilderScreens(spy, { ...source, viewer }).AgentBuilder, { agent, initial: { step: 2, draft: { worksFor: "person", ...draft } } })).join(" ");
    return { text, works: built.find((node) => node.props?.label === "Works for" && Array.isArray(node.props.options))?.props, next: built.find((node) => walkText(node.props?.children).join("") === "Continue")?.props }; };
  const admins = drawn(f.viewers.admin, {});
  assert.equal(admins.works.value, f.viewers.admin.email);
  assert.equal(admins.works.options[0].id, f.viewers.admin.email, "you come first");
  assert.ok(admins.text.includes("Nobody needs to accept it.") && !admins.text.includes("Jobs it already runs can stop") && admins.text.includes("Who Stockroom works for"), admins.text);
  assert.ok(drawn(f.viewers.admin, { allTools: false }).text.includes("Jobs it already runs can stop"));
  // Black 4 staff belong to no business: they choose, and can't go on until they have.
  const staffs = drawn(f.viewers.staff, {});
  assert.deepEqual([staffs.works.value, staffs.works.options[0].label, staffs.next.disabled], ["", "Choose a person", true]);
  assert.ok(staffs.text.includes("Choose whose assistant it is.") && !/\bthem\b|All of/.test(staffs.text), staffs.text);
  const teamStep = walkText(screens[1]).join(" ");
  assert.ok(teamStep.includes("All team tools") && teamStep.includes("Larkfield") && !teamStep.includes("Who can ask it"), "team step only shows persisted tool access, no unpersisted audience dropdown");
  const teamNoneStep = walkText(screens[3]).join(" ");
  assert.ok(teamNoneStep.includes("No connected tools.") && teamNoneStep.includes("with no connected tools yet."), teamNoneStep);
  const confirm = walkText(screens[5]).join(" ");
  assert.ok(confirm.includes("Dana gets a request to accept.") && confirm.includes("Accepting an agent never moves anyone's model sign-in."));
  assert.ok(confirm.includes("When anyone other than Dana asks, it only uses what both of them can use."));
});

test("the fixtures stay out of the shipped plugin", () => {
  const text = readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8");
  assert.ok(!text.includes("Larkfield"), "no fixture");
  assert.ok(!text.includes("fixtureBindingsCall"), "no fixture client");
  assert.ok(typeof buzzUi === "function");
});

test("live server shapes: serverCode 409 keying, real black4-mcp actor refs, builtByName, toolLabels, and all-tools cap", () => {
  assert.equal(bindingChanged(Object.assign(new Error("This agent's setup changed."), { serverCode: "agent_binding_changed" })), true);
  // Other 409 errors (revoked, exists) must NOT be misclassified as agent_binding_changed.
  assert.equal(bindingChanged(Object.assign(new Error("This agent key's binding was revoked."), { status: 409, serverCode: "agent_binding_revoked" })), false);
  assert.equal(bindingChanged(Object.assign(new Error("Already bound."), { status: 409, code: "agent_binding_exists" })), false);
  assert.equal(bindingUnavailable(Object.assign(new Error("No such tool"), { code: "unavailable" })), true);
  assert.equal(bindingUnavailable(Object.assign(new Error("Unknown tool"), { serverCode: "unknown_tool" })), true);

  // Real black4McpActorRef format: black4-mcp:<email>|<client>|<agent>
  assert.equal(bindingActorEmail("black4-mcp:maya@northwind.example|overjoyed-tea-41.authkit.app"), "maya@northwind.example");
  assert.equal(bindingActorEmail("black4-mcp:dana@northwind.example|overjoyed-tea-41.authkit.app|claude"), "dana@northwind.example");
  assert.equal(bindingActorEmail("agent-host:alex@black4.example"), "alex@black4.example");

  const people = [{ email: "maya@northwind.example", name: "Maya Okafor", staff: false }];
  const live = {
    agentKey: "a".repeat(64),
    worksFor: "person",
    principal: { workosUserId: "user_dana", email: "dana@northwind.example" },
    organizationId: "org_northwind",
    businessIds: ["biz_northwind"],
    label: "Dana's helper",
    tools: { all: false, allowed: ["conn_shop_1", "conn_ga_2"], readOnly: ["conn_shop_1"] },
    toolLabels: { conn_shop_1: "Northwind Shopify", conn_ga_2: "GA4" },
    builtBy: "black4-mcp:maya@northwind.example|overjoyed-tea-41.authkit.app",
    delegated: true,
    acceptedAt: null,
    revokedAt: null,
    revision: 3,
    inEffect: false,
    personalAccess: null,
  };
  const view = bindingView(live, { people, businesses: [{ id: "biz_northwind", name: "Northwind" }], viewerEmail: "dana@northwind.example" });
  assert.equal(view.builtBy, "Built by Maya Okafor");
  assert.equal(view.by, "by Maya");
  assert.ok(!view.builtBy.includes("|"), "client suffix never leaks into display");
  assert.equal(view.canUse.line, "Within your access: Northwind Shopify (read), GA4");
  assert.equal(view.canUse.readOnly, false);

  // builtByName from PR 4 takes precedence even without a people[] match.
  const withBuiltByName = bindingView({ ...live, builtByName: "Maya Okafor" }, { businesses: [{ id: "biz_northwind", name: "Northwind" }] });
  assert.equal(withBuiltByName.builtBy, "Built by Maya Okafor");
  assert.equal(withBuiltByName.by, "by Maya");

  // Masked Black 4 staff builder label stays "Black 4", never clipped to "Black".
  const maskedStaff = bindingView({ ...live, builtBy: "black4-mcp:staff@black4.ai", builtByName: "Black 4" }, { businesses: [{ id: "biz_northwind", name: "Northwind" }] });
  assert.equal(maskedStaff.builtBy, "Built by Black 4");
  assert.equal(maskedStaff.by, "by Black 4");

  // Non-Admin builder whose builtBy carries the real actor-ref format can still Stop their own agent.
  const React = stubReact();
  const selfBuilt = { ...live, principal: { email: "other@northwind.example" }, builtBy: "black4-mcp:dana@northwind.example|overjoyed-tea-41.authkit.app|claude" };
  const nonAdminScreens = agentBuilderScreens(React, {
    client: bindingsClient(async () => ({})),
    viewer: { email: "dana@northwind.example", name: "Dana", staff: false, admin: false },
    people, businesses: [{ id: "biz_northwind", name: "Northwind" }], tools: [], seatTools: [],
  });
  const cardText = walkText(React.createElement(nonAdminScreens.AgentWorksForCard, { binding: selfBuilt })).join(" ");
  assert.ok(cardText.includes("Stop this agent"), "non-Admin builder matches black4-mcp:<email>|<client>|<agent> and can stop");
  assert.ok(!cardText.includes("overjoyed-tea"), "actor-ref host suffix never leaks on screen");

  const allCap = bindingDraftToOperation({
    agentKey: "b".repeat(64), label: "My helper", worksFor: "person", businessId: "biz_northwind",
    personEmail: "dana@northwind.example", allTools: true, tools: [],
  });
  assert.deepEqual(allCap.tools, { all: true });
});

test("viewer permissions stay scoped to the active business, and loadLiveBindings reads real list_customer_access + discover_business_tools contracts", async () => {
  const viewerStaff = bindingViewerOf({
    kind: "staff", email: "alex@black4.example", name: "Alex",
    screens: { biz_a: { views: ["jobs"], can: ["users:manage", "agents:build"] } },
  });
  assert.deepEqual(viewerStaff, { email: "alex@black4.example", name: "Alex", staff: true, admin: true, canBuild: true });
  assert.deepEqual(bindingViewerOf({ kind: "staff", email: "alex@black4.example", name: "Alex" }), {
    email: "alex@black4.example", name: "Alex", staff: true, admin: false, canBuild: false,
  }, "missing screens fails closed even for staff");

  // Multi-business customer: Admin in biz_a, Viewer without buildAgents in biz_b.
  const multiBizAccount = {
    kind: "customer", email: "maya@northwind.example", name: "Maya",
    screens: {
      biz_a: { views: ["jobs", "tools", "company"], can: ["business:view", "users:manage", "agents:build"] },
      biz_b: { views: ["jobs"], can: ["business:view"] },
    },
  };
  assert.equal(bindingViewerOf(multiBizAccount, "biz_a").admin, true);
  assert.equal(bindingViewerOf(multiBizAccount, "biz_b").admin, false, "never falls back to Admin in another business");
  assert.equal(bindingViewerOf(multiBizAccount, "biz_b").canBuild, false);
  assert.equal(bindingViewerOf(multiBizAccount, "biz_unknown").admin, false, "unknown businessId never inherits Admin");

  const viewerBuilder = bindingViewerOf({
    kind: "customer", email: "dana@northwind.example", name: "Dana",
    screens: { biz_northwind: { views: ["jobs"], can: ["business:view", "agents:build"] } },
  }, "biz_northwind");
  assert.deepEqual(viewerBuilder, { email: "dana@northwind.example", name: "Dana", staff: false, admin: false, canBuild: true });

  // Pre-#1924 server: list_agent_bindings unavailable -> supported: false, no throw.
  const unsupported = await loadLiveBindings(async () => {
    throw Object.assign(new Error("Unknown tool"), { code: "unavailable" });
  }, { viewer: viewerBuilder, businessId: "biz_northwind" });
  assert.equal(unsupported.supported, false);
  assert.deepEqual(unsupported.bindings, []);

  // Admin path with EXACT list_customer_access contract: { memberships[], toolAccess: { tools: [{ connectionId, label, provider }] }, staff[] }
  const adminViewer = bindingViewerOf(multiBizAccount, "biz_a");
  const adminLive = await loadLiveBindings(async (name) => {
    if (name === "list_agent_bindings") return { bindings: [] };
    if (name === "list_customer_access") {
      return {
        businessId: "biz_a",
        binding: null,
        memberships: [
          { id: "om_1", workosUserId: "user_maya", email: "maya@northwind.example", roleSlug: "business-admin", name: "Maya Okafor", status: "active" },
          { id: "om_2", workosUserId: "user_dana", email: "dana@northwind.example", roleSlug: "business-reviewer", name: "Dana Whitlock", status: "active", buildAgents: true },
          { id: "om_seat", workosUserId: "user_seat", email: "seat@northwind.example", roleSlug: "business-reviewer", name: "Front Desk", status: "active", agent: { agentKey: "d".repeat(64), label: "Front Desk", linkId: "l1", seatedAt: "2026-12-08T00:00:00Z" } },
        ],
        invitations: [],
        toolAccess: {
          tools: [
            { connectionId: "conn_shop_live", label: "Northwind Shopify", provider: "shopify" },
            { connectionId: "conn_qb_live", label: "QuickBooks Online", provider: "quickbooks" },
          ],
          people: [],
        },
      };
    }
    if (name === "discover_business_tools") {
      return {
        tools: [
          { connectionId: "conn_shop_live", connector: "shopify", catalogId: "shopify" },
          { connectionId: "conn_gm_live", connector: "google-marketing", catalogId: "google-marketing" },
          { connectionId: "conn_mdw_live", connector: "mdw-warehouse", catalogId: "catalog-mdw-warehouse" },
        ],
      };
    }
    throw new Error(`unexpected call ${name}`);
  }, { viewer: adminViewer, businessId: "biz_a" });
  assert.equal(adminLive.supported, true);
  assert.deepEqual(adminLive.people.map((p) => p.email).sort(), ["dana@northwind.example", "maya@northwind.example"], "agent seats are excluded, real memberships included");
  assert.equal(adminLive.people.find((p) => p.email === "dana@northwind.example").role, "Reviewer");
  assert.equal(adminLive.names.conn_shop_live, "Northwind Shopify", "toolAccess.tools[].label wins over connector slug");
  assert.equal(adminLive.names.conn_qb_live, "QuickBooks Online");
  assert.equal(adminLive.names.conn_gm_live, "Google Marketing", "discover_business_tools connector slug becomes readable label, never conn_...");
  // Only what Platform Control would accept is offered: anything else it finds made saving fail (2026-12-15).
  assert.deepEqual(adminLive.tools.map((t) => t.id), ["conn_shop_live", "conn_qb_live"]);
  assert.deepEqual(adminLive.seatTools, ["conn_shop_live", "conn_qb_live"]);
  assert.ok(adminLive.tools.every((t) => !t.name.startsWith("conn_")), "no tool checkbox ever renders a raw connectionId");

  // Non-Admin path with EXACT discover_business_tools contract: { tools: [{ connectionId, connector, catalogId }] }
  const called = [];
  const delegatedBinding = {
    agentKey: "c".repeat(64), worksFor: "person", principal: { email: "dana@northwind.example" },
    businessIds: ["biz_northwind"], label: "Stockroom", tools: { all: false, allowed: ["conn_shop_9", "conn_gm_9"], readOnly: ["conn_shop_9"] },
    builtBy: "black4-mcp:maya@northwind.example|overjoyed-tea-41.authkit.app", delegated: true, acceptedAt: null, revokedAt: null, revision: 1, inEffect: false,
  };
  const live = await loadLiveBindings(async (name, args) => {
    called.push([name, args]);
    if (name === "list_agent_bindings") return { bindings: [delegatedBinding] };
    if (name === "discover_business_tools") {
      return {
        tools: [
          { connectionId: "conn_shop_9", connector: "shopify", catalogId: "shopify" },
          { connectionId: "conn_gm_9", connector: "google-marketing", catalogId: "google-marketing" },
          { connectionId: "conn_mdw_9", connector: "mdw-warehouse", catalogId: "catalog-mdw-warehouse" },
        ],
      };
    }
    throw new Error(`unexpected call ${name}`);
  }, { viewer: viewerBuilder, businessId: "biz_northwind" });
  assert.equal(live.supported, true);
  assert.equal(live.bindings.length, 1);
  assert.deepEqual(live.tools.map((t) => [t.id, t.name]), [["conn_shop_9", "Shopify"], ["conn_gm_9", "Google Marketing"]], "the warehouse is never offered on its own");
  assert.equal(live.names.conn_shop_9, "Shopify");
  assert.equal(live.names.conn_gm_9, "Google Marketing");
  assert.ok(!called.some(([name]) => name === "list_customer_access"), "non-Admin never calls Admin-only list_customer_access");
  const cardView = bindingView(delegatedBinding, { businesses: [{ id: "biz_northwind", name: "Northwind" }], names: live.names, viewerEmail: viewerBuilder.email });
  assert.equal(cardView.canUse.line, "Within your access: Shopify (read), Google Marketing");
  assert.ok(!cardView.canUse.line.includes("conn_"));
  assert.equal(pendingBindingsFor(live.bindings, viewerBuilder.email).length, 1);
  assert.equal(pendingBindingsFor(live.bindings, "other@northwind.example").length, 0);

  // Plain Viewer (not staff, not Admin, cannot build agents): never calls Admin-only list_agent_bindings({ businessId }) or discover_business_tools.
  const viewerOnly = bindingViewerOf(multiBizAccount, "biz_b");
  const viewerCalled = [];
  const viewerLive = await loadLiveBindings(async (name, args) => {
    viewerCalled.push([name, args]);
    if (name === "list_agent_bindings" && !args?.businessId) return { bindings: [] };
    throw new Error(`unexpected call for viewer: ${name} ${JSON.stringify(args)}`);
  }, { viewer: viewerOnly, businessId: "biz_b" });
  assert.equal(viewerLive.supported, true);
  assert.deepEqual(viewerCalled, [["list_agent_bindings", {}]]);
});

test("agentBuilderScreens with a source getter keeps stable component types across source updates", () => {
  const React = stubReact();
  const ref = {
    current: {
      client: bindingsClient(async () => ({})),
      viewer: { email: "maya@northwind.example", name: "Maya", staff: false, admin: true },
      people: [], businesses: [{ id: "biz_a", name: "Northwind" }], tools: [], seatTools: [], names: {},
    },
  };
  const screens = agentBuilderScreens(React, () => ref.current);
  const firstBuilder = screens.AgentBuilder;
  const firstRequest = screens.AgentRequestCard;
  const firstWorksFor = screens.AgentWorksForCard;
  // Mutating source updates rendered output while keeping exact component identity.
  ref.current = { ...ref.current, people: [{ email: "dana@northwind.example", name: "Dana Whitlock", staff: false }] };
  assert.equal(screens.AgentBuilder, firstBuilder);
  assert.equal(screens.AgentRequestCard, firstRequest);
  assert.equal(screens.AgentWorksForCard, firstWorksFor);
  const text = walkText(React.createElement(screens.AgentRequestCard, {
    binding: {
      agentKey: "e".repeat(64), worksFor: "person", principal: { email: "maya@northwind.example" },
      businessIds: ["biz_a"], label: "Helper", tools: { all: true, allowed: [] },
      builtBy: "black4-mcp:dana@northwind.example|overjoyed-tea-41.authkit.app", delegated: true, acceptedAt: null, revokedAt: null, revision: 1, inEffect: false,
    },
    state: "declined",
  })).join(" ");
  assert.ok(text.includes("Dana Whitlock"), "reads updated people from live source getter");
  assert.ok(text.includes("Hidden for now. It stays in Team Agents until you accept."), "Not now wording is honest");
});

test("bindingShouldUpdate keeps Accept on equal revision, allows personalAccess updates, and takes strictly higher revisions", () => {
  const key = "f".repeat(64);
  const waiting = { agentKey: key, revision: 2, acceptedAt: null, revokedAt: null, personalAccess: null };
  const accepted = { agentKey: key, revision: 2, acceptedAt: "2026-12-09T16:00:00Z", revokedAt: null, personalAccess: "pending" };
  const allowed = { agentKey: key, revision: 2, acceptedAt: "2026-12-09T16:00:00Z", revokedAt: null, personalAccess: "allowed" };
  const edited = { agentKey: key, revision: 3, acceptedAt: "2026-12-09T16:00:00Z", revokedAt: null, personalAccess: "allowed" };
  assert.equal(bindingShouldUpdate(waiting, accepted), true, "accept on same revision updates local state");
  assert.equal(bindingShouldUpdate(accepted, waiting), false, "stale pre-accept list on same revision never brings Accept back");
  assert.equal(bindingShouldUpdate(accepted, allowed), true, "personalAccess pending -> allowed at same revision flows through");
  assert.equal(bindingShouldUpdate(accepted, edited), true, "strictly higher revision replaces current");
  assert.equal(bindingShouldUpdate(edited, accepted), false, "lower revision never overwrites current");
});

test("machineOf and askMachine preserve a staff hardware host's door when hosts is omitted", async () => {
  const staffHost = { id: "commerce", label: "Commerce Mac", kind: "hardware", transport: "direct_door", door: "https://commerce.example.ts.net", canManage: true };
  assert.equal(machineOf(staffHost), staffHost, "does not overwrite a complete host object with doorless default MACHINES");
  let received = null;
  const reply = await askMachine(async (target) => { received = target; return { ok: true }; }, staffHost, { op: "status" });
  assert.equal(reply.ok, true);
  assert.equal(received.door, staffHost.door, "askMachine passes the live host door through to hardwareProxy");
});

test("tool logos deduplicate duplicate connections (e.g. two WordPress sites), expose hover + screen-reader names, and fall back cleanly", () => {
  assert.equal(bindingToolLogo("conn-wp-1", "WordPress", "wordpress")?.key, "wordpress");
  assert.equal(bindingToolLogo("ga", "Google Analytics")?.key, "google-analytics");
  assert.equal(bindingToolLogo("conn-gads", "Google Ads", "google-ads")?.key, "google-ads");
  assert.equal(bindingToolLogo("conn-custom-erp", "Custom ERP", "custom-erp"), null);

  const items = bindingToolEntries(["conn-wp-1", "conn-wp-2", "conn-shop", "conn-erp"], {
    names: { "conn-wp-1": "WordPress", "conn-wp-2": "WordPress", "conn-shop": "Shopify", "conn-erp": "Custom ERP" },
    providers: { "conn-wp-1": "wordpress", "conn-wp-2": "wordpress", "conn-shop": "shopify", "conn-erp": "custom-erp" },
  });
  assert.deepEqual(items.map((i) => i.label), ["WordPress", "Shopify", "Custom ERP"], "WordPress is never listed twice");
  assert.equal(items[0].count, 2);
  assert.equal(items[0].title, "WordPress (2 connections)");
  assert.ok(items[0].logo?.startsWith("data:image/svg+xml"), "WordPress resolves a real bundled logo");
  assert.ok(items[1].logo?.startsWith("data:image/svg+xml"), "Shopify resolves a real bundled logo");
  assert.equal(items[2].logo, null, "Unknown tool has no logo and triggers the fallback");

  const React = stubReact();
  const f = fixture();
  const source = {
    client: bindingsClient(fixtureBindingsCall(f)),
    viewer: f.viewers.staff,
    people: f.people,
    businesses: f.businesses,
    tools: [
      { id: "conn-wp-1", name: "WordPress", provider: "wordpress" },
      { id: "conn-wp-2", name: "WordPress", provider: "wordpress" },
      { id: "conn-shop", name: "Shopify", provider: "shopify" },
      { id: "conn-erp", name: "Custom ERP", provider: "custom-erp" },
    ],
    seatTools: ["conn-wp-1", "conn-wp-2", "conn-shop", "conn-erp"],
    names: { "conn-wp-1": "WordPress", "conn-wp-2": "WordPress", "conn-shop": "Shopify", "conn-erp": "Custom ERP" },
    providers: { "conn-wp-1": "wordpress", "conn-wp-2": "wordpress", "conn-shop": "shopify", "conn-erp": "custom-erp" },
    policy: "black4",
    agentOf: (key) => ({ key, name: f.agents[key]?.name ?? "Agent" }),
  };
  const { AgentWorksForCard } = agentBuilderScreens(React, source);
  const expand = (node) => {
    if (!node || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map(expand);
    if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
    return { ...node, props: { ...(node.props ?? {}), children: (node.props?.children ?? []).map(expand) } };
  };
  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (Array.isArray(node)) { for (const item of node) findAll(item, pred, acc); return acc; }
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const tree = expand(React.createElement(AgentWorksForCard, { binding: by(f, "Front Desk") }));
  const logoWrappers = findAll(tree, (n) => n.type === "span" && n.props?.role === "img");
  assert.deepEqual(logoWrappers.map((n) => [n.props["aria-label"], n.props.title]), [
    ["WordPress (2 connections)", "WordPress (2 connections)"],
    ["Shopify", "Shopify"],
  ], "known tools render as accessible icon tiles with hover + screen-reader names");
  const fallbackChips = findAll(tree, (n) => n.props?.className === "buzz-value-chip-text" && n.props?.children?.[0] === "Custom ERP");
  assert.equal(fallbackChips.length, 1, "unknown tool falls back to a named chip");
  const cardText = walkText(tree).join(" ");
  assert.ok(cardText.includes("Works for Larkfield"), "profile card says Works for <Business>");
  assert.ok(cardText.includes("Can use"), "profile card labels logos Can use");
  assert.ok(cardText.includes("Stops it right away. Black 4 can turn it back on."), "plain stop consequence copy");
  assert.ok(!cardText.includes("In effect."), "no In effect. jargon");
  assert.ok(!cardText.includes("Working"), "normal active state omits green Working chip");
});

test("fleetHostsForBusiness, fleetResolveAgentPicture, and fleetAgentCardDetail keep Black 4 scoped, restore Buzz avatars, and avoid truncated card lines", () => {
  const hosts = [
    { id: "commerce", label: "Commerce Mac", kind: "hardware" },
    { id: "cloud-b4", label: "Black 4 Cloud", kind: "cloud", businessId: "business-black4" },
    { id: "cloud-lark", label: "Larkfield Cloud", kind: "cloud", businessId: "business-larkfield" },
  ];
  const staff = { kind: "staff" };
  assert.deepEqual(
    fleetHostsForBusiness(hosts, { account: staff, business: { businessId: "business-black4" } }).map((h) => h.id),
    ["commerce", "cloud-b4"],
    "selecting Black 4 excludes customer cloud hosts",
  );
  assert.deepEqual(
    fleetHostsForBusiness(hosts, { account: staff, business: { businessId: "business-larkfield" } }).map((h) => h.id),
    ["cloud-lark"],
    "selecting a customer business shows only that business's hosts",
  );

  // Unbound hardware host carrying both Black 4 staff agents and an unrelated customer agent:
  const b4 = { businessId: "business-black4" };
  const lark = { businessId: "business-larkfield" };
  const unboundHost = { id: "commerce", label: "Commerce Mac", kind: "hardware" };
  assert.equal(fleetAgentBelongsToBusiness({ machine: unboundHost, team: { kind: "staff", business: null } }, { account: staff, business: b4 }), true);
  assert.equal(fleetAgentBelongsToBusiness({ machine: unboundHost, team: { kind: "customer", business: { id: "business-larkfield", name: "Larkfield" } } }, { account: staff, business: b4 }), false, "customer agent on unbound host stays off Black 4 page");
  assert.equal(fleetAgentBelongsToBusiness({ machine: unboundHost, audience: { businessId: "business-larkfield" }, team: { kind: "unconfirmed", business: null } }, { account: staff, business: b4 }), false, "audience-scoped customer agent on unbound host stays off Black 4 page");
  assert.equal(fleetAgentBelongsToBusiness({ machine: unboundHost, team: { kind: "unconfirmed", business: null } }, { account: staff, business: b4, binding: { worksFor: "team", businessIds: ["business-larkfield"], revokedAt: null } }), false, "binding-scoped customer agent on unbound host stays off Black 4 page");
  assert.equal(fleetAgentBelongsToBusiness({ machine: unboundHost, team: { kind: "staff", business: null } }, { account: staff, business: lark }), false, "staff agent stays off customer business page");
  assert.equal(fleetAgentBelongsToBusiness({ machine: unboundHost, team: { kind: "customer", business: { id: "business-larkfield", name: "Larkfield" } } }, { account: staff, business: lark }), true);

  const pk = "a".repeat(64);
  const retained = fleetRetainedProfiles({
    relay: { snapshot: () => ({ session: { profiles: { snapshot: () => new Map([[pk, { name: "Scout", picture: "https://media.example/scout.png" }]]) } } }) },
  }, [pk]);
  assert.equal(fleetResolveAgentPicture({ pubkey: pk, picture: null }, { profilesByKey: retained }), "https://media.example/scout.png");
  assert.equal(fleetResolveAgentPicture({ pubkey: pk, picture: "" }, { member: { picture: "https://media.example/member.png" }, profilesByKey: retained }), "https://media.example/member.png");
  assert.equal(fleetResolveAgentPicture({ pubkey: pk, picture: "https://media.example/host.png" }, { member: { picture: "https://media.example/member.png" } }), "https://media.example/host.png");

  const detail = fleetAgentCardDetail({ isCloud: true, machine: { label: "Larkfield Cloud" } }, {
    isCustomer: false,
    bView: { revoked: false, worksFor: { chip: "Team agent" }, status: { id: "working", label: "Working" } },
    activity: "Running",
    harnessLabel: "Claude",
  });
  assert.equal(detail, "Running · Claude", "does not repeat Team agent or double-state Running · Working");
  assert.ok(!detail.includes("Team agent") && !detail.includes("Working"));
});

test("retained avatar lookup ignores old viewers and reads only missing roster keys", () => {
  const viewer = "a".repeat(64), old = "b".repeat(64), key = "c".repeat(64);
  const queried = [];
  const source = (viewer, picture) => ({
    viewer, session: { profiles: { snapshot: () => ({
      get(pubkey) { queried.push([viewer, pubkey]); return { picture }; },
    }) } },
  });
  const reader = {
    snapshot: () => ({ viewer, memberships: [{ id: "old" }, { id: "current" }, { id: "unused" }] }),
    retained: ({ communityOrigin }) => communityOrigin === "old"
      ? source(old, "old.png") : source(viewer, "current.png"),
  };
  const profiles = fleetRetainedProfiles({
    relay: { snapshot: () => source(old, "stale.png") },
    reflect: { get: () => reader },
    agents: { snapshot: () => ({ agents: [{ pubkey: key, picture: "local.png" }] }) },
  }, [key]);
  assert.deepEqual(queried, [[viewer, key]]);
  assert.equal(profiles.get(key)?.picture, "current.png");
});
