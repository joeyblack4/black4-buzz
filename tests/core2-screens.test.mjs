// Core/2 server-controlled screen visibility and permissions (`bootstrap.screens`).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  CORE_CONTRACT,
  normalizeScreens,
  hasServerScreens,
  screenEntry,
  screenUnionViews,
  workspaceCan,
  workspaceCanSee,
  workspaceBusinesses,
  moneyMapAccess,
  toolsPermissions,
  dataPermissions,
  numbersPermissions,
  companyPermissions,
  jobsAccess,
  jobMayEdit,
  bindingViewerOf,
} from "../plugins/black4/plugin.js";
import { fakeAuthKit, fakeMcp, https, freshPlugin, settle } from "./fakes.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "core2-")), "plugin.mjs");
writeFileSync(
  copy,
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { contextSourcePermissions };`,
);
const internal = await import(pathToFileURL(copy));

test("CORE_CONTRACT is 2 and normalizeScreens distinguishes missing vs empty server screens", () => {
  assert.equal(CORE_CONTRACT, 2);
  assert.equal(normalizeScreens(undefined), null);
  assert.equal(normalizeScreens(null), null);
  assert.equal(normalizeScreens([]), null);
  assert.deepEqual(normalizeScreens({}), {});
  assert.deepEqual(
    normalizeScreens({
      "biz-a": { views: ["jobs", 42, "", "tools"], can: ["connections:view", null] },
      "biz-bad": "nope",
    }),
    { "biz-a": { views: ["jobs", "tools"], can: ["connections:view"] } },
  );
  assert.equal(hasServerScreens({ kind: "customer" }), false);
  assert.equal(hasServerScreens({ kind: "customer", screens: {} }), true);
  assert.equal(screenEntry({ kind: "staff", screens: {} }, "toString"), null);
});

test("when bootstrap.screens is present, views are strictly server-controlled with no staff or admin wildcards", () => {
  const customer = {
    kind: "customer",
    email: "pat@example.com",
    businesses: [{ businessId: "biz-a", status: "active", admin: true, permissions: ["connections:manage", "users:manage"] }],
    screens: {
      "biz-a": { views: ["context", "home", "jobs", "reviews", "reports", "tools", "company", "team", "you"], can: ["connections:view", "data:view"] },
    },
  };
  assert.equal(workspaceCanSee(customer, "biz-a"), true);
  assert.equal(workspaceCanSee(customer, "biz-a", "tools"), true, "server can unlock formerly unreleased views for customers");
  assert.equal(workspaceCanSee(customer, "biz-a", "company"), true);
  assert.equal(workspaceCanSee(customer, "biz-a", "team"), true);
  assert.equal(workspaceCanSee(customer, "biz-a", "data"), false, "absent view stays hidden");
  assert.equal(workspaceCanSee(customer, "biz-other"), false);
  assert.equal(workspaceCanSee(customer, "biz-other", "jobs"), false);

  // Staff member only granted one customer (2g): no wildcard for unlisted businesses.
  const staff = {
    kind: "staff",
    email: "ops@black4.example",
    screens: {
      "biz-a": { views: ["jobs", "reviews"], can: ["connections:view"] },
      "biz-empty": { views: [], can: ["connections:view"] },
    },
  };
  assert.equal(workspaceCanSee(staff, "biz-a"), true);
  assert.equal(workspaceCanSee(staff, "biz-a", "jobs"), true);
  assert.equal(workspaceCanSee(staff, "biz-a", "tools"), false, "staff sees only listed views");
  assert.equal(workspaceCanSee(staff, "biz-a", "money-map"), false);
  assert.equal(workspaceCanSee(staff, "biz-b"), false, "unlisted business gets nothing, even for staff");
  assert.equal(workspaceCanSee(staff, "biz-b", "jobs"), false);
  assert.equal(workspaceCanSee(staff, "biz-empty"), false, "empty views list grants no workspace access");

  // Shared staff community picker filters strictly by screens (2g ready).
  const allRows = [
    { businessId: "business-black4", name: "Black 4", status: "active" },
    { businessId: "biz-a", name: "Acme", status: "active" },
    { businessId: "biz-b", name: "Beacon", status: "active" },
  ];
  const picked = workspaceBusinesses(allRows, staff, "https://black4.communities.buzz.xyz");
  assert.equal(picked.current, null);
  assert.deepEqual(picked.choices.map((b) => b.businessId), ["biz-a"]);
});

test("when bootstrap.screens is present, every permission helper reads screens[businessId].can only", () => {
  const customerAdminWithoutCan = {
    kind: "customer",
    email: "pat@example.com",
    businesses: [{ businessId: "biz-a", admin: true, buildAgents: true, permissions: ["connections:manage", "users:manage", "business:manage", "data:view"] }],
    screens: {
      "biz-a": {
        views: ["context", "jobs", "tools", "data", "company", "money-map"],
        can: ["connections:view", "data:view", "money-map:edit", "agents:build"],
      },
    },
  };
  assert.equal(workspaceCan(customerAdminWithoutCan, "biz-a", "connections:view"), true);
  assert.equal(workspaceCan(customerAdminWithoutCan, "biz-a", "connections:manage"), false, "row.admin does not override screens.can");
  assert.deepEqual(toolsPermissions(customerAdminWithoutCan, "biz-a"), { view: true, manage: false, people: false });
  assert.deepEqual(dataPermissions(customerAdminWithoutCan, "biz-a"), { loading: true, places: true, manage: false, staff: false });
  assert.deepEqual(numbersPermissions(customerAdminWithoutCan, "biz-a"), { view: true, answer: false, dispute: false, records: false });
  assert.deepEqual(companyPermissions(customerAdminWithoutCan, "biz-a"), { staff: false, brand: false });
  assert.deepEqual(jobsAccess(customerAdminWithoutCan, "biz-a"), { staff: false, manage: false, create: false, run: false, people: false, email: "pat@example.com" });
  assert.deepEqual(internal.contextSourcePermissions(customerAdminWithoutCan, "biz-a"), { view: true, connect: false });
  assert.equal(moneyMapAccess(customerAdminWithoutCan, "biz-a"), "edit", "money-map:edit implies edit without requiring money-map:view");
  assert.deepEqual(bindingViewerOf(customerAdminWithoutCan, "biz-a"), {
    email: "pat@example.com",
    name: null,
    staff: false,
    admin: false,
    canBuild: true,
  });

  // Staff without business:manage in screens.can cannot edit shared jobs in that business.
  const limitedStaff = {
    kind: "staff",
    email: "ops@black4.example",
    screens: { "biz-a": { views: ["jobs"], can: ["connections:view"] } },
  };
  const access = jobsAccess(limitedStaff, "biz-a");
  assert.equal(access.manage, false);
  assert.equal(jobMayEdit({ id: "j1", businessIds: ["biz-a"] }, "biz-a", access), false);
  assert.equal(bindingViewerOf(limitedStaff, "biz-a").admin, false);
  assert.equal(bindingViewerOf(limitedStaff, "biz-a").canBuild, false);
  assert.equal(moneyMapAccess(limitedStaff, "biz-a"), null);
});

test("no business picked yet uses the union of all views across screens", () => {
  const acc = {
    kind: "customer",
    screens: {
      "biz-a": { views: ["jobs", "reviews"], can: [] },
      "biz-b": { views: ["reviews", "tools", "company"], can: [] },
    },
  };
  assert.deepEqual([...screenUnionViews(acc)].sort(), ["company", "jobs", "reviews", "tools"]);
  assert.equal(screenUnionViews({ kind: "customer" }), null);
});

test("bootstrap without screens fails closed across every visibility and permission helper (2f)", () => {
  const legacyCustomer = {
    kind: "customer",
    email: "pat@example.com",
    businesses: [{ businessId: "biz-a", status: "active", admin: true, buildAgents: true, permissions: ["connections:manage", "data:view", "business:manage", "users:manage", "work:request", "money-map:view", "money-map:edit"] }],
  };
  assert.equal(workspaceCanSee(legacyCustomer, "biz-a"), false);
  assert.equal(workspaceCanSee(legacyCustomer, "biz-a", "jobs"), false);
  assert.equal(workspaceCanSee(legacyCustomer, "biz-a", "tools"), false);
  assert.equal(workspaceCan(legacyCustomer, "biz-a", "connections:manage"), false);
  assert.deepEqual(toolsPermissions(legacyCustomer, "biz-a"), { view: false, manage: false, people: false });
  assert.deepEqual(dataPermissions(legacyCustomer, "biz-a"), { loading: false, places: false, manage: false, staff: false });
  assert.deepEqual(numbersPermissions(legacyCustomer, "biz-a"), { view: false, answer: false, dispute: false, records: false });
  assert.deepEqual(companyPermissions(legacyCustomer, "biz-a"), { staff: false, brand: false });
  assert.deepEqual(jobsAccess(legacyCustomer, "biz-a"), { staff: false, manage: false, create: false, run: false, people: false, email: "pat@example.com" });
  assert.deepEqual(internal.contextSourcePermissions(legacyCustomer, "biz-a"), { view: false, connect: false });
  assert.equal(moneyMapAccess(legacyCustomer, "biz-a"), null);
  assert.deepEqual(bindingViewerOf(legacyCustomer, "biz-a"), { email: "pat@example.com", name: null, staff: false, admin: false, canBuild: false });
  assert.deepEqual(bindingViewerOf(legacyCustomer), { email: "pat@example.com", name: null, staff: false, admin: false, canBuild: false });

  const legacyStaff = { kind: "staff", email: "ops@black4.example", businessPermissions: { "biz-a": ["money-map:view", "money-map:edit"] } };
  assert.equal(workspaceCanSee(legacyStaff, "biz-a"), false);
  assert.equal(workspaceCanSee(legacyStaff, "biz-a", "tools"), false);
  assert.equal(workspaceCan(legacyStaff, "biz-a", "connections:manage"), false);
  assert.deepEqual(toolsPermissions(legacyStaff, "biz-a"), { view: false, manage: false, people: false });
  assert.deepEqual(dataPermissions(legacyStaff, "biz-a"), { loading: false, places: false, manage: false, staff: true });
  assert.deepEqual(numbersPermissions(legacyStaff, "biz-a"), { view: false, answer: false, dispute: false, records: false });
  assert.deepEqual(companyPermissions(legacyStaff, "biz-a"), { staff: true, brand: false });
  assert.deepEqual(jobsAccess(legacyStaff, "biz-a"), { staff: true, manage: false, create: false, run: false, people: false, email: "ops@black4.example" });
  assert.deepEqual(internal.contextSourcePermissions(legacyStaff, "biz-a"), { view: false, connect: false });
  assert.equal(moneyMapAccess(legacyStaff, "biz-a"), null);
  assert.deepEqual(bindingViewerOf(legacyStaff, "biz-a"), { email: "ops@black4.example", name: null, staff: true, admin: false, canBuild: false });
  assert.deepEqual(bindingViewerOf(legacyStaff), { email: "ops@black4.example", name: null, staff: true, admin: false, canBuild: false });
});

const textOf = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (typeof node === "object" && typeof node.type === "function") return textOf(node.type(node.props));
  return textOf(node?.children ?? node?.props?.children ?? "");
};

test("bootstrap wires screens into Core, enforces them in black4App.openWorkspaceTarget, and shows Update Black 4 when outdated", async (t) => {
  const { apply, signInStore } = await freshPlugin();
  const biz = { businessId: "biz-a", name: "Acme", status: "active", buzzCommunity: { host: "acme.communities.buzz.xyz" } };
  const authkit = fakeAuthKit();
  const mcp = fakeMcp(authkit, {
    answer: (message) => {
      if (message.method === "tools/list") {
        return {
          result: {
            tools: [
              { name: "whoami", description: "whoami", inputSchema: { type: "object" } },
              { name: "list_businesses", description: "list_businesses", inputSchema: { type: "object" } },
            ],
          },
        };
      }
      if (message.params?.name === "list_businesses") {
        return { result: { content: [{ type: "text", text: JSON.stringify({ data: { businesses: [biz] } }) }] } };
      }
      return { result: { content: [{ type: "text", text: "{}" }] } };
    },
  });
  const net = https({ authkit, mcp });
  const request = async (input) => {
    const pathname = new URL(input.url).pathname;
    if (pathname === "/api/v1/client/bootstrap") {
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          viewer: { data: { kind: "customer", email: "pat@example.com", businesses: [{ ...biz, permissions: ["money-map:view"] }] } },
          businesses: { data: { businesses: [biz] } },
          screens: {
            "biz-a": {
              views: ["context", "jobs", "reviews", "tools"],
              can: ["connections:view", "money-map:view"],
            },
          },
          plugin: { oldest: CORE_CONTRACT + 1 },
          reviewQueue: null,
        }),
      };
    }
    return net.request(input);
  };
  await signInStore.save(authkit.issue().refresh_token);
  let card = null;
  let cleanup = null;
  const provided = new Map();
  const opened = [];
  const h = (type, props, ...children) => { const kids = children.flat(); return { type, props: { ...(props ?? {}), children: kids }, children: kids }; };
  const ctx = {
    pluginOwner: { id: "ai.black4" },
    react: {
      createElement: h,
      Fragment: ({ children }) => children,
      useState: (v) => [typeof v === "function" ? v() : v, () => {}],
      useEffect: () => {},
      useLayoutEffect: () => {},
      useMemo: (fn) => fn(),
      useRef: (v) => ({ current: v }),
      useSyncExternalStore: (_sub, snap) => snap(),
      useId: (() => { let n = 0; return () => `id-${++n}`; })(),
      Component: class {},
    },
    agents: { snapshot: () => ({ running: [] }), addTool: () => () => {}, register: () => {} },
    relay: { snapshot: () => ({ status: "ready", origin: "https://acme.communities.buzz.xyz", viewer: "a".repeat(64), session: {} }), subscribe: () => () => {} },
    settingsCards: { register: (value) => { card = value; } },
    pages: { register: () => {}, snapshot: () => [], subscribe: () => () => {} },
    panels: { register: () => {} },
    conversation: { registerLink: () => {}, registerLinkPreview: () => {}, registerAccessory: () => {}, registerMessageAction: () => {} },
    reflect: {
      get: (name) => (
        name === "navigation" ? { snapshot: () => ({ entry: null }), open: (dest) => { opened.push(dest); return true; } }
          : name === "sidebarSections" ? { registerCard: () => () => {} }
          : null
      ),
    },
    provide: (name, value) => { provided.set(name, value); return () => provided.delete(name); },
    browser: { available: true, View: "browser-view" },
    effect: (fn) => { const off = fn(); if (off) cleanup = cleanup ? ((a, b) => () => { b(); a(); })(cleanup, off) : off; },
    host: { request },
  };
  apply(ctx);
  t.after(() => cleanup?.());
  await settle();

  // Outdated banner is surfaced in Settings -> Black 4.
  assert.ok(card);
  const rendered = textOf(card.component());
  assert.match(rendered, /Update Black 4/);
  assert.match(rendered, /Settings, Plugins/);

  // black4App.openWorkspace respects server-controlled screens (allows tools, blocks company).
  const bridge = provided.get("black4App");
  assert.ok(bridge, "black4App provider is registered");
  const handle = bridge.attach({ pluginId: "ai.black4.money-map", version: 2 });
  t.after(() => handle.dispose());
  for (let i = 0; i < 40 && !handle.snapshot().activeBusinessId; i++) await settle(5);
  assert.equal(handle.snapshot().activeBusinessId, "biz-a");
  assert.equal(handle.snapshot().moneyMapAccess, "view");
  assert.equal(handle.openWorkspace({ businessId: "biz-a", tab: "tools" }), true);
  assert.equal(handle.openWorkspace({ businessId: "biz-a", tab: "company" }), false);
  assert.equal(opened.length, 1);
});
