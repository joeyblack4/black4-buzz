import assert from "node:assert/strict";
import test from "node:test";
import { changes, changeFacts } from "./fixtures/changes/screen.js";

test("different runs retain their own request, decision and version", () => {
  const [a,,,b] = changes;
  assert.equal(a.job, b.job);
  assert.notEqual(a.id, b.id);
  assert.match(changeFacts(a)[1].value, /Noel Pike.*Version 3/);
  assert.match(changeFacts(b)[1].value, /Ari Moss.*Version 2/);
  assert.equal(changeFacts(b)[2].note, "Run 3");
});

test("missing evidence never borrows a different decision", () => {
  assert.match(changeFacts(changes[2])[1].value, /Not required/);
  const [who, approval, job] = changeFacts(changes.at(-1));
  assert.equal(who.value, "Not recorded");
  assert.equal(approval.value, "No approval recorded for this version");
  assert.equal(job.value, "No linked job");
});

test("a draft exception does not transfer to a new version", () => {
  const newer = { ...changes[2], version: 2 };
  assert.equal(changeFacts(newer)[1].value, "No approval recorded for this version");
});
