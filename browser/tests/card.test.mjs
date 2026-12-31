import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as core from "../../plugins/black4/plugin.js";
import { cardCalls, dataOf } from "../card-calls.js";
import { startCore } from "../host.js";

const EXTRAS = "ai.black4/review-card", MINUTE = 60_000, LANE = "https://app.black4.ai/api/v1/review-card/decide";
const item = (key, more = {}) => ({ key, version: 2, title: `The ${key}`, action: "", workType: "document_feedback", status: "awaiting_decision", decidable: true, decision: null, card: { question: `Is the ${key} right?` }, ...more });
/** What Black 4 answers for one Review, with a token for each item that waits. `left`: how long they last. */
function opened({ id = "rv_abcdefghijkl", items = [item("page")], left = 15 * MINUTE, extras = {}, data = {} } = {}) {
  const tokens = Object.fromEntries(items.filter(one => one.decidable).map(one => [one.key, { token: `token-${one.key}`, version: one.version, expiresAt: new Date(Date.now() + left).toISOString() }]));
  return { content: [], structuredContent: { data: { kind: "black4_review", audience: "customer", businessId: "business-shop", businessName: "Shop", assetId: id, title: "The new page", version: 2, focusItemKey: items[0].key, decideIn: "card", canAssign: true, items, ...data } },
    _meta: { [EXTRAS]: { decisionTokens: tokens, voidToken: { token: "shelf", expiresAt: new Date(Date.now() + left).toISOString() }, ...extras } } };
}
const listOf = (...reviews) => ({ content: [], structuredContent: { data: { kind: "black4_review_queue", audience: "customer", total: reviews.length, reviews: reviews.map(one => { const { businessId, businessName, assetId, title, items } = dataOf(one); return { businessId, businessName, assetId, title, items }; }) } } });
const decision = { businessId: "business-shop", assetId: "rv_abcdefghijkl", version: 2, itemKey: "page", verdict: "approved", decisionToken: "token-page" };
const saved = { structuredContent: { data: { decision: { itemKey: "page", version: 2, verdict: "approved", reviewer: "Sam" }, next: "" } } };
/** An app that takes tool calls. */
function app(answer = () => saved) {
  const calls = [], notes = [];
  return { calls, notes, call: async (name, args) => { calls.push([name, args]); return answer(name, args); }, note: text => notes.push(text) };
}

test("the Review is drawn from the answer the app already has; only a second look asks the app", async () => {
  const there = app(() => opened({ items: [item("page", { version: 3 })] })), card = cardCalls(opened(), there);
  assert.equal(dataOf(await card.call("open_review", { assetId: "rv_abcdefghijkl" })).items[0].version, 2);
  assert.deepEqual(dataOf(await card.call("review_queue", { embed: false })).reviews.map(one => [one.assetId, one.items.length]), [["rv_abcdefghijkl", 1]]);
  assert.deepEqual(there.calls, []);
  assert.equal(dataOf(await card.call("open_review", { assetId: "rv_abcdefghijkl" })).items[0].version, 3);
  assert.deepEqual(there.calls.map(([name]) => name), ["open_review"]);
  assert.equal(card.review().items[0].version, 3);
});

test("a card scrolled back to later asks how the Review stands now, before anything is shown as waiting", async () => {
  const there = app(() => opened({ items: [item("page", { decidable: false, status: "decided", decision: { verdict: "approved", reviewer: "Sam" } })] }));
  const card = cardCalls(opened({ left: -MINUTE }), there);
  assert.equal(dataOf(await card.call("open_review", { assetId: "rv_abcdefghijkl" })).items[0].decision.reviewer, "Sam");
});

test("a decision goes through the app, shows as decided and tells the agent in ids only", async () => {
  const there = app(), card = cardCalls(opened(), there);
  let drawn = 0; card.subscribe(() => { drawn += 1; });
  await card.call("decide_review_item", decision);
  assert.deepEqual(there.calls, [["decide_review_item", decision]]);
  assert.deepEqual([card.review().items[0].decidable, card.review().items[0].decision.reviewer, drawn], [false, "Sam", 1]);
  assert.match(there.notes.at(-1), /approved: item page \(version 2\) of review rv_abcdefghijkl/);
  assert.doesNotMatch(there.notes.at(-1), /The page|Is the page|token/);
  assert.equal(dataOf(await card.call("review_queue", {})).total, 0);
});

test("a decision Black 4 refuses changes nothing here", async () => {
  const there = app(() => ({ isError: true, structuredContent: { error: { code: "stale_review", message: "A newer version arrived." } } })), card = cardCalls(opened(), there);
  assert.equal((await card.call("decide_review_item", decision)).isError, true);
  assert.deepEqual([card.review().items[0].decidable, there.notes.length], [true, 0]);
});

test("without tool calls the card sends the decision itself: the token alone, once", async () => {
  const sent = [], send = async (url, init) => { sent.push([url, init]); return new Response(JSON.stringify({ data: dataOf(saved) }), { status: 200 }); };
  const card = cardCalls(opened({ extras: { decideUrl: LANE } }), {}, { send });
  const seen = await card.call("open_review", { assetId: "rv_abcdefghijkl" });
  assert.equal(dataOf(seen).decideIn, "card");
  assert.equal(seen._meta[EXTRAS].voidToken, undefined, "shelving needs the app");
  assert.equal((await card.call("decide_review_item", { ...decision, feedback: "Lovely" })).isError, undefined);
  const [[url, init]] = sent, { decisionToken: _token, ...body } = decision;
  assert.deepEqual([url, init.credentials, init.headers.authorization, JSON.parse(init.body)], [LANE, "omit", "Bearer token-page", { ...body, feedback: "Lovely" }]);
  assert.equal(card.review().items[0].decision.verdict, "approved");
});

test("without tool calls, a no from Black 4 or no way to send leaves the deciding to Black 4", async () => {
  const send = async () => new Response(JSON.stringify({ error: "This link was used.", code: "decision_token_used" }), { status: 409 });
  const refused = cardCalls(opened({ extras: { decideUrl: LANE } }), {}, { send }), said = await refused.call("decide_review_item", decision);
  assert.deepEqual([said.isError, said.structuredContent.error.code, refused.review().decideIn], [true, "decision_token_used", "reviews"]);
  for (const first of [opened(), opened({ extras: { decideUrl: LANE }, left: -MINUTE })]) assert.equal(cardCalls(first, {}).review().decideIn, "reviews");
  const never = cardCalls(opened({ extras: { decideUrl: "javascript:alert(1)" } }), {}, { send: () => assert.fail("nothing is sent") });
  assert.equal((await never.call("decide_review_item", decision)).isError, true);
});

test("the list opens its Reviews from what came with it, and asks the app again only when the person presses", async () => {
  const one = opened(), two = opened({ id: "rv_mnopqrstuvwx" });
  const first = listOf(one, two);
  first.structuredContent.data.businessId = "business-shop";
  first._meta = { [EXTRAS]: { opened: { rv_abcdefghijkl: { data: dataOf(one), meta: { ...one._meta[EXTRAS], decideUrl: LANE } } } } };
  const alone = cardCalls(first, {});
  assert.equal(alone.review(), null);
  assert.equal(dataOf(await alone.call("open_review", { assetId: "rv_abcdefghijkl" })).decideIn, "card");
  assert.match((await alone.call("open_review", { assetId: "rv_mnopqrstuvwx" })).structuredContent.error.message, /Ask your agent/);
  let pressing = false;
  const there = app(() => listOf(two)), card = cardCalls(first, there, { pressed: () => pressing });
  assert.equal(dataOf(await card.call("review_queue", { embed: false })).total, 2);
  assert.deepEqual(there.calls, []);
  pressing = true;
  assert.equal(dataOf(await card.call("review_queue", { embed: false })).total, 1);
  assert.deepEqual(there.calls, [["review_queue", { embed: false, businessId: "business-shop" }]], "still the list the person asked for");
});

test("the open problems on a Review's job come with it; without them Core says it couldn't check", async () => {
  const updates = [{ id: "u1", kind: "blocker", body: "The price is wrong", createdAt: "2026-12-30T10:00:00Z" }], ofJob = { businessId: "business-shop", standingWorkId: "sw_1" }, there = app();
  const card = cardCalls(opened({ extras: { job: { id: "sw_1", name: "Weekly page", updates } } }), there);
  assert.deepEqual(dataOf(await card.call("list_reviews", { businessId: "business-shop", limit: 100 })).reviews, [{ id: "rv_abcdefghijkl", job: { id: "sw_1", name: "Weekly page" } }]);
  assert.deepEqual(dataOf(await card.call("get_standing_work", ofJob)).updates, updates);
  for (const other of [{ ...ofJob, standingWorkId: "sw_2" }, { ...ofJob, businessId: "business-other" }]) assert.equal((await card.call("get_standing_work", other)).isError, true);
  assert.equal(dataOf(await cardCalls(opened({ extras: { job: null } }), there).call("list_reviews", ofJob)).reviews[0].job, null, "made without a job: nothing to warn of");
  assert.equal((await cardCalls(opened({ extras: { job: { id: "sw_1", name: "Weekly page" } } }), there).call("get_standing_work", ofJob)).isError, true);
  assert.equal((await cardCalls(opened(), there).call("list_reviews", ofJob)).isError, true);
  assert.deepEqual(there.calls, []);
});

test("the card asks for nothing else about the business, and says who can review is not its to change", async () => {
  const there = app(), card = cardCalls(opened(), there);
  for (const name of ["list_businesses", "get_business_context", "call_provider", "void_review", "assign_review"]) assert.equal((await card.call(name, {})).isError, true, name);
  assert.deepEqual(there.calls, []);
  assert.equal(card.review().canAssign, false);
});

test("Core gives this page its own card for a message and its own panel for a list", async () => {
  const ask = async () => ({ status: 400, headers: {}, body: '{"error":"invalid_grant"}' }); // Signed out, or Core would keep looking for news and this file would never end.
  const { panels, cards } = await startCore(core, { go: () => {}, ask, end: async () => {}, browser: null });
  assert.equal(typeof cards.get("review-decisions").component, "function");
  assert.equal(typeof panels.get("reviews").component, "function");
});

test("the card uses only what Core exports", () => {
  const used = [...["card.js", "host.js"].flatMap(name => [...readFileSync(new URL(`../${name}`, import.meta.url), "utf8").matchAll(/\bcore\.([A-Za-z_0-9]+)/g)].map(match => match[1]))].filter(name => name !== "js");
  assert.ok(used.length > 5);
  assert.deepEqual(used.filter(name => !(name in core)), []);
});

const file = name => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
test("the page an app keeps for weeks fetches two files, by the names the server gives an address, and nothing else", () => {
  const page = file("site/card.html");
  assert.deepEqual([...page.matchAll(/(?:href|src)="[^"]*"/g)].map(([file]) => file), ['href="style.css"', 'src="card.js"']);
  assert.doesNotMatch(page, /<script(?! type="module" src="card\.js"><\/script>)/);
});

test("a page and files of different releases still draw the card right, whichever is older", () => {
  const css = file("card.css"), page = file("site/card.html");
  // An older card.js counts on the page for its styles: without them a decided item also shows as a row of its own.
  assert.match(css, /\.decisions:not\(:empty\) \+ \.done \{ display: none; \}/);
  assert.equal(page.match(/<style id="card-style">\n([^]*?)<\/style>/)?.[1], css);
  // A newer one replaces what an older page kept, so a rule that has gone doesn't stay for weeks; a page from before has no such place.
  assert.match(file("card.js"), /\(document\.getElementById\("card-style"\) \?\? document\.head\.appendChild\(document\.createElement\("style"\)\)\)\.textContent = style;/);
});

test("Core talks to these calls as it does to Black 4", async () => {
  const card = cardCalls(opened(), app()), ask = async (method, params) => { const answer = await card.ask({ url: "https://api.black4.ai/mcp", body: JSON.stringify({ jsonrpc: "2.0", id: 7, method, params }) }); return JSON.parse(answer.body); };
  assert.equal((await ask("initialize", { protocolVersion: "2025-06-18" })).result.protocolVersion, "2025-06-18");
  assert.ok((await ask("tools/list", {})).result.tools.some(({ name }) => name === "decide_review_item"));
  assert.equal((await ask("tools/call", { name: "open_review", arguments: { assetId: "rv_abcdefghijkl" } })).result.structuredContent.data.title, "The new page");
  assert.equal((await card.ask({ url: "https://api.black4.ai/api/v1/client/work" })).status, 404);
});
