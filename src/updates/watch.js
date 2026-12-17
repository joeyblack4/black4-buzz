// ---- Updates nobody can miss ---------------------------------------------------
// Everyone works on the released plugin (Joey, 2026-11-28: "We can't have
// people operating on some of them on the latest plugin and some of them
// not."). Buzz finds the update on `stable` by itself and shows a toast once;
// "Later" hides it until Buzz restarts. This watch serves it again: a notice
// with Update now, back an hour after it is closed (every 15 minutes once the
// update is overdue), and on every launch. Buzz still installs only what the
// person approves. A day after the update first showed on this device, the
// reminder comes back every 15 minutes. Agent tools never pause on an old
// version (Joey, 2026-12-13): an agent machine nobody is sitting at would stop
// working, and Platform Control's tools only grow, so an older Core still works.
// The clock is kept on the device, by installed revision, so a restart neither
// resets it nor forgives it.
//
// A Core on staging (src/updates/stock.js) gets a quieter notice: staging
// builds land many times a day, so nothing turns overdue and nothing is kept
// on the device. The notice shows on launch and when a build appears; once
// closed it comes back only for a newer build, and no sooner than the usual
// hour. The Settings row lists what changed.

export const UPDATE_SEEN_KEY = "ai.black4.update-seen";
/** How often the watch asks Buzz to look for a new release itself. */
export const UPDATE_CHECK_MS = 30 * 60 * 1000;
/** A closed reminder comes back after this; sooner once the update is overdue. */
export const UPDATE_REMIND_MS = 60 * 60 * 1000;
export const UPDATE_OVERDUE_REMIND_MS = 15 * 60 * 1000;
/** From the first sight of an update on this device to the more frequent reminders. */
export const UPDATE_GRACE_MS = 24 * 60 * 60 * 1000;

/** A staging candidate's "what's new" ({ changes, more }), or null. */
function stagingOf(candidate) {
  const staging = candidate?.staging;
  if (!staging || !Array.isArray(staging.changes)) return null;
  return { changes: staging.changes, more: Number.isSafeInteger(staging.more) && staging.more > 0 ? staging.more : 0 };
}

/** Buzz's notices take only text, so the notice counts the changes and
 * Settings lists them, each linked to its pull request. */
export function stagingNotice(label, staging) {
  const count = staging.changes.length + staging.more;
  return {
    title: "Staging update ready",
    description: count
      ? `A newer staging build of ${label} is ready with ${count} ${count === 1 ? "change" : "changes"}. See what's new in Black 4 Settings.`
      : `A newer staging build of ${label} is ready. Fixes and tidy-up.`,
    actions: [{ id: "update", label: "Update now", prominent: true }, { id: "later", label: "Later" }],
  };
}

/**
 * The update watch for one activation. `updates` is Buzz's
 * pluginInstaller.updates for this plugin, `notices` its notices service;
 * either may be missing on an older Buzz, and then the watch does nothing.
 * `storage` is the device's localStorage.
 */
export function createUpdateWatch({ pluginId, updates, notices, storage, label = "Black 4 Core", deferInitialNotice = false, now = () => Date.now(), timers = globalThis, onChange = () => {} }) {
  const seenKey = pluginId === "ai.black4" ? UPDATE_SEEN_KEY : `${pluginId}.update-seen`;
  let pending = null; // { token, installed, candidate, since, staging? }
  let showing = null; // AbortController of the notice on screen
  let closedAt = null;
  let closedCandidate = null; // the revision the last closed notice offered
  let remindTimer = null;
  let graceTimer = null; // fires when the day is up, so the reminder turns urgent
  let checkTimer = null;
  let stopped = false;

  const readSeen = () => {
    try {
      const value = JSON.parse(storage?.getItem(seenKey) ?? "null");
      return value && typeof value.installed === "string" && Number.isFinite(value.since) ? value : null;
    } catch { return null; }
  };
  const writeSeen = (value) => { try { storage?.setItem(seenKey, JSON.stringify(value)); } catch {} };

  const overdue = () => Boolean(pending) && !pending.staging && now() - pending.since >= UPDATE_GRACE_MS;

  /** Reads Buzz's update snapshot. Only a candidate for this plugin counts:
   * its absence is not proof of being current, so the clock is kept. */
  const read = () => {
    let snapshot;
    try { snapshot = updates?.getSnapshot?.(); } catch { return; }
    const candidate = snapshot?.candidates?.find?.((entry) => entry?.id === pluginId);
    if (!candidate) {
      if (pending) { pending = null; hide(); disarmGrace(); onChange(); }
      return;
    }
    const staging = stagingOf(candidate);
    let since;
    if (staging) {
      // Staging keeps no overdue clock, on the device or off it.
      since = pending?.staging && pending.installed === candidate.installedRevision ? pending.since : now();
    } else {
      const seen = readSeen();
      // Out of date since the first update seen for this installed revision: a
      // newer release on top of an ignored one does not restart the clock.
      since = seen && seen.installed === candidate.installedRevision ? seen.since : now();
      if (!seen || seen.installed !== candidate.installedRevision) writeSeen({ installed: candidate.installedRevision, since });
    }
    const changed = !pending || pending.candidate !== candidate.candidateRevision || pending.token !== candidate.token
      || Boolean(pending.staging) !== Boolean(staging) || (staging && pending.installed !== candidate.installedRevision);
    pending = { token: candidate.token, installed: candidate.installedRevision, candidate: candidate.candidateRevision, since, ...(staging ? { staging } : {}) };
    if (changed) onChange();
    armGrace();
    schedule();
  };

  /** When the day runs out while Buzz is open, the notice on screen is
   * replaced by the urgent one, without a restart. Timed in hops of at most an hour, so a laptop
   * asleep past the deadline catches up on its first hop. */
  const disarmGrace = () => { if (graceTimer) { timers.clearTimeout(graceTimer); graceTimer = null; } };
  const armGrace = () => {
    disarmGrace();
    if (stopped || !pending || pending.staging || overdue()) return;
    const wait = pending.since + UPDATE_GRACE_MS - now();
    graceTimer = timers.setTimeout(() => {
      graceTimer = null;
      if (stopped || !pending) return;
      if (!overdue()) return armGrace();
      onChange();
      if (showing) { hide(); schedule(); }
    }, Math.max(0, Math.min(wait, UPDATE_REMIND_MS)));
  };

  /** Opens Buzz's Update review for this plugin; a stale token is refreshed once. */
  const install = async () => {
    if (!pending || typeof updates?.queueUpdates !== "function") return false;
    try {
      if (updates.queueUpdates([pending.token])) return true;
      await updates.refresh?.();
      read();
      return Boolean(pending && updates.queueUpdates([pending.token]));
    } catch { return false; }
  };

  const hide = () => { showing?.abort(); showing = null; };

  const show = () => {
    if (stopped || showing || !pending || typeof notices?.show !== "function") return;
    const late = overdue();
    const controller = new AbortController();
    showing = controller;
    let shown;
    const offered = pending.candidate;
    try {
      shown = notices.show(pending.staging ? stagingNotice(label, pending.staging) : {
        title: `Update ${label}${late ? " now" : ""}`,
        description: `A new version of ${label} is ready. Update now so you and your team work on the same version. It takes a few seconds.`,
        actions: [{ id: "update", label: "Update now", prominent: true }, { id: "later", label: "Later" }],
      }, { signal: controller.signal });
    } catch { showing = null; return; }
    Promise.resolve(shown).then((picked) => {
      if (showing === controller) showing = null;
      if (controller.signal.aborted || stopped) return;
      closedAt = now();
      closedCandidate = offered;
      if (picked === "update") void install();
      schedule();
    }, () => { if (showing === controller) showing = null; });
  };

  /** Shows the notice now when it is due, else when it will be. */
  const schedule = () => {
    if (stopped || !pending) return;
    if (remindTimer) { timers.clearTimeout(remindTimer); remindTimer = null; }
    if (showing) return;
    // A closed staging notice waits for a newer build.
    if (pending.staging && closedAt !== null && closedCandidate === pending.candidate) return;
    const wait = closedAt === null
      ? (deferInitialNotice && !overdue() ? Math.max(0, pending.since + UPDATE_REMIND_MS - now()) : 0)
      : closedAt + (overdue() ? UPDATE_OVERDUE_REMIND_MS : UPDATE_REMIND_MS) - now();
    if (wait <= 0) return show();
    remindTimer = timers.setTimeout(() => { remindTimer = null; show(); }, Math.min(wait, UPDATE_REMIND_MS));
  };

  const check = () => {
    if (stopped) return;
    try { Promise.resolve(updates?.refresh?.()).then(read, () => {}); } catch {}
  };

  let unsubscribe = () => {};
  const start = () => {
    if (!updates) return;
    try { unsubscribe = updates.subscribe?.(read) ?? unsubscribe; } catch {}
    read();
    check();
    checkTimer = timers.setInterval(check, UPDATE_CHECK_MS);
  };

  return {
    start,
    stop() {
      stopped = true;
      hide();
      unsubscribe();
      if (remindTimer) timers.clearTimeout(remindTimer);
      disarmGrace();
      if (checkTimer) timers.clearInterval(checkTimer);
    },
    /** null when current (or unknown); else the update and whether it is
     * overdue, with `staging` ({ changes, more }) for a staging build. */
    status: () => (pending ? { since: pending.since, overdue: overdue(), ...(pending.staging ? { staging: pending.staging } : {}) } : null),
    install,
  };
}
