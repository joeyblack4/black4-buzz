// What a person sees before deciding: the job's open problems, its conversations, and versions waiting side by side.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const source = readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8");
const { reviewJobDetails, reviewProblems, reviewJobProblems, reviewJobTalk, reviewVersionOf, reviewState, buzzUi, useWorkLiveReplies, reviewTalkSaid, workLiveReplies, workSaidByPerson } =
  await import(`data:text/javascript;base64,${Buffer.from(`${source}\nexport { reviewJobDetails, reviewProblems, reviewJobProblems, reviewJobTalk, reviewVersionOf, useWorkLiveReplies, reviewTalkSaid };`).toString("base64")}`);
const answer = (value) => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
const root = (c) => c.repeat(64);

test("the review does not subscribe to or quote conversations on its job", () => {
  const context = source.slice(source.indexOf("function useCautions("), source.indexOf("function BeforeDeciding("));
  assert.match(context, /reviewJobProblems/);
  assert.doesNotMatch(context, /useWorkLiveReplies|reviewTalkSaid|Also said/);
});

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

// The test pass of 2026-12-16: a card quoted an agent's "I'm waiting on you" from the chat its job was started in.
test("only people are quoted, and the conversation a job was started from comes last", () => {
  const thread = (id, c) => ({ id, url: `buzz://message?channel=ch&id=${root(c)}`, channelId: "ch", threadId: root(c), title: id, businessId: "biz", standingWorkId: "sw_1" });
  const detail = { job: { id: "sw_1", sourceThreadUrl: `buzz://message?channel=ch&id=${root("e")}&thread=${root("a")}` }, threads: [thread("where it started", "a"), thread("the concern", "b"), thread("only agents", "c")] };
  const said = (id, c, pubkey, at, content, tags = []) => ({ id, kind: 9, pubkey, created_at: at, content, tags: [["h", "ch"], ["e", root(c), "", "root"], ...tags] });
  const people = new Map([["pat", { name: "Pat" }], ["bot", { name: "Helper", isAgent: true }], ["owned", { name: "Helper 2", ownerPubkey: "pat" }], ["blank", { name: "blank1", nameIsFallback: true }]]);
  const quoted = (events) => reviewTalkSaid(reviewJobTalk(detail, { businessId: "biz", jobId: "sw_1", threadId: null }),
    workLiveReplies(events, { profiles: { snapshot: () => people } }, workSaidByPerson)).map((entry) => [entry.title, entry.live.text]);
  const concern = said("m1", "b", "pat", 100, "The card form fails on phones."), status = said("m2", "a", "bot", 900, "Next is the test pass, and it's waiting on you.");
  assert.deepEqual(quoted([concern, status, said("m3", "c", "owned", 950, "Checks are green on my side."), said("m4", "c", "stranger", 960, "Who wrote this one?"), said("m5", "c", "blank", 970, "And who wrote that?")]), [["the concern", "The card form fails on phones."]]);
  assert.deepEqual(quoted([concern, said("m6", "b", "bot", 500, "Looking into it now, back soon.")]), [["the concern", "The card form fails on phones."]], "an agent's later words don't hide a person's");
  assert.deepEqual(quoted([concern, said("m7", "a", "pat", 900, "Hold this until Friday please.")]).map(([title]) => title), ["the concern", "where it started"], "newer, but it may be about something else");
  assert.deepEqual(quoted([said("m8", "b", "pat", 700, "Posted for my agent: all done.", [["relayed-from", root("9")]])]), [], "an agent's words, posted for it");
  assert.deepEqual(quoted([said(root("e"), "a", "pat", 100, "Can someone set up a supplier job?")]), [], "what started the job is its why, not news");
});

test("who wrote a message is looked up before it counts as a person's", async () => { for (const start of [[], [["pat", { name: "npub1pat", nameIsFallback: true }]]]) {
  const known = new Map(start), wanted = [], drawn = [];
  const event = { id: "m1", kind: 9, pubkey: "pat", created_at: 100, content: "The card form fails on phones.", tags: [["h", "ch"], ["e", root("a"), "", "root"]] };
  const session = { profiles: { snapshot: () => known, ensure: async (keys) => { wanted.push(...keys); known.set("pat", { name: "Pat" }); } },
    observe: () => ({ snapshot: () => ({ events: [event] }), subscribe: () => () => {}, refresh: async () => {} }) };
  const React = { useState: (value) => [value, (next) => drawn.push(next)], useEffect: (run) => { run(); } };
  useWorkLiveReplies(React, session, [{ channelId: "ch", messageId: root("a") }], { worth: workSaidByPerson });
  assert.equal(drawn.at(-1).map.size, 0, "not yet known");
  await new Promise((done) => setImmediate(done));
  assert.deepEqual(wanted, ["pat"]);
  assert.equal(drawn.at(-1).map.get(`ch:${root("a")}`).name, "Pat");
} });

test("a job whose latest check failed or is still going never counts as clear, and its last known problem stays", async () => {
  let now = 0, answer = [], hold = null;
  const jobDetails = reviewJobDetails(async () => { await hold; if (!answer) throw new Error("offline"); return answer === "refused" ? { isError: true, content: [] } : { content: [{ type: "text", text: JSON.stringify({ job: { id: "j" }, updates: answer }) }] }; }, { now: () => now });
  const entry = { businessId: "biz", assetId: "rv", key: "a", job: { jobId: "j" } }, problems = reviewProblems({ jobs: { peek: () => null, knows: () => false, find: async () => null }, jobDetails });
  const again = async (next) => { now += 61_000; answer = next; await problems.read([entry]); return problems.standing(entry); };
  assert.equal(problems.standing(entry), "checking");
  assert.equal(await again([]), "clear");
  assert.equal(await again(null), "unknown"); assert.equal(await again("refused"), "unknown"); assert.equal(await again([]), "clear");
  let go; hold = new Promise((resolve) => { go = resolve; }); now += 61_000; let drawn = 0; const reading = problems.read([entry], () => { drawn += 1; });
  assert.equal(drawn, 1, "the screen draws again as soon as an old answer is being checked");
  await Promise.resolve(); assert.equal(problems.standing(entry), "checking"); go(); await reading; assert.equal(problems.standing(entry), "clear");
  assert.equal(await again([{ id: "b", kind: "blocker", body: "Cards refused.", createdAt: "2026-12-15T00:00:00Z" }]), "blocked");
  assert.equal(await again(null), "blocked"); assert.match(problems.problem(entry).text, /Cards refused/);
});
