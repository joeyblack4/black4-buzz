import assert from "node:assert/strict";
import test from "node:test";
import {
  qaNpubToHex,
  apply, createQaPolicy, qaClamp, qaDraft, qaIsHardDenied, qaNormalizeSettings, qaParseKeys, qaReadDraft,
  QA_AUDIT_SIZE, QA_DEFAULTS, QA_LIMITS, QA_SETTINGS_CARD, QA_STORAGE_KEY,
} from "../plugins/plugin-qa/plugin.js";

// Fictional keys and channels only: this repository is public.
const DRIVER = "a".repeat(64);
const OTHER_DRIVER = "b".repeat(64);
const TARGET_AGENT = "c".repeat(64);
const PROD_AGENT = "d".repeat(64);
const HUMAN = "e".repeat(64);
const QA_CHANNEL = "qa-sandbox-1";
const OTHER_CHANNEL = "general-chat";
const driver = { pubkey: DRIVER };
const relay = { communityOrigin: "wss://relay.example" };

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: (key) => (data.has(key) ? data.get(key) : null), setItem: (key, value) => data.set(key, String(value)), data };
}

function harness({ settings, staff = true, storage = memoryStorage(), start = new Date(2026, 11, 10, 9).getTime() } = {}) {
  let clock = start;
  const timers = [];
  let ids = 0;
  const policy = createQaPolicy({
    storage: () => storage, now: () => clock, makeId: () => `session-${++ids}`,
    setTimer: (run, ms) => { const timer = { run, at: clock + ms, live: true }; timers.push(timer); return timer; },
    clearTimer: (timer) => { if (timer) timer.live = false; },
  });
  if (staff) policy.setStaff(true);
  if (settings) policy.saveSettings(settings);
  const advance = (ms) => {
    clock += ms;
    for (const timer of timers) if (timer.live && timer.at <= clock) { timer.live = false; timer.run(); }
  };
  return { policy, storage, advance, now: () => clock };
}

const open = { enabled: true, allowedDriverAgentPubkeys: [DRIVER], allowedChannelIds: [QA_CHANNEL], allowedTargetAgentPubkeys: [TARGET_AGENT] };
const chatSession = (policy, extra = {}) => policy.startSession(driver, { targetPluginId: "example.plugin", mode: "full", channelId: QA_CHANNEL, channelKind: "channel", ...extra }, relay);

test("Plugin QA is off and allows nobody by default", () => {
  assert.equal(QA_DEFAULTS.enabled, false);
  assert.deepEqual(QA_DEFAULTS.allowedDriverAgentPubkeys, []);
  assert.deepEqual(QA_DEFAULTS.allowedChannelIds, []);
  assert.deepEqual(QA_DEFAULTS.allowedTargetAgentPubkeys, []);
  assert.equal(QA_DEFAULTS.allowHumanMentions, false);
  const { policy } = harness();
  assert.deepEqual(policy.settings(), qaNormalizeSettings({}));
  assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin" }).denied, "qa_disabled");
});

test("every QA tool needs a staff sign-in, even the read-only policy", () => {
  const { policy } = harness({ settings: open, staff: false });
  assert.equal(policy.authorize(driver, { readOnly: true }).denied, "staff_required");
  assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin" }).denied, "staff_required");
  assert.equal(policy.describe(driver).caller, "staff_required");
  assert.ok(policy.describe(driver).needs.includes("staff_sign_in"));
});

test("while QA is off only the read-only policy answers, and says what needs enabling", () => {
  const { policy } = harness({ settings: { ...open, enabled: false } });
  assert.equal(policy.authorize(driver, { readOnly: true }).ok, true);
  assert.equal(policy.authorize(driver).denied, "qa_disabled");
  const described = policy.describe(driver);
  assert.equal(described.caller, "qa_disabled");
  assert.ok(described.needs.includes("enable_plugin_qa"));
});

test("only listed driver agents may run QA, read from client.pubkey or client.key", () => {
  const { policy } = harness({ settings: open });
  assert.equal(policy.authorize({ pubkey: OTHER_DRIVER }).denied, "driver_not_allowed");
  assert.equal(policy.authorize({}).denied, "driver_not_allowed");
  assert.equal(policy.authorize(undefined).denied, "driver_not_allowed");
  assert.equal(policy.authorize({ key: DRIVER.toUpperCase() }).ok, true);
  assert.equal(policy.authorize({ pubkey: DRIVER, owner: HUMAN }, { viewer: OTHER_DRIVER }).denied, "owner_mismatch");
  assert.equal(policy.authorize({ pubkey: DRIVER, owner: HUMAN }, { viewer: HUMAN }).ok, true);
});

test("settings are clamped to hard ceilings and refuse broken entries", () => {
  for (const [name, limit] of Object.entries(QA_LIMITS)) {
    assert.equal(qaClamp(name, limit.max * 10), limit.max, name);
    assert.equal(qaClamp(name, -5), limit.min, name);
    assert.equal(qaClamp(name, "nope"), limit.default, name);
  }
  const normal = qaNormalizeSettings({ enabled: "yes", allowedDriverAgentPubkeys: [DRIVER, "npub1fake", DRIVER.toUpperCase()], allowedChannelIds: ["ok-1", "bad channel!"], maxActionsPerSession: 9999 });
  assert.equal(normal.enabled, false, "only a real true turns QA on");
  assert.deepEqual(normal.allowedDriverAgentPubkeys, [DRIVER]);
  assert.deepEqual(normal.allowedChannelIds, ["ok-1"]);
  assert.equal(normal.maxActionsPerSession, 200);
  assert.deepEqual(qaParseKeys(`${DRIVER}, npub1fake`).invalid, ["npub1fake"]);
  const { policy } = harness({ settings: { ...open, sessionTimeoutMinutes: 500, maxChatTriggersPerMinute: 50, maxDailyChatTriggers: 9999, maxChatTriggersPerSession: 99 } });
  assert.equal(policy.settings().sessionTimeoutMinutes, 30);
  assert.equal(policy.settings().maxChatTriggersPerMinute, 10);
  assert.equal(policy.settings().maxDailyChatTriggers, 200);
  assert.equal(policy.settings().maxChatTriggersPerSession, 30);
});

test("corrupt storage falls back to the safe defaults", () => {
  const storage = memoryStorage({ [QA_STORAGE_KEY]: "{not json" });
  const { policy } = harness({ storage });
  assert.equal(policy.settings().enabled, false);
  const tampered = memoryStorage({ [QA_STORAGE_KEY]: JSON.stringify({ settings: { enabled: true, maxActionsPerSession: 1e9, allowedDriverAgentPubkeys: "x" }, daily: { day: 3, count: -1 } }) });
  const second = harness({ storage: tampered }).policy;
  assert.equal(second.settings().maxActionsPerSession, 200);
  assert.deepEqual(second.settings().allowedDriverAgentPubkeys, []);
  assert.equal(second.budgets().dailyChatTriggersUsed, 0);
});

test("a session needs a target plugin, a known mode, and an allowed channel for chat", () => {
  const { policy } = harness({ settings: open });
  assert.equal(policy.startSession(driver, {}).denied, "target_plugin_required");
  assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin", mode: "root" }).denied, "bad_mode");
  assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin", mode: "chat" }).denied, "channel_kind_unknown");
  assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin", mode: "chat", channelId: OTHER_CHANNEL, channelKind: "channel" }).denied, "channel_not_allowed");
  assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin", mode: "ui", channelId: QA_CHANNEL, channelKind: "channel" }).denied, "channel_needs_chat_mode");
  const started = chatSession(policy);
  assert.equal(started.ok, true);
  assert.deepEqual(started.scope, { targetPluginId: "example.plugin", targetPluginIds: ["example.plugin"], elevated: false, mode: "full", channelId: QA_CHANNEL });
  assert.equal(chatSession(policy).denied, "session_active", "one session at a time");
});

test("actions check the session, its driver, its mode and its channel", () => {
  const { policy } = harness({ settings: open });
  const { sessionId } = policy.startSession(driver, { targetPluginId: "example.plugin", mode: "ui" }, relay);
  assert.equal(policy.checkAction(driver, { sessionId: "forged" }).denied, "no_session");
  const second = { pubkey: OTHER_DRIVER };
  policy.saveSettings({ allowedDriverAgentPubkeys: [DRIVER, OTHER_DRIVER] });
  assert.equal(policy.checkAction(second, { sessionId }).denied, "session_owner_mismatch");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel" }).denied, "mode_forbids_chat");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "ui" }).ok, true);
  assert.equal(policy.checkAction(driver, { sessionId, kind: "ui", trigger: true }).denied, "trigger_outside_chat");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "elsewhere" }).denied, "bad_kind");
  policy.stop();
  const chat = policy.startSession(driver, { targetPluginId: "example.plugin", mode: "chat", channelId: QA_CHANNEL, channelKind: "channel" }, relay);
  assert.equal(policy.checkAction(driver, { sessionId: chat.sessionId, kind: "ui" }).denied, "mode_forbids_ui");
  assert.equal(policy.checkAction(driver, { sessionId: chat.sessionId, kind: "chat", channelId: OTHER_CHANNEL, channelKind: "channel" }).denied, "channel_not_allowed");
  assert.equal(policy.checkAction(driver, { sessionId: chat.sessionId, kind: "chat", channelKind: "channel" }).denied, "channel_not_allowed");
  assert.equal(policy.checkAction(driver, { sessionId: chat.sessionId, kind: "chat", channelId: QA_CHANNEL }).denied, "channel_kind_unknown", "an unknown conversation kind fails closed");
  assert.equal(policy.checkAction(driver, { sessionId: chat.sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel" }).ok, true);
});

test("hard-denied screens and DMs are always blocked", () => {
  for (const target of [{ section: "identity" }, { section: "Security" }, { label: "Private Key" }, { section: "keychain" }, { section: "external-apps" },
    { section: "software_updates" }, { label: "Leave community" }, { label: "Remove community" }, { kind: "dm" }, { direct: true }]) {
    assert.equal(qaIsHardDenied(target), true, JSON.stringify(target));
  }
  assert.equal(qaIsHardDenied({ section: "example.plugin/settings" }), false);
  assert.equal(qaIsHardDenied({ section: "ai.black4.plugin-qa/plugin-qa" }), true, "QA's own card is never reachable");
  assert.equal(qaIsHardDenied(undefined), false);
  const { policy } = harness({ settings: open });
  const { sessionId } = chatSession(policy);
  assert.equal(policy.checkAction(driver, { sessionId, kind: "ui", target: { section: "identity" } }).denied, "hard_denied");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", target: { kind: "dm" } }).denied, "hard_denied");
});

test("mentions must name allowed test agents: no production agents, no self, no humans unless allowed", () => {
  const { policy } = harness({ settings: { ...open, maxChatTriggersPerMinute: 10 } });
  const { sessionId } = chatSession(policy);
  const mention = (mentions) => policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions });
  assert.equal(mention([{ pubkey: PROD_AGENT, agent: true }]).denied, "target_not_allowed");
  assert.equal(mention([{ pubkey: DRIVER, agent: true }]).denied, "self_mention");
  assert.equal(mention([{ pubkey: HUMAN, agent: false }]).denied, "human_mention_blocked");
  assert.equal(mention([{ pubkey: HUMAN }]).denied, "mention_kind_unknown");
  assert.equal(mention([{}]).denied, "mention_unknown");
  assert.equal(mention([{ pubkey: TARGET_AGENT, agent: true }, { pubkey: PROD_AGENT, agent: true }]).denied, "target_not_allowed", "one bad mention blocks the send");
  assert.equal(mention([{ pubkey: TARGET_AGENT, agent: true }]).ok, true);
  policy.saveSettings({ allowHumanMentions: true });
  assert.equal(mention([{ pubkey: HUMAN, agent: false }]).ok, true);
  assert.equal(mention([{ pubkey: PROD_AGENT }]).denied, "mention_kind_unknown", "an unclassified mention never passes as a person");
  assert.equal(mention([{ pubkey: PROD_AGENT, agent: true }]).denied, "target_not_allowed", "human mentions never open production agents");
});

test("the action budget stops a run at its cap", () => {
  const { policy } = harness({ settings: { ...open, maxActionsPerSession: 3 } });
  const { sessionId } = chatSession(policy);
  for (let i = 0; i < 3; i++) assert.equal(policy.checkAction(driver, { sessionId }).ok, true);
  assert.equal(policy.checkAction(driver, { sessionId }).denied, "action_budget_spent");
  assert.equal(policy.budgets().actionsRemaining, 0);
});

test("chat sends are capped per run, per minute and per day", () => {
  const { policy, advance } = harness({ settings: { ...open, maxChatTriggersPerSession: 4, maxChatTriggersPerMinute: 2, maxDailyChatTriggers: 5 } });
  let { sessionId } = chatSession(policy);
  const send = () => policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", trigger: true });
  assert.equal(send().ok, true);
  assert.equal(send().ok, true);
  assert.equal(send().denied, "rate_limited");
  advance(30_000);
  assert.equal(send().denied, "rate_limited", "the window slides; 30 seconds is not enough");
  advance(31_000);
  assert.equal(send().ok, true);
  assert.equal(send().ok, true);
  advance(61_000);
  assert.equal(send().denied, "chat_budget_spent");
  policy.stop();
  ({ sessionId } = chatSession(policy));
  assert.equal(send().ok, true);
  assert.equal(policy.budgets().dailyChatTriggersRemaining, 0);
  advance(61_000);
  assert.equal(send().denied, "daily_budget_spent");
  policy.resetDailyCounters();
  assert.equal(send().ok, true);
});

test("the daily count is saved, survives a restart and rolls over at local midnight", () => {
  const storage = memoryStorage();
  const first = harness({ settings: { ...open, maxDailyChatTriggers: 2 }, storage });
  const { sessionId } = chatSession(first.policy);
  first.policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", trigger: true });
  first.policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", trigger: true, mentions: [{ pubkey: TARGET_AGENT, agent: true }] });
  const restarted = harness({ storage, start: first.now() });
  assert.equal(restarted.policy.budgets().dailyChatTriggersRemaining, 0);
  restarted.advance(24 * 60 * 60_000);
  assert.equal(restarted.policy.budgets().dailyChatTriggersRemaining, 2);
});

test("a mention in chat counts as a send even without the trigger flag", () => {
  const { policy } = harness({ settings: { ...open, maxChatTriggersPerSession: 1 } });
  const { sessionId } = chatSession(policy);
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions: [{ pubkey: TARGET_AGENT, agent: true }] }).ok, true);
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions: [{ pubkey: TARGET_AGENT, agent: true }] }).denied, "chat_budget_spent");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel" }).ok, true, "reading in the channel is not a send");
});

test("sessions time out, abort their waits and hand back the prior route", () => {
  const { policy, advance } = harness({ settings: { ...open, sessionTimeoutMinutes: 1 } });
  const ended = [];
  policy.onSessionEnd((summary) => ended.push(summary));
  const priorRoute = { version: 1, kind: "page", pluginId: "buzz.home", pageId: "home" };
  const { sessionId } = policy.startSession(driver, { targetPluginId: "example.plugin", priorRoute }, relay);
  const { signal } = policy.session();
  advance(60_000);
  assert.equal(signal.aborted, true);
  assert.equal(policy.session(), null);
  assert.equal(ended[0].reason, "timeout");
  assert.deepEqual(ended[0].priorRoute, priorRoute);
  assert.equal(policy.checkAction(driver, { sessionId }).denied, "no_session");
});

test("Stop & Restore, losing staff, turning QA off or unlisting the driver all end the run", () => {
  const { policy } = harness({ settings: open });
  const reasons = [];
  policy.onSessionEnd((summary) => reasons.push(summary.reason));
  chatSession(policy);
  policy.stop();
  chatSession(policy);
  policy.setStaff(false);
  policy.setStaff(true);
  chatSession(policy);
  policy.saveSettings({ enabled: false });
  policy.saveSettings({ enabled: true });
  chatSession(policy);
  policy.saveSettings({ allowedDriverAgentPubkeys: [OTHER_DRIVER] });
  policy.saveSettings({ allowedDriverAgentPubkeys: [DRIVER] });
  chatSession(policy);
  policy.saveSettings({ allowedChannelIds: [] });
  assert.deepEqual(reasons, ["stopped", "staff_signed_out", "policy_changed", "policy_changed", "policy_changed"]);
  assert.equal(policy.session(), null);
});

test("lowering the time limit shortens a running session", () => {
  const { policy, advance } = harness({ settings: { ...open, sessionTimeoutMinutes: 30 } });
  chatSession(policy);
  advance(2 * 60_000);
  policy.saveSettings({ sessionTimeoutMinutes: 3 });
  advance(60_000);
  assert.equal(policy.session(), null);
});

test("a driver can end only its own session", () => {
  const { policy } = harness({ settings: { ...open, allowedDriverAgentPubkeys: [DRIVER, OTHER_DRIVER] } });
  const { sessionId } = chatSession(policy);
  assert.equal(policy.endSession({ pubkey: OTHER_DRIVER }, sessionId).denied, "session_owner_mismatch");
  assert.equal(policy.endSession(driver, "forged").denied, "no_session");
  const ended = policy.endSession(driver, sessionId);
  assert.equal(ended.ok, true);
  assert.equal(ended.summary.reason, "ended");
});

test("the audit log records allowed, denied and failed calls and keeps the last 200", () => {
  const { policy } = harness({ settings: open });
  policy.startSession({ pubkey: OTHER_DRIVER }, { targetPluginId: "example.plugin" });
  const { sessionId } = chatSession(policy);
  policy.recordError("open", new Error("mount timed out"), driver);
  const log = policy.audit();
  assert.deepEqual(log.map((entry) => [entry.tool, entry.outcome, entry.reason]), [
    ["session_start", "denied", "driver_not_allowed"], ["session_start", "allowed", null], ["open", "error", "mount timed out"]]);
  assert.equal(log[1].sessionId, sessionId);
  assert.equal(log[1].driverPubkey, DRIVER);
  for (let i = 0; i < QA_AUDIT_SIZE + 25; i++) policy.checkAction(driver, { sessionId: "forged" });
  assert.equal(policy.audit().length, QA_AUDIT_SIZE);
  assert.ok(policy.audit().every((entry, index, all) => index === 0 || entry.seq > all[index - 1].seq));
  policy.clearAudit();
  assert.equal(policy.audit().length, 0);
});

test("the settings draft reads lists and caps and refuses bad entries", () => {
  const draft = qaDraft(qaNormalizeSettings(open));
  assert.equal(qaReadDraft(draft).patch.enabled, true);
  const bad = qaReadDraft({ ...draft, allowedDriverAgentPubkeys: `${DRIVER}\nnot-a-key`, maxActionsPerSession: "201", allowedChannelIds: "ok-1\nbad!channel" });
  assert.match(bad.errors.allowedDriverAgentPubkeys, /not-a-key/);
  assert.match(bad.errors.maxActionsPerSession, /1 to 200/);
  assert.match(bad.errors.allowedChannelIds, /bad/);
});

test("the Settings card exists only while Core black4Staff says staff, and sign-out withdraws cleanly", async () => {
  let staff = false;
  let update;
  let finish;
  const cards = new Map();
  const { policy } = harness({ staff: false });
  // Matches Core's real black4Staff service shape: attach, isStaff, subscribeStatus (no snapshot/subscribe).
  const black4Staff = {
    attach() { return {}; },
    isStaff: () => staff,
    subscribeStatus(listener) { update = listener; return () => { update = undefined; }; },
  };
  apply({
    react: { createElement() {}, useId: () => "id", useState: (v) => [typeof v === "function" ? v() : v, () => {}], useSyncExternalStore: () => 0 },
    navigation: { open() {} },
    effect(run) { const stop = run(); if (typeof stop === "function") finish = stop; },
    reflect: { get: (name) => (name === "black4Staff" ? black4Staff : undefined) },
    on: () => () => {},
    plugin({ apply: activate }) {
      activate({ settingsCards: { register(card) { cards.set(card.id, card); } }, agents: { addTool() {} }, pages: { register(page) { cards.set(`page:${page.id}`, page); } }, panels: {}, relay: {}, effect() {},
        plugin({ apply: bar }) { bar({ sidebarSections: { register(card) { cards.set(`sidebar:${card.id}`, card); } } }); } });
      return { async dispose() { cards.clear(); } };
    },
  }, { policy });
  const setStaff = async (next) => { staff = next; update(); await Promise.resolve(); await Promise.resolve(); };
  // Signed-out startup with black4Staff does not throw and mounts nothing.
  assert.equal(cards.size, 0);
  assert.equal(policy.staff(), false);
  await setStaff(true);
  assert.deepEqual([...cards.keys()], [QA_SETTINGS_CARD, "page:plugin-qa", "sidebar:plugin-qa"]);
  assert.equal(cards.get(QA_SETTINGS_CARD).title, "Black 4 Plugin QA");
  policy.saveSettings(open);
  chatSession(policy);
  // Staff sign-out withdraws cleanly without calling snapshot().
  await setStaff(false);
  assert.equal(cards.size, 0);
  assert.equal(policy.session(), null, "the run stopped with the staff sign-in");
  assert.equal(policy.staff(), false);
  finish();
});

test("when isStaff is present, Plugin QA uses it exclusively and never falls back to snapshot", async () => {
  let snapshotCalls = 0;
  let finish;
  const cards = new Map();
  const { policy } = harness({ staff: false });
  const provider = {
    isStaff: () => false,
    snapshot: () => { snapshotCalls += 1; return { staff: true }; },
    subscribeStatus: () => () => {},
  };
  apply({
    react: { createElement() {}, useId: () => "id", useState: (v) => [typeof v === "function" ? v() : v, () => {}], useSyncExternalStore: () => 0 },
    navigation: { open() {} },
    effect(run) { const stop = run(); if (typeof stop === "function") finish = stop; },
    reflect: { get: (name) => (name === "black4Staff" ? provider : undefined) },
    on: () => () => {},
    plugin({ apply: activate }) {
      activate({ settingsCards: { register(card) { cards.set(card.id, card); } }, agents: { addTool() {} }, pages: { register(page) { cards.set(`page:${page.id}`, page); } }, panels: {}, relay: {}, effect() {},
        plugin({ apply: bar }) { bar({ sidebarSections: { register(card) { cards.set(`sidebar:${card.id}`, card); } } }); } });
      return { async dispose() { cards.clear(); } };
    },
  }, { policy });
  await Promise.resolve();
  assert.equal(snapshotCalls, 0);
  assert.equal(cards.size, 0);
  assert.equal(policy.staff(), false);
  finish();
});

test("older Core with attach-only black4Staff falls back to legacy black4Roadmap", async () => {
  let identity = null;
  let update;
  let finish;
  const cards = new Map();
  const { policy } = harness({ staff: false });
  const services = {
    black4Staff: { attach() { return {}; } },
    black4Roadmap: { snapshot: () => identity, subscribe(listener) { update = listener; return () => { update = undefined; }; } },
  };
  apply({
    react: { createElement() {}, useId: () => "id", useState: (v) => [typeof v === "function" ? v() : v, () => {}], useSyncExternalStore: () => 0 },
    navigation: { open() {} },
    effect(run) { const stop = run(); if (typeof stop === "function") finish = stop; },
    reflect: { get: (name) => services[name] },
    on: () => () => {},
    plugin({ apply: activate }) {
      activate({ settingsCards: { register(card) { cards.set(card.id, card); } }, agents: { addTool() {} }, pages: { register(page) { cards.set(`page:${page.id}`, page); } }, panels: {}, relay: {}, effect() {},
        plugin({ apply: bar }) { bar({ sidebarSections: { register(card) { cards.set(`sidebar:${card.id}`, card); } } }); } });
      return { async dispose() { cards.clear(); } };
    },
  }, { policy });
  const signIn = async (next) => { identity = next; update(); await Promise.resolve(); await Promise.resolve(); };
  assert.equal(cards.size, 0);
  assert.equal(policy.staff(), false);
  await signIn({ staff: true });
  assert.deepEqual([...cards.keys()], [QA_SETTINGS_CARD, "page:plugin-qa", "sidebar:plugin-qa"]);
  assert.equal(policy.staff(), true);
  await signIn(null);
  assert.equal(cards.size, 0);
  assert.equal(policy.staff(), false);
  finish();
});

test("the Settings card still supports legacy black4Roadmap snapshot/subscribe providers", async () => {
  let identity = null;
  let update;
  let finish;
  const cards = new Map();
  const { policy } = harness({ staff: false });
  apply({
    react: { createElement() {}, useId: () => "id", useState: (v) => [typeof v === "function" ? v() : v, () => {}], useSyncExternalStore: () => 0 },
    navigation: { open() {} },
    effect(run) { const stop = run(); if (typeof stop === "function") finish = stop; },
    reflect: { get: (name) => (name === "black4Roadmap" ? { snapshot: () => identity, subscribe(listener) { update = listener; return () => { update = undefined; }; } } : undefined) },
    on: () => () => {},
    plugin({ apply: activate }) {
      activate({ settingsCards: { register(card) { cards.set(card.id, card); } }, agents: { addTool() {} }, pages: { register(page) { cards.set(`page:${page.id}`, page); } }, panels: {}, relay: {}, effect() {},
        plugin({ apply: bar }) { bar({ sidebarSections: { register(card) { cards.set(`sidebar:${card.id}`, card); } } }); } });
      return { async dispose() { cards.clear(); } };
    },
  }, { policy });
  const signIn = async (next) => { identity = next; update(); await Promise.resolve(); await Promise.resolve(); };
  assert.equal(cards.size, 0);
  assert.equal(policy.staff(), false);
  await signIn({ staff: false });
  assert.equal(cards.size, 0);
  await signIn({ staff: true });
  assert.deepEqual([...cards.keys()], [QA_SETTINGS_CARD, "page:plugin-qa", "sidebar:plugin-qa"]);
  assert.equal(cards.get(QA_SETTINGS_CARD).title, "Black 4 Plugin QA");
  policy.saveSettings(open);
  chatSession(policy);
  await signIn(null);
  assert.equal(cards.size, 0);
  assert.equal(policy.session(), null, "the run stopped with the staff sign-in");
  assert.equal(policy.staff(), false);
  finish();
});

test("DMs and group DMs are refused by name, even when their id is listed", () => {
  const { policy } = harness({ settings: { ...open, allowedChannelIds: [QA_CHANNEL, "dm-room-1"] } });
  for (const channelKind of ["dm", "group_dm", "group-dm", "direct"]) {
    assert.equal(policy.startSession(driver, { targetPluginId: "example.plugin", mode: "chat", channelId: "dm-room-1", channelKind }).denied, "dm_blocked", channelKind);
  }
  const { sessionId } = chatSession(policy);
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: "dm-room-1", channelKind: "group_dm" }).denied, "dm_blocked");
});

test("the allowlists only narrow: a listed agent, channel or tool still fails without its real grant", () => {
  const { policy } = harness({ settings: { ...open, maxChatTriggersPerMinute: 10 } });
  const { sessionId } = chatSession(policy);
  const refused = { ok: false, reason: "agent_bindings: not bound" };
  const chat = policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions: [{ pubkey: TARGET_AGENT, agent: true }], grant: refused });
  assert.equal(chat.denied, "not_granted");
  assert.equal(chat.grantReason, "agent_bindings: not bound");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "ui", grant: { ok: false } }).denied, "not_granted");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "ui", grant: null }).denied, "not_granted");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "tool" }).denied, "grant_unknown", "a tool call needs the real grant answer");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "tool", grant: refused }).denied, "not_granted");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "tool", grant: { ok: true }, executionIdentity: { pubkey: TARGET_AGENT } }).ok, true);
  // The revocation pair: the same action passes with a scoped grant and is refused once it is revoked, with the allowlist unchanged.
  const action = (grant) => policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions: [{ pubkey: TARGET_AGENT, agent: true }], grant });
  assert.equal(action({ ok: true }).ok, true);
  assert.equal(action({ ok: false, reason: "revoked" }).denied, "not_granted");
});

test("a tool test whose executing account is unknown is blocked before it runs", () => {
  const { policy } = harness({ settings: open });
  const { sessionId } = chatSession(policy);
  const expect = { skill: "example-skill", operation: "read", connectionScope: "business" };
  const blocked = policy.checkAction(driver, { sessionId, kind: "tool", grant: { ok: true }, expect });
  assert.equal(blocked.blocked, "ambiguous_execution_identity");
  assert.deepEqual(blocked.expect, expect);
  assert.equal(policy.budgets().actionsRemaining, open.maxActionsPerSession ?? 40, "a blocked call spends nothing");
  const ran = policy.checkAction(driver, { sessionId, kind: "tool", grant: { ok: true }, expect, executionIdentity: { pubkey: TARGET_AGENT, connectionScope: "business" } });
  assert.equal(ran.ok, true);
  const log = policy.audit();
  assert.deepEqual(log.at(-2).outcome, "blocked");
  assert.deepEqual(log.at(-1).targetAgentPubkeys, [TARGET_AGENT]);
});

test("sessions and audit entries name the driver, the signed-in viewer and the target agents", () => {
  const { policy } = harness({ settings: open });
  const viewer = HUMAN;
  const ended = [];
  policy.onSessionEnd((summary) => ended.push(summary));
  const { sessionId } = policy.startSession(driver, { targetPluginId: "example.plugin", mode: "chat", channelId: QA_CHANNEL, channelKind: "channel" }, { ...relay, viewer });
  policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions: [{ pubkey: TARGET_AGENT, agent: true }] }, { viewer });
  policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", mentions: [{ pubkey: PROD_AGENT, agent: true }] }, { viewer });
  policy.stop();
  const log = policy.audit();
  assert.deepEqual(log.map((entry) => [entry.outcome, entry.driverPubkey, entry.viewer]), [
    ["allowed", DRIVER, viewer], ["allowed", DRIVER, viewer], ["denied", DRIVER, viewer], ["allowed", DRIVER, viewer]]);
  assert.deepEqual(log[1].targetAgentPubkeys, [TARGET_AGENT]);
  assert.deepEqual(log[2].targetAgentPubkeys, [PROD_AGENT], "a refused target is still named");
  assert.equal(ended[0].driverPubkey, DRIVER);
  assert.equal(ended[0].viewer, viewer);
});

test("stopping and restarting a run does not reset the per-minute chat limit", () => {
  const { policy, advance } = harness({ settings: { ...open, maxChatTriggersPerMinute: 2 } });
  const send = (sessionId) => policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel", trigger: true });
  let { sessionId } = chatSession(policy);
  assert.equal(send(sessionId).ok, true);
  assert.equal(send(sessionId).ok, true);
  policy.stop();
  ({ sessionId } = chatSession(policy));
  assert.equal(send(sessionId).denied, "rate_limited");
  assert.equal(policy.budgets().chatTriggersThisMinuteRemaining, 0);
  advance(60_000);
  assert.equal(send(sessionId).ok, true);
});

test("a chat action stays in its session's channel even when another QA channel is listed", () => {
  const { policy } = harness({ settings: { ...open, allowedChannelIds: [QA_CHANNEL, "qa-sandbox-2"] } });
  const { sessionId } = chatSession(policy);
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: "qa-sandbox-2", channelKind: "channel" }).denied, "channel_outside_session");
  assert.equal(policy.checkAction(driver, { sessionId, kind: "chat", channelId: QA_CHANNEL, channelKind: "channel" }).ok, true);
});

test("every tool call needs a known executing account that matches what the test names, and a refusal spends nothing", () => {
  const { policy } = harness({ settings: open });
  const { sessionId } = chatSession(policy);
  const before = policy.budgets().actionsRemaining;
  const tool = (extra) => policy.checkAction(driver, { sessionId, kind: "tool", grant: { ok: true }, ...extra });
  assert.equal(tool({}).blocked, "ambiguous_execution_identity", "no expect is no excuse");
  const expect = { skill: "example-skill", operation: "read", accountId: "acct-test", connectionScope: "business" };
  assert.equal(tool({ expect, executionIdentity: { pubkey: TARGET_AGENT, accountId: "acct-staff", connectionScope: "business" } }).blocked, "execution_identity_mismatch");
  assert.equal(tool({ expect, executionIdentity: { pubkey: TARGET_AGENT, accountId: "acct-test", connectionScope: "personal" } }).blocked, "execution_identity_mismatch");
  assert.equal(tool({ expect, executionIdentity: { pubkey: TARGET_AGENT } }).blocked, "execution_identity_mismatch", "a missing account is a mismatch");
  assert.equal(policy.budgets().actionsRemaining, before);
  assert.equal(tool({ expect, executionIdentity: { pubkey: TARGET_AGENT, accountId: "acct-test", connectionScope: "business" } }).ok, true);
  assert.equal(tool({ executionIdentity: { pubkey: TARGET_AGENT } }).ok, true);
});

test("hard-deny covers every DM kind and Buzz's own Settings labels", () => {
  for (const kind of ["dm", "group_dm", "group-dm", "direct"]) assert.equal(qaIsHardDenied({ kind }), true, kind);
  for (const label of ["Leave or remove", "Copy private key", "Membership", "Moderation"]) assert.equal(qaIsHardDenied({ label }), true, label);
});

test("every audit entry names its target plugin and channel", () => {
  const { policy } = harness({ settings: open });
  const { sessionId } = chatSession(policy);
  for (let i = 0; i < QA_AUDIT_SIZE + 5; i++) policy.checkAction(driver, { sessionId, kind: "ui" });
  const log = policy.audit();
  assert.ok(!log.some((entry) => entry.tool === "session_start"), "session_start has left the buffer");
  assert.ok(log.every((entry) => entry.targetPluginId === "example.plugin" && entry.channelId === QA_CHANNEL));
});

test("a blank cap is an error, never a silent zero", () => {
  const draft = qaDraft(qaNormalizeSettings(open));
  for (const name of ["maxChatTriggersPerSession", "maxChatTriggersPerMinute", "maxDailyChatTriggers"]) {
    for (const blank of ["", "  "]) {
      const read = qaReadDraft({ ...draft, [name]: blank });
      assert.ok(read.errors[name], `${name} "${blank}"`);
      assert.equal(name in read.patch, false);
    }
  }
});

test("ending a session can keep the agent's screen; Stop, timeout and sign-out always restore", () => {
  const { policy, advance } = harness({ settings: { ...open, sessionTimeoutMinutes: 1 } });
  const ends = [];
  policy.onSessionEnd((summary) => ends.push([summary.reason, summary.restoreRoute]));
  let { sessionId } = chatSession(policy);
  policy.endSession(driver, sessionId, { restoreRoute: false });
  ({ sessionId } = chatSession(policy));
  policy.endSession(driver, sessionId);
  chatSession(policy); policy.stop();
  chatSession(policy); advance(60_000);
  chatSession(policy); policy.setStaff(false);
  assert.deepEqual(ends, [["ended", false], ["ended", true], ["stopped", true], ["timeout", true], ["staff_signed_out", true]]);
});

test("a pasted npub becomes its hex key; a broken one is refused", () => {
  // NIP-19's own example key.
  const npub = "npub10elfcs4fr0l0r8af98jlmgdh9c8tcxjvz9qkw038js35mp4dma8qzvjptg";
  const hex = "7e7e9c42a91bfef19fa929e5fda1b72e0ebc1a4c1141673e2794234d86addf4e";
  assert.equal(qaNpubToHex(npub), hex);
  assert.equal(qaNpubToHex(`nostr:${npub}`), hex);
  assert.equal(qaNpubToHex(npub.slice(0, -1) + "q"), null, "bad checksum");
  assert.deepEqual(qaParseKeys(`${npub}\n${"a".repeat(64)}`).values, [hex, "a".repeat(64)]);
});
