// ---- Black 4 Company: who is at the business, in a person's words -----------
// Zero React, zero network. Platform Control decides who may change people; this
// only chooses what to show and checks what is typed before anything is sent.

/** The parts of Company, in order. People and Roles are in company-tab-ui.js; each later part brings its own screens. */
const COMPANY_SECTIONS = Object.freeze([{ id: "people", label: "People" }, { id: "access", label: "Access" }, { id: "roles", label: "Roles" }, { id: "details", label: "Details" }, { id: "brand", label: "Brand" }, { id: "billing", label: "Billing" }]);

/** Every role a person can hold, with what it can and can't do. Platform Control's own bundles decide. */
export const COMPANY_ROLES = Object.freeze([
  { id: "business-admin", name: "Admin", a: "an Admin", summary: "Runs the account: people, tools, billing and every Review.",
    can: "Invite and remove people, connect tools, manage billing, approve any Review, and do everything the other roles can.", cannot: null },
  { id: "business-reviewer", name: "Reviewer", a: "a Reviewer", summary: "Works with agents and approves any Review.",
    can: "Ask agents for work, edit Context, and approve or send back any Review.", cannot: "Manage people, tools or billing." },
  { id: "business-teammate", name: "Teammate", a: "a Teammate", summary: "Works with agents and decides only their own Reviews.",
    can: "Ask agents for work, edit Context, and approve or send back Reviews that are theirs.", cannot: "Decide other people's Reviews, or manage people, tools or billing." },
  { id: "business-viewer", name: "Viewer", a: "a Viewer", summary: "Sees results and Reviews. Changes nothing.",
    can: "Read Context, data and Reviews.", cannot: "Ask agents for work, decide Reviews or change anything." },
]);
const companyRole = (slug) => COMPANY_ROLES.find((role) => role.id === slug) ?? null;
const companyRoleName = (slug) => companyRole(slug)?.name ?? "No role yet";
const companyEmail = (value) => String(value ?? "").trim().toLowerCase();

/** Addresses typed or pasted together: commas, semicolons, spaces or new lines. */
export function companyEmails(text) {
  const all = [...new Set(String(text ?? "").split(/[\s,;]+/).map(companyEmail).filter(Boolean))];
  const good = (value) => value.length <= 256 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
  return { valid: all.filter(good), invalid: all.filter((value) => !good(value)) };
}

const companyDay = (iso) => {
  const at = new Date(iso ?? "");
  return Number.isFinite(at.getTime()) ? at.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : null;
};
const COMPANY_OPEN_INVITATION = new Set(["pending", "verifying", "expired", "accepted"]);
function companyInvitationWords(invitation) {
  const until = companyDay(invitation.expiresAt);
  if (invitation.status === "pending") return until ? `Invited. The link works until ${until}.` : "Invited";
  if (invitation.status === "accepted") return "Accepted. They join when they first sign in.";
  if (invitation.status === "expired") return "The invitation expired. Send it again for a new one.";
  return "Black 4 is still confirming this invitation.";
}

/** The company's people as the screen lists them. Agents that hold a seat are on Team Agents, not here.
 * `null` until the list has been read, so nothing unread looks like an empty company. */
export function companyPeople(access, viewerEmail = null) {
  if (!Array.isArray(access?.memberships) || !Array.isArray(access?.invitations)) return null;
  const me = companyEmail(viewerEmail);
  const members = access.memberships.filter((m) => m?.id && !m.agent && m.status !== "inactive");
  const admins = members.filter((m) => m.status === "active" && m.roleSlug === "business-admin");
  const people = members.map((m) => {
    const you = !!me && companyEmail(m.email) === me;
    const leaving = m.status === "removal_pending";
    return { id: m.id, userId: m.workosUserId, email: m.email, name: m.name?.trim() || m.email, role: m.roleSlug, roleName: companyRoleName(m.roleSlug), jobTitle: m.jobTitle?.trim() || null,
      ...(["off", "view", "edit"].includes(m.moneyMapAccess) ? { moneyMapAccess: m.moneyMapAccess } : {}),
      buildAgents: m.roleSlug === "business-admin" ? true : typeof m.buildAgents === "boolean" ? m.buildAgents : ["business-reviewer", "business-teammate"].includes(m.roleSlug),
      you, leaving, onlyAdmin: admins.length === 1 && admins[0].id === m.id, editable: m.status === "active" && !you,
      seen: leaving ? "Being removed" : m.status !== "active" ? "Joining" : m.lastSignInAt ? `Signed in ${reviewsTabFormatAge(m.lastSignInAt)}` : "Hasn't signed in yet" };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const invited = access.invitations.filter((i) => i?.id && i.status !== "revoked").map((i) => ({ id: i.id, email: i.email, role: i.roleSlug, roleName: companyRoleName(i.roleSlug),
    status: i.status, words: companyInvitationWords(i), tools: i.tools ?? { all: true, allowed: [] }, jobTitle: i.jobTitle?.trim() || null, canResend: ["pending", "expired"].includes(i.status) }))
    .sort((a, b) => a.email.localeCompare(b.email));
  return { people, invited, hasAdmin: admins.length > 0 || invited.some((i) => i.role === "business-admin" && ["pending", "accepted"].includes(i.status)) };
}

/** Agents working for the company (team seats and person-bound agents), merged by agentKey. */
export function companyAgents(access, bindings) {
  const byKey = new Map();
  const seats = Array.isArray(access?.memberships) ? access.memberships.filter((m) => m?.agent?.agentKey && m.status !== "inactive") : [];
  for (const m of seats) {
    const key = m.agent.agentKey;
    const ownTools = (access?.toolAccess?.people ?? []).find((p) => p.workosUserId === m.workosUserId) ?? null;
    byKey.set(key, {
      agentKey: key,
      label: m.agent.label?.trim() || m.name?.trim() || `Agent ${key.slice(0, 8)}`,
      worksFor: "team",
      principalEmail: m.email || null,
      seated: true,
      seatMembershipId: m.id,
      tools: ownTools ?? { all: true, allowed: [], readOnly: [] },
      revision: null,
      lastUsedAt: m.lastSignInAt ?? null,
      inEffect: m.status === "active",
    });
  }
  const rows = Array.isArray(bindings) ? bindings.filter((b) => b?.agentKey && !b.revokedAt) : [];
  for (const b of rows) {
    const prev = byKey.get(b.agentKey);
    byKey.set(b.agentKey, {
      agentKey: b.agentKey,
      label: b.label?.trim() || prev?.label || `Agent ${b.agentKey.slice(0, 8)}`,
      worksFor: b.worksFor || prev?.worksFor || "team",
      principalEmail: b.principal?.email || prev?.principalEmail || null,
      seated: Boolean(prev?.seated || b.worksFor === "team"),
      seatMembershipId: prev?.seatMembershipId ?? null,
      tools: b.tools ?? prev?.tools ?? { all: true, allowed: [], readOnly: [] },
      revision: b.revision ?? null,
      lastUsedAt: b.lastUsedAt ?? prev?.lastUsedAt ?? null,
      inEffect: typeof b.inEffect === "boolean" ? b.inEffect : (prev?.inEffect ?? true),
    });
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** The connected tools a person can be given, without Black 4's own warehouse. `null`: they couldn't be read. */
const companyTools = (access) => Array.isArray(access?.toolAccess?.tools)
  ? access.toolAccess.tools.filter((tool) => tool?.connectionId && tool.provider !== "mdw-warehouse").map((tool) => ({ id: tool.connectionId, provider: tool.provider, label: toolsName(tool.label) })) : null;

/** Which tools a choice gives, named. An unread list is never shown as none. */
export function companyToolWords(selection, tools) {
  if (!selection || selection.all) return "Every connected tool, now and later";
  const ids = selection.allowed ?? [];
  if (!ids.length) return "No tools yet";
  const names = (tools ?? []).filter((tool) => ids.includes(tool.id)).map((tool) => `${tool.label}${(selection.warehouseOnly ?? []).includes(tool.id) ? " (reports only)" : (selection.readOnly ?? []).includes(tool.id) ? " (read only)" : ""}`);
  return names.length ? names.join(", ") : toolsPlural(ids.length, "tool", "tools");
}
/** One member's tools, from their own setting and their groups'. */
function companyMemberTools(access, userId) {
  const tools = companyTools(access);
  if (!tools) return null;
  const given = tools.map((tool) => ({ ...tool, words: toolsPeople(access, tool.id)?.find((p) => p.id === userId)?.words ?? "No access" })).filter((tool) => tool.words !== "No access");
  return { total: tools.length, given };
}

/** Why an invitation can't go to these addresses as typed, or null. `answering`: the address that asked to join. */
export function companyInviteProblem(list, { valid, invalid }, answering = null) {
  if (invalid.length) return `Check ${invalid.join(", ")}. Each needs to be a full email address.`;
  const here = valid.filter((email) => list?.people.some((p) => companyEmail(p.email) === email));
  if (here.length) return `${here.join(", ")} ${here.length === 1 ? "is" : "are"} already in the company.`;
  const waiting = valid.filter((email) => email !== companyEmail(answering) && list?.invited.some((i) => companyEmail(i.email) === email && COMPANY_OPEN_INVITATION.has(i.status)));
  if (waiting.length) return `${waiting.join(", ")} ${waiting.length === 1 ? "has" : "have"} already been invited. You can send an invitation again from the list.`;
  return null;
}

const companyPending = (requests) => (Array.isArray(requests) ? requests : []).filter((r) => r?.id && r.status === "pending");
/** Where a link into Company opens. Nothing for People is kept for someone who can't manage people. */
export function companyPlace(params = {}, manage = false) {
  const { section, view, person, invitation, request, agent, brand, item, group } = params;
  if (section === "access") return manage ? { section, ...(group ? { group } : {}), ...(["new-group", "data-default", "log", "timezone", "export"].includes(view) ? { view } : {}) } : { section: "roles" };
  if (section === "brand") return { section, ...(brand ? { brand } : {}), ...(item ? { item } : ["website", "brands", "signin"].includes(view) ? { view } : {}) };
  if (section === "billing") return { section, ...(view === "contact" ? { view } : {}) };
  if (section === "details") return { section };
  if (section === "roles" || !manage) return { section: "roles" };
  return person ? { person, ...(view === "tools" ? { view } : {}) } : invitation ? { invitation } : request ? { request } : agent ? { agent } : view === "invite" ? { view } : {};
}

/** A failed call as one sentence a person can act on. */
export function companyProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "offline") return "Black 4 couldn't confirm that. Check the list below before you try again.";
  if (code === "customer_admin_required") return "Your role doesn't include managing people. Ask an admin at your company.";
  if (code === "customer_invitation_outcome_unknown") return "Black 4 is still confirming an earlier invitation to this address. It won't be sent twice.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
