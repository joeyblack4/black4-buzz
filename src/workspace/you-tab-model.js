// ---- Black 4 You: the signed-in person, their agents and keys, in plain words ----
// Zero React, zero network. Everything here is the person's own; Platform Control
// decides what they may read or change.

const youSame = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** The person's role at one business, as Black 4 names it. It is read from what they may do, which is all a sign-in says. */
export function youRole(business) {
  const held = Array.isArray(business?.permissions) ? business.permissions : [];
  if (business?.admin) return "Admin";
  if (held.includes("reviews:approve")) return "Reviewer";
  return held.includes("reviews:approve-own") ? "Teammate" : "Viewer";
}

/** The businesses a person works at, the one this screen is on first. Staff have every business, so there is no list. */
export function youBusinesses(me, businessId) {
  return (Array.isArray(me?.businesses) ? me.businesses : []).filter((b) => b?.businessId)
    .map((b) => ({ id: b.businessId, name: b.name || "Business", role: youRole(b), jobTitle: b.jobTitle || null, here: b.businessId === businessId }))
    .sort((a, b) => Number(b.here) - Number(a.here) || a.name.localeCompare(b.name));
}

export const youShortKey = (key) => `${String(key ?? "").slice(0, 8)}…${String(key ?? "").slice(-4)}`;

/** Where an agent works. Staff only have this business's name here, so the rest are counted, never left out. */
function youPlaces(ids, names) {
  const more = (Array.isArray(ids) ? ids.length : 0) - names.length;
  if (more <= 0) return names.join(", ") || null;
  return names.length ? `${names.join(", ")} and ${more} more` : toolsPlural(more, "business", "businesses");
}
const youStatusLine = (status) => status.id === "waiting" ? "Until you accept, it keeps working as it did before." : status.more ?? status.detail;

/** The agents that work for this person, with what they say about themselves: asking, working, then stopped. */
export function youAgents(bindings, { email, businesses = [], nameOf = () => null } = {}) {
  const places = businesses.map((b) => ({ id: b.businessId ?? b.id, name: b.name }));
  const groups = { asking: [], working: [], stopped: [] };
  for (const binding of Array.isArray(bindings) ? bindings : []) {
    if (!binding?.agentKey || binding.worksFor === "team" || !youSame(binding.principal?.email, email)) continue;
    const view = bindingView(binding, { businesses: places, viewerEmail: email, people: [] });
    const asking = binding.worksFor === "person" && binding.delegated && !binding.acceptedAt && !binding.revokedAt;
    groups[binding.revokedAt ? "stopped" : asking ? "asking" : "working"].push({
      key: binding.agentKey, binding, asking, name: nameOf(binding.agentKey) || binding.label || `Agent ${youShortKey(binding.agentKey)}`,
      stopped: !!binding.revokedAt, where: youPlaces(binding.businessIds, view.worksFor.places),
      setUp: binding.delegated ? `Set up for you by ${binding.builtByName || "an admin"}` : "Set up by you",
      statusLine: youStatusLine(view.status), state: { waiting: "Waiting for you", later: "Not in effect yet", revoked: "Stopped" }[view.status.id] ?? view.status.label, canUse: view.canUse.line, items: view.canUse.items, personal: binding.worksFor === "person" && !binding.revokedAt ? binding.personalAccess ?? null : null });
  }
  for (const list of Object.values(groups)) list.sort((a, b) => a.name.localeCompare(b.name));
  return groups;
}

/** The Buzz keys linked to this person, this computer's own first, with the agents that have signed in with each. */
export function youKeys(links, { viewer = null, nameOf = () => null } = {}) {
  return (Array.isArray(links) ? links : []).filter((link) => link?.linkId && !link.revokedAt).map((link) => ({
    id: link.linkId, key: link.ownerKey, here: youSame(link.ownerKey, viewer), name: link.label || "Buzz account", linkedAt: link.linkedAt, lastUsedAt: link.lastUsedAt,
    agents: (Array.isArray(link.agents) ? link.agents : []).map((agent) => ({ key: agent.agentKey, name: nameOf(agent.agentKey) || agent.agentLabel || `Agent ${youShortKey(agent.agentKey)}`,
      lastUsedAt: agent.lastUsedAt, blocked: !!agent.blocked })).sort((a, b) => Number(a.blocked) - Number(b.blocked) || String(b.lastUsedAt ?? "").localeCompare(String(a.lastUsedAt ?? ""))),
  })).sort((a, b) => Number(b.here) - Number(a.here) || String(b.lastUsedAt ?? "").localeCompare(String(a.lastUsedAt ?? "")));
}

/** The Google tools a person picks before signing in, as Black 4 names them. Docs, Sheets and Slides are files in Drive. */
export const YOU_GOOGLE_TOOLS = Object.freeze([
  { id: "gmail", label: "Gmail", what: "Read, draft and send your email", services: ["gmail"] },
  { id: "calendar", label: "Calendar", what: "See and book your events", services: ["calendar"] },
  { id: "drive", label: "Drive", what: "Your files, with Docs, Sheets and Slides", services: ["drive", "docs", "sheets", "slides"] },
]);
/** Each Google tool as the person left it: on, refused on Google's page, or never picked. Null before Black 4 says. */
export function youGoogleTools(serviceAccess) {
  if (!Array.isArray(serviceAccess) || !serviceAccess.length) return null;
  return YOU_GOOGLE_TOOLS.map((tool) => {
    const rows = serviceAccess.filter((service) => tool.services.includes(service.name)), asked = rows.filter((service) => service.asked);
    const missing = asked.filter((service) => !service.granted);
    return { ...tool, picked: asked.length > 0, on: asked.length > missing.length, missing: missing.map((service) => service.label) };
  });
}

/** Google's preview comes as light Markdown. Here it is its lines in plain words: no bold, no links to press. */
const youPlainLines = (text) => String(text ?? "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\\([\\`*_{}[\]()#+.!|<>-])/g, "$1")
  .split(/\r?\n/).map((line) => line.trim().replace(/^#+\s+/, "").replace(/^[-*]\s+/, "• ")).filter(Boolean);
/** Google's question with its own words and choices. A change leads with "once"; a read, which would ask again every time,
 * with the answer that lasts, and "once" beside it. Black 4 sends the choices in that order. Null without a way to say no. */
function youQuestion(ask, reads) {
  if (!Array.isArray(ask?.choices)) return null;
  const choices = ask.choices.filter((choice) => choice?.value && choice.label), [lead, ...others] = choices.filter((choice) => choice.allows), no = choices.find((choice) => !choice.allows);
  const beside = reads ? others.filter((choice) => choice.value === "ALLOW_ONCE") : [];
  return lead && no ? { lines: youPlainLines(ask.message), question: ask.question || "Allow this?", lead, beside, more: others.filter((choice) => !beside.includes(choice)), no, reads } : null;
}
/** Human countdown for a Google ask's `expiresAt` timestamp. */
export function youAskExpiryLabel(expiresAt, nowMs = Date.now()) {
  if (!expiresAt) return null;
  const end = Date.parse(expiresAt);
  if (!Number.isFinite(end)) return null;
  const mins = Math.round((end - nowMs) / 60_000);
  if (mins <= 0) return "Expired";
  if (mins < 60) return `Expires in ${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `Expires in ${hrs}h`;
  return `Expires in ${Math.round(hrs / 24)}d`;
}
/** What Google asks the person about before an agent does it. */
export function youAsks(profile) {
  return (Array.isArray(profile?.googleAsks) ? profile.googleAsks : []).filter((ask) => ask?.id && ask.app && ask.wants)
    .map((ask) => {
      const question = youQuestion(ask, ask.change === false);
      return question && {
        ...question,
        id: ask.id,
        title: `${ask.app} wants to ${ask.wants}`,
        service: typeof ask.service === "string" ? ask.service : null,
        tool: typeof ask.tool === "string" ? ask.tool : null,
        change: typeof ask.change === "boolean" ? ask.change : null,
        askedAt: typeof ask.askedAt === "string" ? ask.askedAt : null,
        expiresAt: typeof ask.expiresAt === "string" ? ask.expiresAt : null,
      };
    }).filter(Boolean);
}
/** The last step of a company Google sign-in, while it is still ahead: the questions about reading, answered now rather than one by one later. */
export function youLastStep(profile) {
  const step = profile?.googleReading;
  return step?.due === true && typeof step.domain === "string" && step.domain ? { domain: step.domain, forAdmin: typeof step.forAdmin === "string" ? step.forAdmin : "" } : null;
}

const YOU_ACCOUNTS = Object.freeze([
  {
    provider: "google",
    label: "Google",
    what: "Gmail, Calendar, Drive, Docs, Sheets and Slides",
    providerPermission: "For you only. This doesn't connect your company's Google. Black 4 only reads until you turn changes on here, even though Google's page asks for both.",
  },
  {
    provider: "microsoft",
    label: "Microsoft 365",
    what: "Outlook mail, Calendar and OneDrive",
    providerPermission: "For you only — does not connect company SharePoint. Microsoft asks for read-only permissions first, and only asks for edit and send permissions if you turn changes on here.",
  },
]);
/** The person's own accounts, connected or not. `unfinished` is a sign-in they started and never came back from.
 * Consumes additive `profile.connectionViews.google` / `.microsoft` when present (including when disconnected). */
export function youAccounts(profile) {
  const of = (list, provider) => (Array.isArray(list) ? list : []).find((c) => (c?.provider ?? c) === provider) ?? null;
  const views = profile?.connectionViews && typeof profile.connectionViews === "object" ? profile.connectionViews : null;
  return YOU_ACCOUNTS.map((account) => {
    const held = of(profile?.connections, account.provider), unfinished = of(profile?.pendingConnections, account.provider);
    const connectionView = views?.[account.provider] ?? null;
    const standing = connectionView?.standing ?? null;
    const standingReason = connectionView?.standingReason ?? null;
    const partialConsent = standingReason === "partial_consent";
    // Signed in before Google's rules for AI agents changed: it works until February 1, 2027, then needs the new sign-in.
    const earlier = standingReason === "google_sign_in_again";
    const serviceAccess = Array.isArray(connectionView?.serviceAccess)
      ? connectionView.serviceAccess
          .filter((s) => s && typeof s.name === "string" && typeof s.label === "string")
          .map((s) => ({ name: s.name, label: s.label, granted: s.granted === true, asked: s.asked !== false }))
      : null;
    const status = partialConsent ? "partial"
      : standing === "needs_attention" ? "attention"
      : standing === "ready" || standing === "paused" ? "active"
      : !held ? "none" : held.needsReconnect ? "attention" : "active";
    return {
      ...account,
      email: held?.email ?? connectionView?.account ?? null,
      status,
      standingReason,
      partialConsent,
      earlier,
      serviceAccess,
      tools: account.provider === "google" ? youGoogleTools(serviceAccess) : null,
      writes: !!held?.writesEnabled,
      canWrite: !!held?.writeScopesGranted,
      verifiedAt: typeof held?.verifiedAt === "string" ? held.verifiedAt : null,
      access: held ? (held.writesEnabled ? "Read and edit" : "Read only") : (standing === "ready" ? "Connected" : null),
      unfinished: unfinished ? { id: unfinished.id, email: unfinished.email, requestWrites: !!unfinished.requestWrites, googleTools: Array.isArray(unfinished.googleTools) ? unfinished.googleTools : null } : null,
      leftover: !!of(profile?.pendingCleanupProviders, account.provider),
      lastStep: account.provider === "google" && ["active", "partial"].includes(status) ? youLastStep(profile) : null,
      googleReadingAnsweredAt: account.provider === "google" && typeof profile?.googleReading?.answeredAt === "string" ? profile.googleReading.answeredAt : null,
      approval: account.provider === "microsoft" ? profile?.microsoftAdminConsent ?? null : null,
      connectionView,
      reasonMessage: connectionView?.reasonMessage ?? null,
      handoff: typeof connectionHandoff === "function" ? connectionHandoff(connectionView) : null,
    };
  });
}

const YOU_APP_STATE = Object.freeze({ pending: "Waiting for you", allowed: "Allowed", revoked: "Turned off" });
/** The AI apps Black 4 says how to set up, or null from a server that doesn't yet. A link that isn't a web page is never offered. */
export function youSetups(profile) {
  const given = profile?.aiApps, text = (value) => typeof value === "string" && !!value.trim();
  if (!text(given?.address) || !text(given?.firstMessage) || !Array.isArray(given.apps)) return null;
  const apps = given.apps.filter((app) => text(app?.id) && text(app.name) && Array.isArray(app.steps) && app.steps.length && app.steps.every((step) => text(step?.text)))
    .map((app) => ({ ...app, open: /^https:\/\//.test(app.open?.href ?? "") && text(app.open.label) ? app.open : null, notes: Array.isArray(app.notes) ? app.notes.filter(text) : [] }));
  return apps.length ? { address: given.address, firstMessage: given.firstMessage, apps } : null;
}

/** The AI apps and agents that have asked for the person's own accounts, the ones waiting first. */
export function youApps(profile, nameOf = () => null) {
  const order = ["pending", "allowed", "revoked"];
  return (Array.isArray(profile?.apps) ? profile.apps : []).filter((app) => app?.clientId && order.includes(app.state)).map((app) => {
    const agent = /^nostr:([0-9a-f]{64})$/i.exec(app.clientId)?.[1] ?? null;
    return { id: app.clientId, agent, name: (agent && nameOf(agent)) || app.label || "AI app", state: app.state, words: YOU_APP_STATE[app.state], askedAt: app.requestedAt,
      // Only an agent someone else set up has this second yes, and only once the person allowed it at all.
      scheduled: app.state === "allowed" && typeof app.scheduled === "boolean" ? app.scheduled : null };
  }).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name));
}
export const youAppOfAgent = (key) => `nostr:${key}`;

/** The job titles a person can edit: the one used everywhere, then each business's own when they work at several. */
export function youTitles(profile) {
  const places = Array.isArray(profile?.businessJobTitles) ? profile.businessJobTitles : [];
  const usual = { businessId: null, name: places.length > 1 ? "Everywhere" : null, title: profile?.jobTitle ?? "", own: true };
  return places.length > 1 ? [usual, ...places.map((p) => ({ businessId: p.businessId, name: p.businessName, title: p.override ? p.jobTitle ?? "" : "", own: !!p.override }))] : [usual];
}
export const youEmailOk = (text) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(String(text ?? "").trim());

/** A failed call as one sentence a person can act on. */
export function youProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "agent_binding_changed") return "This agent changed since you opened it. Look at it again.";
  if (code === "personal_connect_pending") return "Finish signing in in your browser, then check again.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
