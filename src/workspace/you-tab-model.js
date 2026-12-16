// ---- Black 4 You: the signed-in person, their agents and keys, in plain words ----
// Zero React, zero network. Everything here is the person's own; Platform Control
// decides what they may read or change.

/** What has no tool yet opens this person's profile in the browser, at the part it names. */
const youProfileUrl = (part) => `${BLACK4_PANEL_ORIGIN}/profile${part ? `#${part}` : ""}`;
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

const YOU_ACCOUNTS = Object.freeze([
  { provider: "google", label: "Google", what: "Gmail, Calendar and Drive" },
  { provider: "microsoft", label: "Microsoft 365", what: "Outlook, Calendar and OneDrive" },
]);
/** The person's own accounts, connected or not. */
export function youAccounts(connections) {
  return YOU_ACCOUNTS.map((account) => {
    const held = (Array.isArray(connections) ? connections : []).find((c) => c?.provider === account.provider);
    return { ...account, email: held?.email ?? null, status: !held ? "none" : held.needsReconnect ? "attention" : "active",
      access: held ? held.writesEnabled ? "Read and edit" : "Read only" : null };
  });
}

/** A failed call as one sentence a person can act on. */
export function youProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "agent_binding_changed") return "This agent changed since you opened it. Look at it again.";
  if (code === "personal_app_approval_required") return "Buzz isn't allowed to use your own accounts. You can allow it under AI apps in your profile.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
