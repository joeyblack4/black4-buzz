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
// Batch hosted replies within the verified thread while the reviewer is still deciding.
const REVIEW_WAKE_QUIET_MS = 20_000;
const REVIEW_WAKE_LONGEST_MS = 90_000;
const REVIEW_WAKE_ELSEWHERE_MS = 30 * 60_000; // kept this long while another community is open
const REVIEW_WAKE_PLACES = 200;
const REVIEW_WAKE_WOKEN = 2000; // decision ids remembered as handed over
const REVIEW_WAKE_FEEDBACK = 600;
const REVIEW_WAKE_HEX = /^[0-9a-f]{64}$/;
/** The start_review `_meta` key the server stores a review's Buzz place under. */
const REVIEW_PLACE_META = "ai.black4/buzz-place";
/** The plugin-only feed of decisions on this sign-in's reviews, and its cursor on this computer. */
const REVIEW_FEED_TOOL = "review_decision_feed";
const REVIEW_FEED_SEEN_KEY = "ai.black4.review-decisions-seen";
// Exported for compatibility with earlier Core builds. Disk hints cannot authorize a wake.
const REVIEW_PLACES_KEY = "ai.black4.review-places";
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
  if (!REVIEW_WAKE_HEX.test(pubkey) || !viewer || !here) return null;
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
  // Check the entire directory first. A namesake starting before the original
  // publisher must not become the only apparent match.
  const matches = (agents ?? []).filter(agent => typeof agent?.name === "string" && agent.name.trim().toLowerCase() === wanted);
  if (matches.length !== 1 || matches[0].owner !== viewer) return null;
  const pubkey = String(matches[0].pubkey ?? "").toLowerCase();
  const key = reviewWakeAgent(running, pubkey, viewer, origin);
  return key ? { key, pubkey } : null;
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

/** Short human-readable thread reply mentioning a cloud/hardware agent for a
 * batch of saved decisions. Kept brief so Buzz chat stays clean; never includes
 * the reviewer's private note (people in the thread may not have access to the
 * review) and always directs the agent to read the saved decision back from
 * Black 4 (`review_inbox`). */
function reviewCloudWakeText(decisions, agentName = "") {
  const quote = (value, max) => plain(value, max) || "";
  const who = quote(agentName, 80);
  const mention = who ? `@${who} ` : "";
  const items = Array.isArray(decisions) ? decisions.filter(Boolean) : [];
  if (!items.length) return `${mention}Decided in Black 4 Reviews — check review_inbox and follow up here.`;
  const titleOf = (entry) => quote(entry.title, 120) || "this item";
  if (items.length === 1) {
    const [only] = items;
    const title = titleOf(only);
    if (only.verdict === "approved") {
      return `${mention}Approved “${title}” — check review_inbox, carry out the approved change, and report back here.`;
    }
    if (only.verdict === "changes_requested") {
      return `${mention}Asked for changes on “${title}” — check review_inbox for the note and post an updated review.`;
    }
    return `${mention}Rejected “${title}” — check review_inbox for the note; don't carry this out.`;
  }
  const verdicts = new Set(items.map((entry) => entry.verdict));
  const shownTitles = items.slice(0, 3).map((entry) => `“${titleOf(entry)}”`).join(", ");
  const more = items.length > 3 ? ` + ${items.length - 3} more` : "";
  const list = `${shownTitles}${more}`;
  if (verdicts.size === 1) {
    const [verdict] = verdicts;
    if (verdict === "approved") {
      return `${mention}Approved ${items.length} items (${list}) — check review_inbox, carry out the approved changes, and report back here.`;
    }
    if (verdict === "changes_requested") {
      return `${mention}Asked for changes on ${items.length} items (${list}) — check review_inbox for the notes and post updated reviews.`;
    }
    return `${mention}Rejected ${items.length} items (${list}) — check review_inbox for the notes; don't carry these out.`;
  }
  const summary = items.slice(0, 3).map((entry) => `${REVIEW_WAKE_VERBS[entry.verdict] ?? entry.verdict} “${titleOf(entry)}”`).join("; ");
  return `${mention}Decided ${items.length} items in Black 4 Reviews (${summary}${more}) — check review_inbox and follow up here.`;
}

/** True when `host` identifies a Black 4 cloud or hardware machine (never a local desktop). */
function reviewHostedMachine(host) {
  return Boolean(host && (host.kind === "cloud" || host.kind === "hardware"));
}

/** Stable 32-bit FNV-1a hex fingerprint for long multi-decision recovery keys. */
function reviewWakeHash(text) {
  let hash = 0x811c9dc5;
  const value = String(text ?? "");
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** Reload-safe Buzz outbox recovery key derived from the batch's decision ID(s),
 * so an earlier failed send in the same thread never blocks later decisions. */
function reviewWakeRecovery(decisions, fallbackAgent) {
  const ids = [...new Set((decisions ?? [])
    .map((entry) => entry?.decision?.id ?? `${entry?.assetId ?? ""}:${entry?.key ?? ""}:${entry?.verdict ?? ""}`)
    .filter(Boolean))].sort();
  const joined = ids.join(",") || String(fallbackAgent ?? "wake");
  const suffix = joined.length <= 64 ? joined : `${ids[0].slice(0, 24)}-${ids.length}-${reviewWakeHash(joined)}`;
  return { key: `black4-review-wake:${suffix}`.slice(0, 120), value: joined.slice(0, 200) };
}

/** A cloud or hardware agent hears only its community: a short reply of the person's own in the thread, naming it. */
function mentionHostedAgent(session, place, { content, recovery, active = () => true, why, report }) {
  const outbox = session?.outbox;
  if (!outbox?.supports?.(9) || typeof outbox.sendHeld !== "function") return;
  const failed = (what, error) => report?.(Object.assign(new Error(`Could not ${what} ${place.agent.slice(0, 8)}${why ? ` ${why}` : ""}: ${plain(error?.message ?? error, 160)}`), { code: "wake" }));
  const tags = [["h", place.channel], ["e", place.root, "", "reply"], ["p", place.agent]];
  let eventId;
  try { eventId = outbox.sendHeld({ kind: 9, content, tags }, async () => {}, recovery, active); }
  catch (error) { return failed("wake cloud agent", error); }
  if (session.channelWrites?.delivered) {
    void Promise.resolve(session.channelWrites.delivered(eventId, active, false, false))
      .then(() => outbox.acknowledge?.(eventId))
      .catch((error) => failed("deliver cloud wake to", error));
  } else if (typeof outbox.acknowledge === "function") {
    void Promise.resolve(outbox.acknowledge(eventId)).catch(() => {});
  }
}

/** A single unambiguous channel and thread on a relay chat event. */
function reviewEventPlace(event) {
  if (event?.kind !== 9 || !REVIEW_WAKE_HEX.test(event.id) || !Array.isArray(event.tags)) return null;
  const tags = event.tags.filter(Array.isArray);
  const channels = tags.filter(tag => tag[0] === "h");
  const roots = tags.filter(tag => tag[0] === "e" && tag[3] === "root");
  const replies = tags.filter(tag => tag[0] === "e" && tag[3] === "reply");
  if (channels.length !== 1 || roots.length > 1 || replies.length > 1) return null;
  return reviewWakePlace({ authorId: event.pubkey, channelId: channels[0][1], id: event.id,
    threadRootId: roots[0]?.[1] ?? replies[0]?.[1] });
}

/** Bind each saved decision to a publisher and original thread. The feed only
 * wakes local agents. A decision saved here can also mention a hosted publisher.
 * Both paths run in a conversation and may produce a visible reply. Only a
 * recorded thread can select that conversation. Matching posts confirm it. */
function reviewWaker({ agents, relay, hosted, openReview, storage = () => globalThis.localStorage, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), batchMs = REVIEW_WAKE_BATCH_MS,
  quietMs = REVIEW_WAKE_QUIET_MS, longestMs = REVIEW_WAKE_LONGEST_MS, now = () => Date.now(), moreToDecide = () => true, report } = {}) {
  const places = new Map();
  const batches = new Map();
  const woken = new Set();
  // An immediate decision can also arrive on the next feed poll, even after a
  // restart. Only retain opaque decision IDs that reached the local wake API.
  // Disk can suppress a duplicate, never choose a recipient or conversation.
  const deliveredKey = "ai.black4.review-local-delivered";
  const delivered = new Set();
  try {
    const ids = JSON.parse(storage()?.getItem(deliveredKey) ?? "[]");
    if (Array.isArray(ids)) for (const id of ids.slice(-REVIEW_WAKE_WOKEN)) {
      if (typeof id === "string") delivered.add(id);
    }
  } catch {}
  const pending = new Map();
  const handled = id => pending.has(id) || woken.has(id) || delivered.has(id);
  const finishLocal = (batch, accepted) => {
    for (const saved of batch.decisions) {
      const id = saved.decision.id;
      pending.delete(id);
      if (accepted) delivered.add(id);
    }
    if (accepted) {
      while (delivered.size > REVIEW_WAKE_WOKEN) delivered.delete(delivered.values().next().value);
      try { storage()?.setItem(deliveredKey, JSON.stringify([...delivered])); } catch {}
    }
    batch.finish(accepted);
  };
  let disposed = false;
  const viewing = () => {
    try {
      const connection = relay?.()?.snapshot?.();
      const snapshot = agents?.()?.snapshot?.();
      return { viewer: connection?.viewer ?? null, origin: connection?.origin ?? "", session: connection?.session, running: snapshot?.running ?? [], agents: snapshot?.agents ?? [] };
    } catch { return { viewer: null, origin: "", running: [] }; }
  };
  const sameView = (view, closing = false) => {
    const current = viewing();
    return (!disposed || closing) && Boolean(view.session && view.viewer && communityHost(view.origin))
      && current.session === view.session && current.viewer === view.viewer && current.origin === view.origin;
  };
  const localKey = (view, agent) => reviewWakeAgent(view.running, agent, view.viewer, view.origin);
  const matches = (link, saved) => link?.assetId === saved.assetId && (!link.businessId || link.businessId === saved.businessId)
    && (!link.itemKey || link.itemKey === saved.key) && (!link.version || link.version === saved.version);
  const hostOf = async agent => hosted?.hostOf?.(agent) ?? await hosted?.ensureHostOf?.(agent);
  const executorMatches = (executor, name) => !executor || (typeof name === "string" && typeof executor === "string"
    && name.trim().toLowerCase() === executor.trim().toLowerCase());
  const eligibleHost = (host, saved) => reviewHostedMachine(host) && (!host.businessId || host.businessId === saved.businessId)
    && executorMatches(saved.wakeOrigin.executor, host.name);
  const sendCloud = (batch, host, active) => mentionHostedAgent(batch.session, batch.place,
    { content: reviewCloudWakeText(batch.decisions, host.name), recovery: reviewWakeRecovery(batch.decisions, batch.place.agent), active, why: "for a review decision", report });
  const flush = async (id, closing = false) => {
    const batch = batches.get(id);
    if (!batch) return;
    const current = viewing();
    if (!batch.place.key && !closing && !disposed && current.origin !== batch.origin
      && now() - batch.since < REVIEW_WAKE_ELSEWHERE_MS) {
      batch.timer = setTimer(() => flush(id), quietMs);
      return;
    }
    batches.delete(id);
    const active = () => sameView(batch, closing);
    let accepted = false;
    try {
      if (!active()) return;
      const { agent, channel, root, key } = batch.place;
      const events = await batch.session.readRemote([{ kinds: [9], ids: [root], "#h": [channel], limit: 1 }]);
      const found = events.some(event => {
        const place = reviewEventPlace(event);
        return event.id === root && place?.channel === channel && place.root === root;
      });
      if (!found || !active()) return;
      if (key) {
        const service = agents?.();
        const view = viewing();
        if (localKey(view, agent) !== key || !service?.wake) return;
        const current = batch.decisions.filter(saved => saved.wakeOrigin.agent === agent || ownAgents(saved, view).includes(agent));
        if (current.length !== batch.decisions.length) return;
        // A directory name or saved Buzz location alone is not a verified
        // publishing key. Let the inbox authorize access to those decisions.
        const verified = current.filter(saved => saved.wakeOrigin.agent === agent);
        const text = [
          verified.length ? reviewWakeText(verified) : "",
          verified.length < current.length ? "Check your Black 4 review_inbox for pending work. Only follow through on decisions assigned to you. Keep review details private." : "",
        ].filter(Boolean).join("\n");
        const result = await service.wake(key, { channel, root, text });
        accepted = result?.status !== "dropped";
      } else {
        const host = await hostOf(agent);
        if (active() && !localKey(viewing(), agent) && batch.decisions.every(saved => eligibleHost(host, saved))) sendCloud(batch, host, active);
      }
    } catch (error) {
      report?.(Object.assign(new Error(`Could not notify the Review agent: ${plain(error?.message ?? error, 160)}`), { code: "wake" }));
    } finally {
      if (batch.place.key) finishLocal(batch, accepted);
    }
  };
  /** The posts of this review seen in the community on screen. */
  const seenPosts = (saved, view) => [...places.values()].filter(seen => seen.session === view.session
    && seen.viewer === view.viewer && seen.origin === view.origin && matches(seen.link, saved));
  /** Confirm a publisher's link within the recorded thread, including after a restart. */
  const findPosts = async (saved, view, { agents: authors, root, channel }) => {
    const fits = place => place?.root === root && authors.includes(place.agent) && (!channel || place.channel === channel);
    const seen = seenPosts(saved, view).filter(entry => fits(entry.place));
    if (seen.length) return seen;
    const scope = { kinds: [9], authors, ...(channel ? { "#h": [channel] } : {}) };
    const events = await view.session.readRemote([{ ...scope, ids: [root], limit: 1 }, { ...scope, "#e": [root], limit: 50 }]);
    return events.map(event => ({ event, place: reviewEventPlace(event) }))
      .filter(({ event, place }) => fits(place) && reviewLinksIn(event.content).some(url => matches(reviewLocator(url), saved)));
  };
  /** Whom a review with no verified key can be from: the viewer's own agents running here, narrowed to the one
   * its Buzz place or recorded name gives. A hosted agent never is: its reply would be seen by others. */
  const ownAgents = (saved, view) => {
    const { name, buzz } = saved.wakeOrigin;
    if (buzz?.agent) return localKey(view, buzz.agent) ? [buzz.agent] : [];
    const named = reviewWakeNamed(view.agents, view.running, name, view.viewer, view.origin);
    return named ? [named.pubkey] : [];
  };
  const route = async (saved, once, view, feed = false) => {
    if (!saved.wakeOrigin || !sameView(view) || !Number.isSafeInteger(saved.version) || saved.version < 1 || handled(once)) return;
    const { buzz } = saved.wakeOrigin;
    const verified = saved.wakeOrigin.agent;
    if (verified && (!REVIEW_WAKE_HEX.test(verified) || verified === view.viewer || (buzz?.agent && buzz.agent !== verified))) return;
    const authors = verified ? [verified] : ownAgents(saved, view);
    if (!authors.length) return;
    // A thread id that is not a message (an agent working at the top of a channel sends the channel) records none.
    const recorded = REVIEW_WAKE_HEX.test(saved.wakeOrigin.root) ? saved.wakeOrigin.root : null;
    const originRoot = recorded ?? buzz?.root;
    if (!REVIEW_WAKE_HEX.test(originRoot) || (buzz?.root && buzz.root !== originRoot)) return;
    if (verified && !localKey(view, verified) && (feed || !hosted || !eligibleHost(await hostOf(verified), saved))) return;
    if (!sameView(view)) return;
    const posts = await findPosts(saved, view, { agents: authors, root: originRoot, channel: buzz?.channel ?? null });
    const place = posts[0]?.place;
    if (!place || posts.some(post => post.place.agent !== place.agent || post.place.channel !== place.channel)) return;
    const { agent } = place;
    const key = localKey(view, agent);
    if (key && !executorMatches(saved.wakeOrigin.executor, view.agents?.find(entry => entry.pubkey === agent)?.name)) return;
    if (!sameView(view) || localKey(viewing(), agent) !== key || handled(once)) return;
    if (!key) {
      woken.add(once);
      while (woken.size > REVIEW_WAKE_WOKEN) woken.delete(woken.values().next().value);
    }
    const { channel, root } = place;
    const id = JSON.stringify([view.viewer, view.origin, agent, key, channel, root]);
    let batch = batches.get(id);
    if (batch && batch.session !== view.session) {
      clearTimer(batch.timer);
      if (batch.place.key) finishLocal(batch, false);
      batch = null;
    }
    if (!batch) {
      batch = { viewer: view.viewer, origin: view.origin, session: view.session, place: { agent, key, channel, root }, decisions: [], since: now(), timer: null };
      if (key) batch.done = new Promise(resolve => { batch.finish = resolve; });
      batches.set(id, batch);
    }
    batch.decisions.push(saved);
    if (key) pending.set(once, batch.done);
    if (key && batch.timer !== null) return;
    let delay = batchMs;
    if (!key) {
      if (batch.timer !== null) clearTimer(batch.timer);
      let more = true;
      try { more = moreToDecide() !== false; } catch {}
      delay = Math.max(0, Math.min(more ? quietMs : batchMs, batch.since + longestMs - now()));
    }
    batch.timer = setTimer(() => flush(id), delay);
  };
  return {
    note(link, message) {
      const place = reviewWakePlace(message);
      const { viewer, origin, session } = viewing();
      if (!link?.assetId || !place || !viewer || !session) return;
      const id = JSON.stringify([viewer, origin, place.agent, place.channel, place.root, link]);
      places.delete(id);
      places.set(id, { viewer, origin, session, place, link });
      while (places.size > REVIEW_WAKE_PLACES) places.delete(places.keys().next().value);
    },
    decided(saved) {
      if (!saved?.decision?.id || !REVIEW_WAKE_VERBS[saved.verdict]) return;
      void route(saved, saved.decision.id, viewing()).catch(() => {});
    },
    pending: id => pending.get(id),
    pollGuard() {
      const view = viewing();
      return () => sameView(view);
    },
    async heard(entry) {
      if (!entry?.decisionId || handled(entry.decisionId) || !REVIEW_WAKE_VERBS[entry.verdict]) return;
      const view = viewing();
      const named = reviewWakeNamed(view.agents, view.running, entry.producerAgent, view.viewer, view.origin)
        ?? reviewWakeNamed(view.agents, view.running, entry.executorAgent, view.viewer, view.origin);
      const agent = entry.buzz?.agent || named?.pubkey;
      if (!sameView(view)) return;
      if (!localKey(view, agent)) {
        // Another local agent may have started first. Defer only a bounded
        // number of polls and never treat the feed as permission to wake.
        if (REVIEW_WAKE_HEX.test(entry.buzz?.agent) && REVIEW_WAKE_HEX.test(entry.buzz?.root)) return false;
        return;
      }
      const review = await openReview?.({ businessId: entry.businessId, assetId: entry.assetId });
      if (!review || review.assetId !== entry.assetId || review.businessId !== entry.businessId) return;
      const item = review.items?.find(it => it.key === entry.itemKey && it.version === entry.version);
      if (!item?.producer) return;
      const verified = item.producer.verified?.agentKey === true;
      if (verified && item.producer.agentKey !== agent) return;
      const wakeOrigin = { agent: verified ? agent : null, name: item.producer.agent, root: item.threadId,
        executor: item.executorAgent ?? review.executorAgent, buzz: entry.buzz };
      if (!verified && !ownAgents({ wakeOrigin }, view).includes(agent)) return;
      await route({ businessId: entry.businessId, businessName: entry.businessName, assetId: entry.assetId, version: entry.version,
        key: entry.itemKey, verdict: entry.verdict, title: entry.title, decision: { id: entry.decisionId, reviewer: entry.reviewer },
        wakeOrigin }, entry.decisionId, view, true);
    },
    /** Whether one of the viewer's agents runs here: when none does, there is nothing to wake. */
    awake() {
      const view = viewing();
      return sameView(view) && view.running.some(agent => localKey(view, agent?.pubkey));
    },
    /** On page hide or shutdown, deliver queued hosted replies while their relay session is still valid. */
    flush() {
      for (const [id, batch] of batches) {
        if (batch.place.key) continue;
        clearTimer(batch.timer);
        void flush(id, true);
      }
    },
    dispose() {
      disposed = true;
      for (const [id, batch] of batches) {
        clearTimer(batch.timer);
        if (batch.place.key) finishLocal(batch, false);
        else void flush(id, true);
      }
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
  // A permanently inaccessible item must not hold every later page back.
  const retries = new Map();
  let committing = false;
  const run = async () => {
    if (committing || !awake()) return;
    const active = waker.pollGuard?.() ?? (() => true);
    let seq = cursor();
    if (seq === null) {
      const start = await read({});
      if (start && active()) remember(start.latestSeq);
      return;
    }
    // Keep the old cursor while Buzz is batching local notifications. On a
    // restart the feed replays them through all the normal origin checks.
    const startSeq = seq;
    const handoffs = [];
    for (let page = 0; page < pages; page++) {
      const feed = await read({ afterSeq: seq });
      if (!feed || !active()) return;
      for (const entry of feed.decisions) {
        const previous = seq;
        let queued;
        try {
          const ready = await waker.heard(entry);
          queued = ready === false ? Promise.resolve(false) : waker.pending?.(entry?.decisionId);
        } catch { queued = Promise.resolve(false); }
        if (!active()) return;
        seq = Math.max(seq, seqOf(entry?.seq) ?? seq);
        if (queued) handoffs.push({ previous, seq, queued });
      }
      if (!feed.more) seq = Math.max(seq, feed.latestSeq);
      if (!feed.more) break;
    }
    const clean = through => {
      for (const n of retries.keys()) if (n <= through) retries.delete(n);
      remember(through);
    };
    if (!handoffs.length) return clean(seq);
    committing = true;
    void Promise.all(handoffs.map(h => h.queued)).then(results => {
      if (!active() || cursor() !== startSeq) return;
      let through = seq;
      for (const [i, handoff] of handoffs.entries()) {
        if (results[i]) continue;
        const attempts = (retries.get(handoff.seq) ?? 0) + 1;
        retries.set(handoff.seq, attempts);
        if (attempts < 3) through = Math.min(through, handoff.previous);
      }
      clean(through);
    }).finally(() => { committing = false; });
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
