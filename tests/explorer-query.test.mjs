// Data, Explorer: a person's own read-only query, what its answer covers, and copying it out.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { settle } from "./fakes.mjs";
import { explorerTableSql, explorerCell, explorerSheet, explorerSummary } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "query-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { explorerStore, explorerScreens };`);
const { explorerStore, explorerScreens } = await import(pathToFileURL(copy));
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
