// Data in the workspace: what is loading and how fresh it is, and connecting a Snowflake Black 4 only reads.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { dataPermissions, dataSourceGroup, dataSourceLine, dataSourceNote, dataSignal, dataSourceAction, dataGroups, dataToolsToFix, dataSetName, dataExportTone, dataPlaceName, dataNewPlaceName, dataSetupSql, dataProblem, workspaceCall } from "../plugins/black4/plugin.js";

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
  const account = { kind: "customer", businesses: [{ businessId: "larkfield", permissions: ["data:view"] }, { businessId: "tools", permissions: ["connections:manage"] }, { businessId: "own", admin: true }] };
  assert.deepEqual(dataPermissions(account, "larkfield"), { loading: false, places: true, manage: false, staff: false });
  assert.deepEqual(dataPermissions(account, "tools"), { loading: true, places: false, manage: true, staff: false });
  assert.deepEqual(dataPermissions(account, "own"), { loading: true, places: true, manage: true, staff: false });
  assert.deepEqual(dataPermissions(account, "elsewhere"), { loading: false, places: false, manage: false, staff: false });
  assert.equal(dataPermissions({ kind: "staff" }, "larkfield").staff, true);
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
