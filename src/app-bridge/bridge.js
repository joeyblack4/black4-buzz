// Generalized sibling-plugin bridge (`ctx.provide("black4App", ...)`).
// Optional Black 4 Buzz plugins (for both customer and staff accounts) attach
// to Core's live sign-in, business/community context, and guarded MCP channel
// without touching OAuth tokens, raw data-execution tools, or Core internals.

export const BLACK4_APP_BRIDGE_VERSION = 1;
export const BLACK4_APP_PLUGIN_ID_RE = /^[a-z0-9][a-z0-9._-]{1,99}$/i;
export const BLACK4_APP_TOOL_NAME_RE = /^[a-z][a-z0-9_]{1,99}$/i;

/** Tools never exposed through the generalized sibling-plugin bridge.
 * Platform Control enforces exact staff/customer RBAC and business isolation
 * on every allowed tool; this boundary blocks tool nesting, raw provider/SQL
 * execution, review decisions, Money Map grant changes, destructive deletes,
 * and Core auth internals. */
export const BLACK4_APP_BLOCKED_TOOLS = new Set([
  "call_tool",
  "call_provider",
  "call_provider_mcp",
  "treg_call",
  "query_warehouse",
  "run_sql",
  "apply_approved_change",
  "execute_approved_change",
  "record_review_decision",
  "approve_review",
  "decide_review_item",
  "set_money_map_access",
  "set_customer_role",
  "sign_hardware_request",
  "renew_signin",
]);

const BLACK4_APP_WORKSPACE_TABS = new Set([
  "team", "tools", "data", "company", "you", "jobs", "home",
  "reports", "context", "reviews", "roadmap", "agents", "guide",
]);

/** True when a tool name clears the sibling-plugin bridge safety boundary. */
export function isBlack4AppToolAllowed(name) {
  if (typeof name !== "string" || !BLACK4_APP_TOOL_NAME_RE.test(name)) return false;
  if (BLACK4_APP_BLOCKED_TOOLS.has(name.toLowerCase()) || /^delete_/i.test(name)) return false;
  return true;
}

function appBridgeHost(value, hostOf) {
  const raw = String(value ?? "").trim().replace(/^relay:/, "");
  if (!raw) return "";
  const url = raw.includes("://") ? raw : `https://${raw}`;
  if (typeof hostOf === "function") return String(hostOf(url) ?? "").trim().toLowerCase();
  try { return new URL(url).host.toLowerCase(); } catch { return ""; }
}

function cloneFrozenCommunity(value) {
  if (value == null) return null;
  if (typeof value === "string") return value;
  if (typeof value === "object" && !Array.isArray(value)) return Object.freeze({ ...value });
  return null;
}

function normalizeAppBusinesses(rawList) {
  const out = [];
  for (const row of Array.isArray(rawList) ? rawList : []) {
    if (!row || typeof row !== "object") continue;
    const rawId = row.businessId ?? row.id;
    if (typeof rawId !== "string" || !rawId.trim()) continue;
    const businessId = rawId.trim();
    const name = typeof row.name === "string" && row.name.trim() ? row.name.trim() : businessId;
    out.push({
      entry: Object.freeze({
        businessId,
        name,
        buzzCommunity: cloneFrozenCommunity(row.buzzCommunity),
      }),
      retired: row.status === "retired",
      communityValue: typeof row.buzzCommunity === "string"
        ? row.buzzCommunity
        : (row.buzzCommunity?.communityId ?? row.buzzCommunity?.host ?? ""),
    });
  }
  return out;
}

function resolveActiveAppBusiness(rows, origin, hostOf) {
  const active = rows.filter((row) => !row.retired);
  if (!active.length) return { activeBusinessId: null, activeBusinessName: null };
  const normalizedHost = appBridgeHost(origin, hostOf);
  if (normalizedHost) {
    const matched = active.filter((row) => appBridgeHost(row.communityValue, hostOf) === normalizedHost);
    if (matched.length === 1) {
      return {
        activeBusinessId: matched[0].entry.businessId,
        activeBusinessName: matched[0].entry.name,
      };
    }
    if (matched.length > 1) {
      return { activeBusinessId: null, activeBusinessName: null };
    }
  }
  if (active.length === 1) {
    return {
      activeBusinessId: active[0].entry.businessId,
      activeBusinessName: active[0].entry.name,
    };
  }
  return { activeBusinessId: null, activeBusinessName: null };
}

/** Creates Core's shared `black4App` service for optional sibling plugins. */
export function createBlack4AppProvider({
  getState,
  isConnected,
  getGeneration,
  getListedNames,
  getOrigin,
  getViewerKey,
  communityHostOf,
  subscribeState,
  subscribeRelay,
  invokeRequest,
  formatCall = (name, args) => ({ name, arguments: args }),
  unwrapAnswer,
  readTimeoutMs = 30_000,
  writeTimeoutMs = 120_000,
  SignInPrompt,
  getWorkspaceVisit,
  getWorkspaceBusinessId,
  openWorkspaceTarget,
  onDispose,
}) {
  const handles = new Set();
  let offState = null;
  let offRelay = null;
  let lastRelayOrigin = null;
  let lastRelayViewer = null;
  let lastNotifiedSnapshot = null;
  let lastNotifiedConnected = null;
  let providerDisposed = false;

  let lastInputs = null;
  let lastKey = null;
  let cachedSnapshot = null;

  const readOrigin = () => {
    try { return String(getOrigin?.() ?? ""); } catch { return ""; }
  };
  const readViewer = () => {
    try { return getViewerKey?.() ?? null; } catch { return null; }
  };

  function readSnapshot() {
    const currentState = getState?.() ?? {};
    const status = currentState.status ?? "starting";
    const rawAccount = status === "signed-out" || status === "stopped" ? null : (currentState.account ?? null);
    const rawBusinesses = Array.isArray(currentState.businesses)
      ? currentState.businesses
      : (status === "connected" && Array.isArray(rawAccount?.businesses) ? rawAccount.businesses : null);
    const origin = readOrigin();
    const viewer = readViewer();

    if (
      cachedSnapshot
      && lastInputs
      && lastInputs.status === status
      && lastInputs.rawAccount === rawAccount
      && lastInputs.rawBusinesses === rawBusinesses
      && lastInputs.origin === origin
      && lastInputs.viewer === viewer
    ) {
      return cachedSnapshot;
    }

    const account = rawAccount
      ? Object.freeze({
          kind: rawAccount.kind ?? null,
          email: rawAccount.email ?? null,
          name: rawAccount.name ?? null,
        })
      : null;
    const normalized = normalizeAppBusinesses(rawBusinesses);
    const businesses = Object.freeze(normalized.map((row) => row.entry));
    const { activeBusinessId, activeBusinessName } = resolveActiveAppBusiness(normalized, origin, communityHostOf);
    const key = JSON.stringify([status, account, businesses, activeBusinessId, activeBusinessName, origin, viewer]);

    lastInputs = { status, rawAccount, rawBusinesses, origin, viewer };
    if (cachedSnapshot && key === lastKey) return cachedSnapshot;

    lastKey = key;
    cachedSnapshot = Object.freeze({
      status,
      account,
      businesses,
      activeBusinessId,
      activeBusinessName,
      origin,
      viewerKey: viewer,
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
    if (!offState && !offRelay) {
      lastNotifiedSnapshot = readSnapshot();
      lastNotifiedConnected = Boolean(isConnected?.());
    }
    if (!offState && typeof subscribeState === "function") {
      offState = subscribeState(() => notifyIfChanged());
    }
    if (!offRelay && typeof subscribeRelay === "function") {
      lastRelayOrigin = readOrigin();
      lastRelayViewer = readViewer();
      offRelay = subscribeRelay(() => {
        const nextOrigin = readOrigin();
        const nextViewer = readViewer();
        if (nextOrigin !== lastRelayOrigin || nextViewer !== lastRelayViewer) {
          lastRelayOrigin = nextOrigin;
          lastRelayViewer = nextViewer;
          notifyIfChanged();
        }
      });
    }
  }

  function unsubscribeSources() {
    if (typeof offState === "function") { try { offState(); } catch {} }
    offState = null;
    if (typeof offRelay === "function") { try { offRelay(); } catch {} }
    offRelay = null;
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
    const { pluginId, version = BLACK4_APP_BRIDGE_VERSION } = options;
    if (typeof pluginId !== "string" || !BLACK4_APP_PLUGIN_ID_RE.test(pluginId)) {
      throw new Error("black4App.attach requires a valid pluginId.");
    }
    if (version !== BLACK4_APP_BRIDGE_VERSION) {
      throw new Error(`Unsupported black4App bridge version: ${String(version)}.`);
    }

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
      snapshot: readSnapshot,
      SignInPrompt,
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
        const mapCall = /^(get|update)_money_map$/i.test(name);
        const visit = mapCall ? getWorkspaceVisit?.() : null;
        const safeArgs = mapCall ? JSON.parse(JSON.stringify(args ?? {})) : (args ?? {});
        const checkVisit = () => {
          if (!visit?.current?.businessId || visit !== getWorkspaceVisit?.() ||
              visit.current.businessId !== safeArgs?.businessId || visit.account !== getState()?.account) {
            throw Object.assign(new Error("Reopen Money Map in the selected business."), { code: "forbidden" });
          }
          requireMoneyMapAccess(visit.account, visit.current.businessId, name);
        };
        if (mapCall) checkVisit();
        const started = getGeneration?.();
        const listed = getListedNames?.();
        const direct = !listed || listed.has(name) || !listed.has("call_tool");
        const timeoutMs = /^(list_|get_|read_|whoami$)/.test(name) ? readTimeoutMs : writeTimeoutMs;
        const payload = direct
          ? formatCall(name, safeArgs)
          : formatCall("call_tool", { name, arguments: safeArgs });
        let result;
        try {
          result = await invokeRequest("tools/call", payload, { timeoutMs });
        } catch (error) {
          if (started !== getGeneration?.()) {
            throw Object.assign(new Error("Black 4 sign-in changed. Try again."), { code: "offline", cause: error });
          }
          throw error;
        }
        if (started !== getGeneration?.()) {
          throw Object.assign(new Error("Black 4 sign-in changed. Try again."), { code: "offline" });
        }
        if (!active()) {
          throw Object.assign(new Error("Black 4 is not connected."), { code: "offline" });
        }
        if (mapCall) checkVisit();
        const parsed = unwrapAnswer(result);
        if (mapCall && (parsed?.businessId ?? parsed?.data?.businessId ?? safeArgs.businessId) !== safeArgs.businessId) {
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
        const resolvedBusinessId = typeof businessId === "string" && businessId.trim()
          ? businessId.trim()
          : (getWorkspaceBusinessId?.() ?? snap.activeBusinessId ?? null);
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
