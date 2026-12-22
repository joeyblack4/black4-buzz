// ---- Black 4 Work: the list Black 4 keeps, and what feeds it while Buzz is open ----
// Mentions are saved as Buzz shows them, so reading a thread never loses one. Nothing here wakes an agent or posts.

const MY_WORK_SETTLE_MS = 1500;
/** A busy inbox reads the threads again no sooner than this. */
const MY_WORK_GAP_MS = 15_000;
/** An open panel reads the list again this often, for what was changed on another computer. */
const MY_WORK_EVERY_MS = 60_000;
/** How many threads this Buzz reads the words of at once. */
const MY_WORK_READ = 40;

function myWorkProblem(error) {
  const code = error?.serverCode ?? error?.code, text = workErrorText(error);
  return code === "unknown_tool" || /unknown tool|tool .*not found/i.test(text) ? "Work isn't on Black 4's server yet." : text;
}

/** Hears the inbox of whichever session Buzz has now. The first draw can come before Buzz has connected, and a reconnect
 * brings a new session. */
export function myWorkInbox(session, subscribe, poke) {
  let held = null, off = null;
  const attach = () => {
    const now = session() ?? null;
    if (now === held) return;
    const late = off; held = now; off = null;
    try { late?.(); } catch {}
    off = now?.unread?.subscribeInbox?.(poke) ?? null;
    if (now) poke();
  };
  const stop = subscribe?.(attach);
  attach();
  return () => { stop?.(); off?.(); off = null; };
}

function myWorkStore(call, { now = () => Date.now(), settleMs = MY_WORK_SETTLE_MS,
  later = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); } } = {}) {
  let revision = 0, turn = 0;
  const listeners = new Set(), states = new Map(), feeds = new Map(), queues = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!states.has(businessId)) states.set(businessId, { list: null, error: null, notice: null, undo: null, busy: false, readAt: 0, words: new Map(), places: new Map(), sent: new Map() });
    return states.get(businessId);
  };
  const ask = async (name, args) => contextUnwrap(await call(name, args));
  /** One call at a time per business, in the order asked, so an older answer never lands over a newer one. */
  const queued = (businessId, run) => {
    const job = (queues.get(businessId) ?? Promise.resolve()).then(run, run);
    queues.set(businessId, job.catch(() => {}));
    return job;
  };
  const take = (state, list) => {
    if (!Array.isArray(list?.rows)) throw new Error("Black 4 couldn't read your Work list.");
    state.list = list; state.error = null; state.readAt = now();
  };
  const load = (businessId) => queued(businessId, async () => {
    const state = stateOf(businessId);
    try { take(state, await ask("get_my_work", { businessId })); } catch (error) { state.error = myWorkProblem(error); }
    emit();
  });

  /** Sends only what Black 4 hasn't been told. What it refused is sent again next time. */
  const sync = (businessId, seen, closed) => queued(businessId, async () => {
    const state = stateOf(businessId);
    const told = (item) => `${item.activity}|${item.thread ? myWorkKey(item.thread) : ""}`;
    const fresh = seen.filter((item) => state.sent.get(`${item.kind}:${item.ref}`) !== told(item));
    if (!fresh.length && !closed.length) return;
    try {
      for (let at = 0; at < Math.max(fresh.length, closed.length); at += MY_WORK_BATCH) {
        const batch = fresh.slice(at, at + MY_WORK_BATCH);
        take(state, await ask("sync_my_work", { businessId, seen: batch, closed: closed.slice(at, at + MY_WORK_BATCH) }));
        for (const item of batch) state.sent.set(`${item.kind}:${item.ref}`, told(item));
      }
    } catch (error) { state.error = myWorkProblem(error); }
    emit();
  });

  /** One change the person made. `guess` draws it at once; a refusal puts the list back and says why. */
  const change = (businessId, asked, { guess = null, done = null } = {}) => {
    const state = stateOf(businessId), mine = ++turn;
    if (guess && state.list) state.list = { ...state.list, rows: guess(state.list.rows) };
    state.notice = null;
    if (asked.action !== "order") state.undo = null;
    emit();
    return queued(businessId, async () => {
      try {
        take(state, await ask("change_my_work", { businessId, change: asked }));
        if (done && mine === turn) state.undo = done;
        return true;
      } catch (error) {
        state.notice = myWorkProblem(error);
        try { take(state, await ask("get_my_work", { businessId })); } catch { /* The refusal already says so. */ }
        return false;
      } finally { emit(); }
    });
  };
  const actions = (businessId) => ({
    done: (row, title) => change(businessId, { action: "done", id: row.id }, { guess: (rows) => rows.filter((other) => other.id !== row.id), done: { id: row.id, title } }),
    undo: () => { const last = stateOf(businessId).undo; return last ? change(businessId, { action: "undo", id: last.id }) : Promise.resolve(false); },
    dismiss: () => { stateOf(businessId).undo = null; stateOf(businessId).notice = null; emit(); },
    pin: (row) => change(businessId, { action: "pin", id: row.id }),
    unpin: (row) => change(businessId, { action: "unpin", id: row.id }),
    mode: (row, pinnedMode) => change(businessId, { action: "mode", id: row.id, pinnedMode }),
    pinJob: (job, thread, goalPath) => change(businessId, { action: "add", thread, title: String(job.name).slice(0, 300), goalPath, jobId: job.id }),
    order: (ids) => change(businessId, { action: "order", ids }, { guess: (rows) => rows.map((row) => ids.includes(row.id) ? { ...row, pin: ids.indexOf(row.id) } : row) }),
  });

  // ---- What feeds the list ----
  const place = (event) => reviewEventPlace(event);
  /** Which Buzz thread each Review came from. Black 4 gives staff the thread's id; its channel is on the message. */
  const readPlaces = async (state, session, origin, ids) => {
    const missing = ids.filter((id) => MY_WORK_HEX.test(id) && !state.places.has(id)).slice(0, MY_WORK_READ);
    if (!missing.length || !session?.readRemote) return;
    const events = await session.readRemote([{ kinds: [9], ids: missing, limit: missing.length }]);
    for (const event of events) { const at = place(event); if (at) state.places.set(event.id, { communityOrigin: origin, channelId: at.channel, rootId: at.root }); }
  };
  /** The words of each open thread, and when the person last wrote in it. */
  const readWords = async (state, session, origin, viewer) => {
    const answered = new Map(), threads = (state.list?.rows ?? []).map((row) => row.thread).filter((thread) => thread && workspaceHost(thread.communityOrigin) === workspaceHost(origin)).slice(0, MY_WORK_READ);
    if (!threads.length || !session?.readRemote) return answered;
    const about = (thread, more) => ({ kinds: [9], "#h": [thread.channelId], ...(myWorkWhole(thread) ? {} : { "#e": [thread.rootId] }), limit: 1, ...more });
    const roots = threads.filter((thread) => !myWorkWhole(thread)).map((thread) => thread.rootId);
    const [opening, latest, own] = await Promise.all([roots.length ? session.readRemote([{ kinds: [9], ids: roots, limit: roots.length }]) : [],
      session.readRemote(threads.map((thread) => about(thread))), viewer ? session.readRemote(threads.map((thread) => about(thread, { authors: [viewer] }))) : []]);
    await Promise.resolve(session.profiles?.ensure?.([...new Set([...latest, ...opening].map((event) => event.pubkey))])).catch(() => {});
    const said = workLiveReplies([...latest], session), first = new Map(opening.map((event) => [event.id, event]));
    for (const thread of threads) {
      const key = myWorkKey(thread), inIt = (event) => event.tags?.some((tag) => tag[0] === "h" && tag[1] === thread.channelId)
        && (myWorkWhole(thread) || event.tags.some((tag) => tag[0] === "e" && tag[1] === thread.rootId));
      const reply = myWorkWhole(thread) ? workLiveReplies(latest.filter(inIt), session).values().next().value : said.get(key);
      const opened = first.get(thread.rootId);
      state.words.set(key, { title: jobsSanitizeLine(opened?.content, 100), live: reply ?? null });
      for (const event of own) if (event.pubkey === viewer && inIt(event)) answered.set(key, Math.max(answered.get(key) ?? 0, event.created_at * 1000));
    }
    return answered;
  };
  const collect = async (businessId, feed) => {
    const { session, origin, viewer } = feed.buzz(), state = stateOf(businessId);
    if (!state.list) await load(businessId);
    if (!state.list || feed.closed) return;
    const queue = feed.queue(), at = new Date(now()).toISOString(), muted = new Set(state.list.settings?.buzz?.mutedChannels ?? []);
    let mentions = [];
    if (session && origin) {
      const channels = new Map((session.channels?.list?.()?.channels ?? []).map((channel) => [channel.id, channel]));
      const prefs = session.sidebarPreferences?.snapshot?.();
      let inbox = null;
      try { inbox = session.unread?.inbox?.() ?? null; } catch { /* An older Buzz: Reviews and jobs still show. */ }
      if (feed.pings()) mentions = myWorkMentions(inbox, { origin, viewer, channels, muted: new Set(prefs && !prefs.cached ? prefs.data?.muted ?? [] : []) }).filter((item) => !muted.has(item.thread.channelId));
      await readPlaces(state, session, origin, queue ? reviewListed(queue).map((entry) => entry.threadId).filter(Boolean) : []).catch(() => {});
    }
    await sync(businessId, [...mentions, ...(queue ? myWorkReviews(queue, { placeOf: (id) => state.places.get(id) ?? null, at }) : [])], []);
    const answered = session && origin ? await readWords(state, session, origin, viewer).catch(() => new Map()) : new Map();
    if (feed.closed) return;
    const closed = myWorkClosed(state.list.rows, { queue, businessId, answered, at });
    if (closed.length) await sync(businessId, [], closed); else emit();
  };
  /** Keeps a business's list fed while anything draws it. `buzz()` is the session on screen, `queue()` its Reviews,
   * `pings()` whether this community's mentions belong to this business. */
  const follow = (businessId, sources) => {
    let feed = feeds.get(businessId);
    if (!feed) {
      feed = { ...sources, users: 0, closed: false, cancel: null, running: null, again: false, ranAt: -Infinity, off: [] };
      feed.poke = () => {
        if (feed.closed || feed.cancel) return;
        feed.cancel = later(() => {
          feed.cancel = null;
          if (feed.running) { feed.again = true; return; }
          feed.ranAt = now();
          feed.running = collect(businessId, feed).catch(() => {}).finally(() => { feed.running = null; if (feed.again) { feed.again = false; feed.poke(); } });
        }, Math.max(settleMs, feed.ranAt + MY_WORK_GAP_MS - now()));
      };
      feed.off = sources.watch(feed.poke);
      feeds.set(businessId, feed);
      feed.poke();
    }
    feed.users += 1;
    let left = false;
    return () => {
      if (left) return;
      left = true; feed.users -= 1;
      if (feed.users) return;
      feed.closed = true; feed.cancel?.(); feeds.delete(businessId);
      for (const off of feed.off) { try { off?.(); } catch {} }
    };
  };
  const refresh = async (businessId) => { const feed = feeds.get(businessId); await load(businessId); feed?.poke(); };
  return { subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, version: () => revision, stateOf, load, sync, follow, refresh, actions };
}
