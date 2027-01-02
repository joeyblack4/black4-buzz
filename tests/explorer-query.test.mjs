// Data, Explorer: a person's own read-only query, what its answer covers, and copying it out.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { settle } from "./fakes.mjs";
import { explorerTableSql, explorerCell, explorerSheet, explorerCsv, explorerSummary } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "query-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyAccessStore, explorerStore, explorerScreens, explorerTitle, explorerGroups, explorerFilterDatasets, explorerGist, explorerKind };`);
const { companyAccessStore, explorerStore, explorerScreens, explorerTitle, explorerGroups, explorerFilterDatasets, explorerGist, explorerKind } = await import(pathToFileURL(copy));
const ago = (hours) => new Date(Date.now() - hours * 36e5).toISOString();
const answer = (over = {}) => ({ result: { sql: "", columns: ["channel", "orders"], rows: [{ channel: "Walk-in", orders: 12 }, { channel: null, orders: 0 }], row_count: 2, truncated: false, datasets: [{ view: "raw_orders", freshness_as_of: ago(3) }], freshness_warnings: [], bytes_billed: 1024, ...over } });

function opened(reply, options = { query: true }) {
  const asked = [], copied = [];
  const store = explorerStore(async (name, args) => { asked.push([name, args]); return name === "query_warehouse" ? reply(args) : { result: { datasets: [{ name: "raw_orders", layer: "raw", row_count: 10 }] } }; });
  const page = drawn((react) => explorerScreens(react, store, options).ExplorerSection, { businessId: "larkfield", compact: true, copyText: (text) => copied.push(text) });
  return { store, page, copied, queries: () => asked.filter(([name]) => name === "query_warehouse").map(([, args]) => args) };
}

test("a table's first query is safe to run whatever the table is called", () => {
  assert.equal(explorerTableSql("raw_orders"), "SELECT * FROM raw_orders LIMIT 50");
  assert.equal(explorerTableSql("raw-orders 2026"), "SELECT * FROM `raw-orders 2026` LIMIT 50");
  assert.equal(explorerTableSql("a`b"), "SELECT * FROM `ab` LIMIT 50");
});

test("copied rows paste as cells, and never as formulas", () => {
  assert.equal(explorerSheet({ columns: ["name", "total"], rows: [{ name: "=HYPERLINK(\"x\")", total: -4.5 }, { name: "two\tparts\nhere", total: null }, { name: "@sam", total: "1e3" }, { name: "-", total: { a: 1 } }] }),
    "name\ttotal\n'=HYPERLINK(\"x\")\t-4.5\ntwo parts here\t\n'@sam\t1e3\n'-\t{\"a\":1}");
  assert.equal(explorerCsv({ columns: ["name", "total"], rows: [{ name: "=HYPERLINK(\"x\")", total: -4.5 }, { name: "a, \"b\"\nc", total: null }, { name: "@sam", total: 0 }, { name: "-", total: false }] }),
    "name,total\n\"'=HYPERLINK(\"\"x\"\")\",-4.5\n\"a, \"\"b\"\"\nc\",\n'@sam,0\n'-,false");
  assert.equal(explorerCsv({ columns: ["note"], rows: [{ note: "\uFEFF=1" }, { note: "\ttext" }, { note: "+001" }, { note: -42 }] }),
    "note\n'\uFEFF=1\n'\ttext\n'+001\n-42");
  assert.equal(explorerCell(0), "0");
  assert.equal(explorerCell(false), "false");
  assert.equal(explorerCell(null), "");
});

test("an answer says how much of it is here, and how old its oldest part is", () => {
  const { result } = answer();
  assert.equal(explorerSummary(result), "2 rows · from raw_orders · data from 3 hours ago");
  assert.match(explorerSummary({ ...result, row_count: 4210, truncated: true }), /^The first 2 of 4,210 rows/);
  assert.match(explorerSummary({ ...result, row_count: 2, truncated: true }), /^The first 2 rows/);
  assert.match(explorerSummary({ ...result, datasets: [{ view: "a", freshness_as_of: ago(3) }, { view: "b", freshness_as_of: null }] }), /from a and b · age unknown$/);
  assert.equal(explorerSummary({ ...result, datasets: [] }), "2 rows");
});

test("a query runs once, shows its rows and opens one, and an edit says the rows are from before", async () => {
  const b4 = opened(() => answer({ freshness_warnings: ["raw_orders is 3 days old."] }));
  await b4.page.click("Write a query");
  assert.equal(b4.queries().length, 0);
  await b4.page.type("SQL", " SELECT channel, orders FROM raw_orders ");
  await b4.page.click("Run"); await settle();
  assert.deepEqual(b4.queries(), [{ businessId: "larkfield", sql: "SELECT channel, orders FROM raw_orders", limit: 200 }]);
  const seen = await b4.page.text();
  assert.match(seen, /2 rows · from raw_orders/); assert.match(seen, /Walk-in \| 12 \| — \| 0/, "an empty cell isn't a zero"); assert.match(seen, /3 days old/);
  await b4.page.click("Copy for a spreadsheet");
  assert.deepEqual(b4.copied, ["channel\torders\nWalk-in\t12\n\t0"]);
  await b4.page.click("Copy CSV");
  assert.deepEqual(b4.copied, ["channel\torders\nWalk-in\t12\n\t0", "channel,orders\nWalk-in,12\n,0"]);
  assert.match(await b4.page.text(), /Copied CSV/);
  await b4.page.type("SQL", "SELECT 1");
  assert.match(await b4.page.text(), /from the query before your change/);
  (await b4.page.settle()).filter((node) => node.type === "tr" && node.props.onClick)[1].props.onClick();
  assert.match(await b4.page.text(), /Row 2 \| channel \| No value \| orders \| 0/);
});

test("a refused query keeps what was typed, shows why, and drops the old rows", async () => {
  let reply = () => answer();
  const b4 = opened((args) => reply(args));
  await b4.page.click("Write a query"); await b4.page.type("SQL", "SELECT 1"); await b4.page.click("Run"); await settle();
  reply = () => { throw new Error("Only SELECT is allowed."); };
  await b4.page.type("SQL", "DELETE FROM raw_orders"); await b4.page.click("Run"); await settle();
  const seen = await b4.page.text();
  assert.match(seen, /Only SELECT is allowed/); assert.ok(!seen.includes("Walk-in"));
  assert.equal(b4.store.query.stateOf("larkfield").sql, "DELETE FROM raw_orders");
  reply = () => ({ result: {} }); await b4.page.click("Run"); await settle();
  assert.match(await b4.page.text(), /can't read/, "an answer without rows isn't an empty one");
  reply = () => answer({ rows: [], row_count: 0 }); await b4.page.click("Run"); await settle();
  assert.match(await b4.page.text(), /No rows match/);
});

test("a table opens as a query, and someone who can't query isn't offered one", async () => {
  const b4 = opened(() => answer());
  b4.store.query.stateOf("larkfield");
  (await b4.page.settle()).find((node) => node.type === "button" && JSON.stringify(node.props).includes("raw_orders")).props.onClick();
  await b4.page.click("Query this table");
  assert.equal(b4.store.query.stateOf("larkfield").sql, "SELECT * FROM raw_orders LIMIT 50");
  assert.equal(b4.queries().length, 0, "nothing runs until Run");
  assert.ok(!(await opened(() => answer(), {}).page.text()).includes("Write a query"));
});

// Tables as the warehouse lists them: one a tool loaded, under two names, and one worked out from it.
const TRAFFIC = { name: "ga4_daily_traffic", table: "raw_ga4_daily_traffic", layer: "raw", connector: "google-ga4", row_count: 63, last_refresh_at: ago(5) };
const VISITS = { name: "semantic_web_traffic_daily", table: "semantic_web_traffic_daily", layer: "semantic", connector: null, row_count: null, last_refresh_at: ago(5) };
const TABLES = [TRAFFIC, { ...TRAFFIC, name: "ga4_transactions", table: "raw_ga4_transactions", row_count: 0 }, { name: "raw_ga4_events", table: "raw_ga4_events", layer: "raw", connector: "ga4", row_count: 1364 }, { name: "shopify_orders", table: "raw_shopify_orders", layer: "raw", connector: "shopify", row_count: 48210 }, VISITS];
const SAID = "One row per day per channel: sessions, users and revenue.";
function warehouse(options = { query: true }, describe = null) {
  const asked = [], copied = [], opened = [];
  const store = explorerStore(async (name, args) => {
    asked.push({ name, ...args });
    if (name === "query_warehouse") return answer();
    if (name === "get_warehouse_table_csv_link") return { name: "larkfield-raw-ga4-daily-traffic-2027-01-01.csv", url: "https://app.black4.ai/api/v1/client/downloads/csv_tok.sig", expiresAt: "2027-01-01T12:05:00Z" };
    if (args.operation === "describe") return describe ? describe(args) : { result: { table: args.table, description: "", row_count: 63, schema: [{ name: "day", type: "DATE" }, { name: "new_users", type: "INT64" }, { name: "_loaded_at", type: "TIMESTAMP" }], sample: { columns: ["day", "new_users", "_loaded_at"], rows: [["2026-12-15", 41, "2026-12-16T00:00:00Z"], ["2026-12-14", null, "2026-12-16T00:00:00Z"]] } } };
    if (args.layer) return { result: { datasets: [{ ...VISITS, description: SAID }] } };
    if (args.keys) return { result: { datasets: [{ ...TRAFFIC, columns: { newUsers: "int64" } }] } };
    return { result: { datasets: TABLES } };
  });
  return { asked, copied, opened, store, page: drawn((react) => explorerScreens(react, store, options).ExplorerSection, { businessId: "larkfield", compact: true, copyText: (text) => copied.push(text), openExternal: (url) => opened.push(url) }) };
}
const openRow = async (page, title) => { const row = (await page.settle()).find((node) => node.type === "button" && node.props["data-variant"] === "row" && JSON.stringify(node.props).includes(`"${title}"`)); assert.ok(row, `a ${title} row`); row.props.onClick(); await settle(); };

test("tables are named for what they hold, under the tool they came from", () => {
  assert.equal(explorerTitle(TRAFFIC), "Traffic by day");
  assert.equal(explorerTitle(VISITS), "Web traffic by day");
  assert.equal(explorerTitle({ table: "raw_x_social_posts__964", layer: "raw", connector: "x-social--964" }), "Posts");
  assert.equal(explorerTitle({ table: "raw_search_console_ExportLog", layer: "raw", connector: "search_console" }), "Export log");
  const { ready, tools } = explorerGroups(TABLES);
  assert.deepEqual(ready, [VISITS]);
  assert.deepEqual(tools.map((group) => [group.label, group.tables.map(explorerTitle)]), [["Google Analytics", ["Events", "Traffic by day", "Transactions"]], ["Shopify", ["Orders"]]], "one tool the warehouse names two ways is one group, and empty tables come last");
  assert.equal(explorerGroups([{ table: "raw_acme_leads", layer: "raw", connector: "acme" }], [{ sourceKey: "acme", tool: "Acme CRM (REST)" }]).tools[0].label, "Acme CRM");
  assert.deepEqual(explorerFilterDatasets(TABLES, { query: "analytics traffic" }), [TRAFFIC]);
  assert.deepEqual(explorerFilterDatasets(TABLES, { query: "raw_shopify" }).length, 1, "the warehouse's own name still finds it");
  assert.equal(explorerGist(`${SAID} Joined nightly.`), SAID.slice(0, -1));
  assert.equal(explorerGist("Sales at v1.2 prices"), "Sales at v1.2 prices");
  assert.deepEqual(["INT64", "string", "TIMESTAMP", "DATE", "list<item: string>", "BOOL", "null"].map(explorerKind), ["Number", "Text", "Date and time", "Date", "List", "Yes or no", ""]);
});

test("the list opens on what's ready to use, says what each holds, and a search looks everywhere", async () => {
  const { page } = warehouse();
  let seen = await page.text();
  assert.match(seen, /Ready to use \(1\)/); assert.match(seen, /Web traffic by day/); assert.match(seen, /One row per day per channel/);
  assert.ok(!seen.includes("Traffic by day |"), "tables straight from a tool wait behind their own choice"); assert.ok(!/\bsemantic\b(?!_)/.test(seen) && !seen.includes("—"), "no warehouse words, and no dash where there's no count");
  await page.click("Straight from your tools (4)");
  seen = await page.text();
  assert.match(seen, /Google Analytics/); assert.match(seen, /63 rows · raw_ga4_daily_traffic/); assert.match(seen, /Empty · raw_ga4_transactions/);
  const box = (await page.settle()).find((node) => node.type === "input"); box.props.onChange({ target: { value: "traffic" }, currentTarget: { value: "traffic" } });
  seen = await page.text();
  assert.match(seen, /Web traffic by day/); assert.match(seen, /raw_ga4_daily_traffic/); assert.ok(!seen.includes("raw_shopify_orders"));
});

test("a table opens on some of its rows, and its query uses the names the warehouse knows", async () => {
  const { page, asked, copied, opened, store } = warehouse();
  await page.click("Straight from your tools (4)"); await openRow(page, "Traffic by day");
  const seen = await page.text();
  assert.deepEqual(asked.filter((call) => call.operation === "describe").map(({ table, layer }) => [table, layer]), [["raw_ga4_daily_traffic", "raw"]]);
  assert.match(seen, /As Google Analytics sent it/); assert.match(seen, /Some of its rows/); assert.match(seen, /2026-12-15 \| 41/); assert.match(seen, /new_users/);
  assert.ok(!/_loaded_at \|.*2026-12-15/.test(seen), "the warehouse's own columns aren't among the rows");
  await page.click("Copy CSV");
  assert.deepEqual(copied, ["day,new_users\n2026-12-15,41\n2026-12-14,"]);
  assert.match(await page.text(), /Copied CSV/);
  await page.click("Download CSV"); await settle();
  assert.deepEqual(asked.filter((call) => call.name === "get_warehouse_table_csv_link"), [{ name: "get_warehouse_table_csv_link", businessId: "larkfield", table: "raw_ga4_daily_traffic", limit: 500 }]);
  assert.deepEqual(opened, ["https://app.black4.ai/api/v1/client/downloads/csv_tok.sig"]);
  await page.click("Query this table");
  assert.equal(store.query.stateOf("larkfield").sql, "SELECT * FROM raw_ga4_daily_traffic LIMIT 50", "its other name isn't a table the warehouse has");
});

test("someone who can't read rows sees columns only, and a table that can't be described still shows them", async () => {
  const closed = warehouse({});
  await closed.page.click("Straight from your tools (4)"); await openRow(closed.page, "Traffic by day");
  let seen = await closed.page.text();
  assert.ok(!closed.asked.some((call) => call.operation === "describe"), "rows are never asked for"); assert.match(seen, /newUsers/); assert.ok(!seen.includes("Some of its rows") && !seen.includes("Query this table") && !seen.includes("In a query") && !seen.includes("Copy CSV") && !seen.includes("Download CSV"));
  const odd = warehouse({ query: true }, () => { throw new Error("no"); });
  await odd.page.click("Straight from your tools (4)"); await openRow(odd.page, "Traffic by day");
  seen = await odd.page.text();
  assert.match(seen, /Columns \(1\)/); assert.ok(!seen.includes("Try again"));
});

test("with many tables each tool is one line, and coming back finds it still open", async () => {
  const b4 = warehouse(), more = Array.from({ length: 12 }, (_, i) => ({ name: `shopify_t${i}`, table: `raw_shopify_t${i}`, layer: "raw", connector: "shopify", row_count: 5 }));
  TABLES.push(...more);
  try {
    await b4.page.click("Straight from your tools (16)");
    assert.match(await b4.page.text(), /Google Analytics \| 3 tables \| Shopify \| 13 tables/);
    const trigger = (await b4.page.settle()).find((node) => node.type === "button" && node.props["aria-expanded"] === false && JSON.stringify(node.props).includes("Google Analytics")); trigger.props.onClick();
    await openRow(b4.page, "Traffic by day"); await b4.page.click("Explorer");
    assert.match(await b4.page.text(), /raw_ga4_daily_traffic/);
  } finally { TABLES.splice(-more.length); }
});

test("both downloads pass only the exact app attachment URL to the browser", async () => {
  const prefix = "https://app.black4.ai/api/v1/client/downloads/";
  const url = prefix + "b_0-d.Yz_1-a";
  for (const bad of [
    url.replace("app.", "api."), url.replace("https:", "http:"), url.replace(".ai/", ".ai.example/"),
    url.replace(".ai/", ".ai@example.org/"), url + "?x=1", url + "#target", url + "/next",
    prefix + "..", prefix + "one", prefix + "one.two.three", prefix + "a.%2Fb", [url], null,
  ]) {
    const call = async () => ({ data: { url: bad } });
    await assert.rejects(explorerStore(call).tableCsvLink("larkfield", "orders"), /didn't send a link/);
    await assert.rejects(companyAccessStore(call).downloadLink("larkfield"), /didn't send a link/);
  }
  const call = async () => ({ ok: true, data: { url } });
  assert.equal(await explorerStore(call).tableCsvLink("larkfield", "orders"), url);
  assert.equal(await companyAccessStore(call).downloadLink("larkfield"), url);
});
