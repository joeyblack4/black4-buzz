// ---- Black 4 Reports: what jobs tell you, apart from the Reviews you decide ----
// A report (list_reviews kind "report") is only read: nothing to approve. Each
// job's newest report leads; a report nobody has read yet is "new".

/** The job a report came from: list_reviews' job {id, name}, or the producer's job. */
function reportsJobOf(report) {
  const job = report?.job ?? null;
  if (job && typeof job === "object" && job.id) return { jobId: String(job.id), jobName: String(job.name || "Job") };
  const made = report?.producer?.job ?? null;
  if (made && typeof made === "object" && made.jobId) return { jobId: String(made.jobId), jobName: String(made.jobName || made.name || "Job") };
  return null;
}

/** New to you: you haven't read or cleared this version (mark_report).
 * An older Platform Control without boolean read: fall back to pendingDecisions > 0. */
function reportsIsNew(report) {
  if (!report || report.voided) return false;
  if (report.done === true || report.read === true) return false;
  if (report.read === false) return true;
  return Number(report.pendingDecisions ?? 0) > 0;
}

/** One-line executive takeaway when Platform Control supplies it; never relies on staff-only latestNote. */
function reportsTakeaway(report) {
  const raw = typeof report?.takeaway === "string" ? report.takeaway.replace(/\s+/g, " ").trim() : "";
  return raw || null;
}

/** Row second line: executive takeaway first, falling back to job name or chat origin. */
function reportsRowSubtitle(report) {
  return reportsTakeaway(report) || reportsJobOf(report)?.jobName || "Asked for in chat";
}

/** Quiet metadata chips for one report row: New/Read/Done status, plus job name when takeaway takes the second line. */
function reportsRowChips(report) {
  const chips = [];
  if (reportsIsNew(report)) chips.push({ label: "New", tone: "blue" });
  else if (reportsIsDone(report)) chips.push({ label: "Done" });
  else chips.push({ label: "Read" });
  if (reportsTakeaway(report)) {
    const source = reportsJobOf(report)?.jobName || "Asked for in chat";
    const title = String(report?.title || "").toLowerCase();
    if (source && !title.includes(source.toLowerCase())) chips.push({ label: source });
  }
  return chips;
}

/** Off your list: you marked this version Done. A newer version comes back. */
function reportsIsDone(report) {
  return report?.done === true;
}

/** The agent that made a report, when its harness names its key ("… [nostr:<hex>]"). */
function reportsAgentOf(report) {
  const producer = report?.producer ?? null;
  const match = /nostr:([0-9a-f]{64})/i.exec(String(producer?.harness ?? ""));
  if (!match) return null;
  return { pubkey: match[1].toLowerCase(), name: String(producer?.agent || "").trim() || null };
}

const reportsTime = (report) => {
  const ms = Date.parse(report?.updatedAt ?? "");
  return Number.isFinite(ms) ? ms : 0;
};

/** One entry per job, newest report first inside it, jobs ordered by their newest report.
 * Reports made outside any job sit under "Asked for in chat". */
function reportsByJob(reports = [], { showDone = true } = {}) {
  const groups = new Map();
  for (const report of Array.isArray(reports) ? reports : []) {
    if (!report || report.voided) continue;
    if (!showDone && reportsIsDone(report)) continue;
    const job = reportsJobOf(report);
    const key = job ? `job:${job.jobId}` : "chat";
    let group = groups.get(key);
    if (!group) {
      group = { key, jobId: job?.jobId ?? null, name: job?.jobName ?? "Asked for in chat", reports: [] };
      groups.set(key, group);
    }
    group.reports.push(report);
  }
  return [...groups.values()].map((group) => {
    const reports = [...group.reports].sort((a, b) => reportsTime(b) - reportsTime(a));
    return { ...group, reports, latest: reports[0], unread: reports.filter(reportsIsNew).length };
  }).sort((a, b) => reportsTime(b.latest) - reportsTime(a.latest));
}

function reportsUnreadCount(reports = []) {
  return (Array.isArray(reports) ? reports : []).filter(reportsIsNew).length;
}

function reportsSearch(groups, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return groups;
  return groups.filter((group) => [group.name, ...group.reports.map((r) => `${r.title ?? ""} ${r.takeaway ?? ""} ${r.latestNote ?? ""}`)]
    .join(" ").toLowerCase().includes(q));
}

/** Filter and order reports for the inbox rail: New first, then Read, then Done; newest updatedAt first inside each. */
function reportsFilter(reports = [], { showDone = false, query = "" } = {}) {
  const q = String(query ?? "").trim().toLowerCase();
  const rank = (r) => (reportsIsNew(r) ? 0 : reportsIsDone(r) ? 2 : 1);
  return (Array.isArray(reports) ? reports : [])
    .filter((r) => r && !r.voided
      && (showDone || !reportsIsDone(r))
      && (!q || [r.title, r.takeaway, r.latestNote, reportsJobOf(r)?.jobName].join(" ").toLowerCase().includes(q)))
    .sort((a, b) => rank(a) - rank(b) || reportsTime(b) - reportsTime(a) || String(a.id || "").localeCompare(String(b.id || "")));
}

/** Preserve the current visible order for active reports after marking one Read during this visit
 * so older reports stay in place instead of jumping down a long list. */
function reportsApplyPinnedOrder(shown = [], pinnedIds = []) {
  const list = Array.isArray(shown) ? shown : [];
  if (!Array.isArray(pinnedIds) || !pinnedIds.length || list.length <= 1) return list;
  const rank = new Map();
  pinnedIds.forEach((id, idx) => { if (id && !rank.has(id)) rank.set(id, idx); });
  const pinnedActive = [];
  const unpinnedActive = [];
  const done = [];
  for (const r of list) {
    if (reportsIsDone(r)) done.push(r);
    else if (rank.has(r.id)) pinnedActive.push(r);
    else unpinnedActive.push(r);
  }
  pinnedActive.sort((a, b) => rank.get(a.id) - rank.get(b.id));
  return [...unpinnedActive, ...pinnedActive, ...done];
}

/** Group already-filtered reports into New, Read, and Done sections for clean inbox scanning.
 * When `preserveOrder` is true (user just marked a report Read in place), keep active items in one
 * ordered Inbox group so the row stays visually anchored at its exact position. */
function reportsSections(shown = [], { preserveOrder = false } = {}) {
  const list = Array.isArray(shown) ? shown : [];
  if (preserveOrder) {
    const inbox = [];
    const done = [];
    for (const r of list) {
      if (reportsIsDone(r)) done.push(r);
      else inbox.push(r);
    }
    const sections = [];
    if (inbox.length) {
      const unread = inbox.filter(reportsIsNew).length;
      sections.push({ id: "inbox", label: unread ? `Inbox · ${unread} new` : "Inbox", items: inbox });
    }
    if (done.length) sections.push({ id: "done", label: "Done", items: done });
    return sections;
  }
  const fresh = [];
  const read = [];
  const done = [];
  for (const r of list) {
    if (reportsIsNew(r)) fresh.push(r);
    else if (reportsIsDone(r)) done.push(r);
    else read.push(r);
  }
  const sections = [];
  if (fresh.length) sections.push({ id: "new", label: "New", items: fresh });
  if (read.length) sections.push({ id: "read", label: "Read", items: read });
  if (done.length) sections.push({ id: "done", label: "Done", items: done });
  return sections;
}

/** Next report to open after marking currentId Done, so the reader advances smoothly instead of stalling. */
function reportsNextIdAfterDone(shown = [], currentId = null) {
  const list = Array.isArray(shown) ? shown : [];
  const idx = list.findIndex((r) => r?.id === currentId);
  if (idx < 0) return list.find((r) => r && !reportsIsDone(r))?.id ?? null;
  for (let i = idx + 1; i < list.length; i += 1) {
    if (list[i] && !reportsIsDone(list[i])) return list[i].id;
  }
  for (let i = idx - 1; i >= 0; i -= 1) {
    if (list[i] && !reportsIsDone(list[i])) return list[i].id;
  }
  return null;
}

/** One job's reports for its page: the newest (done or not), how many, and how many are new to you. */
function reportsLatestForJob(reports = [], jobId = null) {
  const mine = (Array.isArray(reports) ? reports : []).filter((r) => r && !r.voided && jobId && reportsJobOf(r)?.jobId === jobId)
    .sort((a, b) => reportsTime(b) - reportsTime(a));
  return { latest: mine[0] ?? null, count: mine.length, unread: mine.filter(reportsIsNew).length };
}
