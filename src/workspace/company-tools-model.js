// ---- Black 4 Company: which tools and data one person, group or invitation gets ----
// Zero React, zero network. Platform Control checks every change; this keeps a choice
// whole while it's edited, and says up front what it would refuse.

/** How far one tool goes, weakest first. The index is the level `toolsLevel` counts. */
const COMPANY_LEVELS = Object.freeze([{ id: "none", label: "No access" }, { id: "reports", label: "Reports only" }, { id: "read", label: "Read only" }, { id: "edit", label: "Read and edit" }]);
const COMPANY_FINANCE = "financial";

/** A saved choice as the editor holds it: only tools that are still connected, every list present.
 * Both lists are always sent back: one left out keeps the level saved before. */
export function companyToolSelection(saved, tools) {
  const known = new Set((tools ?? []).map((tool) => tool.id)), keep = (ids) => (ids ?? []).filter((id) => known.has(id));
  if (!saved || saved.all) return { all: true, allowed: [], readOnly: [], warehouseOnly: [] };
  return { all: false, allowed: keep(saved.allowed), readOnly: keep(saved.readOnly), warehouseOnly: keep(saved.warehouseOnly) };
}
/** Choosing "only the tools you pick" starts from what they have now, so nothing is taken away by the click. */
export const companyToolMode = (value, all, tools) => all ? companyToolSelection(null, tools)
  : value.all ? { all: false, allowed: (tools ?? []).map((tool) => tool.id), readOnly: [], warehouseOnly: [] } : value;
/** One tool moved to one level, the rest untouched. */
export function companySetLevel(value, id, level) {
  const without = (ids) => (ids ?? []).filter((other) => other !== id);
  return { all: false, allowed: level === "none" ? without(value.allowed) : [...without(value.allowed), id],
    readOnly: level === "read" ? [...without(value.readOnly), id] : without(value.readOnly),
    warehouseOnly: level === "reports" ? [...without(value.warehouseOnly), id] : without(value.warehouseOnly) };
}
const companySameTools = (a, b) => a.all === b.all && ["allowed", "readOnly", "warehouseOnly"].every((key) => [...a[key]].sort().join("\n") === [...b[key]].sort().join("\n"));

/** The groups this person is in. */
const companyGroupsOf = (access, userId) => (access?.toolAccess?.groups ?? []).filter((group) => (group.members ?? []).includes(userId));
const companyOwnTools = (access, userId) => (access?.toolAccess?.people ?? []).find((p) => p.workosUserId === userId) ?? { all: true };

/** What the signed-in Admin holds, as a level for each tool. `null`: everything, which is Black 4 staff, and anyone
 * this can't place, since Platform Control checks the change itself. People give only what they have. */
export function companyMyLevels(access, viewerEmail, staff = false) {
  const me = staff ? null : (access?.memberships ?? []).find((m) => m.status === "active" && !m.agent && m.kind !== "agent" && m.actorKind !== "agent" && m.isAgent !== true && companyEmail(m.email) === companyEmail(viewerEmail));
  if (!me) return null;
  const held = [companyOwnTools(access, me.workosUserId), ...companyGroupsOf(access, me.workosUserId)];
  if (held.some((selection) => selection.all)) return null;
  return (id) => Math.max(...held.map((selection) => toolsLevel(selection, id)));
}

/** The levels one tool can be set to. Finance uploads are only ever read. One above the Admin's own is shown but can't be picked. */
export function companyLevelOptions(tool, current, mine) {
  return COMPANY_LEVELS.map((level, at) => ({ ...level, at })).filter((level) => tool.provider !== COMPANY_FINANCE || (level.id !== "edit" && (level.id !== "reports" || current === "reports")))
    .map(({ at, ...level }) => mine && at > mine(tool.id) ? { ...level, unavailable: true, detail: "More than you have" } : level);
}
const companyLevelOf = (value, tool) => {
  const level = COMPANY_LEVELS[toolsLevel(value, tool.id)].id;
  return tool.provider === COMPANY_FINANCE && level === "edit" ? "read" : level;
};
/** Tools in a choice that go further than the Admin's own. A choice is saved whole, so Platform Control refuses it while one is there. */
export const companyBeyondMine = (value, tools, mine) => !mine ? [] : (tools ?? []).filter((tool) => toolsLevel(value, tool.id) > mine(tool.id));

/** Copies a named team's tools into a single agent-seat tool scope.
 * Fails closed: drops reports-only (`warehouseOnly`) tools because agent tool caps cannot represent them,
 * and caps or drops anything above the signed-in Admin's own levels (`mine`). */
export function companyAgentTeamPreset(team, tools, mine = null) {
  const known = Array.isArray(tools) ? tools : [];
  const labelOf = (id) => known.find((t) => t.id === id)?.label ?? id;
  const preset = companyToolSelection(team, known);
  const skippedReportsOnly = [];
  const cappedByMine = [];
  if (preset.all) {
    if (!mine) {
      return { tools: { all: true, allowed: [], readOnly: [], warehouseOnly: [] }, skippedReportsOnly, cappedByMine };
    }
    const allowed = [];
    const readOnly = [];
    for (const tool of known) {
      const myLevel = mine(tool.id);
      const teamLevel = tool.provider === COMPANY_FINANCE ? 2 : 3;
      if (myLevel === 1) {
        skippedReportsOnly.push(tool.label);
        continue;
      }
      if (myLevel < 2) {
        cappedByMine.push(tool.label);
        continue;
      }
      const level = Math.min(teamLevel, myLevel);
      if (level < teamLevel) cappedByMine.push(tool.label);
      allowed.push(tool.id);
      if (level === 2) readOnly.push(tool.id);
    }
    return { tools: { all: false, allowed, readOnly, warehouseOnly: [] }, skippedReportsOnly, cappedByMine };
  }
  const warehouseSet = new Set(preset.warehouseOnly ?? []);
  const readOnlySet = new Set(preset.readOnly ?? []);
  const allowed = [];
  const readOnly = [];
  for (const id of preset.allowed ?? []) {
    if (warehouseSet.has(id)) {
      skippedReportsOnly.push(labelOf(id));
      continue;
    }
    const tool = known.find((t) => t.id === id);
    const teamLevel = readOnlySet.has(id) || tool?.provider === COMPANY_FINANCE ? 2 : 3;
    const myLevel = mine ? mine(id) : 3;
    if (myLevel < 2) {
      if (myLevel === 1) skippedReportsOnly.push(labelOf(id));
      else cappedByMine.push(labelOf(id));
      continue;
    }
    const level = Math.min(teamLevel, myLevel);
    if (level < teamLevel) cappedByMine.push(labelOf(id));
    allowed.push(id);
    if (level === 2) readOnly.push(id);
  }
  return { tools: { all: false, allowed, readOnly, warehouseOnly: [] }, skippedReportsOnly, cappedByMine };
}

/** What a person's groups already give them for one tool, in words, or null. */
export function companyThroughGroups(groups, tool) {
  const giving = groups.map((group) => ({ name: group.name, level: toolsLevel(group, tool.id) })).filter((group) => group.level);
  if (!giving.length) return null;
  const top = Math.max(...giving.map((group) => group.level)), level = tool.provider === COMPANY_FINANCE && top === 3 ? 2 : top;
  return `${COMPANY_LEVELS[level].label} through ${giving.map((group) => group.name).join(", ")}`;
}

/** A person's data areas: their own setting if they have one, and what they get without it. */
export function companyPersonData(dataAccess, access, userId) {
  const policies = Array.isArray(dataAccess?.policies) ? dataAccess.policies : [];
  const own = policies.find((p) => p?.subject?.kind === "person" && p.subject.workosUserId === userId)?.selection ?? null;
  const groups = companyGroupsOf(access, userId).map((group) => accessGroupPolicy(dataAccess, group.groupId)).filter(Boolean);
  const inherited = !groups.length ? accessCompanyPolicy(dataAccess) ?? { all: true, areas: [] }
    : groups.some((group) => group.all) ? { all: true, areas: [] } : { all: false, areas: [...new Set(groups.flatMap((group) => group.areas ?? []))].sort() };
  return { own, inherited, from: groups.length ? "groups" : "company" };
}
const COMPANY_UNSORTED = "other.unclassified", COMPANY_MARKETING = { "google-marketing": ["google_ads", "ga4", "gsc"], "meta-ads": ["meta_ads"], ahrefs: ["ahrefs"] };
/** The areas worth asking about: those of a connected tool, any already chosen, and data nobody has sorted yet. */
export function companyDataAreas(areas, tools, chosen = []) {
  const providers = new Set((tools ?? []).map((tool) => tool.provider));
  const marketing = new Set([...providers].flatMap((provider) => COMPANY_MARKETING[provider] ?? []).map((key) => `marketing.${key}`));
  return (Array.isArray(areas) ? areas : []).filter((area) => providers.has(area.source) || marketing.has(area.id) || area.source === "other" || chosen.includes(area.id));
}
/** Picking areas starts from what they can read now, less unsorted data, and never with more than the Admin holds. */
export const companyStartAreas = (selection, areas, mine) => (selection.all ? (areas ?? []).map((area) => area.id).filter((id) => id !== COMPANY_UNSORTED) : selection.areas ?? []).filter((id) => accessCanGrantArea(mine, id));
const companySameData = (a, b) => (!a || !b) ? a === b : a.all === b.all && (a.all || [...(a.areas ?? [])].sort().join("\n") === [...(b.areas ?? [])].sort().join("\n"));
