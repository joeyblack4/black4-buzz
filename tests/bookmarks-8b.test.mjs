import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { installWorkspace, reviewUrl, workspaceChatTarget } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "bookmarks-8b-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyTabStore, companyTabScreens, companyDetailsStore, companyDetailsScreens, brandStore, brandScreens, dataTabStore, dataTabScreens, explorerStore, explorerScreens, explorerFindDataset, workStore, jobsScreens };`);
const {
  companyTabStore, companyTabScreens, companyDetailsStore, companyDetailsScreens,
  brandStore, brandScreens, dataTabStore, dataTabScreens,
  explorerStore, explorerScreens, explorerFindDataset, workStore, jobsScreens,
} = await import(pathToFileURL(copy));

const site = "https://app.black4.ai";
const meadow = { businessId: "meadow", name: "Meadow", status: "active", buzzCommunity: { communityId: "wss://meadow.example.test" } };
const larkfield = { businessId: "larkfield", name: "Larkfield", status: "active", buzzCommunity: { communityId: "wss://larkfield.example.test" } };
const ALL_VIEWS = ["work", "context", "home", "jobs", "reviews", "reports", "tools", "data", "company", "admin", "team", "you"];
const FULL_CAN = ["business:view", "business:manage", "context:edit", "connections:view", "connections:manage", "data:view", "work:request", "reviews:view", "reviews:approve", "reviews:publish", "users:manage", "agents:build"];
const screensFor = (businesses, views = ALL_VIEWS, can = FULL_CAN) =>
  Object.fromEntries(businesses.map((b) => [b.businessId, { views, can }]));

async function flush() {
  for (let i = 0; i < 6; i += 1) await new Promise((done) => setImmediate(done));
}

function makeStatefulReact() {
  const cells = new Map();
  let path = "", at = 0, effects = [];
  const cell = (make) => {
    const key = `${path}#${at++}`;
    if (!cells.has(key)) cells.set(key, make());
    return [key, cells.get(key)];
  };
  const react = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useSyncExternalStore: (_, read) => read(),
    useState(first) {
      const [key, box] = cell(() => ({ value: typeof first === "function" ? first() : first }));
      return [box.value, (next) => { cells.get(key).value = typeof next === "function" ? next(cells.get(key).value) : next; }];
    },
    useEffect(run, deps) {
      const [, held] = cell(() => ({}));
      const depKey = deps === undefined ? Symbol("always") : deps;
      const changed = !held.ran || deps === undefined || !Array.isArray(held.deps)
        || held.deps.length !== depKey.length || depKey.some((d, i) => !Object.is(d, held.deps[i]));
      if (changed) {
        held.ran = true;
        held.deps = Array.isArray(depKey) ? [...depKey] : depKey;
        effects.push({ held, run });
      }
    },
    useReducer: () => [0, () => {}],
    useRef: (current) => cell(() => ({ current }))[1],
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  };
  /** Unwrap Workspace / StandingWorkLookup down to the rendered leaf element (WorkspaceContent, EmptyState, Skeleton, etc.). */
  function renderNode(el, where = "root") {
    effects = [];
    let cur = el, curPath = where;
    while (cur && typeof cur === "object" && typeof cur.type === "function") {
      const name = cur.type.name || "anon";
      if (name === "WorkspaceContent" || name === "EmptyState" || name === "Skeleton" || name === "Page") break;
      const [prevPath, prevAt] = [path, at];
      path = `${curPath}/${name}`;
      at = 0;
      cur = cur.type(cur.props);
      [path, at] = [prevPath, prevAt];
      curPath = `${curPath}/${name}`;
    }
    for (const item of effects) {
      try { item.cleanup?.(); } catch {}
      const cleanup = item.run();
      item.held.cleanup = typeof cleanup === "function" ? cleanup : null;
    }
    return cur;
  }
  async function settleNode(makeEl) {
    let out;
    for (let i = 0; i < 6; i += 1) {
      out = renderNode(makeEl());
      await new Promise((done) => setImmediate(done));
    }
    return renderNode(makeEl());
  }
  return { react, renderNode, settleNode };
}

async function bootWorkspace({
  businesses = [meadow, larkfield],
  origin = "wss://meadow.example.test",
  account = { kind: "staff" },
  opened = [],
  navTarget = null,
  jobsByBusiness = { meadow: ["sw_42"] },
  onCall = null,
} = {}) {
  const panels = new Map(), pages = new Map(), links = [], previews = [], calls = [];
  const SmallCard = ({ children, ...props }) => ({ type: SmallCard, props, children });
  const nav = {
    snapshot: () => (navTarget ? { entry: { target: navTarget } } : null),
    open: (dest) => { opened.push(dest); return { status: "opened" }; },
  };
  const { react, renderNode, settleNode } = makeStatefulReact();
  const ctx = {
    relay: { snapshot: () => ({ origin, viewer: "v".repeat(64) }) },
    reflect: { get: () => null },
    react,
    pages: { register: (p) => pages.set(p.id, p), snapshot: () => [...pages.values()] },
    panels: { register: (p) => panels.set(p.id, p) },
    conversation: {
      ui: { SmallCard },
      registerLink: (l) => links.push(l),
      registerLinkPreview: (p) => previews.push(p),
    },
    effect() {},
  };
  const stableAccount = account && account.screens === undefined
    ? { ...account, screens: screensFor(account.kind === "customer" && Array.isArray(account.businesses) ? account.businesses : businesses) }
    : account;
  const scope = installWorkspace(ctx, {
    account: () => stableAccount,
    listen: () => () => {},
    lookup: (key) => (key === "navigation" ? nav : null),
    sections: { registerCard() {} },
    call: async (name, args = {}) => {
      calls.push([name, args]);
      if (onCall) return onCall(name, args);
      if (name === "list_businesses") return { businesses };
      if (name === "get_standing_work") {
        const list = jobsByBusiness?.[args.businessId] ?? [];
        if (list.includes(args.standingWorkId)) return { job: { id: args.standingWorkId, name: "Job " + args.standingWorkId } };
        throw Object.assign(new Error(`No standing work ${args.standingWorkId} for this business.`), { serverCode: "standing_work_not_found" });
      }
      return {};
    },
  });
  await flush();
  return { scope, panel: panels.get("workspace"), page: pages.get("workspace"), links, previews, SmallCard, opened, calls, renderNode, settleNode };
}

test("8b: all 36 legacy bookmarks route in Buzz (every one except /w/meadow) in both side panel and full page", async () => {
  const { scope, panel, page, settleNode } = await bootWorkspace({
    businesses: [meadow, larkfield],
    origin: "wss://meadow.example.test",
    jobsByBusiness: { meadow: ["sw_42"] },
  });
  try {
    assert.ok(panel);
    assert.ok(page?.route?.validate);
    assert.equal(scope.snapshot().current?.businessId, "meadow");

    // Complete 36-link regression table: 32 workspace links + 3 Reviews links + 1 web-only (/w/meadow) = 36.
    const workspaceCases = [
      // 13 existing canonical & saved targets (including all 4 retired Roadmap links with view: "list")
      ["/businesses/meadow?zoom=jobs&item=job%3Asw_42", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?item=job%3Asw_42&zoom=jobs", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?zoom=work&item=goal%3Agoals%2Fspring.md", { tab: "home", business: "meadow", goal: "goals/spring.md" }],
      ["/businesses/meadow/context", { tab: "context", business: "meadow" }],
      ["/businesses/meadow/context?doc=ctx_42", { tab: "context", business: "meadow", doc: "ctx_42" }],
      ["/businesses/meadow/context?doc=notes%2FMarch%20plan.md", { tab: "context", business: "meadow", doc: "notes/March plan.md" }],
      ["/context?mode=new", { tab: "context" }],
      ["/roadmap", { tab: "jobs", view: "list" }],
      ["/businesses/meadow/roadmap", { tab: "jobs", business: "meadow", view: "list" }],
      ["/businesses/meadow/roadmap?item=card-42", { tab: "jobs", business: "meadow", view: "list" }],
      ["/buzz-workspace?tab=roadmap&business=meadow", { tab: "jobs", business: "meadow", view: "list" }],
      ["/buzz-workspace?tab=team&business=meadow", { tab: "admin", business: "meadow", section: "tools" }],
      ["/buzz-workspace?tab=jobs&business=meadow&job=sw_42", { tab: "jobs", business: "meadow", job: "sw_42" }],
      // 17 legacy bookmarks
      ["/standing-work?businessId=meadow", { tab: "jobs", business: "meadow", view: "list" }],
      ["/standing-work/sw_42?businessId=meadow", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/standing-work/sw_42", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?zoom=jobs", { tab: "jobs", business: "meadow", view: "list" }],
      ["/businesses/meadow?zoom=work", { tab: "home", business: "meadow" }],
      ["/businesses/meadow/skills", { tab: "jobs", business: "meadow", view: "skills" }],
      ["/businesses/meadow/context/", { tab: "context", business: "meadow" }],
      ["/businesses/meadow/brain?doc=ctx_42", { tab: "context", business: "meadow", doc: "ctx_42" }],
      ["/context?business=meadow&doc=ctx_42", { tab: "context", business: "meadow", doc: "ctx_42" }],
      ["/integrations?businessId=meadow", { tab: "admin", business: "meadow", section: "tools" }],
      ["/integrations?businessId=meadow&connection=conn_42", { tab: "admin", business: "meadow", section: "tools", tool: "conn_42" }],
      ["/data?businessId=meadow", { tab: "data", business: "meadow" }],
      ["/data/sources?businessId=meadow", { tab: "data", business: "meadow" }],
      ["/data/datasets/reporting/sales?businessId=meadow", { tab: "data", business: "meadow", section: "explorer", layer: "reporting", table: "sales" }],
      ["/businesses/meadow/settings", { tab: "admin", business: "meadow", section: "details" }],
      ["/agent-activity?businessId=meadow", { tab: "jobs", business: "meadow", view: "activity" }],
      ["/businesses/meadow", { tab: "work", business: "meadow" }],
      // 2 Brand Kit bookmarks (Context > Brand)
      ["/businesses/meadow/context/brand", { tab: "context", business: "meadow", section: "brand" }],
      ["/businesses/meadow/context/brand/colors", { tab: "context", business: "meadow", section: "brand" }],
    ];
    const reviewCases = ["/reviews", "/reviews?business=meadow", "/r/rv_example?item=hero&v=3"];
    const webOnlyCases = ["/w/meadow"];
    assert.equal(workspaceCases.length + reviewCases.length + webOnlyCases.length, 36, "all 36 bookmarks accounted for");

    // Additional nested & trailing-slash variants beyond the core 36.
    const extraWorkspaceCases = [
      ["/businesses/meadow/", { tab: "work", business: "meadow" }],
      ["/businesses/meadow/brain/", { tab: "context", business: "meadow" }],
      ["/context?business=meadow", { tab: "context", business: "meadow" }],
      ["/businesses/meadow/context/brand/", { tab: "context", business: "meadow", section: "brand" }],
      ["/businesses/meadow/context/brand/typography/fonts", { tab: "context", business: "meadow", section: "brand" }],
      ["/data/datasets?businessId=meadow", { tab: "data", business: "meadow", section: "explorer" }],
      ["/data/datasets/raw_orders?businessId=meadow", { tab: "data", business: "meadow", section: "explorer", table: "raw_orders" }],
    ];

    for (const [path, expected] of [...workspaceCases, ...extraWorkspaceCases]) {
      const url = site + path;
      assert.equal(panel.matches(url), true, `${path} should match workspace panel`);
      assert.equal(panel.matches({ url }), true, `${path} object target should match`);
      assert.equal(reviewUrl(url), null, `${path} must not match Reviews`);
      const side = panel.component({ target: url });
      const sideTarget = await settleNode(() => side);
      assert.deepEqual(sideTarget.props.params, expected, `${path} side panel params`);
      const route = side.props.navigation.target.route;
      assert.equal(page.route.validate(route.params), true, `${path} saved route must validate`);
      const fullTarget = await settleNode(() => page.component({ route }));
      assert.deepEqual(fullTarget.props.params, expected, `${path} full page params must match side panel`);
    }

    // Reviews URLs stay exclusively on Reviews.
    for (const path of reviewCases) {
      const url = site + path;
      assert.equal(panel.matches(url), false, `${path} must not match workspace panel`);
      assert.equal(reviewUrl(url), url, `${path} must preserve exact Reviews URL`);
    }

    // Only /w/... (web sign-in) and bare /standing-work remain unmatched.
    for (const path of [...webOnlyCases, "/standing-work"]) {
      const url = site + path;
      assert.equal(panel.matches(url), false, `${path} should remain unmatched`);
      assert.equal(workspaceChatTarget(url), null, `${path} should not claim chat target`);
      assert.equal(reviewUrl(url), null, `${path} must not claim Reviews`);
    }
  } finally {
    scope.dispose();
  }
});

test("8b: /businesses/:id/settings opens Company > Details, and falls back when someone cannot see Details", async () => {
  const detailsData = { businessId: "meadow", name: "Meadow", legalName: "Meadow LLC", website: "https://meadow.example", updatedAt: "v1" };
  const openCompany = async ({ manage, withDetails }) => {
    const compStore = companyTabStore(async (name) => {
      if (name === "list_customer_access") return { binding: { orgId: "org_1" }, memberships: [], invitations: [] };
      if (name === "list_customer_access_requests") return { requests: [] };
      return {};
    });
    const detStore = companyDetailsStore(async () => ({ ...detailsData }));
    const bStore = brandStore(async () => ({ brands: [{ slug: "meadow", name: "Meadow", primary: true }], kit: { state: "recorded", colors: [], typography: [], rules: [], assets: [] } }));
    const view = drawn((react) => companyTabScreens(react, compStore, {
      manage,
      businessName: "Meadow",
      parts: {
        ...(withDetails ? { details: companyDetailsScreens(react, detStore, { manage }) } : {}),
        brand: brandScreens(react, bStore, { manage, businessName: "Meadow" }),
      },
    }).CompanyView, { businessId: "meadow", params: { section: "details" }, openExternal() {} });
    return view.text();
  };

  // Can see Details (admin editable + non-admin read-only): lands on Company > Details.
  assert.match(await openCompany({ manage: true, withDetails: true }), /Business name.*Legal name.*Website/);
  assert.match(await openCompany({ manage: false, withDetails: true }), /Business name \| Meadow \| Legal name \| Meadow LLC/);

  // Cannot see Details (parts.details absent): lands where they land now (People for managers, Roles for non-managers).
  assert.match(await openCompany({ manage: true, withDetails: false }), /Nobody from the company is here yet|Invite someone/);
  assert.match(await openCompany({ manage: false, withDetails: false }), /Everyone at the company has one role/);

  // Cannot see Company view at all: lands on the Admin-only notice (same as before).
  const noCompany = await bootWorkspace({
    businesses: [meadow],
    account: { kind: "customer", businesses: [meadow], screens: { meadow: { views: ["work", "jobs"], can: ["business:view"] } } },
  });
  try {
    const side = noCompany.panel.component({ target: site + "/businesses/meadow/settings" });
    const rendered = await noCompany.settleNode(() => side);
    assert.equal(rendered.props.title, "This screen is for your company's Admins");
  } finally {
    noCompany.scope.dispose();
  }
});

test("8b: all four Roadmap bookmarks open a clean Jobs list without restoring a remembered job", async () => {
  const rows = [
    { id: "sw_99", kind: "recurring", name: "Old timer", status: "active" },
    { id: "sw_42", kind: "project", name: "Spring launch", status: "active" },
  ];
  const { scope, panel, page, settleNode } = await bootWorkspace({ businesses: [meadow] });
  try {
    const roadmapPaths = [
      "/roadmap",
      "/businesses/meadow/roadmap",
      "/businesses/meadow/roadmap?item=card-42",
      "/buzz-workspace?tab=roadmap&business=meadow",
    ];
    for (const path of roadmapPaths) {
      const side = panel.component({ target: site + path });
      const route = side.props.navigation.target.route;
      const rendered = await settleNode(() => page.component({ route }));
      assert.equal(rendered.props.params.tab, "jobs", `${path} tab`);
      assert.equal(rendered.props.params.view, "list", `${path} view: "list"`);

      const fetched = [];
      const store = workStore(async (name, input) => {
        if (name === "get_standing_work") {
          fetched.push(input.standingWorkId);
          return { job: rows[0], links: [], threads: [], updates: [], runs: [] };
        }
        return { businessId: "meadow", goals: [], unlinkedJobs: rows };
      });
      await store.loadGoals("meadow");
      let commands;
      const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
      Object.defineProperty(globalThis, "sessionStorage", {
        configurable: true,
        value: {
          getItem: (key) => (key === "black4:workspace:jobs:last:meadow"
            ? JSON.stringify({ jobId: "sw_99", type: "recurring", whose: "all" })
            : null),
        },
      });
      try {
        const view = drawn((react) => jobsScreens(react, store, {}).JobsView, {
          businessId: "meadow",
          params: rendered.props.params,
          compact: false,
          openTab() {},
          registerCommands: (value) => { commands = value; },
        });
        await view.settle();
        assert.deepEqual(fetched, [], `${path} must not open remembered sw_99`);
        assert.equal(commands?.getParams?.()?.job, undefined, `${path} stays on Jobs list`);
      } finally {
        if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
        else delete globalThis.sessionStorage;
      }
    }
  } finally {
    scope.dispose();
  }
});

test("8b: /data/datasets/... opens that table in Data when Explorer can show it, otherwise Data itself", async () => {
  const datasets = [
    { name: "sales", table: "reporting.sales", layer: "reporting", description: "Daily net sales", row_count: 1200 },
    { name: "orders", table: "raw.orders", layer: "raw", connector: "shopify", row_count: 500 },
    { name: "orders", table: "semantic.orders", layer: "semantic", row_count: 500 },
  ];
  assert.equal(explorerFindDataset(datasets, { layer: "reporting", table: "sales" })?.table, "reporting.sales");
  assert.equal(explorerFindDataset(datasets, { layer: "raw", table: "orders" })?.table, "raw.orders");
  assert.equal(explorerFindDataset(datasets, { layer: "semantic", table: "orders" })?.table, "semantic.orders");
  assert.equal(explorerFindDataset(datasets, { layer: "other", table: "orders" }), null, "ambiguous table across layers refuses to guess");
  assert.equal(explorerFindDataset(datasets, { layer: "raw", table: "sales" }), null, "supplied layer never falls through to another layer");
  assert.equal(
    explorerFindDataset(
      [
        { name: "sales", table: "raw.sales_a", layer: "raw" },
        { name: "sales", table: "raw.sales_b", layer: "raw" },
      ],
      { layer: "raw", table: "sales" },
    ),
    null,
    "ambiguous match inside supplied layer refuses to guess",
  );
  assert.equal(explorerFindDataset(datasets, { layer: "reporting", table: "missing" }), null);

  const openData = async ({ url, returnedDatasets = datasets, withExplorer = true, compact = true }) => {
    const params = workspaceChatTarget(site + url);
    assert.ok(params);
    const dStore = dataTabStore(async (name) => {
      if (name === "get_warehouse_loading") return { businessId: "meadow", sources: [], attention: [], exportLinks: [], warehouseReadable: true };
      if (name === "inspect_warehouse") return { businessId: "meadow", result: { home: { name: "home", engine: "bigquery", provisioned: true, loads: true }, connections: [] } };
      return {};
    });
    const eStore = explorerStore(async (name, args) => {
      if (name === "inspect_warehouse" && args.keys) {
        return { result: { datasets: [{ ...datasets[0], columns: { revenue: "numeric" } }] } };
      }
      if (returnedDatasets instanceof Error) throw returnedDatasets;
      return { result: { datasets: returnedDatasets } };
    });
    const view = drawn((react) => dataTabScreens(react, dStore, {
      permissions: { loading: true, places: true, manage: true, staff: true },
      explorer: withExplorer ? explorerScreens(react, eStore, { query: false }) : null,
    }).DataView, { businessId: "meadow", params, compact });
    return view.text();
  };

  // 1. Table exists in Explorer (compact and full page): opens that table's detail view.
  const foundCompact = await openData({ url: "/data/datasets/reporting/sales?businessId=meadow", compact: true });
  assert.match(foundCompact, /Daily net sales/);
  assert.match(foundCompact, /revenue/);
  const foundPage = await openData({ url: "/data/datasets/reporting/sales?businessId=meadow", compact: false });
  assert.match(foundPage, /Daily net sales/);
  assert.match(foundPage, /revenue/);

  // 2. Wrong layer (raw/sales when only reporting.sales exists): never opens reporting.sales, falls back to Data in both layouts.
  for (const compact of [true, false]) {
    const wrongLayer = await openData({ url: "/data/datasets/raw/sales?businessId=meadow", compact });
    assert.doesNotMatch(wrongLayer, /Daily net sales|revenue/, `wrong layer must not show reporting.sales (compact=${compact})`);
    assert.match(wrongLayer, /Nothing is loading yet|Where your data lives/, `wrong layer falls back to Data (compact=${compact})`);
  }

  // 3. Table missing from Explorer: falls back cleanly to Data itself.
  const missingText = await openData({ url: "/data/datasets/reporting/missing?businessId=meadow", compact: true });
  assert.match(missingText, /Nothing is loading yet|Where your data lives/);

  // 4. Explorer fails to load datasets: falls back cleanly to Data itself.
  const errorText = await openData({ url: "/data/datasets/reporting/sales?businessId=meadow", returnedDatasets: new Error("offline") });
  assert.match(errorText, /Nothing is loading yet|Where your data lives/);

  // 5. Data screen without Explorer: opens Data itself.
  const noExplorerText = await openData({ url: "/data/datasets/reporting/sales?businessId=meadow", withExplorer: false });
  assert.match(noExplorerText, /Nothing is loading yet|Where your data lives/);
});

test("8b: /standing-work/:id without a business checks community business first, then sole business, and asks only if neither has it", async () => {
  const bareUrl = site + "/standing-work/sw_42";
  assert.deepEqual(workspaceChatTarget(bareUrl), { tab: "jobs", job: "sw_42" });
  assert.deepEqual(workspaceChatTarget(bareUrl + "/"), { tab: "jobs", job: "sw_42" });
  assert.equal(workspaceChatTarget(site + "/standing-work/sw_42?evil=1"), null);
  assert.equal(workspaceChatTarget(site + "/standing-work/a%2Fb"), null);

  // 1. Multiple businesses total, inside Meadow's mapped community, and Meadow HAS sw_42:
  //    opens sw_42 in Meadow directly without asking.
  const communityHit = await bootWorkspace({
    businesses: [meadow, larkfield],
    origin: "wss://meadow.example.test",
    jobsByBusiness: { meadow: ["sw_42"], larkfield: [] },
  });
  try {
    const side = communityHit.panel.component({ target: bareUrl });
    const rendered = await communityHit.settleNode(() => side);
    assert.deepEqual(rendered.props.params, { tab: "jobs", business: "meadow", job: "sw_42" });
    assert.deepEqual(
      communityHit.calls.filter(([n]) => n === "get_standing_work"),
      [["get_standing_work", { standingWorkId: "sw_42", businessId: "meadow" }]],
    );
  } finally {
    communityHit.scope.dispose();
  }

  // 2. Multiple businesses total, inside Meadow's mapped community, and Meadow does NOT have sw_42:
  //    asks instead of opening a missing job silently.
  const communityMiss = await bootWorkspace({
    businesses: [meadow, larkfield],
    origin: "wss://meadow.example.test",
    jobsByBusiness: { meadow: [], larkfield: ["sw_42"] },
  });
  try {
    const side = communityMiss.panel.component({ target: bareUrl });
    const prompt = await communityMiss.settleNode(() => side);
    assert.equal(prompt.props.title, "Choose a business for this job");
    assert.match(prompt.props.description, /Meadow doesn’t have this job/);
    assert.equal(prompt.props.action.children[0], "Open in Meadow");
  } finally {
    communityMiss.scope.dispose();
  }

  // 3. Unmapped community with a sole business: opens sw_42 in that business when it has it.
  const unboundSole = { businessId: "meadow", name: "Meadow", status: "active" };
  const soleHit = await bootWorkspace({
    businesses: [unboundSole],
    origin: "wss://unmapped.example.test",
    account: { kind: "customer", businesses: [unboundSole] },
    jobsByBusiness: { meadow: ["sw_42"] },
  });
  try {
    const side = soleHit.panel.component({ target: bareUrl });
    const rendered = await soleHit.settleNode(() => side);
    assert.equal(soleHit.scope.snapshot().current?.businessId, "meadow");
    assert.deepEqual(rendered.props.params, { tab: "jobs", business: "meadow", job: "sw_42" });
  } finally {
    soleHit.scope.dispose();
  }

  // 4. Unmapped community with a sole business that does NOT have sw_42: asks instead of opening blindly.
  const soleMiss = await bootWorkspace({
    businesses: [unboundSole],
    origin: "wss://unmapped.example.test",
    account: { kind: "customer", businesses: [unboundSole] },
    jobsByBusiness: { meadow: [] },
  });
  try {
    const side = soleMiss.panel.component({ target: bareUrl });
    const prompt = await soleMiss.settleNode(() => side);
    assert.equal(prompt.props.title, "Choose a business for this job");
    assert.match(prompt.props.description, /Meadow doesn’t have this job/);
  } finally {
    soleMiss.scope.dispose();
  }

  // 5. Shared Black 4 staff community: checks business-black4 first; opens directly when Black 4 has sw_42.
  const own = { businessId: "business-black4", name: "Black 4", status: "active" };
  const sharedMeadow = { businessId: "meadow", name: "Meadow", status: "active" };
  const sharedLarkfield = { businessId: "larkfield", name: "Larkfield", status: "active" };
  const staffHit = await bootWorkspace({
    businesses: [own, sharedMeadow, sharedLarkfield],
    origin: "wss://black4.communities.buzz.xyz",
    jobsByBusiness: { "business-black4": ["sw_42"], meadow: [], larkfield: [] },
  });
  try {
    const side = staffHit.panel.component({ target: bareUrl });
    const rendered = await staffHit.settleNode(() => side);
    assert.deepEqual(rendered.props.params, { tab: "jobs", business: "business-black4", job: "sw_42" });
  } finally {
    staffHit.scope.dispose();
  }

  // 6. Shared Black 4 staff community when sw_42 is NOT in business-black4 (it's in larkfield):
  //    asks via business picker and keeps job=sw_42 in the opened link.
  const opened = [];
  const navTarget = { kind: "conversation", channelId: "chan_1", scope: { viewer: "v".repeat(64), communityOrigin: "wss://black4.communities.buzz.xyz" } };
  const multi = await bootWorkspace({
    businesses: [own, sharedMeadow, sharedLarkfield],
    origin: "wss://black4.communities.buzz.xyz",
    opened,
    navTarget,
    jobsByBusiness: { "business-black4": [], meadow: [], larkfield: ["sw_42"] },
  });
  try {
    const side = multi.panel.component({ target: bareUrl });
    const prompt = await multi.settleNode(() => side);
    assert.equal(prompt.props.title, "Choose a business for this job");
    const popup = prompt.props.action;
    assert.deepEqual(popup.props.options.map((o) => o.id), ["business-black4", "larkfield", "meadow"]);
    popup.props.onChange("larkfield");
    assert.equal(multi.scope.snapshot().current?.businessId, "larkfield");
    assert.equal(opened.length, 1);
    const panelTargetUrl = new URL(opened[0].detail.target);
    assert.equal(panelTargetUrl.pathname, "/buzz-workspace");
    assert.equal(panelTargetUrl.searchParams.get("tab"), "jobs");
    assert.equal(panelTargetUrl.searchParams.get("business"), "larkfield");
    assert.equal(panelTargetUrl.searchParams.get("job"), "sw_42");

    // Full-page route also prompts and keeps job=sw_42 when a business is picked.
    const fullOpened = [];
    const multiFull = await bootWorkspace({
      businesses: [own, sharedMeadow, sharedLarkfield],
      origin: "wss://black4.communities.buzz.xyz",
      opened: fullOpened,
      jobsByBusiness: { "business-black4": [], meadow: [], larkfield: ["sw_42"] },
    });
    try {
      const fullPrompt = await multiFull.settleNode(() => multiFull.page.component({ route: { version: 1, params: { tab: "jobs", job: "sw_42" } } }));
      assert.equal(fullPrompt.props.title, "Choose a business for this job");
      fullPrompt.props.action.props.onChange("meadow");
      assert.equal(multiFull.scope.snapshot().current?.businessId, "meadow");
      assert.deepEqual(fullOpened[0].route.params, { tab: "jobs", business: "meadow", job: "sw_42" });
    } finally {
      multiFull.scope.dispose();
    }

    // Link chip and preview card render safely without guessing or crashing.
    const bizLink = multi.links.find((l) => l.id === "business-item");
    const bizPreview = multi.previews.find((p) => p.id === "business-item");
    assert.equal(bizLink.matches(bareUrl), true);
    assert.equal(bizLink.component({ url: bareUrl }).props.label, "Job");
    assert.equal(bizPreview.matches(bareUrl), true);
    const card = bizPreview.component({ url: bareUrl, open: () => true, dismiss: () => {} });
    assert.equal(card.props.caption, "Choose a business to open");
  } finally {
    multi.scope.dispose();
  }

  // 7. Unmapped shared community with 2+ businesses: does not probe either, asks immediately.
  const unmappedMulti = await bootWorkspace({
    businesses: [sharedMeadow, sharedLarkfield],
    origin: "wss://shared.example.test",
    jobsByBusiness: { meadow: ["sw_42"], larkfield: [] },
  });
  try {
    const side = unmappedMulti.panel.component({ target: bareUrl });
    const prompt = await unmappedMulti.settleNode(() => side);
    assert.equal(prompt.props.title, "Choose a business for this job");
    assert.equal(unmappedMulti.calls.filter(([n]) => n === "get_standing_work").length, 0);
  } finally {
    unmappedMulti.scope.dispose();
  }

  // 8. Sole business mapped to a DIFFERENT community: refuses to open across communities and probes nothing.
  const foreignSole = await bootWorkspace({
    businesses: [larkfield],
    origin: "wss://meadow.example.test",
    account: { kind: "customer", businesses: [larkfield] },
    jobsByBusiness: { larkfield: ["sw_42"] },
  });
  try {
    const side = foreignSole.panel.component({ target: bareUrl });
    const refused = await foreignSole.settleNode(() => side);
    assert.equal(refused.props.title, "This link isn’t available in this community");
    assert.equal(foreignSole.calls.filter(([n]) => n === "get_standing_work").length, 0);
  } finally {
    foreignSole.scope.dispose();
  }
});

test("8b: unknown, duplicate, or cross-business bookmark parameters fail closed", async () => {
  const rejected = [
    "/standing-work/sw_42?businessId=meadow&evil=1",
    "/standing-work?businessId=meadow&businessId=larkfield",
    "/integrations?businessId=meadow&connection=conn_42&evil=1",
    "/integrations?businessId=meadow&tab=admin",
    "/data?businessId=meadow&sql=drop",
    "/data/sources?businessId=meadow&extra=1",
    "/data/datasets/reporting/sales",
    "/data/datasets/reporting/sales?businessId=meadow&sql=drop",
    "/data/datasets/a%2Fb/sales?businessId=meadow",
    "/data/datasets/%FF/sales?businessId=meadow",
    "/businesses/meadow?evil=1",
    "/businesses/meadow/settings?edit=1",
    "/businesses/meadow/skills?edit=1",
    "/businesses/meadow/brain?doc=ctx_42&mode=edit",
    "/context?business=meadow&mode=edit",
    "/agent-activity?businessId=meadow&limit=999",
    "/businesses/meadow?zoom=jobs&item=bad",
    "/businesses/meadow/context/brand?doc=ctx_42",
    "/businesses/meadow/context/brand/%FF",
    "/w/meadow",
  ];
  for (const path of rejected) {
    assert.equal(workspaceChatTarget(site + path), null, `${path} must be rejected`);
  }

  // Inside Meadow's mapped community, another business's bookmark is unavailable rather than switching silently.
  const { scope, panel, previews, links, SmallCard, settleNode } = await bootWorkspace();
  try {
    for (const path of [
      "/standing-work/sw_42?businessId=larkfield",
      "/integrations?businessId=larkfield&connection=conn_42",
      "/businesses/larkfield/settings",
      "/businesses/larkfield",
      "/businesses/larkfield/context/brand/colors",
      "/data/datasets/reporting/sales?businessId=larkfield",
    ]) {
      const side = panel.component({ target: site + path });
      assert.equal(side.props.linked, true, `${path} must be marked linked`);
      const rendered = await settleNode(() => side);
      assert.equal(rendered.props.title, "This link isn’t available in this community", `${path} must refuse foreign community link`);
    }

    // Link chips and small preview cards work for Work, Brand, Tools, Data, Company, Skills, Activity, and Job without crashing.
    const bizPreview = previews.find((p) => p.id === "business-item");
    const bizLink = links.find((l) => l.id === "business-item");
    for (const [path, expectedLabel] of [
      ["/businesses/meadow", "Work"],
      ["/businesses/meadow/context/brand", "Brand"],
      ["/businesses/meadow/context/brand/colors", "Brand"],
      ["/integrations?businessId=meadow&connection=conn_42", "Tools"],
      ["/data?businessId=meadow", "Data"],
      ["/data/datasets/reporting/sales?businessId=meadow", "Data"],
      ["/businesses/meadow/settings", "Admin"],
      ["/businesses/meadow/skills", "Skills"],
      ["/agent-activity?businessId=meadow", "Activity"],
      ["/standing-work/sw_42?businessId=meadow", "Job"],
    ]) {
      const url = site + path;
      assert.equal(bizLink.matches(url), true);
      const chip = bizLink.component({ url });
      assert.equal(chip.props.label, expectedLabel, `${path} LinkChip label`);
      assert.equal(bizPreview.matches(url), true);
      const card = bizPreview.component({ url, open: () => true, dismiss: () => {} });
      assert.ok(card, `${path} preview rendered`);
      if (["Work", "Brand", "Tools", "Data", "Admin"].includes(expectedLabel)) {
        assert.equal(card.type, SmallCard, `${path} renders SmallCard directly without workLinkCard`);
        assert.equal(card.props.caption, "Meadow", `${path} preview caption names the current business`);
      }
    }
  } finally {
    scope.dispose();
  }

  // In a shared/unmapped community with both businesses available, another business's bookmark prompts before switching.
  const sharedMeadow = { businessId: "meadow", name: "Meadow" };
  const sharedLarkfield = { businessId: "larkfield", name: "Larkfield" };
  const shared = await bootWorkspace({ businesses: [sharedMeadow, sharedLarkfield], origin: "wss://shared.example.test" });
  try {
    shared.scope.choose(shared.scope.snapshot(), sharedMeadow);
    assert.equal(shared.scope.snapshot().current?.businessId, "meadow");
    for (const path of [
      "/standing-work/sw_42?businessId=larkfield",
      "/integrations?businessId=larkfield&connection=conn_42",
      "/businesses/larkfield/settings",
      "/businesses/larkfield",
      "/businesses/larkfield/context/brand",
      "/data/datasets/reporting/sales?businessId=larkfield",
    ]) {
      const side = shared.panel.component({ target: site + path });
      assert.equal(side.props.linked, true, `${path} must be marked linked`);
      const rendered = await shared.settleNode(() => side);
      assert.equal(rendered.props.title, "This link is for Larkfield", `${path} must ask before switching`);
    }
  } finally {
    shared.scope.dispose();
  }
});

test("8b: JobDetail detects standing_work_not_found by code in panel and page, never leaking server text", async () => {
  const renderJobDetail = async ({ error, compact }) => {
    const store = workStore(async (name) => {
      if (name === "get_standing_work") throw error;
      return { businessId: "meadow", goals: [], unlinkedJobs: [], activeJobs: [] };
    });
    const view = drawn((react) => jobsScreens(react, store).JobsView, {
      businessId: "meadow",
      params: { job: "sw_other" },
      compact,
    });
    try {
      return await view.text();
    } finally {
      view.close?.();
    }
  };

  for (const compact of [true, false]) {
    const label = compact ? "panel" : "page";
    const missing = await renderJobDetail({
      compact,
      error: Object.assign(new Error("No standing work sw_other."), { serverCode: "standing_work_not_found" }),
    });
    const otherBusiness = await renderJobDetail({
      compact,
      error: Object.assign(new Error("No standing work sw_other for this business."), { serverCode: "standing_work_not_found" }),
    });
    const viaCode = await renderJobDetail({
      compact,
      error: Object.assign(new Error("No standing work sw_other for this business."), { code: "standing_work_not_found" }),
    });
    assert.equal(missing, otherBusiness, `${label}: both standing_work_not_found outcomes must render identically`);
    assert.equal(missing, viaCode, `${label}: code=standing_work_not_found must render identically`);
    assert.match(missing, /This job isn't here/);
    assert.match(missing, /It may have been removed, or it belongs to another business\./);
    assert.doesNotMatch(missing, /No standing work|sw_other|for this business/);

    // A non-standing_work_not_found error (even if its message mentions "not found") must still show Failure + Retry.
    const transportFailure = await renderJobDetail({
      compact,
      error: Object.assign(new Error("Upstream route not found."), { serverCode: "offline" }),
    });
    assert.match(transportFailure, /Upstream route not found\./);
    assert.doesNotMatch(transportFailure, /This job isn't here/);

    const plainTextOnly = await renderJobDetail({
      compact,
      error: new Error("No such gateway"),
    });
    assert.match(plainTextOnly, /No such gateway/);
    assert.doesNotMatch(plainTextOnly, /This job isn't here/);
  }
});
