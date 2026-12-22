// Work in the workspace: what waits on this person, one row per Buzz thread, with done that stays done.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { myWorkMentions, myWorkReviews, myWorkClosed, myWorkCounts, myWorkLine, myWorkGroups, myWorkFilter, myWorkMove, myWorkTools, myWorkChannels, myWorkAt, myWorkSort, myWorkGoalOrder, myWorkHeld, myWorkInbox, myWorkReviewTimes, workspaceCanSee, workspaceThreadNavigation } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "work-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { myWorkStore, myWorkScreens, WORKSPACE_ROWS };`);
const { myWorkStore, myWorkScreens, installWorkspace, WORKSPACE_ROWS } = await import(pathToFileURL(copy));

const hex = (c) => c.repeat(64), origin = "wss://larkfield.example", viewer = hex("f"), at = "2026-12-22T10:00:00.000Z", seconds = Date.parse(at) / 1000;
const thread = (rootId = hex("a"), channelId = "sales") => ({ communityOrigin: origin, channelId, rootId });
const source = (kind, ref, over = {}) => ({ kind, ref, at, open: true, private: false, url: null, ...over });
const row = (id, over = {}) => ({ id, thread: thread(), title: null, goalPath: null, jobId: null, pin: null, pinnedMode: "default", statusLine: null, nextStep: null, state: "waiting", proactive: false, sources: [source("mention", hex("1"))], updatedAt: at, ...over });
const settings = { buzz: { mutedChannels: [] }, goalOrder: [], pulse: { tools: [], everyMinutes: 60 }, routes: [], pinned: { on: false, mode: "check_in", hour: 8, timezone: "America/Los_Angeles" }, runner: { jobId: null }, sharing: { teammates: false }, done: { autoClear: true, offerNote: true } };
const inboxItem = (over = {}) => ({ id: "i", channelId: "sales", rootId: hex("a"), messageId: hex("1"), latestMessageId: hex("2"), authorId: hex("b"), unreadCount: 0,
  messages: [{ id: hex("1"), createdAt: seconds, mentioned: true }, { id: hex("2"), createdAt: seconds + 5, mentioned: false }], ...over });
const queue = (items, count = items.length) => ({ kind: "black4_review_queue", businesses: [{ businessId: "larkfield", decisions: count }],
  reviews: items.map((item, i) => ({ businessId: "larkfield", assetId: `rv${i}`, title: "Spring offer", items: [{ key: "send", version: 1, title: "Send it", assignedToMe: true, ...item }] })) });

test("a mention is kept after it is read, and nothing said in it goes to Black 4", () => {
  const read = myWorkMentions({ items: [inboxItem({ preview: "Can you approve the secret price?" })] }, { origin, viewer });
  assert.deepEqual(read.map((item) => [item.kind, item.ref, item.thread.rootId]), [["mention", hex("1"), hex("a")]], "only the message that names them");
  assert.ok(!JSON.stringify(read).includes("secret"));
});

test("a direct message waits as one conversation; the person's own last word doesn't, and a muted channel shows only mentions", () => {
  const channels = new Map([["dm", { id: "dm", channelType: "dm" }]]);
  const dm = inboxItem({ channelId: "dm", rootId: undefined });
  assert.deepEqual(myWorkMentions({ items: [dm] }, { origin, viewer, channels }).map((item) => [item.kind, item.ref, item.activity]), [["reply", "dm:dm", hex("2")]], "once, on its latest message");
  assert.deepEqual(myWorkMentions({ items: [{ ...dm, authorId: viewer }] }, { origin, viewer, channels }), []);
  assert.deepEqual(myWorkMentions({ items: [inboxItem()] }, { origin, viewer, muted: new Set(["sales"]) }), []);
});

test("only Reviews asked of this person show, in the thread they came from when Buzz can read it", () => {
  const list = queue([{ threadId: hex("a"), job: { id: "job1" } }, { assignedToMe: false }, {}]);
  const found = myWorkReviews(list, { placeOf: (id) => id === hex("a") ? thread() : null, at });
  assert.deepEqual(found.map((item) => [item.ref, item.thread?.rootId ?? null, item.jobId, item.activity]), [["rv0/send", hex("a"), "job1", "v1"], ["rv2/send", null, null, "v1"]]);
});

test("a row closes when the person answers or the Review is decided, never from a list that was cut short", () => {
  const rows = [row("r", { sources: [source("mention", hex("1")), source("review", "rv9/send"), source("gmail", "m1", { private: true })] })];
  const closed = (options) => myWorkClosed(rows, { businessId: "larkfield", at, ...options }).map((item) => item.kind);
  assert.deepEqual(closed({ queue: queue([{}]) }), ["review"]);
  assert.deepEqual(closed({ queue: queue([{}], 60) }), []);
  assert.deepEqual(closed({ queue: null }), []);
  assert.deepEqual(closed({ answered: new Map([[`sales:${hex("a")}`, Date.parse(at) + 1000]]) }), ["mention"]);
  assert.deepEqual(closed({ answered: new Map([[`sales:${hex("a")}`, Date.parse(at) - 1000]]) }), [], "an answer from before they were asked");
  assert.deepEqual(closed({ answered: new Map([[`sales:${hex("a")}`, Date.parse(at)]]) }), ["mention"], "their own message never waits on them");
});

test("two questions and a Review on one thread are one row with counts", () => {
  const one = row("r", { sources: [source("mention", hex("1")), source("mention", hex("2")), source("review", "rv/x"), source("mention", hex("3"), { open: false }), source("hubspot", "d", { open: false })] });
  assert.equal(myWorkCounts(one), "2 open · 1 review");
  assert.deepEqual(myWorkTools(one), ["HubSpot"]);
});

test("several Reviews on one thread aren't given one job's next step", () => {
  const two = row("r", { sources: [source("review", "rv0/a"), source("review", "rv1/b")] });
  assert.equal(myWorkLine(two, { job: { id: "j", kind: "project", status: "active", nextStep: { text: "Pick the cover photo", at } } }).split("Next: ")[1], "decide 2 Reviews");
});

test("the second line reads the thread first, then what a pulse said, then the job", () => {
  const job = { id: "j", kind: "project", status: "active", nextStep: { text: "Send the draft", at }, latestUpdate: { body: "Draft ready", createdAt: at } };
  assert.equal(myWorkLine(row("r"), { live: { name: "Sam", text: "Which price?" }, job }), "Sam: Which price? · Next: Send the draft");
  assert.equal(myWorkLine(row("r", { statusLine: "Quiet for a week", nextStep: "Call back" })), "Quiet for a week · Next: Call back");
  assert.match(myWorkLine(row("r", { sources: [] })), /^No next step recorded yet/);
});

const old = "2026-12-01T00:00:00Z", now = Date.parse(at);
const job = (id, over = {}) => ({ id, name: `Job ${id}`, kind: "project", status: "active", health: "on_time", mine: true, updatedAt: old, createdAt: old, ...over });
const data = { goals: [{ id: "g1", path: "goals/growth.md", title: "Growth", jobs: [job("quiet"), job("fresh", { updatedAt: at }), job("theirs", { mine: false }), job("done", { status: "done" }),
  job("held", { sourceThreadUrl: `buzz://message?channel=sales&id=${hex("a")}` })] }], unlinkedJobs: [job("asked", { latestUpdate: { kind: "question", body: "Which?", createdAt: old } })] };

test("a quiet job of theirs should be moving, unless its thread already has a row or it waits on an answer", () => {
  const groups = myWorkGroups({ rows: [row("p2", { pin: 1, thread: thread(hex("c")) }), row("p1", { pin: 0, thread: thread(hex("d")), jobId: "gone" }), row("w"), row("m", { state: "moving", thread: null })], data, now });
  assert.deepEqual([groups.pinned, groups.waiting, groups.moving].map((list) => list.map((item) => item.id)), [["p1", "p2"], ["w"], ["m", "job:quiet"]]);
  assert.equal(groups.waiting[0].job.id, "held");
  assert.equal(groups.waiting[0].goal.title, "Growth");
});

test("goal, job and status narrow the lists together, and the counts follow the goal and job", () => {
  const groups = myWorkGroups({ rows: [row("w"), row("plain", { thread: thread(hex("e")), proactive: true }), row("p", { pin: 0, thread: thread(hex("d")), sources: [] })], data, now });
  const by = (filter) => { const out = myWorkFilter(groups, filter); return [out.pinned, out.waiting, out.moving].map((list) => list.map((item) => item.id)); };
  assert.deepEqual(by({}), [["p"], ["w", "plain"], ["job:quiet"]]);
  assert.deepEqual(by({ status: "waiting" }), [[], ["w", "plain"], []]);
  assert.deepEqual(by({ status: "moving" }), [["p"], [], ["job:quiet"]]);
  assert.deepEqual(by({ status: "proactive" }), [[], ["plain"], []]);
  assert.deepEqual(by({ goal: "goals/growth.md" }), [[], ["w"], ["job:quiet"]]);
  assert.deepEqual(by({ goal: "goals/growth.md", job: "held" }), [[], ["w"], []]);
  assert.deepEqual(myWorkFilter(groups, { job: "held" }).counts, { any: 4, all: 1, waiting: 1, moving: 0, proactive: 0 });
});

test("a pinned row moves one step or to where it is dropped", () => {
  const ids = ["a", "b", "c"];
  assert.deepEqual(myWorkMove(ids, "b", -1), ["b", "a", "c"]);
  assert.deepEqual(myWorkMove(ids, "b", 1), ["a", "c", "b"]);
  assert.equal(myWorkMove(ids, "a", -1), null);
  assert.equal(myWorkMove(ids, "c", 1), null);
  assert.deepEqual(myWorkMove(ids, "c", "a"), ["c", "a", "b"]);
  assert.deepEqual(myWorkMove(ids, "a", null), ["b", "c", "a"]);
});

test("the inbox is heard once Buzz connects, and moves to a new session", () => {
  let session = null, changed, pokes = 0; const live = new Set(), made = (name) => ({ unread: { subscribeInbox: () => { live.add(name); return () => live.delete(name); } } });
  const off = myWorkInbox(() => session, (fn) => { changed = fn; return () => { changed = null; }; }, () => { pokes += 1; });
  assert.deepEqual([...live], []);
  session = made("one"); changed(); changed();
  assert.deepEqual([[...live], pokes], [["one"], 1]);
  session = made("two"); changed();
  assert.deepEqual([...live], ["two"]);
  off();
  assert.deepEqual([[...live], changed], [[], null]);
});

test("a thread in this community opens here, even for a business whose own community is another", async () => {
  const s = { origin, staff: true, current: { businessId: "brook", buzzCommunity: { communityId: "relay:wss://brook.example" } } }, went = [];
  let entry = null;
  const nav = { open: async (target) => { went.push(target); entry = { target }; return { status: "opened" }; }, snapshot: () => ({ entry }) };
  const ctx = { relay: { snapshot: () => ({ viewer, origin, session: {} }) } };
  const open = (options) => workspaceThreadNavigation(ctx, nav, { valid: () => true }, s, options).openChannelBesidePanel({ channelId: "sales", messageId: hex("a"), panelUrl: "https://app.black4.ai/buzz-workspace?tab=work&business=brook" });
  assert.deepEqual(await open({ origin }), { ok: true });
  assert.equal(went[0].scope.communityOrigin, origin);
  assert.ok(went[0].detail.target.includes("tab=work"), "with Work still beside it");
  await open({});
  assert.equal(went[1].scope.communityOrigin, "wss://brook.example", "other screens still go to the business's own");
});

test("customers don't have Work yet", () => {
  assert.equal(workspaceCanSee({ kind: "staff" }, "larkfield", "work"), true);
  assert.equal(workspaceCanSee({ kind: "customer", businesses: [{ businessId: "larkfield", admin: true }] }, "larkfield", "work"), false);
});

const tick = async (n = 12) => { for (let i = 0; i < n; i += 1) await new Promise((done) => setImmediate(done)); };
function rig(rows, { fail = {}, session, reviews = null } = {}) {
  const calls = [], timers = [], waits = [];
  const answer = { rows, more: false, settings };
  const store = myWorkStore(async (name, args) => { calls.push([name, structuredClone(args)]); if (fail[name]) throw fail[name];
    if (name === "save_my_work_settings") {
      // As Black 4 does: each section sent is whole, and the others stay.
      for (const [section, value] of Object.entries(args.settings)) assert.deepEqual(Array.isArray(value) ? [] : Object.keys(value).sort(), Object.keys(settings[section]).sort(), `${section} is sent whole`);
      answer.settings = { ...answer.settings, ...args.settings };
      return structuredClone({ settings: answer.settings });
    }
    if (args.change?.action === "mode") answer.rows = answer.rows.map((one) => one.id === args.change.id ? { ...one, pinnedMode: args.change.pinnedMode } : one);
    if (args.change?.action === "done") answer.rows = answer.rows.filter((one) => one.id !== args.change.id);
    return structuredClone(answer); }, { now: () => now, later: (fn, ms) => { timers.push(fn); waits.push(ms); return () => {}; } });
  const run = async () => { while (timers.length) { timers.shift()(); await tick(); } };
  let poke;
  const follow = () => store.follow("larkfield", { buzz: () => ({ session, origin, viewer }), queue: () => reviews, pings: () => true, watch: (fn) => { poke = fn; return []; } });
  return { store, calls, waits, run, follow, poke: () => poke(), named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}
const event = (id, pubkey, created_at, content, tags) => ({ kind: 9, id, pubkey, created_at, content, tags });
const buzz = (events) => ({ unread: { inbox: () => ({ items: [inboxItem()] }) }, channels: { list: () => ({ channels: [] }), get: () => ({ name: "sales" }) }, profiles: { ensure: async () => {}, snapshot: () => new Map([[hex("b"), { name: "Sam" }]]) },
  // As Buzz does: no more than 4 filters, and each brings its newest first, up to its limit.
  readRemote: async (filters) => { assert.ok(filters.length >= 1 && filters.length <= 4, "A read needs 1–4 filters"); return [...new Set(filters.flatMap((filter) => events.filter((one) => (!filter.ids || filter.ids.includes(one.id)) && (!filter.authors || filter.authors.includes(one.pubkey))
    && (!filter["#h"] || one.tags.some((tag) => tag[0] === "h" && filter["#h"].includes(tag[1]))) && (!filter.since || one.created_at >= filter.since)
    && (!filter["#e"] || one.tags.some((tag) => tag[0] === "e" && filter["#e"].includes(tag[1])))).sort((a, b) => b.created_at - a.created_at).slice(0, filter.limit)))]; } });
const inThread = [["h", "sales"], ["e", hex("a"), "", "root"]];

test("Black 4 is told of each mention once, and that it was answered once the person writes back", async () => {
  const events = [event(hex("a"), hex("b"), seconds - 60, "Spring prices", [["h", "sales"]]), event(hex("2"), hex("b"), seconds + 5, "Which price?", inThread)];
  const { store, named, waits, run, follow, poke } = rig([row("r")], { session: buzz(events) });
  const off = follow(); await run();
  poke(); await run();
  assert.deepEqual(named("sync_my_work").map((args) => [args.seen.length, args.closed.length]), [[1, 0]]);
  assert.deepEqual(waits, [1500, 15_000], "a busy inbox doesn't read every thread again at once");
  assert.deepEqual([...store.stateOf("larkfield").words.values()].map((words) => [words.title, words.live.name, words.live.text]), [["Spring prices", "Sam", "Which price?"]]);
  events.push(event(hex("3"), viewer, seconds + 60, "The lower one", inThread));
  poke(); await run();
  assert.deepEqual(named("sync_my_work").at(-1).closed.map((item) => item.ref), [hex("1")]);
  off(); poke(); await run();
  assert.equal(named("sync_my_work").length, 2, "nothing runs once nobody draws it");
});

const screen = (store, over = {}) => { const opened = []; const page = drawn((React) => myWorkScreens(React, store, { origin, session: () => buzz([]), openExternal: () => {}, openReview: (ref) => opened.push(["review", ref]), openJob: (id) => opened.push(["job", id]),
  openThread: async (where) => { opened.push(["thread", where.rootId]); return { ok: true }; }, goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data }) }, ...over }).MyWorkView, { businessId: "larkfield" }); return { page, opened }; };

test("Done takes the row away at once and offers Undo; a refusal puts it back and says why", async () => {
  const good = rig([row("r", { title: "Spring prices" })]);
  await good.store.load("larkfield");
  const { page } = screen(good.store);
  await page.click("Mark Spring prices done"); await tick();
  const text = await page.text();
  assert.match(text, /“Spring prices” is done/); assert.match(text, /Undo/);
  await page.click("Undo"); await tick();
  assert.deepEqual(good.named("change_my_work").map((args) => args.change), [{ action: "done", id: "r" }, { action: "undo", id: "r" }]);
  const bad = rig([row("r", { title: "Spring prices" })], { fail: { change_my_work: new Error("Black 4 is away") } });
  await bad.store.load("larkfield");
  const again = screen(bad.store).page;
  await again.click("Mark Spring prices done"); await tick();
  assert.match(await again.text(), /Black 4 is away/);
  assert.equal(bad.store.stateOf("larkfield").list.rows.length, 1);
});

test("a row opens its thread, a Review with none opens in Reviews, and another community says so first", async () => {
  const { store } = rig([row("t", { title: "In a thread" }), row("v", { title: "No thread", thread: null, sources: [source("review", "rv0/send")] }), row("x", { title: "Elsewhere", thread: { ...thread(hex("e")), communityOrigin: "wss://brook.example" } })]);
  await store.load("larkfield");
  const { page, opened } = screen(store);
  const nodes = await page.settle(), press = (title) => nodes.find((node) => node.type === "button" && node.props.className === "navigation-item" && JSON.stringify(node.props.children).includes(`"${title}"`)).props.onClick();
  await press("In a thread"); await press("No thread");
  assert.deepEqual(opened, [["thread", hex("a")], ["review", "rv0/send"]]);
  assert.match(await page.text(), /↗ Opens in Brook/);
});

test("pinning a stalled job keeps the community its thread is in", async () => {
  const { store, named } = rig([]);
  await store.load("larkfield");
  const stalled = { unlinkedJobs: [job("quiet", { sourceThreadUrl: `buzz://message?channel=ops&id=${hex("c")}` })] };
  const { page } = screen(store, { originOf: () => "wss://brook.example", goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: stalled }) } });
  assert.match(await page.text(), /↗ Opens in Brook/);
  const menu = (await page.settle()).find((node) => node.props?.role === "menuitem" && JSON.stringify(node.props.children).includes("Pin"));
  menu.props.onClick(); await tick();
  assert.deepEqual(named("change_my_work")[0].change.thread, { communityOrigin: "wss://brook.example", channelId: "ops", rootId: hex("c") });
});

test("before the server has Work, the panel says so in words", async () => {
  const { store } = rig([], { fail: { get_my_work: Object.assign(new Error("nope"), { serverCode: "unknown_tool" }) } });
  await store.load("larkfield");
  assert.match(await screen(store).page.text(), /isn't on Black 4's server yet/);
});

test("every row of the menu is a page and a side panel Buzz will open, and Work draws its rows in both", async () => {
  const shared = "wss://black4.communities.buzz.xyz", own = { businessId: "business-black4", status: "active", name: "Internal" };
  const asked = [], person = { kind: "staff" };
  for (const compact of [false, true]) {
    let page, panel, card, scope;
    const screen = drawn((React) => {
      const ctx = { react: React, effect() {}, relay: { snapshot: () => ({ origin: shared, viewer }), subscribe: () => () => {} }, reflect: { get: () => undefined },
        pages: { register(p) { page = p; } }, panels: { register(p) { panel = p; } } };
      scope = installWorkspace(ctx, { list: () => [own], account: () => person, listen: () => () => {}, lookup: () => undefined,
        sections: { registerCard(c) { card = c; } },
        call: async (name) => { asked.push(name); return name.endsWith("_my_work") ? { rows: [row("one", { title: "Renew the lease" })], more: false, settings } : { businesses: [own] }; } });
      return compact ? () => panel.component({ target: "https://app.black4.ai/buzz-workspace?tab=work&business=business-black4" })
        : () => page.component({ route: { params: { tab: "work", business: "business-black4" } } });
    }, {});
    for (const [id] of WORKSPACE_ROWS) {
      assert.equal(page.route.validate({ tab: id, business: own.businessId }), true, `${id} opens as a page`);
      assert.equal(panel.matches(`https://app.black4.ai/buzz-workspace?tab=${id}&business=${own.businessId}`), true, `${id} opens beside a chat`);
    }
    assert.equal(page.route.validate({ tab: "staff" }), false);
    const text = await screen.text();
    assert.match(text, /Renew the lease/, compact ? "beside a chat" : "as a page");
    assert.match(text, /Waiting on you/);
    scope?.dispose?.();
  }
  assert.ok(asked.includes("get_my_work") || asked.includes("sync_my_work"));
});

test("a long list still says what each thread is about, and clears the ones already answered", async () => {
  const id = (n, kind) => `${kind}${n.toString(16).padStart(4, "0")}`.padEnd(64, "0"), many = Array.from({ length: 50 }, (_, n) => n);
  const rows = many.map((n) => row(`r${n}`, { thread: thread(id(n, "a")), sources: [source("mention", id(n, "b"))] }));
  const inIt = (n) => [["h", "sales"], ["e", id(n, "a"), "", "root"]];
  const events = many.flatMap((n) => [event(id(n, "a"), hex("b"), seconds - 60, `Topic ${n}`, [["h", "sales"]]), event(id(n, "b"), hex("b"), seconds, `Question ${n}`, inIt(n)),
    ...(n < 20 ? [event(id(n, "c"), viewer, seconds + 30, "Answered", inIt(n))] : [])]);
  const session = buzz(events), reads = [], { store, named, run, follow, poke } = rig(rows, { session: { ...session, unread: { inbox: () => ({ items: [] }) }, readRemote: (filters) => { reads.push(filters); return session.readRemote(filters); } } });
  follow(); await run(); await tick(200);
  const state = store.stateOf("larkfield");
  assert.equal(state.words.size, 50);
  assert.deepEqual([...state.words.values()].map((words) => words.title), many.map((n) => `Topic ${n}`));
  assert.equal(state.words.get(`sales:${id(30, "a")}`).live.text, "Question 30");
  assert.equal(state.unheard, false);
  assert.equal(named("sync_my_work").at(-1).closed.length, 20, "the 20 answered ones clear");
  const before = reads.length;
  events.push(event(id(30, "d"), viewer, now / 1000 + 5, "Done", inIt(30)));
  poke(); await run(); await tick(60);
  assert.equal(reads.length - before, 1, "after that, one read brings what is new in all of them");
  assert.ok(named("sync_my_work").at(-1).closed.some((item) => item.ref === id(30, "b")));
});

test("when Buzz can't read the threads, the panel says so and asks again", async () => {
  const events = [event(hex("a"), hex("b"), seconds - 60, "Spring prices", [["h", "sales"]])], session = buzz(events);
  let down = true;
  const { store, run, follow, poke } = rig([row("r")], { session: { ...session, readRemote: async (filters) => { if (down) throw new Error("Relay is disconnected"); return session.readRemote(filters); } } });
  follow(); await run(); await tick();
  assert.match(await screen(store).page.text(), /Couldn't read some threads in Buzz/);
  down = false; poke(); await run(); await tick();
  assert.match(await screen(store).page.text(), /Spring prices/);
});

test("a direct conversation says who it is with and what they last said, with no count of messages", async () => {
  const dm = { communityOrigin: origin, channelId: "dm1", rootId: "dm1" }, sam = hex("b"), rows = [row("d", { thread: dm, sources: [source("reply", "dm:dm1"), source("reply", hex("7")), source("reply", hex("8"))] })];
  const base = buzz([event(hex("9"), sam, seconds, "Can you send the deck?", [["h", "dm1"]])]);
  const session = { ...base, unread: { inbox: () => ({ items: [] }) }, channels: { list: () => ({ channels: [] }), get: () => ({ channelType: "dm", participants: [viewer, sam] }) } };
  const { store, named, run, follow } = rig(rows, { session });
  follow(); await run(); await tick();
  const text = await screen(store, { session: () => session, viewer: () => viewer }).page.text();
  assert.match(text, /Direct message with Sam/);
  assert.match(text, /Sam: Can you send the deck\? · Next: reply/);
  assert.doesNotMatch(text, /\d open/);
  assert.deepEqual(named("sync_my_work").at(-1).closed.map((item) => item.ref), [hex("7"), hex("8")], "the old one-by-one messages go");
});

test("a title Buzz couldn't bring is asked for again", async () => {
  const events = [event(hex("a"), hex("b"), seconds - 60, "Spring prices", [["h", "sales"]]), event(hex("2"), hex("b"), seconds + 5, "Which price?", inThread)], session = buzz(events);
  let down = true;
  const { store, run, follow, poke } = rig([row("r")], { session: { ...session, readRemote: async (filters) => { if (down && filters[0].ids) throw new Error("busy"); return session.readRemote(filters); } } });
  follow(); await run(); await tick();
  down = false; poke(); await run(); await tick();
  assert.equal([...store.stateOf("larkfield").words.values()][0].title, "Spring prices");
});

test("opening a thread draws the panel again with the same filter and place", async () => {
  const { store } = rig([row("t", { title: "In a thread" })]);
  await store.load("larkfield");
  const first = screen(store).page;
  const pill = (nodes) => nodes.find((node) => node.type === "button" && node.props["aria-pressed"] !== undefined && String(node.props.children).startsWith("Waiting"));
  pill(await first.settle()).props.onClick();
  store.stateOf("larkfield").view.place.top = 480;
  const again = await screen(store).page.settle();
  assert.equal(pill(again).props["aria-pressed"], true);
  assert.equal(store.stateOf("larkfield").view.place.top, 480);
});

const toggle = async (page, label) => { const nodes = await page.settle(), hit = nodes.find((node) => node.props?.role === "switch" && node.props["aria-label"] === label); assert.ok(hit, `a ${label} switch`); hit.props.onClick(); await tick(); };
const withChannels = { ...buzz([]), channels: { list: () => ({ channels: [{ id: "sales", name: "sales", channelType: "stream" }, { id: "ads", name: "ads", channelType: "stream" }, { id: "dm1", name: "Sam", channelType: "dm" }] }), get: () => ({ name: "sales" }) } };

test("the channels to pick from leave out direct messages", () => {
  assert.deepEqual(myWorkChannels(withChannels.channels.list().channels, ["sales"]), [{ id: "ads", name: "#ads", on: true }, { id: "sales", name: "#sales", on: false }]);
});

test("a channel turned off in Settings stops feeding Work, and one this Buzz can't show keeps its choice", async () => {
  const { store, named, run, follow } = rig([row("r")], { session: withChannels });
  await store.load("larkfield");
  await store.actions("larkfield").settings({ buzz: { mutedChannels: ["elsewhere"] } });
  const { page } = screen(store, { session: () => withChannels });
  await page.click("Work settings"); await page.expand("Channels");
  await toggle(page, "#sales");
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { buzz: { mutedChannels: ["elsewhere", "sales"] } });
  follow(); await run();
  assert.deepEqual(named("sync_my_work").flatMap((args) => args.seen), []);
  await toggle(page, "#sales"); await run();
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { buzz: { mutedChannels: ["elsewhere"] } });
  assert.equal(named("sync_my_work").flatMap((args) => args.seen).length, 1, "back on, it feeds Work again");
});

test("the pinned default and one item's own choice save, and the pinned row says so", async () => {
  const { store, named } = rig([row("p", { title: "Spring prices", pin: 0 })]);
  await store.load("larkfield");
  const { page } = screen(store);
  await page.click("Work settings"); await page.pick("Auto next step"); await tick();
  assert.deepEqual(named("save_my_work_settings")[0].settings, { pinned: { on: false, mode: "next_step", hour: 8, timezone: "America/Los_Angeles" } });
  assert.match(await page.text(), /The daily run isn't built yet/);
  await page.choose("Daily choice for Spring prices", "Daily check-in"); await tick();
  assert.deepEqual(named("change_my_work")[0].change, { action: "mode", id: "p", pinnedMode: "check_in" });
  await page.click("Work");
  const text = await page.text();
  assert.match(text, /Spring prices[^]*Daily check-in/); assert.doesNotMatch(text, /Auto next step \|/, "its own choice, not the default");
});

test("two quick changes both land, and a refusal goes back to what Black 4 has and says why", async () => {
  const { store, named } = rig([row("r")]);
  await store.load("larkfield");
  const act = store.actions("larkfield"), state = store.stateOf("larkfield");
  const first = act.settings({ buzz: { mutedChannels: ["sales"] } }), read = store.load("larkfield"), second = act.settings({ done: { autoClear: false, offerNote: true } });
  assert.deepEqual([store.settingsOf(state).buzz.mutedChannels, store.settingsOf(state).done.autoClear], [["sales"], false], "on screen at once");
  await Promise.all([first, read, second]);
  assert.deepEqual([state.list.settings.buzz.mutedChannels, state.list.settings.done.autoClear, state.changing], [["sales"], false, null]);
  assert.equal(named("save_my_work_settings").length, 2);
  const bad = rig([row("r")], { fail: { save_my_work_settings: new Error("Black 4 is away") } });
  await bad.store.load("larkfield");
  const { page } = screen(bad.store);
  await page.click("Work settings"); await toggle(page, "Clear items by themselves");
  assert.match(await page.text(), /Black 4 is away/);
  assert.equal(bad.store.settingsOf(bad.store.stateOf("larkfield")).done.autoClear, true);
});

test("Settings stays open when the panel is drawn again, and says when this community feeds another list", async () => {
  const { store } = rig([row("r", { title: "Spring prices" })]);
  await store.load("larkfield");
  await screen(store).page.click("Work settings");
  const again = screen(store, { feedsHere: () => false }).page, text = await again.text();
  assert.match(text, /What feeds Work/); assert.match(text, /don't go to this business's Work/);
  await again.click("Work");
  assert.match(await again.text(), /Spring prices/);
});

test("Refresh reads the threads at once", async () => {
  const { store, waits, run, follow } = rig([row("r")], { session: buzz([]) });
  follow(); await run();
  await store.refresh("larkfield"); await run();
  assert.deepEqual(waits, [1500, 0]);
});

test("newest first goes by the last message in the thread, and pins keep their own order", async () => {
  const early = "2026-12-20T10:00:00.000Z", rows = [row("p2", { title: "Second pin", pin: 1, thread: thread(hex("c")) }), row("p1", { title: "First pin", pin: 0, thread: thread(hex("d")), sources: [source("mention", hex("5"), { at: early })] }),
    row("new", { title: "Asked today", thread: thread(hex("e")) }), row("busy", { title: "Asked before, busy now", sources: [source("mention", hex("6"), { at: early })] }), row("old", { title: "Asked before", thread: thread(hex("8")), sources: [source("mention", hex("7"), { at: early })] })];
  const groups = myWorkGroups({ rows, now }), live = (item) => item.id === "busy" ? { at: Date.parse(at) + 1000 } : null;
  const ids = (sort) => { const out = myWorkSort(groups, sort, (item) => myWorkAt(item, live(item))); return [out.pinned, out.waiting].map((list) => list.map((item) => item.id)); };
  assert.deepEqual(ids("newest"), [["p1", "p2"], ["busy", "new", "old"]]);
  assert.deepEqual(ids("oldest"), [["p1", "p2"], ["old", "new", "busy"]]);
  const { store } = rig(rows); await store.load("larkfield");
  const { page } = screen(store);
  const order = async () => { const text = await page.text(); return ["First pin", "Second pin", "Asked today", "Asked before |"].map((title) => text.indexOf(title)); };
  const first = await order(); assert.ok(first.every((place) => place >= 0) && first[2] < first[3]);
  await page.choose("Sort", "Oldest first");
  const next = await order(); assert.ok(next[0] < next[1] && next[3] < next[2] && next[1] < next[3]);
});

const heldJob = (id, waitingOn, over = {}) => job(id, { nextStep: { text: "Approve the list", waitingOn, at }, ...over });
const me = { email: "alex@larkfield.example", names: ["Alex Reed"] };

test("a job held up on this person waits on them, and one held up on someone else doesn't", () => {
  const is = (one, who = me) => myWorkHeld(one, who);
  assert.equal(is(heldJob("a", "Alex")), true);
  assert.equal(is(heldJob("a", "Alex to pick a date")), true);
  assert.equal(is(heldJob("a", "Alexandra")), false);
  assert.equal(is(heldJob("a", "Sam")), false);
  assert.equal(is(heldJob("a", "Alex", { mine: false })), false, "another Alex's job");
  assert.equal(is(heldJob("a", "Alex Reed", { mine: false })), true, "named in full");
  assert.equal(is(heldJob("a", "Lex", { assigneeEmail: me.email, assigneeName: "Lex Reed" }), { email: me.email, names: [] }), true, "the name Black 4 has for them");
  const reed = { email: me.email, names: ["Reed"] };
  assert.equal(is(heldJob("a", "Alex", { assigneeName: "Alex Reed" }), reed), true, "they go by their last name in Buzz, and the job has no email");
  assert.equal(is(heldJob("a", "Sam", { assigneeName: "Sam Hill", assigneeEmail: "sam@larkfield.example" }), reed), false, "a teammate's job their agents worked on");
  const asked = (over) => job("q", { latestUpdate: { kind: "question", body: "Which?", createdAt: at }, ...over });
  assert.equal(is(asked()), true);
  assert.equal(is(asked({ assigneeEmail: "sam@larkfield.example" })), false, "asked of whoever has the job");
  assert.equal(is(heldJob("a", "Alex", { status: "paused" })), false);
});

test("a job waiting on this person shows once under Waiting on you and says what for", async () => {
  const jobs = { unlinkedJobs: [heldJob("mine", "Alex"), heldJob("theirs", "Sam"), heldJob("rowed", "Alex")] };
  const groups = myWorkGroups({ rows: [row("r", { jobId: "rowed" })], data: jobs, now, me });
  assert.deepEqual([groups.waiting, groups.moving].map((list) => list.map((item) => item.id)), [["r", "job:mine"], []]);
  assert.equal(myWorkFilter(groups, { status: "waiting" }).counts.waiting, 2);
  assert.equal(myWorkFilter(groups, { status: "moving" }).waiting.length, 0);
  const { store } = rig([]); await store.load("larkfield");
  const text = await screen(store, { me: () => me, goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: jobs }) } }).page.text();
  assert.match(text, /Job mine/); assert.match(text, /Waiting on Alex: Approve the list/);
  assert.equal(text.split("Approve the list").length - 1, 2, "said once on each of the two jobs waiting on them");
});

test("a job filter goes once nothing in Work has that job, but not while the jobs are still loading", async () => {
  const { store } = rig([row("r", { title: "Spring prices" })]);
  await store.load("larkfield");
  const view = store.stateOf("larkfield").view;
  view.filter = { ...view.filter, job: "sw_gone", goal: "goals/gone.md" };
  let loaded = null;
  const { page } = screen(store, { goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: loaded }) } });
  const early = await page.text();
  assert.match(early, /Nothing here with these filters/); assert.doesNotMatch(early, /sw_gone|Nothing is waiting on you/);
  assert.equal(store.stateOf("larkfield").view.filter.job, "sw_gone");
  loaded = data;
  assert.match(await page.text(), /Spring prices/);
  assert.deepEqual([view.filter.job, view.filter.goal], ["", ""]);
});

test("with no known time an item comes last either way, and equal times never swap", () => {
  const item = (id, time) => ({ id, time, goals: [] }), list = [item("b", 5), item("none", 0), item("a", 5), item("c", 9)];
  const ids = (sort, waiting = list) => myWorkSort({ pinned: [], waiting, moving: [] }, sort, (one) => one.time).waiting.map((one) => one.id);
  assert.deepEqual(ids("newest"), ["c", "a", "b", "none"]);
  assert.deepEqual(ids("oldest"), ["a", "b", "c", "none"]);
  assert.deepEqual(ids("newest", [...list].reverse()), ["c", "a", "b", "none"]);
});

test("goal impact goes by the highest goal, then what it unblocks, then the newest, with no goal last", () => {
  const goals = { goals: [{ path: "g/a", title: "A", jobs: [job("both", { updatedAt: at, goalPaths: ["g/a", "g/b"] })] }, { path: "g/b", title: "B", jobs: [] }] };
  const of = (id, over) => row(id, { thread: thread(id.padEnd(64, "0")), ...over }), review = [source("review", "rv/x")];
  const rows = [of("dm"), of("loose", { sources: review }), of("a1", { goalPath: "g/a" }), of("b1", { goalPath: "g/b" }), of("b2", { goalPath: "g/b", sources: review }), of("multi", { jobId: "both" }), of("pin", { pin: 0 })];
  const groups = myWorkGroups({ rows, data: goals, now });
  const sorted = (order) => myWorkSort(groups, "impact", (item) => ["a1"].includes(item.id) ? 2 : 1, myWorkGoalOrder(goals, order));
  assert.deepEqual(sorted([]).waiting.map((item) => item.id), ["a1", "multi", "b2", "b1", "loose", "dm"]);
  const flipped = sorted(["g/b"]);
  assert.deepEqual(flipped.waiting.map((item) => item.id), ["b2", "b1", "multi", "a1", "loose", "dm"]);
  assert.equal(flipped.waiting[2].goal.title, "B", "it shows the goal that put it there");
  assert.deepEqual(flipped.pinned.map((item) => item.id), ["pin"]);
  assert.deepEqual(myWorkFilter(flipped, { goal: "g/a" }).waiting.map((item) => item.id), ["multi", "a1"], "a job on two goals is under both");
});

test("the goal order saves, keeps goals it can't show, and isn't offered until Black 4 can keep it", async () => {
  const goals = { goals: [{ path: "g/a", title: "Growth", jobs: [] }, { path: "g/b", title: "Retention", jobs: [] }] }, goalsStore = { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: goals }) };
  const { store, named } = rig([row("r")]);
  await store.load("larkfield");
  await store.actions("larkfield").settings({ goalOrder: ["g/hidden"] });
  const { page } = screen(store, { goalsStore });
  await page.click("Work settings"); await page.click("Move Retention up"); await tick();
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { goalOrder: ["g/b", "g/a", "g/hidden"] });
  delete store.stateOf("larkfield").list.settings.goalOrder;
  assert.doesNotMatch(await page.text(), /Goal order/);
});

test("a Review is as old as it has waited, not as when Work first saw it", async () => {
  const rows = [row("old", { title: "Waiting since the 16th", thread: null, sources: [source("review", "rv0/send")] }), row("mid", { title: "Waiting since the 19th", thread: null, sources: [source("review", "rv1/send")] }), row("lost", { title: "Not in the queue", thread: null, sources: [source("review", "rv7/send")] })];
  const reviews = queue([{ waitingSince: "2026-12-16T17:00:00.000Z" }, { waitingSince: "2026-12-19T20:00:00.000Z" }]), since = myWorkReviewTimes(reviews);
  const groups = myWorkGroups({ rows, now }), ids = (sort) => myWorkSort(groups, sort, (item) => myWorkAt(item, null, since)).waiting.map((item) => item.id);
  assert.deepEqual([ids("newest"), ids("oldest")], [["mid", "old", "lost"], ["old", "mid", "lost"]]);
  assert.equal(myWorkAt(groups.waiting[0], { at: Date.parse(at) }, since), Date.parse(at), "a newer message in its thread still counts");
  const { store, follow, run } = rig(rows, { reviews }); follow(); await run();
  const text = await screen(store).page.text();
  assert.match(text.slice(text.indexOf("Waiting since the 16th")), /^[^]*?\d+ days? ago/); assert.doesNotMatch(text, /just now \|/);
});

test("a job waiting on this person joins the row its thread already has", async () => {
  const link = `buzz://message?channel=sales&id=${hex("a")}`, at2 = (id, over) => heldJob(id, "Alex", over);
  const jobs = { goals: [{ path: "g/a", title: "A", jobs: [at2("talk", { nextStep: { text: "Approve the list", waitingOn: "Alex", at, threadUrl: link } })] }], unlinkedJobs: [job("own", { sourceThreadUrl: link, updatedAt: at }), at2("alone")] };
  const groups = myWorkGroups({ rows: [row("r", { title: "Spring prices", state: "moving" })], data: jobs, now, me });
  assert.deepEqual([groups.waiting, groups.moving].map((list) => list.map((item) => item.id)), [["r", "job:alone"], []]);
  const [item] = groups.waiting;
  assert.deepEqual([item.job.id, item.asks.id, item.goal.title], ["own", "talk", "A"]);
  assert.equal(myWorkFilter(groups, { job: "talk" }).waiting.length, 1);
  assert.equal(myWorkFilter(groups, {}).counts.waiting, 2);
  const { store } = rig([row("r", { title: "Spring prices" })]); await store.load("larkfield");
  const text = await screen(store, { me: () => me, goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: jobs }) } }).page.text();
  assert.equal(text.split("Approve the list").length - 1, 2, "once on the thread, once on the job with no thread");
  const quiet = myWorkGroups({ rows: [row("r", { jobId: "else" })], data: { unlinkedJobs: [job("still", { sourceThreadUrl: link })] }, now, me });
  assert.deepEqual(quiet.moving, [], "nor is a quiet one listed beside its thread");
});
