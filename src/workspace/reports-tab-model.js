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

/** Plain-text source label for a report row ("From Sales watch" or "Asked for in chat"),
 * omitted when the job name is already present in the report title. */
function reportsRowSource(report) {
  const jobName = reportsJobOf(report)?.jobName || null;
  if (!jobName) return "Asked for in chat";
  const title = String(report?.title || "").toLowerCase();
  if (title.includes(jobName.toLowerCase())) return null;
  return `From ${jobName}`;
}

/** True when the report body opens with the same sentence as the takeaway, so the reader never repeats it. */
function reportsBodyStartsWithTakeaway(text, takeaway) {
  const clean = (value) => String(value ?? "")
    .replace(/^[\s#>*_`"'“”]+/, "")
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/, "")
    .trim()
    .toLowerCase();
  const body = clean(text);
  const lead = clean(takeaway);
  if (!body || !lead) return false;
  return body.startsWith(lead);
}

/** Who a private report is kept to, in words: "you" alone (asked for in chat, or your own job's), or the people a
 * private job names. Null: everyone at the company, as always from an older Platform Control. */
function reportsKeptTo(report) {
  if (report?.private === "you") return "Private: nobody else at your company can see this report";
  if (report?.private === "named") return "Private: only the people it's for can see it";
  return null;
}

/** Row second line: plain-text source + executive takeaway, falling back to source alone. */
function reportsRowSubtitle(report) {
  const takeaway = reportsTakeaway(report);
  const source = reportsRowSource(report);
  if (report?.private) return ["Private", source, takeaway].filter(Boolean).join(" · ");
  if (takeaway) return source ? `${source} · ${takeaway}` : takeaway;
  return source || reportsJobOf(report)?.jobName || "Asked for in chat";
}

/** Optional status chips for a report row. Normal rows show plain text only (no chips). */
function reportsRowChips(report, { showStatus = false } = {}) {
  const chips = [];
  if (showStatus === true) {
    if (reportsIsNew(report)) chips.push({ label: "New", tone: "blue" });
    else if (reportsIsDone(report)) chips.push({ label: "Done" });
    else chips.push({ label: "Read" });
  } else if (showStatus === "read-only" && !reportsIsNew(report) && !reportsIsDone(report)) {
    chips.push({ label: "Read" });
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

function reportsSearchHaystack(report) {
  const goals = Array.isArray(report?.goals) ? report.goals.map((g) => g?.title).filter(Boolean) : [];
  return [
    report?.title,
    report?.takeaway,
    report?.latestNote,
    reportsJobOf(report)?.jobName || "Asked for in chat",
    report?.producer?.agent,
    ...goals,
  ].filter(Boolean).join(" ").toLowerCase();
}

function reportsSearchWords(query) {
  return String(query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
}

function reportsSearch(groups, query) {
  const words = reportsSearchWords(query);
  if (!words.length) return groups;
  return groups.filter((group) => {
    const text = [group.name, ...group.reports.map(reportsSearchHaystack)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** Filter and order reports for the inbox rail: New first, then Read, then Done; newest updatedAt first inside each. */
function reportsFilter(reports = [], { showDone = false, query = "" } = {}) {
  const words = reportsSearchWords(query);
  const rank = (r) => (reportsIsNew(r) ? 0 : reportsIsDone(r) ? 2 : 1);
  return (Array.isArray(reports) ? reports : [])
    .filter((r) => r && !r.voided
      && (showDone || !reportsIsDone(r))
      && (!words.length || (() => {
        const hay = reportsSearchHaystack(r);
        return words.every((word) => hay.includes(word));
      })()))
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
