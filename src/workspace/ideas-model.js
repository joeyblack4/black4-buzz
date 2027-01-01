// ---- Black 4 Ideas: pure backlog model (34_IDEAS.md, 696 contract) ----------
// Zero React, zero network. An idea is a job with status "idea" and a backlog
// position. Ideas never show "Needs an agent", "Late", or "Ran out of time".

/** True when a job is in the ideas backlog. */
export function workIsIdea(job) {
  return job?.status === "idea";
}

/** Ordered ideas from `list_standing_work({ businessId, status: "idea" })`. */
export function ideasList(data) {
  if (!Array.isArray(data?.jobs)) return [];
  return data.jobs.filter((job) => job && typeof job.id === "string" && job.id);
}

/** Count for the Ideas tab badge: loaded list wins, then server `ideaCount`. */
export function ideasCount(goalsData, ideasData) {
  if (Array.isArray(ideasData?.jobs)) return ideasData.jobs.filter((job) => job?.id).length;
  if (typeof ideasData?.ideaCount === "number" && Number.isFinite(ideasData.ideaCount)) {
    return Math.max(0, Math.floor(ideasData.ideaCount));
  }
  if (typeof goalsData?.ideaCount === "number" && Number.isFinite(goalsData.ideaCount)) {
    return Math.max(0, Math.floor(goalsData.ideaCount));
  }
  return 0;
}

/** Assigned agent name on an idea for `businessId`, or null when none is set. */
export function ideasAgentName(idea, businessId) {
  const fromMap = businessId && idea?.businessAgents && typeof idea.businessAgents === "object"
    ? idea.businessAgents[businessId]
    : null;
  const raw = fromMap ?? idea?.agent ?? null;
  const name = typeof raw?.name === "string" ? raw.name.trim() : "";
  return name || null;
}

/** Goal titles linked to an idea, resolved against `goalsData.goals`. */
export function ideasGoalLabels(idea, goalsData) {
  const paths = Array.isArray(idea?.goalPaths) ? idea.goalPaths : [];
  if (!paths.length) return [];
  const goals = Array.isArray(goalsData?.goals) ? goalsData.goals : [];
  const byPath = new Map(goals.filter((g) => g?.path).map((g) => [g.path, g.title || g.path]));
  return paths.map((p) => byPath.get(p) || p).filter(Boolean);
}

/** Plain-language one-line subtitle for an idea row (never attention/late copy). */
export function ideasSubtitle(idea, goalsData, businessId) {
  const bits = [];
  const why = typeof idea?.why === "string" ? idea.why.trim() : "";
  const summary = typeof idea?.summary === "string" ? idea.summary.trim() : "";
  if (why) bits.push(why);
  else if (summary) bits.push(summary);
  const agent = ideasAgentName(idea, businessId);
  if (agent) bits.push(`Planned for ${agent}`);
  const goals = ideasGoalLabels(idea, goalsData);
  if (!bits.length && goals.length) bits.push(goals[0]);
  return bits.join(" · ");
}

/**
 * Target `beforeIdeaId` for dragging `draggedId` onto `targetId`.
 * Moving down places `draggedId` immediately after `targetId`; moving up places
 * it immediately before `targetId`. Returns `{ changed: false }` for no-ops.
 */
export function ideasReorderTarget(ideas, draggedId, targetId) {
  const list = Array.isArray(ideas) ? ideas : [];
  if (!draggedId || !targetId || draggedId === targetId) return { changed: false, beforeIdeaId: null };
  const from = list.findIndex((item) => item?.id === draggedId);
  const to = list.findIndex((item) => item?.id === targetId);
  if (from < 0 || to < 0 || from === to) return { changed: false, beforeIdeaId: null };
  const beforeIdeaId = from < to ? (list[to + 1]?.id ?? null) : targetId;
  if (beforeIdeaId === draggedId) return { changed: false, beforeIdeaId: null };
  return { changed: true, beforeIdeaId };
}

/**
 * Target `beforeIdeaId` for moving `ideaId` by `delta` (`-1`, `+1`, `"top"`, `"bottom"`).
 */
export function ideasMoveStep(ideas, ideaId, delta) {
  const list = Array.isArray(ideas) ? ideas : [];
  const index = list.findIndex((item) => item?.id === ideaId);
  if (index < 0 || list.length < 2) return { changed: false, beforeIdeaId: null };
  if (delta === "top") {
    if (index === 0) return { changed: false, beforeIdeaId: null };
    return { changed: true, beforeIdeaId: list[0].id };
  }
  if (delta === "bottom") {
    if (index === list.length - 1) return { changed: false, beforeIdeaId: null };
    return { changed: true, beforeIdeaId: null };
  }
  if (delta === -1) {
    if (index === 0) return { changed: false, beforeIdeaId: null };
    return { changed: true, beforeIdeaId: list[index - 1].id };
  }
  if (delta === 1) {
    if (index >= list.length - 1) return { changed: false, beforeIdeaId: null };
    return { changed: true, beforeIdeaId: list[index + 2]?.id ?? null };
  }
  return { changed: false, beforeIdeaId: null };
}

/** Optimistically apply a reorder (`beforeIdeaId === null` moves to the end). */
export function ideasApplyOrder(ideas, movedId, beforeIdeaId) {
  const list = Array.isArray(ideas) ? [...ideas] : [];
  const from = list.findIndex((item) => item?.id === movedId);
  if (from < 0) return list;
  const [item] = list.splice(from, 1);
  if (beforeIdeaId == null) {
    list.push(item);
    return list;
  }
  const at = list.findIndex((other) => other?.id === beforeIdeaId);
  if (at < 0) list.push(item);
  else list.splice(at, 0, item);
  return list;
}

/** Filter backlog ideas by search words and optional goal path, keeping order. */
export function ideasFilter(ideas, { search = "", goalPath = null, goalsData = null, businessId = null } = {}) {
  const list = Array.isArray(ideas) ? ideas : [];
  const query = String(search ?? "").trim().toLowerCase();
  const words = query ? query.split(/\s+/).filter(Boolean) : [];
  const lowerGoal = goalPath ? String(goalPath).toLowerCase() : "";
  return list.filter((idea) => {
    if (!idea?.id) return false;
    if (lowerGoal) {
      const paths = Array.isArray(idea.goalPaths) ? idea.goalPaths : [];
      if (!paths.some((p) => String(p).toLowerCase() === lowerGoal)) return false;
    }
    if (!words.length) return true;
    const haystack = [
      idea.name,
      idea.summary,
      idea.why,
      ideasAgentName(idea, businessId),
      ...ideasGoalLabels(idea, goalsData),
    ].filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** Open non-idea jobs a user can join an idea into, ranked by search / name overlap. */
export function ideasJoinCandidates(goalsData, idea, search = "") {
  const excludeId = idea?.id ?? null;
  const all = workAllJobs(goalsData).filter((job) => job?.id && job.id !== excludeId && job.status !== "done" && job.status !== "idea");
  const q = String(search ?? "").trim().toLowerCase();
  const queryWords = q ? q.split(/\s+/).filter(Boolean) : [];
  const ideaWords = new Set(String(`${idea?.name ?? ""} ${idea?.why ?? ""} ${idea?.summary ?? ""}`).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const filtered = queryWords.length
    ? all.filter((job) => {
        const hay = [job.name, job.summary, job.why, job.agent?.name].filter(Boolean).join(" ").toLowerCase();
        return queryWords.every((w) => hay.includes(w));
      })
    : all;
  return filtered
    .map((job) => {
      let score = 0;
      const hay = new Set(String(`${job.name ?? ""} ${job.summary ?? ""}`).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
      for (const w of ideaWords) if (hay.has(w)) score += 1;
      if (job.status === "active") score += 0.25;
      return { job, score };
    })
    .sort((a, b) => b.score - a.score || String(a.job.name ?? "").localeCompare(String(b.job.name ?? "")))
    .map((entry) => entry.job);
}

/** Who may add, order, or start ideas: same rights as changing jobs today. */
export function ideasMayManage(access) {
  return Boolean(!access || access.staff || access.manage || access.create);
}

/** Who may act on a specific idea (start, join, not doing). */
export function ideasMayAct(idea, businessId, access) {
  if (!idea) return false;
  if (!access) return true;
  if (access.staff || access.manage) return true;
  if (idea.personal) {
    if (idea.owner && access.email) return String(idea.owner).trim().toLowerCase() === access.email;
    return Boolean(idea.mine);
  }
  return Boolean(access.create && jobAtOneBusiness(idea, businessId));
}
