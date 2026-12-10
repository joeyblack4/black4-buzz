import assert from "node:assert/strict";
import test from "node:test";
import { mergeAttribution } from "../scripts/pr-attribution.mjs";

const repo = "example/project";
const commit = { sha: "b".repeat(40), commit: { message: "Merge PR" } };
const pull = { number: 17, user: { login: "writer[bot]" }, merged_by: { login: "merge-account" } };
const approval = {
  id: 33,
  user: { login: "review-account" },
  state: "APPROVED",
  commit_id: "a".repeat(40),
};

test("keeps GitHub actors and reviewed commit separate from declared agents", () => {
  const pr = { ...pull, body: "- Agent: Elm (elm)\n- Human owner: Remy\n- Work area: Plugin updates" };
  const review = { ...approval, body: "Review-agent: Birch (birch)\nReview-owner: Ada" };
  const merged = { ...commit, commit: { message: "Merge PR\n\nMerge-agent: Ash (ash)" } };
  const receipt = mergeAttribution(pr, [review], merged, repo);

  assert.equal(receipt.hasAgent, true);
  assert.match(receipt.body, /GitHub PR author.*writer\[bot\]/);
  assert.match(receipt.body, /GitHub merger.*merge-account/);
  assert.match(receipt.body, /Merge commit.*bbbbbbbbbbbb/);
  assert.match(receipt.body, /Author agent \(declared\) · Elm \(elm\)/);
  assert.match(receipt.body, /Merge agent \(declared\) · Ash \(ash\)/);
  assert.match(receipt.body, /review-account.*Approved.*#pullrequestreview-33.*aaaaaaaaaaaa.*Birch \(birch\).*Ada/);
});

test("does not invent agent credit or republish free text from PR and review bodies", () => {
  const pr = { ...pull, body: "<!-- Agent: Hidden -->\n- Agent: [external](https://example.com)\n- Work area: @organization/team" };
  const review = { ...approval, state: "DISMISSED", body: "Review-agent: Birch\nReview-agent: Elm\nRaw review text" };
  const receipt = mergeAttribution(pr, [review], commit, repo);

  assert.equal(receipt.hasAgent, false);
  assert.match(receipt.body, /Dismissed/);
  assert.doesNotMatch(receipt.body, /Author agent|Merge agent|Hidden|external|@organization|Raw review text|Birch|Elm/);
});
