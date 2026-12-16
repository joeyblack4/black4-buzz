// ---- Black 4 Company Access: groups, data areas, audit log & timezone -------
// Zero React, zero network. Platform Control enforces exact admin permissions
// on every call; this model formats groups, data area policies and log entries.

const ACCESS_COMMON_TIMEZONES = Object.freeze([
  { id: "America/Los_Angeles", label: "Pacific (America/Los_Angeles)" },
  { id: "America/Denver", label: "Mountain (America/Denver)" },
  { id: "America/Chicago", label: "Central (America/Chicago)" },
  { id: "America/New_York", label: "Eastern (America/New_York)" },
  { id: "America/Phoenix", label: "Arizona (America/Phoenix)" },
  { id: "Pacific/Honolulu", label: "Hawaii (Pacific/Honolulu)" },
  { id: "Europe/London", label: "London (Europe/London)" },
  { id: "Europe/Berlin", label: "Central Europe (Europe/Berlin)" },
  { id: "UTC", label: "UTC" },
]);

/** Groups from list_customer_access, sorted by name. */
function accessGroupsList(access) {
  const groups = Array.isArray(access?.toolAccess?.groups) ? access.toolAccess.groups : [];
  return [...groups]
    .filter((g) => g?.groupId)
    .sort((a, b) => String(a.name ?? "").localeCompare(String(b.name ?? "")));
}

/** Active non-agent company members eligible for group membership & log lookup. */
function accessMembers(access) {
  const rows = Array.isArray(access?.memberships) ? access.memberships : [];
  return rows
    .filter((m) => m?.workosUserId && !m.agent && m.status !== "inactive")
    .map((m) => ({
      userId: m.workosUserId,
      name: m.name?.trim() || m.email || m.workosUserId,
      email: m.email || "",
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Group data areas by sourceLabel for readable checklists. */
function accessAreasBySource(areas) {
  const bySource = new Map();
  for (const area of Array.isArray(areas) ? areas : []) {
    if (!area?.id) continue;
    const key = area.source || "other";
    if (!bySource.has(key)) bySource.set(key, { source: key, label: area.sourceLabel || key, areas: [] });
    bySource.get(key).areas.push(area);
  }
  return [...bySource.values()];
}

/** Find the company default policy (or null when unconfigured). */
function accessCompanyPolicy(dataAccess) {
  const policies = Array.isArray(dataAccess?.policies) ? dataAccess.policies : [];
  return policies.find((p) => p?.subject?.kind === "company")?.selection ?? null;
}

/** Find a group's explicit data-access policy (or null when inheriting company default). */
function accessGroupPolicy(dataAccess, groupId) {
  if (!groupId) return null;
  const policies = Array.isArray(dataAccess?.policies) ? dataAccess.policies : [];
  return policies.find((p) => p?.subject?.kind === "group" && p.subject.groupId === groupId)?.selection ?? null;
}

/** Plain-language summary of a data-access selection. */
function accessDataSelectionWords(selection, areas) {
  if (!selection) return "Inherits company default";
  if (selection.all) return "All data areas";
  const ids = Array.isArray(selection.areas) ? selection.areas : [];
  if (!ids.length) return "No data areas";
  const labels = new Map((Array.isArray(areas) ? areas : []).map((a) => [a.id, a.label]));
  const names = ids.map((id) => labels.get(id) || id);
  if (names.length <= 3) return names.join(", ");
  return `${names.slice(0, 2).join(", ")} +${names.length - 2} more`;
}

/** Whether the signed-in admin can grant a given data area based on ownAccess. */
function accessCanGrantArea(ownAccess, areaId) {
  if (!ownAccess || ownAccess.all) return true;
  return Array.isArray(ownAccess.areas) && ownAccess.areas.includes(areaId);
}

/** Format one access-log row into readable title, subtitle and meta. */
function accessLogRow(entry, memberMap) {
  const who = entry?.workosUserId
    ? (memberMap.get(entry.workosUserId)?.name || entry.workosUserId)
    : entry?.kind === "staff"
      ? "Black 4 staff"
      : "Unknown caller";
  const actor = entry?.agentKey ? `${who} (via agent)` : who;
  const ms = Number.isFinite(entry?.ms) ? `${entry.ms} ms` : null;
  const status = entry?.outcome === "error" ? (entry.code ? `Error (${entry.code})` : "Error") : "OK";
  const subtitle = [actor, entry?.effect, status, ms].filter(Boolean).join(" · ");
  return {
    id: entry?.id || `${entry?.at}:${entry?.operation}`,
    title: entry?.operation || "Tool call",
    subtitle,
    meta: entry?.at ? reviewsTabFormatAge(entry.at) : "",
    failed: entry?.outcome === "error",
  };
}

/** Validate a group draft before saving. Returns error string or "". */
function accessGroupProblem({ name } = {}) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) return "Give the group a name, like Sales or Finance.";
  if (trimmed.length > 80) return "Keep the group name under 80 characters.";
  return "";
}

/** Validate an IANA timezone string. Returns error string or "". */
function accessTimezoneProblem(tz) {
  const trimmed = String(tz ?? "").trim();
  if (!trimmed) return "Choose or enter a timezone like America/Los_Angeles.";
  if (trimmed.length > 128 || !/^[A-Za-z0-9_+\-/]+$/.test(trimmed)) return "Use an IANA timezone name like America/Los_Angeles or UTC.";
  return "";
}
