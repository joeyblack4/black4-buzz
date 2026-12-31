// Approved work that isn't finished: what the Follow-up list holds and counts,
// and the one sentence an approved item gives a person. Fictional businesses only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/reviews/data.js", import.meta.url), "utf8");
const { reviewFollowUps, reviewAfterApproval, reviewRow, reviewShort, reviewState, reviewUncertain } = new Function("plain", "REVIEW_PROVIDER_LOGOS", `${source}\nreturn { reviewFollowUps, reviewAfterApproval, reviewRow, reviewShort, reviewState, reviewUncertain };`)(
  (text, max = 300) => String(text ?? "").trim().slice(0, max), { shopify: "data:image/svg+xml,shopify" });

const entry = (n, extra = {}) => ({ decisionId: `d${n}`, businessId: "biz_crumb", businessName: "Crumb & Co", assetId: `rv_${n}`, key: "main", title: `Change ${n}`, age: "2d", waitingOn: null, ...extra });

test("the total is the server's, until a filter narrows what is listed", () => {
  const queue = { blocked: [entry(1, { note: "ERR 409 gid" }), entry(2, { businessId: "biz_tea", attempt: "uncertain", waitingOn: "Tea agent" })], blockedTotal: 44, stalled: [entry(3, { waitingOn: "Menu agent" })], stalledTotal: 3 };
  const all = reviewFollowUps(queue);
  assert.deepEqual([all.stuck.total, all.open.total, all.total], [44, 3, 47]);
  assert.equal(all.stuck.entries[1].why, "We're not sure it went out · Waiting on Tea agent");
  assert.equal(reviewState({ decision: { verdict: "approved", reviewer: "Sam", executionStatus: "in_progress", attempt: "uncertain" } }).text, "Approved by Sam · we're not sure it went out");
  const one = reviewFollowUps(queue, { businessId: "biz_crumb" });
  assert.deepEqual([one.stuck.total, one.open.total], [1, 3], "a narrowed list counts what it shows");
  assert.doesNotMatch(all.stuck.entries.map((item) => item.why).join(), /409/, "no technical report in the list");
  assert.deepEqual(reviewFollowUps(null).total, 0);
  assert.deepEqual(reviewFollowUps({ blocked: [], stalled: [] }).total, 0);
});

test("an approved item's sentence tells approval from the change itself, and claims only what is known", () => {
  const say = (executionStatus, releaseOutcome = null, follow = null) => reviewAfterApproval({ verdict: "approved", executionStatus, releaseOutcome }, follow);
  assert.match(say("pending"), /^Approving gives permission\. An agent still has to make the change\.$/);
  assert.match(say("pending", null, entry(1)), /nobody has started it\.$/);
  assert.match(say("in_progress"), /making the change now/);
  assert.match(say("in_progress", null, entry(1)), /hasn't reported back/);
  assert.match(say("in_progress", null, entry(1, { attempt: "uncertain" })), /We're not sure it went out\. Check what happened before running it again\./);
  assert.match(reviewAfterApproval({ verdict: "approved", executionStatus: "in_progress", attempt: "uncertain" }), /We're not sure it went out\. Check what happened before running it again\./, "uncertain attempt directly on decision shows even without a stalled follow-up row");
  assert.match(reviewAfterApproval({ verdict: "approved", executionStatus: "blocked", attempt: "uncertain" }), /We're not sure it went out\. Check what happened before running it again\./, "uncertain blocked item warns before rerunning");
  // Recorded outcomes always win over an uncertain attempt.
  assert.equal(reviewUncertain({ verdict: "approved", executionStatus: "blocked", releaseOutcome: "did_not_go_live", attempt: "uncertain" }), false);
  assert.equal(reviewUncertain({ verdict: "approved", executionStatus: "blocked", releaseOutcome: "went_live", attempt: "uncertain" }), false);
  assert.equal(reviewUncertain({ verdict: "approved", executionStatus: "not_applicable", releaseOutcome: null, attempt: "uncertain" }), false);
  assert.equal(reviewState({ decision: { verdict: "approved", reviewer: "Sam", executionStatus: "blocked", releaseOutcome: "did_not_go_live", attempt: "uncertain" } }).text, "Approved by Sam · couldn't finish");
  assert.match(reviewAfterApproval({ verdict: "approved", executionStatus: "blocked", releaseOutcome: "did_not_go_live", attempt: "uncertain" }), /isn't live/);
  assert.match(reviewAfterApproval({ verdict: "approved", executionStatus: "blocked", releaseOutcome: "went_live", attempt: "uncertain" }), /^The change is live/);
  assert.match(say("blocked"), /^The agent couldn't finish this change\./, "unknown outcome: no claim about what is live");
  assert.match(say("blocked", "did_not_go_live"), /isn't live/);
  assert.match(say("blocked", "went_live"), /^The change is live/);
  assert.match(say("blocked", null, entry(1, { waitingOn: "Menu agent" })), /Waiting on Menu agent\.$/);
  assert.equal(say("completed", "went_live"), null, "finished work needs no explanation");
  assert.match(say("completed", "did_not_go_live"), /isn't live/);
  assert.equal(say("not_applicable"), null);
  for (const verdict of ["rejected", "changes_requested"]) assert.equal(reviewAfterApproval({ verdict, executionStatus: "not_applicable" }), null);
});

test("a short line is a first sentence or a cut at a word, never a dangling one", () => {
  assert.equal(reviewShort("The menu changed. Everything after this waits."), "The menu changed");
  assert.equal(reviewShort("Update the bread page and the catering form today", 30), "Update the bread page…");
  assert.ok(reviewShort("x".repeat(300), 40).length <= 40);
  assert.equal(reviewShort(null), "");
});

test("a row has the same shape whatever the item, and always a logo or a glyph", () => {
  const known = reviewRow({ title: "Add sourdough", targets: [{ key: "shopify", name: "Shopify" }], reviewTitle: "Spring menu", workType: "page" });
  assert.ok(known.logo); assert.equal(known.line, "Shopify · Spring menu");
  assert.deepEqual([["email_campaign", "message", "Message"], ["crm_update", "people", "Contacts"], ["document_feedback", "list", "Document"]].map(([workType]) => { const row = reviewRow({ title: "T", workType }); return [workType, row.glyph, row.line]; }),
    [["email_campaign", "message", "Message"], ["crm_update", "people", "Contacts"], ["document_feedback", "list", "Document"]]);
  const bare = reviewRow({});
  assert.deepEqual([bare.title, bare.line, bare.logo, bare.glyph], ["Untitled decision", "", null, "decisions"]);
  assert.equal(reviewRow({ title: "T", reviewTitle: "Job review: Weekly sweep (v3)" }).line, "Weekly sweep");
  const stuck = { title: "T", reviewTitle: "Weekly sweep", stuck: true, why: "Waiting on Menu agent" };
  assert.equal(reviewRow(stuck).line, "Waiting on Menu agent");
  assert.equal(reviewRow(stuck, { twin: true }).line, "Weekly sweep · Waiting on Menu agent");
});

test("approved work follows the goal the server was asked for, though it lists no goals itself", () => {
  const blocked = [{ decisionId: "d1", businessId: "b", assetId: "rv_1", key: "a", title: "One" }];
  assert.equal(reviewFollowUps({ goal: "goals/more.md", blocked }, { goal: "goals/more.md" }).total, 1, "already narrowed by the server");
  assert.equal(reviewFollowUps({ blocked }, { goal: "goals/more.md" }).total, 0, "a whole queue's answer says nothing about the goal");
});
