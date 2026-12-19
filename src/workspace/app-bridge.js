// Money Map is opt-in for each business, including for administrators and
// staff. Only the signed-in account supplies grants. Platform Control must
// still enforce current access on every operation, including agent calls.
export function moneyMapAccess(account, businessId) {
  if (typeof businessId !== "string" || !businessId.trim()) return null;
  let grants;
  if (account?.kind === "staff") {
    const byId = account.businessPermissions;
    if (!byId || typeof byId !== "object" || Array.isArray(byId) || !Object.hasOwn(byId, businessId)) return null;
    grants = byId[businessId];
  } else {
    if (account?.kind !== "customer" || !Array.isArray(account.businesses)) return null;
    const rows = account.businesses.filter(row => row?.businessId === businessId);
    if (rows.length !== 1 || (rows[0].status != null && rows[0].status !== "active")) return null;
    grants = rows[0].permissions;
  }
  if (!Array.isArray(grants) || !grants.every(g => typeof g === "string") || !grants.includes("money-map:view")) return null;
  return grants.includes("money-map:edit") ? "edit" : "view";
}

function requireMoneyMapAccess(account, businessId, name) {
  const access = moneyMapAccess(account, businessId);
  if (!access || (name !== "get_money_map" && (name !== "update_money_map" || access !== "edit"))) {
    throw Object.assign(new Error("You don’t have permission for this Money Map action."), { code: "forbidden" });
  }
}

// Generalized sibling-plugin bridge (`ctx.provide("black4App", ...)`).
// Optional Black 4 Buzz plugins (for both customer and staff accounts) attach
// to Core's live sign-in, business/community context, and guarded MCP channel
// without touching OAuth tokens, raw data-execution tools, or Core internals.

export const BLACK4_APP_BRIDGE_VERSION = 2;
export const BLACK4_APP_PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,99}$/i;
const MONEY_MAP_PLUGIN = "ai.black4.money-map";
const EMPTY_BUSINESSES = Object.freeze([]);
const EMPTY_SNAPSHOT = Object.freeze({
  status: "unavailable", account: null, businesses: EMPTY_BUSINESSES,
  activeBusinessId: null, activeBusinessName: null, origin: null, viewerKey: null, moneyMapAccess: null,
});

const BLACK4_APP_WORKSPACE_TABS = new Set([
  "team", "tools", "data", "company", "you", "jobs", "home",
  "reports", "context", "reviews", "roadmap", "agents", "guide",
]);

// Plugin IDs describe a consumer. The host does not authenticate them here.
// Each operation must independently require a current visit and account grant.
export function isBlack4AppToolAllowed(name) {
  return name === "get_money_map" || name === "update_money_map";
}

/** Creates Core's shared `black4App` service for optional sibling plugins. */
export function createBlack4AppProvider({
  getState,
  isConnected,
  getGeneration,
  getListedNames,
  subscribeState,
  subscribeWorkspace,
  invokeRequest,
  formatCall = (name, args) => ({ name, arguments: args }),
  unwrapAnswer,
  readTimeoutMs = 30_000,
  writeTimeoutMs = 120_000,
  SignInPrompt,
  getWorkspaceVisit,
  openWorkspaceTarget,
  onDispose,
}) {
  const handles = new Set();
  let offState = null;
  let offWorkspace = null;
  let lastNotifiedSnapshot = null;
  let lastNotifiedConnected = null;
  let providerDisposed = false;

  let cachedSnapshot = EMPTY_SNAPSHOT;
  let lastVisit;
  function readSnapshot() {
    const state = getState();
    const visit = getWorkspaceVisit?.();
    const businessId = visit?.current?.businessId;
    const granted = Boolean(isConnected() && businessId && visit.account === state.account &&
      moneyMapAccess(state.account, businessId));
    const id = granted ? businessId : null;
    const name = granted ? visit.current.name || id : null;
    const author = granted ? state.account.name || null : null;
    const origin = granted ? visit.origin || null : null;
    if (lastVisit === visit && cachedSnapshot.status === state.status && cachedSnapshot.activeBusinessId === id &&
        cachedSnapshot.activeBusinessName === name && (cachedSnapshot.account?.name ?? null) === author &&
        cachedSnapshot.origin === origin) return cachedSnapshot;
    lastVisit = visit;
    cachedSnapshot = Object.freeze({
      status: state.status, account: granted ? Object.freeze({ name: author }) : null,
      businesses: granted ? Object.freeze([Object.freeze({ businessId: id, name })]) : EMPTY_BUSINESSES,
      activeBusinessId: id, activeBusinessName: name, origin, viewerKey: null, moneyMapAccess: id ? moneyMapAccess(state.account, id) : null,
    });
    return cachedSnapshot;
  }

  function totalListeners() {
    let count = 0;
    for (const entry of handles) count += entry.listeners.size;
    return count;
  }

  function notifyIfChanged() {
    const nextSnapshot = readSnapshot();
    const nextConnected = !providerDisposed && Boolean(isConnected?.());
    if (nextSnapshot === lastNotifiedSnapshot && nextConnected === lastNotifiedConnected) return;
    lastNotifiedSnapshot = nextSnapshot;
    lastNotifiedConnected = nextConnected;
    const toCall = [];
    for (const entry of [...handles]) {
      if (!entry.attached) continue;
      for (const fn of [...entry.listeners]) toCall.push([entry, fn]);
    }
    for (const [entry, fn] of toCall) {
      if (!entry.attached || !entry.listeners.has(fn)) continue;
      try { fn(); } catch {}
    }
  }

  function ensureSubscribed() {
    if (providerDisposed) return;
    if (!offState && !offWorkspace) {
      lastNotifiedSnapshot = readSnapshot();
      lastNotifiedConnected = Boolean(isConnected?.());
    }
    if (!offState && typeof subscribeState === "function") {
      offState = subscribeState(() => notifyIfChanged());
    }
    if (!offWorkspace && typeof subscribeWorkspace === "function") {
      offWorkspace = subscribeWorkspace(notifyIfChanged);
    }
  }

  function unsubscribeSources() {
    if (typeof offState === "function") { try { offState(); } catch {} }
    offState = null;
    if (typeof offWorkspace === "function") { try { offWorkspace(); } catch {} }
    offWorkspace = null;
  }

  function maybeUnsubscribe() {
    if (totalListeners() > 0) return;
    unsubscribeSources();
  }

  function teardownProvider() {
    if (providerDisposed) return;
    providerDisposed = true;
    const toNotify = [];
    for (const entry of [...handles]) {
      for (const fn of [...entry.listeners]) toNotify.push(fn);
      entry.attached = false;
      entry.listeners.clear();
    }
    handles.clear();
    unsubscribeSources();
    for (const fn of toNotify) {
      try { fn(); } catch {}
    }
  }

  if (typeof onDispose === "function") onDispose(teardownProvider);

  function attach(options) {
    if (providerDisposed) throw new Error("Black 4 Core is not running.");
    if (!options || typeof options !== "object") {
      throw new Error("black4App.attach requires { pluginId }.");
    }
    // First-generation clients retain the old graph after a denied read.
    const { pluginId, version } = options;
    if (typeof pluginId !== "string" || !BLACK4_APP_PLUGIN_ID_RE.test(pluginId)) {
      throw new Error("black4App.attach requires a valid pluginId.");
    }
    if (version !== BLACK4_APP_BRIDGE_VERSION) {
      throw new Error(`Unsupported black4App bridge version: ${String(version)}.`);
    }

    if (pluginId !== MONEY_MAP_PLUGIN) throw new Error("Unsupported Black 4 app.");

    const entry = {
      pluginId,
      attached: true,
      listeners: new Set(),
    };
    handles.add(entry);

    const active = () => entry.attached && !providerDisposed && Boolean(isConnected?.());

    return Object.freeze({
      pluginId,
      version,
      active,
      subscribe(listener) {
        if (typeof listener !== "function") {
          throw new TypeError("black4App.subscribe requires a listener function.");
        }
        if (!entry.attached || providerDisposed) return () => {};
        entry.listeners.add(listener);
        ensureSubscribed();
        return () => {
          entry.listeners.delete(listener);
          maybeUnsubscribe();
        };
      },
      snapshot: () => entry.attached && !providerDisposed ? readSnapshot() : EMPTY_SNAPSHOT,
      SignInPrompt,
      // Poll only the grant for this visit. Never hand the app the full identity.
      async checkMoneyMapAccess() {
        const visit = getWorkspaceVisit?.();
        if (!active() || !visit?.current || visit.account !== getState().account) return null;
        const id = visit.current.businessId;
        const initial = moneyMapAccess(visit.account, id);
        if (!initial) return null;
        const started = getGeneration?.();
        const result = await invokeRequest("tools/call", formatCall("whoami", {}), { timeoutMs: readTimeoutMs });
        if (!active() || started !== getGeneration?.() || visit !== getWorkspaceVisit?.() ||
            visit.account !== getState().account) return null;
        const answer = unwrapAnswer(result);
        const viewer = answer?.data ?? answer;
        if (viewer?.kind !== visit.account.kind || viewer.email !== visit.account.email) return null;
        const live = moneyMapAccess(viewer, id);
        return live === "edit" ? initial : live;
      },
      async call(name, args = {}) {
        if (!active()) {
          throw Object.assign(new Error("Black 4 is not connected."), { code: "offline" });
        }
        if (!isBlack4AppToolAllowed(name)) {
          throw Object.assign(new Error("That tool is unavailable in Black 4 apps."), { code: "unavailable" });
        }
        if (args != null && (typeof args !== "object" || Array.isArray(args))) {
          throw new TypeError("Tool arguments must be an object.");
        }
        // The optional app's business picker and plugin ID confer no authority.
        // Keep the same Core visit through dispatch and delivery, even if the
        // user switches away and back while a request is in flight.
        const visit = getWorkspaceVisit?.();
        const safeArgs = JSON.parse(JSON.stringify(args ?? {}));
        const checkVisit = () => {
          if (!visit?.current?.businessId || visit !== getWorkspaceVisit?.() ||
              visit.current.businessId !== safeArgs?.businessId || visit.account !== getState()?.account) {
            throw Object.assign(new Error("Reopen Money Map in the selected business."), { code: "forbidden" });
          }
          requireMoneyMapAccess(visit.account, visit.current.businessId, name);
        };
        checkVisit();
        const started = getGeneration?.();
        const listed = getListedNames?.();
        const direct = !listed || listed.has(name) || !listed.has("call_tool");
        const timeoutMs = name === "get_money_map" ? readTimeoutMs : writeTimeoutMs;
        const payload = direct
          ? formatCall(name, safeArgs)
          : formatCall("call_tool", { name, arguments: safeArgs });
        let result;
        try {
          result = await invokeRequest("tools/call", payload, { timeoutMs });
        } catch (error) {
          if (!active() || started !== getGeneration?.()) {
            throw Object.assign(new Error("Black 4 sign-in changed. Try again."), { code: "offline", cause: error });
          }
          checkVisit();
          throw error;
        }
        if (started !== getGeneration?.()) {
          throw Object.assign(new Error("Black 4 sign-in changed. Try again."), { code: "offline" });
        }
        if (!active()) {
          throw Object.assign(new Error("Black 4 is not connected."), { code: "offline" });
        }
        checkVisit();
        const parsed = unwrapAnswer(result);
        if ((parsed?.businessId ?? parsed?.data?.businessId ?? safeArgs.businessId) !== safeArgs.businessId) {
          throw Object.assign(new Error("Money Map returned a different business."), { code: "forbidden" });
        }
        if (parsed === undefined) {
          const rawText = (result?.content ?? [])
            .filter((part) => part?.type === "text")
            .map((part) => part.text)
            .join("\n")
            .trim();
          if (rawText) {
            throw new Error(`Black 4 returned invalid JSON for ${name}.`);
          }
          if (!result || typeof result !== "object") {
            throw new Error(`Black 4 returned an empty response for ${name}.`);
          }
        }
        return parsed;
      },
      openWorkspace({ businessId, tab = "tools", item } = {}) {
        if (!entry.attached || providerDisposed) return false;
        if (typeof tab !== "string" || !BLACK4_APP_WORKSPACE_TABS.has(tab)) return false;
        const snap = readSnapshot();
        const resolvedBusinessId = snap.activeBusinessId;
        if (!resolvedBusinessId || (businessId != null && businessId !== resolvedBusinessId)) return false;
        const extraParams = {};
        if (typeof item === "string" && item.trim()) {
          if (item.trim().length > 1024) return false;
          extraParams.item = item.trim();
        } else if (item && typeof item === "object" && !Array.isArray(item)) {
          for (const [k, v] of Object.entries(item)) {
            if (k === "tab" || k === "business") continue;
            if (typeof v === "string" && v.length <= 1024) extraParams[k] = v;
          }
        }
        const params = {
          ...extraParams,
          tab,
          ...(resolvedBusinessId ? { business: resolvedBusinessId } : {}),
        };
        return Boolean(openWorkspaceTarget?.({ businessId: resolvedBusinessId, tab, params, extraParams }));
      },
      dispose() {
        if (!entry.attached) return;
        entry.attached = false;
        entry.listeners.clear();
        handles.delete(entry);
        maybeUnsubscribe();
      },
    });
  }

  return Object.freeze({
    version: BLACK4_APP_BRIDGE_VERSION,
    attach,
  });
}
