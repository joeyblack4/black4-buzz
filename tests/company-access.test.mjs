import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { drawn } from "./drawn.mjs";
import { settle } from "./fakes.mjs";
import { workspaceCall } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/company-tab-model.js",
    "src/workspace/home-data.js",
    "src/workspace/company-access-model.js",
    "src/workspace/company-access-data.js",
    "src/workspace/company-tools-model.js",
    "src/workspace/company-tools-ui.js",
    "src/workspace/company-access-ui.js",
    "src/workspace/company-details.js",
  ]
    .map((path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat(
      "const companyParts = () => ({}), bindingToolLogo = () => null;",
      "return { companyAccessStore, companyAccessScreens, companyDetailsScreens, accessGroupsList, accessMembers, accessLogOutcome, accessLogFilter, accessLogRow, accessExportDateProblem, accessExportSummary, accessFormatExport, accessGroupProblem, accessTimezoneProblem, companyPlace };",
    )
    .join("\n"),
)();

const {
  companyAccessStore,
  companyAccessScreens,
  companyDetailsScreens,
  accessGroupsList,
  accessMembers,
  accessLogOutcome,
  accessLogFilter,
  accessLogRow,
  accessExportDateProblem,
  accessExportSummary,
  accessFormatExport,
  accessGroupProblem,
  accessTimezoneProblem,
  companyPlace,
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
    for (const k of ["header", "trailing", "actions", "children"]) {
      if (node.props?.[k] != null) parts.push(textOf(node.props[k]));
    }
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
    useLayoutEffect: () => {},
    useSyncExternalStore: (_, snap) => snap(),
  };
}

test("company access model formats teams, log rows and validation", () => {
  const access = {
    memberships: [
      { workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active", agent: false },
      { workosUserId: "u2", name: "Bot", email: "bot@alpine.test", status: "active", agent: true },
    ],
    toolAccess: {
      groups: [
        { groupId: "g2", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] },
        { groupId: "g1", name: "Finance", all: true, allowed: [], members: [] },
      ],
    },
  };
  assert.deepEqual(accessGroupsList(access).map((g) => g.name), ["Finance", "Sales"]);
  assert.deepEqual(accessMembers(access).map((m) => m.name), ["Pat"]);
  assert.deepEqual(companyPlace({ section: "access", view: "data-default" }, true), { section: "audit" });
  assert.deepEqual(companyPlace({ section: "access", view: "timezone" }, true), { section: "details", view: "timezone" });

  const row = accessLogRow(
    { id: "e1", at: "2026-12-16T03:00:00Z", kind: "customer", workosUserId: "u1", agentKey: "k1", operation: "get_shopify_orders", effect: "read", outcome: "error", code: "forbidden", ms: 42 },
    new Map([["u1", { name: "Pat" }]]),
  );
  assert.equal(row.title, "get_shopify_orders");
  assert.match(row.subtitle, /Pat \(via agent\)/);
  assert.match(row.subtitle, /Refused \(forbidden\)/);
  assert.equal(row.outcome, "refused");
  assert.equal(row.failed, true);

  const errRow = accessLogRow(
    { id: "e2", at: "2026-12-16T03:01:00Z", kind: "customer", workosUserId: "u1", operation: "sync", effect: "write", outcome: "error", code: "upstream_timeout", ms: 500 },
    new Map([["u1", { name: "Pat" }]]),
  );
  assert.equal(errRow.outcome, "failed");
  assert.match(errRow.subtitle, /Failed \(upstream_timeout\)/);
  assert.equal(accessLogOutcome({ outcome: "ok", code: null }), "succeeded");
  assert.equal(accessLogFilter([{ outcome: "ok" }, { outcome: "error", code: "forbidden" }], "failed").length, 1);

  assert.equal(accessExportDateProblem({ from: "2026-01-01", to: "2026-06-01" }), "");
  assert.match(accessExportDateProblem({ from: "2026-06-01", to: "2026-01-01" }), /on or before/);
  assert.match(accessExportDateProblem({ from: "bad" }), /YYYY-MM-DD/);

  const sampleRecord = {
    business: { id: "alpine", name: "Alpine Bakery" },
    generatedAt: "2026-12-16T00:00:00Z",
    period: { from: "2026-01-01", to: null },
    reviewScope: "shared",
    goals: { items: [{ id: "g1", path: "goals/rev.md", title: "Grow revenue", description: "Up 20%", updatedAt: "2026-12-01T00:00:00Z", jobIds: ["j1"] }] },
    jobs: { items: [{ id: "j1", name: "Weekly digest", status: "active", schedule: "Mondays", updatedAt: "2026-12-01T00:00:00Z" }], runs: [{ id: "r1" }] },
    skills: { own: [{ name: "pricing", description: "Pricing skill", version: 2, updatedAt: "2026-12-01T00:00:00Z" }], shared: [{ name: "seo", description: "SEO", folder: "core" }] },
    reviews: { items: [{ id: "rv1", title: "Price update", createdAt: "2026-12-10T00:00:00Z", updatedAt: "2026-12-10T00:00:00Z", voided: null, items: [{ id: "i1" }] }] },
  };
  assert.deepEqual(accessExportSummary(sampleRecord), { goals: 1, jobs: 1, runs: 1, skills: 2, ownSkills: 1, sharedSkills: 1, reviews: 1 });
  assert.match(accessFormatExport(sampleRecord, "json").text, /"Alpine Bakery"/);
  assert.match(accessFormatExport(sampleRecord, "markdown").text, /# Alpine Bakery — Record Export/);
  assert.match(accessFormatExport(sampleRecord, "csv").text, /goal,g1,Grow revenue/);
  assert.deepEqual(companyPlace({ section: "access", view: "export" }, true), { section: "audit", view: "export" });

  assert.match(accessGroupProblem({ name: "" }), /Give the team a name/);
  assert.equal(accessGroupProblem({ name: "Sales" }), "");
  assert.match(accessTimezoneProblem("bad zone!"), /IANA timezone/);
  assert.equal(accessTimezoneProblem("America/Los_Angeles"), "");

  assert.deepEqual(companyPlace({ section: "access", view: "log" }, true), { section: "audit", view: "log" });
  assert.deepEqual(companyPlace({ section: "access", view: "log" }, false), { section: "roles" });
  assert.deepEqual(companyPlace({ section: "access", group: "g1" }, true), { team: "g1" });
  assert.deepEqual(companyPlace({ section: "access", view: "new-group" }, true), { view: "new-team" });
  assert.deepEqual(companyPlace({ section: "access", group: "g1" }, false), { section: "roles" });
});

test("companyAccessStore loads access, log and attributes writes via workspaceCall without calling get_data_access", async () => {
  const calls = [];
  const call = workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "list_customer_access") {
        return {
          businessId: "alpine",
          memberships: [{ workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active" }],
          invitations: [],
          toolAccess: { tools: [{ connectionId: "c1", provider: "shopify", label: "Shopify" }], groups: [{ groupId: "g1", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] }] },
        };
      }
      if (name === "get_access_log") {
        return {
          businessId: "alpine",
          entries: [{ id: "e1", at: "2026-12-16T03:00:00Z", kind: "customer", workosUserId: "u1", operation: "get_shopify_orders", effect: "read", outcome: "ok", ms: 18 }],
          nextBefore: "e0",
        };
      }
      if (name === "set_access_group") return { businessId: "alpine", group: { groupId: "g2", name: args.name } };
      if (name === "set_reporting_timezone") return { businessId: "alpine", timezone: args.timezone, previous: null };
      if (name === "export_business_record") return { business: { id: "alpine", name: "Alpine Bakery" }, generatedAt: "2026-12-16T00:00:00Z", period: { from: args.from ?? null, to: args.to ?? null }, reviewScope: "shared", goals: { items: [] }, jobs: { items: [], runs: [] }, skills: { own: [], shared: [] }, reviews: { items: [] } };
      if (name === "get_business_record_link") return { name: "alpine-bakery-record-2026-12-16.json", url: "https://api.black4.ai/api/v1/client/downloads/tok_abc.sig_123", expiresAt: "2026-12-16T00:05:00Z" };
      return {};
    },
  );

  const store = companyAccessStore(call);
  await store.load("alpine");
  assert.equal(calls.some((c) => c.name === "get_data_access"), false);

  await store.loadLog("alpine", { person: "u1" });
  assert.equal(store.stateOf("alpine").log.length, 1);
  assert.equal(store.stateOf("alpine").logNextBefore, "e0");

  const grp = await store.saveGroup("alpine", { name: "Ops", all: false, allowed: ["c1"], members: ["u1"] });
  assert.equal(grp.ok, true);
  const groupCall = calls.find((c) => c.name === "set_access_group");
  assert.equal(groupCall.args.requestedBy, "Pat");

  const tz = await store.saveTimezone("alpine", "America/New_York");
  assert.equal(tz.ok, true);
  const tzCall = calls.find((c) => c.name === "set_reporting_timezone");
  assert.equal(tzCall.args.timezone, "America/New_York");
  assert.equal("requestedBy" in tzCall.args, false);

  const exp = await store.runExport("alpine", { from: "2026-01-01" });
  assert.equal(exp.ok, true);
  assert.equal(store.stateOf("alpine").exportRecord.business.name, "Alpine Bakery");
  assert.deepEqual(calls.find((c) => c.name === "export_business_record").args, { businessId: "alpine", from: "2026-01-01" });

  const link = await store.downloadLink("alpine", { format: "markdown", from: "2026-01-01", to: "2026-12-31" });
  assert.equal(link, "https://api.black4.ai/api/v1/client/downloads/tok_abc.sig_123");
  assert.deepEqual(calls.find((c) => c.name === "get_business_record_link").args, { businessId: "alpine", format: "markdown", from: "2026-01-01", to: "2026-12-31" });

  const badStore = companyAccessStore(async () => ({ url: "https://evil.example/file" }));
  await assert.rejects(() => badStore.downloadLink("alpine", { format: "json" }), /didn't send a link/);
});

test("ExportView downloads directly via a signed link without punting to the web", async () => {
  const opened = [], asked = [];
  const store = companyAccessStore(async (name, args) => {
    asked.push({ name, args });
    if (name === "list_customer_access") return { businessId: "alpine", memberships: [], invitations: [], toolAccess: { tools: [], groups: [] } };
    if (name === "get_business_record_link") return { name: "alpine-record.json", url: "https://api.black4.ai/api/v1/client/downloads/tok.sig", expiresAt: "2027-01-01T12:05:00Z" };
    return {};
  });
  await store.load("alpine");
  const view = drawn((react) => companyAccessScreens(react, store, { manage: true }).View, {
    businessId: "alpine",
    place: { section: "audit", view: "export" },
    open() {},
    onDraft() {},
    copyText() {},
    openExternal: (url) => opened.push(url),
  });
  const text = await view.text();
  assert.match(text, /Download JSON/);
  assert.doesNotMatch(text, /Save as a file on the web/);
  await view.click("Download JSON");
  await settle();
  assert.deepEqual(asked.filter((c) => c.name === "get_business_record_link"), [{ name: "get_business_record_link", args: { businessId: "alpine", format: "json" } }]);
  assert.deepEqual(opened, ["https://api.black4.ai/api/v1/client/downloads/tok.sig"]);
});

test("companyAccessScreens renders overview, teams link and log views without data-area controls", async () => {
  const store = companyAccessStore(async (name) => {
    if (name === "list_customer_access") {
      return {
        businessId: "alpine",
        memberships: [{ workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active" }],
        invitations: [],
        toolAccess: { tools: [{ connectionId: "c1", provider: "shopify", label: "Shopify" }], groups: [{ groupId: "g1", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] }] },
      };
    }
    if (name === "get_access_log") {
      return {
        businessId: "alpine",
        entries: [{ id: "e1", at: "2026-12-16T03:00:00Z", kind: "customer", workosUserId: "u1", operation: "get_shopify_orders", effect: "read", outcome: "ok", ms: 18 }],
        nextBefore: null,
      };
    }
    return {};
  });
  await store.load("alpine");
  await store.loadLog("alpine");

  const react = makeReact();
  const screen = companyAccessScreens(react, store, { manage: true, canTimezone: true });
  react.reset();
  const overview = textOf(renderTree(screen.View({ businessId: "alpine", place: { section: "audit" }, open: () => {}, onDraft: () => {} })));
  assert.match(overview, /Audit & export/);
  assert.doesNotMatch(overview, /Data access|Data restrictions|Classified resources|Edit default|Teams live alongside/);
  assert.match(overview, /Access log/);
  assert.match(overview, /Export business record/);

  const logReact = makeReact();
  const logScreen = companyAccessScreens(logReact, store, { manage: true, canTimezone: true });
  logReact.reset();
  const logText = textOf(renderTree(logScreen.View({ businessId: "alpine", place: { section: "audit", view: "log" }, open: () => {}, onDraft: () => {} })));
  assert.match(logText, /get_shopify_orders/);
  assert.match(logText, /Pat/);
});

test("companyAccessScreens labels export date and timezone inputs without dead Teams pointer", async () => {
  const store = companyAccessStore(async (name) => {
    if (name === "list_customer_access") {
      return {
        businessId: "alpine",
        memberships: [
          { id: "om_pat", workosUserId: "u1", name: "Pat", email: "pat@alpine.test", status: "active", roleSlug: "business-admin" },
          { id: "om_sam", workosUserId: "u2", name: "Sam", email: "sam@alpine.test", status: "active", roleSlug: "business-teammate" },
        ],
        invitations: [],
        toolAccess: {
          tools: [{ connectionId: "c1", provider: "shopify", label: "Shopify" }],
          groups: [{ groupId: "g1", name: "Sales", all: false, allowed: ["c1"], members: ["u1"] }],
          people: [{ workosUserId: "u2", all: false, allowed: ["c1"], readOnly: [], warehouseOnly: [] }],
        },
      };
    }
    return {};
  });
  await store.load("alpine");
  const react = makeReact();
  const screen = companyAccessScreens(react, store, { manage: true, canTimezone: true });

  // Export and timezone inputs expose accessible labels linked to their row titles.
  const collect = (node, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { node.forEach((n) => collect(n, out)); return out; }
    out.push(node);
    if (node.props?.children) collect(node.props.children, out);
    if (Array.isArray(node.children)) node.children.forEach((n) => collect(n, out));
    return out;
  };
  react.reset();
  const exportNodes = collect(renderTree(screen.View({ businessId: "alpine", place: { section: "audit", view: "export" }, open: () => {}, onDraft: () => {} })));
  const fromInput = exportNodes.find((n) => n.type === "input" && n.props["aria-label"] === "From date");
  const toInput = exportNodes.find((n) => n.type === "input" && n.props["aria-label"] === "To date");
  assert.ok(fromInput?.props.id && exportNodes.some((n) => n.type === "label" && n.props.htmlFor === fromInput.props.id), "From date input is labeled");
  assert.ok(toInput?.props.id && exportNodes.some((n) => n.type === "label" && n.props.htmlFor === toInput.props.id), "To date input is labeled");

  react.reset();
  const tzNodes = collect(renderTree(screen.View({ businessId: "alpine", place: { section: "details", view: "timezone" }, open: () => {}, onDraft: () => {} })));
  const tzInput = tzNodes.find((n) => n.type === "input" && n.props["aria-label"] === "IANA timezone name");
  assert.ok(tzInput?.props.id && tzNodes.some((n) => n.type === "label" && n.props.htmlFor === tzInput.props.id), "IANA timezone name input is labeled");
});

test("companyAccessStore loadLog ignores stale out-of-order person filter responses", async () => {
  const resolvers = new Map();
  const store = companyAccessStore((name, args) => {
    assert.equal(name, "get_access_log");
    return new Promise((resolve) => { resolvers.set(args.person || "all", resolve); });
  });
  const first = store.loadLog("alpine", { person: "u1" });
  const second = store.loadLog("alpine", { person: "u2" });
  resolvers.get("u2")({ businessId: "alpine", entries: [{ id: "new", workosUserId: "u2", operation: "new_op" }], nextBefore: null });
  await second;
  resolvers.get("u1")({ businessId: "alpine", entries: [{ id: "stale", workosUserId: "u1", operation: "stale_op" }], nextBefore: null });
  await first;
  assert.deepEqual(store.stateOf("alpine").log.map((e) => e.id), ["new"]);
  assert.equal(store.stateOf("alpine").logPerson, "u2");
});

test("companyAccessStore and TimezoneView show saved reportingTimezone, leave unknown empty with Save disabled, and stay compatible with older servers", async () => {
  const collect = (node, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (Array.isArray(node)) { node.forEach((n) => collect(n, out)); return out; }
    out.push(node);
    if (node.props?.children) collect(node.props.children, out);
    if (Array.isArray(node.children)) node.children.forEach((n) => collect(n, out));
    return out;
  };
  const inspectTimezoneView = (store, businessId = "alpine") => {
    const react = makeReact();
    const screen = companyAccessScreens(react, store, { manage: true, canTimezone: true });
    react.reset();
    const tree = renderTree(screen.View({ businessId, place: { section: "details", view: "timezone" }, open: () => {}, onDraft: () => {} }));
    const nodes = collect(tree);
    const input = nodes.find((n) => n.type === "input" && n.props["aria-label"] === "IANA timezone name");
    const saveBtn = nodes.find((n) => n.type === "button" && textOf(n).includes("Save timezone"));
    const detailsStore = {
      revision: 1,
      subscribe: () => () => {},
      stateOf: () => ({ details: { name: "Alpine", legalName: "", website: "", updatedAt: "2026-12-16T00:00:00Z" }, error: null, notice: null, busy: null }),
      load: () => {},
      dismiss: () => {},
    };
    const detailsScreen = companyDetailsScreens(react, detailsStore, { manage: true, accessStore: store, TimezoneView: screen.TimezoneView, canTimezone: true });
    react.reset();
    const overview = textOf(renderTree(detailsScreen.View({ businessId, place: { section: "details" }, open: () => {}, onDraft: () => {} })));
    return { tree, text: textOf(tree), input, saveBtn, overview };
  };

  // 1. New server returns saved reportingTimezone -> loaded into store, shown on Overview and prefilled in TimezoneView.
  const savedStore = companyAccessStore(async (name) => {
    if (name === "list_customer_access") return { businessId: "alpine", memberships: [], invitations: [], reportingTimezone: "America/New_York" };
    return {};
  });
  await savedStore.load("alpine");
  assert.equal(savedStore.stateOf("alpine").timezone, "America/New_York");
  assert.equal(savedStore.stateOf("alpine").timezoneKnown, true);
  const savedView = inspectTimezoneView(savedStore);
  assert.match(savedView.overview, /Current: America\/New_York/);
  assert.equal(savedView.input?.props.value, "America/New_York");
  assert.equal(savedView.saveBtn?.props.disabled, false);

  // 2. New server returns reportingTimezone: null (unset) -> empty field, Save disabled, no fake Los Angeles default.
  const unsetStore = companyAccessStore(async (name) => {
    if (name === "list_customer_access") return { businessId: "alpine", memberships: [], invitations: [], reportingTimezone: null };
    return {};
  });
  await unsetStore.load("alpine");
  assert.equal(unsetStore.stateOf("alpine").timezone, null);
  assert.equal(unsetStore.stateOf("alpine").timezoneKnown, true);
  const unsetView = inspectTimezoneView(unsetStore);
  assert.doesNotMatch(unsetView.overview, /America\/Los_Angeles/);
  assert.equal(unsetView.input?.props.value, "");
  assert.equal(unsetView.saveBtn?.props.disabled, true);
  assert.doesNotMatch(unsetView.text, /Choose or enter a timezone/);

  // 3. Today's older server (or unreachable warehouse) omits reportingTimezone -> empty field, Save disabled, and saving in-session still works.
  let savedCalls = 0;
  const legacyStore = companyAccessStore(async (name, args) => {
    if (name === "list_customer_access") return { businessId: "alpine", memberships: [], invitations: [] };
    if (name === "set_reporting_timezone") { savedCalls += 1; return { businessId: "alpine", timezone: args.timezone, previous: null }; }
    return {};
  });
  await legacyStore.load("alpine");
  assert.equal(legacyStore.stateOf("alpine").timezone, null);
  assert.equal(legacyStore.stateOf("alpine").timezoneKnown, false);
  const legacyView = inspectTimezoneView(legacyStore);
  assert.equal(legacyView.input?.props.value, "");
  assert.equal(legacyView.saveBtn?.props.disabled, true);
  await legacyView.saveBtn?.props.onClick?.({ preventDefault() {} });
  assert.equal(savedCalls, 0, "clicking Save while empty never calls set_reporting_timezone");

  const res = await legacyStore.saveTimezone("alpine", "Europe/London");
  assert.equal(res.ok, true);
  assert.equal(legacyStore.stateOf("alpine").timezone, "Europe/London");
  // Reloading against an older server that omits reportingTimezone preserves the in-session save instead of wiping it.
  await legacyStore.load("alpine", { force: true });
  assert.equal(legacyStore.stateOf("alpine").timezone, "Europe/London");
});

test("companyAccessStore and TimezoneView clear timezone on warehouse outage after a server-confirmed read, ignore stale pre-save reads, and preserve unsaved edits", async () => {
  let nextRead = async () => ({ businessId: "alpine", memberships: [], invitations: [] });
  const store = companyAccessStore(async (name, args) => {
    if (name === "list_customer_access") return nextRead();
    if (name === "set_reporting_timezone") return { businessId: "alpine", timezone: args.timezone, previous: null };
    return {};
  });
  await store.load("alpine");

  const view = drawn(
    (React) => companyAccessScreens(React, store, { manage: true, canTimezone: true }).View,
    { businessId: "alpine", place: { section: "access", view: "timezone" }, open: () => {}, onDraft: () => {} },
  );
  const readControl = async () => {
    const nodes = await view.settle();
    const input = nodes.find((n) => n.type === "input" && n.props["aria-label"] === "IANA timezone name");
    const saveBtn = nodes.find((n) => n.type === "button" && textOf(n).includes("Save timezone"));
    return { input, saveBtn };
  };

  // 1. Save Paris -> refresh to Tokyo (server-confirmed) -> warehouse outage (omits field) clears field and disables Save.
  await view.type("IANA timezone name", "Europe/Paris");
  await view.click("Save timezone");
  assert.equal(store.stateOf("alpine").timezone, "Europe/Paris");

  nextRead = async () => ({ businessId: "alpine", memberships: [], invitations: [], reportingTimezone: "Asia/Tokyo" });
  await store.load("alpine", { force: true });
  assert.equal(store.stateOf("alpine").timezone, "Asia/Tokyo");
  assert.equal((await readControl()).input?.props.value, "Asia/Tokyo");
  assert.equal((await readControl()).saveBtn?.props.disabled, false);

  // Warehouse outage omits reportingTimezone after a server-confirmed read -> clear field and disable Save.
  nextRead = async () => ({ businessId: "alpine", memberships: [], invitations: [] });
  await store.load("alpine", { force: true });
  assert.equal(store.stateOf("alpine").timezone, null);
  assert.equal(store.stateOf("alpine").timezoneKnown, false);
  const afterOutage = await readControl();
  assert.equal(afterOutage.input?.props.value, "", "outage clears stale Tokyo from input");
  assert.equal(afterOutage.saveBtn?.props.disabled, true, "outage disables Save timezone");

  // 2. A read started BEFORE saving London that finishes late with Tokyo must NOT clobber London.
  let resolveSlowRead;
  nextRead = () => new Promise((resolve) => { resolveSlowRead = resolve; });
  const slowRead = store.load("alpine", { force: true });

  await view.type("IANA timezone name", "Europe/London");
  await view.click("Save timezone");
  assert.equal(store.stateOf("alpine").timezone, "Europe/London");

  resolveSlowRead({ businessId: "alpine", memberships: [], invitations: [], reportingTimezone: "Asia/Tokyo" });
  await slowRead;
  assert.equal(store.stateOf("alpine").timezone, "Europe/London", "stale pre-save read never overwrites saved London");
  assert.equal((await readControl()).input?.props.value, "Europe/London");

  // 3. A subsequent warehouse outage AFTER saving London on a server-confirmed server still clears the field.
  nextRead = async () => ({ businessId: "alpine", memberships: [], invitations: [] });
  await store.load("alpine", { force: true });
  assert.equal(store.stateOf("alpine").timezone, null);
  assert.equal((await readControl()).input?.props.value, "");
  assert.equal((await readControl()).saveBtn?.props.disabled, true);

  // 4. Unsaved user edits are preserved across both server timezone updates and warehouse outages.
  await view.type("IANA timezone name", "America/Chicago");
  nextRead = async () => ({ businessId: "alpine", memberships: [], invitations: [], reportingTimezone: "Asia/Tokyo" });
  await store.load("alpine", { force: true });
  assert.equal((await readControl()).input?.props.value, "America/Chicago", "server update preserves unsaved edit");

  nextRead = async () => ({ businessId: "alpine", memberships: [], invitations: [] });
  await store.load("alpine", { force: true });
  assert.equal((await readControl()).input?.props.value, "America/Chicago", "warehouse outage preserves unsaved edit");
  assert.equal((await readControl()).saveBtn?.props.disabled, false);
});

