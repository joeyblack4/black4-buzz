// ---- Black 4 Skills: pure model for library, business and team skills -------
// Zero React, zero network. Platform Control enforces exact permissions on every
// call; this model formats states, switches, slugs, notes and filters.

function skillsIsOn(skill) {
  return skill?.reason === "folder" || skill?.reason === "added" || (!skill?.reason && skill?.state !== "off");
}

/** Single-skill switch choice matching Platform Control's customer rule.
 * Returns { on, mode } where mode is the set_business_skills exception to send,
 * or null when the switch is locked (required platform folder or staff turn-off). */
function skillsSwitchChoice(skill, required = false) {
  if (!skill) return null;
  if (skillsIsOn(skill)) {
    return required ? null : { on: true, mode: "remove" };
  }
  if (skill.reason === "removed") {
    return skill.exceptionBy === "customer" ? { on: false, mode: "none" } : null;
  }
  return { on: false, mode: "add" };
}

/** Plain explanation for why a shared skill is on or off. */
function skillsReasonNote(skill, required = false) {
  if (!skill) return null;
  const who = skill.exceptionBy === "customer" ? "your team" : "Black 4";
  if (required && skillsIsOn(skill)) return "Part of how Black 4 works: always on";
  if (skill.reason === "added") return `Turned on by ${who}`;
  if (skill.reason === "removed") return `Turned off by ${who}`;
  return null;
}

/** Status chip for a skill (on, waiting on tools, or off). */
function skillsStateChip(skill) {
  if (skill?.state === "on") return { label: "On", tone: "good" };
  if (skill?.state === "waiting") {
    const missing = Array.isArray(skill.missing) && skill.missing.length ? skill.missing.join(", ") : "a tool";
    return { label: `Needs ${missing}`, tone: "amber" };
  }
  return { label: "Off", tone: undefined };
}

/** Normalize a custom skill name to lowercase kebab-case, prefixed with teamSlug when team-owned. */
function skillsSlugify(raw, teamSlug = "") {
  const cleaned = String(raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) return "";
  const slug = String(teamSlug ?? "").trim().toLowerCase();
  if (!slug) return cleaned;
  const prefix = `${slug}-`;
  return cleaned.startsWith(prefix) ? cleaned : `${prefix}${cleaned}`;
}

/** Whether a skill matches a free-text search query. */
function skillsSearchMatch(skill, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    skill?.name,
    skill?.description,
    skill?.folder,
    skill?.team,
    ...(Array.isArray(skill?.needs) ? skill.needs : []),
    ...(Array.isArray(skill?.missing) ? skill.missing : []),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

/** Jobs on this business that reference a given skill name. */
function skillsJobsUsing(jobs, skillName) {
  if (!Array.isArray(jobs) || !skillName) return [];
  const wanted = String(skillName).toLowerCase();
  return jobs.filter((job) =>
    Array.isArray(job?.skills) && job.skills.some((s) => String(s?.name ?? s ?? "").toLowerCase() === wanted),
  );
}

/** Validate a custom skill draft before saving. Matches Platform Control SKILL_LIMITS. Returns an error string or "". */
function skillsValidateDraft({ name, description, body, isNew = true } = {}) {
  const slug = String(name ?? "").trim();
  if (!slug) return "Give the skill a short name, like weekly-sales-summary.";
  if (slug.length > 64 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return "Use lowercase letters, numbers, and single hyphens (up to 64 characters).";
  if (isNew && !String(description ?? "").trim()) return "Describe when agents should use this skill.";
  if (String(description ?? "").trim().length > 1200) return "Keep the description under 1200 characters.";
  if (isNew && !String(body ?? "").trim()) return "Add instructions for what the skill should do.";
  return "";
}

/** Parse comma-separated tool type needs cleanly. */
function skillsParseNeeds(raw) {
  return [...new Set(
    String(raw ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  )].slice(0, 10);
}
