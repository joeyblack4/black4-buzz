import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawn } from "./drawn.mjs";
import { workspaceAdminVisible, workspaceChatTarget, installWorkspace, buzzUi } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/tools-tab-data.js",
    "src/workspace/tools-tab-ui.js",
    "src/workspace/company-tab-model.js",
    "src/workspace/company-tab-data.js",
    "src/workspace/company-access-model.js",
    "src/workspace/company-access-data.js",
    "src/workspace/company-tools-model.js",
    "src/workspace/company-tools-ui.js",
    "src/workspace/company-access-ui.js",
    "src/workspace/company-brand-model.js",
    "src/workspace/company-brand-data.js",
    "src/workspace/company-brand-ui.js",
    "src/workspace/company-details.js",
    "src/workspace/company-tab-ui.js",
    "src/workspace/context-photos-ui.js",
    "src/workspace/context-ui.js",
  ]
    .map((path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat(
      "const BLACK4_PANEL_ORIGIN = 'https://app.black4.ai', panelUnwrap = x => x, contextUnwrap = x => x, contextUrlFor = () => 'https://app.black4.ai/context', bindingToolLogo = () => null, useWorkRefresh = () => {}, contextFindDoc = () => null;",
      "return { companyTabScreens, companyTabStore, companyAccessScreens, companyAccessStore, companyDetailsScreens, companyDetailsStore, toolsTabScreens, toolsTabStore, brandScreens, brandStore, contextScreens };",
    )
    .join("\n"),
)();

function makeReact() {
  let cursor = 0;
  const states = [];
  const effects = [];
  const react = {
    Fragment: Symbol.for("react.fragment"),
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
    useState(initial) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof initial === "function" ? initial() : initial;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useReducer(reducer, initial) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = initial;
      return [states[idx], (action) => { states[idx] = reducer(states[idx], action); }];
    },
    useRef(initial) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = { current: initial };
      return states[idx];
    },
    useMemo: (fn) => fn(),
    useId: () => "id-" + cursor++,
    useEffect(fn) { effects.push(fn); },
    useLayoutEffect() {},
    useSyncExternalStore: (_, get) => get(),
    reset() { cursor = 0; effects.length = 0; },
    flush() { effects.splice(0).forEach((fn) => fn()); },
  };
  return react;
}

const renderTree = (node) => {
  if (node == null || typeof node !== "object") return node;
  if (Array.isArray(node)) return node.map(renderTree);
  if (typeof node.type === "function") return renderTree(node.type(node.props ?? {}));
  return { ...node, props: { ...(node.props ?? {}), children: Array.isArray(node.props?.children) ? node.props.children.map(renderTree) : renderTree(node.props?.children) } };
};
const textOf = (node) => drawn(node).text;

test("8f: workspaceAdminVisible restricts Admin to accounts with users:manage, business:manage, or connections:manage", () => {
  const adminAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["users:manage", "business:manage", "connections:manage"] } } };
  const reviewerAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["business:view", "context:edit", "connections:view", "reviews:approve"] } } };
  const viewerAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["business:view", "reviews:view"] } } };
  assert.equal(workspaceAdminVisible(adminAccount, "biz"), true);
  assert.equal(workspaceAdminVisible(reviewerAccount, "biz"), false);
  assert.equal(workspaceAdminVisible(viewerAccount, "biz"), false);
  assert.equal(workspaceAdminVisible(adminAccount, "other"), false);
});

test("8f: brand bookmark routes into Context › Brand instead of Company", () => {
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/businesses/harbor/context/brand"), {
    tab: "context",
    business: "harbor",
    section: "brand",
  });
});

test("8f: Context renders Documents | Brand | Photos top tabs and opens Brand Kit inside Context", async () => {
  const react = makeReact();
  const brandStore = mod.brandStore(async (name) => {
    if (name === "get_brand_kit") return { businessId: "harbor", kit: { name: "Harbor", colors: [], typography: [], rules: [{ id: "r1", category: "voice", title: "Warm tone", guidance: "Keep it brief.", status: "approved" }], assets: [], updatedAt: "2027-01-01T00:00:00Z" } };
    return {};
  });
  await brandStore.load("harbor", null, { manage: true });
  const brandPart = mod.brandScreens(react, brandStore, { manage: true, staff: false, businessName: "Harbor" });
  const contextStore = {
    subscribe: () => () => {},
    version: () => 1,
    businesses: [{ businessId: "harbor", name: "Harbor" }],
    businessesLoading: false,
    businessesError: null,
    loadBusinesses: async () => {},
    loadBusiness: async () => ({ documents: [] }),
    businessState: () => ({ documents: [{ path: "notes/guide.md", title: "Guide", updatedAt: "2027-01-01T00:00:00Z" }], loadedAt: Date.now() }),
    docState: () => null,
    historyState: () => null,
    searchAssets: async () => ({ assets: [], total: 0 }),
    getAsset: async () => null,
  };
  const { ContextWorkspace } = mod.contextScreens(react, contextStore, { canEdit: true, brand: brandPart, businessName: "Harbor" });
  react.reset();
  const docsTree = renderTree(ContextWorkspace({ businessId: "harbor", embedded: true, compact: true, params: {} }));
  const docsText = textOf(docsTree);
  assert.match(docsText, /Documents/);
  assert.match(docsText, /Brand/);
  assert.match(docsText, /Photos/);

  const brandReact = makeReact();
  const brandPart2 = mod.brandScreens(brandReact, brandStore, { manage: true, staff: false, businessName: "Harbor" });
  const { ContextWorkspace: BrandContext } = mod.contextScreens(brandReact, contextStore, { canEdit: true, brand: brandPart2, businessName: "Harbor" });
  brandReact.reset();
  const brandTree = renderTree(BrandContext({ businessId: "harbor", embedded: true, compact: true, params: { section: "brand" } }));
  const brandText = textOf(brandTree);
  assert.match(brandText, /Warm tone/);
  assert.match(brandText, /Documents/);
  assert.match(brandText, /Brand/);
  assert.match(brandText, /Photos/);
});

test("8f: Admin renders People | Tools | Details | Buzz | Audit with inline role guide and Reporting timezone in Details", async () => {
  const react = makeReact();
  const companyStore = mod.companyTabStore(async (name) => {
    if (name === "list_customer_access") {
      return {
        businessId: "harbor",
        binding: { organizationId: "org_1" },
        memberships: [{ id: "m1", workosUserId: "u1", name: "Alex", email: "alex@harbor.test", roleSlug: "business-admin", status: "active" }],
        invitations: [],
        toolAccess: { tools: [], groups: [] },
        reportingTimezone: "America/Los_Angeles",
      };
    }
    return {};
  });
  await companyStore.load("harbor");
  const accessStore = mod.companyAccessStore(async (name) => {
    if (name === "list_customer_access") return { businessId: "harbor", memberships: [], invitations: [], reportingTimezone: "America/Los_Angeles" };
    return {};
  });
  await accessStore.load("harbor");
  const detailsStore = mod.companyDetailsStore(async () => ({ name: "Harbor", legalName: "Harbor LLC", website: "https://harbor.test", updatedAt: "2027-01-01T00:00:00Z" }));
  await detailsStore.load("harbor");
  const toolsStore = mod.toolsTabStore(async () => ({ connections: [] }));
  const toolsView = mod.toolsTabScreens(react, toolsStore, { permissions: { view: true, manage: true, people: true } }).ToolsView;
  const accessPart = mod.companyAccessScreens(react, accessStore, { manage: true, canTimezone: true });
  const detailsPart = mod.companyDetailsScreens(react, detailsStore, { manage: true, accessStore, TimezoneView: accessPart.TimezoneView, canTimezone: true });
  const { CompanyView } = mod.companyTabScreens(react, companyStore, {
    manage: true,
    staff: false,
    viewerEmail: "alex@harbor.test",
    businessName: "Harbor",
    parts: {
      tools: { ToolsView: toolsView, head: () => null, dismiss: toolsStore.dismiss, load: () => undefined },
      details: detailsPart,
      buzz: { View: () => null, head: () => null, dismiss: () => {}, load: () => undefined },
      audit: accessPart,
    },
  });
  react.reset();
  const peopleTree = renderTree(CompanyView({ businessId: "harbor", params: {} }));
  const peopleText = textOf(peopleTree);
  assert.match(peopleText, /Admin/);
  assert.match(peopleText, /People/);
  assert.match(peopleText, /Tools/);
  assert.match(peopleText, /Details/);
  assert.match(peopleText, /Buzz/);
  assert.match(peopleText, /Audit/);
  assert.doesNotMatch(peopleText, /\bBrand\b/);
  assert.match(peopleText, /What each role can do/);

  const detailsReact = makeReact();
  const accessPart2 = mod.companyAccessScreens(detailsReact, accessStore, { manage: true, canTimezone: true });
  const detailsPart2 = mod.companyDetailsScreens(detailsReact, detailsStore, { manage: true, accessStore, TimezoneView: accessPart2.TimezoneView, canTimezone: true });
  const { CompanyView: DetailsView } = mod.companyTabScreens(detailsReact, companyStore, {
    manage: true,
    staff: false,
    viewerEmail: "alex@harbor.test",
    businessName: "Harbor",
    parts: { details: detailsPart2, audit: accessPart2 },
  });
  detailsReact.reset();
  const detailsText = textOf(renderTree(DetailsView({ businessId: "harbor", params: { section: "details" } })));
  assert.match(detailsText, /Reporting timezone/);
  assert.match(detailsText, /Current: America\/Los_Angeles/);
});

test("8f: broken tool attention badge rolls up to Admin row in the flat sidebar", async () => {
  const biz = { businessId: "harbor", name: "Harbor", status: "active", buzzCommunity: { communityId: "relay:wss://harbor.example.test/" } };
  const admin = {
    kind: "customer",
    email: "alex@harbor.test",
    businesses: [{ ...biz, admin: true }],
    screens: { harbor: { views: ["context", "home", "jobs", "reviews", "reports", "tools", "company", "you"], can: ["business:view", "business:manage", "users:manage", "connections:manage", "connections:view"] } },
  };
  let card;
  const react = makeReact();
  const ctx = {
    react,
    relay: { snapshot: () => ({ origin: biz.buzzCommunity.communityId }), subscribe: () => () => {} },
    pages: { register() {}, snapshot: () => [], subscribe: () => () => {} },
    effect() {},
  };
  const scope = installWorkspace(ctx, {
    account: () => admin,
    listen: () => () => {},
    lookup: () => null,
    sections: { registerCard: (c) => { card = c; } },
    call: async (name) => {
      if (name === "list_businesses") return { businesses: [biz] };
      if (name === "list_connections") return { connections: [{ id: "c1", provider: "shopify", displayName: "Shopify", status: "disconnected" }] };
      if (name === "get_goals_and_jobs") return { goals: [], jobs: [] };
      if (name === "list_reports") return { reports: [] };
      return {};
    },
  });
  await new Promise((r) => setImmediate(r));
  react.reset();
  const flatten = (node) => {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return flatten(node.type(node.props));
    if (node.props?.label) return [node];
    return flatten(node.props?.children ?? node.children);
  };
  const rows = flatten(card.component({ Row: "row", setMenuActions: () => {} }));
  assert.ok(rows.some((r) => r.props.label === "Admin"));
  assert.ok(!rows.some((r) => r.props.label === "Tools"));
  assert.ok(!rows.some((r) => r.props.label === "All Features"));
  scope.dispose();
});
