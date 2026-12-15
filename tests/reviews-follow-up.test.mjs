// Approved work that isn't finished: what the Follow-up list holds and counts,
// and the one sentence an approved item gives a person. Fictional businesses only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(new URL("../src/reviews/data.js", import.meta.url), "utf8");
const { reviewFollowUps, reviewAfterApproval } = new Function("plain", `${source}\nreturn { reviewFollowUps, reviewAfterApproval };`)(
  (text, max = 300) => String(text ?? "").trim().slice(0, max));

const entry = (n, extra = {}) => ({ decisionId: `d${n}`, businessId: "biz_crumb", businessName: "Crumb & Co", assetId: `rv_${n}`, key: "main", title: `Change ${n}`, age: "2d", waitingOn: null, ...extra });

test("the total is the server's, until a filter narrows what is listed", () => {
  const queue = { blocked: [entry(1, { note: "ERR 409 gid" }), entry(2, { businessId: "biz_tea" })], blockedTotal: 44, stalled: [entry(3, { waitingOn: "Menu agent" })], stalledTotal: 3 };
  const all = reviewFollowUps(queue);
  assert.deepEqual([all.stuck.total, all.open.total, all.total], [44, 3, 47]);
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
  assert.match(say("in_progress", null, entry(1, { attempt: "uncertain" })), /may have run/);
  assert.match(say("blocked"), /^The agent couldn't finish this change\./, "unknown outcome: no claim about what is live");
  assert.match(say("blocked", "did_not_go_live"), /isn't live/);
  assert.match(say("blocked", "went_live"), /^The change is live/);
  assert.match(say("blocked", null, entry(1, { waitingOn: "Menu agent" })), /Waiting on Menu agent\.$/);
  assert.equal(say("completed", "went_live"), null, "finished work needs no explanation");
  assert.match(say("completed", "did_not_go_live"), /isn't live/);
  assert.equal(say("not_applicable"), null);
  for (const verdict of ["rejected", "changes_requested"]) assert.equal(reviewAfterApproval({ verdict, executionStatus: "not_applicable" }), null);
});
