import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { workspaceAdminVisible, workspaceChatTarget, installWorkspace } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "sidebar-ia-8f-")), "plugin.mjs");
writeFileSync(
  copy,
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyTabScreens, companyTabStore, companyAccessScreens, companyAccessStore, companyDetailsScreens, companyDetailsStore, toolsTabScreens, toolsTabStore, brandScreens, brandStore, contextScreens };`,
);
const mod = await import(pathToFileURL(copy));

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
    useCallback: (fn) => fn,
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
const textOf = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  return [node.props?.title, node.props?.label, node.props?.description, textOf(node.props?.children)].filter(Boolean).join(" ");
};

test("8f: workspaceAdminVisible requires the admin screen id plus manage permission, even when legacy company/tools remain in views", () => {
  const adminAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "admin", "tools"], can: ["users:manage", "business:manage", "connections:manage"] } } };
  const reviewerAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["business:view", "context:edit", "connections:view", "reviews:approve"] } } };
  const teammateAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["business:view", "context:edit", "connections:view", "work:request", "reviews:view", "reviews:approve-own"] } } };
  const viewerAccount = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["business:view", "reviews:view"] } } };
  const withoutAdminScreen = { kind: "customer", screens: { biz: { views: ["context", "company", "tools"], can: ["users:manage", "business:manage", "connections:manage"] } } };
  assert.equal(workspaceAdminVisible(adminAccount, "biz"), true);
  assert.equal(workspaceAdminVisible(reviewerAccount, "biz"), false);
  assert.equal(workspaceAdminVisible(teammateAccount, "biz"), false);
  assert.equal(workspaceAdminVisible(viewerAccount, "biz"), false);
  assert.equal(workspaceAdminVisible(withoutAdminScreen, "biz"), false);
  assert.equal(workspaceAdminVisible(adminAccount, "other"), false);
});

test("8f: old ways in route Brand, Photos, Tools, Details, and People to the right new tabs", () => {
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/businesses/harbor/context/brand"), {
    tab: "context",
    business: "harbor",
    section: "brand",
  });
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/businesses/harbor/context/photos"), {
    tab: "context",
    business: "harbor",
    section: "photos",
  });
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/integrations?businessId=harbor"), {
    tab: "admin",
    business: "harbor",
    section: "tools",
  });
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/integrations?businessId=harbor&connection=conn_1"), {
    tab: "admin",
    business: "harbor",
    section: "tools",
    tool: "conn_1",
  });
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/businesses/harbor/settings"), {
    tab: "admin",
    business: "harbor",
    section: "details",
  });
});

test("8f: Viewer, Reviewer, and Teammate open Brand via both legacy company/brand and context/brand while Admin, Tools, Details, and Data stay blocked", async () => {
  const biz = { businessId: "harbor", name: "Harbor", status: "active", buzzCommunity: { communityId: "relay:wss://harbor.example.test/" } };
  // Matches the additive-only server: company and tools stay in views for older Core, while admin and data are omitted.
  const nonAdminViews = ["work", "context", "home", "jobs", "reviews", "reports", "tools", "company", "team", "roadmap", "you"];
  const roles = [
    ["business-viewer", ["business:view", "reviews:view", "data:view"]],
    ["business-reviewer", ["business:view", "context:edit", "connections:view", "data:view", "work:request", "reviews:view", "reviews:approve"]],
    ["business-teammate", ["business:view", "context:edit", "connections:view", "data:view", "work:request", "reviews:view", "reviews:approve-own"]],
  ];
  for (const [role, can] of roles) {
    const person = {
      kind: "customer",
      email: `${role}@harbor.test`,
      businesses: [{ ...biz, admin: false }],
      screens: { harbor: { views: nonAdminViews, can } },
    };
    let page;
    const react = makeReact();
    const ctx = {
      react,
      relay: { snapshot: () => ({ origin: biz.buzzCommunity.communityId }), subscribe: () => () => {} },
      pages: { register(p) { if (p.id === "workspace") page = p; }, snapshot: () => [], subscribe: () => () => {} },
      effect() {},
    };
    const scope = installWorkspace(ctx, {
      account: () => person,
      listen: () => () => {},
      lookup: () => null,
      sections: { registerCard() {} },
      call: async () => ({ businesses: [biz] }),
    });
    await new Promise((r) => setImmediate(r));
    try {
      for (const routeParams of [
        { tab: "company", business: "harbor", section: "brand" },
        { tab: "context", business: "harbor", section: "brand" },
      ]) {
        react.reset();
        const node = page.component({ route: { params: routeParams } });
        assert.equal(node.type.name, "WorkspaceContent", `${role} must open Brand for ${JSON.stringify(routeParams)}`);
        assert.equal(node.props.params.tab, "context", `${role} routes Brand into Context`);
        assert.equal(node.props.params.section, "brand", `${role} keeps section=brand`);
      }
      for (const blocked of [
        { tab: "admin", business: "harbor" },
        { tab: "company", business: "harbor" },
        { tab: "company", business: "harbor", section: "people" },
        { tab: "company", business: "harbor", section: "details" },
        { tab: "tools", business: "harbor" },
        { tab: "team", business: "harbor" },
        { tab: "data", business: "harbor" },
      ]) {
        react.reset();
        const node = page.component({ route: { params: blocked } });
        assert.equal(node.props.title, "This screen is for your company's Admins", `${role} blocked from ${JSON.stringify(blocked)}`);
      }
    } finally {
      scope.dispose();
    }
  }
});

test("8f: Context renders Documents | Brand | Photos top tabs and opens Brand Kit inside Context", async () => {
  const react = makeReact();
  const brandStore = mod.brandStore(async (name) => {
    if (name === "list_business_brands") return { businessId: "harbor", brands: [] };
    if (name === "get_brand_context") {
      return {
        businessId: "harbor",
        state: "recorded",
        kitRevision: 1,
        colors: [],
        typography: [],
        rules: [{ id: "r1", category: "voice", title: "Warm tone", guidance: "Keep it brief.", status: "approved" }],
        assets: [],
        updatedAt: "2027-01-01T00:00:00Z",
      };
    }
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
    screens: { harbor: { views: ["context", "home", "jobs", "reviews", "reports", "tools", "company", "admin", "you"], can: ["business:view", "business:manage", "users:manage", "connections:manage", "connections:view"] } },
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

test("chat link to /profile matches My Account and opens it both with and without an active business", async () => {
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/profile"), { tab: "you" });
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/profile/"), { tab: "you" });
  assert.equal(workspaceChatTarget("https://app.black4.ai/profile?ask=11111111-2222-4333-8444-555555555555#google-asks"), null);
  assert.equal(workspaceChatTarget("https://app.black4.ai/profile?extra=1"), null);
  assert.equal(workspaceChatTarget("https://app.black4.ai/profile#section"), null);

  const bizA = { businessId: "harbor", name: "Harbor", status: "active", buzzCommunity: { communityId: "relay:wss://harbor.example.test/" } };
  const bizB = { businessId: "alder", name: "Alder", status: "active" };
  const runCase = async ({ businesses, origin, signedIn = true }) => {
    const person = signedIn ? {
      kind: "customer",
      email: "alex@harbor.test",
      businesses,
      screens: Object.fromEntries(businesses.map((b) => [b.businessId, { views: ["context", "jobs", "you"], can: ["business:view"] }])),
    } : null;
    let panel, linkChip, linkPreview;
    const react = makeReact();
    const ctx = {
      react,
      relay: { snapshot: () => ({ origin }), subscribe: () => () => {} },
      pages: { register() {}, snapshot: () => [], subscribe: () => () => {} },
      panels: { register(p) { if (p.id === "workspace") panel = p; } },
      conversation: {
        registerLink(l) { if (l.id === "business-item") linkChip = l; },
        registerLinkPreview(p) { if (p.id === "business-item") linkPreview = p; },
      },
      effect() {},
    };
    const scope = installWorkspace(ctx, {
      account: () => person,
      listen: () => () => {},
      lookup: () => null,
      sections: { registerCard() {} },
      call: async (name) => name === "list_businesses" ? { businesses } : {},
    });
    await new Promise((r) => setImmediate(r));
    try {
      const url = "https://app.black4.ai/profile";
      assert.equal(panel.matches(url), true);
      assert.equal(linkChip.matches(url), true);
      assert.equal(linkPreview.matches(url), true);
      react.reset();
      const chip = linkChip.component({ url });
      assert.equal(chip.props.label, "My Account");
      react.reset();
      const previewText = textOf(renderTree(linkPreview.component({ url, open: () => true, dismiss: () => {} })));
      assert.match(previewText, /My Account/);
      assert.doesNotMatch(previewText, /Choose a business to open/);
      if (signedIn) assert.match(previewText, /alex@harbor\.test/);
      else assert.match(previewText, /Connect to Black 4 to open/);
      react.reset();
      const opened = panel.component({ target: { url } });
      const view = opened.type(opened.props);
      return { view, rendered: view.type?.name === "PersonalYou" ? textOf(renderTree(view)) : "" };
    } finally {
      scope.dispose();
    }
  };

  // Signed in with an active business: opens WorkspaceContent directly to tab "you" (not blocked as cross-business).
  const { view: withBusiness } = await runCase({ businesses: [bizA], origin: bizA.buzzCommunity.communityId });
  assert.equal(withBusiness.type.name, "WorkspaceContent");
  assert.equal(withBusiness.props.params.tab, "you");

  // Signed in with multiple businesses and none selected: opens PersonalYou directly to My Account.
  const { view: withoutBusiness, rendered: personalText } = await runCase({ businesses: [{ ...bizA, buzzCommunity: undefined }, bizB], origin: "relay:wss://shared.example.test/" });
  assert.equal(withoutBusiness.type.name, "PersonalYou");
  assert.equal(withoutBusiness.props.params.tab, "you");
  assert.match(personalText, /My Account/);

  // Signed out: shows Connect / sign-in state cleanly.
  const { view: signedOut } = await runCase({ businesses: [], origin: "relay:wss://harbor.example.test/", signedIn: false });
  assert.match(textOf(renderTree(signedOut)), /Black 4 isn't connected|Connect/);
});
