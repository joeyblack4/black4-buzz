import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");

function loadWorkspaceHelpers() {
  const code = [
    read("kit/buzz-ui.js"),
    "const panelUnwrap = (x) => x?.data ?? x;",
    read("src/workspace/home-data.js").replace(/^export /gm, ""),
    read("src/workspace/activity-model.js"),
    read("src/workspace/activity-data.js"),
    read("src/workspace/activity-ui.js"),
    read("src/workspace/explorer-model.js"),
    read("src/workspace/explorer-query.js").replace(/^export /gm, ""),
    read("src/workspace/explorer-data.js"),
    read("src/workspace/explorer-ui.js"),
    read("src/workspace/apps-model.js"),
    read("src/workspace/apps-data.js"),
    read("src/workspace/apps-ui.js"),
    "return { activityFilterEvents, activityTotals, activityStore, activityScreens, explorerGroups, explorerFilterDatasets, explorerRowCount, explorerColumnsList, explorerStore, explorerScreens, appsListNormalized, appsHealthChip, appsRecordEntries, appsActionsList, appsStore, appsScreens };",
  ].join("\n\n");
  return new Function(code)();
}

const W = loadWorkspaceHelpers();

test("activity model & store: filters events, computes totals, and paginates with nextBefore", async () => {
  const calls = [];
  const store = W.activityStore(async (name, args) => {
    calls.push({ name, args });
    if (args.before) {
      return {
        events: [{ id: "e2", kind: "context_edited", kindLabel: "Context edited", at: "2026-12-10T00:00:00Z", subject: "GOALS.md", agent: "Ops Bot", model: "gemini" }],
        nextBefore: null,
      };
    }
    return {
      byAgent: [{ agent: "Ops Bot", published: 4, decided: 3, approved: 3, rejected: 0, changesRequested: 0, approvalRate: 1, executed: 2, wentLive: 2, contextEdits: 5, agentWrites: 1 }],
      byModel: [{ model: "gemini", published: 4, decided: 3, approved: 3, rejected: 0, changesRequested: 0, approvalRate: 1, executed: 2, wentLive: 2, contextEdits: 5, agentWrites: 1 }],
      events: [{ id: "e1", kind: "review_published", kindLabel: "Review published", at: "2026-12-15T00:00:00Z", subject: "Update homepage copy", agent: "Ops Bot", model: "gemini" }],
      nextBefore: "cursor-1",
    };
  });

  await store.load("biz-1");
  assert.equal(store.stateOf("biz-1").events.length, 1);
  assert.deepEqual(W.activityTotals(store.stateOf("biz-1").data), {
    published: 4, decided: 3, approved: 3, rejected: 0, changesRequested: 0,
    executed: 2, wentLive: 2, contextEdits: 5, agentWrites: 1, approvalRate: 100,
  });

  await store.loadMore("biz-1");
  assert.equal(store.stateOf("biz-1").events.length, 2);
  assert.equal(calls[1].args.before, "cursor-1");
  assert.equal(W.activityFilterEvents(store.stateOf("biz-1").events, { filter: "context" }).length, 1);
  assert.equal(W.activityFilterEvents(store.stateOf("biz-1").events, { query: "homepage" }).length, 1);
});

test("explorer model & store: lists warehouse tables compactly and loads column schema on demand", async () => {
  const calls = [];
  const store = W.explorerStore(async (name, args) => {
    calls.push({ name, args });
    if (args.compact) {
      return {
        result: {
          datasets: [
            { name: "orders", table: "raw.orders", layer: "raw", connector: "shopify", row_count: 15200, column_count: 12, last_refresh_at: "2026-12-15T12:00:00Z" },
            { name: "daily_revenue", table: "semantic.daily_revenue", layer: "semantic", connector: null, row_count: 365, column_count: 5, last_refresh_at: "2026-12-15T12:00:00Z" },
          ],
        },
      };
    }
    return {
      result: {
        datasets: [
          { name: "orders", table: "raw.orders", layer: "raw", connector: "shopify", description: "Store orders", row_count: 15200, columns: { order_id: "STRING", total_usd: { type: "NUMERIC", description: "Gross total" } }, last_refresh_at: "2026-12-15T12:00:00Z" },
        ],
      },
    };
  });

  await store.load("biz-1");
  const list = store.stateOf("biz-1").datasets;
  assert.equal(list.length, 2);
  assert.equal(W.explorerGroups(list).ready[0].name, "daily_revenue");
  assert.deepEqual(W.explorerGroups(list).tools.map((group) => [group.label, group.tables.length]), [["Shopify", 1]]);
  assert.equal(W.explorerRowCount(15200), "15K rows");

  await store.loadDetail("biz-1", list.find((d) => d.name === "orders"));
  const cols = W.explorerColumnsList(store.stateOf("biz-1").details.get("raw.orders").dataset.columns);
  assert.deepEqual(cols.map((c) => [c.name, c.type]), [["order_id", "STRING"], ["total_usd", "NUMERIC"]]);
  assert.equal(calls.at(-1).args.keys[0], "orders");
});

test("apps model & store: lists apps, inspects records, and runs recovery with attribution", async () => {
  const calls = [];
  const store = W.appsStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "inspect_managed_app" && !args.pluginId) {
      return { apps: [{ pluginId: "plug_install", name: "Install Tracker" }] };
    }
    if (name === "inspect_managed_app" && args.recordId) {
      return { record: { recordId: args.recordId, revision: 2, values: { status: "scheduled", confirmed: true } } };
    }
    if (name === "inspect_managed_app") {
      return {
        pluginId: "plug_install",
        name: "Install Tracker",
        version: "1.2.0",
        health: { state: "failed", errorCode: "timeout", message: "Timed out" },
        rollbackTo: "1.1.0",
        canRecover: true,
        actions: { confirm: { label: "Confirm install", mode: "update" } },
        page: { records: [{ recordId: "rec-1", revision: 2, updatedAt: "2026-12-15T00:00:00Z", label: "Job 104" }], next: null },
      };
    }
    if (name === "recover_managed_app") return { activeVersion: "1.1.0" };
    return {};
  });

  await store.load("biz-1");
  assert.equal(store.stateOf("biz-1").apps.length, 1);

  await store.loadApp("biz-1", "plug_install");
  assert.equal(W.appsHealthChip(store.stateOf("biz-1").details.get("plug_install").data).tone, "amber");

  await store.loadRecord("biz-1", "plug_install", "rec-1");
  assert.deepEqual(W.appsRecordEntries(store.stateOf("biz-1").records.get("plug_install:rec-1").data.values), [
    { key: "status", value: "scheduled" },
    { key: "confirmed", value: "Yes" },
  ]);

  const res = await store.recover("biz-1", "plug_install", { action: "rollback", expectedVersion: "1.2.0" });
  assert.equal(res.ok, true);
  assert.ok(calls.some((c) => c.name === "recover_managed_app" && c.args.action === "rollback"));
});

test("new workspace screens use only Buzz UI kit (zero className, zero style, zero raw inputs)", () => {
  for (const file of ["src/workspace/activity-ui.js", "src/workspace/explorer-ui.js", "src/workspace/apps-ui.js"]) {
    const src = read(file).replace(/\/\/[^\n]*/g, "");
    assert.equal(/\bclassName\b/.test(src), false, `${file} must not use className`);
    assert.equal(/\bstyle\s*:/.test(src), false, `${file} must not use inline style`);
    assert.equal(/h\(["'](?:input|button|select|textarea)["']/.test(src), false, `${file} must not use raw controls`);
  }
});

test("activity, explorer, and apps views render cleanly with shared visual kit components", async () => {
  const { drawn } = await import("./drawn.mjs");

  const actStore = W.activityStore(async () => ({
    byAgent: [
      { agent: "Ops Bot", published: 4, decided: 3, approved: 3, rejected: 0, changesRequested: 0, approvalRate: 1, executed: 2, wentLive: 2, contextEdits: 5, agentWrites: 1 },
      { agent: "Scout", published: 2, decided: 2, approved: 1, rejected: 1, changesRequested: 0, approvalRate: 0.5, executed: 1, wentLive: 1, contextEdits: 0, agentWrites: 0 },
    ],
    byModel: [{ model: "gemini", published: 6, decided: 5, approved: 4, rejected: 1, changesRequested: 0, approvalRate: 0.8, executed: 3, wentLive: 3, contextEdits: 5, agentWrites: 1 }],
    events: [{ id: "e1", kind: "change_published", kindLabel: "Went live", at: "2026-12-15T00:00:00Z", subject: "Updated homepage copy", agent: "Ops Bot", model: "gemini" }],
    nextBefore: null,
  }));
  const actScreen = drawn((react) => W.activityScreens(react, actStore).ActivityView, { businessId: "biz-1", compact: true });
  const actText = await actScreen.text();
  assert.match(actText, /Last 28 days/);
  assert.match(actText, /Published/);
  assert.match(actText, /Went live/);
  assert.match(actText, /Direct edits/);
  assert.match(actText, /Updated homepage copy/);

  const expStore = W.explorerStore(async (name, args) => {
    if (args.compact) {
      return {
        result: {
          datasets: [
            { name: "orders", table: "raw.orders", layer: "raw", connector: "shopify", row_count: 15200, column_count: 12, last_refresh_at: "2026-12-15T12:00:00Z" },
            { name: "daily_revenue", table: "semantic.daily_revenue", layer: "semantic", connector: null, row_count: 365, column_count: 5, last_refresh_at: "2026-12-15T12:00:00Z" },
          ],
        },
      };
    }
    return { result: { datasets: [{ name: "orders", table: "raw.orders", layer: "raw", connector: "shopify", description: "Store orders", row_count: 15200, columns: { order_id: "STRING" } }] } };
  });
  const expScreen = drawn((react) => W.explorerScreens(react, expStore, { query: true }).ExplorerSection, { businessId: "biz-1", compact: true });
  const expText = await expScreen.text();
  assert.match(expText, /Write a query/);
  assert.match(expText, /Revenue by day/);
  assert.match(expText, /Straight from your tools/);

  const appStore = W.appsStore(async (name, args) => {
    if (!args.pluginId) return { apps: [{ pluginId: "plug_install", name: "Install Tracker" }] };
    return {
      pluginId: "plug_install",
      name: "Install Tracker",
      version: "1.2.0",
      health: { state: "failed", errorCode: "timeout", message: "Timed out" },
      rollbackTo: "1.1.0",
      canRecover: true,
      actions: { confirm: { label: "Confirm install", mode: "update" } },
      page: { records: [], next: null },
    };
  });
  const appScreen = drawn((react) => W.appsScreens(react, appStore, { canManage: true }).AppsSection, { businessId: "biz-1", compact: true });
  assert.match(await appScreen.text(), /Install Tracker/);
  await appScreen.click("Install Trackerplug_install");
  await appScreen.settle();
  const appDetailText = await appScreen.text();
  assert.match(appDetailText, /Needs attention/);
  assert.match(appDetailText, /Timed out/);
  assert.match(appDetailText, /Roll back/);
});
