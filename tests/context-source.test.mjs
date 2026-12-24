import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workspaceCall } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/context-data.js",
    "src/workspace/context-source-model.js",
    "src/workspace/context-source-ui.js",
  ]
    .map((path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat(
      "return { contextStore, contextSourcePermissions, contextSourceStanding, contextSourceFailure, contextSourceCountsWords, contextSourceSyncWords, contextSourceSubscriptionWords, contextSourceStepStates, contextSourceSwitchSummary, contextSourceScreens };",
    )
    .join("\n"),
)();

const {
  contextStore,
  contextSourcePermissions,
  contextSourceStanding,
  contextSourceCountsWords,
  contextSourceSyncWords,
  contextSourceSubscriptionWords,
  contextSourceStepStates,
  contextSourceSwitchSummary,
  contextSourceScreens,
} = mod;

const business = { businessId: "alpine", name: "Alpine Bakery" };

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (typeof node === "object") {
    const parts = [];
    for (const k of ["title", "description", "subtitle", "label", "message", "value"]) {
      if (typeof node.props?.[k] === "string") parts.push(node.props[k]);
    }
    if (node.props?.header) parts.push(textOf(node.props.header));
    if (node.props?.trailing) parts.push(textOf(node.props.trailing));
    if (node.props?.actions) parts.push(textOf(node.props.actions));
    if (node.props?.children != null) parts.push(textOf(node.props.children));
    if (Array.isArray(node.children)) parts.push(node.children.map(textOf).join(" "));
    return parts.filter(Boolean).join(" ");
  }
  return "";
}

function renderTree(element) {
  if (element == null || typeof element !== "object") return element;
  if (Array.isArray(element)) return element.map(renderTree);
  if (typeof element.type === "function") {
    return renderTree(element.type({ ...(element.props ?? {}), children: element.children }));
  }
  return {
    ...element,
    props: element.props
      ? Object.fromEntries(
          Object.entries(element.props).map(([k, v]) => [k, v && typeof v === "object" && ("type" in v || Array.isArray(v)) ? renderTree(v) : v]),
        )
      : {},
    children: Array.isArray(element.children) ? element.children.map(renderTree) : [],
  };
}

function makeReact() {
  const states = [];
  let idx = 0;
  return {
    reset() { idx = 0; },
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: ({ children }) => children,
    useId: () => `id-${idx++}`,
    useRef: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = { current: init };
      return states[i];
    },
    useState: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
    },
    useEffect: () => {},
    useMemo: (fn) => fn(),
    useSyncExternalStore: (_, snap) => snap(),
  };
}

test("contextSourcePermissions maps staff, admin, editor and viewer roles accurately", () => {
  assert.deepEqual(contextSourcePermissions({ kind: "staff" }, "alpine"), { view: true, connect: true, sync: true });
  assert.deepEqual(
    contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", admin: true, permissions: [] }] }, "alpine"),
    { view: true, connect: true, sync: true },
  );
  assert.deepEqual(
    contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", permissions: ["context:edit"] }] }, "alpine"),
    { view: true, connect: false, sync: true },
  );
  assert.deepEqual(
    contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", permissions: ["business:view"] }] }, "alpine"),
    { view: true, connect: false, sync: false },
  );
});

test("contextSourceStanding distinguishes Black 4 default, switch Reviews, healthy SharePoint and failures", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");

  const def = contextSourceStanding({ provider: "black4.context", microsoft: null, switch: null, steps: [] }, { now });
  assert.equal(def.where, "black4");
  assert.equal(def.word, "Default");
  assert.equal(def.tone, "idle");

  const waiting = contextSourceStanding({
    provider: "black4.context",
    microsoft: null,
    switch: { state: "awaiting_decision", folderPath: "Context", siteUrl: "https://example.sharepoint.com/sites/Ops", documents: 5, stays: 1 },
  }, { now });
  assert.equal(waiting.where, "black4");
  assert.equal(waiting.word, "Awaiting approval");

  const blocked = contextSourceStanding({
    provider: "black4.context",
    microsoft: null,
    switch: { state: "blocked", folderPath: "Context", note: "Folder locked" },
  }, { now });
  assert.equal(blocked.tone, "bad");
  assert.equal(blocked.failure, "Folder locked");

  const synced = contextSourceStanding({
    provider: "microsoft.drives",
    microsoft: {
      siteUrl: "https://contoso.sharepoint.com/sites/Operations",
      folderPath: "Context",
      lastSyncedAt: "2026-12-16T11:45:00Z",
      lastCounts: { created: 1, updated: 2, unchanged: 10 },
      lastError: null,
      subscription: { status: "active", expiresAt: "2026-12-20T12:00:00Z" },
    },
  }, { now });
  assert.equal(synced.where, "sharepoint");
  assert.equal(synced.word, "Synced");
  assert.equal(synced.tone, "ok");
  assert.match(synced.detail, /Operations · Context · synced 15 min ago/);

  const failed = contextSourceStanding({
    provider: "microsoft.drives",
    microsoft: {
      siteUrl: "https://contoso.sharepoint.com/sites/Operations",
      folderPath: "Context",
      lastSyncedAt: "2026-12-16T11:00:00Z",
      lastError: "Token expired",
      lastErrorAt: "2026-12-16T11:55:00Z",
      subscription: { status: "active" },
    },
  }, { now });
  assert.equal(failed.word, "Sync failed");
  assert.equal(failed.tone, "bad");
  assert.match(failed.failure, /Token expired/);
});

test("contextSource formatting helpers produce plain-language counts, sync outcomes, steps and switch summaries", () => {
  assert.equal(contextSourceCountsWords({ created: 1, updated: 3, unchanged: 8 }), "1 document read in, 3 updated, 8 unchanged");
  assert.equal(
    contextSourceSyncWords({ state: "complete", counts: { created: 2, unchanged: 4 }, errors: [] }),
    "Synced: 2 documents read in, 4 unchanged.",
  );
  assert.equal(
    contextSourceSyncWords({ state: "failed", counts: {}, errors: ["Access denied"] }),
    "Sync failed: Access denied.",
  );
  assert.match(contextSourceSubscriptionWords({ status: "expired" }), /Subscription expired/);

  const steps = contextSourceStepStates(
    { steps: [{ step: "consent", state: "todo" }, { step: "grant", state: "todo" }, { step: "folder", state: "todo" }, { step: "sync", state: "todo" }] },
    { current: { step: "folder" } },
  );
  assert.equal(steps.consent, "done");
  assert.equal(steps.grant, "done");
  assert.equal(steps.folder, "todo");

  const sw = contextSourceSwitchSummary({
    state: "awaiting_decision",
    documents: 4,
    stays: 1,
    reviewUrl: "https://app.black4.ai/reviews/r1",
    assetId: "r1",
  }, "Context");
  assert.equal(sw.title, "Sent for approval");
  assert.match(sw.text, /4 documents move into Context/);
  assert.match(sw.text, /1 internal document stays in Black 4/);
});

test("contextStore syncSource and connectSharePoint attribute writes via workspaceCall and refresh state", async () => {
  const calls = [];
  let sourceState = {
    businessId: "alpine",
    provider: "black4.context",
    microsoft: null,
    steps: [
      { step: "consent", state: "todo", detail: "Not yet" },
      { step: "grant", state: "todo", detail: "Not yet" },
      { step: "folder", state: "todo", detail: "Not yet" },
      { step: "sync", state: "todo", detail: "Not yet" },
    ],
    switch: null,
  };

  const call = workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "get_context_source") return sourceState;
      if (name === "get_business_context") return { business, documents: [] };
      if (name === "get_context_defaults") return { topics: [] };
      if (name === "connect_context_sharepoint") {
        if (args.folderPath) {
          sourceState = {
            businessId: "alpine",
            provider: "microsoft.drives",
            microsoft: {
              siteUrl: args.siteUrl,
              folderPath: args.folderPath,
              lastSyncedAt: "2026-12-16T12:00:00Z",
              lastCounts: { created: 2 },
              lastError: null,
              subscription: { status: "active", expiresAt: "2026-12-20T12:00:00Z" },
              lateWrites: [],
            },
            steps: [
              { step: "consent", state: "done", detail: "Done" },
              { step: "grant", state: "done", detail: "Done" },
              { step: "folder", state: "done", detail: "Done" },
              { step: "sync", state: "done", detail: "Done" },
            ],
            switch: null,
          };
          return { businessId: "alpine", step: "connected", connected: { sync: { state: "complete", counts: { created: 2 }, errors: [] }, subscription: { status: "active" } }, next: "Connected." };
        }
        return { businessId: "alpine", step: "consent", consentUrl: "https://login.microsoftonline.com/common/adminconsent" };
      }
      if (name === "sync_context_source") {
        return { businessId: "alpine", state: "complete", counts: { updated: 1, unchanged: 5 }, errors: [] };
      }
      return {};
    },
  );

  const store = contextStore(call);
  await store.loadSource("alpine");
  assert.equal(store.businessState("alpine").source.provider, "black4.context");

  const consent = await store.connectSharePoint("alpine", { tenantId: "alpine.onmicrosoft.com" });
  assert.equal(consent.step, "consent");
  const connectCall = calls.find((c) => c.name === "connect_context_sharepoint");
  assert.equal(connectCall.args.agent, "Black 4 in Buzz");
  assert.equal(connectCall.args.model, "Manual edit (no AI)");
  assert.equal(connectCall.args.requestedBy, "Pat");
  assert.equal(connectCall.args.tenantId, "alpine.onmicrosoft.com");

  const connected = await store.connectSharePoint("alpine", {
    siteUrl: "https://alpine.sharepoint.com/sites/Ops",
    folderPath: "Context",
  });
  assert.equal(connected.step, "connected");
  assert.equal(store.businessState("alpine").source.provider, "microsoft.drives");

  const synced = await store.syncSource("alpine");
  assert.equal(synced.state, "complete");
  const syncCall = calls.find((c) => c.name === "sync_context_source");
  assert.equal(syncCall.args.agent, "Black 4 in Buzz");
  assert.equal(syncCall.args.requestedBy, "Pat");
});

test("ContextSourceView renders connected SharePoint status, late writes, and admin vs viewer connect states", async () => {
  const react = makeReact();
  const sharepointSource = {
    businessId: "alpine",
    provider: "microsoft.drives",
    microsoft: {
      siteUrl: "https://alpine.sharepoint.com/sites/Ops",
      folderPath: "Context",
      lastSyncedAt: "2026-12-16T12:00:00Z",
      lastCounts: { created: 2, unchanged: 3 },
      lastError: null,
      subscription: { status: "active", expiresAt: "2026-12-20T12:00:00Z" },
      lateWrites: [{ path: "policies/old.md", itemId: "item-1", message: "Archived" }],
    },
    steps: [
      { step: "consent", state: "done", detail: "Approved" },
      { step: "grant", state: "done", detail: "Granted" },
      { step: "folder", state: "done", detail: "Context" },
      { step: "sync", state: "done", detail: "Synced" },
    ],
    switch: null,
  };

  const store = contextStore(async (name) => {
    if (name === "get_context_source") return sharepointSource;
    return { business, documents: [] };
  });
  await store.loadSource("alpine");

  const { ContextSourceView } = contextSourceScreens(react, store);
  react.reset();
  const connectedText = textOf(renderTree(ContextSourceView({
    businessId: "alpine",
    businessName: "Alpine Bakery",
    permissions: { view: true, connect: true, sync: true },
  })));
  assert.match(connectedText, /Microsoft SharePoint/);
  assert.match(connectedText, /Sync now/);
  assert.match(connectedText, /Not imported/);
  assert.match(connectedText, /policies\/old\.md/);

  const defaultStore = contextStore(async (name) => {
    if (name === "get_context_source") {
      return { businessId: "alpine", provider: "black4.context", microsoft: null, steps: [], switch: null };
    }
    return { business, documents: [] };
  });
  await defaultStore.loadSource("alpine");

  const viewerReact = makeReact();
  const ViewerView = contextSourceScreens(viewerReact, defaultStore).ContextSourceView;
  viewerReact.reset();
  const viewerText = textOf(renderTree(ViewerView({
    businessId: "alpine",
    businessName: "Alpine Bakery",
    permissions: { view: true, connect: false, sync: false },
  })));
  assert.match(viewerText, /Black 4 \(the default\)/);
  assert.match(viewerText, /Connecting SharePoint is for an administrator of Alpine Bakery/);

  // An admin is offered the folder link first, on Black 4's own screen; moving Context waits behind its own heading.
  const draw = (openedBefore) => {
    const adminReact = makeReact();
    const AdminView = contextSourceScreens(adminReact, defaultStore).ContextSourceView;
    adminReact.reset();
    defaultStore.businessState("alpine").source.switch = openedBefore;
    const opened = [];
    const tree = renderTree(AdminView({
      businessId: "alpine",
      businessName: "Alpine Bakery",
      permissions: { view: true, connect: true, sync: true },
      openExternal: (url) => opened.push(url),
    }));
    return { tree, opened, text: textOf(tree) };
  };
  const first = draw(null);
  assert.match(first.text, /Link a SharePoint folder/);
  assert.doesNotMatch(first.text, /Approve Black 4 in Microsoft/);
  const press = (node, label) => {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some((entry) => press(entry, label));
    if (typeof node.props?.onClick === "function" && textOf(node.children).trim() === label) { node.props.onClick(); return true; }
    return press(node.children, label) || Object.values(node.props ?? {}).some((value) => value && typeof value === "object" && press(value, label));
  };
  assert.ok(press(first.tree, "Link a folder"));
  assert.deepEqual(first.opened, ["https://app.black4.ai/businesses/alpine/context?inbox=sharepoint"]);
  assert.match(first.text, /Link a Google Drive folder/);
  assert.ok(press(first.tree, "Link a Drive folder"));
  assert.equal(first.opened[1], "https://app.black4.ai/businesses/alpine/context?inbox=google-drive");
  assert.doesNotMatch(viewerText, /Link a (?:SharePoint|Google Drive) folder/);

  // A move already under way shows its steps straight away.
  const { text: adminText } = draw({ state: "awaiting_decision", folderPath: "Documents/Context", documents: 2, stays: 0 });
  assert.match(adminText, /1\. Approve Black 4 in Microsoft/);
  assert.match(adminText, /2\. Enter your SharePoint site URL/);
  assert.match(adminText, /3\. Pick the folder/);
  assert.match(adminText, /4\. Connect & check/);
});
