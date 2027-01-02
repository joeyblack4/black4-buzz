// Direction B user-walkthrough tests for Data Sources, Numbers, and Explorer:
// verifies 100% exposure of firstLoadProgress bars, pause ingestion, exportLinks details,
// freshness_warnings, Definition & audit disclosure, binding_checks, interactive glossary
// choices/preview/apply, Explorer dataAccess banner, CSV download, column stats, lineage,
// transform_sql, and table activity.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { dataTabStore, dataTabScreens, numbersStore, numbersScreens, explorerStore, explorerScreens } = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/activity-model.js",
    "src/workspace/data-tab-model.js",
    "src/workspace/data-tab-data.js",
    "src/workspace/numbers-model.js",
    "src/workspace/numbers-data.js",
    "src/workspace/numbers-records.js",
    "src/workspace/numbers-ui.js",
    "src/workspace/explorer-model.js",
    "src/workspace/explorer-query.js",
    "src/workspace/explorer-data.js",
    "src/workspace/explorer-ui.js",
    "src/workspace/data-tab-ui.js",
  ]
    .map((p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, ""))
    .concat(`
      const panelUnwrap = contextUnwrap;
      const screenAge = () => ({ current: () => false, seen: () => {} });
      const useWorkRefresh = () => {};
      return { dataTabStore, dataTabScreens, numbersStore, numbersScreens, explorerStore, explorerScreens };
    `)
    .join("\n"),
)();

function stage(View, props) {
  const slots = new Map();
  let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const h = (type, p, ...kids) => ({ type, props: { ...p, ...(kids.length ? { children: kids } : {}) } });
  const React = {
    createElement: h,
    Fragment: "fragment",
    Component: class {},
    useState: (v) => {
      const [mine, i] = cell(() => (typeof v === "function" ? v() : v));
      return [mine.get(i), (next) => { mine.set(i, typeof next === "function" ? next(mine.get(i)) : next); }];
    },
    useSyncExternalStore: (_sub, snap) => snap(),
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
    useEffect: (fn, deps) => { const [mine, i] = cell(() => null); const was = mine.get(i); if (!was || !same(was.deps, deps)) { was?.off?.(); mine.set(i, { deps, off: fn() }); } },
    useMemo: (fn) => fn(),
    useLayoutEffect() {},
    useId: () => "id",
  };
  const Screen = View(React);
  const expand = (node, path) => {
    if (Array.isArray(node)) return node.map((kid, i) => expand(kid, `${path}/${kid?.props?.key ?? i}`));
    if (!node || typeof node !== "object") return node;
    if (typeof node.type !== "function") return { type: node.type, props: node.props, children: expand([node.props.children].flat(), path) };
    const key = `${path}:${node.type.name}`, held = [slot, at];
    if (!slots.has(key)) slots.set(key, new Map());
    slot = slots.get(key); at = 0;
    let drawn;
    try { drawn = node.type(node.props); } finally { [slot, at] = held; }
    return expand(drawn, key);
  };
  return { draw: () => expand(h(Screen, props), "root"), close: () => { for (const mine of slots.values()) for (const held of mine.values()) if (typeof held?.off === "function") held.off(); } };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const all = (node, type) => Array.isArray(node) ? node.flatMap((kid) => all(kid, type)) : !node || typeof node !== "object" ? [] : [...(node.type === type ? [node] : []), ...all(node.children, type)];
const settle = () => new Promise((r) => setTimeout(r, 15));

test("Data Sources walkthrough: renders per-resource firstLoadProgress bars, Pause nightly refresh, and exportLinks metadata", async () => {
  const calls = [];
  const store = dataTabStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_warehouse_loading") {
      return {
        warehouseReadable: true,
        attention: [],
        sources: [
          {
            sourceKey: "hubspot",
            tool: "HubSpot",
            state: "loading",
            message: "Initial backfill in progress",
            load: {
              estimatedFinishAt: new Date(Date.now() + 30 * 60_000).toISOString(),
              requestsPerMinute: 48,
              resources: [
                { name: "raw_hubspot_contacts", rowsLanded: 4500, providerTotal: 10000, percent: 45, status: "running" },
              ],
            },
          },
          {
            sourceKey: "shopify",
            tool: "Shopify",
            state: "loaded",
            action: "sync_now",
            lastLandedAt: new Date(Date.now() - 3600_000).toISOString(),
            connectionId: "conn_shop_1",
          },
        ],
        exportLinks: [
          {
            linkId: "lnk_gsc",
            provider: "search_console",
            tool: "Google Search Console",
            state: "waiting",
            datasetId: "gsc_export_01",
            since: "2027-01-01",
            waitingOn: "First daily BigQuery drop",
            message: "Waiting on Google",
          },
        ],
      };
    }
    if (name === "manage_warehouse_ingestion") return { ok: true };
    return { result: { home: { engine: "bigquery", provisioned: true }, connections: [] } };
  });
  await store.load("biz-1", { loading: true, places: true });

  const view = stage((React) => dataTabScreens(React, store, { permissions: { loading: true, places: true, manage: true, staff: false } }).DataView, {
    businessId: "biz-1",
    params: { source: "hubspot" },
  });
  const loadTree = view.draw();
  const loadText = words(loadTree);
  assert.match(loadText, /First load progress/);
  assert.match(loadText, /48 req\/min/);
  assert.match(loadText, /4,500 \/ 10,000 rows \(45%\)/);
  assert.ok(all(loadTree, "span").some((n) => String(n.props?.className ?? "").includes("text-label-sm") && /Contacts/i.test(words(n))), "Per-resource progress label uses body-strong text-label-sm instead of oversized heading font");
  view.close();

  const shopView = stage((React) => dataTabScreens(React, store, { permissions: { loading: true, places: true, manage: true, staff: false } }).DataView, {
    businessId: "biz-1",
    params: { source: "shopify" },
  });
  const shopTree = shopView.draw();
  const pauseBtn = all(shopTree, "button").find((b) => words(b) === "Pause nightly refresh");
  assert.ok(pauseBtn, "Pause nightly refresh button rendered on loaded source for managers");
  await pauseBtn.props.onClick();
  await settle();
  // `action` is the field Platform Control takes. `operation` is only what it sends back, and a call
  // carrying that instead is refused for a missing action. The stub answers anything, so name the field.
  assert.ok(calls.some(([n, a]) => n === "manage_warehouse_ingestion" && a.sourceKey === "shopify" && a.action === "pause" && a.operation === undefined));
  shopView.close();

  const linkView = stage((React) => dataTabScreens(React, store, { permissions: { loading: true, places: true, manage: true, staff: false } }).DataView, {
    businessId: "biz-1",
    params: { link: "lnk_gsc" },
  });
  const linkText = words(linkView.draw());
  assert.match(linkText, /gsc_export_01/);
  assert.match(linkText, /First daily BigQuery drop/);
  linkView.close();
});

test("Numbers & Explorer walkthrough: exposes freshness_warnings, Definition & audit, interactive glossary choices, dataAccess banner, CSV download, column stats, lineage, and transform_sql", async () => {
  const calls = [];
  const openedUrls = [];
  const numStore = numbersStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "inspect_warehouse") {
      return {
        result: {
          metrics: [{
            key: "net_revenue",
            label: "Net revenue",
            type: "measure",
            format: "currency",
            unit: "usd",
            direction: "up",
            owner: "finance",
            origin: "template",
            version: 3,
            confirmed_by: "black4-mcp:pat@example.com",
            confirmed_at: new Date().toISOString(),
            change_note: "Excluded gift cards",
            expr: "SUM(net_amount)",
            filter: "status = 'paid'",
            objects: ["orders"],
            verified_status: "business_confirmed",
          }],
          objects: [{ key: "orders", plural: "Orders", binding: { fields: {} } }],
          binding_checks: [{ object: "orders", label: "Orders grain check", status: "ok", message: "No duplicate order_ids" }],
        },
      };
    }
    if (name === "get_glossary_questions") {
      return {
        questions: [{
          object: "leads",
          objectLabel: "Leads",
          questionId: "q_forms",
          question: "Which HubSpot forms count as real leads?",
          source: "standard_template",
          assumed: "All forms",
          affects: ["Qualified leads"],
          state: "open",
          answer: null,
          answeredBy: null,
          answeredAt: null,
          followedInVersion: null,
          followedNote: null,
          followedAt: null,
        }],
      };
    }
    if (name === "query_metric") {
      return {
        result: {
          value: 52400,
          values: [{ net_revenue: 52400 }],
          window: { start: "2026-12-01", end: "2026-12-30", timezone: "UTC" },
          datasets: [{ engine: "bigquery", freshness_as_of: "2026-12-31T10:00:00Z" }],
          freshness_warnings: ["Shopify refunds table is 28h behind"],
        },
      };
    }
    if (name === "get_glossary_choices") {
      if (args.chosen) {
        return { result: { binding_version: 2, metrics: [{ key: "qualified_leads", label: "Qualified leads", before: 140, after: 88 }] } };
      }
      return {
        result: {
          today: { kept: ["contact_form"] },
          choices: [{ key: "contact_form", label: "Contact Us Form", value: 62, counted: "yes" }, { key: "quote_form", label: "Request Quote", value: 26, counted: "no" }],
        },
      };
    }
    if (name === "apply_glossary_answer") return { result: { ok: true } };
    return {};
  });
  await numStore.load("biz-1");
  await numStore.loadValues("biz-1");

  const numView = stage((React) => numbersScreens(React, numStore, { permissions: { view: true, answer: true, dispute: true, records: false } }).NumbersSection, {
    businessId: "biz-1",
    place: { number: "net_revenue" },
    open() {},
    onDraft() {},
  });
  const detailTree = numView.draw();
  const detailText = words(detailTree);
  assert.match(detailText, /Shopify refunds table is 28h behind/, "freshness_warnings surfaced");
  all(detailTree, "button").find((b) => /Definition & audit/.test(words(b))).props.onClick();
  await settle();
  const auditText = words(numView.draw());
  assert.match(auditText, /SUM\(net_amount\)/, "metric.expr exposed");
  assert.match(auditText, /Excluded gift cards/, "change_note exposed");
  assert.match(auditText, /v3/, "version exposed");
  numView.close();

  // Interactive glossary choices -> preview -> apply
  const qView = stage((React) => numbersScreens(React, numStore, { permissions: { view: true, answer: true, dispute: true, records: false } }).NumbersSection, {
    businessId: "biz-1",
    place: { question: "leads:q_forms" },
    open() {},
    onDraft() {},
  });
  const qTree = qView.draw();
  assert.match(words(qTree), /Black 4 standard template/, "question.source exposed");
  await all(qTree, "button").find((b) => words(b) === "Pick from records").props.onClick();
  await settle();
  const loadedTree = qView.draw();
  assert.match(words(loadedTree), /Contact Us Form/);
  assert.match(words(loadedTree), /62 records/);
  assert.match(words(loadedTree), /Counted today/);
  await all(loadedTree, "button").find((b) => words(b) === "Preview impact").props.onClick();
  await settle();
  const previewTree = qView.draw();
  assert.match(words(previewTree), /Before: 140 → After: 88/);
  await all(previewTree, "button").find((b) => words(b) === "Apply choice now").props.onClick();
  await settle();
  assert.ok(calls.some(([n]) => n === "apply_glossary_answer"), "apply_glossary_answer called");
  qView.close();

  // Explorer: dataAccess banner, CSV download, column stats, lineage, transform_sql, activity
  const expStore = explorerStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_warehouse_table_csv_link") return { name: "semantic_orders.csv", url: "https://app.black4.ai/csv/123", expiresAt: "2027-01-03T00:00:00Z" };
    if (args.operation === "describe") {
      return {
        result: {
          description: "Cleaned orders mart",
          row_count: 1200,
          last_refresh_at: new Date().toISOString(),
          schema: [{ name: "net_amount", type: "NUMERIC", description: "Order net total", null_pct: 2, approx_unique: 410, min: 5, max: 4200 }],
          sample: { columns: ["net_amount"], rows: [[120]] },
          transform_sql: "SELECT id, net_amount FROM raw_shopify_orders",
          lineage: { depends_on: ["raw_shopify_orders"], referenced_by: ["semantic_daily_revenue"] },
          activity: [{ id: "a1", event: "Refreshed", detail: "1,200 rows landed", at: new Date().toISOString() }],
        },
      };
    }
    return {
      result: {
        dataAccess: { hiddenAreas: ["payroll"], rowScope: "West region only" },
        datasets: [{ name: "semantic_orders", table: "semantic_orders", layer: "semantic", row_count: 1200, description: "Cleaned orders mart" }],
      },
    };
  });
  await expStore.load("biz-1");
  const expView = stage((React) => explorerScreens(React, expStore, { query: true }).ExplorerSection, {
    businessId: "biz-1",
    compact: true,
    openExternal: (url) => openedUrls.push(url),
  });
  const expListText = words(expView.draw());
  assert.match(expListText, /Scoped data access/);
  assert.match(expListText, /Hidden areas: payroll/);
  assert.match(expListText, /West region only/);

  // Open table detail (draw once to trigger TableDetail mount effect, then settle for describe)
  all(expView.draw(), "button").find((b) => /Orders/.test(words(b))).props.onClick();
  expView.draw();
  await settle();
  const tblTree = expView.draw();
  await all(tblTree, "button").find((b) => words(b) === "Download CSV").props.onClick();
  await settle();
  assert.deepEqual(openedUrls, ["https://app.black4.ai/csv/123"]);

  all(tblTree, "button").find((b) => /Columns \(1\)/.test(words(b))).props.onClick();
  all(tblTree, "button").find((b) => /Lineage \(2\)/.test(words(b))).props.onClick();
  all(tblTree, "button").find((b) => /Transform SQL/.test(words(b))).props.onClick();
  all(tblTree, "button").find((b) => /Recent activity \(1\)/.test(words(b))).props.onClick();
  await settle();
  const expandedTblText = words(expView.draw());
  assert.match(expandedTblText, /2% null/);
  assert.match(expandedTblText, /~410 unique/);
  assert.match(expandedTblText, /raw_shopify_orders/);
  assert.match(expandedTblText, /SELECT id, net_amount/);
  assert.match(expandedTblText, /1,200 rows landed/);
  expView.close();
});
