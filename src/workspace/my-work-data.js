// ---- Black 4 Work: the list Black 4 keeps, and what feeds it while Buzz is open ----
// Mentions are saved as Buzz shows them, so reading a thread never loses one. It posts only what the person
// presses Send on, in the item's own thread, through Buzz's outbox.

const MY_WORK_SETTLE_MS = 1500;
/** A busy inbox reads the threads again no sooner than this. */
const MY_WORK_GAP_MS = 15_000;
/** An open panel reads the list again this often, for what was changed on another computer. */
const MY_WORK_EVERY_MS = 60_000;
/** How many threads one pass reads for the first time. The rest follow on the next. */
const MY_WORK_READ = 60;
/** Buzz refuses a read with more filters than this. */
const MY_WORK_FILTERS = 4;
/** Who is working in a thread is read again after this long. */
const MY_WORK_TALK_MS = 10 * 60_000;
/** How many times to go on waiting for a message Buzz is still sending. Each wait is about 15 seconds. */
const MY_WORK_WAITS = 8;
/** The threads a message is being sent to or dropped from now, across every business and sign-in, so two rows on one
 * thread never both write to it. */
const MY_WORK_POSTING = new Set();
const myWorkPlace = (thread) => `${workspaceHost(thread.communityOrigin)}:${myWorkKey(thread)}`;
const MY_WORK_BUSY = "Another message to this thread is still being sent. Try again in a moment.";
/** Whether this Buzz lets a plugin post and hear how it went. */
const myWorkCanPost = (session) => ["send", "retry", "recovery", "acknowledge", "dismiss", "snapshot"].every((name) => typeof session?.outbox?.[name] === "function") && session.outbox.supports?.(9) === true && typeof session.channelWrites?.delivered === "function";
/** The most messages one catch-up read brings; a full one may have missed some. */
const MY_WORK_CATCH_UP = 500;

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
  /** The person's settings, with what they just changed on top until Black 4 has it. */
  const settingsOf = (state) => state.list?.settings ? { ...state.list.settings, ...state.changing } : null;
  /** The list, one row per conversation. */
  const rowsOf = (state) => myWorkJoin(state.list?.rows ?? [], state.roots);
  const stateOf = (businessId) => {
    if (!states.has(businessId)) states.set(businessId, { list: null, error: null, notice: null, undo: null, busy: false, readAt: 0, words: new Map(), roots: new Map(), answered: new Map(), heardAt: 0, unheard: false, places: new Map(), since: new Map(), sent: new Map(), changing: null, saving: 0, talk: new Map(), posts: new Map(), watched: new Map(), checkJob: null, linking: false, view: { filter: { status: "all", goal: "", job: "", from: "", sort: "newest" }, place: { top: 0 }, picked: new Set(), more: new Set(), drafts: new Map(), confirm: false, linkTo: null, ask: null } });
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
  /** Several changes as one: one guess drawn at once, each sent in turn, and the list taken once at the end. A refusal stops
   * there, puts the list back and says why. */
  const changeAll = (businessId, asks, { guess = null, done = null } = {}) => {
    const state = stateOf(businessId), mine = ++turn;
    if (guess && state.list) state.list = { ...state.list, rows: guess(state.list.rows) };
    state.notice = null; state.undo = null;
    emit();
    return queued(businessId, async () => {
      let last = null;
      try {
        for (const asked of asks) last = await ask("change_my_work", { businessId, change: asked });
        take(state, last);
        if (done && mine === turn) state.undo = done;
        return true;
      } catch (error) {
        state.notice = myWorkProblem(error);
        try { take(state, await ask("get_my_work", { businessId })); } catch { /* The refusal already says so. */ }
        return false;
      } finally { emit(); }
    });
  };
  /** Saves the sections given, each one whole. Reads in between don't undo what is on screen. */
  const saveSettings = (businessId, sections) => {
    const state = stateOf(businessId);
    if (!state.list) return Promise.resolve(false);
    state.changing = { ...state.changing, ...sections }; state.saving += 1; state.notice = null;
    emit();
    return queued(businessId, async () => {
      let saved = false;
      try {
        const { settings } = await ask("save_my_work_settings", { businessId, settings: sections }) ?? {};
        if (!settings) throw new Error("Black 4 couldn't read your Work settings.");
        state.list = { ...state.list, settings }; saved = true;
      } catch (error) { state.notice = myWorkProblem(error); }
      state.saving -= 1;
      // After a refusal the screen goes back to what Black 4 has.
      if (!state.saving) state.changing = null;
      emit();
      if (saved) feeds.get(businessId)?.poke();
      return saved;
    });
  };
  /** Turns one of the person's own tools on or off for Work. The first one on makes the private job that checks them; if
   * saving it then fails, the next try uses that same job. `stopped`: that job was paused or finished, so a new one is made. */
  const saveTool = (businessId, kind, on, stopped) => saveCheck(businessId, on, stopped, ({ pulse }) => {
    const tools = pulse.tools.filter((other) => other !== kind);
    return { pulse: { ...pulse, tools: on ? [...tools, kind] : tools } };
  });
  /** Saves what that job does for the person, making it first when something is turned on. `sections` is given the settings as they are then. */
  const saveCheck = async (businessId, on, stopped, sections) => {
    const state = stateOf(businessId), before = settingsOf(state);
    if (!before || state.toolBusy) return false;
    state.toolBusy = true; state.notice = null; emit();
    try {
      let jobId = [state.checkJob, before.runner?.jobId].find((id) => id && id !== stopped) ?? null;
      if (on && !jobId) {
        jobId = (await ask("create_standing_work", myWorkCheckJob(businessId)))?.job?.id;
        if (!jobId) throw new Error("Black 4 couldn't make the job that does this for you.");
        state.checkJob = jobId;
      }
      return await saveSettings(businessId, { ...sections(settingsOf(state)), ...(on && jobId !== before.runner?.jobId ? { runner: { jobId } } : {}) });
    } catch (error) { state.notice = myWorkProblem(error); return false; } finally { state.toolBusy = false; emit(); }
  };
  /** Saves each item's thread on the job, where the team and their agents see it too. Only the link goes: no words from Buzz.
   * Answers the ids that were linked. */
  const linkJob = async (businessId, items, job) => {
    const state = stateOf(businessId), linked = [];
    if (state.linking) return linked;
    state.linking = true; state.notice = null; state.undo = null; emit();
    try {
      for (const { id, thread } of items) {
        await ask("record_job_activity", { standingWorkId: job.id, threadUrl: `buzz://message?channel=${encodeURIComponent(thread.channelId)}&id=${encodeURIComponent(thread.rootId)}` });
        linked.push(id);
      }
    } catch (error) { state.notice = `${linked.length ? `Linked ${linked.length} of ${items.length}. ` : ""}${myWorkProblem(error)}`; }
    if (linked.length) await load(businessId);
    state.linking = false; emit();
    return linked;
  };
  const actions = (businessId) => ({
    settings: (sections) => saveSettings(businessId, sections),
    // The run judges by the saved goal order, so the one on screen is saved when the person never set their own.
    prioritize: (on, stopped, paths = []) => saveCheck(businessId, on, stopped, ({ prioritize, goalOrder }) => ({ prioritize: { ...prioritize, on }, ...(on && goalOrder && !goalOrder.length && paths.length ? { goalOrder: paths.slice(0, 100) } : {}) })),
    tool: (kind, on, stopped) => saveTool(businessId, kind, on, stopped),
    // A row that stands for several is done, and undone, as one.
    done: (row, title) => {
      const ids = row.joined ?? [row.id];
      return changeAll(businessId, ids.map((id) => ({ action: "done", id })), { guess: (rows) => rows.filter((other) => !ids.includes(other.id)), done: { id: row.id, ids, title } });
    },
    undo: () => {
      const last = stateOf(businessId).undo;
      return last ? changeAll(businessId, (last.ids ?? [last.id]).map((id) => ({ action: "undo", id }))) : Promise.resolve(false);
    },
    dismiss: () => { stateOf(businessId).undo = null; stateOf(businessId).notice = null; emit(); },
    pin: (row) => change(businessId, { action: "pin", id: row.id }),
    unpin: (row) => change(businessId, { action: "unpin", id: row.id }),
    mode: (row, pinnedMode) => change(businessId, { action: "mode", id: row.id, pinnedMode }),
    pinJob: (job, thread, goalPath) => change(businessId, { action: "add", thread, title: String(job.name).slice(0, 300), goalPath, jobId: job.id }),
    pinThread: (thread, title = null, goalPath = null, jobId = null) => change(businessId, { action: "add", thread, title: title ? String(title).slice(0, 300) : null, goalPath, jobId }),
    attachThread: (row, thread) => change(businessId, { action: "thread", id: row.id, thread }),
    linkJob: (items, job) => linkJob(businessId, items, job),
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
  /** The words of each open thread, and when the person last wrote in it. A thread is read by itself once; after that one
   * read brings everything new in all of them. What Buzz couldn't read is asked for again on the next pass. */
  const readWords = async (state, session, origin, viewer, open) => {
    // A job can be listed with no row of its own; its thread is read too, so an agent's answer there shows.
    const threads = [...new Map([...rowsOf(state).map((row) => row.thread), ...state.watched.values()].filter((thread) => thread && workspaceHost(thread.communityOrigin) === workspaceHost(origin)).map((thread) => [myWorkKey(thread), thread])).values()];
    if (!threads.length || !session?.readRemote) return;
    let untitled = false;
    const began = now(), inIt = (thread) => (event) => event.tags?.some((tag) => tag[0] === "h" && tag[1] === thread.channelId)
      && (myWorkWhole(thread) || event.tags.some((tag) => tag[0] === "e" && tag[1] === thread.rootId));
    const hear = async (some, events, titles = new Map()) => {
      await Promise.resolve(session.profiles?.ensure?.([...new Set([...events.map((event) => event.pubkey), ...some.filter(myWorkWhole).flatMap((thread) => session.channels?.get?.(thread.channelId)?.participants ?? [])])])).catch(() => {});
      for (const thread of some) {
        const key = myWorkKey(thread), said = events.filter(inIt(thread)), was = state.words.get(key);
        const last = said.reduce((best, event) => !best || event.created_at > best.created_at || (event.created_at === best.created_at && event.id > best.id) ? event : best, null);
        const live = last ? workLiveReplies([last], session).values().next().value ?? null : null;
        state.words.set(key, { title: titles.get(thread.rootId) ?? was?.title ?? "", live: live && !(was?.live?.at > live.at) ? live : was?.live ?? null, stale: untitled });
        for (const event of said) if (viewer && event.pubkey === viewer) state.answered.set(key, Math.max(state.answered.get(key) ?? 0, event.created_at * 1000));
      }
    };
    let failed = false, known = threads.filter((thread) => state.words.get(myWorkKey(thread))?.stale === false);
    if (known.length) {
      try {
        const news = await session.readRemote([{ kinds: [9], "#h": [...new Set(known.map((thread) => thread.channelId))], since: Math.max(0, Math.floor(state.heardAt / 1000) - 60), limit: MY_WORK_CATCH_UP }]);
        if (news.length >= MY_WORK_CATCH_UP) { for (const words of state.words.values()) words.stale = true; known = []; }
        else { await hear(known, news); state.heardAt = began; }
      } catch { failed = true; }
    }
    const first = threads.filter((thread) => !known.includes(thread)).slice(0, MY_WORK_READ), pairs = [];
    if (!known.length) state.heardAt = began;
    for (let at = 0; at < first.length; at += MY_WORK_FILTERS / 2) pairs.push(first.slice(at, at + MY_WORK_FILTERS / 2));
    const roots = first.filter((thread) => !myWorkWhole(thread)).map((thread) => thread.rootId), titles = new Map();
    let found = false;
    if (roots.length) try {
      for (const event of await session.readRemote([{ kinds: [9], ids: roots, limit: roots.length }])) {
        // A "thread" that is itself a reply is read as the thread it is in, from the next pass on.
        const root = myWorkRootOf(event), channel = event.tags?.find((tag) => tag[0] === "h")?.[1];
        if (root && channel) { state.roots.set(`${channel}:${event.id}`, root); found = true; } else titles.set(event.id, myWorkTitle(event.content));
      }
    } catch { failed = untitled = true; }
    // Its thread is read on the next pass, which comes now rather than at the next poll.
    if (found) { state.rooted = true; emit(); }
    const about = (thread, more) => ({ kinds: [9], "#h": [thread.channelId], ...(myWorkWhole(thread) ? {} : { "#e": [thread.rootId] }), limit: 1, ...more });
    for (let at = 0; at < pairs.length && open(); at += 3) {
      await Promise.all(pairs.slice(at, at + 3).map(async (pair) => {
        try { await hear(pair, [...await session.readRemote(pair.flatMap((thread) => [about(thread), ...(viewer ? [about(thread, { authors: [viewer] })] : [])]))], titles); } catch { failed = true; }
      }));
      emit();
    }
    state.unheard = failed;
  };
  const collect = async (businessId, feed) => {
    const { session, origin, viewer } = feed.buzz(), state = stateOf(businessId);
    if (!state.list) await load(businessId);
    if (!state.list || feed.closed) return;
    const canSync = feed.canSync ? feed.canSync() !== false : true;
    const queue = feed.queue(), at = new Date(now()).toISOString(), muted = new Set(settingsOf(state)?.buzz?.mutedChannels ?? []);
    if (canSync) {
      let mentions = [];
      if (session && origin) {
        const channels = new Map((session.channels?.list?.()?.channels ?? []).map((channel) => [channel.id, channel]));
        const prefs = session.sidebarPreferences?.snapshot?.();
        let inbox = null;
        try { inbox = session.unread?.inbox?.() ?? null; } catch { /* An older Buzz: Reviews and jobs still show. */ }
        if (feed.pings()) mentions = myWorkMentions(inbox, { origin, viewer, channels, roots: state.roots, muted: new Set(prefs && !prefs.cached ? prefs.data?.muted ?? [] : []) }).filter((item) => !muted.has(item.thread.channelId));
        await readPlaces(state, session, origin, queue ? reviewListed(queue).map((entry) => entry.threadId).filter(Boolean) : []).catch(() => {});
      }
      await sync(businessId, [...mentions, ...(queue ? myWorkReviews(queue, { placeOf: (id) => state.places.get(id) ?? null, at }) : [])], []);
    }
    if (queue) state.since = myWorkReviewTimes(queue);
    if (session && origin) await readWords(state, session, origin, viewer, () => !feed.closed).catch(() => { state.unheard = true; });
    if (feed.closed) return;
    if (state.rooted) { state.rooted = false; feed.poke(true); }
    const closed = canSync ? myWorkClosed(rowsOf(state), { queue, businessId, answered: state.answered, at }) : [];
    if (closed.length) await sync(businessId, [], closed); else emit();
  };
  /** Keeps a business's list fed while anything draws it. `buzz()` is the session on screen, `queue()` its Reviews,
   * `pings()` whether this community's mentions belong to this business, `canSync()` whether the person may save at it. */
  const follow = (businessId, sources) => {
    let feed = feeds.get(businessId);
    if (feed && sources.canSync) feed.canSync = sources.canSync;
    if (!feed) {
      feed = { ...sources, users: 0, closed: false, cancel: null, running: null, again: false, soon: false, ranAt: -Infinity, off: [] };
      // `soon`: the person asked, so it doesn't wait its turn.
      feed.poke = (soon = false) => {
        if (feed.closed || (feed.cancel && !soon)) return;
        feed.cancel?.();
        feed.cancel = later(() => {
          feed.cancel = null;
          if (feed.running) { feed.again = true; feed.soon ||= soon; return; }
          feed.ranAt = now();
          feed.running = collect(businessId, feed).catch(() => {}).finally(() => { feed.running = null; if (feed.again) { const next = feed.soon; feed.again = feed.soon = false; feed.poke(next); } });
        }, soon ? 0 : Math.max(settleMs, feed.ranAt + MY_WORK_GAP_MS - now()));
      };
      feed.off = sources.watch(() => feed.poke());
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
  // ---- Moving threads along ----
  /** Reads who wrote last in each thread, so a nudge goes to the agent that is working there. */
  const look = async (businessId, threads, here) => {
    const state = stateOf(businessId), { session, origin } = here() ?? {};
    const rowed = new Set(rowsOf(state).map((row) => myWorkKey(row.thread))), fresh = threads.filter((thread) => !rowed.has(myWorkKey(thread)) && !state.watched.has(myWorkKey(thread)));
    for (const thread of fresh) state.watched.set(myWorkKey(thread), thread);
    if (fresh.length) feeds.get(businessId)?.poke();
    if (!session?.readRemote || state.looking) return;
    const lastAt = (thread) => state.words.get(myWorkKey(thread))?.live?.at ?? 0;
    const due = [...new Map(threads.filter((thread) => workspaceHost(thread.communityOrigin) === workspaceHost(origin)).map((thread) => [myWorkKey(thread), thread])).values()]
      .filter((thread) => { const known = state.talk.get(myWorkKey(thread)); return !known || known.at < lastAt(thread) || now() - known.readAt > MY_WORK_TALK_MS; }).slice(0, MY_WORK_READ);
    if (!due.length) return;
    state.looking = true;
    try {
      await Promise.resolve(session.profiles?.ensure?.([...new Set(due.flatMap((thread) => myWorkMembers(session.channels?.get?.(thread.channelId))))])).catch(() => {});
      for (let at = 0; at < due.length; at += MY_WORK_FILTERS - 1) {
        const some = due.slice(at, at + MY_WORK_FILTERS - 1), roots = some.filter((thread) => !myWorkWhole(thread)).map((thread) => thread.rootId), asOf = some.map(lastAt);
        let events = null;
        try {
          events = [...await session.readRemote([...some.map((thread) => ({ kinds: [9], "#h": [thread.channelId], ...(myWorkWhole(thread) ? {} : { "#e": [thread.rootId] }), limit: 40 })),
            ...(roots.length ? [{ kinds: [9], ids: roots, limit: roots.length }] : [])])];
        } catch { /* Read again later; until then these can't be picked. */ }
        some.forEach((thread, index) => {
          const said = events?.filter((event) => event.tags?.some((tag) => tag[0] === "h" && tag[1] === thread.channelId) && (myWorkWhole(thread) || event.id === thread.rootId || event.tags.some((tag) => tag[0] === "e" && tag[1] === thread.rootId)));
          state.talk.set(myWorkKey(thread), { ...(said ? myWorkTalk(said) : { wrote: [], named: [] }), at: asOf[index], readAt: now() });
        });
      }
    } finally { state.looking = false; emit(); }
  };
  /** The session to post with, only while this thread's community is the one on screen. */
  const postable = (thread, here) => {
    const { session, origin } = here() ?? {};
    if (!session || workspaceHost(origin) !== workspaceHost(thread.communityOrigin)) throw new Error("Open this thread's Buzz community first.");
    if (!myWorkCanPost(session)) throw new Error("This Buzz can't post from Work. Update Buzz and try again.");
    return session;
  };
  const heldIn = (session, eventId) => session.outbox.snapshot().find((item) => item.event.id === eventId);
  /** Waits until Buzz knows how a message went. Buzz stops waiting before the message does, so one still on its way is waited for again. */
  const settled = async (session, eventId, here) => {
    for (let tries = 1; ; tries += 1) {
      try { return await session.channelWrites.delivered(eventId, undefined, false, false); } catch (error) {
        const how = heldIn(session, eventId)?.delivery;
        if (how === "accepted" || how === "seen") return;
        if (how !== "sending" || tries >= MY_WORK_WAITS || here()?.session !== session) throw error;
      }
    }
  };
  /** Posts one message in a thread and says on each of `ids` how it went. Buzz keeps each thread's message until this
   * hears it arrived, so a retry sends that same one, and a second can't go while the first still might, even after a restart. */
  const post = async (businessId, ids, message, here) => {
    const state = stateOf(businessId);
    if (ids.some((id) => state.posts.get(id)?.state === "sending")) return false;
    let sending = { ...message, ids, eventId: message.eventId ?? null };
    const at = Math.floor(now() / 1000) * 1000, mark = (next) => { for (const id of ids) state.posts.set(id, { ...sending, at, error: null, ...next }); emit(); };
    const place = myWorkPlace(message.thread);
    if (MY_WORK_POSTING.has(place)) { mark({ state: "failed", error: MY_WORK_BUSY }); return false; }
    MY_WORK_POSTING.add(place);
    mark({ state: "sending" });
    try {
      const session = postable(message.thread, here), { outbox } = session, recovery = { key: `black4-work:${myWorkKey(message.thread)}`, value: "" };
      const left = await outbox.recovery(recovery.key);
      if (left && left.event.id !== sending.eventId) {
        if (left.delivery === "accepted" || left.delivery === "seen") await outbox.acknowledge(left.event.id);
        else {
          if (message.kind === "tell-job-agent") throw new Error("An earlier message to this conversation is still pending. Try again after it goes through.");
          sending = { ...sending, text: left.event.content, draft: null, eventId: left.event.id };
          throw new Error("An earlier message to this thread hasn't gone through. Retry sends that one.");
        }
      }
      // A recovery read can outlast the scope in which the person pressed Send.
      if (postable(message.thread, here) !== session) throw new Error("The Buzz connection changed. Try again.");
      if (!sending.eventId) sending.eventId = outbox.send(myWorkMessage(message.thread, message.text, message.people), recovery);
      else if (["failed", "unknown"].includes(heldIn(session, sending.eventId)?.delivery)) outbox.retry(sending.eventId);
      await settled(session, sending.eventId, here);
      await Promise.resolve(outbox.acknowledge(sending.eventId)).catch(() => {});
    } catch (error) { mark({ state: "failed", error: workErrorText(error) }); return false; } finally { MY_WORK_POSTING.delete(place); }
    for (const id of ids) if (sending.draft && state.view.drafts.get(id) === sending.draft) state.view.drafts.delete(id);
    mark({ state: "sent" });
    feeds.get(businessId)?.poke(true);
    return true;
  };
  const retryPost = (businessId, id, here) => { const last = stateOf(businessId).posts.get(id); return last?.state === "failed" ? post(businessId, last.ids, last, here) : Promise.resolve(false); };
  /** Gives up on a message that didn't go. Buzz drops it first, so it can't arrive later beside another. */
  const dropPost = async (businessId, id, here) => {
    const { posts } = stateOf(businessId), last = posts.get(id);
    if (last?.state !== "failed") return;
    const mark = (next) => { for (const other of last.ids) { if (next) posts.set(other, { ...last, ...next }); else posts.delete(other); } emit(); };
    if (!last.eventId) return mark(null);
    const place = myWorkPlace(last.thread);
    if (MY_WORK_POSTING.has(place)) return mark({ error: MY_WORK_BUSY });
    MY_WORK_POSTING.add(place);
    mark({ state: "sending" });
    try {
      const session = postable(last.thread, here), { outbox } = session;
      if (await session.channelWrites.delivered(last.eventId, undefined, false, false).then(() => true, () => false)) {
        await Promise.resolve(outbox.acknowledge(last.eventId)).catch(() => {});
        return mark({ state: "sent" });
      }
      await outbox.dismiss(last.eventId, { key: `black4-work:${myWorkKey(last.thread)}`, value: "" });
      if (heldIn(session, last.eventId)) throw new Error("Buzz is still trying to send it. Try again in a moment.");
      mark(null);
    } catch (error) { mark({ state: "failed", error: workErrorText(error) }); } finally { MY_WORK_POSTING.delete(place); }
  };
  const refresh = async (businessId) => { const feed = feeds.get(businessId); await load(businessId); feed?.poke(true); };
  return { subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, version: () => revision, stateOf, settingsOf, rowsOf, load, sync, follow, refresh, actions, look, post, retryPost, dropPost };
}
