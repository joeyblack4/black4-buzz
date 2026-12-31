// One-click Black 4 web app launcher in Buzz's top bar and Settings → Black 4:
// destination URL resolution for customers, staff, multi-business accounts,
// community switching, and signed-out state. Fictional names only.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeAuthKit, fakeMcp, https, freshPlugin, until } from "./fakes.mjs";

const {
  BLACK4_APP_URL,
  BLACK4_MARK,
  black4AppTarget,
} = await freshPlugin();

function fakeReact() {
  let states = [];
  let cursor = 0;
  let effects = [];
  const h = (type, props, ...children) => {
    const kids = children.flat();
    return { type, props: { ...(props ?? {}), children: kids }, children: kids };
  };
  const React = {
    Fragment: "fragment",
    createElement: h,
    useState: (initial) => {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof initial === "function" ? initial() : initial;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useRef: (v) => ({ current: v }),
    useId: () => "id",
    useEffect: (fn) => { effects.push(fn); },
    useLayoutEffect: () => {},
    Component: class {},
  };
  const expand = (node) => {
    if (!node || typeof node !== "object") return node;
    if (typeof node.type === "function") return expand(node.type(node.props));
    return { ...node, children: (node.children ?? []).map(expand) };
  };
  const render = (component, props = {}) => {
    cursor = 0;
    effects = [];
    const tree = expand(h(component, props));
    const cleanups = effects.map((fn) => fn()).filter((off) => typeof off === "function");
    return { tree, cleanup: () => { for (const off of cleanups) off(); } };
  };
  const text = (node) => (typeof node === "string" ? node : !node || typeof node !== "object" ? "" : (node.children ?? []).map(text).join(" "));
  const label = (node) => text(node).replace(/\s+/g, " ").trim();
  const find = (node, pred) => {
    if (!node || typeof node !== "object") return null;
    if (pred(node)) return node;
    for (const child of node.children ?? []) {
      const found = find(child, pred);
      if (found) return found;
    }
    return null;
  };
  const reset = () => { states = []; cursor = 0; effects = []; };
  return { React, render, label, find, reset };
}

function memoryStorage(t) {
  const map = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const storage = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
  };
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
    else delete globalThis.localStorage;
  });
  return map;
}

// ---- pure URL resolution ----------------------------------------------------

test("black4AppTarget resolves a single customer business directly, ignoring retired ones", () => {
  const northwind = { businessId: "biz_northwind", name: "Northwind", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } };
  const retired = { businessId: "biz_old", name: "Old Co", status: "retired" };

  assert.deepEqual(
    black4AppTarget({ businesses: [northwind, retired], account: { kind: "customer" } }),
    {
      url: `${BLACK4_APP_URL}/businesses/biz_northwind`,
      businessId: "biz_northwind",
      businessName: "Northwind",
      tooltip: "Open Northwind in Black 4",
    },
  );
});

test("black4AppTarget sends multi-workspace customers to /businesses so Black 4 never hits the cross-workspace guard", () => {
  const northwind = { businessId: "biz_northwind", name: "Northwind", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } };
  const larkfield = { businessId: "biz_larkfield", name: "Larkfield", buzzCommunity: { communityId: "relay:wss://larkfield.example.test/" } };

  assert.deepEqual(
    black4AppTarget({
      businesses: [northwind, larkfield],
      communityHost: "northwind.example.test",
      account: { kind: "customer" },
    }),
    {
      url: `${BLACK4_APP_URL}/businesses`,
      businessId: null,
      businessName: null,
      tooltip: "Open Black 4 in browser",
    },
  );
});

test("black4AppTarget matches staff to the open Buzz community's business and falls back cleanly when unmatched or ambiguous", () => {
  const northwind = { businessId: "biz_northwind", name: "Northwind", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } };
  const larkfield = { businessId: "biz_larkfield", name: "Larkfield", buzzCommunity: { host: "larkfield.example.test" } };
  const dup = { businessId: "biz_dup", name: "Duplicate", buzzCommunity: { host: "larkfield.example.test" } };

  assert.deepEqual(
    black4AppTarget({ businesses: [northwind, larkfield], communityHost: "northwind.example.test", account: { kind: "staff" } }),
    {
      url: `${BLACK4_APP_URL}/businesses/biz_northwind`,
      businessId: "biz_northwind",
      businessName: "Northwind",
      tooltip: "Open Northwind in Black 4",
    },
  );

  // Unmatched community (e.g. internal community) opens Black 4 Home.
  assert.deepEqual(
    black4AppTarget({ businesses: [northwind, larkfield], communityHost: "internal.example.test", account: { kind: "staff" } }),
    {
      url: BLACK4_APP_URL,
      businessId: null,
      businessName: null,
      tooltip: "Open Black 4 in browser",
    },
  );

  // Ambiguous duplicate host never guesses the wrong business.
  assert.deepEqual(
    black4AppTarget({ businesses: [northwind, larkfield, dup], communityHost: "larkfield.example.test", account: { kind: "staff" } }),
    {
      url: BLACK4_APP_URL,
      businessId: null,
      businessName: null,
      tooltip: "Open Black 4 in browser",
    },
  );
});

test("black4AppTarget falls back to buzzSetup before businesses load, encodes ids, and defaults to BLACK4_APP_URL when signed out", () => {
  assert.deepEqual(
    black4AppTarget({ buzzSetup: { businessId: "biz/1 2", businessName: "Larkfield" } }),
    {
      url: `${BLACK4_APP_URL}/businesses/biz%2F1%202`,
      businessId: "biz/1 2",
      businessName: "Larkfield",
      tooltip: "Open Larkfield in Black 4",
    },
  );

  assert.deepEqual(
    black4AppTarget({}),
    {
      url: BLACK4_APP_URL,
      businessId: null,
      businessName: null,
      tooltip: "Open Black 4 in browser",
    },
  );
});

// ---- plugin registration & live updates ------------------------------------

async function mountPlugin(t, { account, businesses, sidebar, signedIn = true, initialOrigin = "wss://internal.example.test" } = {}) {
  const storage = memoryStorage(t);
  const plugin = await freshPlugin();
  const authkit = fakeAuthKit();
  if (signedIn) {
    const { refresh_token } = authkit.issue();
    storage.set(plugin.SIGNIN_KEY, JSON.stringify({ v: 1, refresh: refresh_token }));
  }
  const mcp = fakeMcp(authkit, {
    answer(message) {
      if (message.method === "tools/list") {
        return {
          result: {
            tools: [
              { name: "whoami", description: "Who am I", inputSchema: { type: "object" } },
              { name: "list_businesses", description: "List businesses", inputSchema: { type: "object" } },
            ],
          },
        };
      }
      if (message.method === "tools/call") {
        if (message.params?.name === "whoami") return { result: { content: [{ type: "text", text: JSON.stringify({ data: account }) }] } };
        if (message.params?.name === "list_businesses") return { result: { content: [{ type: "text", text: JSON.stringify({ data: { businesses } }) }] } };
      }
      return { result: { content: [{ type: "text", text: "{}" }] } };
    },
  });
  const net = https({ authkit, mcp });

  let origin = initialOrigin;
  const relayListeners = new Set();
  const panels = new Map(), pages = new Map();
  const services = new Map();
  let settingsCard = null;
  let cleanup = null;

  const ui = fakeReact();
  const defaultScreens = (acc, rows) => {
    if (!acc) return null;
    if (acc.screens) return acc.screens;
    const list = Array.isArray(rows) ? rows : [];
    if (acc.kind === "staff") {
      return Object.fromEntries(list.map(b => [b.businessId, { views: ["work", "context", "home", "jobs", "reviews", "reports", "tools", "data", "company", "you"], can: ["business:manage", "connections:view", "connections:manage", "users:manage", "work:request", "data:view", "context:edit", "agents:build"] }]));
    }
    return Object.fromEntries((acc.businesses ?? []).map(b => [b.businessId, { views: ["context", "home", "jobs", "reviews", "reports", "you"], can: b.admin ? ["business:manage", "connections:view", "connections:manage", "users:manage", "work:request", "data:view", "context:edit", "agents:build"] : (b.permissions ?? []) }]));
  };
  const ctx = {
    react: ui.React,
    pluginOwner: { id: "ai.black4", revision: "test" },
    provide: (name, value) => services.set(name, value),
    host: { request: async input => {
      if (new URL(input.url).pathname === "/api/v1/client/bootstrap" && account) {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ viewer: { data: account }, businesses: { data: { businesses: businesses ?? [] } }, screens: defaultScreens(account, businesses) }),
        };
      }
      return net.request(input);
    } },
    agents: {
      snapshot: () => ({ running: [], agents: [] }),
      addTool: () => () => {},
      register: () => {},
      types: () => [],
      subscribe: () => () => {},
    },
    settingsCards: { register: (entry) => { settingsCard = entry; } },
    pages: { register: entry => pages.set(entry.id, entry) },
    panels: { register: (entry) => { panels.set(entry.id, entry); } },
    conversation: { registerLink: () => {}, registerLinkPreview: () => {}, registerAccessory: () => {}, registerMessageAction: () => {} },
    browser: { available: false },
    relay: {
      snapshot: () => ({ status: "ready", origin, viewer: "a".repeat(64), scope: `${origin}/viewer`, session: {} }),
      subscribe: (listener) => { relayListeners.add(listener); return () => relayListeners.delete(listener); },
    },
    effect: (fn) => {
      const off = fn();
      if (off) cleanup = cleanup ? ((a, b) => () => { b(); a(); })(cleanup, off) : off;
    },
  };

  if (sidebar) ctx.reflect = { get: name => name === "sidebarSections" ? sidebar : undefined };
  plugin.apply(ctx);
  t.after(() => cleanup?.());

  const setOrigin = (next) => {
    origin = next;
    for (const listener of [...relayListeners]) listener();
  };

  return { ui, panels, pages, services, settingsCard, setOrigin };
}

test("Black 4 Core registers a global top-bar toolbar launcher that works signed out and updates for the customer's business", async (t) => {
  const signedOut = await mountPlugin(t, { signedIn: false });
  const launcherPanel = signedOut.panels.get("black4-app");
  assert.ok(launcherPanel, "registers the black4-app panel");
  assert.equal(launcherPanel.matches("https://app.black4.ai/reviews"), false, "never hijacks review links");
  assert.equal(launcherPanel.component(), null);
  assert.equal(typeof launcherPanel.toolbar, "function");

  const outView = signedOut.ui.render(launcherPanel.toolbar);
  t.after(outView.cleanup);
  const outLink = signedOut.ui.find(outView.tree, (n) => n.type === "a");
  assert.ok(outLink, "renders a browser link in the top bar even when signed out");
  assert.equal(outLink.props.href, BLACK4_APP_URL);
  assert.equal(outLink.props.target, "_blank");
  assert.equal(outLink.props.rel, "noopener noreferrer");
  assert.equal(outLink.props["aria-label"], "Open Black 4 in browser");
  assert.equal(signedOut.ui.label(outLink), "Black 4");
  assert.equal(signedOut.ui.find(outLink, (n) => n.type === "img")?.props.src, BLACK4_MARK);

  // Signed-out Settings keeps focus on Sign in (no extra header link).
  signedOut.ui.reset();
  const outSettings = signedOut.ui.render(signedOut.settingsCard.component);
  t.after(outSettings.cleanup);
  assert.equal(signedOut.ui.find(outSettings.tree, (n) => n.type === "a" && n.props.href?.startsWith(BLACK4_APP_URL)), null);

  // Connected customer resolves straight to their business in both top bar and Settings.
  const customer = await mountPlugin(t, {
    signedIn: true,
    account: { kind: "customer", email: "alex@northwind.example" },
    businesses: [{ businessId: "biz_northwind", name: "Northwind", buzzCommunity: { host: "northwind.example.test" } }],
  });
  const custPanel = customer.panels.get("black4-app");
  await until(() => {
    customer.ui.reset();
    const view = customer.ui.render(custPanel.toolbar);
    view.cleanup();
    return customer.ui.find(view.tree, (n) => n.type === "a")?.props.href === `${BLACK4_APP_URL}/businesses/biz_northwind`;
  }, { what: "customer business URL" });

  customer.ui.reset();
  const custView = customer.ui.render(custPanel.toolbar);
  t.after(custView.cleanup);
  const custLink = customer.ui.find(custView.tree, (n) => n.type === "a");
  assert.equal(custLink.props.href, `${BLACK4_APP_URL}/businesses/biz_northwind`);
  assert.equal(custLink.props.title, "Open Northwind in Black 4");

  customer.ui.reset();
  const custSettings = customer.ui.render(customer.settingsCard.component);
  t.after(custSettings.cleanup);
  const settingsLink = customer.ui.find(custSettings.tree, (n) => n.type === "a" && n.props.href === `${BLACK4_APP_URL}/businesses/biz_northwind`);
  assert.ok(settingsLink, "connected Settings header includes Open Black 4 link");
  assert.equal(customer.ui.label(settingsLink), "Open Black 4");
});

test("top-bar launcher follows Buzz community switches live for staff", async (t) => {
  const staff = await mountPlugin(t, {
    signedIn: true,
    initialOrigin: "wss://internal.example.test",
    account: { kind: "staff", email: "operator@black4.example" },
    businesses: [
      { businessId: "biz_northwind", name: "Northwind", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } },
      { businessId: "biz_larkfield", name: "Larkfield", buzzCommunity: { communityId: "relay:wss://larkfield.example.test/" } },
    ],
  });
  const panel = staff.panels.get("black4-app");

  // Wait until businesses have loaded; in the internal community it points to BLACK4_APP_URL.
  await until(() => {
    staff.ui.reset();
    staff.setOrigin("wss://northwind.example.test");
    const probe = staff.ui.render(panel.toolbar);
    probe.cleanup();
    return staff.ui.find(probe.tree, (n) => n.type === "a")?.props.href === `${BLACK4_APP_URL}/businesses/biz_northwind`;
  }, { what: "staff business list loaded" });

  // Mount once, subscribe to relay, then switch communities and re-render with preserved state.
  staff.ui.reset();
  staff.setOrigin("wss://internal.example.test");
  const first = staff.ui.render(panel.toolbar);
  t.after(first.cleanup);
  assert.equal(staff.ui.find(first.tree, (n) => n.type === "a").props.href, BLACK4_APP_URL);

  staff.setOrigin("wss://larkfield.example.test");
  const second = staff.ui.render(panel.toolbar);
  t.after(second.cleanup);
  const larkLink = staff.ui.find(second.tree, (n) => n.type === "a");
  assert.equal(larkLink.props.href, `${BLACK4_APP_URL}/businesses/biz_larkfield`);
  assert.equal(larkLink.props.title, "Open Larkfield in Black 4");
});

test("one Black 4 button: the web link steps aside while Staff's side panel is in the top bar", async (t) => {
  const staff = await mountPlugin(t, { account: { kind: "staff", email: "operator@black4.example" }, businesses: [] });
  const panel = staff.panels.get("black4-app");
  const link = () => {
    staff.ui.reset();
    const view = staff.ui.render(panel.toolbar);
    view.cleanup();
    return staff.ui.find(view.tree, (n) => n.type === "a") ?? null;
  };
  assert.ok(link(), "the web link shows on its own");
  const bridge = staff.services.get("black4Staff").attach({ hosts: [], request: async () => { throw new Error("unused"); } });
  bridge.panelShown(true);
  assert.equal(link(), null, "Staff's panel has the [4]; no second one");
  bridge.panelShown(false);
  assert.ok(link(), "back when the panel goes");
  bridge.panelShown(true);
  bridge.dispose();
  assert.ok(link(), "and when Staff disconnects");
});

test("Core alone opens the workspace for admins and members alike without duplicate navigation", async t => {
  const north = { businessId: "north", name: "North Wind", buzzCommunity: { communityId: "wss://north.example.test" } };
  const south = { businessId: "south", name: "South", buzzCommunity: { communityId: "wss://south.example.test" } };
  const cards = new Set();
  const sidebar = { registerCard(card) { cards.add(card); return () => cards.delete(card); } };
  const app = await mountPlugin(t, {
    sidebar, businesses: [north, south], initialOrigin: north.buzzCommunity.communityId,
    account: { kind: "customer", email: "admin@example.test", businesses: [{...north, admin:true}, {...south, admin:false}] },
  });
  await until(() => [...cards][0]?.title === north.name);
  assert.equal(cards.size, 1);
  assert.equal([...cards][0].icon, undefined);
  assert.ok(app.panels.has("workspace"));
  app.setOrigin(south.buzzCommunity.communityId);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cards.size, 1);
  await until(() => [...cards][0]?.title === south.name);
  assert.equal(cards.size, 1);
  assert.ok(![...cards][0].actions.some(a => a.id === "tools"));
  app.setOrigin(north.buzzCommunity.communityId);
  await until(() => [...cards][0]?.title === north.name);
  assert.equal(cards.size, 1);
});

test("legacy Staff owns the old business card only while attached, compatible Staff leaves it in Core", async t => {
  const origin = "wss://north.example.test";
  const cards = new Set();
  const sidebar = { registerCard(card) { cards.add(card); return () => cards.delete(card); } };
  const app = await mountPlugin(t, { sidebar, initialOrigin: origin, account: { kind:"staff", email:"operator@example.test" },
    businesses: [{businessId:"north", name:"North Wind", buzzCommunity:{communityId:origin}}] });
  await until(() => [...cards][0]?.title === "North Wind");
  const service = app.services.get("black4Staff");
  const old = service.attach({ hosts: [] });
  assert.equal(cards.size, 0);
  old.dispose();
  assert.equal(cards.size, 1);
  const current = service.attach({ hosts: [], workspaceVersion: 2 });
  assert.equal(current.workspaceVersion, 2);
  assert.equal(cards.size, 1);
  current.dispose();
  assert.equal(cards.size, 1);
});

test("legacy Staff letting go while Core closes does not break Core's shutdown", async t => {
  const cards = new Set();
  let closing = false;
  // Buzz refuses new contributions from a plugin it is closing.
  const sidebar = { registerCard(card) {
    if (closing) throw new Error("cannot create effect on inactive context");
    cards.add(card); return () => cards.delete(card);
  } };
  const app = await mountPlugin(t, { sidebar, account: { kind:"staff", email:"operator@example.test" } });
  const service = app.services.get("black4Staff");
  await until(() => service && cards.size === 1);
  const old = service.attach({ hosts: [] });
  await until(() => cards.size === 0);
  closing = true;
  assert.doesNotThrow(() => old.dispose());
  // The rest of the detach still ran: another Staff can connect.
  closing = false;
  service.attach({ hosts: [], workspaceVersion: 1 }).dispose();
});

test("cold start keeps one sign-in path and falls back to Reviews if the card fails", async t => {
  const cards = new Set();
  const app = await mountPlugin(t, { signedIn: false, sidebar: {
    registerCard(c) { cards.add(c); return () => cards.delete(c); },
  } });
  assert.deepEqual([...cards].map(c => c.title), ["Black 4"]);
  assert.equal(app.pages.get("reviews").primary, false);
  const failed = await mountPlugin(t, { signedIn: false, sidebar: {
    registerCard() { throw new Error("unavailable"); },
  } });
  assert.equal(failed.pages.get("reviews").primary, true);
});
