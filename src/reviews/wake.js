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
//
// Remote cloud/hardware agents (run via `agentctl` + `buzz-acp`, never inside
// Buzz Desktop's `agents.snapshot().running`) can't be woken with `agents.wake`.
// When the review's author is a known Black 4 cloud or hardware agent (never a
// local desktop agent, to avoid double wakes), saving a decision posts one
// short batched kind-9 reply mentioning that agent in the review's thread via
// Buzz's native `session.outbox`.

const REVIEW_WAKE_BATCH_MS = 1500; // a bulk approval wakes each agent once
// A cloud agent is told in chat, so a person deciding one after another is heard out first: eleven approvals are one
// message, not eleven (a customer's call, 2026-12-15). Nothing else left to decide, or 90 seconds, ends the wait.
const REVIEW_WAKE_QUIET_MS = 20_000;
const REVIEW_WAKE_LONGEST_MS = 90_000;
const REVIEW_WAKE_ELSEWHERE_MS = 30 * 60_000; // kept this long while another community is open
const REVIEW_WAKE_PLACES = 200;
const REVIEW_WAKE_AGENTS_PER_REVIEW = 8;
const REVIEW_WAKE_WOKEN = 2000; // decision ids remembered as handed over
const REVIEW_WAKE_FEEDBACK = 600;
const REVIEW_WAKE_HEX = /^[0-9a-f]{64}$/;
const REVIEW_WAKE_URL_RE = /https:\/\/app\.black4\.ai\/r\/[A-Za-z0-9_-]+(?:\?[^\s<>()\[\]"'`]*)?/g;
/** The start_review `_meta` key the server stores a review's Buzz place under. */
const REVIEW_PLACE_META = "ai.black4/buzz-place";
/** The plugin-only feed of decisions on this sign-in's reviews, and its cursor on this computer. */
const REVIEW_FEED_TOOL = "review_decision_feed";
const REVIEW_FEED_SEEN_KEY = "ai.black4.review-decisions-seen";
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
  const match = (running ?? []).find((agent) => agent?.pubkey === pubkey && typeof agent.key === "string" && agent.key
    && (!viewer || agent.owner === viewer) && (!agent.relay || !here || host(agent.relay) === here));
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

/** Short human-readable thread reply mentioning a cloud/hardware agent for a
 * batch of saved decisions. Kept brief so Buzz chat stays clean; never includes
 * the reviewer's private note (people in the thread may not have access to the
 * review) and always directs the agent to read the saved decision back from
 * Black 4 (`review_inbox`). */
function reviewCloudWakeText(decisions, agentName = "", scattered = false) {
  const back = scattered ? "report each back where you posted it" : "report back here";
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
      return `${mention}Approved ${items.length} items (${list}) — check review_inbox, carry out the approved changes, and ${back}.`;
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

/** True when a Nostr message's text links directly to review `assetId`. */
function reviewAssetLinkedIn(content, assetId) {
  if (typeof content !== "string" || !assetId || !content.includes(assetId)) return false;
  for (const match of content.matchAll(REVIEW_WAKE_URL_RE)) {
    const cleaned = match[0].replace(/[.,;:!?]+$/, "");
    if (reviewLocator(cleaned)?.assetId === assetId) return true;
  }
  return false;
}

/** Thread root of a raw kind-9 Nostr event from `session.readRemote`. */
function reviewEventPlace(event) {
  if (!event || event.kind !== 9) return null;
  const agent = String(event.pubkey ?? "").toLowerCase();
  const tags = Array.isArray(event.tags) ? event.tags : [];
  const homes = tags.filter((tag) => Array.isArray(tag) && tag[0] === "h" && typeof tag[1] === "string" && tag[1].trim());
  if (!REVIEW_WAKE_HEX.test(agent) || homes.length !== 1) return null;
  const channel = homes[0][1].trim();
  if (!channel || channel.length > 200) return null;
  const rawRoot = tags.find((tag) => Array.isArray(tag) && tag[0] === "e" && tag[3] === "root")?.[1]
    ?? tags.find((tag) => Array.isArray(tag) && tag[0] === "e" && tag[3] === "reply")?.[1]
    ?? event.id;
  const root = String(rawRoot ?? "").toLowerCase();
  if (!REVIEW_WAKE_HEX.test(root)) return null;
  return { agent, channel, root };
}

/** Remembers where each review was posted and, when a decision on it is saved,
 * wakes the agent that posted it there. `agents` and `relay`: the plugin's own
 * services (getters, so a missing one is only no wake); `hosted`: optional
 * Black 4 team directory (`hostOf` / `ensureHostOf` / `hostedAgents` /
 * `ensureHostedAgents`) so known cloud/hardware agents get one batched thread
 * `@mention` without double-waking local desktop agents; `moreToDecide`: whether
 * the person still has decisions in front of them; `report` hears a refused wake. */
function reviewWaker({ agents, relay, hosted, storage, placesKey = REVIEW_PLACES_KEY, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id), batchMs = REVIEW_WAKE_BATCH_MS,
  quietMs = REVIEW_WAKE_QUIET_MS, longestMs = REVIEW_WAKE_LONGEST_MS, now = () => Date.now(), moreToDecide = () => true, report } = {}) {
  // assetId -> Map<agentPubkey, { agent, channel, root, origin, key?, confirmed? }>
  const places = new Map();
  const batches = new Map(); // `${mode}:${keyOrAgent} ${channel} ${root}` -> { mode, place, decisions, timer }
  const woken = new Set(); // decisions already handed over
  let hydrated = false;
  let disposed = false;
  const disk = () => { try { return typeof storage === "function" ? storage() : storage; } catch { return undefined; } };
  const putPlace = (assetId, next) => {
    let byAgent = places.get(assetId);
    if (!byAgent) {
      byAgent = new Map();
      places.set(assetId, byAgent);
    } else {
      places.delete(assetId);
      places.set(assetId, byAgent);
    }
    const existing = byAgent.get(next.agent);
    if (existing?.confirmed && !next.confirmed && (!existing.origin || !next.origin || existing.origin === next.origin)) return;
    byAgent.delete(next.agent);
    byAgent.set(next.agent, next);
    while (byAgent.size > REVIEW_WAKE_AGENTS_PER_REVIEW) byAgent.delete(byAgent.keys().next().value);
    while (places.size > REVIEW_WAKE_PLACES) places.delete(places.keys().next().value);
  };
  const hydrate = () => {
    if (hydrated) return;
    hydrated = true;
    try {
      const raw = JSON.parse(disk()?.getItem?.(placesKey) ?? "null");
      if (!raw || raw.v !== 2 || !Array.isArray(raw.entries)) return;
      for (const pair of raw.entries) {
        if (!Array.isArray(pair) || pair.length !== 2) continue;
        const [assetId, list] = pair;
        if (typeof assetId !== "string" || !assetId || !Array.isArray(list)) continue;
        for (const entry of list) {
          if (!entry || typeof entry !== "object") continue;
          const agent = String(entry.agent ?? "").toLowerCase();
          const channel = typeof entry.channel === "string" ? entry.channel.trim() : "";
          const root = String(entry.root ?? "").toLowerCase();
          const origin = typeof entry.origin === "string" ? entry.origin : "";
          if (!REVIEW_WAKE_HEX.test(agent) || !channel || channel.length > 200 || !REVIEW_WAKE_HEX.test(root)) continue;
          if (!places.get(assetId)?.has(agent)) putPlace(assetId, { agent, channel, root, origin, confirmed: entry.confirmed === true });
        }
      }
    } catch {}
  };
  const persist = () => {
    const store = disk();
    if (!store?.setItem) return;
    try {
      const entries = [...places.entries()].map(([assetId, byAgent]) => [assetId, [...byAgent.values()].map((p) => ({
        agent: p.agent, channel: p.channel, root: p.root, ...(p.origin ? { origin: p.origin } : {}), ...(p.confirmed ? { confirmed: true } : {}),
      }))]);
      store.setItem(placesKey, JSON.stringify({ v: 2, entries }));
    } catch {}
  };
  const rememberPlace = (assetId, next) => {
    hydrate();
    putPlace(assetId, next);
    persist();
  };
  const viewing = () => {
    try {
      const connection = relay?.()?.snapshot?.();
      const snapshot = agents?.()?.snapshot?.();
      return {
        viewer: connection?.viewer ?? null,
        origin: connection?.origin ?? "",
        session: connection?.session ?? null,
        running: snapshot?.running ?? [],
        agents: snapshot?.agents ?? [],
      };
    } catch { return { viewer: null, origin: "", session: null, running: [], agents: [] }; }
  };
  const profileOf = (session, pubkey) => {
    try { return session?.profiles?.snapshot?.()?.get?.(pubkey) ?? null; } catch { return null; }
  };
  const normName = (value) => (typeof value === "string" ? value.trim().toLowerCase() : "");
  const nameMatches = (wanted, host, profile) => {
    const w = normName(wanted);
    if (!w) return false;
    return normName(host?.name) === w || normName(profile?.name) === w;
  };
  /** True once for each decision id; false when it was handed over already. */
  const first = (once) => {
    if (woken.has(once)) return false;
    woken.add(once);
    while (woken.size > REVIEW_WAKE_WOKEN) woken.delete(woken.values().next().value);
    return true;
  };
  /** Puts `saved` in the batch for local agent `key` at `place`. */
  const enqueue = (key, place, saved) => {
    const id = `local:${key} ${place.channel} ${place.root}`;
    let batch = batches.get(id);
    if (!batch) {
      batch = { mode: "local", place: { ...place, key }, decisions: [], timer: null };
      batches.set(id, batch);
      batch.timer = setTimer(() => flush(id), batchMs);
    }
    batch.decisions.push(saved);
  };
  /** Puts `saved` in the batch for a cloud/hardware agent: one message per agent and channel, whichever of its threads
   * the reviews are in, since its session is the channel's. Each decision starts the wait again, up to `longestMs`. */
  const enqueueCloud = (place, saved, hostName = "") => {
    const id = `cloud:${place.agent} ${place.channel} ${place.origin || ""}`;
    let batch = batches.get(id);
    if (!batch) {
      batch = { mode: "cloud", hostName, decisions: [], roots: new Set(), timer: null, since: now() };
      batches.set(id, batch);
    }
    batch.place = { ...place };
    batch.roots.add(place.root || "");
    if (!batch.hostName && hostName) batch.hostName = hostName;
    batch.decisions.push(saved);
    let more = true;
    try { more = moreToDecide() !== false; } catch {}
    if (batch.timer !== null) clearTimer(batch.timer);
    batch.timer = setTimer(() => flush(id), more ? Math.max(0, Math.min(quietMs, batch.since + longestMs - now())) : batchMs);
  };
  const sendCloudWake = (batch, id) => {
    const { viewer, origin, session, running } = viewing();
    const here = communityHost(origin);
    if (batch.place.origin && here && batch.place.origin !== here) {
      // Another community is open: the message belongs to this one, so it waits for the person to come back.
      if (!disposed && now() - batch.since < REVIEW_WAKE_ELSEWHERE_MS) {
        const joined = batches.get(id);
        if (joined) { joined.decisions.unshift(...batch.decisions); for (const root of batch.roots) joined.roots.add(root); joined.since = batch.since; }
        else { batches.set(id, batch); batch.timer = setTimer(() => flush(id), quietMs); }
      }
      return;
    }
    // Never double-wake if the agent is actually running locally on this computer now.
    if (reviewWakeAgent(running, batch.place.agent, viewer, origin)) return;
    const outbox = session?.outbox;
    if (!outbox?.supports?.(9) || typeof outbox.sendHeld !== "function") return;
    const profile = profileOf(session, batch.place.agent);
    const agentName = profile?.name || batch.hostName
      || batch.decisions.find((entry) => entry.executorAgent)?.executorAgent
      || batch.decisions.find((entry) => entry.producerAgent)?.producerAgent || "";
    const content = reviewCloudWakeText(batch.decisions, agentName, batch.roots.size > 1);
    // Closing Buzz or updating the plugin sends what is waiting: its delivery can't then depend on this copy still running.
    const standing = disposed ? () => true : () => !disposed;
    const tags = [
      ["h", batch.place.channel],
      ...(REVIEW_WAKE_HEX.test(batch.place.root ?? "") ? [["e", batch.place.root, "", "reply"]] : []),
      ["p", batch.place.agent],
    ];
    const recovery = reviewWakeRecovery(batch.decisions, batch.place.agent);
    let eventId;
    try {
      eventId = outbox.sendHeld({ kind: 9, content, tags }, async () => {}, recovery, standing);
    } catch (error) {
      report?.(Object.assign(new Error(`Could not wake cloud agent ${batch.place.agent.slice(0, 8)} for a review decision: ${plain(error?.message ?? error, 160)}`), { code: "wake" }));
      return;
    }
    if (session?.channelWrites?.delivered) {
      void Promise.resolve(session.channelWrites.delivered(eventId, standing, false, false))
        .then(() => outbox.acknowledge?.(eventId))
        .catch((error) => {
          report?.(Object.assign(new Error(`Could not deliver cloud wake to ${batch.place.agent.slice(0, 8)}: ${plain(error?.message ?? error, 160)}`), { code: "wake" }));
        });
    } else if (typeof outbox.acknowledge === "function") {
      void Promise.resolve(outbox.acknowledge(eventId)).catch(() => {});
    }
  };
  const flush = (id) => {
    const batch = batches.get(id);
    batches.delete(id);
    if (!batch) return;
    if (batch.mode === "cloud") {
      sendCloudWake(batch, id);
      return;
    }
    if (disposed) return;
    try {
      agents?.()?.wake?.(batch.place.key, { channel: batch.place.channel, root: batch.place.root, text: reviewWakeText(batch.decisions) });
    } catch (error) {
      // Not running here any more, or its queue is full: the decision stands either way.
      report?.(Object.assign(new Error(`Could not wake ${batch.place.key.slice(0, 8)} for a review decision: ${plain(error?.message ?? error, 160)}`), { code: "wake" }));
    }
  };
  /** Most recent local running agent post seen for `assetId` in community `here`. */
  const localPlaceFor = (assetId, viewer, origin, running) => {
    hydrate();
    const byAgent = places.get(assetId);
    if (!byAgent) return null;
    const here = communityHost(origin);
    let match = null;
    for (const entry of byAgent.values()) {
      if (entry.origin && here && entry.origin !== here) continue;
      const key = reviewWakeAgent(running, entry.agent, viewer, origin);
      if (key) match = { ...entry, key };
    }
    return match;
  };
  /** Remembered post by `agentPubkey` for `assetId` in community `here`, else matching `saved.buzz`. */
  const placeForAgent = (saved, agentPubkey, here) => {
    hydrate();
    const remembered = places.get(saved?.assetId)?.get(agentPubkey);
    if (remembered && (!remembered.origin || !here || remembered.origin === here)) return remembered;
    const buzz = saved?.buzz && typeof saved.buzz === "object" ? saved.buzz : null;
    if (!buzz) return null;
    const agent = String(buzz.agent ?? "").toLowerCase();
    const channel = typeof buzz.channel === "string" ? buzz.channel.trim() : "";
    const root = String(buzz.root ?? "").toLowerCase();
    if (agent !== agentPubkey || !channel || channel.length > 200) return null;
    return { agent, channel, root: REVIEW_WAKE_HEX.test(root) ? root : null, origin: here };
  };
  /** Look up the agent's own kind-9 post linking to `assetId` on the current community relay. */
  const lookupRelayPlace = async (session, agentPubkey, assetId, here) => {
    if (typeof session?.readRemote !== "function" || !assetId) return null;
    let events;
    try {
      events = await session.readRemote([{ kinds: [9], authors: [agentPubkey], limit: 50 }]);
    } catch { return null; }
    let best = null;
    let bestAt = -Infinity;
    for (const event of Array.isArray(events) ? events : []) {
      if (!event || event.kind !== 9 || String(event.pubkey ?? "").toLowerCase() !== agentPubkey) continue;
      if (!reviewAssetLinkedIn(event.content, assetId)) continue;
      const found = reviewEventPlace(event);
      if (!found) continue;
      const at = Number(event.created_at ?? 0);
      if (!best || at >= bestAt) {
        best = { ...found, origin: here, confirmed: true };
        bestAt = at;
      }
    }
    if (best) rememberPlace(assetId, best);
    return best;
  };
  /** Resolve the single verified cloud/hardware agent that matches `saved`'s
   * recorded producer or executor. Returns `{ pubkey, host }` or null (never
   * wakes an unverified or mismatched agent). */
  const resolveCloudAgent = async (saved, { viewer, origin, session, running }) => {
    const producerKey = REVIEW_WAKE_HEX.test(String(saved?.producerKey ?? "").toLowerCase())
      ? String(saved.producerKey).toLowerCase() : null;
    const executorName = normName(saved?.executorAgent);
    const producerName = normName(saved?.producerAgent);
    // Without a recorded producer or executor on the review, never guess which cloud agent to wake.
    if (!producerKey && !executorName && !producerName) return null;
    const fetchHost = async (pubkey) => {
      const sync = hosted?.hostOf?.(pubkey) ?? null;
      if (reviewHostedMachine(sync)) return sync;
      if (typeof hosted?.ensureHostOf === "function") return (await hosted.ensureHostOf(pubkey)) ?? null;
      return null;
    };
    const fetchAllHosted = async () => {
      const sync = hosted?.hostedAgents?.();
      if (sync instanceof Map && sync.size > 0) return sync;
      if (typeof hosted?.ensureHostedAgents === "function") {
        const loaded = await hosted.ensureHostedAgents();
        if (loaded instanceof Map) return loaded;
      }
      return sync instanceof Map ? sync : new Map();
    };
    const matchByName = async (wanted) => {
      if (!wanted) return null;
      const all = await fetchAllHosted();
      const hits = [];
      for (const [pubkey, host] of all) {
        if (!reviewHostedMachine(host) || (viewer && pubkey === viewer)) continue;
        if (reviewWakeAgent(running, pubkey, viewer, origin)) continue;
        if (nameMatches(wanted, host, profileOf(session, pubkey))) hits.push({ pubkey, host });
      }
      return hits.length === 1 ? hits[0] : null;
    };
    // If an explicit executor is recorded, honor it first (a review may have been handed off).
    if (executorName) {
      if (producerKey && (!viewer || producerKey !== viewer) && !reviewWakeAgent(running, producerKey, viewer, origin)) {
        const host = await fetchHost(producerKey);
        if (reviewHostedMachine(host) && nameMatches(executorName, host, profileOf(session, producerKey))) {
          return { pubkey: producerKey, host };
        }
      }
      return matchByName(executorName);
    }
    // Otherwise prefer the server-verified producerKey (cryptographically proven from NIP-98 publish).
    if (producerKey) {
      if ((viewer && producerKey === viewer) || reviewWakeAgent(running, producerKey, viewer, origin)) return null;
      const host = await fetchHost(producerKey);
      return reviewHostedMachine(host) ? { pubkey: producerKey, host } : null;
    }
    return matchByName(producerName);
  };
  /** Resolve the cloud agent + thread place (from remembered chat, server buzz, or relay lookup) and enqueue. */
  const scheduleCloud = (saved, once) => {
    if (disposed || woken.has(once)) return;
    void (async () => {
      const view = viewing();
      const here = communityHost(view.origin);
      const target = await resolveCloudAgent(saved, view);
      if (disposed || !target) return;
      const latest = viewing();
      const latestHere = communityHost(latest.origin);
      if (here && latestHere && here !== latestHere) return;
      if ((latest.viewer && target.pubkey === latest.viewer) || reviewWakeAgent(latest.running, target.pubkey, latest.viewer, latest.origin)) return;
      let place = placeForAgent(saved, target.pubkey, latestHere);
      if (!place) place = await lookupRelayPlace(latest.session, target.pubkey, saved.assetId, latestHere);
      if (disposed || !place) return;
      const after = viewing();
      const afterHere = communityHost(after.origin);
      if (place.origin && afterHere && place.origin !== afterHere) return;
      if (reviewWakeAgent(after.running, target.pubkey, after.viewer, after.origin)) return;
      if (!first(once)) return;
      enqueueCloud(place, saved, target.host?.name || "");
    })().catch(() => {});
  };
  return {
    /** A chat message carries review `assetId`: remembered per author so a
     * second agent quoting the link later never replaces the original agent's
     * post. Cloud agents are verified against Black 4's host list and the
     * review's recorded producer/executor before waking. */
    note(assetId, message) {
      if (typeof assetId !== "string" || !assetId) return;
      const place = reviewWakePlace(message);
      if (!place) return;
      const { viewer, origin, session, running } = viewing();
      const here = communityHost(origin);
      const key = reviewWakeAgent(running, place.agent, viewer, origin);
      if (key) {
        rememberPlace(assetId, { ...place, origin: here, key, confirmed: true });
        return;
      }
      if (!hosted || (viewer && place.agent === viewer)) return;
      const profile = profileOf(session, place.agent);
      const knownHosted = reviewHostedMachine(hosted?.hostOf?.(place.agent));
      const confirmed = knownHosted || message?.agentEnvelope === true || profile?.isAgent === true;
      if (!confirmed && (message?.agentEnvelope === false || profile?.isAgent === false)) return;
      rememberPlace(assetId, { ...place, origin: here, confirmed });
    },
    /** A decision this copy saved (the store's `onDecided`). */
    decided(saved) {
      if (!saved || !REVIEW_WAKE_VERBS[saved.verdict]) return;
      const once = saved.decision?.id ?? `${saved.businessId}/${saved.assetId}/${saved.key}/${saved.verdict}`;
      if (woken.has(once)) return;
      const { viewer, origin, running } = viewing();
      const local = localPlaceFor(saved.assetId, viewer, origin, running);
      if (local && REVIEW_WAKE_HEX.test(local.root ?? "")) {
        if (!first(once)) return;
        enqueue(local.key, local, saved);
        return;
      }
      if (hosted) {
        scheduleCloud(saved, once);
      }
    },
    /** A decision the server's feed lists (made on any device): wakes the agent
     * it names when that agent is one of the viewer's running here. The agent
     * is the one the review's stored Buzz place names, else the viewer's agent
     * called what the review recorded as its producer or executor. The wake
     * goes to the stored place, else where this copy saw the review posted;
     * with neither, nothing. A decision this copy saved itself wakes once. */
    heard(entry) {
      if (!entry || typeof entry !== "object" || !REVIEW_WAKE_VERBS[entry.verdict]) return;
      const assetId = typeof entry.assetId === "string" ? entry.assetId : "";
      const once = typeof entry.decisionId === "string" ? entry.decisionId : "";
      if (!assetId || !once || woken.has(once)) return;
      const { viewer, origin, running, agents: known } = viewing();
      const here = communityHost(origin);
      const buzz = entry.buzz && typeof entry.buzz === "object" ? entry.buzz : {};
      let pubkey = String(buzz.agent ?? "").toLowerCase();
      let key = REVIEW_WAKE_HEX.test(pubkey) ? reviewWakeAgent(running, pubkey, viewer, origin) : null;
      if (!key) {
        const named = reviewWakeNamed(known, running, entry.producerAgent, viewer, origin) ?? reviewWakeNamed(known, running, entry.executorAgent, viewer, origin);
        if (!named) return; // not this computer's agent: the copy running it hears the same feed
        ({ key, pubkey } = named);
      }
      const channel = typeof buzz.channel === "string" ? buzz.channel.trim() : "";
      const root = String(buzz.root ?? "").toLowerCase();
      hydrate();
      const remembered = places.get(assetId)?.get(pubkey) ?? null;
      const sameOrigin = remembered && (!remembered.origin || !here || remembered.origin === here);
      const place = channel && channel.length <= 200 && REVIEW_WAKE_HEX.test(root) ? { agent: pubkey, channel, root }
        : sameOrigin ? { agent: pubkey, channel: remembered.channel, root: remembered.root } : null;
      if (!place || !first(once)) return;
      enqueue(key, place, { businessId: entry.businessId, businessName: entry.businessName, assetId, key: entry.itemKey, verdict: entry.verdict,
        title: entry.title, decision: { id: once, reviewer: entry.reviewer } });
    },
    /** Whether one of the viewer's agents runs here: when none does, there is nothing to wake. */
    awake() {
      const { viewer, running } = viewing();
      return running.some((agent) => agent?.key && (!viewer || agent.owner === viewer));
    },
    /** Sends every message still being held back: the window is closing. */
    flush() {
      for (const [id, batch] of [...batches]) if (batch.mode === "cloud") { clearTimer(batch.timer); flush(id); }
    },
    dispose() {
      disposed = true;
      for (const [id, batch] of [...batches]) { clearTimer(batch.timer); if (batch.mode === "cloud") { try { flush(id); } catch {} } }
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
        try { waker.heard(entry); } catch {}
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
