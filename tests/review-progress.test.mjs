// One chat card steps through a review's decisions: it says what was saved and what is left. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { reviewProgress } = new Function("const plain = (value, max = 200) => String(value ?? \"\").trim().slice(0, max);\n" + readFileSync(new URL("../src/reviews/data.js", import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "").concat("\nreturn { reviewProgress };"))();
const item = (title, verdict, decidedAt) => ({ key: title, title, status: verdict ? "decided" : "awaiting_decision", decision: verdict ? { verdict, decidedAt } : null });

test("a card says what it just saved and how many decisions are left", () => {
  assert.equal(reviewProgress(null), null);
  assert.equal(reviewProgress({ items: [item("Bread ad"), item("Coffee ad")] }), null, "nothing saved yet");
  assert.deepEqual(reviewProgress({ items: [item("Bread ad", "approved", "2026-01-02T00:00:02Z"), item("Coffee ad", "rejected", "2026-01-02T00:00:01Z"), item("Cake ad")] }),
    { saved: "Approved “Bread ad”", left: "1 of 3 left to decide" }, "the newest, whatever its place in the list");
  assert.equal(reviewProgress({ items: [item("Bread ad", "changes_requested", "2026-01-02T00:00:02Z"), item("Cake ad")] }).saved, "Asked for changes on “Bread ad”");
  assert.equal(reviewProgress({ items: [item("Bread ad", "approved", "2026-01-02T00:00:02Z")] }), null, "nothing left: the card goes away");
});
