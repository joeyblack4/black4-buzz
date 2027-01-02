// Tools in the workspace: what a business's connections say, and sign-ins that finish in the browser.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { toolsPermissions, toolsName, toolsAccessWords, toolsDraftCapability, toolsDraftsWithoutReview, toolsStatus, toolsGroups, toolsGoogleCards, toolsAddable, toolsConnectWay, toolsQuestion, toolsAnswer, toolsKeyPage, toolsKeyProblem, toolsWebUrl, toolsPeople, toolsProblem, toolsSettingsKind, toolsActionName, toolsModeCounts, toolsWebsite, toolsSocialActionRequiresReview, toolsSocialActionHint, toolsConnectNotice, toolsCatalogCard, toolsCardSummary, toolsReadOnlyExplanation, toolsConnectionFacts, toolsCanWrite, toolsAllowanceSummary, toolsGoogleAdsAllowance, toolsConnectionAdAccess, toolsSelectedResources, toolsScopeSummary, toolsTransportLabel, toolsConnectionCostSummary, toolsUnavailableCatalog, workspaceCall } from "../plugins/black4/plugin.js";

// The store and the screens are the workspace's own, so a copy of the plugin hands them over.
const copy = join(mkdtempSync(join(tmpdir(), "tools-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { toolsTabStore, toolsTabScreens };`);
const { toolsTabStore, toolsTabScreens } = await import(pathToFileURL(copy));

const conn = (id, over = {}) => ({ id, catalogId: `catalog-${id}`, connectorName: id, displayName: id, status: "active", connectedAccountLabel: "Larkfield",
  access: { reads: true, writes: true, updatedAt: "2026-12-01T00:00:00Z" }, lastVerifiedAt: null, authFailure: null, ...over });
/** Google as Black 4 answers it (check_ad_access): each tool's access by kind, and the Google Ads link. */
const google = (products, ads = {}) => ({ networks: [{ network: "google-ads", state: "not_connected", route: "none", selected: [], ...ads }],
  google: { connectionId: "google", products: Object.entries(products).map(([kind, over]) => ({ kind, route: null, access: "not_granted", signedInAs: null, selected: [], ...over })) } });
const refuse = (serverCode, message = serverCode) => Object.assign(new Error(message), { serverCode });
/** A store on a fake server, with timers the test runs by hand. */
function rig(answers, options = {}) {
  const calls = [], timers = [];
  const store = toolsTabStore(async (name, args) => { calls.push([name, args]); const answer = answers[name]; const value = typeof answer === "function" ? await answer(args) : answer;
    if (value instanceof Error) throw value; return value; },
  { wait: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return () => { timer.live = false; }; }, ...options });
  const run = async () => { for (const timer of timers.splice(0)) if (timer.live) timer.fn(); await new Promise((done) => setImmediate(done)); await new Promise((done) => setImmediate(done)); };
  return { store, calls, timers, run, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}
const started = { connectLink: "https://connect.example/one", externalConnectionId: "ext-1", expiresAt: new Date(Date.now() + 6e5).toISOString() };

test("a person sees and changes tools by their own permissions at this business", () => {
  const account = {
    kind: "customer",
    screens: {
      larkfield: { views: ["tools"], can: ["connections:view"] },
      other: { views: ["tools"], can: ["connections:view", "connections:manage", "users:manage"] },
    },
  };
  assert.deepEqual(toolsPermissions(account, "larkfield"), { view: true, manage: false, people: false });
  assert.deepEqual(toolsPermissions(account, "other"), { view: true, manage: true, people: true });
  assert.deepEqual(toolsPermissions(account, "elsewhere"), { view: false, manage: false, people: false });
  assert.deepEqual(toolsPermissions(null, "larkfield"), { view: false, manage: false, people: false });
  assert.equal(toolsPermissions({ kind: "staff", screens: { larkfield: { views: ["tools"], can: ["connections:manage"] } } }, "larkfield").manage, true);
  assert.deepEqual(toolsPermissions({ kind: "staff" }, "larkfield"), { view: false, manage: false, people: false });
});

test("tools read as products, with what needs a person first", () => {
  assert.equal(toolsName("Klaviyo (MCP)"), "Klaviyo");
  assert.equal(toolsName("Meta Ads REST"), "Meta Ads");
  assert.equal(toolsName("Intercom (REST API)"), "Intercom");
  assert.equal(toolsName("Facebook + Instagram Organic"), "Facebook + Instagram");
  assert.equal(toolsName("X Organic Social"), "X");
  assert.equal(toolsAccessWords(null), "Paused");
  assert.equal(toolsAccessWords({ reads: true, writes: false }), "Read only");
  assert.equal(toolsStatus(conn("a", { authFailure: { detectedAt: "x", detail: "expired" } })), "attention", "a failed sign-in shows even while marked active");
  const marketing = conn("g", { catalogId: "catalog-google-marketing", connectorName: "google-marketing" });
  const groups = toolsGroups([conn("zoho"), conn("ahrefs"), conn("shopify", { status: "warning" }), conn("old", { status: "disconnected" }), conn("x", { status: "archived" }), marketing], { google: google({ ga4_property: { route: "own", selected: [{ id: "1" }] } }) });
  assert.deepEqual(Object.values(groups).map((list) => list.map((c) => c.id)), [["shopify"], ["ahrefs", "zoho"], ["old"]]);
  assert.equal(toolsGroups([marketing], { google: null }).active.length, 1, "with no Google tools to show, the connection still does");
  assert.equal(toolsGroups([{ ...marketing, status: "warning" }], { google: google({ ga4_property: { route: "own" } }) }).attention.length, 1, "a connection that needs something itself keeps its row");
});

test("each Google tool says whose access reads it, or what it waits for", () => {
  const cards = Object.fromEntries(toolsGoogleCards(google({
    ga4_property: { route: "own", signedInAs: "maria@larkfield.example", selected: [{ id: "300100200", name: "Store" }] },
    gsc_site: { route: null, selected: [{ id: "sc-domain:larkfield.example" }] },
    gtm_container: { route: "agency", access: "access_removed", selected: [{ id: "GTM-1" }] },
  }, { state: "live", route: "agency", selected: [{ id: "9000000002", route: "agency" }] })).map((card) => [card.tool, card]));
  assert.deepEqual([cards.analytics.status, cards.analytics.who, cards.analytics.summary, cards.analytics.own], ["active", "Signed in as maria@larkfield.example", "1 property: Store", true]);
  assert.deepEqual([cards.searchConsole.status, cards.searchConsole.broken, cards.searchConsole.summary], ["attention", false, "Nobody has signed in yet"], "chosen, but nobody opens it");
  assert.equal(cards.searchConsole.chosen[0].name, "larkfield.example");
  assert.deepEqual([cards.tagManager.status, cards.tagManager.broken], ["attention", true]);
  assert.deepEqual([cards.ads.status, cards.ads.who, cards.ads.connectionId], ["active", "Linked to Black 4", "google"]);
  assert.deepEqual(toolsGoogleCards(google({})).map((card) => card.status), ["none", "none", "none", "none"], "a business without Google has nothing to fix");
  assert.deepEqual(toolsGoogleCards(null).map((card) => card.status), ["none", "none", "none", "none"]);
  const ads = (network) => toolsGoogleCards(google({}, network)).at(-1);
  const two = [{ id: "1", route: "agency" }, { id: "2", route: "own_sign_in" }];
  assert.deepEqual([ads({ selected: two }).status, ads({ selected: two }).who], ["attention", "1 of 2 accounts linked to Black 4"]);
  assert.equal(ads({ state: "removed", selected: two }).broken, true);
  assert.deepEqual([ads({ route: "own_sign_in", selected: [two[1]] }).status, ads({ route: "own_sign_in", selected: [two[1]] }).who], ["active", "On an earlier sign-in"]);
  assert.equal(ads({ route: "link_pending", selected: [{ id: "1", route: "link_pending" }] }).who, "Waiting for your OK in Google Ads");
});

test("one Google tool is signed in on its own, and an account that doesn't open it says so", async () => {
  let answer = google({ gsc_site: { route: null, selected: [] } });
  const finish = async () => {
    const r = rig({ start_connection: started, finalize_connection: { connection: { id: "google" } }, get_business_connections: { connections: [] }, check_ad_access: () => answer });
    const result = await r.store.connectGoogle("larkfield", { tool: "searchConsole", label: "Search Console" });
    assert.equal(result.value, "https://connect.example/one");
    assert.deepEqual(r.named("start_connection"), [{ businessId: "larkfield", catalogId: "catalog-google-marketing", googleServices: ["searchConsole"] }]);
    await r.run(); await r.run();
    assert.deepEqual(r.named("finalize_connection"), [{ businessId: "larkfield", catalogId: "catalog-google-marketing", externalConnectionId: "ext-1" }]);
    assert.equal(r.store.stateOf("larkfield").signIn, null);
    return r.store.stateOf("larkfield").notice;
  };
  const refused = await finish();
  assert.equal(refused.tone, "problem");
  assert.match(refused.text, /doesn't open Search Console, or its box wasn't ticked/);
  answer = google({ gsc_site: { route: "own", selected: [] } });
  assert.deepEqual(await finish(), { tone: "done", text: "Signed in to Search Console." });
  answer = new Error("Black 4 is busy.");
  assert.equal((await finish()).tone, "done", "a read that failed says nothing about the sign-in");
});

test("only tools that can be connected are offered, and keys are never typed into Buzz", () => {
  const entry = (id, over = {}) => ({ catalogId: `catalog-${id}`, name: id, displayName: id, category: "crm", authType: "oauth2", status: "active", providerConfigured: true, credentialEntry: false, ...over });
  const offered = toolsAddable([entry("hubspot"), entry("shopify"), entry("figma", { providerConfigured: false }), entry("later", { status: "planned" }),
    entry("google-marketing"), entry("sharepoint", { authType: "service-account" }), entry("posthog", { authType: "api_key", credentialEntry: true }), entry("salesforce")],
  [conn("shopify"), conn("salesforce"), conn("hubspot", { status: "disconnected" })]);
  assert.deepEqual(offered.map((tool) => [tool.name, tool.way, tool.another]), [["hubspot", "signin", false], ["posthog", "key", false], ["salesforce", "signin", true]]);
  assert.equal(toolsConnectWay({ catalogId: "catalog-ahrefs", authType: "api_key" }), "key");
  assert.equal(toolsWebUrl("lark field", "catalog-posthog"), "https://app.black4.ai/integrations?businessId=lark+field&connect=catalog-posthog");
});

test("who can use a tool is the most their own setting or a group gives them", () => {
  const member = (id, over = {}) => ({ workosUserId: id, email: `${id}@larkfield.example`, name: null, status: "active", ...over });
  const people = toolsPeople({ memberships: [member("all"), member("none"), member("group"), member("reports"), member("gone", { status: "inactive" }), member("bot", { agent: {} })],
    toolAccess: { people: [{ workosUserId: "none", all: false, allowed: [] }, { workosUserId: "group", all: false, allowed: [] }, { workosUserId: "reports", all: true, allowed: [], warehouseOnly: ["shopify"] }],
      groups: [{ members: ["group"], all: false, allowed: ["shopify"], readOnly: ["shopify"] }] } }, "shopify");
  assert.deepEqual(people.map((p) => [p.id, p.words]), [["all", "Read and edit"], ["group", "Read only"], ["reports", "Reports only"], ["none", "No access"]]);
  assert.equal(toolsPeople({ memberships: [] }, "shopify"), null, "unreadable access is never shown as no access");
});

test("a sign-in is checked until it is done, and only 'not yet' is asked again by itself", async () => {
  let answer = refuse("connect_session_pending");
  const { store, run, named } = rig({ start_connection: started, finalize_connection: () => answer, get_business_connections: { connections: [conn("shopify")] } });
  const opened = await store.connect("larkfield", { catalogId: "catalog-shopify", connectionId: "shopify", label: "Shopify" });
  assert.equal(opened.value, "https://connect.example/one");
  assert.deepEqual(named("start_connection"), [{ businessId: "larkfield", catalogId: "catalog-shopify" }], "only account-bound tools name the connection");
  await run(); await run();
  assert.equal(named("finalize_connection").length, 2);
  assert.ok(store.stateOf("larkfield").signIn);
  answer = { connection: { id: "shopify" } };
  await run();
  assert.equal(store.stateOf("larkfield").signIn, null);
  assert.equal(store.stateOf("larkfield").notice.text, "Shopify is connected.");
  await run();
  assert.equal(named("finalize_connection").length, 3, "a finished sign-in is never finalized again");
});

test("an unclear answer waits for the person instead of repeating the change", async () => {
  const { store, run, named } = rig({ start_connection: started, finalize_connection: Object.assign(new Error("gone"), { code: "offline" }), get_business_connections: { connections: [] } });
  await store.connect("larkfield", { catalogId: "catalog-hubspot", label: "HubSpot" });
  await run(); await run(); await run();
  assert.equal(named("finalize_connection").length, 1);
  assert.match(store.stateOf("larkfield").signIn.problem, /couldn't confirm/);
  await store.check("larkfield");
  assert.equal(named("finalize_connection").length, 2, "Check now asks again");
});

test("cancelling or an expired link ends the wait", async () => {
  let clock = 0;
  const { store, run, named } = rig({ start_connection: { ...started, expiresAt: new Date(1000).toISOString() }, finalize_connection: refuse("connect_session_pending"), get_business_connections: { connections: [] } }, { now: () => clock });
  await store.connect("larkfield", { catalogId: "catalog-hubspot", label: "HubSpot" });
  store.cancelSignIn("larkfield");
  await run();
  assert.equal(named("finalize_connection").length, 0);
  await store.connect("larkfield", { catalogId: "catalog-hubspot", label: "HubSpot" });
  clock = 2000;
  await run();
  assert.equal(named("finalize_connection").length, 0);
  assert.match(store.stateOf("larkfield").notice.text, /expired/);
});

test("a sign-in under way carries on after the session refreshes", async () => {
  const pending = new Map(), answers = { start_connection: started, finalize_connection: { connection: { id: "hubspot" } }, get_business_connections: { connections: [] }, check_ad_access: { networks: [], google: { connectionId: null, products: [] } } };
  const first = rig(answers, { pending });
  await first.store.connect("larkfield", { catalogId: "catalog-hubspot", label: "HubSpot" });
  const next = rig(answers, { pending });
  await next.store.load("larkfield", { manage: true });
  await next.run(); await first.run();
  assert.deepEqual([first, next].map((r) => r.named("finalize_connection").length), [0, 1], "one store finishes it, once");
  assert.equal(pending.size, 0);
});

test("access changes name the version read, and one change runs at a time", async () => {
  let release;
  const { store, named } = rig({ set_connection_access: () => new Promise((done) => { release = done; }), disable_connection: {}, get_business_connections: { connections: [conn("shopify", { access: { reads: true, writes: false, updatedAt: "later" } })] } });
  const change = store.setAccess("larkfield", conn("shopify"), { reads: true, writes: false });
  assert.equal((await store.disconnect("larkfield", conn("shopify"))).ok, false);
  await new Promise((done) => setImmediate(done));
  release({});
  await change;
  assert.deepEqual(named("set_connection_access"), [{ businessId: "larkfield", connectionId: "shopify", reads: true, writes: false, expectedUpdatedAt: "2026-12-01T00:00:00Z" }]);
  assert.equal(named("disable_connection").length, 0);
  assert.equal(store.stateOf("larkfield").connections[0].access.writes, false, "the screen shows what was saved");
});

test("a page that isn't secure is never opened", async () => {
  const { store } = rig({ start_connection: { ...started, connectLink: "javascript:alert(1)" } });
  const result = await store.connect("larkfield", { catalogId: "catalog-hubspot", label: "HubSpot" });
  assert.equal(result.ok, false);
  assert.equal(store.stateOf("larkfield").signIn, null);
});

test("tool changes stay on this business and say a person made them", async () => {
  const calls = [], current = { current: { businessId: "larkfield" }, account: { name: "Pat Doe" }, staff: false };
  const call = workspaceCall({ valid: () => true }, current, async (name, args) => { calls.push([name, args]); return { connectors: [] }; });
  await assert.rejects(call("disable_connection", { businessId: "other", connectionId: "c" }), /Business changed/);
  await call("disable_connection", { businessId: "larkfield", connectionId: "c" });
  assert.deepEqual(calls[0][1], { businessId: "larkfield", connectionId: "c", agent: "Black 4 in Buzz", model: "Manual edit (no AI)", requestedBy: "Pat Doe" });
  await assert.rejects(call("list_integration_catalog", { businessId: "other" }), /Business changed/);
  await assert.rejects(call("list_integration_catalog", { anything: 1 }), /Business changed/);
  await call("list_integration_catalog", { businessId: "larkfield", anything: 1 });
  assert.deepEqual(calls[1], ["list_integration_catalog", { businessId: "larkfield" }]);
  assert.match(toolsProblem(refuse("connection_access_denied")), /Ask an admin/);
});

test("Jira, Prismic and Salesforce ask their one question before the sign-in opens", () => {
  assert.equal(toolsConnectWay({ catalogId: "catalog-jira", authType: "oauth2" }), "signin");
  assert.equal(toolsConnectWay({ catalogId: "catalog-prismic-mcp", authType: "oauth2", credentialEntry: true }), "signin");
  assert.equal(toolsConnectWay({ catalogId: "catalog-x-social", authType: "oauth2" }), "signin");
  assert.equal(toolsQuestion("catalog-hubspot"), null);
  const jira = (text) => toolsAnswer("catalog-jira", text).value;
  for (const typed of ["larkfield", " Larkfield.atlassian.net ", "https://larkfield.atlassian.net/jira/projects?x=1"]) assert.equal(jira(typed), "https://larkfield.atlassian.net", typed);
  for (const wrong of ["larkfield.example", "https://larkfield.atlassian.net.example", "http://larkfield.atlassian.net", "two words"]) assert.equal(jira(wrong), null, wrong);
  const prismic = (text) => toolsAnswer("catalog-prismic-mcp", text).value;
  for (const typed of ["larkfield-store", "https://larkfield-store.prismic.io/builder", "larkfield-store.cdn.prismic.io"]) assert.equal(prismic(typed), "larkfield-store", typed);
  assert.equal(prismic("larkfield.example"), null);
  assert.equal(toolsAnswer("catalog-salesforce", "sandbox").value, "sandbox");
  assert.equal(toolsAnswer("catalog-salesforce", "staging").value, null);
  assert.deepEqual(toolsAnswer("catalog-jira", "  "), { value: null, problem: null }, "nothing typed yet is not a mistake");
  assert.match(toolsAnswer("catalog-jira", "larkfield.example").problem, /atlassian\.net/);
});

test("the answer goes with the call that takes it, and is still there after Buzz makes a new store", async () => {
  const pending = new Map();
  const answers = { start_connection: started, finalize_connection: refuse("connect_session_pending"), get_business_connections: { connections: [] }, check_ad_access: { networks: [], google: { connectionId: null, products: [] } } };
  const first = rig(answers, { pending });
  await first.store.connect("larkfield", { catalogId: "catalog-jira", label: "Jira", answer: "https://larkfield.atlassian.net" });
  assert.deepEqual(first.named("start_connection"), [{ businessId: "larkfield", catalogId: "catalog-jira" }]);
  first.store.dispose();
  const second = rig({ ...answers, finalize_connection: { connection: { id: "c1" } } }, { pending });
  await second.store.load("larkfield", { manage: true });
  await second.run();
  assert.deepEqual(second.named("finalize_connection"), [{ businessId: "larkfield", catalogId: "catalog-jira", externalConnectionId: "ext-1", jiraSiteUrl: "https://larkfield.atlassian.net" }]);

  const force = rig({ ...answers, finalize_connection: { connection: { id: "c2" } } });
  await force.store.connect("larkfield", { catalogId: "catalog-salesforce", label: "Salesforce", answer: "sandbox" });
  await force.run();
  assert.equal(force.named("start_connection")[0].salesforceEnvironment, "sandbox");
  assert.equal("salesforceEnvironment" in force.named("finalize_connection")[0], false);
  assert.equal("salesforceAuthFlow" in force.named("start_connection")[0], false, "not said unless it was asked");
  const app = rig(answers);
  await app.store.connect("larkfield", { catalogId: "catalog-salesforce", label: "Salesforce", answer: "production", worksAs: "client_credentials" });
  assert.deepEqual(app.named("start_connection"), [{ businessId: "larkfield", catalogId: "catalog-salesforce", salesforceEnvironment: "production", salesforceAuthFlow: "client_credentials" }]);
  const { setup } = toolsQuestion("catalog-salesforce");
  assert.match(setup("client_credentials").steps.join(" "), /Client Credentials Flow.*Run As/);
  assert.match(setup("browser").steps.join(" "), /refresh_token/);
  const again = rig(answers);
  await again.store.connect("larkfield", { catalogId: "catalog-jira", connectionId: "c1", label: "Jira" });
  await again.run();
  assert.equal("jiraSiteUrl" in again.named("finalize_connection")[0], false, "a reconnect keeps its own site");
});

// ---- A key typed here ----
// Short on purpose: a made-up value no secret scan can read as a credential.
const KEY = "tok-fake1";
const form = { fields: [{ key: "apiKey", label: "API key", secret: true }] };
const working = { connection: { id: "c1", status: "active" } };
const keyRig = (toolKey, answers = {}) => rig({ get_business_connections: { connections: [] }, ...answers }, { toolKey });
/** Everything the store holds for a business, as text, so a test can look for a key in it. */
const held = (state) => JSON.stringify(state, (_, value) => value instanceof Map ? [...value] : value instanceof Error ? value.message : value);

test("a key goes to the one call that takes it, and is in no tool call and no state", async () => {
  const asked = [];
  const { store, calls } = keyRig(async (businessId, catalogId, input) => { asked.push([businessId, catalogId, input]); return input.values ? working : form; });
  await store.loadKeyForm("larkfield", "catalog-posthog");
  assert.deepEqual(store.keyForm("larkfield", "catalog-posthog").fields, form.fields);
  assert.deepEqual(await store.saveKey("larkfield", { catalogId: "catalog-posthog", label: "PostHog" }, { apiKey: KEY }), { ok: true, connectionId: "c1" });
  assert.deepEqual(asked.at(-1), ["larkfield", "catalog-posthog", { connectionId: undefined, values: { apiKey: KEY } }]);
  assert.equal(store.stateOf("larkfield").notice.text, "PostHog is connected.");
  assert.equal(JSON.stringify(calls).includes(KEY), false);
  assert.equal(held(store.stateOf("larkfield")).includes(KEY), false);
  assert.equal(store.keyForm("larkfield", "catalog-posthog"), null, "the next key asks for its form again");
});

test("a key that didn't work says so, with the fix the tool's setup names, and never reads as connected", async () => {
  const setup = { errorHints: [{ match: "invalid_client", fix: "Add a new secret." }] };
  const refused = keyRig(async () => { throw refuse("key_not_saved", "The tool refused it (invalid_client)."); });
  assert.deepEqual(await refused.store.saveKey("larkfield", { catalogId: "catalog-posthog", label: "PostHog", setup }, { apiKey: KEY }), { ok: false, problem: "The tool refused it (invalid_client). Add a new secret." });
  const warned = keyRig(async () => ({ connection: { id: "c1", status: "warning" } }));
  const answer = await warned.store.saveKey("larkfield", { catalogId: "catalog-posthog", label: "PostHog" }, { apiKey: KEY });
  assert.equal(answer.ok, false);
  assert.match(answer.problem, /didn't accept this/);
  assert.equal(warned.store.stateOf("larkfield").notice, null);
  assert.equal(warned.named("get_business_connections").length, 1, "the tool it left behind shows in the list");
  const odd = keyRig(async () => ({}));
  assert.equal((await odd.store.saveKey("larkfield", { catalogId: "catalog-posthog", label: "PostHog" }, { apiKey: KEY })).ok, false, "an answer without a connection is not a success");
});

test("an older Black 4 that has no form sends the person to its web page", async () => {
  const { store } = keyRig(async () => { throw Object.assign(new Error("Add this one in your browser for now."), { code: "unavailable" }); });
  await store.loadKeyForm("larkfield", "catalog-posthog");
  assert.equal(store.keyForm("larkfield", "catalog-posthog").browser, true);
  assert.equal(toolsTabStore(async () => ({})).canTakeKeys, false);
});

test("the page where a key is made opens only once its address is known", () => {
  assert.equal(toolsKeyPage({ createUrl: "https://app.example.com/keys" }), "https://app.example.com/keys");
  const site = { createUrl: "https://{siteBaseUrl}/wp-admin/profile.php" };
  assert.equal(toolsKeyPage(site, {}), null);
  assert.equal(toolsKeyPage(site, { siteBaseUrl: "https://larkfield.example/" }), "https://larkfield.example/wp-admin/profile.php");
  for (const wrong of ["larkfield.example/x", "a b", "evil.example@larkfield.example", "javascript:alert(1)"]) assert.equal(toolsKeyPage(site, { siteBaseUrl: wrong }), null, wrong);
  assert.equal(toolsKeyPage({ createUrl: "http://app.example.com" }), null);
  assert.equal(toolsKeyPage(undefined), null);
  assert.equal(toolsKeyProblem(undefined, " No. "), "No.");
});

// ---- A tool's own settings ----
const meta = (over = {}) => ({ businessId: "larkfield", connectionId: "meta", canChange: true, websites: null, gitlab: null,
  social: { version: "v1", oneAccount: false, canTurnBackOn: false, actions: [{ action: "publish", label: "Publish", mode: "automatic", locked: null }], accounts: [] }, ...over });

test("only social tools, Ahrefs and GitLab have settings of their own", () => {
  assert.deepEqual(["meta-social", "x-ads", "ahrefs", "gitlab", "shopify"].map((connectorName) => toolsSettingsKind({ connectorName })), ["social", "social", "websites", "groups", null]);
  assert.equal(toolsActionName({ action: "brand_new", label: "Pin posts" }), "Pin posts", "a kind of act this build doesn't know still has a name");
  assert.deepEqual(toolsModeCounts([{ mode: "automatic" }, { mode: "disabled" }, { mode: "automatic" }]).map((m) => [m.label, m.count]), [["Allowed", 2], ["Never", 1]]);
});

test("a website is taken as typed, pasted or repeated", () => {
  const held = [{ url: "https://www.larkfield.example" }];
  assert.equal(toolsWebsite(" Shop.Larkfield.example/about?x=1 ", held).value, "https://shop.larkfield.example");
  assert.match(toolsWebsite("http://larkfield.example/", held).problem, /already here/);
  assert.match(toolsWebsite("our shop", held).problem, /web address/);
  assert.deepEqual(toolsWebsite("  ", held), { value: null, problem: null });
});

test("a saved setting shows what Black 4 answered; a refused one shows what is true now, beside it", async () => {
  let reads = 0, refusal = null;
  const { store, named } = rig({ get_tool_settings: () => { reads += 1; return meta({ social: { ...meta().social, version: `read-${reads}` } }); },
    save_tool_settings: () => refusal ?? meta({ social: { ...meta().social, version: "saved" } }) });
  const state = store.stateOf("larkfield"), connection = conn("meta", { connectorName: "meta-social" }), change = { social: { version: "read-1", actions: [{ action: "publish", mode: "approval_required" }] } };
  await store.loadSettings("larkfield", "meta"); await store.loadSettings("larkfield", "meta");
  assert.equal(reads, 1, "read once until something changes");
  assert.deepEqual(await store.saveSettings("larkfield", connection, change, "publish"), { ok: true });
  assert.deepEqual(named("save_tool_settings"), [{ businessId: "larkfield", connectionId: "meta", ...change }]);
  assert.equal(state.settings.get("meta").value.social.version, "saved");
  refusal = refuse("stale_social_configuration", "Social configuration changed since it was loaded.");
  const refused = await store.saveSettings("larkfield", connection, change, "publish");
  assert.match(refused.problem, /Someone changed this/);
  assert.equal(state.settings.get("meta").value.social.version, "read-2");
  assert.equal(state.notice, null);
  refusal = refuse("stale_tracked_sites", "Someone else changed these websites just now.");
  assert.match((await store.saveSettings("larkfield", connection, { websites: [{ url: "https://a.example" }], websitesSeen: [] }, "add")).problem, /Someone changed this/);
  refusal = {};
  assert.equal((await store.saveSettings("larkfield", connection, change, "publish")).ok, false, "an answer that isn't the settings is not a save");
});

test("checking a connection reads its settings again, since a check finds accounts", async () => {
  let reads = 0;
  const { store } = rig({ get_tool_settings: () => { reads += 1; return meta(); }, verify_connection: { status: "active" }, get_business_connections: { connections: [conn("meta")] } });
  await store.verify("larkfield", conn("meta")); assert.equal(reads, 0, "not for a tool nobody opened");
  await store.loadSettings("larkfield", "meta"); await store.verify("larkfield", conn("meta")); assert.equal(reads, 2);
});

test("a new social account says agents can already use it; a reconnect or a read-only one doesn't", async () => {
  const added = (access, connectorName = "x-social") => ({ connection: conn("x1", { connectorName, access }) });
  const finish = async (answer, connectionId) => {
    const { store, run, named } = rig({ start_connection: started, finalize_connection: answer, get_business_connections: { connections: [] } });
    await store.connect("larkfield", { catalogId: "catalog-x-social", connectionId, label: "X" }); await run();
    return { choose: store.stateOf("larkfield").notice.choose, started: named("start_connection")[0] };
  };
  const writes = { reads: true, writes: true };
  const fresh = await finish(added(writes));
  assert.equal(fresh.choose, true);
  assert.deepEqual(fresh.started, { businessId: "larkfield", catalogId: "catalog-x-social" }, "a new account names no connection");
  const again = await finish(added(writes), "x1");
  assert.equal(again.choose, false); assert.equal(again.started.connectionId, "x1");
  assert.equal((await finish(added({ reads: true, writes: false }))).choose, false);
  assert.equal((await finish(added(writes, "shopify"))).choose, false);
});

test("draft-capable tools default to draftsWithoutReview on, save toggle flips, and inspect actions live", async () => {
  const hs = conn("hs-1", { connectorName: "hubspot", displayName: "HubSpot" });
  const ahrefs = conn("ah-1", { connectorName: "ahrefs", displayName: "Ahrefs", access: { reads: true, writes: false, updatedAt: "2026-12-01T00:00:00Z" } });
  assert.equal(toolsDraftCapability(hs)?.supported, true);
  assert.equal(toolsDraftsWithoutReview(hs), true);
  assert.equal(toolsDraftsWithoutReview({ ...hs, access: { ...hs.access, draftsWithoutReview: false } }), false);
  assert.equal(toolsDraftCapability(ahrefs), null);
  assert.equal(toolsDraftsWithoutReview(ahrefs), false);

  const inspection = {
    connectionId: "hs-1", businessId: "larkfield", connectorName: "hubspot", displayName: "HubSpot",
    supported: true, writesEnabled: true, draftsWithoutReview: false, active: false,
    summary: "OFF workflows, email drafts, and CMS page or blog drafts",
    publishNote: "Publishing stays Review-gated.", whyTooltip: "Creates drafts only.",
    verifiedDraftActions: [{ id: "hs-flow", label: "Create OFF workflow", kind: "rest", method: "POST", target: "/automation/v4/flows", constraint: "isEnabled: false" }],
    inspectedSource: "connector_hub_policy", inspectedAt: "2026-12-18T00:00:00Z", liveProbeAttempted: false,
    candidateDraftActions: [], liveWriteActions: [], readOnlyActionsCount: 2,
  };
  const { store, named } = rig({
    set_connection_access: {},
    get_business_connections: { connections: [{ ...hs, access: { reads: true, writes: true, draftsWithoutReview: false, updatedAt: "later" } }] },
    inspect_connection_drafts: { inspection },
  });
  await store.setAccess("larkfield", hs, { reads: true, writes: true, draftsWithoutReview: false });
  assert.deepEqual(named("set_connection_access"), [{
    businessId: "larkfield", connectionId: "hs-1", reads: true, writes: true, draftsWithoutReview: false, expectedUpdatedAt: "2026-12-01T00:00:00Z",
  }]);
  await store.inspectDrafts("larkfield", "hs-1");
  assert.deepEqual(named("inspect_connection_drafts"), [{ businessId: "larkfield", connectionId: "hs-1", live: true }]);
  assert.equal(store.stateOf("larkfield").drafts.get("hs-1")?.value?.verifiedDraftActions?.length, 1);
});

// ---- 3e: Canonical Look / Draft / Publish cards, honest social/read-only UX & out-of-order sign-ins ----

test("3e: toolsCardSummary normalizes Look / Draft / Publish, fails closed on unknown kinds, and never computes outcome labels", () => {
  assert.equal(toolsCardSummary(conn("legacy")), null, "older servers without toolCard degrade cleanly");
  const card = {
    what: "Create and publish campaigns.",
    actions: [
      { id: "read", name: "Read metrics", kind: "look" },
      { id: "draft-1", name: "Create paused draft", kind: "draft", money: true, blocked: true },
      { id: "pub-1", name: "Publish live", kind: "publish" },
      { id: "weird", name: "Future action", kind: "unexpected_kind" },
    ],
  };
  const summary = toolsCardSummary({ toolCard: card });
  assert.equal(summary.what, "Create and publish campaigns.");
  assert.deepEqual(summary.counts, { look: 1, draft: 1, publish: 2, total: 4 });
  assert.equal(summary.hasMoney, true);
  assert.equal(summary.readOnly, false);
  assert.deepEqual(summary.buckets.map((b) => b.title), ["Look", "Draft", "Publish"]);
  for (const bucket of summary.buckets) {
    assert.equal("effective" in bucket, false, "Tools card never computes Allowed/Ask first/Paused locally");
    assert.doesNotMatch(bucket.subtitle, /no yes needed|one review each|ask first|allowed|paused/i);
  }

  const lookOnly = conn("meadow-ro", {
    connectorName: "meadow-ro",
    displayName: "Meadow Analytics",
    toolCard: { what: "Read-only reporting.", actions: [{ id: "r1", name: "Read reports", kind: "look" }] },
  });
  assert.equal(toolsCardSummary(lookOnly).readOnly, true);
  assert.equal(toolsCardSummary(lookOnly).summaryLine, "Look only");
  assert.equal(toolsCanWrite(lookOnly), false, "verified Look-only tool cards are read only");
  assert.match(toolsReadOnlyExplanation(lookOnly), /Edit access can only look things up/);
});

test("3e: expanded Tools card never promises an outcome for Higgsfield, ClickUp, or YouTube with reading off", async () => {
  const higgsfield = conn("hf-1", {
    connectorName: "higgsfield",
    displayName: "Higgsfield",
    access: { reads: true, writes: true, draftsWithoutReview: true, updatedAt: "2026-12-31T00:00:00Z" },
  });
  const clickup = conn("cu-1", {
    connectorName: "clickup",
    displayName: "ClickUp",
    access: { reads: true, writes: true, draftsWithoutReview: true, updatedAt: "2026-12-31T00:00:00Z" },
  });
  const youtube = conn("yt-off", {
    connectorName: "youtube",
    displayName: "YouTube",
    access: { reads: true, writes: true, updatedAt: "2026-12-31T00:00:00Z" },
  });
  const catalog = [
    {
      catalogId: "catalog-higgsfield",
      name: "higgsfield",
      displayName: "Higgsfield",
      toolCard: {
        what: "Generate images and videos.",
        actions: [{ id: "generate_image", name: "generate_image", kind: "draft", money: true }],
      },
    },
    {
      catalogId: "catalog-clickup",
      name: "clickup",
      displayName: "ClickUp",
      toolCard: {
        what: "Manage tasks and lists.",
        actions: [{ id: "clickup_create_task", name: "clickup_create_task", kind: "publish" }],
      },
    },
    {
      catalogId: "catalog-youtube",
      name: "youtube",
      displayName: "YouTube",
      toolCard: {
        what: "YouTube channel and videos.",
        actions: [
          { id: "read", name: "Inspect and measure organic", kind: "look" },
          { id: "publish", name: "Publish", kind: "publish" },
        ],
      },
    },
  ];
  const { store } = rig({
    get_business_connections: { connections: [higgsfield, clickup, youtube] },
    list_integration_catalog: { connectors: catalog },
    list_customer_access: { memberships: [], toolAccess: { people: [], groups: [] } },
    get_tool_settings: () => meta({
      connectionId: "yt-off",
      social: {
        version: "v2",
        oneAccount: false,
        canTurnBackOn: true,
        actions: [
          { action: "read", label: "Read", mode: "disabled", locked: null },
          { action: "ads_read", label: "Ads read", mode: "approval_required", locked: null },
          { action: "publish", label: "Publish", mode: "automatic", locked: null },
        ],
        accounts: [],
      },
    }),
    check_ad_access: google({}, { state: "not_connected", route: "none", selected: [] }),
  });
  await store.load("meadowlark", { manage: true });
  await store.loadCatalog("meadowlark");
  await store.loadSettings("meadowlark", "yt-off");

  const cardAndFullTextOf = async (toolId) => {
    const view = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, {
      businessId: "meadowlark",
      params: { tool: toolId },
      compact: true,
      openExternal: () => {},
    });
    await view.expand("Look, Draft, and Publish");
    const text = await view.text();
    const start = text.indexOf("Look, Draft, and Publish");
    assert.ok(start >= 0, `${toolId}: Look, Draft, and Publish section rendered`);
    const end = text.indexOf("What agents can do", start);
    return { full: text, card: end > start ? text.slice(start, end) : text.slice(start) };
  };

  const forbidden = /\b(?:Allowed|Ask first|Ask first today|No yes needed|One Review each|Still asks for a Review today)\b|(?:\bPaused\b)/i;

  const { card: hfCard } = await cardAndFullTextOf("hf-1");
  assert.match(hfCard, /generate_image/);
  assert.match(hfCard, /Draft/);
  assert.match(hfCard, /Spends credits or money/);
  assert.doesNotMatch(hfCard, forbidden, "Higgsfield generate_image must not promise Allowed or Ask first");

  const { card: cuCard } = await cardAndFullTextOf("cu-1");
  assert.match(cuCard, /clickup_create_task/);
  assert.match(cuCard, /Publish/);
  assert.doesNotMatch(cuCard, forbidden, "ClickUp clickup_create_task must not promise Ask first or One Review each");

  const { card: ytCard, full: ytFull } = await cardAndFullTextOf("yt-off");
  assert.match(ytCard, /Inspect and measure organic/);
  assert.match(ytCard, /Look/);
  assert.doesNotMatch(ytCard, forbidden, "YouTube with reading off must not promise Allowed or No yes needed");
  assert.match(ytFull, /Blocked while set to Ask first — reads cannot run through Reviews/, "ads_read saved as approval_required explains server refusal");
  assert.doesNotMatch(ytFull, /runs without a Review/i);
});

test("3e: YouTube/social connect notice and Allowed hints agree with the live Review gate and surface missing scopes", async () => {
  const youtubeCard = {
    what: "YouTube channel and videos",
    actions: [
      { id: "read", name: "Inspect and measure organic", kind: "look" },
      { id: "publish", name: "Publish", kind: "publish" },
    ],
  };
  const ytNotice = toolsConnectNotice(
    { label: "YouTube" },
    conn("yt-1", { connectorName: "youtube", displayName: "YouTube", toolCard: youtubeCard, access: { reads: true, writes: true } }),
  );
  assert.equal(ytNotice.tone, "done");
  assert.equal(ytNotice.choose, true);
  assert.match(ytNotice.detail, /still asks in Reviews first/i);
  assert.doesNotMatch(ytNotice.detail, /already post/i);

  const missingScope = toolsConnectNotice(
    { label: "YouTube" },
    conn("yt-2", { connectorName: "youtube", scopeStatus: { status: "missing_scope" }, access: { reads: true, writes: true } }),
  );
  assert.equal(missingScope.tone, "problem");
  assert.equal(missingScope.missingScope, true);
  assert.equal(missingScope.choose, false);
  assert.match(missingScope.text, /some permissions weren't granted/i);

  assert.equal(toolsSocialActionRequiresReview("read"), false);
  assert.equal(toolsSocialActionRequiresReview("ads_read"), false);
  assert.equal(toolsSocialActionRequiresReview("publish"), true);
  assert.match(toolsSocialActionHint({ action: "publish", mode: "automatic", locked: null }), /live changes still ask in Reviews first/i);
  assert.match(toolsSocialActionHint({ action: "publish", mode: "disabled", locked: null }), /even an approved Review cannot run/i);
  assert.match(toolsSocialActionHint({ action: "read", mode: "automatic", locked: null }), /Look action/i);
  assert.doesNotMatch(toolsSocialActionHint({ action: "read", mode: "automatic", locked: null }), /runs without a Review/i);
  for (const readAction of ["read", "ads_read"]) {
    const hint = toolsSocialActionHint({ action: readAction, mode: "approval_required", locked: null });
    assert.match(hint, /Blocked while set to Ask first/i, `${readAction} saved as approval_required is blocked by server`);
    assert.match(hint, /reads cannot run through Reviews/i);
    assert.doesNotMatch(hint, /runs without a Review/i);
  }
});

test("3e: out-of-order sign-ins across Business A and Business B stay bound strictly to their original attempt", async () => {
  const resolvers = new Map();
  let startCount = 0;
  const { store, run } = rig({
    start_connection: (args) => ({
      connectLink: `https://connect.example/${args.businessId}/${++startCount}`,
      externalConnectionId: `ext-${args.businessId}-${startCount}`,
      expiresAt: new Date(Date.now() + 6e5).toISOString(),
    }),
    finalize_connection: (args) => new Promise((resolve, reject) => {
      resolvers.set(args.externalConnectionId, { resolve, reject });
    }),
    get_business_connections: (args) => ({
      connections: [conn(`conn-${args.businessId}`, { businessId: args.businessId, displayName: `HubSpot ${args.businessId}` })],
    }),
  });

  // Start in Business A, switch to Business B, start in Business B.
  await store.connect("biz-a", { catalogId: "catalog-hubspot", label: "HubSpot A" });
  await store.connect("biz-b", { catalogId: "catalog-hubspot", label: "HubSpot B" });
  const extA1 = store.stateOf("biz-a").signIn.externalConnectionId;
  const extB1 = store.stateOf("biz-b").signIn.externalConnectionId;

  // Trigger polling on both; return B before A (out of order).
  await run();
  assert.ok(resolvers.has(extA1) && resolvers.has(extB1));
  resolvers.get(extB1).resolve({ connection: conn("conn-b", { businessId: "biz-b", connectorName: "hubspot", displayName: "HubSpot B" }) });
  await new Promise((done) => setImmediate(done));
  await new Promise((done) => setImmediate(done));

  assert.equal(store.stateOf("biz-b").signIn, null, "B finished cleanly");
  assert.equal(store.stateOf("biz-b").notice.text, "HubSpot B is connected.");
  assert.ok(store.stateOf("biz-a").signIn, "A is still waiting and untouched by B");
  assert.equal(store.stateOf("biz-a").notice, null);

  // Cancel A's first attempt and start a second attempt in A; let A's first attempt return late.
  store.cancelSignIn("biz-a");
  await store.connect("biz-a", { catalogId: "catalog-hubspot", label: "HubSpot A2" });
  const extA2 = store.stateOf("biz-a").signIn.externalConnectionId;
  resolvers.get(extA1).resolve({ connection: conn("stale-a", { businessId: "biz-a", connectorName: "hubspot" }) });
  await new Promise((done) => setImmediate(done));
  await new Promise((done) => setImmediate(done));

  assert.equal(store.stateOf("biz-a").signIn?.externalConnectionId, extA2, "stale attempt 1 is discarded");
  assert.equal(store.stateOf("biz-a").notice, null);

  // A mismatched businessId from the server is refused and never marks the wrong business connected.
  await run();
  resolvers.get(extA2).resolve({ connection: conn("wrong-biz", { businessId: "biz-b", connectorName: "hubspot" }) });
  await new Promise((done) => setImmediate(done));
  await new Promise((done) => setImmediate(done));
  assert.ok(store.stateOf("biz-a").signIn, "mismatched response does not close attempt as connected");
  assert.match(store.stateOf("biz-a").signIn.problem, /couldn't match this sign-in/i);
});

test("3e: toolsConnectionFacts distinguishes connected, verified, and permitted", () => {
  const unverified = toolsConnectionFacts(conn("yt", {
    connectorName: "youtube",
    connectedAccountLabel: "Meadowlark Channel",
    lastVerifiedAt: null,
    access: { reads: true, writes: true, updatedAt: "2026-12-31T00:00:00Z" },
    connectionView: { version: 1, standing: "unknown", standingReason: "unverified", accountOwner: "customer", checkedAt: null },
  }));
  assert.equal(unverified.isVerified, false);
  assert.match(unverified.connected, /Meadowlark Channel.*Your company's sign-in/);
  assert.equal(unverified.verified, "Not verified yet");
  assert.equal(unverified.permitted, "Read and edit");

  const verifiedReadOnly = toolsConnectionFacts(conn("ah", {
    connectorName: "ahrefs",
    displayName: "Ahrefs",
    connectedAccountLabel: "meadowlark.example",
    lastVerifiedAt: new Date(Date.now() - 60_000).toISOString(),
    access: { reads: true, writes: false, updatedAt: "2026-12-31T00:00:00Z" },
    connectionView: { version: 1, standing: "ready", standingReason: "ok", accountOwner: "black4", checkedAt: new Date(Date.now() - 60_000).toISOString() },
  }));
  assert.equal(verifiedReadOnly.isVerified, true);
  assert.match(verifiedReadOnly.connected, /Black 4's sign-in/);
  assert.match(verifiedReadOnly.verified, /^Verified /);
  assert.match(verifiedReadOnly.permitted, /Read only.*Read-only tool/);
});

test("3e: Tools UI renders canonical Look/Draft/Publish card from list_integration_catalog when connections omit toolCard", async () => {
  // Connections intentionally omit toolCard (lean get_business_connections payload); cards live on list_integration_catalog.
  const yt = conn("yt-1", {
    connectorName: "youtube",
    displayName: "YouTube",
    connectedAccountLabel: "Meadowlark Channel",
  });
  const meadowRo = conn("mro-1", {
    connectorName: "meadow-ro",
    displayName: "Meadow Analytics",
    connectedAccountLabel: "meadowlark.example",
    access: { reads: true, writes: false, updatedAt: "2026-12-31T00:00:00Z" },
  });
  const catalog = [
    {
      catalogId: "catalog-youtube",
      name: "youtube",
      displayName: "YouTube",
      toolCard: {
        what: "YouTube channel and videos",
        actions: [
          { id: "read", name: "Inspect and measure organic", kind: "look" },
          { id: "publish", name: "Publish", kind: "publish" },
        ],
      },
    },
    {
      catalogId: "catalog-meadow-ro",
      name: "meadow-ro",
      displayName: "Meadow Analytics",
      toolCard: { what: "Read-only analytics", actions: [{ id: "meadow-ro:read", name: "Read metrics", kind: "look" }] },
    },
  ];
  assert.equal(toolsCatalogCard(yt, catalog)?.what, "YouTube channel and videos");
  assert.equal(toolsCanWrite(meadowRo, catalog), false, "look-only catalog card makes connection read-only");
  assert.match(toolsReadOnlyExplanation(meadowRo, catalog), /Even people with Edit access can only look things up here/);

  const { store } = rig({
    get_business_connections: { connections: [yt, meadowRo] },
    list_integration_catalog: { connectors: catalog },
    list_customer_access: {
      memberships: [{ workosUserId: "u1", email: "pat@meadowlark.example", name: "Pat", status: "active" }],
      toolAccess: { people: [{ workosUserId: "u1", all: true, allowed: [] }], groups: [] },
    },
    get_tool_settings: meta(),
    check_ad_access: google({}, { state: "not_connected", route: "none", selected: [] }),
  });
  await store.load("meadowlark", { manage: true });
  await store.loadCatalog("meadowlark");
  await store.loadPeople("meadowlark");

  // Inject honest post-connect YouTube notice and render YouTube detail.
  store.stateOf("meadowlark").notice = toolsConnectNotice({ label: "YouTube" }, yt);
  const ytRender = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, { businessId: "meadowlark", params: { tool: "yt-1" }, compact: true, openExternal: () => {} });
  const ytText = await ytRender.text();
  assert.match(ytText, /Look, Draft, and Publish/);
  assert.match(ytText, /still asks in Reviews first/i);
  assert.doesNotMatch(ytText, /Agents can already post/i);
  assert.match(ytText, /Connected/);
  assert.match(ytText, /Verified/);
  assert.match(ytText, /Permitted/);

  // Render read-only Meadow Analytics detail (not in hardcoded read-only list; driven purely by catalog card).
  store.stateOf("meadowlark").notice = null;
  const roRender = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, { businessId: "meadowlark", params: { tool: "mro-1" }, compact: true, openExternal: () => {} });
  const roText = await roRender.text();
  assert.match(roText, /Look, Draft, and Publish/);
  assert.match(roText, /Even people with Edit access can only look things up here/);
  assert.match(roText, /Edit role \(read only here\)/);

  // Render unlinked Google Ads detail: inline instructions + Check again right in Buzz.
  const adsRender = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: true } }).ToolsView, { businessId: "meadowlark", params: { google: "google-ads" }, compact: true, openExternal: () => {} });
  const adsText = await adsRender.text();
  assert.match(adsText, /How to link Google Ads/);
  assert.match(adsText, /Check again/);
});

test("ToolsView Split shows notices, errors and Reconnect SignInCard while a tool is open on narrow viewports without duplicating on wide", async () => {
  const linear = conn("lin-1", {
    catalogId: "catalog-linear",
    connectorName: "linear",
    displayName: "Linear",
    connectedAccountLabel: "Meadowlark Linear",
  });
  const { store } = rig({
    get_business_connections: { connections: [linear] },
    list_integration_catalog: { connectors: [{ catalogId: "catalog-linear", name: "linear", displayName: "Linear", authType: "oauth2", providerConfigured: true }] },
    list_customer_access: { memberships: [], toolAccess: { people: [], groups: [] } },
    check_ad_access: google({}, { state: "not_connected", route: "none", selected: [] }),
  });
  await store.load("meadowlark", { manage: true });
  await store.loadCatalog("meadowlark");

  // Render ToolsView's Split detail callback directly at narrow=true (when Split hides the list pane)
  // and narrow=false (when Split shows both panes side by side).
  const renderDetail = async (narrow) => {
    const react = {
      Fragment: "fragment",
      createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
      createContext: () => null,
      useState: (first) => [typeof first === "function" ? first() : first, () => {}],
      useEffect: () => {},
      useLayoutEffect: () => {},
      useRef: (v) => ({ current: v }),
      useMemo: (f) => f(),
      useCallback: (f) => f,
      useId: () => "id",
      useSyncExternalStore: (_, read) => read(),
      useContext: () => null,
    };
    const { ToolsView } = toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: true } });
    const split = (() => {
      const find = (node) => {
        if (!node || typeof node !== "object") return null;
        if (Array.isArray(node)) { for (const c of node) { const hit = find(c); if (hit) return hit; } return null; }
        if (node.props?.label === "Connected tools" && typeof node.props?.detail === "function") return node;
        return find(node.props?.children);
      };
      return find(ToolsView({ businessId: "meadowlark", params: { tool: "lin-1" }, compact: false, openExternal: () => {} }));
    })();
    assert.ok(split, "ToolsView renders ui.Split");
    assert.equal(split.props.showing, true, "Split marks detail as showing when a tool is open");
    const detail = split.props.detail(narrow);
    const words = [];
    const walk = (node) => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (node == null || typeof node === "boolean") return;
      if (typeof node !== "object") { words.push(String(node)); return; }
      if (typeof node.type === "function") {
        return walk(node.type({ ...node.props, children: node.props.children?.length === 1 ? node.props.children[0] : node.props.children }));
      }
      walk(node.props?.children);
    };
    walk(detail);
    return words.join(" | ");
  };

  // 1. Verify notice appears inside narrow detail pane (when Split hides list), not duplicated in wide detail pane.
  store.stateOf("meadowlark").notice = { tone: "done", text: "Linear is working." };
  assert.match(await renderDetail(true), /Linear is working\./);
  assert.doesNotMatch(await renderDetail(false), /Linear is working\./);

  // 2. Failure alert appears inside narrow detail pane.
  store.stateOf("meadowlark").notice = { tone: "problem", text: "Linear check failed." };
  assert.match(await renderDetail(true), /Linear check failed\./);
  assert.doesNotMatch(await renderDetail(false), /Linear check failed\./);

  // 3. Disconnect notice appears inside narrow detail pane.
  store.stateOf("meadowlark").notice = { tone: "done", text: "Linear is disconnected. Agents can't use it." };
  assert.match(await renderDetail(true), /Linear is disconnected\. Agents can't use it\./);

  // 4. Reconnect SignInCard appears inside narrow detail pane, not duplicated in wide detail pane.
  store.stateOf("meadowlark").notice = null;
  store.stateOf("meadowlark").signIn = {
    label: "Linear",
    catalogId: "catalog-linear",
    externalConnectionId: "ext-1",
    link: "https://connect.nango.dev/sessions/tok-1",
    until: Date.now() + 60_000,
    checking: false,
    problem: null,
  };
  const narrowSignIn = await renderDetail(true);
  assert.match(narrowSignIn, /Finish signing in to Linear/);
  assert.match(narrowSignIn, /Check now/);
  assert.match(narrowSignIn, /Cancel/);
  assert.doesNotMatch(await renderDetail(false), /Finish signing in to Linear/);
});

// ---- 2027 Direction B & 100% Data-Model Exposure user walkthroughs ----

test("Direction B Tools walkthrough: exposes Google Ads allowance, authFailure.detail, verified resources, scopes, and both ToolCard + EffectsPanel", async () => {
  const allowance = {
    name: "black4",
    label: "Black 4 Google Ads allowance",
    limit: 15000,
    shared: true,
    usedLast24h: 11250,
    thisBusiness: 420,
    state: "near_limit",
    refusedAt: null,
    summary: "75% of daily Basic access operations used.",
    asOf: "2027-01-02T12:00:00Z",
  };
  const shopify = conn("shop-1", {
    catalogId: "catalog-shopify",
    connectorName: "shopify",
    displayName: "Shopify",
    status: "warning",
    connectedAccountLabel: "cedarpine.myshopify.com",
    siteBaseUrl: "https://cedarpine.example",
    transport: "nango",
    authFailure: { detectedAt: "2027-01-02T10:00:00Z", detail: "OAuth refresh token revoked by store admin" },
    selectedResources: [
      { kind: "shopify_store", id: "cedarpine.myshopify.com", verifiedAt: "2026-12-20T00:00:00Z", evidence: "Confirmed by owner in onboarding" },
    ],
    toolCard: {
      what: "Manage store products, inventory, and orders.",
      actions: [
        { id: "read-orders", name: "Read orders", kind: "look" },
        { id: "bulk-wipe", name: "Delete all products", kind: "publish", blocked: true },
      ],
    },
    connectionView: {
      version: 1,
      standing: "needs_attention",
      standingReason: "auth_expired",
      reasonMessage: "Shopify sign-in expired.",
      allowedEffects: {
        read: [{ id: "r1", label: "Read catalog", mode: "allowed", verifiedState: "verified" }],
        nativeDrafts: [],
        directOrPaidActions: [],
        reviewGatedActions: [{ id: "w1", label: "Publish product", mode: "review", verifiedState: "verified" }],
        destructiveActions: [{ id: "d1", label: "Delete product", mode: "blocked", destructive: true, verifiedState: "verified" }],
      },
    },
  });

  const { store } = rig({
    get_business_connections: {
      connections: [shopify],
      adAccess: [{ network: "google-ads", label: "Google Ads", access: "granted", route: "agency", accounts: [{ id: "900-111-2222", name: "Cedar & Pine Ads", route: "agency" }], connectionId: "google", allowance }],
    },
    verify_connection: {
      businessId: "cedar",
      connectionId: "shop-1",
      status: "warning",
      detail: "Missing inventory write scope.",
      verifiedAt: "2027-01-02T12:05:00Z",
      grantedScopes: ["read_products", "read_orders"],
      scopeStatus: {
        profileId: "shopify-core-v2",
        status: "missing_scope",
        desiredScopes: ["read_products", "read_orders", "write_inventory"],
        grantedScopes: ["read_products", "read_orders"],
        missingScopes: ["write_inventory"],
        detail: "Store did not grant write_inventory.",
      },
    },
    list_integration_catalog: { connectors: [] },
    list_customer_access: { memberships: [], toolAccess: { people: [], groups: [] } },
    check_ad_access: google({}, { state: "live", route: "agency", selected: [{ id: "900-111-2222", name: "Cedar & Pine Ads", route: "agency", reachable: true }], allowance }),
  });

  await store.load("cedar", { manage: true });
  assert.equal(toolsCardSummary(shopify).hasBlocked, true);
  assert.equal(toolsAllowanceSummary(allowance).percent, 75);
  assert.equal(toolsSelectedResources(shopify).length, 1);
  assert.equal(toolsTransportLabel("nango"), "Standard OAuth (Nango)");

  // 1. Overview shows near-limit Google Ads allowance progress meter without opening Google Ads first.
  const listScreen = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: false } }).ToolsView, {
    businessId: "cedar", compact: true, openExternal: () => {},
  });
  const listText = await listScreen.text();
  assert.match(listText, /Black 4 Google Ads allowance/);
  assert.match(listText, /Near daily limit/);
  assert.match(listText, /11,250 \/ 15,000 ops/);

  // 2. Opening Shopify shows authFailure.detail, both ToolCard (with blocked flag) AND EffectsPanel, and after verify shows missingScopes & Connection details.
  await store.verify("cedar", shopify);
  assert.deepEqual(toolsScopeSummary(shopify, store.stateOf("cedar").verifications.get("shop-1")).missingScopes, ["write_inventory"]);

  const detailScreen = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: false } }).ToolsView, {
    businessId: "cedar", params: { tool: "shop-1" }, compact: true, openExternal: () => {},
  });
  await detailScreen.expand("Look, Draft, and Publish");
  await detailScreen.expand("Connection details");
  const detailText = await detailScreen.text();
  assert.match(detailText, /OAuth refresh token revoked by store admin/);
  assert.match(detailText, /1 permission is missing on Shopify/);
  assert.match(detailText, /write_inventory/);
  assert.match(detailText, /Blocked on this tool/);
  assert.match(detailText, /Allowed actions & guardrails/);
  assert.match(detailText, /Delete product \(destructive\)/);
  assert.match(detailText, /https:\/\/cedarpine\.example/);
  assert.match(detailText, /Standard OAuth \(Nango\)/);
  assert.match(detailText, /Confirmed by owner in onboarding/);
  assert.match(detailText, /read_products, read_orders/);
});

test("Direction B Tools walkthrough: Google Ads account binding, non-Google adAccess, staff get_tool_costs, and AddTool unavailable reasons", async () => {
  const metaAds = conn("meta-1", {
    catalogId: "catalog-meta-ads",
    connectorName: "meta-ads",
    displayName: "Meta Ads",
    connectedAccountLabel: "Cedar & Pine Business",
  });
  const tregGoogle = conn("g-1", {
    catalogId: "catalog-google-marketing",
    connectorName: "google-marketing",
    displayName: "Google Marketing",
    transport: "treg",
  });
  const { store, named } = rig({
    get_business_connections: {
      connections: [metaAds, tregGoogle],
      adAccess: [
        { network: "meta-ads", label: "Meta Ads", access: "granted", route: "agency", accounts: [{ id: "act_42", name: "Cedar & Pine Meta", route: "agency" }], connectionId: "meta-1" },
      ],
    },
    check_ad_access: (args) => {
      if (args.network === "google-ads" && args.accountId) {
        return {
          businessId: "cedar",
          networks: [{
            network: "google-ads",
            label: "Google Ads",
            state: "waiting",
            access: "not_granted",
            summary: "Manager link request sent.",
            identity: { label: "Black 4 Manager ID", value: "555-222-1111", setting: "google_ads_mcc" },
            steps: ["Open Google Ads Admin", "Accept Black 4 manager link"],
            accountLabel: "Google Ads Customer ID",
            selected: [],
            route: "link_pending",
            lookup: {
              id: args.accountId,
              found: false,
              name: null,
              binding: null,
              message: "Sent link request to 123-456-7890.",
              causes: ["Invite pending acceptance"],
              linkRequest: { status: "sent", detail: "Check Admin → Managers" },
            },
            checkedAt: "2027-01-02T12:10:00Z",
          }],
          google: { agencyAccount: "ops@black4.example", connectionId: "g-1", transport: "treg", products: [] },
        };
      }
      return {
        businessId: "cedar",
        networks: [{
          network: "google-ads",
          label: "Google Ads",
          state: "not_connected",
          access: "not_granted",
          summary: "Link your Google Ads account to Black 4.",
          identity: { label: "Black 4 Manager ID", value: "555-222-1111", setting: "google_ads_mcc" },
          steps: ["Copy your Customer ID", "Accept our manager invite"],
          accountLabel: "Google Ads Customer ID",
          selected: [{ id: "900-111-2222", name: "Cedar & Pine Search", route: "agency", reachable: false }],
          route: "agency",
          checkedAt: "2027-01-02T12:00:00Z",
        }],
        google: {
          agencyAccount: "ops@black4.example",
          connectionId: "g-1",
          transport: "treg",
          products: [{ kind: "ga4_property", route: "agency", access: "granted", summary: "GA4 connected.", steps: [], selected: [{ id: "300100200", name: "Store GA4", reachable: true }] }],
          checkedAt: "2027-01-02T12:00:00Z",
        },
      };
    },
    get_tool_costs: {
      month: "2027-01",
      costs: [{
        businessId: "cedar",
        connector: "treg",
        costs: 14,
        usdMicro: 3_500_000,
        credits: null,
        unpricedCosts: 0,
        pendingCosts: 0,
        asOf: "2027-01-02T11:00:00Z",
        breakdown: [{ target: "cedar-google-ads", agent: "Marcus", googleAds: true, costs: 14, usdMicro: 3_500_000, pendingCosts: 0 }],
        googleAds: { costs: 14, usdMicro: 3_500_000, pendingCosts: 0, unnamedCosts: 0 },
      }],
    },
    list_integration_catalog: {
      nangoReachable: false,
      error: "OAuth service temporarily restarting.",
      connectors: [
        {
          catalogId: "catalog-posthog",
          name: "posthog",
          displayName: "PostHog",
          category: "analytics",
          authType: "api_key",
          status: "active",
          providerConfigured: true,
          credentialEntry: true,
          warehouseSources: ["posthog_events"],
          toolTypes: ["analytics", "funnels"],
          setup: { keyName: "Personal API Key", whoCanCreate: "Project admin", settings: "Grant read:events, expires in 1 year.", steps: ["Open Project Settings"] },
        },
        {
          catalogId: "catalog-intercom",
          name: "intercom",
          displayName: "Intercom",
          category: "communication",
          authType: "oauth2",
          status: "active",
          providerConfigured: false,
          connectUnavailableReason: "Intercom app credentials are not configured on this server.",
          credentialEntry: false,
          warehouseSources: [],
          toolTypes: [],
        },
      ],
    },
    list_customer_access: { memberships: [], toolAccess: { people: [], groups: [] } },
  });

  await store.load("cedar", { manage: true });
  await store.loadCatalog("cedar");
  await store.loadToolCosts("cedar");

  // 1. Model helpers expose adAccess, staff costs, and unavailable catalog reasons cleanly.
  assert.equal(toolsConnectionAdAccess(metaAds, store.stateOf("cedar").adAccess).accounts[0].name, "Cedar & Pine Meta");
  assert.equal(toolsConnectionCostSummary(tregGoogle, store.stateOf("cedar").toolCosts).usdText, "$3.50");
  assert.equal(toolsUnavailableCatalog(store.stateOf("cedar").catalog)[0].reason, "Intercom app credentials are not configured on this server.");

  // 2. Staff sees monthly provider costs on Google Marketing; non-staff never calls get_tool_costs.
  const staffScreen = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: false }, staff: true }).ToolsView, {
    businessId: "cedar", params: { tool: "g-1" }, compact: true, openExternal: () => {},
  });
  await staffScreen.expand("Provider costs (staff)");
  const staffText = await staffScreen.text();
  assert.match(staffText, /\$3\.50/);
  assert.match(staffText, /cedar-google-ads/);
  assert.match(staffText, /Agent: Marcus/);

  // 3. Google Ads detail shows Black 4 Manager ID, Not reachable badge, and live account-ID check/link lookup result.
  await store.loadAdNetwork("cedar", "google-ads", { check: true, accountId: "123-456-7890" });
  assert.ok(named("check_ad_access").some((args) => args.accountId === "123-456-7890" && args.check === true));
  const adsScreen = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: false } }).ToolsView, {
    businessId: "cedar", params: { google: "google-ads" }, compact: true, openExternal: () => {},
  });
  const adsText = await adsScreen.text();
  assert.match(adsText, /555-222-1111/);
  assert.match(adsText, /Sent link request to 123-456-7890/);
  assert.match(adsText, /Link request: sent/);

  // 4. AddTool surfaces Nango-unreachable warning and Unavailable right now reasons.
  const addScreen = drawn((React) => toolsTabScreens(React, store, { permissions: { view: true, manage: true, people: false } }).ToolsView, {
    businessId: "cedar", params: { view: "add" }, compact: true, openExternal: () => {},
  });
  await addScreen.expand("Unavailable right now (1)");
  const addText = await addScreen.text();
  assert.match(addText, /OAuth service temporarily restarting/);
  assert.match(addText, /Intercom app credentials are not configured on this server/);
});
