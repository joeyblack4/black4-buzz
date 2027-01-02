// ---- Black 4 Jobs & Skills: Buzz UI kit screens ------------------------------
// On-demand and recurring jobs for the business (living brief, embedded live Buzz
// threads, reviews, reports, pause/resume, and skill folders). Drawn strictly
// with kit/buzz-ui.js.

/** Agent notes name records by ID ("published as rv_h1q-vVgf ('Sales…')"). People
 * can't use one, so it goes, with the word that led to it and a bracket explaining it.
 * An ID inside a link's address stays: the link still has to open. */
export function jobsWithoutIds(text) {
  return String(text ?? "")
    .replace(/[ \t]{0,4}(?<![\w/&?.-])\b(?:run|job|asset|review|business|standing_work|thread|event|message|channel|user|actor)_?id[ \t]{0,4}[:=][ \t]{0,4}[\w.-]*\w/gi, "").replace(
    /(?:[ \t]{1,4}(?:as|id|ref|review|run|job))?[ \t]{0,4}(?<![\w/=&?.-])(`?)(?:sw|swt|swr|swu|swl|run|rv|rev|rva|biz|usr|act|evt)_(?=[\w-]*[A-Z0-9])[A-Za-z0-9][\w-]{3,}\1(?:[ \t]{0,4}\((?:[^()\n]|\([^()\n]*\))*(?:\)|$))?/gm, "")
    .replace(/\([ \t]{0,4}\)/g, "").replace(/[ \t]{1,4}([,.;:!?])/g, "$1");
}

/** "weekdays at 07:30 (America/Los_Angeles)" as a person says it. The zone
 * shows only when it isn't the viewer's own. */
export function jobsScheduleWords(text, { timeZone } = {}) {
  const raw = String(text ?? "").trim();
  if (!raw) return "";
  let own = timeZone;
  if (!own) { try { own = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {} }
  const words = raw
    .replace(/\s*\(([A-Za-z]+(?:\/[A-Za-z_+-]+)+|UTC)\)/g, (_, zone) => zone === own ? "" : zone === "UTC" ? " UTC" : ` ${zone.split("/").pop().replace(/_/g, " ")} time`)
    .replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]m)/gi, (_, hour, minute) => `${Number(hour) % 12 || 12}:${minute} ${Number(hour) < 12 ? "AM" : "PM"}`);
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Strip raw internal IDs (run_id=..., sw_..., UUIDs, long hex hashes) from at-a-glance lines
 * while keeping plain human words readable. */
export function jobsSanitizeLine(text, max = 140) {
  const raw = jobsNoteLine(jobsWithoutIds(text), max * 2).line;
  if (!raw) return "";
  const cleaned = raw
    .replace(/\b(?:run|job|asset|review|business|standing_work|thread|event|message|channel|user|actor)_?id\s*[:=]\s*[a-zA-Z0-9._-]+/gi, "")
    .replace(/\b(?:sw|swt|swr|swu|swl|run|rv|rev|rva|biz|usr|act|evt)_[a-zA-Z0-9]{4,}\b/g, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "")
    .replace(/\b[a-f0-9]{16,}\b/gi, "")
    .replace(/\(\s*(?:[,;:\-·]\s*)*\)/g, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s\-–—·,:;]+|[\s\-–—·,:;]+$/g, "")
    .trim();
  if (!cleaned) return "";
  return workUpdateHeadline(cleaned, max);
}

/** Human local date and time ("Today, 9:04 AM", "Yesterday, 4:15 PM", "Tomorrow, 9:00 AM", "Dec 12, 9:04 AM").
 * Returns null for missing or invalid timestamps. Never fabricates a date. */
export function jobsFormatLocalTime(iso, nowMs = Date.now(), { timeZone } = {}) {
  const ms = typeof iso === "number" ? iso : Date.parse(iso ?? "");
  if (!Number.isFinite(ms)) return null;
  try {
    const zoneOpt = timeZone ? { timeZone } : {};
    const dayParts = (val) => {
      const parts = new Intl.DateTimeFormat("en-CA", { ...zoneOpt, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(val));
      const pick = (type) => Number(parts.find((p) => p.type === type)?.value ?? 0);
      return { y: pick("year"), m: pick("month"), d: pick("day") };
    };
    const t = dayParts(ms);
    const n = dayParts(nowMs);
    const dayDiff = Math.round((Date.UTC(t.y, t.m - 1, t.d) - Date.UTC(n.y, n.m - 1, n.d)) / 86400000);
    const clock = new Intl.DateTimeFormat(undefined, { ...zoneOpt, hour: "numeric", minute: "2-digit" }).format(new Date(ms));
    if (dayDiff === 0) return `Today, ${clock}`;
    if (dayDiff === -1) return `Yesterday, ${clock}`;
    if (dayDiff === 1) return `Tomorrow, ${clock}`;
    const dateFmt = new Intl.DateTimeFormat(undefined, {
      ...zoneOpt,
      month: "short",
      day: "numeric",
      ...(t.y !== n.y ? { year: "numeric" } : {}),
    }).format(new Date(ms));
    return `${dateFmt}, ${clock}`;
  } catch {
    return null;
  }
}

/** Readable, business-scoped outcome for a single run. Never implies success unless completed. */
export function jobsRunOutcome(run, businessId = null) {
  const rows = Array.isArray(run?.businesses) ? run.businesses : [];
  const scoped = businessId ? (rows.find((entry) => entry?.businessId === businessId) ?? null) : (rows.length === 1 ? rows[0] : null);
  const state = run?.state ?? null;
  if (state === "running") {
    return { label: "Running now", shortLabel: "Running", tone: "working", completed: false, succeeded: false, failed: false };
  }
  if (scoped?.decision === "skip" || state === "skipped") {
    const reason = WORK_SKIP[scoped?.skipReason ?? run?.skipReason] || "";
    return {
      label: reason ? `Skipped (${reason})` : "Skipped",
      shortLabel: "Skipped",
      tone: "stopped",
      completed: false,
      succeeded: false,
      failed: false,
    };
  }
  if (scoped?.outcome === "failed" || state === "failed") {
    return { label: "Failed", shortLabel: "Failed", tone: "down", completed: false, succeeded: false, failed: true };
  }
  if (state === "expired") {
    return { label: "Timed out", shortLabel: "Timed out", tone: "warning", completed: false, succeeded: false, failed: true };
  }
  if (state === "stopped") {
    return { label: "Stopped", shortLabel: "Stopped", tone: "stopped", completed: false, succeeded: false, failed: false };
  }
  if (scoped?.outcome === "no_action") {
    return { label: "Completed · nothing needed", shortLabel: "Nothing needed", tone: "ok", completed: true, succeeded: true, failed: false };
  }
  if (state === "partial") {
    return { label: "Partly completed", shortLabel: "Partly done", tone: "warning", completed: true, succeeded: false, failed: false };
  }
  if (scoped?.outcome === "done" || state === "succeeded") {
    return { label: "Completed", shortLabel: "Completed", tone: "ok", completed: true, succeeded: true, failed: false };
  }
  return { label: "Result not known", shortLabel: "Not known", tone: "unknown", completed: false, succeeded: false, failed: false };
}

const JOBS_RUN_HISTORY_CAP = 20;

/** Why a job needs attention, in one line. Empty when it doesn't. What stops the work comes first. */
export function jobsWhyAttention(job, nowMs = Date.now()) {
  if (!workNeedsAttention(job)) return "";
  if (job.health === "failing") return workResultText(job, nowMs);
  const missing = workMissingSkills(job);
  if (missing.length) return `Can't run until ${missing.map((skill) => skill.name).slice(0, 3).join(", ")} ${missing.length === 1 ? "is" : "are"} on`;
  const held = workHeldUpOn(job);
  if (held) {
    const said = jobsSanitizeLine(held.body, 90);
    const what = workHeldUpLabel(held);
    return said ? `${what}: ${said}` : what;
  }
  if (job.status === "blocked" || job.health === "blocked") {
    const said = jobsSanitizeLine(job.latestUpdate?.body, 80);
    return said ? `Marked as stuck. Last update: ${said}` : "Marked as stuck, waiting on something";
  }
  const agentNeed = workAgentNeed(job);
  if (agentNeed) return workBriefSummary(job, 110) || (workMissingAgent(job) ? "Waiting for someone to choose an agent" : agentNeed);
  if (job.health === "late") return `Missed its usual time. ${workResultText(job, nowMs)}`;
  return job.waitingReviews === 1 ? "A review is waiting for a decision" : `${job.waitingReviews} reviews are waiting for a decision`;
}

/** Honest one-line subtitle for a job row in Jobs lists and link cards.
 * Platform Control's get_goals_and_jobs `lastResult.at` records when the run started
 * (not when it finished), so never phrase it as a completion time unless an explicit
 * `finishedAt` timestamp is present. */
export function jobsListSubtitle(job, nowMs = Date.now()) {
  const why = jobsWhyAttention(job, nowMs);
  if (why) return why;
  if (!workIsProject(job)) return workResultText(job, nowMs);
  const next = job?.status === "paused" ? "" : jobsSanitizeLine(job?.nextStep?.text, 100);
  if (next) return `Next: ${next}`;
  return jobsSanitizeLine(job?.latestUpdate?.body, 110) || workBriefSummary(job, 110) || workResultText(job, nowMs);
}
/** When an on-demand job last moved. A recurring one's line already says. */
export const jobsListWhen = (job, nowMs = Date.now()) => workIsProject(job) && job?.latestUpdate?.body ? workAgo(job.latestUpdate.createdAt, nowMs) ?? undefined : undefined;

/** Honest, separate Last finished and Next run status for a recurring job.
 * Strictly requires a real `finishedAt` timestamp and completed state to report Last finished;
 * never implies success or completion from scheduled, started, or job updatedAt timestamps,
 * and never claims no run ever finished when only a capped recent-runs window is available. */
export function jobsRecurringStatus(job, full, runs = [], businessId = null, nowMs = Date.now(), { loading = false, timeZone } = {}) {
  const isIsoValid = (val) => typeof val === "string" && Number.isFinite(Date.parse(val));
  const fmt = (val) => jobsFormatLocalTime(val, nowMs, { timeZone });
  const runList = Array.isArray(runs) ? runs : [];
  const lastRun = full?.lastRun ?? null;
  const allCandidates = [...runList, ...(lastRun && !runList.some((r) => r?.id && r.id === lastRun.id) ? [lastRun] : [])];
  const historyWindowed = runList.length >= JOBS_RUN_HISTORY_CAP || Boolean(full?.runsTruncated);
  const historyComplete = Boolean(full) && runList.length > 0 && !historyWindowed;

  const completedRun = allCandidates.find((r) => isIsoValid(r?.finishedAt) && jobsRunOutcome(r, businessId).completed) ?? null;
  const latestRun = allCandidates[0] ?? null;
  const latestOutcome = latestRun ? jobsRunOutcome(latestRun, businessId) : null;
  const completedOutcome = completedRun ? jobsRunOutcome(completedRun, businessId) : null;

  let lastFinished;
  let latestAttempt = null;

  if (completedRun) {
    // What it did is the latest run's own line, just below: not said twice.
    const ago = workAgo(completedRun.finishedAt, nowMs);
    lastFinished = {
      title: "Last finished",
      value: fmt(completedRun.finishedAt),
      description: [completedOutcome.label === "Completed" ? null : completedOutcome.label, ago].filter(Boolean).join(" · ") || undefined,
      glyph: completedOutcome.succeeded ? "circleCheck" : "alert",
      alert: false,
    };
    if (latestRun && latestRun !== completedRun && latestRun.id !== completedRun.id) {
      const latestWhen = isIsoValid(latestRun.finishedAt)
        ? `Ended ${fmt(latestRun.finishedAt)}`
        : isIsoValid(latestRun.startedAt)
          ? `Started ${fmt(latestRun.startedAt)}`
          : null;
      latestAttempt = {
        title: latestOutcome.tone === "working" ? "Running now" : "Latest run",
        value: latestOutcome.tone === "working" ? "In progress" : latestOutcome.shortLabel,
        description: [latestOutcome.tone === "working" ? null : latestOutcome.label, latestWhen].filter(Boolean).join(" · "),
        glyph: latestOutcome.failed ? "alert" : "clock",
        alert: latestOutcome.failed,
      };
    }
  } else if (latestRun) {
    const started = isIsoValid(latestRun.startedAt) ? fmt(latestRun.startedAt) : null;
    const ended = isIsoValid(latestRun.finishedAt) ? fmt(latestRun.finishedAt) : null;
    // What it said is the latest result's own line, just below: not said twice.
    const scopeNote = historyWindowed
      ? `No completed run in the last ${runList.length} runs`
      : historyComplete
        ? null // the value says "None yet"
        : "Earlier runs not loaded";
    if (latestOutcome.tone === "working") {
      lastFinished = {
        title: "Last finished",
        value: "In progress",
        description: [started ? `Started ${started}` : "Running now", scopeNote].filter(Boolean).join(" · "),
        glyph: "clock",
        alert: false,
      };
    } else if (latestOutcome.completed && !ended) {
      // Completed state recorded without a completion timestamp: never show startedAt as finishedAt.
      lastFinished = {
        title: "Last finished",
        value: "Time not recorded",
        description: [latestOutcome.label, started ? `Started ${started}` : null].filter(Boolean).join(" · "),
        glyph: "clock",
        alert: false,
      };
    } else {
      lastFinished = {
        title: "Last finished",
        value: historyWindowed ? "None in recent runs" : historyComplete ? "None yet" : "Not in latest run",
        description: [latestOutcome.label, ended ? `Ended ${ended}` : started ? `Started ${started}` : null, scopeNote].filter(Boolean).join(" · "),
        glyph: latestOutcome.failed ? "alert" : "clock",
        alert: latestOutcome.failed,
      };
    }
  } else if (loading && !full) {
    lastFinished = {
      title: "Last finished",
      value: "Loading…",
      description: job?.lastResult?.state === "running" ? "Running now" : "Checking run history",
      glyph: "clock",
      alert: false,
    };
  } else if (job?.lastResult) {
    // get_goals_and_jobs lastResult.at is started_at (not finished_at): never claim completion time from it,
    // and never treat a single non-completed latest result as proof no earlier run ever completed.
    const state = job.lastResult.state;
    const stateWord = WORK_RESULT[state] ?? WORK_RESULT.unknown;
    const skip = state === "skipped" && job.lastResult.skipReason ? WORK_SKIP[job.lastResult.skipReason] : "";
    const label = skip ? `${stateWord} (${skip})` : stateWord;
    const started = isIsoValid(job.lastResult.at) ? fmt(job.lastResult.at) : null;
    const failed = ["failed", "expired"].includes(state);
    const completed = ["done", "no_action", "succeeded", "partial"].includes(state);
    lastFinished = {
      title: "Last finished",
      value: state === "running" ? "In progress" : completed ? "Time not recorded" : "Not in latest run",
      description: [
        label,
        started ? `Started ${started}` : null,
        completed ? null : "Earlier runs not loaded",
      ].filter(Boolean).join(" · "),
      glyph: failed ? "alert" : "clock",
      alert: failed,
    };
  } else if (!full) {
    lastFinished = {
      title: "Last finished",
      value: "No recent run",
      description: job?.status === "paused" ? "Paused · no recent run" : "Run history not loaded",
      glyph: "clock",
      alert: false,
    };
  } else {
    lastFinished = {
      title: "Last finished",
      value: "Not yet",
      description: job?.status === "paused" ? "Paused before its first run" : "Hasn't finished a run yet",
      glyph: "clock",
      alert: false,
    };
  }

  const scheduleText = jobsScheduleWords(full?.scheduleText, { timeZone }) || null;
  let nextRun;
  if (job?.status === "paused") {
    nextRun = {
      title: "Next run",
      value: "Paused",
      description: scheduleText ? `${scheduleText} · Paused until resumed` : "Paused until resumed",
      glyph: "clock",
    };
  } else if (job?.status === "done") {
    nextRun = {
      title: "Next run",
      value: "Stopped",
      description: "Job is marked done",
      glyph: "clock",
    };
  } else if (isIsoValid(full?.nextSlotAt)) {
    nextRun = {
      title: "Next run",
      value: fmt(full.nextSlotAt),
      description: scheduleText || "Scheduled run",
      glyph: "clock",
    };
  } else if (isIsoValid(full?.dueBy)) {
    // A deadline can come from past cadence even without a scheduled slot.
    nextRun = { title: "Due by", value: fmt(full.dueBy), description: scheduleText || undefined, glyph: "clock" };
  } else if (loading && !full) {
    nextRun = { title: "Schedule", value: "Loading…", description: "Checking schedule", glyph: "clock" };
  } else if (scheduleText) {
    nextRun = { title: "Schedule", value: scheduleText, glyph: "clock" };
  } else {
    nextRun = { title: "Schedule", value: full?.schedule === null ? "No schedule" : "Unavailable", glyph: "clock" };
  }

  return { lastFinished, latestAttempt, nextRun };
}

/** At-a-glance display model for a recent run row: readable outcome, local timestamp,
 * sanitized headline (no raw IDs or model IDs), and explicit chat-thread cue. */
export function jobsRunRowInfo(run, businessId, nowMs = Date.now(), { agentName = null, reviewCount = 0, timeZone } = {}) {
  const outcome = jobsRunOutcome(run, businessId);
  const finished = typeof run?.finishedAt === "string" && Number.isFinite(Date.parse(run.finishedAt)) ? run.finishedAt : null;
  const started = typeof run?.startedAt === "string" && Number.isFinite(Date.parse(run.startedAt)) ? run.startedAt : null;
  const finishedText = finished ? jobsFormatLocalTime(finished, nowMs, { timeZone }) : null;
  const startedText = started ? jobsFormatLocalTime(started, nowMs, { timeZone }) : null;
  const timePhrase = finishedText
    ? `${outcome.completed ? "Finished" : "Ended"} ${finishedText}`
    : startedText
      ? (outcome.tone === "working" ? `Started ${startedText}` : `Started ${startedText}`)
      : "Time not recorded";
  const ageText = workAgo(finished ?? started, nowMs);
  const note = jobsNoteLine(run?.summary);
  const headline = jobsSanitizeLine(run?.summary, 90);
  const title = headline || outcome.label;
  const subtitle = timePhrase;
  const chips = [];
  // With no note, the title already is the outcome.
  const chip = !headline ? null : outcome.failed ? { tone: "amber", glyph: "alert" } : outcome.tone === "working" ? { tone: "blue", glyph: "clock" } : outcome.tone === "warning" ? { tone: "amber" } : null;
  if (chip) chips.push({ label: outcome.shortLabel, ...chip });
  if (reviewCount > 0) {
    chips.push({ label: `${reviewCount} review${reviewCount === 1 ? "" : "s"}`, glyph: "decisions" });
  }
  const detailTiming = [
    outcome.label,
    finishedText ? `${outcome.completed ? "Finished" : "Ended"} ${finishedText}` : null,
    startedText && (!finishedText || startedText !== finishedText) ? `Started ${startedText}` : null,
    !finishedText && startedText && outcome.tone !== "working" ? "End time not recorded" : null,
    agentName || null,
  ].filter(Boolean).join(" · ");
  return { outcome, title, subtitle, ageText, chips, detailTiming, hasMore: note.more };
}

// Remember the viewer's last-opened job & filter per business so navigating to a
// Buzz channel and hitting Back returns to the exact job they were working on.
const JOBS_LAST_STATE = new Map();

// The job someone left to read a review, with its Reviews list open, so Back finds that list as they left it.
// Kept out here because opening a review drops the job screens, and Back builds them again.
let leftForReview = null;
function jobsReadRemembered(businessId) {
  if (!businessId) return null;
  if (JOBS_LAST_STATE.has(businessId)) return JOBS_LAST_STATE.get(businessId);
  try {
    const raw = globalThis.sessionStorage?.getItem?.(`black4:workspace:jobs:last:${businessId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      JOBS_LAST_STATE.set(businessId, parsed);
      return parsed;
    }
  } catch {}
  return null;
}

function jobsWriteRemembered(businessId, patch) {
  if (!businessId) return;
  const next = { ...(jobsReadRemembered(businessId) ?? {}), ...patch };
  JOBS_LAST_STATE.set(businessId, next);
  try {
    globalThis.sessionStorage?.setItem?.(`black4:workspace:jobs:last:${businessId}`, JSON.stringify(next));
  } catch {}
}

/** How many jobs of each type. Every choice always shows, zero included. */
export function jobsFilterCounts(jobs) {
  return { all: jobs.length, projects: jobs.filter(workIsProject).length, recurring: jobs.filter((job) => !workIsProject(job)).length };
}

/** The type of job last picked for a business ("filter": how it was saved before), and whose, when picked: "mine" or "all". */
export function jobsFilterFrom(remembered) {
  const type = remembered?.type ?? remembered?.filter;
  return { type: ["projects", "recurring"].includes(type) ? type : "all", ...(["mine", "all"].includes(remembered?.whose) ? { whose: remembered.whose } : {}) };
}

/** Platform Control marks each job yours or not (`mine`). An older server marks none, so there is nothing to filter on. */
export function jobsKnowsMine(jobs) {
  return jobs.some((job) => typeof job.mine === "boolean");
}

/** Whether a list shows only your jobs: what you picked, else yours whenever any of them is open, so nobody lands on an
 * empty page. A goal's jobs start with everyone's: they were opened to see how the goal is going. */
export function jobsOnlyMine(jobs, whose, { goal = false } = {}) {
  if (!jobsKnowsMine(jobs) || whose === "all") return false;
  return whose === "mine" || (!goal && jobs.some((job) => job.mine === true && !["paused", "done"].includes(job.status)));
}

// The business queue counts Reviews this viewer can decide per job, including those beyond
// the displayed cards. Never infer these counts from the first page of business history.
function jobsWithReviews(businessId, data, queue) {
  if (!data || !businessId || queue?.businessId !== businessId || !Array.isArray(queue.jobs)) return data;
  const counts = new Map(queue.jobs.filter(row => row?.id && Number.isInteger(row.reviews) && row.reviews > 0).map(row => [row.id, row.reviews]));
  if (!counts.size) return data;
  const mark = jobs => jobs?.map(job => counts.has(job?.id) ? { ...job, waitingReviews: counts.get(job.id) } : job);
  return { ...data, goals: data.goals?.map(goal => ({ ...goal, jobs: mark(goal.jobs) })), unlinkedJobs: mark(data.unlinkedJobs) };
}

/** How many jobs need attention among the ones Jobs opens on, so its row never counts what the list then hides. */
export function jobsAttention(businessId, data, queue) {
  const jobs = workAllJobs(jobsWithReviews(businessId, data, queue));
  return jobs.filter((job) => workNeedsAttention(job) && (job.mine === true || !jobsOnlyMine(jobs, jobsReadRemembered(businessId)?.whose))).length;
}
const JOBS_WHOSE_LISTENERS = new Set();
/** Calls `notify` when the person picks My jobs or Everyone's. */
export function jobsWhoseSubscribe(notify) {
  JOBS_WHOSE_LISTENERS.add(notify);
  return () => JOBS_WHOSE_LISTENERS.delete(notify);
}

/** A long agent note as one plain line: no Markdown marks, no lone heading,
 * its first sentence when that says enough. `more`: the note holds more than
 * the line does, so its row can open it. */
export function jobsNoteLine(text, max = 140) {
  const raw = String(text ?? "").trim();
  const plainLine = (line) => line.replace(/^\s*(?:#{1,6}|>|[-*+]|\d+[.)])\s+/, "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|`)/g, "").replace(/\s+/g, " ").trim();
  const lines = raw.split(/\n+/).filter((line) => line.trim() && !/^\s*(?:```|[-*_]{3,}\s*$)/.test(line));
  const body = lines.length > 1 && /^\s*#{1,6}\s/.test(lines[0]) ? lines.slice(1) : lines;
  const first = plainLine(body[0] ?? "");
  const sentence = /^.{24,}?[.!?](?=\s)/.exec(first)?.[0] ?? first;
  const line = workUpdateHeadline(sentence, max);
  return { line, more: line !== raw };
}

// The quick link stores only the public thread address. Never infer
// visibility from a cached channel name or copy private message text.
export function workspacePublicThread(session, current) {
  if (!/^[a-f0-9]{64}$/i.test(current?.rootId ?? "")) return null;
  let channel;
  try { channel = session?.channels?.list?.()?.channels?.find(c => c.id === current.channelId); } catch { return null; }
  if (!channel || channel.visibility !== "public" || !["stream", "forum"].includes(channel.channelType)
    || channel.private || channel.hidden || channel.cached || channel.metadataPending || channel.metadataCached) return null;
  return "buzz://message?channel=" + encodeURIComponent(channel.id) + "&id=" + current.rootId;
}

function jobsScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { JobAgentControl } = jobAgentControls(React);
  const now = helpers.now ?? (() => Date.now());
  const canCreate = !helpers.access || helpers.access.create !== false;
  const agents = helpers.agents ?? { find: () => null, open: () => false, subscribe: () => () => {} };
  const reviewsStore = helpers.reviewsStore ?? null;
  const reportsStore = helpers.reportsStore ?? null;
  const openChannel = typeof helpers.openChannel === "function" ? helpers.openChannel : null;
  const openChannelBesidePanel = typeof helpers.openChannelBesidePanel === "function" ? helpers.openChannelBesidePanel : null;
  const keepPanel = typeof helpers.keepPanel === "function" ? helpers.keepPanel : null;
  const activeConversation = typeof helpers.activeConversation === "function" ? helpers.activeConversation : null;
  const subscribeConversation = typeof helpers.subscribeConversation === "function" ? helpers.subscribeConversation : null;
  const Markdown = helpers.Markdown ?? null;
  const openPanelUrl = typeof helpers.openPanelUrl === "function" ? helpers.openPanelUrl : null;
  const toast = typeof helpers.toast === "function" ? helpers.toast : null;
  const { JobEditor, ScheduleFields } = jobEditScreens(React, store, helpers);
  const linkedRead = new Map(); // business|job -> how many conversations it had when they were read
  const agentAvatar = (agent) => agent ? h(ui.Avatar, { name: agent.name, picture: agent.picture, shape: "squircle", label: agent.name }) : null;

  function useActiveConversation() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => (subscribeConversation ? subscribeConversation(() => setTick((n) => n + 1)) : undefined), []);
    return activeConversation ? activeConversation() : null;
  }

  function useAgents() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => { const off = agents.subscribe(() => setTick((n) => n + 1)); setTick((n) => n + 1); return off; }, []);
  }
  // New reviews show while the screen is open, and a decision made beside it shows at once.
  function useLiveReviews(businessId, refresh, deps) {
    useWorkRefresh(React, refresh, deps, () => (reviewsStore ?? reportsStore)?.changed?.(businessId));
    React.useEffect(() => helpers.onReviewDecided?.(() => { void Promise.resolve(refresh()).catch(() => {}); }), deps);
  }

  // One job's own outputs: its reports (newest first) and the changes it asked people to decide.
  // Read per job, so a busy business's other work never pushes them out of the list.
  function useJobOutputs(businessId, jobId) {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      const offs = [reviewsStore?.subscribe?.(() => setTick((n) => n + 1)), reportsStore?.subscribe?.(() => setTick((n) => n + 1))];
      return () => { for (const off of offs) { try { if (typeof off === "function") off(); } catch {} } };
    }, []);
    const read = (quiet) => {
      if (!businessId || !jobId) return;
      if (reviewsStore) void reviewsStore.load(businessId, { force: true, quiet, kind: "review", filters: { job: jobId } }).catch(() => {});
      if (reportsStore) void reportsStore.load(businessId, { force: true, quiet, who: "all", job: jobId }).catch(() => {});
    };
    const refresh = () => read(false);
    useLiveReviews(businessId, () => read(true), [businessId, jobId]);
    const reviews = businessId && jobId ? reviewsStore?.stateOf?.(businessId, { kind: "review", filters: { job: jobId } }) ?? null : null;
    const reports = businessId && jobId ? reportsStore?.stateOf?.(businessId, "all", jobId) ?? null : null;
    return {
      reviews: reviews?.loaded ? (reviews.reviews ?? []) : null,
      reports: reports?.reports ?? [],
      reportsLoaded: Boolean(reports?.loaded),
      error: reviews?.error || reports?.error,
      loading: Boolean((reviewsStore && !reviews?.loaded && !reviews?.error) || (reportsStore && !reports?.loaded && !reports?.error)),
      refresh,
    };
  }

  // A refresh that failed after the list already loaded (a passing network blip, often the sign-in
  // refresh): a quiet line with Retry, not a red error over jobs that are still right there.
  const staleLine = (retry) => h(ui.Stack, { gap: 1 },
    h(ui.QuietLine, { glyph: "refresh" }, "Couldn't refresh just now. Showing what last loaded."),
    h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "ghost", onClick: retry }, "Retry")));
  /** A note in full, as Buzz draws a message (its headings, lists and links). */
  const fullNote = (text, session) => Markdown ? h(Markdown, { content: text, session })
    : h(ui.Stack, { gap: 2 }, ...String(text).split(/\n{2,}/).map((part, index) => h(React.Fragment, { key: index }, ui.Paragraph(part.trim()))));
  const back = (onBack, label = "All jobs") => h(ui.BackButton, { label, onClick: onBack });

  const pill = ({ tone, busy, label }) => h(ui.SignalPill, { tone, busy }, label);
  /** Who does it, or what kind of job it is, with how it's going in the corner. */
  const jobMark = (job) => h(ui.Marked, jobLook(job), agentAvatar(agents.find(job.latestUpdate?.agent ?? job.lastResult?.agent))
    ?? h(ui.GlyphTile, workIsProject(job) ? { glyph: "sparkles", tone: "blue" } : { glyph: "clock" }));

  // `live`: the newest message in this job's conversation, when the reader is in it.
  function jobRow(job, onOpen, selected = false, live = null, businessId = null, restoreFocus = null) {
    const said = live && live.at > (Date.parse(job.latestUpdate?.createdAt ?? "") || 0) ? live : null;
    const rowAgent = jobAgentState(job, businessId);
    const rowJob = rowAgent ? { ...job, agent: rowAgent } : job;
    const look = jobLook(rowJob);
    const hasNeed = Boolean(workAgentNeed(rowJob));
    const chips = [];
    if (job.waitingReviews) chips.push({ label: job.waitingReviews === 1 ? "1 review pending" : `${job.waitingReviews} reviews pending`, tone: "amber" });
    return h(ui.SelectRow, {
      key: job.id,
      avatar: jobMark(rowJob),
      title: selected && restoreFocus && React.cloneElement
        ? React.cloneElement(ui.Strong(job.name), { ref: restoreFocus }) : job.name,
      subtitle: jobsListSubtitle(rowJob, now()),
      // Work that is fine only says when it last moved. A word here means something to look at.
      meta: hasNeed || !workQuietHealth(rowJob) ? pill(look) : said ? workAgo(said.at, now()) ?? undefined : jobsListWhen(job, now()),
      selected,
      chips: chips.length ? chips : undefined,
      onOpen: () => onOpen(job),
    });
  }

  // ---- One job ------------------------------------------------------------------
  function JobDetail({
    businessId,
    jobId,
    session = null,
    compact = true,
    listHidden = false,
    onShowList = null,
    jobState = null,
    linkDraft = null,
    onClearLinkDraft,
    onUnsaved,
    leaveWarning = null,
    onBack,
    onCopied,
    fromGoal = null,
    onSkills,
    openTab,
    openExternal,
  }) {
    useWorkStore(React, store);
    useAgents();
    const [, tickTell] = React.useState(0);
    React.useEffect(() => helpers.tellAgent?.subscribe?.(() => tickTell((revision) => revision + 1)), [helpers.tellAgent]);
    const currentConv = useActiveConversation();
    const outputs = useJobOutputs(businessId, jobId);
    useWorkRefresh(React, () => store.loadJob(businessId, jobId, { quiet: true }), [businessId, jobId], () => store.changed?.(businessId));
    const goalsData = store.goals(businessId).data;
    const summary = workFindJob(goalsData, jobId);
    const fullState = store.job(businessId, jobId);
    const full = fullState.data?.job ?? null;
    const job = summary && full ? { ...summary, ...full } : (summary ?? full);

    const [confirming, setConfirming] = React.useState(false);
    const [graduating, setGraduating] = React.useState(false);
    const [editing, setEditing] = React.useState(null); // "edit" or "copy"
    const [gradCadence, setGradCadence] = React.useState("weekly");
    const [logging, setLogging] = React.useState(false);
    const [logKind, setLogKind] = React.useState("note");
    const [logBody, setLogBody] = React.useState("");
    const [logNextStep, setLogNextStep] = React.useState("");
    const [logWaitingOn, setLogWaitingOn] = React.useState("");
    const [resolvingId, setResolvingId] = React.useState(null);
    const [pendingThread, setPendingThread] = React.useState(null);
    const [logLinkUrl, setLogLinkUrl] = React.useState("");
    const talked = jobState?.talk?.jobId === jobId ? jobState.talk : null;
    const [historyOpen, setHistoryOpen] = React.useState(!!talked?.historyOpen);
    const [expandedRun, setExpandedRun] = React.useState(talked?.expandedRun ?? null);
    const [picked, setPicked] = React.useState(null); // the run picked from its bars
    const [openNote, setOpenNote] = React.useState(null); // the one update or question shown in full
    const [allReviews, setAllReviews] = React.useState(false);
    const [reviewLane, setReviewLane] = React.useState(null); // null: the first list with anything in it
    // Used once: a job opened any other way starts with its reviews folded.
    const [cameBack] = React.useState(() => {
      const left = leftForReview;
      leftForReview = null;
      return left?.businessId === businessId && left.jobId === jobId ? left : null;
    });
    const restore = React.useRef(cameBack);
    const [reviewsOpen, setReviewsOpen] = React.useState(Boolean(cameBack || talked?.reviewsOpen));
    const [showBrief, setShowBrief] = React.useState(!!talked?.showBrief);
    const place = React.useMemo(() => ({ top: talked?.top ?? 0 }), [businessId, jobId]);
    const [allThreads, setAllThreads] = React.useState(Boolean(talked?.all));
    const [busy, setBusy] = React.useState(false);
    const [allowingWords, setAllowingWords] = React.useState(false);
    const [error, setError] = React.useState("");
    const [navFailure, setNavFailure] = React.useState(null); // { target, reason, canOpenChannel }
    const navReqRef = React.useRef(0);
    const [adding, setAdding] = React.useState("");
    const [sending, setSending] = React.useState(false);
    // Opening a private job shows what its reports already said: one clear question first.
    const [opening, setOpening] = React.useState(false);
    const [sendError, setSendError] = React.useState("");
    const [agentNotice, setAgentNotice] = React.useState(null); // { scope: `${businessId}|${jobId}`, message }
    const [approverBusy, setApproverBusy] = React.useState(false);
    const [approverTyping, setApproverTyping] = React.useState(false);
    const [approverDraft, setApproverDraft] = React.useState("");
    const [approverError, setApproverError] = React.useState("");
    const [, setPeopleTick] = React.useState(0);
    // An older Platform Control says nothing about approvers: no line then, and no promise.
    const approver = jobApprover(full, businessId);
    const maySetApprover = Boolean(approver && jobMaySetApprover(full, businessId, helpers.access));
    React.useEffect(() => helpers.peopleStore?.subscribe?.(() => setPeopleTick((n) => n + 1)), [helpers.peopleStore]);
    React.useEffect(() => {
      if (maySetApprover && helpers.access?.people && businessId) void helpers.peopleStore?.loadPeople?.(businessId);
    }, [maySetApprover, helpers.access?.people, helpers.peopleStore, businessId]);
    useUnsavedText(React, onUnsaved, Boolean((logging && (logBody.trim() || logLinkUrl.trim())) || adding.trim() || (approverTyping && approverDraft.trim())));

    React.useEffect(() => setPendingThread(null), [currentConv?.rootId, currentConv?.channelId, businessId, jobId]);

    // Reset per-job transient drawers cleanly when switching jobs.
    React.useEffect(() => {
      setConfirming(false);
      setGraduating(false);
      setEditing(null);
      setLogging(false);
      setAllowingWords(false);
      setError("");
      // Words meant for one job never turn up on another.
      setLogBody("");
      setLogLinkUrl("");
      setLogNextStep("");
      setLogWaitingOn("");
      setResolvingId(null);
      setAdding("");
      setApproverTyping(false);
      setApproverDraft("");
      setApproverError("");
      setShowBrief(!!talked?.showBrief);
      setHistoryOpen(!!talked?.historyOpen);
      setAllThreads(Boolean(talked?.all));
      setExpandedRun(talked?.expandedRun ?? null);
      setPicked(talked?.picked ?? null);
      setOpenNote(talked?.openNote ?? null);
      setAllReviews(restore.current?.all ?? talked?.allReviews ?? false);
      setReviewLane(restore.current?.lane ?? talked?.reviewLane ?? null);
      restore.current = null;
      setNavFailure(null);
      setError("");
    }, [businessId, jobId]);

    // The list is shorter than the history used to find the last completion.
    const historyRuns = (Array.isArray(fullState.data?.runs) ? fullState.data.runs : [])
      .map((run) => workRunResult(run, businessId, session));
    const runs = historyRuns.slice(0, compact ? 5 : 10);
    const updates = Array.isArray(fullState.data?.updates) ? fullState.data.updates : [];
    const links = Array.isArray(fullState.data?.links) ? fullState.data.links : [];
    const threads = workJobThreads(fullState.data, businessId, session, jobId);
    const channel = job ? workResolveChannel(job, session) : null;
    const isProject = job ? workIsProject(job) : false;
    const jobRev = job ? workJobReviews(job.id, outputs.reviews) : { total: 0, waiting: 0, items: [] };
    const waiting = jobRev.items.filter((rev) => Number(rev.pendingDecisions ?? 0) > 0);
    const inMotionReviews = jobRev.items.filter((rev) => Number(rev.pendingDecisions ?? 0) === 0 && Number(rev.pendingExecution ?? 0) > 0);
    const decidedReviews = jobRev.items.filter((rev) => Number(rev.pendingDecisions ?? 0) === 0 && Number(rev.pendingExecution ?? 0) === 0);
    const reports = job ? reportsLatestForJob(outputs.reports, job.id) : { latest: null, count: 0, unread: 0 };
    const latest = reports.latest;
    const newest = outputs.loading ? null : jobLatestWork({ report: latest, reviews: jobRev.items, links });
    const decided = newest?.kind === "review" && !(Number(newest.item.pendingDecisions ?? 0) > 0) ? newest.item : null;
    React.useEffect(() => { if (decided) void reviewsStore?.readOutcome?.(businessId, decided); }, [businessId, decided?.id, decided?.latestVersion, decided?.updatedAt, decided?.pendingExecution]);
    const newestWhat = (decided && reviewsStore?.outcomeOf?.(businessId, decided)) || newest?.what;

    // Resolve and deduplicate Buzz threads (prefers titled entries, drops duplicate keys
    // and untitled channel-root stubs when specific threads exist in that channel).
    const savedThreads = workDedupeThreads(threads, channel, session);
    // Buzz knows about a reply the moment it lands; what Black 4 saved can be hours behind.
    const replies = useWorkLiveReplies(React, session, savedThreads);
    const started = job?.sourceThreadUrl ? workResolveThread(job.sourceThreadUrl, session) : null;
    const sourceSession = session ?? (started && helpers.localJobSession?.(started.channelId));
    const asked = useWorkOpening(React, sourceSession, started?.messageId ?? null);
    const resolvedThreads = savedThreads.map((entry) => {
      const live = replies.get(entry.key) ?? null;
      const name = helpers.localJobChannel?.(entry.channelId)?.name || entry.name;
      const label = name ? "#" + name.replace(/^#/, "") : entry.label;
      return { ...entry, name, label, title: entry.hasCustomTitle ? entry.title : label,
        live, replyAt: Math.max(entry.replyAt || 0, live?.at ?? 0) };
    }).sort((a, b) => b.replyAt - a.replyAt);
    const source = started && resolvedThreads.find(item => item.channelId === started.channelId && item.messageId === started.messageId);
    const sourceLabel = source?.label ?? started?.label;
    const sourceTitle = source?.hasCustomTitle ? source.title : asked?.text ? jobsSanitizeLine(asked.text, 80) : "";
    const sourcePlace = [sourceLabel, sourceTitle].filter(Boolean).join(" · ");

    // A thread gets a native, centered Buzz visit. Back restores the job.
    const openChannelKeepJob = (target, { channelOnly = false } = {}) => {
      if (!target?.channelId) return;
      const seq = ++navReqRef.current;
      setNavFailure(null);
      if (jobState) jobState.talk = { jobId, top: place.top, all: allThreads, picked, expandedRun, openNote,
        historyOpen, showBrief, reviewsOpen, allReviews, reviewLane };
      const req = {
        channelId: target.channelId,
        ...(channelOnly ? {} : { messageId: target.messageId }),
        jobThread: true,
      };
      if (openChannelBesidePanel) {
        void Promise.resolve(openChannelBesidePanel(req)).then((res) => {
          if (seq !== navReqRef.current || res?.superseded) return;
          const ok = res === true || res?.ok === true;
          if (!ok) {
            setNavFailure({
              target,
              reason: res?.reason || "inaccessible",
              canOpenChannel: !channelOnly && Boolean(res?.canOpenChannel && target.channelId),
            });
          }
        }).catch(() => {
          if (seq !== navReqRef.current) return;
          setNavFailure({
            target,
            reason: "inaccessible",
            canOpenChannel: !channelOnly && Boolean(target.channelId),
          });
        });
        return;
      }
      if (!openChannel) return;
      const fallbackReq = channelOnly ? { channelId: target.channelId } : target;
      void Promise.resolve(openChannel(fallbackReq)).then((res) => {
        if (seq !== navReqRef.current || res?.superseded) return;
        const ok = res !== false && res?.ok !== false;
        if (!ok) {
          setNavFailure({
            target,
            reason: res?.reason || "inaccessible",
            canOpenChannel: !channelOnly && Boolean(target.channelId),
          });
          return;
        }
        if (openPanelUrl && businessId && jobId) {
          openPanelUrl(workWebUrl(businessId, { jobId }));
        }
      });
    };

    if (!job) {
      const nav = onBack ? back(onBack) : undefined;
      if (fullState.loading) return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Job", navigation: nav }) }, h(ui.PanelBody, { narrow: !compact }, h(ui.Skeleton, { layout: "item" })));
      return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Job", navigation: nav }) },
        h(ui.PanelBody, { narrow: !compact },
          fullState.error && fullState.errorCode !== "standing_work_not_found"
            ? h(ui.Failure, { message: fullState.error, retry: () => void store.loadJob(businessId, jobId, { force: true }).catch(() => {}) })
            : h(ui.EmptyState, { glyph: "search", title: "This job isn't here", description: "It may have been removed, or it belongs to another business.", frame: "none",
                action: onBack || onShowList ? h(ui.Button, { size: "sm", variant: "outline", onClick: onBack ?? onShowList }, "Show all jobs") : undefined })));
    }

    // The editor takes the screen while it's open, and starts from the job as it was then.
    if (editing && full) {
      return h(JobEditor, { key: `${editing}:${jobId}`, businessId, job: full, copy: editing === "copy", onUnsaved, onCancel: () => setEditing(null),
        onDone: (saved) => {
          const copied = editing === "copy";
          setEditing(null);
          toast?.({ message: copied ? "Created the new job." : "Saved." });
          if (copied && saved?.id) onCopied?.(saved);
        } });
    }

    const paused = job.status === "paused";
    const done = job.status === "done";
    const blocked = job.status === "blocked";
    const others = (Array.isArray(full?.businesses) ? full.businesses : []).filter((entry) => entry.id !== businessId);
    const cameFrom = fromGoal ? workFindGoal(goalsData, fromGoal) : null;
    // Opened from a goal, Back already goes there: naming it again only makes a loop.
    const goalLabels = workGoalLabelsForJob(goalsData, job)
      .filter((goal) => !cameFrom || (goal.id !== cameFrom.id && goal.path !== cameFrom.path));

    const change = async (status) => {
      setBusy(true);
      setError("");
      try {
        await store.setJobStatus(businessId, jobId, status);
        setConfirming(false);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't change the job."));
      } finally {
        setBusy(false);
      }
    };
    const submitActivity = async (event) => {
      event?.preventDefault?.();
      if (!canLog) return;
      const link = logLinkUrl.trim();
      const thread = /^buzz:/i.test(link);
      const nextStep = logNextStep.trim();
      const waitingOn = logWaitingOn.trim();
      if (!logBody.trim() && !link && !nextStep) {
        setError("Say what happened, add a next step, or add a link.");
        return;
      }
      if (link && !thread && !/^https?:\/\/[^\s/]+/i.test(link)) {
        setError("That link doesn't look right. Copy the whole address, starting with https://.");
        return;
      }
      setBusy(true);
      setError("");
      try {
        await store.recordActivity(businessId, jobId, {
          ...(logBody.trim() ? { updateKind: logKind, body: logBody.trim() } : {}),
          ...(nextStep ? { nextStep } : {}),
          ...(waitingOn ? { waitingOn } : {}),
          ...(thread ? { threadUrl: link } : {}),
          ...(link && !thread ? { linkUrl: link, linkLabel: link.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/[?#].*$/, "").replace(/\/$/, "").slice(0, 200),
            linkKind: /\/pull\/|\/merge_requests\//i.test(link) ? "pr" : "link" } : {}),
        });
        setLogBody("");
        setLogLinkUrl("");
        setLogNextStep("");
        setLogWaitingOn("");
        setLogging(false);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save that update."));
      } finally {
        setBusy(false);
      }
    };
    const resolveUpdate = async (updateId) => {
      if (!canLog || !updateId || resolvingId) return;
      setResolvingId(updateId);
      setError("");
      try {
        await store.recordActivity(businessId, jobId, { resolveUpdateId: updateId });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't mark that resolved."));
      } finally {
        setResolvingId(null);
      }
    };
    const attachIncomingThread = async () => {
      if (!linkDraft?.url) return;
      setBusy(true);
      setError("");
      try {
        await store.recordActivity(businessId, jobId, {
          threadUrl: linkDraft.url,
          channelName: linkDraft.channelName || undefined,
          threadTitle: linkDraft.title || undefined,
        });
        onClearLinkDraft?.();
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't add that conversation."));
      } finally {
        setBusy(false);
      }
    };
    const doGraduate = async () => {
      setBusy(true);
      setError("");
      try {
        await store.graduateJob(businessId, jobId, workSchedule(gradCadence), helpers.access);
        setGraduating(false);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't make this job recurring."));
      } finally {
        setBusy(false);
      }
    };

    // Reports go to: the people this job's reports are for (Platform Control sendTo). Nobody named: everyone.
    const sendTo = Array.isArray(full?.sendTo) ? full.sendTo : [];
    const saveSendTo = async (next) => {
      setSending(true);
      setSendError("");
      try {
        await store.setJobSendTo(businessId, jobId, next, full.version);
        setAdding("");
        refreshReports();
      } catch (err) {
        setSendError(String(err?.message ?? err ?? "Black 4 couldn't change who gets this job's reports."));
      } finally {
        setSending(false);
      }
    };
    // An older Platform Control says nothing about privacy: no switch then, and no promise.
    const canBePrivate = typeof full?.private === "boolean";
    const isPrivate = full?.private === true;
    // Nobody named yet: making it private keeps it to the job's reviewer (Platform Control names them in sendTo).
    const reviewer = full?.businessAssignees?.[businessId] ?? (full?.assigneeUserId ? { name: full.assigneeName, email: full.assigneeEmail } : null);
    const reviewerName = reviewer ? reviewer.name || reviewer.email || "its reviewer" : null;
    const savePrivate = async (next) => {
      setSending(true);
      setSendError("");
      try {
        await store.setJobPrivate(businessId, jobId, next, full.version);
        setOpening(false);
        refreshReports();
      } catch (err) {
        setSendError(String(err?.message ?? err ?? "Black 4 couldn't change who can see this job."));
      } finally {
        setSending(false);
      }
    };
    const refreshReports = () => { outputs.refresh(); void reportsStore?.refresh?.(businessId)?.catch?.(() => {}); };
    const company = full?.businesses?.find?.((entry) => entry.id === businessId)?.name || "your company";
    const addPerson = () => {
      const who = adding.trim();
      if (!who || sending) return;
      void saveSendTo([...sendTo.map((person) => person.userId), who]);
    };
    const sendToSection = full
      ? h(ui.Stack, { gap: 2 },
          h(ui.SectionTitle, { title: "Reports go to" }),
          sendError ? ui.ErrorLine(sendError) : null,
          h(ui.Group, null,
            ...(sendTo.length
              ? sendTo.map((person) => h(ui.Row, {
                  key: person.userId,
                  icon: h(ui.Glyph, { name: typeof person.people === "number" ? "people" : "user" }),
                  title: person.name || person.email || person.userId,
                  description: typeof person.people === "number" ? `Team · ${person.people} ${person.people === 1 ? "person" : "people"}` : person.name && person.email ? person.email : undefined,
                  // A private job always names someone: open it to everyone first.
                  trailing: isPrivate && sendTo.length === 1 ? undefined : h(ui.IconButton, { label: `Stop sending to ${person.name || person.email || "them"}`, glyph: "x", disabled: sending,
                    onClick: () => void saveSendTo(sendTo.filter((other) => other.userId !== person.userId).map((other) => other.userId)) }),
                }))
              : [h(ui.Row, { key: "everyone", icon: h(ui.Glyph, { name: "people" }), title: `Everyone at ${company}`, description: canBePrivate && !reviewerName ? "Add the people or teams this is for. Then you can make it private." : "Add people or teams to send it to them." })]),
            h(ui.Row, {
              key: "add",
              title: h(ui.Input, { controlSize: "sm", value: adding, placeholder: canBePrivate ? "Add a person or team" : "Add a person: name or email", "aria-label": canBePrivate ? "Add a person or team to send reports to" : "Add a person to send reports to",
                disabled: sending, onChange: (event) => setAdding(event.target.value), onKeyDown: (event) => { if (event.key === "Enter") addPerson(); } }),
              trailing: h(ui.Button, { size: "sm", variant: "outline", loading: sending, disabled: !adding.trim(), onClick: addPerson }, "Add"),
            }),
            canBePrivate && (sendTo.length || reviewerName) ? h(ui.SwitchRow, {
              key: "private",
              id: `private-${jobId}`,
              label: "Private",
              description: isPrivate
                ? `Nobody else at ${company} can see this job or its reports, admins included. Only the agents of the people above can run it, not a shared one.`
                : sendTo.length
                  ? `Now everyone at ${company} can see this job and its reports. Turn on so only the people above can.`
                  : `Now everyone at ${company} can see this job and its reports. Turn on so only ${reviewerName} can.`,
              checked: isPrivate,
              disabled: sending,
              onCheckedChange: (next) => { if (next) void savePrivate(true); else setOpening(true); },
            }) : null,
            opening && isPrivate ? h(ui.Row, {
              key: "opening",
              icon: h(ui.Glyph, { name: "people" }),
              title: `Show it to everyone at ${company}?`,
              description: "They'll see this job and all its reports, past and future.",
              trailing: h(ui.Actions, null,
                h(ui.Button, { size: "sm", variant: "prominent", loading: sending, onClick: () => void savePrivate(false) }, "Show everyone"),
                h(ui.Button, { size: "sm", variant: "ghost", disabled: sending, onClick: () => setOpening(false) }, "Keep private")),
            }) : null,
            !canBePrivate && sendTo.length ? h(ui.Row, { key: "open", icon: h(ui.Glyph, { name: "people" }), title: "Others can still see them", description: `Everyone at ${company} can find these reports under All.` }) : null))
      : null;

    // One main action, the same on every open job; the rest in "…", beside a conversation and full page alike.
    const mayEdit = jobMayEdit(full, businessId, helpers.access);
    const canRepeat = jobMayRepeat(full, businessId, helpers.access);
    const canRun = !helpers.access || helpers.access.run !== false;
    // Only the detail tells customers whether a job also covers other businesses.
    const canLog = !helpers.access || jobMayRecord(full, businessId, helpers.access);
    const canChangeStatus = !helpers.access || ((helpers.access.staff || jobAtOneBusiness(full, businessId)) &&
      (mayEdit || helpers.access.manage));
    const resting = isProject ? done : paused;
    const mainAction = resting
      ? (canChangeStatus ? h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: () => change("active") }, isProject ? "Reopen" : "Resume") : null)
      : (canLog ? h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setLogging(true) }, "Add an update") : null);
    const moreActions = [
      ...(compact && mayEdit ? [{ label: "Edit", disabled: busy, onSelect: () => setEditing("edit") }] : []),
      ...(resting && canLog ? [{ label: "Add an update", onSelect: () => setLogging(true) }] : []),
      ...(canChangeStatus && isProject && !done ? [{ label: "Mark done", onSelect: () => change("done") }] : []),
      ...(canChangeStatus && isProject && !done ? [{ label: blocked ? "No longer stuck" : "Mark as stuck", onSelect: () => change(blocked ? "active" : "blocked") }] : []),
      ...(canRepeat && !graduating ? [{ label: "Repeat on a schedule", onSelect: () => setGraduating(true) }] : []),
      ...(canChangeStatus && !isProject && !paused ? [{ label: "Pause", onSelect: () => setConfirming(true), tone: "danger" }] : []),
      ...(full && helpers.access?.manage ? [{ label: "Copy this job", onSelect: () => setEditing("copy") }] : []),
      ...(openExternal ? [{ label: "Open on the web", onSelect: () => openExternal(workWebUrl(businessId, { jobId })) }] : []),
    ];
    const jobActions = mainAction || mayEdit || moreActions.length
      ? h(ui.Actions, null, mainAction, !compact && mayEdit ? h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setEditing("edit") }, "Edit") : null, moreActions.length ? h(ui.Menu, { label: "More job actions", items: moreActions, variant: "ghost" }) : null)
      : undefined;
    const header = h(ui.PanelHeader, {
      navigation: cameFrom && openTab
        ? back(() => openTab("home", { businessId, params: { goal: fromGoal } }), "Back to goal")
        : onBack
        ? back(onBack)
        : (listHidden && onShowList ? back(onShowList) : undefined),
      actions: jobActions,
    });

    const missing = workMissingSkills(job);
    const skills = Array.isArray(job.skills) ? job.skills : [];
    // Every update is told in order. A question or a problem is answered in its conversation, not here.
    const activity = updates;
    const recent = activity.slice(0, 1);
    const timeline = activity.slice(1);
    const jobChannels = workJobChannels(threads, channel, session).filter((entry) => entry.name);
    const suggestions = isProject && !fullState.error && !linkDraft && !logging && !busy && !pendingThread
      ? workProjectSuggestions(fullState.data, goalsData, businessId, jobId) : [];
    const threadSubtitle = item => {
      // Its last words, so the list says what each is about before anyone opens one.
      const words = item.live && item.live.at >= item.replyAt ? jobsSanitizeLine(item.live.text, 110) : "";
      if (words) return `${item.live.name ? `${item.live.name}: ` : ""}${words}`;
      // Else the newest update an agent logged from that conversation: where it stands.
      const logged = updates.find((u) => { const from = u.threadUrl ? workResolveThread(u.threadUrl, session) : null; return from?.messageId && from.channelId === item.channelId && from.messageId === item.messageId; });
      const stands = jobsSanitizeLine(logged?.body, 110);
      if (stands) return stands;
      return (item.name && item.title !== item.label && item.label) || undefined;
    };
    const threadChips = (item, here = false) => {
      const chips = here ? [{ label: "You’re here", tone: "blue" }] : [];
      const [first, ...others] = item.references;
      if (first) chips.push({ label: first.label, glyph: "link" });
      if (others.length) chips.push({ label: "+" + others.length + " more" });
      return chips;
    };
    const compactChips = (chips) => chips.length ? chips : undefined;
    const threadWhen = (item) => (item.replyAt ? workAgo(item.replyAt, now()) : undefined);
    const THREADS_SHOWN = 3;
    const hereKey = resolvedThreads.find((item) => currentConv?.rootId && currentConv.channelId === item.channelId && currentConv.rootId === item.messageId)?.key;
    const shownThreads = allThreads || resolvedThreads.length <= THREADS_SHOWN + 1 ? resolvedThreads
      : resolvedThreads.filter((item, index) => index < THREADS_SHOWN || item.key === hereKey);
    // Progress is a dated note. It does not establish that an agent is still working.
    const activityRow = u => {
      const source = u.threadUrl ? workResolveThread(u.threadUrl, session) : null;
      const uThread = source?.messageId ? source : null;
      const uLink = workMatchUpdateLink(u, links);
      const openAction = uThread
        ? () => openChannelKeepJob(uThread)
        : (uLink && openExternal ? () => openExternal(uLink.url) : undefined);
      const note = { ...jobsNoteLine(u.body, 90), line: jobsSanitizeLine(u.body, 90) };
      const open = openNote === u.id;
      const resolvable = Boolean(canLog && ["question", "blocker"].includes(u.kind) && !u.resolvedAt);
      // Ordinary progress is the norm: only a decision, release, question, or blocker is worth a chip.
      const marked = u.kind !== "moving" && WORK_UPDATE_TONES[u.kind];
      // A note longer than its line opens in place; a short one goes where it points.
      return h(React.Fragment, { key: u.id },
        h(ui.SelectRow, {
          title: note.line || WORK_UPDATE_LABELS[u.kind] || "Update",
          subtitle: [u.agent, workAgo(u.createdAt, now())].filter(Boolean).join(" · ") || undefined,
          selected: open,
          chips: [
            marked ? { label: WORK_UPDATE_LABELS[u.kind] ?? u.kind, tone: WORK_UPDATE_TONES[u.kind] } : null,
            u.resolvedAt ? { label: "Resolved", tone: "good" } : null,
          ].filter(Boolean),
          onOpen: note.more || resolvable ? () => setOpenNote(open ? null : u.id) : openAction,
        }),
        open ? h(ui.ContextBox, { label: "Full update" }, h(ui.Stack, { gap: 2 }, fullNote(jobsWithoutIds(u.body), session),
          openAction || resolvable ? h(ui.Actions, null,
            resolvable ? h(ui.Button, { size: "sm", variant: "brand", loading: resolvingId === u.id, disabled: busy, onClick: () => void resolveUpdate(u.id) }, "Mark resolved") : null,
            openAction ? h(ui.Button, { size: "sm", variant: "outline", onClick: openAction }, uThread ? "Open the conversation" : "Open link") : null) : null)) : null);
    };
    const brief = jobsWithoutIds(workBriefSummary(full ?? job)).trim();
    const briefLine = workUpdateHeadline(brief, 240);
    const briefMore = briefLine !== brief ? h(ui.Button, { size: "text", variant: "link", "aria-expanded": showBrief, onClick: () => setShowBrief((v) => !v) }, showBrief ? "Show less" : "Show more") : null;
    const recurringStatus = !isProject
      ? jobsRecurringStatus(job, full, historyRuns, businessId, now(), { loading: fullState.loading })
      : null;
    // A run in one useful line: what it did and when, in the reader's own time, no raw IDs.
    const runRow = (run) => {
      const agent = agents.find(run.agent);
      const agentName = agent?.name || (run.agent && !/^(?:act|usr|agent)_[a-zA-Z0-9]{4,}$/.test(run.agent) ? run.agent : null);
      const expanded = expandedRun === run.id;
      const reviews = jobRev.items.filter((rev) => run.reviewIds.includes(rev.id));
      const info = jobsRunRowInfo(run, businessId, now(), { agentName, reviewCount: reviews.length });
      // Only a completed latest run with a valid timestamp is already dated under Last finished.
      const datedAbove = recurringStatus && run === newestRun && info.outcome.completed && Number.isFinite(Date.parse(run.finishedAt));
      return h(React.Fragment, { key: run.id },
        h(ui.SelectRow, {
          avatar: agent ? agentAvatar(agent) : h(ui.GlyphTile, { glyph: info.outcome.succeeded ? "circleCheck" : info.outcome.failed ? "alert" : "clock" }),
          title: info.title,
          subtitle: datedAbove ? undefined : info.subtitle,
          meta: expanded ? "Hide" : undefined,
          selected: expanded,
          chips: info.chips.length ? info.chips : undefined,
          // Every run unfolds the same way; its conversation is a row inside.
          onOpen: () => setExpandedRun(expanded ? null : run.id),
        }),
        expanded ? h(ui.ContextBox, { label: "What happened" },
          h(ui.Stack, { gap: 2 },
            h(ui.QuietLine, { glyph: info.outcome.succeeded ? "circleCheck" : info.outcome.failed ? "alert" : "clock" }, info.detailTiming),
            (() => {
              const scoped = (Array.isArray(run.businesses) ? run.businesses : []).find((entry) => entry.businessId === businessId);
              const metaBits = [
                run.model ? `Model: ${run.model}` : null,
                run.harness ? `App: ${run.harness}` : null,
                run.actor && run.actor !== run.agent ? `Actor: ${run.actor}` : null,
                typeof run.costUsd === "number" ? `Cost: $${run.costUsd.toFixed(run.costUsd < 0.01 ? 4 : 2)}` : null,
                scoped?.decision === "skip" && scoped?.skipReason ? `Skipped: ${WORK_SKIP[scoped.skipReason] || scoped.skipReason}` : null,
              ].filter(Boolean);
              return metaBits.length ? ui.Caption(metaBits.join(" · ")) : null;
            })(),
            run.summary ? fullNote(jobsWithoutIds(run.summary), session) : ui.Paragraph("No note was left."),
            ...run.threads.map((ref) => h(ui.SelectRow, {
              key: ref.key,
              title: ref.name ? `Open the conversation in ${ref.label}` : "Open the conversation",
              subtitle: ref.hasCustomTitle ? ref.title : undefined,
              onOpen: () => openChannelKeepJob(ref),
            })),
            ...reviews.map((rev) => h(ui.SelectRow, {
              key: rev.id, title: rev.title, meta: "Review", onOpen: () => openReview(rev),
            })))) : null);
    };
    const openReview = (rev) => {
      if (!rev?.id) return;
      leftForReview = reviewsOpen ? { businessId, jobId, lane: reviewLane, all: allReviews } : null;
      const url = rev.reviewUrl || `${WORK_ORIGIN}/r/${encodeURIComponent(rev.id)}`;
      if (helpers.openCoreReview) void helpers.openCoreReview(url, rev.id, businessId, { id: job.id, name: job.name });
      else openTab?.("reviews", { businessId, params: { asset: rev.id, job: job.id } });
    };
    const reviewGroup = (label, reviews, { count = reviews.length, tone, chips } = {}) => {
      const shown = allReviews ? reviews : reviews.slice(0, compact ? 5 : 10);
      // What waits for this person is tinted; what's decided is a quiet row.
      const row = tone === "attention" ? (rev) => {
        const mark = helpers.reviewMark?.(rev);
        return h(ui.Callout, { key: rev.id, mark: mark?.tile, title: rev.title || "Untitled review",
          detail: [mark?.system, jobsSanitizeLine(rev.latestNote, 90), Number(rev.pendingDecisions) > 1 ? `${rev.pendingDecisions} changes to decide` : "", reviewsTabFormatAge(rev.updatedAt)].filter(Boolean).join(" · "), onOpen: () => openReview(rev) });
      } : null;
      return h(ui.Stack, { gap: 2 },
        row ? h(ui.Stack, { gap: 2 }, label ? h(ui.SectionTitle, { title: label }) : null, ...shown.map(row)) : h(ui.ListGroup, { label, count, tone }, ...shown.map((rev) => {
          // The system it changes, by logo and by name, as the Reviews page shows it.
          const mark = helpers.reviewMark?.(rev);
          return h(ui.SelectRow, {
            key: rev.id,
            avatar: mark?.tile ?? h(ui.GlyphTile, { glyph: "decisions" }),
            title: rev.title || "Untitled review",
            subtitle: [mark?.system, jobsSanitizeLine(rev.latestNote, 90) || reviewsTabProducerLine(rev.producer)].filter(Boolean).join(" · ") || undefined,
            meta: reviewsTabFormatAge(rev.updatedAt),
            chips: chips?.(rev),
            onOpen: () => openReview(rev),
          });
        })),
        shown.length < reviews.length
          ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "ghost", onClick: () => setAllReviews(true) }, `Show all ${reviews.length}`)) : null);
    };
    // The job's reviews, split as the Reviews page splits them (Rocha, 2026-12-15): what's yours to
    // decide, what was approved and isn't finished, and what's over. A list with nothing in it has no tab.
    const reviewLanes = [
      { value: "decide", label: "To decide", reviews: waiting, count: jobRev.waiting || waiting.length, tone: "attention",
        chips: (rev) => Number(rev.pendingDecisions) > 1 ? [{ label: `${rev.pendingDecisions} to decide`, tone: "amber" }] : undefined },
      { value: "follow", label: "Not finished", reviews: inMotionReviews, count: inMotionReviews.length },
      { value: "decided", label: "Decided", reviews: decidedReviews, count: decidedReviews.length },
    ].filter((entry) => entry.reviews.length);
    const shownLane = reviewLanes.find((entry) => entry.value === reviewLane) ?? reviewLanes[0];
    // One line, closed: a job says where the work stands, and Reviews is where decisions are made (Rocha, 2026-12-16).
    const reviewsSection = shownLane ? h(ui.Disclosure, { key: "reviews", title: "Reviews", glyph: "decisions", defaultOpen: reviewsOpen, onToggle: setReviewsOpen,
        summary: [waiting.length ? `${jobRev.waiting || waiting.length} to decide` : "", inMotionReviews.length ? `${inMotionReviews.length} not finished` : "",
          !waiting.length && !inMotionReviews.length ? `${decidedReviews.length} decided` : ""].filter(Boolean).join(" · ") },
      h(ui.Stack, { gap: 3 },
        reviewLanes.length > 1 ? h(ui.Tabs, { variant: "segmented", label: "Show reviews", value: shownLane.value, onChange: (value) => { setReviewLane(value); setAllReviews(false); },
          items: reviewLanes.map((entry) => ({ value: entry.value, label: `${entry.label} · ${entry.count}` })) }) : null,
        reviewGroup(reviewLanes.length > 1 ? undefined : shownLane.label, shownLane.reviews, shownLane))) : null;
    const openReportItem = (rep) => {
      if (!rep?.id) return;
      openTab?.("reports", { businessId, params: { job: job.id, reportId: rep.id } });
    };

    const quickLink = canLog && compact && full && !linkDraft && !fullState.loading && !fullState.error &&
      !resolvedThreads.some(t => t.channelId === currentConv?.channelId && t.messageId === currentConv?.rootId)
      ? workspacePublicThread(session, currentConv) : null;
    const confirmThread = async () => {
      if (!pendingThread || busy) return;
      setError("");
      if (pendingThread !== workspacePublicThread(session, activeConversation?.())) {
        setPendingThread(null);
        setError("You moved to another conversation. Open the one you want, then add it.");
        return;
      }
      setBusy(true);
      try {
        const saved = await store.recordActivity(businessId, jobId, { threadUrl: pendingThread });
        if (saved?.standingWorkId !== jobId || saved.thread?.url !== pendingThread) throw new Error("Couldn't confirm it was added. Reopen the job to check.");
        setPendingThread(null);
      } catch (err) {
        setError(String(err?.message ?? "Couldn't add this conversation."));
      } finally { setBusy(false); }
    };
    const runner = isProject ? null : agents.find(full?.lastRun?.agent ?? job.lastResult?.agent);
    // Who answers for it and who does the work, each called what it is: a person or an agent.
    const assignedAgent = jobAgentState(full ?? job, businessId);
    // A newer note from a different agent does not tell us who ran the job.
    const lastRun = full?.lastRun ?? historyRuns[0];
    const workedBy = jobWorkedBy(job, { lastRun }, assignedAgent?.name ? [] : updates);
    const worker = agents.find(workedBy?.name);
    const ownerName = jobOwnerName(full ?? job, reviewer, helpers.access?.email);
    const needsApprover = Boolean(approver && approver.kind !== "anyone" && approver.can === false);
    const approverPeople = helpers.peopleStore?.stateOf?.(businessId)?.people ?? null;
    const approverSelectedId = approver ? jobApproverSelectedId(approver, approverPeople) : "";
    const approverOptions = approver && maySetApprover ? jobApproverOptions(approver, approverPeople) : [];
    const saveApprover = async (next) => {
      const value = String(next ?? "").trim();
      if (!value || approverBusy) return;
      setApproverBusy(true);
      setApproverError("");
      try {
        await store.setJobApprover(businessId, jobId, value);
        setApproverTyping(false);
        setApproverDraft("");
      } catch (err) {
        setApproverError(String(err?.message ?? err ?? "Black 4 couldn't change who approves this job."));
      } finally { setApproverBusy(false); }
    };
    const onPickApprover = (value) => {
      setApproverError("");
      if (value === "?") { setApproverTyping(true); return; }
      setApproverTyping(false);
      setApproverDraft("");
      if (value === approverSelectedId) return;
      void saveApprover(value);
    };
    const approverChip = !approver ? undefined
      : needsApprover
        ? { label: "Needs an approver", tone: "amber", glyph: "alert" }
        : approver.kind === "team"
          ? { label: "Team", glyph: "people" }
          : approver.kind === "person"
            ? { label: "Person", glyph: "user" }
            : undefined;
    const approverFact = approver ? {
      label: "Who approves",
      value: maySetApprover
        ? h(ui.Pill, { label: "Who approves", value: approverTyping ? "?" : approverSelectedId, disabled: approverBusy, options: approverOptions, onChange: onPickApprover })
        : approver.kind === "anyone" ? "Anyone" : (approver.name || (needsApprover ? "Needs an approver" : approver.kind === "team" ? "Named team" : "Named person")),
      chip: approverChip,
      more: maySetApprover && (approverTyping || approverError)
        ? h(ui.Stack, { gap: 2 },
            approverTyping ? h(ui.Actions, null,
              h(ui.Input, { controlSize: "sm", value: approverDraft, disabled: approverBusy, placeholder: "Person: name or email", "aria-label": "Approver name or email",
                onChange: (event) => setApproverDraft(event.target.value),
                onKeyDown: (event) => { if (event.key === "Enter") void saveApprover(approverDraft); } }),
              h(ui.Button, { size: "sm", variant: "prominent", loading: approverBusy, disabled: !approverDraft.trim(), onClick: () => void saveApprover(approverDraft) }, "Save"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: approverBusy, onClick: () => { setApproverTyping(false); setApproverDraft(""); setApproverError(""); } }, "Cancel")) : null,
            approverError ? ui.ErrorLine(approverError) : null)
        : undefined,
      note: approverBusy
        ? "Saving…"
        : needsApprover
          ? `${approver.name || "The named approver"} can no longer approve here, so anyone who can may approve.${maySetApprover ? " Name somebody else, or choose Anyone." : ""}`
          : undefined,
    } : null;
    const approvalRow = approverFact ? h(ui.Stack, { gap: 2 },
      h(ui.Group, null, h(ui.Row, {
        title: approverFact.label,
        icon: h(ui.Glyph, { name: approverChip?.glyph || "people" }),
        description: approverChip?.label,
        trailing: maySetApprover ? approverFact.value : ui.Strong(approverFact.value),
      })),
      approverFact.note ? ui.Line(approverFact.note) : null,
      approverFact.more) : null;
    const talk = resolvedThreads.find((item) => item.messageId) ?? null;
    const openReferenceLink = (item) => {
      const ctxParsed = typeof contextUrlParse === "function" ? contextUrlParse(item.url) : null;
      if (ctxParsed && openTab) {
        openTab("context", {
          businessId: ctxParsed.businessId || businessId,
          params: ctxParsed.doc ? { doc: ctxParsed.doc } : {},
        });
        return;
      }
      openExternal?.(item.url);
    };
    const openNewest = !newest ? undefined : newest.kind === "report" ? () => openReportItem(newest.item) : newest.kind === "review" ? () => openReview(newest.item)
      : openExternal ? () => openReferenceLink(newest.item) : undefined;
    const askedWords = asked?.text ? jobsNoteLine(asked.text, 320).line : "";
    const delivers = jobsWithoutIds(full?.summary ?? "").trim();
    // Keep the next decision reachable even when a newer report or update wins Latest work.
    const queue = helpers.reviewQueue?.scopedQueue({ businessId });
    const available = new Set(queue?.businessId === businessId ? queue.reviews?.map(row => row.assetId) : []);
    const pending = waiting.find(review => available.has(review.id)) ?? waiting[0];
    const otherReview = !pending && newest?.kind !== "review" ? inMotionReviews[0] ?? decidedReviews[0] : null;
    const heldUp = workHeldUpOn(job), heldThread = heldUp?.threadUrl ? workResolveThread(heldUp.threadUrl, session) : null;
    const facts = full ? h(ui.FactList, { label: "About this job", items: [
      // Where the work stopped, and the way to the conversation that moves it on.
      heldUp ? { label: workHeldUpLabel(heldUp), value: jobsSanitizeLine(heldUp.body, 200) || "Open the conversation to see why",
        note: [heldUp.agent, workAgo(heldUp.createdAt, now())].filter(Boolean).join(" · ") || undefined,
        onOpen: heldThread?.messageId && (openChannel || openChannelBesidePanel) ? () => openChannelKeepJob(heldThread) : undefined }
        : job.nextStep?.text && !done ? { label: "Next step", value: jobsSanitizeLine(job.nextStep.text, 200), note: workAgo(job.nextStep.at, now()) || undefined } : null,
      pending ? { label: "Open review", value: pending.title || "Untitled review",
        note: pending.pendingDecisions > 1 ? `${pending.pendingDecisions} decisions pending` : "Waiting for a decision",
        onOpen: () => openReview(pending) } : otherReview ? {
        label: "Open review", value: otherReview.title || "Untitled review",
        note: otherReview.pendingExecution > 0 ? "Decided and not finished" : "Decided", onOpen: () => openReview(otherReview) } : null,
      { ...jobDeliversFact({ summary: showBrief ? delivers : delivers && briefLine, write: mayEdit ? () => setEditing("edit") : undefined }), more: delivers ? briefMore : null },
      ...jobWhyFacts({ why: jobsWithoutIds(full.why ?? "").trim(), asked, words: askedWords, place: sourcePlace, askedAgo: workAgo(asked?.at, now()), madeAgo: workAgo(full.createdAt, now()),
        open: started && (openChannel || openChannelBesidePanel) ? () => openChannelKeepJob({ ...started, title: sourcePlace }) : undefined,
        write: mayEdit ? () => setEditing("edit") : undefined }).map(fact => asked?.name && fact.onOpen && sourceLabel
          ? { ...fact, note: fact.quote ? sourceLabel : sourcePlace } : fact),
      ...(goalLabels.length ? goalLabels.map((goal, at) => ({ label: at ? "Also helps" : "Goal", value: goal.title,
        onOpen: openTab ? () => openTab("home", { businessId, params: { goal: goal.id || goal.path } }) : undefined })).slice(0, 2)
        : cameFrom ? [{ label: "Goal", value: cameFrom.title }] : [{ label: "Goal", value: "Not tied to a goal yet" }]),
      ownerName ? { label: "Owner", value: ownerName, chip: { label: "Person", glyph: "user" } } : null,
      workedBy && workedBy.name !== assignedAgent?.name ? { label: "Done by", avatar: worker ? agentAvatar(worker) : undefined, value: workedBy.name, chip: { label: "Agent", glyph: "robot" },
        note: workedBy.at ? `Last worked on it ${workAgo(workedBy.at, now())}` : undefined, onOpen: worker ? () => agents.open(worker.pubkey) : undefined }
        : null,
      // Keep the newest output when it differs from the pending Review above.
      !newest || newest.item === pending ? null : { label: "Latest work", value: newest.title,
        note: [newestWhat, newest.at ? workAgo(newest.at, now()) : null].filter(Boolean).join(" · "), onOpen: openNewest },
      // One click from the top: finding the latest conversation is what most people open a job for.
      talk ? { label: "Last talk", value: talk.title || talk.label, note: [threadSubtitle(talk), threadWhen(talk)].filter(Boolean).join(" · ") || undefined,
        onOpen: openChannel || openChannelBesidePanel ? () => openChannelKeepJob(talk) : openExternal && talk.url ? () => openExternal(talk.url) : undefined } : null,
    ] }) : null;
    // A run under way has nothing to read yet: the newest one that's over does.
    const newestRun = runs.find((run) => run.state !== "running") ?? runs[0] ?? null;
    const failedNote = recurringStatus?.latestAttempt?.alert ? jobsSanitizeLine(historyRuns[0]?.summary, 200) : "";
    const failedIsAll = Boolean(failedNote) && newestRun === historyRuns[0] && !jobsNoteLine(newestRun.summary, 200).more && !newestRun.threads?.length && !newestRun.reviewIds?.length;
    const runBars = isProject ? [] : jobRunBars(historyRuns, businessId, now());
    const pickedRun = historyRuns.find((run) => run.id === picked) ?? null;
    const shownRun = pickedRun ?? (newestRun && !failedIsAll && !(latest && newestRun.reviewIds?.includes(latest.id)) ? newestRun : null);
    const olderRuns = runs.filter((run) => run !== newestRun);
    const historyCount = timeline.length + olderRuns.length;
    const nothingYet = Boolean(isProject && full && !done && !fullState.loading && !fullState.error && !logging
      && !updates.length && !resolvedThreads.length && !links.length && !jobRev.items.length && !reports.count && !runs.length);
    const linkButton = quickLink && quickLink !== pendingThread && !nothingYet
      ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setPendingThread(quickLink) }, "Add this conversation")) : null;
    // Multi-channel Buzz threads: deduplicated, highlights the open conversation, and keeps this Job pinned beside cross-channel jumps.
    const conversations = resolvedThreads.length > 0
      ? h(ui.Section, { title: resolvedThreads.some((item) => item.messageId) ? "Conversations" : "Channel", glyph: "message" },
          navFailure
            ? h(ui.Notice, {
                title: navFailure.reason === "malformed_thread"
                  ? "That link is broken"
                  : "Couldn't open that conversation",
              },
                h(ui.Stack, { gap: 2 },
                  ui.Line(
                    navFailure.reason === "malformed_thread"
                      ? `${navFailure.target.title || navFailure.target.label} can't be found. Nothing here has changed.`
                      : `${navFailure.target.title || navFailure.target.label} didn't open. You may not be in that channel.`,
                  ),
                  h(ui.Actions, null,
                    h(ui.Button, { size: "sm", variant: "outline", onClick: () => openChannelKeepJob(navFailure.target) }, "Retry"),
                    navFailure.canOpenChannel
                      ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openChannelKeepJob(navFailure.target, { channelOnly: true }) }, `Open ${navFailure.target.label || "channel"}`)
                      : null,
                    h(ui.Button, { size: "sm", variant: "subtle", onClick: () => setNavFailure(null) }, "Dismiss"))))
            : null,
          h(ui.ListGroup, null,
            ...shownThreads.map((item) => {
              const isHere = Boolean(
                currentConv?.channelId === item.channelId
                && (item.messageId ? currentConv.rootId === item.messageId : !currentConv.rootId),
              );
              return h(ui.SelectRow, {
                key: item.key,
                title: item.title || item.label,
                subtitle: threadSubtitle(item),
                meta: threadWhen(item),
                selected: isHere,
                chips: compactChips(threadChips(item, isHere)),
                onOpen: openChannel || openChannelBesidePanel
                  ? () => openChannelKeepJob(item)
                  : openExternal && item.url ? () => openExternal(item.url) : undefined,
              });
            })),
          shownThreads.length < resolvedThreads.length
            ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "ghost", onClick: () => setAllThreads(true) }, `Show all ${resolvedThreads.length}`)) : null,
          jobChannels.length > 0 && (openChannel || openChannelBesidePanel) && resolvedThreads.some((item) => item.messageId)
            ? h(ui.Actions, null,
                jobChannels.length === 1
                  ? h(ui.Button, {
                      size: "sm",
                      variant: "subtle",
                      onClick: () => openChannelKeepJob({ channelId: jobChannels[0].channelId }),
                    }, "Start a conversation")
                  : h(ui.Pill, {
                      label: "Channel to start a conversation in",
                      placeholder: "Start a conversation in…",
                      value: "",
                      options: jobChannels.map((ch) => ({ id: ch.channelId, label: ch.label })),
                      onChange: (channelId) => { if (channelId) openChannelKeepJob({ channelId }); },
                    }))
            : null)
      : null;
    const agentChoice = fullState.data?.agentChoice ?? null;
    const detailJob = { ...job, agent: assignedAgent };
    const agentNeed = workAgentNeed(detailJob);
    const needsAgentNow = workMissingAgent(detailJob);
    const hasAgentNeed = Boolean(agentNeed);
    const hasCustomerWords = job.customerWords === true;
    const canAllowCustomerWords = helpers.access?.staff === true;
    const customerNote = typeof full?.businessNotes?.[businessId] === "string"
      ? full.businessNotes[businessId].trim()
      : "";
    const waitsForBlack4Ok = agentNeed === "Needs Black 4's OK";
    const showTopCustomerWords = waitsForBlack4Ok || (
      hasCustomerWords && canAllowCustomerWords && !assignedAgent?.id && !["paused", "done"].includes(job.status)
    );
    const showSettingsCustomerWords = hasCustomerWords && !showTopCustomerWords && canAllowCustomerWords && typeof store.allowCustomerWords === "function";
    const approveCustomerWords = async () => {
      if (!full || typeof full.version !== "number" || allowingWords || busy) return;
      setAllowingWords(true);
      setError("");
      try {
        await store.allowCustomerWords(businessId, jobId, full.version);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't allow this job."));
      } finally {
        setAllowingWords(false);
      }
    };
    const allowCustomerWordsButton = canAllowCustomerWords && typeof store.allowCustomerWords === "function"
      ? h(ui.Button, {
          size: "sm",
          variant: showTopCustomerWords ? "prominent" : "outline",
          loading: allowingWords,
          disabled: busy || !full || typeof full.version !== "number",
          onClick: () => void approveCustomerWords(),
        }, "I've read it, allow")
      : undefined;
    const customerWordsBlock = showTopCustomerWords
      ? h(ui.Stack, { gap: 2 },
          h(ui.Callout, {
            tone: "attention",
            title: "A customer changed this job",
            detail: "Black 4's agents won't run it until someone at Black 4 has read it.",
            action: allowCustomerWordsButton,
          }),
          full?.instructions
            ? h(ui.ContextBox, { label: "What the agent is told to do" }, ui.Paragraph(full.instructions))
            : fullState.loading
              ? h(ui.Skeleton, { layout: "item" })
              : null,
          customerNote
            ? h(ui.ContextBox, { label: "Note for this business" }, ui.Paragraph(customerNote))
            : null)
      : null;
    const agentScope = `${businessId}|${jobId}`;
    const activeAgentError = agentNotice?.scope === agentScope ? agentNotice.message : "";
    const assignedBuzzAgent = assignedAgent?.id ? agents.findByPubkey?.(assignedAgent.id) ?? null : null;
    const tellAgent = helpers.tellAgent;
    const recipient = tellAgent?.agentFor(agentChoice, assignedAgent);
    const tellAssignment = fullState.assignment;
    const tell = recipient && tellAssignment ? {
      recipient,
      post: tellAgent.posted(businessId, job, assignedAgent.id, tellAssignment),
      due: jobAgentCanTellNow(job, now()),
      repeating: job.status === "active" && !isProject && Boolean(job.schedule),
      open: tellAgent.openThread,
      send: (retry) => tellAgent.askAgent({ businessId, job, id: assignedAgent.id, assignment: tellAssignment, retry, latest: () => {
        const current = store.job(businessId, jobId);
        const snapshot = workFindJob(store.goals(businessId).data, jobId);
        return { job: { ...snapshot, ...current.data?.job }, choice: current.data?.agentChoice,
          assigned: jobAgentState(current.data?.job, businessId), assignment: current.assignment };
      } }),
    } : null;
    const jobAgentPanel = (assignedAgent || agentChoice?.mayAssign || activeAgentError)
      ? h(JobAgentControl, {
          key: agentScope,
          agent: assignedAgent,
          choice: agentChoice,
          error: activeAgentError,
          onError: (msg) => setAgentNotice(msg ? { scope: agentScope, message: msg } : null),
          onAssign: typeof store.setJobAgent === "function"
            ? (nextAgentId, expectedAgentId) => store.setJobAgent(businessId, jobId, nextAgentId, expectedAgentId)
            : null,
          onRefresh: () => { void store.loadJob(businessId, jobId, { force: true }).catch(() => {}); },
          onOpenAgent: assignedBuzzAgent ? () => agents.open(assignedBuzzAgent.pubkey) : null,
          tell,
          disabled: busy,
        })
      : null;
    const statusLook = jobLook(detailJob);
    const briefContent = h(ui.Stack, { gap: 4 },
      canLog && linkDraft?.url
        ? h(ui.Notice, { title: `Attach ${linkDraft.channelName ? `#${linkDraft.channelName.replace(/^#/, "")}` : "Buzz"} conversation to this job?` },
            ui.Line(linkDraft.title || linkDraft.url),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: attachIncomingThread }, "Add it here"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => onClearLinkDraft?.() }, "Dismiss")))
        : null,
      confirming && canChangeStatus
        ? h(ui.Notice, { title: `Pause ${job.name}?` },
            ui.Line(others.length
              ? `This job also runs for ${others.length} other business${others.length === 1 ? "" : "es"} (${others.slice(0, 3).map((entry) => entry.name).join(", ")}${others.length > 3 ? "…" : ""}). Pausing stops it for all of them.`
              : "Agents stop running it until you resume it. Nothing it already did is undone."),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "destructive", loading: busy, onClick: () => change("paused") }, "Pause job"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setConfirming(false) }, "Cancel")))
        : null,
      graduating && canRepeat
        ? h(ui.Notice, { title: "Repeat this on a schedule?" },
            ui.Line("It keeps its history and runs on the schedule you pick."),
            h(ui.Row, { title: "Runs", trailing: h(ui.Pill, {
              label: "How often", value: gradCadence, disabled: busy, onChange: setGradCadence,
              options: WORK_CADENCES.filter((c) => c.id !== "none").map((entry) => ({ id: entry.id, label: entry.label })),
            }) }),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: doGraduate }, "Start repeating"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setGraduating(false) }, "Cancel")))
        : null,
      error ? ui.ErrorLine(error) : null,
      fullState.error ? h(ui.Failure, { message: "Couldn't refresh job details.", retry: () => void store.loadJob(businessId, jobId, { force: true }).catch(() => {}) }) : null,
      outputs.error ? h(ui.Failure, { message: "Couldn't refresh the job's reviews or reports.", retry: outputs.refresh }) : null,
      h(ui.StatusHeader, {
        title: job.name,
        status: pill(statusLook),
        detail: [isProject ? "On-demand" : "Recurring",
          job.dueAt ? `Due ${jobEndsDay(job.dueAt) || job.dueAt.slice(0, 10)}` : "",
          job.approval === "auto" ? "Acts without asking" : "",
          !openTab && goalLabels.length ? goalLabels.map((g) => g.title).join(", ") : ""].filter(Boolean).join(" · "),
      }),
      Array.isArray(full?.labels) && full.labels.length
        ? h(ui.ChipRow, null, ...full.labels.filter((l) => l?.name && !l.archivedAt).map((l) => h(ui.Chip, { key: l.id ?? l.name, label: l.name })))
        : null,
      isPrivate ? h(ui.QuietLine, { glyph: "lock" }, sendTo.length <= 3
        ? `Private to ${sendTo.map((person) => person.name || person.email || "one person").join(", ").replace(/, ([^,]*)$/, " and $1")}`
        : `Private to ${sendTo[0].name || sendTo[0].email || "one person"} and ${sendTo.length - 1} others`) : null,
      customerWordsBlock,
      needsAgentNow ? jobAgentPanel : null,
      approvalRow,
      !needsAgentNow ? jobAgentPanel : null,
      // What went wrong last time comes before when it runs next.
      recurringStatus?.latestAttempt ? h(ui.Callout, {
        tone: recurringStatus.latestAttempt.alert ? "bad" : recurringStatus.latestAttempt.value === "In progress" ? "moving" : "off",
        title: failedNote || (recurringStatus.latestAttempt.value === "In progress" ? "Running now" : `${recurringStatus.latestAttempt.title}: ${recurringStatus.latestAttempt.value}`),
        eyebrow: failedNote ? "The last run failed" : undefined,
        detail: failedNote ? recurringStatus.latestAttempt.description.replace(/^Failed · /, "") : recurringStatus.latestAttempt.description,
      }) : null,
      recurringStatus ? h(ui.Stack, { gap: 2 },
        h(ui.FactList, { label: "When it runs", items: [recurringStatus.lastFinished, recurringStatus.nextRun].map(fact => ({
          label: hasAgentNeed && fact.title === "Next run" ? "Schedule" : fact.title, value: fact.value, note: fact.description,
          chip: fact.alert ? { label: "It failed", tone: "amber" } : undefined,
        })) }),
        runBars.length > 1 ? h(ui.RunStrip, { label: jobRunsLine(runBars), items: runBars, value: pickedRun?.id ?? null,
          onChange: (id) => setPicked(pickedRun?.id === id ? null : id) }) : null) : null,
      full?.week && (full.week.runs > 0 || full.week.reviews > 0)
        ? h(ui.StudioCard, { padded: true },
            h(ui.Stack, { gap: 2 },
              ui.Caption("Last 7 days"),
              h(ui.CardGrid, { label: "Last 7 days", min: "5.5rem", fit: true },
                h(ui.StatTile, { label: "Runs", value: String(full.week.runs) }),
                full.week.failed > 0 ? h(ui.StatTile, { label: "Failed", value: String(full.week.failed), tone: "bad" }) : null,
                h(ui.StatTile, { label: "Reviews", value: String(full.week.reviews) }),
                typeof full.week.costUsd === "number" ? h(ui.StatTile, { label: "Cost", value: `$${full.week.costUsd.toFixed(2)}` }) : null),
              full.week.costUnreported > 0 ? ui.Caption(`${full.week.costUnreported} ${full.week.costUnreported === 1 ? "run" : "runs"} without reported cost`) : null))
        : null,
      shownRun ? h(ui.Section, { title: pickedRun && pickedRun !== newestRun ? "This run" : "Latest result", glyph: "circleCheck" }, h(ui.ListGroup, null, runRow(shownRun)))
        : !runs.length && fullState.loading ? h(ui.Skeleton, { layout: "item" }) : null,
      // What it delivers is the first fact; without it, the start of the instructions stands in.
      briefLine && !delivers ? h(ui.Stack, { gap: 2 }, ui.Paragraph(showBrief ? brief : briefLine), briefMore ? h(ui.Actions, null, briefMore) : null) : null,
      facts,
      reviewsSection,
      logging
        ? h(ui.Stack, { as: "form", gap: 3, onSubmit: submitActivity },
            h(ui.TextField, { label: "What happened?", rows: 3, maxLength: 2000, value: logBody, onChange: setLogBody, autoFocus: true, disabled: busy, placeholder: "The new photos are done. Waiting on prices from Sam." }),
            h(ui.TextField, { label: "Link", optional: true, description: "A conversation, document or web page.", rows: 1, maxLength: 2048, value: logLinkUrl, onChange: setLogLinkUrl, disabled: busy }),
            h(ui.Row, { title: "This is", trailing: h(ui.Pill, {
              label: "Type of update", value: logKind, disabled: busy, onChange: setLogKind,
              options: [
                { id: "moving", label: "Progress" },
                { id: "decision", label: "A decision" },
                { id: "shipped", label: "Finished work" },
                { id: "question", label: "Question" },
                { id: "blocker", label: "Problem" },
                { id: "note", label: "Update" },
              ],
            }) }),
            h(ui.Disclosure, { title: "Next step & waiting on (optional)", summary: [logNextStep.trim() ? "Next step set" : null, logWaitingOn.trim() ? `Waiting on ${logWaitingOn.trim()}` : null].filter(Boolean).join(" · ") || undefined },
              h(ui.Stack, { gap: 2 },
                h(ui.TextField, { label: "Next step", optional: true, rows: 1, maxLength: 500, value: logNextStep, onChange: setLogNextStep, disabled: busy, placeholder: "Publish updated pricing sheet" }),
                h(ui.TextField, { label: "Waiting on", optional: true, rows: 1, maxLength: 200, value: logWaitingOn, onChange: setLogWaitingOn, disabled: busy, placeholder: "Name of person or team" }))),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "brand", loading: busy, disabled: !canLog, onClick: submitActivity }, "Save"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setLogging(false) }, "Cancel")))
        : null,
      missing.length
        ? h(ui.Callout, { title: "This job needs a skill that's off",
            detail: `It won't run until ${missing.map((skill) => skill.name).join(", ")} ${missing.length === 1 ? "is" : "are"} on${missing.some((skill) => skill.missing?.length) ? ` (waiting on ${[...new Set(missing.flatMap((skill) => skill.missing ?? []))].join(", ")})` : ""}.`,
            action: h(ui.Button, { size: "sm", variant: "outline", onClick: onSkills }, "Go to Skills") })
        : null,
      isProject && blocked ? h(ui.Callout, { title: "This job is stuck", detail: "Someone marked it as waiting on something.",
        action: canChangeStatus ? h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => change("active") }, "No longer stuck") : undefined }) : null,
      quickLink && quickLink === pendingThread
        ? h(ui.Notice, { title: "Add this conversation to " + job.name + "?" },
            ui.Line("Everyone who can see this job will see a link to it."),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: confirmThread }, "Add it"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setPendingThread(null) }, "Cancel")))
        : null,
      recent.length ? h(ui.Section, { title: "Latest update", glyph: "circleDot" }, h(ui.ListGroup, null, ...recent.map(activityRow))) : null,
      isProject ? conversations : null,
      nothingYet
        ? h(ui.Stack, { gap: 4 },
            full.instructions && jobsNoteLine(full.instructions, 4000).line !== brief
              ? h(ui.ContextBox, { label: "The plan" }, ui.Paragraph(full.instructions)) : null,
            h(ui.EmptyState, {
              glyph: "sparkles",
              title: "Nobody has started on this yet",
              description: quickLink
                ? "Is this the conversation where the work happens? Add it, and what's said here shows up on this job."
                : "Open the conversation where the work happens, then come back here to add it. What's said there shows up on this job.",
              frame: "none",
              action: quickLink && quickLink !== pendingThread
                ? h(ui.Button, { variant: "prominent", disabled: busy, onClick: () => setPendingThread(quickLink) }, "Add this conversation") : undefined,
            }))
        : null,
      // What the job last told people: its newest report, read in Reports.
      latest
        ? h(ui.Section, { title: "Latest report", glyph: "inbox",
            action: reports.count > 1 && openTab
              ? h(ui.Button, { size: "sm", variant: "ghost", onClick: () => openTab("reports", { businessId, params: { job: job.id } }) }, "All its reports") : null },
            h(ui.ListGroup, null,
              h(ui.SelectRow, {
                key: latest.id,
                avatar: h(ui.GlyphTile, { glyph: "inbox", tone: "blue" }),
                title: latest.title || "Untitled report",
                // Its finding, never the agent's version note.
                subtitle: reportsTakeaway(latest) || undefined,
                meta: reviewsTabFormatAge(latest.updatedAt),
                chips: canRun && reportsIsNew(latest) ? [{ label: "New", tone: "blue" }] : undefined,
                onOpen: () => openReportItem(latest),
              })))
        : null,
      isProject ? null : conversations,
      linkButton,
      // Everything older in one place, closed until someone wants it.
      historyCount
        ? h(ui.Disclosure, { title: `History (${historyCount})`, glyph: "clock", defaultOpen: historyOpen, onToggle: setHistoryOpen },
            h(ui.Stack, { gap: 4 },
              timeline.length ? h(ui.ListGroup, { label: "Earlier updates" }, ...timeline.map(activityRow)) : null,
              olderRuns.length ? h(ui.ListGroup, { label: "Earlier results" }, ...olderRuns.map(runRow)) : null))
        : null,
      links.length > 0
        ? (() => {
            const renderRefRow = (item) => {
              const ctxParsed = typeof contextUrlParse === "function" ? contextUrlParse(item.url) : null;
              const subBits = [
                ctxParsed ? "Context document" : null,
                item.mergeCommitSha ? `Commit ${String(item.mergeCommitSha).slice(0, 7)}` : null,
                item.deploymentEvidence?.ref ? `Ref ${item.deploymentEvidence.ref}` : null,
              ].filter(Boolean);
              return h(ui.SelectRow, {
                key: item.id,
                title: item.label,
                subtitle: subBits.join(" · ") || undefined,
                meta: workAgo(item.updatedAt, now()) ?? undefined,
                chips: [
                  ctxParsed ? { label: "Context", tone: "blue" } : (item.kind ? { label: item.kind.toUpperCase() } : null),
                  ...workLinkReports(item).map(label => ({ label })),
                  item.status && !["pr", "mr"].includes(item.kind) && !item.prNumber &&
                    !["merged", "shipped", "deployed"].includes(item.status) ? { label: item.status } : null,
                ].filter(Boolean),
                onOpen: (ctxParsed && openTab) || openExternal ? () => openReferenceLink(item) : undefined,
              });
            };
            return h(ui.Disclosure, { title: `Files and links (${links.length})`, glyph: "link" },
              h(ui.ListGroup, null, ...links.map(renderRefRow)));
          })()
        : null,
      suggestions.length && openTab
        ? h(ui.Disclosure, { title: `Related jobs (${suggestions.length})`, glyph: "sparkles" }, h(ui.ListGroup, null,
            ...suggestions.map(other => h(ui.SelectRow, {
              key: other.id, title: other.name, subtitle: other.repo ? `Shares ${other.repo}` : "Works on the same thing",
              onOpen: () => openTab("jobs", { businessId, params: { job: other.id } }),
            }))))
        : null,
      Array.isArray(fullState.data?.models) && fullState.data.models.length > 0
        ? h(ui.Disclosure, { title: `Model performance (${fullState.data.models.length})`, glyph: "sparkles" },
            h(ui.StudioCard, null,
              ...fullState.data.models.map((entry, idx) => {
                const successPct = typeof entry.successRate === "number" ? `${Math.round(entry.successRate * 100)}% ok` : "No finished runs";
                const metaBits = [
                  `${entry.runs} ${entry.runs === 1 ? "run" : "runs"}`,
                  entry.failed ? `${entry.failed} failed` : null,
                  entry.stopped ? `${entry.stopped} stopped` : null,
                  typeof entry.averageMinutes === "number" ? `${entry.averageMinutes.toFixed(1)}m avg` : null,
                  typeof entry.averageCostUsd === "number" ? `$${entry.averageCostUsd.toFixed(2)} avg` : null,
                  entry.reviews ? `${entry.reviews} reviews${typeof entry.approvalRate === "number" ? ` (${Math.round(entry.approvalRate * 100)}% approved)` : ""}` : null,
                ].filter(Boolean);
                return h(ui.StackedRow, {
                  key: entry.model || idx,
                  title: entry.model || "Unknown model",
                  subtitle: metaBits.join(" · "),
                  status: h(ui.SignalPill, { tone: typeof entry.successRate === "number" ? (entry.successRate >= 0.85 ? "good" : entry.successRate >= 0.5 ? "attention" : "bad") : "off" }, successPct),
                  divider: idx < fullState.data.models.length - 1,
                });
              })))
        : null,
      full && (sendToSection || runner || skills.length || full.tools?.length || full.contextPaths?.length || full.businessContextPaths?.[businessId]?.length || fullState.data?.reach?.length || full.instructions || customerNote || showSettingsCustomerWords)
        ? h(ui.Disclosure, { title: "Settings", glyph: "settings" },
            h(ui.Stack, { gap: 4 },
              runner ? h(ui.ListGroup, { label: "Who does it" },
                h(ui.SelectRow, { avatar: agentAvatar(runner), title: runner.name, onOpen: () => agents.open(runner.pubkey) })) : null,
              sendToSection,
              skills.length ? h(ui.Stack, { gap: 2 },
                h(ui.SectionTitle, { title: "Skills it uses" }),
                h(ui.Group, null, ...skills.map((skill) => h(ui.Row, {
                  key: skill.name,
                  title: skill.name,
                  trailing: skill.state === "on" ? ui.Value("On") : ui.Alert(skill.state === "waiting" ? "Waiting" : "Off"),
                })))) : null,
              Array.isArray(full.tools) && full.tools.length ? h(ui.Stack, { gap: 2 },
                h(ui.SectionTitle, { title: "Tools it uses" }),
                h(ui.CapPills, { items: full.tools.map((name) => ({ label: name, tone: "on" })) })) : null,
              (() => {
                const ctxFiles = [...new Set([...(Array.isArray(full.contextPaths) ? full.contextPaths : []), ...(Array.isArray(full.businessContextPaths?.[businessId]) ? full.businessContextPaths[businessId] : [])])];
                return ctxFiles.length ? h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Context files it reads" }),
                  h(ui.ListGroup, null, ...ctxFiles.map((path) => h(ui.SelectRow, {
                    key: path,
                    title: path,
                    onOpen: openTab ? () => openTab("context", { businessId, params: { path } }) : undefined,
                  })))) : null;
              })(),
              Array.isArray(fullState.data?.reach) && fullState.data.reach.length > 0 ? h(ui.Stack, { gap: 2 },
                h(ui.SectionTitle, { title: `Business reach (${fullState.data.reach.length})` }),
                h(ui.Group, null, ...fullState.data.reach.map((entry) => h(ui.Row, {
                  key: entry.businessId,
                  title: entry.name || entry.businessId,
                  description: [
                    entry.goals?.length ? `${entry.goals.length} ${entry.goals.length === 1 ? "goal" : "goals"}` : null,
                    entry.skillsUnknown ? "Skills unreadable" : entry.missingSkills?.length ? `Missing skills: ${entry.missingSkills.join(", ")}` : "Ready",
                  ].filter(Boolean).join(" · "),
                })))) : null,
              full.instructions && (!nothingYet || showSettingsCustomerWords) && !showTopCustomerWords
                ? h(ui.ContextBox, { label: "What the agent is told to do" }, ui.Paragraph(full.instructions))
                : null,
              customerNote && !showTopCustomerWords
                ? h(ui.ContextBox, { label: "Note for this business" }, ui.Paragraph(customerNote))
                : null,
              h(ui.FactList, {
                label: "Job record",
                items: [
                  full.maintainedBy ? { label: "Maintained by", value: full.maintainedBy === "black4" ? "Black 4" : "Your team" } : null,
                  full.isStandard ? { label: "Standard job", value: "Yes" } : null,
                  full.competingRuns && full.competingRuns > 1 ? { label: "Agents per slot", value: String(full.competingRuns) } : null,
                  full.dueAt ? { label: "Due date", value: jobEndsDay(full.dueAt) || full.dueAt } : null,
                  full.endsAt ? { label: "Ends after", value: jobEndsDay(full.endsAt) || full.endsAt } : null,
                  Number.isFinite(full.version) ? { label: "Version", value: `v${full.version}` } : null,
                  full.updatedAt ? { label: "Last updated", value: [workAgo(full.updatedAt, now()), full.updatedBy].filter(Boolean).join(" · ") } : null,
                  full.id ? { label: "Job ID", value: full.id } : null,
                ].filter(Boolean),
              }),
              showSettingsCustomerWords
                ? h(ui.Stack, { gap: 2 },
                    ui.Caption(customerNote && full.instructions
                      ? "A customer changed this job. Read the instructions and note above before allowing Black 4's agents to run it."
                      : customerNote
                        ? "A customer changed this job. Read the note above before allowing Black 4's agents to run it."
                        : "A customer changed this job. Read the instructions above before allowing Black 4's agents to run it."),
                    h(ui.Actions, null, allowCustomerWordsButton))
                : null))
        : null);

    return h(ui.Subview, { header }, leaveWarning,
      h(ui.PanelBody, { narrow: !compact, place }, briefContent));
  }

  // ---- New job --------------------------------------------------------------------
  function JobForm({ businessId, goalPath = null, initialKind = "project", initialThread = null, onDone, onCancel, onUnsaved }) {
    useWorkStore(React, store);
    const goals = Array.isArray(store.goals(businessId).data?.goals) ? store.goals(businessId).data.goals : [];
    const [kind, setKind] = React.useState(initialKind === "recurring" ? "recurring" : "project");
    const [name, setName] = React.useState(initialThread?.title ? initialThread.title.slice(0, 120) : "");
    const [instructions, setInstructions] = React.useState("");
    const [why, setWhy] = React.useState("");
    const [delivers, setDelivers] = React.useState("");
    const [goal, setGoal] = React.useState(goalPath ?? "");
    const [due, setDue] = React.useState("");
    const [schedule, setSchedule] = React.useState(() => ({ ...jobScheduleDraft(null), way: "times", days: [1] }));
    const [asks, setAsks] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    const [startName] = React.useState(name);
    useUnsavedText(React, onUnsaved, Boolean(instructions.trim() || why.trim() || delivers.trim() || due) || name !== startName);

    const save = async (event) => {
      event?.preventDefault?.();
      const problem = workJobFormError({ name, instructions }) || (kind === "recurring" ? jobScheduleFrom(schedule).problem : "");
      if (problem) { setError(problem); return; }
      setSaving(true);
      setError("");
      try {
        const job = await store.createJob(businessId, {
          kind,
          name,
          // On-demand: its line in the list is the first sentence of what was asked for.
          summary: kind === "project" ? jobsNoteLine(instructions, 200).line : delivers.trim() || null,
          why,
          instructions,
          goalPaths: goal ? [goal] : [],
          schedule: kind === "recurring" ? jobScheduleFrom(schedule).schedule : null,
          ...(kind === "recurring" && schedule.way !== "none" && schedule.ends ? { endsAt: jobEndsAt(schedule.ends) } : {}),
          ...(kind === "project" && due ? { dueAt: jobEndsAt(due) } : {}),
          approval: asks ? "review" : "auto",
          sourceThreadUrl: initialThread?.url ?? null,
        });
        if (job?.stillAsks) toast?.({ message: `The job is set up, but it still asks before acting. ${job.stillAsks}` });
        onDone?.(job);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't create the job."));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, { navigation: back(onCancel), hideTrailing: true });
    const recurring = kind === "recurring", said = jobSetupSaid({ schedule, asks }, { recurring });
    const footer = h(ui.DecisionBar, { status: error ? ui.ErrorLine(error) : said ? ui.Caption(said) : null },
      h(ui.Button, { key: "save", variant: "brand", loading: saving, onClick: save }, "Create job"),
      h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: onCancel }, "Cancel"));
    return h(ui.Subview, { header, footer },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
          h(ui.TitleBlock, { title: "New job" }),
          // First, because it changes what the rest asks.
          h(ui.ChoiceCards, { label: "Job type", value: kind, disabled: saving, onChange: setKind, options: [
            { id: "project", title: "On-demand", description: "You and your agents work on it until it's done." },
            { id: "recurring", title: "Recurring", description: "An agent repeats it on a schedule." },
          ] }),
          initialThread?.url
            ? h(ui.QuietLine, { glyph: "message" }, `It starts with your conversation${initialThread.channelName ? ` in #${initialThread.channelName.replace(/^#/, "")}` : ""}.`)
            : null,
          h(ui.TextField, {
            label: recurring ? "What should the agent do each time?" : "What needs to get done?",
            rows: 4,
            value: instructions,
            onChange: setInstructions,
            autoFocus: true,
            disabled: saving,
            placeholder: recurring
              ? "Check what we spent on ads against the budget and tell me if anything looks off."
              : "Photograph the new products, write their pages and have them live by March 1.",
          }),
          recurring ? h(ui.TextField, { label: "What it delivers", optional: true, rows: 2, maxLength: JOB_LIMITS.summary, value: delivers, onChange: setDelivers, disabled: saving, placeholder: "A short note every Monday: what we spent, and anything that looks off." }) : null,
          h(ui.TextField, { label: "Why it exists", optional: true, rows: 2, maxLength: JOB_LIMITS.why, value: why, onChange: setWhy, disabled: saving, placeholder: recurring ? "We went over budget twice last fall." : "Shoppers keep asking for them." }),
          h(ui.TextField, { label: "Short name", rows: 1, maxLength: 160, value: name, onChange: setName, disabled: saving, placeholder: recurring ? "Weekly ads check" : "Launch the spring catalog" }),
          recurring ? h(ScheduleFields, { value: schedule, disabled: saving, onChange: setSchedule, said: false }) : null,
          h(ui.Group, null,
            h(ui.Row, { title: "Goal", trailing: h(ui.Pill, {
              label: "Goal", value: goal, placeholder: "No goal", disabled: saving, onChange: setGoal,
              options: [{ id: "", label: "No goal" }, ...goals.map((entry) => ({ id: entry.path, label: entry.title || entry.path }))],
            }) }),
            recurring && helpers.access?.manage
              ? h(ui.SwitchRow, { label: "Ask before acting", description: asks ? "Nothing goes out until you approve it in Reviews." : "It makes changes by itself. You can look back at them in Reviews.", checked: asks, disabled: saving, onCheckedChange: setAsks })
              : null),
          !recurring
            ? h(ui.Disclosure, { title: "Due date (optional)", summary: due || undefined },
                h(ui.Group, null,
                  h(ui.Row, {
                    title: "Due date",
                    description: due ? "Target completion date." : "Optional target completion date.",
                    trailing: h(ui.Input, { type: "date", controlSize: "sm", width: "10rem", value: due, disabled: saving, "aria-label": "Due date", onChange: (event) => setDue(event.target.value) }),
                  })))
            : null)));
  }

  // ---- Skills -------------------------------------------------------------------
  const FullSkillsView = typeof skillsScreens === "function" && helpers.skillsStore
    ? skillsScreens(React, store, helpers.skillsStore, helpers).SkillsWorkspaceView
    : null;

  function SkillsView({ businessId, businessName, jobs, openExternal }) {
    useWorkStore(React, store);
    if (FullSkillsView) {
      return h(FullSkillsView, { businessId, businessName: businessName || helpers.businessName, jobs });
    }
    React.useEffect(() => { if (businessId) void store.loadSkills(businessId).catch(() => {}); }, [businessId]);
    const state = store.skills(businessId);
    const [pending, setPending] = React.useState(null);
    const [error, setError] = React.useState("");
    const [last, setLast] = React.useState(null);

    if (!state.data && state.loading) return h(ui.Skeleton, { layout: "list" });
    if (!state.data && state.error) return h(ui.Failure, { message: state.error, retry: () => void store.loadSkills(businessId, { force: true }).catch(() => {}) });
    if (!state.data) return null;

    const folders = workSkillFolders(state.data);
    const flip = async (folder, on) => {
      setPending(folder.name);
      setError("");
      try {
        const answer = await store.changeSkills(businessId, { folders: [{ name: folder.name, on }] });
        const undo = answer?.undo;
        setLast(answer?.changed === false ? null : { text: `${folder.name} is ${on ? "on" : "off"}.`, undo: undo && ((undo.folders?.length ?? 0) + (undo.exceptions?.length ?? 0)) ? undo : null });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't change the skills."));
      } finally {
        setPending(null);
      }
    };
    const undoLast = async () => {
      if (!last?.undo) return;
      setPending("undo");
      setError("");
      try {
        await store.changeSkills(businessId, last.undo);
        setLast(null);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't undo that."));
      } finally {
        setPending(null);
      }
    };

    return h(ui.Stack, { gap: 4 },
      state.data.canChange === false
        ? h(ui.Notice, { title: "You can see these, not change them" }, ui.Line("A business admin or Black 4 staff can turn skill folders on or off."))
        : null,
      last
        ? h(ui.QuietLine, { glyph: "circleCheck" }, last.text, " ",
            last.undo ? h(ui.Button, { size: "text", variant: "link", disabled: pending === "undo", onClick: undoLast }, "Undo") : null)
        : null,
      error ? ui.ErrorLine(error) : null,
      folders.length
        ? h(ui.Group, null, ...folders.map((folder) => h(ui.SwitchRow, {
            key: folder.name,
            label: folder.name,
            description: pending === folder.name ? "Saving…" : folder.description,
            checked: folder.on,
            disabled: folder.locked || pending != null,
            onCheckedChange: (on) => void flip(folder, on),
          })))
        : h(ui.EmptyState, { glyph: "sparkles", title: "No skill folders", description: "Black 4 has no skill folders for this business yet.", frame: "none" }));
  }

  // ---- Jobs & Skills ------------------------------------------------------------
  // ---- Link a Buzz thread to a job, beside the thread ----------------------------------
  // One screen: the thread on top, the likeliest jobs first, one click links and confirms.
  function LinkThreadPicker({ businessId, draft, data, session, onCancel, onOpenJob, onNewProject }) {
    const [search, setSearch] = React.useState("");
    const [busyId, setBusyId] = React.useState(null);
    const [linked, setLinked] = React.useState(null);
    const [error, setError] = React.useState("");
    const where = draft.channelName ? `#${String(draft.channelName).replace(/^#/, "")}` : "This conversation";
    // The list's "mine" includes assignees and runners. Only the detail identifies a personal job's owner.
    React.useEffect(() => {
      if (!helpers.access?.run || helpers.access.staff) return;
      for (const job of workAllJobs(data)) {
        if (job.personal && !job.owner && job.status !== "done" && !store.job(businessId, job.id).data) {
          void store.loadJob(businessId, job.id).catch(() => {});
        }
      }
    }, [businessId, data, helpers.access?.run, helpers.access?.staff]);
    const eligible = workAllJobs(data).filter(job => {
      const detail = store.job(businessId, job.id).data?.job;
      return !helpers.access || jobMayRecord(detail ? { ...job, ...detail } : job, businessId, helpers.access);
    });
    const ranked = workRankForThread(eligible, draft, search);
    const link = async (job) => {
      setBusyId(job.id);
      setError("");
      try {
        await store.recordActivity(businessId, job.id, {
          threadUrl: draft.url,
          ...(draft.channelName ? { channelName: draft.channelName } : {}),
          ...(draft.title ? { threadTitle: draft.title } : {}),
        });
        setLinked(job);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't add that conversation."));
      } finally {
        setBusyId(null);
      }
    };
    const header = h(ui.PanelHeader, { title: linked ? "Added" : "Add to a job", navigation: back(onCancel, "Close"), hideTrailing: true });
    if (linked) {
      return h(ui.Subview, { header },
        h(ui.PanelBody, null,
          h(ui.EmptyState, {
            glyph: "check",
            title: `Added to ${linked.name}`,
            description: `${draft.title || where} is now listed on the job.`,
            frame: "none",
            action: h(ui.Actions, null,
              h(ui.Button, { variant: "prominent", onClick: () => onOpenJob(linked.id) }, "Open job"),
              h(ui.Button, { variant: "outline", onClick: onCancel }, "Done")),
          })));
    }
    const rows = (jobs) => jobs.map((job) => h(ui.SelectRow, {
      key: job.id,
      title: job.name,
      subtitle: job.summary || job.latestUpdate?.body || undefined,
      meta: busyId === job.id ? "Linking…" : undefined,
      avatar: h(ui.GlyphTile, { glyph: workIsProject(job) ? "sparkles" : "clock", tone: workIsProject(job) ? "blue" : undefined }),
      onOpen: busyId ? undefined : () => void link(job),
    }));
    return h(ui.Subview, { header },
      h(ui.PanelBody, null,
        h(ui.ContextBox, { label: where }, ui.Paragraph(draft.title || draft.url)),
        error ? ui.ErrorLine(error) : null,
        h(ui.SearchField, { width: "100%", label: "Find a job", placeholder: "Search jobs", value: search, onChange: setSearch }),
        !data ? h(ui.Skeleton, { layout: "list" }) : null,
        ranked.likely.length ? h(ui.ListGroup, { label: search.trim() ? "Matches" : "Likely jobs" }, ...rows(ranked.likely)) : null,
        ranked.rest.length ? h(ui.ListGroup, { label: ranked.likely.length ? "Other jobs" : "Jobs" }, ...rows(ranked.rest)) : null,
        data && !ranked.likely.length && !ranked.rest.length
          ? h(ui.EmptyState, { glyph: "search", title: "No matching jobs", description: "Start a new job from this conversation instead.", frame: "none" })
          : null,
        canCreate ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: onNewProject }, "New job from this conversation")) : null));
  }

  function JobsView({ businessId, jobState = null, params = {}, session = null, compact = true, listCollapsed = false, openTab, openExternal, registerCommands }) {
    useWorkStore(React, store);
    useAgents();
    const currentConv = useActiveConversation();
    const queue = helpers.reviewQueue;
    const [, redraw] = React.useState(0);
    React.useEffect(() => queue?.subscribe(() => redraw(n => n + 1)), [queue]);
    const readQueue = () => businessId && queue?.readScoped({ businessId });
    useLiveReviews(businessId, readQueue, [businessId, queue]);
    const reviewError = queue?.scopedError?.({ businessId });
    const reviewWarning = reviewError ? h(ui.Failure, { message: "Couldn’t check which jobs need review.", retry: () => readQueue().catch(() => {}) }) : null;
    // Restore only this history entry. A new visit to the list starts clean.
    const [returnTo] = React.useState(() => jobState?.talk?.jobId);
    const isListVisit = !returnTo && params?.view === "list" && !params?.job;
    const remembered = isListVisit ? null : jobsReadRemembered(businessId);
    const hasParamFilter = Boolean(params?.type || params?.whose);
    const [view, setView] = React.useState(params?.view === "skills" ? "skills" : params?.view === "activity" && helpers.ActivityView ? "activity" : "jobs");
    const [jobId, setJobId] = React.useState(returnTo ?? (isListVisit ? null : (params?.job ?? (compact ? null : remembered?.jobId) ?? null)));
    const [filter, setFilter] = React.useState(() => jobsFilterFrom(hasParamFilter ? params : remembered ?? { whose: jobsReadRemembered(businessId)?.whose })); // { type: all|projects|recurring }
    // The goal this job was opened from, so Back returns there.
    const [from, setFrom] = React.useState(params?.job ? params?.from ?? null : null);
    const listPlace = React.useMemo(() => jobState?.list ?? { top: 0 }, [businessId, jobState]);
    // A panel address change can remount JobsView. Keep the list with this visit only.
    const [backTo, setBackTo] = React.useState(() => listPlace.backTo ?? null);
    const focusRow = React.useCallback(node => {
      const button = node?.closest("button");
      if (!button) return;
      // Buzz focuses the panel header as the address changes. Restore the row
      // after that handoff, without pulling focus from the next user action.
      requestAnimationFrame(() => {
        if (!button.isConnected) return;
        const current = button.ownerDocument.activeElement;
        if (current?.matches("input, textarea, select, [contenteditable=true]")) return;
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: "nearest" });
      });
    }, []);
    const visibleJob = React.useRef(null);
    visibleJob.current = jobId;
    const filterRef = React.useRef(filter);
    filterRef.current = filter;
    const [goalFilter, setGoalFilter] = React.useState(params?.goal ?? null);
    const [search, setSearch] = React.useState(() => listPlace.query ?? "");
    const [owner, setOwner] = React.useState(() => listPlace.owner ?? "");
    const [status, setStatus] = React.useState(() => listPlace.status ?? "");
    const clearReturn = () => {
      listPlace.top = 0;
      listPlace.backTo = null;
      setBackTo(null);
    };
    const searchJobs = value => {
      clearReturn();
      listPlace.query = value;
      setSearch(value);
    };
    const [forceShowList, setForceShowList] = React.useState(false);
    const [linkDraft, setLinkDraft] = React.useState(() => (params?.linkThread ? { url: params.linkThread, channelName: params.linkChannel ?? "", title: params.linkTitle ?? "" } : null));
    const [editing, setEditing] = React.useState(false);
    const [blocked, setBlocked] = React.useState(false);
    React.useEffect(() => { if (!editing) setBlocked(false); }, [editing]);
    // The workspace guards outside navigation. The split list and panel Back stay inside Jobs.
    const mayLeave = () => {
      if (editing) setBlocked(true);
      return !editing;
    };
    const leaveWarning = editing && blocked
      ? h(ui.Toolbar, null, ui.Alert("Save or cancel your changes before switching.")) : null;
    const [creating, setCreating] = React.useState(() => (params?.newJob ? { goalPath: params.newJob === "1" ? null : params.newJob } : null));

    const selectJob = React.useCallback((nextId) => {
      setJobId(nextId);
      setFrom(null);
      setForceShowList(false);
      if (jobState?.talk && jobState.talk.jobId !== nextId) jobState.talk = null;
      if (businessId && nextId) jobsWriteRemembered(businessId, { jobId: nextId, ...filterRef.current, filter: undefined });
    }, [businessId, jobState]);

    const startJob = () => {
      if (!mayLeave()) return;
      setCreating({ goalPath: null });
      setView("jobs");
    };
    const showSkills = () => {
      if (!mayLeave()) return;
      if (compact) selectJob(null);
      setCreating(null);
      setView("skills");
    };

    const selectFilter = (patch) => {
      const next = { ...filter, ...patch };
      clearReturn();
      if (patch.whose) {
        listPlace.owner = "";
        setOwner("");
      }
      setFilter(next);
      if (businessId) jobsWriteRemembered(businessId, { ...next, filter: undefined });
      if ("whose" in patch) for (const notify of JOBS_WHOSE_LISTENERS) notify();
    };

    const routeParamsFor = React.useCallback((selectedId) => {
      const activeFilter = filterRef.current;
      return {
        ...(selectedId ? { job: selectedId, ...(from ? { from } : {}) } : { view: "list" }),
        ...(goalFilter ? { goal: goalFilter } : {}),
        ...(activeFilter.type !== "all" ? { type: activeFilter.type } : {}),
        ...(activeFilter.whose ? { whose: activeFilter.whose } : {}),
      };
    }, [goalFilter, from]);

    React.useEffect(() => { if (params?.linkThread) { setLinkDraft({ url: params.linkThread, channelName: params.linkChannel ?? "", title: params.linkTitle ?? "" }); setView("jobs"); setForceShowList(true); } }, [params?.linkThread, params?.linkChannel, params?.linkTitle]);
    React.useEffect(() => { if (params?.newJob) { setCreating({ goalPath: params.newJob === "1" ? null : params.newJob }); setJobId(null); } }, [params?.newJob]);
    React.useEffect(() => {
      if (params?.goal) {
        setGoalFilter(params.goal);
        if (!hasParamFilter) setFilter(jobsFilterFrom(null));
        setSearch(listPlace.query ?? "");
        setView("jobs");
        setCreating(null);
        if (!params?.job) setJobId(null);
      }
    }, [params?.goal, params?.job, hasParamFilter]);
    React.useEffect(() => {
      if (hasParamFilter) setFilter(jobsFilterFrom(params));
    }, [params?.type, params?.whose]);
    React.useEffect(() => {
      if (returnTo || params?.job) { selectJob(returnTo ?? params.job); setFrom(params.from ?? null); setView("jobs"); setCreating(null); }
      else if (params?.view === "list") {
        setJobId(null);
        setView("jobs");
        setCreating(null);
        if (!params?.goal) setGoalFilter(null);
        // A plain visit to the list shows every type, and keeps whose jobs you last chose.
        if (!hasParamFilter) setFilter(jobsFilterFrom({ whose: jobsReadRemembered(businessId)?.whose }));
      }
    }, [params?.job, params?.from, params?.view, params?.goal, hasParamFilter, selectJob]);
    React.useEffect(() => {
      if (params?.view === "skills") { setView("skills"); setCreating(null); }
      else if (params?.view === "activity" && helpers.ActivityView) { setView("activity"); setCreating(null); }
    }, [params?.view]);
    React.useEffect(() => {
      if (businessId) void store.loadSkills(businessId).catch(() => {});
    }, [businessId]);
    useWorkRefresh(React, () => store.loadGoals(businessId, { quiet: true }), [businessId], () => store.changed?.(businessId));
    React.useEffect(() => {
      if (typeof registerCommands !== "function") return undefined;
      registerCommands({
        editing,
        getParams: () => (view === "skills" || view === "activity") ? { view } : routeParamsFor(visibleJob.current),
        create: startJob,
        openSkills: showSkills,
        showJobs: () => { setCreating(null); setView("jobs"); setForceShowList(true); },
      });
      return () => registerCommands(null);
    }, [registerCommands, view, routeParamsFor, editing, jobId, filter, compact, selectJob]);

    // Query only the selected business and only when opening Jobs from a
    // thread. Summaries carry a count, but only the detail has all roots.
    const here = useWorkLiveReplies(React, session, compact && !jobId && currentConv?.rootId
      ? [{ channelId: currentConv.channelId, messageId: currentConv.rootId }] : []);
    const candidates = businessId ? store.goals(businessId).data : null;
    const [, setLinked] = React.useState(0);
    React.useEffect(() => {
      if (!compact || jobId || !currentConv?.rootId || !candidates || view !== "jobs") return;
      let live = true;
      // Each job's conversations are read once, and again only when one was added: not at every refresh of the list.
      const key = (job) => `${businessId}|${job.id}`;
      const pending = workAllJobs(candidates).filter((job) => job.threadCount > 0 && linkedRead.get(key(job)) !== job.threadCount);
      async function readLinkedJobs() {
        while (live && pending.length) {
          const job = pending.shift();
          const detail = await store.loadJob(businessId, job.id, { force: true, unseen: true }).catch(() => null);
          if (!detail) continue;
          linkedRead.set(key(job), job.threadCount);
          if (live && workFindJobForThread({ unlinkedJobs: [job] }, () => detail, currentConv.channelId, currentConv.rootId, businessId, session)) setLinked((n) => n + 1);
        }
      }
      void readLinkedJobs();
      void readLinkedJobs();
      return () => { live = false; };
    }, [businessId, compact, jobId, view, currentConv?.channelId, currentConv?.rootId, candidates]);
    if (!businessId) {
      return h(ui.PanelBody, null, h(ui.EmptyState, { glyph: "search", title: "Pick a business", description: "Choose a business at the top to see its jobs and skills.", frame: "none" }));
    }

    const state = store.goals(businessId);
    const data = jobsWithReviews(businessId, state.data, queue?.scopedQueue({ businessId }));
    const activeGoal = goalFilter ? workFindGoal(data, goalFilter) : null;
    const activeGoalJobIds = activeGoal && Array.isArray(activeGoal.jobs)
      ? new Set(activeGoal.jobs.map((j) => j.id))
      : null;
    const matchesGoal = (job) => {
      if (!goalFilter) return true;
      if (activeGoalJobIds) return activeGoalJobIds.has(job.id);
      const lower = String(goalFilter).toLowerCase();
      return (Array.isArray(job.goalPaths) ? job.goalPaths : []).some((p) => String(p).toLowerCase() === lower);
    };
    const goalJobs = workAllJobs(data).filter(matchesGoal);
    const knowsMine = jobsKnowsMine(goalJobs);
    const onlyMine = jobsOnlyMine(goalJobs, filter.whose, { goal: !!goalFilter });
    const people = new Map();
    const ownerKey = job => job.assigneeUserId || job.assigneeEmail || job.assigneeName;
    for (const job of goalJobs) {
      const name = job.assigneeName || job.assigneeEmail;
      if (name) people.set(ownerKey(job), name);
    }
    const showOwners = !onlyMine && people.size > 1;
    const chosenOwner = showOwners && people.has(owner) ? owner : "";
    const matchesWhose = job => onlyMine ? job.mine === true : !chosenOwner || ownerKey(job) === chosenOwner;
    const matchesStatus = job => !status || (status === "needs_agent" ? workMissingAgent(job)
      : status === "attention" ? workNeedsAttention(job)
      : status === "open" ? !["paused", "done"].includes(job.status) : job.status === status);
    const counts = jobsFilterCounts(goalJobs);
    const missingAgentCount = goalJobs.filter(workMissingAgent).length;
    const showNeedsAgent = () => {
      searchJobs("");
      listPlace.status = "needs_agent";
      setStatus("needs_agent");
      selectFilter({ whose: "all", type: "all" });
    };
    const missingAgentLine = missingAgentCount > 0 && status !== "needs_agent"
      ? h(ui.Group, null,
          h(ui.Row, {
            icon: h(ui.Glyph, { name: "alert" }),
            title: missingAgentCount === 1 ? "1 job needs an agent" : `${missingAgentCount} jobs need an agent`,
            trailing: h(ui.Button, { size: "sm", variant: "outline", onClick: showNeedsAgent }, "Show"),
          }))
      : null;
    // Counts what the tiles count: paused and finished jobs are folded away below.
    const running = goalJobs.filter((job) => workNeedsAttention(job) || !["paused", "done"].includes(job.status)), ofType = (jobs, type) => jobs.filter((job) => type === "all" || (type === "projects") === workIsProject(job));
    const mineCount = running.filter((job) => job.mine === true).length;
    const standing = ofType(goalJobs.filter(job => matchesWhose(job) && matchesStatus(job)), filter.type);
    const summary = standing.length > 2 ? h(ui.SignalSummary, { label: "How these jobs are going", items: jobsStanding(standing) }) : null;
    const newJob = creating || !canCreate ? null : h(ui.Button, { size: "sm", variant: "brand", onClick: startJob }, "New job");
    // The same choices in every business, a goal's jobs included.
    const whose = knowsMine ? h(ui.FilterPills, {
      key: "whose", label: "Whose jobs", value: onlyMine ? "mine" : "all",
      items: [{ value: "mine", label: mineCount ? `My jobs · ${mineCount}` : "My jobs" }, { value: "all", label: "Everyone's" }],
      onChange: (value) => selectFilter({ whose: value }),
    }) : null;
    const types = h(ui.Tabs, {
      key: "type",
      variant: "segmented",
      fit: true,
      label: "Type of job",
      value: filter.type,
      items: [
        { value: "all", label: "All" },
        // Counted like My jobs, so an empty one says so before it is opened.
        ...[["projects", "On-demand"], ["recurring", "Recurring"]].map(([value, label]) => ({ value, label: `${label} · ${ofType(running.filter(matchesWhose), value).length}` })),
      ],
      onChange: (type) => selectFilter({ type }),
    });
    const owners = showOwners ? h(ui.Native, {
      label: "Owner", value: chosenOwner || "all",
      options: [{ id: "all", label: "All owners" }, ...Array.from(people, ([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label))],
      onChange: value => { clearReturn(); listPlace.owner = value === "all" ? "" : value; setOwner(listPlace.owner); },
    }) : null;
    const states = counts.all > 4 || status || missingAgentCount > 0 ? h(ui.Native, {
      label: "Job status", value: status || "all",
      options: [{ id: "all", label: "All statuses" }, { id: "needs_agent", label: "Needs an agent" },
        { id: "attention", label: "Needs attention" },
        { id: "open", label: "Open" }, { id: "paused", label: "Paused" }, { id: "done", label: "Finished" }],
      onChange: value => { clearReturn(); listPlace.status = value === "all" ? "" : value; setStatus(listPlace.status); },
    }) : null;
    const filters = h(ui.Stack, { gap: 2 }, whose, types, owners || states ? h(ui.Actions, null, owners, states) : null);
    // The business switcher already scopes both lists. Match the people and goals shown in this business.
    const matchesSearch = (job) => {
      if (!search.trim()) return true;
      const goals = workGoalLabelsForJob(data, job).map(goal => goal.title);
      const words = [job.name, job.summary, job.agent?.name, job.lastResult?.agent, job.assigneeName,
        jobLook(job).label, ...goals, workResolveChannel(job, session)?.label].filter(Boolean).join(" ").toLowerCase();
      return search.trim().toLowerCase().split(/\s+/).every(word => words.includes(word));
    };
    const kindWords = filter.type === "projects" ? "on-demand jobs" : filter.type === "recurring" ? "recurring jobs" : "jobs";
    const noMatch = (query) => {
      if (chosenOwner || status) return h(ui.EmptyState, {
        glyph: "search", title: "No matching jobs", description: "Try another owner, status or search.",
        frame: "none", action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => {
          searchJobs("");
          listPlace.status = "";
          setStatus("");
          selectFilter({ type: "all", whose: "all" });
        } }, "Clear filters"),
      });
      if (query) return h(ui.EmptyState, { glyph: "search", title: "No matching jobs", description: `Nothing matched "${query}"${onlyMine ? " in your jobs" : ""}.`, frame: "none",
        action: filter.type !== "all" || onlyMine ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => selectFilter({ type: "all", whose: "all" }) }, "Show all jobs") : undefined });
      // None of theirs, but others have some: the way to those keeps the type they picked. None at all: back to every type.
      const others = onlyMine ? ofType(goalJobs, filter.type).length : 0;
      return h(ui.EmptyState, {
        glyph: "clock",
        title: others ? `You have no ${kindWords}` : `No ${kindWords} yet`,
        description: others ? `Your team has ${others}. Yours are the ones assigned to you, that you set up, or that you or your agents worked on in the last 30 days.`
          : filter.type === "projects" ? "On-demand jobs are work you and your agents move forward until it's done." : "Recurring jobs are work an agent repeats on a schedule.",
        frame: "none",
        action: others ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => selectFilter({ whose: "all" }) }, "Show everyone's")
          : filter.type !== "all" ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => selectFilter({ type: "all" }) }, onlyMine ? "Show all my jobs" : "Show all jobs") : undefined,
      });
    };
    const listGroups = (groups, row) => h(ui.Stack, { gap: 4 }, ...groups.map((group) => group.folded
      ? h(ui.Disclosure, { key: group.key, title: `${group.label} (${group.jobs.length})`, glyph: "clock", defaultOpen: Boolean(search.trim()) || groups.length === 1 || group.jobs.some(job => job.id === backTo) },
          h(ui.ListGroup, null, ...group.jobs.map(row)))
      : h(ui.ListGroup, { key: group.key, label: group.label, tone: group.key === "attention" ? "attention" : undefined, count: group.key === "attention" ? group.jobs.length : undefined },
          ...group.jobs.map(row))));
    const goalFilterBanner = goalFilter
      ? h(ui.Notice, { title: `Goal: ${activeGoal?.title || goalFilter}` },
          h(ui.Actions, null,
            openTab && activeGoal
              ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openTab("home", { params: { goal: activeGoal.id || activeGoal.path } }) }, "Back to goal")
              : null,
            h(ui.Button, { size: "sm", variant: "outline", onClick: () => setGoalFilter(null) }, "Show all jobs")))
      : null;

    const sectionTabs = h(ui.Toolbar, { flush: true },
      h(ui.Tabs, {
        label: "Work views",
        value: view,
        items: [
          { value: "jobs", label: "Jobs" },
          ...(helpers.ActivityView ? [{ value: "activity", label: "Activity" }] : []),
        ],
        onChange: (next) => { if (!mayLeave()) return; setCreating(null); setView(next); },
      }));

    // Skills are how agents know a job's steps: set up once and rarely opened, so a quiet line under the list, never a tab.
    const skillsLink = h(ui.QuietLine, { glyph: "sparkles" }, "Skills are the steps agents follow on these jobs. ",
      h(ui.Button, { size: "text", variant: "link", onClick: showSkills }, "See skills"));
    const backToJobs = () => back(() => setView("jobs"));

    // Compact side-panel mode: clean single-column drill-in (also used when pinned beside a Buzz channel).
    if (compact) {
      if (creating) {
        return h(JobForm, {
          businessId,
          goalPath: creating.goalPath,
          initialKind: creating.kind ?? "project",
          initialThread: creating.thread ?? null,
          onUnsaved: setEditing,
          onCancel: () => setCreating(null),
          onDone: (job) => { setCreating(null); setLinkDraft(null); if (job?.id) selectJob(job.id); },
        });
      }
      if (linkDraft?.url && !jobId) {
        return h(LinkThreadPicker, {
          businessId, draft: linkDraft, data: state.data, session,
          onCancel: () => setLinkDraft(null),
          onOpenJob: (id) => { setLinkDraft(null); setView("jobs"); selectJob(id); },
          onNewProject: () => setCreating({ goalPath: null, kind: "project", thread: linkDraft }),
        });
      }
      if (jobId && view === "jobs") {
        return h(JobDetail, {
          businessId, jobId, jobState, session, compact: true, openTab, openExternal, fromGoal: from,
          linkDraft, onClearLinkDraft: () => setLinkDraft(null), onUnsaved: setEditing,
          leaveWarning,
          onBack: () => {
            if (!mayLeave()) return;
            listPlace.backTo = jobId;
            setBackTo(jobId);
            selectJob(null);
            keepPanel?.(panelUrlFor({ tab: "jobs", businessId, params: routeParamsFor(null) }), listPlace);
          }, onCopied: (made) => selectJob(made.id), onSkills: showSkills,
        });
      }
      if (view === "skills") {
        return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Skills", navigation: backToJobs() }) },
          h(ui.PanelBody, null, h(SkillsView, { businessId, businessName: helpers.businessName, jobs: workAllJobs(data), openExternal })));
      }
      if (view === "activity" && helpers.ActivityView) {
        return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Jobs", glyph: "clock" }) },
          sectionTabs,
          h(helpers.ActivityView, { businessId, compact: true, openTab, openExternal }));
      }
      let groups = (data ? workJobListGroups(data, filter.type) : [])
        .map((group) => ({
          ...group,
          jobs: group.jobs.filter((job) => matchesGoal(job) && matchesWhose(job) && matchesStatus(job) && matchesSearch(job)),
        }))
        .filter((group) => group.jobs.length > 0);
      if (currentConv?.rootId) {
        const related = new Map();
        groups = groups.map(group => ({ ...group, jobs: group.jobs.filter(job => {
          const match = workFindJobForThread({ unlinkedJobs: [job] }, id => store.job(businessId, id)?.data,
            currentConv.channelId, currentConv.rootId, businessId, session);
          if (match) related.set(job.id, job);
          return !match;
        }) })).filter(group => group.jobs.length);
        if (related.size) groups.unshift({ key: "related", label: "About this conversation", jobs: [...related.values()] });
      }
      const body = h(ui.PanelBody, { place: listPlace, snug: true },
        state.data && state.error ? staleLine(() => void store.loadGoals(businessId, { force: true }).catch(() => {})) : null,
        goalFilterBanner, missingAgentLine, reviewWarning,
        counts.all > 0
          ? h(ui.Stack, { gap: 4 }, summary, h(ui.Stack, { gap: 2 },
              counts.all > 4 || search ? h(ui.SearchField, { width: "100%", label: "Search jobs", placeholder: "Search jobs or people", value: search, onChange: searchJobs }) : null,
              filters))
          : null,
        !data && state.loading ? h(ui.Skeleton, { layout: "list" })
          : !data && state.error ? h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) })
          : !counts.all
            ? h(ui.EmptyState, {
                glyph: "clock",
                title: "No jobs yet",
                description: "Start on-demand work, or have an agent repeat something on a schedule.",
                frame: "none",
                action: canCreate ? h(ui.Button, { variant: "prominent", onClick: startJob }, "New job") : undefined,
              })
            : !groups.length
              ? noMatch(search.trim())
              : listGroups(groups, (job) => jobRow(job, (picked) => {
                  selectJob(picked.id);
                  keepPanel?.(panelUrlFor({ tab: "jobs", businessId, params: routeParamsFor(picked.id) }), listPlace);
                }, backTo === job.id,
                currentConv?.rootId && groups[0]?.key === "related" && groups[0].jobs.includes(job)
                  ? here.get(`${currentConv.channelId}:${currentConv.rootId}`) : null, businessId, focusRow)),
        counts.all ? skillsLink : null);
      return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Jobs", glyph: "clock", actions: counts.all ? newJob : null }) }, sectionTabs, body);
    }

    // Full-screen workspace mode: On-demand & Recurring cleanly separated, Goal labels on rows,
    // no dangling Skill folders row, and Buzz conversations open in their own visit.
    const rawGroups = data ? workJobListGroups(data, filter.type) : [];
    const groups = rawGroups
      .map((group) => ({
        ...group,
        jobs: group.jobs.filter(job => matchesGoal(job) && matchesWhose(job) && matchesStatus(job) && matchesSearch(job)),
      }))
      .filter((group) => group.jobs.length > 0);

    const effectiveJobId = jobId && (params?.job === jobId || !data || workFindJob(data, jobId)) ? jobId : null;
    visibleJob.current = effectiveJobId;

    const listHeader = h(ui.Stack, { gap: 2 },
      goalFilterBanner,
      missingAgentLine,
      linkDraft?.url
        ? h(ui.Notice, { title: "Pick a job for this conversation" },
            ui.Line(linkDraft.title || linkDraft.url),
            h(ui.Actions, null,
              canCreate ? h(ui.Button, { size: "sm", variant: "prominent", onClick: () => { if (mayLeave()) setCreating({ goalPath: null, kind: "project", thread: linkDraft }); } }, "New job") : null,
              h(ui.Button, { size: "sm", variant: "outline", onClick: () => setLinkDraft(null) }, "Cancel")))
        : null,
      summary, reviewWarning,
      counts.all > 4 || search
        ? h(ui.SearchField, { width: "100%", label: "Search jobs", placeholder: "Search jobs or people", value: search, onChange: searchJobs })
        : null,
      counts.all > 0 ? filters : null);

    let listNode;
    if (!data && state.loading) listNode = h(ui.Skeleton, { layout: "list" });
    else if (!data && state.error) listNode = h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) });
    else if (!counts.all) {
      listNode = h(ui.EmptyState, {
        glyph: "clock",
        title: "No jobs yet",
        description: "Start on-demand work, or have an agent repeat something on a schedule.",
        frame: "none",
        action: canCreate ? h(ui.Button, { variant: "prominent", onClick: startJob }, "New job") : undefined,
      });
    } else if (!groups.length) {
      listNode = noMatch(search.trim());
    } else {
      listNode = listGroups(groups, (job) => jobRow(
        job,
        (picked) => { if (!mayLeave()) return; setCreating(null); setView("jobs"); selectJob(picked.id); },
        view === "jobs" && !creating && job.id === effectiveJobId,
        null,
        businessId,
      ));
      listNode = h(ui.Stack, { gap: 4 }, listNode, skillsLink);
    }

    const effectiveListCollapsed = listCollapsed && !forceShowList;
    const detailNode = (narrow) => {
      if (creating) {
        return h(JobForm, {
          businessId,
          goalPath: creating.goalPath,
          initialKind: creating.kind ?? "project",
          initialThread: creating.thread ?? linkDraft,
          onUnsaved: setEditing,
          onCancel: () => setCreating(null),
          onDone: (job) => { setCreating(null); setLinkDraft(null); setView("jobs"); if (job?.id) selectJob(job.id); },
        });
      }
      if (view === "skills") {
        const header = h(ui.PanelHeader, { title: "Skills", navigation: narrow ? back(() => setView("jobs")) : undefined });
        return h(ui.Subview, { header }, h(ui.PanelBody, { narrow: true }, h(SkillsView, { businessId, businessName: helpers.businessName, jobs: workAllJobs(data), openExternal })));
      }
      if (effectiveJobId) {
        return h(JobDetail, {
          businessId,
          jobId: effectiveJobId,
          session,
          compact: false,
          listHidden: effectiveListCollapsed,
          onShowList: () => setForceShowList(true),
          jobState,
          linkDraft,
          onClearLinkDraft: () => setLinkDraft(null), onUnsaved: setEditing,
          openTab,
          openExternal,
          onBack: narrow ? () => { if (mayLeave()) selectJob(null); } : undefined,
          onCopied: (made) => selectJob(made.id), onSkills: showSkills,
        });
      }
      return h(ui.PanelBody, { narrow: true },
        h(ui.EmptyState, {
          glyph: "clock",
          title: "Choose a job",
          description: counts.all > 0
            ? "See how it's going and what it needs from you."
            : "Start on-demand work, or have an agent repeat something on a schedule.",
          frame: "none",
          // With jobs listed, the bar already offers New job.
          action: counts.all > 0 || !canCreate ? undefined : h(ui.Button, { variant: "prominent", onClick: startJob }, "New job"),
        }));
    };

    if (view === "skills") {
      return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Skills", navigation: backToJobs() }) },
        h(ui.PanelBody, { narrow: true }, h(SkillsView, { businessId, businessName: helpers.businessName, jobs: workAllJobs(data), openExternal })));
    }
    if (view === "activity" && helpers.ActivityView) {
      return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Jobs", glyph: "clock", actions: counts.all ? newJob : null }) },
        sectionTabs,
        h(ui.PanelFrame, null, h(helpers.ActivityView, { businessId, compact: false, openTab, openExternal })));
    }
    const split = h(ui.Split, {
      label: "Black 4 jobs", place: jobState?.list,
      listHeader: counts.all > 0 || goalFilterBanner || linkDraft?.url ? listHeader : undefined,
      list: h(ui.Stack, { gap: 4 },
        state.data && state.error ? staleLine(() => void store.loadGoals(businessId, { force: true }).catch(() => {})) : null,
        listNode),
      detail: detailNode,
      showing: Boolean(creating || effectiveJobId),
      collapsed: effectiveListCollapsed,
    });
    // Each side of the split keeps its own bar, under the page's.
    return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Jobs", glyph: "clock", actions: counts.all ? newJob : null }) },
      sectionTabs, leaveWarning,
      h(ui.PanelFrame, null, split));
  }

  // ---- A Black 4 job or goal link in a conversation -----------------------------------
  function WorkLinkCard({ url, onOpen, preview }) {
    useWorkStore(React, store);
    const matched = workMatchUrl(url);
    const businessId = matched?.businessId ?? null;
    const ref = matched?.params?.job ?? matched?.params?.goal ?? null;
    React.useEffect(() => { if (businessId && ref) void store.loadGoals(businessId).catch(() => {}); }, [businessId, ref]);
    const state = store.goals(businessId);
    const data = state.data;
    const job = matched?.params?.job ? workFindJob(data, matched.params.job) : null;
    const goal = matched?.params?.goal ? workFindGoal(data, matched.params.goal) : null;
    // An agent posts the link right after it saves: look again before calling it missing.
    const [checked, setChecked] = React.useState(null);
    const missing = ref && data && !job && !goal ? ref : null;
    React.useEffect(() => {
      if (!missing || !businessId) return undefined;
      let live = true;
      const done = () => { if (live) setChecked(missing); };
      store.loadGoals(businessId, { quiet: true, after: true }).then(done, done);
      return () => { live = false; };
    }, [missing, businessId]);
    if (!matched) return null;
    const isJob = matched.tab === "jobs";
    let title = isJob ? "Jobs" : "Goals";
    let subtitle = "Open in the Black 4 panel";
    if (matched.params?.job) {
      title = job?.name ?? "Job";
      subtitle = job ? `${workIsProject(job) ? "On-demand job" : "Recurring job"} · ${workHealth(job).word}` : checked === ref ? "This job isn't in the list" : "Job";
    } else if (matched.params?.goal) {
      title = goal ? goal.title || goal.path : "Goal";
      subtitle = goal ? `Goal · ${workGoalSummary(goal)}` : checked === ref ? "This goal isn't in the list" : "Goal";
    } else if (matched.params?.view === "skills") {
      title = "Skills";
      subtitle = "Which skill folders this business's agents get";
    } else if (matched.params?.view === "activity") {
      title = "Activity";
      subtitle = "Recent agent work for this business";
    }
    const project = job && workIsProject(job);
    const glyph = project || matched.params?.view === "skills" ? "sparkles" : isJob ? "clock" : "radar";
    const loading = Boolean(ref && ((state.loading && !data) || (missing && checked !== missing)));
    if (preview) return preview({ title, caption: subtitle, glyph, loading });
    return h(ui.MessageCard, { label: "Black 4" },
      h(ui.MessageRow, {
        avatar: h(ui.GlyphTile, { glyph, tone: project ? "blue" : undefined }),
        title, subtitle, loading,
        onOpen,
        openLabel: "Open",
      }));
  }

  return { JobsView, JobDetail, SkillsView, JobForm, WorkLinkCard };
}
