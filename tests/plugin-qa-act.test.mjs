import assert from "node:assert/strict";
import test from "node:test";
import { createQaPolicy, createQaTools } from "../plugins/plugin-qa/plugin.js";

// Fictional keys, plugins and channels only: this repository is public.
const DRIVER = "a".repeat(64);
const TARGET_A = "c".repeat(64);
const TARGET_B = "d".repeat(64);
const PROD = "e".repeat(64);
const VIEWER = "f".repeat(64);
const OTHER_VIEWER = "9".repeat(64);
const QA_CHANNEL = "qa-sandbox-1";
const QA_CHANNEL_2 = "qa-sandbox-2";
const DM_CHANNEL = "dm-room-1";
const driver = { pubkey: DRIVER, owner: VIEWER };
const settings = { enabled: true, allowedDriverAgentPubkeys: [DRIVER], allowedChannelIds: [QA_CHANNEL, QA_CHANNEL_2, DM_CHANNEL], allowedTargetAgentPubkeys: [TARGET_A, TARGET_B], maxChatTriggersPerMinute: 10 };

class El {
  constructor(tag, attrs = {}, children = [], extra = {}) {
    this.tagName = tag.toUpperCase();
    this.attrs = attrs;
    this.children = children;
    this.parent = null;
    this.events = [];
    for (const child of children) child.parent = this;
    Object.assign(this, { box: { x: 0, y: 0, width: 40, height: 20 }, scrollWidth: 10, clientWidth: 10 }, extra);
  }
  get nodeType() { return 1; }
  get childNodes() { return [...(this.text ? [{ nodeType: 3, data: this.text }] : []), ...this.children]; }
  getAttribute(name) { return name in this.attrs ? this.attrs[name] : null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  appendChild(child) { this.children.push(child); child.parent = this; return child; }
  hasAttribute(name) { return name in this.attrs; }
  get parentElement() { return this.parent; }
  get id() { return this.attrs.id ?? ""; }
  get textContent() { return (this.text ?? "") + this.children.map((child) => child.textContent).join(" "); }
  set textContent(value) { this.text = value; this.children = []; }
  getBoundingClientRect() { return this.box; }
  all() { return this.children.flatMap((child) => [child, ...child.all()]); }
  querySelectorAll(selector) { return this.all().filter((el) => el.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
  matches(selector) {
    return selector.split(",").some((part) => {
      const simple = part.trim();
      const owner = /^\[data-plugin-id="([^"]+)"\]$/.exec(simple);
      if (owner) return this.attrs["data-plugin-id"] === owner[1];
      if (simple === "[data-plugin-id]") return "data-plugin-id" in this.attrs;
      const role = /^\[role=([a-z]+)\]$/.exec(simple);
      if (role) return this.attrs.role === role[1];
      if (simple === "[contenteditable=true]") return this.attrs.contenteditable === "true";
      if (simple === "a[href]") return this.tagName === "A" && "href" in this.attrs;
      const present = /^\[([a-z-]+)\]$/.exec(simple);
      if (present) return present[1] in this.attrs;
      if (simple.startsWith("[")) return false;
      return /^[a-z0-9]+$/.test(simple) && this.tagName === simple.toUpperCase();
    });
  }
  closest(selector) {
    for (let el = this; el; el = el.parent) {
      if (selector.includes("aria-hidden") && el.attrs["aria-hidden"] === "true") return el;
      if (selector.includes("[hidden]") && "hidden" in el.attrs) return el;
      if (/^[a-z]+$/.test(selector) && el.tagName === selector.toUpperCase()) return el;
    }
    return null;
  }
  dispatchEvent(event) { this.events.push(event.type); this.on?.(event); return true; }
  focus() {}
  scrollBy() { this.scrolled = true; }
}

const classifiedUi = () => ({ write: false });
function world({ route = { kind: "page", pluginId: "example.plugin", pageId: "home" }, resolveExecution = classifiedUi } = {}) {
  let clock = new Date(2026, 11, 10, 9).getTime();
  const timers = [];
  const setTimer = (run, ms) => { const timer = { run, at: clock + ms, live: true }; timers.push(timer); return timer; };
  const clearTimer = (timer) => { if (timer) timer.live = false; };
  const advance = (ms) => { clock += ms; for (const timer of timers) if (timer.live && timer.at <= clock) { timer.live = false; timer.run(); } };
  let ids = 0;
  const store = new Map();
  const policy = createQaPolicy({ storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) }), now: () => clock, makeId: () => `session-${++ids}`, setTimer, clearTimer });
  policy.setStaff(true);
  policy.saveSettings(settings);

  const writes = { count: 0 };
  const input = new El("input", { "aria-label": "Task name" }, [], { value: "" });
  const create = new El("button", { "aria-label": "Create task" }, [], { on: (event) => { if (event.type === "click") writes.count += 1; } });
  const toggle = new El("button", { role: "switch", "aria-label": "Notifications", "aria-checked": "false" }, [], { on: (event) => { if (event.type === "click") toggle.attrs["aria-checked"] = toggle.attrs["aria-checked"] === "true" ? "false" : "true"; } });
  const select = new El("select", { "aria-label": "Priority" }, [], { value: "low" });
  const list = new El("li", { "aria-label": "Tasks list" }, [], { text: "Tasks" });
  const manage = new El("button", { "aria-label": "Manage plugins" });
  const token = new El("input", { name: "api_token", "aria-label": "Workspace key" }, [], { value: "" });
  const qr = new El("img", { src: "https://example.invalid/qr.png", alt: "QR" }, [], { box: { x: 0, y: 0, width: 64, height: 64 } });
  const secretText = new El("p", {}, [], { text: "key sk-ABCDEFGHIJKLMNOPQRSTUV here" });
  const hiddenPanel = new El("div", { "data-panel-workspace": "" }, [new El("p", {}, [], { text: "PANEL FIXTURE" })]);
  const surface = new El("div", { "data-plugin-id": "example.plugin" }, [input, create, toggle, select, list, manage, token, qr, secretText, hiddenPanel]);
  const composer = new El("textarea", { "aria-label": "Message" }, [], { value: "" });
  const sendButton = new El("button", { "aria-label": "Send" });
  const form = new El("form", {}, [composer, sendButton]);
  const conversation = new El("div", { "data-conversation": "" }, [form]);
  const workspace = new El("div", { "data-main-workspace": "" }, [route.kind === "conversation" ? conversation : surface]);
  const panelWrites = { count: 0 };
  const sidePanel = new El("div", { "data-panel-workspace": "" }, [new El("button", { "aria-label": "Approve in panel" }, [], { on: (event) => { if (event.type === "click") panelWrites.count += 1; } })]);
  const html = new El("html", { "data-color-mode": "light" }, [workspace, sidePanel]);
  const dialogs = [];
  const valueSets = [];
  const proto = {};
  Object.defineProperty(proto, "value", { set(value) { valueSets.push(value); this._value = value; }, get() { return this._value; } });
  const doc = {
    createElement: (tag) => new El(tag),
    createTextNode: (data) => ({ nodeType: 3, data, textContent: data }),
    documentElement: html,
    getElementById: () => null,
    querySelector: (selector) => (selector === "[data-main-workspace]" ? workspace : null),
    querySelectorAll: (selector) => (selector === "[role=dialog],[role=alertdialog]" ? dialogs : html.querySelectorAll(selector)),
    defaultView: { getComputedStyle: (el) => ({ overflowX: "visible", overflowY: el?.attrs?.overflowY ?? "visible", display: "block", visibility: "visible" }), HTMLInputElement: { prototype: proto }, HTMLTextAreaElement: { prototype: proto }, HTMLSelectElement: { prototype: proto } },
  };
  for (const el of [html, ...html.all()]) el.ownerDocument = doc;
  // Elements read their value through the recording prototype setter.
  for (const el of [input, select, composer, token]) {
    const start = el.value;
    delete el.value;
    Object.defineProperty(el, "value", { get() { return this._value; }, set(value) { proto.__lookupSetter__?.("value"); this._value = value; }, configurable: true });
    el._value = start;
  }
  const state = { viewer: VIEWER, route, status: "ready", channels: [
    { id: QA_CHANNEL, channelType: "stream", members: [DRIVER, VIEWER, TARGET_A, TARGET_B], viewerMembership: { pubkey: VIEWER, joined: true } },
    { id: QA_CHANNEL_2, channelType: "stream", members: [DRIVER, VIEWER, TARGET_A], viewerMembership: { pubkey: VIEWER, joined: true } },
    { id: DM_CHANNEL, channelType: "dm", members: [DRIVER, VIEWER] },
  ] };
  const published = [];
  const relayEvents = [];
  const host = {
    navigation: { snapshot: () => ({ entry: { target: state.route }, status: state.status }), open: async (target) => { state.route = target; return { status: "opened" }; } },
    relay: { snapshot: () => ({ viewer: state.viewer, scope: `wss://relay.example:${state.viewer}`, origin: state.origin ?? "wss://relay.example", session: { channels: { list: () => ({ channels: state.channels }) } } }) },
    pages: { snapshot: () => [] }, panels: { snapshot: () => [] }, settingsCards: { snapshot: () => [] }, sidebarSections: { snapshot: () => [] },
    agents: { tools: () => [] }, pluginStatus: { isActive: () => true },
    resolveExecution, doc, setTimer, clearTimer, win: { addEventListener() {}, removeEventListener() {} }, con: { error() {}, warn() {} },
  };
  const qa = createQaTools(policy, host);
  const hostRef = () => host;
  const client = (who = driver) => ({ ...who, plugins: { list: async () => ({ plugins: [] }) },
    publishChecked: state.noGuard ? undefined : async (event, isCurrent) => {
      if (state.beforeSign) state.beforeSign();
      if (isCurrent() !== true) throw new Error("refused before signing");
      published.push(event);
      return { id: `event-${published.length}`, pubkey: state.author ?? who.pubkey, created_at: Math.floor(clock / 1000) };
    },
    publish: async () => { throw new Error("unguarded publish must never be used"); },
    query: async (_filters, options) => { state.querySignal = options?.signal; if (state.duringQuery) state.duringQuery(); return relayEvents; } });
  const call = async (name, args = {}, who = driver) => {
    const promise = qa.tools.find((tool) => tool.name === name).call(client(who), {}, args);
    for (let i = 0; i < 5; i++) { await Promise.resolve(); advance(0); }
    advance(5000);
    return JSON.parse(await promise);
  };
  const refOf = (shot, name) => shot.nodes.find((node) => node.name === name)?.ref;
  return { policy, qa, hostRef, call, advance, state, dialogs, writes, panelWrites, published, relayEvents, valueSets, refOf, els: { input, create, toggle, select, list, manage, surface, composer, sendButton, workspace, token } };
}

async function uiRun(w, start = { targetPluginId: "example.plugin" }) {
  const { sessionId } = await w.call("b4qa_session_start", start);
  const shot = await w.call("b4qa_snapshot", { sessionId });
  assert.equal(shot.ok, true, JSON.stringify(shot));
  return { sessionId, shot };
}

async function chatRun(w, channelId = QA_CHANNEL) {
  w.policy.elevate();
  const { sessionId } = await w.call("b4qa_session_start", { targetPluginIds: "*", mode: "full", channelId });
  const shot = await w.call("b4qa_snapshot", { sessionId });
  assert.equal(shot.ok, true, JSON.stringify(shot));
  return { sessionId, shot };
}

test("every action fires the events React listens for and spends one action", async () => {
  const w = world();
  const { sessionId, shot } = await uiRun(w);
  const ref = (name) => w.refOf(shot, name);
  const before = w.policy.budgets().actionsRemaining;
  assert.equal((await w.call("b4qa_act", { sessionId, ref: ref("Task name"), action: "type", value: "Buy milk" })).after.value, "Buy milk");
  assert.deepEqual(w.els.input.events, ["input", "change"]);
  await w.call("b4qa_act", { sessionId, ref: ref("Task name"), action: "clear" });
  assert.equal(w.els.input.value, "");
  await w.call("b4qa_act", { sessionId, ref: ref("Create task"), action: "click" });
  assert.deepEqual(w.els.create.events, ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: ref("Notifications"), action: "toggle" })).after.checked, "true");
  await w.call("b4qa_act", { sessionId, ref: ref("Priority"), action: "select", value: "high" });
  assert.equal(w.els.select.value, "high");
  await w.call("b4qa_act", { sessionId, ref: ref("Tasks list"), action: "scroll", value: "300" });
  assert.equal(w.els.list.scrolled, true);
  await w.call("b4qa_act", { sessionId, ref: ref("Task name"), action: "key", value: "Escape" });
  assert.deepEqual(w.els.input.events.slice(-3), ["keydown", "keypress", "keyup"]);
  await w.call("b4qa_act", { sessionId, ref: ref("Create task"), action: "hover" });
  assert.ok(w.els.create.events.includes("mouseover"));
  assert.equal(w.policy.budgets().actionsRemaining, before - 8);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: ref("Create task"), action: "drag" })).denied, "bad_action");
});

test("a stale, detached or foreign ref fires nothing", async () => {
  const w = world();
  const first = await uiRun(w);
  const ref = w.refOf(first.shot, "Create task");
  assert.equal((await w.call("b4qa_act", { sessionId: first.sessionId, ref: "e999", action: "click" })).denied, "stale_ref");
  await w.call("b4qa_session_end", { sessionId: first.sessionId });
  const second = await w.call("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await w.call("b4qa_act", { sessionId: second.sessionId, ref, action: "click" })).denied, "stale_ref", "a ref from an earlier run is dead");
  const shot = await w.call("b4qa_snapshot", { sessionId: second.sessionId });
  w.els.create.isConnected = false;
  assert.equal((await w.call("b4qa_act", { sessionId: second.sessionId, ref: w.refOf(shot, "Create task"), action: "click" })).denied, "stale_ref");
  assert.equal(w.writes.count, 0);
  assert.equal(w.els.create.events.length, 0);
});

test("a dialog that covers the screen after the snapshot, or a foreign surface wrapping the element, stops the action", async () => {
  const w = world();
  const { sessionId, shot } = await uiRun(w);
  w.dialogs.push(new El("div", { role: "dialog" }));
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "click" })).denied, "covered");
  w.dialogs.length = 0;
  const wrapper = new El("div", { "data-panel-workspace": "" }, []);
  const parent = w.els.create.parent;
  wrapper.parent = parent;
  w.els.create.parent = wrapper;
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "click" })).denied, "outside_scope");
  assert.equal(w.els.create.events.length, 0);
});

test("hard-denied controls and a switched account fire nothing", async () => {
  const w = world();
  const { sessionId, shot } = await uiRun(w);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Manage plugins"), action: "click" })).denied, "hard_denied");
  w.state.viewer = OTHER_VIEWER;
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "click" }, { pubkey: DRIVER, owner: OTHER_VIEWER })).denied, "viewer_changed");
  assert.equal(w.els.manage.events.length + w.els.create.events.length, 0);
});

const grantFor = (pubkey, operation = "create", connectionScope = "business", extra = {}) => ({ ok: true, binding: { operation, executor: pubkey, connectionScope }, ...extra });
const execFor = (pubkey, accountId, extra = {}) => ({ pubkey, accountId, connectionScope: "business", operation: "create", grant: grantFor(pubkey), ...extra });

test("writes through a connection: the host names the executor and a live grant before the first event, with or without expect", async () => {
  // Test connection A is granted when the snapshot is taken.
  let exec = execFor(TARGET_A, "acct-a");
  const w = world({ resolveExecution: () => exec });
  const { sessionId, shot } = await uiRun(w);
  const ref = w.refOf(shot, "Create task");
  const expect = { skill: "example-skill", operation: "create", accountId: "acct-a", connectionScope: "business" };
  // A is revoked before the click.
  exec = { ...exec, grant: { ok: false, reason: "revoked" } };
  for (const args of [{ expect }, {}]) {
    const result = await w.call("b4qa_act", { sessionId, ref, action: "click", ...args });
    assert.equal(result.denied, "not_granted", JSON.stringify(args));
  }
  // The signed-in account switches before the click.
  exec = execFor(TARGET_B, "acct-b");
  assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click", expect })).blocked, "execution_identity_mismatch");
  // The executor is unknown.
  exec = { pubkey: null, grant: { ok: true } };
  for (const args of [{ expect }, {}]) assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click", ...args })).blocked, "ambiguous_execution_identity");
  assert.equal(w.els.create.events.length, 0, "not even pointerdown");
  assert.equal(w.writes.count, 0);
  assert.equal(w.policy.budgets().actionsRemaining, 40, "refusals spend nothing");
  // A fresh run under the intended grant writes exactly once.
  exec = execFor(TARGET_A, "acct-a");
  await w.call("b4qa_session_end", { sessionId });
  const fresh = await uiRun(w);
  const done = await w.call("b4qa_act", { sessionId: fresh.sessionId, ref: w.refOf(fresh.shot, "Create task"), action: "click", expect });
  assert.equal(done.ok, true);
  assert.equal(done.executionAttribution, "agent_connection_verified");
  assert.equal(w.writes.count, 1);
  const audit = w.policy.audit().filter((entry) => entry.tool === "act" && entry.outcome === "allowed").at(-1);
  assert.deepEqual(audit.targetAgentPubkeys, [TARGET_A], "the audit names who executed");
  assert.equal(audit.executionAttribution, "agent_connection_verified");
});

test("declared writes with no host resolver are blocked before any event", async () => {
  const w = world({ resolveExecution: null });
  const { sessionId, shot } = await uiRun(w);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "click", writes: true })).blocked, "ambiguous_execution_identity");
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "click", expect: { accountId: "acct-a" } })).blocked, "ambiguous_execution_identity");
  assert.equal(w.writes.count, 0);
});

test("the Buzz composer posts as the signed-in person, so QA never submits it", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId, shot } = await chatRun(w);
  const box = w.refOf(shot, "Message");
  const before = w.policy.budgets();
  w.els.composer.value = "hello test agents";
  assert.equal((await w.call("b4qa_act", { sessionId, ref: box, action: "key", value: "Enter" })).denied, "use_b4qa_chat_send");
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Send"), action: "click" })).denied, "use_b4qa_chat_send");
  assert.equal((await w.call("b4qa_act", { sessionId, ref: box, action: "key", value: "Meta+Enter" })).denied, "use_b4qa_chat_send", "a chord that sends is still a send");
  assert.deepEqual(w.policy.budgets(), before, "a refused send spends nothing");
  assert.equal(w.els.composer.events.length + w.els.sendButton.events.length, 0);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: box, action: "type", value: "draft only" })).ok, true, "typing a draft is fine");
  w.state.route = { kind: "conversation", channelId: QA_CHANNEL_2 };
  assert.equal((await w.call("b4qa_act", { sessionId, ref: box, action: "type", value: "x" })).denied, "channel_outside_session");
  w.state.route = { kind: "conversation", channelId: DM_CHANNEL };
  assert.ok(["dm_blocked", "channel_outside_session"].includes((await w.call("b4qa_act", { sessionId, ref: box, action: "type", value: "x" })).denied));
});

test("chat_send runs as the driver: refused when only the viewer is in the channel, and the event's author is checked", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  w.state.channels[0].members = [VIEWER, TARGET_A, TARGET_B];
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "not_granted");
  assert.equal(w.published.length, 0);
  w.state.channels[0].members = [DRIVER, VIEWER, TARGET_A, TARGET_B];
  const ok = await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] });
  assert.equal(ok.author, DRIVER);
  w.state.author = VIEWER;
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "again", mentions: [TARGET_B] })).denied, "author_mismatch");
});

test("a write grant must name the host's own operation, executor and connection in full, even with expect omitted and the staff toggle on", async () => {
  for (const toggle of [false, true]) {
    let exec;
    const requests = [];
    const w = world({ resolveExecution: (request) => { requests.push(request); return exec; } });
    if (toggle) { w.policy.elevate(); w.policy.allowUnclassifiedActions(true); }
    const { sessionId, shot } = await uiRun(w, toggle ? { targetPluginIds: "*" } : { targetPluginId: "example.plugin" });
    const ref = w.refOf(shot, "Create task");
    const cases = [
      [{ ...execFor(TARGET_A, "acct-a"), grant: { ok: true } }, "grant_incomplete", "no binding at all"],
      [{ ...execFor(TARGET_A, "acct-a"), grant: { ok: true, binding: { operation: "create", executor: TARGET_A } } }, "grant_incomplete", "binding without a connection"],
      [{ ...execFor(TARGET_A, "acct-a"), operation: undefined }, "grant_incomplete", "the host did not say what the control does"],
      [{ ...execFor(TARGET_A, "acct-a"), grant: grantFor(TARGET_A, "read") }, "grant_mismatch", "a grant for another operation"],
      [{ ...execFor(TARGET_A, "acct-a"), grant: grantFor(TARGET_B) }, "grant_mismatch", "a grant for another executor"],
      [{ ...execFor(TARGET_A, "acct-a"), grant: grantFor(TARGET_A, "create", "personal") }, "grant_mismatch", "a grant for another connection"],
      [{ ...execFor(TARGET_A, "acct-a"), grant: { ok: false, reason: "revoked" } }, "not_granted", "a rejected grant stays rejected"],
      [{ ...execFor(TARGET_A, "acct-a"), connectionId: "conn-1", grant: { ok: true, binding: { operation: "create", executor: TARGET_A, connectionScope: "business", connectionId: "conn-2" } } }, "grant_mismatch", "a grant for another connection id"],
    ];
    for (const [value, reason, why] of cases) {
      exec = value;
      assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click" })).denied, reason, `${why} toggle=${toggle}`);
    }
    assert.equal(w.els.create.events.length, 0);
    assert.equal(w.writes.count, 0);
    assert.equal(w.policy.budgets().actionsRemaining, 40, "nothing spent");
    assert.equal(requests.at(-1).control, "Create task", "the resolver is asked about this exact control");
  }
});

test("the staff toggle: off by default, only inside Elevated, gone when elevation ends, and logged as the person's own session", async () => {
  const w = world({ resolveExecution: null });
  assert.equal(w.policy.allowUnclassifiedActions(true), false, "no toggle outside Elevated");
  w.policy.elevate();
  assert.equal(w.policy.elevation().unclassifiedActions, false, "off by default");
  const { sessionId, shot } = await uiRun(w, { targetPluginIds: "*" });
  const ref = w.refOf(shot, "Create task");
  assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click" })).denied, "scope_unavailable");
  w.policy.allowUnclassifiedActions(true);
  const done = await w.call("b4qa_act", { sessionId, ref, action: "click" });
  assert.equal(done.ok, true);
  assert.equal(done.executionAttribution, "staff_viewer_session_unclassified");
  assert.equal(w.writes.count, 1);
  const entry = w.policy.audit().filter((item) => item.tool === "act" && item.outcome === "allowed").at(-1);
  assert.equal(entry.executionAttribution, "staff_viewer_session_unclassified");
  assert.deepEqual(entry.targetAgentPubkeys, [VIEWER], "the executor is the signed-in person");
  assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click", writes: true })).blocked, "ambiguous_execution_identity", "declared writes still need a resolver");
  const summary = await w.call("b4qa_session_end", { sessionId });
  assert.deepEqual(summary.summary.executionAttributions, { staff_viewer_session_unclassified: 1 });
  w.advance(30 * 60_000);
  assert.equal(w.policy.elevation(), null);
  w.policy.elevate();
  assert.equal(w.policy.elevation().unclassifiedActions, false, "a new elevation starts with the toggle off");
  const standard = world({ resolveExecution: null });
  standard.policy.elevate();
  standard.policy.allowUnclassifiedActions(true);
  const run = await uiRun(standard);
  assert.equal((await standard.call("b4qa_act", { sessionId: run.sessionId, ref: standard.refOf(run.shot, "Create task"), action: "click" })).denied, "scope_unavailable", "a Standard run never uses the toggle");
});

test("an unsupported host refuses chat_send without spending anything", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  const before = w.policy.budgets();
  w.state.noGuard = true;
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "publish_checked_unsupported");
  assert.deepEqual(w.policy.budgets(), before);
});

test("chat_send: only approved agents by pubkey, no self, no @ in text, roster-checked", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [DRIVER] })).denied, "self_mention");
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [PROD] })).denied, "mention_kind_unknown");
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi @prod-agent" })).denied, "mention_in_text");
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: ["not-a-key"] })).denied, "mention_unknown");
  w.state.channels[0].members = [DRIVER, VIEWER, TARGET_A];
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_B] })).denied, "not_granted", "an approved agent not on the channel roster");
  w.state.channels[0].members = undefined;
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "not_granted", "an unknown roster refuses");
  assert.equal(w.published.length, 0);
  w.state.channels[0].members = [DRIVER, VIEWER, TARGET_A, TARGET_B];
  const ok = await w.call("b4qa_chat_send", { sessionId, text: "please summarise", mentions: [TARGET_A] });
  assert.equal(ok.ok, true);
  assert.deepEqual(w.published[0].tags, [["h", QA_CHANNEL], ["p", TARGET_A]]);
});

test("fan-out: one message mentioning two agents with one send left is refused whole, counters unchanged", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  w.policy.saveSettings({ maxChatTriggersPerSession: 3 });
  const { sessionId } = await chatRun(w);
  await w.call("b4qa_chat_send", { sessionId, text: "one", mentions: [TARGET_A] });
  await w.call("b4qa_chat_send", { sessionId, text: "two", mentions: [TARGET_B] });
  const before = w.policy.budgets();
  assert.equal(before.chatTriggersRemaining, 1);
  const result = await w.call("b4qa_chat_send", { sessionId, text: "both", mentions: [TARGET_A, TARGET_B] });
  assert.equal(result.denied, "chat_budget_spent");
  assert.equal(w.published.length, 2, "nothing sent");
  assert.deepEqual(w.policy.budgets(), before, "counters unchanged");
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "last", mentions: [TARGET_A, TARGET_A] })).ok, true, "the same agent twice is one notification");
});

test("fan-out also respects the per-minute and daily limits", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  w.policy.saveSettings({ maxChatTriggersPerMinute: 1 });
  const { sessionId } = await chatRun(w);
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "both", mentions: [TARGET_A, TARGET_B] })).denied, "rate_limited");
  w.policy.saveSettings({ maxChatTriggersPerMinute: 10, maxDailyChatTriggers: 1 });
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "both", mentions: [TARGET_A, TARGET_B] })).denied, "daily_budget_spent");
  assert.equal(w.published.length, 0);
});

test("chat_read returns only the approved agents' replies in the run's channel", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  w.relayEvents.push(
    { id: "r1", pubkey: TARGET_A, created_at: 2, content: "done, token sk-ABCDEFGHIJKLMNOPQRSTUV", tags: [["h", QA_CHANNEL]] },
    { id: "r2", pubkey: VIEWER, created_at: 3, content: "a person's private words", tags: [["h", QA_CHANNEL]] },
    { id: "r3", pubkey: TARGET_B, created_at: 1, content: "elsewhere", tags: [["h", QA_CHANNEL_2]] },
  );
  const read = await w.call("b4qa_chat_read", { sessionId });
  assert.deepEqual(read.replies.map((reply) => reply.id), ["r1"]);
  assert.match(read.replies[0].text, /\[REDACTED\]/);
});

test("Stop & Restore aborts an action's wait at once", async () => {
  const w = world();
  const { sessionId, shot } = await uiRun(w);
  const pending = w.qa.tools.find((tool) => tool.name === "b4qa_act").call({ ...driver }, {}, { sessionId, ref: w.refOf(shot, "Create task"), action: "click", waitMs: 5000 });
  await Promise.resolve();
  w.policy.stop();
  const result = JSON.parse(await pending);
  assert.equal(result.ended, true);
  assert.equal(w.writes.count, 1, "the click fired before Stop");
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "click" })).denied, "no_session");
});

test("the sidebar card shows a run, keeps its rows stable for React, opens the dashboard and stops the run", async () => {
  const { qaSidebarCard, qaFilterAudit, qaAuditLine, QA_SELF_ID } = await import("../plugins/plugin-qa/plugin.js");
  const w = world();
  const ui = { glyphImage: () => "icon", Glyph: () => "x" };
  const card = qaSidebarCard(ui, w.policy, QA_SELF_ID);
  assert.equal(card.rows.snapshot()[0].label, "No run");
  assert.equal(card.rows.snapshot(), card.rows.snapshot(), "the same list until something changes");
  const { sessionId } = await uiRun(w);
  assert.equal(card.rows.snapshot()[0].status, "Running");
  assert.deepEqual(card.select(card.rows.snapshot()[0]), { version: 1, kind: "page", pluginId: QA_SELF_ID, pageId: "plugin-qa" });
  card.actions[0].onSelect();
  assert.equal(w.policy.session(), null);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: "e1", action: "click" })).denied, "no_session");
  const entries = w.policy.audit();
  assert.ok(qaFilterAudit(entries, "denied").every((entry) => entry.outcome === "denied"));
  assert.equal(qaFilterAudit(entries, "all")[0].seq, entries.at(-1).seq, "newest first");
  assert.match(qaAuditLine({ driverPubkey: DRIVER, claimedAcceptedBy: TARGET_A, verifiedAcceptedBy: null, targetPluginId: "example.plugin" }), /claimed, unverified/);
});

test("with no host classification, a changing action fires nothing in Standard or Elevated mode; hover and scroll still work", async () => {
  for (const elevated of [false, true]) {
    const w = world({ resolveExecution: null });
    if (elevated) w.policy.elevate();
    const { sessionId, shot } = await uiRun(w, elevated ? { targetPluginIds: "*" } : { targetPluginId: "example.plugin" });
    const before = w.policy.budgets().actionsRemaining;
    for (const action of ["click", "toggle", "type", "clear", "key"]) {
      const result = await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action, value: "x" });
      assert.equal(result.denied, "scope_unavailable", `${action} elevated=${elevated}`);
    }
    assert.equal(w.els.create.events.length, 0);
    assert.equal(w.writes.count, 0);
    assert.equal(w.policy.budgets().actionsRemaining, before, "nothing spent");
    assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Create task"), action: "hover" })).ok, true);
    assert.equal(w.writes.count, 0);
    assert.ok(w.policy.audit().some((entry) => entry.tool === "act" && entry.outcome === "denied" && entry.reason === "scope_unavailable"), "refusals are audited as denied, not errors");
  }
});

test("act never echoes a secret field's value", async () => {
  const w = world();
  const { sessionId, shot } = await uiRun(w);
  const result = await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Workspace key"), action: "type", value: "sk-ABCDEFGHIJKLMNOPQRSTUV" });
  assert.equal(result.after.value, "[REDACTED]");
});

test("act checks the field's current label and surface before returning its value", async () => {
  const w = world();
  const { sessionId, shot } = await uiRun(w);
  const args = { sessionId, ref: w.refOf(shot, "Task name"), action: "type", value: "sample task" };
  w.els.input.on = () => { w.els.input.attrs["aria-labelledby"] = "pending-label"; };
  assert.equal((await w.call("b4qa_act", args)).after.value, "[REDACTED]");
  w.els.input.on = () => { w.state.status = "loading"; };
  assert.equal((await w.call("b4qa_act", args)).after.value, undefined);
});

test("chat_send needs a guarded publish, refuses a cached roster, and rechecks the allowlist right before signing", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  w.state.noGuard = true;
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "publish_checked_unsupported");
  w.state.noGuard = false;
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "see nostr:npub1abcdefghij" })).denied, "mention_in_text");
  w.state.channels[0].cached = true;
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "not_granted");
  delete w.state.channels[0].cached;
  w.state.beforeSign = () => w.policy.saveSettings({ allowedTargetAgentPubkeys: [TARGET_B] });
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "send_failed");
  assert.equal(w.published.length, 0, "an agent removed while the send was pending gets nothing");
});

test("chat_read checks the caller, viewer and allowlist again after the query, and passes the abort signal", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  w.relayEvents.push({ id: "r1", pubkey: TARGET_A, created_at: 2, content: "from A", tags: [["h", QA_CHANNEL]] }, { id: "r2", pubkey: TARGET_B, created_at: 3, content: "from B", tags: [["h", QA_CHANNEL]] });
  w.state.duringQuery = () => w.policy.saveSettings({ allowedTargetAgentPubkeys: [TARGET_B] });
  const read = await w.call("b4qa_chat_read", { sessionId });
  assert.deepEqual(read.replies.map((reply) => reply.id), ["r2"], "a revoked author's text is withheld");
  assert.ok(w.state.querySignal, "the query can be aborted by Stop & Restore");
  w.state.duringQuery = () => { w.state.viewer = OTHER_VIEWER; };
  const switched = await w.call("b4qa_chat_read", { sessionId });
  assert.equal(switched.ok, false);
  assert.equal(JSON.stringify(switched).includes("from"), false);
});

const walk = (node, out = []) => { out.push(node); for (const child of node.children ?? []) walk(child, out); return out; };
const textOf = (node) => walk(node).map((item) => (item.nodeType === 3 ? item.data : Object.values(item.attrs ?? {}).join(" "))).join(" ");

test("screenshot: draws only the verified container, scrubbed, with media replaced, as Buzz's inline PNG reply", async () => {
  const drawn = [];
  const { createQaTools: make } = await import("../plugins/plugin-qa/plugin.js");
  const w2 = world();
  // Swap in a recording rasterizer on a fresh tool set with the same world.
  const tools = make(w2.policy, { ...w2.hostRef(), rasterize: async (clone, size) => { drawn.push({ clone, size }); return "iVBORw0KGgo="; } });
  const run = async (name, args) => { const reply = await tools.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args); return typeof reply === "string" ? JSON.parse(reply) : reply; };
  const { sessionId } = await run("b4qa_session_start", { targetPluginId: "example.plugin" });
  w2.els.token.value = "my-secret-value";
  w2.els.input.value = "visible text";
  const before = w2.policy.budgets().actionsRemaining;
  const reply = await run("b4qa_screenshot", { sessionId });
  assert.equal(reply.type, "image/png");
  assert.equal(reply.data, "iVBORw0KGgo=");
  const meta = JSON.parse(reply.text);
  assert.equal(meta.ok, true);
  assert.equal(w2.policy.budgets().actionsRemaining, before - 1, "one action spent");
  const clone = drawn[0].clone;
  const text = textOf(clone);
  assert.equal(text.includes("my-secret-value"), false, "secret field scrubbed");
  assert.ok(text.includes("[REDACTED]"));
  assert.equal(text.includes("sk-ABCDEFGHIJKLMNOPQRSTUV"), false, "secret-looking text scrubbed");
  assert.equal(text.includes("PANEL FIXTURE"), false, "excluded surfaces cut");
  assert.equal(text.includes("example.invalid"), false, "no external URL survives");
  assert.ok(walk(clone).some((node) => node.attrs?.["data-qa-placeholder"] === "img"), "the image became a placeholder");
  assert.ok(text.includes("visible text"), "permitted content stays");
  assert.ok(meta.removed.media >= 1 && meta.removed.secrets >= 1 && meta.removed.excluded >= 1);
});

test("screenshot: Standard mode on an unmarked screen, a covered screen, or a run that ends while drawing returns no picture", async () => {
  const w = world();
  const { createQaTools: make } = await import("../plugins/plugin-qa/plugin.js");
  let finishDraw;
  const tools = make(w.policy, { ...w.hostRef(), rasterize: () => new Promise((resolve) => { finishDraw = () => resolve("iVBORw0KGgo="); }) });
  const call = async (name, args) => { const reply = await tools.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args); return typeof reply === "string" ? JSON.parse(reply) : reply; };
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  w.dialogs.push(new El("div", { role: "dialog" }));
  assert.equal((await call("b4qa_screenshot", { sessionId })).denied, "covered");
  w.dialogs.length = 0;
  const pending = tools.tools.find((tool) => tool.name === "b4qa_screenshot").call({ ...driver }, {}, { sessionId });
  await Promise.resolve();
  w.policy.stop();
  finishDraw();
  const result = await pending;
  assert.equal(typeof result, "string", "no image reply");
  assert.equal(JSON.parse(result).denied, "session_ended");
  const unmarked = world();
  unmarked.els.surface.attrs = {};
  const t2 = make(unmarked.policy, { ...unmarked.hostRef(), rasterize: async () => "x" });
  const c2 = async (name, args) => JSON.parse(await t2.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args));
  const s2 = await c2("b4qa_session_start", { targetPluginId: "example.plugin" });
  assert.equal((await c2("b4qa_screenshot", { sessionId: s2.sessionId })).denied, "scope_unavailable");
});

test("screenshot: a webview that will not export the canvas is reported, not faked", async () => {
  const w = world();
  const { createQaTools: make } = await import("../plugins/plugin-qa/plugin.js");
  const tools = make(w.policy, { ...w.hostRef(), rasterize: async () => { throw new Error("export_blocked"); } });
  const call = async (name, args) => { const reply = await tools.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args); return typeof reply === "string" ? JSON.parse(reply) : reply; };
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const result = await call("b4qa_screenshot", { sessionId });
  assert.equal(result.denied, "capture_unavailable");
  assert.equal(result.reason, "export_blocked");
});

test("screenshot: contenteditable and label-named secret fields are redacted, and text scrubs are counted", async () => {
  const { createQaTools: make } = await import("../plugins/plugin-qa/plugin.js");
  const w = world();
  const nestedText = new El("p", {}, [], { text: "fictional field contents" });
  const editable = new El("div", { contenteditable: "true", "aria-label": "API token" }, [nestedText], { text: "tok-live-123" });
  const notice = new El("div", { role: "alert" }, [editable], { text: "Form ready" });
  const roleBox = new El("div", { role: "textbox", "aria-labelledby": "lbl" }, [], { text: "seed words here" });
  const label = new El("label", { for: "plain" }, [], { text: "Secret key" });
  const plain = new El("input", { id: "plain" }, [], { value: "hidden-by-label" });
  for (const el of [notice, roleBox, label, plain]) { w.els.surface.appendChild(el); el.ownerDocument = w.hostRef().doc; }
  const doc = w.hostRef().doc;
  doc.getElementById = (id) => (id === "lbl" ? { textContent: "Recovery seed" } : null);
  plain.labels = [label];
  const drawn = [];
  const tools = make(w.policy, { ...w.hostRef(), rasterize: async (clone) => { drawn.push(clone); return "iVBORw0KGgo="; } });
  const call = async (name, args) => { const reply = await tools.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args); return typeof reply === "string" ? JSON.parse(reply) : reply; };
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const reply = await call("b4qa_screenshot", { sessionId });
  const text = textOf(drawn[0]);
  for (const leaked of ["tok-live-123", "seed words here", "hidden-by-label", "sk-ABCDEFGHIJKLMNOPQRSTUV"]) assert.equal(text.includes(leaked), false, leaked);
  const meta = JSON.parse(reply.text);
  assert.ok(meta.removed.secrets >= 4, `secrets counted: ${meta.removed.secrets}`);
  const shot = await call("b4qa_snapshot", { sessionId });
  assert.deepEqual(shot.diagnostics.alerts, ["Form ready"]);
  assert.equal(shot.nodes.find((node) => node.name === "Secret key" && node.role === "input").value, "[REDACTED]");
  for (const value of ["fictional field contents", "tok-live-123", "seed words here", "hidden-by-label"]) {
    assert.equal(JSON.stringify(shot).includes(value), false);
  }
});

test("screenshot: an empty surface costs nothing, and a refusal after drawing keeps its real reason in the audit", async () => {
  const { createQaTools: make } = await import("../plugins/plugin-qa/plugin.js");
  const w = world();
  w.els.surface.box = { x: 0, y: 0, width: 0, height: 0 };
  let finish;
  const tools = make(w.policy, { ...w.hostRef(), rasterize: () => new Promise((resolve) => { finish = () => resolve("iVBORw0KGgo="); }) });
  const call = async (name, args) => { const reply = await tools.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args); return typeof reply === "string" ? JSON.parse(reply) : reply; };
  const { sessionId } = await call("b4qa_session_start", { targetPluginId: "example.plugin" });
  const before = w.policy.budgets().actionsRemaining;
  const empty = await call("b4qa_screenshot", { sessionId });
  assert.equal(empty.denied, "capture_unavailable");
  assert.equal(empty.reason, "empty_surface");
  assert.equal(w.policy.budgets().actionsRemaining, before, "nothing spent");
  w.els.surface.box = { x: 0, y: 0, width: 300, height: 120 };
  const pending = tools.tools.find((tool) => tool.name === "b4qa_screenshot").call({ ...driver }, {}, { sessionId });
  await Promise.resolve();
  w.dialogs.push(new El("div", { role: "dialog" }));
  finish();
  const result = JSON.parse(await pending);
  assert.equal(result.denied, "covered", "the real reason, not session_ended");
  assert.ok(w.policy.audit().some((entry) => entry.tool === "screenshot" && entry.outcome === "denied" && entry.reason === "covered"));
});

test("a side panel's controls are unclassified: clicking needs the staff toggle and is logged as the person's session", async () => {
  const w = world({ resolveExecution: null });
  w.policy.elevate();
  const { sessionId } = await uiRun(w, { targetPluginIds: "*" });
  const shot = await w.call("b4qa_snapshot", { sessionId, scope: "panel" });
  const ref = w.refOf(shot, "Approve in panel");
  assert.ok(ref);
  assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click" })).denied, "scope_unavailable", "toggle off: nothing fires");
  assert.equal(w.panelWrites.count, 0);
  w.policy.allowUnclassifiedActions(true);
  const done = await w.call("b4qa_act", { sessionId, ref, action: "click" });
  assert.equal(done.ok, true);
  assert.equal(done.executionAttribution, "staff_viewer_session_unclassified");
  assert.equal(w.panelWrites.count, 1);
});

for (const [heading, action] of [
  ["Leave Moon Harbor?", "Leave community"],
  ["Couldn’t leave Moon Harbor", "Remove from this device"],
]) {
  test(`the community confirmation “${heading}” blocks dialog reads, captures and retained refs`, async () => {
    const w = world({ resolveExecution: null });
    w.policy.elevate();
    w.policy.allowUnclassifiedActions(true);
    const { sessionId } = await uiRun(w, { targetPluginIds: "*" });
    const title = new El("h2", { id: "fixture-title" }, [], { text: "Leave a note?" });
    const label = new El("span", {}, [], { text: "Continue" });
    const button = new El("button", {}, [label]);
    w.dialogs.push(new El("div", { role: "alertdialog", "aria-labelledby": title.id }, [title, button]));
    const scope = { sessionId, scope: "dialog" };
    const shot = await w.call("b4qa_snapshot", scope);
    assert.equal(shot.ok, true);
    const ref = w.refOf(shot, "Continue");
    assert.ok(ref);
    assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click" })).ok, true);

    title.textContent = heading;
    label.textContent = action;
    const eventsBefore = [...button.events];
    const budgetsBefore = w.policy.budgets();
    assert.equal((await w.call("b4qa_act", { sessionId, ref, action: "click" })).denied, "hard_denied");
    assert.deepEqual(button.events, eventsBefore);
    assert.equal((await w.call("b4qa_screenshot", scope)).denied, "hard_denied");
    assert.deepEqual(await w.call("b4qa_snapshot", scope), { ok: false, denied: "hard_denied" });
    assert.deepEqual(w.policy.budgets(), budgetsBefore);
  });
}

test("scroll moves the nearest scrolling container and reports how far; key sends modifier chords", async () => {
  const w = world({ resolveExecution: null });
  w.policy.elevate();
  w.policy.allowUnclassifiedActions(true);
  const { sessionId, shot } = await uiRun(w, { targetPluginIds: "*" });
  // Make the plugin surface the scroller; the "Tasks list" row inside it does not scroll itself.
  Object.assign(w.els.surface, { scrollHeight: 2000, clientHeight: 500, scrollTop: 0, scrollBy({ top }) { this.scrollTop += top; } });
  w.els.surface.attrs.overflowY = "auto";
  const moved = await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Tasks list"), action: "scroll", value: "300" });
  assert.equal(moved.ok, true);
  assert.deepEqual(moved.effect, { scrolled: true, before: 0, after: 300 });
  // A scroll that moves nothing is reported as no scroll.
  Object.assign(w.els.surface, { scrollBy() {} });
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Tasks list"), action: "scroll", value: "300" })).effect.scrolled, false);
  const seen = [];
  w.els.input.on = (event) => seen.push(event);
  const keyed = await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Task name"), action: "key", value: "Meta+[" });
  assert.equal(keyed.effect.key, "[");
  assert.equal(keyed.effect.metaKey, true);
  assert.equal(seen.every((event) => event.key === "[" && event.metaKey === true), true);
  assert.equal((await w.call("b4qa_act", { sessionId, ref: w.refOf(shot, "Task name"), action: "key", value: "Shift++" })).effect.key, "+");
});

test("chat send and read stop with community_changed when Buzz switches communities mid-run", async () => {
  const w = world({ route: { kind: "conversation", channelId: QA_CHANNEL } });
  const { sessionId } = await chatRun(w);
  w.state.origin = "wss://other.example";
  assert.equal((await w.call("b4qa_chat_send", { sessionId, text: "hi", mentions: [TARGET_A] })).denied, "community_changed");
  assert.equal((await w.call("b4qa_chat_read", { sessionId })).denied, "community_changed");
  assert.equal(w.published.length, 0);
  w.state.origin = undefined;
  assert.equal((await w.call("b4qa_chat_read", { sessionId })).ok, true);
});

test("screenshot: a Buzz live page (data-browser-session) is a grey placeholder and gets the embedded-view note", async () => {
  const drawn = [];
  const { createQaTools: make } = await import("../plugins/plugin-qa/plugin.js");
  const w2 = world();
  const live = new El("div", { "data-browser-session": "s1" }, [], { box: { x: 0, y: 0, width: 200, height: 100 } });
  live.parent = w2.els.surface;
  live.ownerDocument = w2.els.surface.ownerDocument;
  w2.els.surface.children.push(live);
  const tools = make(w2.policy, { ...w2.hostRef(), rasterize: async (clone) => { drawn.push(clone); return "iVBORw0KGgo="; } });
  const run = async (name, args) => { const reply = await tools.tools.find((tool) => tool.name === name).call({ ...driver }, {}, args); return typeof reply === "string" ? JSON.parse(reply) : reply; };
  const { sessionId } = await run("b4qa_session_start", { targetPluginId: "example.plugin" });
  const meta = JSON.parse((await run("b4qa_screenshot", { sessionId })).text);
  assert.equal(meta.removed.embeddedViews, 1);
  assert.match(meta.note, /grey/);
});
