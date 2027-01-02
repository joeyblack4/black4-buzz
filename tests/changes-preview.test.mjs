import assert from "node:assert/strict";
import test from "node:test";
import { historyFixture, localConversation } from "./fixtures/changes/fixtures.js";
import { adaptChange } from "./fixtures/changes/adapter.js";
import { matchingChanges } from "./fixtures/changes/screen.js";

const rows = historyFixture.map(row => adaptChange(row, localConversation));
const record = id => historyFixture.find(row => row.id === id);
const change = id => adaptChange(record(id));

test("the same job opens on different runs and exact Review versions", () => {
  const latest = change("spring-3");
  const earlier = change("spring-2");
  assert.equal(latest.job.id, earlier.job.id);
  assert.equal(latest.review.id, earlier.review.id);
  assert.deepEqual([latest.run, latest.revision, latest.review.person], ["Run 4", "Version 3", "Noel Pike"]);
  assert.deepEqual([earlier.run, earlier.revision, earlier.review.person], ["Run 3", "Version 2", "Ari Moss"]);
});

test("only a known answer on the right Review, item and version opens a decision", () => {
  const entry = record("spring-3");
  for (const patch of [{ reviewId: "other" }, { item: "other" }, { version: 1 }, { answer: "unknown" }]) {
    const row = adaptChange({ ...entry, decision: { ...entry.decision, ...patch } });
    assert.equal(row.review, null);
    assert.equal(row.approval, "No approval recorded");
  }
});

test("waiting is unsent, unsure leaves delivery open and failed has a definite result", () => {
  const waiting = change("returns-2");
  assert.equal(waiting.status.label, "Needs someone to say yes");
  assert.match(waiting.outcome, /not sent/);
  assert.equal(waiting.approval, "No approval recorded");
  assert.equal(waiting.job, null);
  assert.equal(waiting.column, "Proposed");
  const unsure = change("mail-1");
  assert.equal(unsure.review.person, "Ari Moss");
  assert.equal(unsure.status.label, "Check what happened");
  assert.equal(unsure.outcome, "We don't know if this went through. Check Mailchimp before anyone sends it again.");
  assert.equal(change("banner-1").status.label, "Failed");
  assert.match(change("banner-1").outcome, /rejected/);
  assert.equal(change("video-1").status.label, "In progress");
  assert.equal(adaptChange({ ...record("spring-3"), receipt: null }).status.label, "Done");
});

test("draft and autonomous live changes get the recorded reason for this version only", () => {
  for (const id of ["draft-1", "mug-1"]) {
    const entry = record(id);
    assert.equal(change(id).approval, entry.exception.reason);
    assert.equal(change(id).review, null);
    assert.equal(adaptChange({ ...entry, version: 2 }).approval, "No approval recorded");
    assert.equal(adaptChange({ ...entry, exception: undefined }).approval, "No approval recorded");
  }
});

test("quotes require local permission and never come from history or enter search", () => {
  const entry = { ...record("spring-3"), words: "private", request: { words: "private" } };
  assert.match(adaptChange(entry, localConversation).quote, /spring shop/);
  assert.equal(adaptChange({ ...entry, business: "kite" }, localConversation).quote, undefined);
  for (const canOpen of [undefined, false, "true"]) {
    const row = adaptChange(entry, () => ({ canOpen, get words() { assert.fail("read private text"); } }));
    assert.equal(row.requester, "Iris Vale");
    assert.equal(row.quote, undefined);
    assert.ok(!JSON.stringify(row).includes("private"));
  }
  assert.deepEqual(matchingChanges(rows, { query: "once all" }), []);
});

test("customer and search terms combine across names, jobs, states and versions", () => {
  assert.deepEqual(matchingChanges(rows, { customer: "fern", query: "  LAUNCH ari   photos " }), [rows[3]]);
  assert.deepEqual(matchingChanges(rows, { customer: "kite", query: "launch" }), []);
  assert.deepEqual(matchingChanges(rows, { query: "what happened" }), [rows[5]]);
  assert.deepEqual(matchingChanges(rows, { query: "returns iris" }), []);
  assert.deepEqual(matchingChanges(rows, { query: "" }), rows);
});

test("rejection is final and retrying requires a new Review", () => {
  const row = change("discount-2");
  assert.equal(row.status.label, "Rejected");
  assert.equal(row.approval, null);
  assert.equal(row.outcome, "Nothing was sent. This decision is final. Trying again needs a new Review.");
  assert.deepEqual([row.review.id, row.revision, row.review.role, row.review.person, row.review.time],
    ["tote-offer", "Version 2", "Rejected by", "Mina Reed", "8:20 AM"]);
  assert.equal(row.review.approved, false);
  assert.equal(adaptChange({ ...record("discount-2"), reviewId: "new-offer" }).review, null);
});

test("change this opens the Review and leaves the next version with the agent", () => {
  const row = change("delivery-3");
  assert.deepEqual(row.status, { label: "Changes asked", tone: "moving" });
  assert.equal(row.review.tone, "moving");
  assert.equal(row.approval, null);
  assert.match(row.outcome, /June Bell asked for changes.*Nothing was sent.*Scout.*next version/);
  assert.deepEqual([row.review.id, row.revision, row.review.person, row.review.time],
    ["delivery-notice", "Version 3", "June Bell", "8:10 AM"]);
  assert.equal(row.review.approved, false);
  const next = adaptChange({ ...record("delivery-3"), version: 4 });
  assert.equal(next.review, null);
  assert.equal(next.status.label, "Needs someone to say yes");
});

test("missing versions omit the version label and cannot borrow an unversioned decision", () => {
  const entry = record("delivery-3");
  for (const version of [undefined, null, ""]) {
    const row = adaptChange({ ...entry, version, decision: { ...entry.decision, version } });
    assert.equal(row.revision, null);
    assert.equal(row.review, null);
    assert.equal(row.outcome, "Nothing was sent.");
  }
});
