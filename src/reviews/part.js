// ---- Reviews: what it gives Buzz -----------------------------------------------
// The dock page (Activity's list and preview), the side panel, the message
// card, key commands and OS notifications. Started in its own scope
// (reviewsSlot), so a fault here is reported in Settings and never stops the
// MCP connection or the agent tools.

/** Services Reviews needs. The rest (navigation, shortcuts, notifications)
 * it reads with ctx.reflect.get and uses when Buzz has them:
 * Buzz has no optional inject. */
const REVIEWS_INJECT = Object.freeze(["react", "pages", "panels", "conversation"]);
const REVIEWS_PAGE = "reviews";
/** Keep a stack of reports folded without collapsing a decision beside them. */
const INLINE_REPORT_COLLAPSE_THRESHOLD = 3;
/** How long a message's decisions wait for each other before the ones that are in show as a group. */
const REVIEW_GROUP_WAIT_MS = 1500;
/** The page's route: { business?, asset?, item?, v? } (a sidebar row, a notification, a link: `v` is the version it names). */
const REVIEWS_ROUTE = Object.freeze({ version: 1, validate: (params) => !!params && typeof params === "object" && !Array.isArray(params)
  && Object.entries(params).every(([key, value]) => ["business", "asset", "item", "v"].includes(key) && typeof value === "string" && value.length <= 200) });
const REVIEW_URL_PATTERN = /https:\/\/app\.black4\.ai\/r\/[A-Za-z0-9_-]+(?:\?[^\s<>()\[\]"'`]*)?/g;
/** Every `/r/...` review link in a message's text, in order, once each (including `card=0` references). */
function reviewLinksIn(text) {
  const out = [];
  for (const match of String(text ?? "").matchAll(REVIEW_URL_PATTERN)) {
    const url = reviewUrl(match[0].replace(/[.,;:!?]+$/, ""));
    if (url && !out.includes(url)) out.push(url);
  }
  return out;
}

/** Every `/r/...` review link renders an inline card unless it explicitly opts out with `card=0`. */
function reviewCardLink(target) {
  const safe = reviewUrl(target);
  if (!safe) return null;
  const url = new URL(safe);
  return url.pathname.startsWith("/r/") && url.searchParams.get("card") !== "0" ? safe : null;
}

/** Review links that render inline cards, in message order, once each (all `/r/...` links except `card=0`).
 * From up to 12 reviews, each read once; every decision linked in those is kept, so none is left out unsaid. */
function reviewCardLinksIn(text) {
  const reviews = new Set();
  return reviewLinksIn(text).filter((url) => {
    if (!reviewCardLink(url)) return false;
    const { pathname } = new URL(url);
    if (reviews.size < 12) reviews.add(pathname);
    return reviews.has(pathname);
  });
}

/** One link for each decision. A review sent twice, or its old version beside the new, is one thing to decide: the newest
 * link stands where the first one was. `idOf`: the decision a link opens, once it is known. */
function reviewOncePerDecision(urls, idOf = () => null) {
  const kept = new Map();
  for (const url of urls) {
    const { assetId, itemKey, version = 0 } = reviewLocator(url) ?? {}, id = idOf(url) ?? `${assetId}|${itemKey ?? ""}`, held = kept.get(id);
    if (!held || version > held.version) kept.set(id, { url, version });
  }
  return [...kept.values()].map((entry) => entry.url);
}

/** Where the next and previous item are, in queue order, from `entry`. */
function reviewStep(order, entry, remembered = 0) {
  const at = order.findIndex((candidate) => candidate.assetId === entry?.assetId && (!entry?.itemKey || candidate.key === entry.itemKey)
    && (!entry?.businessId || candidate.businessId === entry.businessId));
  // A decided item leaves the queue: the item that followed it now sits in its place.
  const index = at >= 0 ? at : Math.min(remembered, order.length);
  return {
    index: at >= 0 ? at : index,
    found: at >= 0,
    next: at >= 0 ? order[at + 1] ?? null : order[index] ?? null,
    previous: at >= 0 ? order[at - 1] ?? null : order[index - 1] ?? null,
  };
}

/** New things worth an OS notification, against what was seen before.
 * When assignee metadata is present, skips items assigned to another teammate
 * and prioritizes reviews assigned to the current user ahead of unassigned ones. */
function reviewNews(queue, seen) {
  const waiting = reviewOrder(queue)
    .filter((entry) => !seen.waiting.has(entry.id) && reviewNotifyRelevant(entry))
    .sort((a, b) => Number(b.assignedToMe === true) - Number(a.assignedToMe === true));
  const blocked = (queue?.blocked ?? []).filter((entry) => !seen.blocked.has(entry.decisionId) && reviewNotifyRelevant(entry));
  return { waiting, blocked };
}

function reviewsPart(ctx, bridge, services = {}) {
  const React = ctx.react;
  const h = React.createElement;
  const ui = buzzUi(React);
  const store = reviewData(bridge.call, bridge.timing ?? {});
  // A decision saved here wakes the agent that posted the review (its own thread).
  const service = (name) => () => { try { return ctx[name]; } catch { return undefined; } };
  const waker = reviewWaker({
    agents: services.agents ?? service("agents"),
    relay: services.relay ?? service("relay"),
    hosted: services.hosted ?? bridge.hosted,
    openReview: locator => store.open(locator, { fresh: true }),
    report: bridge.reportWake,
    storage: bridge.storage,
    // Decisions the person could still take now: the ones in the list they have open, without one saved already.
    moreToDecide: () => !store.queue || reviewShown(store.queue, { businessId: view.filter, assignee: view.assignee }).some((entry) => store.receipt(entry.id)?.state !== "saved"),
    ...(bridge.wakeTiming ?? {}),
  });
  const offDecided = store.onDecided((saved) => waker.decided(saved));
  const closing = () => { store.flush(); waker.flush(); };
  globalThis.window?.addEventListener?.("pagehide", closing);
  // The server takes a dozen requests at once. In a browser tab, with more decisions than that still here, the browser asks before it closes.
  const leaving = (event) => { if (store.unsent() > 10 && inBrowserTab(relayNow()?.origin)) event.preventDefault(); };
  globalThis.window?.addEventListener?.("beforeunload", leaving);
  // A decision made on another device reaches this copy through the server's feed, read on the badge's poll.
  const feed = reviewDecisionFeed({ call: (name, args) => bridge.call(name, args), waker, storage: bridge.storage });
  /** A service Buzz may not have: undefined when it is missing. */
  const optional = (name) => { try { return ctx.reflect?.get?.(name) ?? undefined; } catch { return undefined; } };
  const pluginId = ctx.pluginOwner?.id ?? "ai.black4";
  const pageTarget = (params) => ({ version: 1, kind: "page", pluginId, pageId: REVIEWS_PAGE, ...(params && Object.keys(params).length ? { route: { version: 1, params } } : {}) });
  // Business names list_businesses gave, for a business with nothing waiting (the queue names only those with work).
  const businessNames = new Map();
  const jobs = reviewJobs(bridge.call);
  const jobDetails = reviewJobDetails(bridge.call);
  const problems = reviewProblems({ jobs, jobDetails });
  const relayNow = () => { try { return (services.relay ?? service("relay"))()?.snapshot?.() ?? null; } catch { return null; } };
  /** Opens one of a job's conversations with the review kept beside it; null where this Buzz can't open it. */
  const openTalk = (thread, { assetId, itemKey }) => {
    const nav = optional("navigation"), relay = relayNow();
    if (typeof nav?.open !== "function" || !relay?.viewer || !relay.origin || !thread?.channelId || !thread.messageId) return null;
    const target = `https://app.black4.ai/r/${encodeURIComponent(assetId)}?item=${encodeURIComponent(itemKey)}`;
    return () => void Promise.resolve(nav.open({ version: 1, kind: "conversation", channelId: thread.channelId, scope: { viewer: relay.viewer, communityOrigin: relay.origin },
      inline: thread.messageId, detail: { target, rootId: thread.messageId } })).catch(() => {});
  };
  const carry = reviewCarry(bridge.call);
  const { Carrier } = reviewCarryScreens(React, carry, { ui, onHanded: () => bridge.queue.refresh() });
  const copyLink = async (url) => {
    if (!url) return false;
    try {
      const write = globalThis.navigator?.clipboard?.writeText;
      if (typeof write !== "function") return false;
      await write.call(globalThis.navigator.clipboard, url);
      try { optional("toast")?.({ message: "Review link copied" }); } catch {}
      return true;
    } catch { return false; }
  };
  const canMarkReport = (account, businessId) => (hasServerScreens(account) ? workspaceCan(account, businessId, "work:request") : account?.kind === "staff");
  const screens = reviewScreens(React, store, { jobs, jobDetails, problems, openTalk, copyLink, session: () => relayNow()?.session ?? null, viewer: () => relayNow()?.viewer ?? null, outside: () => inBrowserTab(relayNow()?.origin), Carrier, openJob: bridge.openJob, use: bridge.use, SignInPrompt: bridge.SignInPrompt, browser: bridge.browser, openThread: bridge.openThread, profile: bridge.profile,
    businessName: (id) => businessNames.get(id), canMarkReport });
  const { ReviewItem, InlineReviewCard, QueueList, QueueFilters, QueueLanes, useStore, useConnection, NotConnected, decideTogether } = screens;
  // What was decided and what was set aside, for the business on screen.
  const past = reviewPast(bridge.call);
  const { usePast, PastFilters, PastList } = reviewPastScreens(React, past, { ui, rowTile: screens.rowTile });
  const offPast = [store.onDecided(() => past.stale()), store.onShelf(({ assetId, shelved }) => {
    if (shelved) return past.stale();
    past.unshelved(assetId);
    void bridge.queue.refresh();
  })];
  const refresh = () => { past.stale(); return bridge.queue.refresh(); };
  const useRemoval = reviewRemoval(React, store, { ui, refresh });
  /** Not finished as a surface shows it, with the boxes and bar to take work off it. */
  const useFollowUps = (work, queue, businessId, assignee, onRemoved, search = "") => {
    const { stuck, open, total } = reviewFollowUps(work.queue ?? queue, { businessId, goal: work.goal, assignee, search });
    return { total, removal: useRemoval([...stuck.entries, ...open.entries], { onRemoved }) };
  };
  const laneOf = (value) => (value === "follow" || reviewIsPast(value) ? value : "decide");
  const disposers = [];
  const own = (dispose) => { if (typeof dispose === "function") disposers.push(dispose); else if (dispose?.dispose) disposers.push(() => dispose.dispose()); };

  // ---- who is signed in, and Sign out, where Reviews shows ---------------------
  // Signing out lived only in Settings → Black 4 (Joey, 2026-11-28: "extremely hard to sign out of"):
  // every Reviews header carries it. `wide`: the page, with room for the address. `embedded`: a narrow header, where it
  // waits in More beside Refresh. Outside Buzz the page around these screens has it.
  function accountActions(link, wide, embedded = false) {
    // Connected, or signed in but asked to approve again (idle): either way there is a sign-in to end.
    if (!bridge.signOut || (link.status !== "connected" && link.status !== "idle")) return [];
    if (inBrowserTab(relayNow()?.origin)) return [];
    const email = link.account?.email ?? "";
    if (embedded) return [h(ui.Menu, { key: "account", variant: "ghost", label: "More",
      items: [{ label: "Refresh", onSelect: refresh }, { label: email ? `Sign out of ${email}` : "Sign out of Black 4", onSelect: () => bridge.signOut() }] })];
    return [
      wide && email ? h(React.Fragment, { key: "account" }, ui.Value(email)) : null,
      h(ui.Button, { key: "sign-out", size: "sm", variant: "outline", shape: "capsule", title: email ? `Sign out of Black 4 (${email})` : "Sign out of Black 4", onClick: () => bridge.signOut() }, "Sign out"),
    ].filter(Boolean);
  }

  // ---- what the page shows: shared with the sidebar and notifications ----------
  // `goals`, `jobs` and `labels`: the one chosen per business ("" for all of them), for the session.
  // `focus`: with a decision open, the list hides so the work takes the whole width.
  // Off on a plain visit (the queue shows); on when a link opens one decision (Full view, a sidebar row, a notification).
  const assigneeChoice = bridge.assignee ?? reviewAssigneeChoice(bridge.storage);
  let view = { filter: null, entry: null, goals: {}, areas: {}, jobs: {}, labels: {}, assignee: assigneeChoice.get(), focus: false, past: REVIEW_PAST_START };
  const viewListeners = new Set();
  const setView = (patch) => {
    view = { ...view, ...patch };
    if (patch.assignee) assigneeChoice.set(patch.assignee);
    for (const listener of [...viewListeners]) listener();
  };
  /** What a person works through with this business filter (null: every
   * business): what the Goal, Job and Label menus offer, the ones in force and
   * the order of what they show. Next, previous, bulk approve and the counts all use it. */
  // The server filters and counts (the queue is capped): one answer for the
  // business, one for what is chosen. Until that one arrives, what is loaded is
  // narrowed by each review's own goals; a job or label waits for its answer,
  // so a list never shows (or approves) work from outside it.
  const worked = (businessId, assignee = view.assignee, only = null, linked = null, search = "") => {
    // Named reviews are the whole list: no menu narrows them, and the business's queue never stands in for them.
    // Of those, only the decisions the message linked (`linked`).
    if (only) {
      const scope = { only }, queue = reviewPickedQueue(store.scopedQueue(scope), linked), error = queue ? null : store.scopedError(scope);
      return { choices: { goals: null, areas: null, jobs: null, labels: null }, goal: REVIEW_ALL_GOALS, area: REVIEW_ANY, job: REVIEW_ANY, label: REVIEW_ANY, scope, queue, waiting: !queue, error, exact: !!queue,
        order: queue ? reviewShown(queue) : [] };
    }
    const base = businessId ? store.scopedQueue({ businessId }) : store.queue;
    const at = businessId ?? "";
    const all = { goals: reviewGoalChoices(base), areas: reviewAreaChoices(base), jobs: reviewNamedChoices(base?.jobs), labels: base?.total ? reviewNamedChoices(base.labels, { none: true }) : [] };
    const goal = reviewGoalNow(all.goals, view.goals[at]);
    const area = reviewNamedNow(all.areas, view.areas[at]);
    const job = reviewNamedNow(all.jobs, view.jobs[at]);
    const label = reviewNamedNow(all.labels, view.labels[at]);
    const named = area !== REVIEW_ANY || job !== REVIEW_ANY || label !== REVIEW_ANY;
    const scope = { businessId, goal, area, job, label };
    const exact = !named && goal === REVIEW_ALL_GOALS ? base : store.scopedQueue(scope);
    const now = exact && exact !== base ? exact : null;
    const choices = {
      // With no goal anywhere there is nothing to choose between.
      goals: all.goals.goals.length ? reviewMenuChoices(reviewGoalOptions(all.goals), now && reviewGoalOptions(reviewGoalChoices(now)), goal) : null,
      areas: reviewMenuChoices(all.areas, now && reviewAreaChoices(now), area),
      jobs: reviewMenuChoices(all.jobs, now && reviewNamedChoices(now.jobs), job),
      labels: reviewMenuChoices(all.labels, now && reviewNamedChoices(now.labels, { none: true }), label),
    };
    const waiting = named && !exact;
    const queue = waiting ? null : exact ?? base ?? (businessId ? store.queue : null);
    return { choices, goal, area, job, label, scope, queue, waiting, error: waiting ? store.scopedError(scope) : null, exact: !!exact, order: queue ? reviewShown(queue, { businessId, goal, assignee, search }) : [] };
  };
  /** Asks for the answers `worked` reads, while a surface shows them. */
  const useWorked = (businessId, connected, assignee = view.assignee, only = null, linked = null, search = "") => {
    const work = worked(businessId, assignee, only, linked, search);
    React.useEffect(() => {
      if (!connected) return;
      if (only) { store.readScoped(work.scope).catch(() => {}); return; }
      if (businessId && !store.scopedQueue({ businessId })) store.readScoped({ businessId }).catch(() => {});
      if (work.goal !== REVIEW_ALL_GOALS || work.area !== REVIEW_ANY || work.job !== REVIEW_ANY || work.label !== REVIEW_ANY) store.readScoped(work.scope).catch(() => {});
    }, [businessId ?? "", work.goal, work.area, work.job, work.label, connected, only?.join(",") ?? ""]);
    return work;
  };
  /** Chooses a goal, area, job or label (`kind`: "goals", "areas", "jobs" or "labels") for one business. */
  const choose = (kind, businessId, id) => setView({ [kind]: { ...view[kind], [businessId ?? ""]: id } });
  /** What the menus need, the same for the page and the side panel. `change(kind)`: the handler for one menu. */
  const menusOf = (work, change) => ({ goal: work.goal, goals: work.choices.goals, onGoal: change("goals"), area: work.area, areas: work.choices.areas, onArea: change("areas"),
    job: work.job, jobs: work.choices.jobs, onJob: change("jobs"), label: work.label, labels: work.choices.labels, onLabel: change("labels") });
  /** Where the list goes while a job's or label's answer is on its way, or didn't arrive. */
  const narrowing = (work) => (!work.waiting ? null : work.error
    ? h(ui.Failure, { message: "Could not load decisions.", retry: () => store.readScoped(work.scope).catch(() => {}), retryLabel: "Try again" })
    : h(ui.Skeleton, { layout: "list" }));
  const useView = () => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => { const listener = () => setTick((n) => n + 1); viewListeners.add(listener); return () => viewListeners.delete(listener); }, []);
    return view;
  };

  // ---- key commands: only while a Reviews surface is shown and focused ---------
  let commands = null; // the item on screen: { approve, undo }
  let surface = null; // { next, previous, changes } of the focused surface
  let surfaceFocused = false;
  const focusIn = () => { surfaceFocused = true; };
  const focusOut = (event) => { if (!event?.currentTarget?.contains?.(event.relatedTarget)) surfaceFocused = false; };
  const onCommand = (value) => { commands = value; return () => { if (commands === value) commands = null; }; };
  const typing = () => {
    const active = globalThis.document?.activeElement;
    return !!active && (/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName) || active.isContentEditable);
  };

  /** Next, previous and the position for `entry`, in what the filters show.
   * On the Follow-up list (`lane: "follow"`) an item there steps through that
   * list; a decision left open still steps to the next decision. `after(review, item)`: what opens the decision a saved
   * one moves on to by itself, null when its review and job have none left. */
  function useStepping(entry, setEntry, businessId = null, assignee = view.assignee, lane = "decide", only = null, pastEntries = [], linked = null, search = "") {
    useStore();
    const work = worked(businessId, assignee, only, linked, search);
    const follow = lane === "follow" ? reviewFollowUps(work.queue, { businessId, goal: work.goal, assignee, search }) : null;
    // Follow-up and the past lists step through themselves.
    const laneOrder = follow ? [...follow.stuck.entries, ...follow.open.entries] : reviewIsPast(lane) ? pastEntries : [];
    const order = entry && reviewStep(laneOrder, entry).found ? laneOrder : work.order;
    const remembered = React.useRef(0);
    const step = reviewStep(order, entry, remembered.current);
    if (step.found) remembered.current = step.index;
    const go = (target) => target ? () => setEntry({ businessId: target.businessId, assetId: target.assetId, itemKey: target.key }) : null;
    const upcoming = step.next ? { businessId: step.next.businessId, assetId: step.next.assetId, itemKey: step.next.key } : null;
    // Out of as many as the tab counts: the server lists only the first of a long queue.
    const total = order === work.order && !String(search).trim() && assignee === REVIEW_ASSIGNEE_ALL && work.exact ? Math.max(work.queue?.total ?? 0, order.length) : order.length;
    const after = (review, item) => {
      const target = reviewAfter(review, item, work.order, { jobOf: problems.jobOf, listed: !!only || assignee === REVIEW_ASSIGNEE_MINE || work.goal !== REVIEW_ALL_GOALS || work.job !== REVIEW_ANY || work.label !== REVIEW_ANY,
        done: (id) => ["pending", "sending", "saved"].includes(store.receipt(id)?.state) });
      return target ? () => setEntry(target) : null;
    };
    // Whatever still waits, when asked for: the next one, else the first (the last in the list was decided before the others).
    const rest = go(step.next ?? work.order.find((candidate) => candidate.assetId !== entry?.assetId || candidate.key !== entry?.itemKey));
    return { position: step.found ? step.index + 1 : 0, total, next: go(step.next), previous: go(step.previous), upcoming, after, rest };
  }

  /** Reads the open problems behind `entries` while a surface shows them. */
  function useProblems(entries, connected) {
    const [, setTick] = React.useState(0), wanted = entries.map((entry) => entry.id).join(" ");
    // One being read again, here or by an open decision, is waited for too.
    const checking = entries.some((entry) => problems.standing(entry) === "checking");
    React.useEffect(() => {
      let live = true;
      if (connected && entries.length) void problems.read(entries, () => { if (live) setTick((n) => n + 1); });
      return () => { live = false; };
    }, [wanted, connected, checking]);
  }

  /** A queue read on demand, for surfaces opened before the badge's first read. */
  function useQueue() {
    useStore();
    const link = useConnection();
    const [error, setError] = React.useState(null);
    React.useEffect(() => {
      if (link.status !== "connected" || store.queue) return;
      store.readQueue().then(() => setError(null), (reason) => setError(reason));
    }, [link.status]);
    return { link, queue: link.status === "connected" ? store.queue : null, error, retry: () => store.readQueue().then(() => setError(null), setError) };
  }

  /** Deciding several at once, the same in the page and the side panel: what is picked, Approve N and Reject N (one
   * reason for all), their countdown and Undo. `bar` takes the place of the open item's own decision bar: one Approve
   * on screen, never two. `clear` drops the picks, as any change of what is listed does.
   * `linked`: the only decisions Select all may take, and of those only the ones whose job is known to have no open problem. `byHand(entry)`: one Select all never takes. `nameOf(entries)`: what the bar calls the
   * picked ones, on a card whose boxes are right above it (so no Clear). `open`: the decision on screen. Manual picks may be rejected together. Approval requires every job to be clear. */
  function usePicks(order, connected, { all = false, linked = null, open = null, visit = null, byHand = () => false, nameOf = null } = {}) {
    const [picked, setPicked] = React.useState(() => visit?.picked ?? new Map()); // id -> the version that was on screen when it was picked
    // { ids, refused, preparing, verdict } for the last Approve N or Reject N: its countdown and what it couldn't do.
    const [bulk, setBulk] = React.useState(null);
    // Reject N asks why first: one reason, sent with each.
    const [bulkReject, setBulkReject] = React.useState(null); // null, or the reason typed so far
    // Moves on with anything the person does here, so an Approve N still reading its reviews never lands after they changed their mind.
    const turn = React.useRef({ n: 0, at: null }), at = `${open?.assetId ?? ""}|${open?.itemKey ?? open?.key ?? ""}`;
    if (turn.current.at !== at) turn.current = { n: turn.current.n + 1, at };
    const moved = () => { turn.current.n += 1; };
    React.useEffect(() => () => { turn.current.n += 1; }, []);
    const clear = () => { moved(); setPicked(new Map()); setBulkReject(null); };
    // Picks that left the queue (decided) drop out of the selection, and so does one whose newer version came in.
    const live = new Set([...picked].filter(([id, version]) => order.some((entry) => entry.id === id && entry.version === version)).map(([id]) => id));
    const chosen = order.filter((entry) => live.has(entry.id));
    useProblems(all ? order : chosen, connected);
    const named = order.filter((entry) => reviewIsPicked(linked, entry) && !byHand(entry)), of = (standing) => named.filter((entry) => problems.standing(entry) === standing);
    const sound = of("clear"), checking = of("checking").length;
    const left = { blocked: of("blocked").length, unknown: of("unknown").length, unnamed: order.length - named.length };
    // In a list left open, what it says is clear is read again before it is taken or approved.
    const [, redraw] = React.useState(0), ready = (entries) => problems.fresh(entries, () => redraw((n) => n + 1));
    const pickAll = () => { if (!ready(sound)) return; moved(); setPicked((now) => new Map([...now, ...sound.map((entry) => [entry.id, entry.version])])); };
    const every = { ready: !checking && sound.some((entry) => !live.has(entry.id)), checking: checking > 0, left };
    const pick = (id, value) => { moved(); setPicked((now) => { const next = new Map(now), entry = order.find((one) => one.id === id); if (value && entry) next.set(id, entry.version); else next.delete(id); return next; }); };
    const pending = (bulk?.ids ?? []).map((id) => store.receipt(id)).filter((receipt) => receipt?.state === "pending");
    const [, tick] = React.useState(0);
    React.useEffect(() => {
      if (!pending.length) return undefined;
      const timer = setInterval(() => tick((n) => n + 1), 250);
      return () => clearInterval(timer);
    }, [pending.length > 0]);
    const decideAll = async (verdict, feedback = "") => {
      const ids = new Set(live);
      setBulk({ ids: [], refused: [], preparing: verdict, verdict });
      moved();
      const mine = turn.current.n, done = await decideTogether(ids, order, verdict, feedback, () => turn.current.n === mine);
      if (!done) { setBulk(null); return; }
      const { proposed, refused, changed } = done;
      clear();
      setBulk({ ids: proposed, refused: [...refused, ...changed], changed, preparing: false, verdict });
    };
    const undoAll = () => { for (const receipt of pending) store.undo(receipt.id); };
    const words = bulk?.verdict === "rejected" ? { doing: "Rejecting", done: "rejected" } : { doing: "Approving", done: "approved" };
    const notes = new Map((bulk?.refused ?? []).map((id) => [id, bulk.changed?.includes(id) ? "Changed since you picked it: open it to read the new version" : `Can't be ${words.done} here: open it to see why`]));
    // Keep rejection available, but never silently approve a subset of the selection.
    const taking = pending.length ? order.filter((entry) => pending.some((receipt) => receipt.id === entry.id)) : chosen;
    const wrong = taking.filter((entry) => problems.standing(entry) === "blocked"), unread = taking.filter((entry) => problems.standing(entry) === "unknown").length;
    const unchecked = chosen.some((entry) => problems.standing(entry) === "checking");
    const unsafe = wrong.length + unread;
    const removeUnsafe = () => {
      moved();
      setPicked(new Map(chosen.filter(entry => problems.standing(entry) === "clear").map(entry => [entry.id, entry.version])));
    };
    const notice = unsafe ? h(ui.Stack, { gap: 2 },
      ...wrong.slice(0, 1).map((entry) => h(ui.Caution, { key: entry.id, eyebrow: `Open problem · ${entry.title}`, text: problems.problem(entry).text })),
      wrong.length > 1 ? ui.Line(`${wrong.length - 1} more of these have an open problem.`) : null,
      unread ? ui.Caption(`${unread} of these couldn't be checked for open problems.`) : null,
      !pending.length ? ui.Caption("Review these individually before approving.") : null,
      !pending.length && unsafe < live.size && !unchecked ? h(ui.Actions, null,
        h(ui.Button, { size: "sm", variant: "outline", onClick: removeUnsafe }, `Deselect ${unsafe} to review separately`)) : null) : null;
    let bulkBar = null;
    if (pending.length) {
      bulkBar = h(ui.DecisionBar, { notice, status: ui.Status(`${words.doing} ${pending.length} in ${Math.max(1, Math.ceil((Math.min(...pending.map((receipt) => receipt.deadline)) - Date.now()) / 1000))} s`) },
        h(ui.Button, { key: "undo", variant: "outline", autoFocus: true, onClick: undoAll }, "Undo"));
    } else if (bulk?.refused?.length && !live.size) {
      bulkBar = h(ui.DecisionBar, { status: ui.Line(`${bulk.refused.length} couldn't be ${words.done} here.`) },
        h(ui.Button, { key: "dismiss", variant: "ghost", onClick: () => setBulk(null) }, "Dismiss"));
    } else if (live.size && bulkReject !== null) {
      const send = () => { if (bulkReject.trim()) void decideAll("rejected", bulkReject); };
      bulkBar = h(ui.DecisionBar, { stacked: true },
        h(ui.TextField, { key: "why", label: live.size === 1 ? "Why reject it?" : `Why reject these ${live.size}?`, value: bulkReject, onChange: setBulkReject, rows: 3, maxLength: 8000, autoFocus: true,
          onKeyDown: (event) => { if (event.key === "Escape") { event.stopPropagation(); setBulkReject(null); } else if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) send(); } }),
        h(ui.Actions, { key: "actions" },
          h(ui.Button, { key: "send", variant: "destructive", disabled: !bulkReject.trim(), loading: bulk?.preparing === "rejected", onClick: send }, `Reject ${live.size}`),
          h(ui.Button, { key: "cancel", variant: "outline", onClick: () => setBulkReject(null) }, "Cancel")));
    } else if (live.size) {
      bulkBar = h(ui.DecisionBar, { status: ui.Strong(nameOf ? nameOf(chosen) : live.size === 1 ? `Selected · ${chosen[0].title}` : `${live.size} selected`), notice, onReach: () => ready(chosen) },
        h(ui.Actions, null,
          h(ui.Button, { key: "approve", variant: "prominent", shape: "capsule", disabled: !!unsafe, loading: bulk?.preparing === "approved" || unchecked, title: unchecked ? "Checking their jobs for open problems" : undefined, onClick: () => { if (ready(chosen) && chosen.every(entry => problems.standing(entry) === "clear")) void decideAll("approved"); } }, `Approve ${live.size}`),
          h(ui.Button, { key: "reject", variant: "outline", shape: "capsule", onClick: () => { moved(); setBulkReject(""); } }, `Reject ${live.size}`),
          nameOf ? null : h(ui.Button, { key: "clear", variant: "ghost", shape: "capsule", onClick: clear }, "Clear")));
    }
    React.useEffect(() => {
      if (visit) visit.picked = picked;
    }, [picked, visit]);
    return { live, pick, pickAll, every, notes, pending: !!pending.length, undoing: new Set(pending.map((receipt) => receipt.id)), bar: bulkBar, clear, editing: !!bulkReject?.trim() };
  }

  // ---- the dock page: the list beside the item, as Activity -------------------
  // Move only the visible review between the page and panel. Never carry
  // a standalone review into a different business or put its contents in a URL.
  function useReviewRoute(registerCommands, businessId, entry, lane, editing) {
    React.useEffect(() => {
      if (!registerCommands) return;
      const params = lane === "decide" ? {} : { lane };
      if (entry?.assetId && (!businessId || entry.businessId === businessId)) {
        params.asset = entry.assetId;
        if (entry.itemKey) params.item = entry.itemKey;
        if (entry.kind === "review" && entry.version) params.v = String(entry.version);
      }
      registerCommands({ editing, getParams: () => params });
      return () => registerCommands(null);
    }, [registerCommands, businessId, entry?.businessId, entry?.assetId, entry?.itemKey, entry?.version, lane, editing]);
  }

  // Where each list was scrolled to, for coming back from a job, a conversation or a wide view.
  const places = {};
  const placeOf = (key) => (places[key] ??= { top: 0 });
  const readings = {};
  const readingOf = (key) => (readings[key] ??= {});
  // The decision open in each business's own Reviews, so Back from its job or a conversation returns to it.
  const lastOpen = new Map();
  // A history visit owns its selection. Two visits to the same link can be on different decisions.
  const selections = new Map();
  const stillWaiting = (entry) => entry && reviewOrder(store.scopedQueue({ businessId: entry.businessId })).some((row) => row.assetId === entry.assetId && row.key === entry.itemKey) ? entry : null;
  function ReviewsPage({ navigation: pageNavigation, reviewVisit, workspaceBusiness, params: workspaceParams, registerCommands } = {}) {
    const { link, queue: fullQueue, error, retry } = useQueue();
    const shared = useView();
    const locked = workspaceBusiness?.businessId;
    const queue = locked ? store.scopedQueue({ businessId: locked }) : fullQueue;
    const params = locked ? workspaceParams : pageNavigation?.target?.route?.params;
    const visitId = locked ? reviewVisit : pageNavigation?.entryId;
    const visitKey = visitId && params?.asset
      ? JSON.stringify([visitId, locked, params.business, params.asset, params.item]) : null;
    const linkedEntry = () => selections.get(visitKey) ?? { businessId: locked ?? params.business, assetId: params.asset, itemKey: params.item, ...reviewLinkedAt(params.v) };
    const [local, setLocal] = React.useState(() => workspaceParams?.asset ? linkedEntry() : stillWaiting(lastOpen.get(locked)));
    if (locked && local) lastOpen.set(locked, local);
    // Inside a business too: a link to one decision, or Full view from the panel, opens it across the whole page.
    const [wide, setWide] = React.useState(!!workspaceParams?.asset);
    const setFocus = (focus) => (locked ? setWide(focus) : setView({ focus }));
    const current = locked ? { ...shared, filter: locked, entry: local, focus: !!local && wide } : shared;
    // Opened from a sidebar row or a notification: its business, or its item.
    React.useEffect(() => {
      if (locked || !params || typeof params !== "object") return;
      const entry = params.asset ? linkedEntry() : view.entry;
      setView({ filter: selections.has(visitKey) ? entry.businessId : params.business ?? null, entry,
        ...(params.asset ? { focus: true } : {}) });
    }, [pageNavigation?.entryId, visitKey]);
    // To decide or Follow-up. Switching the list leaves the open item alone.
    const [lane, setLane] = React.useState(laneOf(workspaceParams?.lane));
    // Split shows the list first on a small screen. Auto-previewing the first
    // row must not hide the list, but explicitly opening that same row should.
    const [opened, setOpened] = React.useState(!!workspaceParams?.asset);
    const focused = !!current.entry && current.focus === true;
    const showing = !!current.entry && (opened || focused);
    const [unsaved, setUnsaved] = React.useState(false);
    const [search, setSearch] = React.useState("");
    React.useEffect(() => { if (link.status !== "connected") setSearch(""); }, [link.status]);
    React.useEffect(() => { setSearch(""); }, [locked]);
    const setEntry = (entry) => {
      if (visitKey) {
        selections.delete(visitKey);
        if (entry?.assetId) selections.set(visitKey, { businessId: entry.businessId, assetId: entry.assetId, itemKey: entry.itemKey });
        if (selections.size > 100) selections.delete(selections.keys().next().value);
      }
      if (locked) setLocal(entry);
      else setView({ entry });
    };
    // The first waiting item is open from the start: one less click per session.
    const work = useWorked(current.filter, link.status === "connected", current.assignee, null, null, search);
    const picks = usePicks(work.order, link.status === "connected", { open: current.entry });
    const { live, pick, notes, bar: bulkBar } = picks;
    useReviewRoute(registerCommands, locked, showing ? current.entry : null, lane, unsaved || picks.editing);
    const first = work.order[0];
    React.useEffect(() => {
      // Nothing open, or a customer chosen whose decisions aren't the one open.
      if (locked) {
        if (first && !local) setLocal({ businessId: first.businessId, assetId: first.assetId, itemKey: first.key });
        return;
      }
      const elsewhere = view.filter && view.entry && view.entry.businessId && view.entry.businessId !== view.filter;
      if (first && (!view.entry || elsewhere)) setEntry({ businessId: first.businessId, assetId: first.assetId, itemKey: first.key });
    }, [first?.id, current.filter]);
    const openEntry = entry => { setEntry(entry); setOpened(true); };
    const pastList = usePast(lane, current.filter, shared.past, link.status === "connected");
    const step = useStepping(current.entry, openEntry, current.filter, current.assignee, lane, null, pastList.entries, null, search);
    const toggleList = () => { setOpened(false); setFocus(!focused); };
    surface = { kind: "page", hasEntry: !!current.entry, toggleList, next: step.next, previous: step.previous };
    React.useEffect(() => () => { surface = null; surfaceFocused = false; }, []);
    // Work taken off Not finished closes if it was the one open.
    const { total: following, removal } = useFollowUps(work, queue, current.filter, current.assignee, (gone) => {
      if (gone.some((one) => one.assetId === current.entry?.assetId && one.key === current.entry.itemKey)) { setOpened(false); setEntry(null); }
    }, search);
    const order = work.order;
    const here = reviewStep(order, current.entry);
    // A new goal, job or label: its first decision opens, and picks from the old one drop.
    const onNarrow = (kind) => (id) => {
      choose(kind, current.filter, id);
      picks.clear();
      const next = worked(current.filter, current.assignee, null, null, search).order[0];
      setEntry(next ? { businessId: next.businessId, assetId: next.assetId, itemKey: next.key } : null);
    };
    const onAssignee = (assignee) => {
      picks.clear();
      const next = worked(current.filter, assignee, null, null, search).order[0];
      setView({ assignee });
      setEntry(next ? { businessId: next.businessId, assetId: next.assetId, itemKey: next.key } : null);
    };
    const onSearch = (next) => {
      picks.clear();
      removal.clear();
      setSearch(next);
    };
    const onFilter = locked ? null : (filter) => { picks.clear(); setView({ filter, entry: null }); };
    // Picks belong to the decisions on screen: they don't follow you to the other list.
    const onLane = (next) => { picks.clear(); removal.clear(); setLane(next); };
    const onFilters = (next) => setView({ past: next });
    const openPast = (entry) => openEntry({ businessId: entry.businessId, assetId: entry.assetId, itemKey: entry.key });
    let list;
    if (link.status !== "connected") list = h(NotConnected, { link });
    else if (pastList.on) list = h(PastList, { lane, pastList, filters: shared.past, onFilters, selected: current.entry, onOpen: openPast });
    else if (error && !queue) list = h(ui.Failure, { message: plain(error.message, 300), retry, retryLabel: "Try again" });
    else if (!queue && locked && store.scopedError({ businessId: locked })) list = h(ui.Failure, {
      message: "Could not load decisions.", retry: () => store.readScoped({ businessId: locked }).catch(() => {}) });
    else if (!queue) list = h(ui.Skeleton, { layout: "list" });
    else if (work.waiting) list = narrowing(work);
    else list = h(QueueList, { standing: problems.standing, queue: work.queue ?? queue, lane, onLane, onOpen: openEntry,
      selectedId: !current.entry ? null : lane === "follow" ? reviewItemId(current.entry.businessId, current.entry.assetId, current.entry.itemKey)
        : here.found ? order[here.index].id : null,
      picked: live, onPick: pick, notes, filter: current.filter, onFilter, ...menusOf(work, onNarrow), assignee: current.assignee, onAssignee, search, onSearch, filters: false, exact: work.exact, removal });
    // The Assignee, Customer, and Goal menus stay above the list while it scrolls.
    const searching = Boolean(search.trim());
    const waitingCount = !searching && current.assignee === REVIEW_ASSIGNEE_ALL && work.exact ? (work.queue?.total ?? order.length) : order.length;
    const listHeader = link.status === "connected" && queue
      ? h(ui.Stack, { gap: 2 },
        h(QueueLanes, { lane, onLane, waiting: waitingCount, follow: following, counting: work.waiting, past: !!current.filter }),
        pastList.on ? h(PastFilters, { lane, filters: shared.past, onFilters }) : h(QueueFilters, { queue: work.queue ?? queue, filter: current.filter, onFilter, counting: work.waiting, ...menusOf(work, onNarrow), assignee: current.assignee, onAssignee, search, onSearch, lane })) : null;
    // With nothing to open, the list says so once; this side stays quiet.
    const empty = pastList.on ? (pastList.entries.length ? h(ui.EmptyState, { glyph: lane === REVIEW_SHELVED ? "inbox" : "decisions", title: lane === REVIEW_SHELVED ? "Choose a shelved review" : "Choose a decision", frame: "none" }) : null)
      : lane === "follow" ? (following ? h(ui.EmptyState, { glyph: "clock", title: "Choose an item", description: "See what was approved and what's left to finish.", frame: "none" }) : null)
      : order.length ? h(ui.EmptyState, { glyph: "decisions", title: "Choose a decision", frame: "none" }) : null;
    const listToggle = current.entry ? h(ui.Button, { key: "list", size: "sm", variant: "outline", shape: "capsule", "aria-keyshortcuts": "L", "aria-pressed": !focused,
        onClick: toggleList }, focused ? (pastList.on ? "Show list" : `Show list (${lane === "follow" ? following : waitingCount})`) : "Hide list") : null;
    const detail = current.entry
      // With the list open, putting it away is what makes the work bigger; the open decision stays as it is.
      ? narrow => h(ReviewItem, { key: "item", embedded: !!locked, entry: current.entry, onFull: narrow || focused ? undefined : toggleList, reading: readingOf(current.filter ?? ""), step, onItem: (itemKey) => openEntry({ ...current.entry, itemKey }), onOpenReview: (target) => { setLane("decide"); openEntry(target); }, onCommand, onUnsaved: setUnsaved, bulkSelection: !!bulkBar,
        accountActions: !locked ? [] : narrow ? accountActions(link, true, true) : [listToggle, ...accountActions(link, true, true)],
        onBack: narrow ? () => { setOpened(false); setFocus(false); } : null })
      : link.status === "connected" && queue ? empty : null;
    const headerBadge = link.status === "connected" && queue && !work.waiting
      ? (waitingCount > 0
        ? h(ui.Chip, { label: `${waitingCount} waiting`, tone: "blue" })
        // Approved work still open: the list's own counts say so, and "All caught up" would not be true.
        // Nor when the team's decisions wait and none is this person's.
        : following || reviewShown(work.queue ?? queue, { businessId: current.filter, goal: work.goal }).length ? null : h(ui.Badge, { tone: "success" }, "All caught up"))
      : null;
    // Shortcuts are for the people who live in this page, not for a first visit.
    const listFooter = picks.pending ? null : lane === "follow" ? removal.bar : bulkBar ?? (!locked && link.status === "connected" && order.length && lane === "decide"
      ? ui.keyHint("J / K step · A approve · C changes")
      : null);
    // Inside a business the workspace header already says Reviews and whose: no second bar.
    return h(ui.Page, { label: "Reviews", fill: true, header: locked ? null : h(ui.PanelHeader, { title: "Reviews", glyph: "decisions", meta: headerBadge, actions: [
      listToggle,
      ...accountActions(link, true),
      h(ui.IconButton, { key: "refresh", label: "Refresh", glyph: "refresh", large: true, onClick: refresh }),
    ] }),
      onFocus: focusIn, onBlur: focusOut },
      h(ui.Split, { key: "split", place: placeOf(`${current.filter ?? ""}/${lane}`), label: { follow: "Approved work to follow up", decided: "Past decisions", shelved: "Shelved reviews" }[lane] ?? "Decisions waiting", list, listHeader, listFooter, detail, showing, collapsed: focused }),
      // Undo stays reachable even when a resize or focus mode hides the list.
      picks.pending ? bulkBar : null);
  }

  /** What Select all leaves for you to pick yourself, and why. Null: it takes everything. */
  const leftOut = ({ blocked, unknown, unnamed }) => {
    const why = [blocked ? `${blocked} with an open problem` : "", unknown ? `${unknown} that couldn't be checked for open problems` : "", unnamed ? `${unnamed} this message didn't link by itself` : ""].filter(Boolean);
    return why.length ? ui.Caption(`Select all leaves out ${why.join(", and ")}. Open ${blocked + unknown + unnamed === 1 ? "it" : "each"} to decide.`) : null;
  };

  // ---- the side panel: one item, stepping through the queue -------------------
  // The host unmounts the tab while a job is open. Only the very same
  // history entry may restore ticks, and usePicks checks their versions again.
  const groupVisits = new Map();
  function ReviewPanel(props) {
    const { target } = props;
    const entry = optional("navigation")?.snapshot?.()?.entry;
    const key = entry?.id && entry.target?.detail?.target === target && reviewLocator(target)?.only
      ? JSON.stringify([relayNow()?.viewer, relayNow()?.origin, entry.id, target]) : null;
    if (key && !groupVisits.has(key)) {
      groupVisits.set(key, { place: { top: 0 } });
      if (groupVisits.size > 50) groupVisits.delete(groupVisits.keys().next().value);
    }
    return h(ReviewPanelVisit, { ...props, key: key ?? target, visit: groupVisits.get(key) });
  }
  function ReviewPanelVisit({ target, workspaceBusiness, params, registerCommands, visit }) {
    const locator = reviewLocator(target);
    const [entry, setEntry] = React.useState(locator?.kind === "review" ? locator : null);
    // The queue opens where Reviews is (the open community's business), unless the link names one.
    const [chosen, setFilter] = React.useState(locator?.kind === "queue" && locator.businessId ? locator.businessId : view.filter);
    const filter = workspaceBusiness?.businessId ?? chosen;
    // A message with several reviews opens just those, until the person asks for everything.
    const [only, setOnly] = React.useState(locator?.only ?? null);
    const [linked, setLinked] = React.useState(locator?.picks ?? null);
    const [lane, setLane] = React.useState(laneOf(params?.lane));
    const [unsaved, setUnsaved] = React.useState(false);
    const [search, setSearch] = React.useState("");
    React.useEffect(() => {
      const next = reviewLocator(target);
      setEntry(next?.kind === "review" ? next : null);
      if (next?.kind === "queue") setFilter(next.businessId ?? view.filter);
      setOnly(next?.only ?? null);
      setLinked(next?.picks ?? null);
      setSearch("");
    }, [target]);
    const current = useView();
    const assignee = current.assignee;
    // Whose to start on, where the place that opens it says so (the card in an AI app).
    React.useEffect(() => { if (params?.assignee) setView({ assignee: params.assignee }); }, [params?.assignee]);
    // Opening another community moves the panel's queue with it.
    // Only a community the panel saw change: on mount, the link's business or the page's choice stands.
    const seenHost = React.useRef(current.community?.host);
    React.useEffect(() => {
      if (!current.community || current.community.host === seenHost.current) return;
      seenHost.current = current.community.host;
      setFilter(current.community.filter);
    }, [current.community?.host]);
    const { link, queue: fullQueue, error, retry } = useQueue();
    const queue = workspaceBusiness ? store.scopedQueue({ businessId: filter }) : fullQueue;
    const pastList = usePast(lane, only ? null : filter, current.past, link.status === "connected");
    const step = useStepping(entry, setEntry, filter, assignee, lane, only, pastList.entries, linked, search);
    const work = useWorked(filter, link.status === "connected", assignee, only, linked, search);
    const picks = usePicks(work.order, link.status === "connected", { all: !!only, linked, open: entry, visit });
    React.useEffect(() => { if (!visit) picks.clear(); }, [target, visit]); // what was picked from one message never carries into the next one's list
    useReviewRoute(registerCommands, workspaceBusiness?.businessId, entry, lane, unsaved || picks.editing);
    const { total: follow, removal } = useFollowUps(work, queue, filter, assignee, undefined, search);
    // What is picked belongs to the list on screen.
    const relist = (change) => (value) => { picks.clear(); removal.clear(); change(value); };
    const onLane = relist(setLane);
    const onNarrow = (kind) => relist((id) => choose(kind, filter, id));
    const onSearch = relist(setSearch);
    let body;
    // Opened from a chat card there is no workspace bar around this panel, so its full-page button is drawn here.
    const toFull = () => openFullView(target, null, { ...entry, businessId: entry.businessId ?? store.peek(entry)?.businessId }, { key: entry.itemKey });
    const widen = !workspaceBusiness && entry ? h(ui.IconButton, { key: "full-view", label: "Full view", glyph: "expand", large: true, disabled: unsaved, onClick: toFull }) : null;
    if (entry) body = h(ReviewItem, { embedded: !!workspaceBusiness, entry, step, onFull: unsaved ? undefined : toFull, onItem: (itemKey) => setEntry({ ...entry, itemKey }), onOpenReview: (target) => { setLane("decide"); setEntry(target); }, onBack: () => setEntry(null), onCommand, onUnsaved: setUnsaved, accountActions: [...accountActions(link, false, true), widen] });
    else {
      let list;
      if (link.status !== "connected") list = h(NotConnected, { link });
      else if (pastList.on) list = h(ui.Stack, { gap: 4 }, h(PastFilters, { lane, filters: current.past, onFilters: (next) => setView({ past: next }) }),
        h(PastList, { lane, pastList, filters: current.past, onFilters: (next) => setView({ past: next }), selected: entry,
          onOpen: (chosen) => setEntry({ businessId: chosen.businessId, assetId: chosen.assetId, itemKey: chosen.key }) }));
      else if (only) list = work.waiting ? narrowing(work) : h(QueueList, { standing: problems.standing, queue: work.queue, onOpen: setEntry, filters: false, picked: picks.live, onPick: picks.pick, notes: picks.notes });
      else if (error && !queue) list = h(ui.Failure, { message: plain(error.message, 300), retry, retryLabel: "Try again" });
      else if (!queue && workspaceBusiness && store.scopedError({ businessId: filter })) list = h(ui.Failure, {
        message: "Could not load decisions.", retry: () => store.readScoped({ businessId: filter }).catch(() => {}) });
      else if (!queue) list = h(ui.Skeleton, { layout: "list" });
      else if (work.waiting) list = h(ui.Stack, { gap: 4 }, h(QueueFilters, { queue, filter, onFilter: workspaceBusiness ? null : relist(setFilter), counting: true,
        ...menusOf(work, onNarrow), assignee, onAssignee: relist((next) => setView({ assignee: next })), search, onSearch, lane }), narrowing(work));
      else list = h(QueueList, { standing: problems.standing, queue: work.queue ?? queue, lane, onLane, onOpen: setEntry, filter, onFilter: workspaceBusiness ? null : relist(setFilter), ...menusOf(work, onNarrow), assignee, onAssignee: relist((next) => setView({ assignee: next })), search, onSearch, picked: picks.live, onPick: picks.pick, notes: picks.notes, exact: work.exact, removal });
      // The whole queue's total, else the server's total for what is shown.
      const searching = Boolean(search.trim());
      const waiting = !searching && (only || assignee === REVIEW_ASSIGNEE_ALL) && work.exact ? work.queue?.total : work.order.length;
      body = h(ui.Subview, { header: workspaceBusiness ? null : h(ui.PanelHeader, { title: "Reviews", glyph: "decisions",
        meta: waiting ? h(ui.Chip, { label: `${waiting} waiting`, tone: "blue" }) : null,
        actions: [accountActions(link, false, true)[0] ?? h(ui.IconButton, { key: "refresh", label: "Refresh", glyph: "refresh", large: true, onClick: refresh })] }), footer: lane === "decide" ? picks.bar : lane === "follow" ? removal.bar : null },
        h(ui.PanelBody, { place: visit?.place }, h(ui.Stack, { gap: 4 },
          only && link.status === "connected" ? h(ui.Actions, null, ui.Strong("From this message"),
            work.order.length > 1 && (picks.every.ready || picks.every.checking) ? h(ui.Button, { key: "every", size: "sm", variant: "outline", loading: picks.every.checking, onClick: picks.pickAll }, "Select all") : null,
            h(ui.Button, { key: "all", size: "sm", variant: "ghost", onClick: () => { picks.clear(); setOnly(null); setLinked(null); } }, "Show every review")) : null,
          only && link.status === "connected" && work.order.length > 1 && !picks.every.checking ? leftOut(picks.every.left) : null,
          !only && link.status === "connected" && queue ? h(QueueLanes, { lane, onLane, waiting: waiting ?? 0, follow, counting: work.waiting, past: !!filter }) : null, list)));
    }
    surface = { next: step.next, previous: step.previous };
    React.useEffect(() => () => { surface = null; surfaceFocused = false; }, []);
    return h(ui.Surface, { label: "Black 4 Reviews", onFocus: focusIn, onBlur: focusOut }, body);
  }

  // ---- the dock badge ---------------------------------------------------------
  function ReviewsBadge() {
    const current = useConnection();
    if (current.status === "idle") return ui.Dot({ label: "Approve your Black 4 sign-in in your browser" });
    if (current.status === "signed-out") return ui.Dot({ label: current.detail ? `Sign in to Black 4. ${current.detail}` : "Sign in to Black 4" });
    useStore();
    const { assignee } = useView();
    // The same number the list opens on: yours, or everyone's when that is what you chose to see.
    const waiting = store.queue ? reviewWaitingCount(store.queue, assignee) : current.waiting;
    if (current.status !== "connected" || !waiting) return null;
    return ui.CountBadge({ count: waiting, label: assignee === REVIEW_ASSIGNEE_MINE && reviewHasAssignees(store.queue) ? `${waiting} decisions waiting for you` : `${waiting} decisions waiting for the connected Black 4 account` });
  }

  ctx.pages.register({ id: REVIEWS_PAGE, title: "Reviews", primary: !bridge.workspace, conversationNavigation: !!bridge.workspace, placement: "dock", layout: "workspace", route: REVIEWS_ROUTE, badge: ReviewsBadge, component: ReviewsPage });
  // Reports: what jobs tell you, read and marked Done apart from the decisions above (Joey, 2026-12-13).
  const reportsData = coreReportsData(bridge.call);
  own(store.onReportMarked(({ businessId, assetId, as }) => reportsData.syncMark(businessId, assetId, as)));
  const { ReportsPage, ReportsBadge } = coreReportsScreens(React, reportsData, { ui, ReviewItem, useConnection, NotConnected, accountActions, canMarkReport,
    say: (message) => { try { optional("toast")?.({ message }); } catch {} } });
  ctx.pages.register({ id: "reports", title: "Reports", conversationNavigation: !!bridge.workspace, placement: "dock", layout: "workspace", badge: ReportsBadge, component: ReportsPage });
  // New reports arrive with the queue's poll, at most every five minutes.
  let reportsReadAt = 0;
  own(bridge.queue.subscribe(() => {
    if (Date.now() - reportsReadAt < 5 * 60 * 1000) return;
    reportsReadAt = Date.now();
    void reportsData.load("me", { force: true });
  }));
  ctx.panels.register({
    id: "reviews", title: "Black 4 Reviews", order: 0,
    matches: (target) => Boolean(reviewUrl(target)),
    // As the workspace panel: it can be put back beside a thread, and stays a side panel there.
    addressable: true, inline: false,
    component: ReviewPanel,
    // A tab beside the thread, as Roadmap is: Buzz gives it a close button and never draws it under another panel.
    // "side" had neither, so Reviews sat below Jobs with no way to close it (Rocha, 2026-12-16).
    channelPlacement: "tab",
    channelLauncher: function ReviewsLauncher({ available, toggle, pressed }) {
      if (!available()) return null;
      return ui.IconButton({ label: "Open your Black 4 review queue", glyph: "decisions", "aria-expanded": pressed, "data-channel-panel-toggle": "",
        onClick: (event) => { event?.currentTarget?.focus?.(); toggle(REVIEWS_HOME); } });
    },
  });

  // ---- in the conversation ----------------------------------------------------
  // The host owns the anchor and its click; the chip draws no control of its own.
  ctx.conversation.registerLink?.({
    id: "review-link", title: "Black 4 review", order: 0,
    matches: (url) => Boolean(reviewUrl(url)),
    component: function ReviewLink() { return h(ui.LinkChip, { label: "Black 4 review" }); },
  });
  // Review links already have a chip. Claim their preview slot ahead of the
  // generic web renderer. Buzz excludes checking previews from its fold count.
  ctx.conversation.registerLinkPreview?.({
    id: "review-reference", title: "Black 4 review", order: 0,
    matches: (url) => Boolean(reviewUrl(url)),
    status: () => "checking",
    subscribe: () => () => {},
    settings: "connection",
    component: () => null,
  });
  /** Opens the full Reviews dock page focused on this review, falling back to
   * Buzz's side panel when navigation isn't available or declines the open. */
  const openFullView = (url, fallback, review = null, item = null) => {
    const locator = reviewLocator(url);
    const param = (value) => (typeof value === "string" && value.length > 0 && value.length <= 200 ? value : undefined);
    const business = param(review?.businessId ?? locator?.businessId);
    const asset = param(review?.assetId ?? locator?.assetId);
    const itemKey = param(item?.key ?? locator?.itemKey);
    const version = asset && asset === locator?.assetId ? locator.version : undefined;
    const nav = optional("navigation");
    if (typeof nav?.open === "function" && asset) {
      const params = {
        ...(business ? { business } : {}),
        asset,
        ...(itemKey ? { item: itemKey } : {}),
        ...(version ? { v: String(version) } : {}),
      };
      setView({ filter: business ?? null, entry: { businessId: business, assetId: asset, itemKey, ...reviewLinkedAt(version) }, focus: true });
      try {
        Promise.resolve(nav.open(pageTarget(params))).then(
          (result) => {
            if (result && typeof result === "object" && result.status && result.status !== "opened") fallback?.();
          },
          () => { fallback?.(); },
        );
      } catch {
        fallback?.();
      }
      return;
    }
    fallback?.();
  };
  /** Beside the conversation on screen, as the job and document cards open. */
  const openBeside = (url, open) => (bridge.openBeside ? bridge.openBeside(url, () => open?.(url)) : open?.(url));
  /** Opens it beside the chat. Outside Buzz there is no beside, so there is no button for it. */
  const beside = (url, open) => (inBrowserTab(relayNow()?.origin) ? undefined : () => openBeside(url, open));
  function ReviewPreview({ url, open }) {
    const link = useConnection();
    if (link.status !== "connected") return h(ui.MessageCard, { label: "Black 4 review" }, h(NotConnected, { link, compact: true }));
    return h(InlineReviewCard, {
      url,
      defaultCollapsed: false,
      open: () => open?.(url),
      openFullView: (review, item) => openFullView(url, () => open?.(url), review, item),
      openBeside: beside(url, open),
    });
  }
  /** Notes review links posted in a message so deciding them wakes the posting agent, without subscribing to store updates. */
  function ReviewWakerNote({ allUrls, message }) {
    React.useEffect(() => {
      for (const url of allUrls) waker.note(reviewLocator(url), message);
    }, [message?.id, message?.content, message?.authorId, message?.channelId, message?.threadRootId]);
    return null;
  }
  /** What a link opens, as far as it is known here. `done`: nothing left to decide. */
  const linkNow = (url) => {
    const locator = reviewLocator(url), cached = locator?.assetId ? store.peek(locator) : null, item = cached ? reviewInlineItem(cached, locator.itemKey) : null;
    const id = item ? reviewItemId(cached.businessId, cached.assetId, item.key) : null, receipt = id ? store.receipt(id) : null;
    return { url, locator, cached, item, id, receipt, done: !!item && (receipt ? receipt.state === "saved" : reviewItemGone(cached, item)) };
  };
  /** A review linked as a whole is each decision still waiting in it (and any `kept`), so saving one never puts another in
   * its place. Unread, or a report, it stays the one link it is. */
  const linkEach = (url, kept) => {
    const { locator, cached, item } = linkNow(url);
    if (locator?.itemKey || !item || reviewIsReport(cached, item)) return [url];
    return cached.items.map((one) => { const link = new URL(url); link.searchParams.set("item", one.key); return link.href; }).filter((link) => kept.has(link) || !linkNow(link).done);
  };
  const inWords = (list) => (list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list.at(-1)}` : String(list[0] ?? ""));
  /** Numbers in order, with four or more in a row said as "1 to 4", so 24 of them stay one short line. */
  const inNumbers = (list) => {
    const runs = [];
    for (const n of list) { const run = runs.at(-1); if (run?.at(-1) === n - 1) run.push(n); else runs.push([n]); }
    return inWords(runs.flatMap((run) => (run.length > 3 ? [`${run[0]} to ${run.at(-1)}`] : run)));
  };
  /** A message's decisions as one card, so none of it leaves the chat: a number for each, the one chosen under them, and
   * Approve or Reject for the ones ticked. Nothing starts ticked, nothing moves on by itself, and what is ticked is the
   * version shown here. One with an open problem on its job, or that couldn't be checked, has no box: it is decided on its own. */
  function ReviewGroup({ urls, linked, open }) {
    useStore();
    // Settled as it opens: saving the first one never puts the next in its place.
    const [chosen, setChosen] = React.useState(() => urls.find((url) => !linkNow(url).done) ?? urls[0]);
    const all = urls.map((url, n) => { const now = linkNow(url), { cached, item } = now;
      return { ...now, n: n + 1, name: item ? reviewHeadline({ question: item.card?.question, title: item.title, reviewTitle: cached.title }) : "A Black 4 review",
        entry: item ? { id: now.id, version: item.version, businessId: cached.businessId, assetId: cached.assetId, key: item.key, title: item.title, job: reviewJobOf(cached, item) } : null }; });
    const shown = all.find((one) => one.url === chosen) ?? all.find((one) => !one.done) ?? all[0];
    const waiting = all.filter((one) => one.entry && !one.done && one.item.decidable), of = (entry) => waiting.find((one) => one.id === entry.id);
    // Select all takes every box here, money and risk too, which the card names before Approve. Only a newer version than the
    // message linked is left to be ticked by hand.
    const alone = (one) => reviewStandsAlone(one.item), revised = (one) => {
      // By the newest version the message itself gives for it. When none of its own links has one, by the version of the
      // link it is shown from, which a review linked as a whole may give.
      const own = linked.filter((link) => link.version && reviewIsPicked([link], one.entry)), newest = Math.max(0, ...(own.length ? own : [one.locator]).map((link) => link.version ?? 0));
      return newest > 0 && one.cached.version > newest;
    };
    const picks = usePicks(waiting.map((one) => one.entry), true, { all: true, linked: waiting.map(({ entry }) => ({ assetId: entry.assetId, itemKey: entry.key })), open: shown.entry, byHand: (entry) => !!of(entry).receipt || revised(of(entry)),
      nameOf: (entries) => `${inNumbers(entries.map((entry) => of(entry).n))} selected` });
    const standing = (one) => problems.standing(one.entry);
    // One approved by itself keeps its Undo here once another is on screen.
    const elsewhere = all.filter((one) => one.receipt?.state === "pending" && one.id !== shown.id && !picks.undoing.has(one.id)), [, tick] = React.useState(0);
    React.useEffect(() => {
      if (!elsewhere.length) return undefined;
      const timer = setInterval(() => tick((n) => n + 1), 250);
      return () => clearInterval(timer);
    }, [elsewhere.length > 0]);
    const items = all.map((one) => {
      const base = { id: one.url, name: one.name }, state = one.receipt?.state;
      if (one.done) return { ...base, off: true, mark: "circleCheck", state: reviewState(one.item, one.receipt).text };
      if (!one.entry) return { ...base, mark: "alert", state: "Not read yet" };
      if (["failed", "unknown", "conflict"].includes(state)) return { ...base, mark: "alert", state: state === "failed" ? "Didn't save" : state === "unknown" ? "Couldn't confirm it saved" : "Changed" };
      if (state || !one.item.decidable) return { ...base, mark: "clock", state: reviewState(one.item, one.receipt).text };
      const how = standing(one);
      if (how === "clear" || picks.live.has(one.id)) return { ...base, picked: picks.live.has(one.id), onPick: (value) => picks.pick(one.id, value) };
      return { ...base, mark: how === "checking" ? "clock" : "alert", state: { checking: "Checking its job for open problems", blocked: "Open problem on its job", unknown: "Couldn't check its job for open problems" }[how] };
    });
    // What Select all leaves, by number, so nobody has to work out which one the warning is about.
    const free = waiting.filter((one) => !one.receipt), some = (list, why) => (list.length ? `${inNumbers(list.map((one) => one.n))} (${why})` : null);
    const clear = free.filter((one) => standing(one) === "clear"), takes = clear.some((one) => !revised(one));
    const left = [some(free.filter((one) => standing(one) === "blocked"), "open problem"), some(free.filter((one) => standing(one) === "unknown"), "couldn't be checked"), some(clear.filter(revised), "changed since this message")].filter(Boolean);
    // What to look at before approving them together, said before and after they are ticked.
    const careful = free.filter((one) => alone(one) && (standing(one) === "clear" || picks.live.has(one.id)));
    const care = [some(careful.filter((one) => one.item.card?.stake?.kind), "money or risk"), some(careful.filter((one) => !one.item.card?.stake?.kind), "stake not stated")].filter(Boolean);
    const checking = free.some((one) => standing(one) === "checking"), notes = all.flatMap((one) => { const said = one.done || !one.id ? null : one.receipt?.state === "failed" ? "Didn't save. Open it to try again." : one.receipt?.state === "unknown" ? "Couldn't confirm it saved. Open it to check." : one.receipt?.state === "conflict" ? "Changed since you picked it. Open it to read the new version." : one.receipt ? null : picks.notes.get(one.id);
      return said ? [h(ui.MessageNote, { key: one.id }, `${one.n}: ${said}`)] : []; });
    const next = all.slice(shown.n).find((one) => !one.done) ?? all.find((one) => !one.done), togo = all.filter((one) => !one.done).length;
    // One the message named opens by its own name; the rest of a review it linked as a whole open as that review, once.
    const named = all.filter((one) => !one.done).map(({ locator, entry }) => ({ assetId: locator.assetId, itemKey: !entry ? locator.itemKey : reviewIsPicked(linked, entry) ? entry.key : undefined }));
    const together = reviewSetLink(named.filter((one, n) => named.findIndex((other) => other.assetId === one.assetId && other.itemKey === one.itemKey) === n));
    return h(ui.Stack, { gap: 2 },
      h(ui.MessageCard, { label: `${all.length} decisions` },
        h(ui.NumberStrip, { label: togo === all.length ? `${all.length} decisions` : `${togo} of ${all.length} left`, items, value: shown.url, onChange: setChosen,
          action: free.length > 1 && !picks.pending && (picks.every.ready || checking) ? h(ui.Button, { key: "every", size: "sm", variant: "outline", loading: checking, onClick: picks.pickAll }, "Select all") : null,
          tools: togo > 1 && beside(together, open) ? [h(ui.IconButton, { key: "together", label: "Open together beside the chat", glyph: "columns", onClick: beside(together, open) })] : null }),
        free.length > 1 && !checking && left.length ? h(ui.MessageNote, null, `${takes ? "Select all leaves out" : "Decide one at a time:"} ${left.join(", ")}.`) : null,
        careful.length ? h(ui.MessageNote, null, `Look at ${careful.length === 1 ? "this" : "these"} before you approve: ${care.join(", ")}.`) : null,
        ...notes,
        ...elsewhere.map((one) => h(ui.MessageRow, { key: `undo:${one.id}`, title: `${one.n}: ${reviewState(one.item, one.receipt).text} in ${Math.max(1, Math.ceil((one.receipt.deadline - Date.now()) / 1000))} s`, subtitle: one.name,
          actions: [h(ui.Button, { key: "undo", size: "sm", variant: "outline", onClick: () => store.undo(one.id) }, "Undo")] })),
        shown.done && next ? h(ui.MessageRow, { key: "done", title: shown.name, subtitle: reviewState(shown.item, shown.receipt).text,
          actions: [h(ui.Button, { key: "next", size: "sm", variant: "outline", onClick: () => setChosen(next.url) }, "Next decision")] }) : null,
        picks.bar),
      shown.done ? null : h(InlineReviewCard, { key: shown.url, url: shown.url, grouped: true,
        bar: picks.undoing.has(shown.id) ? "none" : picks.live.size && !shown.receipt ? "picking" : "own", open: () => open?.(shown.url),
        openFullView: (review, item) => openFullView(shown.url, () => open?.(shown.url), review, item), openBeside: beside(shown.url, open) }));
  }
  /** Reads every review a message links, so its decisions can be drawn as one card. `ready`: they are all in, or it has
   * been long enough that the ones that are shouldn't wait. `failed`: why one couldn't be read. */
  function useLinked(urls, connected) {
    const [failed, setFailed] = React.useState(() => new Map()), [late, setLate] = React.useState(false);
    const several = urls.length > 1, read = urls.map((url) => (linkNow(url).cached ? 1 : 0)).join("");
    React.useEffect(() => {
      if (!connected || !several) return undefined;
      let live = true;
      for (const url of urls) if (!linkNow(url).cached) store.open(reviewLocator(url)).catch((error) => { if (live) setFailed((now) => new Map(now).set(url, error?.code ?? "failed")); });
      return () => { live = false; };
    }, [urls.join(" "), connected, read]);
    React.useEffect(() => {
      if (!connected || !several) return undefined;
      const timer = setTimeout(() => setLate(true), REVIEW_GROUP_WAIT_MS);
      return () => clearTimeout(timer);
    }, [connected, several]);
    return { failed, ready: !several || late || urls.every((url) => linkNow(url).cached || failed.has(url)) };
  }
  /** Subscribed decision cards rendered ONLY for messages that contain expandable `/r/...` links. */
  function ReviewMessageCardBody({ allUrls, urls, message, open }) {
    useStore();
    const link = useConnection(), connected = link.status === "connected", { failed, ready } = useLinked(urls, connected);
    React.useEffect(() => {
      for (const url of allUrls) waker.note(reviewLocator(url), message);
    }, [message?.id, message?.content, message?.authorId, message?.channelId, message?.threadRootId]);
    // The decisions that waited when they were first seen here, and how the other cards started: deciding one never
    // changes another's number, opens another or takes the group apart.
    const kept = React.useRef({ for: null }), words = urls.join(" ");
    if (kept.current.for !== words) kept.current = { for: words, waited: new Set(), reportsCollapsed: null };
    const label = urls.length === 1 ? "Black 4 decision" : `${urls.length} Black 4 decisions`;
    if (!connected) return h(ui.MessageCard, { label }, h(NotConnected, { link, compact: true }));
    const queued = (locator) => reviewOrder(store.queue).some((entry) => entry.assetId === locator?.assetId && (!locator.itemKey || entry.key === locator.itemKey));
    const waits = (url) => { const { locator, cached, item, done } = linkNow(url);
      return item ? !done : !!locator?.assetId && !cached && (failed.has(url) ? failed.get(url) !== "elsewhere" : queued(locator)); };
    if (!ready) return urls.some(waits) ? h(ui.MessageCard, { label: "Loading Black 4 decisions" }, h(ui.MessageRow, { title: label, loading: true })) : null;
    const { waited } = kept.current, isReport = (url) => { const { cached, item } = linkNow(url); return !!item && reviewIsReport(cached, item); };
    const idOf = (url) => linkNow(url).id;
    // One link can cover several decisions. Expand whole reviews before counting distinct pending items.
    const links = urls.flatMap((url) => linkEach(url, waited));
    for (const url of links) if (waits(url) && !isReport(url)) waited.add(url);
    const group = reviewOncePerDecision(links.filter((url) => waited.has(url) && !isReport(url) && !(linkNow(url).cached && !linkNow(url).item)), idOf);
    const grouped = group.length > 1, inGroup = new Set(group.map((url) => idOf(url) ?? url));
    const cards = reviewOncePerDecision((grouped ? links : urls).filter((url) => {
      const { locator, cached, item, done } = linkNow(url);
      if (!locator?.assetId || (grouped && inGroup.has(idOf(url) ?? url))) return false;
      return item ? !done : !cached || reviewLinkMissing(cached, locator.itemKey);
    }), idOf);
    kept.current.reportsCollapsed ??= cards.filter(isReport).length >= INLINE_REPORT_COLLAPSE_THRESHOLD;
    const grouping = grouped && group.some((url) => !linkNow(url).done);
    if (!cards.length && !grouping) return null;
    // Only a key written in this message names a decision, and its version. The one a card shows for a review linked as a
    // whole is our choice, not the message's.
    const linked = urls.map((url) => reviewLocator(url)).filter((locator) => locator?.itemKey);
    return h(ui.Stack, { gap: 2 },
      grouping ? h(ReviewGroup, { key: `group:${words}`, urls: group, linked, open }) : null,
      ...cards.map((url) => h(InlineReviewCard, {
      key: url,
      url,
      defaultCollapsed: kept.current.reportsCollapsed && isReport(url),
      open: () => open?.(url),
      openFullView: (review, item) => openFullView(url, () => open?.(url), review, item),
      openBeside: beside(url, open),
    })));
  }
  /** Buzz-native decision cards for pending `/r/...` review links (unless opted
   * out with `card=0`): two or more decisions share one card (ReviewGroup).
   * Already-decided or shelved reviews are never attached as inline cards.
   * Zero-hook fast path for messages with no `/r/` links so plain chat never
   * subscribes to the global Reviews or connection store. */
  function ReviewMessageCard({ message, open }) {
    const content = message?.content;
    if (typeof content !== "string" || !content.includes("https://app.black4.ai/r/")) return null;
    const allUrls = reviewLinksIn(content);
    if (!allUrls.length) return null;
    const urls = reviewCardLinksIn(content);
    if (!urls.length) return h(ReviewWakerNote, { allUrls, message });
    return h(ReviewMessageCardBody, { allUrls, urls, message, open });
  }
  if (typeof ctx.conversation.registerAccessory === "function") {
    ctx.conversation.registerAccessory({ id: "review-decisions", title: "Black 4 decisions", order: -10, placement: "message", component: ReviewMessageCard });
  } else {
    // An older Buzz: one compact card per link.
    ctx.conversation.registerLinkPreview?.({
      id: "review-preview", title: "Black 4 decision", order: -10,
      matches: (url) => Boolean(reviewCardLink(url)),
      component: ReviewPreview,
    });
  }

  // ---- key commands: J/K or arrows to move, A approve, C ask for changes ----------
  const navigationService = optional("navigation");
  const onReviewsPage = () => {
    try { const target = navigationService?.snapshot?.()?.entry?.target; return target?.kind === "page" && target.pluginId === pluginId && (target.pageId === REVIEWS_PAGE || (target.pageId === "workspace" && target.route?.params?.tab === "reviews")); } catch { return false; }
  };
  const live = () => (surfaceFocused || onReviewsPage()) && !typing();
  const keys = optional("shortcuts");
  const shortcut = (id, title, binding, run, ready = () => true) => {
    try { keys?.register?.({ id: `reviews.${id}`, title, binding, run, when: () => live() && ready() }); } catch (error) { bridge.report?.(error); }
  };
  shortcut("next", "Next decision", [{ key: "j" }, { key: "ArrowDown" }], () => surface?.next?.(), () => !!surface?.next);
  shortcut("previous", "Previous decision", [{ key: "k" }, { key: "ArrowUp" }], () => surface?.previous?.(), () => !!surface?.previous);
  shortcut("list", "Show or hide the list", { key: "l" }, () => surface?.toggleList?.(), () => !!surface?.hasEntry && surface?.kind === "page");
  shortcut("approve", "Approve this decision", { key: "a" }, () => commands?.approve?.(), () => !!commands?.approve);
  shortcut("changes", "Ask for changes", { key: "c" }, () => commands?.changes?.(), () => !!commands?.changes);
  shortcut("reject", "Reject", { key: "r" }, () => commands?.reject?.(), () => !!commands?.reject);
  shortcut("undo", "Undo the decision", { key: "z", mod: true }, () => commands?.undo?.(), () => !!commands?.undo);

  // ---- the queue the badge already polls: notifications --------------------------
  const seen = { started: false, waiting: new Set(), blocked: new Set() };
  const notify = (queue) => {
    const news = reviewNews(queue, seen);
    for (const entry of reviewOrder(queue)) seen.waiting.add(entry.id);
    for (const entry of queue?.blocked ?? []) seen.blocked.add(entry.decisionId);
    if (!seen.started) { seen.started = true; return; } // the first read is what was already there
    const post = (category, input) => { try { Promise.resolve(category?.submit?.(input)).catch(() => {}); } catch {} };
    if (news.waiting.length) {
      const first = news.waiting[0];
      post(waitingNotes, { sourceKey: `waiting:${news.waiting.map((entry) => entry.id).join(",")}`.slice(0, 1024),
        title: news.waiting.length === 1 ? "A decision is waiting" : `${news.waiting.length} decisions are waiting`,
        body: news.waiting.length === 1 ? `${first.businessName}: ${first.question || first.title}` : [...new Set(news.waiting.map((entry) => entry.businessName))].join(", "),
        target: pageTarget(news.waiting.length === 1 ? { business: first.businessId, asset: first.assetId, item: first.key } : {}) });
    }
    for (const entry of news.blocked.slice(0, 3)) {
      post(blockedNotes, { sourceKey: `blocked:${entry.decisionId}`, title: "An approved change couldn't finish",
        body: `${entry.businessName}: ${entry.title}${entry.waitingOn ? `. Waiting on ${plain(entry.waitingOn, 80)}` : ""}`,
        target: pageTarget({ business: entry.businessId, asset: entry.assetId, item: entry.key }) });
    }
  };
  // Two switches in Settings → Notifications, driven by the badge's own poll.
  let waitingNotes = null;
  let blockedNotes = null;
  try {
    const notifications = optional("notifications");
    waitingNotes = notifications?.register?.({ id: "decisions", label: "Black 4 decisions waiting" }) ?? null;
    blockedNotes = notifications?.register?.({ id: "decisions-blocked", label: "Black 4 approved work that couldn't finish" }) ?? null;
  } catch (error) { bridge.report?.(error); }
  own(bridge.queue.subscribe((queue) => { store.noteQueue(queue); notify(queue); void feed.poll(); }));
  // Someone else's decision can leave this person's queue as it was: an agent may still be waiting to hear it.
  own(bridge.queue.unchanged?.(() => { void store.readMissing(); void feed.poll(); }) ?? (() => {}));
  // ---- the open community: its one business is what Reviews shows first ------
  // The plugin adapts to the community it is used in (Joey, 2026-11-27): in a
  // community recorded for exactly one business, Reviews opens on that
  // business; the Customer menu still shows the rest. Elsewhere (Black 4's own
  // community, or one several businesses share) nothing is narrowed. Opening
  // another community follows it; within one, the person's choice stays.
  let lastStatus = null;
  let placed = { host: null, filter: null };
  let placing = 0;
  const placeCommunity = async () => {
    const host = bridge.community?.host?.() ?? "";
    if (lastStatus !== "connected" || host === placed.host) return;
    const ticket = ++placing;
    // What the person or a link chose while the answer was on its way wins over it.
    const before = { filter: view.filter, entry: view.entry };
    let business = null;
    if (host) {
      let answer;
      try { answer = await bridge.call("list_businesses", {}); } catch { return; }
      if (answer?.isError) return; // tried again on the next change, as a thrown error is
      for (const row of readAnswer(answer)?.data?.businesses ?? readAnswer(answer)?.businesses ?? []) {
        if (typeof row?.businessId === "string" && typeof row.name === "string") businessNames.set(row.businessId, row.name);
      }
      business = reviewCommunityBusiness(answer, host);
    }
    if (ticket !== placing || lastStatus !== "connected") return;
    placed = { host, filter: business?.id ?? null };
    if (view.filter !== before.filter || view.entry !== before.entry) return;
    setView({ community: { host, filter: placed.filter }, ...(view.filter !== placed.filter ? { filter: placed.filter, entry: null } : {}) });
  };
  own(bridge.community?.subscribe?.(() => { void placeCommunity(); }));

  // Signed out, reconnecting or another account: nothing of the last one stays.
  own(bridge.status?.subscribe?.((status) => {
    if (status !== "connected" && lastStatus === "connected") {
      store.reset();
      past.reset();
      carry.reset();
      jobs.reset();
      jobDetails.reset();
      problems.reset();
      lastOpen.clear();
      selections.clear();
      groupVisits.clear();
      seen.started = false; seen.waiting.clear(); seen.blocked.clear();
      setView({ entry: null, filter: null, community: null, past: REVIEW_PAST_START });
      placed = { host: null, filter: null };
      businessNames.clear();
      reportsData.reset();
      reportsReadAt = 0;
    }
    lastStatus = status;
    if (status === "connected") void placeCommunity();
  }));

  return {
    store,
    ReviewsPage,
    /** Reads the queue now instead of at its next minute. */
    refreshQueue: () => bridge.queue.refresh(),
    ReviewPanel,
    waker,
    noteJob: jobs.note,
    onDecided: store.onDecided,
    rowMark: screens.rowMark,
    dispose() {
      for (const dispose of disposers.splice(0)) { try { dispose(); } catch {} }
      offDecided();
      for (const off of offPast) off();
      globalThis.window?.removeEventListener?.("pagehide", closing);
      globalThis.window?.removeEventListener?.("beforeunload", leaving);
      waker.dispose();
      store.dispose();
      viewListeners.clear();
    },
    // For tests and the Settings card: what is on screen and the commands.
    get commands() { return commands; },
    get surface() { return surface; },
    get live() { return live(); },
    setView,
  };
}

/** Starts Reviews in its own child scope. Whatever it throws goes to
 * `bridge.report`, never up to the plugin. */
function reviewsSlot(ctx, bridge) {
  let scope = null;
  let part = null;
  const start = (child) => {
    // The plugin's own agents and relay (the child scope injects neither), as member mentions use them.
    const services = { agents: () => { try { return ctx.agents; } catch { return undefined; } }, relay: () => { try { return ctx.relay; } catch { return undefined; } } };
    try { part = reviewsPart(child, bridge, services); } catch (error) { bridge.report?.(error); }
  };
  try {
    if (typeof ctx.plugin === "function") {
      scope = ctx.plugin({
        name: "black4-reviews",
        inject: REVIEWS_INJECT,
        apply: (child) => {
          start(child);
          child.effect?.(() => () => { try { part?.dispose(); } catch {} part = null; });
        },
      });
    } else start(ctx); // an older host, and the tests
  } catch (error) {
    bridge.report?.(error);
  }
  return {
    get part() { return part; },
    dispose() {
      try { part?.dispose(); } catch {}
      part = null;
      const current = scope;
      scope = null;
      try { Promise.resolve(current?.dispose?.()).catch(() => {}); } catch {}
    },
  };
}
