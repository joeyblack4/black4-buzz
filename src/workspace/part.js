// One business workspace in Core. The URL selects a view, never grants business access.
const BLACK4_PANEL_ORIGIN = "https://app.black4.ai";
const panelUnwrap = contextUnwrap;
const WORKSPACE_ROWS = [
  ["work", "Work", "circleCheck"],
  ["context", "Context", "bulb"], ["home", "Goals", "radar"], ["jobs", "Jobs", "clock"],
  ["reviews", "Reviews", "decisions"], ["reports", "Reports", "inbox"],
  ["data", "Data", "database"],
  ["admin", "Admin", "settings"], ["you", "My Account", "user"],
];
/** Sidebar sections in display order. Tools lives inside Admin › Tools. */
const SIDEBAR_DAILY_IDS = new Set(["work", "context", "home", "jobs", "reviews", "reports", "data"]);
/** Whether this person has Admin-level controls for `businessId` (People, Tools, Details, Buzz, Audit). */
export function workspaceAdminVisible(account, businessId) {
  if (!account || !businessId) return false;
  const has = (permission) => workspaceCan(account, businessId, permission);
  return workspaceCanSee(account, businessId, "admin")
    && (has("users:manage") || has("business:manage") || has("connections:manage"));
}
/** Entry links shown on the sidebar card while signed out (clicking any opens sign-in). */
const SIGNED_OUT_ROWS = new Set(["context", "home", "jobs", "reviews", "reports", "you"]);
function panelUrlFor({ tab, businessId, params = {} }) {
  return BLACK4_PANEL_ORIGIN + "/buzz-workspace?" + new URLSearchParams({ ...params, tab, business: businessId });
}

// Only claim canonical business links and verified legacy bookmarks. Query parameters
// can identify an item, never supply its title, content, visibility or an editing action.
/** @returns {Record<string, string> | null} */
export function workspaceChatTarget(value) {
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.origin !== BLACK4_PANEL_ORIGIN || url.username || url.password || url.hash) return null;
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const keys = [...url.searchParams.keys()].sort().join(",");
  const valid = ref => !!ref && ref.trim() === ref && ref.length <= 1024 && !/[\\\x00-\x1f\x7f\uFFFD]/.test(ref);
  const validBiz = ref => valid(ref) && !ref.includes("/");
  const singleBizQuery = () => {
    if (keys !== "businessId" && keys !== "business") return null;
    const business = url.searchParams.get(keys);
    return validBiz(business) ? business : null;
  };
  const context = contextUrlParse(url.href);
  if (context && /^\/businesses\/[^/]+\/(?:context|brain)$/.test(path)) {
    const business = context.businessId;
    if (!validBiz(business)) return null;
    if (!url.search) return { tab: "context", business };
    const doc = url.searchParams.get("doc");
    return keys === "doc" && valid(doc) ? { tab: "context", business, doc } : null;
  }
  if (context && path === "/context") {
    const bizKey = url.searchParams.has("business") ? "business" : url.searchParams.has("businessId") ? "businessId" : null;
    if (!bizKey) return null;
    const business = url.searchParams.get(bizKey);
    if (!validBiz(business)) return null;
    if (keys === bizKey) return { tab: "context", business };
    const doc = url.searchParams.get("doc");
    const expected = [bizKey, "doc"].sort().join(",");
    return keys === expected && valid(doc) ? { tab: "context", business, doc } : null;
  }
  const brand = /^\/businesses\/([^/]+)\/context\/brand(?:\/(.+))?$/.exec(path);
  if (brand) {
    let business, rest;
    try {
      business = decodeURIComponent(brand[1]);
      rest = brand[2] == null ? "" : decodeURIComponent(brand[2]);
    } catch { return null; }
    return !url.search && validBiz(business) && (!rest || valid(rest))
      ? { tab: "context", business, section: "brand" } : null;
  }
  const photos = /^\/businesses\/([^/]+)\/context\/photos$/.exec(path);
  if (photos) {
    let business;
    try { business = decodeURIComponent(photos[1]); } catch { return null; }
    return !url.search && validBiz(business) ? { tab: "context", business, section: "photos" } : null;
  }
  const retiredRoadmap = /^\/businesses\/([^/]+)\/roadmap$/.exec(path);
  if (retiredRoadmap) {
    let business;
    try { business = decodeURIComponent(retiredRoadmap[1]); } catch { return null; }
    if (!validBiz(business)) return null;
    if (!url.search) return { tab: "jobs", business, view: "list" };
    const item = url.searchParams.get("item");
    return keys === "item" && valid(item) ? { tab: "jobs", business, view: "list" } : null;
  }
  const settings = /^\/businesses\/([^/]+)\/settings$/.exec(path);
  if (settings) {
    let business;
    try { business = decodeURIComponent(settings[1]); } catch { return null; }
    return !url.search && validBiz(business) ? { tab: "admin", business, section: "details" } : null;
  }
  const bareBusiness = /^\/businesses\/([^/]+)$/.exec(path);
  if (bareBusiness && !url.search) {
    let business;
    try { business = decodeURIComponent(bareBusiness[1]); } catch { return null; }
    return validBiz(business) ? { tab: "work", business } : null;
  }
  if (path === "/integrations") {
    const bizKey = url.searchParams.has("businessId") ? "businessId" : url.searchParams.has("business") ? "business" : null;
    if (!bizKey) return null;
    const business = url.searchParams.get(bizKey);
    if (!validBiz(business)) return null;
    if (keys === bizKey) return { tab: "admin", business, section: "tools" };
    const tool = url.searchParams.get("connection");
    const expected = [bizKey, "connection"].sort().join(",");
    return keys === expected && valid(tool) ? { tab: "admin", business, section: "tools", tool } : null;
  }
  if (path === "/data" || path === "/data/sources") {
    const business = singleBizQuery();
    return business ? { tab: "data", business } : null;
  }
  const dataset = /^\/data\/datasets(?:\/(.+))?$/.exec(path);
  if (dataset) {
    const business = singleBizQuery();
    if (!business) return null;
    if (!dataset[1]) return { tab: "data", business, section: "explorer" };
    const decoded = [];
    for (const seg of dataset[1].split("/")) {
      let part;
      try { part = decodeURIComponent(seg); } catch { return null; }
      if (!valid(part) || part.includes("/")) return null;
      decoded.push(part);
    }
    if (decoded.length === 1) return { tab: "data", business, section: "explorer", table: decoded[0] };
    if (decoded.length === 2) return { tab: "data", business, section: "explorer", layer: decoded[0], table: decoded[1] };
    return { tab: "data", business, section: "explorer" };
  }
  const bareStandingJob = /^\/standing-work\/([^/]+)$/.exec(path);
  if (bareStandingJob && !url.search) {
    let job;
    try { job = decodeURIComponent(bareStandingJob[1]); } catch { return null; }
    return valid(job) && !job.includes("/") ? { tab: "jobs", job } : null;
  }
  if (path === "/profile" && !url.search) return { tab: "you" };
  const work = workMatchUrl(url.href);
  if (!work || !validBiz(work.businessId)) return null;
  if (/^\/standing-work(?:\/[^/]+)?$/.test(path) || path === "/agent-activity") {
    const business = singleBizQuery();
    if (!business) return null;
    if (work.params.job && !valid(work.params.job)) return null;
    return { tab: work.tab, business, ...work.params };
  }
  if (/^\/businesses\/[^/]+\/skills$/.test(path)) {
    return !url.search ? { tab: "jobs", business: work.businessId, view: "skills" } : null;
  }
  if (keys === "zoom" && !work.params.job && !work.params.goal) {
    return { tab: work.tab, business: work.businessId, ...work.params };
  }
  if (keys === "item,zoom" && valid(work.params.job ?? work.params.goal)) {
    return { tab: work.tab, business: work.businessId, ...work.params };
  }
  return null;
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
export function workspaceThreadNavigation(ctx, nav, scope, s, { panelShown, wait = (ms) => new Promise((done) => setTimeout(done, ms)), origin = workspaceThreadOrigin(s) } = {}) {
  let sequence = 0;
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
        const linked = workspaceChatTarget(url.href);
        if (linked?.tab === "jobs" && linked.business === s.current?.businessId) continue;
        if (url.origin !== BLACK4_PANEL_ORIGIN || url.pathname !== "/buzz-workspace" || url.searchParams.get("tab") !== "jobs") return;
      }
      if (new URL(panelUrl).searchParams.get("business") !== s.current?.businessId) return;
      void Promise.resolve(nav.open({ ...t, detail: { ...t.detail, target: panelUrl } },
        { replace: true, focus: "preserve", sidebar: "preserve" })).catch(() => {});
    } catch { /* Keep the job visible when the host cannot update its history. */ }
  }
  // Buzz can land on the other channel without the panel this visit asked for.
  // Look once it has settled, and put the job back beside the conversation.
  async function keepBeside(attempt, channelId, root, panelUrl) {
    for (const ms of [250, 500]) {
      await wait(ms);
      const t = attempt === sequence && currentVisit();
      if (!t || t.channelId !== channelId || (root && (t.inline || t.threadRootId) !== root)) return;
      if (panelShown()) continue;
      const detail = { target: panelUrl, ...(root ? { rootId: root } : {}) };
      try {
        if (t.detail) ctx.panels?.requestOpen?.({ channelId, ...detail });
        else await nav.open({ ...t, detail }, { replace: true, focus: "preserve", sidebar: "preserve" });
      } catch { return; }
    }
  }
  // A job in the shared staff workspace can originate in a staff channel
  // even when the business has its own community. Only use a channel the
  // current viewer actually belongs to. Never take an origin from the link.
  function localJobChannel(channelId) {
    const relay = ctx.relay?.snapshot?.();
    if (!s.staff || !scope.valid(s) || workspaceHost(s.origin) !== "black4.communities.buzz.xyz" ||
        workspaceHost(relay?.origin) !== workspaceHost(s.origin) || !relay?.viewer) return null;
    const channel = relay.session?.channels?.get?.(channelId);
    const membership = channel?.viewerMembership;
    return channel && ["stream", "forum"].includes(channel.channelType) && !channel.cached &&
      !channel.metadataCached && !channel.metadataPending && membership?.joined && membership.pubkey === relay.viewer ? channel : null;
  }
  const localJobSession = channelId => localJobChannel(channelId) ? ctx.relay.snapshot()?.session : null;
  async function openChannelBesidePanel({ channelId, messageId, panelUrl, jobThread = false }) {
    const attempt = ++sequence;
    const relay = ctx.relay?.snapshot?.();
    const refusal = { ok: false, reason: "inaccessible", canOpenChannel: !!messageId };
    if (!scope.valid(s) || !relay?.viewer || !origin || !s.origin || workspaceHost(relay.origin) !== workspaceHost(s.origin)
        || !nav?.open || (!jobThread && !panelUrl) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,255}$/.test(channelId || "")) return refusal;
    if (messageId && !/^[a-f0-9]{64}$/i.test(messageId)) return { ...refusal, reason: "malformed_thread" };
    const root = messageId?.toLowerCase();
    // Buzz replaces the whole view when it can't open a channel. Look up an
    // unknown one the way Buzz does, and stay beside the job if it isn't there.
    const local = origin === s.origin || (jobThread && !!localJobChannel(channelId));
    const channels = local ? relay.session?.channels : null;
    if (channels?.resolve && channels.get && !channels.get(channelId)) {
      try { await channels.resolve([channelId], { priority: "foreground" }); } catch {}
      if (attempt !== sequence || !scope.valid(s)) return { superseded: true };
      if (!channels.get(channelId)) return { ...refusal, canOpenChannel: false };
    }
    try {
      if (jobThread) {
        const channel = channels?.get?.(channelId);
        if (channel?.viewerMembership && (channel.viewerMembership.pubkey !== relay.viewer ||
            (!channel.viewerMembership.joined && channel.visibility !== "public"))) return { ...refusal, canOpenChannel: false };
        // Use the same inline thread as chat. Leave the previous visit
        // intact so Buzz can go Back to the job and Forward to this root.
        const communityOrigin = local ? relay.origin : new URL(origin).origin.replace(/^wss:/, "https:");
        if (!local) {
          const client = ctx.reflect?.get?.("communityReader")?.snapshot?.();
          if (!client || client.viewer !== relay.viewer ||
              !client.memberships?.some(m => workspaceHost(m.id) === workspaceHost(origin))) {
            return { ...refusal, canOpenChannel: false };
          }
        }
        const current = ctx.relay?.snapshot?.();
        if (current?.viewer !== relay.viewer || current?.origin !== relay.origin || !scope.valid(s)) return { superseded: true };
        const result = await nav.open({ version: 1, kind: "conversation", channelId, ...(root ? { inline: root } : {}),
          scope: { viewer: relay.viewer, communityOrigin } });
        if (attempt !== sequence || result?.status === "superseded") return { superseded: true };
        if (result !== true && result?.status !== "opened") return refusal;
        const seen = nav.snapshot?.()?.entry?.target;
        return !nav.snapshot || (seen?.kind === "conversation" && (seen.inlineChannel || seen.channelId) === channelId &&
          (seen.inline ?? undefined) === root) ? { ok: true } : refusal;
      }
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
      if (panelShown) void keepBeside(attempt, channelId, root, panelUrl);
      return { ok: true };
    } catch { return attempt === sequence && scope.valid(s) ? refusal : { superseded: true }; }
  }
  return { openChannelBesidePanel, localJobChannel, localJobSession, keepPanel, activeConversation,
    subscribeConversation: notify => nav?.subscribe?.(notify) ?? (() => {}) };
}

function workspaceHost(input) {
  const raw = String(input ?? "").trim();
  return communityHost(raw.includes("://") ? raw : "https://" + raw);
}

// Business Map is its own plugin (ai.black4.money-map), and reads and saves through Core's sign-in. It is opt-in
// for each business, including for administrators and staff. Only the signed-in account supplies grants. Platform Control must
// still enforce current access on every operation, including agent calls.
export function moneyMapAccess(account, businessId) {
  const entry = screenEntry(account, businessId);
  const grants = entry?.can;
  if (!Array.isArray(grants) || !grants.every(g => typeof g === "string")) return null;
  if (grants.includes("money-map:edit")) return "edit";
  if (grants.includes("money-map:view")) return "view";
  return null;
}

function requireMoneyMapAccess(account, businessId, name) {
  const access = moneyMapAccess(account, businessId);
  if (!access || (name !== "get_money_map" && (name !== "update_money_map" || access !== "edit"))) {
    throw Object.assign(new Error("You don’t have permission for this Business Map action."), { code: "forbidden" });
  }
}

/** Where Team Agents' Business tools button goes: Admin › Tools for Admins, or the web page otherwise. */
export function openBusinessTools(account, businessId, { openPage, openWeb }) {
  return workspaceAdminVisible(account, businessId)
    ? openPage({ tab: "admin", section: "tools", business: businessId })
    : openWeb(toolsWebUrl(businessId));
}

/** These screens opened in a browser tab, without Buzz (browser/README.md): Black 4's own address stands where a community's would. */
const inBrowserTab = origin => workspaceHost(origin) === workspaceHost(BLACK4_PANEL_ORIGIN);

/** A retired or unauthorized match must never turn into another company's workspace.
 * Unmapped staff communities can choose explicitly. A choice only lives for this visit. */
export function workspaceBusinesses(rows, account, origin) {
  const staff = account?.kind === "staff";
  const all = (Array.isArray(rows) ? rows : []).filter(b => b?.businessId);
  const live = all.filter(b => b.status !== "retired");
  const host = workspaceHost(origin);
  const allowed = b => workspaceCanSee(account, b.businessId);
  const visible = live.filter(allowed);
  // The shared staff relay intentionally has no customer binding. Default
  // only the local view, and only to our own record from the signed-in list.
  if (host === "black4.communities.buzz.xyz") {
    if (!staff) return { current: null, choices: [] };
    const own = visible.filter(b => b.businessId === "business-black4" && b.status === "active");
    return { current: own.length === 1 ? own[0] : null, choices: visible };
  }
  // There is no community in a browser tab, so every business they may open.
  if (inBrowserTab(origin)) return { current: visible.length === 1 ? visible[0] : null, choices: visible };
  const matches = b => host && workspaceHost(b.buzzCommunity?.communityId ?? b.buzzCommunity?.host) === host;
  const here = live.filter(matches);
  const eligible = here.filter(allowed);
  if (here.length === 1 && eligible.length === 1) return { current: eligible[0], choices: [] };
  if (here.length || staff) return { current: null, choices: here.length ? eligible : visible };
  // No recorded community is not proof of a match. Let a member explicitly
  // open an unbound business for this visit, never over a known mapping.
  const choices = !host || all.some(matches) ? [] : live.filter(b =>
    b.buzzCommunity == null && (!b.status || b.status === "active") && allowed(b)
    && !(Array.isArray(account?.businesses) && account.businesses.some(row => row?.businessId === b.businessId && (row.buzzCommunity || row.status === "retired"))));
  return { current: null, choices };
}

/** How long a business made a moment ago may take to reach this person's sign-in, and how often to look. */
const WORKSPACE_NEW_FOR_MS = 120_000, WORKSPACE_NEW_EVERY_MS = 5_000;

/** `renew` reads the person's sign-in again, with every business they can open now. `busy` says they are typing something. */
export function workspaceSession({ ctx, account, listen, list, renew = () => {}, retryScreens = renew, busy = () => false }) {
  let reader;
  try { reader = ctx.reflect?.get?.("communityReader"); } catch {}
  // Buzz stores a membership key (sometimes an alias), but focus and
  // navigation use its canonical origin. Only resolve the selected session.
  const origin = () => {
    if (!reader?.snapshot) return ctx.relay?.snapshot?.()?.origin ?? "";
    const { selected, viewer } = reader.snapshot() ?? {};
    if (!selected || !viewer || !reader.retained) return selected ?? "";
    try {
      const retained = reader.retained({ viewer, communityOrigin: selected });
      if (retained?.viewer === viewer && retained.origin) return retained.origin;
    } catch { /* No retained session for this membership. */ }
    return selected;
  };
  let state = {}, epoch = 0, stopped = false, opening = null;
  const subscribers = new Set();
  const emit = () => { for (const fn of subscribers) fn(); };
  const settle = found => { const ending = opening; opening = null; clearTimeout(ending?.timer); ending?.done(found); };
  const later = () => { if (!opening) return; clearTimeout(opening.timer); opening.timer = setTimeout(look, WORKSPACE_NEW_EVERY_MS); };
  /** Black 4's servers learn of a new business one by one, so this asks quietly and renews the sign-in only once it's there. */
  async function look() {
    const mine = opening;
    if (!mine) return;
    if (Date.now() > mine.until) return settle(false);
    const rows = await Promise.resolve().then(list).catch(() => null);
    if (stopped || mine !== opening) return;
    if (mine.origin !== origin() || busy()) return settle(false);
    if (Array.isArray(rows) && rows.some(b => b?.businessId === mine.id)) renew(); else later();
  }
  function sync(force = false) {
    const person = account(), selected = origin();
    if (stopped || (!force && state.account === person && state.origin === selected)) return;
    const id = ++epoch;
    const staff = person?.kind === "staff";
    const missingScreens = Boolean(person) && !hasServerScreens(person);
    const member = hasServerScreens(person) && Object.keys(person.screens).some(biz => workspaceCanSee(person, biz));
    state = { id, origin: selected, account: person, member, staff, missingScreens, retrying: false, loading: !!member, current: null, choices: [], all: [] };
    emit();
    if (!member) {
      if (force && missingScreens) {
        state = { ...state, retrying: true };
        emit();
        const done = () => {
          if (id === epoch && !stopped && state.retrying) {
            state = { ...state, retrying: false };
            emit();
          }
        };
        try {
          void Promise.resolve(retryScreens()).then(done, done);
        } catch {
          done();
        }
      }
      return;
    }
    void Promise.resolve().then(list).then(rows => {
      if (id !== epoch || stopped) return;
      if (!Array.isArray(rows)) throw new Error("Business list unavailable");
      const selection = workspaceBusinesses(rows, person, selected);
      const all = rows.filter(b => b?.businessId && b.status !== "retired" && workspaceCanSee(person, b.businessId));
      if (opening && opening.origin !== selected) settle(false);
      const made = opening && [selection.current, ...selection.choices].find(b => b?.businessId === opening.id);
      if (made) selection.current = made;
      state = { ...state, ...selection, all, loading: false };
      emit();
      if (made) settle(true); else later();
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
      settle(false);
      state = { ...state, current: business, id: ++epoch };
      emit();
    },
    /** Opens a business this person just made, as soon as their sign-in includes it. False when it didn't show up in time. */
    openNew(s, businessId) {
      if (stopped || s !== state) return Promise.resolve(false);
      settle(false);
      return new Promise(done => {
        opening = { id: businessId, origin: s.origin, until: Date.now() + WORKSPACE_NEW_FOR_MS, done };
        void look();
      });
    },
    reload: () => sync(true),
    dispose() { stopped = true; ++epoch; settle(false); offs.forEach(off => off?.()); subscribers.clear(); },
  };
}

const WORKSPACE_ATTRIBUTED = new Set(["save_goal", "save_context_document", "archive_context_document", "set_business_skills",
  "connect_context_sharepoint", "connect_google_drive",
  "get_skill", "get_skill_file", "save_skill_note", "save_skill", "archive_skill",
  "start_connection", "finalize_connection", "verify_connection", "set_connection_access", "disable_connection",
  "start_warehouse_loading", "save_warehouse_connection", "answer_glossary_question", "set_warehouse_definition_status",
  "invite_customer_admin", "set_customer_role", "revoke_customer_access", "decline_access_request", "setup_customer_access",
  "set_agent_binding", "unseat_agent",
  "set_access_group", "set_reporting_timezone",
  "save_brand_kit", "import_brand_from_website", "apply_brand_import", "save_business_brand"]);
// What the You screen asks for belongs to the person, not to a business.
const WORKSPACE_PERSONAL = new Set(["whoami", "get_my_profile", "change_my_profile", "list_agent_owner_keys", "revoke_agent_access", "revoke_agent_binding", "set_agent_binding"]);
export function workspaceCall(scope, current, invoke) {
  const businessId = current.current.businessId;
  const jobs = new Set();
  const ideaIds = new Set();
  const knownJob = (id) => jobs.has(id) || ideaIds.has(id);
  const knownTeams = new Set();
  const knownOwnedSkills = new Set();
  const stale = () => new Error("Business changed. Reopen the workspace.");
  // Black 4 lets an Admin or staff change other people's keys and agents too. This
  // screen is only ever about the person signed in, so a change must name something
  // Black 4 just listed as theirs.
  const email = String(current.account?.email ?? "").trim().toLowerCase();
  const own = { links: new Set(), linkAgents: new Set(), agents: new Set(), apps: new Set(), asks: new Set(), reading: null };
  const personal = async (name, args) => {
    const fields = Object.keys(args), only = (...allowed) => fields.every((field) => allowed.includes(field));
    const ok = !!email && ({
      list_agent_bindings: () => only("personEmail", "includeRevoked") && String(args.personEmail ?? "").trim().toLowerCase() === email,
      revoke_agent_access: () => fields.length === 1 && (own.links.has(args.linkId) || own.linkAgents.has(args.agentKey)),
      revoke_agent_binding: () => only("agentKey") && own.agents.has(args.agentKey),
      set_agent_binding: () => only("agentKey", "worksFor", "accept", "revision") && own.agents.has(args.agentKey)
        && args.worksFor === "person" && args.accept === true && Number.isInteger(args.revision),
      // Allowing an app opens the person's own mail to it, so it must be one Black 4 just showed them.
      change_my_profile: () => ({
        start: () => only("action", "provider", "email", "requestWrites", "googleTools"), finish: () => only("action", "provider", "id"), cancel: () => only("action", "provider", "id"),
        disconnect: () => only("action", "provider"), retry_cleanup: () => only("action", "provider"), access: () => only("action", "provider", "writesEnabled"),
        app: () => only("action", "clientId", "allow", "scheduled") && own.apps.has(args.clientId), jobTitle: () => only("action", "jobTitle", "businessId"),
        // Allowing one sends the mail or makes the change there and then, so it must be a question they were just shown.
        googleAsk: () => only("action", "id", "choice") && own.asks.has(args.id) && typeof args.choice === "string",
        // Starts the questions about reading, or answers the one they were just shown.
        googleReading: () => fields.length === 1 || (only("action", "token", "choice") && !!own.reading && args.token === own.reading && typeof args.choice === "string"),
      })[args.action]?.() === true,
    }[name] ?? (() => !fields.length))();
    if (!ok) throw new Error("That isn't yours to change here.");
    const result = await invoke(name, name === "set_agent_binding" ? { ...args, agent: "Black 4 in Buzz", model: "Manual edit (no AI)", requestedBy: current.account.name || "Signed-in Buzz user" } : args);
    if (!scope.valid(current)) throw stale();
    const data = contextUnwrap(result);
    if (name === "list_agent_owner_keys") {
      const links = (Array.isArray(data?.links) ? data.links : []).filter((link) => String(link?.email ?? "").trim().toLowerCase() === email);
      own.links = new Set(links.map((link) => link.linkId));
      own.linkAgents = new Set(links.flatMap((link) => (link.agents ?? []).map((agent) => agent.agentKey)));
      return { ...data, links };
    }
    if (name === "get_my_profile") {
      own.apps = new Set((Array.isArray(data?.apps) ? data.apps : []).map((app) => app.clientId));
      own.asks = new Set((Array.isArray(data?.googleAsks) ? data.googleAsks : []).map((ask) => ask?.id));
    }
    if (args.action === "googleReading") own.reading = data?.reading?.token ?? null;
    if (name === "list_agent_bindings") {
      const bindings = (Array.isArray(data?.bindings) ? data.bindings : []).filter((b) => b?.worksFor !== "team" && String(b?.principal?.email ?? "").trim().toLowerCase() === email);
      own.agents = new Set(bindings.map((binding) => binding.agentKey));
      return { ...data, bindings };
    }
    return result;
  };
  const recordGoals = (data) => {
    jobs.clear();
    for (const job of workAllJobs(data)) if (job?.id) jobs.add(job.id);
  };
  const recordSkills = (data) => {
    knownTeams.clear();
    for (const t of Array.isArray(data?.teams) ? data.teams : []) if (t?.slug && t.canChange) knownTeams.add(t.slug);
    for (const s of Array.isArray(data?.ownSkills) ? data.ownSkills : []) if (s?.name) knownOwnedSkills.add(s.name);
    for (const s of Array.isArray(data?.teamSkills) ? data.teamSkills : []) if (s?.name && knownTeams.has(s.team)) knownOwnedSkills.add(s.name);
  };
  const fn = async (name, args = {}) => {
    if (!scope.valid(current)) throw stale();
    if ((WORKSPACE_PERSONAL.has(name) && !(name === "set_agent_binding" && args.businessId !== undefined)) || (name === "list_agent_bindings" && args.personEmail !== undefined)) return personal(name, args);
    if (name === "list_businesses") return { businesses: [current.current] };
    if (/^(get|update)_money_map$/i.test(name)) requireMoneyMapAccess(current.account, businessId, name);
    // Scope the catalog to the business on screen so private MCP servers never bleed across businesses.
    if (name === "list_integration_catalog") {
      if (args.businessId !== businessId) throw stale();
      const catalog = await invoke(name, { businessId });
      if (!scope.valid(current)) throw stale();
      return catalog;
    }
    if (name === "update_standing_work" || name === "change_job_settings" || name === "record_job_activity") {
      if (!knownJob(args.standingWorkId)) throw stale();
      if (args.joinJobId !== undefined && !jobs.has(args.joinJobId)) throw stale();
      if (args.beforeIdeaId !== undefined && args.beforeIdeaId !== null && !ideaIds.has(args.beforeIdeaId)) throw stale();
      // What is written for one business is written for the one on screen.
      for (const map of [args.businessNotes, args.businessContextPaths, args.businessAssignees]) if (map && Object.keys(map).some((id) => id !== businessId)) throw stale();
    } else if (name === "assign_owner") {
      const ids = Array.isArray(args.jobIds) ? args.jobIds : [];
      const hasAgent = args.agent !== undefined;
      const hasApprover = args.approver !== undefined;
      const badStart = args.start !== undefined && (args.start !== true || !hasAgent);
      if (args.businessId !== businessId || ids.length !== 1 || !knownJob(ids[0]) || args.reviewIds !== undefined || args.person !== undefined || hasAgent === hasApprover || badStart) throw stale();
    } else if (name === "create_standing_work") {
      if (args.businessIds?.length !== 1 || args.businessIds[0] !== businessId || Object.keys(args.businessNotes ?? {}).some((id) => id !== businessId)) throw stale();
    } else if (name === "save_skill") {
      const ownBiz = args.ownedBy === businessId && !args.team;
      const ownTeam = typeof args.team === "string" && knownTeams.has(args.team) && !args.ownedBy;
      if (args.folder || (!ownBiz && !ownTeam)) throw stale();
    } else if (name === "archive_skill") {
      if (!knownOwnedSkills.has(args.name)) throw stale();
    } else if (args.businessId !== businessId) throw stale();
    if (name === "set_money_map_access" && (!current.staff || !email || args.email !== email || args.workosUserId !== undefined)) throw stale();
    const input = WORKSPACE_ATTRIBUTED.has(name) ? { ...args, agent: "Black 4 in Buzz",
      model: "Manual edit (no AI)", requestedBy: name === "save_context_document" || name === "archive_context_document"
        ? contextManualAuthor(current.account.name, current.staff)
        : current.account.name || "Signed-in Buzz user" } : args;
    // The warehouse, brand, timezone and skill-read tools record who is signed in by themselves and take no name.
    if (/warehouse|brand/.test(name) || name === "get_skill" || name === "get_skill_file" || name === "set_reporting_timezone") delete input.requestedBy;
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
    if (/^(get|update)_money_map$/i.test(name)) requireMoneyMapAccess(current.account, businessId, name);
    const data = contextUnwrap(result);
    if (data?.businessId && data.businessId !== businessId) throw stale();
    // Black 4 records a person by the address they sign in with; to themselves they are their name.
    if (name === "get_context_history" && current.account.name && Array.isArray(data?.revisions)) return { ...data, revisions: data.revisions.map((rev) =>
      email && String(rev?.changedBy ?? "").trim().toLowerCase() === email ? { ...rev, changedBy: current.account.name } : rev) };
    if (!current.staff && name === "get_context_document" && contextIsInternal(data)) throw stale();
    if (!current.staff && (name === "get_business_context" || name === "recall_context")) {
      const visible = row => row && !contextIsInternal(row) && (!row.businessId || row.businessId === businessId);
      return {
        ...data,
        ...(Array.isArray(data?.context?.documents) ? { context: { ...data.context, documents: data.context.documents.filter(visible) } } : {}),
        ...(Array.isArray(data?.documents) ? { documents: data.documents.filter(visible) } : {}),
      };
    }
    if (name === "get_goals_and_jobs") recordGoals(data);
    if (name === "list_standing_work" && args.status === "idea") {
      ideaIds.clear();
      for (const job of ideasList(data)) ideaIds.add(job.id);
    }
    if (name === "create_standing_work" && data?.job?.id) {
      if (args.status === "idea" || data.job.status === "idea") ideaIds.add(data.job.id);
      else jobs.add(data.job.id);
    }
    if (name === "get_standing_work" && data?.job?.id === args.standingWorkId) {
      if (data.job.status === "idea") ideaIds.add(args.standingWorkId);
      else jobs.add(args.standingWorkId);
    }
    if (name === "get_business_skills" || name === "set_business_skills") recordSkills(data);
    if (name === "save_skill" && data?.name) knownOwnedSkills.add(data.name);
    return result;
  };
  fn.noteWorkspaceSync = (data) => {
    if (!data || typeof data !== "object") return;
    if (data.goalsAndJobs) recordGoals(data.goalsAndJobs);
    if (data.skills) recordSkills(data.skills);
  };
  return fn;
}

// Buzz puts a plugin card it has never placed under everything else in the
// sidebar, and has no setting for where one starts. It keeps each person's card
// order on this computer, so the first time, put ours at the top of it. A card
// already in that order stays where it is: whoever drags it decides. If Buzz
// keeps its order some other way, nothing happens and the card starts last.
const WORKSPACE_CARD = "plugin:ai.black4/black4";
export function placeWorkspaceCardFirst(scope, storage = () => globalThis.localStorage, announce = (event) => globalThis.window?.dispatchEvent(new StorageEvent("storage", event))) {
  if (typeof scope !== "string" || !scope) return false;
  try {
    const store = storage(), key = `buzz-view.v1:${JSON.stringify([scope, "channel-sidebar"])}`;
    const oldValue = store.getItem(key), saved = oldValue === null ? {} : JSON.parse(oldValue);
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return false;
    const order = saved.contributionOrder ?? [];
    if (!Array.isArray(order) || order.includes(WORKSPACE_CARD)) return false;
    // A card counts as first only ahead of one of Buzz's own sections, so name one when none is there yet.
    const anchored = order.some((entry) => typeof entry === "string" && !/^(plugin|solo-region):/.test(entry) && !entry.includes("/"));
    const newValue = JSON.stringify({ ...saved, contributionOrder: [WORKSPACE_CARD, ...(anchored ? [] : ["pages"]), ...order] });
    store.setItem(key, newValue);
    announce({ key, oldValue, newValue, storageArea: store });
    return true;
  } catch { return false; }
}

export function installWorkspace(ctx, options) {
  const { sections, listen, account, call, lookup } = options;
  const React = ctx.react, h = React.createElement, ui = buzzUi(React);
  const scope = workspaceSession({ ctx, account, listen, list: async () => contextUnwrap(await call("list_businesses", {}))?.businesses, renew: options.reconnect, retryScreens: options.retryBootstrap ?? options.reconnect,
    busy: () => { const s = scope.snapshot(); return !!s.current && resources(s).sidebar.drafting(); } });
  const workspaceTitle = "Black 4";
  // Signed out, connecting or in an unrelated community: the same rows, so the
  // card never empties or reshuffles. They open pages that say what to do, and
  // never fetch a business or borrow a previous selection.
  const limited = s => !s.staff && !s.current && !s.choices.length;
  const businessName = business => {
    const name = business?.name?.trim();
    return business?.businessId === "business-black4" && name === "Black4" ? "Black 4" : name;
  };
  const workspaceHeading = s => limited(s) || s.missingScreens ? "Black 4" : businessName(s.current) || "Business";
  // Reuse Core's existing queue events. A truncated list cannot establish
  // the badge count, and a global total must never appear on a business row.
  // Whose decisions Reviews shows decides what its row counts, so opening it never shows another number.
  let queueAccount, countsByBusiness = new Map();
  const mineOnly = () => options.assignee?.get() === REVIEW_ASSIGNEE_MINE;
  const queueSubscribers = new Set();
  const offQueue = options.onQueue?.(queue => {
    queueAccount = account();
    countsByBusiness = new Map(Array.isArray(queue?.businesses)
      ? reviewBusinessCounts(queue).map(row => [row.businessId, row]) : []);
    for (const notify of queueSubscribers) notify();
  });
  const watchCounts = fn => {
    const offChoice = options.assignee?.subscribe(fn);
    queueSubscribers.add(fn);
    return () => { queueSubscribers.delete(fn); offChoice?.(); };
  };
  const useScope = () => React.useSyncExternalStore(scope.subscribe, scope.snapshot, scope.snapshot);
  const target = (tab, params = {}) => ({ version: 1, kind: "page", pluginId: "ai.black4", pageId: "workspace",
    route: { version: 1, params: { ...params, tab } } });
  /** In a browser tab the address follows what is open on a screen (browser/main.js). Buzz keeps its own, so it has no `showing`. */
  const follow = (tab, screen, more) => { if (screen?.getParams) lookup("navigation")?.showing?.(target(tab, { ...screen.getParams(), ...more })); };
  const navigate = destination => lookup("navigation")?.open?.(destination);
  // Buzz ignores window.open; a click on a link is what it sends to the person's browser.
  const external = url => { if (/^https:\/\//.test(url)) openLink(url); };
  const copy = text => globalThis.navigator?.clipboard?.writeText?.(text);
  const session = () => {
    const relay = ctx.relay?.snapshot?.();
    return relay?.origin && workspaceHost(relay.origin) === workspaceHost(scope.snapshot().origin) ? relay.session : undefined;
  };
  const agents = workAgentDirectory(ctx);
  const nameOf = key => session()?.profiles?.snapshot?.().get(key);
  const stores = new WeakMap(), signIns = new WeakMap(), signInsByPerson = new Map();
  // A sign-in under way in the browser belongs to the person, not to one visit: it carries on when their session refreshes.
  const pendingSignIns = s => {
    if (!signIns.has(s)) {
      const person = JSON.stringify([s.account?.kind, s.account?.email, s.origin]);
      if (!signInsByPerson.has(person)) signInsByPerson.set(person, new Map());
      signIns.set(s, signInsByPerson.get(person));
    }
    return signIns.get(s);
  };
  const askWaker = googleAskWaker({ agents: () => ctx.agents, relay: () => ctx.relay, hosted: options.hosted, who: () => scope.snapshot().account?.name, report: options.reportWake });
  const personStore = (s, invoke) => youTabStore(invoke, { email: s.account?.email, keysChanged: options.keysChanged, pending: pendingSignIns(s), answered: (id, outcome) => { void askWaker.answered(id, outcome); } });
  // The person's own records are theirs with no business open too, as in a community several businesses share.
  const lone = new WeakMap();
  const personOf = s => {
    if (!s.account || s.loading) return null;
    if (s.current) return resources(s).you;
    if (!lone.has(s)) lone.set(s, personStore(s, workspaceCall({ valid: () => scope.valid(s) }, { ...s, current: {} }, call)));
    return lone.get(s);
  };
  installGoogleAsks(ctx, { useScope, storeFor: personOf, waker: askWaker });
  function resources(s) {
    if (!stores.has(s)) {
      const invoke = workspaceCall(scope, s, call);
      const scopedSync = typeof options.sync === "function"
        ? async (path, opts) => {
          if (!scope.valid(s)) return null;
          const res = await options.sync(path, opts);
          if (!scope.valid(s)) return null;
          if (res?.data && /\/workspace(?:\?|$)/.test(String(path ?? ""))) invoke.noteWorkspaceSync?.(res.data);
          return res;
        }
        : null;
      const listeners = new Set(), visits = new Map(), editors = new Set();
      const emit = () => { for (const notify of listeners) notify(); };
      let blocked = false;
      const sidebar = {
        subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
        visit: tab => visits.get(tab) ?? 0,
        reset(tab) { visits.set(tab, sidebar.visit(tab) + 1); emit(); },
        setEditing(owner, editing) {
          if (editing) editors.add(owner);
          else if (editors.delete(owner) && blocked) { blocked = false; emit(); }
        },
        drafting: () => editors.size > 0,
        warn: owner => blocked && editors.has(owner),
        protectDraft() {
          if (!editors.size) return false;
          blocked = true;
          emit();
          return true;
        },
      };
      const changes = changeMarks(scopedSync);
      const work = workStore(invoke, { sync: scopedSync, changes }), context = contextStore(invoke, { sync: scopedSync, changes });
      // A key or Buzz invite goes to the business on screen only, the same as every other change here.
      const scopedClient = (fn) => typeof fn !== "function" ? null : async (businessId, ...rest) => {
        const here = () => { if (!scope.valid(s) || s.current?.businessId !== businessId) throw new Error("Business changed. Reopen the workspace."); };
        here();
        const answer = await fn(businessId, ...rest);
        here();
        return answer;
      };
      const toolKey = scopedClient(options.toolKey);
      const replaceBuzzInvite = scopedClient(options.replaceBuzzInvite);
      let company, companyAccess;
      const tools = toolsTabStore(invoke, {
        pending: pendingSignIns(s),
        toolKey,
        onPeopleChange: async (id) => {
          await Promise.all([
            company?.stateOf(id).access ? company.load(id) : null,
            companyAccess?.stateOf(id).access ? companyAccess.load(id, { force: true }) : null,
          ]);
        },
      });
      // Tools lists who can use each one, so it reads people again once they change here.
      company = companyTabStore(invoke, { onChange: (id) => { if (tools.stateOf(id).people) void tools.loadPeople(id, { force: true }); if (companyAccess?.stateOf(id).access) void companyAccess.load(id, { force: true }); } });
      companyAccess = companyAccessStore(invoke, { companyStore: company });
      let cachedWorkLinkCard = null, cachedContextLinkCard = null, cachedContextLinkName = null, cachedCaptureDialog = null;
      stores.set(s, {
        invoke, sidebar, work, skills: skillsDetailStore(invoke, work), activity: activityStore(invoke), reports: reportsStore(invoke, { sync: scopedSync, changes }), reviews: reviewsTabStore(invoke, { sync: scopedSync, changes }),
        context, tools, company, companyAccess, brand: brandStore(invoke), details: companyDetailsStore(invoke), buzz: companyBuzzStore(invoke, { replaceInvite: replaceBuzzInvite }), data: dataTabStore(invoke), numbers: numbersStore(invoke), explorer: explorerStore(invoke),
        you: personStore(s, invoke),
        myWork: myWorkStore(invoke),
        workLinkCard: () => (cachedWorkLinkCard ??= jobsScreens(React, work).WorkLinkCard),
        contextLinkCard: (businessName) => {
          if (!cachedContextLinkCard || cachedContextLinkName !== businessName) {
            cachedContextLinkName = businessName;
            cachedContextLinkCard = contextScreens(React, context, { businessName }).ContextLinkCard;
          }
          return cachedContextLinkCard;
        },
        contextCaptureDialog: () => (cachedCaptureDialog ??= contextScreens(React, context, {
          Dialog: lookup?.("ui")?.Dialog ?? null,
        }).ContextCaptureDialog),
      });
    }
    return stores.get(s);
  }
  // Remember only a conversation we actually saw in this signed-in visit.
  // A page can reopen it with a companion in one visit. Never guess a channel.
  const nav = lookup?.("navigation");
  const focusService = lookup?.("conversationFocus");
  let last;
  function remember() {
    const s = scope.snapshot(), relay = ctx.relay?.snapshot?.();
    const t = nav?.snapshot?.()?.entry?.target;
    const here = location => location?.viewer === relay?.viewer &&
      workspaceHost(location.communityOrigin) === workspaceHost(s.origin);
    if (last && (last.account !== s.account || last.origin !== s.origin || last.viewer !== relay?.viewer ||
        workspaceHost(relay?.origin) !== workspaceHost(s.origin))) last = null;
    if (!s.account || !relay?.viewer || !s.origin || workspaceHost(relay.origin) !== workspaceHost(s.origin)) return;
    const focus = (focusService ?? lookup?.("conversationFocus"))?.snapshot?.();
    // Activity hosts threads in tabs. A panel can cover one without a
    // navigation event, so capture its root while the thread is still visible.
    const live = t?.kind === "conversation" && t.channelId ? t : null;
    if ((live?.scope && !here(live.scope)) || (focus?.channelId && !here(focus.scope))) {
      last = null;
      return;
    }
    let conversation = live;
    // On Expand the new page is published before the outgoing channel
    // retires its bare main-pane focus. Our pages don't host a chat tab.
    if (t?.pluginId !== "ai.black4" && focus?.channelId && (!live || (!live.inline && focus.threadId))) {
      conversation = { channelId: focus.channelId, scope: focus.scope, inline: focus.threadId };
    }
    if (conversation) last = { account: s.account, origin: s.origin, viewer: relay.viewer, conversation };
  }
  const offNavigation = nav?.subscribe?.(remember);
  const offFocus = focusService?.subscribe?.(remember);
  const offSession = scope.subscribe(remember);
  remember();
  let besideSeq = 0, disposed = false;
  const waitBeside = options.wait ?? ((ms) => new Promise((done) => { const timer = setTimeout(done, ms); timer.unref?.(); }));
  const isPanelShown = (want) => (options.panelShown ? options.panelShown(want) : panelShown(want));
  // Buzz can drop the companion panel on the first navigation back to a channel
  // (e.g. from Settings right after a plugin install, or when returning to a thread).
  // Re-open it once the channel settles unless the panel appeared or the user moved on.
  async function restoreBeside(attempt, channelId, target, expectedTab) {
    for (const ms of [250, 500]) {
      await waitBeside(ms);
      if (disposed || attempt !== besideSeq) return;
      if (isPanelShown(expectedTab)) return;
      const t = nav?.snapshot?.()?.entry?.target;
      if (t?.kind !== "conversation" || t.channelId !== channelId) return;
      const liveRoot = t.inline || t.threadRootId || undefined;
      const liveCross = !!(t.inline && t.inlineChannel && t.inlineChannel !== t.channelId);
      const detailChannel = liveCross ? t.inlineChannel : t.channelId;
      const detail = { target, ...(liveRoot ? { rootId: liveRoot } : {}), ...(liveCross ? { channelId: t.inlineChannel } : {}) };
      try {
        if (t.detail?.target === target) {
          ctx.panels?.requestOpen?.({ channelId: detailChannel, ...(liveRoot ? { rootId: liveRoot } : {}), target });
        } else {
          const openedPanel = !liveRoot && ctx.panels?.requestOpen?.({ channelId: detailChannel, target }) === true;
          if (!openedPanel) await nav.open({ ...t, detail }, { replace: true, focus: "preserve", sidebar: "preserve" });
        }
      } catch { return; }
    }
  }
  function beside(source, params, link) {
    remember();
    const screen = nav?.snapshot?.()?.entry?.target;
    const live = screen?.kind === "conversation" ? screen : !screen && source?.kind === "conversation" ? source : null;
    const relay = ctx.relay?.snapshot?.(), origin = scope.snapshot().origin;
    const conversation = last?.conversation ?? (!screen ? live : null);
    if (!conversation?.channelId || !ctx.panels?.register) return false;
    if ((conversation.scope?.viewer && conversation.scope.viewer !== relay?.viewer) ||
        (conversation.scope?.communityOrigin && workspaceHost(conversation.scope.communityOrigin) !== workspaceHost(origin)) ||
        (relay?.origin && workspaceHost(relay.origin) !== workspaceHost(origin))) return false;
    const { channelId, inline, inlineMessage, inlineChannel, scope: location } = conversation;
    const cross = inline && inlineChannel && inlineChannel !== channelId;
    const rootId = inline || conversation.threadRootId;
    // Preserve the original URL so a different business still needs an explicit switch.
    const target = link ?? BLACK4_PANEL_ORIGIN + "/buzz-workspace?" + new URLSearchParams(params);
    try {
      if (live && !inline && !reviewLocator(link)?.only && ctx.panels.requestOpen?.({ channelId, ...(rootId ? { rootId } : {}), target }) === true) {
        besideSeq += 1;
        return true;
      }
      if (!nav?.open) return false;
      const attempt = ++besideSeq;
      const expectedTab = params?.tab ?? parsePanel(target)?.tab ?? null;
      const visit = nav.open({ version: 1, kind: "conversation", channelId,
        scope: location ?? { viewer: relay?.viewer, communityOrigin: origin },
        ...(inline ? { inline } : {}), ...(inlineMessage ? { inlineMessage } : {}), ...(cross ? { inlineChannel } : {}),
        detail: { target, ...(rootId ? { rootId } : {}), ...(cross ? { channelId: inlineChannel } : {}) } });
      return Promise.resolve(visit).then(r => {
        const ok = r === true || ["opened", "superseded"].includes(r?.status);
        if ((r === true || r?.status === "opened") && expectedTab) void restoreBeside(attempt, channelId, target, expectedTab);
        return ok;
      }, () => false);
    } catch { return false; }
  }
  function editing(s) {
    return !!s.current && resources(s).sidebar.protectDraft();
  }
  async function launch(s, tab, source, open = navigate) {
    if (!scope.valid(s) || !s.current || editing(s)) return;
    // A second click can open exactly the same address. Reset the reader,
    // not the surrounding chat or its history, even when Buzz reuses the tab.
    resources(s).sidebar.reset(tab);
    const dest = target(tab, { business: s.current.businessId, ...(tab === "jobs" ? { view: "list" } : {}) });
    if (!await beside(source, dest.route.params) && scope.valid(s)) open(pageFor(tab) ?? dest);
  }
  function Launcher({ web }) {
    const s = useScope();
    if (!s.current) return h(ui.Button, { variant: "outline", size: "sm", shape: "capsule",
      href: web.url, title: web.tooltip, "aria-label": web.tooltip }, "Black 4", h(ui.Glyph, { name: "external", size: 14 }));
    return h(ui.Button, { variant: "outline", size: "sm", shape: "capsule", title: "Open Black 4 beside chat",
      onClick: () => launch(s, "jobs") }, "Black 4");
  }
  function BusinessPicker({ s, selected }) {
    if (!s.current && !s.staff && s.choices.length === 1) {
      const business = s.choices[0];
      return h(ui.Button, { size: "sm", variant: "outline", onClick: () => scope.choose(s, business) },
        "Open " + (business.name || "business"));
    }
    return h(ui.Popup, { label: s.current ? "Switch business" : "Select business", navigationIcon: h(ui.Glyph, { name: "people" }),
      title: s.current?.name ? "Switch business · " + businessName(s.current) : "Switch business", value: "", placeholder: s.current ? "Switch business" : "Select business",
      options: s.choices.map(b => ({ id: b.businessId, label: businessName(b) || b.businessId, detail: b === s.current ? "Current" : undefined })).sort((a, b) => a.label.localeCompare(b.label)),
      onChange: id => {
        if (s.current?.businessId === id || editing(s)) return;
        const visit = nav?.snapshot?.()?.entry?.target;
        const linked = workspaceChatTarget(visit?.detail?.target);
        // In a browser tab the address names the business, so it changes first (see `named`).
        if (inBrowserTab(s.origin)) void navigate(target(selected && !pageFor(selected) && workspaceCanSee(s.account, id, selected) ? selected : "jobs", { business: id }));
        scope.choose(s, s.choices.find(b => b.businessId === id));
        // An intentional picker change leaves the linked item for the new
        // business's list. Opening another business's link still asks first.
        const next = scope.snapshot();
        if (visit?.kind === "conversation" && linked && next !== s && next.current?.businessId === id && workspaceCanSee(next.account, id, linked.tab)) {
          if (!linked.business && linked.job) {
            void beside(visit, { ...linked, business: id });
          } else if (linked.business === s.current?.businessId) {
            void launch(next, linked.tab, visit);
          }
        }
      } });
  }
  function SidebarList({ s, Row, conversation, open, showRoster, choices, selected }) {
    const destination = id => pageFor(id) ?? (["reviews", "reports"].includes(id)
      ? { version: 1, kind: "page", pluginId: "ai.black4", pageId: id } : target(id));
    const renderItem = ({ id, label, glyph, trailing, title }) => {
      const click = () => {
        if (!scope.valid(s)) return;
        if (s.current && (!pageFor(id) || (nav && ctx.panels?.register))) return launch(s, id, conversation, open);
        return (open ?? navigate)(destination(id));
      };
      if (s.current || !Row) {
        return h(ui.NavItem, { key: id, label, icon: h(ui.Glyph, { name: glyph }), trailing, title, selected: id === selected, onClick: click });
      }
      return h(Row, { key: id, label, icon: h(ui.Glyph, { navigation: true, name: glyph }), trailing, destination: destination(id) });
    };
    const daily = choices.filter(row => SIDEBAR_DAILY_IDS.has(row.id));
    const setup = [
      ...(showRoster ? [{ id: "agents", label: "Agents", glyph: "robot" }] : []),
      ...choices.filter(row => row.id === "admin" || row.id === "you"),
    ];
    return h(React.Fragment, null,
      ...daily.map(renderItem),
      daily.length && setup.length ? h(ui.Divider, { key: "sidebar-divider" }) : null,
      ...setup.map(renderItem));
  }
  /** Keeps Work's list fed while the sidebar or the panel draws it. A community's mentions go to the business it belongs
   * to; Black 4's own shared community has none mapped, so there they go to Black 4's own list. */
  const myWorkFeeds = (s) => workspaceHost(s.origin) === "black4.communities.buzz.xyz" ? s.current.businessId === "business-black4" : workspaceThreadOrigin(s) === s.origin;
  const myWorkMe = (s) => { const now = ctx.relay?.snapshot?.(), known = now?.session?.profiles?.snapshot?.()?.get?.(now.viewer); return { email: s.account?.email, names: known?.name && !known.nameIsFallback ? [known.name] : [] }; };
  function useMyWork(s) {
    const { businessId } = s.current, { myWork } = resources(s), sees = workspaceCanSee(s.account, businessId, "work");
    const canSync = () => jobsAccess(s.account, businessId).run;
    const reviewQueue = options.getReviews?.()?.store;
    const version = React.useSyncExternalStore(myWork.subscribe, myWork.version, myWork.version);
    React.useEffect(() => {
      if (!sees) return undefined;
      const relay = () => ctx.relay?.snapshot?.();
      const here = () => { const now = relay(); return scope.valid(s) && workspaceHost(now?.origin) === workspaceHost(s.origin) ? now : null; };
      if (reviewQueue && !reviewQueue.scopedQueue({ businessId })) void reviewQueue.readScoped({ businessId }).catch(() => {});
      return myWork.follow(businessId, {
        buzz: () => { const now = here(); return { session: now?.session, origin: now ? s.origin : null, viewer: now?.viewer }; },
        queue: () => reviewQueue?.scopedQueue({ businessId }) ?? null,
        pings: () => myWorkFeeds(s),
        canSync,
        watch: (poke) => [myWorkInbox(() => here()?.session, ctx.relay?.subscribe, poke), reviewQueue?.subscribe(poke)],
      });
    }, [businessId, sees, s]);
    return { myWork, version, sees };
  }
  function BusinessRows({ s, Row, conversation, open, showRoster, selected }) {
    const { businessId } = s.current, { work, reports, tools, data: dataStore } = resources(s);
    const { myWork, sees: seesWork } = useMyWork(s);
    const reviewQueue = options.getReviews?.()?.store;
    const [, tick] = React.useReducer(n => n + 1, 0);
    React.useEffect(() => {
      const offs = [reviewQueue?.subscribe(tick), work.subscribe(tick), reports.subscribe(tick), tools.subscribe(tick), dataStore.subscribe(tick), jobsWhoseSubscribe(tick)];
      tick(); // a read another screen made may have landed between the draw and this
      void work.loadGoals(businessId).catch(() => {});
      void reports.load(businessId).catch(() => {});
      return () => offs.forEach(off => off?.());
    }, [businessId, reviewQueue]);
    const countFor = key => queueAccount === s.account ? countsByBusiness.get(businessId)?.[key] : undefined;
    const waiting = React.useSyncExternalStore(watchCounts, () => countFor(mineOnly() ? "mine" : "count"), () => undefined);
    // Only request job counts if the badge found decisions here. Core refreshes this
    // business along with the badge after that, even when the Jobs page is closed.
    const hasReviews = React.useSyncExternalStore(watchCounts, () => countFor("count") > 0, () => false);
    React.useEffect(() => {
      if (hasReviews && reviewQueue && !reviewQueue.scopedQueue({ businessId })) void reviewQueue.readScoped({ businessId }).catch(() => {});
    }, [businessId, reviewQueue, hasReviews]);
    const data = work.goals(businessId)?.data;
    const reportState = reports.stateOf(businessId);
    const toolsState = tools.stateOf(businessId);
    const toolsAttention = toolsState?.connections
      ? toolsGroups(toolsState.connections, { google: toolsState.google }).attention.length
        + (toolsPermissions(s.account, businessId).manage ? toolsGoogleCards(toolsState.google).filter((g) => g.status === "attention").length : 0)
      : 0;
    const dataState = dataStore.stateOf(businessId);
    const dataAttention = (Array.isArray(dataState?.loading?.sources)
      ? dataState.loading.sources.filter((src) => src && dataSourceGroup(src) === "attention").length
      : 0) + (Array.isArray(dataState?.loading?.exportLinks)
      ? dataState.loading.exportLinks.filter((link) => link && dataExportTone(link) === "attention").length
      : 0);
    const counts = { // The same number the Waiting filter shows.
      work: seesWork && myWork.stateOf(businessId).list ? myWorkFilter(myWorkGroups({ rows: myWork.stateOf(businessId).list.rows, data, me: myWorkMe(s), runner: myWork.settingsOf(myWork.stateOf(businessId))?.runner?.jobId ?? null })).counts.waiting || undefined : undefined,
      jobs: data && jobsAttention(businessId, data, reviewQueue?.scopedQueue({ businessId })),
      reports: workspaceCan(s.account, businessId, "work:request") ? reports.unreadCount(businessId) : 0,
      admin: toolsAttention || undefined,
      data: dataAttention || undefined };
    const choices = WORKSPACE_ROWS.filter(([id]) => {
      if (id === "admin") return workspaceAdminVisible(s.account, businessId);
      return workspaceCanSee(s.account, businessId, id);
    }).map(([id, label, glyph]) => {
      const count = id === "reviews" ? waiting : counts[id];
      const title = id === "reports" && reportState?.truncated
        ? count + " new in the latest " + reportState.reports.length + " reports" : undefined;
      return { id, label, glyph, trailing: count ? String(count) : undefined, ...(title ? { title } : {}) };
    });
    return h(React.Fragment, null,
      ...(s.choices.length > 1 ? [h(BusinessPicker, { key: "business", s, selected })] : []),
      h(SidebarList, { s, Row, conversation, open, showRoster, choices, selected }));
  }
  // Reuse the registered, guarded Core pages for the roster and the guide.
  // Only these two fixed page IDs may be embedded from a panel URL.
  const pageFor = tab => {
    const pageId = tab === "agents" ? "black4-agents" : tab === "guide" ? "how-agents-work" : null;
    return pageId && { version: 1, kind: "page", pluginId: "ai.black4", pageId };
  };
  const agentsPage = pageFor("agents");
  function CorePage({ tab, openTab }) {
    const dest = pageFor(tab);
    const read = () => ctx.pages.snapshot?.().find(p => p.pluginId === dest.pluginId && p.id === dest.pageId)?.component;
    const Screen = React.useSyncExternalStore(watchRoster, read, read);
    return Screen ? h(Screen, { openInPanel: screen => openTab(screen === "goals" ? "home" : screen) })
      : h(ui.EmptyState, { title: "This view is unavailable." });
  }
  const watchRoster = notify => {
    const pagesOff = ctx.pages.subscribe?.(notify);
    const relayOff = ctx.relay?.subscribe?.(notify);
    return () => { pagesOff?.(); relayOff?.(); };
  };
  /** `selected` is the screen that's open, where the card is the page's own menu (browser/README.md). Buzz never says. */
  function Card({ Row, target: conversation, open, selected, setMenuActions }) {
    const s = useScope();
    const rosterReady = () => {
      if (!s.account || s.missingScreens || (!s.current && !limited(s))) return false;
      if (s.current && !workspaceCanSee(s.account, s.current.businessId)) return false;
      // Customer hosts are bound to the relay. Never offer the old community's
      // directory while Buzz is switching between relay sessions.
      if (!s.staff && (!s.origin ||
        workspaceHost(ctx.relay?.snapshot?.()?.origin) !== workspaceHost(s.origin))) return false;
      return !!ctx.pages.snapshot?.().some(p => p.pluginId === agentsPage.pluginId && p.id === agentsPage.pageId);
    };
    const showRoster = React.useSyncExternalStore(watchRoster, rosterReady, rosterReady);
    const openGuide = () => {
      const current = scope.snapshot();
      if (!scope.valid(current)) return;
      if (current.current && nav && ctx.panels?.register) return launch(current, "guide", conversation, open);
      return (open ?? navigate)(pageFor("guide"));
    };
    const hasCardMenu = typeof setMenuActions === "function";
    React.useEffect?.(() => {
      if (!hasCardMenu) return undefined;
      setMenuActions([{ id: "how-it-works", label: "How it works", onSelect: openGuide }]);
      return () => setMenuActions([]);
    }, [hasCardMenu, setMenuActions]);
    const limitedRows = () => {
      if (!s.account) return WORKSPACE_ROWS.filter(([id]) => SIGNED_OUT_ROWS.has(id));
      const union = screenUnionViews(s.account);
      if (!union) return [];
      const anyAdmin = Object.keys(s.account.screens ?? {}).some((id) => workspaceAdminVisible(s.account, id));
      return WORKSPACE_ROWS.filter(([id]) => {
        if (id === "admin") return anyAdmin;
        return union.has(id);
      });
    };
    const pageRow = (id, label, glyph) => s.current && nav && ctx.panels?.register
      ? h(ui.NavItem, { label, icon: h(ui.Glyph, { name: glyph }), selected: id === selected, onClick: () => launch(s, id, conversation, open) })
      : h(Row, { label, icon: h(ui.Glyph, { navigation: true, name: glyph }), destination: pageFor(id) });
    // Missing server screens (e.g. bootstrap failed transiently after connect): keep
    // access closed and offer a single entry to the Workspace retry screen.
    if (s.missingScreens) {
      return h(React.Fragment, null,
        h(Row, { label: s.retrying ? "Loading screens…" : "Screens unavailable", icon: h(ui.Glyph, { name: "columns" }), navigation: true, destination: target("jobs") }),
        hasCardMenu ? null : pageRow("guide", "How it works", "list"));
    }
    return h(React.Fragment, null,
      limited(s)
        ? h(SidebarList, { key: s.id, s, Row, conversation, open, showRoster, selected,
            choices: limitedRows().map(([id, label, glyph]) => ({ id, label, glyph })) })
        : s.current
          ? h(BusinessRows, { key: s.id, s, Row, conversation, open, showRoster, selected })
          : s.choices.length
            ? h(BusinessPicker, { s, selected })
            : h(Row, { label: s.loading ? "Loading business…" : s.error ? "Business unavailable" : "Select business", destination: target("jobs") }),
      hasCardMenu ? null : pageRow("guide", "How it works", "list"));
  }

  /** The queue is read once a minute for the badge. With Reviews open, a new or decided review shows within seconds. */
  function LiveQueue({ businessId, reviews }) {
    useWorkRefresh(React, () => options.getReviews?.()?.refreshQueue?.(), [businessId], () => reviews.changed(businessId));
    return null;
  }
  // Replacing the side panel address creates a new history ID in Buzz. Carry the
  // list only to that replacement, never to another conversation or business.
  const replacingJob = new WeakMap();
  const jobVisits = new WeakMap();
  function jobVisit(s, id) {
    if (!id) return null;
    if (!jobVisits.has(s)) jobVisits.set(s, new Map());
    const visits = jobVisits.get(s);
    if (!visits.has(id)) {
      const target = nav?.snapshot?.()?.entry?.target;
      const previous = replacingJob.get(s);
      replacingJob.delete(s);
      const keepList = previous && previous.businessId === s.current.businessId
        && previous.channelId === target?.channelId && previous.url === target?.detail?.target;
      visits.set(id, { list: keepList ? previous.list : { top: 0 } });
      if (visits.size > 100) visits.delete(visits.keys().next().value);
    }
    return visits.get(id);
  }
  function WorkspaceContent({ s, params, compact, reviewVisit }) {
    const business = s.current, { businessId } = business;
    const { work, skills, activity, context, reviews, reports, tools, data, numbers, explorer, company, companyAccess, brand, details, buzz, you, sidebar } = resources(s);
    const canOpen = (tab) => (tab === "admin" || tab === "company" || tab === "tools" || tab === "team")
      ? workspaceAdminVisible(s.account, businessId)
      : workspaceCanSee(s.account, businessId, tab);
    const openTab = async (tab, opts = {}) => {
      const raw = Object.fromEntries(Object.entries(opts.params ?? {}).filter(([,v]) => typeof v === "string"));
      const targetTab = (tab === "company" || tab === "admin") && raw.section === "brand" ? "context"
        : (tab === "company" || tab === "tools" || tab === "team") ? "admin" : tab;
      const clean = (tab === "tools" || tab === "team") ? { ...raw, section: "tools" } : raw;
      if (!scope.valid(s) || !canOpen(targetTab) || (opts.businessId && opts.businessId !== businessId)) return;
      // Buzz may reuse the Context surface that holds an unsaved document, so that draft asks first, as in the sidebar.
      if (targetTab === "context" && editing(s)) return;
      const dest = target(targetTab, { ...clean, business: businessId });
      if ((!compact || !await beside(lookup("navigation")?.snapshot?.()?.entry?.target, dest.route.params)) && scope.valid(s)) void navigate(dest);
    };
    const views = React.useMemo(() => {
      const hostUi = ctx.conversation?.ui ?? {}, may = companyPermissions(s.account, businessId);
      const threads = workspaceThreadNavigation(ctx, nav, scope, s, { panelShown });
      // A Work row says which community its thread is in, so one in this community opens here whatever the business's own is.
      const workThreads = workspaceThreadNavigation(ctx, nav, scope, s, { panelShown, origin: s.origin });
      const openReportChannel = ({ channelId, messageId }, request = {}) => {
        if (request.businessId !== businessId) return { ok: false };
        return threads.openChannelBesidePanel({ channelId, messageId,
          panelUrl: panelUrlFor({ tab: "reports", businessId, params: request.params }) });
      };
      const openCoreReview = (url, asset, id, job) => {
        if (id && id !== businessId) return;
        const locator = reviewLocator(url);
        // The review names its job at once, and links back to it, however old it is.
        if (job) options.getReviews?.()?.noteJob?.(businessId, asset || locator?.assetId, job);
        openTab("reviews", { params: { asset: asset || locator?.assetId, item: locator?.itemKey } });
      };
      const helpers = { workStore: work, agents, openCoreReview, reviewQueue: options.getReviews?.()?.store, onReviewDecided: (fn) => options.getReviews?.()?.onDecided?.(fn), reviewMark: (review) => options.getReviews?.()?.rowMark?.(review), reviewsStore: reviews, reportsStore: reports,
        Thread: hostUi.Thread, Markdown: hostUi.Markdown, BrowserView: pageView(ctx.browser), openExternal: external, toast: lookup?.("toast") };
      const tellAgent = inBrowserTab(s.origin) ? null : jobAgentMessenger({
        messages: resources(s).myWork,
        here: () => {
          const relay = ctx.relay?.snapshot?.();
          return workspaceHost(relay?.origin) === workspaceHost(s.origin) ? relay : null;
        },
        roster: () => ctx.agents?.snapshot?.(),
        valid: () => scope.valid(s),
        originOf: (channelId) => threads.localJobChannel(channelId) ? s.origin : workspaceThreadOrigin(s),
        openThread: ({ channelId, rootId }) => workThreads.openChannelBesidePanel({
          channelId, messageId: rootId === channelId ? undefined : rootId, jobThread: true,
        }),
      });
      const jobAccess = jobsAccess(s.account, businessId);
      const canEditContext = workspaceCan(s.account, businessId, "context:edit");
      const toolsPerms = toolsPermissions(s.account, businessId);
      const brandPart = brandScreens(React, brand, { manage: may.brand, staff: s.staff, businessName: business.name });
      const accessPart = toolsPerms.people ? companyAccessScreens(React, companyAccess, { manage: true, canTimezone: toolsPerms.manage }) : null;
      const toolsView = toolsTabScreens(React, tools, { permissions: toolsPerms }).ToolsView;
      return {
        home: homeScreens(React, work, { canOpen, canEditGoals: canEditContext, canCreateJobs: jobAccess.create }).HomeView,
        jobs: jobsScreens(React, work, { ...helpers, ...threads, tellAgent,
          keepPanel: (url, list) => {
            const target = nav?.snapshot?.()?.entry?.target;
            if (target?.kind === "conversation") replacingJob.set(s, { businessId, channelId: target.channelId, url, list });
            threads.keepPanel(url);
          },
          skillsStore: skills, contextStore: context, peopleStore: tools, access: jobAccess, ActivityView: activityScreens(React, activity, { openCoreReview }).ActivityView, businessName: business.name, openChannel: threads.openChannelBesidePanel }).JobsView,
        context: contextScreens(React, context, {
          ...hostUi,
          workStore: work,
          staff: s.staff,
          canEdit: canEditContext,
          businessName: business.name,
          sourcePermissions: contextSourcePermissions(s.account, businessId),
          brand: brandPart,
        }).ContextWorkspace,
        reports: reportsScreens(React, reports, { ...helpers, openChannel: openReportChannel, canMark: jobAccess.run }).ReportsView,
        work: myWorkScreens(React, resources(s).myWork, { goalsStore: work, useFeed: () => useMyWork(s), refreshReviews: () => options.getReviews?.()?.store?.readScoped({ businessId }),
          staff: s.staff, access: jobAccess,
          origin: s.origin, session, here: () => ctx.relay?.snapshot?.(), agents: () => ctx.agents?.snapshot?.(), feedsHere: () => myWorkFeeds(s), inBuzz: !inBrowserTab(s.origin),
          me: () => myWorkMe(s), viewer: () => ctx.relay?.snapshot?.()?.viewer, originOf: (channelId) => threads.localJobChannel(channelId) ? s.origin : workspaceThreadOrigin(s), openReview: (ref) => { const [asset, ...item] = ref.split("/"); openTab("reviews", { params: { asset, item: item.join("/") } }); },
          openJob: (job) => openTab("jobs", { params: { job } }), openExternal: external,
          active: () => workThreads.activeConversation(), subscribeActive: workThreads.subscribeConversation,
          openThread: ({ communityOrigin, channelId, rootId }) => {
            const messageId = rootId === channelId ? undefined : rootId;
            if (communityOrigin && workspaceHost(communityOrigin) !== workspaceHost(s.origin)) {
              try { return Promise.resolve(nav.open(fleetOpenTarget({ communityId: communityOrigin, channelId, threadId: messageId }, ctx.relay?.snapshot?.()?.viewer))).then((r) => ({ ok: r === true || r?.status === "opened" })); }
              catch { return Promise.resolve({ ok: false }); }
            }
            return workThreads.openChannelBesidePanel({ channelId, messageId, panelUrl: panelUrlFor({ tab: "work", businessId }) });
          } }).MyWorkView,
        tools: toolsView,
        data: dataTabScreens(React, data, { permissions: dataPermissions(s.account, businessId),
          numbers: numbersPermissions(s.account, businessId).view ? numbersScreens(React, numbers, { permissions: numbersPermissions(s.account, businessId) }) : null,
          explorer: dataPermissions(s.account, businessId).loading || dataPermissions(s.account, businessId).places ? explorerScreens(React, explorer, { query: numbersPermissions(s.account, businessId).records }) : null }).DataView,
        you: youTabScreens(React, you, { nameOf, viewer: () => ctx.relay?.snapshot?.()?.viewer ?? null,
          openSettings: inBrowserTab(s.origin) ? null : () => navigate({ version: 1, kind: "settings", section: "ai.black4/connection" }) }).YouView,
        admin: companyTabScreens(React, company, { manage: toolsPerms.people, staff: s.staff, renew: options.reconnect, viewerEmail: s.account?.email, businessName: business.name, parts: {
          ...(toolsPerms.manage ? { tools: { ToolsView: toolsView, head: () => null, dismiss: tools.dismiss, load: () => undefined } } : {}),
          ...(workspaceCan(s.account, businessId, "business:view") ? { details: companyDetailsScreens(React, details, { manage: may.brand, accessStore: toolsPerms.manage ? companyAccess : null, TimezoneView: accessPart?.TimezoneView ?? null, canTimezone: toolsPerms.manage && Boolean(accessPart) }) } : {}),
          ...(toolsPerms.people ? { buzz: companyBuzzScreens(React, buzz, { manage: true }) } : {}),
          ...(accessPart ? { audit: accessPart } : {}),
        } }).CompanyView,
      };
    }, [s]);
    const tab = params.tab ?? "jobs";
    const show = !params.business || params.business === businessId;
    const args = show ? params : { tab };
    // The child owns the current selection. Its complete route replaces
    // the initial one, including when Back cleared a selection or filter.
    const commands = React.useRef(null);
    const registerCommands = React.useCallback(value => {
      commands.current = value;
      sidebar.setEditing(commands, value?.editing);
      if (!compact) follow(tab, value, { business: businessId });
    }, [sidebar, tab, businessId]);
    const warning = () => sidebar.warn(commands);
    const notice = React.useSyncExternalStore(sidebar.subscribe, warning, warning)
      ? h(ui.Toolbar, null, ui.Alert("Save or cancel your changes before switching.")) : null;
    const readVisit = () => sidebar.visit(tab);
    const visit = React.useSyncExternalStore(sidebar.subscribe, readVisit, readVisit);
    const moveWorkspace = () => {
      if (!scope.valid(s) || editing(s)) return;
      const current = commands.current?.getParams?.() ?? args;
      const next = target(tab, { ...current, business: businessId });
      return compact ? navigate(pageFor(tab) ?? next) : beside(null, next.route.params);
    };
    const Component = tab === "reviews" ? options.getReviews?.()?.[compact ? "ReviewPanel" : "ReviewsPage"]
      : pageFor(tab) ? CorePage : views[tab];
    if (!Component) return h(ui.Failure, { message: "This view is unavailable.", retry: scope.reload });
    const jobState = tab === "jobs" ? jobVisit(s, reviewVisit ?? nav?.snapshot?.()?.entry?.id) : null;
    const shared = { tab, business, businessId, registerCommands, params: args, openTab, jobState,
      session: workspaceThreadOrigin(s) === s.origin ? session() : undefined, communityOrigin: s.origin,
      copyText: copy, onCopyLink: copy, openExternal: external, compact, panel: compact, embedded: true,
      ...(tab === "reviews" && compact ? { target: reviewLink({ businessId, assetId: args.asset, itemKey: args.item, version: reviewLinkedAt(args.v).version }) } : {}),
      initialPath: args.path, initialDocRef: args.doc,
      initialMode: args.mode ?? (args.source === "1" || args.view === "source" ? "source" : undefined),
      initialSource: args.product === "sharepoint" || args.product === "google-drive" ? args.product : undefined,
      workspaceBusiness: business };
    const section = WORKSPACE_ROWS.find(([id]) => id === tab)?.[1] ?? (tab === "agents" ? "Agents" : tab === "guide" ? "How it works" : "Business tools");
    const bar = trailing => h(ui.PanelHeader, { title: section, glyph: WORKSPACE_ROWS.find(([id]) => id === tab)?.[2] ?? "key",
      // One business needs no reminder of its name.
      meta: s.choices.length > 1 ? ui.Caption(workspaceHeading(s)) : null,
      actions: trailing });
    // Only reset list routes in place. A detail link already has a
    // different address and must not be replayed on the way out.
    const list = Object.keys(args).every(k => k === "business" || k === "tab" || (k === "view" && args.view === "list"));
    const reviewPage = tab === "reviews" && !compact;
    const screen = h(Component, { ...shared, ...(reviewPage ? { reviewVisit } : {}),
      key: JSON.stringify([args, list ? visit : 0, reviewPage || tab === "jobs" ? reviewVisit : null]) });
    const live = tab === "reviews" ? h(LiveQueue, { businessId, reviews }) : null;
    if (!compact) {
      const besideChat = last ? h(ui.Button, { size: "sm", variant: "subtle", onClick: moveWorkspace }, "Open beside chat") : null;
      // Screens that draw their own PanelHeader/Tabs bar live directly inside PanelFrame.
      return ["work", "context", "home", "jobs", "data", "admin", "you"].includes(tab) ? h(ui.PanelFrame, { header: bar(besideChat), trailing: besideChat, whose: s.choices.length > 1 ? workspaceHeading(s) : null }, screen, notice)
        : h(ui.Subview, { header: bar(besideChat) }, screen, notice, live);
    }
    const whose = s.choices.length > 1 ? workspaceHeading(s) : null;
    const expand = h(ui.IconButton, { label: "Open as a full page", glyph: "expand", onClick: moveWorkspace });
    return h(ui.PanelFrame, { header: bar(expand), trailing: expand, whose }, screen, notice, h(PanelMark, { tab }), live);
  }
  // Which side panels a person can see now: mounted, laid out and not put away.
  const marks = new Map();
  const panelShown = (want) => [...marks.entries()].some(([node, shownTab]) => (!want || shownTab === want)
    && node.isConnected && node.getClientRects().length > 0
    && !node.closest?.('[inert], [hidden], [aria-hidden="true"]'));
  function PanelMark({ tab }) {
    const own = React.useRef(null);
    React.useEffect(() => {
      const node = own.current;
      if (!node) return undefined;
      marks.set(node, tab);
      return () => marks.delete(node);
    }, [tab]);
    return h("span", { ref: own });
  }
  function StandingWorkLookup({ s, params, compact, navigation, openJobIn }) {
    const inCommunity = s.choices.length ? s.choices : (s.current ? [s.current] : []);
    const allOpenable = (Array.isArray(s.all) && s.all.length ? s.all : inCommunity).filter(b => workspaceCanSee(s.account, b.businessId, params.tab));
    const hereOpenable = inCommunity.filter(b => workspaceCanSee(s.account, b.businessId, params.tab));
    const host = workspaceHost(s.origin);
    const mappedHere = host && !inBrowserTab(s.origin)
      ? hereOpenable.filter(b => workspaceHost(b.buzzCommunity?.communityId ?? b.buzzCommunity?.host) === host)
      : [];
    const communityBusiness = mappedHere.length === 1 ? mappedHere[0]
      : host === "black4.communities.buzz.xyz" ? (hereOpenable.find(b => b.businessId === "business-black4" && b.status === "active") ?? null)
      : null;
    const soleBusiness = allOpenable.length === 1 ? allOpenable[0] : null;
    // Try the business of the community they are in first, then the only one they have. Ask only if neither has this job.
    const probeCandidates = [];
    if (communityBusiness) probeCandidates.push(communityBusiness);
    if (soleBusiness && hereOpenable.some(b => b.businessId === soleBusiness.businessId)
        && !probeCandidates.some(b => b.businessId === soleBusiness.businessId)) {
      probeCandidates.push(soleBusiness);
    }
    const probeKey = probeCandidates.length
      ? JSON.stringify([s.origin, s.account?.kind ?? "", s.account?.email ?? "", params.job, ...probeCandidates.map(b => b.businessId)])
      : "";
    const [probe, setProbe] = React.useState(null);
    const probeActive = probe && probe.key === probeKey ? probe : null;
    React.useEffect(() => {
      if (!probeKey) return undefined;
      let alive = true;
      const run = async () => {
        for (const candidate of probeCandidates) {
          if (!alive || !scope.valid(s)) return;
          try {
            const answer = contextUnwrap(await call("get_standing_work", { standingWorkId: params.job, businessId: candidate.businessId }));
            if (!alive || !scope.valid(s)) return;
            if (answer?.job?.id === params.job) {
              setProbe({ key: probeKey, status: "found", businessId: candidate.businessId });
              return;
            }
          } catch { /* Not in this business; try the next candidate or ask. */ }
        }
        if (alive && scope.valid(s)) setProbe({ key: probeKey, status: "missing", businessId: null });
      };
      void run();
      return () => { alive = false; };
    }, [probeKey, s.account, s.origin]);
    const matchedBusiness = probeActive?.status === "found"
      ? hereOpenable.find(b => b.businessId === probeActive.businessId) ?? null
      : null;
    const autoSelect = matchedBusiness && s.current?.businessId !== matchedBusiness.businessId ? matchedBusiness : null;
    React.useEffect(() => {
      if (autoSelect) scope.choose(s, autoSelect);
    }, [s, autoSelect]);
    if (probeKey && !probeActive) return h(ui.Skeleton, { layout: "item" });
    if (matchedBusiness) {
      if (s.current?.businessId === matchedBusiness.businessId) {
        const resolved = { ...params, business: matchedBusiness.businessId };
        const content = h(WorkspaceContent, { key: s.id, s, params: resolved, compact, reviewVisit: navigation?.entryId });
        return options.outdated?.()
          ? h(React.Fragment, null,
              h(ui.Notice, { title: "Update Black 4" }, ui.Line("This version of Black 4 is out of date. Update it in Buzz under Settings, Plugins.")),
              content)
          : content;
      }
      return h(ui.Skeleton, { layout: "item" });
    }
    if (!hereOpenable.length) {
      return h(ui.EmptyState, { title: "This link isn’t available in this community", frame: "none" });
    }
    const pickerAction = hereOpenable.length === 1
      ? h(ui.Button, { variant: "prominent", onClick: () => openJobIn(hereOpenable[0]) }, "Open in " + businessName(hereOpenable[0]))
      : h(ui.Popup, { label: "Select business", navigationIcon: h(ui.Glyph, { name: "people" }),
          title: "Select business", value: "", placeholder: "Select business",
          options: hereOpenable.map(b => ({ id: b.businessId, label: businessName(b) || b.businessId, detail: b === s.current ? "Current" : undefined })).sort((a, b) => a.label.localeCompare(b.label)),
          onChange: id => openJobIn(hereOpenable.find(b => b.businessId === id)) });
    return h(ui.EmptyState, {
      title: "Choose a business for this job",
      description: hereOpenable.length === 1
        ? (probeActive?.status === "missing"
            ? "This link doesn’t name a business, and " + businessName(hereOpenable[0]) + " doesn’t have this job."
            : "This link doesn’t name a business. Only " + businessName(hereOpenable[0]) + " is open in this community.")
        : "This link doesn’t name a business. Pick one to open the job there.",
      frame: "none",
      action: pickerAction,
    });
  }
  function PersonalYou({ s, params, compact }) {
    const you = personOf(s);
    const YouView = React.useMemo(() => you
      ? youTabScreens(React, you, {
          nameOf,
          viewer: () => ctx.relay?.snapshot?.()?.viewer ?? null,
          openSettings: inBrowserTab(s.origin) ? null : () => navigate({ version: 1, kind: "settings", section: "ai.black4/connection" }),
        }).YouView
      : null, [s, you]);
    if (!YouView) return h(ui.Failure, { message: "This view is unavailable.", retry: scope.reload });
    const movePersonal = () => {
      if (!scope.valid(s)) return;
      const next = target("you");
      return compact ? navigate(next) : beside(null, next.route.params);
    };
    const trailing = compact
      ? h(ui.IconButton, { label: "Open as a full page", glyph: "expand", onClick: movePersonal })
      : (last ? h(ui.Button, { size: "sm", variant: "subtle", onClick: movePersonal }, "Open beside chat") : null);
    const header = h(ui.PanelHeader, { title: "My Account", glyph: "user", actions: trailing });
    const screen = h(YouView, { params, copyText: copy, openExternal: external, compact, panel: compact, embedded: true });
    const content = h(ui.PanelFrame, { header, trailing }, screen, compact ? h(PanelMark, { tab: "you" }) : null);
    return options.outdated?.()
      ? h(React.Fragment, null,
          h(ui.Notice, { title: "Update Black 4" }, ui.Line("This version of Black 4 is out of date. Update it in Buzz under Settings, Plugins.")),
          content)
      : content;
  }
  function Workspace({ route, navigation, compact = false, linked = false }) {
    const s = useScope(), asked = route?.params ?? navigation?.target?.route?.params ?? {};
    const params = (asked.tab === "company" || asked.tab === "admin") && asked.section === "brand"
      ? { ...asked, tab: "context", section: "brand" }
      : asked.tab === "company"
        ? { ...asked, tab: "admin" }
        : asked.tab === "tools" || asked.tab === "team"
          ? { ...asked, tab: "admin", section: "tools" }
          : asked.tab === "roadmap"
            ? { ...asked, tab: "jobs", ...(asked.view ? {} : { view: "list" }) }
            : asked;
    const isPersonalProfile = params.tab === "you" && !params.business;
    const needsBusiness = !params.business && !!params.job && params.tab === "jobs";
    // In a browser tab there is no community to say which business this is: the address does.
    const named = inBrowserTab(s.origin) && params.business !== s.current?.businessId ? s.choices.find(b => b.businessId === params.business) : undefined;
    React.useEffect?.(() => {
      if (named) scope.choose(s, named);
    }, [s, named]);
    if (named) return h(ui.Skeleton, { layout: "list" });
    const openJobIn = choice => {
      if (!choice || !scope.valid(s) || editing(s)) return;
      const nextParams = { ...params, business: choice.businessId };
      if (s.current?.businessId !== choice.businessId) scope.choose(s, choice);
      const dest = target(params.tab, nextParams);
      if (compact) {
        void Promise.resolve(beside(nav?.snapshot?.()?.entry?.target, nextParams)).then(ok => {
          if (!ok && scope.valid(scope.snapshot())) void navigate(dest);
        });
      } else {
        void navigate(dest);
      }
    };
    if (needsBusiness && s.account && !s.loading && !s.error && !s.missingScreens) {
      return h(StandingWorkLookup, { s, params, compact, navigation, openJobIn });
    }
    // A pasted link can't silently switch businesses or fall back to an
    // unrelated document in the current workspace.
    if (linked && s.account && !s.loading && !s.error && !s.missingScreens && !isPersonalProfile && params.business !== s.current?.businessId) {
      const choice = s.choices.find(b => b.businessId === params.business);
      const choiceAllowed = choice && (params.tab === "admin"
        ? workspaceAdminVisible(s.account, choice.businessId)
        : workspaceCanSee(s.account, choice.businessId, params.tab));
      return choiceAllowed
        ? h(ui.EmptyState, { title: "This link is for " + choice.name, frame: "none",
            action: h(ui.Button, { variant: "prominent", onClick: () => scope.choose(s, choice) }, "Switch to " + choice.name) })
        : h(ui.EmptyState, { title: "This link isn’t available in this community", frame: "none" });
    }
    if (s.current) {
      // Agents and How it works are Core's own pages, not screens Black 4 lists, so being in the business is enough.
      const allowedHere = pageFor(params.tab)
        ? workspaceCanSee(s.account, s.current.businessId)
        : params.tab === "admin"
          ? workspaceAdminVisible(s.account, s.current.businessId)
          : workspaceCanSee(s.account, s.current.businessId, params.tab);
      if (!allowedHere) {
        // An old tab or link can still ask for a screen that isn't listed for them (Admin and Data are for a company's Admins).
        const knownView = params.tab !== "money-map" && (WORKSPACE_ROWS.some(([id]) => id === params.tab) || ["company", "tools", "team"].includes(params.tab));
        const theirs = knownView && workspaceCanSee(s.account, s.current.businessId);
        return h(ui.EmptyState, theirs
          ? { title: "This screen is for your company's Admins", description: "Ask one of them for what you need from here.", frame: "none" }
          : { title: "This view is unavailable.", frame: "none" });
      }
      const content = h(WorkspaceContent, { key: s.id, s, params, compact, reviewVisit: navigation?.entryId });
      return options.outdated?.()
        ? h(React.Fragment, null,
            h(ui.Notice, { title: "Update Black 4" }, ui.Line("This version of Black 4 is out of date. Update it in Buzz under Settings, Plugins.")),
            content)
        : content;
    }
    if (isPersonalProfile && s.account && !s.loading && !s.error && !s.missingScreens) {
      const hasScreenEntries = Object.keys(s.account.screens ?? {}).length > 0;
      if (hasScreenEntries && !screenUnionViews(s.account)?.has("you")) {
        return h(ui.EmptyState, { title: "This view is unavailable.", frame: "none" });
      }
      return h(PersonalYou, { key: s.id, s, params, compact });
    }
    const bridgeStatus = options.bridgeStatus?.();
    if (!s.loading && !s.error && !s.choices.length) {
      if (bridgeStatus === "no-access" && options.NoAccess) {
        return h(ui.Page, { label: "Black 4", header: h(ui.PanelHeader, { title: "Welcome to Black 4" }) },
          h(ui.PanelBody, null, h(options.NoAccess)));
      }
      if (!s.account && options.SignInPrompt) {
        return h(ui.Page, { label: "Black 4", header: h(ui.PanelHeader, { title: "Black 4" }) },
          h(ui.PanelBody, null,
            h(ui.Column, null,
              h(ui.SectionTitle, { title: "Sign in or create an account" }),
              h(ui.Group, null,
                h(ui.Row, {
                  title: "Your whole Black 4 workspace in Buzz",
                  description: "Sign in with Google, Microsoft, or email to open your business or start a new one right here.",
                })),
              h(options.SignInPrompt, { focus: true }),
              h(ui.Actions, null, ...[["how-agents-work","How Black 4 Works"]]
                .map(([pageId,label]) => h(ui.Button, { key: pageId, size: "sm", variant: "outline",
                  onClick: () => navigate({ version: 1, kind: "page", pluginId: "ai.black4", pageId }) }, label))))));
      }
    }
    // A review's own link names no business. In a browser tab Core's page for every business finds it, with no picking first.
    const everywhere = inBrowserTab(s.origin) && s.choices.length && ["reviews", "reports"].includes(params.tab) ? ctx.pages.snapshot().find(p => p.id === params.tab) : undefined;
    if (everywhere) {
      const { tab: _tab, ...rest } = params;
      return h(everywhere.component, { route: { version: 1, params: rest }, navigation, registerCommands: value => follow(params.tab, value) });
    }
    return h(ui.Page, { label: workspaceHeading(s), header: h(ui.PanelHeader, { title: workspaceHeading(s) }) },
      h(ui.PanelBody, null, s.loading || s.retrying ? h(ui.Skeleton, { layout: "list" })
        : s.missingScreens ? h(ui.Failure, { message: "Could not load your Black 4 screens.", retry: scope.reload })
        : s.error ? h(ui.Failure, { message: "Could not load businesses.", retry: scope.reload })
        : s.choices.length ? h(BusinessPicker, { s })
        : h(ui.EmptyState, { title: s.account ? "This community isn't connected to your business" : "Black 4 isn't connected", frame: "none" }),
      s.account ? null : h(ui.Button, { variant: "prominent",
        onClick: () => navigate({ version: 1, kind: "settings", section: "ai.black4/connection" }) }, "Connect"),
      h(ui.Actions, null, ...[["reviews","Reviews"],["reports","Reports"],["how-agents-work","How Black 4 Works"]]
        .map(([pageId,label]) => h(ui.Button, { key: pageId, size: "sm", variant: "outline",
          onClick: () => navigate({ version: 1, kind: "page", pluginId: "ai.black4", pageId }) }, label)))));
  }

  // Every row of the menu opens, plus screens reached elsewhere. Buzz refuses a tab that isn't here.
  // "team" (Tools) and "roadmap" (retired → Jobs) stay openable so Buzz Back, saved tabs, old links,
  // and servers still listing roadmap land cleanly.
  // "money-map" is gone, so its old links still open and say so.
  const openable = new Set([...WORKSPACE_ROWS.map(([id]) => id), "company", "tools", "team", "roadmap", "agents", "guide", "money-map"]);
  const route = { version: 1, validate: p => !!p && typeof p === "object" && openable.has(p.tab)
    && Object.values(p).every(v => typeof v === "string" && v.length <= 1024) };
  // Retired Roadmap bookmark compatibility: old Buzz routes to page "board"
  // land here and point implementation work to Jobs & Projects without calling
  // any retired Roadmap APIs.
  function RetiredRoadmap() {
    return h(ui.Page, { label: "Roadmap moved to Jobs", header: h(ui.PanelHeader, { title: "Roadmap moved to Jobs", glyph: "clock" }) },
      h(ui.PanelBody, null,
        h(ui.EmptyState, {
          glyph: "clock",
          title: "Roadmap has retired",
          description: "Track implementation work as Jobs or Projects in your business workspace.",
          frame: "none",
          action: h(ui.Button, { variant: "prominent", onClick: () => navigate(target("jobs")) }, "Open Jobs"),
        })));
  }
  ctx.pages.register({
    id: "board", title: "Roadmap moved to Jobs", primary: false, placement: "dock", conversationNavigation: true, layout: "workspace",
    icon: ui.glyphImage("clock"), component: RetiredRoadmap,
  });
  ctx.pages.register({ id: "workspace", title: workspaceTitle, primary: false, placement: "dock", conversationNavigation: true, layout: "workspace", route, icon: ui.glyphImage("columns"), component: Workspace });
  // Links agents posted before documents were left to them. They open the Context list of the reader's workspace:
  // the public URL never supplies a business, content, audience or save action.
  const newContext = contextUrlFor({ mode: "new" });
  const isNewContext = url => url === newContext;
  const parsePanel = value => {
    try {
      const url = new URL(typeof value === "string" ? value : value?.url);
      if (isNewContext(url.href)) return { tab: "context" };
      if (googleAskOf(url.href)) return { tab: "you" };
      if (url.origin === BLACK4_PANEL_ORIGIN && /^\/roadmap\/?$/.test(url.pathname)) return { tab: "jobs", view: "list" };
      const linked = workspaceChatTarget(url.href);
      if (linked) return linked;
      if (url.origin !== BLACK4_PANEL_ORIGIN || url.pathname !== "/buzz-workspace") return null;
      const params = Object.fromEntries(url.searchParams);
      return route.validate(params) ? params : null;
    } catch { return null; }
  };
  ctx.panels?.register?.({
    id: "workspace", title: workspaceTitle, order: 0, addressable: true, inline: false, channelPlacement: "side", matches: value => !!parsePanel(value),
    component: ({ target }) => h(Workspace, { compact: true, linked: !!workspaceChatTarget(target?.url ?? target),
      navigation: { target: { route: { params: parsePanel(target) } } } }),
  });
  if (ctx.panels?.register && ctx.conversation?.registerLinkPreview) {
    const labels = { work: "Work", context: "Context", home: "Goal", jobs: "Job", tools: "Tools", data: "Data", company: "Admin", admin: "Admin", you: "My Account" };
    const linkLabel = ref => !ref ? "Black 4"
      : ref.tab === "context" ? (ref.section === "brand" ? "Brand" : ref.section === "photos" ? "Photos" : "Context")
      : ref.tab === "jobs" ? (ref.view === "skills" ? "Skills" : ref.view === "activity" ? "Activity" : ref.job ? "Job" : "Jobs")
      : ref.tab === "home" ? (ref.goal ? "Goal" : "Goals")
      : ref.tab === "admin" || ref.tab === "company" ? (ref.section === "brand" ? "Brand" : ref.section === "tools" ? "Tools" : "Admin")
      : labels[ref.tab] ?? "Black 4";
    const reference = { id: "business-item", title: "Black 4 workspace", order: -10,
      matches: url => !!workspaceChatTarget(url) };
    ctx.conversation.registerLink?.({ ...reference,
      component: ({ url }) => h(ui.LinkChip, { label: linkLabel(workspaceChatTarget(url)) }) });
    const openCard = (url, open) => {
      // The host's default opener reuses the thread's own tab in Activity.
      // Use it only when there is no conversation to put beside the card.
      return editing(scope.snapshot()) || beside(null, null, url) || open();
    };
    // Keep only titles for this directory. Choosing a different business
    // keeps the directory, while reload, sign-out and community changes replace it.
    const titles = new WeakMap(), pending = new WeakMap();
    function rememberTitle(s, viewer, url, title) {
      if (!viewer || !scope.valid(s)) return;
      if (!titles.has(s.choices)) titles.set(s.choices, new Map());
      const saved = titles.get(s.choices);
      if (title) saved.set(url, { viewer, title });
      else saved.delete(url);
    }
    function titleFor(ref, data) {
      const item = ref.doc ? contextFindDoc(data, ref.doc)
        : ref.job ? workFindJob(data, ref.job) : workFindGoal(data, ref.goal);
      if (item?.businessId && item.businessId !== ref.business) return null;
      return ref.job ? item?.name : item?.title;
    }
    // A visible link can read a picker business's index, never a document
    // body, job detail or defaults. Opening the item still requires switching.
    function PickerTitle({ s, choice, url, viewer }) {
      const ref = workspaceChatTarget(url), marker = React.useRef(null);
      const [, redraw] = React.useReducer(n => n + 1, 0);
      const cached = titles.get(s.choices)?.get(url);
      const title = cached?.viewer === viewer ? cached?.title : null;
      React.useEffect(() => {
        if (title || !viewer || (!ref.doc && !ref.job && !ref.goal)) return;
        const valid = () => {
          const relay = ctx.relay?.snapshot?.();
          return scope.valid(s) && viewer === relay?.viewer && workspaceHost(relay.origin) === workspaceHost(s.origin)
            && s.choices.includes(choice) && workspaceCanSee(s.account, ref.business);
        };
        let active = true, observer;
        async function load() {
          observer?.disconnect();
          if (!active || !valid()) return;
          const name = ref.doc ? "get_business_context" : "get_goals_and_jobs";
          const key = JSON.stringify([viewer, ref.business, name]);
          if (!pending.has(s)) pending.set(s, new Map());
          const reads = pending.get(s);
          if (!reads.has(key)) {
            const read = workspaceCall({ valid }, { ...s, current: choice }, call);
            reads.set(key, read(name, { businessId: ref.business, ...(ref.doc ? { bodies: false } : {}) })
              .finally(() => reads.delete(key)));
          }
          try {
            const data = contextUnwrap(await reads.get(key));
            if (!active || !valid()) return;
            const docs = data?.context?.state === "read" ? data.context.documents : data?.documents;
            rememberTitle(s, viewer, url, titleFor(ref, ref.doc ? docs : data));
            redraw();
          } catch { /* Keep the generic label when access or the read fails. */ }
        }
        if (marker.current && typeof IntersectionObserver === "function") {
          observer = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) void load(); });
          observer.observe(marker.current);
        } else void load();
        return () => { active = false; observer?.disconnect(); };
      }, [s, choice, url, viewer, title]);
      return h("span", { ref: marker }, title || linkLabel(ref));
    }
    // Buzz clips link previews to a fixed rail. Its SmallCard reserves one
    // line each for title and caption, even while a document is loading.
    const SmallCard = ctx.conversation.ui?.SmallCard;
    function smallPreview(url, open, dismiss) {
      if (!SmallCard) return null;
      return ({ title, caption, glyph, loading, visit = open }) => h(SmallCard, {
        url, title, caption, loading, dismiss,
        icon: glyph ? h(ui.Glyph, { name: glyph, size: 20 }) : undefined,
        // The host needs a synchronous answer even when opening beside chat is async.
        open: () => visit() !== false,
        action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => visit() }, "Open"),
      });
    }
    function ItemPreview({ s, url, open, tab, preview }) {
      const res = resources(s);
      const { work, context } = res;
      React.useEffect(() => {
        const ref = workspaceChatTarget(url), business = s.current;
        if (!s.choices.includes(business)) return;
        const store = tab === "context" ? context : work;
        const saveTitle = () => {
          if (!scope.valid(s)) return;
          const data = tab === "context" ? context.businessState(ref.business)?.documents : work.goals(ref.business)?.data;
          if (!data) return;
          const title = tab === "context" && !ref.doc ? business.name + " Context" : titleFor(ref, data);
          rememberTitle(s, ctx.relay?.snapshot?.()?.viewer, url, title);
        };
        saveTitle();
        return store.subscribe(saveTitle);
      }, [s, url, tab]);
      const Card = tab === "context" ? res.contextLinkCard(s.current.name) : res.workLinkCard();
      return h(Card, { url, onOpen: open, onOpenPanel: open, preview });
    }
    ctx.conversation.registerLinkPreview({ ...reference, component: function BusinessLink({ url, open, dismiss }) {
      const s = useScope(), ref = workspaceChatTarget(url);
      if (!ref) return null;
      const visit = () => openCard(url, open);
      const preview = smallPreview(url, visit, dismiss);
      const hasRichCard = (ref.tab === "context" && !ref.section) || ref.tab === "home" || ref.tab === "jobs";
      if (hasRichCard && ref.business && s.current?.businessId === ref.business && scope.valid(s) && workspaceCanSee(s.account, ref.business)) {
        return h(ItemPreview, { key: s.id, s, url, open: visit, tab: ref.tab, preview });
      }
      const isProfile = ref.tab === "you" && !ref.business;
      const choice = ref.business ? s.choices.find(b => b.businessId === ref.business) : null;
      const sole = !ref.business && !isProfile && Array.isArray(s.all) && s.all.length === 1 && workspaceCanSee(s.account, s.all[0].businessId, ref.tab) ? s.all[0] : null;
      const viewer = ctx.relay?.snapshot?.()?.viewer;
      const allowed = viewer && choice && scope.valid(s) && workspaceCanSee(s.account, ref.business);
      const title = allowed ? h(PickerTitle, { s, choice, url, viewer }) : linkLabel(ref);
      const hereName = ref.business && s.current?.businessId === ref.business && workspaceCanSee(s.account, ref.business, ref.tab) ? businessName(s.current) : null;
      const subtitle = isProfile
        ? (s.account ? (s.account.email || "Your Black 4 account") : "Connect to Black 4 to open")
        : (hereName || choice?.name || sole?.name || (s.missingScreens ? "Screens unavailable" : !ref.business && s.account ? "Choose a business to open" : s.account ? "Open in the matching community" : "Connect to Black 4 to open"));
      if (preview) return preview({ title, caption: subtitle, loading: s.loading });
      return h(ui.MessageCard, { label: "Black 4" }, h(ui.MessageRow, {
        title, subtitle, loading: s.loading, openLabel: "Open", onOpen: visit,
      }));
    } });
    ctx.conversation.registerLink?.({
      id: "context-new", title: "Context", order: -10, matches: isNewContext,
      component: () => h(ui.LinkChip, { label: "Context" }),
    });
    ctx.conversation.registerLinkPreview({
      id: "context-new", title: "Context", order: -10, matches: isNewContext,
      component: function AddContextCard({ open, dismiss }) {
        const s = useScope();
        const title = s.current ? workspaceHeading(s) + " Context" : "Context";
        const subtitle = "To add a document or a file, ask an agent in this chat.";
        const visit = () => openCard(newContext, open);
        const preview = smallPreview(newContext, visit, dismiss);
        if (preview) return preview({ title, caption: subtitle, glyph: "bulb" });
        return h(ui.MessageCard, { label: "Context" },
          h(ui.MessageRow, {
            avatar: h(ui.GlyphTile, { glyph: "bulb" }),
            title, subtitle, onOpen: visit, openLabel: "Open",
          }));
      },
    });
    ctx.conversation.registerMessageAction?.({
      id: "save-to-context",
      title: "Save to Context",
      matches: (message) => !options.legacySaveToContext?.()
        && Boolean(message?.content && String(message.content).trim())
        && (!message.delivery || ["accepted", "seen"].includes(message.delivery)),
      component: function SaveToContextAction({ message, session: msgSession, close }) {
        const s = useScope();
        if (!s.current || !scope.valid(s) || !workspaceCanSee(s.account, s.current.businessId)) {
          return h(ui.Stack, { gap: 4 },
            ui.Paragraph(s.account
              ? "Switch to a business community where you have Context access to save messages."
              : "Sign in to Black 4 to save messages to business Context."),
            h(ui.Actions, null, h(ui.Button, { variant: "outline", onClick: close }, "Close")));
        }
        const CaptureDialog = resources(s).contextCaptureDialog();
        const hostUi = lookup?.("ui");
        return h(CaptureDialog, {
          message,
          session: msgSession,
          communityOrigin: s.origin,
          staff: s.staff,
          close,
          onSaved: ({ businessId, path }) => {
            try {
              hostUi?.toast?.({
                message: `Saved to ${path}`,
                action: {
                  label: "Open",
                  onClick: () => {
                    const url = contextUrlFor({ businessId, doc: path });
                    void openCard(url, () => navigate(target("context", { business: businessId, path })));
                  },
                },
              });
            } catch {}
          },
        });
      },
    });
    // Desktop-plugin-local UI affordances only (ADR-023): shared saved-URL,
    // reporting and job behaviors live in Black 4 MCP so cloud and local
    // agents behave identically.
    ctx.agents?.addInstructions?.({
      id: "context-new",
      text: `When someone wants a document or a file added to business Context, do it for them: ask them to paste the words or attach the file in this chat, confirm the business, then save it with your Black 4 tools. Someone who wants to do it by hand opens Black 4 > Context in Buzz and presses New document, which takes text or a file; it is there if they may edit Context. When writing a new Context document takes time, once the business is confirmed, post a short progress update with its Context list link on its own line (https://app.black4.ai/businesses/{businessId}/context). This opens the existing list. Never imply a draft is saved or visible.`,
    });
  }
  // Buzz freezes the title at registration. Retain the card ID for sidebar
  // preferences and replace only its child scope when the heading changes.
  let card, cardTitle;
  function syncCard() {
    const s = scope.snapshot();
    if (s.staff && options.legacyStaff?.()) { card?.(); card = null; return; }
    const title = workspaceHeading(s);
    if (card && cardTitle === title) return;
    card?.();
    cardTitle = title;
    const register = bar => bar.registerCard({ id: "black4", title, component: Card, actions: [] });
    // On Buzz the contribution belongs to its Cordis scope. registerCard returns void.
    if (typeof ctx.plugin === "function") {
      const child = ctx.plugin({ name: "black4-workspace-card", inject: ["sidebarSections"],
        apply: child => register(child.sidebarSections) });
      card = () => child?.dispose?.();
    } else {
      const off = register(sections);
      card = typeof off === "function" ? off : () => off?.dispose?.();
    }
    placeCard();
  }
  // Buzz keeps one order per community and account, known once it has connected there.
  function placeCard() { if (card) placeWorkspaceCardFirst(ctx.relay?.snapshot?.()?.scope); }
  const off = scope.subscribe(syncCard), offPlace = ctx.relay?.subscribe?.(placeCard);
  const dispose = () => { disposed = true; besideSeq += 1; off(); offPlace?.(); offNavigation?.(); offFocus?.(); offSession(); offQueue?.(); queueSubscribers.clear(); scope.dispose(); card?.(); };
  try { syncCard(); } catch (error) { dispose(); throw error; }
  ctx.effect(() => dispose);
  /** What opens a job of this business, or null where this person has no Jobs to open here. Beside the
   * conversation on screen when there is one, so a reader never loses the chat; otherwise its page. */
  function jobOpener(businessId, jobId) {
    const s = scope.snapshot();
    if (!jobId || !nav || !scope.valid(s) || !workspaceCanSee(s.account, businessId)) return null;
    const here = s.current?.businessId === businessId;
    // Reviews list every business; the job is in its own. Offered only where this community can show that business.
    const other = here ? null : s.choices?.find((b) => b.businessId === businessId);
    if (!here && !other) return null;
    return async () => {
      if (!scope.valid(s) || editing(s)) return;
      if (other) { scope.choose(s, other); void navigate(target("jobs", { job: jobId, business: businessId })); return; }
      const dest = target("jobs", { job: jobId, business: businessId });
      const screen = nav.snapshot?.()?.entry?.target;
      // Push a page over a linked review group. Replacing the panel here
      // would erase the return address along with its selected decisions.
      if ((screen?.kind !== "conversation" || reviewLocator(screen.detail?.target)?.only || !await beside(screen, dest.route.params)) && scope.valid(s)) void navigate(dest);
    };
  }
  /** Opens a link in Buzz's right column, beside the conversation it was clicked in; `open` is the host's own opener,
   * for when there is no conversation to put it beside. */
  async function openBeside(url, open) {
    if (editing(scope.snapshot())) return;
    if (!await beside(null, null, url)) open?.();
  }
  return { ...scope, dispose, syncCard, jobOpener, openBeside, Launcher };
}
