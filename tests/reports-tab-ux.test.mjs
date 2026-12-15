// Reports tab UX tests: takeaway rows, unread accuracy, New/Read/Done sections,
// Done -> auto-advance + Undo, keyboard shortcuts, and Buzz UI kit compliance.
// Evaluates src/workspace/reports-tab-*.js directly so this runs without touching
// Astra's shared build output. Fictional businesses only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

function loadReportsModules() {
  const source = [
    read("kit/buzz-ui.js"),
    read("src/workspace/reports-tab-model.js"),
    read("src/workspace/reports-tab-data.js"),
    read("src/workspace/reports-tab-ui.js"),
    "return { reportsIsNew, reportsIsDone, reportsTakeaway, reportsRowSubtitle, reportsRowChips, reportsFilter, reportsSections, reportsNextIdAfterDone, reportsStore, reportsScreens };",
  ].join("\n");
  const factory = new Function(
    "BLACK4_PANEL_ORIGIN",
    "panelUnwrap",
    "reviewsTabFormatAge",
    "reviewsTabProducerLine",
    "workFindJob",
    "workResolveChannel",
    source,
  );
  return factory(
    "https://app.black4.ai",
    (res) => res?.structuredContent?.data ?? res,
    () => "2h ago",
    (p) => (p?.agent ? `By ${p.agent}` : ""),
    () => null,
    () => null,
  );
}

const mod = loadReportsModules();
const {
  reportsIsNew,
  reportsIsDone,
  reportsTakeaway,
  reportsRowSubtitle,
  reportsRowChips,
  reportsFilter,
  reportsSections,
  reportsNextIdAfterDone,
  reportsStore,
  reportsScreens,
} = mod;

const ok = (data, meta) => ({
  structuredContent: { data },
  content: [{ type: "text", text: JSON.stringify({ data }) }],
  ...(meta ? { _meta: meta } : {}),
});
const fail = (message) => ({
  isError: true,
  content: [{ type: "text", text: JSON.stringify({ error: { message } }) }],
});

const mkReport = (id, extra = {}) => ({
  id,
  title: `Report ${id}`,
  kind: "report",
  latestVersion: 1,
  updatedAt: "2026-12-14T15:00:00Z",
  read: false,
  done: false,
  pendingDecisions: 0,
  takeaway: null,
  job: { id: "sw_1", name: "Weekly sales summary" },
  ...extra,
});

test("reports-tab source files strictly obey Buzz UI kit rules (no homemade UI)", () => {
  const homemade = /\bclassName\s*:|\bstyle\s*:|\b(?:h|createElement)\(\s*["'](?:button|input|select|textarea|style)["']/g;
  for (const file of [
    "src/workspace/reports-tab-model.js",
    "src/workspace/reports-tab-data.js",
    "src/workspace/reports-tab-ui.js",
  ]) {
    const matches = read(file).match(homemade) ?? [];
    assert.deepEqual(matches, [], `${file} must not draw homemade UI`);
  }
});

test("reportsIsNew treats read:false reports as unread even with pendingDecisions:0", () => {
  assert.equal(reportsIsNew(mkReport("r1", { read: false, done: false, pendingDecisions: 0 })), true);
  assert.equal(reportsIsNew(mkReport("r2", { read: true, done: false, pendingDecisions: 1 })), false);
  assert.equal(reportsIsNew(mkReport("r3", { read: false, done: true, pendingDecisions: 1 })), false);
  assert.equal(reportsIsNew(mkReport("r4", { read: false, done: false, voided: "2026-12-14T16:00:00Z" })), false);
  // Older Platform Control omitting boolean read falls back to pendingDecisions > 0.
  const legacyUnread = mkReport("r5", { pendingDecisions: 1 });
  delete legacyUnread.read;
  assert.equal(reportsIsNew(legacyUnread), true);
  const legacyRead = mkReport("r6", { pendingDecisions: 0 });
  delete legacyRead.read;
  assert.equal(reportsIsNew(legacyRead), false);
});

test("takeaway leads as the row subtitle, falls back to job name, and never relies on latestNote", () => {
  const withTakeaway = mkReport("r1", {
    title: "Weekly sales — Dec 14",
    takeaway: "  Revenue up 14% WoW; two stockouts flagged on bestsellers.  ",
    job: { id: "sw_sales", name: "Sales watch" },
  });
  assert.equal(reportsTakeaway(withTakeaway), "Revenue up 14% WoW; two stockouts flagged on bestsellers.");
  assert.equal(reportsRowSubtitle(withTakeaway), "Revenue up 14% WoW; two stockouts flagged on bestsellers.");
  assert.deepEqual(reportsRowChips(withTakeaway), [
    { label: "New", tone: "blue" },
    { label: "Sales watch" },
  ]);

  // If the job name is already inside the title, don't duplicate it as an extra chip.
  const sameName = mkReport("r2", {
    title: "Weekly sales summary — Dec 14",
    takeaway: "All 4 stores beat target.",
    read: true,
    job: { id: "sw_1", name: "Weekly sales summary" },
  });
  assert.deepEqual(reportsRowChips(sameName), []);

  // Older report with null takeaway falls back to job name even if staff-only latestNote exists.
  const customerLegacy = mkReport("r3", {
    takeaway: null,
    latestNote: "Staff-only version note must not become subtitle",
    job: { id: "sw_2", name: "Inventory sweep" },
  });
  assert.equal(reportsTakeaway(customerLegacy), null);
  assert.equal(reportsRowSubtitle(customerLegacy), "Inventory sweep");

  const chatReport = mkReport("r4", { takeaway: null, job: null });
  assert.equal(reportsRowSubtitle(chatReport), "Asked for in chat");
});

test("reportsFilter, reportsSections, and reportsNextIdAfterDone order and advance cleanly", () => {
  const rows = [
    mkReport("done-1", { read: true, done: true, updatedAt: "2026-12-14T18:00:00Z", takeaway: "Cleared item" }),
    mkReport("read-old", { read: true, done: false, updatedAt: "2026-12-14T10:00:00Z", takeaway: "Older read" }),
    mkReport("new-old", { read: false, done: false, updatedAt: "2026-12-14T11:00:00Z", takeaway: "Stockout alert" }),
    mkReport("new-latest", { read: false, done: false, updatedAt: "2026-12-14T17:00:00Z", takeaway: "Margin jump" }),
    mkReport("read-new", { read: true, done: false, updatedAt: "2026-12-14T16:00:00Z", takeaway: "Ad pacing steady" }),
  ];

  const active = reportsFilter(rows, { showDone: false });
  assert.deepEqual(active.map((r) => r.id), ["new-latest", "new-old", "read-new", "read-old"]);
  const secs = reportsSections(active);
  assert.deepEqual(secs.map((s) => [s.id, s.label, s.items.length]), [
    ["new", "New", 2],
    ["read", "Read", 2],
  ]);

  // Search matches takeaway text.
  const found = reportsFilter(rows, { showDone: false, query: "stockout" });
  assert.deepEqual(found.map((r) => r.id), ["new-old"]);

  // Auto-advance moves forward, or back when clearing the last item, or null when empty.
  assert.equal(reportsNextIdAfterDone(active, "new-latest"), "new-old");
  assert.equal(reportsNextIdAfterDone(active, "read-old"), "read-new");
  assert.equal(reportsNextIdAfterDone([active[0]], "new-latest"), null);
});

test("reportsStore.mark clears done when restoring a done report back to read and preserves rollback on refusal", async () => {
  let refuse = false;
  const calls = [];
  const call = async (name, args) => {
    calls.push({ name, args });
    if (name === "list_reviews") {
      return ok({
        businessId: "business-crumb",
        reviews: [mkReport("r1", { read: true, done: false })],
        truncated: false,
      });
    }
    if (name === "mark_report") {
      if (refuse) return fail("Permission denied");
      return ok({
        businessId: "business-crumb",
        reviewId: args.reviewId,
        read: args.as !== "new",
        done: args.as === "done",
      });
    }
    if (name === "open_review") {
      return ok(
        {
          kind: "black4_review",
          businessId: "business-crumb",
          assetId: args.assetId,
          focusItemKey: "main",
          items: [{ key: "main", version: 1, takeaway: "Store sales up 9%.", brief: { after: "Full text body." } }],
        },
        {
          "ai.black4/review-card": {
            previews: { main: { url: "https://review.black4.ai/v/tok" } },
            decisionToken: "secret-never-return",
          },
        },
      );
    }
    throw new Error(`unexpected ${name}`);
  };

  const store = reportsStore(call);
  await store.load("business-crumb");
  assert.equal(store.unreadCount("business-crumb"), 0);

  // Mark done, then undo back to read (restores read:true, done:false).
  await store.mark("business-crumb", "r1", "done", 1);
  assert.equal(reportsIsDone(store.stateOf("business-crumb").reports[0]), true);

  await store.mark("business-crumb", "r1", "read", 1);
  const restored = store.stateOf("business-crumb").reports[0];
  assert.equal(restored.read, true);
  assert.equal(restored.done, false);

  // Refusal rolls back optimistic done state.
  refuse = true;
  await assert.rejects(store.mark("business-crumb", "r1", "done", 1));
  assert.equal(store.stateOf("business-crumb").reports[0].done, false);

  // readReport returns preview URL, text, and takeaway without leaking raw metadata.
  const detail = await store.readReport("business-crumb", restored);
  assert.deepEqual(detail, {
    url: "https://review.black4.ai/v/tok",
    text: "Full text body.",
    takeaway: "Store sales up 9%.",
  });
});

test("ReportsView renders New/Read sections, takeaway subtitle, horizontal DecisionBar in wide view, and Undo notice on Done", async () => {
  const reports = [
    mkReport("r1", { title: "Morning pulse", takeaway: "Orders up 18% today.", read: false, done: false, updatedAt: "2026-12-14T18:00:00Z" }),
    mkReport("r2", { title: "Weekly margin check", takeaway: "Shipping recovery steady at 94%.", read: true, done: false, updatedAt: "2026-12-14T14:00:00Z" }),
  ];
  const call = async (name, args) => {
    if (name === "list_reviews") return ok({ businessId: "business-crumb", reviews: reports, truncated: false });
    if (name === "mark_report") return ok({ businessId: "business-crumb", reviewId: args.reviewId, read: args.as !== "new", done: args.as === "done" });
    if (name === "open_review") return ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: "Body" } }] });
    throw new Error(`unexpected ${name}`);
  };

  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });

  // Tiny deterministic React renderer for inspecting component props without jsdom.
  function renderTree(Component, props, stateBag = []) {
    let cursor = 0;
    const React = {
      Fragment: Symbol("Fragment"),
      createElement: (type, p, ...children) => ({ type, props: { ...(p ?? {}), children: children.flat(Infinity).filter((c) => c != null && c !== false) } }),
      useState: (init) => {
        const idx = cursor++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useEffect: () => {},
      useLayoutEffect: () => {},
      useRef: (v) => ({ current: v }),
      useId: () => "id",
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
    };
    const { ReportsView } = reportsScreens(React, store, { openExternal: () => {} });
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
      if (node.props?.children) {
        return { ...node, props: { ...node.props, children: node.props.children.map(expand) } };
      }
      return node;
    };
    return expand(React.createElement(ReportsView, props));
  }

  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (pred(node)) acc.push(node);
    for (const child of node.props?.children ?? []) findAll(child, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (!node || typeof node !== "object") return "";
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  // Wide Split view (`compact: false`): check New & Read headers, takeaway text, keyboard hint, horizontal DecisionBar.
  const wideState = [];
  const wide = renderTree(null, { businessId: "business-crumb", compact: false }, wideState);
  const wideText = textOf(wide);
  assert.match(wideText, /New/);
  assert.match(wideText, /Read/);
  assert.match(wideText, /Orders up 18% today\./);
  assert.match(wideText, /Shipping recovery steady at 94%\./);
  assert.match(wideText, /J \/ K step · D done · R mark read/);
  assert.match(wideText, /1 of 2/);
  assert.match(wideText, /New · nothing to approve/);

  const decisionBars = findAll(wide, (n) => n.props?.role === "group" && n.props?.["aria-label"] === "Decision");
  assert.equal(decisionBars.length, 1);
  assert.equal(decisionBars[0].props.style.flexDirection, "row", "wide Reports DecisionBar must stay horizontal, not stacked");

  // Clicking Done on r1 marks it done, advances to r2, and shows the Marked done Undo notice.
  const doneBtn = findAll(decisionBars[0], (n) => n.type === "button" && textOf(n).trim() === "Done")[0];
  assert.ok(doneBtn, "Done button present");
  doneBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  const afterDone = renderTree(null, { businessId: "business-crumb", compact: false }, wideState);
  const afterDoneText = textOf(afterDone);
  assert.match(afterDoneText, /Marked done/);
  assert.match(afterDoneText, /Undo/);
  assert.match(afterDoneText, /Weekly margin check/);

  // Compact side-panel detail view: DecisionBar stacks neatly and Back button is present.
  const compactTree = renderTree(null, { businessId: "business-crumb", compact: true, params: { reportId: "r2" } }, []);
  const compactBars = findAll(compactTree, (n) => n.props?.role === "group" && n.props?.["aria-label"] === "Decision");
  assert.equal(compactBars.length, 1);
  assert.equal(compactBars[0].props.style.flexDirection, "column", "compact side-panel DecisionBar stacks");
  const backBtn = findAll(compactTree, (n) => n.props?.["aria-label"] === "Back to reports");
  assert.equal(backBtn.length, 1);
});

test("Reports keyboard shortcuts ignore chat focus, modal dialogs, editable controls, and held keys, and fire only when Reports Surface owns focus", async () => {
  const reports = [
    mkReport("r1", { title: "Morning pulse", read: false, done: false, updatedAt: "2026-12-14T18:00:00Z" }),
    mkReport("r2", { title: "Weekly margin check", read: false, done: false, updatedAt: "2026-12-14T14:00:00Z" }),
  ];
  const marks = [];
  const call = async (name, args) => {
    if (name === "list_reviews") return ok({ businessId: "business-crumb", reviews: reports, truncated: false });
    if (name === "mark_report") {
      marks.push(args);
      return ok({ businessId: "business-crumb", reviewId: args.reviewId, read: args.as !== "new", done: args.as === "done" });
    }
    if (name === "open_review") return ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: "Body" } }] });
    throw new Error(`unexpected ${name}`);
  };
  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });

  let keyHandler = null;
  const origAdd = globalThis.addEventListener;
  const origRemove = globalThis.removeEventListener;
  const origDoc = globalThis.document;
  const surfaceNode = { contains: (node) => node === insideButton || node === insideSearch };
  const insideButton = { tagName: "BUTTON", getAttribute: () => null, closest: () => null };
  const insideSearch = { tagName: "INPUT", getAttribute: () => "searchbox", closest: () => null };
  const chatComposer = { tagName: "DIV", isContentEditable: true, getAttribute: () => "textbox", closest: () => null };
  let modalOpen = false;
  let activeEl = chatComposer;

  globalThis.addEventListener = (type, fn) => { if (type === "keydown") keyHandler = fn; };
  globalThis.removeEventListener = () => {};
  globalThis.document = {
    get activeElement() { return activeEl; },
    querySelector: (sel) => (modalOpen && sel.includes("dialog") ? { role: "dialog" } : null),
  };

  try {
    const stateBag = [];
    const refBag = [];
    let stateCursor = 0;
    let refCursor = 0;
    const React = {
      Fragment: Symbol("Fragment"),
      createElement: (type, p, ...children) => ({ type, props: { ...(p ?? {}), children: children.flat(Infinity).filter((c) => c != null && c !== false) } }),
      useState: (init) => {
        const idx = stateCursor++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useEffect: (fn) => { fn(); },
      useLayoutEffect: () => {},
      useRef: (v) => {
        const idx = refCursor++;
        if (!(idx in refBag)) refBag[idx] = { current: v };
        return refBag[idx];
      },
      useId: () => "id",
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
    };
    const { ReportsView } = reportsScreens(React, store, { openExternal: () => {} });
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
      if (node.props?.children) return { ...node, props: { ...node.props, children: node.props.children.map(expand) } };
      return node;
    };
    const tree = expand(React.createElement(ReportsView, { businessId: "business-crumb", compact: false }));
    assert.equal(typeof keyHandler, "function", "wide Reports registers keydown listener");

    const surfaceEl = (function findSurface(n) {
      if (!n || typeof n !== "object") return null;
      if (n.props?.role === "region" && n.props?.["aria-label"] === "Black 4 reports") return n;
      for (const c of n.props?.children ?? []) { const hit = findSurface(c); if (hit) return hit; }
      return null;
    })(tree);
    assert.ok(surfaceEl, "ReportsView wraps Split in ui.Surface");

    const fire = (key, { target = insideButton, repeat = false } = {}) => {
      let prevented = false;
      keyHandler({ key, target, repeat, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => { prevented = true; } });
      return prevented;
    };

    // 1. Before Reports Surface receives focus (chat owns focus): D and R must NOT write.
    activeEl = chatComposer;
    assert.equal(fire("d", { target: chatComposer }), false);
    assert.equal(fire("r", { target: chatComposer }), false);
    assert.equal(marks.length, 0);

    // Focus enters Reports Surface.
    activeEl = insideButton;
    surfaceEl.props.onFocus({ currentTarget: surfaceNode });

    // 2. Modal dialog open: D and R must NOT write even while Surface previously had focus.
    modalOpen = true;
    assert.equal(fire("d", { target: insideButton }), false);
    assert.equal(fire("r", { target: insideButton }), false);
    assert.equal(marks.length, 0);
    modalOpen = false;

    // 3. Editable search input inside Reports Surface: D and R must NOT write.
    activeEl = insideSearch;
    assert.equal(fire("d", { target: insideSearch }), false);
    assert.equal(fire("r", { target: insideSearch }), false);
    assert.equal(marks.length, 0);

    // 4. Held/repeating key (event.repeat === true): D and R must NOT write.
    activeEl = insideButton;
    assert.equal(fire("d", { target: insideButton, repeat: true }), false);
    assert.equal(fire("r", { target: insideButton, repeat: true }), false);
    assert.equal(marks.length, 0);

    // 5. Genuine single press while Reports Surface owns focus: R marks read, D marks done.
    assert.equal(fire("r", { target: insideButton, repeat: false }), true);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(marks, [{ businessId: "business-crumb", reviewId: "r1", as: "read" }]);

    // Blur back out to chat: D must NOT write.
    surfaceEl.props.onBlur({ currentTarget: surfaceNode, relatedTarget: chatComposer });
    activeEl = chatComposer;
    assert.equal(fire("d", { target: chatComposer, repeat: false }), false);
    assert.equal(marks.length, 1);

    // Re-focus Surface and press D once -> marks done.
    activeEl = insideButton;
    surfaceEl.props.onFocus({ currentTarget: surfaceNode });
    assert.equal(fire("d", { target: insideButton, repeat: false }), true);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(marks.at(-1), { businessId: "business-crumb", reviewId: "r1", as: "done" });
  } finally {
    globalThis.addEventListener = origAdd;
    globalThis.removeEventListener = origRemove;
    globalThis.document = origDoc;
  }
});
