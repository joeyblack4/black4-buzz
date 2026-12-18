import assert from "node:assert/strict";
import test from "node:test";
import {
  createQaConsole, createQaPolicy, createQaTools, qaId, qaIsHardDenied, qaScrub, qaSnapshotDom, qaToolProblems, QA_ELEVATION_MS, QA_SELF_ID,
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
  hasAttribute(name) { return name in this.attrs; }
  get parentElement() { return this.parent; }
  get id() { return this.attrs.id ?? ""; }
  get textContent() { return (this.text ?? "") + this.children.map((child) => child.textContent).join(" "); }
  getBoundingClientRect() { return this.box; }
  all() { return this.children.flatMap((child) => [child, ...child.all()]); }
  querySelectorAll(selector) { return this.all().filter((el) => el.matches(selector)); }
  matches(selector) {
    return selector.split(",").some((part) => {
      const simple = part.trim();
      const owner = /^\[data-plugin-id="([^"]+)"\]$/.exec(simple);
      if (owner) return this.attrs["data-plugin-id"] === owner[1];
      if (simple === "[data-plugin-id]") return "data-plugin-id" in this.attrs;
      const present = /^\[([a-z-]+)\]$/.exec(simple);
      if (present) return present[1] in this.attrs;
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
  const nested = new El("div", { "data-plugin-id": "other.plugin" }, [new El("button", { "aria-label": "OTHER FIXTURE" })]);
  const contribution = new El("div", { "data-contribution-body": "" }, [new El("button", { "aria-label": "CONTRIBUTION FIXTURE" })]);
  const panel = new El("div", { "data-panel-workspace": "" }, [new El("p", {}, [], { text: "PANEL FIXTURE" })], { text: "PANEL FIXTURE" });
  const parent = new El("li", {}, [panel, new El("div", { "data-plugin-id": "other.plugin" }, [], { text: "OTHER FIXTURE" })], { text: "Row label" });
  const surface = new El("div", { "data-plugin-id": "example.plugin" }, [heading, password, token, search, save, unnamed, ghost, alert, hidden, nested, contribution, parent], { scrollWidth: 140, clientWidth: 100 });
  const sidePanel = new El("div", { "data-panel-workspace": "" }, [new El("button", { "aria-label": "SIDE PANEL FIXTURE" })]);
  const sibling = new El("div", { "data-plugin-id": "other.plugin" }, [new El("button", { "aria-label": "SIBLING FIXTURE" })]);
  const settingsRow = new El("button", { "data-plugin-id": "example.plugin", "aria-label": "View Example details" });
  const retained = new El("div", { display: "none" }, [new El("button", { "aria-label": "RETAINED FIXTURE" })]);
  const prompt = new El("div", { role: "dialog", "data-in-main": "" }, [new El("button", { "aria-label": "DIALOG FIXTURE" })]);
  const root = new El("div", { "data-main-workspace": "" }, [surface, sibling, settingsRow, sidePanel, retained]);
  root.prompt = prompt;
  const html = new El("html", { "data-color-mode": "dark" }, [root]);
  const doc = {
    documentElement: html,
    getElementById: () => null,
    querySelector: (selector) => (selector === "[data-main-workspace]" ? root : null),
    querySelectorAll: (selector) => html.querySelectorAll(selector),
    defaultView: { getComputedStyle: (el) => ({ overflowX: "visible", display: el.attrs?.display ?? "block", visibility: "visible" }) },
  };
  for (const el of [html, ...html.all()]) el.ownerDocument = doc;
  return { doc, root: surface, workspace: root };
}

function setup({ settings = open, route = { kind: "page", pluginId: "example.plugin", pageId: "home" }, staff = true, unmarked = false, dialog = false, navStatus = "ready" } = {}) {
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
    snapshot: () => ({ entry: { target: nav.target }, status: nav.status ?? navStatus }),
    open(target) { nav.opened.push(target); if (nav.pending) return nav.pending.then(() => { nav.target = target; return { status: "opened" }; }); nav.target = target; return Promise.resolve({ status: "opened" }); },
  };
  const relay = { snapshot: () => ({ viewer: VIEWER, scope: `wss://relay.example:${VIEWER}`, origin: "wss://relay.example",
    session: { channels: { list: () => ({ channels: [{ id: QA_CHANNEL, channelType: "stream" }, { id: "qa-sandbox-2", channelType: "stream" }, { id: DM_CHANNEL, channelType: "dm" }] }) } } }) };
  const exampleTool = { pluginId: "example.plugin", name: "example_lookup", description: "Looks up an example.", inputSchema: { type: "object" }, call() {} };
  const brokenTool = { pluginId: "example.plugin", name: "Bad-Name", description: "", inputSchema: { type: "array" }, call() {} };
  const host = {
    navigation, relay,
    pages: { snapshot: () => [{ pluginId: "example.plugin", id: "home", title: "Example" }, { pluginId: "other.plugin", id: "x" }] },
    panels: { snapshot: () => [{ pluginId: "example.plugin", id: "side", title: "Side" }], requestOpen: () => true },
    sidebarSections: { snapshot: () => [] },
    settingsCards: { snapshot: () => [{ pluginId: "example.plugin", id: "connection", title: "Example" }] },
    agents: { tools: () => [exampleTool, brokenTool, { pluginId: "other.plugin", name: "other_tool", description: "x", inputSchema: { type: "object" } }] },
    pluginStatus: { isActive: (id, revision) => id === "example.plugin" && revision === "r7" },
    setTimer, clearTimer, win: { addEventListener() {}, removeEventListener() {} }, con: { error() {}, warn() {} },
  };
  const { doc } = screen();
  const dialogs = dialog ? [doc.querySelector("[data-main-workspace]").prompt] : [];
  const pick = (selector) => (selector === "[role=dialog],[role=alertdialog]" ? dialogs : unmarked ? [] : doc.querySelectorAll(selector));
  host.doc = { ...doc, querySelectorAll: pick };
  const qa = createQaTools(policy, host);
  const tool = (name) => qa.tools.find((entry) => entry.name === name);
  const plugins = { list: async () => ({ plugins: [{ id: "example.plugin", enabled: true, bundled: false, revision: "r7" }] }) };
  const call = async (name, args = {}, client = driver) => {
    const promise = tool(name).call({ ...client, plugins }, {}, args);
    for (let i = 0; i < 5; i++) { await Promise.resolve(); advance(0); }
    advance(300);
    return JSON.parse(await promise);
  };
  return { policy, qa, call, advance, nav, host, console: host.consoleLog };
}

test("every tool is a valid Buzz agent tool with the b4qa_ prefix", () => {
  const { qa } = setup();
  assert.deepEqual(qa.tools.map((tool) => tool.name), ["b4qa_policy", "b4qa_session_start", "b4qa_session_end", "b4qa_audit_plugin", "b4qa_open", "b4qa_snapshot", "b4qa_console", "b4qa_check", "b4qa_act", "b4qa_screenshot", "b4qa_chat_send", "b4qa_chat_read"]);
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

test("snapshot names use permitted label text and mask values when a label cannot be fully read", () => {
  const outside = new El("label", {}, [], { text: "West hall" });
  const hidden = new El("span", {}, [], { text: "closed shelf" });
  const local = new El("span", {}, [], { text: "North" });
  const aisle = new El("label", {}, [hidden], { text: "Aisle" });
  const field = (attrs, labels = []) => new El("input", attrs, [], { value: "example value", labels });
  const ordinary = field({ "aria-labelledby": "north" });
  const mixed = field({ "aria-labelledby": "north aisle" });
  const missing = field({ "aria-labelledby": "unavailable", placeholder: "Lookup" });
  const tied = field({}, [local, outside]);
  const alert = new El("div", { role: "alert", "aria-labelledby": "west north" });
  const root = new El("div", {}, [local, aisle, ordinary, mixed, missing, tied, alert]);
  const labels = { north: local, aisle, west: outside };
  const doc = { getElementById: (id) => labels[id] };
  const shot = qaSnapshotDom(root, { doc, exclude: (el) => el === hidden });
  const fields = shot.nodes.filter((node) => node.role === "input").map(({ name, value }) => [name, value]);
  assert.deepEqual(fields, [
    ["North", "example value"], ["North Aisle", "[REDACTED]"],
    ["Lookup", "[REDACTED]"], ["North", "[REDACTED]"],
  ]);
  assert.deepEqual(shot.diagnostics.alerts, ["North"]);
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
  const all = () => true;
  assert.equal(log.read().length, 0, "nothing is readable without an ownership rule");
  assert.deepEqual(log.read({ owned: all }).map((entry) => entry.source), ["console", "console", "window.error", "unhandledrejection"]);
  assert.ok(log.read({ owned: all }).every((entry) => entry.pluginId === null), "window and console entries carry no owner");
  assert.equal(log.read({ level: "error", owned: all }).length, 3);
  assert.match(log.read({ owned: all })[1].message, /\[REDACTED\]/);
  assert.equal(log.read({ sinceSeq: 3, owned: all }).length, 1);
  log.stop();
  assert.equal(log.read({ owned: all }).length, 0, "stop clears the buffer");
  assert.equal(con.error, original);
  assert.equal(Object.keys(listeners).length, 0);
  assert.equal(qaScrub("ghp_ABCDEFGHIJKLMNOPQRSTUVWX"), "[REDACTED]");
});

test("Accept-assistant runs keep who accepted apart from who executed, and would-deny apart from refused", async () => {
  const { policy, call } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin", claimedAcceptedBy: TARGET_AGENT });
  assert.equal(policy.session().claimedAcceptedBy, TARGET_AGENT);
  assert.equal(policy.session().verifiedAcceptedBy, null, "a caller's say-so is never recorded as verified");
  assert.equal(policy.recordObservation(driver, { sessionId, observed: "would_deny", check: "agent_bindings report-only", executionIdentity: { pubkey: OTHER } }).ok, true);
  assert.equal(policy.recordObservation(driver, { sessionId, observed: "refused", check: "tool_cap", executionIdentity: { pubkey: OTHER } }).ok, true);
  assert.equal(policy.recordObservation(driver, { sessionId, observed: "maybe" }).denied, "bad_observation");
  const [wouldDeny, refused] = policy.audit().filter((entry) => entry.tool === "observe" && entry.reason !== "bad_observation");
  assert.equal(wouldDeny.outcome, "would_deny");
  assert.equal(refused.outcome, "refused");
  assert.equal(wouldDeny.claimedAcceptedBy, TARGET_AGENT);
  assert.equal(wouldDeny.executionPubkey, OTHER);
  const ended = await call("b4qa_session_end", { sessionId });
  assert.equal(ended.summary.claimedAcceptedBy, TARGET_AGENT);
});

test("snapshots read only the target's host-marked container, never nested or sibling plugins", async () => {
  const { call } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const shot = await call("b4qa_snapshot", { sessionId });
  assert.equal(shot.ok, true);
  assert.equal(shot.scope, "host_container");
  const names = shot.nodes.map((node) => node.name);
  assert.ok(names.includes("Save"));
  const text = JSON.stringify(shot);
  for (const fixture of ["OTHER FIXTURE", "CONTRIBUTION FIXTURE", "SIBLING FIXTURE", "PANEL FIXTURE", "SIDE PANEL FIXTURE", "View Example details"]) assert.equal(text.includes(fixture), false, fixture);
  assert.ok(names.includes("Row label"), "a parent keeps its own text without its skipped children's");
});

test("without a host boundary a snapshot is scope_unavailable, except for a * run", async () => {
  const { policy, call } = setup({ unmarked: true });
  const standard = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await call("b4qa_snapshot", { sessionId: standard.sessionId })).denied, "scope_unavailable");
  await call("b4qa_session_end", { sessionId: standard.sessionId });
  policy.elevate();
  const listed = await call("b4qa_session_start", { targetPluginIds: ["example.plugin", "buzz.agents"] });
  assert.equal((await call("b4qa_snapshot", { sessionId: listed.sessionId })).denied, "scope_unavailable", "an elevated list still needs a boundary");
  await call("b4qa_session_end", { sessionId: listed.sessionId });
  const everything = await call("b4qa_session_start", { targetPluginIds: "*" });
  const shot = await call("b4qa_snapshot", { sessionId: everything.sessionId });
  assert.equal(shot.scope, "all_surfaces");
  assert.equal(JSON.stringify(shot).includes("SIDE PANEL FIXTURE"), false, "side panels stay out even under *");
});

test("a background plugin's error reaches neither console nor audit, in standard or elevated lists", async () => {
  const listeners = {};
  const fakeWin = { addEventListener: (n, fn) => { listeners[n] = fn; }, removeEventListener: (n) => { delete listeners[n]; } };
  for (const elevatedList of [false, true]) {
    const { policy, call, host } = setup();
    host.win = fakeWin;
    const qa = createQaTools(policy, host);
    const run = async (name, args) => JSON.parse(await qa.tools.find((t) => t.name === name).call({ ...driver, plugins: { list: async () => ({ plugins: [] }) } }, {}, args));
    if (elevatedList) policy.elevate();
    const { sessionId } = await run("b4qa_session_start", elevatedList ? { targetPluginIds: ["example.plugin", "buzz.agents"] } : { targetPluginId: "example.plugin" });
    listeners.error({ message: "BACKGROUND FIXTURE ERROR", error: new Error("BACKGROUND FIXTURE ERROR") });
    await run("b4qa_snapshot", { sessionId });
    const log = await run("b4qa_console", { sessionId });
    assert.equal(JSON.stringify(log).includes("BACKGROUND"), false);
    assert.ok(log.unattributedCount >= 1, "the background error is only counted");
    assert.equal(log.entries.some((entry) => entry.source === "alert" && entry.pluginId === "example.plugin"), true, "the target's own alert is kept");
    const audit = await run("b4qa_audit_plugin", { sessionId, pluginId: "example.plugin" });
    assert.equal(JSON.stringify(audit).includes("BACKGROUND"), false);
    qa.dispose();
  }
});

test("case or spaces can't sneak QA itself past * or the deny list, and Manage plugins is off limits", async () => {
  const { policy, call } = setup();
  for (const id of ["AI.BLACK4.PLUGIN-QA", " ai.black4.plugin-qa ", "Ai.Black4.Plugin-QA"]) {
    assert.equal(qaId(id), QA_SELF_ID);
    assert.equal((await call("b4qa_session_start", { targetPluginId: id })).denied, "self_target", id);
    assert.equal((await call("b4qa_audit_plugin", { pluginId: id, reload: true })).denied, "self_reload", id);
  }
  policy.elevate();
  const { sessionId } = await call("b4qa_session_start", { targetPluginIds: "*" });
  for (const id of ["AI.BLACK4.PLUGIN-QA", "ai.black4.plugin-qa "]) {
    assert.equal(policy.inScope(sessionId, id), false, id);
    assert.equal((await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: id, pageId: "x" })).denied, "hard_denied", id);
  }
  for (const label of ["Manage plugins", "Plugins", "Plugin QA"]) assert.equal(qaIsHardDenied({ label }), true, label);
  assert.equal((await call("b4qa_open", { sessionId, kind: "settings_card", pluginId: "buzz.settings", cardId: "plugins" })).denied, "hard_denied");
});

test("open checks the caller first, validates arguments, and keeps panels beside the run's own channel", async () => {
  const { policy, call } = setup({ settings: { ...open, allowedChannelIds: [QA_CHANNEL, DM_CHANNEL, "qa-sandbox-2"] } });
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin", mode: "full", channelId: QA_CHANNEL });
  assert.equal((await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin" }, { pubkey: OTHER, owner: VIEWER })).denied, "driver_not_allowed", "an outsider learns nothing about the session");
  assert.equal((await call("b4qa_open", { sessionId: "guess", kind: "plugin_page", pluginId: "example.plugin" }, { pubkey: OTHER, owner: VIEWER })).denied, "driver_not_allowed");
  assert.equal((await call("b4qa_open", { sessionId, kind: "settings_card", pluginId: "example.plugin" })).denied, "cardId_required");
  assert.equal((await call("b4qa_open", { sessionId, kind: "panel", pluginId: "example.plugin" })).denied, "panel_required");
  assert.equal((await call("b4qa_open", { sessionId, kind: "channel" })).denied, "channelId_required");
  assert.equal((await call("b4qa_open", { sessionId, kind: "plugin_page" })).denied, "pluginId_required");
  assert.equal((await call("b4qa_open", { sessionId, kind: "panel", pluginId: "example.plugin", panel: "side", channelId: DM_CHANNEL })).denied, "dm_blocked");
  assert.equal((await call("b4qa_open", { sessionId, kind: "panel", pluginId: "example.plugin", panel: "side", channelId: "qa-sandbox-2" })).denied, "channel_outside_session");
  assert.equal((await call("b4qa_open", { sessionId, kind: "panel", pluginId: "example.plugin", panel: "side", channelId: QA_CHANNEL })).ok, true);
  policy.stop();
  const ui = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await call("b4qa_open", { sessionId: ui.sessionId, kind: "panel", pluginId: "example.plugin", panel: "side", channelId: QA_CHANNEL })).denied, "mode_forbids_chat");
});

test("a plugin opens by id alone, and audit lists its Settings cards", async () => {
  const { call, nav } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "Example.Plugin" });
  assert.equal((await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin" })).ok, true);
  assert.deepEqual(nav.opened.at(-1), { version: 1, kind: "plugin", pluginId: "example.plugin" });
  await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin", pageId: "home" });
  assert.deepEqual(nav.opened.at(-1), { version: 1, kind: "page", pluginId: "example.plugin", pageId: "home" });
  const audit = await call("b4qa_audit_plugin", { pluginId: "example.plugin" });
  assert.deepEqual(audit.registered.settingsCards, [{ id: "connection", title: "Example", section: "example.plugin/connection" }]);
});

test("refs check the viewer as well as the driver", async () => {
  const { qa, call } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  await call("b4qa_snapshot", { sessionId });
  assert.ok(qa.element(driver, sessionId, "e1"));
  assert.equal(qa.element({ pubkey: DRIVER, owner: OTHER }, sessionId, "e1"), null);
});

test("an error naming the target in its text or stack is still unattributed, even under *", async () => {
  const listeners = {};
  const { policy, host } = setup();
  host.win = { addEventListener: (n, fn) => { listeners[n] = fn; }, removeEventListener: (n) => { delete listeners[n]; } };
  const qa = createQaTools(policy, host);
  const run = async (name, args) => JSON.parse(await qa.tools.find((t) => t.name === name).call({ ...driver, plugins: { list: async () => ({ plugins: [] }) } }, {}, args));
  policy.elevate();
  const { sessionId } = await run("b4qa_session_start", { targetPluginIds: "*" });
  const error = new Error("example.plugin sync failed for Example Customer");
  error.stack = "Error: example.plugin sync failed\n    at example.plugin (blob:buzz/abc)";
  listeners.error({ message: error.message, error });
  const log = await run("b4qa_console", { sessionId });
  assert.equal(JSON.stringify(log).includes("Example Customer"), false);
  assert.equal(log.unattributedCount, 1);
  qa.dispose();
});

test("inside a verified boundary, retained pages and dialogs are left out; a covering dialog or unsettled route refuses", async () => {
  const { policy, call } = setup({ unmarked: true });
  policy.elevate();
  const { sessionId } = await call("b4qa_session_start", { targetPluginIds: "*" });
  const shot = await call("b4qa_snapshot", { sessionId });
  assert.equal(JSON.stringify(shot).includes("RETAINED FIXTURE"), false, "a display:none retained page stays out");
  const covered = setup({ dialog: true });
  const run = await covered.call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await covered.call("b4qa_snapshot", { sessionId: run.sessionId })).denied, "covered");
  const opening = setup({ navStatus: "waiting" });
  const second = await opening.call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await opening.call("b4qa_snapshot", { sessionId: second.sessionId })).denied, "not_settled");
});

test("Settings never falls back to the workspace behind it", async () => {
  const { policy, call } = setup({ unmarked: true, route: { kind: "settings", section: "buzz.settings/appearance" } });
  policy.elevate();
  const { sessionId } = await call("b4qa_session_start", { targetPluginIds: "*" });
  assert.equal((await call("b4qa_snapshot", { sessionId })).denied, "scope_unavailable");
  const marked = setup({ route: { kind: "settings", section: "example.plugin/connection" } });
  const run = await marked.call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await marked.call("b4qa_snapshot", { sessionId: run.sessionId })).denied, "scope_unavailable", "a marked card counts only inside the open Settings dialog");
});

test("a run's summary reports audit, navigation, snapshot and console coverage separately", async () => {
  const { call } = setup({ unmarked: true });
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  await call("b4qa_audit_plugin", { sessionId, pluginId: "example.plugin" });
  await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin" });
  await call("b4qa_snapshot", { sessionId });
  const ended = await call("b4qa_session_end", { sessionId });
  assert.deepEqual(ended.summary.coverage, { audit: "ran", navigation: "ran", snapshot: "scope_unavailable", console: "not_run", act: "not_run", chat: "not_run", screenshot: "not_run", job: "not_run" });
});

test("a run can test against a Black 4 job: checks are kept, marked and summarised, and spend nothing", async () => {
  const { policy, call } = setup();
  const job = { id: "sw_EXAMPLE12345", title: "Example job" };
  const checks = [
    { id: "tabs", expect: "Reviews shows To decide and Decided tabs", source: "decision" },
    { expect: "From the job goes back to the job" },
  ];
  const started = await call("b4qa_session_start", { targetPluginId: "example.plugin", job, checks });
  assert.equal(started.ok, true);
  assert.deepEqual(started.job, job);
  assert.deepEqual(started.checks.map((check) => check.id), ["tabs", "c2"]);
  const before = policy.budgets().actionsRemaining;
  assert.equal((await call("b4qa_check", { sessionId: started.sessionId, checkId: "tabs", result: "pass", evidence: "snapshot e3, e4" })).ok, true);
  assert.equal((await call("b4qa_check", { sessionId: started.sessionId, checkId: "c2", result: "not_checked", evidence: "needs a click; switch off" })).ok, true);
  assert.equal((await call("b4qa_check", { sessionId: started.sessionId, checkId: "nope", result: "pass" })).denied, "unknown_check");
  assert.equal((await call("b4qa_check", { sessionId: started.sessionId, checkId: "tabs", result: "maybe" })).denied, "bad_result");
  assert.equal(policy.budgets().actionsRemaining, before, "checks spend nothing");
  const ended = await call("b4qa_session_end", { sessionId: started.sessionId });
  assert.deepEqual(ended.summary.job, job);
  assert.deepEqual(ended.summary.checkTotals, { pass: 1, fail: 0, not_checked: 1 });
  assert.equal(ended.summary.checks[0].evidence, "snapshot e3, e4");
  assert.equal(ended.summary.coverage.job, "ran");
});

test("job input is validated, and a run without a job refuses checks", async () => {
  const { call } = setup();
  assert.equal((await call("b4qa_session_start", { targetPluginId: "example.plugin", job: { id: "bad id!" } })).denied, "bad_job");
  assert.equal((await call("b4qa_session_start", { targetPluginId: "example.plugin", job: { id: "sw_x" }, checks: [{ expect: "" }] })).denied, "check_expect_required");
  assert.equal((await call("b4qa_session_start", { targetPluginId: "example.plugin", job: { id: "sw_x" }, checks: [{ id: "a", expect: "x" }, { id: "a", expect: "y" }] })).denied, "duplicate_check");
  assert.equal((await call("b4qa_session_start", { targetPluginId: "example.plugin", job: { id: "sw_x" }, checks: Array.from({ length: 41 }, (_, i) => ({ expect: `c${i}` })) })).denied, "too_many_checks");
  const plain = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await call("b4qa_check", { sessionId: plain.sessionId, checkId: "c1", result: "pass" })).denied, "no_job");
  const ended = await call("b4qa_session_end", { sessionId: plain.sessionId });
  assert.equal(ended.summary.job, null);
  assert.deepEqual(ended.summary.checks, []);
});

test("job review fixes: checks required, ids and text validated and scrubbed", async () => {
  const { qaNormalizeJob } = await import("../plugins/plugin-qa/plugin.js");
  assert.equal(qaNormalizeJob({ id: "sw_x" }, []).denied, "checks_required");
  assert.equal(qaNormalizeJob({ id: "sw_x" }).denied, "checks_required");
  assert.equal(qaNormalizeJob({ id: "sw_x" }, "x").denied, "bad_checks");
  assert.equal(qaNormalizeJob(null, [{ expect: "x" }]).denied, "job_required");
  assert.equal(qaNormalizeJob({ id: "sw_x" }, [{ id: "Tabs-1", expect: "x" }]).denied, "bad_check_id");
  const plan = qaNormalizeJob({ id: "sw_x", title: "   " }, [{ expect: "key sk-ABCDEFGHIJKLMNOPQRSTUV shows", source: "  " }]);
  assert.equal(plan.job.title, null, "a blank title falls back to the id");
  assert.equal(plan.checks[0].source, null);
  assert.equal(plan.checks[0].expect.includes("sk-ABCDEFGHIJKLMNOPQRSTUV"), false, "expect is scrubbed");
});

test("job review fixes: check goes through the gate, the audit carries the job, and not_checked alone is not coverage", async () => {
  const { policy, call } = setup({ settings: { ...open, allowedDriverAgentPubkeys: [DRIVER, OTHER] } });
  const job = { id: "sw_EXAMPLE12345", title: "Example job" };
  const run = await call("b4qa_session_start", { targetPluginId: "example.plugin", job, checks: [{ id: "a", expect: "A shows" }, { id: "b", expect: "B shows" }] });
  assert.equal((await call("b4qa_check", { sessionId: run.sessionId, checkId: "a", result: "pass" }, { pubkey: OTHER, owner: VIEWER })).denied, "session_owner_mismatch");
  assert.ok(policy.audit().some((entry) => entry.tool === "check" && entry.outcome === "denied"), "refusals are audited");
  policy.saveSettings({ enabled: false });
  policy.saveSettings({ enabled: true });
  const again = await call("b4qa_session_start", { targetPluginId: "example.plugin", job, checks: [{ id: "a", expect: "A shows" }] });
  assert.equal(policy.recordCheck({ pubkey: DRIVER, owner: OTHER }, { sessionId: again.sessionId, checkId: "a", result: "pass" }, { viewer: VIEWER }).denied, "owner_mismatch", "direct calls hit the same gate");
  assert.equal(policy.session().job.id, job.id, "the live session shows its job");
  await call("b4qa_check", { sessionId: again.sessionId, checkId: "a", result: "not_checked" });
  const ended = await call("b4qa_session_end", { sessionId: again.sessionId });
  assert.equal(ended.summary.coverage.job, "not_run", "nothing verified means no job coverage");
  assert.ok(policy.audit().filter((entry) => entry.sessionId === again.sessionId).every((entry) => entry.jobId === job.id), "every entry names the job");
});

test("job review fixes: a later run without a job clears the dashboard's job", async () => {
  const { qa, call } = setup();
  const run = await call("b4qa_session_start", { targetPluginId: "example.plugin", job: { id: "sw_x" }, checks: [{ expect: "x" }] });
  await call("b4qa_check", { sessionId: run.sessionId, checkId: "c1", result: "fail", evidence: "missing" });
  await call("b4qa_session_end", { sessionId: run.sessionId });
  assert.deepEqual(qa.lastJob().checkTotals, { pass: 0, fail: 1, not_checked: 0 });
  const plain = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  await call("b4qa_session_end", { sessionId: plain.sessionId });
  assert.equal(qa.lastJob(), null);
});

test("audit reports where a plugin came from, without local paths", async () => {
  const { qaInstallSource } = await import("../plugins/plugin-qa/plugin.js");
  assert.deepEqual(qaInstallSource({ kind: "git", repository: "example/repo", reference: "main" }), { kind: "git", repository: "example/repo", reference: "main", url: null, localFolder: false });
  const local = qaInstallSource({ kind: "folder", path: "/Users/someone/secret", repository: "/Users/someone/secret" });
  assert.equal(local.localFolder, true);
  assert.equal(JSON.stringify(local).includes("/Users"), false);
  assert.equal(qaInstallSource(null), null);
});

test("policy shows whether clicking unclassified screens is on", () => {
  const { policy } = setup();
  policy.elevate();
  assert.equal(policy.describe(driver).elevation.unclassifiedActions, false);
  policy.allowUnclassifiedActions(true);
  assert.equal(policy.describe(driver).elevation.unclassifiedActions, true);
});

test("snapshots read plain text leaves without duplicating controls or landmarks", () => {
  const text = (value) => ({ nodeType: 3, data: value, textContent: value });
  const mk = (tag, attrs, kids) => {
    const el = new El(tag, attrs, kids.filter((k) => k.nodeType !== 3));
    el.childNodes = kids;
    for (const k of kids) if (k.nodeType !== 3) k.parent = el;
    return el;
  };
  const blocker = mk("div", {}, [text("Blocked in the engineering thread: hold the payment step")]);
  const wrapper = mk("div", {}, [blocker]);
  const insideButton = mk("span", {}, [text("Approve")]);
  const button = new El("button", { "aria-label": "Approve" }, [insideButton]);
  const para = mk("p", {}, [text("A paragraph")]);
  const inPara = mk("span", {}, [text("A paragraph")]);
  para.children.push(inPara); inPara.parent = para;
  const root = new El("div", {}, [wrapper, button, para]);
  const doc = { getElementById: () => null, querySelector: () => null, defaultView: { getComputedStyle: () => ({ overflowX: "visible" }) } };
  const shot = qaSnapshotDom(root, { doc });
  const names = shot.nodes.map((node) => `${node.role}:${node.name}`);
  assert.ok(names.includes("text:Blocked in the engineering thread: hold the payment step"));
  assert.equal(names.filter((n) => n.startsWith("text:")).length, 1, "wrappers, text inside controls and inside landmarks are not repeated");
});

test("snapshots skip text inside a closed <details>", () => {
  const text = (value) => ({ nodeType: 3, data: value, textContent: value });
  const mk = (tag, attrs, kids) => { const el = new El(tag, attrs, kids.filter((k) => k.nodeType !== 3)); el.childNodes = kids; return el; };
  const hiddenLeaf = mk("div", {}, [text("Closed body text")]);
  const details = new El("details", {}, [hiddenLeaf]);
  const shown = mk("div", {}, [text("Open body text")]);
  const root = new El("div", {}, [details, shown]);
  hiddenLeaf.closest = (sel) => (sel === "details:not([open])" ? details : null);
  const doc = { getElementById: () => null, querySelector: () => null, defaultView: { getComputedStyle: () => ({ overflowX: "visible" }) } };
  const names = qaSnapshotDom(root, { doc }).nodes.map((node) => node.name);
  assert.ok(names.includes("Open body text"));
  assert.equal(names.includes("Closed body text"), false);
});

test("opening the QA channel sends Buzz a { viewer, communityOrigin } scope, not the relay's storage key", async () => {
  const { call, nav } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin", mode: "full", channelId: QA_CHANNEL });
  assert.equal((await call("b4qa_open", { sessionId, kind: "channel", channelId: QA_CHANNEL })).ok, true);
  assert.deepEqual(nav.opened.at(-1), { version: 1, kind: "conversation", scope: { viewer: VIEWER, communityOrigin: "wss://relay.example" }, channelId: QA_CHANNEL });
});

test("an elevated \"*\" run reads a side panel or the top dialog on request; a standard run cannot", async () => {
  const { policy, call } = setup();
  const standard = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await call("b4qa_snapshot", { sessionId: standard.sessionId, scope: "panel" })).denied, "scope_unavailable");
  await call("b4qa_session_end", { sessionId: standard.sessionId });
  policy.elevate();
  const run = await call("b4qa_session_start", { targetPluginIds: "*" });
  const panel = await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "panel" });
  assert.equal(panel.ok, true);
  assert.equal(panel.scope, "panel");
  assert.equal(panel.panelsShown, 2, "every open side panel is counted, so stacked panels show up");
  assert.equal(JSON.stringify(panel.nodes).includes("SIDE PANEL FIXTURE"), true);
  assert.equal((await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "dialog" })).denied, "no_dialog");
});

test("a thread drawer or pop-up is readable as scope dialog, and covers a side panel", async () => {
  const { policy, call } = setup({ dialog: true });
  policy.elevate();
  const run = await call("b4qa_session_start", { targetPluginIds: "*" });
  const shot = await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "dialog" });
  assert.equal(shot.ok, true);
  assert.equal(JSON.stringify(shot.nodes).includes("DIALOG FIXTURE"), true);
  assert.equal((await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "panel" })).denied, "covered");
});

test("text inside a chat message (an li) is read, and a 1x1 hidden label is not reported as cut off", () => {
  const card = new El("div", {}, [new El("span", {}, [], { text: "Open problem on this job", childNodes: [{ nodeType: 3, data: "Open problem on this job" }] })]);
  const label = new El("span", {}, [], { scrollWidth: 80, clientWidth: 1, text: "Customer" });
  const message = new El("li", {}, [card, label], { text: "Agent message" });
  const root = new El("div", {}, [message]);
  const doc = { defaultView: { getComputedStyle: () => ({ overflowX: "visible", display: "block", visibility: "visible" }) } };
  for (const el of [root, ...root.all()]) el.ownerDocument = doc;
  const shot = qaSnapshotDom(root, { doc, exclude: () => false });
  assert.equal(shot.nodes.some((node) => node.name === "Open problem on this job"), true);
  assert.equal(shot.diagnostics.overflow.length, 0);
});

test("panel and dialog scopes keep the channel, DM and settled-screen gates", async () => {
  const dm = setup({ route: { kind: "conversation", channelId: DM_CHANNEL } });
  dm.policy.elevate();
  const run = await dm.call("b4qa_session_start", { targetPluginIds: "*", mode: "full", channelId: QA_CHANNEL });
  assert.equal((await dm.call("b4qa_snapshot", { sessionId: run.sessionId, scope: "panel" })).denied, "channel_outside_session");
  assert.equal((await dm.call("b4qa_snapshot", { sessionId: run.sessionId, scope: "dialog" })).denied, "channel_outside_session");
  const ui = setup({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  ui.policy.elevate();
  const uiRun = await ui.call("b4qa_session_start", { targetPluginIds: "*" });
  assert.equal((await ui.call("b4qa_snapshot", { sessionId: uiRun.sessionId, scope: "panel" })).denied, "mode_forbids_chat");
  const loading = setup({ navStatus: "loading" });
  loading.policy.elevate();
  const loadRun = await loading.call("b4qa_session_start", { targetPluginIds: "*" });
  assert.equal((await loading.call("b4qa_snapshot", { sessionId: loadRun.sessionId, scope: "panel" })).denied, "not_settled");
});

test("a Settings, identity or QA dialog stays out of scope dialog", async () => {
  const { policy, call, host } = setup({ dialog: true });
  policy.elevate();
  const run = await call("b4qa_session_start", { targetPluginIds: "*" });
  const prompt = host.doc.querySelectorAll("[role=dialog],[role=alertdialog]")[0];
  prompt.attrs["aria-label"] = "Identity";
  assert.equal((await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "dialog" })).denied, "hard_denied");
  prompt.attrs["aria-label"] = "Buzz Settings";
  assert.equal((await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "dialog" })).denied, "hard_denied");
  prompt.attrs["aria-label"] = "Thread";
  prompt.children.push(Object.assign(new El("div", { "data-plugin-id": QA_SELF_ID }), { parent: prompt }));
  assert.equal((await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "dialog" })).denied, "hard_denied");
});

test("a panel under a hidden ancestor is not counted or picked", async () => {
  const { policy, call, host } = setup();
  const sidePanel = host.doc.querySelectorAll("[data-panel-workspace]").at(-1);
  const retainedPanel = new El("div", { "data-panel-workspace": "" }, [new El("button", { "aria-label": "RETAINED PANEL" })]);
  const retained = new El("div", { display: "none" }, [retainedPanel]);
  sidePanel.parent.children.push(retained);
  retained.parent = sidePanel.parent;
  for (const el of [retained, ...retained.all()]) el.ownerDocument = sidePanel.ownerDocument;
  policy.elevate();
  const run = await call("b4qa_session_start", { targetPluginIds: "*" });
  const shot = await call("b4qa_snapshot", { sessionId: run.sessionId, scope: "panel" });
  assert.equal(shot.panelsShown, 2);
  assert.equal(JSON.stringify(shot.nodes).includes("RETAINED PANEL"), false);
});

test("start waits for Buzz to identify the community before creating a run or capturing the console", async () => {
  const { call, host, policy } = setup();
  const connected = host.relay.snapshot;
  const originalWarn = host.con.warn;
  for (const origin of [undefined, "", "   "]) {
    host.relay.snapshot = () => ({ ...connected(), origin });
    const result = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
    assert.equal(result.denied, "community_unavailable");
    assert.equal(policy.session(), null);
    assert.equal(host.con.warn, originalWarn);
  }
  host.relay.snapshot = connected;
  const run = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal(run.ok, true);
  assert.equal((await call("b4qa_snapshot", { sessionId: run.sessionId })).ok, true);
});

test("opening a page rechecks the community after navigation settles", async () => {
  const { call, host } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const connected = host.relay.snapshot;
  const openPage = host.navigation.open;
  host.navigation.open = async (target) => {
    const result = await openPage(target);
    host.relay.snapshot = () => ({ ...connected(), origin: undefined });
    return result;
  };
  const result = await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin", pageId: "home" });
  assert.deepEqual(result, { ok: false, denied: "community_changed" });
});

test("a run is pinned to its community: switching communities stops reads and opens with a clear reason", async () => {
  const { call, host } = setup();
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const original = host.relay.snapshot;
  host.relay.snapshot = () => ({ ...original(), origin: "wss://other.example" });
  assert.equal((await call("b4qa_snapshot", { sessionId })).denied, "community_changed");
  assert.equal((await call("b4qa_open", { sessionId, kind: "plugin_page", pluginId: "example.plugin" })).denied, "community_changed");
  host.relay.snapshot = original;
  assert.equal((await call("b4qa_snapshot", { sessionId })).ok, true);
});
