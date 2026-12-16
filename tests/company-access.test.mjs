import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workspaceCall } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/company-tab-model.js",
    "src/workspace/company-access-model.js",
    "src/workspace/company-access-data.js",
    "src/workspace/company-tools-model.js",
    "src/workspace/company-tools-ui.js",
    "src/workspace/company-access-ui.js",
  ]
    .map((path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat(
      "const companyParts = () => ({}), bindingToolLogo = () => null;",
      "return { companyAccessStore, companyAccessScreens, accessGroupsList, accessMembers, accessAreasBySource, accessCompanyPolicy, accessGroupPolicy, accessDataSelectionWords, accessCanGrantArea, accessLogRow, accessGroupProblem, accessTimezoneProblem, companyPlace };",
    )
    .join("\n"),
)();

const {
  companyAccessStore,
  companyAccessScreens,
  accessGroupsList,
  accessMembers,
  accessAreasBySource,
  accessCompanyPolicy,
  accessGroupPolicy,
  accessDataSelectionWords,
  accessCanGrantArea,
  accessLogRow,
  accessGroupProblem,
  accessTimezoneProblem,
  companyPlace,
} = mod;

const business = { businessId: "alpine", name: "Alpine Bakery" };

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (typeof node === "object") {
    const parts = [];
    for (const k of ["title", "description", "subtitle", "label", "message", "value"]) {
      if (typeof node.props?.[k] === "string") parts.push(node.props[k]);
    }
    for (const k of ["header", "trailing", "actions", "children"]) {
      if (node.props?.[k] != null) parts.push(textOf(node.props[k]));
    }
    if (Array.isArray(node.children)) parts.push(node.children.map(textOf).join(" "));
    return parts.filter(Boolean).join(" ");
  }
  return "";
}

function renderTree(element) {
  if (element == null || typeof element !== "object") return element;
  if (Array.isArray(element)) return element.map(renderTree);
  if (typeof element.type === "function") {
    return renderTree(element.type({ ...(element.props ?? {}), children: element.children }));
  }
  return {
    ...element,
    props: element.props
      ? Object.fromEntries(
          Object.entries(element.props).map(([k, v]) => [k, v && typeof v === "object" && ("type" in v || Array.isArray(v)) ? renderTree(v) : v]),
        )
      : {},
    children: Array.isArray(element.children) ? element.children.map(renderTree) : [],
  };
}

function makeReact() {
  const states = [];
  let idx = 0;
  return {
    reset() { idx = 0; },
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: ({ children }) => children,
    useId: () => `id-${idx++}`,
    useRef: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = { current: init };
      return states[i];
    },
    useState: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
    },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useSyncExternalStore: (_, snap) => snap(),
  };
}

test("company access model formats groups, data areas, log rows and validation", () => {
  const access = {
    memberships: [
      { workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active", agent: false },
      { workosUserId: "u2", name: "Bot", email: "bot@alpine.test", status: "active", agent: true },
    ],
    toolAccess: {
      groups: [
        { groupId: "g2", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] },
        { groupId: "g1", name: "Finance", all: true, allowed: [], members: [] },
      ],
    },
  };
  assert.deepEqual(accessGroupsList(access).map((g) => g.name), ["Finance", "Sales"]);
  assert.deepEqual(accessMembers(access).map((m) => m.name), ["Pat"]);

  const areas = [
    { id: "shopify.sales", source: "shopify", sourceLabel: "Shopify", label: "Orders & sales" },
    { id: "shopify.inventory", source: "shopify", sourceLabel: "Shopify", label: "Products & inventory" },
    { id: "marketing.ga4", source: "marketing", sourceLabel: "Marketing", label: "Google Analytics" },
  ];
  assert.equal(accessAreasBySource(areas).length, 2);
  assert.equal(accessDataSelectionWords({ all: false, areas: ["shopify.sales", "marketing.ga4"] }, areas), "Orders & sales, Google Analytics");
  assert.equal(accessDataSelectionWords({ all: true, areas: [] }, areas), "All data areas");
  assert.equal(accessCanGrantArea({ all: false, areas: ["shopify.sales"] }, "shopify.sales"), true);
  assert.equal(accessCanGrantArea({ all: false, areas: ["shopify.sales"] }, "marketing.ga4"), false);

  const dataAccess = {
    policies: [
      { id: "p1", subject: { kind: "company" }, selection: { all: false, areas: ["shopify.sales"] } },
      { id: "p2", subject: { kind: "group", groupId: "g2" }, selection: { all: true, areas: [] } },
    ],
  };
  assert.deepEqual(accessCompanyPolicy(dataAccess), { all: false, areas: ["shopify.sales"] });
  assert.deepEqual(accessGroupPolicy(dataAccess, "g2"), { all: true, areas: [] });

  const row = accessLogRow(
    { id: "e1", at: "2026-12-16T03:00:00Z", kind: "customer", workosUserId: "u1", agentKey: "k1", operation: "get_shopify_orders", effect: "read", outcome: "error", code: "forbidden", ms: 42 },
    new Map([["u1", { name: "Pat" }]]),
  );
  assert.equal(row.title, "get_shopify_orders");
  assert.match(row.subtitle, /Pat \(via agent\)/);
  assert.match(row.subtitle, /Error \(forbidden\)/);
  assert.equal(row.failed, true);

  assert.match(accessGroupProblem({ name: "" }), /Give the group a name/);
  assert.equal(accessGroupProblem({ name: "Sales" }), "");
  assert.match(accessTimezoneProblem("bad zone!"), /IANA timezone/);
  assert.equal(accessTimezoneProblem("America/Los_Angeles"), "");

  assert.deepEqual(companyPlace({ section: "access", view: "log" }, true), { section: "access", view: "log" });
  assert.deepEqual(companyPlace({ section: "access", view: "log" }, false), { section: "roles" });
});

test("companyAccessStore loads access, data areas, log and attributes writes via workspaceCall", async () => {
  const calls = [];
  const call = workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "list_customer_access") {
        return {
          businessId: "alpine",
          memberships: [{ workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active" }],
          invitations: [],
          toolAccess: { tools: [{ connectionId: "c1", provider: "shopify", label: "Shopify" }], groups: [{ groupId: "g1", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] }] },
        };
      }
      if (name === "get_data_access") {
        return {
          businessId: "alpine",
          enabled: true,
          ownAccess: { all: true, areas: [] },
          areas: [{ id: "shopify.sales", source: "shopify", sourceLabel: "Shopify", label: "Orders & sales" }],
          policies: [{ id: "p1", subject: { kind: "company" }, selection: { all: true, areas: [] } }],
          resources: [{ kind: "warehouse", connector: "shopify", resource: "orders", areas: ["shopify.sales"] }],
        };
      }
      if (name === "get_access_log") {
        return {
          businessId: "alpine",
          entries: [{ id: "e1", at: "2026-12-16T03:00:00Z", kind: "customer", workosUserId: "u1", operation: "get_shopify_orders", effect: "read", outcome: "ok", ms: 18 }],
          nextBefore: "e0",
        };
      }
      if (name === "set_access_group") return { businessId: "alpine", group: { groupId: "g2", name: args.name } };
      if (name === "set_data_access_default") return { businessId: "alpine", dataAccess: args.dataAccess };
      if (name === "set_reporting_timezone") return { businessId: "alpine", timezone: args.timezone, previous: null };
      return {};
    },
  );

  const store = companyAccessStore(call);
  await store.load("alpine");
  assert.equal(store.stateOf("alpine").dataAccess.enabled, true);

  await store.loadLog("alpine", { person: "u1" });
  assert.equal(store.stateOf("alpine").log.length, 1);
  assert.equal(store.stateOf("alpine").logNextBefore, "e0");

  const grp = await store.saveGroup("alpine", { name: "Ops", all: false, allowed: ["c1"], members: ["u1"] });
  assert.equal(grp.ok, true);
  const groupCall = calls.find((c) => c.name === "set_access_group");
  assert.equal(groupCall.args.requestedBy, "Pat");

  const def = await store.saveDefaultDataAccess("alpine", { all: false, areas: ["shopify.sales"] });
  assert.equal(def.ok, true);
  assert.equal(calls.find((c) => c.name === "set_data_access_default").args.requestedBy, "Pat");

  const tz = await store.saveTimezone("alpine", "America/New_York");
  assert.equal(tz.ok, true);
  const tzCall = calls.find((c) => c.name === "set_reporting_timezone");
  assert.equal(tzCall.args.timezone, "America/New_York");
  assert.equal("requestedBy" in tzCall.args, false);
});

test("companyAccessScreens renders overview, groups, data access and log views", async () => {
  const store = companyAccessStore(async (name) => {
    if (name === "list_customer_access") {
      return {
        businessId: "alpine",
        memberships: [{ workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active" }],
        invitations: [],
        toolAccess: { tools: [{ connectionId: "c1", provider: "shopify", label: "Shopify" }], groups: [{ groupId: "g1", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] }] },
      };
    }
    if (name === "get_data_access") {
      return {
        businessId: "alpine",
        enabled: true,
        ownAccess: { all: true, areas: [] },
        areas: [{ id: "shopify.sales", source: "shopify", sourceLabel: "Shopify", label: "Orders & sales" }],
        policies: [{ id: "p1", subject: { kind: "company" }, selection: { all: false, areas: ["shopify.sales"] } }],
        resources: [{ kind: "warehouse", connector: "shopify", resource: "orders", areas: ["shopify.sales"] }],
      };
    }
    if (name === "get_access_log") {
      return {
        businessId: "alpine",
        entries: [{ id: "e1", at: "2026-12-16T03:00:00Z", kind: "customer", workosUserId: "u1", operation: "get_shopify_orders", effect: "read", outcome: "ok", ms: 18 }],
        nextBefore: null,
      };
    }
    return {};
  });
  await store.load("alpine");
  await store.loadLog("alpine");

  const react = makeReact();
  const screen = companyAccessScreens(react, store, { manage: true, canTimezone: true });
  react.reset();
  const overview = textOf(renderTree(screen.View({ businessId: "alpine", place: { section: "access" }, open: () => {}, onDraft: () => {} })));
  assert.match(overview, /Access groups/);
  assert.match(overview, /Sales/);
  assert.match(overview, /Data access/);
  assert.match(overview, /Orders & sales/);
  assert.match(overview, /Access log/);
  assert.match(overview, /Reporting timezone/);

  const logReact = makeReact();
  const logScreen = companyAccessScreens(logReact, store, { manage: true, canTimezone: true });
  logReact.reset();
  const logText = textOf(renderTree(logScreen.View({ businessId: "alpine", place: { section: "access", view: "log" }, open: () => {}, onDraft: () => {} })));
  assert.match(logText, /get_shopify_orders/);
  assert.match(logText, /Pat/);
});
