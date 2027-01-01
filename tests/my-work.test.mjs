// Work in the workspace: what waits on this person, one row per Buzz thread, with done that stays done.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { myWorkChecked, myWorkMentions, myWorkReviews, myWorkClosed, myWorkCounts, myWorkLine, myWorkGroups, myWorkFilter, myWorkMove, myWorkTools, myWorkChannels, myWorkAt, myWorkStuck, myWorkSort, myWorkGoalOrder, myWorkHeld, myWorkInbox, myWorkReviewTimes, myWorkAgentsIn, myWorkAgentFor, myWorkPushable, myWorkLinkJobs, myWorkTitle, myWorkNamed, myWorkMessage, myWorkAsk, myWorkShortAgo, workspaceCanSee, workspaceThreadNavigation , myWorkRootOf, myWorkJoin, myWorkUrgent, myWorkOlder, jobsAccess } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "work-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { myWorkStore, myWorkScreens, WORKSPACE_ROWS };`);
const { myWorkStore, myWorkScreens, installWorkspace, WORKSPACE_ROWS } = await import(pathToFileURL(copy));

// Recent, so nothing folds under Older unless a test makes it old.
const hex = (c) => c.repeat(64), origin = "wss://larkfield.example", viewer = hex("f"), at = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 - 3_600_000).toISOString(), seconds = Date.parse(at) / 1000;
const thread = (rootId = hex("a"), channelId = "sales") => ({ communityOrigin: origin, channelId, rootId });
const source = (kind, ref, over = {}) => ({ kind, ref, at, open: true, private: false, url: null, ...over });
const row = (id, over = {}) => ({ id, thread: thread(), title: null, goalPath: null, jobId: null, pin: null, pinnedMode: "default", statusLine: null, nextStep: null, state: "waiting", proactive: false, sources: [source("mention", hex("1"))], updatedAt: at, ...over });
const settings = { buzz: { mutedChannels: [] }, goalOrder: [], pulse: { tools: [], everyMinutes: 60 }, routes: [], pinned: { on: false, mode: "check_in", hour: 8, timezone: "America/Los_Angeles" }, prioritize: { on: false, cadence: "morning" }, runner: { jobId: null }, sharing: { teammates: false }, done: { autoClear: true, offerNote: true } };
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

test("a quiet job of theirs is listed as stalled, unless its thread already has a row or it waits on an answer", () => {
  const groups = myWorkGroups({ rows: [row("p2", { pin: 1, thread: thread(hex("c")) }), row("p1", { pin: 0, thread: thread(hex("d")), jobId: "gone" }), row("w"), row("m", { state: "moving", thread: null })], data, now });
  assert.deepEqual([groups.pinned, groups.waiting, groups.moving].map((list) => list.map((item) => item.id)), [["p1", "p2"], ["w"], ["m", "job:quiet"]]);
  assert.equal(groups.waiting[0].job.id, "held");
  assert.equal(groups.waiting[0].goal.title, "Growth");
});

test("what isn't waiting is moving only while something happens on it and its job can run", () => {
  const now = Date.now(), ago = (days) => now - days * 24 * 3600_000, stamp = (days) => new Date(ago(days)).toISOString();
  const item = (over = {}) => ({ job: null, row: null, goals: [], ...over });
  assert.equal(myWorkStuck(item(), ago(2.9), now), false);
  assert.equal(myWorkStuck(item(), ago(3.1), now), true, "nothing new for over 3 days");
  assert.equal(myWorkStuck(item(), 0, now), false, "no known time is not called stuck");
  assert.equal(myWorkStuck(item({ job: job("j", { health: "blocked", status: "blocked" }) }), now, now), true, "its job can't run");
  // The thread's own last message counts, so a job nobody updated isn't stuck while people talk about it.
  const quiet = item({ job: job("j", { updatedAt: stamp(9), createdAt: stamp(9) }), thread: thread(hex("e")) });
  assert.equal(myWorkStuck(quiet, myWorkAt(quiet), now), true);
  assert.equal(myWorkStuck(quiet, myWorkAt(quiet, { at: ago(0.1) }), now), false);
  const rows = [row("busy", { state: "moving", sources: [], updatedAt: stamp(0.2), thread: thread(hex("d")) }), row("still", { state: "moving", sources: [], updatedAt: stamp(15), thread: thread(hex("e")) }), row("pin", { pin: 0, state: "moving", sources: [], updatedAt: stamp(15), thread: thread(hex("f")) })];
  const groups = myWorkGroups({ rows, data: null, now }), out = (status) => { const one = myWorkFilter(groups, { status }); return [one.pinned, one.stuck, one.moving].map((list) => list.map(({ id }) => id)); };
  assert.deepEqual(out("all"), [["pin"], ["still"], ["busy"]]);
  assert.deepEqual(out("stuck"), [["pin"], ["still"], []], "a pinned one is found under the same filter");
  assert.deepEqual(out("moving"), [[], [], ["busy"]]);
  assert.deepEqual(myWorkFilter(groups).counts, { any: 3, all: 3, waiting: 0, stuck: 2, moving: 1, proactive: 0 });
});

test("goal, job and status narrow the lists together, and the counts follow the goal and job", () => {
  const groups = myWorkGroups({ rows: [row("w"), row("plain", { thread: thread(hex("e")), proactive: true }), row("p", { pin: 0, thread: thread(hex("d")), sources: [] })], data, now });
  const by = (filter) => { const out = myWorkFilter(groups, filter); return [out.pinned, out.waiting, out.moving].map((list) => list.map((item) => item.id)); };
  assert.deepEqual(by({}), [["p"], ["w", "plain"], []], "a quiet job isn't moving");
  assert.deepEqual(myWorkFilter(groups, {}).stuck.map((item) => item.id), ["job:quiet"]);
  assert.deepEqual(by({ status: "waiting" }), [[], ["w", "plain"], []]);
  assert.deepEqual(by({ status: "moving" }), [["p"], [], []]);
  assert.deepEqual(by({ status: "stuck" }), [[], [], []]);
  assert.deepEqual(myWorkFilter(groups, { status: "stuck" }).stuck.map((item) => item.id), ["job:quiet"]);
  assert.deepEqual(myWorkFilter(groups, { status: "moving" }).stuck, []);
  assert.deepEqual(by({ status: "proactive" }), [[], ["plain"], []]);
  assert.deepEqual(by({ goal: "goals/growth.md" }), [[], ["w"], []]);
  assert.deepEqual(by({ goal: "goals/growth.md", job: "held" }), [[], ["w"], []]);
  assert.deepEqual(myWorkFilter(groups, { job: "held" }).counts, { any: 4, all: 1, waiting: 1, stuck: 0, moving: 0, proactive: 0 });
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

test("Work visibility comes strictly from server screens (2f)", () => {
  assert.equal(workspaceCanSee({ kind: "staff", screens: { larkfield: { views: ["work"], can: [] } } }, "larkfield", "work"), true);
  assert.equal(workspaceCanSee({ kind: "staff" }, "larkfield", "work"), false);
  assert.equal(workspaceCanSee({ kind: "customer", screens: { larkfield: { views: ["jobs"], can: ["business:manage"] } } }, "larkfield", "work"), false);
  assert.equal(workspaceCanSee({ kind: "customer", screens: { larkfield: { views: ["work", "jobs"], can: [] } } }, "larkfield", "work"), true);
});

const tick = async (n = 12) => { for (let i = 0; i < n; i += 1) await new Promise((done) => setImmediate(done)); };
function rig(rows, { fail = {}, made = null, session, reviews = null, clock = () => now } = {}) {
  const calls = [], timers = [], waits = [];
  const answer = { rows, more: false, settings };
  const store = myWorkStore(async (name, args) => { calls.push([name, structuredClone(args)]); if (fail[name]) throw fail[name];
    if (name === "create_standing_work") return structuredClone(made);
    if (name === "save_my_work_settings") {
      // As Black 4 does: each section sent is whole, and the others stay.
      for (const [section, value] of Object.entries(args.settings)) assert.deepEqual(Array.isArray(value) ? [] : Object.keys(value).sort(), Object.keys(settings[section]).sort(), `${section} is sent whole`);
      answer.settings = { ...answer.settings, ...args.settings };
      return structuredClone({ settings: answer.settings });
    }
    if (args.change?.action === "mode") answer.rows = answer.rows.map((one) => one.id === args.change.id ? { ...one, pinnedMode: args.change.pinnedMode } : one);
    if (args.change?.action === "done") answer.rows = answer.rows.filter((one) => one.id !== args.change.id);
    return structuredClone(answer); }, { now: clock, later: (fn, ms) => { timers.push(fn); waits.push(ms); return () => {}; } });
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
  const asked = [], person = {
    kind: "staff",
    screens: { [own.businessId]: { views: WORKSPACE_ROWS.map(([id]) => id), can: ["work:request", "business:manage"] } },
  };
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
  const early = new Date(Date.parse(at) - 2 * 86_400_000).toISOString(), rows = [row("p2", { title: "Second pin", pin: 1, thread: thread(hex("c")) }), row("p1", { title: "First pin", pin: 0, thread: thread(hex("d")), sources: [source("mention", hex("5"), { at: early })] }),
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

// ---- Moving threads along from the list ----
const ada = hex("5"), bo = hex("6"), sam = hex("b"), agentProfiles = new Map([[ada, { name: "Ada", isAgent: true }], [bo, { name: "Bo", isAgent: true }], [sam, { name: "Sam" }], [viewer, { name: "Rae" }]]);
/** A Buzz that can post. As the real outbox does: an empty message, one to someone outside the channel and a retry of one it doesn't hold are refused. */
function posting(events, { fails = 0, stuck = false, members = [viewer, sam, ada, bo] } = {}) {
  const base = buzz(events), channel = { id: "sales", name: "sales", members }, sent = [], tries = [];
  let held = [];
  const find = (id) => held.find((one) => one.event.id === id);
  const attempt = (id) => { tries.push(id); const item = find(id); if (world.stuck) return; if (fails > 0) { fails -= 1; item.delivery = "failed"; item.error = "The relay is away"; } else { sent.push(item.event); item.delivery = "seen"; } };
  const world = { sent, tries, stuck, held: () => held, settle: (id, delivery) => { const item = find(id); item.delivery = delivery; if (delivery === "seen") sent.push(item.event); }, session: { ...base, channels: { list: () => ({ channels: [channel] }), get: (id) => id === "sales" ? channel : undefined }, profiles: { ensure: async () => {}, snapshot: () => agentProfiles },
    outbox: { supports: (kind) => kind === 9, snapshot: () => held,
      recovery: async (key) => held.find((one) => one.recovery.key === key),
      async acknowledge(id) { const item = find(id); if (item && !["accepted", "seen"].includes(item.delivery)) throw new Error("Confirm delivery before completing this message"); held = held.filter((one) => one !== item); },
      // One being sent stays; another's message can't be dropped.
      async dismiss(id, owner) { const item = find(id); if (!item || item.delivery === "sending") return; assert.equal(owner?.key, item.recovery.key); held = held.filter((one) => one !== item); },
      send(input, recovery) {
        if (held.some((one) => one.recovery.key === recovery.key)) throw new Error("Recover the earlier message before sending another");
        assert.ok(input.content.trim(), "a message has words");
        for (const [name, key] of input.tags) if (name === "p") assert.ok(members.includes(key), "everyone addressed is a member");
        const id = `m${tries.length + 1}`; held.push({ event: { ...input, id }, recovery, delivery: "sending" }); attempt(id); return id; },
      retry(id) { assert.ok(["failed", "unknown"].includes(held.find((one) => one.event.id === id)?.delivery), "only a failed one is tried again"); attempt(id); } },
    // It gives up after a while on one still being sent, as Buzz's does.
    channelWrites: { delivered: async (id) => { if (sent.some((one) => one.id === id)) return; throw new Error(find(id)?.error ?? "Still waiting for confirmation"); } } } };
  return world;
}
const said = (id, who, when, root, more = []) => event(hex(id), who, seconds + when, "Working on it", [["h", "sales"], ["e", hex(root), "", "reply"], ...more]);
const moving = (id, root, over = {}) => row(id, { title: `Thread ${id}`, state: "moving", sources: [], thread: thread(hex(root)), ...over });
const noJobs = { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: null }) };
const checks = (nodes) => nodes.filter((node) => node.props?.role === "checkbox").map((node) => node.props);
async function list(rows, world, over = {}) {
  const made = rig(rows, { session: world.session, clock: Date.now });
  await made.store.load("larkfield");
  const { page, opened } = screen(made.store, { session: () => world.session, viewer: () => viewer, goalsStore: noJobs, ...over });
  await page.settle(); await tick();
  return { ...made, page, opened };
}

test("a nudge goes to the job's agent, else the last to answer, else the last one mentioned", () => {
  const agents = myWorkAgentsIn({ members: [viewer, sam, ada, bo] }, agentProfiles);
  assert.deepEqual(agents.map((agent) => agent.name), ["Ada", "Bo"], "people are never nudged");
  const item = { thread: thread(), row: row("m", { sources: [] }), job: null };
  assert.equal(myWorkAgentFor({ ...item, job: { assigneeName: "bo" } }, agents, { wrote: [ada], named: [] }).name, "Bo");
  assert.equal(myWorkAgentFor({ ...item, job: { assigneeName: "Sam", lastResult: { agent: "Bo", at } } }, agents, { wrote: [ada], named: [] }).name, "Bo", "the one Jobs shows under Done by, not the person who owns it");
  assert.equal(myWorkAgentFor(item, agents, { wrote: [sam, ada], named: [bo] }).name, "Ada");
  assert.equal(myWorkAgentFor(item, agents, { wrote: [sam], named: [viewer, bo] }).name, "Bo");
  assert.equal(myWorkAgentFor(item, agents, { wrote: [sam], named: [] }), null);
  assert.equal(myWorkAgentFor({ ...item, job: { assigneeName: "Ada" } }, [{ pubkey: ada, name: "Ada" }, { pubkey: bo, name: "Ada" }], null), null, "two of one name");
  const known = { agents: [{ pubkey: ada, place: "here" }, { pubkey: bo, place: "elsewhere" }], running: [] };
  assert.deepEqual(myWorkAgentsIn({ members: [ada, bo] }, agentProfiles, known).map((agent) => agent.name), ["Bo"], "one stopped on this computer can't answer");
});

test("nothing with an open Review, or whose job is paused or done, can be pushed", () => {
  const item = { thread: thread(), row: row("m", { sources: [] }), job: { status: "active" } };
  assert.equal(myWorkPushable(item), true);
  assert.equal(myWorkPushable({ ...item, row: row("m", { sources: [source("review", "rv0/send")] }) }), false);
  for (const job of [{ status: "paused" }, { status: "done" }, { status: "active", waitingReviews: 1 }]) assert.equal(myWorkPushable({ ...item, job }), false, JSON.stringify(job));
  assert.equal(myWorkPushable({ ...item, asks: { status: "paused" } }), false);
  assert.equal(myWorkPushable({ ...item, thread: null }), false);
});

test("a message goes in the item's own thread and tells only the people it names", () => {
  assert.deepEqual(myWorkMessage(thread(), "Hi", [ada]).tags, [["h", "sales"], ["e", hex("a"), "", "reply"], ["p", ada]]);
  assert.deepEqual(myWorkMessage(thread("dm", "dm"), "Hi").tags, [["h", "dm"]], "a direct conversation has no thread");
  const people = [{ name: "Ada", pubkey: ada }, { name: "Ada Lane", pubkey: bo }, { name: "Sam", pubkey: sam }, { name: "Sam", pubkey: viewer }];
  assert.deepEqual(myWorkNamed("@ada lane, can you?", people), [bo], "the longest name wins");
  assert.deepEqual(myWorkNamed("mail x@ada or @adam", people), []);
  assert.deepEqual(myWorkNamed("@Sam?", people), [], "two people share it");
  assert.equal(myWorkAsk([{ pubkey: ada, name: "Ada" }, { pubkey: bo, name: "Bo" }, { pubkey: ada, name: "Ada" }]), "Nudge 2 agents (@Ada ×2, @Bo)?");
  assert.deepEqual([0, 5 * 60_000, 3 * 3600_000, 75 * 3600_000].map((ms) => myWorkShortAgo(now - ms, now)), ["now", "5m", "3h", "3d"]);
});

test("Push forward asks first, then posts one nudge in each thread picked, and nowhere else", async () => {
  const world = posting([said("1", ada, 1, "c"), said("2", bo, 2, "d"), said("3", sam, 3, "e")]);
  const { page } = await list([moving("one", "c"), moving("two", "d"), moving("people", "e"), row("wait", { title: "Thread wait", thread: thread(hex("8")) })], world);
  assert.deepEqual(checks(await page.settle()).map((box) => box["aria-label"]).sort(), ["Pick Thread one", "Pick Thread two"], "not the one with no agent, nor what waits on the person");
  for (const label of ["Pick Thread one", "Pick Thread two"]) checks(await page.settle()).find((box) => box["aria-label"] === label).onClick({ stopPropagation() {} });
  assert.match(await page.text(), /2 selected/);
  await page.click("Push forward →");
  assert.match(await page.text(), /Nudge 2 agents \(@(Ada, @Bo|Bo, @Ada)\)\?/);
  assert.equal(world.sent.length, 0, "nothing goes before Send");
  await page.click("Send"); await tick();
  assert.deepEqual(world.sent.map(({ kind, content, tags }) => [kind, content.split(" ")[0], tags.find((tag) => tag[0] === "e")[1], tags.find((tag) => tag[0] === "p")[1]]).sort(), [[9, "@Ada", hex("c"), ada], [9, "@Bo", hex("d"), bo]]);
  assert.match(world.sent[0].content, /Normal Black 4 Review rules still apply\.$/);
  assert.match(await page.text(), /Agent asked/);
  assert.equal(checks(await page.settle()).length, 0, "just nudged, so not offered again");
});

test("a nudge that fails says so on its row, and Retry sends that same one", async () => {
  const world = posting([said("1", ada, 1, "c")], { fails: 1 });
  const { page } = await list([moving("one", "c")], world);
  checks(await page.settle())[0].onClick({ stopPropagation() {} });
  await page.click("Push forward →"); await page.click("Send"); await tick();
  assert.match(await page.text(), /Not sent\. The relay is away/);
  assert.equal(checks(await page.settle()).length, 0, "a second one can't go while the first may still");
  await page.click("Retry"); await tick();
  assert.deepEqual(world.tries, ["m1", "m1"]); assert.equal(world.sent.length, 1);
  assert.match(await page.text(), /Agent asked/);
});

test("no more than 10 at a time, and what a filter hides isn't sent", async () => {
  const roots = [..."0123456789cd"], world = posting(roots.map((root, i) => event(`${root}1`.padEnd(64, "0"), ada, seconds + i, "On it", [["h", "sales"], ["e", hex(root), "", "reply"]])));
  const { page, store } = await list(roots.map((root) => moving(root, root)), world);
  for (let i = 0; i < roots.length; i += 1) { const box = checks(await page.settle()).find((one) => !one["aria-checked"] && !one.disabled); if (box) box.onClick({ stopPropagation() {} }); }
  assert.match(await page.text(), /10 selected[^]*Up to 10 at a time/);
  assert.equal(checks(await page.settle()).filter((box) => box.disabled).length, 2);
  store.stateOf("larkfield").view.filter = { status: "waiting", goal: "", job: "", sort: "newest" };
  assert.doesNotMatch(await page.text(), /selected/);
});

test("compact shows one line each, opens the detail in place, and is remembered", async () => {
  const kept = new Map(), was = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) } });
  try {
    const world = posting([said("1", ada, 1, "c")]);
    const { page, opened } = await list([moving("one", "c", { statusLine: "Quiet for a week" }), row("rev", { title: "Two to decide", thread: null, sources: [source("review", "rv0/a"), source("review", "rv1/b")] })], world);
    assert.match(await page.text(), /Quiet for a week/);
    await page.click("Compact view");
    const text = await page.text();
    assert.doesNotMatch(text, /Quiet for a week/); assert.match(text, /2 reviews/);
    await page.click("Show details for Thread one");
    assert.match(await page.text(), /Quiet for a week/); assert.deepEqual(opened, [], "the thread stays closed");
    assert.ok((await page.settle()).some((node) => node.props?.placeholder === "Quick reply to thread..."));
    assert.equal(kept.get("ai.black4.work-density"), "compact");
    await page.click("Detailed view");
    assert.equal(kept.get("ai.black4.work-density"), "detailed");
  } finally { if (was === undefined) delete globalThis.localStorage; else Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: was }); }
});

const linkUrl = (root) => `buzz://message?channel=sales&id=${hex(root)}`;
/** Three threads: one on a job, two on none, with the jobs Black 4 lists. */
async function linking({ channel: about = {}, ...over } = {}) {
  const channel = { id: "sales", name: "sales", channelType: "stream", visibility: "public", ...about };
  const jobs = { goals: [], unlinkedJobs: [job("open", { name: "Spring launch" }), job("other", { name: "Fall offer" }), job("over", { name: "Old one", status: "done" }), job("mine", { name: "Mine alone", private: true })] };
  const rows = [row("tied", { title: "Which price?", jobId: "open", thread: thread(hex("c")) }), row("one", { title: "First ask", thread: thread(hex("d")) }), row("two", { title: "Second ask", thread: thread(hex("e")) }),
    row("dm", { title: "Hello", thread: thread("dm", "dm") }), row("lost", { title: "Hidden job", jobId: "gone", thread: thread(hex("8")) })];
  const made = rig(rows, over); await made.store.load("larkfield");
  return { ...made, ...screen(made.store, { session: () => ({ ...buzz([]), channels: { list: () => ({ channels: [channel] }), get: () => channel } }), goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: jobs }) } }) };
}
const tickBox = async (page, label) => checks(await page.settle()).find((box) => box["aria-label"] === label).onClick({ stopPropagation() {} });

test("a title drops the names a message opens with", () => {
  assert.deepEqual(["@Rocha-Bot  @Neon take a look", "@Ada, which price?", "@Ada", "Ask @Ada", "mail a@b.example"].map(myWorkTitle), ["take a look", "which price?", "@Ada", "Ask @Ada", "mail a@b.example"]);
});

test("every thread says its job by name, in both views, or that it has none", async () => {
  const kept = new Map(), was = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) } });
  try {
    const { page } = await linking();
    for (const view of ["Compact view", "Detailed view"]) {
      const text = await page.text();
      assert.equal(text.split("Job: Spring launch").length - 1, 1, view); assert.equal(text.split("No job yet").length - 1, 2, "not a direct conversation, nor a job this person can't see");
      await page.click(view);
    }
  } finally { if (was === undefined) delete globalThis.localStorage; else Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: was }); }
});

test("threads with no job are picked and linked to one together, and only their links are sent", async () => {
  const { page, named, calls } = await linking();
  assert.deepEqual(checks(await page.settle()).map((box) => box["aria-label"]).sort(), ["Pick First ask", "Pick Second ask"]);
  await tickBox(page, "Pick First ask"); await tickBox(page, "Pick Second ask");
  await page.click("Link to job");
  assert.match(await page.text(), /Link 2 items to a job/);
  assert.equal(named("record_job_activity").length, 0, "nothing is saved before Link");
  await page.choose("Job to link", "Spring launch"); await page.click("Link"); await tick();
  assert.deepEqual(named("record_job_activity"), [{ standingWorkId: "open", threadUrl: linkUrl("d") }, { standingWorkId: "open", threadUrl: linkUrl("e") }]);
  assert.equal(calls.at(-1)[0], "get_my_work", "the list is read again");
  assert.doesNotMatch(await page.text(), /selected|Link 2 items/);
});

test("only a thread in a channel everyone can open is offered for linking", async () => {
  for (const about of [{ visibility: "private" }, { private: true }, { hidden: true }, { cached: true }, { metadataPending: true }, { metadataCached: true }, { channelType: "solo" }, { channelType: "dm" }, { visibility: undefined }]) {
    const { page } = await linking({ channel: about });
    assert.equal(checks(await page.settle()).length, 0, JSON.stringify(about)); assert.doesNotMatch(await page.text(), /Link to a job/, JSON.stringify(about));
  }
});

test("Cancel leaves nothing picked when linking began on one item, and keeps picks made by hand", async () => {
  const { page } = await linking();
  (await page.settle()).find((node) => node.props?.role === "menuitem" && JSON.stringify(node.props.children).includes("Link to a job")).props.onClick();
  assert.match(await page.text(), /Link 1 item to a job/);
  await page.click("Cancel"); assert.doesNotMatch(await page.text(), /1 selected|Link 1 item/);
  await tickBox(page, "Pick First ask"); await page.click("Link to job"); await page.click("Cancel");
  assert.match(await page.text(), /1 selected/);
});

test("a link Black 4 refuses says so and keeps the pick, and only open jobs anyone may see are offered", async () => {
  const { page, named } = await linking({ fail: { record_job_activity: new Error("You can't change this job") } });
  await tickBox(page, "Pick First ask"); await page.click("Link to job");
  assert.deepEqual(myWorkLinkJobs({ unlinkedJobs: [job("b", { name: "B" }), job("a", { name: "A" }), job("check"), job("d", { status: "done" }), job("p", { private: true }), job("own", { personal: true }), job("many", { shared: true })] }, "check").map((one) => one.id), ["a", "b"]);
  await page.choose("Job to link", "Fall offer"); await page.click("Link"); await tick();
  assert.equal(named("record_job_activity").length, 1);
  assert.match(await page.text(), /You can't change this job/); assert.match(await page.text(), /Link 1 item to a job/);
});

test("a reply or an ask goes from the list, a failed one keeps its words, and a Buzz that can't post offers neither", async () => {
  const world = posting([said("1", ada, 1, "c")], { fails: 1 });
  const { page } = await list([row("w", { title: "Pick a price", thread: thread(hex("c")) })], world);
  const press = async (label) => { const hit = (await page.settle()).find((node) => node.props?.role === "menuitem" && JSON.stringify(node.props.children).includes(label)); hit.props.onClick(); };
  const box = async () => (await page.settle()).find((node) => node.props?.placeholder === "Quick reply to thread...")?.props;
  assert.equal(await box(), undefined);
  await press("Reply from here");
  (await box()).onChange({ target: { value: "Go with 40, @Sam" } });
  await page.click("Send"); await tick();
  assert.match(await page.text(), /Not sent/); assert.equal((await box()).value, "Go with 40, @Sam");
  await page.click("Retry"); await tick();
  assert.deepEqual([world.sent.length, world.sent[0].content, world.sent[0].tags.at(-1)], [1, "Go with 40, @Sam", ["p", sam]]);
  assert.equal((await box()).value, "", "what was sent isn't left to send again");
  await page.click("Ask agent"); await page.choose("Agent to ask", "Bo"); await page.click("Ask Bo"); await tick();
  assert.match(world.sent[1].content, /^@Bo Please take the next safe step/); assert.deepEqual(world.sent[1].tags.at(-1), ["p", bo]);
  const old = posting([said("1", ada, 1, "c")]); delete old.session.outbox.send;
  const plainList = await list([moving("one", "c")], old);
  assert.equal(checks(await plainList.page.settle()).length, 0);
  assert.doesNotMatch(await plainList.page.text(), /Reply from here/);
});

test("nothing is posted after the person moves to another community", async () => {
  const world = posting([said("1", ada, 1, "c")]);
  let here = { session: world.session, origin };
  const { page } = await list([moving("one", "c")], world, { here: () => here });
  checks(await page.settle())[0].onClick({ stopPropagation() {} });
  await page.click("Push forward →");
  here = { session: world.session, origin: "wss://brook.example" };
  await page.click("Send"); await tick();
  assert.equal(world.sent.length, 0); assert.match(await page.text(), /Open this thread's Buzz community first/);
});

test("a nudge Buzz is still sending can't be dropped and sent again beside itself", async () => {
  const world = posting([said("1", ada, 1, "c")], { stuck: true });
  const { page, store } = await list([moving("one", "c")], world);
  checks(await page.settle())[0].onClick({ stopPropagation() {} });
  await page.click("Push forward →"); await page.click("Send"); await tick(40);
  assert.match(await page.text(), /Not sent\. Still waiting/);
  await page.click("Dismiss"); await tick(40);
  assert.match(await page.text(), /still trying to send it/); assert.equal(checks(await page.settle()).length, 0);
  // After a restart Work has forgotten it, but Buzz hasn't: another isn't sent, and the first can be tried again.
  store.stateOf("larkfield").posts.clear(); world.settle("m1", "failed"); world.stuck = false;
  checks(await page.settle())[0].onClick({ stopPropagation() {} });
  await page.click("Push forward →"); await page.click("Send"); await tick(40);
  assert.match(await page.text(), /An earlier message to this thread hasn't gone through/);
  await page.click("Retry"); await tick(40);
  assert.deepEqual(world.sent.map((one) => one.id), ["m1"]); assert.deepEqual(world.held(), []);
});

test("Dismiss finds a nudge that did arrive, and really drops one that didn't", async () => {
  for (const [arrived, says, sends] of [[true, /Agent asked/, 1], [false, /Thread one/, 0]]) {
    const world = posting([said("1", ada, 1, "c")], { fails: 1 });
    const { page } = await list([moving("one", "c")], world);
    checks(await page.settle())[0].onClick({ stopPropagation() {} });
    await page.click("Push forward →"); await page.click("Send"); await tick();
    if (arrived) world.settle("m1", "seen");
    await page.click("Dismiss"); await tick();
    assert.match(await page.text(), says); assert.equal(world.sent.length, sends); assert.deepEqual(world.held(), []);
    assert.equal(checks(await page.settle()).length, arrived ? 0 : 1);
  }
});

test("a thread the person just wrote in isn't offered for a nudge", async () => {
  const fresh = Math.floor(Date.now() / 1000) - 60, world = posting([said("1", ada, 1, "c"), event(hex("9"), viewer, fresh, "@Ada carry on", [["h", "sales"], ["e", hex("c"), "", "reply"], ["p", ada]])]);
  const { page, follow, run } = await list([moving("one", "c")], world);
  follow(); await run();
  assert.equal(checks(await page.settle()).length, 0);
});

test("two rows on one thread never both send to it, whichever business or sign-in they are drawn for", async () => {
  const world = posting([]), here = () => ({ session: world.session, origin }), message = { kind: "push", thread: thread(hex("c")), text: "@Ada carry on", people: [ada] };
  // Both ask Buzz for an earlier message before either has sent.
  const first = rig([], { session: world.session }).store, second = rig([], { session: world.session }).store;
  const results = await Promise.all([first.post("larkfield", ["one"], message, here), first.post("larkfield", ["two"], message, here), second.post("brook", ["three"], message, here)]);
  assert.deepEqual(results, [true, false, false]); assert.equal(world.sent.length, 1);
  assert.match(first.stateOf("larkfield").posts.get("two").error, /still being sent/);
  assert.equal(await first.post("larkfield", ["four"], { ...message, thread: thread(hex("d")) }, here), true, "another thread doesn't wait, and nothing is left locked");
  assert.equal(await second.retryPost("brook", "three", here), true);
});

test("a message isn't dropped while another row is sending to its thread", async () => {
  const world = posting([], { fails: 1 }), here = () => ({ session: world.session, origin }), { store } = rig([], { session: world.session }), message = { kind: "push", thread: thread(hex("c")), text: "@Ada carry on", people: [ada] };
  assert.equal(await store.post("larkfield", ["one"], message, here), false);
  const retry = store.retryPost("larkfield", "one", here);
  store.stateOf("larkfield").posts.set("two", { ...message, ids: ["two"], eventId: "m1", state: "failed" });
  await store.dropPost("larkfield", "two", here);
  assert.match(store.stateOf("larkfield").posts.get("two").error, /still being sent/);
  assert.equal(await retry, true); assert.equal(world.sent.length, 1);
});

test("two jobs in one thread are asked about and sent as one message", async () => {
  const world = posting([said("1", ada, 1, "c")]), link = `buzz://message?channel=sales&id=${hex("c")}`;
  const goalsStore = { ...noJobs, goals: () => ({ data: { unlinkedJobs: [job("left", { sourceThreadUrl: link }), job("right", { sourceThreadUrl: link })] } }) };
  const { page } = await list([], world, { goalsStore, originOf: () => origin });
  for (const name of ["Pick Job left", "Pick Job right"]) checks(await page.settle()).find((box) => box["aria-label"] === name).onClick({ stopPropagation() {} });
  assert.match(await page.text(), /2 selected/);
  await page.click("Push forward →");
  assert.match(await page.text(), /Nudge 1 agent \(@Ada\)\?/);
  await page.click("Send"); await tick();
  assert.equal(world.sent.length, 1);
});

test("an agent in a direct conversation is found when Buzz lists its people as participants", () => {
  assert.deepEqual(myWorkAgentsIn({ participants: [ada, sam] }, agentProfiles).map((agent) => agent.name), ["Ada"]);
  assert.deepEqual(myWorkAgentsIn({ members: [viewer, ada], participants: [ada] }, agentProfiles).map((agent) => agent.name), ["Ada"], "once");
});

// ---- The person's own tools ----
const toolRig = async (over = {}) => {
  const made = rig([], over);
  await made.store.load("larkfield");
  return { ...made, page: screen(made.store).page };
};

test("turning on a tool makes one private job of the person's own, and the next tool uses the same one", async () => {
  const { store, named, page } = await toolRig({ made: { job: { id: "sw_check" } } });
  await page.click("Work settings");
  assert.match(await page.text(), /only you see them in Work/);
  await toggle(page, "Slack"); await toggle(page, "Gmail");
  const [made, ...others] = named("create_standing_work");
  assert.deepEqual(others, []);
  assert.deepEqual([made.private, made.sendTo, made.approval, made.businessIds, made.schedule], [true, ["me"], "review", ["larkfield"], undefined]);
  assert.match(made.instructions, /Never send, reply/);
  assert.ok(made.instructions.length <= 8000);
  assert.deepEqual(named("save_my_work_settings").map((args) => args.settings), [{ pulse: { tools: ["slack"], everyMinutes: 60 }, runner: { jobId: "sw_check" } }, { pulse: { tools: ["slack", "gmail"], everyMinutes: 60 } }]);
  assert.match(await page.text(), /Not checked yet/);
  await toggle(page, "Slack");
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { pulse: { tools: ["gmail"], everyMinutes: 60 } });
  assert.equal(store.settingsOf(store.stateOf("larkfield")).runner.jobId, "sw_check");
});

test("a tool stays off when its job can't be made, and a save that fails doesn't make a second job", async () => {
  const fail = { create_standing_work: new Error("Black 4 is away") }, { named, page } = await toolRig({ fail, made: { job: { id: "sw_check" } } });
  await page.click("Work settings"); await toggle(page, "Slack");
  assert.equal(named("save_my_work_settings").length, 0);
  assert.match(await page.text(), /That didn't save[^]*Black 4 is away/);
  delete fail.create_standing_work; fail.save_my_work_settings = new Error("Black 4 is away");
  await toggle(page, "Slack");
  delete fail.save_my_work_settings;
  await toggle(page, "Slack");
  assert.equal(named("create_standing_work").length, 2, "the refused one, then one that every later try uses");
  assert.deepEqual(named("save_my_work_settings").at(-1).settings.runner, { jobId: "sw_check" });
});

test("Settings says how the last check went, as Black 4 lists it with the goals", () => {
  const checked = (over) => myWorkChecked(job("check", over)), last = (state) => ({ lastResult: { state, at: old, runId: "run_1" } });
  assert.match(checked({ lastResult: null }), /^Not checked yet/);
  for (const state of ["done", "no_action"]) assert.match(checked(last(state)), /^Last checked .+\. Checks run only while/, state);
  assert.match(checked(last("failed")), /didn't finish/);
  assert.equal(checked(last("running")), "Checking now.");
  assert.match(checked({ ...last("done"), status: "done" }), /was stopped/);
});

test("a check job that was stopped is replaced when a tool is turned on again", async () => {
  const made = { job: { id: "sw_new" } }, stopped = { ...noJobs, goals: () => ({ data: { unlinkedJobs: [job("sw_old", { status: "done" })] } }) };
  const { store, named } = rig([], { made }); await store.load("larkfield");
  await store.actions("larkfield").settings({ runner: { jobId: "sw_old" }, pulse: { tools: ["gmail"], everyMinutes: 60 } });
  const { page } = screen(store, { goalsStore: stopped });
  await page.click("Work settings");
  assert.match(await page.text(), /was stopped/);
  await toggle(page, "Slack");
  assert.equal(named("create_standing_work").length, 1);
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { pulse: { tools: ["gmail", "slack"], everyMinutes: 60 }, runner: { jobId: "sw_new" } });
});

test("an item from a tool isn't said to be missing a thread", async () => {
  const { store } = rig([row("s", { title: "Sample order", thread: null, sources: [source("slack", "c1", { private: true, url: "https://example.com/c1" })] })]); await store.load("larkfield");
  const text = await screen(store).page.text();
  assert.match(text, /Slack/); assert.doesNotMatch(text, /No thread yet/);
});

test("the job that checks tools is never on the list it feeds", () => {
  const jobs = { unlinkedJobs: [job("check", { health: "failed" }), job("quiet")] };
  assert.deepEqual(myWorkGroups({ rows: [], data: jobs, now, runner: "check" }).moving.map((item) => item.id), ["job:quiet"]);
});

test("an agent's answer shows on a job that has no row of its own", async () => {
  const link = `buzz://message?channel=sales&id=${hex("c")}`, events = [said("1", ada, 1, "c")], world = posting(events);
  const made = rig([], { session: world.session, clock: Date.now });
  await made.store.load("larkfield");
  const { page } = screen(made.store, { session: () => world.session, viewer: () => viewer, goalsStore: { ...noJobs, goals: () => ({ data: { unlinkedJobs: [job("alone", { sourceThreadUrl: link })] } }) } });
  made.follow(); await made.run();
  await page.settle(); await tick(); await made.run();
  assert.match(await page.text(), /Ada: Working on it/);
  checks(await page.settle())[0].onClick({ stopPropagation() {} });
  await page.click("Push forward →"); await page.click("Send"); await tick(); await made.run();
  assert.match(await page.text(), /Agent asked/);
  events.push(event(hex("9"), ada, Math.floor(Date.now() / 1000) + 5, "Nudge received", [["h", "sales"], ["e", hex("c"), "", "reply"]]));
  made.poke(); await made.run();
  const text = await page.text();
  assert.match(text, /Ada: Nudge received/); assert.doesNotMatch(text, /Agent asked/);
});

test("prioritizing makes the same private job, keeps the goal order on screen, and saves how often", async () => {
  const { store, named } = rig([row("r", { impact: "high", impactReason: "Holds up the spring launch" })], { made: { job: { id: "sw_check" } } }); await store.load("larkfield");
  const { page } = screen(store);
  assert.match(await page.text(), /High impact/);
  await page.click("Work settings");
  assert.doesNotMatch(await page.text(), /How often/);
  await toggle(page, "Prioritize Work automatically");
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { prioritize: { on: true, cadence: "morning" }, goalOrder: ["goals/growth.md"], runner: { jobId: "sw_check" } });
  await page.choose("How often to prioritize", "Twice a day"); await tick();
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { prioritize: { on: true, cadence: "twice_daily" } });
  await toggle(page, "Gmail");
  assert.equal(named("create_standing_work").length, 1, "one job does both");
  await toggle(page, "Prioritize Work automatically");
  assert.deepEqual(named("save_my_work_settings").at(-1).settings, { prioritize: { on: false, cadence: "twice_daily" } });
});

test("within a goal, what the person's own run judged comes before the rest, and pins stay", () => {
  const goals = { goals: [{ path: "g/a", title: "A", jobs: [] }] }, of = (id, over) => row(id, { thread: thread(id.padEnd(64, "0")), goalPath: "g/a", ...over });
  const groups = myWorkGroups({ rows: [of("low", { impact: "low", sources: [source("review", "rv/x")] }), of("plain"), of("high", { impact: "high" }), of("pin", { pin: 0, impact: "low" })], data: goals, now });
  const sorted = myWorkSort(groups, "impact", () => 1, goals.goals);
  assert.deepEqual([sorted.waiting, sorted.pinned].map((list) => list.map((item) => item.id)), [["high", "plain", "low"], ["pin"]]);
});

// ---- Phase 1: one row per conversation, Older, where it came from, From and Urgent ----
const days = (n) => new Date(Date.parse(at) - n * 86_400_000).toISOString();

test("a reply is read as the thread it is in, so one conversation is one row", () => {
  assert.equal(myWorkRootOf(event(hex("2"), hex("b"), seconds, "Yes", [["h", "sales"], ["e", hex("a"), "", "root"], ["e", hex("3"), "", "reply"]])), hex("a"));
  assert.equal(myWorkRootOf(event(hex("2"), hex("b"), seconds, "Yes", [["h", "sales"], ["e", hex("a"), "", "reply"]])), hex("a"), "one message it answers is its thread");
  assert.equal(myWorkRootOf(event(hex("a"), hex("b"), seconds, "Spring prices", [["h", "sales"]])), null);
  assert.equal(myWorkRootOf(event(hex("2"), hex("b"), seconds, "See this", [["h", "sales"], ["e", hex("a"), "", "reply"], ["e", hex("9"), "", "mention"]])), hex("a"), "a quoted message isn't the thread");
  const newer = myWorkJoin([row("split", { thread: thread(hex("2")), sources: [source("mention", hex("2"))] }),
    row("real", { title: "Spring prices", statusLine: "Waiting on the supplier", impact: "high", proactive: true, sources: [source("mention", hex("1"), { at: days(2) })] })], new Map([[`sales:${hex("2")}`, hex("a")]]));
  assert.deepEqual(newer.map((one) => [one.id, one.title, one.statusLine, one.impact, one.proactive, one.joined]), [["real", "Spring prices", "Waiting on the supplier", "high", true, ["real", "split"]]],
    "the thread's own row is kept, with what it knew, even when the reply's row is newer");
  const roots = new Map([[`sales:${hex("2")}`, hex("a")]]);
  const joined = myWorkJoin([row("real", { sources: [source("mention", hex("1"))] }), row("split", { thread: thread(hex("2")), jobId: "job1", sources: [source("mention", hex("2"), { at: days(1) })] })], roots);
  assert.deepEqual(joined.map((one) => [one.id, one.thread.rootId, one.joined ?? null, one.sources.map((src) => src.ref), one.jobId]), [["real", hex("a"), ["real", "split"], [hex("1"), hex("2")], "job1"]]);
  assert.deepEqual(myWorkMentions({ items: [inboxItem({ rootId: undefined, messageId: hex("2"), messages: [{ id: hex("2"), createdAt: seconds, mentioned: true }] })] }, { origin, viewer, roots }).map((item) => item.thread.rootId), [hex("a")],
    "a new mention goes on the thread, not the reply");
});

test("Work learns a reply's thread when it reads it, and Done clears every row that stood for it", async () => {
  const events = [event(hex("a"), hex("b"), seconds - 60, "Spring prices", [["h", "sales"]]), event(hex("2"), hex("b"), seconds, "@Alex yes, the lower one", [["h", "sales"], ["e", hex("a"), "", "reply"]])];
  const rows = [row("real", { thread: thread(hex("a")), sources: [source("mention", hex("1"))] }), row("split", { thread: thread(hex("2")), sources: [source("mention", hex("2"))] })];
  const { store, named, run, follow, poke } = rig(rows, { session: { ...buzz(events), unread: { inbox: () => ({ items: [] }) } } });
  follow(); await run(); await tick(); poke(); await run(); await tick();
  const state = store.stateOf("larkfield");
  assert.equal(state.roots.get(`sales:${hex("2")}`), hex("a"));
  assert.deepEqual(store.rowsOf(state).map((one) => one.id), ["real"]);
  assert.equal(state.words.get(`sales:${hex("2")}`)?.title ?? "", "", "the reply's words never become a title");
  const { page } = screen(store);
  const text = await page.text();
  assert.equal(text.match(/Spring prices/g)?.length ?? 0, 1);
  await page.click("Mark Spring prices done"); await tick();
  assert.deepEqual(named("change_my_work").map((args) => args.change), [{ action: "done", id: "real" }, { action: "done", id: "split" }]);
  assert.match(await page.text(), /“Spring prices” is done/);
  await page.click("Undo"); await tick();
  assert.deepEqual(named("change_my_work").slice(2).map((args) => args.change), [{ action: "undo", id: "real" }, { action: "undo", id: "split" }]);
});

test("Done on a joined row that Black 4 refuses says why and puts the rows back", async () => {
  const roots = [[`sales:${hex("2")}`, hex("a")]];
  const rows = [row("real", { title: "Spring prices", thread: thread(hex("a")) }), row("split", { thread: thread(hex("2")), sources: [source("mention", hex("2"))] })];
  const { store } = rig(rows, { fail: { change_my_work: new Error("Black 4 is away") } }); await store.load("larkfield");
  for (const [key, root] of roots) store.stateOf("larkfield").roots.set(key, root);
  const { page } = screen(store);
  await page.click("Mark Spring prices done"); await tick();
  assert.match(await page.text(), /Black 4 is away/);
  assert.equal(store.stateOf("larkfield").list.rows.length, 2);
});

test("what has been quiet for a week folds under Older, unless it's urgent or a person asked a question", async () => {
  const old = days(9), item = (over = {}) => ({ row: row("x"), job: null, asks: null, goals: [], ...over });
  const stamp = Date.parse(old), clock = Date.parse(at);
  assert.equal(myWorkOlder(item(), stamp, { now: clock }), true);
  assert.equal(myWorkOlder(item(), Date.parse(days(2)), { now: clock }), false);
  assert.equal(myWorkOlder(item(), stamp, { now: clock, asked: true }), false);
  assert.equal(myWorkOlder(item({ row: row("x", { sources: [source("review", "rv0/send", { at: old })] }) }), stamp, { now: clock }), false, "a Review to decide is urgent");
  assert.equal(myWorkUrgent(item({ job: job("j", { dueAt: days(-1) }) }), clock), true, "due tomorrow");
  assert.equal(myWorkUrgent(item({ job: job("j", { dueAt: days(-10) }) }), clock), false);
  const rows = [row("new", { title: "Asked today", thread: thread(hex("c")) }), row("old", { title: "Asked last month", thread: thread(hex("d")), sources: [source("mention", hex("5"), { at: old })] }),
    row("rv", { title: "Decide the offer", thread: thread(hex("e")), sources: [source("review", "rv1/send", { at: old })] })];
  const { store } = rig(rows); await store.load("larkfield");
  const { page } = screen(store);
  const text = await page.text();
  assert.match(text, /Older \(1\)/);
  assert.doesNotMatch(text, /Asked last month/, "Older starts closed");
  assert.ok(text.indexOf("Decide the offer") < text.indexOf("Asked today"), "urgent comes first in Waiting on you");
  assert.match(text, /Urgent/);
  await page.expand("Older"); assert.match(await page.text(), /Asked last month/);
});

test("each row says where it came from, opens it there, and From narrows by person, agent or source", async () => {
  const urls = [];
  const rows = [row("buzz", { title: "Spring prices", thread: thread(hex("c")) }),
    row("slack", { title: "Invoice question", thread: null, sources: [source("slack", "C1/1", { url: "https://acme.slack.com/archives/C1/p1" })] })];
  const { store } = rig(rows); await store.load("larkfield");
  const { page } = screen(store, { openExternal: (url) => urls.push(url) });
  const text = await page.text();
  assert.match(text, /#sales/); assert.match(text, /Slack/);
  await page.choose("From", "Slack");
  const only = await page.text();
  assert.match(only, /Invoice question/); assert.doesNotMatch(only, /Spring prices/);
  await page.choose("From", "#sales");
  assert.doesNotMatch(await page.text(), /Invoice question/);
});

test("customers don't see unfinished pinned daily choices, and roles without access.run see Work read-only", async () => {
  const pinnedRow = row("p", { title: "Spring prices", pin: 0, pinnedMode: "next_step" });

  // Customer Viewer: access.run is false (no work:request) and not staff
  const viewerRig = rig([pinnedRow]);
  await viewerRig.store.load("larkfield");
  const viewerView = screen(viewerRig.store, { staff: false, access: { staff: false, manage: false, run: false, email: "pat@larkfield.example" }, session: () => withChannels }).page;
  const viewerListText = await viewerView.text();
  assert.match(viewerListText, /Spring prices/);
  assert.doesNotMatch(viewerListText, /Daily check-in|Auto next step/);
  const viewerNodes = await viewerView.settle();
  const viewerLabels = viewerNodes.map((n) => n.props?.["aria-label"]).filter(Boolean);
  assert.ok(!viewerLabels.includes("Mark Spring prices done"), "Tick button hidden without access.run");
  assert.ok(!viewerLabels.includes("Work settings"), "Work settings button hidden without access.run");
  const viewerMenus = viewerNodes.filter((n) => n.props?.role === "menuitem").map((n) => JSON.stringify(n.props.children));
  assert.ok(!viewerMenus.some((m) => /Unpin|Pin|Move up|Move down|Mark done|Link to a job|Switch to daily check-in|Switch to auto next step/.test(m)), "save menu items hidden without access.run");
  await viewerView.click("Compact view"); await tick();
  assert.doesNotMatch(await viewerView.text(), /\bDaily\b|\bAuto\b/);

  // Customer Member: access.run is true (has work:request), not staff
  const memberRig = rig([pinnedRow]);
  await memberRig.store.load("larkfield");
  const memberView = screen(memberRig.store, { staff: false, access: { staff: false, manage: false, run: true, email: "pat@larkfield.example" }, session: () => withChannels }).page;
  assert.doesNotMatch(await memberView.text(), /Daily check-in|Auto next step/);
  const memberNodes = await memberView.settle();
  const memberLabels = memberNodes.map((n) => n.props?.["aria-label"]).filter(Boolean);
  assert.ok(memberLabels.includes("Mark Spring prices done"), "Member keeps Tick button");
  assert.ok(memberLabels.includes("Work settings"), "Member keeps Work settings button");
  const memberMenus = memberNodes.filter((n) => n.props?.role === "menuitem").map((n) => JSON.stringify(n.props.children));
  assert.ok(memberMenus.some((m) => m.includes("Unpin")), "Member keeps Unpin");
  assert.ok(memberMenus.some((m) => m.includes("Move up")), "Member keeps Move up");
  assert.ok(memberMenus.some((m) => m.includes("Move down")), "Member keeps Move down");
  assert.ok(memberMenus.some((m) => m.includes("Mark done")), "Member keeps Mark done");
  assert.ok(!memberMenus.some((m) => m.includes("Switch to daily check-in") || m.includes("Switch to auto next step")), "pinned daily switch stays staff-only");
  await memberView.click("Work settings"); await tick();
  const memberSettingsNodes = await memberView.settle();
  const memberSettingsText = await memberView.text();
  assert.match(memberSettingsText, /Your own tools/);
  assert.match(memberSettingsText, /Prioritize Work automatically/);
  assert.match(memberSettingsText, /Clear items by themselves/);
  assert.ok(memberSettingsNodes.some((n) => n.props?.role === "switch" && n.props["aria-label"] === "Clear items by themselves"), "Member keeps Clearing switch");
  assert.doesNotMatch(memberSettingsText, /Pinned threads and jobs|The daily run isn't built yet/);
});

test("Link to a job offers only jobs jobMayRecord allows, and hides when none qualify", async () => {
  const memberAccess = { staff: false, manage: false, run: true, email: "pat@larkfield.example" };
  const adminAccess = { staff: false, manage: true, run: true, email: "pat@larkfield.example" };
  const viewerAccess = { staff: false, manage: false, run: false, email: "pat@larkfield.example" };
  const mixedJobs = { unlinkedJobs: [
    job("proj", { name: "Launch checklist", kind: "project" }),
    job("rec", { name: "Weekly check", kind: "recurring" }),
    job("shared", { name: "All-store check", kind: "project", shared: true }),
  ] };
  assert.deepEqual(myWorkLinkJobs(mixedJobs, null, { businessId: "larkfield", access: memberAccess }).map((j) => j.id), ["proj"]);
  assert.deepEqual(myWorkLinkJobs(mixedJobs, null, { businessId: "larkfield", access: adminAccess }).map((j) => j.id), ["proj", "rec"]);
  assert.deepEqual(myWorkLinkJobs(mixedJobs, null, { businessId: "larkfield", access: viewerAccess }).map((j) => j.id), []);

  // When a business has only a company repeating job, a Member sees no "Link to a job" action at all.
  const onlyRepeating = { unlinkedJobs: [job("rec", { name: "Weekly check", kind: "recurring" })] };
  const publicSession = { ...withChannels, channels: { list: () => ({ channels: [{ id: "sales", name: "sales", channelType: "stream", visibility: "public" }] }), get: () => ({ id: "sales", name: "sales", channelType: "stream", visibility: "public" }) } };
  const untiedRow = row("u", { title: "Question in sales", thread: thread(hex("e")) });

  const memberRig = rig([untiedRow]);
  await memberRig.store.load("larkfield");
  const memberPage = screen(memberRig.store, {
    staff: false, access: memberAccess, session: () => publicSession,
    goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: onlyRepeating }) },
  }).page;
  const memberMenus = (await memberPage.settle()).filter((n) => n.props?.role === "menuitem").map((n) => JSON.stringify(n.props.children));
  assert.ok(!memberMenus.some((m) => m.includes("Link to a job")), "Member sees no Link to a job when only repeating company jobs exist");

  // An Admin at the same business still sees "Link to a job" for that repeating job.
  const adminRig = rig([untiedRow]);
  await adminRig.store.load("larkfield");
  const adminPage = screen(adminRig.store, {
    staff: false, access: adminAccess, session: () => publicSession,
    goalsStore: { loadGoals: async () => {}, subscribe: () => () => {}, goals: () => ({ data: onlyRepeating }) },
  }).page;
  const adminMenus = (await adminPage.settle()).filter((n) => n.props?.role === "menuitem").map((n) => JSON.stringify(n.props.children));
  assert.ok(adminMenus.some((m) => m.includes("Link to a job")), "Admin sees Link to a job for a company repeating job");
});

test("when a person is Viewer at one company and Member at another, Viewer stays read-only and never calls sync_my_work while Member keeps everything", async () => {
  const viewerPerms = ["business:view", "data:view", "workspace:view", "reviews:view"];
  const memberPerms = ["business:view", "context:edit", "connections:view", "data:view", "work:request", "reviews:view", "reviews:approve-own", "reviews:publish"];
  const person = {
    kind: "customer",
    email: "pat@harbor.example",
    businesses: [
      { businessId: "harbor", permissions: viewerPerms },
      { businessId: "meadow", permissions: memberPerms },
    ],
    screens: {
      harbor: { views: ["work", "jobs"], can: viewerPerms },
      meadow: { views: ["work", "jobs"], can: memberPerms },
    },
  };
  assert.equal(jobsAccess(person, "harbor").run, false);
  assert.equal(jobsAccess(person, "meadow").run, true);
  const twoGoals = { goals: [{ id: "g1", path: "goals/growth.md", title: "Growth", jobs: [] }, { id: "g2", path: "goals/retention.md", title: "Retention", jobs: [] }], unlinkedJobs: [] };

  // 1. Direct feed check: canSync() === false never calls sync_my_work (for mentions or answered threads), while still loading rows and reading live thread words.
  const events = [
    event(hex("a"), hex("b"), seconds - 60, "Harbor question", [["h", "sales"]]),
    event(hex("2"), hex("b"), seconds + 5, "Status?", inThread),
    event(hex("3"), viewer, seconds + 60, "Answered", inThread),
  ];
  const noSyncRig = rig([row("r")], { session: buzz(events) });
  const offNoSync = noSyncRig.store.follow("harbor", {
    buzz: () => ({ session: buzz(events), origin, viewer }),
    queue: () => null,
    pings: () => true,
    canSync: () => jobsAccess(person, "harbor").run,
    watch: () => [],
  });
  await noSyncRig.run();
  assert.equal(noSyncRig.named("get_my_work").length, 1, "Viewer still reads get_my_work");
  assert.equal(noSyncRig.named("sync_my_work").length, 0, "Viewer never calls sync_my_work");
  assert.equal([...noSyncRig.store.stateOf("harbor").words.values()][0]?.title, "Harbor question", "Viewer still reads live thread titles");
  offNoSync();

  // 2. Full installWorkspace check opening Harbor (Viewer) then Meadow (Member) for the same signed-in person.
  const businesses = [
    { businessId: "harbor", status: "active", name: "Harbor Goods", buzzCommunity: { communityId: "relay:wss://harbor.example" } },
    { businessId: "meadow", status: "active", name: "Meadow Studio", buzzCommunity: { communityId: "relay:wss://meadow.example" } },
  ];
  const openAs = async (bizId, { openSettings = false } = {}) => {
    let page, scope;
    const called = [];
    const bizOrigin = `wss://${bizId}.example`;
    const liveSession = { ...withChannels, unread: { inbox: () => ({ items: [inboxItem()] }), subscribeInbox: () => () => {} } };
    const view = drawn((React) => {
      const ctx = { react: React, effect() {}, relay: { snapshot: () => ({ origin: bizOrigin, viewer, session: liveSession }), subscribe: () => () => {} }, reflect: { get: () => undefined },
        pages: { register(p) { page = p; } }, panels: { register() {} } };
      scope = installWorkspace(ctx, { list: () => businesses, account: () => person, listen: () => () => {}, lookup: () => undefined,
        sections: { registerCard() {} },
        call: async (name) => {
          called.push(name);
          if (name.endsWith("_my_work")) return { rows: [row("p", { title: `${bizId} priority`, pin: 0, pinnedMode: "next_step", thread: { communityOrigin: bizOrigin, channelId: "sales", rootId: hex("a") } })], more: false, settings };
          if (name === "get_goals_and_jobs") return twoGoals;
          return { businesses };
        } });
      return () => page.component({ route: { params: { tab: "work", business: bizId } } });
    }, {});
    // Wait past the 1500ms myWork settle timer so any scheduled sync_my_work runs.
    await new Promise((done) => setTimeout(done, 1700));
    await tick();
    const listNodes = await view.settle();
    const listText = await view.text();
    let settingsNodes = [], settingsText = "";
    if (openSettings) {
      await view.click("Work settings"); await tick();
      settingsNodes = await view.settle();
      settingsText = await view.text();
    }
    scope?.dispose?.();
    return { called, listNodes, listText, settingsNodes, settingsText };
  };

  const harbor = await openAs("harbor");
  assert.ok(harbor.called.includes("get_my_work"), "Harbor (Viewer) reads Work");
  assert.ok(!harbor.called.includes("sync_my_work"), "Harbor (Viewer) never calls sync_my_work");
  assert.ok(!harbor.listNodes.some((n) => n.props?.["aria-label"] === "Mark harbor priority done"), "Harbor (Viewer) hides Tick");
  assert.ok(!harbor.listNodes.some((n) => n.props?.["aria-label"] === "Work settings"), "Harbor (Viewer) hides Work settings button");
  assert.ok(!harbor.listNodes.some((n) => n.props?.role === "menuitem" && /Unpin|Move up|Move down|Mark done/.test(JSON.stringify(n.props.children))), "Harbor (Viewer) hides Unpin/Move/Done");

  const meadow = await openAs("meadow", { openSettings: true });
  assert.ok(meadow.called.includes("sync_my_work"), "Meadow (Member) calls sync_my_work on unread mentions");
  assert.ok(meadow.listNodes.some((n) => n.props?.["aria-label"] === "Mark meadow priority done"), "Meadow (Member) keeps Tick");
  assert.ok(meadow.listNodes.some((n) => n.props?.["aria-label"] === "Work settings"), "Meadow (Member) keeps Work settings button");
  const meadowMenus = meadow.listNodes.filter((n) => n.props?.role === "menuitem").map((n) => JSON.stringify(n.props.children));
  assert.ok(meadowMenus.some((m) => m.includes("Unpin")), "Meadow (Member) keeps Unpin");
  assert.ok(meadowMenus.some((m) => m.includes("Move up")), "Meadow (Member) keeps Move up");
  assert.ok(meadowMenus.some((m) => m.includes("Move down")), "Meadow (Member) keeps Move down");
  assert.ok(meadowMenus.some((m) => m.includes("Mark done")), "Meadow (Member) keeps Mark done");
  assert.ok(meadow.settingsNodes.some((n) => n.props?.role === "switch" && n.props["aria-label"] === "Clear items by themselves"), "Meadow (Member) keeps Clearing switch");
  assert.ok(meadow.settingsNodes.some((n) => n.props?.role === "switch" && n.props["aria-label"] === "Slack"), "Meadow (Member) keeps Your own tools switches");
  assert.ok(meadow.settingsNodes.some((n) => n.props?.role === "switch" && n.props["aria-label"] === "Prioritize Work automatically"), "Meadow (Member) keeps Priorities switch");
  assert.ok(meadow.settingsNodes.some((n) => n.props?.["aria-label"] === "Move Growth up"), "Meadow (Member) keeps Goal order buttons");
});

test("workspace wires staff and work:request permissions into Work for customer roles", async () => {
  const biz = { businessId: "larkfield", status: "active", name: "Larkfield", buzzCommunity: { communityId: "relay:wss://larkfield.example" } };
  const openWork = async (can, { openSettings = false } = {}) => {
    let page;
    const person = { kind: "customer", email: "pat@larkfield.example", businesses: [{ businessId: "larkfield", permissions: can }], screens: { larkfield: { views: ["work", "jobs"], can } } };
    const view = drawn((React) => {
      const ctx = { react: React, effect() {}, relay: { snapshot: () => ({ origin, viewer, session: buzz([]) }), subscribe: () => () => {} }, reflect: { get: () => undefined },
        pages: { register(p) { page = p; } }, panels: { register() {} } };
      installWorkspace(ctx, { list: () => [biz], account: () => person, listen: () => () => {}, lookup: () => undefined,
        sections: { registerCard() {} },
        call: async (name) => name.endsWith("_my_work")
          ? { rows: [row("p", { title: "Spring prices", pin: 0, pinnedMode: "next_step" })], more: false, settings }
          : name === "get_goals_and_jobs" ? data : { businesses: [biz] } });
      return () => page.component({ route: { params: { tab: "work", business: "larkfield" } } });
    }, {});
    const listNodes = await view.settle();
    const listText = await view.text();
    let settingsText = "";
    if (openSettings) {
      await view.click("Work settings"); await tick();
      settingsText = await view.text();
    }
    return { listNodes, listText, settingsText };
  };

  const viewerOut = await openWork(["business:view"]);
  assert.doesNotMatch(viewerOut.listText, /Daily check-in|Auto next step/);
  assert.ok(!viewerOut.listNodes.some((n) => n.props?.["aria-label"] === "Work settings"), "Viewer has no Work settings button");

  const adminOut = await openWork(["business:view", "work:request"], { openSettings: true });
  assert.doesNotMatch(adminOut.listText, /Daily check-in|Auto next step/);
  assert.match(adminOut.settingsText, /Your own tools/);
  assert.match(adminOut.settingsText, /Prioritize Work automatically/);
  assert.match(adminOut.settingsText, /Clear items by themselves/);
  assert.doesNotMatch(adminOut.settingsText, /Pinned threads and jobs|The daily run isn't built yet/);
});
