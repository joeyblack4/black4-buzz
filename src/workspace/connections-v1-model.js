// ---- Black 4 Connections v1: shared additive view-model for Tools, You & Context ----
// Zero React, zero network. Consumes the additive `connectionView`, `setupSpec`,
// `catalogCapabilitySummary`, and `usageByConnection` shapes when present, and falls
// back safely for older servers.

const CONNECTION_V1_SLOTS = new Set(["personal", "business", "black4_staff"]);
const CONNECTION_V1_INTENTS = new Set([
  "open_setup",
  "open_handoff",
  "open_resource_picker",
  "run_verify",
  "open_policy",
  "activate_slot",
  "open_secure_web",
]);

const CONNECTION_V1_ROLES = Object.freeze({
  self: "You",
  business_admin: "A business admin",
  it_global_admin: "Your IT / Microsoft 365 Global Admin",
  it_sharepoint_admin: "Your SharePoint Admin",
  sharepoint_admin: "Your SharePoint Admin",
  folder_owner: "The SharePoint folder owner",
  dba: "Your database administrator",
  black4_staff: "Black 4 staff",
});

const CONNECTION_V1_STANDING_META = Object.freeze({
  ready: { group: "active", tone: "good", label: "Ready" },
  needs_attention: { group: "attention", tone: "attention", label: "Needs attention" },
  paused: { group: "active", tone: "off", label: "Paused" },
  disconnected: { group: "off", tone: "off", label: "Disconnected" },
  archived: { group: "archived", tone: "off", label: "Archived" },
  unknown: { group: "attention", tone: "off", label: "Status unknown" },
});

const CONNECTION_V1_DRAFT_LABELS = Object.freeze({
  verified_drafts: "Supports drafts",
  no_drafts: "No native drafts",
  read_only: "Read only",
  not_applicable: "No native drafts",
  unverified: "Draft support unverified",
});

const CONNECTION_V1_SPEND_LABELS = Object.freeze({
  credits: "Uses credits",
  per_call: "Pay per call",
  compute: "Uses compute",
  unknown: "Pricing unknown",
});

const CONNECTION_V1_EFFECT_MODE_LABELS = Object.freeze({
  allowed: { label: "Allowed", tone: "good" },
  review: { label: "Ask first", tone: "attention" },
  blocked: { label: "Blocked", tone: "attention" },
  unknown: { label: "Unknown", tone: "off" },
  automatic: { label: "Allowed", tone: "good" },
  approval_required: { label: "Ask first", tone: "attention" },
  disabled: { label: "Off", tone: "off" },
});

/** Plain-English label for who can unblock or complete a connection step. */
export function connectionRoleLabel(role) {
  return CONNECTION_V1_ROLES[role] ?? "An administrator";
}

/** Optional backend explanation (`{ code, reason, responsibleRole, nextStep }`), normalized for on-demand display. */
export function connectionExplanation(raw) {
  if (!raw || typeof raw !== "object") return null;
  const reason = String(raw.reason ?? "").trim();
  const nextStep = String(raw.nextStep ?? "").trim() || null;
  if (!reason && !nextStep) return null;
  return {
    code: typeof raw.code === "string" ? raw.code : null,
    reason: reason || nextStep,
    responsibleRole: raw.responsibleRole ?? null,
    responsibleRoleLabel: raw.responsibleRole ? connectionRoleLabel(raw.responsibleRole) : null,
    nextStep,
  };
}

export function connectionFundingExplanation(view) {
  return connectionExplanation(view?.fundingExplanation);
}

/** Whether a record is a Black 4 staff-only slot, preferring server `connectionView.slot`. */
export function connectionSlot(record) {
  const viewSlot = record?.connectionView?.slot ?? record?.slot;
  if (CONNECTION_V1_SLOTS.has(viewSlot)) return viewSlot;
  if (record?.staffOnly === true || record?.fundingOwner === "black4") return "black4_staff";
  if (/^connection-staff:/.test(String(record?.id ?? ""))) return "black4_staff";
  return "business";
}

/** True when a connection belongs to Black 4 staff rather than a customer business slot. */
export function isStaffSlotConnection(record) {
  return connectionSlot(record) === "black4_staff";
}

/** Standing badge and list bucket for a connection, preferring authoritative `connectionView.standing`. */
export function connectionStanding(record) {
  const view = record?.connectionView ?? (record?.version === 1 && record?.standing ? record : null);
  if (view?.standing && Object.hasOwn(CONNECTION_V1_STANDING_META, view.standing)) {
    const meta = CONNECTION_V1_STANDING_META[view.standing];
    return {
      standing: view.standing,
      reason: view.standingReason ?? view.reason ?? null,
      group: meta.group,
      tone: meta.tone,
      label: view.standing === "ready" && record?.access ? toolsAccessWords(record.access) : meta.label,
      authoritative: true,
    };
  }
  if (record?.status === "archived") {
    return { standing: "archived", reason: null, group: "archived", tone: "off", label: "Archived", authoritative: false };
  }
  if (record?.status === "disconnected") {
    return { standing: "disconnected", reason: null, group: "off", tone: "off", label: "Disconnected", authoritative: false };
  }
  if (record?.authFailure || record?.status !== "active") {
    return { standing: "needs_attention", reason: null, group: "attention", tone: "attention", label: "Needs reconnect", authoritative: false };
  }
  if (record?.access && !record.access.reads && !record.access.writes) {
    return { standing: "paused", reason: null, group: "active", tone: "off", label: "Paused", authoritative: false };
  }
  return {
    standing: "ready",
    reason: null,
    group: "active",
    tone: record?.access?.writes ? "good" : record?.access?.reads ? "moving" : "good",
    label: record?.access ? toolsAccessWords(record.access) : "Connected",
    authoritative: false,
  };
}

/** Plain-English status detail for a connection, preferring server `connectionView.reasonMessage`. */
export function connectionSummaryLine(record) {
  const view = record?.connectionView ?? (record?.version === 1 && record?.standing ? record : null);
  const message = String(view?.reasonMessage ?? "").trim();
  if (message) return message;
  const headline = String(view?.nextAction?.handoff?.plainHeadline ?? "").trim();
  if (headline) return headline;
  return null;
}

/**
 * Frozen 7-kind intent resolver for `connectionView.nextAction`.
 * Treats `intent` strictly as navigation/UI routing only; unknown kinds fail closed to `open_secure_web`.
 */
export function connectionNextIntent(view) {
  const next = view?.nextAction ?? null;
  if (!next || typeof next !== "object") return null;
  const rawKind = next.intent?.kind;
  const known = typeof rawKind === "string" && CONNECTION_V1_INTENTS.has(rawKind);
  const kind = known ? rawKind : "open_secure_web";
  return {
    kind,
    isFallback: !known,
    label: String(next.label ?? "").trim() || (known ? "Continue" : "Open in Black 4 web"),
    responsibleRole: next.responsibleRole ?? null,
    responsibleRoleLabel: connectionRoleLabel(next.responsibleRole),
    handoff: next.handoff ?? null,
  };
}

/** Structured IT handoff view-model from `nextAction.handoff` or `resumableSetup.handoff`: what this connection needs now.
 * `setupSpec.setupGuide.handoff` is general advice that comes with every connection, working or not, so it counts only before anyone has connected it. */
export function connectionHandoff(view) {
  const raw = view?.nextAction?.handoff ?? view?.resumableSetup?.handoff ?? (view?.standing === "disconnected" ? view.setupSpec?.setupGuide?.handoff : null) ?? null;
  if (!raw || typeof raw !== "object") return null;
  const steps = Array.isArray(raw.adminSteps) ? raw.adminSteps.map((s) => String(s ?? "").trim()).filter(Boolean) : [];
  const headline = String(raw.plainHeadline ?? "").trim();
  const explanation = String(raw.plainExplanation ?? "").trim();
  const forwardableMessage = String(raw.forwardableMessage ?? "").trim();
  if (!headline && !explanation && !forwardableMessage) return null;
  return {
    responsibleRole: raw.responsibleRole ?? view?.nextAction?.responsibleRole ?? null,
    whoCanHelp: connectionRoleLabel(raw.responsibleRole ?? view?.nextAction?.responsibleRole),
    failedStage: raw.failedStage ?? null,
    headline: headline || "Help needed from your IT team",
    explanation,
    forwardableMessage,
    adminSteps: steps,
    requestedAccess: raw.requestedAccess ? String(raw.requestedAccess).trim() : null,
    technicalDetails: raw.technicalDetails ?? null,
    savedTarget: view?.resumableSetup?.savedTarget ?? null,
    chosenMethod: view?.resumableSetup?.chosenMethod ?? null,
    expiresAt: view?.resumableSetup?.expiresAt ?? null,
  };
}

/** Fallback plain-English IT message for personal Microsoft 365 consent on older servers without `connectionView`. */
export function youMicrosoftHandoffMessage(approval, email) {
  const who = String(email ?? "").trim();
  const accountLine = who ? ` for ${who}` : "";
  return `Hi IT team — I'm trying to connect my Microsoft 365 account${accountLine} to Black 4 (read-only by default so I can use Outlook, Calendar, and OneDrive). Microsoft says an admin needs to approve the app first. Could you review and approve the Black 4 app for our Microsoft 365 tenant, then let me know when I can sign in again?`;
}

/** 5-bucket effect summary from `connectionView.allowedEffects` — never hides destructive or paid actions. */
export function connectionEffectsSummary(record) {
  const effects = record?.connectionView?.allowedEffects ?? (record?.version === 1 ? record?.allowedEffects : null);
  if (!effects || typeof effects !== "object") return null;
  const norm = (list) => (Array.isArray(list) ? list : []).filter((item) => item && typeof item === "object").map((item) => {
    const modeMeta = CONNECTION_V1_EFFECT_MODE_LABELS[item.mode] ?? { label: String(item.mode ?? "Unknown"), tone: "off" };
    return {
      id: item.id,
      label: String(item.label ?? item.id ?? "Action"),
      kind: item.kind ?? null,
      target: item.target ?? null,
      mode: item.mode ?? "unknown",
      modeLabel: modeMeta.label,
      modeTone: item.destructive && (item.mode === "allowed" || item.mode === "automatic") ? "attention" : modeMeta.tone,
      switchable: item.switchable === true,
      destructive: item.destructive === true,
      lockedReason: item.lockedReason ?? null,
      lockedMessage: item.lockedMessage ?? null,
      verifiedState: item.verifiedState ?? "unverified",
      expectedUpdatedAt: item.expectedUpdatedAt ?? null,
      spendWarning: item.spendWarning ?? null,
      payer: item.payer ?? null,
      explanation: connectionExplanation(item.explanation),
    };
  });
  const read = norm(effects.read);
  const nativeDrafts = norm(effects.nativeDrafts);
  const directOrPaidActions = norm(effects.directOrPaidActions);
  const reviewGatedActions = norm(effects.reviewGatedActions);
  const destructiveActions = norm(effects.destructiveActions);
  const all = [...read, ...nativeDrafts, ...directOrPaidActions, ...reviewGatedActions, ...destructiveActions];
  if (!all.length) return null;
  const unverifiedCount = all.filter((item) => item.verifiedState !== "verified").length;
  return {
    buckets: [
      { key: "read", title: "Read", items: read },
      { key: "nativeDrafts", title: "Native drafts", items: nativeDrafts },
      { key: "directOrPaidActions", title: "Direct or paid actions", items: directOrPaidActions },
      { key: "reviewGatedActions", title: "Review-gated actions", items: reviewGatedActions },
      { key: "destructiveActions", title: "Destructive actions", items: destructiveActions },
    ].filter((b) => b.items.length > 0),
    counts: {
      read: read.length,
      nativeDrafts: nativeDrafts.length,
      directOrPaidActions: directOrPaidActions.length,
      reviewGatedActions: reviewGatedActions.length,
      destructiveActions: destructiveActions.length,
      unverified: unverifiedCount,
    },
    hasDestructive: destructiveActions.length > 0,
    hasDirectOrPaid: directOrPaidActions.length > 0,
    hasUnverified: unverifiedCount > 0,
  };
}

/** Format micro-USD as plain dollars; null/non-finite stays null (never "$0.00"). */
export function connectionFormatUsdMicro(micro) {
  if (typeof micro !== "number" || !Number.isFinite(micro)) return null;
  const dollars = micro / 1_000_000;
  return dollars > 0 && dollars < 0.01 ? "<$0.01" : `$${dollars.toFixed(2)}`;
}

/** Honest usage and spend summary: unknown/pending costs are never rendered as $0. */
export function connectionUsageSummary(usage) {
  if (!usage || typeof usage !== "object") return null;
  const coverage = usage.coverage ?? "unknown";
  const confirmed = connectionFormatUsdMicro(usage.confirmedUsdMicro);
  const total = connectionFormatUsdMicro(usage.totalUsdMicro);
  const activity = [
    typeof usage.calls === "number" ? `${usage.calls} ${usage.calls === 1 ? "call" : "calls"}` : null,
    typeof usage.otherReceipts === "number" && usage.otherReceipts > 0 ? `${usage.otherReceipts} other ${usage.otherReceipts === 1 ? "receipt" : "receipts"}` : null,
    typeof usage.units === "number" ? `${usage.units}${usage.unit ? ` ${usage.unit}` : ""}` : null,
  ].filter(Boolean).join(" · ");
  let spendText;
  let tone = "off";
  if (coverage === "complete" && (total || confirmed)) {
    spendText = `${total ?? confirmed} total`;
    tone = "good";
  } else if (coverage === "partial" && confirmed) {
    spendText = `${confirmed} confirmed (partial — other spend pending or unpriced)`;
    tone = "attention";
  } else if (coverage === "pending") {
    spendText = "Cost pending";
    tone = "moving";
  } else {
    spendText = "Spend unknown";
    tone = "off";
  }
  return {
    payer: usage.payer ? String(usage.payer) : "Payer unknown",
    period: usage.period ? String(usage.period) : null,
    activity: activity || null,
    coverage,
    confirmedText: confirmed,
    totalText: total,
    spendText,
    tone,
    explanation: connectionExplanation(usage.explanation),
  };
}

/** Honest disconnect guard warnings from `connectionView.disconnectEffects`. */
export function connectionDisconnectGuard(view) {
  const fx = view?.disconnectEffects ?? null;
  if (!fx || typeof fx !== "object") return null;
  const warnings = [];
  const stops = Array.isArray(fx.stopsDependencies) ? fx.stopsDependencies.filter(Boolean) : [];
  if (stops.length) warnings.push(`Stops: ${stops.join(", ")}.`);
  if (fx.dependencyCoverage === "unknown") {
    warnings.push("Other jobs or automations may also depend on this connection.");
  } else if (fx.dependencyCoverage === "partial") {
    warnings.push("Only some dependent jobs could be checked.");
  }
  if (fx.retainsProviderGrant === true) {
    warnings.push("The provider's own app permission stays active until you revoke it there.");
  } else if (fx.retainsProviderGrant === null) {
    warnings.push("Provider app permission may remain until revoked in the provider.");
  }
  if (fx.retainsLoadedData === true) {
    warnings.push("Data already loaded into Black 4 stays until removed separately.");
  }
  if (fx.cleanupState === "pending" || fx.cleanupState === "failed") {
    warnings.push("A previous removal still needs cleanup in Black 4.");
  }
  if (fx.widensInheritedAccess === true) {
    const parent = fx.wideningDetail?.parentLabel;
    const audience = fx.wideningDetail?.parentAudience;
    warnings.push(parent
      ? `Warning: disconnecting this may widen inherited access via ${parent}${audience ? ` (${audience})` : ""}.`
      : "Warning: disconnecting this may widen inherited access for other users or agents.");
  }
  return {
    warnings,
    widensInheritedAccess: fx.widensInheritedAccess === true,
    wideningDetail: fx.wideningDetail ?? null,
    cleanupState: fx.cleanupState ?? "none",
    explanation: connectionExplanation(fx.explanation),
  };
}

/** Pre-connect capability badges and setup capacity from catalog `catalogCapabilitySummary` & `setupSpec`. */
export function catalogEntryCapabilities(entry) {
  const summary = entry?.catalogCapabilitySummary ?? null;
  const spec = entry?.setupSpec ?? null;
  const draftStatus = summary?.draftStatus ?? null;
  const spendModel = summary?.spendModel ?? null;
  const capacityKind = spec?.capacity?.kind ?? null;
  return {
    draftStatus,
    draftLabel: draftStatus ? (CONNECTION_V1_DRAFT_LABELS[draftStatus] ?? null) : null,
    spendModel,
    spendLabel: spendModel ? (CONNECTION_V1_SPEND_LABELS[spendModel] ?? null) : null,
    plainSummary: summary?.plainSummary ?? null,
    publishBoundary: summary?.publishBoundary ?? null,
    draftExplanation: connectionExplanation(summary?.draftExplanation),
    spendExplanation: connectionExplanation(summary?.spendExplanation),
    guideExplanation: connectionExplanation(spec?.setupGuide?.explanation),
    capacityKind,
    modes: Array.isArray(spec?.modes) ? spec.modes : [],
    supportsMultiInstance: capacityKind === "multi_account" || capacityKind === "multi_site",
    supportsStaffSignIn: entry?.supportsStaffSignIn === true,
  };
}
