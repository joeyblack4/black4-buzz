// ---- Reviews: a decision wakes the agent that asked for it ---------------------------
// A person who approves in Buzz shouldn't then have to tell the agent "approved"
// (Joey, 2026-12-07: customers won't get that). A decision card in a chat message
// knows the message's author and thread. When that author is one of the viewer's
// agents running on this computer, a saved decision wakes it in that thread with
// Buzz's `agents.wake`, the way member mentions do. The wake is only a nudge: it
// tells the agent to read the decision back from Black 4 before acting, so it
// grants nothing a forged one could misuse.
//
// A decision made on another device (the approver's own Buzz) never reaches
// this copy's store (Chris approved from his Mac, 2026-12-12; the agent on
// Joey's never heard). So start_review carries the review's Buzz place to the
// server in `_meta["ai.black4/buzz-place"]`, and this copy reads the server's
// decision feed (`review_decision_feed`) on the badge's poll while one of the
// viewer's agents runs here, waking the agent each decision names.

const REVIEW_WAKE_BATCH_MS = 1500; // a bulk approval wakes each agent once
const REVIEW_WAKE_PLACES = 200;
const REVIEW_WAKE_WOKEN = 2000; // decision ids remembered as handed over
const REVIEW_WAKE_FEEDBACK = 600;
const REVIEW_WAKE_HEX = /^[0-9a-f]{64}$/;
/** The start_review `_meta` key the server stores a review's Buzz place under. */
const REVIEW_PLACE_META = "ai.black4/buzz-place";
/** The plugin-only feed of decisions on this sign-in's reviews, and its cursor on this computer. */
const REVIEW_FEED_TOOL = "review_decision_feed";
const REVIEW_FEED_SEEN_KEY = "ai.black4.review-decisions-seen";
const REVIEW_FEED_PAGES = 20; // pages read in one poll (50 decisions each)

/** What start_review from `client` (an agent Buzz runs here) in `context` (its
 * conversation) tells the server about where the review is posted:
 * `{ channel, root, agent }` for `_meta["ai.black4/buzz-place"]`, or null when
 * the caller is not an agent running here or sits in no channel. `root` is
 * null outside a thread; the server keeps each part it can verify. */
function reviewBuzzPlaceMeta(running, client, context) {
  const channel = typeof context?.channel === "string" ? context.channel.trim() : "";
  if (!channel || channel.length > 200) return null;
  const agent = String((running ?? []).find((entry) => entry?.key && entry.key === client?.key)?.pubkey ?? "").toLowerCase();
  if (!REVIEW_WAKE_HEX.test(agent)) return null;
  const root = String(context?.root ?? "").toLowerCase();
  return { channel, root: REVIEW_WAKE_HEX.test(root) ? root : null, agent };
}

/** Where a chat message carrying a review sits: `{ agent, channel, root }`, or
 * null. `agent` is its author; `root` its thread's root (the message itself
 * when it opens the thread). */
function reviewWakePlace(message) {
  const agent = String(message?.authorId ?? "").toLowerCase();
  const channel = typeof message?.channelId === "string" ? message.channelId.trim() : "";
  const root = String(message?.threadRootId ?? message?.id ?? "").toLowerCase();
  if (!REVIEW_WAKE_HEX.test(agent) || !REVIEW_WAKE_HEX.test(root) || !channel || channel.length > 200) return null;
  return { agent, channel, root };
}

/** The key of `pubkey` among the viewer's agents running here in the
 * community at `origin`, or null: not ours, not running here, or not in it. */
function reviewWakeAgent(running, pubkey, viewer, origin) {
  const host = (url) => communityHost(url);
  const here = host(origin);
  if (!viewer || !here) return null;
  const match = (running ?? []).find((agent) => agent?.pubkey === pubkey && typeof agent.key === "string" && agent.key
    && agent.owner === viewer && host(agent.relay) === here);
  return match?.key ?? null;
}

/** The viewer's agent called `name` (as the server recorded the review's
 * producer or executor), running here in the community at `origin`:
 * `{ key, pubkey }`, or null. `agents` is Buzz's list of agents here (with
 * names); `running` the ones running now. */
function reviewWakeNamed(agents, running, name, viewer, origin) {
  const wanted = typeof name === "string" ? name.trim().toLowerCase() : "";
  if (!wanted || wanted.length > 200) return null;
  for (const agent of agents ?? []) {
    if (!agent || typeof agent.name !== "string" || agent.name.trim().toLowerCase() !== wanted || (viewer && agent.owner !== viewer)) continue;
    const pubkey = String(agent.pubkey ?? "").toLowerCase();
    const key = REVIEW_WAKE_HEX.test(pubkey) ? reviewWakeAgent(running, pubkey, viewer, origin) : null;
    if (key) return { key, pubkey };
  }
  return null;
}

const REVIEW_WAKE_VERBS = Object.freeze({ approved: "approved", changes_requested: "asked for changes on", rejected: "rejected" });

/** What the agent is told: who decided what, then what to do, verdict by verdict. */
function reviewWakeText(decisions) {
  const quote = (value, max) => plain(value, max) || "";
  const who = quote(decisions.find((entry) => entry.decision?.reviewer)?.decision?.reviewer, 80) || "A person";
  const lines = [`${who} decided in Black 4 Reviews, in Buzz, on a review you posted in this thread:`];
  for (const entry of decisions) {
    const title = quote(entry.title, 200) || "a decision";
    const where = [entry.businessName ? `business ${quote(entry.businessName, 80)} (${entry.businessId})` : `business ${entry.businessId}`,
      `review ${entry.assetId}`, `item ${entry.key}`].join(", ");
    lines.push(`- ${REVIEW_WAKE_VERBS[entry.verdict] ?? entry.verdict} “${title}” (${where})`);
    const feedback = quote(entry.feedback, REVIEW_WAKE_FEEDBACK);
    if (feedback) lines.push(`  Their note: ${feedback}`);
  }
  lines.push("Read each decision back from Black 4 first (review_inbox or get_review); act only on what Black 4 shows.");
  const verdicts = new Set(decisions.map((entry) => entry.verdict));
  if (verdicts.has("approved")) lines.push("Approved: carry out exactly what was approved now (apply_approved_change when the change is pinned), then report_review_progress and tell them here it's done. Never repeat an attempt that already exists: read it back.");
  if (verdicts.has("changes_requested")) lines.push("Changes asked: make a new version of that review with their changes.");
  if (verdicts.has("rejected")) lines.push("Rejected: don't carry it out. Redone work goes in a new review.");
  return lines.join("\n");
}

/** Remembers where each review was posted and, when a decision on it is saved,
 * wakes the agent that posted it there. `agents` and `relay`: the plugin's own
 * services (getters, so a missing one is only no wake); `report` hears a refused wake. */
function reviewWaker({ agents, relay, openReview, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), batchMs = REVIEW_WAKE_BATCH_MS, report } = {}) {
  const places = new Map();
  const placeId = (assetId, agent, root) => JSON.stringify([assetId, agent, root]);
  let disposed = false;
  const batches = new Map(); // one burst per viewer, community, agent and thread
  const woken = new Set(); // decisions already handed over
  const viewing = () => {
    try {
      const connection = relay?.()?.snapshot?.();
      const snapshot = agents?.()?.snapshot?.();
      return { viewer: connection?.viewer ?? null, origin: connection?.origin ?? "", session: connection?.session, running: snapshot?.running ?? [], agents: snapshot?.agents ?? [] };
    } catch { return { viewer: null, origin: "", running: [] }; }
  };
  const current = (view, batch) => view.session && view.session === batch.session
    && view.viewer === batch.viewer && view.origin === batch.origin
    && reviewWakeAgent(view.running, batch.place.agent, view.viewer, view.origin) === batch.place.key;
  const remembered = (id, view) => {
    const seen = places.get(id);
    return seen && current(view, seen) ? seen.place : null;
  };
  const flush = async (id) => {
    const batch = batches.get(id);
    batches.delete(id);
    if (!batch || disposed || !current(viewing(), batch)) return;
    try {
      const { root, channel } = batch.place;
      const events = await batch.session.readRemote([{ ids: [root], "#h": [channel], limit: 1 }]);
      const found = events.some(event => event.id === root && event.tags?.find(tag => tag[0] === "h")?.[1] === channel);
      if (!found || disposed || !current(viewing(), batch)) return;
      await agents?.()?.wake?.(batch.place.key, { channel: batch.place.channel, root: batch.place.root, text: reviewWakeText(batch.decisions) });
    } catch (error) {
      // Not running here any more, or its queue is full: the decision stands either way.
      report?.(Object.assign(new Error(`Could not wake ${batch.place.key.slice(0, 8)} for a review decision: ${plain(error?.message ?? error, 160)}`), { code: "wake" }));
    }
  };
  const enqueue = (place, saved, once, { viewer, origin, running, session }) => {
    const key = reviewWakeAgent(running, place.agent, viewer, origin);
    if (!key || !session || disposed || woken.has(once)) return;
    woken.add(once);
    while (woken.size > REVIEW_WAKE_WOKEN) woken.delete(woken.values().next().value);
    const id = JSON.stringify([viewer, origin, key, place.channel, place.root]);
    let batch = batches.get(id);
    if (batch && batch.session !== session) {
      clearTimer(batch.timer);
      batches.delete(id);
      batch = null;
    }
    if (!batch) {
      batch = { viewer, origin, session, place: { ...place, key }, decisions: [], timer: null };
      batches.set(id, batch);
      batch.timer = setTimer(() => flush(id), batchMs);
    }
    batch.decisions.push(saved);
  };
  return {
    /** A chat message carries review `assetId`: remembered when its author is
     * one of the viewer's agents running here. Distinct threads keep distinct locations. */
    note(assetId, message) {
      if (typeof assetId !== "string" || !assetId) return;
      const place = reviewWakePlace(message);
      if (!place) return;
      const { viewer, origin, running, session } = viewing();
      const key = reviewWakeAgent(running, place.agent, viewer, origin);
      if (!key) return;
      const id = placeId(assetId, place.agent, place.root);
      places.delete(id);
      places.set(id, { viewer, origin, session, place: { ...place, key } });
      while (places.size > REVIEW_WAKE_PLACES) places.delete(places.keys().next().value);
    },
    /** A decision this copy saved (the store's `onDecided`). */
    decided(saved) {
      const source = saved?.wakeOrigin;
      if (!source || !REVIEW_WAKE_HEX.test(source.agent) || !REVIEW_WAKE_HEX.test(source.root)) return;
      const view = viewing();
      const place = remembered(placeId(saved.assetId, source.agent, source.root), view);
      if (!place || !REVIEW_WAKE_VERBS[saved.verdict]) return;
      const once = saved.decision?.id ?? `${saved.businessId}/${saved.assetId}/${saved.key}/${saved.verdict}`;
      enqueue(place, saved, once, view);
    },
    /** The publishing metadata is a hint. Confirm the version's producer and
     * thread, then require an observed Review link from that agent there. */
    async heard(entry) {
      if (!entry?.decisionId || woken.has(entry.decisionId) || !REVIEW_WAKE_VERBS[entry.verdict]) return;
      const view = viewing();
      const buzz = entry.buzz ?? {};
      const named = reviewWakeNamed(view.agents, view.running, entry.producerAgent, view.viewer, view.origin)
        ?? reviewWakeNamed(view.agents, view.running, entry.executorAgent, view.viewer, view.origin);
      const agent = buzz.agent || named?.pubkey;
      const key = reviewWakeAgent(view.running, agent, view.viewer, view.origin);
      if (!key || !view.session || !REVIEW_WAKE_HEX.test(agent)) return;
      const review = await openReview?.({ businessId: entry.businessId, assetId: entry.assetId });
      if (!review || review.assetId !== entry.assetId || review.businessId !== entry.businessId) return;
      const item = review.items?.find(it => it.key === entry.itemKey && it.version === entry.version);
      const root = item?.threadId;
      if (item?.producer?.verified?.agentKey !== true || item.producer.agentKey !== agent || !REVIEW_WAKE_HEX.test(root)) return;
      if (buzz.root && buzz.root !== root) return;
      const observed = remembered(placeId(entry.assetId, agent, root), view);
      const channel = observed?.channel ?? buzz.channel;
      if (!channel || typeof channel !== "string" || channel.length > 200 || (buzz.channel && buzz.channel !== channel)) return;
      const place = { agent, channel, root, key };
      const batch = { ...view, place };
      if (disposed || !current(viewing(), batch)) return;
      if (!observed) {
        const scope = { kinds: [9], authors: [agent], "#h": [channel] };
        const posts = await view.session.readRemote([{ ...scope, ids: [root], limit: 1 }, { ...scope, "#e": [root], limit: 20 }]);
        const posted = posts.some(event => event.kind === 9 && event.pubkey === agent
          && event.tags?.find(tag => tag[0] === "h")?.[1] === channel
          && (event.id === root || event.tags.some(tag => tag[0] === "e" && tag[1] === root && tag[3] === "root"))
          && reviewLinksIn(event.content).some(url => reviewLocator(url)?.assetId === entry.assetId));
        if (!posted || disposed || !current(viewing(), batch)) return;
      }
      enqueue(place, { businessId: entry.businessId, businessName: entry.businessName, assetId: entry.assetId,
        key: entry.itemKey, verdict: entry.verdict, title: entry.title, decision: { id: entry.decisionId, reviewer: entry.reviewer } }, entry.decisionId, view);
    },
    /** Whether one of the viewer's agents runs here: when none does, there is nothing to wake. */
    awake() {
      const { viewer, running } = viewing();
      return running.some((agent) => agent?.key && (!viewer || agent.owner === viewer));
    },
    dispose() {
      disposed = true;
      for (const batch of batches.values()) clearTimer(batch.timer);
      batches.clear();
      places.clear();
    },
  };
}

/** Reads the server's decision feed for the waker, from a cursor kept on this
 * computer (localStorage, as the plugin keeps its other small state). `call`
 * is the plugin's own MCP call as the signed-in person; `awake` says whether
 * any agent here could be woken (nothing is read otherwise). The first read
 * only takes `latestSeq`, so decisions from before never wake anyone; a server
 * without the tool, or any refusal, is silently nothing. One read in flight. */
function reviewDecisionFeed({ call, waker, awake = () => waker?.awake?.() ?? false, storage = () => globalThis.localStorage, key = REVIEW_FEED_SEEN_KEY, pages = REVIEW_FEED_PAGES } = {}) {
  let flight = null;
  const disk = () => { try { return storage?.(); } catch { return undefined; } };
  const cursor = () => {
    try {
      const value = JSON.parse(disk()?.getItem(key) ?? "null");
      return Number.isSafeInteger(value?.seq) && value.seq >= 0 ? value.seq : null;
    } catch { return null; }
  };
  const remember = (seq) => { try { disk()?.setItem(key, JSON.stringify({ v: 1, seq })); } catch {} };
  const seqOf = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);
  const read = async (args) => {
    const data = readAnswer(await call(REVIEW_FEED_TOOL, args));
    const latestSeq = seqOf(data?.latestSeq);
    if (latestSeq === null) return null;
    return { latestSeq, more: data.more === true, decisions: Array.isArray(data.decisions) ? data.decisions : [] };
  };
  const run = async () => {
    if (!awake()) return;
    let seq = cursor();
    if (seq === null) {
      const start = await read({});
      if (start) remember(start.latestSeq);
      return;
    }
    for (let page = 0; page < pages; page++) {
      const feed = await read({ afterSeq: seq });
      if (!feed) return;
      for (const entry of feed.decisions) {
        try { await waker.heard(entry); } catch {}
        seq = Math.max(seq, seqOf(entry?.seq) ?? seq);
      }
      if (!feed.more) seq = Math.max(seq, feed.latestSeq);
      remember(seq);
      if (!feed.more) return;
    }
  };
  return {
    /** One read of everything new, on the badge's poll. Never throws. */
    poll() {
      if (!flight) flight = run().catch(() => {}).finally(() => { flight = null; });
      return flight;
    },
    /** The cursor on this computer, or null before the first read. */
    get cursor() { return cursor(); },
  };
}
