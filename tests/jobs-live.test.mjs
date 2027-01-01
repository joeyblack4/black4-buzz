// Goals and Jobs stay current while someone is looking: agents add and change
// them in the same conversation. Fictional data.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const { workStore, useWorkStore, workLiveReplies, workWorthQuoting, jobWorkedBy, jobOwnerName, jobWhyFacts, jobDeliversFact, jobLatestWork, jobReviewOutcome, homeScreens, jobsScreens, reportsStore, reportsScreens } = new Function(["kit/buzz-ui.js", ...["home-model", "home-data", "reviews-tab-model", "reports-tab-model", "reports-tab-data", "reports-tab-ui", "context-model", "context-data", "home-ui", "job-edit-model", "job-edit-ui", "job-agent-ui", "job-look-model", "jobs-ui"].map((name) => `src/workspace/${name}.js`)]
  .map((path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "")).concat("const panelUnwrap = contextUnwrap; return { workStore, useWorkStore, workLiveReplies, workWorthQuoting, jobWorkedBy, jobOwnerName, jobWhyFacts, jobDeliversFact, jobLatestWork, jobReviewOutcome, homeScreens, jobsScreens, reportsStore, reportsScreens };").join("\n"))();
const later = () => { let done; const wait = new Promise((resolve) => { done = resolve; }); return { wait, done }; };
const goals = (...titles) => ({ businessId: "biz", goals: titles.map((title) => ({ id: title, path: `goals/${title}.md`, title, description: "A number", revision: 1, jobs: [] })), unlinkedJobs: [] });

test("a quiet refresh shows what changed, and says nothing when nothing did or the read fails", async () => {
  let answer = goals("Sell more"), calls = 0;
  const store = workStore(async () => { calls += 1; if (answer instanceof Error) throw answer; return structuredClone(answer); });
  await store.loadGoals("biz");
  let drawn = 0;
  store.subscribe(() => { drawn += 1; });
  const first = store.goals("biz").data;
  await store.loadGoals("biz", { quiet: true });
  assert.equal(calls, 2, "quiet still reads, whatever the cache's age");
  assert.equal(drawn, 0);
  assert.equal(store.goals("biz").data, first, "same answer, same object");
  answer = goals("Sell more", "Open on time");
  const reading = store.loadGoals("biz", { quiet: true });
  assert.equal(store.goals("biz").loading, false, "no spinner over a list that is there");
  await reading;
  assert.equal(drawn, 1);
  assert.equal(store.goals("biz").data.goals.length, 2);
  answer = new Error("offline");
  await assert.rejects(store.loadGoals("biz", { quiet: true }));
  assert.equal(store.goals("biz").error, null);
  assert.equal(store.goals("biz").data.goals.length, 2);
});

test("after a save the list comes from a read that started after it, even with a refresh under way", async () => {
  const slow = later();
  let saved = false, reads = 0;
  const store = workStore(async (name) => {
    if (name === "create_standing_work") { saved = true; return { job: { id: "new" } }; }
    reads += 1;
    const answer = { ...goals(), unlinkedJobs: saved ? [{ id: "new", name: "New" }] : [] };
    if (reads === 2) await slow.wait;
    return answer;
  });
  await store.loadGoals("biz");
  const refresh = store.loadGoals("biz", { quiet: true });
  const creating = store.createJob("biz", { kind: "project", name: "New", instructions: "Do it." });
  await new Promise((resolve) => setTimeout(resolve, 5));
  slow.done();
  await Promise.all([refresh, creating]);
  assert.deepEqual(store.goals("biz").data.unlinkedJobs.map((job) => job.id), ["new"]);
});

// Draws a screen whole, keeping each component's state and running effects when their deps change.
function stage(View, props) {
  const slots = new Map();
  let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const h = (type, p, ...kids) => ({ type, props: { ...p, ...(kids.length ? { children: kids } : {}) } });
  const React = { createElement: h, Fragment: "fragment", Component: class {},
    useState: (v) => { const [mine, i] = cell(() => (typeof v === "function" ? v() : v)); return [mine.get(i), (next) => { mine.set(i, typeof next === "function" ? next(mine.get(i)) : next); }]; },
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
    useEffect: (fn, deps) => { const [mine, i] = cell(() => null); const was = mine.get(i); if (!was || !same(was.deps, deps)) { was?.off?.(); mine.set(i, { deps, off: fn() }); } },
    useCallback(fn, deps) {
      const [mine, i] = cell(() => ({ fn, deps }));
      if (!same(mine.get(i).deps, deps)) mine.set(i, { fn, deps });
      return mine.get(i).fn;
    },
    useMemo: (fn) => fn(), useLayoutEffect() {}, useId: () => "id" };
  const Screen = View(React);
  const expand = (node, path) => {
    if (Array.isArray(node)) return node.map((kid, i) => expand(kid, `${path}/${kid?.props?.key ?? i}`));
    if (!node || typeof node !== "object") return node;
    if (typeof node.type !== "function") return { type: node.type, props: node.props, children: expand([node.props.children].flat(), path) };
    const key = `${path}:${node.type.name}`, held = [slot, at];
    if (!slots.has(key)) slots.set(key, new Map());
    slot = slots.get(key); at = 0;
    let drawn;
    try { drawn = node.type(node.props); } finally { [slot, at] = held; }
    return expand(drawn, key);
  };
  return { draw: () => expand(h(Screen, props), "root"), close: () => { for (const mine of slots.values()) for (const held of mine.values()) if (typeof held?.off === "function") held.off(); } };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const all = (node, type) => Array.isArray(node) ? node.flatMap((kid) => all(kid, type)) : !node || typeof node !== "object" ? [] : [...(node.type === type ? [node] : []), ...all(node.children, type)];
const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

test("a goal someone just saved appears in the open list by itself", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval", "Date"], now: Date.now() });
  let answer = goals("Sell more");
  const store = workStore(async () => structuredClone(answer));
  const view = stage((React) => homeScreens(React, store).HomeView, { businessId: "biz" });
  view.draw(); await settle();
  assert.match(words(view.draw()), /New goal Sell more A number No jobs yet/);
  answer = goals("Sell more", "Reach three million");
  t.mock.timers.tick(20_000); await settle();
  assert.match(words(view.draw()), /Reach three million/);
  view.close();
});

test("a business with no goals yet is only offered set-up it can open", async () => {
  for (const [canOpen, offered] of [[() => true, true], [(tab) => !["tools", "you"].includes(tab), false]]) {
    const store = workStore(async () => structuredClone(goals()));
    const view = stage((React) => homeScreens(React, store, { canOpen }).HomeView, { businessId: "biz-new", openTab() {} });
    view.draw(); await settle();
    const now = words(view.draw());
    assert.match(now, /What are you working toward\?.*Read your business context/);
    assert.equal(/Connect your tools/.test(now), offered);
    assert.equal(/Set up your profile/.test(now), offered);
    view.close();
  }
});

test("a link to a goal: one newer than the list is found, and a missing one says so with a way back", async () => {
  let answer = goals("Sell more");
  const store = workStore(async () => structuredClone(answer));
  await store.loadGoals("biz");
  answer = goals("Sell more", "fresh");
  let view = stage((React) => homeScreens(React, store).HomeView, { businessId: "biz", params: { goal: "fresh" } });
  assert.doesNotMatch(words(view.draw()), /isn't here/, "not before looking again");
  await settle(); view.draw(); await settle();
  assert.match(words(view.draw()), /All goals.*fresh A number Nothing is working on this yet/);
  view.close();
  view = stage((React) => homeScreens(React, store).HomeView, { businessId: "biz", params: { goal: "gone" } });
  view.draw(); await settle(); view.draw(); await settle();
  assert.match(words(view.draw()), /This goal isn't here/);
  all(view.draw(), "button").find((b) => words(b) === "Show all goals").props.onClick();
  assert.match(words(view.draw()), /New goal .*Sell more .*fresh /);
  view.close();
});

test("a link to a job that isn't there says so plainly", async () => {
  const store = workStore(async (name) => {
    if (name === "get_standing_work") throw Object.assign(new Error("No standing work sw_gone."), { serverCode: "standing_work_not_found" });
    return goals();
  });
  const view = stage((React) => jobsScreens(React, store).JobsView, { businessId: "biz-gone", params: { job: "sw_gone" } });
  view.draw(); await settle();
  const now = words(view.draw());
  assert.match(now, /This job isn't here/);
  assert.doesNotMatch(now, /No standing work|standing_work_not_found/);
  view.close();
});

test("New job asks once what needs to get done, and the list line comes from it", async () => {
  const sent = [];
  const store = workStore(async (name, args) => { if (name === "create_standing_work") { sent.push(args); return { job: { id: "new" } }; } return goals("Sell more"); });
  const view = stage((React) => jobsScreens(React, store).JobForm, { businessId: "biz" });
  let tree = view.draw();
  assert.match(words(tree), /New job On-demand.*Recurring.*What needs to get done\?.*Why it exists.*Short name.*Goal/);
  assert.equal(all(tree, "textarea").length + all(tree, "input").length, 3, "what, why and a name");
  const fields = [...all(tree, "input"), ...all(tree, "textarea")];
  const type = (like, value) => { const field = [...all(view.draw(), "input"), ...all(view.draw(), "textarea")].find((f) => like.test(f.props.placeholder)); field.props.onChange({ target: { value } }); };
  assert.equal(fields.length, 3);
  type(/spring catalog/i, "Holiday menu");
  type(/Photograph/, "Put the holiday menu on the site. Then email regulars about it.");
  type(/Shoppers/, " Regulars kept calling. ");
  await all(view.draw(), "button").find((b) => words(b) === "Create job").props.onClick();
  assert.equal(sent[0].kind, "project");
  assert.equal(sent[0].why, "Regulars kept calling.");
  assert.equal(sent[0].summary, "Put the holiday menu on the site.");
  assert.equal(sent[0].instructions, "Put the holiday menu on the site. Then email regulars about it.");
  view.close();
});

test("a new recurring job is asked what it delivers, and the list line is that", async () => {
  const sent = [];
  const store = workStore(async (name, args) => { if (name === "create_standing_work") { sent.push(args); return { job: { id: "new" } }; } return goals("Sell more"); });
  const view = stage((React) => jobsScreens(React, store).JobForm, { businessId: "biz", initialKind: "recurring" });
  const type = (like, value) => { const field = [...all(view.draw(), "input"), ...all(view.draw(), "textarea")].find((f) => like.test(f.props.placeholder)); field.props.onChange({ target: { value } }); };
  type(/Weekly ads/, "Ads check");
  type(/spent on ads/, "Compare spend with the budget.");
  type(/short note every Monday/, " What we spent each week. ");
  await all(view.draw(), "button").find((b) => words(b) === "Create job").props.onClick();
  assert.deepEqual([sent[0].summary, sent[0].instructions], ["What we spent each week.", "Compare spend with the budget."]);
  view.close();
});

test("Add an update has one link box: a conversation and a web page each go where they belong, and anything else is said", async () => {
  const sent = [];
  const work = { id: "sw_1", name: "Holiday menu", kind: "project", status: "active", health: "on_time" };
  const store = workStore(async (name, args) => {
    if (name === "record_job_activity") { sent.push(args); return { update: { id: `u${sent.length}`, kind: "moving", body: args.body } }; }
    if (name === "get_standing_work") return { job: work, links: [], threads: [], updates: [], runs: [] };
    return { ...goals(), unlinkedJobs: [work] };
  });
  const view = stage((React) => jobsScreens(React, store).JobsView, { businessId: "biz-link", params: { job: "sw_1" } });
  view.draw(); await settle();
  const press = async (name) => { const hit = all(view.draw(), "button").find((b) => words(b) === name); assert.ok(hit, name); await hit.props.onClick(); await settle(); };
  const save = async (link) => {
    if (!words(view.draw()).includes("What happened?")) await press("Add an update");
    const drawn = view.draw(), [note, box] = [...all(drawn, "textarea"), ...all(drawn, "input")];
    note.props.onChange({ target: { value: "Photos are done." } }); box.props.onChange({ target: { value: link } });
    await press("Save");
  };
  await save("ftp://nowhere");
  assert.equal(sent.length, 0);
  assert.match(words(view.draw()), /What happened\?/, "the form and its words stay");
  const thread = `buzz://message?channel=alpha&id=${"a".repeat(64)}`;
  await save(thread);
  assert.equal(sent[0].threadUrl, thread);
  assert.equal(sent[0].linkUrl, undefined);
  await save("https://example.com/menu");
  assert.equal(sent[1].linkUrl, "https://example.com/menu");
  assert.equal(sent[1].threadUrl, undefined);
  view.close();
});

test("an answer that lands between the first draw and the subscription still shows", async () => {
  // The sidebar's read finished in that gap on a first load, and the card said "Goal" for good.
  const store = workStore(async () => goals("Sell more"));
  let landed = false;
  const gap = { ...store, get revision() { return store.revision; }, subscribe(fn) { assert.ok(landed, "the read landed first"); return store.subscribe(fn); } };
  let draws = 0;
  const effects = [];
  const React = { useState: () => [0, () => { draws += 1; }], useEffect: (fn) => effects.push(fn) };
  useWorkStore(React, gap);
  await store.loadGoals("biz"); landed = true;
  effects[0]();
  assert.equal(draws, 1, "it catches up");
  const quiet = [];
  useWorkStore({ useState: () => [0, () => { draws += 1; }], useEffect: (fn) => quiet.push(fn) }, store);
  quiet[0]();
  assert.equal(draws, 1, "and draws nothing extra when nothing moved");
});

test("a goal or job link card names what it is, and looks again for one just saved", async () => {
  let answer = goals("Sell more");
  const store = workStore(async () => structuredClone(answer));
  await store.loadGoals("biz");
  answer = { ...goals("Sell more", "fresh"), unlinkedJobs: [{ id: "sw_1", name: "Holiday menu", kind: "project", status: "active", health: "on_time" }] };
  const card = (url) => stage((React) => jobsScreens(React, store).WorkLinkCard, { url, onOpen() {} });
  const base = "https://app.black4.ai/businesses/biz";
  const goal = card(`${base}?zoom=work&item=${encodeURIComponent("goal:goals/fresh.md")}`);
  goal.draw(); await settle();
  assert.match(words(goal.draw()), /fresh Goal · No jobs yet/);
  const job = card(`${base}?zoom=jobs&item=${encodeURIComponent("job:sw_1")}`);
  assert.match(words(job.draw()), /Holiday menu On-demand job · Active/);
  const gone = card(`${base}?zoom=jobs&item=${encodeURIComponent("job:sw_no")}`);
  gone.draw(); await settle();
  assert.match(words(gone.draw()), /This job isn't in the list/);
  const roadmap = card(`${base}/roadmap?item=card-42`);
  const roadmapText = words(roadmap.draw());
  assert.match(roadmapText, /Jobs Open in the Black 4 panel/);
  assert.match(roadmapText, /Open/);
});

test("the workspace is told while words are unsaved, and only then", async () => {
  const work = { id: "sw_1", name: "Holiday menu", kind: "project", status: "active", health: "on_time" };
  const store = workStore(async (name) => name === "get_standing_work" ? { job: work, links: [], threads: [], updates: [], runs: [] } : { ...goals("Sell more"), goals: goals("Sell more").goals.map((goal) => ({ ...goal, description: "" })), unlinkedJobs: [work] });
  await store.loadGoals("biz-draft");
  const open = (screens, name, params) => {
    let told = null;
    const view = stage((React) => screens(React, store)[name], { businessId: "biz-draft", params, openTab() {}, registerCommands: (value) => { told = value; } });
    const boxes = () => { const drawn = view.draw(); return [...all(drawn, "textarea"), ...all(drawn, "input")]; };
    return { view, editing: () => { view.draw(); view.draw(); return told.editing; },
      type: (at, value) => boxes()[at].props.onChange({ target: { value } }), boxes,
      press: (label) => { const hit = all(view.draw(), "button").find((b) => words(b) === label); assert.ok(hit, label); hit.props.onClick(); } };
  };

  const goal = open(homeScreens, "HomeView", {});
  goal.press("New goal");
  assert.equal(goal.editing(), false, "an empty form holds nothing to lose");
  goal.type(0, "Open a second shop");
  assert.equal(goal.editing(), true);
  goal.type(0, "");
  assert.equal(goal.editing(), false);
  goal.view.close();

  const changing = open(homeScreens, "HomeView", { goal: "Sell more" });
  changing.view.draw(); await settle();
  all(changing.view.draw(), "button").find((b) => b.props["aria-label"] === "More goal actions").props.onClick({ stopPropagation() {} });
  all(changing.view.draw(), "div").find((item) => item.props.role === "menuitem" && words(item) === "Change goal").props.onClick();
  assert.match(words(changing.view.draw()), /Change this goal/);
  assert.equal(changing.editing(), false, "an unchanged goal holds nothing to lose");
  changing.type(0, "Two shops open by June");
  assert.equal(changing.editing(), true);
  changing.view.close();

  const job = open(jobsScreens, "JobsView", { newJob: "1" });
  assert.equal(job.editing(), false);
  job.type(0, "Email the regulars");
  assert.equal(job.editing(), true);
  job.view.close();

  const note = open(jobsScreens, "JobsView", { job: "sw_1" });
  note.view.draw(); await settle();
  note.press("Add an update");
  assert.equal(note.editing(), false);
  note.type(0, "Photos are done.");
  assert.equal(note.editing(), true);
  note.press("Cancel");
  assert.equal(note.editing(), false, "Cancel lets it go");
  note.view.close();
});

// A conversation Buzz is showing live: the newest message per request, as a relay session returns it.
const root = (c) => c.repeat(64);
const said = (id, channel, thread, at, content, pubkey = "pat") => ({ id, kind: 9, pubkey, created_at: at, content, tags: [["h", channel], ["e", thread, "", "root"], ["e", "f".repeat(64), "", "reply"]] });
const buzz = (events, names = {}) => {
  const open = new Set(), asked = [];
  return { open, asked, push(event) { events.push(event); for (const view of open) view.tell(); },
    session: { profiles: { snapshot: () => new Map(Object.entries(names).map(([key, name]) => [key, { name }])), ensure: async () => {} },
      observe(filters) { assert.ok(filters.length <= 4, "Buzz refuses a longer read"); asked.push(filters);
        const view = { tell() {}, snapshot: () => ({ events }), subscribe(fn) { view.tell = fn; return () => { view.tell = () => {}; }; }, refresh: async () => {}, dispose: () => open.delete(view) };
        open.add(view); return view; } } };
};
const soon = (minutes) => Math.floor(Date.now() / 1000) - minutes * 60;
const talk = { id: "sw_1", name: "Holiday menu", kind: "project", status: "active", health: "on_time" };
const jobStore = (detail = {}, job = talk) => workStore(async (name) => name === "get_standing_work"
  ? { job: { ...job, ...detail.job }, links: [], threads: [], updates: [], runs: [], ...detail, ...(detail.job ? { job: { ...job, ...detail.job } } : {}) }
  : { ...goals("Sell more"), goals: [{ ...goals("Sell more").goals[0], jobs: [{ ...job, goals: ["goals/Sell more.md"] }] }] });

test("the newest message of each conversation wins, and a missing name never breaks it", () => {
  const events = [said("a1", "alpha", root("a"), 100, "first"), said("a2", "alpha", root("a"), 200, " second "), said("b1", "beta", root("b"), 150, "other"), { kind: 7, created_at: 900, tags: [["h", "alpha"]] }, null];
  const latest = workLiveReplies(events, { profiles: { snapshot: () => new Map([["pat", { name: "pat123", nameIsFallback: true }]]) } });
  assert.deepEqual([...latest.keys()], [`alpha:${root("a")}`, `beta:${root("b")}`]);
  assert.deepEqual(latest.get(`alpha:${root("a")}`), { id: "a2", at: 200_000, text: "second", pubkey: "pat", name: "" });
  assert.equal(workLiveReplies(events, { profiles: { snapshot() { throw new Error("gone"); } } }).size, 2);
});

test("a job shows what is being said in its conversations now, not when an update was last filed", async () => {
  const link = (c, channel, name, hours) => ({ id: c, channelId: channel, rootMessageId: root(c), url: `buzz://message?channel=${channel}&id=${root(c)}`, title: name, lastReplyAt: new Date(Date.now() - hours * 3600e3).toISOString() });
  const store = jobStore({ threads: [link("a", "alpha", "Signs", 2), link("b", "beta", "Menu copy", 6)],
    updates: [{ id: "u1", kind: "moving", body: "The photos are in.", agent: "Wanda", createdAt: new Date(Date.now() - 6 * 3600e3).toISOString() }] });
  const live = buzz([said("m0", "alpha", root("a"), soon(120), "Signs are up."), said("m1", "beta", root("b"), soon(4), "The prices are final.")], { pat: "Pat" });
  const view = stage((React) => jobsScreens(React, store).JobsView, { businessId: "biz-live", params: { job: "sw_1" }, session: live.session });
  view.draw(); await settle(); view.draw(); await settle();
  let now = words(view.draw());
  assert.match(now, /Latest update The photos are in\..*Conversations Menu copy 4 minutes ago Pat: The prices are final\. Signs/, "each conversation says its last words");
  assert.ok(now.indexOf("Menu copy", now.indexOf("Conversations")) < now.indexOf("Signs", now.indexOf("Conversations")), "the one people are talking in comes first");
  live.push(said("m2", "alpha", root("a"), soon(0), "Sending it to print."));
  now = words(view.draw());
  assert.match(now, /Conversations Signs just now Pat: Sending it to print\./);
  assert.ok(now.indexOf("Signs", now.indexOf("Conversations")) < now.indexOf("Menu copy", now.indexOf("Conversations")));
  view.close();
  assert.equal(live.open.size, 0, "leaving stops listening");
  const many = [..."0123456789"].map((c) => link(c, "alpha", `Talk ${c}`, 9));
  const busy = buzz([said("z", "alpha", root("9"), soon(2), "Last one.")], { pat: "Pat" });
  const big = stage((React) => jobsScreens(React, jobStore({ threads: many })).JobsView, { businessId: "biz-many", params: { job: "sw_1" }, session: busy.session });
  big.draw(); await settle(); big.draw(); await settle();
  assert.match(words(big.draw()), /Conversations Talk 9 2 minutes ago Pat: Last one\./);
  assert.equal(new Set(busy.asked.flat().map((filter) => filter["#e"][0])).size, 10, "every conversation is asked for");
  big.close();
  assert.equal(busy.open.size, 0);
});

test("a job opens with why it exists, its goal, who owns it and who does it, before anything else", async () => {
  const opening = { id: root("a"), kind: 9, pubkey: "pat", created_at: soon(3 * 24 * 60), content: "Holiday orders start Monday and the menu still shows summer. Can we fix it?", tags: [["h", "alpha"]] };
  const store = jobStore({ job: { summary: "A holiday menu live before the season starts.", owner: "sam@example.test", sourceThreadUrl: `buzz://message?channel=alpha&id=${root("a")}` },
    updates: [{ id: "u1", kind: "moving", body: "The photos are in.", agent: "Wanda", createdAt: new Date(Date.now() - 3600e3).toISOString() },
      ...["prices", "fonts", "print"].map((word, at) => ({ id: `q${at}`, kind: at === 2 ? "blocker" : "question", body: `Who signs off the ${word}?`, agent: "Wanda", createdAt: new Date(Date.now() - 7200e3).toISOString() }))] });
  const live = buzz([opening], { pat: "Pat" });
  const view = stage((React) => jobsScreens(React, store).JobsView, { businessId: "biz-why", params: { job: "sw_1" }, session: live.session });
  view.draw(); await settle(); view.draw(); await settle();
  const now = words(view.draw());
  assert.match(now, /A holiday menu live before the season starts\. Why Pat asked 3 days ago “Holiday orders start Monday.*?” Goal Sell more Owner sam@example\.test Person Done by Wanda Agent/);
  assert.ok(now.indexOf("Done by") < now.indexOf("Latest update"));
  assert.match(now, /History \(3\)/, "what agents asked is kept with the other updates");
  assert.doesNotMatch(now, /Needs your answer|open questions and problems|Sorted|Answer\b/, "a question is answered in its conversation, not on a card here");
  view.close();
});

test("a written reason leads; without one the opening message is the reason; with neither, someone who may is asked", () => {
  const open = () => {}, write = () => {}, asked = { name: "Pat" };
  assert.deepEqual(jobWhyFacts({ why: "Regulars kept calling.", asked, words: "fix it", askedAgo: "3 days ago", open }), [{ label: "Why", value: "Regulars kept calling." }, { label: "Asked by", value: "Pat, 3 days ago", onOpen: open }]);
  assert.deepEqual(jobWhyFacts({ why: "Regulars kept calling." }), [{ label: "Why", value: "Regulars kept calling." }], "nobody is made up");
  assert.deepEqual(jobWhyFacts({ asked, words: "fix it", askedAgo: "3 days ago", open }), [{ label: "Why", value: "Pat asked 3 days ago", quote: "fix it", onOpen: open }]);
  assert.deepEqual(jobWhyFacts({ place: "#shop", open }), [{ label: "Why", value: "Started in #shop", onOpen: open }]);
  assert.equal(jobWhyFacts({ write })[0].onOpen, write);
  assert.equal(jobWhyFacts({})[0].onOpen, undefined);
  assert.equal(jobWhyFacts({})[0].value, "Nobody wrote down why");
});

test("a job always says what it delivers, or asks whoever may write it", async () => {
  const write = () => {};
  assert.deepEqual(jobDeliversFact({ summary: "A price list that's right every Monday.", write }), { label: "Delivers", value: "A price list that's right every Monday." });
  assert.deepEqual([jobDeliversFact({ write }).value, jobDeliversFact({ write }).onOpen, jobDeliversFact({}).value, jobDeliversFact({}).onOpen], ["Say what this job delivers", write, "Nobody wrote down what it delivers", undefined]);
  const draw = async (job, id) => {
    const view = stage((React) => jobsScreens(React, jobStore({ job })).JobsView, { businessId: id, params: { job: "sw_1" } });
    view.draw(); await settle(); view.draw(); await settle();
    return [view, words(view.draw())];
  };
  const [view, written] = await draw({ summary: "A holiday menu live before the season starts.", instructions: "Collect the photos, then the prices." }, "biz-d1");
  assert.match(written, /Delivers A holiday menu live before the season starts\. Why/); assert.equal(written.match(/A holiday menu live/g).length, 1, "said once");
  view.close();
  const [bare, missing] = await draw({ summary: null, instructions: "Collect the photos, then the prices." }, "biz-d2");
  assert.match(missing, /Collect the photos, then the prices\. Delivers Nobody wrote down what it delivers Why/, "its instructions stand in, and the gap is named");
  bare.close();
  const long = `${"Every price on the menu page is right. ".repeat(12)}The end.`;
  const [tall, cut] = await draw({ summary: long }, "biz-d3");
  assert.doesNotMatch(cut, /The end\./);
  all(tall.draw(), "button").find((b) => words(b) === "Show more").props.onClick();
  assert.match(words(tall.draw()), /The end\..*Show less/);
  tall.close();
});

test("a job's latest work is the newest thing it made, never something it only reads", () => {
  const report = { id: "r", title: "Weekly sales", updatedAt: "2026-12-14T10:00:00Z" };
  const review = (over) => ({ id: "v", title: "Publish the menu page", updatedAt: "2026-12-15T10:00:00Z", ...over });
  const link = (over) => ({ id: "l", kind: "pr", label: "Menu page", url: "https://example.com/pull/4", status: "open", updatedAt: "2026-12-16T10:00:00Z", ...over });
  assert.equal(jobLatestWork({}), null);
  assert.deepEqual([jobLatestWork({ report, reviews: [review()] })].map(({ kind, title, what, item }) => [kind, title, what, item.id]), [["review", "Publish the menu page", "Review", "v"]]);
  assert.equal(jobLatestWork({ report: { ...report, updatedAt: "2026-12-16T10:00:00Z" }, reviews: [review()] }).kind, "report");
  assert.equal(jobLatestWork({ reviews: [review({ pendingDecisions: 2 })] }).what, "Review, waiting for a decision");
  assert.equal(jobLatestWork({ reviews: [review({ pendingExecution: 1 })] }).what, "Review, decided and not finished", "the list doesn't say which way");
  assert.equal(jobLatestWork({ reviews: [review()], links: [link()] }).what, "Code change");
  for (const over of [{ kind: "doc" }, { kind: "link" }, { status: "closed" }, { url: "javascript:alert(1)" }]) assert.equal(jobLatestWork({ reviews: [review()], links: [link(over)] }).kind, "review", JSON.stringify(over));
  assert.equal(jobLatestWork({ links: [link({ kind: "doc", status: "shipped" })] }).what, "Shipped");
});

test("a decided review is worded by its own decisions, never approved when part of it was sent back", () => {
  const item = (verdict, executionStatus = "pending", over = {}) => ({ decision: verdict ? { verdict, executionStatus } : null, ...over });
  const says = (...items) => jobReviewOutcome(items);
  assert.equal(says(item("approved", "completed"), item("changes_requested")), "Review, 1 approved, 1 sent back for changes");
  assert.equal(says(item("approved", "completed"), item("approved"), item("changes_requested"), item("rejected")), "Review, 2 approved (1 not finished), 1 sent back for changes, 1 rejected");
  assert.equal(says(item("approved"), item("changes_requested")), "Review, 1 approved (not finished), 1 sent back for changes");
  assert.equal(says(item("approved"), item("approved", "completed")), "Review, approved and not finished");
  assert.equal(says(item("approved", "completed")), "Review, approved and finished");
  assert.equal(says(item("changes_requested")), "Review, sent back for changes");
  assert.equal(says(item("rejected")), "Review, rejected");
  assert.equal(says(item("approved"), item(null)), null, "something still waits"); assert.equal(says(), null); assert.equal(jobReviewOutcome(null), null);
  assert.equal(says(item("changes_requested"), item(null, null, { withdrawn: { reason: "Replaced" } })), "Review, sent back for changes");
});

test("who did the last work, and who answers for it, are never mixed up", () => {
  const note = (agent, at) => ({ agent, createdAt: at });
  assert.equal(jobWorkedBy({}, null, []), null);
  assert.deepEqual(jobWorkedBy({ lastResult: { agent: "Wanda", at: "2026-12-10T00:00:00Z" } }, null, [note("Iris", "2026-12-12T00:00:00Z"), note("Wanda", "2026-12-11T00:00:00Z")]), { name: "Iris", at: "2026-12-12T00:00:00Z" });
  assert.equal(jobWorkedBy({}, { lastRun: { agent: "act_9f2c81d0" } }), null, "an id is nobody's name");
  assert.equal(jobOwnerName({ owner: "sam@example.test" }, null, "Sam@example.test"), "You");
  assert.equal(jobOwnerName({ owner: "sam@example.test" }, { name: "Pat", email: "pat@example.test" }, "sam@example.test"), "Pat", "the person it was given to, over whoever set it up");
  assert.equal(jobOwnerName({}, null), "");
});

test("only words worth reading before a decision are quoted", () => {
  const event = (content, pubkey = "pat") => ({ pubkey, content });
  for (const chatter of ["go", "ok thanks", "@Wanda do it now", "https://example.test/a/b/c/d", "👍👍👍👍"]) assert.equal(workWorthQuoting(event(chatter), "me"), false, chatter);
  assert.equal(workWorthQuoting(event("Please hold the prices until Friday", "me"), "me"), false, "nor the reader's own");
  assert.equal(workWorthQuoting(event("Please hold the prices until Friday"), "me"), true);
  const events = [said("a1", "alpha", root("a"), 100, "Hold the prices until Friday."), said("a2", "alpha", root("a"), 200, "go")];
  assert.equal([...workLiveReplies(events, null, (entry) => workWorthQuoting(entry)).values()][0].id, "a1", "the last one that says something");
});

test("an answer that only carries a new time redraws nothing, and a screen that joins a read ahead is told", async () => {
  let at = 0, hold = null;
  const store = workStore(async (name) => { if (hold) await hold.wait; return name === "get_standing_work" ? { job: talk, threads: [], asOf: ++at } : { ...goals("Sell more"), asOf: ++at }; });
  await store.loadGoals("biz"); await store.loadJob("biz", "sw_1");
  let drawn = 0;
  store.subscribe(() => { drawn += 1; });
  await store.loadGoals("biz", { force: true, quiet: true });
  await store.loadJob("biz", "sw_1", { force: true, quiet: true });
  assert.equal(drawn, 0);
  await store.loadJob("biz", "sw_2", { force: true, unseen: true });
  assert.equal(drawn, 0, "read ahead, not shown");
  hold = later();
  const ahead = store.loadJob("biz", "sw_3", { force: true, unseen: true }), opened = store.loadJob("biz", "sw_3");
  hold.done(); await Promise.all([ahead, opened]);
  assert.equal(drawn, 1);
  assert.ok(store.job("biz", "sw_3").data);
});

test("a job opened from a goal goes back to that goal, and doesn't offer it again as a link", async () => {
  const went = [];
  const store = jobStore();
  const open = (params) => stage((React) => jobsScreens(React, store).JobsView, { businessId: "biz-from", params, compact: true, openTab: (...to) => went.push(to) });
  const view = open({ job: "sw_1", from: "Sell more" });
  view.draw(); await settle(); view.draw(); await settle();
  assert.match(words(view.draw()), /Goal Sell more/, "a job always names its goal");
  assert.equal(all(view.draw(), "button").some((b) => /Sell more/.test(words(b))), false);
  const back = all(view.draw(), "button").find((b) => /Back to goal/.test(`${words(b)} ${b.props["aria-label"] ?? ""}`));
  assert.ok(back);
  back.props.onClick();
  assert.deepEqual(went, [["home", { businessId: "biz-from", params: { goal: "Sell more" } }]]);
  view.close();
  const plain = open({ job: "sw_1" });
  plain.draw(); await settle(); plain.draw(); await settle();
  assert.match(words(plain.draw()), /Sell more/, "opened any other way, the job still names its goal");
  plain.close();
});

test("a job nobody has started says so and what to do, and stops once there is something", async () => {
  const draw = async (detail, id) => {
    const view = stage((React) => jobsScreens(React, jobStore(detail)).JobsView, { businessId: id, params: { job: "sw_1" }, compact: true });
    view.draw(); await settle(); view.draw(); await settle();
    const now = words(view.draw()); view.close(); return now;
  };
  const empty = await draw({ job: { summary: "A new menu.", instructions: "Photograph the cakes, then write the page." } }, "biz-empty");
  assert.match(empty, /Nobody has started on this yet/);
  assert.equal(empty.split("Photograph the cakes").length, 2, "the plan is on the page, once");
  const moving = await draw({ updates: [{ id: "u1", kind: "moving", body: "The photos are in.", createdAt: new Date().toISOString() }] }, "biz-moving");
  assert.doesNotMatch(moving, /Nobody has started/);
});

test("Done on a report's row says what happened in a bar that never scrolls away, Undo puts the row back, and a refusal shows there too", async () => {
  let refuse = false;
  const rows = ["Monday sales", "Friday sales"].map((title, n) => ({ id: `r${n}`, kind: "report", title, takeaway: "Fine.", latestVersion: 1, version: 1, read: false, done: false, pendingDecisions: 0, updatedAt: new Date(Date.now() - n * 3600e3).toISOString() }));
  const store = reportsStore(async (name, args) => {
    if (name === "list_reviews") return { businessId: args.businessId, reviews: structuredClone(rows) };
    if (name !== "mark_report") return {};
    if (refuse) throw new Error("offline");
    const row = rows.find((r) => r.id === args.reviewId);
    Object.assign(row, { read: args.as !== "new", done: args.as === "done" });
    return { reviewId: row.id, ok: true, read: row.read, done: row.done };
  });
  const view = stage((React) => reportsScreens(React, store, {}).ReportsView, { businessId: "biz-done", compact: true });
  const draw = async () => { view.draw(); await settle(); view.draw(); await settle(); return view.draw(); };
  const button = (tree, name) => all(tree, "button").find((b) => (b.props["aria-label"] ?? words(b)) === name);
  const labels = (tree) => all(tree, "button").map((b) => b.props["aria-label"]).filter(Boolean);
  // The kit's Subview puts its footer after the scrolling body.
  const after = (tree) => { const whole = words(tree); return whole.slice(whole.indexOf("Friday sales")); };
  let tree = await draw();
  button(tree, 'Mark "Monday sales" done').props.onClick({ stopPropagation() {} });
  tree = await draw();
  assert.match(after(tree), /Moved "Monday sales" to Done Undo/);
  assert.ok(!labels(tree).includes('Mark "Monday sales" done'));
  button(tree, "Undo").props.onClick();
  tree = await draw();
  assert.ok(labels(tree).includes('Mark "Monday sales" done'), "the list, not the report");
  refuse = true;
  button(tree, 'Mark "Monday sales" done').props.onClick({ stopPropagation() {} });
  tree = await draw();
  assert.match(after(tree), /Couldn't save\. Your previous status is restored\. Retry/);
  view.close();
});

test("a job can be kept to the people it sends to, only where Black 4 can enforce it", async () => {
  const pat = { userId: "user_pat", name: "Pat", email: "pat@acme.test" };
  const open = async (job, id) => {
    const sent = [];
    const base = jobStore({ job: { version: 7, ...job } });
    const store = { ...base, setJobPrivate: async (...args) => { sent.push(args); } };
    const view = stage((React) => jobsScreens(React, store).JobsView, { businessId: id, params: { job: "sw_1" }, compact: true });
    view.draw(); await settle(); view.draw(); await settle();
    const page = words(view.draw());
    all(view.draw(), "button").find((b) => words(b) === "Settings").props.onClick();
    const tree = view.draw(); view.close();
    return { tree, page, sent, says: words(tree), toggle: all(tree, "button").find((b) => b.props.role === "switch" && b.props["aria-label"] === "Private") };
  };
  // Today's server: no switch, and no claim that naming people hides anything.
  const today = await open({ sendTo: [pat] }, "biz-old");
  assert.equal(today.toggle, undefined);
  assert.match(today.says, /Others can still see them/);
  assert.doesNotMatch(today.says, /them alone/);
  // Nobody named: nothing to keep it to.
  assert.equal((await open({ sendTo: [], private: false }, "biz-none")).toggle, undefined);
  // Nobody named, but someone reviews it: the business's own reviewer before the job's.
  const reviewed = { sendTo: [], private: false, assigneeUserId: "user_sam", assigneeName: "Sam", assigneeEmail: null };
  assert.match((await open(reviewed, "biz-reviewed")).says, /Turn on so only Sam can\./);
  const theirs = await open({ ...reviewed, businessAssignees: { "biz-theirs": pat } }, "biz-theirs");
  assert.match(theirs.says, /Turn on so only Pat can\./);
  assert.equal(theirs.toggle.props["aria-checked"], false);
  assert.equal((await open({ ...reviewed, private: undefined }, "biz-reviewed-old")).toggle, undefined);
  const off = await open({ sendTo: [pat], private: false }, "biz-off");
  assert.equal(off.toggle.props["aria-checked"], false);
  off.toggle.props.onClick({ stopPropagation() {} });
  await settle();
  assert.deepEqual(off.sent, [["biz-off", "sw_1", true, 7]]);
  const on = await open({ sendTo: [pat], private: true }, "biz-on");
  assert.equal(on.toggle.props["aria-checked"], true);
  assert.match(on.page, /Private to Pat/, "before Settings is opened");
  assert.doesNotMatch(off.page + today.page, /Private/);
  assert.match(on.says, /Nobody else at your company can see this job or its reports, admins included/);
  assert.ok(!all(on.tree, "button").some((b) => b.props["aria-label"] === "Stop sending to Pat"), "a private job always names someone");
});

test("opening a private job to everyone asks first, and a team shows as a team", async () => {
  const team = { userId: "grp_1", name: "Sales", people: 4 }, pat = { userId: "user_pat", name: "Pat" }, sam = { userId: "user_sam", name: "Sam" };
  const sent = [];
  const store = { ...jobStore({ job: { version: 7, sendTo: [team, pat, sam], private: true, businesses: [{ id: "biz-ask", name: "Crumb Bakery" }] } }), setJobPrivate: async (...args) => { sent.push(args); } };
  const view = stage((React) => jobsScreens(React, store).JobsView, { businessId: "biz-ask", params: { job: "sw_1" }, compact: true });
  view.draw(); await settle(); view.draw(); await settle();
  const button = (name) => all(view.draw(), "button").find((b) => words(b) === name);
  assert.match(words(view.draw()), /Private to Sales, Pat and Sam/);
  button("Settings").props.onClick();
  assert.match(words(view.draw()), /Sales Team · 4 people/);
  const flip = () => all(view.draw(), "button").find((b) => b.props.role === "switch" && b.props["aria-label"] === "Private").props.onClick({ stopPropagation() {} });
  flip();
  assert.match(words(view.draw()), /Show it to everyone at Crumb Bakery\?/);
  assert.deepEqual(sent, [], "asks first");
  button("Keep private").props.onClick();
  assert.doesNotMatch(words(view.draw()), /Show it to everyone/);
  flip(); button("Show everyone").props.onClick(); await settle();
  assert.deepEqual(sent, [["biz-ask", "sw_1", false, 7]]);
  view.close();
});

test("who gets a job's reports is saved against the version on screen; a stale screen puts nobody back", async () => {
  const sent = [];
  let reads = 0;
  const store = workStore(async (name, args) => {
    if (name === "update_standing_work") { sent.push(args); throw new Error("This job changed elsewhere. Refresh and try again."); }
    reads += 1;
    return name === "get_standing_work" ? { job: { ...talk, version: 9 }, links: [], threads: [], updates: [], runs: [] } : goals("Sell more");
  });
  await assert.rejects(store.setJobSendTo("biz", "sw_1", ["user_pat"], 7), /Someone else just changed this job/);
  assert.deepEqual(sent, [{ standingWorkId: "sw_1", expectedVersion: 7, sendTo: ["user_pat"] }], "once, never against a version nobody saw");
  assert.ok(reads >= 2, "read again");
  await assert.rejects(store.setJobPrivate("biz", "sw_1", false, undefined));
  assert.equal(sent.length, 1, "no version, no save");
});

test("a list read before a report was shared can't close it again, and checking waits for a read that started after", async () => {
  let hold = null, kept = true;
  const row = () => ({ id: "r1", kind: "report", title: "One", latestVersion: 1, ...(kept ? { private: "you" } : {}) });
  const store = reportsStore(async (name, args) => {
    if (name === "list_reviews") { const answer = { businessId: "biz", reviews: [row()] }; if (hold) await hold.wait; return answer; }
    kept = false;
    return { reviewId: args.reviewId, ok: true };
  });
  const entry = await store.load("biz");
  hold = later();
  const slow = store.load("biz", { force: true });
  await store.share("biz", "r1");
  hold.done(); await slow;
  assert.equal(entry.reports[0].private, undefined, "the older list doesn't win");
  // And the other way round: an old open list under way is never taken as the answer to "who can see it now?"
  hold = later();
  const old = store.load("biz", { force: true });
  kept = true;
  const check = store.refresh("biz");
  hold.done(); hold = null; await old; await check;
  assert.equal(entry.reports[0].private, "you");
});

test("a private report says who can see it, and only the person it's kept to can share it, after one question", async () => {
  let refuse = true;
  const sent = [];
  const rows = [["mine", "you"], ["job", "named"], ["open", undefined]].map(([id, kept], n) => ({ id, kind: "report", title: `Report ${id}`, reviewUrl: `https://app.black4.ai/r/${id}`, latestVersion: 1, read: true, done: false, pendingDecisions: 0, updatedAt: new Date(Date.now() - n * 3600e3).toISOString(), ...(kept ? { private: kept } : {}) }));
  const store = reportsStore(async (name, args) => {
    if (name === "list_reviews") return { businessId: args.businessId, reviews: structuredClone(rows) };
    if (name === "open_review") return { data: { kind: "black4_review", businessId: args.businessId, assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: "Text." } }] } };
    if (name !== "mark_report") return {};
    sent.push(args);
    if (args.as === "shared" && refuse) throw new Error("offline");
    if (args.as === "shared") delete rows.find((r) => r.id === args.reviewId).private;
    return { reviewId: args.reviewId, read: true, done: false };
  });
  const open = (reportId) => stage((React) => reportsScreens(React, store, {}).ReportsView, { businessId: "biz-kept", compact: true, params: reportId ? { reportId } : {} });
  const draw = async (view) => { view.draw(); await settle(); view.draw(); await settle(); return view.draw(); };
  const button = (tree, name) => all(tree, "button").find((b) => words(b) === name);
  const list = open(); assert.match(words(await draw(list)), /Report mine.*Private.*Report job.*Private/); list.close();
  const named = open("job"); const seen = words(await draw(named));
  assert.match(seen, /Private: only the people it's for can see it/); assert.doesNotMatch(seen, /Share with everyone/); named.close();
  const plain = open("open"); assert.doesNotMatch(words(await draw(plain)), /Private|Share with everyone/); plain.close();
  const view = open("mine");
  assert.equal(button(view.draw(), "Share with everyone").props.disabled, true, "not before the report is on screen");
  let tree = await draw(view);
  assert.match(words(tree), /Private: nobody else at your company can see this report/);
  assert.notEqual(button(tree, "Share with everyone").props.disabled, true);
  button(tree, "Share with everyone").props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = await draw(view);
  assert.deepEqual(sent.filter((args) => args.as === "shared"), [], "asks first");
  button(tree, "Share").props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = await draw(view);
  assert.match(words(tree), /We couldn't confirm who can see this report\./);
  button(tree, "Check again").props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = await draw(view);
  assert.equal(sent.filter((args) => args.as === "shared").length, 1, "checking never shares");
  assert.match(words(tree), /Private: nobody else/, "it really was still private");
  refuse = false;
  button(tree, "Share with everyone").props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = await draw(view);
  button(tree, "Share").props.onClick({ preventDefault() {}, stopPropagation() {} });
  tree = await draw(view);
  assert.doesNotMatch(words(tree), /Private|Share with everyone/);
  assert.equal(sent.filter((args) => args.as === "shared").length, 2);
  view.close();
});

test("both job links name the source and restore the same scrolled job on each return", async () => {
  const url = `buzz://message?channel=alpha&id=${root("a")}`;
  const store = jobStore({ job: { sourceThreadUrl: url },
    threads: [{ id: "first", channelId: "alpha", url, title: "Menu photos" }] });
  const jobState = {}, opened = [];
  const helpers = {
    localJobChannel: channel => channel === "alpha" ? { name: "design" } : null,
    openChannelBesidePanel: req => { opened.push(req); return { ok: true }; },
    Thread: () => assert.fail("no embedded conversation"),
  };
  const mount = async params => {
    const view = stage(React => jobsScreens(React, store, helpers).JobsView, { businessId: "biz", params, jobState, compact: true });
    view.draw(); await settle(); view.draw(); await settle();
    return view;
  };
  for (const [i, label] of [/Started in #design · Menu photos/, /^Menu photos/, /Started in #design · Menu photos/].entries()) {
    const view = await mount(i ? { view: "list" } : { job: "sw_1" });
    try {
      const body = view.draw();
      assert.match(words(body), /Holiday menu/);
      const scroller = all(body, "div").find(n => n.props.onScroll);
      const el = { scrollTop: 0 };
      scroller.props.ref(el);
      assert.equal(el.scrollTop, i ? 100 + i - 1 : 0);
      el.scrollTop = 100 + i;
      scroller.props.onScroll({ target: el, currentTarget: el });
      const link = all(body, "button").find(n => label.test(words(n)));
      assert.ok(link, words(body));
      link.props.onClick();
      assert.equal(opened.length, i + 1);
      assert.equal(opened[i].channelId, "alpha");
      assert.equal(opened[i].messageId, root("a"));
      assert.equal(opened[i].jobThread, true);
    } finally { view.close(); }
  }
});

for (const compact of [true, false]) {
  for (const route of ["standing-work", "zoom=jobs"]) {
    test(`8b bookmark opens a fresh Jobs list via ${route} in ${compact ? "panel" : "page"}`, async () => {
      const { workspaceChatTarget } = await import("../plugins/black4/plugin.js");
      const businessId = "meadow-" + (compact ? "panel-" : "page-") + (route === "standing-work" ? "old" : "zoom");
      const path = route === "standing-work" ? "/standing-work?businessId=" + businessId : "/businesses/" + businessId + "?zoom=jobs";
      const params = workspaceChatTarget("https://app.black4.ai" + path);
      assert.equal(params?.tab, "jobs");
      assert.equal(params.business, businessId);
      assert.equal(params.view, "list");
      const rows = [
        { id: "sw_99", kind: "recurring", name: "Old timer", status: "active" },
        { id: "sw_42", kind: "project", name: "New flyers", status: "active" },
      ];
      const fetched = [];
      const store = workStore(async (name, input) => {
        if (name === "get_standing_work") {
          fetched.push(input.standingWorkId);
          return { job: rows[0], links: [], threads: [], updates: [], runs: [] };
        }
        if (name === "get_business_skills") return { skills: [] };
        return { ...goals(), businessId, unlinkedJobs: rows };
      });
      await store.loadGoals(businessId);
      let commands, screen;
      const previous = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
      Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: {
        getItem: key => key === "black4:workspace:jobs:last:" + businessId
          ? JSON.stringify({ jobId: "sw_99", type: "recurring", whose: "all" }) : null,
      } });
      try {
        screen = stage(React => jobsScreens(React, store, {}).JobsView, {
          businessId, params, compact, openTab() {}, registerCommands: value => { commands = value; },
        });
        screen.draw(); await settle(); screen.draw(); await settle();
        const body = words(screen.draw());
        assert.deepEqual({ route: commands.getParams(), fetched }, { route: { view: "list", whose: "all" }, fetched: [] });
        assert.match(body, /Old timer/);
        assert.match(body, /New flyers/);
      } finally {
        screen?.close();
        if (previous) Object.defineProperty(globalThis, "sessionStorage", previous);
        else delete globalThis.sessionStorage;
      }
    });
  }
}

test("a list click or panel Back keeps the update on its job until Cancel", async () => {
  const other = { ...talk, id: "sw_2", name: "Order flowers" };
  for (const compact of [false, true]) {
    const store = workStore(async (name, args) => name === "get_standing_work"
      ? { job: args.standingWorkId === other.id ? other : talk, runs: [], threads: [], links: [], updates: [] }
      : { ...goals(), unlinkedJobs: [talk, other] });
    const view = stage(React => jobsScreens(React, store).JobsView, { businessId: "biz", params: { job: talk.id }, compact });
    const draw = () => { view.draw(); return view.draw(); };
    const click = (match) => {
      const button = all(draw(), "button").find(b => match.test(b.props["aria-label"] || words(b)));
      assert.ok(button, String(match));
      button.props.onClick({ stopPropagation() {} });
    };
    draw(); await settle();
    click(/^Add an update$/);
    const draft = "Confirm the order first.";
    all(draw(), "textarea")[0].props.onChange({ target: { value: draft } });
    const leave = compact ? /All jobs/ : /Order flowers/;
    click(leave);
    assert.equal(all(draw(), "textarea")[0]?.props.value, draft);
    assert.match(words(draw()), /Save or cancel/);
    click(/^Cancel$/);
    click(leave);
    await settle();
    assert.doesNotMatch(words(draw()), /Save or cancel|What happened/);
    assert.equal(all(draw(), "button").some(b => words(b) === "Add an update"), !compact);
    if (!compact) assert.match(words(draw()), /Order flowers.*Order flowers/);
    view.close();
  }
});

test("Add an update follows the job and business permissions in the panel and page", async () => {
  const member = { run: true, manage: false, email: "pat@example.test" };
  const admin = { ...member, manage: true };
  const own = { personal: true, owner: member.email };
  for (const compact of [true, false]) for (const [access, extra, visible] of [
    [member, {}, false], [member, { status: "paused" }, false], [admin, {}, true],
    [member, { kind: "project" }, true], [member, own, true],
    [admin, { personal: true, owner: "lee@example.test" }, false],
    [{ ...member, run: false }, own, false], [{ ...member, run: false }, { kind: "project" }, false],
  ]) {
    const job = { ...talk, kind: "recurring", ...extra };
    const store = jobStore({}, job);
    await store.loadGoals("biz");
    await store.loadJob("biz", job.id);
    const view = stage(React => jobsScreens(React, store, { access }).JobDetail, { businessId: "biz", jobId: job.id, compact });
    const more = all(view.draw(), "button").find(b => b.props["aria-label"] === "More job actions");
    more?.props.onClick({ stopPropagation() {} });
    assert.equal(words(view.draw()).includes("Add an update"), visible, JSON.stringify({ compact, extra, access }));
    view.close();
  }
});


test("a failed detail read never turns a recurring job summary into No schedule", async () => {
  const job = { ...talk, kind: "recurring" };
  for (const compact of [true, false]) {
    const store = workStore(async name => {
      if (name === "get_standing_work") throw new Error("Offline");
      return { ...goals(), unlinkedJobs: [job] };
    });
    await store.loadGoals("biz");
    const access = { manage: true, run: true };
    const view = stage(React => jobsScreens(React, store, { access }).JobDetail, { businessId: "biz", jobId: job.id, compact });
    view.draw(); await settle();
    const detail = words(view.draw());
    assert.match(detail, /Couldn't refresh job details/);
    assert.match(detail, /Schedule Unavailable/);
    assert.doesNotMatch(detail, /No schedule|Runs when asked|Add an update|Pause/);
    view.close();
  }
});

test("shared job updates and status actions stay with staff in both layouts", async () => {
  const admin = { manage: true, run: true, email: "pat@example.test" };
  const member = { ...admin, manage: false };
  const staff = { ...admin, staff: true };
  const actions = async (compact, access, job) => {
    const store = jobStore({ job }, talk);
    await store.loadGoals("biz");
    await store.loadJob("biz", talk.id);
    const view = stage(React => jobsScreens(React, store, { access }).JobDetail, { businessId: "biz", jobId: talk.id, compact });
    const more = all(view.draw(), "button").find(b => b.props["aria-label"] === "More job actions");
    more?.props.onClick({ stopPropagation() {} });
    const tree = view.draw();
    const labels = [...all(tree, "button"), ...all(tree, "div").filter(row => row.props.role === "menuitem")].map(words);
    view.close();
    return labels;
  };
  for (const compact of [true, false]) {
    for (const [kind, status, expected] of [
      ["recurring", "active", ["Pause"]], ["recurring", "paused", ["Resume"]],
      ["project", "active", ["Mark done", "Mark as stuck", "Repeat on a schedule"]],
      ["project", "blocked", ["No longer stuck"]], ["project", "done", ["Reopen"]],
    ]) {
      const shared = { kind, status, shared: true, businessIds: ["biz"] };
      for (const access of [staff, admin, member]) {
        const labels = await actions(compact, access, shared);
        for (const label of ["Add an update", ...expected]) {
          assert.equal(labels.includes(label), access === staff, JSON.stringify({ compact, access, shared, label, labels }));
        }
      }
    }
    for (const scope of [{ allActive: true }, { businessIds: ["biz", "other"] }]) {
      const labels = await actions(compact, admin, scope);
      assert.ok(!labels.includes("Mark done") && !labels.includes("Add an update"));
    }
    for (const [status, action] of [["active", "Pause"], ["paused", "Resume"]]) {
      const labels = await actions(compact, admin, { kind: "recurring", personal: true, owner: "lee@example.test", status });
      assert.ok(labels.includes(action));
      assert.ok(!labels.includes("Add an update"));
    }
  }
});

test("a job becoming shared preserves the draft but stops the save", async () => {
  let shared = false, writes = 0;
  const store = workStore(async name => {
    if (name === "get_standing_work") return { job: { ...talk, shared } };
    if (name === "record_job_activity") writes++;
    return { ...goals(), unlinkedJobs: [talk] };
  });
  await store.loadGoals("biz");
  await store.loadJob("biz", talk.id);
  const access = { manage: true, run: true };
  const view = stage(React => jobsScreens(React, store, { access }).JobDetail, { businessId: "biz", jobId: talk.id, compact: true });
  const button = label => all(view.draw(), "button").find(b => words(b) === label);
  button("Add an update").props.onClick();
  all(view.draw(), "textarea")[0].props.onChange({ target: { value: "Keep this" } });
  shared = true;
  await store.loadJob("biz", talk.id, { force: true });
  assert.equal(all(view.draw(), "textarea")[0].props.value, "Keep this");
  assert.ok(button("Save").props.disabled);
  await all(view.draw(), "form")[0].props.onSubmit();
  assert.equal(writes, 0);
  button("Cancel").props.onClick();
  assert.equal(button("Add an update"), undefined);
  view.close();
});

test("incoming and current conversations follow the same rules as updates", async () => {
  const member = { manage: false, run: true, email: "pat@example.test" };
  const admin = { ...member, manage: true };
  const activeConversation = () => ({ channelId: "shop", rootId: "a".repeat(64) });
  const session = { channels: { list: () => ({ channels: [{ id: "shop", visibility: "public", channelType: "stream" }] }) } };
  for (const [access, extra, allowed] of [
    [member, {}, true], [member, { kind: "recurring" }, false], [member, { personal: true, owner: member.email }, true],
    [admin, { shared: true }, false], [{ ...admin, staff: true }, { shared: true }, true],
    [{ ...admin, staff: true, manage: false }, {}, false],
  ]) {
    const store = jobStore({ job: extra });
    await store.loadGoals("biz");
    await store.loadJob("biz", talk.id);
    for (const incoming of [true, false]) {
      const view = stage(React => jobsScreens(React, store, { access, activeConversation }).JobDetail, {
        businessId: "biz", jobId: talk.id, compact: true, session, linkDraft: incoming ? { url: "buzz://message" } : null,
      });
      assert.equal(words(view.draw()).includes(incoming ? "Add it here" : "Add this conversation"), allowed,
        JSON.stringify({ access, extra, incoming }));
      view.close();
    }
  }
});

test("Add to a job checks personal owners, known shared jobs and company permissions before ranking", async () => {
  const jobs = [
    { ...talk, name: "Spring menu" },
    { ...talk, id: "r", name: "Daily totals", kind: "recurring" },
    { ...talk, id: "s", name: "Shared plans", shared: true },
    { ...talk, id: "mine", name: "My notes", personal: true },
    { ...talk, id: "other", name: "Their notes", personal: true, mine: true },
  ];
  const admin = { run: true, manage: true, email: "pat@example.test" };
  for (const [access, allowed] of [
    [admin, [0, 1, 3]], [{ ...admin, manage: false }, [0, 3]], [{ ...admin, staff: true }, [0, 1, 2, 3, 4]],
    [{ ...admin, manage: false, run: false }, []],
  ]) {
    const store = workStore(async (name, args) => {
      if (name !== "get_standing_work") return { ...goals(), unlinkedJobs: jobs };
      const job = jobs.find(j => j.id === args.standingWorkId);
      return { job: { ...job, owner: job.id === "mine" ? admin.email : "lee@example.test" } };
    });
    await store.loadGoals("biz");
    const view = stage(React => jobsScreens(React, store, { access }).JobsView, {
      businessId: "biz", compact: true, params: { linkThread: "buzz://message", linkTitle: "Daily totals" },
    });
    view.draw(); await settle();
    const rows = all(view.draw(), "button").map(words);
    jobs.forEach((job, i) => assert.equal(rows.some(row => row.includes(job.name)), allowed.includes(i), JSON.stringify({ access, job, rows })));
    view.close();
  }
});

test("only a personal project's owner can schedule it, including after refresh", async () => {
  const admin = { manage: true, run: true, email: "pat@example.test" };
  const owner = { manage: false, run: true, email: "lee@example.test" };
  for (const compact of [true, false]) {
    let job = { ...talk, personal: true, owner: owner.email, version: 2 };
    const writes = [];
    const store = workStore(async (name, args) => {
      if (name === "get_standing_work") return { job };
      if (name === "update_standing_work") writes.push(args);
      return { ...goals(), unlinkedJobs: [job] };
    });
    await store.loadGoals("biz");
    await store.loadJob("biz", talk.id);
    const open = access => stage(React => jobsScreens(React, store, { access }).JobDetail,
      { businessId: "biz", jobId: talk.id, compact });
    const repeat = view => all(view.draw(), "div").find(row => row.props.role === "menuitem" && words(row) === "Repeat on a schedule");
    const start = view => all(view.draw(), "button").find(button => words(button) === "Start repeating");
    for (const access of [admin, { ...admin, staff: true }, { ...owner, run: false }]) {
      const view = open(access);
      assert.ok(!repeat(view), JSON.stringify({ compact, access }));
      view.close();
    }
    const view = open(owner);
    repeat(view).props.onClick();
    start(view).props.onClick();
    await settle();
    assert.equal(writes.length, 1);
    assert.equal(writes[0].kind, "recurring");
    assert.deepEqual(writes[0].schedule.days, [1]);
    view.close();

    job = { ...talk, version: 3 };
    await store.loadJob("biz", talk.id, { force: true });
    const company = open(admin);
    repeat(company).props.onClick();
    assert.ok(start(company));
    job = { ...job, kind: "recurring", version: 4 };
    await store.loadJob("biz", talk.id, { force: true });
    assert.ok(!start(company));
    assert.ok(!repeat(company));
    company.close();

    job = { ...talk, version: 5 };
    await store.loadJob("biz", talk.id, { force: true });
    const changed = open(admin);
    repeat(changed).props.onClick();
    const submit = start(changed);
    job = { ...job, shared: true, version: 6 };
    submit.props.onClick();
    await settle();
    assert.equal(writes.length, 1, "the final read caught the change before a second write");
    assert.ok(!start(changed));
    changed.close();
  }
});
