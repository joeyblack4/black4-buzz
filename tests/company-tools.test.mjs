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
const { companyTabStore, companyTabScreens, companyAccessStore, companyAccessScreens, companyTools, toolsTabStore, toolsTabScreens, companyPlace, companyToolSelection, companyToolMode, companySetLevel, companyMyLevels,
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

test("saving a group keeps its levels, and sends data areas only when they changed", async () => {
  const calls = [], saved = access({ groups: [{ groupId: "g", name: "Sales", all: false, allowed: ["shop", "ads"], readOnly: ["shop"], members: ["user_sam"] }] });
  const store = companyAccessStore(async (name, args) => { calls.push([name, args]); return { list_customer_access: saved, get_data_access: dataAccess() }[name] ?? {}; });
  await store.load("larkfield");
  const view = drawn((react) => companyAccessScreens(react, store, { manage: true, viewerEmail: "pat@larkfield.example" }).View, { businessId: "larkfield", place: { section: "access", group: "g" }, open() {}, onDraft() {} });
  await view.choose("Access to Meta Ads", "Reports only");
  await view.click("Save team");
  const sent = calls.find(([name]) => name === "set_access_group")[1];
  assert.deepEqual([sent.allowed, sent.readOnly, sent.warehouseOnly, "dataAccess" in sent], [["shop", "ads"], ["shop"], ["ads"], false]);
});

test("Company › People lists named teams and nameless selected-tool teams, excludes agent seats, and creates a team from Name this team", async () => {
  const saved = access({
    memberships: [
      member("pat", { roleSlug: "business-admin", name: "Pat Doe" }),
      member("sam", { name: "Sam Lee" }),
      member("bot", { name: "Seat Bot", agent: { agentKey: "a".repeat(64), worksFor: "team", label: "Seat Bot" } }),
    ],
    people: [own("sam", ["shop"], { readOnly: ["shop"] })],
    groups: [{ groupId: "g_ops", name: "Ops", all: false, allowed: ["ads"], members: ["user_pat"] }],
  });
  const view = screen({ saved, params: {} });
  const listText = await view.text();
  assert.match(listText, /Teams/);
  assert.match(listText, /Ops/);
  assert.match(listText, /Only Sam Lee/);
  assert.match(listText, /Name this team/);

  // Clicking the nameless team opens New team pre-filled with Sam and their selected tools, without agent seats in Members.
  const namelessRow = (await view.settle()).find((n) => n.type === "button" && JSON.stringify(n.props.children).includes("Only Sam Lee"));
  assert.ok(namelessRow, "Only Sam Lee row is clickable");
  namelessRow.props.onClick();
  const formText = await view.text();
  assert.match(formText, /Team name/);
  assert.match(formText, /Tools this team can use/);
  assert.match(formText, /Sam Lee/);
  assert.doesNotMatch(formText, /Seat Bot/);

  // Name this team from a person's tools view also pre-fills the team form and saves via set_access_group.
  const calls = [];
  const store = companyTabStore(async (name, args) => {
    calls.push([name, args]);
    return { list_customer_access: saved, list_access_requests: { requests: [] }, get_data_access: dataAccess(), set_access_group: { group: { groupId: "g_new", name: args.name } } }[name] ?? {};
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
});

test("Agent detail applies a named team preset as one tool scope via set_agent_binding", async () => {
  const agentKey = "b".repeat(64);
  const saved = access({
    memberships: [
      member("pat", { roleSlug: "business-admin", name: "Pat Doe" }),
      member("bot", { name: "Sales Helper", agent: { agentKey, worksFor: "team", label: "Sales Helper" } }),
    ],
    groups: [{ groupId: "g_sales", name: "Sales", all: false, allowed: ["shop", "ads"], readOnly: ["shop"], warehouseOnly: ["ads"], members: ["user_pat"] }],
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
  await view.click("Save tools");
  const sent = calls.find(([name]) => name === "set_agent_binding")?.[1];
  assert.deepEqual(sent.tools, { all: false, allowed: ["shop", "ads"], readOnly: ["shop", "ads"] });
});

test("Tools › Who can use it lists Teams first with inline access level updates via set_access_group", async () => {
  const calls = [], opened = [];
  const saved = access({
    groups: [
      { groupId: "g_all", name: "Everyone Ops", all: true, allowed: [], members: ["user_pat"] },
      { groupId: "g_sales", name: "Sales", all: false, allowed: ["ads"], readOnly: [], warehouseOnly: [], members: ["user_sam"] },
    ],
  });
  const store = toolsTabStore(async (name, args) => {
    calls.push([name, args]);
    return {
      get_business_connections: { connections: [{ id: "shop", displayName: "Shopify", connectorName: "shopify", status: "active", access: { reads: true, writes: true } }] },
      list_customer_access: saved,
      set_access_group: { group: { groupId: args.groupId } },
    }[name] ?? {};
  });
  const view = drawn((react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, {
    businessId: "larkfield",
    params: { tool: "shop" },
    openTab: (...args) => opened.push(args),
    openExternal() { throw new Error("opened the web"); },
  });
  const text = await view.text();
  assert.match(text, /Teams.*Everyone Ops.*Every connected tool.*Sales.*People.*Sam Lee/);
  await view.choose("Access for Sales", "Read only");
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
