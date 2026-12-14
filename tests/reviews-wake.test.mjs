// A decision made in Buzz wakes the agent that posted the review, in the
// review's thread, so nobody has to tell it "approved". Fake MCP answers, a
// fake agents service and a hand-turned clock; fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";

const { reviewData, reviewWaker, reviewWakeText, reviewWakePlace, reviewWakeAgent, reviewWakeNamed, reviewBuzzPlaceMeta, reviewDecisionFeed, REVIEW_FEED_SEEN_KEY, REVIEW_UNDO_MS } = await freshPlugin();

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
  const item = (key) => ({ key, version: 1, threadId: ROOT, producer: { agentKey: AGENT, verified: { agentKey: true } }, title: `Change ${key}`, workType: "storefront_content", status: "awaiting_decision", decidable: true, decision: null,
    card: { question: `Change the ${key}?` } });
  return { kind: "black4_review", businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", version: 1,
    items: [item("hero"), item("price")], decideIn: "card" };
}

/** The store and the waker over a scripted MCP, fake agents and a manual clock. */
function rig({ running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: `wss://crumb.communities.example` }], agents: known = [], feed = null, linkedAsset = "rv_bakery", wakeThrows = false, rootChannel = "chan-ads", reviewOf = bakery, beforeRootRead } = {}) {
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
      const value = reviewOf();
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
  const session = { readRemote: async filters => { beforeRootRead?.(); if (filters[0].authors) return [{ id: ROOT, kind: 9, pubkey: AGENT, content: "https://app.black4.ai/r/" + linkedAsset, tags: [["h", rootChannel]] }]; return [{ id: ROOT, tags: [["h", rootChannel]] }]; } };
  const relay = { snapshot: () => ({ status: "ready", session, viewer: OWNER, origin: ORIGIN }) };
  const waker = reviewWaker({ openReview: locator => store.open(locator, { fresh: true }), agents: () => agents, relay: () => relay, setTimer, clearTimer });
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
  const saved = { wakeOrigin: { agent: AGENT, root: ROOT }, businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", key: "hero", verdict: "approved", title: "Change the hero?",
    decision: { id: "d-hero", reviewer: "Pat" } };
  waker.decided(saved);
  await advance(1500);
  waker.decided(saved);
  await advance(1500);
  assert.equal(wakes.length, 1);
});

test("a second thread showing the link leaves delivery in the recorded thread", async () => {
  const { waker, wakes, decide, finish } = rig();
  waker.note("rv_bakery", posted());
  waker.note("rv_bakery", { ...posted(), threadRootId: MESSAGE, channelId: "chan-design" });
  await decide("hero");
  await finish();
  assert.deepEqual(wakes.map(({ channel, root }) => [channel, root]), [["chan-ads", ROOT]]);
});

test("a saved decision needs the recorded thread in its current channel", async () => {
  const { waker, wakes, store, decide, finish } = rig({ rootChannel: "chan-design" });
  waker.note("rv_bakery", posted());
  await decide("hero");
  await finish();
  assert.equal(wakes.length, 0);
  assert.equal(store.receipts()[0].state, "saved");
});

test("absent or different author and thread records send no notification", async () => {
  const { waker, wakes, advance } = rig();
  waker.note("rv_bakery", posted());
  for (const wakeOrigin of [null, { agent: OTHER, root: ROOT }, { agent: AGENT, root: MESSAGE }]) {
    waker.decided({ wakeOrigin, assetId: "rv_bakery", verdict: "approved" });
    await advance(1500);
  }
  assert.equal(wakes.length, 0);
});

test("an older card or a customer card without an origin still saves the decision", async () => {
  for (const missing of ["verified", "threadId"]) {
    const review = bakery();
    const item = review.items[0];
    if (missing === "verified") item.producer.verified.agentKey = false;
    else delete item.threadId;
    const { store, waker, wakes, decide, finish } = rig({ reviewOf: () => review });
    waker.note("rv_bakery", posted());
    await decide("hero");
    await finish();
    assert.equal(store.receipts()[0].state, "saved");
    assert.equal(wakes.length, 0);
  }
});

test("an agent that stops during the thread lookup receives nothing", async () => {
  const running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: ORIGIN }];
  const { waker, wakes, decide, finish } = rig({ running, beforeRootRead: () => running.pop() });
  waker.note("rv_bakery", posted());
  await decide("hero");
  await finish();
  assert.equal(wakes.length, 0);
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
  assert.equal(byProducer.wakes.length, 0, "a name cannot replace a conflicting agent key");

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
  assert.equal(reviewWakeNamed(known, [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: ORIGIN }], "Crumb Agent", OWNER, ORIGIN)?.key, AGENT);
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

  const unseen = rig({ linkedAsset: "rv_other", feed: () => page([heard(11, { buzz: { channel: "chan-ads", root: null, agent: AGENT } })], { latestSeq: 11 }) });
  unseen.seed(10);
  await unseen.reader.poll();
  await unseen.advance(1500);
  assert.equal(unseen.wakes.length, 0);
  assert.equal(unseen.cursor(), 11);
});

test("a cross-device decision needs a matching Review link and verified version origin", async () => {
  for (const options of [
    { linkedAsset: "rv_other" },
    { rootChannel: "another-channel" },
    { reviewOf: () => ({ ...bakery(), items: [] }) },
    { reviewOf: () => ({ ...bakery(), items: bakery().items.map(it => ({ ...it, producer: null })) }) },
  ]) {
    const r = rig({ ...options, feed: () => page([heard(7)]) });
    r.seed(6);
    await r.reader.poll();
    await r.advance(1500);
    assert.equal(r.wakes.length, 0);
    assert.equal(r.cursor(), 7);
  }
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
