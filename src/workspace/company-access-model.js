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

/** Active non-agent company members eligible for group membership & log lookup, deduplicated by stable id. */
function accessMembers(access) {
  const rows = Array.isArray(access?.memberships) ? access.memberships : [];
  const byKey = new Map();
  for (const m of rows) {
    if (!m?.workosUserId || m.agent || m.kind === "agent" || m.actorKind === "agent" || m.isAgent === true || m.status === "inactive") continue;
    const key = (typeof m.personId === "string" && m.personId.trim()) ? `person:${m.personId.trim()}` : `account:${m.workosUserId.trim()}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        userId: m.workosUserId,
        ...(m.personId ? { personId: m.personId } : {}),
        name: m.name?.trim() || m.email || m.workosUserId,
        email: m.email || "",
      });
    }
  }
  return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name) || a.userId.localeCompare(b.userId));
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

/** What saving "Selected areas only" with nothing picked would do, or null when it isn't so. */
function accessNothingPicked(mode, picked, who) {
  return mode === "areas" && !picked.length ? `Nothing is picked, so ${who} can't read any data.` : null;
}

/** Whether the signed-in admin can grant a given data area based on ownAccess. */
function accessCanGrantArea(ownAccess, areaId) {
  if (!ownAccess || ownAccess.all) return true;
  return Array.isArray(ownAccess.areas) && ownAccess.areas.includes(areaId);
}

const ACCESS_REFUSAL_CODE = /read_only|readonly|forbidden|denied|not_allowed|not_permitted|unauthori[sz]ed|refused|no_access|requires_approval|review_required/i;

/** Classify an access-log call: succeeded, refused (policy working), or failed (unexpected error). */
function accessLogOutcome(entry) {
  if (entry?.outcome === "ok") return "succeeded";
  return entry?.code && ACCESS_REFUSAL_CODE.test(entry.code) ? "refused" : "failed";
}

/** Narrow loaded log entries to all calls or only calls that did not succeed. */
function accessLogFilter(entries, filter = "all") {
  const list = Array.isArray(entries) ? entries : [];
  return filter === "failed" ? list.filter((e) => e?.outcome !== "ok") : list;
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
  const outcome = accessLogOutcome(entry);
  const status = outcome === "succeeded"
    ? "OK"
    : outcome === "refused"
      ? (entry.code ? `Refused (${entry.code})` : "Refused")
      : (entry.code ? `Failed (${entry.code})` : "Failed");
  const subtitle = [actor, entry?.effect, status, ms].filter(Boolean).join(" · ");
  return {
    id: entry?.id || `${entry?.at}:${entry?.operation}`,
    title: entry?.operation || "Tool call",
    subtitle,
    meta: entry?.at ? reviewsTabFormatAge(entry.at) : "",
    outcome,
    failed: entry?.outcome === "error",
  };
}

/** Validate optional YYYY-MM-DD date filters for record export. */
function accessExportDateProblem({ from = "", to = "" } = {}) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const f = String(from ?? "").trim();
  const t = String(to ?? "").trim();
  if (f && !iso.test(f)) return "Use YYYY-MM-DD for the start date.";
  if (t && !iso.test(t)) return "Use YYYY-MM-DD for the end date.";
  if (f && t && f > t) return "Start date must be on or before the end date.";
  return "";
}

/** Counts of sections inside an export_business_record response. */
function accessExportSummary(record) {
  if (!record || typeof record !== "object") return null;
  const goals = Array.isArray(record.goals?.items) ? record.goals.items.length : 0;
  const jobs = Array.isArray(record.jobs?.items) ? record.jobs.items.length : 0;
  const runs = Array.isArray(record.jobs?.runs) ? record.jobs.runs.length : 0;
  const ownSkills = Array.isArray(record.skills?.own) ? record.skills.own.length : 0;
  const sharedSkills = Array.isArray(record.skills?.shared) ? record.skills.shared.length : 0;
  const reviews = Array.isArray(record.reviews?.items) ? record.reviews.items.length : 0;
  return { goals, jobs, runs, skills: ownSkills + sharedSkills, ownSkills, sharedSkills, reviews };
}

/** Format an export_business_record payload into JSON, Markdown, or CSV for copy or download. */
function accessFormatExport(record, format = "json") {
  if (!record || typeof record !== "object") return { text: "", mime: "text/plain", ext: "txt" };
  const slug = String(record.business?.id || "business").replace(/[^a-z0-9_-]+/gi, "-");
  if (format === "markdown") {
    const sum = accessExportSummary(record);
    const lines = [
      `# ${record.business?.name || "Business"} — Record Export`,
      "",
      `- Generated: ${record.generatedAt || ""}`,
      `- Period: ${record.period?.from || "start"} to ${record.period?.to || "now"}`,
      `- Review scope: ${record.reviewScope || "shared"}`,
      `- Totals: ${sum.goals} goals, ${sum.jobs} jobs (${sum.runs} runs), ${sum.skills} skills, ${sum.reviews} reviews`,
      "",
    ];
    if (record.goals?.items?.length) {
      lines.push("## Goals", "");
      for (const g of record.goals.items) lines.push(`- **${g.title}** (${g.path})${g.description ? ` — ${g.description}` : ""}`);
      lines.push("");
    }
    if (record.jobs?.items?.length) {
      lines.push("## Jobs", "");
      for (const j of record.jobs.items) lines.push(`- **${j.name}** [${j.status}]${j.schedule ? ` (${j.schedule})` : ""}`);
      lines.push("");
    }
    if (record.skills?.own?.length || record.skills?.shared?.length) {
      lines.push("## Skills", "");
      for (const s of record.skills.own ?? []) lines.push(`- **${s.name}** (own, v${s.version}) — ${s.description}`);
      for (const s of record.skills.shared ?? []) lines.push(`- **${s.name}** (shared · ${s.folder}) — ${s.description}`);
      lines.push("");
    }
    if (record.reviews?.items?.length) {
      lines.push("## Reviews", "");
      for (const r of record.reviews.items) {
        const count = Array.isArray(r.items) ? r.items.length : 0;
        lines.push(`- **${r.title}** (${r.createdAt?.slice(0, 10) || ""}) · ${count} item${count === 1 ? "" : "s"}${r.voided ? " · voided" : ""}`);
      }
      lines.push("");
    }
    return { text: lines.join("\n"), mime: "text/markdown;charset=utf-8", ext: "md", filename: `${slug}-record.md` };
  }
  if (format === "csv") {
    const esc = (v) => {
      const s = String(v ?? "");
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [["kind", "id", "title", "status_or_path", "updated_at", "detail"]];
    for (const g of record.goals?.items ?? []) rows.push(["goal", g.id, g.title, g.path, g.updatedAt, g.description ?? ""]);
    for (const j of record.jobs?.items ?? []) rows.push(["job", j.id, j.name, j.status, j.updatedAt, j.schedule ?? ""]);
    for (const s of record.skills?.own ?? []) rows.push(["skill_own", s.name, s.name, `v${s.version}`, s.updatedAt, s.description ?? ""]);
    for (const s of record.skills?.shared ?? []) rows.push(["skill_shared", s.name, s.name, s.folder, "", s.description ?? ""]);
    for (const r of record.reviews?.items ?? []) rows.push(["review", r.id, r.title, r.voided ? "voided" : "active", r.updatedAt, `${(r.items ?? []).length} items`]);
    return { text: rows.map((r) => r.map(esc).join(",")).join("\n") + "\n", mime: "text/csv;charset=utf-8", ext: "csv", filename: `${slug}-record.csv` };
  }
  return { text: JSON.stringify(record, null, 2), mime: "application/json;charset=utf-8", ext: "json", filename: `${slug}-record.json` };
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
