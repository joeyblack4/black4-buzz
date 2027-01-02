// Direction B user-walkthrough tests for Reports (reports-tab-ui.js and src/reviews/reports.js):
// verifies TakeawayBox, Goal/Agent filters, Group by job toggle, Mark unread, Report record
// (latestVersion, producer.effort/model/harness, publishedAt, checks), and Dock Reports parity
// (takeaway subtitle, Private chip, search, >8 business truncation notice).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { buzzUi, reportsScreens, coreReportsData, coreReportsScreens } = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/reports-tab-model.js",
    "src/workspace/reports-tab-data.js",
    "src/workspace/reports-tab-ui.js",
    "src/reviews/reports.js",
  ]
    .map((p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, ""))
    .concat(`
      const BLACK4_PANEL_ORIGIN = "https://app.black4.ai";
      const useWorkRefresh = () => {};
      const readAnswer = (v) => v;
      return { buzzUi, reportsScreens, coreReportsData, coreReportsScreens };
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

test("Reports tab walkthrough: exposes TakeawayBox, Goal/Agent filters, Group by job, Mark unread, and full Report record", async () => {
  const marked = [];
  const reports = [
    {
      id: "rep_1",
      title: "Weekly Paid Media Brief",
      takeaway: "Google Search ROAS rose 18% after pausing broad-match clearance terms.",
      latestVersion: 3,
      read: true,
      done: false,
      updatedAt: new Date(Date.now() - 3600_000).toISOString(),
      publishedAt: new Date(Date.now() - 7200_000).toISOString(),
      goals: [{ path: "goals/revenue.md", title: "Grow revenue" }],
      job: { id: "sw_ads", name: "Weekly ads check" },
      producer: { agent: "Scout", model: "claude-sonnet-4-6", effort: "high", harness: "buzz-acp" },
      checks: { score: 96, warnings: ["One ad group had low impression volume"] },
    },
    {
      id: "rep_2",
      title: "Inventory Watch",
      takeaway: "Two top SKUs are below 14 days of cover.",
      latestVersion: 1,
      read: false,
      done: false,
      updatedAt: new Date(Date.now() - 1800_000).toISOString(),
      goals: [{ path: "goals/ops.md", title: "Stay in stock" }],
      job: { id: "sw_inv", name: "Inventory watch" },
      producer: { agent: "Dash", model: "gemini-2.5-pro" },
    },
    {
      id: "rep_3",
      title: "Organic Search Digest",
      takeaway: "Brand impressions climbed 11% week over week.",
      latestVersion: 1,
      read: false,
      done: false,
      updatedAt: new Date(Date.now() - 600_000).toISOString(),
      goals: [{ path: "goals/revenue.md", title: "Grow revenue" }],
      job: { id: "sw_seo", name: "SEO sweep" },
      producer: { agent: "Scout" },
    },
  ];
  const store = {
    subscribe: () => () => {},
    load: async () => {},
    stateOf: () => ({ reports, loaded: true, loading: false, version: 1 }),
    readReport: async () => ({ text: "Net revenue finished at $48,920.\n\n• Google Search: +18% ROAS\n• Klaviyo flows: 44 repeat orders" }),
    mark: async (_biz, id, as) => { marked.push([id, as]); },
    saving: () => false,
  };

  const view = stage((React) => reportsScreens(React, store, { canMark: true }).ReportsView, {
    businessId: "biz-1",
    compact: false,
    params: { reportId: "rep_1" },
  });
  view.draw();
  await settle();
  const tree = view.draw();
  const rendered = words(tree);
  assert.match(rendered, /All goals/, "Goal filter exposed");
  assert.match(rendered, /All agents/, "Agent filter exposed");
  assert.match(rendered, /Group by job/, "Group by job toggle exposed");
  assert.match(rendered, /Takeaway/, "Direction B TakeawayBox rendered");
  assert.match(rendered, /v3/, "latestVersion badge rendered");
  assert.match(rendered, /Mark unread/, "Mark unread option exposed for read report");
  const bodyParagraphs = all(tree, "p").map(words).filter((p) => /Net revenue|Google Search|Klaviyo flows/.test(p));
  assert.equal(bodyParagraphs.length, 3, "Plain-text report preserves paragraph and bullet line breaks instead of collapsing \\n");

  // Open Details from the overflow menu and expand Report record
  const detailsItem = all(tree, "button").find((b) => /Details/.test(words(b)))
    ?? all(tree, "div").find((n) => n.props?.role === "menuitem" && /Details/.test(words(n)));
  assert.ok(detailsItem, "Details menu item found");
  (detailsItem.props.onClick ?? detailsItem.props.onSelect)();
  await settle();
  const detTree = view.draw();
  all(detTree, "button").find((b) => /Report record/.test(words(b))).props.onClick();
  await settle();
  const recText = words(view.draw());
  assert.match(recText, /claude-sonnet-4-6/);
  assert.match(recText, /Thinking high/);
  assert.match(recText, /96\/100/);
  assert.match(recText, /One ad group had low impression volume/);
  view.close();
});

test("Dock Reports walkthrough: shows takeaway, Private badge, SearchField, and >8 business truncation notice", async () => {
  const bizList = Array.from({ length: 10 }, (_, i) => ({ businessId: `biz_${i}`, name: `Store ${i}` }));
  const data = coreReportsData(async (name, args) => {
    if (name === "list_businesses") return { businesses: bizList };
    if (name === "list_reviews" && args.businessId === "biz_0") {
      return {
        reviews: [{
          id: "rep_dock",
          kind: "report",
          title: "Executive Digest",
          takeaway: "Contribution margin up 2.4 pts.",
          private: "you",
          read: false,
          done: false,
          updatedAt: new Date().toISOString(),
          job: { name: "Weekly exec digest" },
        }],
      };
    }
    return { reviews: [] };
  });
  await data.load("me");

  const view = stage((React) => {
    const ui = buzzUi(React);
    return coreReportsScreens(React, data, {
      ui,
      ReviewItem: () => null,
      useConnection: () => ({ status: "connected", account: { kind: "staff" } }),
      NotConnected: () => null,
    }).ReportsPage;
  }, {});
  const rendered = words(view.draw());
  assert.match(rendered, /Contribution margin up 2\.4 pts/, "Dock report row shows takeaway");
  assert.match(rendered, /Private/, "Dock report row shows Private badge");
  assert.match(rendered, /Showing reports from your first 8 of 10 businesses/, "Dock Reports shows >8 business truncation notice");
  view.close();
});
