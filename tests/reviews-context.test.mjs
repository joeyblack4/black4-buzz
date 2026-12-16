// What a person sees before deciding: the job's open problems, its conversations, and versions waiting side by side.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8");
const { reviewJobDetails, reviewJobProblems, reviewJobTalk, reviewVersionOf, reviewState, buzzUi, useWorkLiveReplies } =
  await import(`data:text/javascript;base64,${Buffer.from(`${source}\nexport { reviewJobDetails, reviewJobProblems, reviewJobTalk, reviewVersionOf, useWorkLiveReplies };`).toString("base64")}`);
const answer = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const root = (c) => c.repeat(64);

test("only problems nobody has sorted out, newest first, on one line", () => {
  const found = reviewJobProblems({ updates: [
    { id: "old", kind: "blocker", body: "The feed is empty.", createdAt: "2026-12-01T00:00:00Z" },
    { id: "done", kind: "blocker", body: "Fixed already.", createdAt: "2026-12-04T00:00:00Z", resolvedAt: "2026-12-05T00:00:00Z" },
    { id: "said", kind: "note", body: "Moving along.", createdAt: "2026-12-06T00:00:00Z" },
    { id: "new", kind: "blocker", body: "**Saved cards** are refused.\n\nMore detail below.", createdAt: "2026-12-03T00:00:00Z", agent: "Ops" },
  ] });
  assert.deepEqual(found.map((problem) => [problem.id, problem.text]), [["new", "Saved cards are refused."], ["old", "The feed is empty."]]);
  assert.deepEqual(reviewJobProblems(null), []);
});

test("a job's conversations leave out the one the review came from, and another business's", () => {
  const thread = (id, c, over = {}) => ({ id, url: `buzz://message?channel=ch&id=${root(c)}`, channelId: "ch", threadId: root(c), title: id, businessId: "biz", standingWorkId: "sw_1", ...over });
  const detail = { job: { id: "sw_1" }, threads: [thread("concern", "a"), thread("origin", "b"), thread("other", "c", { businessId: "biz-2" })] };
  assert.deepEqual(reviewJobTalk(detail, { businessId: "biz", jobId: "sw_1", threadId: root("b") }).map((entry) => entry.title), ["concern"]);
});

test("versions of one thing are named from their keys, never from titles that look alike", () => {
  const items = [{ key: "pricing-v1", title: "100 loaves" }, { key: "pricing-v2", title: "50 loaves" }, { key: "terms", title: "50 loaves" }, { key: "sizes-v2", title: "Sizes" }];
  assert.deepEqual(reviewVersionOf(items[0], items), { version: 1, others: [{ key: "pricing-v2", title: "50 loaves", version: 2 }] });
  assert.equal(reviewVersionOf(items[1], items).others[0].version, 1);
  assert.equal(reviewVersionOf(items[2], items), null);
  assert.equal(reviewVersionOf(items[3], items), null, "a lone version has nothing beside it");
});

test("the job is read once a minute, survives a failed read, and is forgotten at sign-out", async () => {
  let reads = 0, now = 0, fail = false;
  const jobs = reviewJobDetails(async (name, args) => {
    reads += 1;
    assert.deepEqual([name, args], ["get_standing_work", { standingWorkId: "sw_1", businessId: "biz" }]);
    if (fail) throw new Error("offline");
    return answer({ job: { id: "sw_1" }, updates: [] });
  }, { now: () => now });
  await Promise.all([jobs.read("biz", "sw_1"), jobs.read("biz", "sw_1")]);
  await jobs.read("biz", "sw_1");
  assert.equal(reads, 1);
  now = 61_000; fail = true;
  assert.equal((await jobs.read("biz", "sw_1")).job.id, "sw_1", "the last good answer stays");
  assert.equal(reads, 2);
  jobs.reset();
  assert.equal(jobs.peek("biz", "sw_1"), null);
});

test("a conversation nobody replied to is read by the message that started it", () => {
  const asked = [];
  const session = { observe: (filters) => { asked.push(...filters); return { snapshot: () => ({ events: [] }), subscribe: () => () => {}, refresh: async () => {} }; } };
  const React = { useState: (value) => [value, () => {}], useEffect: (run) => { run(); } };
  const threads = [{ channelId: "ch", messageId: root("a") }];
  useWorkLiveReplies(React, session, threads);
  assert.equal(asked.some((filter) => filter.ids), false);
  useWorkLiveReplies(React, session, threads, { opening: true });
  assert.deepEqual(asked.find((filter) => filter.ids), { kinds: [9], ids: [root("a")], limit: 1 });
});

test("a row keeps the room for a picture on its way, so the list never moves when it lands", () => {
  const React = { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), Fragment: "f" };
  const flat = (node) => [node, ...(node?.children ?? []).flat(9).flatMap((child) => (child && typeof child === "object" ? flat(child) : []))];
  const { SelectRow } = buzzUi(React);
  const height = (props) => flat(SelectRow({ title: "Row", onOpen() {}, ...props })).find((node) => node.props?.style?.objectFit === "cover")?.props.style.height;
  assert.equal(height({ thumbnailComing: true }), "5rem");
  assert.equal(height({ thumbnail: "data:image/png;base64,x" }), "5rem");
  assert.equal(height({}), undefined);
});

test("a decision its agent took back says so instead of View only", () => {
  assert.equal(reviewState({ status: "view_only", decidable: false, withdrawn: { reason: "Replaced by the 50 loaves rule.", at: "2026-12-16T00:00:00Z" } }).text, "Taken back by its agent");
  assert.equal(reviewState({ status: "view_only", decidable: false }).text, "View only");
});
