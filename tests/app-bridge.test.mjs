// Generalized Black 4 sibling-plugin bridge (`ctx.provide("black4App", ...)`):
// independent handle disposal, customer & staff support, memoized snapshots for
// useSyncExternalStore, active business resolution, direct vs call_tool routing,
// readAnswer unwrapping, generation guards, tool allowlist, sign-out/stop, and
// workspace deep-linking. Fictional businesses and people only.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeAuthKit, fakeMcp, https, freshPlugin, until } from "./fakes.mjs";

const {
  createBlack4AppProvider,
  isBlack4AppToolAllowed,
  readAnswer,
} = await freshPlugin();

function memoryStorage(t) {
  const store = new Map();
  const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
  });
  t.after(() => {
    if (prev) Object.defineProperty(globalThis, "localStorage", prev);
    else delete globalThis.localStorage;
  });
  return store;
}

function fakeReact() {
  const h = (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } });
  return {
    Fragment: "fragment",
    createElement: h,
    useState: (v) => [typeof v === "function" ? v() : v, () => {}],
    useReducer: (r, v) => [v, () => {}],
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useId: () => "id",
    useEffect: () => {},
    useLayoutEffect: () => {},
    useSyncExternalStore: (_sub, snap) => snap(),
    Component: class {},
  };
}

function createUnitBridge(overrides = {}) {
  const current = { businessId: "biz_northwind", name: "Northwind Co", permissions: ["money-map:view"] };
  let state = {
    status: "connected",
    account: {
      kind: "customer",
      email: "alex@northwind.example",
      name: "Alex Mercer",
      businesses: [current],
      screens: { biz_northwind: { views: ["context", "home", "jobs", "reviews", "reports", "you"], can: ["money-map:view"] } },
    },
    businesses: [
      { businessId: "biz_northwind", name: "Northwind Co", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } },
      { businessId: "biz_larkfield", name: "Larkfield Supply", buzzCommunity: { host: "larkfield.example.test" } },
    ],
    ...(overrides.state ?? {}),
  };
  let signingOut = overrides.signingOut ?? false;
  let stopped = overrides.stopped ?? false;
  let generation = overrides.generation ?? 1;
  let listedNames = new Set(overrides.listedNames ?? ["whoami", "call_tool", "get_business_context"]);
  let origin = overrides.origin ?? "wss://northwind.example.test/";

  const stateListeners = new Set();
  const relayListeners = new Set();
  const mcpCalls = [];
  const navCalls = [];
  let disposeCleanup = null;

  const MockSignInPrompt = function MockSignInPrompt() { return null; };
  const invokeRequest = overrides.invokeRequest ?? (async (method, params, opts) => {
    mcpCalls.push({ method, params, opts });
    return { content: [{ type: "text", text: JSON.stringify({ ok: true, tool: params.name, args: params.arguments }) }] };
  });

  let visit = { current, account: state.account, origin };
  const provider = createBlack4AppProvider({
    getState: () => state,
    isConnected: () => state.status === "connected" && !signingOut && !stopped,
    getGeneration: () => generation,
    getListedNames: () => listedNames,
    subscribeState: (fn) => { stateListeners.add(fn); return () => stateListeners.delete(fn); },
    subscribeWorkspace: (fn) => { relayListeners.add(fn); return () => relayListeners.delete(fn); },
    invokeRequest,
    refreshAccount: overrides.refreshAccount,
    formatCall: (name, args) => ({ name, arguments: args, _meta: { "ai.black4/buzz-action": "person" } }),
    unwrapAnswer: readAnswer,
    readTimeoutMs: 15_000,
    writeTimeoutMs: 45_000,
    SignInPrompt: MockSignInPrompt,
    getWorkspaceVisit: overrides.getWorkspaceVisit ?? (() => visit),
    openWorkspaceTarget: overrides.openWorkspaceTarget ?? ((target) => { navCalls.push(target); return true; }),
    onDispose: (fn) => { disposeCleanup = fn; },
  });

  return {
    provider,
    MockSignInPrompt,
    mcpCalls,
    navCalls,
    stateListeners,
    relayListeners,
    setState(patch) {
      state = { ...state, ...patch };
      for (const fn of [...stateListeners]) fn();
    },
    setSigningOut(next) { signingOut = next; },
    setStopped(next) { stopped = next; },
    setGeneration(next) { generation = next; },
    setListedNames(names) { listedNames = new Set(names); },
    setOrigin(next) {
      origin = next;
      visit = { ...visit, origin };
      for (const fn of [...relayListeners]) fn();
    },
    emitRelayWithoutChange() {
      for (const fn of [...relayListeners]) fn();
    },
    teardown() { disposeCleanup?.(); },
  };
}

// ---- Unit tests for createBlack4AppProvider --------------------------------

test("app-bridge: validates the supported app and version, and disposes handles independently", async () => {
  const env = createUnitBridge();

  assert.equal(Object.isFrozen(env.provider), true);
  assert.equal(env.provider.version, 2);

  for (const bad of [
    undefined,
    null,
    {},
    { pluginId: "" },
    { pluginId: "a" },
    { pluginId: ".leading-dot" },
    { pluginId: "bad plugin!" },
    { pluginId: "a".repeat(101) },
    { pluginId: 42 },
  ]) {
    assert.throws(() => env.provider.attach(bad), /pluginId/i);
  }
  for (const version of [undefined, 1, 3]) {
    assert.throws(() => env.provider.attach({ pluginId: "ai.black4.money-map", version }), /version/i);
  }

  const moneyMap = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
  assert.throws(() => env.provider.attach({ pluginId: "unknown.app", version: 2 }), /Unsupported/);
  const secondHandle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
  assert.equal(Object.isFrozen(moneyMap), true);
  assert.equal(Object.isFrozen(secondHandle), true);
  assert.equal(moneyMap.active(), true);
  assert.equal(secondHandle.active(), true);
  assert.equal(moneyMap.SignInPrompt, env.MockSignInPrompt);
  assert.equal(secondHandle.SignInPrompt, env.MockSignInPrompt);

  let moneyHits = 0;
  let growthHits = 0;
  const offMoney = moneyMap.subscribe(() => { moneyHits += 1; });
  const offGrowth = secondHandle.subscribe(() => { growthHits += 1; });
  assert.equal(env.stateListeners.size, 1);
  assert.equal(env.relayListeners.size, 1);

  env.setOrigin("wss://larkfield.example.test/");
  assert.equal(moneyHits, 1);
  assert.equal(growthHits, 1);

  // Disposing one handle leaves the other attached.
  moneyMap.dispose();
  moneyMap.dispose(); // idempotent
  assert.equal(moneyMap.active(), false);
  assert.equal(secondHandle.active(), true);
  await assert.rejects(() => moneyMap.call("get_money_map", { businessId: "biz_larkfield" }), { code: "offline" });
  assert.equal(moneyMap.openWorkspace({ businessId: "biz_larkfield", tab: "tools" }), false);

  // Subscribing after dispose is a safe no-op.
  let lateHits = 0;
  const offLate = moneyMap.subscribe(() => { lateHits += 1; });
  env.setOrigin("wss://northwind.example.test/");
  assert.equal(moneyHits, 1);
  assert.equal(lateHits, 0);
  assert.equal(growthHits, 2);
  offLate();
  offMoney();

  // secondHandle still makes MCP calls cleanly.
  assert.equal(moneyMap.snapshot().activeBusinessId, null);
  const res = await secondHandle.call("get_money_map", { businessId: "biz_northwind" });
  assert.equal(res.ok, true);

  // Unsubscribing/disposing last plugin cleans up Core state & relay listeners.
  offGrowth();
  assert.equal(env.stateListeners.size, 0);
  assert.equal(env.relayListeners.size, 0);
  secondHandle.dispose();
});

test("app-bridge: memoized snapshot() is stable for useSyncExternalStore and resolves activeBusinessId cleanly", () => {
  const env = createUnitBridge();
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });

  const s1 = handle.snapshot();
  const s2 = handle.snapshot();
  assert.strictEqual(s1, s2, "repeated snapshot() returns identical reference");
  assert.equal(Object.isFrozen(s1), true);
  assert.equal(Object.isFrozen(s1.account), true);
  assert.equal(Object.isFrozen(s1.businesses), true);
  assert.equal(Object.isFrozen(s1.businesses[0]), true);

  assert.deepEqual(s1.account, { name: "Alex Mercer" });
  assert.deepEqual(s1.businesses, [{ businessId: "biz_northwind", name: "Northwind Co" }]);
  assert.equal(s1.activeBusinessId, "biz_northwind");
  assert.equal(s1.viewerKey, null);
  env.setState({ log: ["connected"] });
  assert.strictEqual(handle.snapshot(), s1);
  let hits = 0;
  handle.subscribe(() => { hits += 1; });
  env.emitRelayWithoutChange();
  assert.equal(hits, 0);
  env.setState({ account: { kind: "staff" } });
  assert.equal(hits, 1);
  assert.deepEqual(handle.snapshot().businesses, []);
  assert.equal(handle.snapshot().account, null);
  handle.dispose();
});

test("app-bridge: call() routes direct vs call_tool, sets timeouts, unwraps readAnswer, throws on isError and invalid JSON, and guards generation changes", async () => {
  let nextResponse = null;
  let pendingResolve = null;
  const current = { businessId: "biz_northwind" };
  const account = { kind: "customer", screens: { biz_northwind: { views: ["reviews"], can: ["money-map:view", "money-map:edit"] } } };
  const visit = { account, current };
  const env = createUnitBridge({
    state: { account },
    getWorkspaceVisit: () => visit,
    listedNames: ["whoami", "call_tool", "get_money_map"],
    invokeRequest: async (method, params, opts) => {
      env.mcpCalls.push({ method, params, opts });
      if (nextResponse === "pending") {
        return new Promise((resolve) => { pendingResolve = resolve; });
      }
      const res = nextResponse;
      nextResponse = null;
      return res;
    },
  });
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });

  // 1. Direct call when tool is in listedNames.
  nextResponse = { content: [{ type: "text", text: JSON.stringify({ businessId: "biz_northwind", docs: [] }) }] };
  const direct = await handle.call("get_money_map", { businessId: "biz_northwind" });
  assert.deepEqual(direct, { businessId: "biz_northwind", docs: [] });
  assert.equal(env.mcpCalls.at(-1).params.name, "get_money_map");
  assert.deepEqual(env.mcpCalls.at(-1).params.arguments, { businessId: "biz_northwind" });
  assert.deepEqual(env.mcpCalls.at(-1).params._meta, { "ai.black4/buzz-action": "person" });
  assert.equal(env.mcpCalls.at(-1).opts.timeoutMs, 15_000);

  env.setListedNames(["call_tool"]);
  // 2. Fallback via call_tool when tool is outside CORE_TOOLS (e.g. get_money_map / update_money_map).
  nextResponse = { content: [{ type: "text", text: JSON.stringify({ nodes: [{ id: "n1" }], edges: [] }) }] };
  const moneyMap = await handle.call("get_money_map", { businessId: "biz_northwind" });
  assert.deepEqual(moneyMap, { nodes: [{ id: "n1" }], edges: [] });
  assert.equal(env.mcpCalls.at(-1).params.name, "call_tool");
  assert.deepEqual(env.mcpCalls.at(-1).params.arguments, { name: "get_money_map", arguments: { businessId: "biz_northwind" } });
  assert.equal(env.mcpCalls.at(-1).opts.timeoutMs, 15_000);

  nextResponse = { structuredContent: { data: { saved: true, revision: 3 } }, content: [{ type: "text", text: "Saved" }] };
  const updated = await handle.call("update_money_map", { businessId: "biz_northwind", nodes: [] });
  assert.deepEqual(updated, { saved: true, revision: 3 });
  assert.equal(env.mcpCalls.at(-1).params.name, "call_tool");
  assert.equal(env.mcpCalls.at(-1).opts.timeoutMs, 45_000);

  // 3. Direct call when server does not list call_tool.
  env.setListedNames(["whoami"]);
  nextResponse = { content: [{ type: "text", text: JSON.stringify({ ok: true }) }] };
  const directNoWrapper = await handle.call("get_money_map", { businessId: "biz_northwind" });
  assert.deepEqual(directNoWrapper, { ok: true });
  assert.equal(env.mcpCalls.at(-1).params.name, "get_money_map");

  // 4. isError throws descriptive Error.
  nextResponse = { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "forbidden", message: "No access to this business." } }) }] };
  await assert.rejects(() => handle.call("get_money_map", { businessId: "biz_northwind" }), (err) => {
    assert.match(err.message, /No access to this business/);
    assert.equal(err.serverCode, "forbidden");
    return true;
  });

  // 5. Invalid JSON text throws descriptive Error.
  nextResponse = { content: [{ type: "text", text: "<html>not json</html>" }] };
  await assert.rejects(() => handle.call("get_money_map", { businessId: "biz_northwind" }), /invalid JSON/i);

  // 6. Non-object args rejected cleanly.
  await assert.rejects(() => handle.call("get_money_map", ["bad"]), TypeError);

  // 7. Generation change mid-flight rejects with offline error even if MCP returns ok.
  nextResponse = "pending";
  const inFlight = handle.call("get_money_map", { businessId: "biz_northwind" });
  env.setGeneration(2);
  pendingResolve({ content: [{ type: "text", text: JSON.stringify({ stale: true }) }] });
  await assert.rejects(() => inFlight, (err) => {
    assert.equal(err.code, "offline");
    assert.match(err.message, /sign-in changed/i);
    return true;
  });

  handle.dispose();
});

test("app-bridge: allows only the two supported operation names", async () => {
  const env = createUnitBridge();
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });

  const mustBlock = [
    "call_tool",
    "CALL_TOOL",
    "call_provider",
    "call_provider_mcp",
    "treg_call",
    "Treg_Call",
    "query_warehouse",
    "run_sql",
    "Run_SQL",
    "apply_approved_change",
    "execute_approved_change",
    "record_review_decision",
    "approve_review",
    "decide_review_item",
    "set_money_map_access",
    "SET_MONEY_MAP_ACCESS",
    "set_customer_role",
    "Set_Customer_Role",
    "sign_hardware_request",
    "renew_signin",
    "get_business_context",
    "get_future_tool",
    "GET_MONEY_MAP",
    "delete_money_map",
    "DELETE_NODE",
    "delete_business",
    "",
    "a",
    "1invalid",
    "has-dash",
    "has space",
    "bad!",
    "a".repeat(101),
  ];

  for (const tool of mustBlock) {
    assert.equal(isBlack4AppToolAllowed(tool), false, `expected ${JSON.stringify(tool)} to be disallowed`);
    await assert.rejects(() => handle.call(tool, {}), (err) => {
      assert.equal(err.code, "unavailable");
      assert.match(err.message, /unavailable/i);
      return true;
    });
  }
  assert.equal(env.mcpCalls.length, 0, "blocked tools never reach MCP");
  assert.equal(isBlack4AppToolAllowed("get_money_map"), true);
  assert.equal(isBlack4AppToolAllowed("update_money_map"), true);

  handle.dispose();
});

test("app-bridge: sign-out, stop, and provider teardown invalidate active() and reject call()", async () => {
  const env = createUnitBridge();
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
  assert.equal(handle.active(), true);

  // Signing out mid-flight immediately marks bridge inactive.
  env.setSigningOut(true);
  assert.equal(handle.active(), false);
  await assert.rejects(() => handle.call("get_money_map", {}), { code: "offline" });

  // Signed-out state clears account/businesses from snapshot.
  env.setSigningOut(false);
  env.setState({ status: "signed-out", businesses: null });
  assert.equal(handle.active(), false);
  assert.equal(handle.snapshot().status, "signed-out");
  assert.equal(handle.snapshot().account, null);
  assert.deepEqual(handle.snapshot().businesses, []);
  assert.equal(handle.snapshot().activeBusinessId, null);
  await assert.rejects(() => handle.call("get_money_map", {}), { code: "offline" });

  // Reconnect works again.
  env.setState({
    status: "connected",
    account: { kind: "staff", email: "ops@black4.example", name: "Pat Operator" },
    businesses: [{ businessId: "biz_northwind", name: "Northwind Co", buzzCommunity: null }],
  });
  assert.equal(handle.active(), true);
  assert.equal(handle.snapshot().account, null);

  // Stopped invalidates active() and rejects call().
  env.setStopped(true);
  assert.equal(handle.active(), false);
  await assert.rejects(() => handle.call("get_money_map", {}), { code: "offline" });

  // Provider teardown notifies listeners and detaches all handles.
  env.setStopped(false);
  let teardownNotified = 0;
  handle.subscribe(() => { teardownNotified += 1; });
  env.teardown();
  assert.equal(teardownNotified, 1);
  assert.equal(handle.active(), false);
  assert.throws(() => env.provider.attach({ pluginId: "ai.black4.late" }), /not running/i);
});

test("app-bridge: openWorkspace resolves defaults, validates tabs, and forwards params", () => {
  const env = createUnitBridge();
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });

  assert.equal(handle.openWorkspace(), true);
  assert.deepEqual(env.navCalls.at(-1), {
    businessId: "biz_northwind",
    tab: "tools",
    params: { tab: "tools", business: "biz_northwind" },
    extraParams: {},
  });

  assert.equal(handle.openWorkspace({ businessId: "biz_larkfield", tab: "context" }), false);
  assert.equal(handle.openWorkspace({ tab: "nonexistent-tab" }), false);
  assert.equal(env.navCalls.length, 1);

  handle.dispose();
});

// ---- End-to-end Core plugin integration tests ------------------------------

async function mountCore(t, {
  account,
  bootstrap = true,
  screens,
  businesses,
  listed = ["whoami", "list_businesses", "call_tool", "get_business_context"],
  signedIn = true,
  initialOrigin = "wss://northwind.example.test/",
  pluginOwnerId = "ai.black4",
  navScreen = null,
  withWorkspace = false,
  onToolCall,
} = {}) {
  const storage = memoryStorage(t);
  const plugin = await freshPlugin();
  const authkit = fakeAuthKit();
  if (signedIn) {
    const { refresh_token } = authkit.issue();
    storage.set(plugin.SIGNIN_KEY, JSON.stringify({ v: 1, refresh: refresh_token }));
  }
  const recorded = [];
  const mcp = fakeMcp(authkit, {
    answer(message) {
      if (message.method === "tools/list") {
        return {
          result: {
            tools: listed.map((name) => ({ name, description: name, inputSchema: { type: "object" } })),
          },
        };
      }
      if (message.method === "tools/call") {
        const params = message.params;
        if (params?.name === "whoami") return { result: { content: [{ type: "text", text: JSON.stringify({ data: bootstrap ? null : account }) }] } };
        if (params?.name === "list_businesses") return { result: { content: [{ type: "text", text: JSON.stringify({ data: { businesses } }) }] } };
        recorded.push(params);
        if (onToolCall) return onToolCall(params);
        return { result: { content: [{ type: "text", text: JSON.stringify({ ok: true, received: params }) }] } };
      }
      return { result: { content: [{ type: "text", text: "{}" }] } };
    },
  });
  const net = https({ authkit, mcp });

  let origin = initialOrigin;
  const relayListeners = new Set();
  const services = new Map();
  const openedNav = [];
  const openedPanels = [];
  let cleanup = null;

  const nav = {
    snapshot: () => (navScreen ? { entry: { target: navScreen } } : { entry: null }),
    subscribe: () => () => {},
    open: (dest) => { openedNav.push(dest); return { status: "opened" }; },
  };
  const sidebarSections = { registerCard: () => () => {} };

  const ctx = {
    react: fakeReact(),
    pluginOwner: { id: pluginOwnerId, revision: "test-rev" },
    provide: (name, value) => services.set(name, value),
    reflect: {
      get: (name) => {
        if (name === "navigation") return nav;
        if (withWorkspace && name === "sidebarSections") return sidebarSections;
        return undefined;
      },
    },
    host: { request: async input => {
      if (bootstrap && new URL(input.url).pathname === "/api/v1/client/bootstrap") {
        const bootScreens = screens ?? (account?.screens ?? (account?.kind === "staff"
          ? Object.fromEntries((businesses ?? []).map((b) => [b.businessId, {
              views: ["work", "context", "home", "jobs", "reviews", "reports", "tools", "data", "company", "you", ...(account.businessPermissions?.[b.businessId]?.includes("money-map:view") ? ["money-map"] : [])],
              can: ["business:manage", "connections:view", "connections:manage", "users:manage", "work:request", "data:view", "context:edit", "agents:build", ...(account.businessPermissions?.[b.businessId] ?? [])],
            }]))
          : Object.fromEntries((account?.businesses ?? []).map((b) => [b.businessId, {
              views: ["context", "home", "jobs", "reviews", "reports", "you"],
              can: [...(b.permissions ?? [])],
            }]))));
        return { status: 200, headers: { "content-type": "application/json" },
          body: JSON.stringify({ viewer: { data: account }, businesses: { businesses }, screens: bootScreens }) };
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
    settingsCards: { register: () => {} },
    pages: { register: () => {}, snapshot: () => [], subscribe: () => () => {} },
    panels: {
      register: () => {},
      requestOpen: (req) => { openedPanels.push(req); return true; },
    },
    conversation: { registerLink: () => {}, registerLinkPreview: () => {}, registerAccessory: () => {}, registerMessageAction: () => {} },
    browser: { available: false },
    relay: {
      snapshot: () => ({ status: "ready", origin, viewer: "b".repeat(64), scope: `${origin}/viewer`, session: {} }),
      subscribe: (listener) => { relayListeners.add(listener); return () => relayListeners.delete(listener); },
    },
    effect: (fn) => {
      const off = fn();
      if (off) cleanup = cleanup ? ((a, b) => () => { b(); a(); })(cleanup, off) : off;
    },
  };

  plugin.apply(ctx);
  t.after(() => cleanup?.());

  return {
    services,
    recorded,
    openedNav,
    openedPanels,
    setOrigin(next) {
      origin = next;
      for (const listener of [...relayListeners]) listener();
    },
    disposeCore() {
      const fn = cleanup;
      cleanup = null;
      fn?.();
    },
  };
}

test("Core provides black4App for both customer and staff accounts, routes call_tool cleanly, and tracks community switches", async (t) => {
  const northwind = { businessId: "biz_northwind", name: "Northwind Co", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } };
  const larkfield = { businessId: "biz_larkfield", name: "Larkfield Supply", buzzCommunity: { communityId: "relay:wss://larkfield.example.test/" } };

  for (const kind of ["customer", "staff"]) {
    const core = await mountCore(t, {
      bootstrap: true,
      account: { kind, email: `${kind}@northwind.example`, name: `${kind} User`, ...(kind === "staff"
        ? { businesses: "all", businessPermissions: { biz_northwind: ["money-map:view"] } }
        : { businesses: [{ ...northwind, permissions: ["money-map:view"] }, larkfield] }) },
      businesses: [northwind, larkfield],
      initialOrigin: "wss://northwind.example.test/",
      withWorkspace: true,
      onToolCall(params) {
        if (params.name === "call_tool" && params.arguments?.name === "get_money_map") {
          return { result: { content: [{ type: "text", text: JSON.stringify({ businessId: params.arguments.arguments.businessId, nodes: [{ id: "rev" }] }) }] } };
        }
        return { result: { content: [{ type: "text", text: JSON.stringify({ direct: true, name: params.name }) }] } };
      },
    });

    const provider = core.services.get("black4App");
    assert.ok(provider, `black4App provided for ${kind}`);
    const handle = provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
    t.after(() => handle.dispose());

    await until(() => handle.active() && handle.snapshot().businesses.length === 1, { what: `${kind} bridge connected` });
    assert.equal(handle.snapshot().account.name, `${kind} User`);
    assert.equal(handle.snapshot().account.businessPermissions, undefined);
    await assert.rejects(handle.call("update_money_map", { businessId: "biz_northwind" }), { code: "forbidden" });
    assert.equal(handle.snapshot().activeBusinessId, "biz_northwind");
    assert.equal(handle.snapshot().activeBusinessName, "Northwind Co");
    assert.equal(handle.snapshot().viewerKey, null);
    assert.equal(typeof handle.SignInPrompt, "function");

    // Non-CORE_TOOLS tool goes through call_tool and unwraps cleanly.
    const map = await handle.call("get_money_map", { businessId: "biz_northwind" });
    assert.deepEqual(map, { businessId: "biz_northwind", nodes: [{ id: "rev" }] });
    assert.equal(core.recorded.at(-1).name, "call_tool");
    assert.deepEqual(core.recorded.at(-1)._meta, { "ai.black4/buzz-action": "person" });

    let changes = 0;
    handle.subscribe(() => { changes += 1; });
    core.setOrigin("wss://larkfield.example.test/");
    assert.ok(changes > 0);
    assert.equal(handle.snapshot().activeBusinessId, null);
    assert.deepEqual(handle.snapshot().businesses, []);
    assert.equal(handle.openWorkspace({ tab: "tools" }), false);
    await assert.rejects(handle.call("get_money_map", { businessId: "biz_larkfield" }), { code: "forbidden" });

    // Stopping Core invalidates active() and rejects subsequent calls.
    core.disposeCore();
    assert.equal(handle.active(), false);
    await assert.rejects(() => handle.call("get_money_map", { businessId: "biz_larkfield" }), { code: "offline" });
  }
});

test("Core openWorkspace opens side panel beside active conversation when available and omits black4App for non-Core owners", async (t) => {
  const northwind = { businessId: "biz_northwind", name: "Northwind Co", buzzCommunity: { communityId: "relay:wss://northwind.example.test/" } };
  const core = await mountCore(t, {
    account: { kind: "customer", email: "alex@northwind.example", name: "Alex", businesses: [{ ...northwind, permissions: ["money-map:view"] }] },
    businesses: [northwind],
    withWorkspace: true,
    navScreen: { kind: "conversation", channelId: "chan-general", inline: "root-123" },
  });
  const handle = core.services.get("black4App").attach({ pluginId: "ai.black4.money-map", version: 2 });
  t.after(() => handle.dispose());
  await until(() => handle.active() && handle.snapshot().activeBusinessId === "biz_northwind", { what: "customer ready" });

  assert.equal(handle.openWorkspace({ tab: "context", item: "rev-metric" }), true);
  assert.equal(core.openedPanels.length, 1);
  assert.equal(core.openedPanels[0].channelId, "chan-general");
  assert.equal(core.openedPanels[0].rootId, "root-123");
  assert.equal(core.openedPanels[0].target, "https://app.black4.ai/buzz-workspace?item=rev-metric&tab=context&business=biz_northwind");
  assert.equal(core.openedNav.length, 0);

  // Non-ai.black4 pluginOwner does not expose black4App.
  const other = await mountCore(t, {
    pluginOwnerId: "other.plugin",
    signedIn: false,
  });
  assert.equal(other.services.get("black4App"), undefined);
});

test("Money Map requires a current workspace and grants on that account, including through call_tool", async () => {
  const businessId = "biz_northwind";
  const current = { businessId, permissions: ["money-map:view", "money-map:edit"] };
  for (const listedNames of [["call_tool"], ["get_money_map", "update_money_map"]]) {
    const screen = { views: ["reviews"], can: ["business:view", "work:request"] };
    const account = { kind: "customer", screens: { [businessId]: screen } };
    let visit = null;
    const env = createUnitBridge({ state: { account }, listedNames, getWorkspaceVisit: () => visit });
    const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
    const denied = (name, args = { businessId }) => assert.rejects(handle.call(name, args), { code: "forbidden" });
    await denied("get_money_map");
    visit = { account, current };
    await denied("get_money_map");
    await denied("update_money_map");
    screen.can = ["money-map:view"];
    await denied("get_money_map", { businessId: "biz_larkfield" });
    await denied("get_money_map", {});
    await denied("update_money_map");
    assert.equal(env.mcpCalls.length, 0);
    await handle.call("get_money_map", { businessId });
    assert.equal(env.mcpCalls.length, 1);
    const pending = handle.call("get_money_map", { businessId });
    visit = { account, current };
    await assert.rejects(pending, { code: "forbidden" });
    const revoked = handle.call("get_money_map", { businessId });
    screen.can = [];
    await assert.rejects(revoked, { code: "forbidden" });
    handle.dispose();
  }
});

test("Money Map discards a response for another business", async () => {
  const current = { businessId: "biz_northwind" };
  const account = { kind: "customer", screens: { biz_northwind: { views: ["reviews"], can: ["money-map:view"] } } };
  const visit = { account, current };
  const env = createUnitBridge({
    state: { account }, getWorkspaceVisit: () => visit,
    invokeRequest: async () => ({ structuredContent: { data: { businessId: "biz_larkfield" } } }),
  });
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
  await assert.rejects(handle.call("get_money_map", { businessId: current.businessId }), { code: "forbidden" });
  handle.dispose();
});

test("Map access refresh reads live server screens and drops late replies", async () => {
  let can = ["money-map:view", "money-map:edit"];
  let calls = 0;
  const env = createUnitBridge({
    async refreshAccount() {
      calls += 1;
      return {
        kind: "customer",
        email: "alex@northwind.example",
        screens: { biz_northwind: { views: ["reviews"], can } },
      };
    },
  });
  const handle = env.provider.attach({ pluginId: "ai.black4.money-map", version: 2 });
  assert.equal(handle.snapshot().moneyMapAccess, "view");
  assert.equal(await handle.checkMoneyMapAccess(), "view");
  assert.equal(calls, 1);
  can = [];
  assert.equal(await handle.checkMoneyMapAccess(), null);
  can = ["money-map:view"];
  const pending = handle.checkMoneyMapAccess();
  env.setOrigin("wss://elsewhere.example.test/");
  assert.equal(await pending, null);
  handle.dispose();
});
