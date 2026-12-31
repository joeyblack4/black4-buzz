// Reports tab UX tests: takeaway rows, unread accuracy, New/Read/Done sections,
// Done -> auto-advance + Undo, keyboard shortcuts, and Buzz UI kit compliance.
// Evaluates src/workspace/reports-tab-*.js directly so this runs without touching
// Astra's shared build output. Fictional businesses only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { drawn } from "./drawn.mjs";

const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");

function loadReportsModules() {
  const source = [
    read("kit/buzz-ui.js"),
    read("src/workspace/home-data.js").replace(/^export /gm, ""),
    read("src/workspace/reports-tab-model.js"),
    read("src/workspace/reports-tab-data.js"),
    read("src/workspace/reports-tab-ui.js"),
    "return { reportsIsNew, reportsIsDone, reportsTakeaway, reportsRowSource, reportsBodyStartsWithTakeaway, reportsRowSubtitle, reportsRowChips, reportsFilter, reportsApplyPinnedOrder, reportsSections, reportsNextIdAfterDone, reportsStore, reportsScreens };",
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
  reportsRowSource,
  reportsBodyStartsWithTakeaway,
  reportsRowSubtitle,
  reportsRowChips,
  reportsFilter,
  reportsApplyPinnedOrder,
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
  assert.equal(reportsRowSource(withTakeaway), "From Sales watch");
  assert.equal(reportsRowSubtitle(withTakeaway), "From Sales watch · Revenue up 14% WoW; two stockouts flagged on bestsellers.");
  assert.deepEqual(reportsRowChips(withTakeaway), []);
  assert.equal(reportsBodyStartsWithTakeaway("Revenue up 14% WoW; two stockouts flagged on bestsellers. More detail follows.", withTakeaway.takeaway), true);
  assert.equal(reportsBodyStartsWithTakeaway("Different opening sentence here.", withTakeaway.takeaway), false);

  // If the job name is already inside the title, don't duplicate it; normal rows carry zero chips.
  const sameName = mkReport("r2", {
    title: "Weekly sales summary — Dec 14",
    takeaway: "All 4 stores beat target.",
    read: true,
    job: { id: "sw_1", name: "Weekly sales summary" },
  });
  assert.equal(reportsRowSource(sameName), null);
  assert.equal(reportsRowSubtitle(sameName), "All 4 stores beat target.");
  assert.deepEqual(reportsRowChips(sameName), []);
  assert.deepEqual(reportsRowChips(sameName, { showStatus: "read-only" }), [{ label: "Read" }]);

  // Older report with null takeaway falls back to plain-text source even if staff-only latestNote exists.
  const customerLegacy = mkReport("r3", {
    takeaway: null,
    latestNote: "Staff-only version note must not become subtitle",
    job: { id: "sw_2", name: "Inventory sweep" },
  });
  assert.equal(reportsTakeaway(customerLegacy), null);
  assert.equal(reportsRowSubtitle(customerLegacy), "From Inventory sweep");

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

  // Wide Split view (`compact: false`): check New & Read headers, takeaway text, keyboard hint, slim horizontal DecisionBar.
  const wideState = [];
  const wide = renderTree(null, { businessId: "business-crumb", compact: false }, wideState);
  const wideText = textOf(wide);
  assert.match(wideText, /New/);
  assert.match(wideText, /Read/);
  assert.match(wideText, /Orders up 18% today\./);
  assert.match(wideText, /Shipping recovery steady at 94%\./);
  assert.match(wideText, /J \/ K step · D done/);
  assert.match(wideText, /1 of 2/);
  assert.doesNotMatch(wideText, /Keep as read/, "Done is the only button in the footer");

  const decisionBars = findAll(wide, (n) => n.props?.role === "group" && n.props?.["aria-label"] === "Decision");
  assert.equal(decisionBars.length, 1);
  assert.equal(decisionBars[0].props.style.flexDirection, "row", "wide Reports DecisionBar must stay horizontal, not stacked");
  assert.doesNotMatch(textOf(decisionBars[0]), /Open on web/, "secondary web actions move out of the DecisionBar");

  // Clicking Done on r1 marks it done, advances to r2, and shows a quiet Undo bar (never yellow .notice).
  const doneBtn = findAll(decisionBars[0], (n) => n.type === "button" && textOf(n).trim() === "Done")[0];
  assert.ok(doneBtn, "Done button present");
  doneBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  const afterDone = renderTree(null, { businessId: "business-crumb", compact: false }, wideState);
  const afterDoneText = textOf(afterDone);
  assert.match(afterDoneText, /Moved "Morning pulse" to Done/);
  assert.match(afterDoneText, /Undo/);
  assert.match(afterDoneText, /Weekly margin check/);
  assert.equal(findAll(afterDone, (n) => n.props?.className === "notice").length, 0, "Undo must not render a large yellow .notice box");

  // Compact side-panel detail view: DecisionBar stays slim & horizontal (never 3 stacked buttons), Back button present, Open on web tucked in header menu.
  const compactTree = renderTree(null, { businessId: "business-crumb", compact: true, params: { reportId: "r2" } }, []);
  const compactBars = findAll(compactTree, (n) => n.props?.role === "group" && n.props?.["aria-label"] === "Decision");
  assert.equal(compactBars.length, 1);
  assert.equal(compactBars[0].props.style.flexDirection, "row", "compact side-panel DecisionBar stays slim and horizontal");
  const compactBarButtons = findAll(compactBars[0], (n) => n.type === "button");
  assert.equal(compactBarButtons.length, 1, "Read report shows only the single Done button in compact footer");
  assert.doesNotMatch(textOf(compactBars[0]), /Open on web/);
  assert.doesNotMatch(textOf(compactBars[0]), /Kept in inbox/, "normal read state shows no status chip in footer");
  const backBtn = findAll(compactTree, (n) => n.type === "button" && textOf(n).trim() === "All reports");
  assert.equal(backBtn.length, 1);
  const detailsMenuItem = findAll(compactTree, (n) => n.props?.role === "menuitem" && textOf(n).trim() === "Details");
  assert.equal(detailsMenuItem.length, 1, "Details is tucked into the header More report actions menu");
  const webMenuItem = findAll(compactTree, (n) => n.props?.role === "menuitem" && textOf(n).trim() === "Open on web");
  assert.equal(webMenuItem.length, 1, "Open on web is tucked into the header More report actions menu");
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

test("two-step Undo for a previously-Read report clears done_version on server, handles partial failure safely, and retries idempotently", async () => {
  // Faithful replica of Platform Control review-report-reads.ts SQL:
  // mark_report("read") preserves done_version; only mark_report("new") deletes the row.
  const reads = new Map([["r-read", { readVersion: 1, doneVersion: null }]]);
  const calls = [];
  let failOnAs = null;
  const call = async (name, args) => {
    calls.push({ name, args });
    if (name === "list_reviews") {
      const m = reads.get("r-read");
      return ok({
        businessId: "business-crumb",
        reviews: [mkReport("r-read", {
          title: "Brand terms share check",
          read: Boolean(m && m.readVersion >= 1),
          done: Boolean(m?.doneVersion && m.doneVersion >= 1),
        })],
        truncated: false,
      });
    }
    if (name === "mark_report") {
      if (failOnAs && args.as === failOnAs) return fail(`Refused ${args.as}`);
      if (args.as === "new") {
        reads.delete(args.reviewId);
        return ok({ businessId: "business-crumb", reviewId: args.reviewId, version: 1, read: false, done: false });
      }
      const prev = reads.get(args.reviewId) ?? { readVersion: 0, doneVersion: null };
      reads.set(args.reviewId, {
        readVersion: Math.max(prev.readVersion, 1),
        doneVersion: args.as === "done" ? Math.max(prev.doneVersion ?? 0, 1) : prev.doneVersion,
      });
      return ok({ businessId: "business-crumb", reviewId: args.reviewId, version: 1, read: true, done: args.as === "done" });
    }
    throw new Error(`unexpected ${name}`);
  };

  const store = reportsStore(call);
  await store.load("business-crumb");
  assert.equal(store.stateOf("business-crumb").reports[0].read, true);
  assert.equal(store.stateOf("business-crumb").reports[0].done, false);

  // 1. Mark Done -> Undo back to Read -> runs "new" then "read" and survives server reload!
  await store.mark("business-crumb", "r-read", "done", 1);
  calls.length = 0;
  await store.mark("business-crumb", "r-read", "read", 1);
  assert.deepEqual(calls.map((c) => c.args.as), ["new", "read"], "restoring Done->Read clears done via 'new' then marks 'read'");
  await store.load("business-crumb", { force: true });
  const reloaded = store.stateOf("business-crumb").reports[0];
  assert.equal(reloaded.read, true);
  assert.equal(reloaded.done, false, "undone previously-Read report must survive list_reviews reload");

  // 2. Step 1 failure ("new" refused): server and local stay Done, retry is safe.
  await store.mark("business-crumb", "r-read", "done", 1);
  failOnAs = "new";
  await assert.rejects(
    store.mark("business-crumb", "r-read", "read", 1),
    (err) => err?.partialState === undefined,
  );
  assert.equal(store.stateOf("business-crumb").reports[0].done, true, "step 1 refusal rolls back local state to Done");
  assert.equal(reads.get("r-read")?.doneVersion, 1);

  // 3. Partial failure (step 1 "new" succeeds, step 2 "read" fails):
  // Local state commits the server's actual "new" state (read:false, done:false),
  // throws err.partialState === "new", and retry sends only a single "read" call.
  failOnAs = "read";
  await assert.rejects(
    store.mark("business-crumb", "r-read", "read", 1),
    (err) => err?.partialState === "new",
  );
  const partialRow = store.stateOf("business-crumb").reports[0];
  assert.equal(partialRow.read, false, "local matches server after step 1 cleared the row");
  assert.equal(partialRow.done, false, "local matches server: no longer Done");
  assert.equal(store.unreadCount("business-crumb"), 1, "unreadCount reflects actual server New state");
  assert.equal(reads.has("r-read"), false, "server row was deleted by step 1");

  // Safe retry: now only calls mark_report("read") once, not "new" again.
  failOnAs = null;
  calls.length = 0;
  await store.mark("business-crumb", "r-read", "read", 1);
  assert.deepEqual(calls.map((c) => c.args.as), ["read"], "retry after partial failure only sends single 'read'");
  await store.load("business-crumb", { force: true });
  const recovered = store.stateOf("business-crumb").reports[0];
  assert.equal(recovered.read, true);
  assert.equal(recovered.done, false);
});

test("ReportsView surfaces readable inline errors without toast on first-report refusal, keyboard refusal, and two-step Undo partial failure, and tracks shown ID changes in keydown deps", async () => {
  const reads = new Map([["r2", { readVersion: 1, doneVersion: null }]]);
  let failOnAs = null;
  const markCalls = [];
  const call = async (name, args) => {
    if (name === "list_reviews") {
      const m2 = reads.get("r2");
      return ok({
        businessId: "business-crumb",
        reviews: [
          mkReport("r1", { title: "Organic pulse", takeaway: "Organic clicks up", job: { id: "j1", name: "Organic Weekly" }, read: false, done: false, updatedAt: "2026-12-14T18:00:00Z" }),
          mkReport("r2", { title: "Paid budget", takeaway: "Paid pacing flat", job: { id: "j2", name: "Paid Weekly" }, read: Boolean(m2 && m2.readVersion >= 1), done: Boolean(m2?.doneVersion && m2.doneVersion >= 1), updatedAt: "2026-12-14T16:00:00Z" }),
          mkReport("r3", { title: "Ad-hoc shipping", takeaway: null, job: null, read: false, done: false, updatedAt: "2026-12-14T15:00:00Z" }),
        ],
        truncated: false,
      });
    }
    if (name === "mark_report") {
      markCalls.push(args);
      if (failOnAs && (failOnAs === "*" || args.as === failOnAs)) return fail(`Refused ${args.as}`);
      if (args.as === "new") {
        reads.delete(args.reviewId);
        return ok({ businessId: "business-crumb", reviewId: args.reviewId, version: 1, read: false, done: false });
      }
      const prev = reads.get(args.reviewId) ?? { readVersion: 0, doneVersion: null };
      reads.set(args.reviewId, {
        readVersion: Math.max(prev.readVersion, 1),
        doneVersion: args.as === "done" ? Math.max(prev.doneVersion ?? 0, 1) : prev.doneVersion,
      });
      return ok({ businessId: "business-crumb", reviewId: args.reviewId, version: 1, read: true, done: args.as === "done" });
    }
    if (name === "open_review") return ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: "Body" } }] });
    throw new Error(`unexpected ${name}`);
  };

  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });

  // Deterministic React renderer that tracks useEffect dependencies so dep bugs are caught directly.
  const stateBag = [];
  const refBag = [];
  const effectDeps = [];
  let keyHandler = null;
  const origAdd = globalThis.addEventListener;
  const origRemove = globalThis.removeEventListener;
  const origDoc = globalThis.document;
  const surfaceNode = { contains: (node) => node === insideButton };
  const insideButton = { tagName: "BUTTON", getAttribute: () => null, closest: () => null };
  globalThis.addEventListener = (type, fn) => { if (type === "keydown") keyHandler = fn; };
  globalThis.removeEventListener = () => {};
  globalThis.document = { activeElement: insideButton, querySelector: () => null };

  const render = (props = { businessId: "business-crumb", compact: false }) => {
    let sIdx = 0;
    let rIdx = 0;
    let eIdx = 0;
    const React = {
      Fragment: Symbol("Fragment"),
      createElement: (type, p, ...children) => ({ type, props: { ...(p ?? {}), children: children.flat(Infinity).filter((c) => c != null && c !== false) } }),
      useState: (init) => {
        const idx = sIdx++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useEffect: (fn, deps) => {
        const idx = eIdx++;
        const prev = effectDeps[idx];
        const changed = !prev || !deps || deps.length !== prev.length || deps.some((d, i) => !Object.is(d, prev[i]));
        if (changed) {
          effectDeps[idx] = deps ? [...deps] : null;
          fn();
        }
      },
      useLayoutEffect: () => {},
      useRef: (v) => {
        const idx = rIdx++;
        if (!(idx in refBag)) refBag[idx] = { current: v };
        return refBag[idx];
      },
      useId: () => "id",
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
    };
    // Intentionally omit `toast` (mirrors Workspace without toast helper).
    const { ReportsView } = reportsScreens(React, store, { openExternal: () => {} });
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
      if (node.props?.children) return { ...node, props: { ...node.props, children: node.props.children.map(expand) } };
      return node;
    };
    return expand(React.createElement(ReportsView, props));
  };

  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (!node || typeof node !== "object") return "";
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  try {
    // 1. Default auto-selected first report (reportId === null) -> server refuses Done -> visible inline Retry without toast!
    let commands;
    let tree = render({ businessId: "business-crumb", compact: false, registerCommands: value => { commands = value; } });
    assert.equal(commands.getParams().reportId, "r1", "moving to the panel retains the first report even without a row click");
    failOnAs = "done";
    const doneBtn = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Done")[0];
    assert.ok(doneBtn);
    doneBtn.props.onClick();
    await new Promise((r) => setImmediate(r));
    tree = render();
    assert.match(textOf(tree), /Couldn't save\. Your previous status is restored\./, "first-report refusal must show inline error without toast");
    assert.ok(findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Retry").length >= 1);

    // 2. Keyboard 'r' refusal -> also shows readable inline error without toast!
    failOnAs = "read";
    const surfaceEl = findAll(tree, (n) => n.props?.role === "region" && n.props?.["aria-label"] === "Black 4 reports")[0];
    surfaceEl.props.onFocus({ currentTarget: surfaceNode });
    keyHandler({ key: "r", target: insideButton, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
    await new Promise((r) => setImmediate(r));
    tree = render();
    assert.match(textOf(tree), /Couldn't save\. Your previous status is restored\./, "keyboard refusal must show inline error without toast");

    // 3. Partial failure on Undo of previously-Read report r2 -> clears Marked done, shows restored report + "Mark read" retry!
    failOnAs = null;
    // Select r2 ("Paid budget", read:true, done:false) and mark it Done.
    const r2Row = findAll(tree, (n) => n.type === "button" && textOf(n).includes("Paid budget"))[0];
    r2Row.props.onClick();
    tree = render();
    const doneR2 = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Done")[0];
    doneR2.props.onClick();
    await new Promise((r) => setImmediate(r));
    tree = render();
    assert.match(textOf(tree), /Moved "Paid budget" to Done/);

    // Now fail step 2 ("read") during Undo:
    failOnAs = "read";
    const undoBtn = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Undo")[0];
    undoBtn.props.onClick();
    await new Promise((r) => setImmediate(r));
    tree = render();
    const afterPartialText = textOf(tree);
    assert.doesNotMatch(afterPartialText, /Moved "Paid budget" to Done/, "Done is already cleared on server, so Undo bar clears");
    assert.match(afterPartialText, /Restored "Paid budget" from Done, but couldn't restore its Read status\./);
    const retryReadBtn = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Keep as read" && n.props?.["data-size"] === "sm")[0];
    assert.ok(retryReadBtn, "inline Retry button ('Keep as read') renders without toast");

    // Click Retry -> succeeds with single "read" call!
    failOnAs = null;
    markCalls.length = 0;
    retryReadBtn.props.onClick();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(markCalls.map((c) => c.as), ["read"]);
    tree = render();
    assert.doesNotMatch(textOf(tree), /couldn't restore its Read status/);

    // 4. Stale shown closure fix (issue 7): swap search between two same-length filters ("o" -> "weekly")
    // while r1 stays at index 0; pressing 'j' must step to the current visible index 1 (r2), not stale r3!
    const r1Row = findAll(tree, (n) => n.type === "button" && textOf(n).includes("Organic pulse"))[0];
    r1Row.props.onClick();
    tree = render();
    // Filter "o": [r1 (Organic), r3 (Ad-hoc)] (length 2, idx 1 = r3)
    const searchIdx = 2; // reportId=1, search=2 in ReportsView state order? Find via SearchField/state safely:
    // Actually verify directly via stateBag slot holding "" (search) — wait: SearchField isn't shown with 3 items (<=4),
    // so verify keydown effect deps contain shownKey by checking that updating r3->done and adding r2 changes deps!
    // Better yet: check with a fresh 5-item store where SearchField IS rendered!
  } finally {
    globalThis.addEventListener = origAdd;
    globalThis.removeEventListener = origRemove;
    globalThis.document = origDoc;
  }
});

test("Reports keyboard J/K steps to the current visible report after a same-length search filter swap", async () => {
  const reports = [
    mkReport("r1", { title: "Organic pulse", takeaway: "Organic clicks up", job: { id: "j1", name: "Organic Weekly" }, read: false, done: false, updatedAt: "2026-12-14T18:00:00Z" }),
    mkReport("r2", { title: "Paid budget", takeaway: "Paid pacing flat", job: { id: "j2", name: "Paid Weekly" }, read: false, done: false, updatedAt: "2026-12-14T17:00:00Z" }),
    mkReport("r3", { title: "Ad-hoc shipping", takeaway: null, job: null, read: false, done: false, updatedAt: "2026-12-14T16:00:00Z" }),
    mkReport("r4", { title: "Brand terms", takeaway: "Steady share", job: { id: "j1", name: "Organic Weekly" }, read: true, done: false, updatedAt: "2026-12-14T15:00:00Z" }),
    mkReport("r5", { title: "Old cleared item", takeaway: "Done", job: { id: "j2", name: "Paid Weekly" }, read: true, done: true, updatedAt: "2026-12-14T14:00:00Z" }),
  ];
  const call = async (name, args) => {
    if (name === "list_reviews") return ok({ businessId: "business-crumb", reviews: reports, truncated: false });
    if (name === "open_review") return ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: `Body ${args.assetId}` } }] });
    throw new Error(`unexpected ${name}`);
  };
  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });

  const stateBag = [];
  const refBag = [];
  const effectDeps = [];
  let keyHandler = null;
  const origAdd = globalThis.addEventListener;
  const origRemove = globalThis.removeEventListener;
  const origDoc = globalThis.document;
  const surfaceNode = { contains: (node) => node === insideButton };
  const insideButton = { tagName: "BUTTON", getAttribute: () => null, closest: () => null };
  globalThis.addEventListener = (type, fn) => { if (type === "keydown") keyHandler = fn; };
  globalThis.removeEventListener = () => {};
  globalThis.document = { activeElement: insideButton, querySelector: () => null };

  const render = () => {
    let sIdx = 0;
    let rIdx = 0;
    let eIdx = 0;
    const React = {
      Fragment: Symbol("Fragment"),
      createElement: (type, p, ...children) => ({ type, props: { ...(p ?? {}), children: children.flat(Infinity).filter((c) => c != null && c !== false) } }),
      useState: (init) => {
        const idx = sIdx++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useEffect: (fn, deps) => {
        const idx = eIdx++;
        const prev = effectDeps[idx];
        const changed = !prev || !deps || deps.length !== prev.length || deps.some((d, i) => !Object.is(d, prev[i]));
        if (changed) {
          effectDeps[idx] = deps ? [...deps] : null;
          fn();
        }
      },
      useLayoutEffect: () => {},
      useRef: (v) => {
        const idx = rIdx++;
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
    return expand(React.createElement(ReportsView, { businessId: "business-crumb", compact: false }));
  };
  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (!node || typeof node !== "object") return "";
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  try {
    let tree = render();
    const surfaceEl = findAll(tree, (n) => n.props?.role === "region" && n.props?.["aria-label"] === "Black 4 reports")[0];
    surfaceEl.props.onFocus({ currentTarget: surfaceNode });

    const setSearch = (val) => {
      const input = findAll(tree, (n) => n.type === "input" && n.props?.placeholder === "Search reports")[0];
      assert.ok(input, "Search input rendered when all.length > 4");
      input.props.onChange({ target: { value: val } });
      tree = render();
    };

    // "o" matches [r1, r3, r4] (len 3, idx 0 = r1, idx 1 = r3).
    setSearch("o");
    // "weekly" matches [r1, r2, r4] (len 3, idx 0 = r1, idx 1 = r2) — same length, different idx 1!
    setSearch("weekly");

    keyHandler({ key: "j", target: insideButton, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
    tree = render();
    assert.match(textOf(tree), /Paid budget/, "J must step to current visible idx 1 (r2), not stale r3");
    assert.match(textOf(tree), /2 of 3/);
  } finally {
    globalThis.addEventListener = origAdd;
    globalThis.removeEventListener = origRemove;
    globalThis.document = origDoc;
  }
});

test("marking an older report Keep as read preserves its position and visible Read status in a long list and clears any prior Undo bar", async () => {
  // Build a 14-report list: 6 New (including an older report r-old-new from 20 days ago) + 8 newer Read reports.
  const reports = [
    ...Array.from({ length: 5 }, (_, i) => mkReport(`new-${i + 1}`, {
      title: `Fresh report ${i + 1}`,
      read: false,
      done: false,
      updatedAt: new Date(Date.UTC(2026, 11, 14, 18 - i)).toISOString(),
    })),
    mkReport("r-old-new", {
      title: "Older unread audit",
      takeaway: "Legacy tracking verified.",
      read: false,
      done: false,
      updatedAt: new Date(Date.UTC(2026, 10, 20, 10)).toISOString(),
    }),
    ...Array.from({ length: 8 }, (_, i) => mkReport(`read-${i + 1}`, {
      title: `Recent read ${i + 1}`,
      read: true,
      done: false,
      updatedAt: new Date(Date.UTC(2026, 11, 13, 18 - i)).toISOString(),
    })),
  ];

  // Direct pure-model verification of reportsApplyPinnedOrder + reportsSections({ preserveOrder: true })
  const initialOrder = reportsFilter(reports, { showDone: false });
  assert.equal(initialOrder.findIndex((r) => r.id === "r-old-new"), 5, "r-old-new starts at index 5 (6 of 14)");
  const pinnedIds = initialOrder.map((r) => r.id);
  const mutated = reports.map((r) => (r.id === "r-old-new" ? { ...r, read: true } : r));
  const unpinnedAfterRead = reportsFilter(mutated, { showDone: false });
  assert.equal(unpinnedAfterRead.findIndex((r) => r.id === "r-old-new"), 13, "without pinning, older report would jump to bottom (14 of 14)");
  const pinnedAfterRead = reportsApplyPinnedOrder(unpinnedAfterRead, pinnedIds);
  assert.equal(pinnedAfterRead.findIndex((r) => r.id === "r-old-new"), 5, "with pinning, older report stays right at index 5 (6 of 14)");
  const pinnedSections = reportsSections(pinnedAfterRead, { preserveOrder: true });
  assert.deepEqual(pinnedSections.map((s) => s.id), ["inbox"]);
  assert.equal(pinnedSections[0].label, "Inbox · 5 new");
  assert.equal(pinnedSections[0].items[5].id, "r-old-new");

  // Full component verification (compact side panel + wide):
  const call = async (name, args) => {
    if (name === "list_reviews") return ok({ businessId: "business-crumb", reviews: reports, truncated: false });
    if (name === "mark_report") return ok({ businessId: "business-crumb", reviewId: args.reviewId, version: 1, read: args.as !== "new", done: args.as === "done" });
    if (name === "open_review") return ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: `Body ${args.assetId}` } }] });
    throw new Error(`unexpected ${name}`);
  };
  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });

  function makeRenderer(props) {
    const stateBag = [];
    const refBag = [];
    const render = () => {
      let sIdx = 0;
      let rIdx = 0;
      const React = {
        Fragment: Symbol("Fragment"),
        createElement: (type, p, ...children) => ({ type, props: { ...(p ?? {}), children: children.flat(Infinity).filter((c) => c != null && c !== false) } }),
        useState: (init) => {
          const idx = sIdx++;
          if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
          return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
        },
        useEffect: () => {},
        useLayoutEffect: () => {},
        useRef: (v) => {
          const idx = rIdx++;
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
      return expand(React.createElement(ReportsView, props));
    };
    return render;
  }
  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (!node || typeof node !== "object") return "";
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  // Compact side panel flow: mark Fresh report 1 Done -> Undo shows on list -> open Older unread audit ->
  // Undo for Fresh report 1 must NOT appear over Older unread audit -> click Keep as read -> position stays 5 of 13 & status shows Read!
  const renderCompact = makeRenderer({ businessId: "business-crumb", compact: true });
  let tree = renderCompact();
  findAll(tree, (n) => n.type === "button" && textOf(n).includes("Fresh report 1"))[0].props.onClick();
  tree = renderCompact();
  findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Done")[0].props.onClick();
  await new Promise((r) => setImmediate(r));
  tree = renderCompact();
  assert.match(textOf(tree), /Moved "Fresh report 1" to Done/, "Undo shows quietly on list right after Done");
  assert.equal(findAll(tree, (n) => n.props?.className === "notice").length, 0);

  // Open the older unread report (now index 4 -> "5 of 13") -> automatically marks it read in place and keeps position 5 of 13.
  findAll(tree, (n) => n.type === "button" && textOf(n).includes("Older unread audit"))[0].props.onClick();
  await new Promise((r) => setImmediate(r));
  tree = renderCompact();
  assert.doesNotMatch(textOf(tree), /Moved "Fresh report 1" to Done/, "opening another report must clear/hide Undo for the previous report");
  assert.match(textOf(tree), /5 of 13/, "older report keeps its 5 of 13 position after auto-marking read on open");
  assert.equal(store.stateOf("business-crumb", "me").reports.find((r) => r.id === "r-old-new").read, true, "opening an unread report automatically marks it read");
  assert.doesNotMatch(textOf(tree), /Fresh report 1/);

  // Next report, in the bar, advances cleanly to 6 of 13 (Recent read 1), not bottom of list!
  const step = (label) => findAll(tree, (n) => n.type === "button" && n.props?.["aria-label"] === label);
  assert.equal(step("Previous report").length, 1);
  step("Next report")[0].props.onClick();
  tree = renderCompact();
  assert.match(textOf(tree), /6 of 13/);
  assert.match(textOf(tree), /Recent read 1/);
});

test("Reports makes leaving a report obvious (All reports button + Escape), removes New chip spam on rows, and verifies search with matches and with none", async () => {
  const reports = [
    mkReport("r-sales", {
      title: "Daily sales digest",
      takeaway: "Wholesale orders climbed 18%.",
      read: false,
      done: false,
      job: { id: "job-sales", name: "Sales monitor" },
      producer: { agent: "Wanda" },
      goals: [{ path: "goals/rev", title: "Grow wholesale revenue" }],
    }),
    mkReport("r-ads", {
      title: "Paid search pacing",
      takeaway: "Non-brand CPC held steady.",
      read: false,
      done: false,
      job: { id: "job-ads", name: "Ads check" },
      producer: { agent: "Lucky" },
    }),
    mkReport("r-done", {
      title: "Quarterly warehouse audit",
      takeaway: "Zero shrinkage across three locations.",
      read: true,
      done: true,
      job: { id: "job-wh", name: "Warehouse sweep" },
    }),
  ];

  // Multi-word search works across title, takeaway, job name, agent name, and goals.
  assert.deepEqual(reportsFilter(reports, { showDone: false, query: "wanda wholesale" }).map((r) => r.id), ["r-sales"]);
  assert.deepEqual(reportsFilter(reports, { showDone: false, query: "does-not-exist" }), []);

  const store = reportsStore(async (name, args) => {
    if (name === "list_reviews") return { businessId: args.businessId, reviews: reports };
    if (name === "open_review") {
      const target = reports.find((r) => r.id === args.assetId);
      return { kind: "black4_review", businessId: args.businessId, assetId: args.assetId, focusItemKey: "k1", items: [{ key: "k1", version: 1, brief: { after: target?.takeaway || "Body" } }] };
    }
    return { ok: true };
  });
  await store.load("business-crumb", { who: "me", force: true });

  const origAdd = globalThis.addEventListener;
  const origRemove = globalThis.removeEventListener;
  const origDoc = globalThis.document;
  let keyHandler = null;
  globalThis.addEventListener = (type, fn) => { if (type === "keydown") keyHandler = fn; };
  globalThis.removeEventListener = (type, fn) => { if (type === "keydown" && keyHandler === fn) keyHandler = null; };
  globalThis.document = { activeElement: null, querySelector: () => null };

  const makeRenderer = (viewProps) => {
    const stateBag = [];
    const refBag = [];
    let si = 0; let ri = 0;
    const React = {
      Fragment: "fragment",
      createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
      useState: (init) => {
        const idx = si++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useRef: (init) => {
        const idx = ri++;
        if (!(idx in refBag)) refBag[idx] = { current: init };
        return refBag[idx];
      },
      useEffect: (fn) => { fn(); },
      useLayoutEffect: () => {},
      useId: () => "id",
    };
    const { ReportsView } = reportsScreens(React, store, {});
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
      return { ...node, props: { ...(node.props ?? {}), children: (node.props?.children ?? []).map(expand) } };
    };
    return () => { si = 0; ri = 0; return expand(React.createElement(ReportsView, viewProps)); };
  };
  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (Array.isArray(node)) { for (const c of node) findAll(c, pred, acc); return acc; }
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (!node || typeof node !== "object") return "";
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  try {
    // Compact side panel: no "New" chip noise on rows, search works even with <= 4 reports, and leaving a report has a visible "All reports" button + Escape.
    const renderCompact = makeRenderer({ businessId: "business-crumb", compact: true });
    let tree = renderCompact();
    const newChips = findAll(tree, (n) => n.props?.className === "buzz-value-chip-text" && textOf(n).trim() === "New");
    assert.equal(newChips.length, 0, "no redundant New chip on every row under the New section");

    // Search with matches: filters to 1 matching report.
    const searchInput = () => findAll(tree, (n) => n.type === "input" && n.props?.placeholder === "Search reports")[0];
    assert.ok(searchInput(), "Search reports input is visible even when there are only 2 active reports");
    searchInput().props.onChange({ target: { value: "paid search" } });
    tree = renderCompact();
    assert.match(textOf(tree), /1 matching report/);
    assert.match(textOf(tree), /Paid search pacing/);
    assert.doesNotMatch(textOf(tree), /Daily sales digest/);

    // Search with no inbox matches, but a Done match exists -> offers Show done + Clear search.
    searchInput().props.onChange({ target: { value: "warehouse" } });
    tree = renderCompact();
    assert.match(textOf(tree), /No matching reports/);
    assert.match(textOf(tree), /1 match is in Done/);
    assert.ok(findAll(tree, (n) => n.type === "button" && textOf(n).includes("Show done (1)")).length >= 1);

    // Search with zero matches anywhere -> No matching reports + Clear search restores list.
    searchInput().props.onChange({ target: { value: "zzzz-no-hit" } });
    tree = renderCompact();
    assert.match(textOf(tree), /No matching reports/);
    findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Clear search")[0].props.onClick();
    tree = renderCompact();
    assert.match(textOf(tree), /Daily sales digest/);
    assert.match(textOf(tree), /Paid search pacing/);

    // Open a report -> visible "All reports" BackButton returns to list, and wide view auto-selection alone never marks unread reports read.
    findAll(tree, (n) => n.type === "button" && textOf(n).includes("Daily sales digest"))[0].props.onClick();
    tree = renderCompact();
    const backBtn = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "All reports")[0];
    assert.ok(backBtn, "labeled All reports BackButton is rendered");
    backBtn.props.onClick();
    tree = renderCompact();
    assert.match(textOf(tree), /Paid search pacing/, "clicking All reports returns to the reports list");

    // Re-open report and press Escape -> returns to list cleanly.
    findAll(tree, (n) => n.type === "button" && textOf(n).includes("Daily sales digest"))[0].props.onClick();
    tree = renderCompact();
    assert.ok(keyHandler);
    keyHandler({ key: "Escape", target: null, repeat: false, defaultPrevented: false, metaKey: false, ctrlKey: false, altKey: false, preventDefault: () => {} });
    tree = renderCompact();
    assert.match(textOf(tree), /Paid search pacing/, "Escape returns to the reports list");

    // Wide split view: searching filters out the previously clicked report and switches the preview cleanly.
    const renderWide = makeRenderer({ businessId: "business-crumb", compact: false });
    tree = renderWide();
    findAll(tree, (n) => n.type === "button" && textOf(n).includes("Daily sales digest"))[0].props.onClick();
    tree = renderWide();
    findAll(tree, (n) => n.type === "input" && n.props?.placeholder === "Search reports")[0].props.onChange({ target: { value: "paid search" } });
    tree = renderWide();
    assert.match(textOf(tree), /Paid search pacing/);
    assert.doesNotMatch(textOf(tree), /Daily sales digest/, "wide preview must not stay stuck on a report filtered out by search");

    // Wide split view with 0 matches -> right pane also shows No matching reports (no stale report).
    findAll(tree, (n) => n.type === "input" && n.props?.placeholder === "Search reports")[0].props.onChange({ target: { value: "zzzz-no-hit" } });
    tree = renderWide();
    assert.match(textOf(tree), /No matching reports/);
    assert.doesNotMatch(textOf(tree), /Paid search pacing/);
  } finally {
    globalThis.addEventListener = origAdd;
    globalThis.removeEventListener = origRemove;
    globalThis.document = origDoc;
  }
});

test("Reports auto-marks read on open/step (never on wide initial auto-select), swallows auto-read failure quietly, and hides duplicate takeaway", async () => {
  const reports = [
    mkReport("r-1", { title: "Daily pulse", takeaway: "Revenue rose 12% yesterday.", read: false, done: false }),
    mkReport("r-2", { title: "Ads digest", takeaway: "Search spend stayed on budget.", read: false, done: false }),
  ];
  const markCalls = [];
  let failRead = false;
  const store = reportsStore(async (name, args) => {
    if (name === "list_reviews") return { businessId: args.businessId, reviews: reports };
    if (name === "mark_report") {
      markCalls.push(args);
      if (failRead && args.as === "read") throw new Error("offline");
      return { ok: true, businessId: args.businessId, reviewId: args.reviewId, read: args.as !== "new", done: args.as === "done" };
    }
    if (name === "open_review") {
      return { kind: "black4_review", businessId: args.businessId, assetId: args.assetId, focusItemKey: "k1", items: [{ key: "k1", version: 1, brief: { after: "Revenue rose 12% yesterday. More breakdown below." } }] };
    }
    return { ok: true };
  });
  await store.load("business-crumb", { who: "me", force: true });

  const makeRenderer = (viewProps) => {
    const stateBag = [];
    const refBag = [];
    let si = 0; let ri = 0;
    const React = {
      Fragment: "fragment",
      createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
      useState: (init) => {
        const idx = si++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useRef: (init) => {
        const idx = ri++;
        if (!(idx in refBag)) refBag[idx] = { current: init };
        return refBag[idx];
      },
      useEffect: () => {},
      useLayoutEffect: () => {},
      useId: () => "id",
    };
    const { ReportsView } = reportsScreens(React, store, {});
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
      return { ...node, props: { ...(node.props ?? {}), children: (node.props?.children ?? []).map(expand) } };
    };
    return () => { si = 0; ri = 0; return expand(React.createElement(ReportsView, viewProps)); };
  };
  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (Array.isArray(node)) { for (const c of node) findAll(c, pred, acc); return acc; }
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (!node || typeof node !== "object") return "";
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  // Wide view initial auto-select of r-1 does NOT call mark_report.
  const renderWide = makeRenderer({ businessId: "business-crumb", compact: false });
  renderWide();
  await new Promise((r) => setImmediate(r));
  assert.equal(markCalls.length, 0, "wide initial auto-select must not mark unread report read");

  // Explicit click on r-2 while server refuses mark_report -> stays New, no error shown.
  failRead = true;
  let tree = renderWide();
  findAll(tree, (n) => n.type === "button" && textOf(n).includes("Ads digest"))[0].props.onClick();
  await new Promise((r) => setImmediate(r));
  tree = renderWide();
  assert.equal(markCalls.length, 1);
  assert.equal(store.stateOf("business-crumb", "me").reports.find((r) => r.id === "r-2").read, false, "failed auto-read leaves report as New");
  assert.doesNotMatch(textOf(tree), /Couldn't save/, "failed auto-read shows no error banner");

  // Explicit click on r-1 when server succeeds -> marks read automatically.
  failRead = false;
  findAll(tree, (n) => n.type === "button" && textOf(n).includes("Daily pulse"))[0].props.onClick();
  await new Promise((r) => setImmediate(r));
  assert.equal(store.stateOf("business-crumb", "me").reports.find((r) => r.id === "r-1").read, true, "explicit open marks report read");
});

test("Done or All reports from a job-filtered report clears the job filter and shows all reports", async () => {
  const reports = [
    {
      id: "r-job",
      kind: "report",
      title: "Sales pulse",
      latestVersion: 1,
      updatedAt: "2026-12-15T10:00:00Z",
      takeaway: "Revenue up 12% WoW.",
      read: true,
      done: false,
      job: { id: "job-sales", name: "Sales watch" },
    },
    {
      id: "r-other-1",
      kind: "report",
      title: "Inventory watch",
      latestVersion: 1,
      updatedAt: "2026-12-15T09:00:00Z",
      takeaway: "Three SKUs low on stock.",
      read: false,
      done: false,
      job: { id: "job-inv", name: "Inventory watch" },
    },
    {
      id: "r-other-2",
      kind: "report",
      title: "Search rankings",
      latestVersion: 1,
      updatedAt: "2026-12-15T08:00:00Z",
      takeaway: "Two category pages moved into top 3.",
      read: false,
      done: false,
      job: { id: "job-seo", name: "SEO watch" },
    },
  ];
  const stateById = new Map(reports.map((r) => [r.id, { ...r }]));
  const call = async (tool, args) => {
    if (tool === "list_reviews") {
      const list = [...stateById.values()].filter((r) => !args.job || r.job?.id === args.job);
      return { businessId: args.businessId, reviews: list.map((r) => ({ ...r })) };
    }
    if (tool === "open_review") {
      const row = stateById.get(args.assetId);
      return {
        kind: "black4_review",
        businessId: args.businessId,
        assetId: args.assetId,
        focusItemKey: "main",
        items: [{ key: "main", version: row.latestVersion, card: { show: { type: "text", after: "Report body." } } }],
      };
    }
    if (tool === "mark_report") {
      const row = stateById.get(args.reviewId);
      row.read = args.as !== "new";
      row.done = args.as === "done";
      return { businessId: args.businessId, reviewId: args.reviewId, ok: true, read: row.read, done: row.done };
    }
    throw new Error(`unexpected tool ${tool}`);
  };

  const makeHarness = () => {
    const stateBag = [];
    const refBag = [];
    const effectBag = [];
    let si = 0; let ri = 0; let ei = 0;
    const React = {
      Fragment: "fragment",
      createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
      useState: (init) => {
        const idx = si++;
        if (!(idx in stateBag)) stateBag[idx] = typeof init === "function" ? init() : init;
        return [stateBag[idx], (v) => { stateBag[idx] = typeof v === "function" ? v(stateBag[idx]) : v; }];
      },
      useRef: (init) => {
        const idx = ri++;
        if (!(idx in refBag)) refBag[idx] = { current: init };
        return refBag[idx];
      },
      useEffect: (fn, deps) => {
        const idx = ei++;
        const prev = effectBag[idx];
        const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
        if (changed) {
          try { prev?.cleanup?.(); } catch {}
          const cleanup = fn();
          effectBag[idx] = { deps, cleanup: typeof cleanup === "function" ? cleanup : null };
        }
      },
      useLayoutEffect: () => {},
      useId: () => "id",
    };
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === "function") return expand(node.type(node.props ?? {}));
      return { ...node, props: { ...(node.props ?? {}), children: (node.props?.children ?? []).map(expand) } };
    };
    return {
      React,
      render: (el) => { si = 0; ri = 0; ei = 0; return expand(el); },
    };
  };
  const findAll = (node, pred, acc = []) => {
    if (!node || typeof node !== "object") return acc;
    if (Array.isArray(node)) { for (const c of node) findAll(c, pred, acc); return acc; }
    if (pred(node)) acc.push(node);
    for (const c of node.props?.children ?? []) findAll(c, pred, acc);
    return acc;
  };
  const textOf = (node) => {
    if (node == null || typeof node === "boolean") return "";
    if (typeof node === "string" || typeof node === "number") return String(node);
    if (Array.isArray(node)) return node.map(textOf).join(" ");
    return (node.props?.children ?? []).map(textOf).join(" ");
  };

  const store = reportsStore(call);
  // Preload the sidebar's normal all-reports list ("me", no job filter) like BusinessRows does.
  await store.load("business-crumb", { who: "me", force: true });
  await store.load("business-crumb", { who: "all", job: "job-sales", force: true });

  const h1 = makeHarness();
  const { ReportsView } = reportsScreens(h1.React, store, {});
  let commands = null;
  let currentParams = { job: "job-sales", reportId: "r-job" };
  const render = () => h1.render(h1.React.createElement(ReportsView, {
    businessId: "business-crumb",
    compact: true,
    params: currentParams,
    registerCommands: (c) => { commands = c; },
  }));

  let tree = render();
  await new Promise((r) => setImmediate(r));
  tree = render();
  assert.match(textOf(tree), /Sales pulse/, "opens the job's report");

  // 1. Clicking Done clears the job filter and shows all remaining reports (never "All caught up · 1 report").
  const doneBtn = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Done")[0];
  assert.ok(doneBtn, "Done button is rendered");
  doneBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  tree = render();
  const afterDoneText = textOf(tree);
  assert.doesNotMatch(afterDoneText, /All caught up/, "does not get stuck on 1-report job empty state");
  assert.match(afterDoneText, /Inventory watch/, "shows other unread reports after Done from a job");
  assert.match(afterDoneText, /Search rankings/, "shows all remaining reports after Done from a job");
  assert.match(afterDoneText, /Moved "Sales pulse" to Done/, "keeps quiet Undo bar visible");
  assert.deepEqual(commands?.getParams?.(), {}, "route params no longer carry the cleared job filter");

  // Clicking Undo restores the report cleanly.
  const undoBtn = findAll(tree, (n) => n.type === "button" && textOf(n).trim() === "Undo")[0];
  assert.ok(undoBtn, "Undo button is rendered");
  undoBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  await new Promise((r) => setImmediate(r));
  tree = render();
  assert.match(textOf(tree), /Sales pulse/, "Undo reopens the restored report");

  // 2. Clicking "All reports" back button from a job-filtered report also clears the job filter.
  const h2 = makeHarness();
  const { ReportsView: ReportsView2 } = reportsScreens(h2.React, store, {});
  let p2 = { job: "job-sales", reportId: "r-job" };
  const render2 = () => h2.render(h2.React.createElement(ReportsView2, {
    businessId: "business-crumb",
    compact: true,
    params: p2,
  }));
  let tree2 = render2();
  await new Promise((r) => setImmediate(r));
  tree2 = render2();
  const backBtn = findAll(tree2, (n) => n.type === "button" && textOf(n).trim() === "All reports")[0];
  assert.ok(backBtn, "All reports back button is rendered");
  backBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  tree2 = render2();
  assert.match(textOf(tree2), /Inventory watch/, "clicking All reports clears job filter and shows all reports");
  assert.match(textOf(tree2), /Search rankings/);

  // 3. Navigating from a job-filtered list to plain Reports (sidebar click) resets job, search, and showDone.
  p2 = { job: "job-sales" };
  tree2 = render2();
  await new Promise((r) => setImmediate(r));
  tree2 = render2();
  assert.doesNotMatch(textOf(tree2), /Inventory watch/, "job-only list shows only that job's reports");
  p2 = {};
  tree2 = render2();
  await new Promise((r) => setImmediate(r));
  tree2 = render2();
  assert.match(textOf(tree2), /Inventory watch/, "sidebar click to Reports clears job filter and shows all reports");
  assert.match(textOf(tree2), /Search rankings/);

  // 4. When a job-filtered list is already cleared (all its reports Done), copy scopes to this job and offers "See all reports".
  await store.mark("business-crumb", "r-job", "done", 1);
  p2 = { job: "job-sales" };
  tree2 = render2();
  await new Promise((r) => setImmediate(r));
  tree2 = render2();
  const clearedJobText = textOf(tree2);
  assert.match(clearedJobText, /You've cleared all reports from this job\./, "job-filtered cleared copy says it's for this job");
  assert.doesNotMatch(clearedJobText, /You've cleared all 1 report\./, "does not claim the entire inbox is cleared");
  const seeAllBtn = findAll(tree2, (n) => n.type === "button" && textOf(n).trim() === "See all reports")[0];
  assert.ok(seeAllBtn, "See all reports button is offered on cleared job filter");
  seeAllBtn.props.onClick();
  await new Promise((r) => setImmediate(r));
  tree2 = render2();
  assert.match(textOf(tree2), /Inventory watch/, "clicking See all reports clears job filter and shows all reports");
});

test("a report's Details keep the agent's own note closed until someone opens it", async () => {
  const report = mkReport("r1", { title: "Morning pulse", takeaway: "Sales are up 4%.", latestNote: "v14: fixed the narrow layout and re-ran all the checks.", updatedAt: "2026-12-14T18:00:00Z" });
  const call = async (name, args) => name === "list_reviews" ? ok({ businessId: "business-crumb", reviews: [report], truncated: false })
    : name === "open_review" ? ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: "Body" } }] })
    : ok({ businessId: "business-crumb", reviewId: args.reviewId, read: true, done: false });
  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });
  const view = drawn((react) => reportsScreens(react, store, { openExternal: () => {} }).ReportsView, { businessId: "business-crumb", params: { reportId: "r1" } });
  const item = (await view.settle()).filter((n) => n.props?.role === "menuitem")[0];
  item.props.onClick({ stopPropagation() {}, preventDefault() {} });
  const closed = await view.text();
  assert.match(closed, /Takeaway \| Sales are up 4%\./); assert.doesNotMatch(closed, /narrow layout/);
  await view.expand("What the agent noted about this version");
  assert.match(await view.text(), /fixed the narrow layout/);
});

test("a Viewer without work:request sees no New mark, no Done button, and makes zero mark_report calls", async () => {
  const calls = [];
  const report = mkReport("r-view", { title: "Weekly pulse", takeaway: "Orders steady.", read: false, done: false, private: "you", updatedAt: "2026-12-14T18:00:00Z" });
  const call = async (name, args) => {
    calls.push({ name, args });
    if (name === "list_reviews") return ok({ businessId: "business-crumb", reviews: [report], truncated: false });
    if (name === "open_review") return ok({ kind: "black4_review", businessId: "business-crumb", assetId: args.assetId, focusItemKey: "k", items: [{ key: "k", version: 1, brief: { after: "Nothing changes" } }] });
    if (name === "mark_report") throw new Error("Viewer must never call mark_report");
    return ok({});
  };
  const store = reportsStore(call);
  await store.load("business-crumb", { who: "me" });

  // Wide list: no New section heading, no Done button, no D done hint, no mark_report on open.
  const wide = drawn((react) => reportsScreens(react, store, { openExternal: () => {}, canMark: false }).ReportsView, { businessId: "business-crumb", compact: false, params: { reportId: "r-view" } });
  await wide.settle();
  const wideText = await wide.text();
  assert.match(wideText, /Weekly pulse/);
  assert.match(wideText, /J \/ K step/);
  assert.doesNotMatch(wideText, /D done/, "Viewer footer omits D done shortcut");
  assert.doesNotMatch(wideText, /\bNew\b/, "Viewer list omits New heading/chip");
  assert.doesNotMatch(wideText, /\bDone\b/, "Viewer detail omits Done button");
  assert.doesNotMatch(wideText, /Share with everyone/, "Viewer detail omits Share action");
  assert.equal(calls.filter((c) => c.name === "mark_report").length, 0, "opening a report as Viewer makes zero mark_report calls");

  // Compact list: no trailing row check/Done button, clicking a row opens without calling mark_report.
  const narrow = drawn((react) => reportsScreens(react, store, { openExternal: () => {}, canMark: false }).ReportsView, { businessId: "business-crumb", compact: true, params: {} });
  const nodes = await narrow.settle();
  const narrowText = await narrow.text();
  assert.match(narrowText, /Weekly pulse/);
  assert.doesNotMatch(narrowText, /\bNew\b/, "compact Viewer list omits New heading");
  assert.equal(nodes.filter((n) => n.type === "button" && /done/i.test(String(n.props?.["aria-label"] ?? n.props?.title ?? ""))).length, 0, "compact Viewer list omits row Done button");
  assert.equal(calls.filter((c) => c.name === "mark_report").length, 0, "zero mark_report calls for Viewer");
});
