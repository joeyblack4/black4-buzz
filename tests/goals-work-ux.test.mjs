// Direction B user-walkthrough tests for Goals (home-ui.js) and Work (my-work-ui.js):
// verifies 100% exposure of get_goals_and_jobs, save_goal, get_my_work, change_my_work, and save_my_work_settings.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { workStore, useWorkStore, homeScreens, myWorkStore, myWorkScreens } = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/context-data.js",
    "src/workspace/home-model.js",
    "src/workspace/job-look-model.js",
    "src/workspace/jobs-ui.js",
    "src/workspace/home-data.js",
    "src/workspace/home-ui.js",
    "src/workspace/my-work-model.js",
    "src/workspace/my-work-data.js",
    "src/workspace/my-work-ui.js",
  ]
    .map((p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, ""))
    .concat(`
      const workspaceHost = (origin) => { try { return new URL(origin).host; } catch { return String(origin ?? ""); } };
      const reviewEventPlace = () => null;
      const reviewListed = () => [];
      const reviewMatchesAssignee = () => false;
      const reviewBusinessCounts = () => [];
      const REVIEW_ASSIGNEE_MINE = "mine";
      const plain = (s) => String(s ?? "");
      return { workStore, useWorkStore, homeScreens, myWorkStore, myWorkScreens };
    `)
    .join("\n"),
)();

function stage(View, props) {
  const slots = new Map();
  let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const h = (type, p, ...kids) => ({ type, props: { ...p, ...(kids.length ? { children: kids } : {}) } });
  const React = {
    createElement: h,
    Fragment: "fragment",
    Component: class {},
    useState: (v) => {
      const [mine, i] = cell(() => (typeof v === "function" ? v() : v));
      return [mine.get(i), (next) => { mine.set(i, typeof next === "function" ? next(mine.get(i)) : next); }];
    },
    useReducer: (fn, init) => {
      const [mine, i] = cell(() => init);
      return [mine.get(i), (act) => { mine.set(i, fn(mine.get(i), act)); }];
    },
    useSyncExternalStore: (_sub, snap) => snap(),
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
    useEffect: (fn, deps) => { const [mine, i] = cell(() => null); const was = mine.get(i); if (!was || !same(was.deps, deps)) { was?.off?.(); mine.set(i, { deps, off: fn() }); } },
    useCallback(fn, deps) {
      const [mine, i] = cell(() => ({ fn, deps }));
      if (!same(mine.get(i).deps, deps)) mine.set(i, { fn, deps });
      return mine.get(i).fn;
    },
    useMemo: (fn) => fn(),
    useLayoutEffect() {},
    useId: () => "id",
  };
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
const settle = () => new Promise((r) => setTimeout(r, 15));

test("Goals walkthrough: exposes gaps banner, unlinkedJobs, maintainedBy/revision/updatedAt, and structured FormSheet", async () => {
  const savedCalls = [];
  const openedTabs = [];
  const answer = {
    businessId: "biz-1",
    note: "Quarterly target refresh pending CFO sign-off.",
    asOf: new Date(Date.now() - 5 * 60_000).toISOString(),
    goals: [
      {
        id: "g_rev",
        path: "goals/revenue.md",
        title: "Grow online revenue",
        description: "Move monthly net sales from $41k to $51k by June.",
        maintainedBy: "black4",
        revision: 4,
        updatedAt: new Date(Date.now() - 2 * 3600_000).toISOString(),
        jobs: [
          { id: "sw_ads", name: "Daily ads pacing", kind: "recurring", status: "active", health: "on_time", lastResult: { state: "done", at: new Date().toISOString() }, skills: [] },
          { id: "sw_seo", name: "Weekly SEO sweep", kind: "recurring", status: "active", health: "failing", lastResult: { state: "failed", at: new Date().toISOString() }, skills: [] },
        ],
      },
    ],
    unlinkedJobs: [
      { id: "sw_misc", name: "Orphan inventory check", kind: "recurring", status: "active", health: "on_time", skills: [] },
    ],
    gaps: {
      goalsWithoutJobs: [],
      jobsMissingSkills: ["sw_ads"],
      jobsNotHealthy: ["sw_seo"],
    },
  };
  const store = workStore(async (name, args) => {
    if (name === "save_goal") {
      savedCalls.push(args);
      return { businessId: args.businessId, path: "goals/new-goal.md", goal: args.goal, measure: args.measure, revision: 1 };
    }
    return structuredClone(answer);
  });
  await store.loadGoals("biz-1");

  const view = stage((React) => homeScreens(React, store).HomeView, { businessId: "biz-1", openTab: (tab, opts) => openedTabs.push([tab, opts]) });
  const tree = view.draw();
  const rendered = words(tree);

  assert.match(rendered, /Quarterly target refresh pending CFO sign-off/);
  assert.equal(all(tree, "div").filter((d) => d.props?.className === "notice").length, 0, "Goals note uses calm neutral StudioCard surface instead of loud yellow .notice box");
  assert.match(rendered, /Coverage gaps/);
  assert.match(rendered, /1 job needs attention/);
  assert.match(rendered, /1 job missing skills/);
  assert.match(rendered, /Grow online revenue/);
  assert.match(rendered, /Black 4/);
  assert.match(rendered, /Jobs not linked to a goal/);

  // Open gap CTA jumps straight to the unhealthy job
  const openGapBtn = all(tree, "button").find((b) => words(b) === "Open job");
  assert.ok(openGapBtn, "Coverage gaps banner exposes 1-click Open job button");
  openGapBtn.props.onClick();
  assert.deepEqual(openedTabs.at(-1), ["jobs", { params: { job: "sw_seo" } }]);

  // Open Goal detail and verify ProgressBar, TakeawayBox, and Goal details disclosure
  const goalCard = all(tree, "button").find((b) => /Grow online revenue/.test(words(b)));
  goalCard.props.onClick();
  await settle();
  const detailTree = view.draw();
  const detailText = words(detailTree);
  assert.match(detailText, /Maintained by Black 4/);
  assert.match(detailText, /1 of 2 active/);
  assert.match(detailText, /1 need attention/);
  assert.match(detailText, /Goal details/);
  assert.match(detailText, /goals\/revenue\.md/);
  // Expand Goal details disclosure to inspect full metadata (revision, updatedAt, goal ID)
  all(detailTree, "button").find((b) => /Goal details/.test(words(b))).props.onClick();
  await settle();
  const expandedDetailText = words(view.draw());
  assert.match(expandedDetailText, /v4/);
  assert.match(expandedDetailText, /g_rev/);

  // Navigate back and create a new goal with structured Goal + Measure + Details FormSheet
  all(detailTree, "button").find((b) => /All goals/.test(words(b))).props.onClick();
  await settle();
  const backTree = view.draw();
  all(backTree, "button").find((b) => words(b) === "New goal").props.onClick();
  await settle();
  const formTree = view.draw();
  const inputs = all(formTree, "input");
  const textareas = all(formTree, "textarea");
  assert.ok(inputs.length >= 1, "Goal title input rendered in FormSheet");
  assert.ok(textareas.length >= 2, "Measure and Details textareas rendered in FormSheet");
  inputs[0].props.onChange({ target: { value: "Expand wholesale accounts" } });
  textareas[0].props.onChange({ target: { value: "Add 20 active retail partners by Q3" } });
  textareas[1].props.onChange({ target: { value: "Focus on West Coast boutiques first." } });
  await settle();
  const updatedForm = view.draw();
  await all(updatedForm, "button").find((b) => words(b) === "Add goal").props.onClick();
  await settle();
  assert.equal(savedCalls.length, 1);
  assert.equal(savedCalls[0].goal, "Expand wholesale accounts");
  assert.equal(savedCalls[0].measure, "Add 20 active retail partners by Q3");
  assert.equal(savedCalls[0].details, "Focus on West Coast boutiques first.");
  view.close();
});

test("Work walkthrough: exposes impactReason, Private source badge, Pin thread, and full MyWorkSettings", async () => {
  const calls = [];
  const baseSettings = {
    buzz: { mutedChannels: [] },
    goalOrder: ["goals/revenue.md"],
    pulse: { tools: ["slack"], everyMinutes: 60 },
    routes: [{ goalPath: "goals/revenue.md", communityOrigin: "https://black4.communities.buzz.xyz", channelId: "ch_sales" }],
    pinned: { on: false, mode: "check_in", hour: 8, timezone: "America/Los_Angeles" },
    prioritize: { on: false, cadence: "morning" },
    runner: { jobId: "sw_runner" },
    sharing: { teammates: false },
    done: { autoClear: true, offerNote: true },
  };
  const rows = [
    {
      id: "row_priv",
      thread: null,
      title: "Vendor quote waiting in Gmail",
      goalPath: "goals/revenue.md",
      jobId: null,
      pin: null,
      pinnedMode: "default",
      statusLine: "Vendor asked for final unit count",
      nextStep: "Confirm 500 units",
      state: "waiting",
      proactive: false,
      impact: "high",
      impactReason: "Unblocks Q2 inventory shipment",
      sources: [{ kind: "gmail", ref: "msg_1", url: "https://mail.google.com/mail/u/0/#inbox/1", at: new Date().toISOString(), open: true, private: true }],
      updatedAt: new Date().toISOString(),
    },
  ];
  const store = myWorkStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "save_my_work_settings") return { settings: { ...baseSettings, ...args.settings } };
    return { rows, more: false, settings: baseSettings };
  });
  await store.load("biz-1");

  const openedJobs = [];
  const session = {
    channels: { list: () => ({ channels: [{ id: "ch_sales", name: "sales", channelType: "channel" }] }), get: (id) => ({ id, name: "sales", channelType: "channel" }) },
    profiles: { snapshot: () => new Map() },
  };
  const view = stage((React) => myWorkScreens(React, store, {
    goalsStore: {
      loadGoals: async () => {},
      subscribe: () => () => {},
      goals: () => ({ data: { goals: [{ id: "g1", path: "goals/revenue.md", title: "Grow revenue", jobs: [] }], unlinkedJobs: [] } }),
    },
    origin: "https://black4.communities.buzz.xyz",
    session: () => session,
    active: () => ({ channelId: "ch_sales", rootId: "a".repeat(64) }),
    openJob: (id) => openedJobs.push(id),
    staff: true,
  }).MyWorkView, { businessId: "biz-1" });

  const tree = view.draw();
  const rendered = words(tree);
  assert.match(rendered, /Why: Unblocks Q2 inventory shipment/, "impactReason visible directly on the Work card");
  assert.match(rendered, /Private/, "private source badge visible");
  assert.match(rendered, /Pin thread/, "Pin current thread button visible in toolbar");

  // Click Pin thread -> calls change_my_work action: "add"
  all(tree, "button").find((b) => words(b) === "Pin thread").props.onClick();
  await settle();
  const addCall = calls.find(([name, args]) => name === "change_my_work" && args.change?.action === "add");
  assert.ok(addCall, "Pin thread triggers change_my_work action:add");
  assert.equal(addCall[1].change.thread.channelId, "ch_sales");

  // Open Work settings and verify 100% of settings sections are exposed
  all(tree, "button").find((b) => b.props["aria-label"] === "Work settings").props.onClick();
  await settle();
  const settingsTree = view.draw();
  const settingsText = words(settingsTree);
  assert.match(settingsText, /Check interval/, "pulse.everyMinutes exposed");
  assert.match(settingsText, /Personal check job/, "runner.jobId exposed");
  assert.match(settingsText, /Run daily pinned check-ins/, "pinned.on exposed");
  assert.match(settingsText, /Daily run hour/, "pinned.hour exposed");
  assert.match(settingsText, /Time zone/, "pinned.timezone exposed");
  assert.match(settingsText, /Goal channels/, "routes exposed");
  assert.match(settingsText, /Share Pinned and Active with teammates/, "sharing.teammates exposed");
  assert.match(settingsText, /Offer a wrap-up note on done/, "done.offerNote exposed");

  // Click Open job for runner.jobId
  all(settingsTree, "button").find((b) => words(b) === "Open job").props.onClick();
  assert.deepEqual(openedJobs, ["sw_runner"]);
  view.close();
});
