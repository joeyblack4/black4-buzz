// ---- Black 4 Context Source: where context lives (Black 4 or SharePoint) ----
// Zero React, zero network. Platform Control enforces permissions on every call;
// this model derives plain-language standing, step states and copy from
// get_context_source, connect_context_sharepoint and sync_context_source.

const CONTEXT_SOURCE_MICROSOFT = "microsoft.drives";

const CONTEXT_SOURCE_STEP_WORDS = Object.freeze({
  done: "Done",
  todo: "To do",
  failed: "Failed",
  unknown: "Not confirmed",
  ready: "Link ready",
  waiting: "Awaiting approval",
});

function contextSourcePlural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

function contextSourceAgo(iso, now = Date.now()) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const minutes = Math.max(0, Math.round((now - ts) / 60_000));
  if (minutes < 2) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function contextSourceWhen(iso) {
  if (!iso) return "Never";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "Never";
  try {
    return new Date(ts).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return new Date(ts).toISOString();
  }
}

function contextSourceSiteName(siteUrl) {
  try {
    return new URL(siteUrl).pathname.split("/").filter(Boolean).at(-1) ?? siteUrl;
  } catch {
    return String(siteUrl ?? "");
  }
}

/** Who may view, sync, or connect SharePoint for this business. */
function contextSourcePermissions(account, businessId) {
  if (typeof workspaceCan === "function") {
    const has = (permission) => workspaceCan(account, businessId, permission);
    return {
      view: typeof hasServerScreens === "function" && hasServerScreens(account)
        ? workspaceCanSee(account, businessId, "context")
        : true,
      connect: has("business:manage"),
      sync: has("context:edit"),
    };
  }
  if (account?.kind === "staff") return { view: true, connect: true, sync: true };
  const row = Array.isArray(account?.businesses)
    ? account.businesses.find((b) => b?.businessId === businessId)
    : null;
  const held = Array.isArray(row?.permissions) ? row.permissions : [];
  const has = (permission) => row?.admin === true || held.includes(permission);
  return {
    view: true,
    connect: has("business:manage"),
    sync: has("context:edit"),
  };
}

/** Failure message when SharePoint sync failed or its change subscription expired. */
function contextSourceFailure(source, now = Date.now()) {
  const m = source?.microsoft;
  if (!m) return null;
  if (m.lastError) {
    const when = m.lastErrorAt ? ` ${contextSourceAgo(m.lastErrorAt, now)}` : "";
    return `The last sync failed${when}: ${m.lastError}`;
  }
  if (m.subscription?.status === "expired") {
    return "SharePoint stopped telling Black 4 about changes: the subscription expired and was not renewed. Changes are still read once a day.";
  }
  return null;
}

/** Plain-language summary of where Context lives and how it stands. */
function contextSourceStanding(source, { loading = false, error = null, now = Date.now() } = {}) {
  if (!source && loading) {
    return { where: "unknown", title: "Not known yet", detail: "Reading…", word: "Reading", tone: "idle", failure: null };
  }
  if (!source && error) {
    return { where: "unknown", title: "Not known yet", detail: error, word: "Unknown", tone: "idle", failure: null };
  }
  if (!source) {
    return { where: "black4", title: "Black 4", detail: "Your context is kept in Black 4. Connect SharePoint to keep working in Word, Excel and PowerPoint.", word: "Default", tone: "idle", failure: null };
  }
  if (source.provider !== CONTEXT_SOURCE_MICROSOFT || !source.microsoft) {
    const sw = source.switch;
    if (sw?.state === "awaiting_decision") {
      return { where: "black4", title: "Black 4", detail: `Moving the context into ${sw.folderPath} waits for an administrator's approval.`, word: "Awaiting approval", tone: "idle", failure: null };
    }
    if (sw?.state === "blocked") {
      return { where: "black4", title: "Black 4", detail: `Moving the context into ${sw.folderPath} stopped.`, word: "Switch stopped", tone: "bad", failure: sw.note ?? "The approved switch stopped before it finished." };
    }
    if (sw?.state === "approved" || sw?.state === "in_progress") {
      return { where: "black4", title: "Black 4", detail: `Approved: the context is moving into ${sw.folderPath}.`, word: "Switching", tone: "idle", failure: null };
    }
    return { where: "black4", title: "Black 4", detail: "Your context is kept in Black 4. Connect SharePoint to keep working in Word, Excel and PowerPoint.", word: "Default", tone: "idle", failure: null };
  }
  const m = source.microsoft;
  const failure = contextSourceFailure(source, now);
  const folder = `${contextSourceSiteName(m.siteUrl)} · ${m.folderPath || "the site's library"}`;
  if (failure) {
    return { where: "sharepoint", title: "Microsoft SharePoint", detail: folder, word: m.lastError ? "Sync failed" : "Subscription expired", tone: "bad", failure };
  }
  if (m.lastSyncedAt) {
    return { where: "sharepoint", title: "Microsoft SharePoint", detail: `${folder} · synced ${contextSourceAgo(m.lastSyncedAt, now)}`, word: "Synced", tone: "ok", failure: null };
  }
  return { where: "sharepoint", title: "Microsoft SharePoint", detail: `${folder} · not synced yet`, word: "Connecting", tone: "idle", failure: null };
}

/** A run's counts in one line, or empty string when nothing was counted. */
function contextSourceCountsWords(counts) {
  const c = counts && typeof counts === "object" ? counts : {};
  return [
    c.created ? `${contextSourcePlural(c.created, "document")} read in` : "",
    c.updated ? `${c.updated} updated` : "",
    c.archived ? `${c.archived} archived` : "",
    c.unchanged ? `${c.unchanged} unchanged` : "",
    c.refused ? `${c.refused} refused` : "",
    c.failed ? `${c.failed} failed` : "",
  ].filter(Boolean).join(", ");
}

/** A sync's outcome in one plain line. */
function contextSourceSyncWords(result) {
  if (!result) return "";
  const parts = contextSourceCountsWords(result.counts);
  const head = result.state === "failed"
    ? `Sync failed: ${result.errors?.[0] ?? "no reason given"}`
    : result.state === "partial"
      ? "Synced part of the folder; the rest follows next pass"
      : "Synced";
  return parts ? `${head}: ${parts}.` : `${head}.`;
}

/** Change-notification subscription wording. */
function contextSourceSubscriptionWords(subscription) {
  switch (subscription?.status) {
    case "active": return `SharePoint tells Black 4 about changes (until ${contextSourceWhen(subscription.expiresAt)})`;
    case "expiring": return `SharePoint tells Black 4 about changes; renews soon (${contextSourceWhen(subscription.expiresAt)})`;
    case "expired": return "Subscription expired; read once a day until it is renewed";
    case "none": return "Read once a day; the next pass subscribes to changes";
    default: return "Read once a day (this server takes no change notifications)";
  }
}

/** Each of the 4 setup steps from get_context_source plus live interactive step progress. */
function contextSourceStepStates(source, live = {}) {
  const steps = Array.isArray(source?.steps) ? source.steps : [];
  const of = (id) => steps.find((step) => step?.step === id)?.state ?? "todo";
  const base = {
    consent: of("consent"),
    grant: of("grant"),
    folder: of("folder"),
    sync: source?.microsoft?.lastError ? "failed" : of("sync"),
  };
  const current = live.current ?? null;
  const proven = current?.step === "folder" || current?.step === "connected";
  const connected = live.connected ?? null;
  const review = live.review ?? null;
  return {
    consent: base.consent === "done" || proven ? "done" : live.approveError ? "failed" : live.consent ? "ready" : base.consent,
    grant: proven ? "done" : live.checkError ? "failed" : base.grant,
    folder: connected?.step === "connected" || review ? "done" : live.connectError ? "failed" : base.folder,
    sync: connected?.connected
      ? (connected.connected.sync?.state === "failed" ? "failed" : "done")
      : review
        ? (review.state === "blocked" ? "failed" : "waiting")
        : base.sync,
  };
}

/** Plain status copy for a switch Review (when a business already has documents). */
function contextSourceSwitchSummary(review, folder) {
  if (!review) return null;
  const target = folder || review.folderPath || "the folder";
  const receipt = review.receipt ?? null;
  const note = receipt?.note ?? review.note ?? null;
  if (review.state === "blocked") {
    return { tone: "bad", title: "Approved switch stopped", text: note ?? "See the Review for what stopped.", reviewUrl: review.reviewUrl ?? null, assetId: review.assetId ?? null };
  }
  if (review.state === "completed") {
    return { tone: "ok", title: "Approved and done", text: note ?? `Context moved into ${target}.`, reviewUrl: review.reviewUrl ?? null, assetId: review.assetId ?? null };
  }
  if (review.state === "approved" || review.state === "in_progress") {
    return { tone: "idle", title: "Moving documents", text: `Approved; the documents are moving into ${target} now.${note ? ` ${note}` : ""}`, reviewUrl: review.reviewUrl ?? null, assetId: review.assetId ?? null };
  }
  if (review.state === "rejected" || review.state === "changes_requested") {
    return { tone: "idle", title: review.state === "rejected" ? "Review rejected" : "Changes requested", text: `The Review was ${review.state === "rejected" ? "rejected" : "sent back for changes"}; connect again to send a new one.`, reviewUrl: review.reviewUrl ?? null, assetId: review.assetId ?? null };
  }
  const stays = review.stays ? `; ${review.stays} internal ${review.stays === 1 ? "document stays" : "documents stay"} in Black 4` : "";
  return {
    tone: "idle",
    title: "Sent for approval",
    text: `${review.documents} ${review.documents === 1 ? "document moves" : "documents move"} into ${target} once an administrator of the business or Black 4 staff approves it${stays}. Nothing is written before that.`,
    reviewUrl: review.reviewUrl ?? null,
    assetId: review.assetId ?? null,
  };
}
