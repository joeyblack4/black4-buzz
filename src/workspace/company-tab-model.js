// ---- Black 4 Company: who is at the business, in a person's words -----------
// Zero React, zero network. Platform Control decides who may change people; this
// only chooses what to show and checks what is typed before anything is sent.

/** The parts of Admin, in order. People is in company-tab-ui.js; each later part brings its own screens. */
const COMPANY_SECTIONS = Object.freeze([
  { id: "people", label: "People" },
  { id: "tools", label: "Tools" },
  { id: "details", label: "Details" },
  { id: "buzz", label: "Buzz" },
  { id: "audit", label: "Audit" },
]);

/** Every role a person can hold, with what it can and can't do. Platform Control's own bundles decide. */
export const COMPANY_ROLES = Object.freeze([
  { id: "business-admin", name: "Admin", a: "an Admin", summary: "Runs the account: people, tools and every Review.",
    can: "Invite and remove people, connect tools, approve any Review, and do everything the other roles can.", cannot: null },
  { id: "business-reviewer", name: "Reviewer", a: "a Reviewer", summary: "Works with agents and approves any Review.",
    can: "Ask agents for work, edit Context, and approve or send back any Review.", cannot: "Manage people or tools." },
  { id: "business-teammate", name: "Teammate", a: "a Teammate", summary: "Works with agents and decides only their own Reviews.",
    can: "Ask agents for work, edit Context, and approve or send back Reviews that are theirs.", cannot: "Decide other people's Reviews, or manage people or tools." },
  { id: "business-viewer", name: "Viewer", a: "a Viewer", summary: "Sees results and Reviews. Changes nothing.",
    can: "Read Context, data and Reviews.", cannot: "Ask agents for work, decide Reviews or change anything." },
]);
const companyRole = (slug) => COMPANY_ROLES.find((role) => role.id === slug) ?? null;
const companyRoleRank = (slug) => ({ "business-admin": 4, "business-reviewer": 3, "business-teammate": 2, "business-viewer": 1 })[slug] ?? 0;
const companyRoleName = (slug) => companyRole(slug)?.name ?? "No role yet";
const companyEmail = (value) => String(value ?? "").trim().toLowerCase();
const companyAgentKey = (value) => String(value ?? "").trim().toLowerCase();
const companyIsAgentMembership = (m) => Boolean(m?.agent || m?.kind === "agent" || m?.actorKind === "agent" || m?.isAgent === true);
/** Stable person identity key for deduplicating multiple sign-ins. Never merges by name or email alone. */
const companyPersonKey = (m) => {
  const personId = typeof m?.personId === "string" && m.personId.trim() ? m.personId.trim() : null;
  if (personId) return `person:${personId}`;
  const accountId = typeof m?.workosUserId === "string" && m.workosUserId.trim() ? m.workosUserId.trim() : null;
  if (accountId) return `account:${accountId}`;
  return m?.id ? `membership:${m.id}` : null;
};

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

/** The company's people as the screen lists them: each person once (merged only by stable personId or account id,
 * never by name or email), and agents never listed as people. `null` until read so nothing unread looks empty. */
export function companyPeople(access, viewerEmail = null) {
  if (!Array.isArray(access?.memberships) || !Array.isArray(access?.invitations)) return null;
  const me = companyEmail(viewerEmail);
  const rawMembers = access.memberships.filter((m) => m?.id && !companyIsAgentMembership(m) && m.status !== "inactive");
  const statusRank = (status) => (status === "active" ? 3 : status === "removal_pending" ? 1 : 2);
  const byPerson = new Map();
  for (const m of rawMembers) {
    const key = companyPersonKey(m);
    if (!key) continue;
    const prev = byPerson.get(key);
    const ids = prev ? [...new Set([...prev.memberIds, m.id])] : [m.id];
    const userIds = prev ? [...new Set([...prev.userIds, ...(m.workosUserId ? [m.workosUserId] : [])])] : (m.workosUserId ? [m.workosUserId] : []);
    const signIn = {
      id: m.id,
      userId: m.workosUserId ?? null,
      email: m.email ?? null,
      role: m.roleSlug,
      roleName: companyRoleName(m.roleSlug),
      status: m.status,
      jobTitle: m.jobTitle?.trim() || null,
      ...(["off", "view", "edit"].includes(m.moneyMapAccess) ? { moneyMapAccess: m.moneyMapAccess } : {}),
      buildAgents: m.buildAgents === true,
    };
    const prevMemberships = prev ? prev.memberships.filter((entry) => entry.id !== m.id) : [];
    const isYou = Boolean((me && companyEmail(m.email) === me) || prev?.you);
    const latestSignIn = [prev?.lastSignInAt, m.lastSignInAt].filter(Boolean).sort().at(-1) ?? null;
    if (!prev) {
      byPerson.set(key, { ...m, memberIds: ids, userIds, memberships: [signIn], you: isYou, lastSignInAt: latestSignIn });
      continue;
    }
    const better = statusRank(m.status) > statusRank(prev.status)
      || (statusRank(m.status) === statusRank(prev.status) && companyRoleRank(m.roleSlug) > companyRoleRank(prev.roleSlug));
    const chosen = better ? m : prev;
    const other = better ? prev : m;
    byPerson.set(key, {
      ...chosen,
      name: chosen.name?.trim() || other.name?.trim() || null,
      jobTitle: chosen.jobTitle?.trim() || other.jobTitle?.trim() || null,
      personId: chosen.personId || other.personId || null,
      buildAgents: typeof chosen.buildAgents === "boolean" ? chosen.buildAgents : other.buildAgents,
      moneyMapAccess: chosen.moneyMapAccess ?? other.moneyMapAccess,
      memberIds: ids,
      userIds,
      memberships: better ? [signIn, ...prevMemberships] : [...prevMemberships, signIn],
      you: isYou,
      lastSignInAt: latestSignIn,
    });
  }
  const members = [...byPerson.values()];
  const admins = members.filter((m) => m.status === "active" && m.roleSlug === "business-admin");
  const activeAdminMemberships = rawMembers.filter((m) => m.status === "active" && m.roleSlug === "business-admin");
  const people = members.map((m) => {
    const you = Boolean(m.you);
    const leaving = m.status === "removal_pending";
    const emails = [...new Set([m.email, ...(m.memberships ?? []).map((entry) => entry.email)].map((value) => String(value ?? "").trim()).filter(Boolean))];
    const memberships = (m.memberships ?? []).map((entry) => ({
      ...entry,
      onlyAdmin: activeAdminMemberships.length === 1 && activeAdminMemberships[0].id === entry.id,
    }));
    return {
      id: m.id,
      ...(m.personId ? { personId: m.personId } : {}),
      userId: m.workosUserId,
      memberIds: m.memberIds,
      userIds: m.userIds,
      memberships,
      email: m.email,
      emails,
      name: m.name?.trim() || m.email,
      role: m.roleSlug,
      roleName: companyRoleName(m.roleSlug),
      jobTitle: m.jobTitle?.trim() || null,
      ...(["off", "view", "edit"].includes(m.moneyMapAccess) ? { moneyMapAccess: m.moneyMapAccess } : {}),
      buildAgents: m.buildAgents === true,
      you,
      leaving,
      onlyAdmin: admins.length === 1 && admins[0].id === m.id,
      editable: m.status === "active" && !you,
      seen: leaving ? "Being removed" : m.status !== "active" ? "Joining" : m.lastSignInAt ? `Signed in ${reviewsTabFormatAge(m.lastSignInAt)}` : "Hasn't signed in yet",
    };
  }).sort((a, b) => a.name.localeCompare(b.name) || String(a.id).localeCompare(String(b.id)));
  const invited = access.invitations.filter((i) => i?.id && i.status !== "revoked").map((i) => ({ id: i.id, email: i.email, role: i.roleSlug, roleName: companyRoleName(i.roleSlug),
    status: i.status, words: companyInvitationWords(i), tools: i.tools ?? { all: true, allowed: [] }, jobTitle: i.jobTitle?.trim() || null, canResend: ["pending", "expired"].includes(i.status) }))
    .sort((a, b) => a.email.localeCompare(b.email));
  return { people, invited, hasAdmin: admins.length > 0 || invited.some((i) => i.role === "business-admin" && ["pending", "accepted"].includes(i.status)) };
}

/** Agents working for the company (team seats, access.agents, and person-bound agents), merged once per normalized agentKey. */
export function companyAgents(access, bindings) {
  const byKey = new Map();
  const seats = Array.isArray(access?.memberships)
    ? access.memberships.filter((m) => companyIsAgentMembership(m) && (m?.agent?.agentKey || m?.agentKey) && m.status !== "inactive")
    : [];
  for (const m of seats) {
    const key = companyAgentKey(m.agent?.agentKey || m.agentKey);
    if (!key) continue;
    const ownTools = (access?.toolAccess?.people ?? []).find((p) => p.workosUserId === m.workosUserId) ?? null;
    byKey.set(key, {
      agentKey: key,
      label: m.agent?.label?.trim() || m.name?.trim() || `Agent ${key.slice(0, 8)}`,
      worksFor: m.agent?.worksFor || "team",
      principalEmail: m.agent?.principalEmail || m.email || null,
      seated: true,
      seatMembershipId: m.id,
      tools: ownTools ?? { all: true, allowed: [], readOnly: [] },
      revision: null,
      lastUsedAt: m.lastSignInAt ?? null,
      inEffect: m.status === "active",
    });
  }
  const listedAgents = Array.isArray(access?.agents)
    ? access.agents.filter((a) => (a?.agentKey || a?.key) && !a.revokedAt && a.status !== "inactive")
    : [];
  for (const a of listedAgents) {
    const key = companyAgentKey(a.agentKey || a.key);
    if (!key) continue;
    const prev = byKey.get(key);
    byKey.set(key, {
      agentKey: key,
      label: a.label?.trim() || a.name?.trim() || prev?.label || `Agent ${key.slice(0, 8)}`,
      worksFor: a.worksFor || prev?.worksFor || "team",
      principalEmail: a.principal?.email || a.principalEmail || prev?.principalEmail || null,
      seated: Boolean(prev?.seated || a.seated || a.worksFor === "team"),
      seatMembershipId: prev?.seatMembershipId ?? a.seatMembershipId ?? null,
      tools: a.tools ?? prev?.tools ?? { all: true, allowed: [], readOnly: [] },
      revision: a.revision ?? prev?.revision ?? null,
      lastUsedAt: a.lastUsedAt ?? prev?.lastUsedAt ?? null,
      inEffect: typeof a.inEffect === "boolean" ? a.inEffect : (prev?.inEffect ?? true),
    });
  }
  const rows = Array.isArray(bindings) ? bindings.filter((b) => b?.agentKey && !b.revokedAt) : [];
  for (const b of rows) {
    const key = companyAgentKey(b.agentKey);
    if (!key) continue;
    const prev = byKey.get(key);
    byKey.set(key, {
      agentKey: key,
      label: b.label?.trim() || prev?.label || `Agent ${key.slice(0, 8)}`,
      worksFor: b.worksFor || prev?.worksFor || "team",
      principalEmail: b.principal?.email || prev?.principalEmail || null,
      seated: Boolean(prev?.seated || b.worksFor === "team"),
      seatMembershipId: prev?.seatMembershipId ?? null,
      tools: b.tools ?? prev?.tools ?? { all: true, allowed: [], readOnly: [] },
      revision: b.revision ?? prev?.revision ?? null,
      lastUsedAt: b.lastUsedAt ?? prev?.lastUsedAt ?? null,
      inEffect: typeof b.inEffect === "boolean" ? b.inEffect : (prev?.inEffect ?? true),
    });
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label) || a.agentKey.localeCompare(b.agentKey));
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
  const here = valid.filter((email) => list?.people.some((p) => {
    const addresses = Array.isArray(p.emails) && p.emails.length ? p.emails : [p.email];
    return addresses.some((address) => companyEmail(address) === email);
  }));
  if (here.length) return `${here.join(", ")} ${here.length === 1 ? "is" : "are"} already in the company.`;
  const waiting = valid.filter((email) => email !== companyEmail(answering) && list?.invited.some((i) => companyEmail(i.email) === email && COMPANY_OPEN_INVITATION.has(i.status)));
  if (waiting.length) return `${waiting.join(", ")} ${waiting.length === 1 ? "has" : "have"} already been invited. You can send an invitation again from the list.`;
  return null;
}

/** Named teams this person belongs to, sorted by name. */
export function companyPersonTeams(access, userId) {
  if (!userId) return [];
  const groups = Array.isArray(access?.toolAccess?.groups) ? access.toolAccess.groups : [];
  return [...groups]
    .filter((g) => g?.groupId && Array.isArray(g.members) && g.members.includes(userId))
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
}

/** Nameless selected-tool teams: active people with their own selected tool set, grouped by identical tool choice. */
export function companyNamelessTeams(access, people = []) {
  const tools = companyTools(access);
  const savedPeople = Array.isArray(access?.toolAccess?.people) ? access.toolAccess.people : [];
  if (!tools || !savedPeople.length) return [];
  const byUser = new Map();
  for (const p of Array.isArray(people) ? people : []) {
    if (!p || p.leaving) continue;
    for (const uid of Array.isArray(p.userIds) && p.userIds.length ? p.userIds : [p.userId]) {
      if (uid && !byUser.has(uid)) byUser.set(uid, p);
    }
  }
  const bySig = new Map();
  for (const entry of savedPeople) {
    if (!entry?.workosUserId || entry.all !== false) continue;
    const person = byUser.get(entry.workosUserId);
    if (!person) continue;
    const selection = companyToolSelection(entry, tools);
    if (!selection.allowed.length) continue;
    const sig = JSON.stringify([
      [...selection.allowed].sort(),
      [...selection.readOnly].sort(),
      [...selection.warehouseOnly].sort(),
    ]);
    const bucket = bySig.get(sig) ?? { key: sig, members: [], names: [], selection };
    if (!bucket.members.includes(entry.workosUserId)) {
      bucket.members.push(entry.workosUserId);
      bucket.names.push(person.name || person.email || entry.workosUserId);
    }
    bySig.set(sig, bucket);
  }
  const labelFor = (names) => {
    const sorted = [...names].sort((a, b) => a.localeCompare(b));
    if (sorted.length === 1) return `Only ${sorted[0]}`;
    if (sorted.length === 2) return `${sorted[0]} & ${sorted[1]}`;
    return `${sorted[0]}, ${sorted[1]} & ${sorted.length - 2} more`;
  };
  return [...bySig.values()]
    .map((bucket) => ({
      key: bucket.key,
      label: labelFor(bucket.names),
      members: [...bucket.members].sort(),
      selection: bucket.selection,
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

const companyPending = (requests) => (Array.isArray(requests) ? requests : []).filter((r) => r?.id && r.status === "pending");
const companyPastRequests = (requests) => (Array.isArray(requests) ? requests : [])
  .filter((r) => r?.id && r.status && r.status !== "pending")
  .sort((a, b) => String(b.decidedAt || b.askedAt || "").localeCompare(String(a.decidedAt || a.askedAt || "")));
/** Where a link into Admin opens. Nothing for People is kept for someone who can't manage people. */
export function companyPlace(params = {}, manage = false) {
  const { section, view, person, invitation, request, agent, brand, item, group, team, tool, google, key } = params;
  if (section === "tools") {
    return {
      section: "tools",
      ...(tool ? { tool } : {}),
      ...(google ? { google } : {}),
      ...(view === "add" ? { view } : {}),
      ...(key === true || key === "true" || key === "1" ? { key: true } : {}),
    };
  }
  if (section === "access" || section === "audit") {
    if (!manage) return { section: "roles" };
    if (group) return { team: group };
    if (view === "new-group") return { view: "new-team" };
    if (view === "timezone") return { section: "details", view: "timezone" };
    return { section: "audit", ...(["log", "export"].includes(view) ? { view } : {}) };
  }
  if (section === "buzz") return manage ? { section } : { section: "roles" };
  if (section === "brand") return { section, ...(brand ? { brand } : {}), ...(item ? { item } : ["website", "brands", "signin"].includes(view) ? { view } : {}) };
  if (section === "details") return { section, ...(view === "timezone" ? { view } : {}) };
  if (section === "roles" || !manage) return { section: "roles" };
  return team ? { team } : view === "new-team" ? { view } : person ? { person, ...(view === "tools" ? { view } : {}) } : invitation ? { invitation } : request ? { request } : agent ? { agent } : view === "invite" ? { view } : {};
}

/** A failed call as one sentence a person can act on. */
export function companyProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "offline") return "Black 4 couldn't confirm that. Check the list below before you try again.";
  if (code === "customer_admin_required") return "Your role doesn't include managing people. Ask an admin at your company.";
  if (code === "customer_invitation_outcome_unknown") return "Black 4 is still confirming an earlier invitation to this address. It won't be sent twice.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}

const COMPANY_SCREEN_LABELS = Object.freeze({
  work: "Work",
  context: "Context",
  home: "Goals",
  jobs: "Jobs",
  reviews: "Reviews",
  reports: "Reports",
  tools: "Tools",
  data: "Data",
  company: "Company",
  admin: "Admin",
  team: "Team",
  roadmap: "Roadmap",
  you: "My Account",
});

/** Older-Core screen ids still returned by the server for backwards compatibility, not listed as sidebar screens here. */
const COMPANY_LEGACY_SCREEN_IDS = new Set(["tools", "company", "team", "roadmap"]);

/** Human label for a screen id returned by `get_person_access`. */
export function companyScreenLabel(id) {
  return COMPANY_SCREEN_LABELS[id] ?? String(id ?? "");
}

/** Current sidebar screens from `get_person_access`, keeping menu order and omitting older-Core legacy ids. */
export function companySidebarAccessScreens(screens) {
  return (Array.isArray(screens) ? screens : []).filter((screen) => screen && !COMPANY_LEGACY_SCREEN_IDS.has(screen.id));
}

/** Label and chip tone for a tool access level returned by `get_person_access`. */
export function companyToolLevelChip(level) {
  if (level === "work") return { label: "Read and edit", tone: "blue" };
  if (level === "look") return { label: "Read only", tone: undefined };
  if (level === "numbers") return { label: "Reports only", tone: undefined };
  return { label: "No access", tone: undefined };
}

/** Returns `person` bound to the specific membership matching `target` (membership id or userId), when present. */
function companyPersonForSignIn(person, target) {
  if (!person || !target || !Array.isArray(person.memberships) || person.memberships.length < 2) return person;
  const match = person.memberships.find((m) => m && (m.id === target || m.userId === target));
  if (!match) return person;
  const { moneyMapAccess: _drop, ...base } = person;
  const leaving = match.status === "removal_pending";
  return {
    ...base,
    id: match.id,
    userId: match.userId ?? person.userId,
    email: match.email ?? person.email,
    role: match.role ?? person.role,
    roleName: match.roleName ?? person.roleName,
    jobTitle: match.jobTitle !== undefined ? match.jobTitle : person.jobTitle,
    ...(match.moneyMapAccess ? { moneyMapAccess: match.moneyMapAccess } : {}),
    buildAgents: typeof match.buildAgents === "boolean" ? match.buildAgents : person.buildAgents,
    leaving,
    editable: match.status === "active" && !person.you,
    onlyAdmin: typeof match.onlyAdmin === "boolean" ? match.onlyAdmin : person.onlyAdmin,
  };
}

/** True only when `value` is a complete `get_person_access` answer for `(businessId, userId)`. */
export function companyValidPersonAccess(value, businessId, userId) {
  if (!value || typeof value !== "object") return false;
  if (value.businessId !== businessId) return false;
  if (!value.person || value.person.id !== userId) return false;
  const a = value.access;
  if (!a || typeof a !== "object" || typeof a.active !== "boolean") return false;
  if (!a.active) return typeof a.why === "string";
  if (!Array.isArray(a.screens)) return false;
  if (!a.screens.every((s) => s && typeof s.id === "string" && typeof s.shown === "boolean" && typeof s.why === "string")) return false;
  if (!a.tools || typeof a.tools.known !== "boolean") return false;
  if (a.tools.known) {
    if (!Array.isArray(a.tools.list)) return false;
    if (!a.tools.list.every((t) => t && typeof t.connectionId === "string" && typeof t.label === "string" && typeof t.level === "string" && typeof t.why === "string")) return false;
  } else if (typeof a.tools.why !== "string") {
    return false;
  }
  if (!a.data || typeof a.data.known !== "boolean") return false;
  if (a.data.known) {
    const validAreas = a.data.areas === undefined || a.data.areas === "all" || (Array.isArray(a.data.areas) && a.data.areas.every((area) => typeof area === "string"));
    if (!validAreas || typeof a.data.records !== "boolean" || typeof a.data.why !== "string") return false;
  } else if (typeof a.data.why !== "string") {
    return false;
  }
  if (!a.agents || typeof a.agents.build !== "boolean" || typeof a.agents.why !== "string") return false;
  if (!a.businessMap || typeof a.businessMap.known !== "boolean") return false;
  if (a.businessMap.known) {
    if (!["off", "view", "edit"].includes(a.businessMap.level) || typeof a.businessMap.why !== "string") return false;
  } else if (typeof a.businessMap.why !== "string") {
    return false;
  }
  return true;
}
