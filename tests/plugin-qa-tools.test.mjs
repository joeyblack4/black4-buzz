import assert from "node:assert/strict";
import test from "node:test";
import {
  createQaConsole, createQaPolicy, createQaTools, qaScrub, qaSnapshotDom, qaToolProblems, QA_ELEVATION_MS, QA_SELF_ID,
} from "../plugins/plugin-qa/plugin.js";

// Fictional keys, plugins and channels only: this repository is public.
const DRIVER = "a".repeat(64);
const OTHER = "b".repeat(64);
const TARGET_AGENT = "c".repeat(64);
const VIEWER = "f".repeat(64);
const QA_CHANNEL = "qa-sandbox-1";
const DM_CHANNEL = "dm-room-1";
const driver = { pubkey: DRIVER, owner: VIEWER };
const open = { enabled: true, allowedDriverAgentPubkeys: [DRIVER], allowedChannelIds: [QA_CHANNEL, DM_CHANNEL], allowedTargetAgentPubkeys: [TARGET_AGENT] };

// A tiny DOM, enough for the snapshot: tag, attributes, children, a box.
class El {
  constructor(tag, attrs = {}, children = [], extra = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    this.children = children;
    this.parent = null;
    for (const child of children) child.parent = this;
    Object.assign(this, { box: { x: 0, y: 0, width: 40, height: 20 }, scrollWidth: 100, clientWidth: 100 }, extra);
    this.ownerDocument = null;
  }
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
  get id() { return this.attrs.id ?? ""; }
  get textContent() { return (this.text ?? "") + this.children.map((child) => child.textContent).join(" "); }
  getBoundingClientRect() { return this.box; }
  all() { return this.children.flatMap((child) => [child, ...child.all()]); }
  querySelectorAll(selector) { return this.all().filter((el) => el.matches(selector)); }
  matches(selector) {
    return selector.split(",").some((part) => {
      const simple = part.trim();
      const role = /^\[role=([a-z]+)\]$/.exec(simple);
      if (role) return this.attrs.role === role[1];
      if (simple === "a[href]") return this.tagName === "A" && "href" in this.attrs;
      if (simple === "[contenteditable=true]" || simple.startsWith("[tabindex")) return false;
      return /^[a-z0-9]+$/.test(simple) && this.tagName === simple.toUpperCase();
    });
  }
  closest(selector) {
    for (let el = this; el; el = el.parent) {
      if (selector.includes("aria-hidden") && el.attrs["aria-hidden"] === "true") return el;
      if (selector.includes("[hidden]") && "hidden" in el.attrs) return el;
    }
    return null;
  }
}

function screen() {
  const password = new El("input", { type: "password", "aria-label": "Password" }, [], { value: "hunter2" });
  const token = new El("input", { name: "api_token", "aria-label": "API token" }, [], { value: "abc" });
  const search = new El("input", { "aria-label": "Search" }, [], { value: "find nsec1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq now" });
  const save = new El("button", {}, [], { text: "Save" });
  const unnamed = new El("button", {}, []);
  const ghost = new El("button", { "aria-label": "Ghost" }, [], { box: { x: 0, y: 0, width: 0, height: 0 } });
  const alert = new El("div", { role: "alert" }, [], { text: "This page couldn't open" });
  const hidden = new El("div", { "aria-hidden": "true" }, [new El("button", { "aria-label": "Secret menu" })]);
  const heading = new El("h2", {}, [], { text: "Example settings" });
  const root = new El("div", { "data-main-workspace": "" }, [heading, password, token, search, save, unnamed, ghost, alert, hidden], { scrollWidth: 140, clientWidth: 100 });
  const html = new El("html", { "data-color-mode": "dark" }, [root]);
  const doc = {
    documentElement: html,
    getElementById: () => null,
    querySelector: (selector) => (selector === "[data-main-workspace]" ? root : null),
    defaultView: { getComputedStyle: () => ({ overflowX: "visible" }) },
  };
  for (const el of [html, ...html.all()]) el.ownerDocument = doc;
  return { doc, root };
}

function setup({ settings = open, route = { kind: "page", pluginId: "example.plugin", pageId: "home" }, staff = true } = {}) {
  let clock = new Date(2026, 11, 10, 9).getTime();
  const timers = [];
  const setTimer = (run, ms) => { const timer = { run, at: clock + ms, live: true }; timers.push(timer); return timer; };
  const clearTimer = (timer) => { if (timer) timer.live = false; };
  const advance = (ms) => { clock += ms; for (const timer of timers) if (timer.live && timer.at <= clock) { timer.live = false; timer.run(); } };
  let ids = 0;
  const store = new Map();
  const policy = createQaPolicy({ storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }), now: () => clock, makeId: () => `session-${++ids}`, setTimer, clearTimer });
  if (staff) policy.setStaff(true);
  policy.saveSettings(settings);
  const nav = { target: route, opened: [], pending: null };
  const navigation = {
    snapshot: () => ({ entry: { target: nav.target }, status: "ready" }),
    open(target) { nav.opened.push(target); if (nav.pending) return nav.pending.then(() => { nav.target = target; return { status: "opened" }; }); nav.target = target; return Promise.resolve({ status: "opened" }); },
  };
  const relay = { snapshot: () => ({ viewer: VIEWER, scope: { viewer: VIEWER, communityOrigin: "relay.example" },
    session: { channels: { list: () => ({ channels: [{ id: QA_CHANNEL, channelType: "stream" }, { id: DM_CHANNEL, channelType: "dm" }] }) } } }) };
  const exampleTool = { pluginId: "example.plugin", name: "example_lookup", description: "Looks up an example.", inputSchema: { type: "object" }, call() {} };
  const brokenTool = { pluginId: "example.plugin", name: "Bad-Name", description: "", inputSchema: { type: "array" }, call() {} };
  const host = {
    navigation, relay,
    pages: { snapshot: () => [{ pluginId: "example.plugin", id: "home", title: "Example" }, { pluginId: "other.plugin", id: "x" }] },
    panels: { snapshot: () => [{ pluginId: "example.plugin", id: "side", title: "Side" }], requestOpen: () => true },
    sidebarSections: { snapshot: () => [] },
    agents: { tools: () => [exampleTool, brokenTool, { pluginId: "other.plugin", name: "other_tool", description: "x", inputSchema: { type: "object" } }] },
    pluginStatus: { isActive: (id, revision) => id === "example.plugin" && revision === "r7" },
    setTimer, clearTimer, win: { addEventListener() {}, removeEventListener() {} }, con: { error() {}, warn() {} },
  };
  const { doc } = screen();
  host.doc = doc;
  const qa = createQaTools(policy, host);
  const tool = (name) => qa.tools.find((entry) => entry.name === name);
  const plugins = { list: async () => ({ plugins: [{ id: "example.plugin", enabled: true, bundled: false, revision: "r7" }] }) };
  const call = async (name, args = {}, client = driver) => {
    const promise = tool(name).call({ ...client, plugins }, {}, args);
    for (let i = 0; i < 5; i++) { await Promise.resolve(); advance(0); }
    advance(300);
    return JSON.parse(await promise);
  };
  return { policy, qa, call, advance, nav, host };
}

test("every tool is a valid Buzz agent tool with the b4qa_ prefix", () => {
  const { qa } = setup();
  assert.deepEqual(qa.tools.map((tool) => tool.name), ["b4qa_policy", "b4qa_session_start", "b4qa_session_end", "b4qa_audit_plugin", "b4qa_open", "b4qa_snapshot", "b4qa_console"]);
  for (const tool of qa.tools) assert.deepEqual(qaToolProblems(tool), [], tool.name);
});

test("standard mode tests one plugin, any plugin, with nothing needed from that plugin", async () => {
  const { call } = setup();
  const started = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal(started.ok, true);
  assert.equal(started.scope.elevated, false);
  assert.equal((await call("b4qa_open", { sessionId: started.sessionId, kind: "plugin_page", pluginId: "other.plugin", pageId: "x" })).denied, "surface_outside_session");
  assert.equal((await call("b4qa_open", { sessionId: started.sessionId, kind: "plugin_page", pluginId: "example.plugin", pageId: "home" })).ok, true);
  const shot = await call("b4qa_snapshot", { sessionId: started.sessionId });
  assert.equal(shot.ok, true);
  assert.equal(shot.route.pluginId, "example.plugin");
});

test("several plugins or * need a person to turn on Staff Elevated Mode, which ends itself after 30 minutes", async () => {
  const { policy, call, advance } = setup();
  assert.equal((await call("b4qa_session_start", { targetPluginIds: ["example.plugin", "buzz.agents"] })).denied, "elevation_required");
  assert.equal(policy.describe(driver).profile, "standard");
  policy.elevate();
  assert.equal(policy.describe(driver).profile, "elevated");
  const started = await call("b4qa_session_start", { targetPluginIds: "*" });
  assert.equal(started.ok, true);
  assert.equal(started.scope.elevated, true);
  assert.equal((await call("b4qa_open", { sessionId: started.sessionId, kind: "plugin_page", pluginId: "buzz.agents", pageId: "agents" })).ok, true);
  advance(QA_ELEVATION_MS);
  assert.equal(policy.elevation(), null);
  assert.equal(policy.session(), null, "the elevated run ended with the elevation");
  assert.equal(policy.audit().some((entry) => entry.reason === "elevation_expired"), true);
});

test("no agent tool can turn on elevation, and QA can never target, open or reload itself", async () => {
  const { policy, qa, call } = setup();
  assert.equal(qa.tools.some((tool) => /elevat|setting/.test(tool.name)), false);
  assert.equal((await call("b4qa_session_start", { targetPluginId: QA_SELF_ID })).denied, "self_target");
  policy.elevate();
  assert.equal((await call("b4qa_session_start", { targetPluginIds: ["example.plugin", QA_SELF_ID] })).denied, "self_target");
  const { sessionId } = await call("b4qa_session_start", { targetPluginIds: "*" });
  assert.equal((await call("b4qa_open", { sessionId, kind: "settings_card", pluginId: QA_SELF_ID, cardId: "plugin-qa" })).denied, "hard_denied");
  assert.equal((await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: QA_SELF_ID, pageId: "dashboard" })).denied, "hard_denied");
  assert.equal(policy.inScope(sessionId, QA_SELF_ID), false, "* never includes QA itself");
  assert.equal((await call("b4qa_audit_plugin", { pluginId: QA_SELF_ID, reload: true })).denied, "self_reload");
  assert.equal((await call("b4qa_audit_plugin", { pluginId: QA_SELF_ID })).ok, true, "reading QA's own status is fine");
});

test("the hard-denied floor holds in Elevated Mode", async () => {
  const { policy, call } = setup();
  policy.elevate();
  const { sessionId } = await call("b4qa_session_start", { targetPluginIds: "*", mode: "full", channelId: QA_CHANNEL });
  for (const [pluginId, cardId] of [["buzz.settings", "identity"], ["buzz.settings", "keychain"], ["buzz.settings", "private-key"]]) {
    const result = await call("b4qa_open", { sessionId, kind: "settings_card", pluginId, cardId });
    assert.equal(result.denied, "hard_denied", cardId);
  }
  assert.equal((await call("b4qa_open", { sessionId, kind: "channel", channelId: DM_CHANNEL })).denied, "dm_blocked", "a listed DM is still a DM");
});

test("elevation that ends while Buzz is still navigating returns nothing and kills earlier refs", async () => {
  const { policy, qa, call, advance, nav } = setup();
  policy.elevate();
  const { sessionId } = await call("b4qa_session_start", { targetPluginIds: "*" });
  await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin", pageId: "home" });
  const first = await call("b4qa_snapshot", { sessionId });
  assert.equal(first.ok, true);
  assert.ok(qa.element(driver, sessionId, "e1"), "a fresh ref resolves");
  let release;
  nav.pending = new Promise((resolve) => { release = resolve; });
  const opening = qa.tools.find((tool) => tool.name === "b4qa_open").call(driver, {}, { sessionId, kind: "plugin_page", pluginId: "buzz.agents", pageId: "agents" });
  await Promise.resolve();
  advance(QA_ELEVATION_MS);
  release();
  const result = JSON.parse(await opening);
  assert.equal(result.ok, false);
  assert.equal(result.denied, "session_ended");
  assert.equal(qa.element(driver, sessionId, "e1"), null, "old refs are gone");
  assert.equal((await call("b4qa_snapshot", { sessionId })).denied, "no_session");
  assert.equal((await call("b4qa_console", { sessionId })).denied, "no_session");
});

test("audit_plugin reports any installed plugin's parts and tool problems", async () => {
  const { call } = setup();
  const report = await call("b4qa_audit_plugin", { pluginId: "example.plugin" });
  assert.equal(report.installed, true);
  assert.equal(report.enabled, true);
  assert.equal(report.revision, "r7");
  assert.equal(report.active, true);
  assert.deepEqual(report.registered.pages, [{ id: "home", title: "Example", placement: null }]);
  assert.equal(report.registered.panels.length, 1);
  assert.deepEqual(report.registered.agentTools.map((tool) => tool.name), ["example_lookup", "Bad-Name"]);
  assert.equal(report.checks.toolProblems.length, 1);
  assert.ok(report.checks.toolProblems[0].problems.length >= 3);
  const reload = await call("b4qa_audit_plugin", { pluginId: "example.plugin", reload: true });
  assert.equal(reload.reload.status, "not_available_to_plugins");
  const missing = await call("b4qa_audit_plugin", { pluginId: "clickup.example" });
  assert.equal(missing.installed, false);
  assert.equal(missing.checks.registersSomething, false);
});

test("snapshots redact secrets, skip hidden things, report theme and usability problems", () => {
  const { doc, root } = screen();
  const shot = qaSnapshotDom(root, { doc });
  const byName = Object.fromEntries(shot.nodes.map((node) => [node.name, node]));
  assert.equal(byName.Password.value, "[REDACTED]");
  assert.equal(byName["API token"].value, "[REDACTED]");
  assert.equal(byName.Search.value, "find [REDACTED] now");
  assert.equal(byName["Secret menu"], undefined, "aria-hidden content is skipped");
  assert.ok(byName["Example settings"], "headings are included");
  assert.deepEqual(shot.nodes.map((node) => node.ref), shot.nodes.map((_, index) => `e${index + 1}`));
  assert.equal(shot.diagnostics.unnamed.length, 1);
  assert.equal(shot.diagnostics.zeroArea.length, 1);
  assert.deepEqual(shot.diagnostics.alerts, ["This page couldn't open"]);
  assert.equal(shot.diagnostics.overflow[0].by, 40);
});

test("snapshot tool returns the theme and logs alerts; another driver can't read the run", async () => {
  const { policy, call } = setup({ settings: { ...open, allowedDriverAgentPubkeys: [DRIVER, OTHER] } });
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const shot = await call("b4qa_snapshot", { sessionId });
  assert.equal(shot.theme, "dark");
  assert.equal((await call("b4qa_snapshot", { sessionId }, { pubkey: OTHER, owner: VIEWER })).denied, "session_owner_mismatch");
  assert.equal((await call("b4qa_console", { sessionId }, { pubkey: OTHER, owner: VIEWER })).denied, "session_owner_mismatch");
  const log = await call("b4qa_console", { sessionId, level: "error" });
  assert.equal(log.entries.some((entry) => entry.source === "alert"), true);
  assert.ok(policy.audit().length > 0);
});

test("snapshot refuses a screen outside the run", async () => {
  const { call } = setup({ route: { kind: "page", pluginId: "other.plugin", pageId: "x" } });
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await call("b4qa_snapshot", { sessionId })).denied, "surface_outside_session");
});

test("channel kind and the viewer come from Buzz, not from the tool's arguments", async () => {
  const { policy, call } = setup();
  assert.equal((await call("b4qa_session_start", { targetPluginId: "example.plugin", mode: "chat", channelId: DM_CHANNEL, channelKind: "channel" })).denied, "dm_blocked");
  assert.equal((await call("b4qa_session_start", { targetPluginId: "example.plugin", mode: "chat", channelId: "unknown-room" })).denied, "channel_kind_unknown");
  assert.equal((await call("b4qa_policy", {}, { pubkey: DRIVER, owner: OTHER })).caller, "owner_mismatch", "the viewer is read from Buzz's relay");
  const started = await call("b4qa_session_start", { targetPluginId: "example.plugin", mode: "chat", channelId: QA_CHANNEL });
  assert.equal(started.ok, true);
  assert.equal(policy.audit().at(-1).viewer, VIEWER);
});

test("console capture scrubs secrets, filters by level and sequence, and restores console", () => {
  const listeners = {};
  const win = { addEventListener: (name, fn) => { listeners[name] = fn; }, removeEventListener: (name) => { delete listeners[name]; } };
  const calls = [];
  const con = { error: (...args) => calls.push(["error", ...args]), warn: (...args) => calls.push(["warn", ...args]) };
  const original = con.error;
  const log = createQaConsole({ win, con, now: () => 1 });
  log.start();
  con.warn("slow render");
  con.error(new Error("boom with sk-ABCDEFGHIJKLMNOPQRSTUV"));
  listeners.error({ message: "window broke", error: new Error("window broke") });
  listeners.unhandledrejection({ reason: new Error("promise broke") });
  assert.equal(calls.length, 2, "the real console still logs");
  assert.deepEqual(log.read().map((entry) => entry.source), ["console", "console", "window.error", "unhandledrejection"]);
  assert.equal(log.read({ level: "error" }).length, 3);
  assert.match(log.read()[1].message, /\[REDACTED\]/);
  assert.equal(log.read({ sinceSeq: 3 }).length, 1);
  log.stop();
  assert.equal(con.error, original);
  assert.equal(Object.keys(listeners).length, 0);
  assert.equal(qaScrub("ghp_ABCDEFGHIJKLMNOPQRSTUVWX"), "[REDACTED]");
});

test("Accept-assistant runs keep who accepted apart from who executed, and would-deny apart from refused", async () => {
  const { policy, call } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin", acceptedBy: TARGET_AGENT });
  assert.equal(policy.session().acceptedBy, TARGET_AGENT);
  assert.equal(policy.recordObservation(driver, { sessionId, observed: "would_deny", check: "agent_bindings report-only", executionIdentity: { pubkey: OTHER } }).ok, true);
  assert.equal(policy.recordObservation(driver, { sessionId, observed: "refused", check: "tool_cap", executionIdentity: { pubkey: OTHER } }).ok, true);
  assert.equal(policy.recordObservation(driver, { sessionId, observed: "maybe" }).denied, "bad_observation");
  const [wouldDeny, refused] = policy.audit().filter((entry) => entry.tool === "observe" && entry.reason !== "bad_observation");
  assert.equal(wouldDeny.outcome, "would_deny");
  assert.equal(refused.outcome, "refused");
  assert.equal(wouldDeny.acceptedBy, TARGET_AGENT);
  assert.equal(wouldDeny.executionPubkey, OTHER);
  const ended = await call("b4qa_session_end", { sessionId });
  assert.equal(ended.summary.acceptedBy, TARGET_AGENT);
});
