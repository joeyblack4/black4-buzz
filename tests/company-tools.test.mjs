// Company: what one person, group or invitation can use, changed in Buzz instead of on the web.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "company-tools-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}
export { companyTabStore, companyTabScreens, companyAccessStore, companyAccessScreens, companyTools, toolsTabStore, toolsTabScreens };`);
const { companyTabStore, companyTabScreens, companyTools, toolsTabStore, toolsTabScreens, companyPlace, companyNamelessTeams, companyAgentTeamPreset, companyToolSelection, companyToolMode, companySetLevel, companyMyLevels,
  companyLevelOptions, companyThroughGroups, companyPersonData, companyDataAreas, companyStartAreas } = await import(pathToFileURL(copy));

const member = (id, over = {}) => ({ id: `om_${id}`, workosUserId: `user_${id}`, email: `${id}@larkfield.example`, name: null, roleSlug: "business-reviewer", status: "active", lastSignInAt: null, ...over });
const TOOLS = [{ connectionId: "shop", label: "Shopify", provider: "shopify" }, { connectionId: "ads", label: "Meta Ads", provider: "meta-ads" }, { connectionId: "data-source:financial", label: "Finance uploads", provider: "financial" }];
const AREAS = [{ id: "shopify.sales", source: "shopify", sourceLabel: "Shopify", label: "Orders" }, { id: "shopify.inventory", source: "shopify", sourceLabel: "Shopify", label: "Products" }, { id: "marketing.meta_ads", source: "marketing", sourceLabel: "Marketing", label: "Meta Ads data" },
  { id: "marketing.ahrefs", source: "marketing", sourceLabel: "Marketing", label: "Ahrefs data" }, { id: "acumatica.sales", source: "acumatica", sourceLabel: "Acumatica", label: "Quotes" }, { id: "other.unclassified", source: "other", sourceLabel: "Other data", label: "Unsorted" }];
const access = ({ people = [], groups = [], memberships } = {}) => ({ businessId: "larkfield", binding: { businessId: "larkfield" }, invitations: [],
  memberships: memberships ?? [member("pat", { roleSlug: "business-admin", name: "Pat Doe" }), member("sam", { name: "Sam Lee" })], toolAccess: { tools: TOOLS, people, groups, labels: [] } });
const dataAccess = (over = {}) => ({ businessId: "larkfield", enabled: true, areas: AREAS, policies: [], resources: [], ownAccess: { all: true, areas: [] }, ...over });
const own = (id, allowed, over = {}) => ({ workosUserId: `user_${id}`, all: false, allowed, ...over });

function screen({ saved = access(), data = dataAccess(), refuse, params = { person: "om_sam", view: "tools" }, options = {} } = {}) {
  const calls = [];
  const store = companyTabStore(async (name, args) => { calls.push([name, args]); const answer = { list_customer_access: saved, list_access_requests: { requests: [] }, get_data_access: data, set_customer_role: refuse ?? {}, invite_customer_admin: {} }[name]; if (answer instanceof Error) throw answer; return answer ?? {}; });
  return { calls, store, writes: () => calls.filter(([name]) => !/^(list|get)_/.test(name)).map(([, args]) => args),
    ...drawn((react) => companyTabScreens(react, store, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield", ...options }).CompanyView, { businessId: "larkfield", params, openExternal() { throw new Error("nothing here opens the web"); } }) };
}

test("a choice keeps what it isn't changing, and never loses a level", () => {
  const tools = companyTools(access());
  const saved = companyToolSelection(own("sam", ["shop", "ads", "gone"], { readOnly: ["shop"], warehouseOnly: ["ads"] }), tools);
  assert.deepEqual(saved, { all: false, allowed: ["shop", "ads"], readOnly: ["shop"], warehouseOnly: ["ads"] }, "a tool that was disconnected would be refused, so it's left out");
  assert.deepEqual(companySetLevel(saved, "shop", "edit"), { all: false, allowed: ["ads", "shop"], readOnly: [], warehouseOnly: ["ads"] });
  assert.deepEqual(companySetLevel(saved, "ads", "read"), { all: false, allowed: ["shop", "ads"], readOnly: ["shop", "ads"], warehouseOnly: [] });
  assert.deepEqual(companySetLevel(saved, "ads", "none"), { all: false, allowed: ["shop"], readOnly: ["shop"], warehouseOnly: [] });
  assert.deepEqual(companyToolMode(companyToolSelection(null, tools), false, tools).allowed, ["shop", "ads", "data-source:financial"], "picking tools starts from every tool they have now");
});

test("an Admin is offered only what they hold themselves", () => {
  const limited = access({ people: [own("pat", ["shop", "ads"], { readOnly: ["shop"], warehouseOnly: ["ads"] })], groups: [{ groupId: "g", name: "Sales", all: false, allowed: ["ads"], readOnly: ["ads"], members: ["user_pat"] }] });
  const mine = companyMyLevels(limited, "PAT@larkfield.example");
  assert.deepEqual([mine("shop"), mine("ads"), mine("data-source:financial")], [2, 2, 0]);
  assert.equal(companyMyLevels(limited, "pat@larkfield.example", true), null, "Black 4 staff hold everything");
  assert.equal(companyMyLevels(access(), "pat@larkfield.example"), null, "no setting of their own is every tool");
  const [shop, , finance] = companyTools(limited);
  assert.deepEqual(companyLevelOptions(shop, "none", mine).map((o) => [o.id, !!o.unavailable]), [["none", false], ["reports", false], ["read", false], ["edit", true]]);
  assert.deepEqual(companyLevelOptions(finance, "none", null).map((o) => o.id), ["none", "read"], "finance uploads are only ever read");
});

test("what groups add, and where data areas come from, is said as it works", () => {
  const groups = [{ groupId: "g", name: "Sales", all: false, allowed: ["shop"], readOnly: ["shop"], members: ["user_sam"] }, { groupId: "h", name: "Ops", all: false, allowed: ["shop"], members: ["user_sam"] }];
  assert.equal(companyThroughGroups(groups, { id: "shop" }), "Read and edit through Sales, Ops");
  assert.equal(companyThroughGroups(groups, { id: "ads" }), null);
  const policy = (subject, areas) => ({ id: JSON.stringify(subject), subject, selection: { all: false, areas } });
  const company = policy({ kind: "company" }, ["shopify.sales"]), sales = policy({ kind: "group", groupId: "g" }, ["marketing.meta_ads"]), sam = policy({ kind: "person", workosUserId: "user_sam" }, []);
  const read = (...policies) => companyPersonData(dataAccess({ policies }), access({ groups }), "user_sam");
  assert.deepEqual(read(), { own: null, inherited: { all: true, areas: [] }, from: "company" });
  assert.deepEqual(read(company).inherited.areas, ["shopify.sales"]);
  assert.deepEqual(read(company, sales), { own: null, inherited: { all: false, areas: ["marketing.meta_ads"] }, from: "groups" }, "a group's setting replaces the company's");
  assert.deepEqual(read(company, sam).own, { all: false, areas: [] });
  const tools = companyTools(access());
  assert.deepEqual(companyDataAreas(AREAS, tools).map((a) => a.id), ["shopify.sales", "shopify.inventory", "marketing.meta_ads", "other.unclassified"], "no areas for tools this company doesn't have");
  assert.ok(companyDataAreas(AREAS, tools, ["acumatica.sales"]).some((a) => a.id === "acumatica.sales"), "one already given is never hidden");
  assert.ok(!companyStartAreas({ all: true, areas: [] }, AREAS, { all: true, areas: [] }).includes("other.unclassified"));
  assert.deepEqual(companyStartAreas({ all: true, areas: [] }, AREAS, { all: false, areas: ["shopify.sales"] }), ["shopify.sales"]);
});

test("a person's tools change in Buzz, and only their tools are sent", async () => {
  const view = screen({ saved: access({ people: [own("sam", ["shop", "ads"], { readOnly: ["ads"] })] }), params: { person: "om_sam" } });
  await view.click("Change tools and data");
  await assert.rejects(view.click("Save"), /can be pressed/, "nothing to save yet");
  await view.choose("Access to Shopify", "Read only");
  await view.choose("Access to Finance uploads", "Read only");
  await view.choose("Access to Meta Ads", "No access");
  assert.deepEqual(view.writes(), []);
  await view.click("Save");
  assert.deepEqual(view.writes(), [{ businessId: "larkfield", membershipId: "om_sam", tools: { all: false, allowed: ["shop", "data-source:financial"], readOnly: ["shop", "data-source:financial"], warehouseOnly: [] } }]);
  assert.match(await view.text(), /Saved what Sam Lee can use\..*Remove from company/, "and it goes back to the person");
});

test("every tool to chosen ones takes nothing away, and undoing it leaves nothing to save", async () => {
  const view = screen();
  await view.pick("Only the tools you pick");
  assert.match(await view.text(), /Shopify/);
  await view.pick("Every connected tool");
  await assert.rejects(view.click("Save"), /can be pressed/);
});

test("data areas are sent alone, and going back to the company's is a reset", async () => {
  const view = screen();
  await view.pick("Only the areas you pick");
  await view.click("Let them read Products");
  await view.click("Let them read Unsorted");
  await view.click("Save");
  assert.deepEqual(view.writes(), [{ businessId: "larkfield", membershipId: "om_sam", dataAccess: { all: false, areas: ["shopify.sales", "marketing.meta_ads", "marketing.ahrefs", "acumatica.sales", "other.unclassified"] } }]);
  const set = screen({ data: dataAccess({ policies: [{ id: "p", subject: { kind: "person", workosUserId: "user_sam" }, selection: { all: false, areas: ["shopify.sales"] } }] }) });
  await set.pick("Same as the company");
  await set.click("Save");
  assert.deepEqual(set.writes()[0].dataAccess, { inherit: true });
  assert.equal(set.calls.filter(([name]) => name === "get_data_access").length, 2, "read again after it changed");
});

test("what Platform Control would refuse is said before anything is sent", async () => {
  const limited = [own("pat", ["shop"], { readOnly: ["shop"] })];
  const beyond = await screen({ saved: access({ people: [...limited, own("sam", ["shop", "ads"])] }) }).text();
  assert.match(beyond, /Sam Lee can use tools you can't.*Shopify, Meta Ads/);
  assert.match(await screen({ saved: access({ people: limited }) }).text(), /every connected tool/);
  const within = screen({ saved: access({ people: [...limited, own("sam", [])] }), data: dataAccess({ ownAccess: { all: false, areas: ["shopify.sales"] } }) });
  assert.match(await within.text(), /Only someone who has every tool can choose this/);
  await within.choose("Access to Shopify", "Read and edit");
  await assert.rejects(within.click("Save"), /can be pressed/, "more than the Admin has can't be picked");
  await within.pick("Only the areas you pick");
  assert.match(await within.text(), /You can't read this yourself/);
  await within.click("Let them read Products");
  await within.click("Save");
  assert.deepEqual(within.writes(), [{ businessId: "larkfield", membershipId: "om_sam", dataAccess: { all: false, areas: ["shopify.sales"] } }]);
});

test("a refusal stays beside Save with the choice still there", async () => {
  const view = screen({ saved: access({ people: [own("sam", [])] }), refuse: Object.assign(new Error("This person left the company."), { serverCode: "x" }) });
  await view.choose("Access to Shopify", "Read and edit");
  await view.click("Save");
  assert.match(await view.text(), /This person left the company\.\s*\|.*Save/);
  await view.click("Save");
  assert.equal(view.writes().length, 2);
});

test("paused access changes can't be made, and your own say what you'd lose", async () => {
  const paused = screen({ saved: access({ people: [own("sam", ["shop"])] }), data: dataAccess({ enabled: false }) });
  assert.match(await paused.text(), /paused access changes/);
  await assert.rejects(paused.choose("Access to Shopify", "No access"), /can be changed/);
  let answer; const late = screen({ saved: access({ people: [own("sam", ["shop"])] }), data: new Promise((done) => { answer = done; }) });
  await late.choose("Access to Shopify", "No access");
  answer(dataAccess({ enabled: false }));
  await assert.rejects(late.click("Save"), /can be pressed/, "a choice made before the pause was known isn't sent");
  assert.match(await screen({ params: { person: "user_pat", view: "tools" } }).text(), /only another Admin can give it back/);
});

test("an invitation can give a tool read only", async () => {
  const view = screen({ params: { view: "invite" } });
  await view.type("Email", "ana@larkfield.example");
  await view.pick("Viewer");
  await view.choose("Access to Shopify", "Read only");
  await view.click("Continue");
  assert.match(await view.text(), /Tools: Shopify \(read only\)\./);
  await view.click("Send invitation");
  assert.deepEqual(view.writes()[0].tools, { all: false, allowed: ["shop"], readOnly: ["shop"], warehouseOnly: [] });
});

test("saving a team keeps its levels, preserves async-loaded data areas on unrelated edits, and tracks real dirty state", async () => {
  const calls = [];
  let resolveData;
  const saved = access({ groups: [{ groupId: "g", name: "Sales", all: false, allowed: ["shop", "ads"], readOnly: ["shop"], members: ["user_sam"] }] });
  const store = companyTabStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "list_customer_access") return saved;
    if (name === "list_access_requests") return { requests: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    if (name === "get_data_access") return new Promise((done) => { resolveData = done; });
    return {};
  });
  let commands = null;
  const view = drawn((react) => companyTabScreens(react, store, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }).CompanyView, {
    businessId: "larkfield",
    params: { team: "g" },
    registerCommands: (next) => { if (next) commands = next; },
    openExternal() {},
  });
  await view.settle();
  assert.equal(commands?.editing, false, "opening an existing team does not mark the form dirty before any edit");
  resolveData(dataAccess({ policies: [{ id: "p_g", subject: { kind: "group", groupId: "g" }, selection: { all: false, areas: ["shopify.sales"] } }] }));
  const loadedText = await view.text();
  assert.match(loadedText, /Orders/);
  assert.equal(commands?.editing, false, "async dataAccess load keeps the form clean");
  await view.choose("Access to Meta Ads", "Reports only");
  await view.settle();
  assert.equal(commands?.editing, true, "editing a tool marks the form dirty");
  await view.click("Save team");
  const sent = calls.find(([name]) => name === "set_access_group")?.[1];
  assert.deepEqual([sent.allowed, sent.readOnly, sent.warehouseOnly, "dataAccess" in sent], [["shop", "ads"], ["shop"], ["ads"], false]);

  // Explicitly choosing Company default after dataAccess loads DOES send dataAccess: { inherit: true }.
  const resetCalls = [];
  let resolveResetData;
  const resetStore = companyTabStore(async (name, args) => {
    resetCalls.push([name, args]);
    if (name === "list_customer_access") return saved;
    if (name === "list_access_requests") return { requests: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    if (name === "get_data_access") return new Promise((done) => { resolveResetData = done; });
    return {};
  });
  const resetView = drawn((react) => companyTabScreens(react, resetStore, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }).CompanyView, {
    businessId: "larkfield",
    params: { team: "g" },
    openExternal() {},
  });
  await resetView.settle();
  resolveResetData(dataAccess({ policies: [{ id: "p_g", subject: { kind: "group", groupId: "g" }, selection: { all: false, areas: ["shopify.sales"] } }] }));
  await resetView.settle();
  await resetView.pick("Company default");
  await resetView.click("Save team");
  const resetSent = resetCalls.find(([name]) => name === "set_access_group")?.[1];
  assert.deepEqual(resetSent.dataAccess, { inherit: true });

  // Empty selected areas notice on TeamForm.
  const emptyView = screen({
    saved,
    data: dataAccess({ policies: [{ id: "p_g", subject: { kind: "group", groupId: "g" }, selection: { all: false, areas: [] } }] }),
    params: { team: "g" },
  });
  assert.match(await emptyView.text(), /Nothing is picked, so this team can't read any data\./);
});

test("Company › People skips team-only empty selections, aligns Name this team guard, excludes agent seats, and clears direct grants on convert", async () => {
  const saved = access({
    memberships: [
      member("pat", { roleSlug: "business-admin", name: "Pat Doe" }),
      member("sam", { name: "Sam Lee" }),
      member("alex", { name: "Alex Kim" }),
      member("bot", { name: "Seat Bot", agent: { agentKey: "a".repeat(64), worksFor: "team", label: "Seat Bot" } }),
    ],
    people: [own("sam", ["shop"], { readOnly: ["shop"] }), own("alex", [])],
    groups: [{ groupId: "g_ops", name: "Ops", all: false, allowed: ["ads"], members: ["user_pat", "user_alex"] }],
  });
  const view = screen({ saved, params: {} });
  const listText = await view.text();
  assert.match(listText, /Teams/);
  assert.match(listText, /Ops/);
  assert.match(listText, /Only Sam Lee/);
  assert.match(listText, /Name this team/);
  assert.doesNotMatch(listText, /Only Alex Kim/, "team-only members with empty direct selection are not nameless teams");
  assert.deepEqual(
    companyNamelessTeams(saved, [{ userId: "user_sam", name: "Sam Lee" }, { userId: "user_alex", name: "Alex Kim" }]).map((t) => t.label),
    ["Only Sam Lee"],
  );

  // Guard alignment: neither team-only Alex (0 direct tools) nor all-tools Pat gets Name this team.
  assert.doesNotMatch(await screen({ saved, params: { person: "om_alex" } }).text(), /Name this team/);
  assert.doesNotMatch(await screen({ saved, params: { person: "om_alex", view: "tools" } }).text(), /Name this team/);
  assert.doesNotMatch(await screen({ saved, params: { person: "om_pat", view: "tools" } }).text(), /Name this team/);

  // Clicking the nameless team opens New team pre-filled with Sam and their selected tools, without agent seats in Members.
  const namelessRow = (await view.settle()).find((n) => n.type === "button" && JSON.stringify(n.props.children).includes("Only Sam Lee"));
  assert.ok(namelessRow, "Only Sam Lee row is clickable");
  namelessRow.props.onClick();
  const formText = await view.text();
  assert.match(formText, /Team name/);
  assert.match(formText, /Tools this team can use/);
  assert.match(formText, /Sam Lee/);
  assert.doesNotMatch(formText, /Seat Bot/);

  // Name this team from a person's tools view creates the team AND clears Sam's duplicated direct grant.
  const calls = [];
  const store = companyTabStore(async (name, args) => {
    calls.push([name, args]);
    return { list_customer_access: saved, list_access_requests: { requests: [] }, get_data_access: dataAccess(), set_access_group: { group: { groupId: "g_new", name: args.name } }, set_customer_role: {} }[name] ?? {};
  });
  const fromTools = drawn((react) => companyTabScreens(react, store, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }).CompanyView, {
    businessId: "larkfield",
    params: { person: "om_sam", view: "tools" },
    openExternal() {},
  });
  await fromTools.click("Name this team");
  const nodes = await fromTools.settle();
  const input = nodes.find((n) => n.type === "input");
  assert.ok(input, "Team name input is rendered");
  input.props.onChange({ target: { value: "Store Readers" } });
  await fromTools.click("Create team");
  const sent = calls.find(([name]) => name === "set_access_group")?.[1];
  assert.deepEqual(sent, {
    businessId: "larkfield",
    name: "Store Readers",
    all: false,
    allowed: ["shop"],
    readOnly: ["shop"],
    warehouseOnly: [],
    members: ["user_sam"],
  });
  const cleared = calls.find(([name]) => name === "set_customer_role")?.[1];
  assert.deepEqual(cleared, {
    businessId: "larkfield",
    membershipId: "om_sam",
    tools: { all: false, allowed: [], readOnly: [], warehouseOnly: [] },
  });

  // Unchecking Sam before creating the team leaves Sam's direct grant untouched.
  const uncheckedCalls = [];
  const uncheckedStore = companyTabStore(async (name, args) => {
    uncheckedCalls.push([name, args]);
    return { list_customer_access: saved, list_access_requests: { requests: [] }, get_data_access: dataAccess(), set_access_group: { group: { groupId: "g_new", name: args.name } }, set_customer_role: {} }[name] ?? {};
  });
  const uncheckedView = drawn((react) => companyTabScreens(react, uncheckedStore, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }).CompanyView, {
    businessId: "larkfield",
    params: { person: "om_sam", view: "tools" },
    openExternal() {},
  });
  await uncheckedView.click("Name this team");
  const uNodes = await uncheckedView.settle();
  uNodes.find((n) => n.type === "input").props.onChange({ target: { value: "Empty Team" } });
  await uncheckedView.click("Include Sam Lee");
  await uncheckedView.click("Create team");
  assert.equal(uncheckedCalls.some(([name]) => name === "set_customer_role"), false, "unselected member keeps their direct grant");
});

test("Agent detail copies a team preset fail-closed: drops warehouseOnly tools and caps to the Admin's own levels", async () => {
  const agentKey = "b".repeat(64);
  const saved = access({
    memberships: [
      member("pat", { roleSlug: "business-admin", name: "Pat Doe" }),
      member("bot", { name: "Sales Helper", agent: { agentKey, worksFor: "team", label: "Sales Helper" } }),
    ],
    groups: [
      { groupId: "g_sales", name: "Sales", all: false, allowed: ["shop", "ads"], readOnly: ["shop"], warehouseOnly: ["ads"], members: ["user_pat"] },
      { groupId: "g_ops", name: "Ops", all: false, allowed: ["shop", "ads"], readOnly: [], warehouseOnly: [], members: ["user_pat"] },
    ],
  });
  const calls = [];
  const store = companyTabStore(async (name, args) => {
    calls.push([name, args]);
    return { list_customer_access: saved, list_access_requests: { requests: [] }, list_agent_bindings: { bindings: [] }, set_agent_binding: {} }[name] ?? {};
  });
  const view = drawn((react) => companyTabScreens(react, store, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }).CompanyView, {
    businessId: "larkfield",
    params: { agent: agentKey },
    openExternal() {},
  });
  await view.choose("Copy a team's tools", "Sales");
  assert.match(await view.text(), /Reports-only tools aren't copied to agent seats \(Meta Ads skipped\)\./);
  await view.click("Save tools");
  const sent = calls.find(([name]) => name === "set_agent_binding")?.[1];
  assert.deepEqual(sent.tools, { all: false, allowed: ["shop"], readOnly: ["shop"] });

  // A limited Admin cannot copy team tools above their own access onto an agent seat.
  const limitedSaved = access({
    memberships: saved.memberships,
    people: [own("pat", ["shop"], { readOnly: ["shop"] })],
    groups: [
      { groupId: "g_ops", name: "Ops", all: false, allowed: ["shop", "ads"], readOnly: [], warehouseOnly: [], members: [] },
    ],
  });
  const limitedCalls = [];
  const limitedStore = companyTabStore(async (name, args) => {
    limitedCalls.push([name, args]);
    return { list_customer_access: limitedSaved, list_access_requests: { requests: [] }, list_agent_bindings: { bindings: [] }, set_agent_binding: {} }[name] ?? {};
  });
  const limitedView = drawn((react) => companyTabScreens(react, limitedStore, { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }).CompanyView, {
    businessId: "larkfield",
    params: { agent: agentKey },
    openExternal() {},
  });
  await limitedView.choose("Copy a team's tools", "Ops");
  assert.match(await limitedView.text(), /capped to your own access \(Shopify, Meta Ads\)/);
  await limitedView.click("Save tools");
  const limitedSent = limitedCalls.find(([name]) => name === "set_agent_binding")?.[1];
  assert.deepEqual(limitedSent.tools, { all: false, allowed: ["shop"], readOnly: ["shop"] });

  // Direct check for an all-tools team under a limited Admin (reports-only dropped, read-only capped).
  const tools = companyTools(limitedSaved);
  const mine = companyMyLevels(access({ people: [own("pat", ["shop", "ads"], { readOnly: ["shop"], warehouseOnly: ["ads"] })] }), "pat@larkfield.example");
  const allPreset = companyAgentTeamPreset({ all: true }, tools, mine);
  assert.deepEqual(allPreset, {
    tools: { all: false, allowed: ["shop"], readOnly: ["shop"], warehouseOnly: [] },
    skippedReportsOnly: ["Meta Ads"],
    cappedByMine: ["Shopify", "Finance uploads"],
  });
});

test("Tools › Who can use it lists Teams first, refreshes Company via onPeopleChange, and restricts financial tool levels", async () => {
  const calls = [], opened = [], synced = [];
  const saved = access({
    groups: [
      { groupId: "g_all", name: "Everyone Ops", all: true, allowed: [], members: ["user_pat"] },
      { groupId: "g_sales", name: "Sales", all: false, allowed: ["ads"], readOnly: [], warehouseOnly: [], members: ["user_sam"] },
    ],
  });
  const store = toolsTabStore(async (name, args) => {
    calls.push([name, args]);
    return {
      get_business_connections: {
        connections: [
          { id: "shop", displayName: "Shopify", connectorName: "shopify", status: "active", access: { reads: true, writes: true } },
          { id: "data-source:financial", displayName: "Finance uploads", connectorName: "financial", status: "active", access: { reads: true, writes: false } },
        ],
      },
      list_customer_access: saved,
      set_access_group: { group: { groupId: args.groupId } },
    }[name] ?? {};
  }, { onPeopleChange: (id) => { synced.push(id); } });
  const view = drawn((react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, {
    businessId: "larkfield",
    params: { tool: "shop" },
    openTab: (...args) => opened.push(args),
    openExternal() { throw new Error("opened the web"); },
  });
  const text = await view.text();
  assert.match(text, /Teams.*Everyone Ops.*Every connected tool.*Sales.*People.*Sam Lee/);
  await view.choose("Access for Sales", "Read only");
  await view.settle();
  const sent = calls.find(([name]) => name === "set_access_group")?.[1];
  assert.deepEqual(sent, {
    businessId: "larkfield",
    groupId: "g_sales",
    name: "Sales",
    all: false,
    allowed: ["ads", "shop"],
    readOnly: ["shop"],
    warehouseOnly: [],
    members: ["user_sam"],
  });
  assert.deepEqual(synced, ["larkfield"], "inline team edit triggers onPeopleChange so Company cache reloads");

  // Financial connection only offers No access and Read only (no Reports only / Read and edit).
  const finView = drawn((react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, {
    businessId: "larkfield",
    params: { tool: "data-source:financial" },
    openTab: (...args) => opened.push(args),
    openExternal() { throw new Error("opened the web"); },
  });
  const finNodes = await finView.settle();
  const finBox = finNodes.find((n) => n.props?.role === "combobox" && n.props["aria-label"] === "Access for Sales")?.props;
  assert.ok(finBox?.["aria-controls"], "financial team access dropdown is rendered");
  const from = finNodes.findIndex((n) => n.props?.id === finBox["aria-controls"] && n.props.role === "listbox");
  const finOptions = finNodes.slice(from + 1).filter((n) => n.props?.role === "option").slice(0, 4).map((n) => JSON.stringify(n.props.children));
  assert.equal(finOptions.some((o) => o.includes("No access")), true);
  assert.equal(finOptions.some((o) => o.includes("Read only")), true);
  assert.equal(finOptions.some((o) => o.includes("Reports only")), false);
  assert.equal(finOptions.some((o) => o.includes("Read and edit")), false);
});

test("Tools opens the person, not the web", async () => {
  const opened = [], store = toolsTabStore(async (name) => ({ get_business_connections: { connections: [{ id: "shop", displayName: "Shopify", connectorName: "shopify", status: "active", access: { reads: true, writes: true } }] }, list_customer_access: access() })[name] ?? {});
  const view = drawn((react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, { businessId: "larkfield", params: { tool: "shop" }, openTab: (...args) => opened.push(args), openExternal() { throw new Error("opened the web"); } });
  const row = (await view.settle()).find((n) => n.type === "button" && n.props.className === "navigation-item" && JSON.stringify(n.props.children).includes("Sam Lee"));
  assert.ok(row, "Sam is listed");
  row.props.onClick();
  assert.deepEqual(opened, [["company", { businessId: "larkfield", params: { person: "user_sam", view: "tools" } }]]);
  assert.deepEqual(companyPlace({ person: "user_sam", view: "tools" }, true), { person: "user_sam", view: "tools" });
  assert.deepEqual(companyPlace({ person: "user_sam", view: "tools" }, false), { section: "roles" });
});
