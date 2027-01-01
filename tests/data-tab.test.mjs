// Data in the workspace: what is loading and how fresh it is, and connecting a Snowflake Black 4 only reads.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { dataPermissions, dataSourceGroup, dataSourceLine, dataSourceNote, dataSignal, dataSourceAction, dataSourceStep, dataToolsPlace, dataGroups, dataToolsToFix, dataSetName, dataExportTone, dataPlaceName, dataNewPlaceName, dataSetupSql, dataProblem, workspaceCall } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "data-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { dataTabStore, dataTabScreens };`);
const { dataTabStore, dataTabScreens } = await import(pathToFileURL(copy));

const source = (sourceKey, state, over = {}) => ({ sourceKey, connectionId: `connection-${sourceKey}`, tool: sourceKey, state, message: `${sourceKey} says so.`, nextStep: null, action: null,
  choices: [], alsoAvailable: [], load: null, lastLandedAt: null, landed: [], detail: null, ...over });
const loading = (...sources) => ({ businessId: "larkfield", observedAt: "x", summary: "x", sources, attention: [], warehouseReadable: true, exportLinks: [] });
const place = (name, over = {}) => ({ name, engine: "snowflake", connection: { account: "LARK-TEST", database: "SALES" }, secrets_held: ["private_key"], plugin: "black4.snowflake", capabilities: [], available: true, loads: false, updated_at: null, ...over });
const home = { name: "home", engine: "bigquery", provisioned: true, loads: true, plugin: "black4.bigquery" };
const inspected = (over) => ({ businessId: "larkfield", operation: "warehouse.connections", result: { home, connections: [place("snowflake")], ...over } });
const settle = async () => { for (let i = 0; i < 4; i += 1) await new Promise((done) => setImmediate(done)); };
function rig(answers) {
  const calls = [], timers = []; let keys = 0;
  const store = dataTabStore(async (name, args) => { calls.push([name, args]); const answer = answers[name]; const value = typeof answer === "function" ? await answer(args) : answer;
    if (value instanceof Error) throw value; return value; },
  { wait: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return () => { timer.live = false; }; }, key: () => `buzz-load-${keys += 1}` });
  const tick = async () => { for (const timer of timers.splice(0)) if (timer.live) void timer.fn(); await settle(); };
  return { store, timers, tick, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}

test("a person sees loading and places by their own permissions", () => {
  const account = {
    kind: "customer",
    screens: {
      larkfield: { views: ["data"], can: ["data:view"] },
      tools: { views: ["data"], can: ["connections:manage"] },
      own: { views: ["data"], can: ["connections:view", "connections:manage", "data:view"] },
    },
  };
  assert.deepEqual(dataPermissions(account, "larkfield"), { loading: false, places: true, manage: false, staff: false });
  assert.deepEqual(dataPermissions(account, "tools"), { loading: true, places: false, manage: true, staff: false });
  assert.deepEqual(dataPermissions(account, "own"), { loading: true, places: true, manage: true, staff: false });
  assert.deepEqual(dataPermissions(account, "elsewhere"), { loading: false, places: false, manage: false, staff: false });
  assert.deepEqual(dataPermissions({ kind: "staff", screens: { larkfield: { views: ["data"], can: ["connections:manage", "data:view"] } } }, "larkfield"), { loading: true, places: true, manage: true, staff: true });
  assert.deepEqual(dataPermissions({ kind: "staff" }, "larkfield"), { loading: false, places: false, manage: false, staff: true });
});

test("sources sort by what they need, and say it plainly", () => {
  const hourAgo = new Date(Date.now() - 36e5).toISOString();
  const late = source("ahrefs", "loaded", { nextStep: "Sync it now", lastLandedAt: hourAgo, action: "sync_now" });
  const groups = dataGroups([source("zoho", "loaded", { lastLandedAt: hourAgo }), source("hubspot", "failed"), late, source("ga4", "loading"), source("new", "not_started"), source("old", "paused"), source("gone", "unavailable"), source("crm", "needs_choice")]);
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([k, list]) => [k, list.map((s) => s.sourceKey)])),
    { attention: ["ahrefs", "crm", "hubspot"], loading: ["ga4"], ready: ["new"], fresh: ["zoho"], off: ["gone", "old"] });
  assert.equal(dataSourceLine(groups.fresh[0]), "Updated 1 hour ago");
  assert.equal(dataSourceLine(late), "Running late. Updated 1 hour ago.");
  assert.equal(dataSourceLine(source("a", "loaded", { nextStep: "x" })), "Running late. Nothing has arrived yet.");
  assert.equal(dataSourceLine(source("a", "loading", { load: { resources: [{ rowsLanded: 1200 }, { rowsLanded: null }, { rowsLanded: 34 }] } })), "Loading now. 1,234 rows so far.");
  assert.equal(dataSourceLine(source("a", "loading", { load: { resources: [{ rowsLanded: 0 }] } })), "Loading now", "nothing landed yet is not shown as a zero");
  assert.equal(dataSourceLine(source("a", "unavailable")), "a says so.");
});

test("each source offers one action, and only to people who can take it", () => {
  const manage = { manage: true };
  assert.equal(dataSourceAction(source("a", "failed", { action: "try_again" })), null);
  assert.equal(dataSourceAction(source("a", "failed", { action: "try_again" }), manage).label, "Try again");
  assert.equal(dataSourceAction(source("a", "loaded", { action: "sync_now" }), manage).id, "sync_now");
  assert.equal(dataSourceAction(source("a", "needs_reconnect", { action: "reconnect" }), manage).id, "tools");
  assert.equal(dataSourceAction(source("a", "needs_reconnect", { action: "reconnect", connectionId: null }), manage), null);
  assert.equal(dataSourceAction(source("a", "paused", { action: "resume" }), manage), null, "only staff turn a paused source back on");
  assert.equal(dataSourceAction(source("a", "paused", { action: "resume" }), { manage: true, staff: true }).id, "resume");
  assert.equal(dataToolsToFix([{ kind: "reconnect", connectionId: "c", sourceKey: null }, { kind: "reconnect", connectionId: "c", sourceKey: "hubspot" }, { kind: "unavailable", connectionId: "c", sourceKey: null }]).length, 1);
});

test("tables, exports and warehouses read as names a person knows", () => {
  assert.equal(dataSetName("raw_github_pull_requests", "github"), "Pull requests");
  assert.equal(dataSetName("gsc_daily_query_pages", "google-gsc"), "Daily query pages");
  assert.equal(dataSetName("x_social_posts__9644", "x-social--9644"), "Posts");
  assert.equal(dataSetName("meta_ads_ad_daily", "meta-ads"), "Ad daily");
  assert.equal(dataSetName("", "x"), "Dataset");
  assert.deepEqual(["current", "stale", "awaiting_link"].map((state) => dataExportTone({ state })), ["fresh", "attention", "waiting"]);
  assert.equal(dataExportTone({ state: "awaiting_link", needsAttention: true }), "attention");
  assert.deepEqual(["snowflake", "snowflake_2", "snowflake_reporting"].map((name) => dataPlaceName({ name, engine: "snowflake" })), ["Snowflake", "Snowflake 2", "Snowflake (reporting)"]);
  assert.equal(dataNewPlaceName([]), "snowflake");
  assert.equal(dataNewPlaceName([{ name: "snowflake" }, { name: "snowflake_2" }]), "snowflake_3");
  const sql = "ALTER USER BLACK4 SET RSA_PUBLIC_KEY = 'MIIB';";
  assert.equal(dataSetupSql(sql, false), sql);
  assert.equal(dataSetupSql(sql, true), "ALTER USER BLACK4 SET RSA_PUBLIC_KEY_2 = 'MIIB';");
  assert.match(dataProblem({ serverCode: "customer_permission_required", message: "raw" }), /admin at your company/);
});

test("starting a source asks once, under its own key, and shows what the server answered", async () => {
  let release; const held = new Promise((done) => { release = done; });
  const { store, named } = rig({ get_warehouse_loading: loading(source("hubspot", "failed")),
    start_warehouse_loading: async () => { await held; return { ...loading(source("hubspot", "loading")), receiptId: "r", started: ["hubspot"] }; } });
  await store.load("larkfield", { loading: true });
  const s = store.stateOf("larkfield"), [row] = s.loading.sources;
  const first = store.start("larkfield", row), second = await store.start("larkfield", row);
  assert.equal(second.ok, false, "a second press while one is running starts nothing");
  release(); assert.equal((await first).ok, true);
  assert.deepEqual(named("start_warehouse_loading"), [{ businessId: "larkfield", sourceKey: "hubspot", idempotencyKey: "buzz-load-1" }]);
  assert.equal(s.loading.sources[0].state, "loading");
  assert.equal(s.loading.receiptId, undefined);
  assert.match(s.notice.text, /is loading/);
  await store.start("larkfield", row, { sync: true });
  assert.deepEqual(named("start_warehouse_loading")[1], { businessId: "larkfield", sourceKey: "hubspot", idempotencyKey: "buzz-load-2", sync: true });
});

test("a failed read keeps what was already shown", async () => {
  let answer = loading(source("hubspot", "loaded"));
  const { store } = rig({ get_warehouse_loading: () => answer });
  await store.load("larkfield", { loading: true });
  answer = new Error("Black 4 is offline.");
  await store.load("larkfield", { loading: true, force: true });
  const s = store.stateOf("larkfield");
  assert.equal(s.loading.sources.length, 1);
  assert.equal(s.loadingError, "Black 4 is offline.");
});

test("the screen reads again by itself only while something loads and someone looks", async () => {
  let state = "loaded";
  const { store, tick, named } = rig({ get_warehouse_loading: () => loading(source("hubspot", state)) });
  await store.load("larkfield", { loading: true });
  const stop = store.watch("larkfield");
  await tick(); assert.equal(named("get_warehouse_loading").length, 1, "nothing is loading, so nothing is asked");
  state = "loading"; await store.load("larkfield", { loading: true, force: true });
  await tick(); assert.equal(named("get_warehouse_loading").length, 3);
  stop(); await tick(); assert.equal(named("get_warehouse_loading").length, 3);
});

test("a new Snowflake gets a key pair once, and a check is forgotten when its settings change", async () => {
  const setup = { public_key: "MIIB", public_key_fp: "x", sql: "ALTER USER B SET RSA_PUBLIC_KEY = 'MIIB';", note: "n" };
  let connections = [];
  const { store, named } = rig({
    inspect_warehouse: (args) => inspected({ connections, ...(args.setup ? { setup } : args.connection ? { check: { name: args.connection, engine: "snowflake", plugin: "p", signed_in: true, metrics: [] } } : {}) }),
    save_warehouse_connection: (args) => { if (args.remove) { connections = []; return { result: { deleted: args.name } }; } connections = [place(args.name)]; return { result: { ...place(args.name), ...(args.newKey ? { setup } : {}) } }; } });
  await store.load("larkfield", { places: true });
  const s = store.stateOf("larkfield");
  assert.equal((await store.savePlace("larkfield", { name: "snowflake", settings: { account: "LARK-TEST" }, newKey: true })).value, "snowflake");
  assert.deepEqual(named("save_warehouse_connection")[0], { businessId: "larkfield", name: "snowflake", engine: "snowflake", settings: { account: "LARK-TEST" }, newKey: true });
  assert.equal(s.places.connections[0].setup, undefined, "the command is shown on its own, never kept with the connection");
  assert.equal(s.setups.get("snowflake").sql, setup.sql);
  await store.checkPlace("larkfield", "snowflake");
  assert.equal(s.checks.get("snowflake").signed_in, true);
  await store.savePlace("larkfield", { name: "snowflake", settings: { account: "OTHER" }, newKey: false });
  assert.equal(named("save_warehouse_connection")[1].newKey, undefined, "saving settings never replaces a working key");
  assert.equal(s.checks.has("snowflake"), false);
  await store.removePlace("larkfield", connections[0]); await settle();
  assert.deepEqual(named("save_warehouse_connection")[2], { businessId: "larkfield", name: "snowflake", remove: true });
  assert.deepEqual(s.places.connections, []);
});

test("data changes name Buzz as the tool used, and take no person's name as input", async () => {
  const sent = [];
  const current = { current: { businessId: "larkfield" }, account: { name: "Pat Doe" }, staff: false };
  const call = workspaceCall({ valid: () => true }, current, async (name, args) => { sent.push([name, args]); return { structuredContent: { businessId: "larkfield" } }; });
  await call("start_warehouse_loading", { businessId: "larkfield", sourceKey: "hubspot", idempotencyKey: "buzz-load-1" });
  await call("save_warehouse_connection", { businessId: "larkfield", name: "snowflake" });
  for (const [, args] of sent) { assert.equal(args.agent, "Black 4 in Buzz"); assert.equal("requestedBy" in args, false); }
  await assert.rejects(call("start_warehouse_loading", { businessId: "other", sourceKey: "hubspot" }));
  assert.equal(sent.length, 2);
});

test("every source says its state once, and the top of the page counts them", async () => {
  const late = source("ahrefs", "loaded", { nextStep: "Sync it now", lastLandedAt: new Date(Date.now() - 36e5).toISOString(), action: "sync_now" });
  assert.deepEqual([dataSignal("attention", late).label, dataSourceNote(late)], ["Running late", "Updated 1 hour ago."]);
  assert.deepEqual([dataSourceNote(source("a", "loading")), dataSourceNote(source("a", "not_started"))], ["", ""]);
  const { store } = rig({ get_warehouse_loading: loading(late, source("crm", "needs_reconnect", { action: "reconnect" }), source("ga4", "loading"), source("old", "paused"), source("zoho", "loaded", { action: "sync_now" })) });
  const opened = [], view = drawn((react) => dataTabScreens(react, store, { permissions: { loading: true, places: false, manage: true, staff: false } }).DataView, { businessId: "larkfield", openTab: (...args) => opened.push(args) });
  const words = await view.text();
  assert.match(words, /2 \| Needs you \| 1 \| Loading \| 1 \| Up to date \| 1 \| Not loading/);
  assert.match(words, /Running late \| ahrefs.*Needs you \| crm.*Loading \| ga4.*Up to date \| zoho/, "what needs a person comes first");
  assert.equal((words.match(/Update now/g) ?? []).length, 1, "an up-to-date source keeps its button inside");
  await view.click("Reconnect"); assert.deepEqual(opened, [["tools", { businessId: "larkfield", params: { tool: "connection-crm" } }]]);
});

test("a tool nobody has signed in to waits for a person, not among the ones that are off", async () => {
  const step = (url) => ({ kind: "sign_in", label: "Sign in", url, businessId: "larkfield", connectionId: "c", catalogId: null });
  const ads = source("google-ads", "unavailable", { tool: "Google Ads", nextStep: "On Connections, under Google, sign in to Google Ads; loading starts by itself.", personStep: step("https://app.example/integrations?businessId=larkfield&connect=google-ads&tab=connection&step=sign_in") });
  const held = source("bing", "unavailable", { nextStep: "Black 4 has been told and will set it up." });
  assert.deepEqual([dataSourceGroup(ads), dataSourceGroup(held)], ["attention", "off"]);
  assert.equal(dataSourceLine(ads), "Nobody has signed in to it yet.");
  assert.equal(dataSourceAction(held, { manage: true }), null);
  assert.deepEqual(dataToolsPlace(source("crm", "needs_reconnect", { personStep: step("not a link") })), { tool: "connection-crm" });
  assert.deepEqual(dataToolsPlace(source("crm", "needs_reconnect", { personStep: step("https://app.example/integrations?businessId=larkfield&connect=catalog-hubspot&connection=connection-crm") })), { tool: "connection-crm" }, "an ordinary tool opens its own connection");
  const { store } = rig({ get_warehouse_loading: loading(ads, held) });
  const opened = [], view = drawn((react) => dataTabScreens(react, store, { permissions: { loading: true, places: false, manage: true, staff: false } }).DataView, { businessId: "larkfield", openTab: (...args) => opened.push(args) });
  await view.click("Sign in");
  assert.deepEqual(opened, [["tools", { businessId: "larkfield", params: { google: "google-ads" } }]]);
});

test("a source that isn't right says what happens next, in this app's words", async () => {
  const failed = source("hubspot", "failed", { message: "HubSpot's loading stopped.", nextStep: "Try again. If it stops again, Black 4 has been told and is looking at it.", action: "try_again" });
  assert.equal(dataSourceStep(source("x", "loaded", { nextStep: "Sync it now; its row on Data, Sources says what the last load did." })), "Update it now.");
  assert.equal(dataSourceStep(source("x", "unavailable", { nextStep: "Check the connection's accounts on Connections, or its loading on Data, Sources." })), "Check the connection's accounts in Tools.");
  assert.equal(dataSourceStep(source("x", "needs_reconnect", { nextStep: "Reconnect HubSpot in Connections; loading picks up by itself." })), "Reconnect HubSpot in Tools; loading picks up by itself.");
  assert.equal(dataSourceStep(source("x", "loading", { nextStep: "x" })), "");
  const { store } = rig({ get_warehouse_loading: loading(failed) });
  const view = drawn((react) => dataTabScreens(react, store, { permissions: { loading: true, places: false, manage: true, staff: false } }).DataView, { businessId: "larkfield", params: { source: "hubspot" } });
  assert.match(await view.text(), /HubSpot's loading stopped\..*Black 4 has been told and is looking at it\./);
});

test("a source's page doesn't say in words, or in a second button, what its button already does", async () => {
  const late = source("shop", "loaded", { nextStep: "Sync it now; its row on Data, Sources says what the last load did.", lastLandedAt: new Date().toISOString(), action: "sync_now" });
  const page = (from, manage) => drawn((react) => dataTabScreens(react, rig({ get_warehouse_loading: loading(from) }).store, { permissions: { loading: true, places: false, manage, staff: false } }).DataView, { businessId: "larkfield", params: { source: from.sourceKey }, openTab: () => {} }).text();
  const mine = await page(late, true), theirs = await page(late, false);
  assert.match(mine, /Update now.*Open its connection/); assert.doesNotMatch(mine, /Update it now\./);
  assert.match(theirs, /Update it now\./, "someone who can't press it still reads what it needs");
  const out = await page(source("crm", "needs_reconnect", { action: "reconnect" }), true);
  assert.match(out, /Reconnect/); assert.doesNotMatch(out, /Open its connection/);
});

test("a source last updated long ago gives a date as people say it", () => {
  const said = (at) => dataSourceNote(source("shop", "loaded", { message: "", lastLandedAt: at.toISOString() }));
  const day = (at, over) => at.toLocaleDateString("en-US", { month: "short", day: "numeric", ...over });
  const older = new Date(Date.now() - 400 * 864e5), recent = new Date(Date.now() - 40 * 864e5);
  assert.ok(said(older).includes(day(older, { year: "numeric" })), said(older));
  assert.ok(said(recent).includes(day(recent)), said(recent));
  assert.doesNotMatch(said(older) + said(recent), /\d{4}-\d\d-\d\d/);
});

test("Data shows a calm empty state instead of an error when a business has no warehouse yet", async () => {
  const notProvisioned = Object.assign(new Error("No warehouse provisioned yet."), { serverCode: "warehouse_not_provisioned" });
  const { store } = rig({
    get_warehouse_loading: loading(),
    inspect_warehouse: () => { throw notProvisioned; },
  });
  const view = drawn((react) => dataTabScreens(react, store, { permissions: { loading: true, places: true, manage: true, staff: true } }).DataView, { businessId: "larkfield" });
  const words = await view.text();
  assert.match(words, /No data connected yet/);
  assert.doesNotMatch(words, /Retry/);
});

test("only Black 4 staff see Remove on a connected warehouse; customer Admins still see Snowflake settings", async () => {
  const sf = place("snowflake");
  const pg = place("analytics_pg", { engine: "postgres", plugin: "black4.postgres", connection: { host: "db.example" } });
  const render = (conn, permissions) => {
    const { store, named } = rig({
      inspect_warehouse: () => inspected({ connections: [conn] }),
      save_warehouse_connection: (args) => ({ result: { deleted: args.name } }),
    });
    const view = drawn((react) => dataTabScreens(react, store, { permissions }).DataView, { businessId: "larkfield", params: { place: conn.name } });
    return { view, named };
  };

  const adminSf = render(sf, { loading: false, places: true, manage: true, staff: false });
  const adminSfWords = await adminSf.view.text();
  assert.match(adminSfWords, /Change settings/);
  assert.match(adminSfWords, /Show setup command/);
  assert.doesNotMatch(adminSfWords, /\bRemove\b/);

  const adminPg = render(pg, { loading: false, places: true, manage: true, staff: false });
  const adminPgWords = await adminPg.view.text();
  assert.doesNotMatch(adminPgWords, /Change settings|Show setup command|\bRemove\b/);

  const staffSf = render(sf, { loading: false, places: true, manage: true, staff: true });
  const staffSfWords = await staffSf.view.text();
  assert.match(staffSfWords, /Change settings/);
  assert.match(staffSfWords, /\bRemove\b/);
  await staffSf.view.click("Remove");
  assert.match(await staffSf.view.text(), /Remove Snowflake\?/);
  await staffSf.view.click("Remove");
  assert.deepEqual(staffSf.named("save_warehouse_connection"), [{ businessId: "larkfield", name: "snowflake", remove: true }]);
});
