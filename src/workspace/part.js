// One business workspace in Core. The URL selects a view, never grants business access.
const BLACK4_PANEL_ORIGIN = "https://app.black4.ai";
const panelUnwrap = contextUnwrap;
const WORKSPACE_ROWS = [
  ["context", "Context", "bulb"], ["home", "Goals", "radar"], ["jobs", "Jobs", "clock"],
  ["reviews", "Reviews", "decisions"], ["reports", "Reports", "inbox"],
  ["roadmap", "Roadmap", "route"],
];
function panelUrlFor({ tab, businessId, params = {} }) {
  return BLACK4_PANEL_ORIGIN + "/buzz-workspace?" + new URLSearchParams({ ...params, tab, business: businessId });
}

// Resolve thread destinations only from the signed-in business directory.
// Never use a report URL or a route parameter to select a different relay.
function workspaceThreadOrigin(s) {
  const mapping = s.current?.buzzCommunity;
  if (!mapping) return s.origin;
  const raw = String(mapping.communityId || mapping.host || "").trim().replace(/^relay:/, "");
  const origin = raw.includes("://") ? raw : "https://" + raw;
  if (!/^(?:wss|https):\/\/[^/?#\\\s@]+\/?$/i.test(origin) || !workspaceHost(origin)) return null;
  return workspaceHost(origin) === workspaceHost(s.origin) ? s.origin : origin;
}

// The inline conversation and its workspace belong to the same visit.
// A second requestOpen would replace the visit and discard the reply composer.
export function workspaceThreadNavigation(ctx, nav, scope, s) {
  let sequence = 0;
  const origin = workspaceThreadOrigin(s);
  const currentVisit = () => {
    const t = nav?.snapshot?.()?.entry?.target;
    if (t?.kind !== "conversation" || !scope.valid(s)) return null;
    if (t.scope?.viewer && t.scope.viewer !== ctx.relay?.snapshot?.()?.viewer) return null;
    if (t.scope?.communityOrigin && workspaceHost(t.scope.communityOrigin) !== workspaceHost(s.origin)) return null;
    return t;
  };
  const activeConversation = () => {
    const t = currentVisit();
    if (!t || origin !== s.origin) return null;
    return { channelId: t.inlineChannel || t.channelId, rootId: t.inline || t.threadRootId || null };
  };
  // Selecting a job rewrites this visit, so Back from a thread, and the Jobs
  // row, see the job that is open rather than the list it was picked from.
  function keepPanel(panelUrl) {
    const t = currentVisit();
    if (!nav?.open || !t || t.detail?.target === panelUrl) return;
    try {
      for (const target of [t.detail?.target, panelUrl]) {
        const url = new URL(target);
        if (url.origin !== BLACK4_PANEL_ORIGIN || url.pathname !== "/buzz-workspace" || url.searchParams.get("tab") !== "jobs") return;
      }
      if (new URL(panelUrl).searchParams.get("business") !== s.current?.businessId) return;
      void Promise.resolve(nav.open({ ...t, detail: { ...t.detail, target: panelUrl } },
        { replace: true, focus: "preserve", sidebar: "preserve" })).catch(() => {});
    } catch { /* Keep the job visible when the host cannot update its history. */ }
  }
  async function openChannelBesidePanel({ channelId, messageId, panelUrl }) {
    const attempt = ++sequence;
    const relay = ctx.relay?.snapshot?.();
    const refusal = { ok: false, reason: "inaccessible", canOpenChannel: !!messageId };
    if (!scope.valid(s) || !relay?.viewer || !origin || !s.origin || workspaceHost(relay.origin) !== workspaceHost(s.origin)
        || !nav?.open || !panelUrl || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,255}$/.test(channelId || "")) return refusal;
    if (messageId && !/^[a-f0-9]{64}$/i.test(messageId)) return { ...refusal, reason: "malformed_thread" };
    const root = messageId?.toLowerCase();
    // Buzz replaces the whole view when it can't open a channel. Look up an
    // unknown one the way Buzz does, and stay beside the job if it isn't there.
    const channels = origin === s.origin ? relay.session?.channels : null;
    if (channels?.resolve && channels.get && !channels.get(channelId)) {
      try { await channels.resolve([channelId], { priority: "foreground" }); } catch {}
      if (attempt !== sequence || !scope.valid(s)) return { superseded: true };
      if (!channels.get(channelId)) return { ...refusal, canOpenChannel: false };
    }
    try {
      // Across communities, let Buzz check membership and open the thread
      // without carrying a panel from the previous business into the next.
      const destination = origin !== s.origin
        ? fleetOpenTarget({ communityId: origin, channelId, threadId: root }, relay.viewer)
        : { version: 1, kind: "conversation", channelId,
          scope: { viewer: relay.viewer, communityOrigin: origin },
          ...(root ? { inline: root } : {}),
          detail: { target: panelUrl, ...(root ? { rootId: root } : {}) } };
      const result = await nav.open(destination);
      if (attempt !== sequence || !scope.valid(s) || result?.status === "superseded") return { superseded: true };
      if (result !== true && result?.status !== "opened") return refusal;
      if (origin !== s.origin) return { ok: true };
      const seen = activeConversation();
      if (nav.snapshot && (seen?.channelId !== channelId || (root && seen.rootId !== root))) return refusal;
      return { ok: true };
    } catch { return attempt === sequence && scope.valid(s) ? refusal : { superseded: true }; }
  }
  return { openChannelBesidePanel, keepPanel, activeConversation,
    subscribeConversation: notify => nav?.subscribe?.(notify) ?? (() => {}) };
}

function workspaceHost(input) {
  const raw = String(input ?? "").trim();
  return communityHost(raw.includes("://") ? raw : "https://" + raw);
}

/** Navigation policy for a selected business. Membership opens all seven
 * destinations. Future per-view rules can read the membership's permissions.
 * The separate access-management screen needs an admin. The API authorizes
 * each read and write independently. */
export function workspaceCanSee(account, businessId, view) {
  if (!businessId) return false;
  if (account?.kind === "staff") return true;
  if (account?.kind !== "customer" || !Array.isArray(account.businesses)) return false;
  const membership = account.businesses.find(row => row?.businessId === businessId);
  if (!membership || membership.status === "retired") return false;
  if (view === "team") return !!bindingViewerOf(account, businessId)?.admin;
  return true;
}

/** A retired or unauthorized match must never turn into another company's workspace.
 * Unmapped staff communities can choose explicitly. A choice only lives for this visit. */
export function workspaceBusinesses(rows, account, origin) {
  const staff = account?.kind === "staff";
  const all = (Array.isArray(rows) ? rows : []).filter(b => b?.businessId);
  const live = all.filter(b => b.status !== "retired");
  const host = workspaceHost(origin);
  // The shared staff relay intentionally has no customer binding. Default
  // only the local view, and only to our own record from the signed-in list.
  if (host === "black4.communities.buzz.xyz") {
    if (!staff) return { current: null, choices: [] };
    const own = live.filter(b => b.businessId === "business-black4" && b.status === "active");
    return { current: own.length === 1 ? own[0] : null, choices: live };
  }
  const matches = b => host && workspaceHost(b.buzzCommunity?.communityId ?? b.buzzCommunity?.host) === host;
  const here = live.filter(matches);
  const allowed = b => workspaceCanSee(account, b.businessId);
  const eligible = here.filter(allowed);
  if (here.length === 1 && eligible.length === 1) return { current: eligible[0], choices: [] };
  if (here.length || staff) return { current: null, choices: here.length ? eligible : live };
  // No recorded community is not proof of a match. Let a member explicitly
  // open an unbound business for this visit, never over a known mapping.
  const choices = !host || all.some(matches) ? [] : live.filter(b =>
    b.buzzCommunity == null && (!b.status || b.status === "active") && allowed(b)
    && !account.businesses.some(row => row?.businessId === b.businessId && (row.buzzCommunity || row.status === "retired")));
  return { current: null, choices };
}

export function workspaceSession({ ctx, account, listen, list }) {
  let reader;
  try { reader = ctx.reflect?.get?.("communityReader"); } catch {}
  const origin = () => reader?.snapshot ? (reader.snapshot()?.selected ?? "") : (ctx.relay?.snapshot?.()?.origin ?? "");
  let state = {}, epoch = 0, stopped = false;
  const subscribers = new Set();
  const emit = () => { for (const fn of subscribers) fn(); };
  function sync(force = false) {
    const person = account(), selected = origin();
    if (stopped || (!force && state.account === person && state.origin === selected)) return;
    const id = ++epoch;
    const staff = person?.kind === "staff";
    const member = staff || (Array.isArray(person?.businesses) && person.businesses.some(b => workspaceCanSee(person, b?.businessId)));
    state = { id, origin: selected, account: person, member, staff, loading: !!member, current: null, choices: [] };
    emit();
    if (!member) return;
    void Promise.resolve().then(list).then(rows => {
      if (id !== epoch || stopped) return;
      if (!Array.isArray(rows)) throw new Error("Business list unavailable");
      const selection = workspaceBusinesses(rows, person, selected);
      state = { ...state, ...selection, loading: false };
      emit();
    }).catch(() => {
      if (id !== epoch || stopped) return;
      state = { ...state, loading: false, error: true };
      emit();
    });
  }
  const changed = () => sync();
  const offs = [listen(changed), reader?.subscribe?.(changed), ctx.relay?.subscribe?.(changed)];
  sync();
  return {
    snapshot: () => state,
    valid: s => !stopped && s === state && account() === s.account && origin() === s.origin,
    subscribe(fn) { subscribers.add(fn); return () => subscribers.delete(fn); },
    choose(s, business) {
      if (stopped || s !== state || account() !== s.account || origin() !== s.origin || s.current === business || !s.choices.includes(business)) return;
      state = { ...state, current: business, id: ++epoch };
      emit();
    },
    reload: () => sync(true),
    dispose() { stopped = true; ++epoch; offs.forEach(off => off?.()); subscribers.clear(); },
  };
}

const WORKSPACE_ATTRIBUTED = new Set(["save_goal", "save_context_document", "archive_context_document", "set_business_skills"]);
export function workspaceCall(scope, current, invoke) {
  const businessId = current.current.businessId;
  const jobs = new Set();
  const stale = () => new Error("Business changed. Reopen the workspace.");
  return async (name, args = {}) => {
    if (!scope.valid(current)) throw stale();
    if (name === "list_businesses") return { businesses: [current.current] };
    if (name === "update_standing_work" || name === "record_job_activity") {
      if (!jobs.has(args.standingWorkId)) throw stale();
    } else if (name === "create_standing_work") {
      if (args.businessIds?.length !== 1 || args.businessIds[0] !== businessId) throw stale();
    } else if (args.businessId !== businessId) throw stale();
    const input = WORKSPACE_ATTRIBUTED.has(name) ? { ...args, agent: "Black 4 in Buzz",
      model: "Manual edit (no AI)", requestedBy: name === "save_context_document" || name === "archive_context_document"
        ? contextManualAuthor(current.account.name, current.staff)
        : current.account.name || "Signed-in Buzz user" } : args;
    // Platform Control derives customer visibility from the path. Even an
    // explicit "customer" audience is a staff-only field on create and edit.
    if (!current.staff && name === "save_context_document") {
      if ((input.audience != null && input.audience !== "customer") ||
          [input.path, input.newPath].some(path => /^(internal|sources\/meetings)\//i.test(String(path ?? "").trim()))) {
        throw new Error("This document is reserved for Black 4 staff.");
      }
      delete input.audience;
    }
    if (!current.staff && name === "get_context_document" && contextIsInternal(input)) throw stale();
    const result = await invoke(name, input);
    if (!scope.valid(current)) throw stale();
    const data = contextUnwrap(result);
    if (data?.businessId && data.businessId !== businessId) throw stale();
    if (!current.staff && name === "get_context_document" && contextIsInternal(data)) throw stale();
    if (!current.staff && (name === "get_business_context" || name === "recall_context")) {
      const visible = row => row && !contextIsInternal(row) && (!row.businessId || row.businessId === businessId);
      return {
        ...data,
        ...(Array.isArray(data?.context?.documents) ? { context: { ...data.context, documents: data.context.documents.filter(visible) } } : {}),
        ...(Array.isArray(data?.documents) ? { documents: data.documents.filter(visible) } : {}),
      };
    }
    if (name === "get_goals_and_jobs") {
      jobs.clear();
      for (const job of workAllJobs(data)) if (job?.id) jobs.add(job.id);
    }
    if (name === "get_standing_work" && data?.job?.id === args.standingWorkId) jobs.add(args.standingWorkId);
    return result;
  };
}

export function installWorkspace(ctx, options) {
  const { sections, listen, account, call, lookup } = options;
  const React = ctx.react, h = React.createElement, ui = buzzUi(React);
  const scope = workspaceSession({ ctx, account, listen, list: async () => contextUnwrap(await call("list_businesses", {}))?.businesses });
  const workspaceTitle = "Black 4";
  // Signed out, connecting or in an unrelated community: the same rows, so the
  // card never empties or reshuffles. They open pages that say what to do, and
  // never fetch a business or borrow a previous selection.
  const limited = s => !s.staff && !s.current && !s.choices.length;
  const workspaceHeading = s => {
    if (limited(s)) return "Black 4";
    const name = s.current?.name?.trim() || "Business";
    return name;
  };
  // Reuse Core's existing queue events. A truncated list cannot establish
  // the badge count, and a global total must never appear on a business row.
  let queueAccount, countsByBusiness = new Map();
  const queueSubscribers = new Set();
  const offQueue = options.onQueue?.(queue => {
    queueAccount = account();
    countsByBusiness = new Map(Array.isArray(queue?.businesses)
      ? reviewBusinessCounts(queue).map(row => [row.businessId, row.count]) : []);
    for (const notify of queueSubscribers) notify();
  });
  const watchCounts = fn => { queueSubscribers.add(fn); return () => queueSubscribers.delete(fn); };
  const useScope = () => React.useSyncExternalStore(scope.subscribe, scope.snapshot, scope.snapshot);
  const target = (tab, params = {}) => ({ version: 1, kind: "page", pluginId: "ai.black4", pageId: "workspace",
    route: { version: 1, params: { ...params, tab } } });
  const navigate = destination => lookup("navigation")?.open?.(destination);
  const external = url => { if (/^https:\/\//.test(url)) globalThis.open?.(url, "_blank", "noopener,noreferrer"); };
  const copy = text => globalThis.navigator?.clipboard?.writeText?.(text);
  const session = () => {
    const relay = ctx.relay?.snapshot?.();
    return relay?.origin && workspaceHost(relay.origin) === workspaceHost(scope.snapshot().origin) ? relay.session : undefined;
  };
  const agents = workAgentDirectory(ctx);
  const nameOf = key => session()?.profiles?.snapshot?.().get(key);
  const stores = new WeakMap();
  function resources(s) {
    if (!stores.has(s)) {
      const invoke = workspaceCall(scope, s, call);
      stores.set(s, { invoke, work: workStore(invoke), reports: reportsStore(invoke), reviews: reviewsTabStore(invoke),
        context: contextStore(invoke), team: teamTabStore(invoke) });
    }
    return stores.get(s);
  }
  // Remember only a conversation we actually saw in this signed-in visit.
  // A page can reopen it with a companion in one visit. Never guess a channel.
  const nav = lookup?.("navigation");
  let last;
  function remember() {
    const s = scope.snapshot(), relay = ctx.relay?.snapshot?.();
    const t = nav?.snapshot?.()?.entry?.target;
    if (!s.account || !relay?.viewer || !s.origin || workspaceHost(relay.origin) !== workspaceHost(s.origin)
        || last?.account !== s.account || last?.origin !== s.origin || last?.viewer !== relay.viewer) last = null;
    if (s.account && s.origin && relay?.viewer && workspaceHost(relay.origin) === workspaceHost(s.origin)
        && t?.kind === "conversation" && t.channelId && (!t.scope?.viewer || t.scope.viewer === relay.viewer)
        && (!t.scope?.communityOrigin || workspaceHost(t.scope.communityOrigin) === workspaceHost(s.origin))) {
      last = { account: s.account, origin: s.origin, viewer: relay.viewer, conversation: t };
    }
  }
  const offNavigation = nav?.subscribe?.(remember);
  const offSession = scope.subscribe(remember);
  remember();
  function beside(source, params) {
    remember();
    const screen = nav?.snapshot?.()?.entry?.target;
    const live = screen?.kind === "conversation" ? screen : !screen && source?.kind === "conversation" ? source : null;
    const relay = ctx.relay?.snapshot?.(), origin = scope.snapshot().origin;
    // Activity is a page even with a thread open. Carry the visible thread
    // inline in the same visit as the new panel, ahead of any remembered chat.
    const focus = lookup?.("conversationFocus")?.snapshot?.();
    let conversation = live;
    if (!live && focus?.channelId) {
      if (!relay?.viewer || !origin || focus.scope?.viewer !== relay.viewer ||
          workspaceHost(focus.scope.communityOrigin) !== workspaceHost(origin) ||
          workspaceHost(relay.origin) !== workspaceHost(origin)) return false;
      conversation = { channelId: focus.channelId, scope: focus.scope, inline: focus.threadId };
    } else if (!live && screen?.pluginId !== "buzz.inbox") conversation = last?.conversation;
    if (!conversation?.channelId || !ctx.panels?.register) return false;
    if ((conversation.scope?.viewer && conversation.scope.viewer !== relay?.viewer) ||
        (conversation.scope?.communityOrigin && workspaceHost(conversation.scope.communityOrigin) !== workspaceHost(origin)) ||
        (relay?.origin && workspaceHost(relay.origin) !== workspaceHost(origin))) return false;
    const { channelId, inline, inlineMessage, inlineChannel, scope: location } = conversation;
    const cross = inline && inlineChannel && inlineChannel !== channelId;
    const fromChat = live && focus?.channelId === channelId && (!focus.scope ||
      (focus.scope.viewer === relay?.viewer && workspaceHost(focus.scope.communityOrigin) === workspaceHost(origin)));
    const rootId = inline || conversation.threadRootId || (fromChat && focus.threadId);
    const target = BLACK4_PANEL_ORIGIN + "/buzz-workspace?" + new URLSearchParams(params);
    try {
      if (live && !inline && ctx.panels.requestOpen?.({ channelId, ...(rootId ? { rootId } : {}), target }) === true) return true;
      if (!nav?.open) return false;
      const visit = nav.open({ version: 1, kind: "conversation", channelId,
        scope: location ?? { viewer: relay?.viewer, communityOrigin: origin },
        ...(inline ? { inline } : {}), ...(inlineMessage ? { inlineMessage } : {}), ...(cross ? { inlineChannel } : {}),
        detail: { target, ...(rootId ? { rootId } : {}), ...(cross ? { channelId: inlineChannel } : {}) } });
      return Promise.resolve(visit).then(r => r === true || ["opened", "superseded"].includes(r?.status), () => false);
    } catch { return false; }
  }
  async function launch(s, tab, source, open = navigate) {
    if (!scope.valid(s) || !s.current) return;
    const dest = target(tab, { business: s.current.businessId, ...(tab === "jobs" ? { view: "list" } : {}) });
    if (!await beside(source, dest.route.params) && scope.valid(s)) open(dest);
  }
  function Launcher({ web }) {
    const s = useScope();
    if (!s.current) return h(ui.Button, { variant: "outline", size: "sm", shape: "capsule",
      href: web.url, title: web.tooltip, "aria-label": web.tooltip }, "Black 4", h(ui.Glyph, { name: "external", size: 14 }));
    return h(ui.Button, { variant: "outline", size: "sm", shape: "capsule", title: "Open Black 4 beside chat",
      onClick: () => launch(s, "jobs") }, h(ui.Picture, { src: BLACK4_MARK, size: 16 }), "Black 4");
  }
  function BusinessPicker({ s }) {
    if (!s.current && !s.staff && s.choices.length === 1) {
      const business = s.choices[0];
      return h(ui.Button, { size: "sm", variant: "outline", onClick: () => scope.choose(s, business) },
        "Open " + (business.name || "business"));
    }
    return h(ui.Pill, { label: "Business", title: "Switch business", value: s.current?.businessId ?? "", placeholder: "Select business",
      options: s.choices.map(b => ({ id: b.businessId, label: b.name || b.businessId })).sort((a, b) => a.label.localeCompare(b.label)),
      onChange: id => scope.choose(s, s.choices.find(b => b.businessId === id)) });
  }
  function BusinessRows({ s, Row, conversation, open }) {
    const { businessId } = s.current, { work, reports } = resources(s);
    const [, tick] = React.useReducer(n => n + 1, 0);
    React.useEffect(() => {
      const offs = [work.subscribe(tick), reports.subscribe(tick)];
      void work.loadGoals(businessId).catch(() => {});
      void reports.load(businessId).catch(() => {});
      return () => offs.forEach(off => off?.());
    }, [businessId]);
    const waiting = React.useSyncExternalStore(watchCounts,
      () => queueAccount === s.account ? countsByBusiness.get(businessId) : undefined, () => undefined);
    const data = work.goals(businessId)?.data;
    const reportState = reports.stateOf(businessId);
    const counts = { jobs: data && workCounts(data).attention,
      reports: reports.unreadCount(businessId) };
    return h(React.Fragment, null,
      ...(s.choices.length > 1 ? [h(BusinessPicker, { key: "business", s })] : []),
      ...WORKSPACE_ROWS.filter(([id]) => workspaceCanSee(s.account, businessId, id)).map(([id, label, glyph]) => {
        const count = id === "reviews" ? waiting : counts[id];
        const trailing = count ? String(count) : undefined;
        const title = id === "reports" && reportState?.truncated
          ? count + " new in the latest " + reportState.reports.length + " reports" : undefined;
        const icon = h(ui.Glyph, { name: glyph });
        return h(ui.NavItem, { key: id, label: h(ui.IconLabel, { icon }, label), trailing, title,
          onClick: () => launch(s, id, conversation, open) });
      }));
  }
  // Team Agents is Core's full roster, registered by the existing hardware
  // scope. Let Buzz open that page even when a conversation is in focus.
  const agentsPage = { version: 1, kind: "page", pluginId: "ai.black4", pageId: "black4-agents" };
  const watchRoster = notify => {
    const pagesOff = ctx.pages.subscribe?.(notify);
    const relayOff = ctx.relay?.subscribe?.(notify);
    return () => { pagesOff?.(); relayOff?.(); };
  };
  function Card({ Row, target: conversation, open }) {
    const s = useScope();
    const rosterReady = () => {
      if (!s.account || (!s.current && !limited(s))) return false;
      if (s.current && !workspaceCanSee(s.account, s.current.businessId, "agents")) return false;
      // Customer hosts are bound to the relay. Never offer the old community's
      // directory while Buzz is switching between relay sessions.
      if (!s.staff && (!s.origin ||
        workspaceHost(ctx.relay?.snapshot?.()?.origin) !== workspaceHost(s.origin))) return false;
      return !!ctx.pages.snapshot?.().some(p => p.pluginId === agentsPage.pluginId && p.id === agentsPage.pageId);
    };
    const showRoster = React.useSyncExternalStore(watchRoster, rosterReady, rosterReady);
    return h(React.Fragment, null,
      limited(s) ? WORKSPACE_ROWS.map(([id, label, glyph]) =>
        h(Row, { key: id, label, icon: h(ui.Glyph, { name: glyph }),
          destination: ["reviews", "reports", "roadmap"].includes(id)
            ? { version: 1, kind: "page", pluginId: "ai.black4", pageId: id === "roadmap" ? "board" : id } : target(id) }))
      : s.current ? h(BusinessRows, { key: s.id, s, Row, conversation, open })
        : s.choices.length ? h(BusinessPicker, { s })
        : h(Row, { label: s.loading ? "Loading business…" : s.error ? "Business unavailable" : "Select business", destination: target("jobs") }),
      showRoster ? h(Row, { label: "Team Agents", icon: h(ui.Glyph, { name: "robot" }), destination: agentsPage }) : null);
  }

  function WorkspaceContent({ s, params, compact }) {
    const business = s.current, { businessId } = business;
    const { work, context, reviews, reports, team } = resources(s);
    const openTab = async (tab, opts = {}) => {
      if (!scope.valid(s) || (opts.businessId && opts.businessId !== businessId)) return;
      const clean = Object.fromEntries(Object.entries(opts.params ?? {}).filter(([,v]) => typeof v === "string"));
      const dest = target(tab, { ...clean, business: businessId });
      if ((!compact || !await beside(lookup("navigation")?.snapshot?.()?.entry?.target, dest.route.params)) && scope.valid(s)) void navigate(dest);
    };
    const views = React.useMemo(() => {
      const hostUi = ctx.conversation?.ui ?? {};
      const threads = workspaceThreadNavigation(ctx, nav, scope, s);
      const openReportChannel = ({ channelId, messageId }, request = {}) => {
        if (request.businessId !== businessId) return { ok: false };
        return threads.openChannelBesidePanel({ channelId, messageId,
          panelUrl: panelUrlFor({ tab: "reports", businessId, params: request.params }) });
      };
      const openCoreReview = (url, asset, id) => {
        if (id && id !== businessId) return;
        const locator = reviewLocator(url);
        openTab("reviews", { params: { asset: asset || locator?.assetId, item: locator?.itemKey } });
      };
      const helpers = { workStore: work, agents, openCoreReview, reviewsStore: reviews, reportsStore: reports,
        Thread: hostUi.Thread, Markdown: hostUi.Markdown, BrowserView: ctx.browser?.View, openExternal: external, toast: lookup?.("toast") };
      return {
        home: homeScreens(React, work).HomeView,
        jobs: jobsScreens(React, work, { ...helpers, ...threads, openChannel: threads.openChannelBesidePanel }).JobsView,
        context: contextScreens(React, context, { ...hostUi, workStore: work, staff: s.staff, businessName: business.name }).ContextWorkspace,
        reports: reportsScreens(React, reports, { ...helpers, openChannel: openReportChannel }).ReportsView,
        team: teamTabScreens(React, team, { resolveProfile: nameOf, openAgentProfile: agents.open }).TeamTabView,
      };
    }, [s]);
    const tab = params.tab ?? "jobs";
    const show = !params.business || params.business === businessId;
    const args = show ? params : { tab };
    // The child owns the current selection. Its complete route replaces
    // the initial one, including when Back cleared a selection or filter.
    const commands = React.useRef(null);
    const registerCommands = React.useCallback(value => { commands.current = value; }, []);
    const moveWorkspace = () => {
      if (!scope.valid(s)) return;
      const current = commands.current?.getParams?.() ?? args;
      const next = target(tab, { ...current, business: businessId });
      return compact ? navigate(next) : beside(null, next.route.params);
    };
    const Component = tab === "reviews" ? options.getReviews?.()?.[compact ? "ReviewPanel" : "ReviewsPage"]
      : tab === "roadmap" ? options.getBoard?.() : views[tab];
    if (!Component) return h(ui.Failure, { message: "This view is unavailable.", retry: scope.reload });
    const shared = { business, businessId, registerCommands, params: args, openTab,
      session: workspaceThreadOrigin(s) === s.origin ? session() : undefined, communityOrigin: s.origin,
      copyText: copy, onCopyLink: copy, openExternal: external, compact, panel: compact, embedded: true,
      ...(tab === "reviews" && compact ? { target: reviewLink({ businessId, assetId: args.asset, itemKey: args.item }) } : {}),
      initialPath: args.path, initialDocRef: args.doc, initialMode: args.mode,
      // On a mapped customer's full page the original board owns its tabs,
      // including the public roadmap. The compact reader stays business-specific.
      workspaceBusiness: tab === "roadmap" && !compact && !s.staff && !s.choices.length ? null : business };
    const section = WORKSPACE_ROWS.find(([id]) => id === tab)?.[1] ?? "Business tools";
    const actions = h(ui.Actions, null,
      tab === "context" ? h(ui.IconButton, { label: "Refresh documents", glyph: "refresh", onClick: () => {
        void context.loadBusiness(businessId, { force: true }).catch(() => {});
      } }) : null,
      compact ? h(ui.Button, { size: "sm", variant: "outline", "aria-label": "Expand workspace",
        title: "Open " + section + " as a full page", onClick: moveWorkspace }, "Expand")
        : last ? h(ui.Button, { size: "sm", variant: "subtle", onClick: moveWorkspace }, "Open in side panel") : null);
    return h(ui.Subview, { header: h(ui.PanelHeader, { title: section, meta: ui.Caption(workspaceHeading(s)), actions }) },
      h(Component, { ...shared, key: JSON.stringify(args) }));
  }
  function Workspace({ route, navigation, compact = false }) {
    const s = useScope(), params = route?.params ?? navigation?.target?.route?.params ?? {};
    if (s.current) {
      if (!workspaceCanSee(s.account, s.current.businessId, params.tab ?? "jobs")) {
        return h(ui.EmptyState, { title: "Only a business admin can manage access", frame: "none" });
      }
      return h(WorkspaceContent, { key: s.id, s, params, compact });
    }
    return h(ui.Page, { label: workspaceHeading(s), header: h(ui.PanelHeader, { title: workspaceHeading(s) }) },
      h(ui.PanelBody, null, s.loading ? h(ui.Skeleton, { layout: "list" })
        : s.error ? h(ui.Failure, { message: "Could not load businesses.", retry: scope.reload })
        : s.choices.length ? h(BusinessPicker, { s })
        : h(ui.EmptyState, { title: s.account ? "This community isn't connected to your business" : "Black 4 isn't connected", frame: "none" }),
      s.account ? null : h(ui.Button, { variant: "prominent",
        onClick: () => navigate({ version: 1, kind: "settings", section: "ai.black4/connection" }) }, "Connect"),
      h(ui.Actions, null, ...[["reviews","Reviews"],["reports","Reports"],["board","Roadmap"],["how-agents-work","How Agents Work"]]
        .map(([pageId,label]) => h(ui.Button, { key: pageId, size: "sm", variant: "outline",
          onClick: () => navigate({ version: 1, kind: "page", pluginId: "ai.black4", pageId }) }, label)))));
  }

  const route = { version: 1, validate: p => !!p && typeof p === "object" && ["team","jobs","home","reports","context","reviews","roadmap"].includes(p.tab)
    && Object.values(p).every(v => typeof v === "string" && v.length <= 1024) };
  ctx.pages.register({ id: "workspace", title: workspaceTitle, primary: false, placement: "dock", conversationNavigation: true, layout: "workspace", route, icon: BLACK4_MARK, component: Workspace });
  // A chat action opens a blank editor in the reader's current workspace.
  // The public URL never supplies a business, content, audience or save action.
  const newContext = contextUrlFor({ mode: "new" });
  const isNewContext = url => url === newContext;
  const parsePanel = value => {
    try {
      const url = new URL(typeof value === "string" ? value : value?.url);
      if (isNewContext(url.href)) return { tab: "context", mode: "new" };
      if (url.origin !== BLACK4_PANEL_ORIGIN || url.pathname !== "/buzz-workspace") return null;
      const params = Object.fromEntries(url.searchParams);
      return route.validate(params) ? params : null;
    } catch { return null; }
  };
  ctx.panels?.register?.({
    id: "workspace", title: workspaceTitle, order: 0, addressable: true, inline: false, channelPlacement: "side", matches: value => !!parsePanel(value),
    component: ({ target }) => h(Workspace, { compact: true, navigation: { target: { route: { params: parsePanel(target) } } } }),
  });
  if (ctx.panels?.register && ctx.conversation?.registerLinkPreview) {
    ctx.conversation.registerLink?.({
      id: "context-new", title: "Add to Context", order: -10, matches: isNewContext,
      component: () => h(ui.LinkChip, { label: "Add to Context" }),
    });
    ctx.conversation.registerLinkPreview({
      id: "context-new", title: "Add to Context", order: -10, matches: isNewContext,
      component: function AddContextCard({ open }) {
        const s = useScope();
        return h(ui.MessageCard, { label: "Add to Context" },
          h(ui.MessageRow, {
            avatar: h(ui.GlyphTile, { glyph: "edit", tone: "blue" }),
            title: s.current ? "Add to " + workspaceHeading(s) + " Context" : "Add to Context",
            subtitle: "Write a document or upload a file. You choose when to save.",
            onOpen: () => open(), openLabel: "Open editor",
          }));
      },
    });
    ctx.agents?.addInstructions?.({
      id: "context-new",
      text: `When someone asks how to add a document or upload a file to business Context in Buzz, include this plain URL on its own line so they get the Add to Context card: ${newContext} . The card opens a blank editor for their selected business. Opening it does not read or save a document. Only confirm access or a save after a successful tool result.`,
    });
  }
  // Buzz freezes the title at registration. Retain the card ID for sidebar
  // preferences and replace only its child scope when the heading changes.
  let card, cardTitle, cardTools;
  function syncCard() {
    const s = scope.snapshot();
    if (s.staff && options.legacyStaff?.()) { card?.(); card = null; return; }
    // Platform Control lists a business's agent access to its Admins only.
    const tools = workspaceCanSee(s.account, s.current?.businessId, "team");
    const title = s.choices.length > 1 ? "Business" : workspaceHeading(s);
    if (card && cardTitle === title && cardTools === tools) return;
    card?.();
    cardTitle = title;
    cardTools = tools;
    const register = bar => bar.registerCard({ id: "black4", title,
      component: Card, actions: [
        ...(tools ? [{ id: "tools", label: "Business tools", icon: h(ui.Glyph, { name: "key" }),
          onSelect: () => navigate(target("team")) }] : []),
        { id: "guide", label: "How Agents Work", icon: h(ui.Glyph, { name: "bulb" }),
        onSelect: () => navigate({ version: 1, kind: "page", pluginId: "ai.black4", pageId: "how-agents-work" }) },
        { id: "settings", label: "Black 4 settings", icon: h(ui.Glyph, { name: "settings" }),
          onSelect: () => navigate({ version: 1, kind: "settings", section: "ai.black4/connection" }) }] });
    // On Buzz the contribution belongs to its Cordis scope. registerCard returns void.
    if (typeof ctx.plugin === "function") {
      const child = ctx.plugin({ name: "black4-workspace-card", inject: ["sidebarSections"],
        apply: child => register(child.sidebarSections) });
      card = () => child?.dispose?.();
    } else {
      const off = register(sections);
      card = typeof off === "function" ? off : () => off?.dispose?.();
    }
  }
  const off = scope.subscribe(syncCard);
  const dispose = () => { off(); offNavigation?.(); offSession(); offQueue?.(); queueSubscribers.clear(); scope.dispose(); card?.(); };
  try { syncCard(); } catch (error) { dispose(); throw error; }
  ctx.effect(() => dispose);
  return { ...scope, syncCard, Launcher };
}
