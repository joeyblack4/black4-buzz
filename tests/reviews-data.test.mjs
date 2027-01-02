// Reviews' data: reading reviews by locator, keeping decision tokens to
// itself, and every decision's life from Undo to its receipt. Fake MCP
// answers and a hand-turned clock; fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";

const { reviewData, reviewReplaces, reviewLocator, reviewLink, reviewOrder, reviewGroups, reviewState, wordDiff, REVIEW_UNDO_MS,
  reviewGoalChoices, reviewGoalNow, reviewAreaChoices, reviewServesArea, reviewHasUnassigned, reviewMatchesAssignee, REVIEW_ASSIGNEE_UNASSIGNED, reviewPastEntry, REVIEW_SHELVED, reviewCarry, reviewCarryScreens,
  reviewMatchesSearch, reviewShown, reviewFollowUps, REVIEW_ALL_GOALS, REVIEW_NO_GOAL, reviewBusinessCounts, reviewHeadline, reviewDestination, reviewScreens, reviewStalledWhy, reviewChecks } = await freshPlugin();

const token = (n) => `b4rd_${String(n).padEnd(43, "x")}`;
const tool = (data, meta) => ({ structuredContent: { data }, content: [{ type: "text", text: JSON.stringify({ data }) }], ...(meta ? { _meta: { "ai.black4/review-card": meta } } : {}) });
const refusal = (code, message = code) => ({ isError: true, structuredContent: { error: { code, message } }, content: [{ type: "text", text: JSON.stringify({ error: { code, message } }) }] });

/** A fictional review: a bakery's menu change with two items. */
function bakery({ version = 1, decided = {}, decideIn = "card" } = {}) {
  const item = (key) => ({
    key, version, title: `Change ${key}`, workType: "storefront_content", action: "Update the menu.", status: decided[key] ? "decided" : "awaiting_decision",
    decidable: !decided[key], decision: decided[key] ?? null, reviewUrl: `https://app.black4.ai/r/rv_bakery?v=${version}&item=${key}`,
    card: { question: `Change the ${key}?`, stake: { kind: "customers", text: "Shown to 1,200 visitors a week." }, facts: ["Reversible"],
      show: { type: "text", label: "Menu line", before: "Fresh rye bread daily", after: "Fresh sourdough bread daily" } },
    brief: { why: "Asked for", expectedResult: "More orders", before: "rye", after: "sourdough" },
  });
  return { kind: "black4_review", audience: "staff", businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", version,
    reviewUrl: `https://app.black4.ai/r/rv_bakery?v=${version}`, focusItemKey: "hero", items: [item("hero"), item("price")], decideIn, decide: "People decide." };
}
const QUEUE = { kind: "black4_review_queue", total: 3, listed: 3, reviews: [
  { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", items: [{ key: "hero", version: 1, title: "Change hero", age: "2h" }, { key: "price", version: 1, title: "Change price", age: "2h" }] },
  { businessId: "business-tide", businessName: "Tide Surf", assetId: "rv_surf", title: "Ad", items: [{ key: "ad", version: 3, title: "Pause the ad", age: "1d" }] },
] };

/** reviewData over a scripted `call`, on a manual clock. */
function data(script = {}) {
  let clock = 1_000_000;
  const timers = new Map();
  let serial = 0;
  const calls = [];
  let minted = 0;
  const call = async (name, args) => {
    calls.push({ name, args });
    if (script[name]) return script[name](args, calls);
    if (name === "open_review") {
      const value = script.review?.() ?? bakery();
      const tokens = Object.fromEntries(value.items.filter((item) => item.decidable).map((item) => [item.key, { token: token(++minted), version: item.version, expiresAt: new Date(clock + 15 * 60 * 1000).toISOString() }]));
      return tool(value, value.decideIn === "card" ? { decisionTokens: tokens, previews: {}, beforePreviews: {} } : { decisionTokens: {}, previews: {}, beforePreviews: {} });
    }
    if (name === "review_queue") return tool(QUEUE);
    if (name === "decide_review_item") return tool({ decision: { id: "d1", itemKey: args.itemKey, verdict: args.verdict, reviewer: "Pat", executionStatus: args.verdict === "approved" ? "pending" : "not_applicable", decidedAt: "2026-11-17T00:00:00Z" }, next: "ok" });
    throw new Error(`unexpected ${name}`);
  };
  const store = reviewData(call, {
    now: () => clock,
    setTimer: (fn, ms) => { const id = ++serial; timers.set(id, { fn, at: clock + ms }); return id; },
    clearTimer: (id) => timers.delete(id),
  });
  const advance = async (ms) => {
    clock += ms;
    for (const [id, timer] of [...timers]) if (timer.at <= clock) { timers.delete(id); timer.fn(); }
    await settle();
  };
  return { store, calls, advance, timers, setClock: (value) => { clock = value; } };
}
const throttle = (retryAfter) => Object.assign(new Error("Black 4 answered HTTP 429."), { code: "http", status: 429, retryAfter });
const thumbnail = (n) => ({ businessId: "business-crumb", assetId: `asset_${n}`, version: 1,
  capture: { url: `https://content.example.test/v/grant/${n}.jpg` } });
const imagePart = { content: [{ type: "image", data: "aGk=", mimeType: "image/jpeg" }] };

const decideCalls = (calls) => calls.filter((entry) => entry.name === "decide_review_item");

test("review links are locators: business, item and version, and nothing else", () => {
  assert.deepEqual(reviewLocator("https://app.black4.ai/r/rv_bakery?v=2&item=hero"), { kind: "review", assetId: "rv_bakery", itemKey: "hero", version: 2 });
  assert.deepEqual(reviewLocator("https://app.black4.ai/r/rv_bakery?business=business-crumb"), { kind: "review", assetId: "rv_bakery", businessId: "business-crumb" });
  assert.deepEqual(reviewLocator("https://app.black4.ai/reviews?business=business-crumb"), { kind: "queue", businessId: "business-crumb" });
  assert.equal(reviewLocator("https://example.test/r/rv_bakery"), null);
  assert.equal(reviewLink({ assetId: "rv_bakery", businessId: "business-crumb", itemKey: "hero", version: 2 }), "https://app.black4.ai/r/rv_bakery?v=2&item=hero&business=business-crumb");
  assert.deepEqual(reviewOrder(QUEUE).map((entry) => entry.key), ["hero", "price", "ad"]);
  assert.deepEqual(reviewGroups(QUEUE).map((group) => [group.businessName, group.items.length]), [["Crumb & Co", 2], ["Tide Surf", 1]]);
});

test("who may send it back is asked apart from who may approve it: no yes goes out, a change request does", async () => {
  const back = () => { const value = bakery(); Object.assign(value.items[0], { status: "another_approver", decidable: false, mayApprove: false, maySendBack: true }); return value; };
  const opened = (value) => tool(value, { decisionTokens: Object.fromEntries(value.items.map((item, n) => [item.key, { token: token(n + 1), version: item.version, expiresAt: new Date(1_000_000 + 15 * 60 * 1000).toISOString() }])) });
  const { store, calls, advance } = data({ open_review: () => opened(back()) });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" }), [hero, price] = review.items;
  assert.deepEqual([store.canDecide(review, hero), store.canSendBack(review, hero), store.canDecide(review, price), store.canSendBack(review, price)], [false, true, true, true]);
  assert.equal(store.propose({ review, item: hero, verdict: "approved" }), null, "a key or a menu can't approve it either");
  assert.equal(store.propose({ review, item: hero, verdict: "changes_requested", feedback: " " }), null, "it still needs words");
  assert.equal(store.propose({ review, item: hero, verdict: "changes_requested", feedback: "Shorter, please." }).state, "pending");
  await advance(REVIEW_UNDO_MS + 10);
  assert.deepEqual(decideCalls(calls).map(({ args }) => [args.itemKey, args.verdict, args.feedback]), [["hero", "changes_requested", "Shorter, please."]]);
  const after = store.cachedReview("business-crumb", "rv_bakery"), done = after.items[0];
  assert.deepEqual([done.decidable, done.mayApprove, done.maySendBack, store.canSendBack(after, done)], [false, false, false, false]);
});

test("a link without its business opens through open_review without one, else the queue, and an unknown one is not a fault", async () => {
  // Today's server needs businessId: one refusal, then the queue, and never again.
  const old = data({ open_review: (args) => args.businessId ? tool(bakery(), { decisionTokens: {} }) : Promise.reject(Object.assign(new Error("MCP error -32602: businessId required"), { code: "rpc" })) });
  const review = await old.store.open(reviewLocator("https://app.black4.ai/r/rv_bakery?item=hero"));
  assert.equal(review.businessName, "Crumb & Co");
  assert.deepEqual(old.calls.map((entry) => [entry.name, entry.args.businessId]), [["open_review", undefined], ["review_queue", undefined], ["open_review", "business-crumb"]]);
  await assert.rejects(old.store.open(reviewLocator("https://app.black4.ai/r/rv_elsewhere")), (error) => error.code === "elsewhere");
  assert.equal(old.calls.filter((entry) => entry.name === "open_review" && !entry.args.businessId).length, 1, "a server that needs businessId is asked by business from then on");
  // A newer server answers without businessId.
  const fresh = data();
  await fresh.store.open(reviewLocator("https://app.black4.ai/r/rv_bakery"));
  assert.deepEqual(fresh.calls.map((entry) => entry.name), ["open_review"]);
});

test("open_review's tokens stay inside: the data it returns has no _meta, no token anywhere", async () => {
  const { store } = data();
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.doesNotMatch(JSON.stringify(review), /b4rd_|_meta|decisionTokens/);
  assert.equal(store.canDecide(review, review.items[0]), true);
  assert.doesNotMatch(JSON.stringify(store.receipts()), /b4rd_/);
});

test("closing the window sends every decision still waiting for Undo, once, and an undone one stays unsent", async () => {
  const { store, calls, advance } = data();
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" }), [hero, price] = review.items;
  store.undo(store.propose({ review, item: price, verdict: "approved" }).id);
  const { id } = store.propose({ review, item: hero, verdict: "approved" });
  assert.equal(store.unsent(), 1);
  store.flush();
  assert.equal(store.unsent(), 0);
  await advance(0);
  store.flush();
  await advance(20_000);
  assert.deepEqual(decideCalls(calls).map(({ args }) => [args.itemKey, args.verdict]), [["hero", "approved"]]);
  assert.equal(store.receipt(id).state, "saved");
});

test("a decision waits for Undo; Undo sends nothing; then it is sent once with its own token", async () => {
  const { store, calls, advance } = data();
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const [hero] = review.items;
  assert.equal(REVIEW_UNDO_MS, 8000);
  let receipt = store.propose({ review, item: hero, verdict: "approved" });
  assert.equal(receipt.state, "pending");
  await advance(7000);
  assert.equal(decideCalls(calls).length, 0, "nothing reaches the server before the Undo window ends");
  assert.equal(store.undo(receipt.id), true);
  await advance(5000);
  assert.equal(decideCalls(calls).length, 0, "Undo sent nothing");
  receipt = store.propose({ review, item: hero, verdict: "approved" });
  await advance(8000);
  assert.equal(decideCalls(calls).length, 1);
  const sent = decideCalls(calls)[0].args;
  assert.deepEqual({ ...sent, decisionToken: undefined }, { businessId: "business-crumb", assetId: "rv_bakery", version: 1, itemKey: "hero", verdict: "approved", decisionToken: undefined });
  assert.match(sent.decisionToken, /^b4rd_/);
  assert.equal(store.receipt(receipt.id).state, "saved");
  assert.deepEqual(reviewState(hero, store.receipt(receipt.id)), { tone: "approved", text: "Approved by Pat · waiting to run" }, "approval is not completion");
  assert.equal(store.propose({ review, item: hero, verdict: "approved" }).state, "saved", "a saved item is not sent again");
  await advance(9000);
  assert.equal(decideCalls(calls).length, 1);
});

test("Ask for changes and Reject need feedback; disposing cancels a waiting decision", async () => {
  const { store, calls, advance } = data();
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(store.propose({ review, item: review.items[0], verdict: "changes_requested" }), null);
  assert.equal(store.propose({ review, item: review.items[0], verdict: "rejected", feedback: "   " }), null);
  assert.equal(store.propose({ review, item: review.items[0], verdict: "maybe" }), null);
  const receipt = store.propose({ review, item: review.items[0], verdict: "changes_requested", feedback: "Keep rye too." });
  assert.equal(receipt.state, "pending");
  store.dispose();
  await advance(20000);
  assert.equal(decideCalls(calls).length, 0, "nothing is sent after Reviews stops");
});

test("bulk approval: each item its own call and token and receipt, and a partial failure shows per item", async () => {
  const { store, calls, advance } = data({ decide_review_item: (args) => args.itemKey === "price" ? refusal("access_changed", "Your Black 4 access changed.")
    : tool({ decision: { id: "d", itemKey: args.itemKey, verdict: "approved", reviewer: "Pat", executionStatus: "pending" } }) });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const receipts = review.items.map((item) => store.propose({ review, item, verdict: "approved" }));
  await advance(8000);
  const sent = decideCalls(calls).map((entry) => entry.args);
  assert.deepEqual(sent.map((args) => args.itemKey), ["hero", "price"]);
  assert.notEqual(sent[0].decisionToken, sent[1].decisionToken, "each item has its own token");
  assert.deepEqual(receipts.map((receipt) => store.receipt(receipt.id).state), ["saved", "failed"]);
  assert.match(store.receipt(receipts[1].id).message, /access changed/);
});

test("a conflict reads the review again and offers its new state; a token near expiry is renewed first", async () => {
  let version = 1;
  const { store, calls, advance, setClock } = data({ review: () => bakery({ version }), decide_review_item: () => refusal("stale_review", "A newer version exists.") });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const receipt = store.propose({ review, item: review.items[0], verdict: "approved" });
  version = 2;
  await advance(8000);
  assert.equal(store.receipt(receipt.id).state, "conflict");
  assert.equal(store.receipt(receipt.id).code, "stale_review");
  // A decision with the same verdict on a newer version cannot confirm the original receipt.
  let revision = bakery();
  const stale = data({ review: () => revision, decide_review_item: () => refusal("decision_exists") });
  const original = await stale.store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const waiting = stale.store.propose({ review: original, item: original.items[0], verdict: "approved" });
  const notifications = [];
  stale.store.onDecided(saved => notifications.push(saved));
  revision = bakery({ version: 2, decided: { hero: { id: "d-next", verdict: "approved" } } });
  await stale.advance(8000);
  assert.equal(stale.store.receipt(waiting.id).code, "stale_review");
  assert.deepEqual(notifications, []);
  // A renewed token naming a version the person has not seen sends nothing.
  const second = data({ review: () => bakery({ version }) });
  version = 1;
  const seen = await second.store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const pending = second.store.propose({ review: seen, item: seen.items[0], verdict: "approved" });
  version = 2;
  second.setClock(1_000_000 + 15 * 60 * 1000 - 10_000); // the token is about to lapse
  await second.advance(8000);
  assert.equal(decideCalls(second.calls).length, 0);
  assert.equal(second.store.receipt(pending.id).state, "conflict");
  void setClock; void calls;
});

test("an answer that never comes is unknown until the review is read again", async () => {
  let decidedOnServer = false;
  const { store, advance } = data({
    review: () => bakery({ decided: decidedOnServer ? { hero: { verdict: "approved", reviewer: "Pat", executionStatus: "in_progress" } } : {} }),
    decide_review_item: () => { decidedOnServer = true; return new Promise(() => {}); },
  });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const receipt = store.propose({ review, item: review.items[0], verdict: "approved" });
  await advance(8000);
  assert.equal(store.receipt(receipt.id).state, "sending");
  await advance(30000);
  assert.equal(store.receipt(receipt.id).state, "saved", "read again, the server's own decision settles it");
  assert.equal(reviewState(null, store.receipt(receipt.id)).text, "Approved by Pat · running");
});

test("without tokens (decideIn reviews) nothing can be decided here", async () => {
  const { store } = data({ review: () => bakery({ decideIn: "reviews" }) });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(store.canDecide(review, review.items[0]), false);
  assert.equal(store.propose({ review, item: review.items[0], verdict: "approved" }), null);
});

test("word diff keeps whole words", () => {
  assert.deepEqual(wordDiff("Fresh rye bread daily", "Fresh sourdough bread daily"),
    [{ kind: "same", text: "Fresh " }, { kind: "removed", text: "rye" }, { kind: "added", text: "sourdough" }, { kind: "same", text: " bread daily" }]);
});

test("signing out or switching account forgets everything: queue, reviews, tokens, and a decision still in its Undo window", async () => {
  const { store, calls, advance } = data();
  store.noteQueue(QUEUE);
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const receipt = store.propose({ review, item: review.items[0], verdict: "approved" });
  store.reset();
  assert.equal(store.queue, null);
  assert.equal(store.cachedReview("business-crumb", "rv_bakery"), null);
  assert.equal(store.receipt(receipt.id), null);
  assert.equal(store.canDecide(review, review.items[0]), false, "no token survives");
  await advance(20000);
  assert.equal(decideCalls(calls).length, 0, "the waiting decision was never sent");
});

test("the byline: who made it and what set it off; a signed agent only when Black 4 verified its key", async () => {
  const { reviewByline } = await freshPlugin();
  // Older servers: madeBy whole, origin from job / requestedBy.
  assert.deepEqual(reviewByline(null, { madeBy: "copy-bot · Mira", requestedBy: "proactive" }),
    { maker: { name: "copy-bot · Mira", agent: false, signed: false }, origin: { kind: "unknown", text: "What started it was not recorded" } });
  assert.deepEqual(reviewByline(null, { madeBy: "x", requestedBy: "Pat Lee", threadId: "root-1" }).origin, { kind: "request", text: "Asked by Pat Lee", threadId: "root-1" });
  assert.deepEqual(reviewByline(null, { madeBy: "x", job: { jobId: "j1", jobName: "Competitor watch" } }).origin, { kind: "job", text: "Scheduled job Competitor watch" });
  // Platform Control's producer and origin (review-artifact slice A).
  const key = "ab".repeat(32);
  const signed = reviewByline(null, { madeBy: "ignored", producer: { agent: "Mira", agentKey: key, model: "Fable 5.2", effort: "high", app: "Claude Code", person: "pat@example.test", verified: { person: true, agentKey: true } },
    origin: { kind: "job", job: { jobId: "j1", jobName: "Competitor watch", runId: "r1", startedAt: null } } });
  assert.deepEqual(signed, { maker: { name: "Mira", agent: true, signed: true, pubkey: key, app: "Fable 5.2 via Claude Code", person: "pat@example.test", personVerified: true },
    origin: { kind: "job", text: "Scheduled job Competitor watch" } });
  const reported = reviewByline(null, { producer: { agent: "Mira", agentKey: key, model: null, effort: null, app: "Codex", person: null, verified: { person: false, agentKey: false } }, origin: { kind: "unknown" } });
  assert.equal(reported.maker.signed, false, "a key the request did not sign is not shown as the agent's identity");
  assert.equal(reported.maker.pubkey, undefined);
  assert.deepEqual(reported.origin, { kind: "unknown", text: "What started it was not recorded" });
  assert.deepEqual(reviewByline(null, { producer: { agent: null, verified: {} }, origin: { kind: "request", requestedBy: "Sam", threadId: "t9" } }).origin, { kind: "request", text: "Asked by Sam", threadId: "t9" });
});

test("the byline names no app Black 4 could not name: its placeholder \"agent\" is left out, never guessed", async () => {
  const { reviewByline } = await freshPlugin();
  const key = "cd".repeat(32);
  const producer = (app, model = "gpt-6") => ({ agent: "Wren", agentKey: key, model, effort: null, app, person: "ops@example.test", verified: { person: true, agentKey: true } });
  assert.equal(reviewByline(null, { producer: producer("agent") }).maker.app, "gpt-6", "the model alone, without \"via agent\"");
  assert.equal(reviewByline(null, { producer: producer(" Agent ") }).maker.app, "gpt-6");
  assert.equal("app" in reviewByline(null, { producer: producer("agent", null) }).maker, false, "nothing at all when only the placeholder is sent");
  assert.equal(reviewByline(null, { producer: producer("Codex") }).maker.app, "gpt-6 via Codex", "a real app is still named");
  assert.equal(reviewByline(null, { producer: producer("agent-runner") }).maker.app, "gpt-6 via agent-runner", "only the exact placeholder is dropped");
  // madeBy, when it is all there is: the appended agent key is not part of the name.
  assert.equal(reviewByline(null, { madeBy: `gpt-6 · Wren via agent [nostr:${key}]` }).maker.name, "gpt-6 · Wren via agent");
  assert.equal(reviewByline(null, { madeBy: `[nostr:${key}]`, producer: producer("agent") }).maker.name, "Wren");
});

test("too many at once (HTTP 429): the same call is sent again with the same token, and saves once", async () => {
  let refusals = 1;
  const { store, calls, advance } = data({ decide_review_item: (args) => refusals-- > 0
    ? Promise.reject(Object.assign(new Error("Black 4 answered HTTP 429: slow down."), { code: "http" }))
    : tool({ decision: { id: "d1", itemKey: args.itemKey, verdict: args.verdict, reviewer: "Pat", executionStatus: "pending" } }) });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const receipt = store.propose({ review, item: review.items[0], verdict: "approved" });
  await advance(8000);
  await advance(1500);
  const sent = decideCalls(calls);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].args.decisionToken, sent[1].args.decisionToken, "the same token, safe to repeat");
  assert.equal(store.receipt(receipt.id).state, "saved");
});

test("captures: the page's picture (and its before) from _meta, through get_review_file or else its own link; the queue's capture too", async () => {
  const CAPTURE = "https://content.example.test/v/grant-c/_captures/hero-1440.jpg";
  const { store, calls } = data({
    open_review: () => tool(bakery(), { decisionTokens: {}, previews: { hero: { url: "https://content.example.test/v/g/index.html", contentType: "text/html" } }, beforePreviews: {},
      captures: { hero: { desktop: { url: CAPTURE, expiresAt: "2099-01-01T00:00:00Z", contentType: "image/jpeg" }, phone: { url: "https://content.example.test/v/g/p.jpg", contentType: "image/jpeg" } } },
      beforeCaptures: { hero: { desktop: { url: "https://content.example.test/v/g/before.jpg", contentType: "image/jpeg" } } } }),
    get_review_file: (args) => args.path === "before.jpg" ? { content: [{ type: "image", data: "aGk=", mimeType: "image/jpeg" }] } : refusal("review_file_not_found"),
  });
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(store.preview(review.businessId, review.assetId, "hero"), "https://content.example.test/v/g/index.html", "the live page");
  assert.equal(store.pictureKind(review.businessId, review.assetId, "hero"), "capture");
  assert.equal(store.hasBeforeCapture(review.businessId, review.assetId, "hero"), true);
  assert.equal(await store.image(review.businessId, review.assetId, "hero", "capture"), CAPTURE, "not a review file: shown from its own exact-file link");
  assert.equal(await store.image(review.businessId, review.assetId, "hero", "beforeCapture"), "data:image/jpeg;base64,aGk=", "a review file: read through the MCP");
  assert.deepEqual(calls.filter((call) => call.name === "get_review_file").map((call) => call.args.path), ["_captures/hero-1440.jpg", "before.jpg"]);
  // A chat's card asks for the phone-size picture; one that was never taken is null, so the desktop one stands in.
  assert.equal(store.phoneKind(review.businessId, review.assetId, "hero", "after"), "phoneCapture");
  assert.equal(store.phoneKind(review.businessId, review.assetId, "hero", "before"), null);
  assert.equal(await store.image(review.businessId, review.assetId, "hero", "phoneCapture"), "https://content.example.test/v/g/p.jpg");
  // The queue's own capture link, when the platform sends one.
  const entry = { businessId: "business-crumb", assetId: "rv_bakery", version: 1, capture: { url: CAPTURE, contentType: "image/jpeg" } };
  assert.equal(store.queuePicture(entry), null, "asked for, not yet read");
  await settle();
  assert.equal(store.queuePicture(entry), CAPTURE);
  assert.equal(store.queuePicture({ businessId: "b", assetId: "a" }), null, "an older queue sends none");
});

test("the queue's picture is read once per version's file, though each queue read signs a new link", async () => {
  const { store, calls } = data({ get_review_file: () => imagePart });
  const entry = (grant, version = 1) => ({ businessId: "business-crumb", assetId: "rv_bakery", version,
    capture: { url: `https://content.example.test/v/${grant}/_captures/hero-1440.jpg?e=${grant}`, contentType: "image/jpeg" } });
  assert.equal(store.queuePicture(entry("g1")), null);
  await settle();
  const shown = store.queuePicture(entry("g1"));
  assert.match(shown, /^data:image\//);
  // The next minute's queue: a new signed link to the same file.
  assert.equal(store.queuePicture(entry("g2")), shown, "kept by the file, not the link");
  assert.equal(calls.filter(({ name }) => name === "get_review_file").length, 1);
  // A new version is new work: its picture is read again.
  assert.equal(store.queuePicture(entry("g3", 2)), null);
  await settle();
  assert.equal(calls.filter(({ name }) => name === "get_review_file").length, 2);
});

test("a long queue keeps every small picture, so a fresh set of links reads none of them again", async () => {
  const { store, calls } = data({ get_review_file: () => imagePart });
  const rows = (grant) => Array.from({ length: 45 }, (_, n) => ({ businessId: "business-crumb", assetId: `rv_${n}`, version: 1,
    capture: { url: `https://content.example.test/v/${grant}/_captures/${n}.jpg?e=${grant}`, contentType: "image/jpeg" } }));
  rows("g1").forEach(store.queuePicture);
  for (let n = 0; n < 60; n += 1) await settle();
  const read = () => calls.filter(({ name }) => name === "get_review_file").length;
  assert.equal(read(), 45);
  for (const grant of ["g2", "g3"]) {
    assert.equal(rows(grant).filter((row) => store.queuePicture(row)).length, 45, "all still showing");
    await settle();
  }
  assert.equal(read(), 45);
});

test("a 25-row queue uses one thumbnail slot and foreground reads go before the next row", async () => {
  const firstImage = Promise.withResolvers();
  const open = Promise.withResolvers();
  const queue = Promise.withResolvers();
  const { store, calls } = data({
    get_review_file: ({ path }) => path === "0.jpg" ? firstImage.promise : imagePart,
    open_review: () => open.promise,
    review_queue: () => queue.promise,
  });
  const rows = Array.from({ length: 25 }, (_, n) => thumbnail(n));
  rows.forEach(store.queuePicture);
  rows.forEach(store.queuePicture);
  assert.deepEqual(calls.map(({ name }) => name), ["get_review_file"]);

  const opened = store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const listed = store.readQueue();
  firstImage.resolve(imagePart);
  await settle();
  assert.deepEqual(calls.map(({ name }) => name), ["get_review_file", "open_review", "review_queue"]);

  open.resolve(tool(bakery()));
  queue.resolve(tool(QUEUE));
  await Promise.all([opened, listed]);
  await settle();
  assert.deepEqual(calls.filter(({ name }) => name === "get_review_file").map(({ args }) => args.path), rows.map((_, n) => `${n}.jpg`));
  assert.equal(store.queuePicture(rows[24]), "data:image/jpeg;base64,aGk=");
});

test("foreground and thumbnail reads honor Retry-After and stop after two retries", async () => {
  let queueAttempts = 0;
  const { store, calls, advance } = data({
    review_queue: () => { if (queueAttempts++ === 0) throw throttle("3"); return tool(QUEUE); },
    get_review_file: () => { throw throttle(); },
  });
  const queued = store.readScoped({ businessId: "business-crumb" });
  store.queuePicture(thumbnail(0));
  await settle();
  await advance(2999);
  assert.deepEqual(calls.map(({ name }) => name), ["review_queue"]);
  await advance(1);
  await queued;
  assert.deepEqual(calls.map(({ name }) => name), ["review_queue", "review_queue", "get_review_file"]);
  await advance(1000);
  await advance(1999);
  assert.equal(calls.length, 4);
  await advance(1);
  await advance(10_000);
  assert.equal(calls.length, 5);
  assert.equal(store.queuePicture(thumbnail(0)), thumbnail(0).capture.url, "the exact-file fallback still works");
});

test("reset drops queued thumbnails and cancels retries from the old sign-in", async () => {
  const { store, calls, advance } = data({ get_review_file: () => { throw throttle("3"); } });
  store.queuePicture(thumbnail(0));
  store.queuePicture(thumbnail(1));
  await settle();
  store.reset();
  await advance(3000);
  assert.deepEqual(calls.map(({ args }) => args.path), ["0.jpg"]);
  assert.equal(store.queuePicture(thumbnail(0)), null, "the old attempt did not repopulate the cache");
  assert.deepEqual(calls.map(({ args }) => args.path), ["0.jpg", "0.jpg"]);
});

test("the queue's captures come from _meta by assetId, onto the review they picture, for the plugin's own screens", async () => {
  const { reviewQueueOf } = await freshPlugin();
  const link = { url: "https://content.example.test/v/g/_captures/menu.jpg", expiresAt: "2099-01-01T00:00:00Z", contentType: "image/jpeg" };
  const result = tool(QUEUE, { captures: { rv_bakery: { desktop: link }, rv_unknown: { desktop: link } } });
  const queue = reviewQueueOf(result);
  assert.deepEqual(queue.reviews.find((review) => review.assetId === "rv_bakery").capture, { desktop: link });
  assert.equal(queue.reviews.find((review) => review.assetId === "rv_surf").capture, undefined, "no capture yet: none");
  assert.equal(QUEUE.reviews[0].capture, undefined, "the answer itself is not changed");
  assert.deepEqual(reviewQueueOf(tool(QUEUE)), QUEUE, "an older server: the queue as it was");
  assert.deepEqual(reviewQueueOf(tool(QUEUE, { captures: { rv_bakery: { desktop: { url: "javascript:alert(1)" } } } })).reviews[0].capture, undefined, "only https links");
  // Read by the store, it reaches queue rows.
  const { store } = data({ review_queue: () => result });
  await store.readQueue();
  const entry = reviewOrder(store.queue).find((candidate) => candidate.assetId === "rv_bakery");
  assert.deepEqual(entry.capture, { desktop: link });
});

// ---- the Goal filter ---------------------------------------------------------------
// The queue is capped, so the server filters by goal and counts: the plugin draws
// its menu from the answer's top-level goals and noGoal, never from counting rows.
const SPRING = { path: "goals/spring-orders.md", title: "More spring orders" };
const LOYAL = { path: "goals/repeat-buyers.md", title: "More repeat buyers" };
const review = (assetId, goals, keys = ["a"]) => ({ businessId: "business-crumb", businessName: "Crumb & Co", assetId, title: assetId, goals,
  items: keys.map((key) => ({ key, version: 1, title: `${assetId} ${key}` })) });
/** A fictional server's review_queue: filtered by goal, counted over everything waiting (here more than it lists). */
function goalServer(args = {}) {
  const all = [review("rv_menu", [SPRING], ["a", "b"]), review("rv_mail", [SPRING, LOYAL]), review("rv_hours", [])];
  const shown = !args.goal ? all : all.filter((entry) => args.goal === "none" ? !entry.goals.length : entry.goals.some((goal) => goal.path === args.goal));
  return { kind: "black4_review_queue", total: shown.reduce((n, entry) => n + entry.items.length, 0) + 40, listed: 4, truncated: true, blocked: [], stalled: [],
    ...(args.goal ? { goal: args.goal } : {}), reviews: shown,
    goals: [{ ...LOYAL, reviews: 7 }, { ...SPRING, reviews: 31 }, { path: "goals/empty.md", title: "Nothing waits", reviews: 0 }, { path: "", title: "no path", reviews: 2 }], noGoal: 12 };
}

test("goal choices are the server's counts for the whole queue, not a count of the rows it listed", () => {
  assert.deepEqual(reviewGoalChoices(goalServer()), { goals: [
    { path: LOYAL.path, title: LOYAL.title, count: 7 }, { path: SPRING.path, title: SPRING.title, count: 31 },
  ], noGoal: 12 }, "a goal with nothing waiting, or without a path, is left out");
  assert.deepEqual(reviewGoalChoices(goalServer({ goal: SPRING.path })).goals.map((goal) => goal.count), [7, 31], "they ignore the goal asked for");
});

test("an older server, or a queue where no review serves a goal: no filter at all, whatever was chosen", () => {
  for (const queue of [{ kind: "black4_review_queue", reviews: [review("rv_menu", undefined)] }, { ...goalServer(), goals: [], noGoal: 3 }, null]) {
    const choices = reviewGoalChoices(queue);
    assert.deepEqual(choices.goals, [], "nothing to offer, so the menu is not drawn");
    for (const chosen of [SPRING.path, REVIEW_NO_GOAL, undefined]) assert.equal(reviewGoalNow(choices, chosen), REVIEW_ALL_GOALS);
  }
  const choices = reviewGoalChoices(goalServer());
  assert.equal(reviewGoalNow(choices, LOYAL.path), LOYAL.path);
  assert.equal(reviewGoalNow(choices, REVIEW_NO_GOAL), REVIEW_NO_GOAL);
  assert.equal(reviewGoalNow(choices, "goals/decided-away.md"), REVIEW_ALL_GOALS, "its last review was decided: back to all goals");
  assert.equal(reviewGoalNow({ ...choices, noGoal: 0 }, REVIEW_NO_GOAL), REVIEW_ALL_GOALS);
});

test("a goal is asked of the server; its answer is kept beside the whole queue, follows the poll, and loses decided items", async () => {
  const { store, calls } = data({ review_queue: (args) => tool(goalServer(args)) });
  await store.readQueue();
  assert.equal(store.queue.total, 44, "the whole queue: what the badge counts");
  await store.readScoped({ goal: SPRING.path });
  assert.deepEqual(calls.filter((call) => call.name === "review_queue").map((call) => call.args), [{ embed: false, kind: "review", sort: "assigned_first" }, { goal: SPRING.path, embed: false, kind: "review", sort: "assigned_first" }]);
  const spring = store.scopedQueue({ goal: SPRING.path });
  assert.equal(spring.goal, SPRING.path);
  assert.deepEqual(reviewShown(spring).map((entry) => entry.id), ["business-crumb/rv_menu/a", "business-crumb/rv_menu/b", "business-crumb/rv_mail/a"]);
  assert.equal(store.queue.total, 44, "the whole queue is not narrowed");
  await store.readScoped({ businessId: "business-crumb", goal: REVIEW_NO_GOAL });
  assert.deepEqual(calls.at(-1).args, { businessId: "business-crumb", goal: "none", embed: false, kind: "review", sort: "assigned_first" });
  assert.equal(store.scopedQueue({ goal: LOYAL.path }), null, "not asked for: not read");
  // The badge's poll brings the narrower answers along.
  store.noteQueue(goalServer());
  await settle();
  assert.deepEqual(calls.slice(-2).map((call) => call.args), [{ goal: SPRING.path, embed: false, kind: "review", sort: "assigned_first" }, { businessId: "business-crumb", goal: "none", embed: false, kind: "review", sort: "assigned_first" }]);
  store.reset();
  assert.equal(store.scopedQueue({ goal: SPRING.path }), null, "a new connection forgets them");
});

test("reviewShown narrows a loaded queue by business and by each review's own goals", () => {
  const ids = (entries) => entries.map((entry) => `${entry.assetId}:${entry.key}`).join(" ");
  assert.equal(ids(reviewShown(goalServer(), { goal: LOYAL.path })), "rv_mail:a");
  assert.equal(ids(reviewShown(goalServer(), { goal: REVIEW_NO_GOAL })), "rv_hours:a");
  assert.equal(ids(reviewShown(goalServer(), { businessId: "business-surf" })), "");
});

test("each business's waiting count is the server's, not the capped list's; every business shows", () => {
  // The list holds 3 items of 2 businesses; the server counts 47, 9 and 2 across 3.
  const capped = { ...QUEUE, total: 58, listed: 3, truncated: true, businesses: [
    { businessId: "business-crumb", businessName: "Crumb & Co", decisions: 47 },
    { businessId: "business-dune", businessName: "Dune Kites", decisions: 9 },
    { businessId: "business-tide", businessName: "Tide Surf", decisions: 2 },
    { businessId: "business-none", businessName: "Nothing Waiting", decisions: 0 },
    { businessId: "business-crumb", businessName: "Crumb & Co again", decisions: 5 },
  ] };
  assert.deepEqual(reviewBusinessCounts(capped).map((row) => [row.businessName, row.count]),
    [["Crumb & Co", 47], ["Dune Kites", 9], ["Tide Surf", 2]], "the server's counts, none at zero, each business once");
  assert.deepEqual(reviewBusinessCounts(QUEUE).map((row) => [row.businessName, row.count]), [["Crumb & Co", 2], ["Tide Surf", 1]],
    "an older server sends no counts: what is listed is all there is");
  assert.deepEqual(reviewBusinessCounts(null), []);
});

test("a generic title gives way to the review's title; a real question is kept", () => {
  assert.equal(reviewHeadline({ title: "Review this document", reviewTitle: "Weekly organic read" }), "Weekly organic read");
  assert.equal(reviewHeadline({ title: "Review this report", reviewTitle: "Spend audit" }), "Spend audit");
  assert.equal(reviewHeadline({ question: "Pause the ad?", title: "Review this document", reviewTitle: "Ads" }), "Pause the ad?");
  assert.equal(reviewHeadline({ title: "Review this document" }), "Review this document", "nothing better to say");
  assert.equal(reviewHeadline({ title: "Review this document's pricing table", reviewTitle: "Menu" }), "Review this document's pricing table");
});

test("what approving writes to is named from the pinned request only, as Platform Control names it", () => {
  const change = (connector, endpoint, connection) => ({ workType: "paid_media", change: { method: "POST", endpoint, connector, connection } });
  const ads = reviewDestination(change("google-marketing", "https://googleads.googleapis.com/v25/customers/1/campaigns:mutate", "connection-google-marketing-a"));
  assert.deepEqual({ name: ads.name, system: ads.system, state: ads.state }, { name: "Updates Google Ads", system: "Google Ads", state: "known" });
  // Its mark is Platform Control's own Google Ads file, not Google's: the longest key wins.
  const mark = (value) => Buffer.from(value.logo.split(",")[1], "base64").toString("utf8");
  assert.match(ads.logo, /^data:image\/svg\+xml;base64,/);
  assert.match(mark(ads), /#FBBC04/i, "Google Ads' yellow");
  assert.notEqual(ads.logo, reviewDestination(change("google-drive", "/x")).logo, "Google Drive falls back to Google's mark");
  assert.ok(reviewDestination(change("shopify", "/admin/api/2025-01/products.json")).logo, "Shopify's mark");
  assert.equal(reviewDestination(change("odd-tool", "/x")).logo, null, "no mark for a system Platform Control has none for");
  assert.equal(reviewDestination(change("google-marketing", "https://searchconsole.googleapis.com/v1/sites")).name, "Updates Google Search Console");
  assert.equal(reviewDestination(change("shopify", "/admin/api/2025-01/products.json")).name, "Updates Shopify");
  assert.equal(reviewDestination(change("treg", "/admin/api/2025-01/products.json", "crumb-store")).name, "Updates Shopify", "Treg: the path names the service, not the connection's name");
  assert.equal(reviewDestination(change("google-ads-crumb", "/x")).name, "Updates Google Ads");
  assert.equal(reviewDestination(change("odd-tool", "/x")).name, "Updates odd-tool", "an unknown system keeps its recorded name");
  assert.deepEqual(reviewDestination({ workType: "paid_media", change: { connector: "shopify", erased: true } }), { name: "Request erased · never runs", state: "erased" });
  assert.deepEqual(reviewDestination({ workType: "document_feedback" }), { name: "Writes nothing", state: "report" });
  assert.equal(reviewDestination({ workType: "paid_media", action: "Raise the Google Ads budget" }), null, "never from the action sentence");

  // Black 4 system objects identify the object by label alone.
  const b4Job = reviewDestination(change("black4", "/standing-work/sw_123", "Black 4 jobs"));
  assert.deepEqual({ name: b4Job.name, system: b4Job.system, systemObject: b4Job.systemObject, state: b4Job.state }, {
    name: "Updates Black 4 · Jobs", system: "Black 4 · Jobs", systemObject: true, state: "known",
  });
  assert.equal(b4Job.logo, null);
  assert.deepEqual(b4Job.logos, []);
  assert.equal(reviewDestination(change("black4", "/meaning/views/revenue", "Meaning")).name, "Updates Black 4 · Meaning");
  assert.equal(reviewDestination(change("black4", "/skills/seo-operations", "Black 4 skill library")).name, "Updates Black 4 · Skills");
  assert.equal(reviewDestination(change("black4", "/skills/seo-operations/notes/biz", "Skill notes")).name, "Updates Black 4 · Skill notes");

  // Server-resolved targets (used in queue rows, collapsed cards, and end-result items like WordPress).
  const wp = reviewDestination({ workType: "seo_content", targets: [{ key: "wordpress", name: "WordPress", detail: "example.com" }] });
  assert.equal(wp.name, "Updates WordPress");
  assert.match(wp.logo, /^data:image\/svg\+xml;base64,/);

  // Multi-tool targets preserve every logo.
  // A connection named after the customer still shows its system, by name and logo.
  const named = reviewDestination({ workType: "paid_media", targets: [{ key: "acme-bakery-google-ads-company", name: "acme-bakery-google-ads-company" }] });
  assert.equal(named.name, "Updates Google Ads");
  assert.equal(named.logo, reviewDestination({ targets: [{ key: "google-ads", name: "Google Ads" }] }).logo);
  assert.ok(named.logo);
  const unknown = reviewDestination({ targets: [{ key: "acme-metadata-tool", name: "acme-metadata-tool" }] });
  assert.deepEqual([unknown.system, unknown.logo], ["acme-metadata-tool", null], "only a whole word names a system");
  assert.equal(reviewDestination({ targets: [{ key: "acme-google-ads", name: "Acme ads" }] }).system, "Acme ads", "a name Platform Control gave stays");
  const multi = reviewDestination({ workType: "crm", targets: [{ key: "hubspot", name: "HubSpot" }, { key: "google-tag-manager", name: "Google Tag Manager" }] });
  assert.equal(multi.name, "Updates HubSpot + Google Tag Manager");
  assert.equal(multi.logos.length, 2);

  // Unpinned Black 4 system object proposals show Black 4 instead of Writes nothing; pure reports stay Writes nothing.
  const unpinnedJob = reviewDestination({ workType: "document_feedback", card: { area: "Agent jobs", question: "Update this job's header?" } });
  assert.equal(unpinnedJob.name, "Updates Black 4 · Jobs");
  assert.equal(unpinnedJob.systemObject, true);
  assert.equal(unpinnedJob.logo, null);
  assert.deepEqual(unpinnedJob.logos, []);
  assert.deepEqual(reviewDestination({ workType: "document_feedback", brief: { reviewType: "report" }, card: { area: "Agent jobs" } }), { name: "Writes nothing", state: "report" });
});

test("bulk reject: one reason, sent with each picked item as its own decision; no reason, nothing proposed", async () => {
  const { store, calls, advance } = data();
  const React = { createElement: () => null, Fragment: "fragment", useState: (v) => [v, () => {}], useRef: (v) => ({ current: v }), useEffect() {}, useLayoutEffect() {}, useId: () => "id" };
  const { decideTogether } = reviewScreens(React, store, { use: () => ({ status: "connected" }) });
  const order = reviewOrder(QUEUE).filter((entry) => entry.businessId === "business-crumb");
  const ids = new Set(order.map((entry) => entry.id));
  assert.deepEqual(await decideTogether(ids, order, "rejected", "  "), { proposed: [], refused: [...ids], changed: [] }, "a rejection needs words");
  const { proposed, refused } = await decideTogether(ids, order, "rejected", "Not this season.");
  assert.deepEqual([proposed.length, refused.length], [2, 0]);
  await advance(8000);
  const sent = decideCalls(calls).map((entry) => entry.args);
  assert.deepEqual(sent.map((args) => [args.itemKey, args.verdict, args.feedback]), [["hero", "rejected", "Not this season."], ["price", "rejected", "Not this season."]]);
  assert.notEqual(sent[0].decisionToken, sent[1].decisionToken, "each its own token");
});

test("a rejected item that comes back as a new version is new work: no stale Rejected, no bounce, and it can be decided", async () => {
  let version = 1;
  const listed = () => ({ kind: "black4_review_queue", total: 2, listed: 2, reviews: [
    { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu",
      items: [{ key: "hero", version, title: "Change hero", age: "1m" }, { key: "price", version: 1, title: "Change price", age: "2h" }] }] });
  const { store, calls, advance } = data({ review: () => bakery({ version }), review_queue: () => tool(listed()) });
  await store.readQueue();
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const receipt = store.propose({ review, item: review.items[0], verdict: "rejected", feedback: "Wrong offer" });
  await advance(8000);
  assert.equal(store.receipt(receipt.id).state, "saved");
  const ids = () => reviewOrder(store.queue).map((entry) => `${entry.id}@${entry.version}`);
  assert.deepEqual(ids(), ["business-crumb/rv_bakery/price@1"], "the decided item leaves the list at once");

  // A poll read before the decision still lists version 1: it stays off the list.
  await store.readQueue();
  assert.deepEqual(ids(), ["business-crumb/rv_bakery/price@1"]);
  assert.equal(store.queue.total, 1);
  assert.equal(store.receipt(receipt.id).state, "saved");

  // The agent sends version 2 (after changes asked; a rejected review comes back as a new review instead).
  version = 2;
  await store.readQueue();
  assert.deepEqual(ids(), ["business-crumb/rv_bakery/hero@2", "business-crumb/rv_bakery/price@1"]);
  assert.equal(store.receipt(receipt.id), null, "version 1's receipt no longer speaks for version 2");
  const fresh = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" }, { fresh: true });
  const hero = fresh.items[0];
  assert.deepEqual(reviewState(hero, store.receipt(receipt.id)), { tone: "waiting", text: "Waiting for you" });
  const again = store.propose({ review: fresh, item: hero, verdict: "approved" });
  assert.equal(again.state, "pending", "a new decision, not the old saved one");
  await advance(8000);
  assert.deepEqual(decideCalls(calls).map((call) => [call.args.itemKey, call.args.version, call.args.verdict]), [["hero", 1, "rejected"], ["hero", 2, "approved"]]);
});

test("a redo says which rejected review it replaces, and why that one was rejected", () => {
  assert.equal(reviewReplaces({ supersedes: { assetId: "rv_old", title: "Paid search plan", rejectedFeedback: "Grow the brand, not one store" } }),
    "Replaces “Paid search plan”, which was rejected: Grow the brand, not one store");
  assert.equal(reviewReplaces({ supersedes: { assetId: "rv_old", title: "Paid search plan", rejectedFeedback: null } }), "Replaces “Paid search plan”, which was rejected");
  assert.equal(reviewReplaces({ supersedes: null }), null);
  assert.equal(reviewReplaces({}), null);
  const [entry] = reviewOrder({ kind: "black4_review_queue", reviews: [{ businessId: "b", businessName: "B", assetId: "rv_new", title: "Brand plan",
    supersedes: { assetId: "rv_old", title: "Paid search plan", rejectedFeedback: "No" }, items: [{ key: "plan", version: 1, title: "Plan" }] }] });
  assert.equal(entry.replaces, "Replaces “Paid search plan”, which was rejected: No");
});

test("after changes asked, a listed v2 opens as v2 through the normal open, not the cached decided v1", async () => {
  let version = 1;
  const listed = () => ({ kind: "black4_review_queue", total: 1, listed: 1, reviews: [
    { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", items: [{ key: "hero", version, title: "Change hero", age: "1m" }] }] });
  const { store, calls, advance } = data({ review: () => bakery({ version }), review_queue: () => tool(listed()) });
  await store.readQueue();
  const review = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  store.propose({ review, item: review.items[0], verdict: "changes_requested", feedback: "Shorter" });
  await advance(8000);
  assert.equal(store.cachedReview("business-crumb", "rv_bakery").items[0].status, "decided");
  // Within the fresh window, the agent's v2 is listed.
  version = 2;
  await store.readQueue();
  assert.equal(store.cachedReview("business-crumb", "rv_bakery"), null, "the stale review is forgotten");
  const opens = calls.filter((call) => call.name === "open_review").length;
  const again = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(calls.filter((call) => call.name === "open_review").length, opens + 1, "read again, not served from cache");
  assert.equal(again.items[0].version, 2);
  assert.equal(store.canDecide(again, again.items[0]), true);
  // A listing of the same version keeps the cache.
  await store.readQueue();
  assert.equal(store.cachedReview("business-crumb", "rv_bakery").items[0].version, 2);
});

test("an open_review answer still in flight when the queue lists a newer version is read again, never kept", async () => {
  let version = 1;
  let release;
  const listed = () => ({ kind: "black4_review_queue", total: 1, listed: 1, reviews: [
    { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", items: [{ key: "hero", version, title: "Change hero", age: "1m" }] }] });
  const answers = [];
  const { store, calls } = data({
    review_queue: () => tool(listed()),
    open_review: () => {
      const value = bakery({ version, decided: version === 1 ? { hero: { verdict: "changes_requested", reviewer: "Pat" } } : {} });
      const reply = tool(value, { decisionTokens: { hero: { token: token(answers.length + 1), version, expiresAt: "2099-01-01T00:00:00Z" } }, previews: {}, beforePreviews: {} });
      answers.push(value.version);
      // The first answer (v1) is held back until released.
      return answers.length === 1 ? new Promise((resolve) => { release = () => resolve(reply); }) : reply;
    },
  });
  await store.readQueue();
  const opening = store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  await settle();
  version = 2;
  await store.readQueue();
  release();
  const opened = await opening;
  assert.equal(opened.items[0].version, 2, "the late v1 answer is read again");
  assert.deepEqual(answers, [1, 2]);
  const again = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(again.items[0].version, 2);
  assert.equal(calls.filter((call) => call.name === "open_review").length, 2, "v2 is now what is kept");
});

test("pictures follow the version: a new version's capture never shows the old one, even when the old read finishes late", async () => {
  let version = 1;
  const V1 = "https://content.example.test/v/g1/_captures/hero-v1.jpg";
  const V2 = "https://content.example.test/v/g2/_captures/hero-v2.jpg";
  let holdV1;
  const listed = () => ({ kind: "black4_review_queue", total: 1, listed: 1, reviews: [
    { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", items: [{ key: "hero", version, title: "Change hero", age: "1m" }] }] });
  const { store } = data({
    review_queue: () => tool(listed()),
    open_review: () => tool(bakery({ version }), { decisionTokens: {}, previews: {}, beforePreviews: {},
      captures: { hero: { desktop: { url: version === 1 ? V1 : V2, contentType: "image/jpeg" } } } }),
    // The v1 capture read is slow; v2's is not.
    get_review_file: (args) => args.path.endsWith("hero-v1.jpg") ? new Promise((resolve) => { holdV1 = () => resolve(refusal("review_file_not_found")); }) : refusal("review_file_not_found"),
  });
  await store.readQueue();
  await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  const late = store.image("business-crumb", "rv_bakery", "hero", "capture");
  version = 2;
  await store.readQueue();
  await store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(await store.image("business-crumb", "rv_bakery", "hero", "capture"), V2);
  holdV1();
  assert.equal(await late, V1, "the old read finishes with the old picture...");
  await settle();
  assert.equal(store.picture("business-crumb", "rv_bakery", "hero", "capture"), V2, "...and the card still shows the new one");
});

test("a re-read that is behind too (the queue moved again meanwhile) is refused, never kept; trying again reads the newest", async () => {
  let version = 1;
  const held = [];
  const listed = () => ({ kind: "black4_review_queue", total: 1, listed: 1, reviews: [
    { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", items: [{ key: "hero", version, title: "Change hero", age: "1m" }] }] });
  let holding = true;
  const { store, calls } = data({
    review_queue: () => tool(listed()),
    open_review: () => {
      const reply = tool(bakery({ version }), { decisionTokens: {}, previews: {}, beforePreviews: {} });
      return holding ? new Promise((resolve) => held.push(() => resolve(reply))) : reply;
    },
  });
  await store.readQueue();
  const opening = store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  await settle();
  version = 2;
  await store.readQueue();
  held.shift()(); // v1 arrives late: read again (the re-read answers v2, held)
  await settle();
  version = 3;
  await store.readQueue();
  held.shift()(); // the re-read's v2 arrives, behind v3
  await assert.rejects(opening, (error) => error.code === "newer_version");
  assert.equal(store.cachedReview("business-crumb", "rv_bakery"), null, "nothing behind the queue is kept");
  holding = false;
  const fresh = await store.open({ assetId: "rv_bakery", businessId: "business-crumb" }, { fresh: true });
  assert.equal(fresh.items[0].version, 3);
  assert.equal(calls.filter((call) => call.name === "open_review").length, 3);
});

test("the community's one business: matched by host, none or several is no business", async () => {
  const { reviewCommunityBusiness, communityHost } = await import("../plugins/black4/plugin.js");
  const answer = (rows) => ({ content: [{ type: "text", text: JSON.stringify({ data: { businesses: rows } }) }] });
  const row = (id, host, status = "active") => ({ businessId: id, name: id.toUpperCase(), status, buzzCommunity: { communityId: `relay:wss://${host}/`, name: host } });
  assert.equal(communityHost("wss://Crumb.Example.test"), "crumb.example.test");
  assert.equal(communityHost("relay:wss://crumb.example.test/"), "crumb.example.test");
  assert.equal(communityHost("not a url"), "");
  assert.deepEqual(reviewCommunityBusiness(answer([row("a", "one.test"), row("b", "two.test")]), "one.test"), { id: "a", name: "A" });
  assert.equal(reviewCommunityBusiness(answer([row("a", "two.test"), row("b", "two.test")]), "two.test"), null, "several share it");
  assert.equal(reviewCommunityBusiness(answer([row("a", "one.test")]), "black4.test"), null, "none recorded here");
  assert.equal(reviewCommunityBusiness(answer([row("a", "one.test", "retired")]), "one.test"), null, "a retired business is not one");
  assert.equal(reviewCommunityBusiness(answer([row("a", "one.test")]), ""), null, "no community open");
});

test("shelve and unshelve use the single-use voidToken, update the queue, and refresh the token", async () => {
  let shelved = null;
  let tokenIndex = 0;
  const listed = () => ({ kind: "black4_review_queue", total: shelved ? 0 : 1, listed: shelved ? 0 : 1, reviews: shelved ? [] : [
    { businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Menu", items: [{ key: "hero", version: 1, title: "Change hero", age: "1m" }] }] });
  const { store, calls } = data({
    review_queue: () => tool(listed()),
    open_review: () => {
      tokenIndex += 1;
      return tool({ ...bakery({ version: 1 }), shelved }, {
        decisionTokens: { hero: { token: `dt_${tokenIndex}`, version: 1, expiresAt: new Date(Date.now() + 600_000).toISOString() } },
        voidToken: { token: `vt_${tokenIndex}`, expiresAt: new Date(Date.now() + 600_000).toISOString() },
        previews: {},
        beforePreviews: {},
      });
    },
    shelve_review: (args) => {
      assert.equal(args.businessId, "business-crumb");
      assert.equal(args.assetId, "rv_bakery");
      assert.equal(args.voidToken, "vt_1");
      shelved = { by: "Operator", at: "2026-12-05T19:00:00Z", note: null };
      return tool({ review: { businessId: "business-crumb", assetId: "rv_bakery", shelved }, next: "Shelved." });
    },
    unshelve_review: (args) => {
      assert.equal(args.businessId, "business-crumb");
      assert.equal(args.assetId, "rv_bakery");
      assert.equal(args.voidToken, "vt_2");
      shelved = null;
      return tool({ review: { businessId: "business-crumb", assetId: "rv_bakery", shelved: null }, next: "Unshelved." });
    },
  });
  await store.readQueue();
  const review = await store.open({ businessId: "business-crumb", assetId: "rv_bakery" });
  assert.equal(store.canShelve(review), true);
  const shelveResult = await store.shelve(review, { unshelve: false });
  assert.equal(shelveResult.ok, true);
  assert.equal(shelveResult.shelved, true);
  assert.equal(store.queue.reviews.length, 0, "shelved review leaves the queue");
  await settle();
  const afterShelve = store.cachedReview("business-crumb", "rv_bakery");
  assert.equal(afterShelve.shelved.by, "Operator");
  assert.equal(store.canShelve(afterShelve), true, "fresh voidToken allows immediate unshelve");

  const unshelveResult = await store.shelve(afterShelve, { unshelve: true });
  assert.equal(unshelveResult.ok, true);
  assert.equal(unshelveResult.shelved, false);
  await settle();
  assert.equal(store.cachedReview("business-crumb", "rv_bakery").shelved, null);
  assert.deepEqual(calls.filter((call) => call.name.endsWith("_review")).map((call) => call.name), [
    "open_review", "shelve_review", "open_review", "unshelve_review", "open_review",
  ]);
});

test("the page as it is now: the review's own before page opens live; an image or a non-https link does not", async () => {
  const before = (link) => data({ open_review: () => tool(bakery(), { decisionTokens: {}, previews: {}, beforePreviews: { hero: link } }) });
  const live = before({ url: "https://content.example.test/v/grant/before/index.html", contentType: "text/html" });
  await live.store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
  assert.equal(live.store.beforePreview("business-crumb", "rv_bakery", "hero"), "https://content.example.test/v/grant/before/index.html");
  assert.equal(live.store.beforePreview("business-crumb", "rv_bakery", "price"), null);
  for (const link of [{ url: "https://content.example.test/v/grant/before.png", contentType: "image/png" }, { url: "http://content.example.test/before.html", contentType: "text/html" }]) {
    const other = before(link);
    await other.store.open({ assetId: "rv_bakery", businessId: "business-crumb" });
    assert.equal(other.store.beforePreview("business-crumb", "rv_bakery", "hero"), null, link.url);
  }
});

test("approved work that stalled says whether its change already ran, so nobody reruns a write that landed", () => {
  const entry = (more) => ({ decisionId: "d1", title: "Close the bakery's renewal", waitingOn: "Bakery Helper", status: "pending", ...more });
  assert.equal(reviewStalledWhy(entry({})), "Not started · waiting on Bakery Helper");
  assert.equal(reviewStalledWhy(entry({ waitingOn: null })), "Not started · nobody has picked it up");
  assert.equal(reviewStalledWhy(entry({ status: "in_progress" })), "Started, no report since · waiting on Bakery Helper");
  // Platform Control says its pinned change ran: the work left is a read-back and a report.
  assert.equal(reviewStalledWhy(entry({ status: "in_progress", attempt: "ran" })), "Ran, not reported · waiting on Bakery Helper");
  assert.equal(reviewStalledWhy(entry({ status: "in_progress", attempt: "uncertain" })), "We're not sure it went out · waiting on Bakery Helper");
  // A change still running is not yet a result.
  assert.equal(reviewStalledWhy(entry({ status: "in_progress", attempt: "running" })), "Started, no report since · waiting on Bakery Helper");
  // An older Platform Control sends no attempt: it reads as before, by status.
  assert.equal(reviewStalledWhy(entry({ status: "in_progress", attempt: undefined })), "Started, no report since · waiting on Bakery Helper");
});

test("a page is shown live wherever Buzz's web view draws: a Mac, and the Windows app, which Buzz doesn't call available", async () => {
  const { pageView } = await import("../plugins/black4/plugin.js");
  const View = () => null;
  const on = (platform, desktop, available = false) => pageView({ available, View }, { navigator: { platform }, desktop });
  assert.equal(on("MacIntel", true, true), View);
  assert.equal(on("Win32", true), View, "Windows: a still picture can't be read, copied or clicked");
  assert.equal(on("Linux x86_64", true), null, "Buzz refuses to open a page there");
  assert.equal(on("Win32", undefined), null, "Buzz in a web browser has no such view");
  assert.equal(pageView(undefined, { navigator: { platform: "Win32" }, desktop: true }), null);
  assert.equal(pageView({ available: true }), null);
});

test("a page's search result is its own view, live or as a picture, and never the work itself", async () => {
  const page = (name, contentType = "text/html") => ({ url: `https://content.example.test/v/1/${name}`, contentType });
  const at = ["business-crumb", "rv_bakery", "hero"];
  const { store } = data({ open_review: () => tool(bakery(), { decisionTokens: {}, previews: { hero: page("after.html") }, searchPreviews: { hero: page("search.html") },
    searchCaptures: { hero: { desktop: page("search.jpg", "image/jpeg") } } }) });
  await store.open({ businessId: "business-crumb", assetId: "rv_bakery" });
  assert.equal(store.preview(...at), page("after.html").url);
  assert.equal(store.searchPreview(...at), page("search.html").url);
  assert.equal(store.beforePreview(...at), null);
  assert.equal(store.hasSearchCapture(...at), true);
  const without = data();
  await without.store.open({ businessId: "business-crumb", assetId: "rv_bakery" });
  assert.equal(without.store.searchPreview(...at), null);
  assert.equal(without.store.hasSearchCapture(...at), false);
});

test("the checks on a review's work: this item's and the whole page's, what needs a look first", () => {
  const checks = { findings: [
    { id: "a", severity: "note", message: "The page is long." },
    { id: "b", severity: "warning", itemKey: "hero", message: "A placeholder is still on the page.", fix: "Use the real photo." },
    { id: "c", severity: "warning", itemKey: "price", message: "Another decision's." },
    { id: "d", severity: "warning", message: " " }] };
  assert.deepEqual(reviewChecks({ checks }, { key: "hero" }), { warnings: 1, findings: [
    { message: "A placeholder is still on the page.", fix: "Use the real photo.", warning: true }, { message: "The page is long.", fix: "", warning: false }] });
  assert.equal(reviewChecks({}, { key: "hero" }), null, "a customer's view carries none");
  assert.deepEqual(reviewChecks({ checks: { findings: [] } }, { key: "hero" }), { warnings: 0, findings: [] });
});

/** The queue without the bakery's named items: decided on a phone, or past the end of a capped list. */
const without = (...keys) => ({ ...QUEUE, reviews: QUEUE.reviews.map((review) => ({ ...review, items: review.items.filter((item) => !keys.includes(item.key)) })).filter((review) => review.items.length) });
const BAKERY = { businessId: "business-crumb", assetId: "rv_bakery" };
const opens = (calls) => calls.filter((entry) => entry.name === "open_review").length;

test("a decision made on a phone clears here: what the queue stops listing is read again, once", async () => {
  let decided = {};
  const { store, calls } = data({ review: () => bakery({ decided }) });
  store.noteQueue(QUEUE);
  await store.open(BAKERY);
  store.noteQueue(QUEUE);
  await settle();
  assert.equal(opens(calls), 1, "still listed: nothing is read again");
  assert.equal(store.canDecide(store.cachedReview("business-crumb", "rv_bakery"), store.cachedReview("business-crumb", "rv_bakery").items[0]), true);

  decided = { hero: { verdict: "approved", reviewer: "Pat" } };
  store.noteQueue(without("hero"));
  await settle();
  assert.equal(opens(calls), 2);
  const [hero, price] = store.cachedReview("business-crumb", "rv_bakery").items;
  assert.equal(hero.decision.verdict, "approved");
  assert.equal(store.canDecide(store.cachedReview("business-crumb", "rv_bakery"), hero), false, "its Approve can't be pressed any more");
  assert.equal(store.canDecide(store.cachedReview("business-crumb", "rv_bakery"), price), true, "the one still waiting stays");
  store.noteQueue(without("hero"));
  await store.readMissing();
  assert.equal(opens(calls), 2, "a decided one is never asked for again");
});

test("a review past the end of a capped queue still waits: read again once, not at every poll", async () => {
  const { store, calls } = data();
  await store.open(BAKERY);
  store.noteQueue(without("hero", "price"));
  await settle();
  assert.equal(opens(calls), 2);
  assert.equal(store.cachedReview("business-crumb", "rv_bakery").items[0].decidable, true, "missing from the list is not decided");
  store.noteQueue(without("hero", "price"));
  await store.readMissing();
  assert.equal(opens(calls), 2);
  // Listed, then gone: new news, so it is asked again.
  store.noteQueue(QUEUE);
  store.noteQueue(without("hero", "price"));
  await settle();
  assert.equal(opens(calls), 3);
});

test("a review that couldn't be read again is tried at the next poll, and one Black 4 no longer has is dropped", async () => {
  let answer = null;
  const { store, calls } = data({ open_review: () => answer?.() ?? tool(bakery(), { decisionTokens: {}, previews: {}, beforePreviews: {} }) });
  await store.open(BAKERY);
  answer = () => { throw new Error("offline"); };
  store.noteQueue(without("hero", "price"));
  await settle();
  assert.equal(opens(calls), 2);
  assert.ok(store.cachedReview("business-crumb", "rv_bakery"), "a failed read takes nothing away");
  answer = () => refusal("review_not_found");
  await store.readMissing();
  assert.equal(opens(calls), 3, "a quiet poll tries again");
  assert.equal(store.cachedReview("business-crumb", "rv_bakery"), null);
});

test("a decision being sent from here is left alone when the queue stops listing it", async () => {
  const { store, calls } = data();
  store.noteQueue(QUEUE);
  const review = await store.open(BAKERY);
  assert.equal(store.propose({ review, item: review.items[0], verdict: "approved" }).state, "pending");
  store.noteQueue(without("hero"));
  await settle();
  assert.equal(opens(calls), 1, "its receipt speaks for it, Undo included");
});

test("waiting list search matches title, business, job, destination, assignee, goal, or follow-up note", () => {
  const queue = {
    kind: "black4_review_queue", total: 3, listed: 3,
    reviews: [
      {
        businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Spring menu",
        job: { jobId: "j_menu", jobName: "Seasonal menu refresh" },
        producer: { agent: "MenuBot", requestedBy: "Pat Doe" },
        goals: [{ path: "goals/sourdough.md", title: "Grow sourdough sales" }],
        items: [
          { key: "hero", version: 1, title: "Update homepage banner", brief: "Swap rye for sourdough", assigneeName: "Sam Roe", targets: [{ key: "shopify", name: "Shopify" }], age: "2h" },
          { key: "price", version: 1, title: "Raise croissant price", brief: "New pastry margin", age: "2h" },
        ],
      },
      {
        businessId: "business-tide", businessName: "Tide Surf", assetId: "rv_surf", title: "Summer ads",
        items: [{ key: "ad", version: 3, title: "Pause search ad", targets: [{ key: "google_ads", name: "Google Ads" }], age: "1d" }],
      },
    ],
    blocked: [{ decisionId: "d1", businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", key: "email", title: "Send spring newsletter", waitingOn: "Mail helper", age: "3d" }],
    blockedTotal: 12,
    stalled: [{ decisionId: "d2", businessId: "business-tide", businessName: "Tide Surf", assetId: "rv_surf", key: "bid", title: "Adjust ad budget", waitingOn: "Ads helper", age: "4d" }],
    stalledTotal: 5,
  };
  assert.equal(reviewMatchesSearch(null, "menu"), false);
  assert.equal(reviewMatchesSearch(null, "   "), true);
  assert.deepEqual(reviewShown(queue, { search: "" }).map((entry) => entry.key), ["hero", "price", "ad"]);
  assert.deepEqual(reviewShown(queue, { search: "shopify" }).map((entry) => entry.key), ["hero"]);
  assert.deepEqual(reviewShown(queue, { search: "SEASONAL MENU" }).map((entry) => entry.key), ["hero", "price"]);
  assert.deepEqual(reviewShown(queue, { search: "sam roe" }).map((entry) => entry.key), ["hero"]);
  assert.deepEqual(reviewShown(queue, { search: "sourdough" }).map((entry) => entry.key), ["hero", "price"]);
  assert.deepEqual(reviewShown(queue, { search: "tide surf" }).map((entry) => entry.key), ["ad"]);
  assert.deepEqual(reviewShown(queue, { search: "menubot" }).map((entry) => entry.key), ["hero", "price"]);
  assert.deepEqual(reviewShown(queue, { search: "no-match-xyz" }), []);
  // Follow-ups filter by search and count only what matched (not the unfiltered server totals).
  const follow = reviewFollowUps(queue, { search: "mail helper" });
  assert.deepEqual([follow.stuck.total, follow.open.total, follow.total], [1, 0, 1]);
  assert.equal(follow.stuck.entries[0].title, "Send spring newsletter");
  const allFollow = reviewFollowUps(queue, { search: "   " });
  assert.deepEqual([allFollow.stuck.total, allFollow.open.total, allFollow.total], [12, 5, 17]);
});

// ---- 2027 Direction B & 100% Data-Model Exposure user walkthroughs ----

test("Direction B Reviews walkthrough: area & unassigned filters, void/restore staff workflow, shelve note, undo changedFields, shelved metadata, and follow-through history", async () => {
  // 1. Area choices, unassigned filter, and testOnly flag on queue items.
  const queue = {
    kind: "black4_review_queue", total: 2, listed: 2, waitingOnCustomer: 3,
    areas: [{ area: "Paid Media", decisions: 2 }],
    reviews: [{
      businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", title: "Spring menu",
      items: [
        { key: "hero", version: 1, title: "Update hero", area: "Paid Media", testOnly: true, assigneeUserId: "u_sam", assigneeName: "Sam Roe", assignedToMe: false, age: "1h" },
        { key: "price", version: 1, title: "Adjust price", area: "Paid Media", age: "2h" },
      ],
    }],
  };
  assert.deepEqual(reviewAreaChoices(queue), [{ id: "Paid Media", name: "Paid Media", count: 2 }]);
  assert.equal(reviewHasUnassigned(queue), true);
  const listed = reviewOrder(queue);
  assert.equal(listed.find((e) => e.key === "hero").testOnly, true);
  assert.equal(reviewServesArea(listed[0], "Paid Media"), true);
  assert.equal(reviewServesArea(listed[0], "SEO"), false);
  assert.deepEqual(listed.filter((e) => reviewMatchesAssignee(e, REVIEW_ASSIGNEE_UNASSIGNED)).map((e) => e.key), ["price"]);

  // 2. Checks score & notes preserved when present.
  assert.deepEqual(reviewChecks({ checks: { findings: [], score: 94, notes: ["Checked mobile layout"] } }, { key: "hero" }), {
    findings: [], warnings: 0, score: 94, notes: ["Checked mobile layout"],
  });

  // 3. Shelved reviews expose takeaway, items count, job name, and version.
  const shelvedRow = reviewPastEntry(REVIEW_SHELVED, "business-crumb", {
    assetId: "rv_old", title: "Q2 banner", version: 2, takeaway: "Awaits spring photography", items: 3,
    job: { jobId: "j_1", jobName: "Seasonal refresh" },
    shelved: { at: "2027-01-01T00:00:00Z", by: "Pat Doe", note: "Hold until April" },
  });
  assert.match(shelvedRow.line, /Hold until April/);
  assert.match(shelvedRow.line, /Awaits spring photography/);
  assert.deepEqual(shelvedRow.metaChips.map((c) => c.label), ["Seasonal refresh", "3 items", "v2"]);

  // 4. Staff void_review & restore_review keep single-use voidToken across voided state, and checkUndo retains changedFields.
  let voidedState = null;
  const { store, calls } = data({
    open_review: () => tool({ ...bakery(), voided: voidedState, publishedAt: "2027-01-02T01:00:00Z" }, {
      decisionTokens: { hero: { token: token(1), version: 1, expiresAt: new Date(2_000_000).toISOString() } },
      voidToken: { token: token(9), expiresAt: new Date(2_000_000).toISOString() },
    }),
    void_review: (args) => {
      voidedState = { by: "Operator", at: "2027-01-02T02:00:00Z", reason: args.reason ?? null };
      return tool({ review: { businessId: args.businessId, assetId: args.assetId, voided: voidedState }, testItems: 2, stoppedDecisions: 0, next: "" });
    },
    restore_review: (args) => {
      voidedState = null;
      return tool({ review: { businessId: args.businessId, assetId: args.assetId, voided: null }, restoredItems: 2, next: "" });
    },
    check_review_undo: () => tool({ canUndo: true, attemptId: "att_1", decisionId: "dec_1", actionId: "shopify:update", summary: "Reverts hero copy.", changedFields: ["title", "body_html"] }),
  });

  const opened = await store.open(BAKERY);
  assert.equal(store.canVoid(opened), true);
  const voidRes = await store.voidReview(opened, { restore: false, reason: "QA dry run" });
  assert.equal(voidRes.ok, true);
  assert.equal(calls.find((c) => c.name === "void_review")?.args?.reason, "QA dry run");
  await settle();
  const afterVoid = store.cachedReview("business-crumb", "rv_bakery");
  assert.equal(afterVoid.voided.reason, "QA dry run");
  assert.equal(store.canVoid(afterVoid), true, "voidToken stays available for staff Restore on voided reviews");

  const restoreRes = await store.voidReview(afterVoid, { restore: true });
  assert.equal(restoreRes.ok, true);
  assert.ok(calls.some((c) => c.name === "restore_review"));

  const undo = await store.checkUndo("business-crumb", "att_1");
  assert.equal(undo.state, "ready");
  assert.deepEqual(undo.changedFields, ["title", "body_html"]);
  assert.equal(undo.summary, "Reverts hero copy.");

  // 5. Follow-through carry store retains handoffs, attempts, withdrawals, standingJob times, and guidance.
  const carry = reviewCarry(async () => tool({
    assetId: "rv_bakery", revision: 2, canClaim: true,
    executor: { agent: "Marcus", state: "checking", lastCheckAt: "2027-01-02T02:00:00Z" },
    standingJob: { scheduled: true, jobName: "Menu sync", scheduleSummary: "Daily 9am", lastRunAt: "2027-01-02T01:00:00Z", nextRunAt: "2027-01-03T01:00:00Z" },
    targets: [],
    handoffs: [{ revision: 1, executor: "Marcus", reason: "Owner switched specialist", at: "2027-01-02T01:30:00Z" }],
    attempts: [{ decision_id: "dec_1", status: "succeeded", provider_request_id: "req_99", completed_at: "2027-01-02T01:45:00Z" }],
    withdrawals: [{ version: 1, item_key: "old_hero", reason: "Replaced by v2", withdrawn_at: "2027-01-02T00:30:00Z" }],
    guidance: "Marcus checks every 5 minutes.",
  }));
  await carry.read({ businessId: "business-crumb", assetId: "rv_bakery" });
  const carryState = carry.state({ businessId: "business-crumb", assetId: "rv_bakery" }).data;
  assert.equal(carryState.handoffs.length, 1);
  assert.equal(carryState.attempts.length, 1);
  assert.equal(carryState.withdrawals.length, 1);
  assert.equal(carryState.guidance, "Marcus checks every 5 minutes.");
});
