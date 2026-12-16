// Black 4 Plugin QA: the one place every QA tool asks before it acts.
// Deny by default: QA is off, no agent may drive, no channel or target agent
// is allowed until a staff member lists them on this computer. Every allowed,
// denied or failed call lands in a 200-entry audit log.

export const QA_STORAGE_KEY = "black4.pluginQa.v1";
export const QA_AUDIT_SIZE = 200;
export const QA_MODES = Object.freeze(["ui", "chat", "full"]);
/** Conversations QA never enters, even when listed: Buzz answers DMs only for an agent's owner. */
export const QA_DM_KINDS = Object.freeze(["dm", "group_dm", "group-dm", "direct"]);

// Narrowing only: every allowlist here can only take permissions away. An
// allowed driver, channel or target agent still needs Buzz's own owner and
// allowlist gates and Black 4's grants (agent bindings, tool caps, personal
// app access, approval policy) to pass. A caller that ran those checks passes
// their answer as `grant`; this policy never stands in for a missing one.

/** Each cap: its default and the hard ceiling no setting can pass. */
export const QA_LIMITS = Object.freeze({
  maxActionsPerSession: Object.freeze({ default: 40, min: 1, max: 200 }),
  maxChatTriggersPerSession: Object.freeze({ default: 10, min: 0, max: 30 }),
  maxChatTriggersPerMinute: Object.freeze({ default: 3, min: 0, max: 10 }),
  maxDailyChatTriggers: Object.freeze({ default: 50, min: 0, max: 200 }),
  sessionTimeoutMinutes: Object.freeze({ default: 10, min: 1, max: 30 }),
});

export const QA_DEFAULTS = Object.freeze({
  enabled: false,
  allowedDriverAgentPubkeys: Object.freeze([]),
  allowedChannelIds: Object.freeze([]),
  allowedTargetAgentPubkeys: Object.freeze([]),
  allowHumanMentions: false,
  ...Object.fromEntries(Object.entries(QA_LIMITS).map(([name, limit]) => [name, limit.default])),
});

const HEX_KEY = /^[0-9a-f]{64}$/;
const CHANNEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/** Buzz screens no QA run may open or touch, whatever the allowlists say. */
/** This plugin's own id. No QA run may open, drive or reload it, so an agent can never change its own limits. */
export const QA_SELF_ID = "ai.black4.plugin-qa";
/** How long Staff Elevated Mode lasts before it turns itself off. */
export const QA_ELEVATION_MS = 30 * 60_000;
/** Outcomes a test can record about the real permission check it exercised. */
export const QA_OBSERVATIONS = Object.freeze(["allowed", "refused", "would_deny"]);
const qaScrubText = (text) => String(text ?? "").replace(/\b(nsec1[02-9ac-hj-np-z]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g, "[REDACTED]");
/** Results a run can give a check taken from a job. */
export const QA_CHECK_RESULTS = Object.freeze(["pass", "fail", "not_checked"]);
const QA_MAX_CHECKS = 40;

/**
 * A job to test against, as the driver read it from Black 4: its id and title,
 * and the checks it derived from the job's goals, instructions and decisions.
 * The plugin never fetches the job itself; it only keeps what it was given.
 */
export function qaNormalizeJob(job, checks) {
  if (job == null && checks == null) return { ok: true, job: null, checks: [] };
  if (job == null) return { ok: false, denied: "job_required" };
  const id = typeof job?.id === "string" ? job.id.trim() : "";
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(id)) return { ok: false, denied: "bad_job" };
  const text = (value, max) => { const clean = typeof value === "string" ? qaScrubText(value.trim()).slice(0, max) : ""; return clean || null; };
  const title = text(job.title, 160);
  // A job run must say what it checks; a run without checks is a plain break-only run.
  if (!Array.isArray(checks)) return { ok: false, denied: checks == null ? "checks_required" : "bad_checks" };
  if (!checks.length) return { ok: false, denied: "checks_required" };
  if (checks.length > QA_MAX_CHECKS) return { ok: false, denied: "too_many_checks" };
  const seen = new Set();
  const out = [];
  for (const [index, check] of checks.entries()) {
    const expect = text(check?.expect, 300);
    if (!expect) return { ok: false, denied: "check_expect_required" };
    if (check?.id != null && (typeof check.id !== "string" || !/^[a-z0-9][a-z0-9_-]{0,39}$/.test(check.id))) return { ok: false, denied: "bad_check_id" };
    const checkId = check?.id ?? `c${index + 1}`;
    if (seen.has(checkId)) return { ok: false, denied: "duplicate_check" };
    seen.add(checkId);
    out.push({ id: checkId, expect, source: text(check?.source, 200), result: "not_checked", evidence: null });
  }
  return { ok: true, job: { id, title }, checks: out };
}

/** Counts of each check result. */
export function qaCheckTotals(checks = []) {
  return Object.fromEntries(QA_CHECK_RESULTS.map((result) => [result, checks.filter((check) => check.result === result).length]));
}

/** A plugin id as Buzz compares it: trimmed and lowercased, so case or spaces can't slip past a check. */
export function qaId(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export const QA_HARD_DENIED = Object.freeze([
  "identity", "security", "private key", "privatekey", "keychain", "external apps",
  "software updates", "leave community", "remove community", "leave or remove", "copy private key",
  "membership", "moderation", "black 4 plugin qa", "plugin qa", "manage plugins", "plugins",
]);

/** Splits pasted text into entries: commas, spaces or new lines. */
export function qaParseList(text) {
  return [...new Set(String(text ?? "").split(/[\s,]+/).map((entry) => entry.trim()).filter(Boolean))];
}

/** `{ values, invalid }`: hex pubkeys lowercased; anything else is invalid. */
/** The hex key inside an npub (NIP-19 bech32, checksum verified), or null. */
export function qaNpubToHex(text) {
  const value = String(text ?? "").trim().toLowerCase().replace(/^nostr:/, "");
  if (!/^npub1[02-9ac-hj-np-z]{58}$/.test(value)) return null;
  const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const data = [...value.slice(5)].map((c) => CHARSET.indexOf(c));
  const polymod = (values) => {
    const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) { const top = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; for (let i = 0; i < 5; i++) if ((top >> i) & 1) chk ^= GEN[i]; }
    return chk;
  };
  const hrp = [..."npub"].map((c) => c.charCodeAt(0));
  if (polymod([...hrp.map((c) => c >> 5), 0, ...hrp.map((c) => c & 31), ...data]) !== 1) return null;
  let acc = 0, bits = 0;
  const bytes = [];
  for (const v of data.slice(0, -6)) { acc = (acc << 5) | v; bits += 5; while (bits >= 8) { bits -= 8; bytes.push((acc >> bits) & 0xff); } }
  if (bytes.length !== 32) return null;
  return bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function qaParseKeys(input) {
  const values = [];
  const invalid = [];
  for (const entry of Array.isArray(input) ? input : qaParseList(input)) {
    // A pasted npub is turned into its hex key, as Buzz shows both.
    const key = qaNpubToHex(entry) ?? String(entry).trim().toLowerCase();
    if (HEX_KEY.test(key)) { if (!values.includes(key)) values.push(key); } else if (key) invalid.push(String(entry));
  }
  return { values, invalid };
}

/** `{ values, invalid }` for channel ids. */
export function qaParseChannels(input) {
  const values = [];
  const invalid = [];
  for (const entry of Array.isArray(input) ? input : qaParseList(input)) {
    const id = String(entry).trim();
    if (CHANNEL_ID.test(id)) { if (!values.includes(id)) values.push(id); } else if (id) invalid.push(id);
  }
  return { values, invalid };
}

/** A whole number within the cap's floor and hard ceiling; the default otherwise. */
export function qaClamp(name, value) {
  const limit = QA_LIMITS[name];
  const number = typeof value === "string" && value.trim() === "" ? NaN : Number(value);
  if (!Number.isFinite(number)) return limit.default;
  return Math.min(limit.max, Math.max(limit.min, Math.floor(number)));
}

/** Any stored or edited settings, made safe: unknown or broken values fall back to the defaults. */
export function qaNormalizeSettings(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const settings = {
    enabled: source.enabled === true,
    allowedDriverAgentPubkeys: qaParseKeys(source.allowedDriverAgentPubkeys ?? []).values,
    allowedChannelIds: qaParseChannels(source.allowedChannelIds ?? []).values,
    allowedTargetAgentPubkeys: qaParseKeys(source.allowedTargetAgentPubkeys ?? []).values,
    allowHumanMentions: source.allowHumanMentions === true,
  };
  for (const name of Object.keys(QA_LIMITS)) settings[name] = qaClamp(name, source[name]);
  return settings;
}

/** True when a target (a settings section, page or label) is on the hard deny list, or is a DM. */
export function qaIsHardDenied(target) {
  if (!target) return false;
  if (QA_DM_KINDS.includes(target.kind) || target.direct === true) return true;
  if (qaId(target.pluginId) === QA_SELF_ID || (typeof target.section === "string" && qaId(target.section).startsWith(`${QA_SELF_ID}/`))) return true;
  const names = [target.section, target.label, target.pageId, target.title]
    .filter((value) => typeof value === "string")
    .map((value) => value.toLowerCase().replace(/[-_]+/g, " ").trim());
  return names.some((name) => QA_HARD_DENIED.some((denied) => name === denied || name.endsWith(`/${denied}`)));
}

const localDay = (ms) => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};
const deny = (reason, extra = {}) => ({ ok: false, denied: reason, ...extra });

/**
 * The policy store and gate. `storage` is the device's localStorage (or a
 * fake); `now`, `makeId` and the timer pair are injectable for tests.
 */
export function createQaPolicy({
  storage = () => { try { return globalThis.localStorage; } catch { return undefined; } },
  now = () => Date.now(),
  makeId = () => globalThis.crypto?.randomUUID?.() ?? `qa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`,
  setTimer = (run, ms) => globalThis.setTimeout(run, ms),
  clearTimer = (handle) => globalThis.clearTimeout(handle),
  key = QA_STORAGE_KEY,
} = {}) {
  const listeners = new Set();
  const endHooks = new Set();
  let staff = false;
  let session = null;
  let seq = 0;
  let version = 0;
  // The per-minute window belongs to the computer, not the run: stopping and
  // starting a run does not reset it.
  let recentTriggers = [];
  // Staff Elevated Mode: only a person turns it on, from Settings; it is never
  // stored, so a restart turns it off, and it turns itself off after 30 minutes.
  let elevation = null;

  const load = () => {
    try {
      const text = storage()?.getItem?.(key);
      return text ? JSON.parse(text) : {};
    } catch { return {}; }
  };
  const stored = load();
  let settings = qaNormalizeSettings(stored.settings);
  let daily = stored.daily && typeof stored.daily.day === "string" && Number.isInteger(stored.daily.count) && stored.daily.count >= 0
    ? { day: stored.daily.day, count: stored.daily.count } : { day: localDay(now()), count: 0 };
  let audit = Array.isArray(stored.audit) ? stored.audit.filter((entry) => entry && typeof entry === "object").slice(-QA_AUDIT_SIZE) : [];
  seq = audit.reduce((max, entry) => Math.max(max, Number(entry.seq) || 0), 0);

  const save = () => {
    try { storage()?.setItem?.(key, JSON.stringify({ settings, daily, audit })); } catch { /* Settings still apply this session. */ }
  };
  const notify = () => {
    version += 1;
    for (const listener of [...listeners]) { try { listener(); } catch (error) { console.warn("[Black 4 Plugin QA]", error); } }
  };
  const rollDay = () => {
    const today = localDay(now());
    if (daily.day !== today) daily = { day: today, count: 0 };
  };
  const record = (tool, outcome, reason, extra = {}) => {
    seq += 1;
    audit = [...audit, { seq, at: now(), tool, outcome, reason: reason ?? null, sessionId: extra.sessionId ?? session?.id ?? null,
      // Each entry stands alone once its session_start has left the ring buffer.
      targetPluginId: extra.targetPluginId ?? session?.targetPluginId ?? null, channelId: extra.channelId ?? session?.channelId ?? null,
      // Who acted, as far as this computer can tell: Black 4 agent bindings
      // only report today, so the log names the identities and never assumes.
      driverPubkey: extra.driver ?? null, viewer: extra.viewer ?? session?.viewer ?? null,
      targetAgentPubkeys: Array.isArray(extra.targets) ? extra.targets.slice(0, 10) : [], executionAttribution: extra.attribution ?? null, claimedAcceptedBy: session?.claimedAcceptedBy ?? null,
      jobId: extra.jobId ?? session?.job?.id ?? null }]
      .slice(-QA_AUDIT_SIZE);
    save();
    notify();
  };
  const driverOf = (client) => {
    const value = client?.pubkey ?? client?.key;
    return typeof value === "string" ? value.trim().toLowerCase() : null;
  };

  const budgets = () => {
    rollDay();
    const at = now();
    const minute = recentTriggers.filter((time) => time <= at && at - time < 60_000).length;
    return {
      actionsRemaining: session ? Math.max(0, settings.maxActionsPerSession - session.actions) : settings.maxActionsPerSession,
      chatTriggersRemaining: session ? Math.max(0, settings.maxChatTriggersPerSession - session.triggers.length) : settings.maxChatTriggersPerSession,
      chatTriggersThisMinuteRemaining: Math.max(0, settings.maxChatTriggersPerMinute - minute),
      dailyChatTriggersRemaining: Math.max(0, settings.maxDailyChatTriggers - daily.count),
      dailyChatTriggersUsed: daily.count,
      expiresAt: session?.expiresAt ?? null,
    };
  };

  const finish = (reason, { restoreRoute = true } = {}) => {
    if (!session) return null;
    const ended = session;
    session = null;
    clearTimer(ended.timer);
    ended.controller.abort(reason);
    const summary = {
      sessionId: ended.id, reason, targetPluginId: ended.targetPluginId, targetPluginIds: ended.targets, elevated: ended.elevated,
      mode: ended.mode, channelId: ended.channelId, claimedAcceptedBy: ended.claimedAcceptedBy ?? null, verifiedAcceptedBy: null,
      label: ended.label, startedAt: ended.startedAt, endedAt: now(), actions: ended.actions, chatTriggers: ended.triggers.length,
      denied: ended.denied, job: ended.job ?? null, checks: (ended.checks ?? []).map((check) => ({ ...check })),
      checkTotals: qaCheckTotals(ended.checks ?? []),
      executionAttributions: { ...ended.attributions }, priorRoute: ended.priorRoute ?? null, restoreRoute, driverPubkey: ended.driver, viewer: ended.viewer,
    };
    for (const hook of [...endHooks]) { try { hook(summary); } catch (error) { console.warn("[Black 4 Plugin QA] restore:", error); } }
    record("session_end", "allowed", reason, { sessionId: ended.id, driver: ended.driver, viewer: ended.viewer, jobId: ended.job?.id ?? null });
    return summary;
  };

  const elevated = () => {
    if (elevation && now() >= elevation.until) {
      clearTimer(elevation.timer);
      elevation = null;
      if (session?.elevated) finish("elevation_expired");
      notify();
    }
    return elevation !== null;
  };

  const live = () => {
    if (session && now() >= session.expiresAt) finish("timeout");
    if (session?.elevated && !elevated()) finish("elevation_expired");
    return session;
  };

  /** Whether a plugin or Buzz surface is inside the session's reach. QA itself never is. */
  const inScope = (active, pluginId) => {
    const id = qaId(pluginId);
    if (!id || id === QA_SELF_ID) return false;
    if (active.targets === "*") return true;
    return active.targets.includes(id);
  };

  /** Who may call QA tools. `readOnly` (b4qa_policy) answers even while QA is off. */
  const authorize = (client, { readOnly = false, viewer } = {}) => {
    if (!staff) return deny("staff_required");
    if (readOnly) return { ok: true };
    if (!settings.enabled) return deny("qa_disabled");
    const driver = driverOf(client);
    if (!driver || !settings.allowedDriverAgentPubkeys.includes(driver)) return deny("driver_not_allowed");
    if (viewer && client?.owner && String(client.owner).toLowerCase() !== String(viewer).toLowerCase()) return deny("owner_mismatch");
    return { ok: true, driver };
  };

  const gate = (tool, client, options, check) => {
    const allowed = authorize(client, options);
    const driver = driverOf(client);
    const note = { driver, viewer: options?.viewer ?? null, targets: [] };
    if (!allowed.ok) { if (session && driver === session.driver) session.denied += 1; record(tool, "denied", allowed.denied, note); return allowed; }
    const result = check(allowed.driver ?? driver, note);
    if (!result.ok) {
      if (session && driver === session.driver) session.denied += 1;
      record(tool, result.blocked ? "blocked" : "denied", result.blocked ?? result.denied, note);
      return result;
    }
    record(tool, "allowed", null, { ...note, sessionId: result.sessionId });
    return result;
  };

  /** A chat place: a listed channel, never a DM or group DM, and its kind must be known. */
  const qaChannelCheck = (channelId, channelKind) => {
    if (QA_DM_KINDS.includes(channelKind)) return deny("dm_blocked");
    if (channelKind !== "channel") return deny("channel_kind_unknown");
    if (!channelId || !settings.allowedChannelIds.includes(channelId)) return deny("channel_not_allowed");
    return { ok: true };
  };

  const requireSession = (sessionId, driver) => {
    const active = live();
    if (!active || active.id !== sessionId) return deny("no_session");
    if (active.driver !== driver) return deny("session_owner_mismatch");
    return { ok: true, session: active };
  };

  return {
    get version() { return version; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** Called on every session end (Stop, timeout, end, staff sign-out) with its summary and prior route. */
    onSessionEnd(hook) { endHooks.add(hook); return () => endHooks.delete(hook); },
    settings: () => ({ ...settings }),
    audit: () => audit.slice(),
    budgets,
    session: () => {
      const active = live();
      return active ? { sessionId: active.id, targetPluginId: active.targetPluginId, targetPluginIds: active.targets, elevated: active.elevated,
        mode: active.mode, channelId: active.channelId, claimedAcceptedBy: active.claimedAcceptedBy ?? null, verifiedAcceptedBy: null,
        label: active.label, startedAt: active.startedAt, expiresAt: active.expiresAt, signal: active.controller.signal,
        job: active.job ?? null, checkTotals: active.job ? qaCheckTotals(active.checks) : null } : null;
    },
    staff: () => staff,
    /** Staff Elevated Mode: `{ until }` while on, or null. */
    elevation: () => (elevated() ? { until: elevation.until, unclassifiedActions: elevation.unclassifiedActions === true } : null),
    /**
     * The person's opt-in, inside Staff Elevated Mode only, to let a run click
     * and type on controls the host has not classified. Off by default, never
     * stored, and gone when elevation ends. Such actions run with the
     * signed-in person's own access and are logged that way.
     */
    allowUnclassifiedActions(on) {
      if (!elevated()) return false;
      elevation.unclassifiedActions = on === true;
      record("elevation", "allowed", on === true ? "unclassified_actions_on" : "unclassified_actions_off", {});
      return elevation.unclassifiedActions;
    },
    /** Turns on Staff Elevated Mode for 30 minutes. Only the Settings card calls this; no agent tool can. */
    elevate() {
      if (!staff || !settings.enabled) return null;
      if (elevation) clearTimer(elevation.timer);
      const until = now() + QA_ELEVATION_MS;
      elevation = { until, timer: setTimer(() => elevated(), QA_ELEVATION_MS) };
      record("elevation", "allowed", "on", {});
      return { until };
    },
    /** Turns Staff Elevated Mode off now and ends any elevated session. */
    revokeElevation(reason = "elevation_revoked") {
      if (!elevation) return;
      clearTimer(elevation.timer);
      elevation = null;
      if (session?.elevated) finish(reason);
      record("elevation", "allowed", "off", {});
    },
    /** Whether `pluginId` is inside the live session's reach, after expiry checks. */
    inScope(sessionId, pluginId) {
      const active = live();
      return !!active && active.id === sessionId && inScope(active, pluginId);
    },
    /** Whether this caller is the driver of that live session (and still allowed to drive). */
    holds(client, sessionId, options = {}) {
      const allowed = authorize(client, options);
      if (!allowed.ok) return allowed;
      return requireSession(sessionId, allowed.driver);
    },
    inCommunity(origin) {
      const active = live();
      return !!active && active.communityOrigin === origin;
    },
    /** True while that exact session is still running. */
    isLive(sessionId) { const active = live(); return !!active && active.id === sessionId; },
    /** Core's staff sign-in. Losing it ends any session at once. */
    setStaff(next) {
      const value = next === true;
      if (value === staff) return;
      staff = value;
      if (!staff) { finish("staff_signed_out"); if (elevation) { clearTimer(elevation.timer); elevation = null; } }
      notify();
    },
    /** Saves edited settings, clamped to the ceilings. Turning QA off ends the session. */
    saveSettings(patch) {
      settings = qaNormalizeSettings({ ...settings, ...patch });
      save();
      if (!settings.enabled && elevation) { clearTimer(elevation.timer); elevation = null; }
      if (session && (!settings.enabled || !settings.allowedDriverAgentPubkeys.includes(session.driver)
        || (session.channelId && !settings.allowedChannelIds.includes(session.channelId)))) finish("policy_changed");
      else if (session) {
        const cap = session.startedAt + settings.sessionTimeoutMinutes * 60_000;
        if (cap < session.expiresAt) { session.expiresAt = cap; clearTimer(session.timer); session.timer = setTimer(() => live(), Math.max(0, cap - now())); }
      }
      notify();
      return { ...settings };
    },
    resetDailyCounters() { daily = { day: localDay(now()), count: 0 }; save(); notify(); },
    clearAudit() { audit = []; save(); notify(); },
    authorize,
    /** Policy read for b4qa_policy: what a caller may do and what still needs enabling. */
    describe(client, { viewer } = {}) {
      const caller = authorize(client, { viewer });
      const needs = [];
      if (!staff) needs.push("staff_sign_in");
      if (!settings.enabled) needs.push("enable_plugin_qa");
      if (!settings.allowedDriverAgentPubkeys.length) needs.push("allowed_driver_agents");
      if (!settings.allowedChannelIds.length) needs.push("allowed_qa_channels (chat)");
      if (!settings.allowedTargetAgentPubkeys.length) needs.push("allowed_test_target_agents (chat)");
      return { enabled: settings.enabled, staff, caller: caller.ok ? "allowed" : caller.denied, needs,
        allowedChannelIds: settings.allowedChannelIds.slice(), allowedTargetAgentPubkeys: settings.allowedTargetAgentPubkeys.slice(),
        allowHumanMentions: settings.allowHumanMentions, limits: Object.fromEntries(Object.keys(QA_LIMITS).map((name) => [name, settings[name]])),
        profile: elevated() ? "elevated" : "standard", elevation: this.elevation(),
        budgets: budgets(), session: this.session() };
    },
    /** Starts the one QA session. `priorRoute` is handed back to the restore hook when it ends. */
    startSession(client, { targetPluginId, targetPluginIds, mode = "ui", channelId, channelKind, label, priorRoute, claimedAcceptedBy, job, checks } = {}, options = {}) {
      return gate("session_start", client, options, (driver) => {
        if (live()) return deny("session_active");
        const plan = qaNormalizeJob(job, checks);
        if (!plan.ok) return plan;
        if (!QA_MODES.includes(mode)) return deny("bad_mode");
        // Standard: one plugin. Elevated: several, or "*" (every surface but QA itself), only while a person has elevated.
        let targets;
        if (targetPluginIds !== undefined) {
          if (!elevated()) return deny("elevation_required");
          if (targetPluginIds === "*") targets = "*";
          else if (Array.isArray(targetPluginIds)) targets = [...new Set(targetPluginIds.filter((id) => typeof id === "string").map(qaId).filter(Boolean))];
          else return deny("target_plugin_required");
          if (targets !== "*" && !targets.length) return deny("target_plugin_required");
          if (targets !== "*" && targets.length > 20) return deny("too_many_targets");
          if (targets !== "*" && targets.includes(QA_SELF_ID)) return deny("self_target");
        } else {
          const one = qaId(targetPluginId);
          if (!one) return deny("target_plugin_required");
          if (one === QA_SELF_ID) return deny("self_target");
          targets = [one];
        }
        const target = targets === "*" ? "*" : targets[0];
        if (mode !== "ui") {
          const place = qaChannelCheck(channelId, channelKind);
          if (!place.ok) return place;
        } else if (channelId) return deny("channel_needs_chat_mode");
        if (typeof options.communityOrigin !== "string" || !options.communityOrigin.trim()) return deny("community_unavailable");
        const startedAt = now();
        const id = makeId();
        session = {
          id, driver, communityOrigin: options.communityOrigin, viewer: options.viewer ?? null, targetPluginId: target, targets, elevated: targetPluginIds !== undefined,
          // What the driver says; Buzz offers no accepted-assignment record to check it against yet.
          claimedAcceptedBy: typeof claimedAcceptedBy === "string" && claimedAcceptedBy ? claimedAcceptedBy.toLowerCase() : null, verifiedAcceptedBy: null, mode, channelId: mode === "ui" ? null : channelId,
          label: typeof label === "string" ? label.slice(0, 120) : null, priorRoute: priorRoute ?? null,
          startedAt, expiresAt: startedAt + settings.sessionTimeoutMinutes * 60_000,
          job: plan.job, checks: plan.checks,
          actions: 0, triggers: [], denied: 0, attributions: {}, controller: new AbortController(), timer: null,
        };
        session.timer = setTimer(() => live(), settings.sessionTimeoutMinutes * 60_000);
        return { ok: true, sessionId: id, expiresAt: session.expiresAt, budgets: budgets(),
          scope: { targetPluginId: target, targetPluginIds: targets, elevated: session.elevated, mode, channelId: session.channelId },
          job: session.job, checks: session.checks.map(({ id: checkId, expect }) => ({ id: checkId, expect })) };
      });
    },
    /** Ends the caller's own session and returns its summary. A driver may end its own session even after QA was switched off. */
    endSession(client, sessionId, { restoreRoute = true } = {}) {
      const driver = driverOf(client);
      const fail = (reason) => { record("session_end", "denied", reason, { driver }); return deny(reason); };
      if (!staff) return fail("staff_required");
      const active = live();
      if (!active || active.id !== sessionId) return fail("no_session");
      if (active.driver !== driver) return fail("session_owner_mismatch");
      return { ok: true, summary: finish("ended", { restoreRoute: restoreRoute !== false }) };
    },
    /** The kill switch: ends any session now and aborts its waits. */
    stop(reason = "stopped") { return finish(reason); },
    /**
     * The gate before every QA action. `kind` "ui" stays in the target
     * plugin; "chat" must be in an allowed channel. `trigger` marks a send
     * or anything else that can wake an agent; `mentions` lists
     * `{ pubkey, agent }` the action would mention.
     */
    checkAction(client, { sessionId, tool = "act", kind = "ui", channelId, channelKind, trigger = false, mentions = [], target,
      grant, expect, executionIdentity, attribution } = {}, options = {}) {
      return gate(tool, client, options, (driver, note) => {
        if (attribution) note.attribution = attribution;
        const held = requireSession(sessionId, driver);
        if (!held.ok) return held;
        const active = held.session;
        note.targets = (Array.isArray(mentions) ? mentions : []).map((mention) => String(mention?.pubkey ?? "").toLowerCase()).filter(Boolean);
        if (qaIsHardDenied(target)) return deny("hard_denied");
        if (executionIdentity?.pubkey && kind !== "tool") note.targets = [...note.targets, String(executionIdentity.pubkey).toLowerCase()];
        if (kind === "ui") {
          if (active.mode === "chat") return deny("mode_forbids_ui");
        } else if (kind === "chat") {
          if (active.mode === "ui") return deny("mode_forbids_chat");
          const place = qaChannelCheck(channelId, channelKind);
          if (!place.ok) return place;
          if (channelId !== active.channelId) return deny("channel_outside_session");
        } else if (kind === "tool") {
          // Invoking a tool, skill or connection: the real grant must be known,
          // and so must the account that will run it, or a staff member's wider
          // access could pass a test the customer would fail.
          if (grant === undefined) return deny("grant_unknown");
          if (grant?.ok !== true) return deny("not_granted", { grantReason: grant?.reason ?? null });
          // M2 derives grant and executionIdentity from the host at dispatch; the test caller never attests to its own access.
          if (!executionIdentity?.pubkey) return { ok: false, blocked: "ambiguous_execution_identity", expect: expect ?? null };
          // The test names the account and connection scope it means; the executor must match each one it names.
          for (const field of ["accountId", "connectionScope"]) {
            if (expect?.[field] != null && executionIdentity[field] !== expect[field]) return { ok: false, blocked: "execution_identity_mismatch", expect };
          }
          note.targets = [...note.targets, String(executionIdentity.pubkey).toLowerCase()];
        } else return deny("bad_kind");
        for (const mention of Array.isArray(mentions) ? mentions : []) {
          const pubkey = String(mention?.pubkey ?? "").toLowerCase();
          if (!pubkey) return deny("mention_unknown");
          if (pubkey === driver) return deny("self_mention");
          if (settings.allowedTargetAgentPubkeys.includes(pubkey)) continue;
          if (mention.agent === true) return deny("target_not_allowed");
          // Only a mention known to be a person can pass as one: an unknown kind could be a production agent.
          if (mention.agent !== false) return deny("mention_kind_unknown");
          if (!settings.allowHumanMentions) return deny("human_mention_blocked");
        }
        // The allowlists only narrow: a refusal from Buzz or Black 4 stands.
        if (grant !== undefined && grant?.ok !== true) return deny("not_granted", { grantReason: grant?.reason ?? null });
        if (active.actions >= settings.maxActionsPerSession) return deny("action_budget_spent");
        const wakes = trigger || (Array.isArray(mentions) && mentions.length > 0 && kind === "chat");
        if (wakes) {
          if (kind !== "chat") return deny("trigger_outside_chat");
          rollDay();
          const at = now();
          recentTriggers = recentTriggers.filter((time) => time <= at && at - time < 60_000);
          // One send can wake several agents: it costs one trigger per unique
          // agent it notifies, checked against every limit before anything is spent.
          const notified = new Set((Array.isArray(mentions) ? mentions : []).map((mention) => String(mention?.pubkey ?? "").toLowerCase()).filter(Boolean));
          const cost = Math.max(1, notified.size);
          if (active.triggers.length + cost > settings.maxChatTriggersPerSession) return deny("chat_budget_spent", { cost });
          if (recentTriggers.length + cost > settings.maxChatTriggersPerMinute) return deny("rate_limited", { cost });
          if (daily.count + cost > settings.maxDailyChatTriggers) return deny("daily_budget_spent", { cost });
          for (let i = 0; i < cost; i++) { active.triggers.push(at); recentTriggers.push(at); }
          daily = { day: daily.day, count: daily.count + cost };
        }
        active.actions += 1;
        if (attribution) active.attributions[attribution] = (active.attributions[attribution] ?? 0) + 1;
        return { ok: true, sessionId: active.id, budgets: budgets(), signal: active.controller.signal };
      });
    },
    /** Records a QA tool error in the audit log. */
    /**
     * Records what a real permission check did during a test. "refused" is an
     * enforced runtime refusal; "would_deny" is a report-only binding that let
     * the call through but logged it would have refused. They never mix.
     */
    /**
     * Marks one job check pass, fail or not_checked, with what showed it. It
     * spends no budget and acts on nothing: it only records the driver's verdict.
     */
    recordCheck(client, { sessionId, checkId, result, evidence } = {}, options = {}) {
      // Through the same gate as every tool: staff, QA on, the listed driver, the viewer; refusals are audited.
      return gate("check", client, options, (driver) => {
        const held = requireSession(sessionId, driver);
        if (!held.ok) return held;
        const active = held.session;
        if (!active.job) return deny("no_job");
        if (!QA_CHECK_RESULTS.includes(result)) return deny("bad_result");
        const check = active.checks.find((item) => item.id === checkId);
        if (!check) return deny("unknown_check");
        check.result = result;
        check.evidence = typeof evidence === "string" ? qaScrubText(evidence).slice(0, 500) || null : null;
        return { ok: true, sessionId: active.id, check: { ...check }, checkTotals: qaCheckTotals(active.checks) };
      });
    },
    recordObservation(client, { sessionId, observed, check, executionIdentity } = {}) {
      const driver = driverOf(client);
      const active = live();
      if (!active || active.id !== sessionId || active.driver !== driver) { record("observe", "denied", "no_session", { driver }); return deny("no_session"); }
      if (!QA_OBSERVATIONS.includes(observed)) { record("observe", "denied", "bad_observation", { driver }); return deny("bad_observation"); }
      seq += 1;
      audit = [...audit, { seq, at: now(), tool: "observe", outcome: observed, reason: typeof check === "string" ? check.slice(0, 120) : null,
        sessionId: active.id, targetPluginId: active.targetPluginId, channelId: active.channelId, driverPubkey: driver, viewer: active.viewer,
        claimedAcceptedBy: active.claimedAcceptedBy ?? null, verifiedAcceptedBy: null, executionPubkey: executionIdentity?.pubkey ? String(executionIdentity.pubkey).toLowerCase() : null,
        targetAgentPubkeys: [] }].slice(-QA_AUDIT_SIZE);
      save();
      notify();
      return { ok: true };
    },
    /** Records a refusal the tools decided before reaching checkAction, as denied or blocked, never as an error. */
    recordRefusal(tool, outcome, reason, client) { record(tool, outcome === "blocked" ? "blocked" : "denied", String(reason).slice(0, 120), { driver: driverOf(client) }); },
    recordError(tool, error, client) { record(tool, "error", String(error?.message ?? error).slice(0, 200), { driver: driverOf(client) }); },
  };
}
