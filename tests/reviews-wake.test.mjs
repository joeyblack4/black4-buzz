// A decision made in Buzz wakes the agent that posted the review, in the
// review's thread, so nobody has to tell it "approved". Fake MCP answers, a
// fake agents service and a hand-turned clock; fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";

const { reviewData, reviewWaker, reviewWakeText, reviewCloudWakeText, reviewWakePlace, reviewWakeAgent, reviewWakeNamed, reviewBuzzPlaceMeta, reviewDecisionFeed, REVIEW_FEED_SEEN_KEY, REVIEW_PLACES_KEY, REVIEW_UNDO_MS } = await freshPlugin();

const OWNER = "a".repeat(64);
const AGENT = "b".repeat(64);
const OTHER = "c".repeat(64);
const ROOT = "d".repeat(64);
const MESSAGE = "e".repeat(64);
const ORIGIN = "https://crumb.communities.example";
const token = (n) => `b4rd_${String(n).padEnd(43, "x")}`;
const tool = (data, meta) => ({ structuredContent: { data }, content: [{ type: "text", text: JSON.stringify({ data }) }], ...(meta ? { _meta: { "ai.black4/review-card": meta } } : {}) });

/** A fictional review: a bakery's menu change with two items, decidable in the card. */
function bakery() {
  const item = (key) => ({ key, version: 1, title: `Change ${key}`, workType: "storefront_content", status: "awaiting_decision", decidable: true, decision: null,
    card: { question: `Change the ${key}?` } });
  return { kind: "black4_review", businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", version: 1,
    items: [item("hero"), item("price")], decideIn: "card" };
}

/** The store and the waker over a scripted MCP, fake agents and a manual clock. */
function rig({ running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: `wss://crumb.communities.example` }], agents: known = [], wakeThrows = false, feed = null } = {}) {
  let clock = 1_000_000;
  const timers = new Map();
  let serial = 0;
  let minted = 0;
  const setTimer = (fn, ms) => { const id = ++serial; timers.set(id, { fn, at: clock + ms }); return id; };
  const clearTimer = (id) => timers.delete(id);
  const feedCalls = [];
  const call = async (name, args) => {
    if (name === "review_decision_feed") {
      feedCalls.push(args);
      const answer = feed?.(args);
      if (answer instanceof Error) return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: answer.message, message: answer.message } }) }] };
      return tool(answer);
    }
    if (name === "open_review") {
      const value = bakery();
      const tokens = Object.fromEntries(value.items.map((item) => [item.key, { token: token(++minted), version: 1, expiresAt: new Date(clock + 15 * 60 * 1000).toISOString() }]));
      return tool(value, { decisionTokens: tokens, previews: {}, beforePreviews: {} });
    }
    if (name === "decide_review_item") return tool({ decision: { id: `d-${args.itemKey}`, itemKey: args.itemKey, verdict: args.verdict, reviewer: "Pat",
      executionStatus: args.verdict === "approved" ? "pending" : "not_applicable" } });
    throw new Error(`unexpected ${name}`);
  };
  const store = reviewData(call, { now: () => clock, setTimer, clearTimer });
  const wakes = [];
  const agents = { snapshot: () => ({ running, agents: known }), wake: (key, wake) => { if (wakeThrows) throw new Error("queue full"); wakes.push({ key, ...wake }); } };
  const relay = { snapshot: () => ({ status: "ready", viewer: OWNER, origin: ORIGIN }) };
  const waker = reviewWaker({ agents: () => agents, relay: () => relay, setTimer, clearTimer });
  store.onDecided((saved) => waker.decided(saved));
  // The feed's cursor on this computer: a fake localStorage.
  const disk = new Map();
  const storage = { getItem: (key) => disk.get(key) ?? null, setItem: (key, value) => disk.set(key, value) };
  const reader = reviewDecisionFeed({ call, waker, storage: () => storage });
  const cursor = () => JSON.parse(disk.get(REVIEW_FEED_SEEN_KEY) ?? "null")?.seq ?? null;
  const seed = (seq) => disk.set(REVIEW_FEED_SEEN_KEY, JSON.stringify({ v: 1, seq }));
  const advance = async (ms) => {
    clock += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= clock) { timers.delete(id); timer.fn(); }
    await settle();
  };
  const decide = async (key, verdict = "approved", feedback = "") => {
    const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
    const item = review.items.find((entry) => entry.key === key);
    assert.ok(store.propose({ review, item, verdict, feedback }), `proposed ${key}`);
  };
  /** Past the Undo window, then past the wake's batch window. */
  const finish = async () => { await advance(REVIEW_UNDO_MS); await advance(1500); };
  return { store, waker, wakes, advance, decide, finish, reader, feedCalls, cursor, seed };
}
/** A decision the server's feed lists, on the bakery review; `buzz` is the place start_review stored. */
const heard = (n, over = {}) => ({ seq: n, decisionId: `d-feed-${n}`, verdict: "approved", decidedAt: "2026-12-12T20:00:00Z", reviewer: "Chris", businessId: "business-crumb", businessName: "Crumb & Co",
  assetId: "rv_bakery", version: 1, itemKey: "hero", title: "Change the hero?", reviewTitle: "Menu", producerAgent: null, executorAgent: null, buzz: { channel: "chan-ads", root: ROOT, agent: AGENT }, ...over });
const page = (decisions, { latestSeq = decisions.at(-1)?.seq ?? 0, more = false } = {}) => ({ latestSeq, more, decisions });
const posted = (authorId = AGENT) => ({ id: MESSAGE, channelId: "chan-ads", authorId, threadRootId: ROOT, content: "https://app.black4.ai/r/rv_bakery" });

test("a review message's place: its author, channel and thread root (the message itself when it opens the thread)", () => {
  assert.deepEqual(reviewWakePlace(posted()), { agent: AGENT, channel: "chan-ads", root: ROOT });
  assert.deepEqual(reviewWakePlace({ ...posted(), threadRootId: undefined }), { agent: AGENT, channel: "chan-ads", root: MESSAGE });
  assert.equal(reviewWakePlace({ ...posted(), authorId: "not-a-key" }), null);
  assert.equal(reviewWakePlace({ ...posted(), channelId: "" }), null);
  assert.equal(reviewWakePlace(null), null);
});

test("only the viewer's own agent, running here in this community, is woken", () => {
  const mine = { key: AGENT, pubkey: AGENT, owner: OWNER, relay: "wss://crumb.communities.example" };
  assert.equal(reviewWakeAgent([mine], AGENT, OWNER, ORIGIN), AGENT);
  assert.equal(reviewWakeAgent([{ ...mine, owner: OTHER }], AGENT, OWNER, ORIGIN), null, "someone else's agent");
  assert.equal(reviewWakeAgent([{ ...mine, relay: "wss://elsewhere.example" }], AGENT, OWNER, ORIGIN), null, "running for another community");
  assert.equal(reviewWakeAgent([mine], OTHER, OWNER, ORIGIN), null, "not running here");
});

test("approving in Buzz wakes the agent that posted the review, in its thread, once for a bulk approval", async () => {
  const { waker, wakes, advance, decide } = rig();
  waker.note("rv_bakery", posted());
  await decide("hero");
  await decide("price");
  await advance(REVIEW_UNDO_MS);
  assert.equal(wakes.length, 0, "decisions in one burst wait to go together");
  await advance(1500);
  assert.equal(wakes.length, 1);
  const [wake] = wakes;
  assert.equal(wake.key, AGENT);
  assert.equal(wake.channel, "chan-ads");
  assert.equal(wake.root, ROOT);
  assert.match(wake.text, /^Pat decided in Black 4 Reviews/);
  assert.match(wake.text, /approved “Change the hero\?”/);
  assert.match(wake.text, /approved “Change the price\?”/);
  assert.match(wake.text, /review rv_bakery, item hero/);
  assert.match(wake.text, /Read each decision back from Black 4 first/);
  assert.match(wake.text, /apply_approved_change/);
  assert.doesNotMatch(wake.text, /new version/);
  await advance(60_000);
  assert.equal(wakes.length, 1, "never twice");
});

test("Undo sends nothing and wakes nobody", async () => {
  const { store, waker, wakes, advance, decide } = rig();
  waker.note("rv_bakery", posted());
  await decide("hero");
  store.undo(store.receipts()[0].id);
  await advance(REVIEW_UNDO_MS + 5000);
  assert.equal(wakes.length, 0);
});

test("asking for changes passes their note on and asks for a new version", async () => {
  const { waker, wakes, decide, finish } = rig();
  waker.note("rv_bakery", posted());
  await decide("hero", "changes_requested", "Keep rye on weekends.");
  await finish();
  assert.equal(wakes.length, 1);
  assert.match(wakes[0].text, /asked for changes on “Change the hero\?”/);
  assert.match(wakes[0].text, /Their note: Keep rye on weekends\./);
  assert.match(wakes[0].text, /new version/);
  assert.doesNotMatch(wakes[0].text, /apply_approved_change/);
});

test("no wake for a review a person posted, an agent not running here, or a review never seen in a chat", async () => {
  for (const [label, setup] of [
    ["a person posted it", (waker) => waker.note("rv_bakery", posted(OWNER))],
    ["never seen in a chat", () => {}],
  ]) {
    const { waker, wakes, decide, finish } = rig();
    setup(waker);
    await decide("hero");
    await finish();
    assert.equal(wakes.length, 0, label);
  }
  const stopped = rig({ running: [] });
  stopped.waker.note("rv_bakery", posted());
  await stopped.decide("hero");
  await stopped.finish();
  assert.equal(stopped.wakes.length, 0, "not running here");
});

test("an agent that stopped after its card showed is not woken, and a refused wake breaks nothing", async () => {
  const running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: "wss://crumb.communities.example" }];
  const { waker, wakes, decide, store, finish } = rig({ running });
  waker.note("rv_bakery", posted());
  running.length = 0;
  await decide("hero");
  await finish();
  assert.equal(wakes.length, 0);
  assert.equal(store.receipts()[0].state, "saved");

  const refused = rig({ wakeThrows: true });
  refused.waker.note("rv_bakery", posted());
  await refused.decide("hero");
  await refused.finish();
  assert.equal(refused.store.receipts()[0].state, "saved", "the decision stands");
});

test("the wake's words: the reviewer's name, each item, and only the steps its verdicts need", () => {
  const text = reviewWakeText([{ businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", key: "hero", verdict: "rejected",
    title: "Change the hero?", feedback: "Not this season.", decision: { reviewer: "Pat" } }]);
  assert.match(text, /^Pat decided/);
  assert.match(text, /rejected “Change the hero\?” \(business Crumb & Co \(business-crumb\), review rv_bakery, item hero\)/);
  assert.match(text, /Rejected: don't carry it out/);
  assert.doesNotMatch(text, /Approved:/);
});

test("the same decision heard twice (a recheck after an unsure answer) wakes once", async () => {
  const { waker, wakes, advance } = rig();
  waker.note("rv_bakery", posted());
  const saved = { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", key: "hero", verdict: "approved", title: "Change the hero?",
    decision: { id: "d-hero", reviewer: "Pat" } };
  waker.decided(saved);
  await advance(1500);
  waker.decided(saved);
  await advance(1500);
  assert.equal(wakes.length, 1);
});

// ---- decisions made on another device: the server's feed -------------------

test("start_review from an agent running here carries the review's Buzz place for the server; nothing for anyone else", () => {
  const running = [{ key: "k-agent", pubkey: AGENT, owner: OWNER }];
  assert.deepEqual(reviewBuzzPlaceMeta(running, { key: "k-agent" }, { channel: "chan-ads", root: ROOT }), { channel: "chan-ads", root: ROOT, agent: AGENT });
  assert.deepEqual(reviewBuzzPlaceMeta(running, { key: "k-agent" }, { channel: "chan-ads" }), { channel: "chan-ads", root: null, agent: AGENT }, "outside a thread, no root");
  assert.deepEqual(reviewBuzzPlaceMeta(running, { key: "k-agent" }, { channel: "chan-ads", root: ROOT.toUpperCase() }), { channel: "chan-ads", root: ROOT, agent: AGENT }, "hex lowered");
  assert.equal(reviewBuzzPlaceMeta(running, { key: "k-agent" }, {}), null, "in no channel");
  assert.equal(reviewBuzzPlaceMeta(running, { key: "k-other" }, { channel: "chan-ads", root: ROOT }), null, "not running here");
  assert.equal(reviewBuzzPlaceMeta([{ key: "k-agent", pubkey: "npub1notkey", owner: OWNER }], { key: "k-agent" }, { channel: "chan-ads", root: ROOT }), null, "no usable key");
  assert.equal(reviewBuzzPlaceMeta([], { key: "k-agent" }, { channel: "chan-ads", root: ROOT }), null);
});

test("a decision made on another device wakes the agent the stored place names, in that thread, with no card ever seen here", async () => {
  const { wakes, reader, feedCalls, cursor, seed, advance } = rig({ feed: (args) => page([heard(7)], { latestSeq: 7 }) });
  seed(6);
  await reader.poll();
  assert.deepEqual(feedCalls, [{ afterSeq: 6 }]);
  assert.equal(wakes.length, 0, "batched like a local decision");
  await advance(1500);
  assert.equal(wakes.length, 1);
  assert.equal(wakes[0].key, AGENT);
  assert.equal(wakes[0].channel, "chan-ads");
  assert.equal(wakes[0].root, ROOT);
  assert.match(wakes[0].text, /^Chris decided in Black 4 Reviews/);
  assert.match(wakes[0].text, /approved “Change the hero\?” \(business Crumb & Co \(business-crumb\), review rv_bakery, item hero\)/);
  assert.match(wakes[0].text, /Read each decision back from Black 4 first/);
  assert.equal(cursor(), 7, "the cursor moved past it");
  await reader.poll();
  assert.deepEqual(feedCalls.at(-1), { afterSeq: 7 });
  await advance(1500);
  assert.equal(wakes.length, 1, "never twice");
});

test("a decision made here wakes once: saved locally, then heard from the feed (and the other way round)", async () => {
  const feed = (args) => page([heard(8, { decisionId: "d-hero" })], { latestSeq: 8 });
  const local = rig({ feed });
  local.seed(7);
  local.waker.note("rv_bakery", posted());
  await local.decide("hero");
  await local.finish();
  assert.equal(local.wakes.length, 1, "the local save woke it");
  await local.reader.poll();
  await local.advance(1500);
  assert.equal(local.wakes.length, 1, "the feed's copy of the same decision adds nothing");

  const remote = rig({ feed });
  remote.seed(7);
  remote.waker.note("rv_bakery", posted());
  await remote.reader.poll();
  await remote.advance(1500);
  assert.equal(remote.wakes.length, 1, "heard first");
  await remote.decide("hero");
  await remote.finish();
  assert.equal(remote.wakes.length, 1, "then saved here: still once");
});

test("with none of the viewer's agents running here, the feed is never read and nothing wakes", async () => {
  for (const [label, running] of [["no agent", []], ["someone else's agent", [{ key: OTHER, pubkey: OTHER, owner: OTHER, relay: "wss://crumb.communities.example" }]]]) {
    const { wakes, reader, feedCalls, cursor } = rig({ running, feed: () => page([heard(9)], { latestSeq: 9 }) });
    await reader.poll();
    assert.equal(feedCalls.length, 0, `${label}: no read`);
    assert.equal(cursor(), null, `${label}: no cursor`);
    assert.equal(wakes.length, 0, label);
  }
});

test("a decision whose place names an agent not running here falls back to the viewer's agent of the review's producer or executor name", async () => {
  const known = [{ name: "Crumb Agent", pubkey: AGENT, owner: OWNER }, { name: "Stranger", pubkey: OTHER, owner: OTHER }];
  const byProducer = rig({ agents: known, feed: () => page([heard(10, { buzz: { channel: "chan-ads", root: ROOT, agent: OTHER }, producerAgent: "crumb agent" })], { latestSeq: 10 }) });
  byProducer.seed(9);
  await byProducer.reader.poll();
  await byProducer.advance(1500);
  assert.equal(byProducer.wakes.length, 1, "by producer name, case aside");
  assert.equal(byProducer.wakes[0].key, AGENT);
  assert.equal(byProducer.wakes[0].root, ROOT, "at the stored place");

  const byExecutor = rig({ agents: known, feed: () => page([heard(10, { buzz: { channel: "chan-ads", root: ROOT, agent: null }, producerAgent: "Nobody Here", executorAgent: "Crumb Agent" })], { latestSeq: 10 }) });
  byExecutor.seed(9);
  await byExecutor.reader.poll();
  await byExecutor.advance(1500);
  assert.equal(byExecutor.wakes.length, 1, "by executor name");

  const nobody = rig({ agents: known, feed: () => page([heard(10, { buzz: { channel: "chan-ads", root: ROOT, agent: null }, producerAgent: "Stranger" })], { latestSeq: 10 }) });
  nobody.seed(9);
  await nobody.reader.poll();
  await nobody.advance(1500);
  assert.equal(nobody.wakes.length, 0, "someone else's agent is never woken");
  assert.equal(nobody.cursor(), 10, "but the decision is past");
  assert.equal(reviewWakeNamed(known, [{ key: AGENT, pubkey: AGENT, owner: OWNER }], "Crumb Agent", OWNER, ORIGIN)?.key, AGENT);
  assert.equal(reviewWakeNamed(known, [], "Crumb Agent", OWNER, ORIGIN), null, "named but not running");
  assert.equal(reviewWakeNamed(known, [{ key: AGENT, pubkey: AGENT, owner: OWNER }], "", OWNER, ORIGIN), null);
});

test("without a stored place, the wake goes where this copy saw the review posted; with neither, nowhere", async () => {
  const seen = rig({ feed: () => page([heard(11, { buzz: { channel: null, root: null, agent: AGENT } })], { latestSeq: 11 }) });
  seen.seed(10);
  seen.waker.note("rv_bakery", posted());
  await seen.reader.poll();
  await seen.advance(1500);
  assert.equal(seen.wakes.length, 1);
  assert.equal(seen.wakes[0].root, ROOT);
  assert.equal(seen.wakes[0].channel, "chan-ads");

  const unseen = rig({ feed: () => page([heard(11, { buzz: { channel: "chan-ads", root: null, agent: AGENT } })], { latestSeq: 11 }) });
  unseen.seed(10);
  await unseen.reader.poll();
  await unseen.advance(1500);
  assert.equal(unseen.wakes.length, 0);
  assert.equal(unseen.cursor(), 11);
});

test("the first read only takes latestSeq as the cursor: decisions from before wake nobody", async () => {
  const answers = [];
  const { wakes, reader, feedCalls, cursor, advance } = rig({ feed: (args) => { answers.push(args); return args.afterSeq == null ? page([], { latestSeq: 42 }) : page([heard(43)], { latestSeq: 43 }); } });
  await reader.poll();
  assert.deepEqual(feedCalls, [{}], "no afterSeq: latestSeq alone");
  assert.equal(cursor(), 42);
  await advance(1500);
  assert.equal(wakes.length, 0);
  await reader.poll();
  assert.deepEqual(feedCalls.at(-1), { afterSeq: 42 });
  await advance(1500);
  assert.equal(wakes.length, 1, "what came after wakes");
  assert.equal(cursor(), 43);
});

test("the feed is read page by page while more follow, and one poll runs at a time", async () => {
  const r = rig({ feed: (args) => args.afterSeq < 2 ? page([heard(1), heard(2, { itemKey: "price", title: "Change the price?" })], { latestSeq: 3, more: true }) : page([heard(3)], { latestSeq: 3 }) });
  r.seed(0);
  await Promise.all([r.reader.poll(), r.reader.poll()]);
  assert.deepEqual(r.feedCalls, [{ afterSeq: 0 }, { afterSeq: 2 }], "two pages, one flight");
  assert.equal(r.cursor(), 3);
  await r.advance(1500);
  assert.equal(r.wakes.length, 1, "one thread: one wake for all three");
  assert.match(r.wakes[0].text, /Change the price\?/);
});

test("an older server without the feed, or a refusal, is silently nothing: no wake, the cursor untouched", async () => {
  for (const [label, feed] of [["unknown tool", () => new Error("unknown_tool")], ["refused", () => new Error("forbidden")], ["nonsense", () => ({ latestSeq: "soon" })]]) {
    const { wakes, reader, cursor, seed, advance } = rig({ feed });
    seed(5);
    await reader.poll();
    await advance(1500);
    assert.equal(wakes.length, 0, label);
    assert.equal(cursor(), 5, `${label}: cursor stays`);
    const fresh = rig({ feed });
    await fresh.reader.poll();
    assert.equal(fresh.cursor(), null, `${label}: no cursor seeded from nothing`);
  }
});

// ---- cloud / hardware agents: batched thread @mention via session.outbox ---

const CLOUD_AGENT = "f".repeat(64);
const CLOUD_AGENT_2 = "9".repeat(64);
const TEAMMATE = "1".repeat(64);

/** Harness with a fake Buzz native outbox, relay readRemote, profiles, and hosted-agent lookup. */
function cloudRig({ running = [], hostedMap = new Map([[CLOUD_AGENT, { kind: "cloud", businessId: "business-crumb", name: "Cloud Helper" }]]),
  asyncHostLookup = false, profiles = new Map([[CLOUD_AGENT, { name: "Cloud Helper", isAgent: true }], [CLOUD_AGENT_2, { name: "Other Cloud Bot", isAgent: true }], [TEAMMATE, { name: "Sam", isAgent: false }]]),
  origin = ORIGIN, outboxSupports = true, disk = new Map(), reviewBuzz = null,
  producer = { agent: "Cloud Helper", agentKey: CLOUD_AGENT, verified: { person: true, agentKey: true } },
  executorAgent = null, relayEvents = [] } = {}) {
  let clock = 2_000_000;
  let more = false; // whether the person still has decisions in front of them
  const timers = new Map();
  let serial = 0;
  let minted = 0;
  const setTimer = (fn, ms) => { const id = ++serial; timers.set(id, { fn, at: clock + ms }); return id; };
  const clearTimer = (id) => timers.delete(id);
  const readRemoteCalls = [];
  const call = async (name, args) => {
    if (name === "open_review") {
      const base = bakery();
      const value = {
        ...base,
        items: base.items.map((item) => ({ ...item, ...(producer ? { producer } : {}), ...(executorAgent ? { executorAgent } : {}) })),
        ...(reviewBuzz ? { buzz: reviewBuzz } : {}),
      };
      const tokens = Object.fromEntries(value.items.map((item) => [item.key, { token: token(++minted), version: 1, expiresAt: new Date(clock + 15 * 60 * 1000).toISOString() }]));
      return tool(value, { decisionTokens: tokens, previews: {}, beforePreviews: {} });
    }
    if (name === "decide_review_item") return tool({ decision: { id: `d-${args.itemKey}`, itemKey: args.itemKey, verdict: args.verdict, reviewer: "Pat",
      executionStatus: args.verdict === "approved" ? "pending" : "not_applicable" } });
    throw new Error(`unexpected ${name}`);
  };
  const store = reviewData(call, { now: () => clock, setTimer, clearTimer });
  const wakes = [];
  const sent = [];
  const acknowledged = [];
  let seq = 0;
  const session = {
    profiles: { snapshot: () => profiles },
    readRemote: async (filters) => {
      readRemoteCalls.push(filters);
      return relayEvents;
    },
    outbox: {
      supports: (kind) => outboxSupports && kind === 9,
      sendHeld(input, hold, recovery, active) {
        assert.equal(active(), true);
        const id = (++seq).toString(16).padStart(64, "0");
        sent.push({ id, ...input, recovery });
        void Promise.resolve(hold(id));
        return id;
      },
      acknowledge: async (id) => { acknowledged.push(id); },
    },
    channelWrites: { delivered: async () => {} },
  };
  const agents = { snapshot: () => ({ running, agents: [] }), wake: (key, wake) => { wakes.push({ key, ...wake }); } };
  let currentOrigin = origin;
  const relay = { snapshot: () => ({ status: "ready", viewer: OWNER, origin: currentOrigin, session }) };
  const hosted = {
    hostOf: (pk) => (asyncHostLookup ? null : (hostedMap.get(String(pk ?? "").toLowerCase()) ?? null)),
    ensureHostOf: async (pk) => hostedMap.get(String(pk ?? "").toLowerCase()) ?? null,
    hostedAgents: () => (asyncHostLookup ? new Map() : new Map(hostedMap)),
    ensureHostedAgents: async () => new Map(hostedMap),
  };
  const storage = { getItem: (key) => disk.get(key) ?? null, setItem: (key, value) => disk.set(key, value) };
  const waker = reviewWaker({ agents: () => agents, relay: () => relay, hosted, storage: () => storage, setTimer, clearTimer, now: () => clock, moreToDecide: () => more });
  store.onDecided((saved) => waker.decided(saved));
  const advance = async (ms) => {
    clock += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= clock) { timers.delete(id); timer.fn(); }
    await settle();
  };
  const decide = async (key, verdict = "approved", feedback = "") => {
    const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
    const item = review.items.find((entry) => entry.key === key);
    assert.ok(store.propose({ review, item, verdict, feedback }), `proposed ${key}`);
  };
  const finish = async () => { await advance(REVIEW_UNDO_MS); await advance(1500); };
  return { store, waker, wakes, sent, acknowledged, readRemoteCalls, advance, decide, finish, disk, setOrigin: (next) => { currentOrigin = next; }, setMore: (next) => { more = next; } };
}

test("cloud agent bulk approval sends one short batched kind-9 reply with NIP-10 reply tag in the review thread", async () => {
  const { waker, wakes, sent, acknowledged, advance, decide } = cloudRig();
  waker.note("rv_bakery", { ...posted(CLOUD_AGENT), agentEnvelope: true });
  await decide("hero");
  await decide("price");
  await advance(REVIEW_UNDO_MS);
  assert.equal(sent.length, 0, "batched across the 1500ms window");
  await advance(1500);
  assert.equal(wakes.length, 0, "local IPC wake never called for cloud agent");
  assert.equal(sent.length, 1, "one short reply for the whole batch");
  assert.deepEqual(acknowledged, [sent[0].id]);
  assert.equal(sent[0].kind, 9);
  assert.deepEqual(sent[0].tags, [["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]);
  assert.match(sent[0].content, /^@Cloud Helper Approved 2 items/);
  assert.match(sent[0].content, /check review_inbox/);
  assert.match(sent[0].content, /Change the hero\?/);
  assert.match(sent[0].content, /Change the price\?/);
});

test("deciding one after another sends a cloud agent one message, once the person pauses, and soon after the last one", async () => {
  const saved = (n, root = ROOT) => ({ businessId: "business-crumb", assetId: `rv_${n}`, key: "hero", title: `Change ${n}`, verdict: "approved", decision: { id: `d-${n}` },
    producerAgent: "Cloud Helper", producerKey: CLOUD_AGENT, buzz: { agent: CLOUD_AGENT, channel: "chan-ads", root } });
  const rig = cloudRig();
  rig.setMore(true);
  for (let n = 1; n <= 4; n++) { rig.waker.decided(saved(n)); await rig.advance(0); await rig.advance(15_000); }
  assert.equal(rig.sent.length, 0, "still going");
  rig.setMore(false);
  rig.waker.decided(saved(5)); await rig.advance(0);
  await rig.advance(0);
  await rig.advance(1500);
  assert.equal(rig.sent.length, 1, "the last one sends them without the wait");
  assert.match(rig.sent[0].content, /^@Cloud Helper Approved 5 items .*report back here\.$/);

  // A pause of 20 seconds sends them, with more still to decide; someone who never pauses waits 90 seconds at most.
  const paused = cloudRig();
  paused.setMore(true);
  paused.waker.decided(saved(1)); await paused.advance(0);
  await paused.advance(19_000);
  assert.equal(paused.sent.length, 0);
  await paused.advance(1000);
  assert.equal(paused.sent.length, 1);
  const steady = cloudRig();
  steady.setMore(true);
  for (let n = 1; n <= 10; n++) { steady.waker.decided(saved(n)); await steady.advance(0); await steady.advance(10_000); }
  assert.equal(steady.sent.length, 1, "told within 90 seconds");
  assert.match(steady.sent[0].content, /Approved 9 items/);

  // Reviews posted in several threads of a channel are still one message, and it says where the answers go.
  const threads = cloudRig();
  threads.waker.decided(saved(1)); await threads.advance(0);
  threads.waker.decided(saved(2, "c".repeat(64))); await threads.advance(0);
  await threads.advance(1500);
  await threads.advance(1500);
  assert.equal(threads.sent.length, 1);
  assert.match(threads.sent[0].content, /report each back where you posted it\.$/);
});

test("a message being held back is sent when Buzz closes or the plugin stops, and waits for its own community", async () => {
  const saved = { businessId: "business-crumb", assetId: "rv_1", key: "hero", title: "Change 1", verdict: "approved", decision: { id: "d-1" }, producerAgent: "Cloud Helper", producerKey: CLOUD_AGENT,
    buzz: { agent: CLOUD_AGENT, channel: "chan-ads", root: ROOT } };
  for (const end of ["flush", "dispose"]) {
    const rig = cloudRig();
    rig.setMore(true);
    rig.waker.decided(saved); await rig.advance(0);
    await rig.advance(1000);
    rig.waker[end]();
    assert.equal(rig.sent.length, 1, end);
    await rig.advance(60_000);
    assert.equal(rig.sent.length, 1, `${end}: never twice`);
  }
  const away = cloudRig();
  away.setMore(true);
  away.waker.decided(saved); await away.advance(0);
  await away.advance(1000);
  away.setOrigin("wss://elsewhere.example");
  await away.advance(40_000);
  assert.equal(away.sent.length, 0, "never posted in another community");
  away.setOrigin(ORIGIN);
  await away.advance(20_000);
  assert.equal(away.sent.length, 1);
});

test("cloud wake never double-wakes a local agent running here or on another person's desktop", async () => {
  // Another person's local desktop agent (not running here AND not on a cloud/hardware host).
  const peerLocal = cloudRig({
    running: [],
    hostedMap: new Map(),
    producer: { agent: "Mac Helper", agentKey: AGENT, verified: { person: true, agentKey: true } },
  });
  peerLocal.waker.note("rv_bakery", { ...posted(AGENT), agentEnvelope: true });
  await peerLocal.decide("hero");
  await peerLocal.finish();
  assert.equal(peerLocal.wakes.length, 0);
  assert.equal(peerLocal.sent.length, 0, "no @mention for another desktop's local agent (review_decision_feed wakes it)");

  // Viewer's own local agent running here: uses local IPC wake, never outbox @mention.
  const localHere = cloudRig({
    running: [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: "wss://crumb.communities.example" }],
    hostedMap: new Map([[AGENT, { kind: "cloud", businessId: "business-crumb", name: "Local Helper" }]]),
    producer: { agent: "Local Helper", agentKey: AGENT, verified: { person: true, agentKey: true } },
  });
  localHere.waker.note("rv_bakery", posted(AGENT));
  await localHere.decide("hero");
  await localHere.finish();
  assert.equal(localHere.wakes.length, 1, "local IPC wake fires");
  assert.equal(localHere.sent.length, 0, "never also posts an outbox @mention");
});

test("cloud wake resolves asynchronously when the host list finishes loading after approval", async () => {
  const { waker, sent, decide, finish } = cloudRig({ asyncHostLookup: true });
  waker.note("rv_bakery", { ...posted(CLOUD_AGENT), agentEnvelope: true });
  await decide("hero");
  await finish();
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].tags, [["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]);
  assert.match(sent[0].content, /^@Cloud Helper Approved “Change the hero\?” — check review_inbox/);
});

test("a second cloud agent quoting the review link never hijacks the wake, mismatched/missing producer sends nothing, and private notes stay out of chat", async () => {
  const bothHosted = new Map([
    [CLOUD_AGENT, { kind: "cloud", businessId: "business-crumb", name: "Cloud Helper" }],
    [CLOUD_AGENT_2, { kind: "cloud", businessId: "business-crumb", name: "Other Cloud Bot" }],
  ]);
  const r = cloudRig({ hostedMap: bothHosted });
  // Original cloud agent posts the review in #chan-ads.
  r.waker.note("rv_bakery", { ...posted(CLOUD_AGENT), agentEnvelope: true });
  // A second cloud agent posts the same link later in a completely different channel.
  const otherRoot = "8".repeat(64);
  r.waker.note("rv_bakery", { id: otherRoot, channelId: "chan-other", authorId: CLOUD_AGENT_2, threadRootId: otherRoot, content: "https://app.black4.ai/r/rv_bakery", agentEnvelope: true });
  // Reviewer leaves a private note.
  await r.decide("hero", "changes_requested", "Confidential margin target is 42%.");
  await r.finish();
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.sent[0].tags, [["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]], "wakes the original producer in its own channel, never the second agent");
  assert.doesNotMatch(r.sent[0].content, /Confidential|42%/, "reviewer's private note is never posted in chat");
  assert.match(r.sent[0].content, /check review_inbox/);

  // Only the second cloud agent posted the link, never the actual producer -> sends nothing.
  const wrongPoster = cloudRig({ hostedMap: bothHosted });
  wrongPoster.waker.note("rv_bakery", { id: otherRoot, channelId: "chan-other", authorId: CLOUD_AGENT_2, threadRootId: otherRoot, content: "https://app.black4.ai/r/rv_bakery", agentEnvelope: true });
  await wrongPoster.decide("hero");
  await wrongPoster.finish();
  assert.equal(wrongPoster.sent.length, 0, "never wakes a cloud agent that does not match the review's producer or executor");

  // Review with no recorded producer or executor -> sends nothing.
  const unattributed = cloudRig({ producer: null });
  unattributed.waker.note("rv_bakery", { ...posted(CLOUD_AGENT), agentEnvelope: true });
  await unattributed.decide("hero");
  await unattributed.finish();
  assert.equal(unattributed.sent.length, 0, "never guesses when review records neither producer nor executor");

  // Review handed off to an executor by name (no producerKey) -> wakes only the matching hosted executor.
  const handedOff = cloudRig({
    hostedMap: bothHosted,
    producer: { agent: "Cloud Helper", agentKey: null, verified: { person: true, agentKey: false } },
    executorAgent: "Other Cloud Bot",
  });
  handedOff.waker.note("rv_bakery", { id: otherRoot, channelId: "chan-other", authorId: CLOUD_AGENT_2, threadRootId: otherRoot, content: "https://app.black4.ai/r/rv_bakery", agentEnvelope: true });
  await handedOff.decide("hero");
  await handedOff.finish();
  assert.equal(handedOff.sent.length, 1);
  assert.deepEqual(handedOff.sent[0].tags, [["h", "chan-other"], ["e", otherRoot, "", "reply"], ["p", CLOUD_AGENT_2]]);
});

test("Reviews-tab approvals use persisted places (scoped to community) or look up the agent's post on the relay", async () => {
  const disk = new Map();
  const firstSession = cloudRig({ disk });
  firstSession.waker.note("rv_bakery", { ...posted(CLOUD_AGENT), agentEnvelope: true });
  assert.ok(disk.has(REVIEW_PLACES_KEY), "place persisted across reloads");

  // Fresh session after reload: approving from Reviews tab without opening chat still wakes in the same community.
  const reloaded = cloudRig({ disk });
  await reloaded.decide("hero");
  await reloaded.finish();
  assert.equal(reloaded.sent.length, 1);
  assert.deepEqual(reloaded.sent[0].tags, [["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]);

  // Different community origin never reuses a place seen in another community.
  const otherCommunity = cloudRig({ disk, origin: "https://other.communities.example" });
  await otherCommunity.decide("hero");
  await otherCommunity.finish();
  assert.equal(otherCommunity.sent.length, 0);

  // Never seen in chat on this device: looks up the producer agent's own kind-9 post on the relay.
  const relayPostId = "7".repeat(64);
  const viaRelay = cloudRig({
    relayEvents: [
      { id: "6".repeat(64), kind: 9, pubkey: CLOUD_AGENT, created_at: 100, tags: [["h", "chan-ops"]], content: "https://app.black4.ai/r/rv_other" },
      { id: relayPostId, kind: 9, pubkey: CLOUD_AGENT, created_at: 200, tags: [["h", "chan-ops"], ["e", ROOT, "", "reply"]], content: "Ready for you: https://app.black4.ai/r/rv_bakery?card=1" },
    ],
  });
  await viaRelay.decide("hero");
  await viaRelay.finish();
  assert.equal(viaRelay.readRemoteCalls.length, 1);
  assert.deepEqual(viaRelay.readRemoteCalls[0], [{ kinds: [9], authors: [CLOUD_AGENT], limit: 50 }]);
  assert.equal(viaRelay.sent.length, 1);
  assert.deepEqual(viaRelay.sent[0].tags, [["h", "chan-ops"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]);
});

test("recovery key is derived from decision IDs (never restarts at :1 across reloads)", async () => {
  const disk = new Map();
  const run1 = cloudRig({ disk });
  run1.waker.note("rv_bakery", { ...posted(CLOUD_AGENT), agentEnvelope: true });
  await run1.decide("hero");
  await run1.finish();
  assert.equal(run1.sent.length, 1);
  const key1 = run1.sent[0].recovery.key;
  assert.match(key1, /^black4-review-wake:.*d-hero/);

  // Simulated reload: approving a different item in the same thread gets a distinct recovery key.
  const run2 = cloudRig({ disk });
  await run2.decide("price");
  await run2.finish();
  assert.equal(run2.sent.length, 1);
  const key2 = run2.sent[0].recovery.key;
  assert.match(key2, /^black4-review-wake:.*d-price/);
  assert.notEqual(key1, key2, "reload never collides with an earlier unsent outbox entry");
});

test("reviewCloudWakeText points every single and batch verdict to review_inbox and omits private reviewer notes", () => {
  const approved = reviewCloudWakeText([{ verdict: "approved", title: "Menu swap", feedback: "Secret note" }], "Cloud Helper");
  assert.match(approved, /^@Cloud Helper Approved “Menu swap” — check review_inbox, carry out the approved change, and report back here\.$/);
  assert.doesNotMatch(approved, /Secret note/);

  const changes = reviewCloudWakeText([{ verdict: "changes_requested", title: "Menu swap", feedback: "Private feedback" }], "Cloud Helper");
  assert.match(changes, /^@Cloud Helper Asked for changes on “Menu swap” — check review_inbox for the note and post an updated review\.$/);
  assert.doesNotMatch(changes, /Private feedback/);

  const rejected = reviewCloudWakeText([{ verdict: "rejected", title: "Menu swap", feedback: "Wait for fall." }], "Cloud Helper");
  assert.match(rejected, /^@Cloud Helper Rejected “Menu swap” — check review_inbox for the note; don't carry this out\.$/);
  assert.doesNotMatch(rejected, /Wait for fall/);

  assert.match(reviewCloudWakeText([
    { verdict: "approved", title: "Hero" },
    { verdict: "changes_requested", title: "Price" },
  ], "Cloud Helper"), /^@Cloud Helper Decided 2 items in Black 4 Reviews \(approved “Hero”; asked for changes on “Price”\) — check review_inbox/);

  assert.match(reviewCloudWakeText([{ verdict: "approved", title: "Hero" }], ""),
    /^Approved “Hero” — check review_inbox, carry out the approved change, and report back here\.$/);
});
