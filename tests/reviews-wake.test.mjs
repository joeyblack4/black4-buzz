// A decision made in Buzz wakes the agent that posted the review, in the
// review's thread, so nobody has to tell it "approved". Fake MCP answers, a
// fake agents service and a hand-turned clock; fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";

const { reviewData, reviewWaker, reviewWakeText, reviewCloudWakeText, reviewWakePlace, reviewWakeAgent, reviewWakeNamed, reviewBuzzPlaceMeta, reviewDecisionFeed, REVIEW_FEED_SEEN_KEY, REVIEW_UNDO_MS } = await freshPlugin();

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
function rig({ running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: `wss://crumb.communities.example` }], agents: known = [], feed = null, linkedAsset = "rv_bakery", wakeThrows = false, rootChannel = "chan-ads", reviewOf = bakery, beforeRootRead, posts = null } = {}) {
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
  const session = { readRemote: async filters => { beforeRootRead?.(); if (filters[0].authors) return posts ? posts(filters[0]) : [{ id: ROOT, kind: 9, pubkey: AGENT, content: "https://app.black4.ai/r/" + linkedAsset, tags: [["h", rootChannel]] }]; return filters[0].ids.map(id => ({ id, kind: 9, pubkey: OWNER, tags: [["h", rootChannel]] })); } };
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
  waker.note({ assetId: "rv_bakery" }, posted());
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
  waker.note({ assetId: "rv_bakery" }, posted());
  await decide("hero");
  store.undo(store.receipts()[0].id);
  await advance(REVIEW_UNDO_MS + 5000);
  assert.equal(wakes.length, 0);
});

test("asking for changes passes their note on and asks for a new version", async () => {
  const { waker, wakes, decide, finish } = rig();
  waker.note({ assetId: "rv_bakery" }, posted());
  await decide("hero", "changes_requested", "Keep rye on weekends.");
  await finish();
  assert.equal(wakes.length, 1);
  assert.match(wakes[0].text, /asked for changes on “Change the hero\?”/);
  assert.match(wakes[0].text, /Their note: Keep rye on weekends\./);
  assert.match(wakes[0].text, /new version/);
  assert.doesNotMatch(wakes[0].text, /apply_approved_change/);
});

test("no wake for a review a person posted, an agent not running here, or a review never posted in a chat", async () => {
  for (const [label, setup] of [
    ["a person posted it", (waker) => waker.note({ assetId: "rv_bakery" }, posted(OWNER))],
    ["never posted in a chat", () => {}],
  ]) {
    const { waker, wakes, decide, finish } = rig({ linkedAsset: "rv_other" });
    setup(waker);
    await decide("hero");
    await finish();
    assert.equal(wakes.length, 0, label);
  }
  const stopped = rig({ running: [] });
  stopped.waker.note({ assetId: "rv_bakery" }, posted());
  await stopped.decide("hero");
  await stopped.finish();
  assert.equal(stopped.wakes.length, 0, "not running here");
});

test("an agent that stopped after its card showed is not woken, and a refused wake breaks nothing", async () => {
  const running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: "wss://crumb.communities.example" }];
  const { waker, wakes, decide, store, finish } = rig({ running });
  waker.note({ assetId: "rv_bakery" }, posted());
  running.length = 0;
  await decide("hero");
  await finish();
  assert.equal(wakes.length, 0);
  assert.equal(store.receipts()[0].state, "saved");

  const refused = rig({ wakeThrows: true });
  refused.waker.note({ assetId: "rv_bakery" }, posted());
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
  waker.note({ assetId: "rv_bakery" }, posted());
  const saved = { version: 1, wakeOrigin: { agent: AGENT, root: ROOT }, businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", key: "hero", verdict: "approved", title: "Change the hero?",
    decision: { id: "d-hero", reviewer: "Pat" } };
  waker.decided(saved);
  await advance(1500);
  waker.decided(saved);
  await advance(1500);
  assert.equal(wakes.length, 1);
});

test("a second thread showing the link leaves delivery in the recorded thread", async () => {
  const { waker, wakes, decide, finish } = rig();
  waker.note({ assetId: "rv_bakery" }, posted());
  waker.note({ assetId: "rv_bakery" }, { ...posted(), threadRootId: MESSAGE, channelId: "chan-design" });
  await decide("hero");
  await finish();
  assert.deepEqual(wakes.map(({ channel, root }) => [channel, root]), [["chan-ads", ROOT]]);
});

test("a saved decision needs the recorded thread in its current channel", async () => {
  const { waker, wakes, store, decide, finish } = rig({ rootChannel: "chan-design" });
  waker.note({ assetId: "rv_bakery" }, posted());
  await decide("hero");
  await finish();
  assert.equal(wakes.length, 0);
  assert.equal(store.receipts()[0].state, "saved");
});

test("absent or different author and thread records send no notification", async () => {
  const { waker, wakes, advance } = rig();
  waker.note({ assetId: "rv_bakery" }, posted());
  for (const wakeOrigin of [null, { agent: OTHER, root: ROOT }, { agent: AGENT, root: MESSAGE }]) {
    waker.decided({ version: 1, decision: { id: "d-hero" }, wakeOrigin, assetId: "rv_bakery", verdict: "approved" });
    await advance(1500);
  }
  assert.equal(wakes.length, 0);
});

// What the live server sends: most reviews record no thread, a customer is never sent one, an agent working
// at the top of a channel records the channel, and an agent on a person's sign-in has no verified key.
const asLive = { "no thread recorded": { threadId: null }, "a customer's answer": { threadId: undefined }, "the channel recorded as the thread": { threadId: "chan-ads" },
  "no verified key": { producer: { agent: "Crumb Agent", agentKey: null, verified: { agentKey: false } } },
  "neither": { threadId: null, producer: { agent: "Crumb Agent", agentKey: null, verified: { agentKey: false } } } };
const reviewAs = (over) => () => { const review = bakery(); review.items = review.items.map((item) => ({ ...item, ...over })); return review; };

test("local saves and cross-device decisions use a recorded item or Buzz thread", async () => {
  for (const [label, over] of Object.entries(asLive)) {
    const here = rig({ reviewOf: reviewAs(over) });
    here.waker.note({ assetId: "rv_bakery" }, posted());
    await here.decide("hero");
    await here.finish();
    const hasItemRoot = !Object.hasOwn(over, "threadId");
    assert.deepEqual(here.wakes.map(({ key, channel, root }) => [key, channel, root]), hasItemRoot ? [[AGENT, "chan-ads", ROOT]] : [], label);
    assert.equal(here.store.receipts()[0].state, "saved", label);

    const elsewhere = rig({ reviewOf: reviewAs(over), feed: () => page([heard(7)]) });
    elsewhere.seed(6);
    await elsewhere.reader.poll();
    await elsewhere.advance(1500);
    assert.deepEqual(elsewhere.wakes.map(({ channel, root }) => [channel, root]), [["chan-ads", ROOT]], `${label}, decided on another device`);
  }
});

test("deciding from the Reviews list wakes your own agent when its conversation hasn't been opened since Buzz started", async () => {
  for (const [label, over] of Object.entries({ "everything recorded": {}, ...asLive })) {
    const list = rig({ reviewOf: reviewAs(over) }); // nothing noted: no chat message has been on screen
    await list.decide("hero");
    await list.finish();
    const hasItemRoot = !Object.hasOwn(over, "threadId");
    assert.deepEqual(list.wakes.map(({ key, channel, root }) => [key, channel, root]), hasItemRoot ? [[AGENT, "chan-ads", ROOT]] : [], label);
    const feed = rig({ reviewOf: reviewAs(over), feed: () => page([heard(7, { buzz: { channel: null, root: null, agent: AGENT } })]) });
    feed.seed(6);
    await feed.reader.poll();
    await feed.advance(1500);
    assert.equal(feed.wakes.length, hasItemRoot ? 1 : 0, `${label}, decided on another device with no place stored`);
  }
});

test("with no verified key, the agent the review names is the only one looked for, and a hosted one never is", async () => {
  const SECOND = "f".repeat(64);
  const running = [AGENT, SECOND].map((pubkey) => ({ key: pubkey, pubkey, owner: OWNER, relay: "wss://crumb.communities.example" }));
  const agents = [{ name: "Crumb Agent", pubkey: AGENT, owner: OWNER }, { name: "Second", pubkey: SECOND, owner: OWNER }];
  // The relay has only AGENT's post of it. The review says "Second" made it, and Second posted it nowhere.
  const other = rig({ running, agents, reviewOf: reviewAs({ producer: { agent: "Second", agentKey: null, verified: { agentKey: false } } }) });
  await other.decide("hero");
  await other.finish();
  assert.equal(other.wakes.length, 0);
  // A server's stored place naming an agent that is not one of the viewer's here settles it too.
  const elsewhere = rig({ running, agents, reviewOf: reviewAs({ buzz: { channel: "chan-ads", root: ROOT, agent: OTHER }, producer: { agent: "Crumb Agent", agentKey: null, verified: { agentKey: false } } }) });
  await elsewhere.decide("hero");
  await elsewhere.finish();
  assert.equal(elsewhere.wakes.length, 0);
});

test("a publisher's cached link cannot select the local conversation without a recorded thread", async () => {
  const { waker, wakes, store, decide, finish } = rig({ reviewOf: reviewAs({ threadId: null }) });
  waker.note({ assetId: "rv_bakery" }, posted());
  await decide("hero");
  await finish();
  assert.equal(store.receipts()[0].state, "saved");
  assert.deepEqual(wakes, []);
});

test("with no verified key, two of the viewer's agents posting the review wakes the one it names, or nobody", async () => {
  const SECOND = "f".repeat(64);
  const running = [AGENT, SECOND].map((pubkey) => ({ key: pubkey, pubkey, owner: OWNER, relay: "wss://crumb.communities.example" }));
  const agents = [{ name: "Crumb Agent", pubkey: AGENT, owner: OWNER }, { name: "Second", pubkey: SECOND, owner: OWNER }];
  for (const [name, woken] of [["second", [SECOND]], ["Someone Else", []]]) {
    const { waker, wakes, decide, finish } = rig({ running, agents, reviewOf: reviewAs({ producer: { agent: name, agentKey: null, verified: { agentKey: false } } }) });
    waker.note({ assetId: "rv_bakery" }, posted());
    waker.note({ assetId: "rv_bakery" }, posted(SECOND));
    await decide("hero");
    await finish();
    assert.deepEqual(wakes.map(({ key }) => key), woken, name);
  }
});

test("an agent that stops during the thread lookup receives nothing", async () => {
  const running = [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: ORIGIN }];
  const { waker, wakes, decide, finish } = rig({ running, beforeRootRead: () => running.pop() });
  waker.note({ assetId: "rv_bakery" }, posted());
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
  local.waker.note({ assetId: "rv_bakery" }, posted());
  await local.decide("hero");
  await local.finish();
  assert.equal(local.wakes.length, 1, "the local save woke it");
  await local.reader.poll();
  await local.advance(1500);
  assert.equal(local.wakes.length, 1, "the feed's copy of the same decision adds nothing");

  const remote = rig({ feed });
  remote.seed(7);
  remote.waker.note({ assetId: "rv_bakery" }, posted());
  await remote.reader.poll();
  await remote.advance(1500);
  assert.equal(remote.wakes.length, 1, "heard first");
  await remote.decide("hero");
  await remote.finish();
  assert.equal(remote.wakes.length, 1, "then saved here: still once");
});

test("with none of the viewer's agents running here, the feed is never read and nothing wakes", async () => {
  const agent = { key: AGENT, pubkey: AGENT, owner: OWNER, relay: "wss://crumb.communities.example" };
  for (const [label, running] of [
    ["no agent", []],
    ["missing public key", [{ ...agent, pubkey: undefined }]],
    ["another community", [{ ...agent, relay: "wss://elsewhere.example" }]],
    ["someone else's agent", [{ ...agent, owner: OTHER }]],
  ]) {
    const { wakes, reader, feedCalls, cursor } = rig({ running, feed: () => page([heard(9)], { latestSeq: 9 }) });
    await reader.poll();
    assert.equal(feedCalls.length, 0, `${label}: no read`);
    assert.equal(cursor(), null, `${label}: no cursor`);
    assert.equal(wakes.length, 0, label);
  }
});

test("a local name can identify the verified publisher when the feed omits its key", async () => {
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

test("with no feed root, a matching post confirms the item’s recorded thread", async () => {
  const seen = rig({ feed: () => page([heard(11, { buzz: { channel: null, root: null, agent: AGENT } })], { latestSeq: 11 }) });
  seen.seed(10);
  seen.waker.note({ assetId: "rv_bakery" }, posted());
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

// ---- cloud / hardware agents: batched thread @mention via session.outbox ---

const CLOUD_AGENT = "f".repeat(64);
const CLOUD_AGENT_2 = "9".repeat(64);

/** Harness with a fake Buzz native outbox, relay readRemote and hosted-agent lookup. */
function cloudRig({ running = [], hostedMap = new Map([[CLOUD_AGENT, { kind: "cloud", businessId: "business-crumb", name: "Cloud Helper" }]]),
  asyncHostLookup = false,
  origin = ORIGIN, outboxSupports = true, reviewBuzz = null, threadId = ROOT, rootChannel = "chan-ads",
  producer = { agent: "Cloud Helper", agentKey: CLOUD_AGENT, verified: { person: true, agentKey: true } },
  executorAgent = null, relayEvents = [], roots = [ROOT], publishedAt } = {}) {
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
        items: base.items.map((item) => ({ ...item, producer, threadId, publishedAt, ...(executorAgent ? { executorAgent } : {}) })),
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
    readRemote: async (filters) => {
      readRemoteCalls.push(filters);
      if (filters[0].authors) return typeof relayEvents === "function" ? relayEvents(filters[0]) : relayEvents;
      return roots.filter(root => filters[0].ids.includes(root)).map(id => ({ id, kind: 9, pubkey: OWNER, tags: [["h", rootChannel]] }));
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
  let currentSession = session;
  const relay = { snapshot: () => ({ status: "ready", viewer: OWNER, origin: currentOrigin, session: currentSession }) };
  const hosted = {
    hostOf: (pk) => (asyncHostLookup ? null : (hostedMap.get(String(pk ?? "").toLowerCase()) ?? null)),
    ensureHostOf: async (pk) => hostedMap.get(String(pk ?? "").toLowerCase()) ?? null,
  };
  const waker = reviewWaker({ agents: () => agents, relay: () => relay, hosted, setTimer, clearTimer, now: () => clock, moreToDecide: () => more });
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
  return { store, waker, wakes, sent, acknowledged, readRemoteCalls, advance, decide, finish, setOrigin: (next) => { currentOrigin = next; }, replaceSession: () => { currentSession = { ...session }; }, setMore: (next) => { more = next; } };
}

test("cloud agent bulk approval sends one short batched kind-9 reply with NIP-10 reply tag in the review thread", async () => {
  const { waker, wakes, sent, acknowledged, advance, decide } = cloudRig();
  waker.note({ assetId: "rv_bakery" }, { ...posted(CLOUD_AGENT), agentEnvelope: true });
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

function queueCloudDecision(rig, n, root = ROOT) {
  const assetId = `rv_${n}`;
  rig.waker.note({ assetId }, { ...posted(CLOUD_AGENT), threadRootId: root });
  rig.waker.decided({ businessId: "business-crumb", assetId, version: 1, key: "hero", title: `Change ${n}`, verdict: "approved",
    decision: { id: `d-${n}` }, wakeOrigin: { agent: CLOUD_AGENT, root } });
}

test("deciding one after another sends a cloud agent one message, once the person pauses, and soon after the last one", async () => {
  const rig = cloudRig();
  rig.setMore(true);
  for (let n = 1; n <= 4; n++) { queueCloudDecision(rig, n); await rig.advance(0); await rig.advance(15_000); }
  assert.equal(rig.sent.length, 0, "still going");
  rig.setMore(false);
  queueCloudDecision(rig, 5); await rig.advance(0);
  await rig.advance(0);
  await rig.advance(1500);
  assert.equal(rig.sent.length, 1, "the last one sends them without the wait");
  assert.match(rig.sent[0].content, /^@Cloud Helper Approved 5 items .*report back here\.$/);

  // A pause of 20 seconds sends them, with more still to decide; someone who never pauses waits 90 seconds at most.
  const paused = cloudRig();
  paused.setMore(true);
  queueCloudDecision(paused, 1); await paused.advance(0);
  await paused.advance(19_000);
  assert.equal(paused.sent.length, 0);
  await paused.advance(1000);
  assert.equal(paused.sent.length, 1);
  const steady = cloudRig();
  steady.setMore(true);
  for (let n = 1; n <= 10; n++) { queueCloudDecision(steady, n); await steady.advance(0); await steady.advance(10_000); }
  assert.equal(steady.sent.length, 1, "told within 90 seconds");
  assert.match(steady.sent[0].content, /Approved 9 items/);
});

test("cloud replies for one publisher in two verified threads contain only that thread's decisions", async () => {
  const otherRoot = "c".repeat(64);
  const threads = cloudRig({ roots: [ROOT, otherRoot] });
  queueCloudDecision(threads, 1);
  queueCloudDecision(threads, 2, otherRoot);
  await threads.advance(0);
  await threads.advance(1500);
  assert.equal(threads.sent.length, 2);
  for (const [n, root] of [[1, ROOT], [2, otherRoot]]) {
    const reply = threads.sent.find(event => event.tags.some(tag => tag[0] === "e" && tag[1] === root));
    assert.deepEqual(reply.tags, [["h", "chan-ads"], ["e", root, "", "reply"], ["p", CLOUD_AGENT]]);
    assert.match(reply.content, new RegExp(`Approved “Change ${n}”`));
    assert.doesNotMatch(reply.content, new RegExp(`Change ${3 - n}`));
  }
});

test("a message being held back is sent when Buzz closes or the plugin stops, and waits for its own community", async () => {
  for (const end of ["flush", "dispose"]) {
    const rig = cloudRig();
    rig.setMore(true);
    queueCloudDecision(rig, 1); await rig.advance(0);
    await rig.advance(1000);
    rig.waker[end]();
    await settle();
    assert.equal(rig.sent.length, 1, end);
    await rig.advance(60_000);
    assert.equal(rig.sent.length, 1, `${end}: never twice`);
  }
  const away = cloudRig();
  away.setMore(true);
  queueCloudDecision(away, 1); await away.advance(0);
  await away.advance(1000);
  away.setOrigin("wss://elsewhere.example");
  await away.advance(40_000);
  assert.equal(away.sent.length, 0, "never posted in another community");
  away.setOrigin(ORIGIN);
  await away.advance(20_000);
  assert.equal(away.sent.length, 1);
});

test("closing during a relay check cannot send a decision after the session changes", async () => {
  for (const end of ["flush", "dispose"]) {
    const rig = cloudRig();
    queueCloudDecision(rig, 1);
    await rig.advance(0);
    rig.waker[end]();
    rig.replaceSession();
    await settle();
    assert.equal(rig.sent.length, 0, end);
  }
});

test("cloud wake never double-wakes a local agent running here or on another person's desktop", async () => {
  // Another person's local desktop agent (not running here AND not on a cloud/hardware host).
  const peerLocal = cloudRig({
    running: [],
    hostedMap: new Map(),
    producer: { agent: "Mac Helper", agentKey: AGENT, verified: { person: true, agentKey: true } },
  });
  peerLocal.waker.note({ assetId: "rv_bakery" }, { ...posted(AGENT), agentEnvelope: true });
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
  localHere.waker.note({ assetId: "rv_bakery" }, posted(AGENT));
  await localHere.decide("hero");
  await localHere.finish();
  assert.equal(localHere.wakes.length, 1, "local IPC wake fires");
  assert.equal(localHere.sent.length, 0, "never also posts an outbox @mention");
});

test("cloud wake resolves asynchronously when the host list finishes loading after approval", async () => {
  const { waker, sent, decide, finish } = cloudRig({ asyncHostLookup: true });
  waker.note({ assetId: "rv_bakery" }, { ...posted(CLOUD_AGENT), agentEnvelope: true });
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
  r.waker.note({ assetId: "rv_bakery" }, { ...posted(CLOUD_AGENT), agentEnvelope: true });
  // The original publisher also shared this asset in a different thread.
  r.waker.note({ assetId: "rv_bakery" }, { ...posted(CLOUD_AGENT), channelId: "chan-other", threadRootId: MESSAGE });
  // A second cloud agent posts the same link later in a completely different channel.
  const otherRoot = "8".repeat(64);
  r.waker.note({ assetId: "rv_bakery" }, { id: otherRoot, channelId: "chan-other", authorId: CLOUD_AGENT_2, threadRootId: otherRoot, content: "https://app.black4.ai/r/rv_bakery", agentEnvelope: true });
  // Reviewer leaves a private note.
  await r.decide("hero", "changes_requested", "Confidential margin target is 42%.");
  await r.finish();
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.sent[0].tags, [["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]], "wakes the original producer in its own channel, never the second agent");
  assert.doesNotMatch(r.sent[0].content, /Confidential|42%/, "reviewer's private note is never posted in chat");
  assert.match(r.sent[0].content, /check review_inbox/);

  // Only the second cloud agent posted the link, never the actual producer -> sends nothing.
  const wrongPoster = cloudRig({ hostedMap: bothHosted });
  wrongPoster.waker.note({ assetId: "rv_bakery" }, { id: otherRoot, channelId: "chan-other", authorId: CLOUD_AGENT_2, threadRootId: otherRoot, content: "https://app.black4.ai/r/rv_bakery", agentEnvelope: true });
  await wrongPoster.decide("hero");
  await wrongPoster.finish();
  assert.equal(wrongPoster.sent.length, 0, "never wakes a cloud agent that does not match the review's producer or executor");

  // Review with no recorded producer or executor -> sends nothing.
  const unattributed = cloudRig({ producer: null });
  unattributed.waker.note({ assetId: "rv_bakery" }, { ...posted(CLOUD_AGENT), agentEnvelope: true });
  await unattributed.decide("hero");
  await unattributed.finish();
  assert.equal(unattributed.sent.length, 0, "never guesses when review records neither producer nor executor");

  // A name-only handoff has no verified recipient key.
  const handedOff = cloudRig({
    hostedMap: bothHosted,
    producer: { agent: "Cloud Helper", agentKey: null, verified: { person: true, agentKey: false } },
    executorAgent: "Other Cloud Bot",
  });
  handedOff.waker.note({ assetId: "rv_bakery" }, { id: otherRoot, channelId: "chan-other", authorId: CLOUD_AGENT_2, threadRootId: otherRoot, content: "https://app.black4.ai/r/rv_bakery", agentEnvelope: true });
  await handedOff.decide("hero");
  await handedOff.finish();
  assert.equal(handedOff.sent.length, 0);
});

test("a fresh device recovers the verified cloud publisher's Review post in the recorded thread", async () => {
  const relayPostId = "7".repeat(64);
  const viaRelay = cloudRig({
    rootChannel: "chan-ops",
    relayEvents: [
      { id: "6".repeat(64), kind: 9, pubkey: CLOUD_AGENT, created_at: 100, tags: [["h", "chan-ops"]], content: "https://app.black4.ai/r/rv_other" },
      { id: relayPostId, kind: 9, pubkey: CLOUD_AGENT, created_at: 200, tags: [["h", "chan-ops"], ["e", ROOT, "", "reply"]], content: "Ready for you: https://app.black4.ai/r/rv_bakery?card=1" },
    ],
  });
  await viaRelay.decide("hero");
  await viaRelay.finish();
  assert.equal(viaRelay.readRemoteCalls.length, 2);
  assert.deepEqual(viaRelay.readRemoteCalls[0][1]["#e"], [ROOT]);
  assert.equal(viaRelay.sent.length, 1);
  assert.deepEqual(viaRelay.sent[0].tags, [["h", "chan-ops"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]);
});

test("cloud replies need the decided version, verified recipient and original channel and thread", async () => {
  const post = { id: MESSAGE, kind: 9, pubkey: CLOUD_AGENT, tags: [["h", "chan-ads"], ["e", ROOT, "", "root"]],
    content: "https://app.black4.ai/r/rv_bakery" };
  for (const [reason, options] of [
    ["different version", { relayEvents: [{ ...post, content: post.content + "?v=2" }] }],
    ["different item", { relayEvents: [{ ...post, content: post.content + "?item=price" }] }],
    ["different publisher", { relayEvents: [{ ...post, pubkey: CLOUD_AGENT_2 }] }],
    ["unsigned publisher", { producer: { agentKey: CLOUD_AGENT, verified: { agentKey: false } } }],
    ["different executor", { executorAgent: "Other Cloud Bot" }],
    ["different host business", { hostedMap: new Map([[CLOUD_AGENT, { kind: "cloud", businessId: "business-other" }]]) }],
    ["no post of it anywhere", { threadId: null, relayEvents: [{ ...post, content: "https://app.black4.ai/r/rv_other" }] }],
    ["no thread, and only someone else posted it", { threadId: null, relayEvents: [{ ...post, pubkey: CLOUD_AGENT_2 }] }],
    ["different thread", { threadId: MESSAGE }],
    ["different channel", { rootChannel: "chan-other" }],
    ["ambiguous channel", { relayEvents: [{ ...post, tags: [...post.tags, ["h", "chan-other"]] }] }],
    ["unconfirmed server hint", { reviewBuzz: { agent: CLOUD_AGENT, root: ROOT, channel: "chan-ads" }, relayEvents: [] }],
  ]) {
    const r = cloudRig({ relayEvents: [post], ...options });
    await r.decide("hero");
    await r.finish();
    assert.equal(r.store.receipts()[0].state, "saved", reason);
    assert.equal(r.sent.length, 0, reason);
  }
});

test("hosted decisions stay in Reviews without a recorded root, even with a matching publisher post", async () => {
  const post = { id: MESSAGE, kind: 9, pubkey: CLOUD_AGENT, tags: [["h", "chan-ads"], ["e", ROOT, "", "root"]], content: "https://app.black4.ai/r/rv_bakery" };
  for (const threadId of [null, "", "chan-ads"]) {
    for (const cached of [false, true]) {
      const r = cloudRig({ threadId, reviewBuzz: { channel: "chan-ads", agent: CLOUD_AGENT, root: null }, relayEvents: [post] });
      if (cached) r.waker.note({ assetId: "rv_bakery" }, posted(CLOUD_AGENT));
      await r.decide("hero");
      await r.finish();
      assert.equal(r.store.receipts()[0].state, "saved");
      assert.deepEqual(r.sent, []);
      assert.deepEqual(r.readRemoteCalls, []);
    }
  }
});

// ---- no thread recorded: the publisher's post from just after publishing ----

const PUBLISHED = "2026-12-18T15:30:00.000Z";
const AFTER = (seconds) => Date.parse(PUBLISHED) / 1000 + seconds;
const LATER_ROOT = "7".repeat(64);
/** A post carrying the review's link, `seconds` after it was published. */
const linkPost = (seconds, { by = AGENT, channel = "chan-ads", root = ROOT, link = "https://app.black4.ai/r/rv_bakery?v=1&card=1", id = MESSAGE } = {}) =>
  ({ id, kind: 9, pubkey: by, created_at: AFTER(seconds), tags: [["h", channel], ["e", root, "", "root"]], content: `Ready: ${link}` });
/** A relay that answers only what it was asked for, and one that ignores the times it was given. */
const relayOf = (events, strict = true) => (filter) => events.filter((event) => !strict || (event.created_at >= filter.since && event.created_at <= filter.until
  && filter.authors.includes(event.pubkey) && (!filter["#h"] || filter["#h"].includes(event.tags[0][1]))));
const unrecorded = { "no thread recorded": { threadId: null }, "a customer's answer": { threadId: undefined }, "the channel recorded as the thread": { threadId: "chan-ads" },
  "neither thread nor key": { threadId: null, producer: { agent: "Crumb Agent", agentKey: null, verified: { agentKey: false } } } };
const CRUMB = { agents: [{ name: "Crumb Agent", pubkey: AGENT, owner: OWNER }] };
/** Who is told, and where, for your own agent (decided here and on another device) and for a hosted one. */
async function toldWith(events, over = { threadId: null }) {
  const out = [];
  for (const strict of [true, false]) {
    const posts = relayOf(events, strict);
    const reviewOf = reviewAs({ publishedAt: PUBLISHED, ...over });
    const here = rig({ ...CRUMB, reviewOf, posts });
    await here.decide("hero");
    await here.finish();
    const feed = rig({ ...CRUMB, reviewOf, posts, feed: () => page([heard(7, { buzz: { channel: null, root: null, agent: AGENT } })]) });
    feed.seed(6);
    await feed.reader.poll();
    await feed.advance(1500);
    const asCloud = events.map((event) => (event.pubkey === AGENT ? { ...event, pubkey: CLOUD_AGENT } : event));
    const cloud = cloudRig({ publishedAt: PUBLISHED, threadId: over.threadId ?? null, relayEvents: relayOf(asCloud, strict), roots: [ROOT, LATER_ROOT] });
    await cloud.decide("hero");
    await cloud.finish();
    assert.equal(here.store.receipts()[0].state, "saved");
    assert.equal(cloud.store.receipts()[0].state, "saved");
    out.push(here.wakes.map((wake) => wake.root), feed.wakes.map((wake) => wake.root), cloud.sent.map((reply) => reply.tags[1][1]));
  }
  return out;
}
const everywhere = (value) => Array.from({ length: 6 }, () => value);

test("with no thread recorded, the thread the publisher posted it in just after publishing is told", async () => {
  for (const [label, over] of Object.entries(unrecorded)) {
    assert.deepEqual(await toldWith([linkPost(45)], over), everywhere([ROOT]), label);
  }
  assert.deepEqual(await toldWith([linkPost(45), linkPost(90, { id: "8".repeat(64) })]), everywhere([ROOT]), "posted twice in one thread: told once");
  assert.deepEqual(await toldWith([linkPost(-30)]), everywhere([ROOT]), "clocks a little apart");
});

test("with no thread recorded, sharing the link again later never moves or receives the decision", async () => {
  // Black 4 Chief's report of Dec 17: published by a schedule, then talked about three hours later in another channel.
  const later = linkPost(3 * 3600, { root: LATER_ROOT, id: "6".repeat(64) });
  assert.deepEqual(await toldWith([later]), everywhere([]), "only shared later");
  assert.deepEqual(await toldWith([later, linkPost(45)]), everywhere([ROOT]), "posted, then shared later");
  const seen = rig({ reviewOf: reviewAs({ publishedAt: PUBLISHED, threadId: null }), posts: relayOf([later]) });
  seen.waker.note({ assetId: "rv_bakery" }, posted());
  await seen.decide("hero");
  await seen.finish();
  assert.deepEqual(seen.wakes, [], "a link on screen proves nothing by itself");
});

test("with no thread recorded, an answer that could be wrong tells nobody", async () => {
  const other = "8".repeat(64);
  assert.deepEqual(await toldWith([linkPost(45), linkPost(90, { root: LATER_ROOT, id: other })]), everywhere([]), "two threads");
  assert.deepEqual(await toldWith([linkPost(45), linkPost(90, { channel: "chan-design", id: other })]), everywhere([]), "two channels");
  assert.deepEqual(await toldWith([linkPost(45, { channel: "chan-design" })], { threadId: "chan-ads" }), everywhere([]), "not the channel the review recorded");
  assert.deepEqual(await toldWith([linkPost(45, { by: OTHER })]), everywhere([]), "someone else's link");
  assert.deepEqual(await toldWith([linkPost(45, { link: "https://app.black4.ai/r/rv_bakery?v=2" })]), everywhere([]), "another version");
  assert.deepEqual(await toldWith([linkPost(45, { link: "https://app.black4.ai/r/rv_other" })]), everywhere([]), "another review");
  assert.deepEqual(await toldWith([linkPost(-3600, { link: "https://app.black4.ai/r/rv_bakery" })]), everywhere([]), "an earlier version's post, with no version in its link");
  const busy = Array.from({ length: 199 }, (_, n) => linkPost(50, { link: "nothing", id: n.toString(16).padStart(64, "0") }));
  assert.deepEqual(await toldWith([linkPost(45), ...busy]), everywhere([]), "a full page may hide an earlier post");
  assert.deepEqual(await toldWith([linkPost(45)], { threadId: null, publishedAt: null }), [[], [], [ROOT], [], [], [ROOT]], "no publish time");
});

test("with no thread recorded, the recorded channel and the verified publisher still limit whose post counts", async () => {
  const reviewOf = reviewAs({ publishedAt: PUBLISHED, threadId: "chan-ads" });
  const moved = rig({ reviewOf, rootChannel: "chan-design", posts: relayOf([linkPost(45, { channel: "chan-design" })], false) });
  await moved.decide("hero");
  await moved.finish();
  assert.deepEqual(moved.wakes, [], "posted in a channel the review did not record");
  const running = [AGENT, OTHER].map((pubkey) => ({ key: pubkey, pubkey, owner: OWNER, relay: "wss://crumb.communities.example" }));
  const mixed = rig({ running, reviewOf, posts: relayOf([linkPost(45, { by: OTHER })], false) });
  await mixed.decide("hero");
  await mixed.finish();
  assert.deepEqual(mixed.wakes, [], "another of your agents posted it");
});

test("a recorded thread still wins over a post made elsewhere just after publishing", async () => {
  assert.deepEqual(await toldWith([linkPost(45, { root: LATER_ROOT })], { threadId: ROOT }), everywhere([]));
});

test("a saved Buzz root can locate the hosted publisher's thread when the item omits it", async () => {
  const r = cloudRig({ threadId: null, reviewBuzz: { channel: "chan-ads", agent: CLOUD_AGENT, root: ROOT } });
  r.waker.note({ assetId: "rv_bakery" }, posted(CLOUD_AGENT));
  await r.decide("hero");
  await r.finish();
  assert.deepEqual(r.sent.map(reply => reply.tags), [[["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]]);
});

test("with no verified key, someone else's agent running here is never told, even when it is hosted and posted the review", async () => {
  const post = { id: MESSAGE, kind: 9, pubkey: CLOUD_AGENT, created_at: 100, tags: [["h", "chan-ads"], ["e", ROOT, "", "root"]], content: "https://app.black4.ai/r/rv_bakery" };
  const r = cloudRig({ threadId: null, relayEvents: [post], producer: { agent: "Cloud Helper", agentKey: null, verified: { agentKey: false } },
    running: [{ key: CLOUD_AGENT, pubkey: CLOUD_AGENT, owner: OTHER, relay: "wss://crumb.communities.example" }] });
  await r.decide("hero");
  await r.finish();
  assert.equal(r.store.receipts()[0].state, "saved");
  assert.equal(r.sent.length + r.wakes.length, 0);
});

test("a verified hardware publisher can receive its explicitly assigned decision", async () => {
  const r = cloudRig({ executorAgent: "Hardware Helper", hostedMap: new Map([[CLOUD_AGENT, { kind: "hardware", name: "Hardware Helper" }]]) });
  r.waker.note({ assetId: "rv_bakery", version: 1, itemKey: "hero", businessId: "business-crumb" }, posted(CLOUD_AGENT));
  await r.decide("hero");
  await r.finish();
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.sent[0].tags, [["h", "chan-ads"], ["e", ROOT, "", "reply"], ["p", CLOUD_AGENT]]);
});

test("switching communities during the batch cancels the visible reply", async () => {
  const r = cloudRig();
  r.waker.note({ assetId: "rv_bakery" }, posted(CLOUD_AGENT));
  await r.decide("hero");
  await r.advance(REVIEW_UNDO_MS);
  r.setOrigin("https://other.communities.example");
  await r.advance(1500);
  assert.equal(r.sent.length, 0);
});

test("recovery key is derived from decision IDs (never restarts at :1 across reloads)", async () => {
  const run1 = cloudRig();
  run1.waker.note({ assetId: "rv_bakery" }, { ...posted(CLOUD_AGENT), agentEnvelope: true });
  await run1.decide("hero");
  await run1.finish();
  assert.equal(run1.sent.length, 1);
  const key1 = run1.sent[0].recovery.key;
  assert.match(key1, /^black4-review-wake:.*d-hero/);

  // Simulated reload: approving a different item in the same thread gets a distinct recovery key.
  const run2 = cloudRig();
  run2.waker.note({ assetId: "rv_bakery" }, posted(CLOUD_AGENT));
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
