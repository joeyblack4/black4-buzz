import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const temp = mkdtempSync(join(tmpdir(), "b4-6d-write-"));
const copy = join(temp, "plugin.mjs");
writeFileSync(
  copy,
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { contextStore, contextScreens };`,
);
const { contextStore, contextScreens } = await import(pathToFileURL(copy));
rmSync(temp, { recursive: true, force: true });

function makeReact() {
  const states = [];
  let cursor = 0;
  let lastTree = null;
  const render = (Component, props) => {
    cursor = 0;
    const expand = (node) => {
      if (!node || typeof node !== "object") return node;
      if (Array.isArray(node)) return node.map(expand);
      if (typeof node.type === "function") {
        const kids = node.children.length === 0 ? node.props.children : node.children.length === 1 ? node.children[0] : node.children;
        return expand(node.type({ ...node.props, children: kids }));
      }
      return { ...node, children: node.children.map(expand) };
    };
    lastTree = expand({ type: Component, props: props ?? {}, children: [] });
    return lastTree;
  };
  const React = {
    Fragment: Symbol.for("react.fragment"),
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() }),
    useState: (init) => {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      return [states[idx], (next) => { states[idx] = typeof next === "function" ? next(states[idx]) : next; }];
    },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
    useRef: (v) => {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = { current: v };
      return states[idx];
    },
    useReducer: (fn, init) => {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = init;
      return [states[idx], (a) => { states[idx] = fn(states[idx], a); }];
    },
    useId: () => "id",
    useSyncExternalStore: (_sub, snap) => snap(),
  };
  return { React, render };
}

function walk(node, visit) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) { for (const x of node) walk(x, visit); return; }
  visit(node);
  for (const c of node.children ?? []) walk(c, visit);
  if (node.props && typeof node.props === "object") {
    for (const [k, v] of Object.entries(node.props)) {
      if (k !== "children" && v && typeof v === "object") walk(v, visit);
    }
  }
}

function collectText(node) {
  const parts = [];
  const go = (n) => {
    if (typeof n === "string" || typeof n === "number") { parts.push(String(n)); return; }
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) { for (const x of n) go(x); return; }
    for (const c of n.children ?? []) go(c);
  };
  go(node);
  return parts.join(" ");
}

test("6d: create new document in Buzz, save rev 1, and reopen exact saved revision (customer omits audience)", async () => {
  const calls = [];
  const docs = new Map();
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [...docs.values()] };
    if (name === "save_context_document") {
      const existing = docs.get(args.path);
      if (existing && args.expectedRevision !== existing.revision) {
        const err = new Error("Revision conflict: expected revision does not match current revision");
        err.status = 409;
        throw err;
      }
      const saved = {
        id: existing?.id ?? "doc-1",
        businessId: args.businessId,
        path: args.path,
        title: args.title ?? existing?.title ?? args.path,
        body: args.body,
        revision: (existing?.revision ?? 0) + 1,
        audience: args.audience ?? "customer",
        contextMetadata: args.contextMetadata ?? {},
        updatedAt: "2026-12-31T09:50:00Z",
      };
      docs.set(saved.path, saved);
      return saved;
    }
    if (name === "get_context_document") return docs.get(args.path);
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");

  const { React, render } = makeReact();
  const { ContextDocEditor } = contextScreens(React, store, { staff: false, canEdit: true, businessName: "Meadow" });
  let savedDoc = null;
  let tree = render(ContextDocEditor, { businessId: "meadow", onSaved: (d) => { savedDoc = d; }, onCancel: () => {} });

  // Fill title and body
  const inputs = [];
  walk(tree, (n) => { if (n.type === "input" || n.type === "textarea") inputs.push(n); });
  const titleInput = inputs.find((n) => n.props?.placeholder === "Returns policy");
  const bodyArea = inputs.find((n) => n.props?.placeholder === "Write or paste your document…");
  assert.ok(titleInput && bodyArea, "create editor renders title and body fields");
  titleInput.props.onChange({ target: { value: "Shipping SLA" } });
  bodyArea.props.onChange({ target: { value: "Ships within 24 hours on weekdays." } });

  tree = render(ContextDocEditor, { businessId: "meadow", onSaved: (d) => { savedDoc = d; }, onCancel: () => {} });
  let form = null;
  walk(tree, (n) => { if (n.type === "form") form = n; });
  assert.ok(form, "editor renders form");
  await form.props.onSubmit({ preventDefault() {} });

  assert.ok(savedDoc, "onSaved called with saved document");
  assert.equal(savedDoc.revision, 1);
  assert.equal(savedDoc.path, "context/shipping-sla.md");
  const saveCall = calls.find(([n]) => n === "save_context_document");
  assert.equal("audience" in saveCall[1], false, "customer create omits staff-only audience field");
  assert.equal("expectedRevision" in saveCall[1], false, "create omits expectedRevision");

  // Reopen directly from store: exact saved revision 1 is cached and readable
  const cached = store.docState("meadow", savedDoc.path)?.doc;
  assert.equal(cached.revision, 1);
  assert.equal(cached.body, "Ships within 24 hours on weekdays.");
});

test("6d: editing passes expectedRevision, preserves draft on 409 conflict, and refuses duplicate create path", async () => {
  let serverRev = 2;
  const calls = [];
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_business_context") {
      return {
        businessId: "meadow",
        documents: [{ id: "doc-1", path: "context/returns.md", title: "Returns", revision: serverRev, updatedAt: "2026-12-31T09:50:00Z" }],
      };
    }
    if (name === "save_context_document") {
      if (args.expectedRevision !== serverRev) {
        const err = new Error("Revision conflict (409): expected revision does not match");
        err.status = 409;
        throw err;
      }
      serverRev += 1;
      return { id: "doc-1", path: args.path, title: args.title, body: args.body, revision: serverRev };
    }
    return {};
  });
  await store.loadBusiness("meadow");

  // 1. Stale edit on rev 1 when server is at rev 2 -> conflict notice, typed text preserved
  const editHarness = makeReact();
  const editScreens = contextScreens(editHarness.React, store, { staff: true, canEdit: true, businessName: "Meadow" });
  const existingDoc = { id: "doc-1", path: "context/returns.md", title: "Returns", body: "Old body", revision: 1 };
  let reloaded = false;
  let tree = editHarness.render(editScreens.ContextDocEditor, {
    businessId: "meadow",
    existingDoc,
    onSaved: () => {},
    onCancel: () => {},
    onReloadLatest: () => { reloaded = true; },
  });
  let bodyArea = null;
  walk(tree, (n) => { if (n.type === "textarea") bodyArea = n; });
  bodyArea.props.onChange({ target: { value: "My precious unsaved edits" } });
  tree = editHarness.render(editScreens.ContextDocEditor, {
    businessId: "meadow",
    existingDoc,
    onSaved: () => {},
    onCancel: () => {},
    onReloadLatest: () => { reloaded = true; },
  });
  let form = null;
  walk(tree, (n) => { if (n.type === "form") form = n; });
  await form.props.onSubmit({ preventDefault() {} });
  assert.equal(calls.find(([n]) => n === "save_context_document")[1].expectedRevision, 1);

  tree = editHarness.render(editScreens.ContextDocEditor, {
    businessId: "meadow",
    existingDoc,
    onSaved: () => {},
    onCancel: () => {},
    onReloadLatest: () => { reloaded = true; },
  });
  assert.match(collectText(tree), /This document changed while you were editing/);
  let afterBody = null;
  let reloadBtn = null;
  walk(tree, (n) => {
    if (n.type === "textarea") afterBody = n;
    if (n.type === "button" && collectText(n).includes("Reload latest")) reloadBtn = n;
  });
  assert.equal(afterBody.props.value, "My precious unsaved edits", "typed edits stay intact on revision conflict");
  assert.ok(reloadBtn, "Reload latest button shown on conflict");
  reloadBtn.props.onClick();
  assert.equal(reloaded, true);

  // 2. Duplicate path on create refuses overwrite client-side without calling server
  const createHarness = makeReact();
  const createScreens = contextScreens(createHarness.React, store, { staff: true, canEdit: true, businessName: "Meadow" });
  const beforeSaves = calls.filter(([n]) => n === "save_context_document").length;
  let cTree = createHarness.render(createScreens.ContextDocEditor, {
    businessId: "meadow",
    initial: { path: "context/returns.md", title: "Returns", body: "Overwrite attempt" },
    onSaved: () => {},
    onCancel: () => {},
  });
  let cForm = null;
  walk(cTree, (n) => { if (n.type === "form") cForm = n; });
  await cForm.props.onSubmit({ preventDefault() {} });
  assert.equal(calls.filter(([n]) => n === "save_context_document").length, beforeSaves, "duplicate path refused before calling server");
  cTree = createHarness.render(createScreens.ContextDocEditor, {
    businessId: "meadow",
    initial: { path: "context/returns.md", title: "Returns", body: "Overwrite attempt" },
    onSaved: () => {},
    onCancel: () => {},
  });
  assert.match(collectText(cTree), /A document already exists at context\/returns\.md/);
});

test("6d: viewers without context:edit never see New document and cannot open create mode", async () => {
  const store = contextStore(async (name) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [] };
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");
  const { React, render } = makeReact();
  const { ContextWorkspace } = contextScreens(React, store, { staff: false, canEdit: false, businessName: "Meadow" });
  const tree = render(ContextWorkspace, { businessId: "meadow", initialMode: "new" });
  const text = collectText(tree);
  assert.doesNotMatch(text, /New document/);
  assert.doesNotMatch(text, /Create document/);
});

test("6d: wide screen keeps unsaved draft open and asks to save or cancel before switching rows or starting New document", async () => {
  const docs = new Map([
    ["context/returns.md", {
      id: "doc-existing",
      businessId: "meadow",
      path: "context/returns.md",
      title: "Returns policy",
      body: "Original returns body.",
      revision: 1,
      audience: "customer",
      contextMetadata: { group: "Operations & rules" },
      updatedAt: "2026-12-31T09:50:00Z",
    }],
  ]);
  let saveCalls = 0;
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [...docs.values()] };
    if (name === "get_context_document") return docs.get(args.path);
    if (name === "get_context_history") return { revisions: [] };
    if (name === "save_context_document") {
      saveCalls += 1;
      const existing = docs.get(args.path);
      const saved = {
        id: existing?.id ?? "doc-new",
        businessId: args.businessId,
        path: args.path,
        title: args.title ?? existing?.title ?? args.path,
        body: args.body,
        revision: (existing?.revision ?? 0) + 1,
        audience: args.audience ?? "customer",
        contextMetadata: args.contextMetadata ?? {},
        updatedAt: "2026-12-31T10:00:00Z",
      };
      docs.set(saved.path, saved);
      return saved;
    }
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");

  const withReducer = (r) => ({
    ...r,
    useReducer: (fn, init) => {
      const [v, set] = r.useState(init);
      return [v, (a) => set((prev) => fn(prev, a))];
    },
  });
  const screen = drawn(
    (react) => contextScreens(withReducer(react), store, { staff: false, canEdit: true, businessName: "Meadow" }).ContextWorkspace,
    { businessId: "meadow", compact: false },
  );
  await screen.text();

  // 1. Create mode: type title + body, then try clicking another document row -> draft stays open with warning
  await screen.click("New document");
  await screen.type("Title", "Shipping SLA");
  await screen.type("Document content", "Ships within 24 hours.");
  const clickRow = async (label) => {
    const nodes = await screen.settle();
    const row = nodes.find((n) => n.type === "button" && JSON.stringify(n).includes(label));
    assert.ok(row, `row containing ${label}`);
    await row.props.onClick({ stopPropagation() {} });
  };
  await clickRow("Returns policy");
  const afterRowClick = await screen.text();
  assert.match(afterRowClick, /Unsaved draft/);
  assert.match(afterRowClick, /Save or cancel your draft before opening another document/);
  assert.equal(saveCalls, 0, "no saves occurred when attempting to switch away from unsaved draft");
  const nodesAfter = await screen.settle();
  const titleBox = nodesAfter.find((n) => n.type === "input" && n.props?.value === "Shipping SLA");
  const bodyBox = nodesAfter.find((n) => n.type === "textarea" && n.props?.value === "Ships within 24 hours.");
  assert.ok(titleBox && bodyBox, "draft title and body remain intact inside the open editor");

  // 2. Cancel explicitly closes create draft and allows opening Returns policy
  await screen.click("Cancel");
  await clickRow("Returns policy");
  assert.match(await screen.text(), /Original returns body\./);

  // 3. Edit mode: edit an existing doc, then click New document -> edit draft stays open with warning
  await screen.click("Edit document");
  await screen.type("Document content", "Edited returns body.");
  await screen.click("New document");
  const afterNewClick = await screen.text();
  assert.match(afterNewClick, /Unsaved draft/);
  assert.match(afterNewClick, /Save or cancel your draft before starting a new document/);
  assert.equal(saveCalls, 0, "no saves occurred when New document was blocked by unsaved edit");
  const editNodes = await screen.settle();
  assert.ok(editNodes.find((n) => n.type === "textarea" && n.props?.value === "Edited returns body."), "unsaved edit remains intact");
});

test("6d: creating a doc then editing and saving rev 2 updates Saved notice to rev 2 and clears if revision drifts", async () => {
  const docs = new Map();
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [...docs.values()] };
    if (name === "get_context_document") return docs.get(args.path);
    if (name === "get_context_history") return { revisions: [] };
    if (name === "save_context_document") {
      const existing = docs.get(args.path);
      const saved = {
        id: existing?.id ?? "doc-1",
        businessId: args.businessId,
        path: args.path,
        title: args.title ?? existing?.title ?? args.path,
        body: args.body,
        revision: (existing?.revision ?? 0) + 1,
        audience: args.audience ?? "customer",
        contextMetadata: args.contextMetadata ?? existing?.contextMetadata ?? { group: "Additional context" },
        updatedAt: "2026-12-31T10:02:00Z",
      };
      docs.set(saved.path, saved);
      return saved;
    }
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");

  const withReducer = (r) => ({
    ...r,
    useReducer: (fn, init) => {
      const [v, set] = r.useState(init);
      return [v, (a) => set((prev) => fn(prev, a))];
    },
  });
  const screen = drawn(
    (react) => contextScreens(withReducer(react), store, { staff: false, canEdit: true, businessName: "Meadow" }).ContextWorkspace,
    { businessId: "meadow", compact: false },
  );
  await screen.text();

  // Create rev 1
  await screen.click("New document");
  await screen.type("Title", "Brand voice");
  await screen.type("Document content", "First revision text.");
  await screen.click("Create document");
  const rev1Text = await screen.text();
  assert.match(rev1Text, /First revision text\./);
  assert.match(rev1Text, /Saved rev 1 to Meadow Context/);

  // Edit and save rev 2 without leaving the page
  await screen.click("Edit document");
  await screen.type("Document content", "Second revision text.");
  await screen.click("Save changes");
  const rev2Text = await screen.text();
  assert.match(rev2Text, /Second revision text\./);
  assert.match(rev2Text, /Saved rev 2 to Meadow Context/);
  assert.doesNotMatch(rev2Text, /Saved rev 1/);

  // If the displayed revision later advances externally (rev 3), the stale rev 2 notice clears
  docs.set("context/brand-voice.md", {
    ...docs.get("context/brand-voice.md"),
    body: "Third revision text.",
    revision: 3,
  });
  await store.loadDocument("meadow", "context/brand-voice.md", { force: true });
  const rev3Text = await screen.text();
  assert.match(rev3Text, /Third revision text\./);
  assert.doesNotMatch(rev3Text, /Saved rev 2/);
  assert.doesNotMatch(rev3Text, /Saved rev 1/);
});

test("6d: Context actions Refresh guards unsaved edits when a newer revision exists on the server", async () => {
  let serverDoc = {
    id: "doc-1",
    businessId: "meadow",
    path: "context/returns.md",
    title: "Returns policy",
    body: "Revision 1 text.",
    revision: 1,
    audience: "customer",
    contextMetadata: { group: "Operations & rules" },
    updatedAt: "2026-12-31T09:50:00Z",
  };
  let docReads = 0;
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [serverDoc] };
    if (name === "get_context_document") {
      docReads += 1;
      return serverDoc;
    }
    if (name === "get_context_history") return { revisions: [] };
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");

  let registered = null;
  const withReducer = (r) => ({
    ...r,
    useReducer: (fn, init) => {
      const [v, set] = r.useState(init);
      return [v, (a) => set((prev) => fn(prev, a))];
    },
  });
  const screen = drawn(
    (react) => contextScreens(withReducer(react), store, { staff: false, canEdit: true, businessName: "Meadow" }).ContextWorkspace,
    { businessId: "meadow", compact: false, initialPath: "context/returns.md", registerCommands: (cmds) => { registered = cmds; } },
  );
  await screen.text();
  await screen.click("Edit document");
  await screen.type("Document content", "My unsaved local edits.");

  // Someone else saves revision 2 on the server while we are editing
  serverDoc = { ...serverDoc, body: "Server rev 2 text.", revision: 2 };
  await screen.settle();
  const readsBefore = docReads;
  const clickMenuItem = async (label) => {
    await screen.click("Context actions");
    const items = await screen.settle();
    const item = items.find((n) => n.props?.role === "menuitem" && JSON.stringify(n).includes(label));
    assert.ok(item, `a ${label} menu item`);
    await item.props.onClick({ stopPropagation() {} });
  };

  // Trigger Context actions -> Refresh
  await clickMenuItem("Refresh");
  const afterMenuRefresh = await screen.text();
  assert.match(afterMenuRefresh, /Unsaved draft/);
  assert.match(afterMenuRefresh, /Save or cancel your draft before refreshing Context/);
  assert.equal(docReads, readsBefore, "Context actions -> Refresh does not overwrite an unsaved edit");
  const nodes = await screen.settle();
  assert.ok(nodes.find((n) => n.type === "textarea" && n.props?.value === "My unsaved local edits."), "unsaved edits stay intact");

  // Dismiss warning and verify keyboard shortcut (registerCommands.refresh) is also guarded
  await screen.click("Keep editing");
  await screen.settle();
  await registered.refresh();
  assert.match(await screen.text(), /Save or cancel your draft before refreshing Context/);
  assert.equal(docReads, readsBefore, "Keyboard R refresh does not overwrite an unsaved edit");

  // After Cancel, Refresh loads revision 2 cleanly
  await screen.click("Cancel");
  await screen.settle();
  await clickMenuItem("Refresh");
  assert.match(await screen.text(), /Server rev 2 text\./);
});

test("6d: late-arriving Refresh revision preserves local draft and original expectedRevision until save or cancel", async () => {
  const baseDoc = {
    id: "doc-1",
    businessId: "meadow",
    path: "context/old.md",
    title: "Old policy",
    body: "Version one.",
    revision: 1,
    audience: "customer",
    contextMetadata: { group: "Operations & rules" },
    updatedAt: "2026-12-30T06:00:00Z",
  };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let reads = 0;
  const writes = [];
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [baseDoc] };
    if (name === "get_context_document") {
      reads += 1;
      return reads === 1 ? baseDoc : gate.then(() => ({ ...baseDoc, body: "Newer elsewhere", revision: 3 }));
    }
    if (name === "get_context_history") return { revisions: [] };
    if (name === "save_context_document") {
      writes.push(args);
      return { ...baseDoc, ...args, revision: 1 + (args.expectedRevision || 0) };
    }
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");

  let registered = null;
  const withReducer = (r) => ({
    ...r,
    useReducer: (fn, init) => {
      const [v, set] = r.useState(init);
      return [v, (a) => set((prev) => fn(prev, a))];
    },
  });
  const screen = drawn(
    (react) => contextScreens(withReducer(react), store, { staff: false, canEdit: true, businessName: "Meadow" }).ContextWorkspace,
    { businessId: "meadow", compact: false, initialPath: "context/old.md", registerCommands: (cmds) => { registered = cmds; } },
  );
  await screen.text();
  await screen.click("Edit document");
  await screen.settle();

  // Start Refresh before typing, then type while the slow read is still in flight.
  await screen.click("Context actions");
  const menuItems = await screen.settle();
  const refreshItem = menuItems.find((n) => n.props?.role === "menuitem" && JSON.stringify(n).includes("Refresh"));
  assert.ok(refreshItem, "Refresh menu item exists");
  await refreshItem.props.onClick({ stopPropagation() {} });

  await screen.type("Document content", "Draft entered during slow read");
  await screen.settle();
  assert.equal(reads, 2);
  assert.equal(registered.editing, true);

  // Release the slow read carrying revision 3.
  release();
  await gate;
  const nodesAfterLateRead = await screen.settle();
  assert.equal(writes.length, 0);
  assert.equal(registered.editing, true);
  assert.ok(
    nodesAfterLateRead.find((n) => n.type === "textarea" && n.props?.value === "Draft entered during slow read"),
    "late server response must not replace local draft text",
  );

  // Save must still carry the original expectedRevision (1), not 3.
  await screen.click("Save changes");
  await screen.settle();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].expectedRevision, 1);
  assert.equal(writes[0].body, "Draft entered during slow read");
});

test("6d: canceling after a late-arriving Refresh shows the newer revision and re-editing starts from it", async () => {
  const baseDoc = {
    id: "doc-1",
    businessId: "meadow",
    path: "context/old.md",
    title: "Old policy",
    body: "Version one.",
    revision: 1,
    audience: "customer",
    contextMetadata: { group: "Operations & rules" },
    updatedAt: "2026-12-30T06:00:00Z",
  };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let reads = 0;
  const writes = [];
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadow", name: "Meadow" }] };
    if (name === "get_business_context") return { businessId: "meadow", documents: [baseDoc] };
    if (name === "get_context_document") {
      reads += 1;
      return reads === 1 ? baseDoc : gate.then(() => ({ ...baseDoc, body: "Newer elsewhere", revision: 3 }));
    }
    if (name === "get_context_history") return { revisions: [] };
    if (name === "save_context_document") {
      writes.push(args);
      return { ...baseDoc, ...args, revision: 1 + (args.expectedRevision || 0) };
    }
    return {};
  });
  await store.loadBusinesses();
  await store.loadBusiness("meadow");

  const withReducer = (r) => ({
    ...r,
    useReducer: (fn, init) => {
      const [v, set] = r.useState(init);
      return [v, (a) => set((prev) => fn(prev, a))];
    },
  });
  const screen = drawn(
    (react) => contextScreens(withReducer(react), store, { staff: false, canEdit: true, businessName: "Meadow" }).ContextWorkspace,
    { businessId: "meadow", compact: false, initialPath: "context/old.md" },
  );
  await screen.text();
  await screen.click("Edit document");
  await screen.settle();

  await screen.click("Context actions");
  const menuItems = await screen.settle();
  const refreshItem = menuItems.find((n) => n.props?.role === "menuitem" && JSON.stringify(n).includes("Refresh"));
  await refreshItem.props.onClick({ stopPropagation() {} });
  await screen.type("Document content", "Abandoned draft");
  release();
  await gate;
  await screen.settle();

  // Cancel exits edit mode and displays the newer server revision (rev 3).
  await screen.click("Cancel");
  assert.match(await screen.text(), /Newer elsewhere/);

  // A fresh editor mount after Cancel starts from rev 3 so saving carries expectedRevision: 3.
  const reopened = drawn(
    (react) => contextScreens(withReducer(react), store, { staff: false, canEdit: true, businessName: "Meadow" }).ContextWorkspace,
    { businessId: "meadow", compact: false, initialPath: "context/old.md" },
  );
  await reopened.text();
  await reopened.click("Edit document");
  await reopened.type("Document content", "Based on rev 3");
  await reopened.click("Save changes");
  await reopened.settle();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].expectedRevision, 3);
  assert.equal(writes[0].body, "Based on rev 3");
});
