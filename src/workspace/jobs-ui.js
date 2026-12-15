// ---- Black 4 Jobs & Skills: Buzz UI kit screens ------------------------------
// Projects and recurring jobs for the business (living brief, embedded live Buzz
// threads, reviews, reports, pause/resume, and skill folders). Drawn strictly
// with kit/buzz-ui.js.

/** Strip raw internal IDs (run_id=..., sw_..., UUIDs, long hex hashes) from at-a-glance lines
 * while keeping plain human words readable. */
export function jobsSanitizeLine(text, max = 140) {
  const raw = jobsNoteLine(text, max * 2).line;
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
  return { label: "Outcome unknown", shortLabel: "Unknown", tone: "unknown", completed: false, succeeded: false, failed: false };
}

const JOBS_RUN_HISTORY_CAP = 20;

/** Honest one-line subtitle for a job row in Jobs lists and link cards.
 * Platform Control's get_goals_and_jobs `lastResult.at` records when the run started
 * (not when it finished), so never phrase it as a completion time unless an explicit
 * `finishedAt` timestamp is present. */
export function jobsListSubtitle(job, nowMs = Date.now(), channel = null) {
  if (workIsProject(job)) {
    return workBriefSummary(job, 140) || workResultText(job, nowMs);
  }
  return [workResultText(job, nowMs), channel?.label].filter(Boolean).join(" · ");
}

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
    const headline = jobsSanitizeLine(completedRun.summary, 90);
    const ago = workAgo(completedRun.finishedAt, nowMs);
    lastFinished = {
      title: "Last finished",
      value: fmt(completedRun.finishedAt),
      description: [completedOutcome.label, ago, headline].filter(Boolean).join(" · "),
      glyph: completedOutcome.succeeded ? "circleCheck" : "alert",
      alert: false,
    };
    if (latestRun && latestRun !== completedRun && latestRun.id !== completedRun.id) {
      const latestWhen = isIsoValid(latestRun.finishedAt)
        ? `Ended ${fmt(latestRun.finishedAt)}`
        : isIsoValid(latestRun.startedAt)
          ? `Started ${fmt(latestRun.startedAt)}`
          : null;
      const latestHeadline = jobsSanitizeLine(latestRun.summary, 90);
      latestAttempt = {
        title: latestOutcome.tone === "working" ? "Running now" : "Latest run",
        value: latestOutcome.tone === "working" ? "In progress" : latestOutcome.shortLabel,
        description: [latestOutcome.tone === "working" ? null : latestOutcome.label, latestWhen, latestHeadline].filter(Boolean).join(" · "),
        glyph: latestOutcome.failed ? "alert" : "clock",
        alert: latestOutcome.failed,
      };
    }
  } else if (latestRun) {
    const started = isIsoValid(latestRun.startedAt) ? fmt(latestRun.startedAt) : null;
    const ended = isIsoValid(latestRun.finishedAt) ? fmt(latestRun.finishedAt) : null;
    const headline = jobsSanitizeLine(latestRun.summary, 90);
    const scopeNote = historyWindowed
      ? `No completed run in the last ${runList.length} runs`
      : historyComplete
        ? "No completed run yet"
        : "Earlier run history not loaded";
    if (latestOutcome.tone === "working") {
      lastFinished = {
        title: "Last finished",
        value: "In progress",
        description: [started ? `Started ${started}` : "Running now", scopeNote].join(" · "),
        glyph: "clock",
        alert: false,
      };
    } else if (latestOutcome.completed && !ended) {
      // Completed state recorded without a completion timestamp: never show startedAt as finishedAt.
      lastFinished = {
        title: "Last finished",
        value: "Time not recorded",
        description: [latestOutcome.label, started ? `Started ${started}` : null, "Completion time not recorded"].filter(Boolean).join(" · "),
        glyph: "clock",
        alert: false,
      };
    } else {
      lastFinished = {
        title: "Last finished",
        value: historyWindowed ? "None in recent runs" : historyComplete ? "None yet" : "Not in latest run",
        description: [latestOutcome.label, ended ? `Ended ${ended}` : started ? `Started ${started}` : null, headline, scopeNote].filter(Boolean).join(" · "),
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
        completed ? "Completion time not recorded" : "Earlier run history not loaded",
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

  const scheduleText = full?.scheduleText || null;
  const nextIso = isIsoValid(full?.nextSlotAt) ? full.nextSlotAt : (isIsoValid(full?.dueBy) ? full.dueBy : null);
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
  } else if (nextIso) {
    nextRun = {
      title: "Next run",
      value: fmt(nextIso),
      description: scheduleText || "Scheduled run",
      glyph: "clock",
    };
  } else if (loading && !full) {
    nextRun = {
      title: "Next run",
      value: "Loading…",
      description: "Checking schedule",
      glyph: "clock",
    };
  } else if (scheduleText) {
    nextRun = {
      title: "Next run",
      value: scheduleText,
      description: "Next run time not provided",
      glyph: "clock",
    };
  } else {
    nextRun = {
      title: "Next run",
      value: "On demand",
      description: "Runs when asked",
      glyph: "clock",
    };
  }

  return { lastFinished, latestAttempt, nextRun };
}

/** At-a-glance display model for a recent run row: readable outcome, local timestamp,
 * sanitized headline (no raw IDs or model IDs), and explicit chat-thread cue. */
export function jobsRunRowInfo(run, businessId, nowMs = Date.now(), { agentName = null, reviewCount = 0, canOpenThread = false, timeZone } = {}) {
  const outcome = jobsRunOutcome(run, businessId);
  const finished = typeof run?.finishedAt === "string" && Number.isFinite(Date.parse(run.finishedAt)) ? run.finishedAt : null;
  const started = typeof run?.startedAt === "string" && Number.isFinite(Date.parse(run.startedAt)) ? run.startedAt : null;
  const finishedText = finished ? jobsFormatLocalTime(finished, nowMs, { timeZone }) : null;
  const startedText = started ? jobsFormatLocalTime(started, nowMs, { timeZone }) : null;
  const timePhrase = finishedText
    ? `${outcome.completed ? "Finished" : "Ended"} ${finishedText}`
    : startedText
      ? (outcome.tone === "working" ? `Started ${startedText}` : `Started ${startedText} · completion time not recorded`)
      : "Time not recorded";
  const ageText = workAgo(finished ?? started, nowMs);
  const note = jobsNoteLine(run?.summary);
  const headline = jobsSanitizeLine(run?.summary, 110);
  const threads = Array.isArray(run?.threads) ? run.threads : [];
  const directThread = Boolean(canOpenThread && threads.length === 1 && !note.more && reviewCount === 0);
  const title = headline || outcome.label;
  const subtitle = [
    headline ? outcome.shortLabel : null,
    timePhrase,
    agentName || null,
  ].filter(Boolean).join(" · ");
  const chips = [];
  if (outcome.failed) chips.push({ label: outcome.shortLabel, tone: "amber", glyph: "alert" });
  else if (outcome.tone === "working") chips.push({ label: outcome.shortLabel, tone: "blue", glyph: "clock" });
  else if (outcome.tone === "warning") chips.push({ label: outcome.shortLabel, tone: "amber" });
  if (directThread) {
    chips.push({ label: threads[0].name ? `Opens ${threads[0].label}` : "Opens chat thread", glyph: "message", tone: "blue" });
  } else if (threads.length === 1) {
    chips.push({ label: threads[0].name ? `Chat in ${threads[0].label}` : "Chat thread", glyph: "message" });
  } else if (threads.length > 1) {
    chips.push({ label: `${threads.length} chat threads`, glyph: "message" });
  }
  if (reviewCount > 0) {
    chips.push({ label: `${reviewCount} review${reviewCount === 1 ? "" : "s"}`, glyph: "decisions" });
  }
  const detailTiming = [
    outcome.label,
    finishedText ? `${outcome.completed ? "Finished" : "Ended"} ${finishedText}` : null,
    startedText && (!finishedText || startedText !== finishedText) ? `Started ${startedText}` : null,
    !finishedText && startedText && outcome.tone !== "working" ? "Completion time not recorded" : null,
    agentName || null,
  ].filter(Boolean).join(" · ");
  return { outcome, title, subtitle, ageText, chips, directThread, detailTiming, hasMore: note.more };
}

// Remember the viewer's last-opened job & filter per business so navigating to a
// Buzz channel and hitting Back returns to the exact job they were working on.
const JOBS_LAST_STATE = new Map();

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

/** The two questions the Jobs filters answer, the same for every business:
 * what type (Projects, Recurring) and what state (Needs attention, Paused).
 * Every choice always shows, zero included. Type totals never move; the
 * states count within the chosen type, so a number is what its click shows. */
export function jobsFilterCounts(jobs, type = "all") {
  const typed = jobs.filter((job) => jobsOfType(job, type));
  return { all: jobs.length, projects: jobs.filter(workIsProject).length, recurring: jobs.filter((job) => !workIsProject(job)).length,
    attention: typed.filter(workNeedsAttention).length, paused: typed.filter((job) => job.status === "paused").length };
}
function jobsOfType(job, type) { return type === "all" || (type === "projects") === workIsProject(job); }
function jobsInState(job, state) { return state === "any" || (state === "paused" ? job.status === "paused" : workNeedsAttention(job)); }

/** The filters as last left for a business. Before they were two choices, one
 * word held both ("attention" for any type). */
export function jobsFilterFrom(remembered) {
  const last = remembered?.filter;
  const type = ["projects", "recurring"].includes(remembered?.type ?? last) ? remembered?.type ?? last : "all";
  const state = ["attention", "paused"].includes(remembered?.state ?? last) ? remembered?.state ?? last : "any";
  return { type, state };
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
  const now = helpers.now ?? (() => Date.now());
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
  const HostThread = typeof helpers.Thread === "function" ? helpers.Thread : null;
  const ReviewDock = typeof helpers.ReviewDock === "function" ? helpers.ReviewDock : null;
  const BrowserView = typeof helpers.BrowserView === "function" ? helpers.BrowserView : null;
  const toast = typeof helpers.toast === "function" ? helpers.toast : null;
  const agentAvatar = (agent) => agent ? h(ui.Avatar, { name: agent.name, picture: agent.picture, shape: "squircle", label: agent.name }) : null;

  function useActiveConversation() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => (subscribeConversation ? subscribeConversation(() => setTick((n) => n + 1)) : undefined), []);
    return activeConversation ? activeConversation() : null;
  }

  function useAgents() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => agents.subscribe(() => setTick((n) => n + 1)), []);
  }
  function useReviews(businessId) {
    const [, setTick] = React.useState(0);
    React.useEffect(() => (reviewsStore ? reviewsStore.subscribe(() => setTick((n) => n + 1)) : undefined), []);
    React.useEffect(() => {
      if (!businessId || !reviewsStore) return;
      const refresh = () => { void reviewsStore.load(businessId, { force: true }).catch(() => {}); };
      refresh();
      return helpers.onReviewReturn?.(refresh);
    }, [businessId]);
    return businessId && reviewsStore ? (reviewsStore.stateOf(businessId)?.reviews ?? []) : [];
  }

  // One job's own outputs: its reports (newest first) and the changes it asked people to decide.
  // Read per job, so a busy business's other work never pushes them out of the list.
  function useJobOutputs(businessId, jobId) {
    const [, setTick] = React.useState(0);
    React.useEffect(() => {
      const offs = [reviewsStore?.subscribe?.(() => setTick((n) => n + 1)), reportsStore?.subscribe?.(() => setTick((n) => n + 1))];
      return () => { for (const off of offs) { try { if (typeof off === "function") off(); } catch {} } };
    }, []);
    const refresh = () => {
      if (!businessId || !jobId) return;
      if (reviewsStore) void reviewsStore.load(businessId, { force: true, kind: "review", filters: { job: jobId } }).catch(() => {});
      if (reportsStore) void reportsStore.load(businessId, { force: true, who: "all", job: jobId }).catch(() => {});
    };
    React.useEffect(() => {
      refresh();
      return helpers.onReviewReturn?.(refresh);
    }, [businessId, jobId]);
    const reviews = businessId && jobId ? reviewsStore?.stateOf?.(businessId, { kind: "review", filters: { job: jobId } }) ?? null : null;
    const reports = businessId && jobId ? reportsStore?.stateOf?.(businessId, "all", jobId) ?? null : null;
    return {
      reviews: reviews?.loaded ? (reviews.reviews ?? []) : null,
      reports: reports?.reports ?? [],
      reportsLoaded: Boolean(reports?.loaded),
      error: reviews?.error || reports?.error,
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
  const back = (onBack, label = "Back to jobs") => h(ui.IconButton, { label, glyph: "back", onClick: onBack });

  function jobRow(job, onOpen, selected = false, session = null, businessReviews = [], goalsData = null, { compact = false } = {}) {
    const health = workHealth(job);
    const isProject = workIsProject(job);
    const channel = workResolveChannel(job, session);
    const jobRev = workJobReviews(job.id, businessReviews);
    const goalLabels = workGoalLabelsForJob(goalsData, job);
    const threads = Number(job.threadCount ?? (channel ? 1 : 0));
    const links = Number(job.linkCount ?? 0);
    const subtitle = jobsListSubtitle(job, now(), channel);
    const chips = [];
    if (isProject) {
      chips.push({ label: "Project", tone: "blue" });
      if (threads > 0) chips.push({ label: `${threads} thread${threads === 1 ? "" : "s"}` });
      if (!compact && links > 0) chips.push({ label: `${links} link${links === 1 ? "" : "s"}` });
    }
    if (!compact && goalLabels.length > 0) {
      chips.push({ label: goalLabels[0].shortTitle, glyph: "radar", title: goalLabels[0].title });
      if (goalLabels.length > 1) chips.push({ label: `+${goalLabels.length - 1} goal${goalLabels.length === 2 ? "" : "s"}` });
    }
    if (workMissingSkills(job).length) chips.push({ label: "Skills off", tone: "amber", glyph: "alert" });
    if (jobRev.waiting > 0) chips.push({ label: `${jobRev.waiting} review${jobRev.waiting === 1 ? "" : "s"} waiting`, tone: "amber" });
    const leading = isProject
      ? h(ui.GlyphTile, { glyph: "sparkles", tone: "blue" })
      : (agentAvatar(agents.find(job.latestUpdate?.agent ?? job.lastResult?.agent)) ?? h(ui.GlyphTile, { glyph: "clock" }));
    return h(ui.SelectRow, {
      key: job.id,
      avatar: leading,
      title: job.name,
      subtitle,
      meta: health.word,
      selected,
      chips: chips.length ? chips : undefined,
      onOpen: () => onOpen(job),
    });
  }

  // ---- Embedded live Buzz thread pane beside the persistent job brief --------
  function JobThreadPane({
    thread,
    session,
    narrow = false,
    reviewsCount = 0,
    waitingReviews = 0,
    onSwitchToReviews = null,
    onOpenInChannel,
    onNewInChannel,
    onClose,
  }) {
    const channelLabel = thread.label || (thread.name ? `#${thread.name}` : "Linked thread");
    const header = h(ui.PanelHeader, {
      title: thread.title || channelLabel,
      meta: ui.Caption(channelLabel),
      navigation: narrow ? h(ui.IconButton, { label: "Back to job brief", glyph: "back", onClick: onClose }) : undefined,
      actions: h(ui.Actions, null,
        reviewsCount > 0 && onSwitchToReviews
          ? h(ui.Button, { size: "sm", variant: waitingReviews > 0 ? "prominent" : "outline", onClick: onSwitchToReviews },
              waitingReviews > 0 ? `Reviews (${waitingReviews} waiting)` : `Reviews (${reviewsCount})`)
          : null,
        onNewInChannel
          ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => onNewInChannel(thread) }, `New in ${channelLabel}`)
          : null,
        onOpenInChannel
          ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => onOpenInChannel(thread) }, "Open in Channels")
          : null,
        !narrow && onClose
          ? h(ui.IconButton, { label: "Close thread pane", glyph: "x", onClick: onClose })
          : null),
    });
    return h(ui.Subview, { header },
      h(ui.Fill, null, h(HostThread, {
        key: `${thread.channelId}:${thread.messageId}`,
        session,
        scope: session.scope,
        channelId: thread.channelId,
        channelName: (thread.name || channelLabel).replace(/^#/, ""),
        messageId: thread.messageId,
      })));
  }

  // ---- Embedded Report pane beside the persistent job brief ------------------
  function JobReportPane({
    report,
    hasThread = false,
    narrow = false,
    onSwitchToThread,
    onOpenInReports,
    onOpenExternal,
    onClose,
  }) {
    const header = h(ui.PanelHeader, {
      title: report.title || "Report",
      meta: ui.Caption(reviewsTabFormatAge(report.updatedAt) || "Report"),
      navigation: narrow ? h(ui.IconButton, { label: "Back to job brief", glyph: "back", onClick: onClose }) : undefined,
      actions: h(ui.Actions, null,
        hasThread && onSwitchToThread
          ? h(ui.Button, { size: "sm", variant: "subtle", onClick: onSwitchToThread }, "Thread")
          : null,
        onOpenInReports
          ? h(ui.Button, { size: "sm", variant: "outline", onClick: onOpenInReports }, "Open in Reports")
          : null,
        !narrow && onClose
          ? h(ui.IconButton, { label: "Close report pane", glyph: "x", onClick: onClose })
          : null),
    });
    if (BrowserView && report.reviewUrl) {
      return h(ui.Subview, { header },
        h(ui.Fill, null, h(BrowserView, {
          key: report.reviewUrl,
          url: report.reviewUrl,
          storage: "black4-review-work",
          label: report.title || "Report",
        })));
    }
    return h(ui.Subview, { header },
      h(ui.PanelBody, null,
        report.latestNote ? h(ui.ContextBox, { label: "Summary" }, ui.Paragraph(report.latestNote)) : null,
        report.reviewUrl && onOpenExternal
          ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "prominent", onClick: () => onOpenExternal(report.reviewUrl) }, "Open report"))
          : null));
  }

  // ---- One job ------------------------------------------------------------------
  function JobDetail({
    businessId,
    jobId,
    session = null,
    compact = true,
    listHidden = false,
    onShowList = null,
    onThreadPaneChange = null,
    linkDraft = null,
    onClearLinkDraft,
    onBack,
    onSkills,
    openTab,
    openExternal,
  }) {
    useWorkStore(React, store);
    useAgents();
    const currentConv = useActiveConversation();
    const businessReviews = useReviews(businessId);
    const outputs = useJobOutputs(businessId, jobId);
    React.useEffect(() => { void store.loadJob(businessId, jobId).catch(() => {}); }, [businessId, jobId]);
    const goalsData = store.goals(businessId).data;
    const summary = workFindJob(goalsData, jobId);
    const fullState = store.job(businessId, jobId);
    const full = fullState.data?.job ?? null;
    const job = summary && full ? { ...summary, ...full } : (summary ?? full);

    const [confirming, setConfirming] = React.useState(false);
    const [graduating, setGraduating] = React.useState(false);
    const [gradCadence, setGradCadence] = React.useState("weekly");
    const [logging, setLogging] = React.useState(false);
    const [logKind, setLogKind] = React.useState("note");
    const [logBody, setLogBody] = React.useState("");
    const [pendingThread, setPendingThread] = React.useState(null);
    const [logThreadUrl, setLogThreadUrl] = React.useState("");
    const [logLinkUrl, setLogLinkUrl] = React.useState("");
    const [logLinkLabel, setLogLinkLabel] = React.useState("");
    const [resolving, setResolving] = React.useState(null); // { id, body, kind, threadUrl }
    const [resolveNote, setResolveNote] = React.useState("");
    const [recentResolved, setRecentResolved] = React.useState(null); // { item, note }
    const [showResolved, setShowResolved] = React.useState(false);
    const [showDecidedReviews, setShowDecidedReviews] = React.useState(false);
    const [expandedRun, setExpandedRun] = React.useState(null);
    const [openNote, setOpenNote] = React.useState(null); // the one update or question shown in full
    const [allReviews, setAllReviews] = React.useState(false);
    const [showPrompt, setShowPrompt] = React.useState(false);
    // Unified right-hand workspace pane for Threads, Reviews, and Reports (null = auto, "closed" = collapsed).
    const [activePane, setActivePane] = React.useState(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState("");
    const [navFailure, setNavFailure] = React.useState(null); // { target, reason, canOpenChannel }
    const navReqRef = React.useRef(0);
    const [adding, setAdding] = React.useState("");
    const [sending, setSending] = React.useState(false);
    const [sendError, setSendError] = React.useState("");

    React.useEffect(() => setPendingThread(null), [currentConv?.rootId, currentConv?.channelId, businessId, jobId]);

    // Reset per-job transient drawers cleanly when switching jobs.
    React.useEffect(() => {
      setConfirming(false);
      setGraduating(false);
      setLogging(false);
      setResolving(null);
      setResolveNote("");
      setRecentResolved(null);
      setShowResolved(false);
      setShowDecidedReviews(false);
      setShowPrompt(false);
      setExpandedRun(null);
      setOpenNote(null);
      setAllReviews(false);
      const pane = compact ? null : jobsReadRemembered(businessId)?.pane;
      setActivePane(pane?.jobId === jobId ? { kind: "thread", key: pane.key } : null);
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
    // Job's own reviews & reports (computed early so unified right pane can switch cleanly across Reviews, Threads & Reports).
    const jobRev = job ? workJobReviews(job.id, outputs.reviews ?? businessReviews) : { total: 0, waiting: 0, items: [] };
    const waiting = jobRev.items.filter((rev) => Number(rev.pendingDecisions ?? 0) > 0);
    const inMotionReviews = jobRev.items.filter((rev) => Number(rev.pendingDecisions ?? 0) === 0 && Number(rev.pendingExecution ?? 0) > 0);
    const decidedReviews = jobRev.items.filter((rev) => Number(rev.pendingDecisions ?? 0) === 0 && Number(rev.pendingExecution ?? 0) === 0);
    const reports = job ? reportsLatestForJob(outputs.reports, job.id) : { latest: null, count: 0, unread: 0, items: [] };
    const latest = reports.latest;

    // Resolve and deduplicate Buzz threads (prefers titled entries, drops duplicate keys
    // and untitled channel-root stubs when specific threads exist in that channel).
    const resolvedThreads = workDedupeThreads(threads, channel, session).map((entry) => ({
      ...entry,
      canEmbed: Boolean(entry.messageId && HostThread && session),
    }));

    const canEmbedThread = Boolean(!compact && HostThread && session);
    const embeddable = resolvedThreads.filter((t) => t.canEmbed);
    let activeThread = null;
    let activeReport = null;
    if (!compact && activePane?.kind !== "closed") {
      if (activePane?.kind === "report") {
        activeReport = (reports.items ?? []).find((r) => r.id === activePane.reportId) ?? null;
      } else if (activePane?.kind === "thread" && canEmbedThread) {
        activeThread = embeddable.find((t) => t.key === activePane.key) ?? null;
        if (!activeThread && activePane.key?.includes(":")) {
          const [chId, msgId] = activePane.key.split(":");
          if (chId && msgId) {
            const parsed = workResolveThread({ channelId: chId, threadId: msgId }, session);
            if (parsed) activeThread = { ...parsed, key: activePane.key, title: parsed.label, canEmbed: true };
          }
        }
      } else if (!activePane) {
        if (isProject && canEmbedThread && embeddable.length > 0) activeThread = embeddable[0];
      }
    }

    const paneOpen = Boolean(activeThread || activeReport);
    React.useEffect(() => {
      onThreadPaneChange?.(paneOpen);
    }, [paneOpen, onThreadPaneChange]);

    // Jump straight into a Buzz thread (inline with its composer) or channel while keeping
    // this Job pinned beside it. Verifies the navigation result and surfaces Retry / Open channel
    // on failure instead of silently dropping to the channel or doing nothing.
    const openChannelKeepJob = (target, { channelOnly = false } = {}) => {
      if (!target?.channelId) return;
      const seq = ++navReqRef.current;
      setNavFailure(null);
      const jobPanelUrl = businessId && jobId
        ? panelUrlFor({ tab: "jobs", businessId, params: { job: jobId } })
        : null;
      const req = {
        channelId: target.channelId,
        ...(channelOnly ? {} : { messageId: target.messageId }),
        panelUrl: jobPanelUrl,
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

    const openThreadOrEmbed = (target) => {
      if (!target?.channelId) return;
      if (canEmbedThread && target.messageId) {
        const key = `${target.channelId}:${target.messageId}`;
        setActivePane({ kind: "thread", key });
        // Back from Channels returns to the thread that was being read.
        jobsWriteRemembered(businessId, { pane: { jobId, key } });
        return;
      }
      openChannelKeepJob(target);
    };

    if (!job) {
      const nav = onBack ? back(onBack) : undefined;
      if (fullState.loading) return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Job", navigation: nav }) }, h(ui.PanelBody, { narrow: !compact }, h(ui.Skeleton, { layout: "item" })));
      return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Job", navigation: nav }) },
        h(ui.PanelBody, { narrow: !compact },
          fullState.error
            ? h(ui.Failure, { message: fullState.error, retry: () => void store.loadJob(businessId, jobId, { force: true }).catch(() => {}) })
            : h(ui.EmptyState, { glyph: "search", title: "This job isn't here", description: "It may have been removed, or it doesn't cover this business.", frame: "none" })));
    }

    const paused = job.status === "paused";
    const done = job.status === "done";
    const blocked = job.status === "blocked";
    const others = (Array.isArray(full?.businesses) ? full.businesses : []).filter((entry) => entry.id !== businessId);
    const goalLabels = workGoalLabelsForJob(goalsData, job);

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
      if (!logBody.trim() && !logThreadUrl.trim() && !logLinkUrl.trim()) {
        setError("Add an update, a Buzz thread link, or an artifact link.");
        return;
      }
      setBusy(true);
      setError("");
      try {
        await store.recordActivity(businessId, jobId, {
          ...(logBody.trim() ? { updateKind: logKind, body: logBody.trim() } : {}),
          ...(logThreadUrl.trim() ? { threadUrl: logThreadUrl.trim() } : {}),
          ...(logLinkUrl.trim() ? { linkUrl: logLinkUrl.trim(), linkLabel: logLinkLabel.trim() || logLinkUrl.trim(), linkKind: /\/pull\/|\/merge_requests\//i.test(logLinkUrl) ? "pr" : "link" } : {}),
        });
        setLogBody("");
        setLogThreadUrl("");
        setLogLinkUrl("");
        setLogLinkLabel("");
        setLogging(false);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save that update."));
      } finally {
        setBusy(false);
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
        setError(String(err?.message ?? err ?? "Black 4 couldn't link that thread."));
      } finally {
        setBusy(false);
      }
    };
    const reopenQuestion = async (item) => {
      if (!item?.body) return;
      setBusy(true);
      setError("");
      try {
        await store.recordActivity(businessId, jobId, {
          updateKind: item.kind === "blocker" ? "blocker" : "question",
          body: item.body,
          ...(item.threadUrl ? { threadUrl: item.threadUrl } : {}),
        });
        setRecentResolved(null);
        toast?.({ message: "Reopened open question." });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't reopen that item."));
      } finally {
        setBusy(false);
      }
    };
    const confirmResolve = async (event) => {
      event?.preventDefault?.();
      if (!resolving?.id) return;
      setBusy(true);
      setError("");
      const target = resolving;
      const note = resolveNote.trim();
      try {
        await store.recordActivity(businessId, jobId, {
          resolveUpdateId: target.id,
          ...(note ? { updateKind: "decision", body: `Resolved: ${target.body} — ${note}` } : {}),
          ...(target.threadUrl ? { threadUrl: target.threadUrl } : {}),
        });
        setResolving(null);
        setResolveNote("");
        setRecentResolved({ item: target, note });
        const short = target.body.length > 56 ? `${target.body.slice(0, 55)}…` : target.body;
        toast?.({
          message: `Resolved: ${short}`,
          action: { label: "Reopen", onClick: () => void reopenQuestion(target) },
        });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't resolve that item."));
      } finally {
        setBusy(false);
      }
    };
    const doGraduate = async () => {
      setBusy(true);
      setError("");
      try {
        await store.graduateJob(businessId, jobId, workSchedule(gradCadence));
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
        await store.setJobSendTo(businessId, jobId, next);
        setAdding("");
      } catch (err) {
        setSendError(String(err?.message ?? err ?? "Black 4 couldn't change who gets this job's reports."));
      } finally {
        setSending(false);
      }
    };
    const addPerson = () => {
      const who = adding.trim();
      if (!who || sending) return;
      void saveSendTo([...sendTo.map((person) => person.userId), who]);
    };
    const sendToSection = !compact && full
      ? h(ui.Stack, { gap: 2 },
          h(ui.SectionTitle, { title: "Reports go to" }),
          sendError ? ui.ErrorLine(sendError) : null,
          h(ui.Group, null,
            ...(sendTo.length
              ? sendTo.map((person) => h(ui.Row, {
                  key: person.userId,
                  icon: h(ui.Glyph, { name: "user" }),
                  title: person.name || person.email || person.userId,
                  description: person.name && person.email ? person.email : undefined,
                  trailing: h(ui.IconButton, { label: `Stop sending to ${person.name || person.email || "them"}`, glyph: "x", disabled: sending,
                    onClick: () => void saveSendTo(sendTo.filter((other) => other.userId !== person.userId).map((other) => other.userId)) }),
                }))
              : [h(ui.Row, { key: "everyone", icon: h(ui.Glyph, { name: "people" }), title: "Everyone who can see this business", description: "Name people to send its reports to them alone." })]),
            h(ui.Row, {
              key: "add",
              title: h(ui.Input, { controlSize: "sm", value: adding, placeholder: "Add a person: name or email", "aria-label": "Add a person to send reports to",
                disabled: sending, onChange: (event) => setAdding(event.target.value), onKeyDown: (event) => { if (event.key === "Enter") addPerson(); } }),
              trailing: h(ui.Button, { size: "sm", variant: "outline", loading: sending, disabled: !adding.trim(), onClick: addPerson }, "Add"),
            })))
      : null;

    // Beside a conversation the panel is ~420px wide: one primary action, the rest in "…".
    const compactPrimary = isProject
      ? h(ui.Button, { size: "sm", variant: done ? "prominent" : "outline", loading: busy, onClick: () => change(done ? "active" : "done") }, done ? "Reopen" : "Mark done")
      : paused
        ? h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: () => change("active") }, "Resume")
        : h(ui.Button, { size: "sm", variant: logging ? "prominent" : "outline", disabled: busy, onClick: () => setLogging((v) => !v) }, logging ? "Close log" : "Log update");
    const compactMenu = [
      ...(isProject ? [{ label: logging ? "Close log" : "Log update", onSelect: () => setLogging((v) => !v) }] : []),
      ...(isProject && !done ? [{ label: blocked ? "Unblock" : "Mark blocked", onSelect: () => change(blocked ? "active" : "blocked") }] : []),
      ...(isProject && !graduating ? [{ label: "Make it recurring", onSelect: () => setGraduating(true) }] : []),
      ...(!isProject && !paused ? [{ label: "Pause", onSelect: () => setConfirming(true), tone: "danger" }] : []),
      ...(openExternal ? [{ label: "Open on the web", onSelect: () => openExternal(workWebUrl(businessId, { jobId })) }] : []),
    ];
    const header = compact ? h(ui.PanelHeader, {
      title: isProject ? "Project" : "Job",
      navigation: onBack ? back(onBack) : undefined,
      actions: h(ui.Actions, null, compactPrimary, compactMenu.length ? h(ui.Menu, { label: "More job actions", items: compactMenu, variant: "ghost" }) : null),
    }) : h(ui.PanelHeader, {
      title: job.name,
      navigation: onBack
        ? back(onBack)
        : (listHidden && onShowList ? back(onShowList, "Show all jobs") : undefined),
      actions: h(ui.Actions, null,
        isProject
          ? h(ui.Button, { size: "sm", variant: done ? "prominent" : "outline", loading: busy, onClick: () => change(done ? "active" : "done") }, done ? "Reopen" : "Mark done")
          : null,
        isProject && !done
          ? h(ui.Button, { size: "sm", variant: "subtle", loading: busy, onClick: () => change(blocked ? "active" : "blocked") }, blocked ? "Unblock" : "Blocked")
          : null,
        !isProject
          ? (paused
              ? h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: () => change("active") }, "Resume")
              : h(ui.Button, { size: "sm", variant: "subtle", disabled: busy || confirming, onClick: () => setConfirming(true) }, "Pause"))
          : null,
        h(ui.Button, { size: "sm", variant: logging ? "prominent" : "outline", disabled: busy, onClick: () => setLogging((v) => !v) }, logging ? "Close log" : "Log update"),
        !compact && openExternal
          ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openExternal(workWebUrl(businessId, { jobId })) }, "Open on web")
          : null),
    });

    const health = workHealth(job);
    const missing = workMissingSkills(job);
    const skills = Array.isArray(job.skills) ? job.skills : [];
    const openQuestions = updates.filter((u) => (u.kind === "question" || u.kind === "blocker") && !u.resolvedAt);
    const resolvedQuestions = updates.filter((u) => (u.kind === "question" || u.kind === "blocker") && Boolean(u.resolvedAt));
    const activity = updates.filter(u => u.kind !== "question" && u.kind !== "blocker");
    const recent = activity.slice(0, 3);
    const timeline = activity.slice(3);
    const jobChannels = workJobChannels(threads, channel, session);
    const suggestions = isProject && !fullState.error && !linkDraft && !logging && !resolving && !busy && !pendingThread
      ? workProjectSuggestions(fullState.data, goalsData, businessId, jobId) : [];
    const threadSubtitle = item => {
      const source = item.title !== item.label ? item.label : item.messageId ? "Linked Buzz thread" : "Linked Buzz channel";
      const reply = item.replyAt ? "Recorded reply " + workAgo(item.replyAt, now()) : null;
      return [source, item.participant, reply].filter(Boolean).join(" · ");
    };
    const threadChips = (item, here = false) => {
      const chips = here ? [{ label: "Here", tone: "blue" }] : [];
      const [first, ...others] = item.references;
      if (first) chips.push({ label: first.label }, ...first.reports.map(label => ({ label })));
      if (others.length) chips.push({ label: "+" + others.length + " more" });
      return chips;
    };
    // Progress is a dated note. It does not establish that an agent is still working.
    const activityRow = u => {
      const source = u.threadUrl ? workResolveThread(u.threadUrl, session) : null;
      const uThread = source?.messageId ? source : null;
      const uLink = workMatchUpdateLink(u, links);
      const openAction = uThread
        ? () => openThreadOrEmbed(uThread)
        : (uLink && openExternal ? () => openExternal(uLink.url) : undefined);
      const note = jobsNoteLine(u.body);
      const open = openNote === u.id;
      const directThread = Boolean(!note.more && uThread && openAction);
      // Ordinary progress is the norm: only a decision or a release is worth a chip.
      const marked = u.kind !== "moving" && WORK_UPDATE_TONES[u.kind];
      // A note longer than its line opens in place; a short one goes where it points.
      return h(React.Fragment, { key: u.id },
        h(ui.SelectRow, {
          title: note.line || WORK_UPDATE_LABELS[u.kind] || "Update",
          subtitle: [marked ? null : WORK_UPDATE_LABELS[u.kind] ?? "Update", u.agent, uThread?.label].filter(Boolean).join(" · ") || undefined,
          meta: directThread ? "Opens chat" : (workAgo(u.createdAt, now()) ?? undefined),
          selected: open,
          chips: [marked ? { label: WORK_UPDATE_LABELS[u.kind] ?? u.kind, tone: WORK_UPDATE_TONES[u.kind] } : null,
            directThread ? { label: `Opens ${uThread.label}`, glyph: "message" } : null,
            uLink ? { label: uLink.shortLabel || uLink.label, glyph: "link" } : null].filter(Boolean),
          onOpen: note.more ? () => setOpenNote(open ? null : u.id) : openAction,
        }),
        open ? h(ui.ContextBox, { label: "Full note" }, h(ui.Stack, { gap: 2 }, fullNote(u.body, session),
          openAction ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: openAction }, uThread ? "Open chat thread" : "Open link")) : null)) : null);
    };
    const brief = workBriefSummary(full ?? job);
    const recurringStatus = !isProject
      ? jobsRecurringStatus(job, full, historyRuns, businessId, now(), { loading: fullState.loading })
      : null;
    // A run in one useful line: readable outcome, human local date/time, no raw IDs,
    // and an explicit cue whenever clicking opens a chat thread directly.
    const runRow = (run) => {
      const agent = agents.find(run.agent);
      const agentName = agent?.name || (run.agent && !/^(?:act|usr|agent)_[a-zA-Z0-9]{4,}$/.test(run.agent) ? run.agent : null);
      const expanded = expandedRun === run.id;
      const reviews = jobRev.items.filter((rev) => run.reviewIds.includes(rev.id));
      const canOpenThread = Boolean(openChannel || openChannelBesidePanel || canEmbedThread);
      const info = jobsRunRowInfo(run, businessId, now(), { agentName, reviewCount: reviews.length, canOpenThread });
      return h(React.Fragment, { key: run.id },
        h(ui.SelectRow, {
          avatar: agent ? agentAvatar(agent) : h(ui.GlyphTile, { glyph: info.outcome.succeeded ? "circleCheck" : info.outcome.failed ? "alert" : "clock" }),
          title: info.title,
          subtitle: info.subtitle,
          meta: info.directThread ? "Opens chat" : (expanded ? "Hide" : info.ageText ?? undefined),
          selected: expanded,
          chips: info.chips.length ? info.chips : undefined,
          onOpen: info.directThread
            ? () => openThreadOrEmbed(run.threads[0])
            : () => setExpandedRun(expanded ? null : run.id),
        }),
        expanded ? h(ui.ContextBox, { label: "Run result" },
          h(ui.Stack, { gap: 2 },
            h(ui.QuietLine, { glyph: info.outcome.succeeded ? "circleCheck" : info.outcome.failed ? "alert" : "clock" }, info.detailTiming),
            run.summary ? fullNote(run.summary, session) : ui.Paragraph("No summary was recorded for this run."),
            ...run.threads.map((ref, i) => h(ui.SelectRow, {
              key: ref.key,
              title: ref.name ? `Open chat in ${ref.label}` : "Open chat thread",
              subtitle: ref.hasCustomTitle ? ref.title : "Opens chat thread",
              meta: run.threads.length > 1 ? `Opens chat · ${i + 1}` : "Opens chat",
              onOpen: () => openThreadOrEmbed(ref),
            })),
            ...reviews.map((rev) => h(ui.SelectRow, {
              key: rev.id, title: rev.title, meta: "Review", onOpen: () => openReview(rev),
            })),
            !run.threads.length ? ui.Caption("No chat thread recorded for this run.") : null)) : null);
    };
    const openReview = (rev) => {
      if (!rev?.id) return;
      const url = rev.reviewUrl || `${WORK_ORIGIN}/r/${encodeURIComponent(rev.id)}`;
      if (helpers.openCoreReview) void helpers.openCoreReview(url, rev.id, businessId);
      else openTab?.("reviews", { businessId, params: { asset: rev.id, job: job.id } });
    };
    const reviewGroup = (label, reviews, { count = reviews.length, tone, chips } = {}) => {
      if (!reviews.length) return null;
      const shown = allReviews ? reviews : reviews.slice(0, compact ? 5 : 10);
      return h(ui.Stack, { gap: 2 },
        h(ui.ListGroup, { label, count, tone }, ...shown.map((rev) => h(ui.SelectRow, {
          key: rev.id,
          title: rev.title || "Untitled review",
          subtitle: jobsNoteLine(rev.latestNote, 110).line || reviewsTabProducerLine(rev.producer) || undefined,
          meta: reviewsTabFormatAge(rev.updatedAt),
          chips: chips?.(rev),
          onOpen: () => openReview(rev),
        }))),
        shown.length < reviews.length
          ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "ghost", onClick: () => setAllReviews(true) }, `Show all ${reviews.length}`)) : null);
    };
    const openReportItem = (rep) => {
      if (!rep?.id) return;
      if (!compact && BrowserView && rep.reviewUrl) {
        setActivePane({ kind: "report", reportId: rep.id });
        return;
      }
      openTab?.("reports", { businessId, params: { job: job.id, reportId: rep.id } });
    };

    const quickLink = compact && full && !linkDraft && !fullState.loading && !fullState.error &&
      !resolvedThreads.some(t => t.channelId === currentConv?.channelId && t.messageId === currentConv?.rootId)
      ? workspacePublicThread(session, currentConv) : null;
    const confirmThread = async () => {
      if (!pendingThread || busy) return;
      setError("");
      if (pendingThread !== workspacePublicThread(session, activeConversation?.())) {
        setPendingThread(null);
        setError("Thread changed. Open the public thread again to link it.");
        return;
      }
      setBusy(true);
      try {
        const saved = await store.recordActivity(businessId, jobId, { threadUrl: pendingThread });
        if (saved?.standingWorkId !== jobId || saved.thread?.url !== pendingThread) throw new Error("Couldn't confirm the linked thread. Reopen the job to check.");
        setPendingThread(null);
      } catch (err) {
        setError(String(err?.message ?? "Couldn't link this thread."));
      } finally { setBusy(false); }
    };
    const briefContent = h(ui.Stack, { gap: 4 },
      linkDraft?.url
        ? h(ui.Notice, { title: `Attach ${linkDraft.channelName ? `#${linkDraft.channelName.replace(/^#/, "")}` : "Buzz"} thread to this job?` },
            ui.Line(linkDraft.title || linkDraft.url),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: attachIncomingThread }, "Link thread here"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => onClearLinkDraft?.() }, "Dismiss")))
        : null,
      confirming
        ? h(ui.Notice, { title: `Pause ${job.name}?` },
            ui.Line(others.length
              ? `This job also runs for ${others.length} other business${others.length === 1 ? "" : "es"} (${others.slice(0, 3).map((entry) => entry.name).join(", ")}${others.length > 3 ? "…" : ""}). Pausing stops it for all of them.`
              : "Agents stop running it until you resume it. Nothing it already did is undone."),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "destructive", loading: busy, onClick: () => change("paused") }, "Pause job"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setConfirming(false) }, "Cancel")))
        : null,
      graduating
        ? h(ui.Notice, { title: "Graduate this project into a recurring job?" },
            ui.Line("It keeps all linked threads, decisions, and links, and begins running on the schedule you pick."),
            h(ui.Row, { title: "Runs", trailing: h(ui.Pill, {
              label: "How often", value: gradCadence, disabled: busy, onChange: setGradCadence,
              options: WORK_CADENCES.filter((c) => c.id !== "none").map((entry) => ({ id: entry.id, label: entry.label })),
            }) }),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: doGraduate }, "Make recurring"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setGraduating(false) }, "Cancel")))
        : null,
      error ? ui.ErrorLine(error) : null,
      fullState.error ? h(ui.Failure, { message: "Couldn't refresh job details.", retry: () => void store.loadJob(businessId, jobId, { force: true }).catch(() => {}) }) : null,
      outputs.error ? h(ui.Failure, { message: "Couldn't refresh the job's reviews or reports.", retry: outputs.refresh }) : null,
      compact
        ? h(ui.TitleBlock, {
            title: job.name,
            subtitle: !openTab && goalLabels.length ? goalLabels.map((g) => g.title).join(" · ") : undefined,
            eyebrow: h(ui.ChipRow, null,
              h(ui.StatusBadge, { tone: health.tone }, health.word),
              h(ui.Chip, { label: isProject ? "Project" : "Recurring", tone: isProject ? "blue" : undefined, glyph: isProject ? "sparkles" : "clock" }),
              jobRev.waiting > 0 ? h(ui.Chip, { label: `${jobRev.waiting} review${jobRev.waiting === 1 ? "" : "s"} waiting`, tone: "amber", glyph: "decisions" }) : null),
          })
        : h(ui.ChipRow, null,
            h(ui.StatusBadge, { tone: health.tone }, health.word),
            h(ui.Chip, { label: isProject ? "Project" : "Recurring", tone: isProject ? "blue" : undefined, glyph: isProject ? "sparkles" : "clock" }),
            ...goalLabels.map((goal) => h(ui.Chip, { key: goal.id, label: goal.shortTitle, title: goal.title, glyph: "radar" })),
            !isProject ? (job.approval === "auto" ? h(ui.Chip, { label: "Acts on its own", glyph: "robot" }) : h(ui.Chip, { label: "Asks before acting", glyph: "decisions" })) : null,
            jobRev.waiting > 0 ? h(ui.Chip, { label: `${jobRev.waiting} review${jobRev.waiting === 1 ? "" : "s"} waiting`, tone: "amber", glyph: "decisions" }) : (jobRev.total > 0 ? h(ui.Chip, { label: `${jobRev.total} review${jobRev.total === 1 ? "" : "s"}`, glyph: "decisions" }) : null),
            resolvedThreads.length > 0 ? h(ui.Chip, { label: `${resolvedThreads.length} thread${resolvedThreads.length === 1 ? "" : "s"}`, glyph: "message" }) : null,
            links.length > 0 ? h(ui.Chip, { label: `${links.length} link${links.length === 1 ? "" : "s"}` }) : null,
            job.assigneeName ? h(ui.Chip, { label: job.assigneeName, glyph: "user" }) : null),
      recurringStatus
        ? h(ui.Group, null,
            recurringStatus.latestAttempt
              ? h(ui.Row, {
                  key: "latest-attempt",
                  icon: h(ui.Glyph, { name: recurringStatus.latestAttempt.glyph }),
                  title: recurringStatus.latestAttempt.title,
                  description: recurringStatus.latestAttempt.description,
                  trailing: recurringStatus.latestAttempt.alert
                    ? ui.Alert(recurringStatus.latestAttempt.value)
                    : ui.Value(recurringStatus.latestAttempt.value),
                })
              : null,
            h(ui.Row, {
              key: "last-finished",
              icon: h(ui.Glyph, { name: recurringStatus.lastFinished.glyph }),
              title: recurringStatus.lastFinished.title,
              description: recurringStatus.lastFinished.description,
              trailing: recurringStatus.lastFinished.alert
                ? ui.Alert(recurringStatus.lastFinished.value)
                : ui.Value(recurringStatus.lastFinished.value),
            }),
            h(ui.Row, {
              key: "next-run",
              icon: h(ui.Glyph, { name: recurringStatus.nextRun.glyph }),
              title: recurringStatus.nextRun.title,
              description: recurringStatus.nextRun.description,
              trailing: ui.Value(recurringStatus.nextRun.value),
            }))
        : null,
      goalLabels.length > 0 && openTab
        ? h(ui.ListGroup, null,
            ...goalLabels.map((goal) => h(ui.SelectRow, {
              key: goal.id || goal.path,
              avatar: h(ui.GlyphTile, { glyph: "radar" }),
              title: goal.title,
              subtitle: "Goal",
              onOpen: () => openTab("home", { businessId, params: { goal: goal.id || goal.path } }),
            })))
        : null,
      logging
        ? h(ui.Stack, { as: "form", gap: 3, onSubmit: submitActivity },
            h(ui.SectionTitle, { title: "Log update, thread, or PR" }),
            h(ui.Row, { title: "Kind", trailing: h(ui.Pill, {
              label: "Update kind", value: logKind, disabled: busy, onChange: setLogKind,
              options: [
                { id: "moving", label: "Progress" },
                { id: "decision", label: "Decision" },
                { id: "shipped", label: "Shipped" },
                { id: "question", label: "Open question" },
                { id: "blocker", label: "Blocker" },
                { id: "note", label: "Note" },
              ],
            }) }),
            h(ui.TextField, { label: "Update", rows: 2, maxLength: 2000, value: logBody, onChange: setLogBody, disabled: busy, placeholder: "What shipped, what was decided, or what's moving right now…" }),
            h(ui.TextField, { label: "Buzz thread URL", optional: true, rows: 1, maxLength: 2048, value: logThreadUrl, onChange: setLogThreadUrl, disabled: busy, placeholder: "buzz://message?channel=...&id=..." }),
            h(ui.TextField, { label: "PR / MR / doc URL", optional: true, rows: 1, maxLength: 2048, value: logLinkUrl, onChange: setLogLinkUrl, disabled: busy, placeholder: "https://github.com/..." }),
            logLinkUrl.trim()
              ? h(ui.TextField, { label: "Link label", optional: true, rows: 1, maxLength: 200, value: logLinkLabel, onChange: setLogLinkLabel, disabled: busy, placeholder: "PR #22 — Reports & Goals" })
              : null,
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: submitActivity }, "Save"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setLogging(false) }, "Cancel")))
        : null,
      brief
        ? h(ui.ContextBox, { label: isProject ? "Current brief" : "Summary" }, ui.Paragraph(brief))
        : null,
      // This job's reviews, always in the same place under the brief: what needs a
      // decision, what was approved but isn't finished, then the decided ones.
      jobRev.total > 0
        ? h(ui.Stack, { gap: 2 },
            reviewGroup("Reviews to decide", waiting, { count: jobRev.waiting || waiting.length, tone: "attention",
              chips: (rev) => Number(rev.pendingDecisions) > 1 ? [{ label: `${rev.pendingDecisions} decisions`, tone: "amber" }] : undefined }),
            reviewGroup("Approved, not finished", inMotionReviews),
            waiting.length === 0 && inMotionReviews.length === 0
              ? h(ui.Group, null, h(ui.Row, {
                  icon: h(ui.Glyph, { name: "check" }),
                  title: "No reviews waiting",
                  description: `${decidedReviews.length === 1 ? "The 1 review" : `All ${decidedReviews.length} reviews`} from this job ${decidedReviews.length === 1 ? "is" : "are"} decided.`,
                }))
              : null,
            decidedReviews.length > 0
              ? h(ui.Actions, null,
                  h(ui.Button, { size: "sm", variant: "ghost", "aria-expanded": showDecidedReviews, onClick: () => setShowDecidedReviews((v) => !v) },
                    showDecidedReviews ? "Hide decided reviews" : `Show decided reviews (${decidedReviews.length})`))
              : null,
            showDecidedReviews ? reviewGroup("Decided reviews", decidedReviews) : null)
        : !compact && outputs.reviews
          ? h(ui.Group, null, h(ui.Row, { icon: h(ui.Glyph, { name: "decisions" }), title: "No reviews yet", description: "Work this job needs approved shows here." }))
          : null,
      // Open questions & blockers: full-width cards with actions cleanly below the text,
      // and resolved items tucked inside a quiet collapsible disclosure.
      (openQuestions.length > 0 || resolvedQuestions.length > 0 || recentResolved)
        ? h(ui.Stack, { gap: 2 },
            recentResolved
              ? h(ui.QuietLine, { glyph: "circleCheck" },
                  `Resolved: ${jobsNoteLine(recentResolved.item.body, 80).line}`,
                  " ",
                  h(ui.Button, { size: "text", variant: "link", disabled: busy, onClick: () => void reopenQuestion(recentResolved.item) }, "Reopen"))
              : null,
            resolving
              ? h(ui.Notice, { title: resolving.kind === "blocker" ? "Resolve this blocker?" : "Resolve this open question?" },
                  ui.Line(jobsNoteLine(resolving.body, 220).line),
                  h(ui.TextField, {
                    label: "Resolution note",
                    optional: true,
                    rows: 1,
                    maxLength: 500,
                    value: resolveNote,
                    onChange: setResolveNote,
                    disabled: busy,
                    placeholder: "Optional: what was decided so everyone can see how this closed",
                  }),
                  h(ui.Actions, null,
                    h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: confirmResolve }, "Mark resolved"),
                    h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => { setResolving(null); setResolveNote(""); } }, "Cancel")))
              : null,
            openQuestions.length > 0
              ? h(ui.ListGroup, { label: "Open questions & blockers", count: openQuestions.length, tone: "attention", spaced: true },
                  ...openQuestions.map((u) => {
                    const uThread = u.threadUrl ? workResolveThread(u.threadUrl, session) : null;
                    const note = jobsNoteLine(u.body, 220);
                    const open = openNote === u.id;
                    return h(ui.ItemCard, {
                      key: u.id,
                      glyph: "alert",
                      tone: "amber",
                      title: note.line,
                      meta: [WORK_UPDATE_LABELS[u.kind] ?? u.kind, u.agent, uThread?.label, workAgo(u.createdAt, now())].filter(Boolean).join(" · "),
                      children: open ? fullNote(u.body, session) : null,
                      actions: [
                        note.more ? h(ui.Button, { key: "note", size: "sm", variant: "subtle", "aria-expanded": open, onClick: () => setOpenNote(open ? null : u.id) }, open ? "Hide full note" : "Full note") : null,
                        uThread
                          ? h(ui.Button, { key: "thread", size: "sm", variant: "subtle", onClick: () => openThreadOrEmbed(uThread) }, uThread.label || "Thread")
                          : null,
                        h(ui.Button, { key: "resolve", size: "sm", variant: "outline", disabled: busy, onClick: () => { setResolving(u); setResolveNote(""); } }, "Resolve"),
                      ],
                    });
                  }))
              : null,
            resolvedQuestions.length > 0
              ? h(ui.Disclosure, { title: `Resolved questions (${resolvedQuestions.length})`, glyph: "check", defaultOpen: showResolved },
                  h(ui.Stack, { gap: 2 },
                    ...resolvedQuestions.slice(0, 10).map((u) => h(ui.ItemCard, {
                      key: u.id,
                      glyph: "check",
                      tone: "green",
                      title: jobsNoteLine(u.body, 220).line,
                      meta: ["Resolved", u.agent, workAgo(u.resolvedAt ?? u.createdAt, now())].filter(Boolean).join(" · "),
                      actions: [
                        h(ui.Button, { key: "reopen", size: "sm", variant: "ghost", disabled: busy, onClick: () => void reopenQuestion(u) }, "Reopen"),
                      ],
                    }))))
              : null)
        : null,
      quickLink && quickLink === pendingThread
        ? h(ui.Notice, { title: "Link this thread to " + job.name + "?" },
            ui.Line("People who can see this job will see a link to this public thread."),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", loading: busy, onClick: confirmThread }, "Confirm link"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setPendingThread(null) }, "Cancel")))
        : quickLink ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", disabled: busy,
            onClick: () => setPendingThread(quickLink) }, "Link this thread")) : null,
      recent.length ? h(ui.ListGroup, { label: "Recent updates" }, ...recent.map(activityRow)) : null,
      // Multi-channel Buzz threads: deduplicated, highlights the open conversation, and keeps this Job pinned beside cross-channel jumps.
      resolvedThreads.length > 0
        ? h(ui.Stack, { gap: 2 },
            navFailure
              ? h(ui.Notice, {
                  title: navFailure.reason === "malformed_thread"
                    ? "That linked thread address is invalid"
                    : "Couldn't open that thread directly",
                },
                  h(ui.Stack, { gap: 2 },
                    ui.Line(
                      navFailure.reason === "malformed_thread"
                        ? `${navFailure.target.title || navFailure.target.label} is missing a valid thread ID. Your current conversation and job stay open.`
                        : `${navFailure.target.title || navFailure.target.label} didn't open in Buzz (you may not be in that channel or the thread wasn't reachable).`,
                    ),
                    h(ui.Actions, null,
                      h(ui.Button, { size: "sm", variant: "outline", onClick: () => openChannelKeepJob(navFailure.target) }, "Retry"),
                      navFailure.canOpenChannel
                        ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openChannelKeepJob(navFailure.target, { channelOnly: true }) }, `Open ${navFailure.target.label || "channel"}`)
                        : null,
                      h(ui.Button, { size: "sm", variant: "subtle", onClick: () => setNavFailure(null) }, "Dismiss"))))
              : null,
            h(ui.ListGroup, {
              label: resolvedThreads.some((item) => item.messageId) ? "Linked threads" : "Linked channel",
              description: resolvedThreads.some((item) => item.messageId) ? "Open a thread to read and reply." : undefined,
              count: resolvedThreads.length,
            },
              ...(canEmbedThread && embeddable.length > 0
                ? resolvedThreads.map((item) => {
                    const isActive = Boolean(activeThread && activeThread.key === item.key);
                    return h(ui.SelectRow, {
                      key: item.key,
                      title: item.title || item.label,
                      subtitle: threadSubtitle(item),
                      chips: threadChips(item),
                      meta: isActive ? "Open" : undefined,
                      selected: isActive,
                      onOpen: () => openThreadOrEmbed(item),
                    });
                  })
                : resolvedThreads.map((item) => {
                    const isHere = Boolean(
                      currentConv?.channelId === item.channelId
                      && (item.messageId ? currentConv.rootId === item.messageId : !currentConv.rootId),
                    );
                    return h(ui.SelectRow, {
                      key: item.key,
                      title: item.title || item.label,
                      subtitle: threadSubtitle(item),
                      meta: isHere ? undefined : (openChannel || openChannelBesidePanel ? "Opens chat" : undefined),
                      selected: isHere,
                      chips: threadChips(item, isHere),
                      onOpen: openChannel || openChannelBesidePanel
                        ? () => openChannelKeepJob(item)
                        : openExternal && item.url ? () => openExternal(item.url) : undefined,
                    });
                  }))),
            jobChannels.length > 0 && (openChannel || openChannelBesidePanel) && resolvedThreads.some((item) => item.messageId)
              ? h(ui.Actions, null,
                  jobChannels.length === 1
                    ? h(ui.Button, {
                        size: "sm",
                        variant: "subtle",
                        onClick: () => openChannelKeepJob({ channelId: jobChannels[0].channelId }),
                      }, `New in ${jobChannels[0].label}`)
                    : h(ui.Pill, {
                        label: "Start thread in channel",
                        placeholder: "New thread in…",
                        value: "",
                        options: jobChannels.map((ch) => ({ id: ch.channelId, label: ch.label })),
                        onChange: (channelId) => { if (channelId) openChannelKeepJob({ channelId }); },
                      }))
              : null)
        : (full && !fullState.loading
          ? h(ui.ListGroup, { label: "Linked Buzz threads" },
              h(ui.Group, null,
                h(ui.Row, {
                  icon: h(ui.Glyph, { name: "message" }),
                  title: "No Buzz threads linked yet",
                  description: "Open a public thread beside this job to link it.",
                })))
          : null),
      suggestions.length && openTab
        ? h(ui.ListGroup, { label: "Suggested projects" },
            ...suggestions.map(other => h(ui.SelectRow, {
              key: other.id, title: other.name, subtitle: "Shared repository · " + other.repo,
              onOpen: () => openTab("jobs", { businessId, params: { job: other.id } }),
            })))
        : null,
      links.length > 0
        ? (() => {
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
            const renderRefRow = (item) => {
              const ctxParsed = typeof contextUrlParse === "function" ? contextUrlParse(item.url) : null;
              return h(ui.SelectRow, {
                key: item.id,
                title: item.label,
                subtitle: ctxParsed ? "Context document" : undefined,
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
            return compact && links.length > 3
              ? h(ui.Disclosure, { title: `PRs, MRs & references (${links.length})`, glyph: "link" },
                  h(ui.ListGroup, null, ...links.map(renderRefRow)))
              : h(ui.ListGroup, { label: "PRs, MRs & references", count: links.length },
                  ...links.map(renderRefRow));
          })()
        : null,
      // What the job last told people: its newest report, read in Reports.
      latest || (!compact && outputs.reportsLoaded)
        ? h(ui.Stack, { gap: 2 },
            h(ui.ListGroup, { label: "Latest report", tone: reports.unread > 0 ? "attention" : undefined },
              latest
                ? h(ui.SelectRow, {
                    key: latest.id,
                    title: latest.title || "Untitled report",
                    subtitle: jobsNoteLine(latest.latestNote, 110).line || reviewsTabProducerLine(latest.producer) || undefined,
                    meta: activeReport && activeReport.id === latest.id ? "Open" : reviewsTabFormatAge(latest.updatedAt),
                    selected: Boolean(activeReport && activeReport.id === latest.id),
                    chips: reportsIsNew(latest) ? [{ label: "New", tone: "blue" }] : reportsIsDone(latest) ? [{ label: "Done" }] : undefined,
                    onOpen: () => openReportItem(latest),
                  })
                : h(ui.Group, null, h(ui.Row, { key: "none", icon: h(ui.Glyph, { name: "inbox" }), title: "No reports yet", description: "Its next report shows here." }))),
            reports.count > 1 && openTab
              ? h(ui.Actions, null,
                  h(ui.Button, { size: "sm", variant: "outline", onClick: () => openTab("reports", { businessId, params: { job: job.id } }) }, "All reports from this job"))
              : null)
        : null,
      timeline.length > 0
        ? h(ui.Disclosure, { title: `Earlier updates (${timeline.length})`, glyph: "clock" },
            h(ui.ListGroup, null, ...timeline.map(activityRow)))
        : null,
      runs.length
        ? h(ui.Stack, { gap: 2 },
            h(ui.ListGroup, { label: "Latest runs" }, ...runs.slice(0, 3).map(runRow)),
            runs.length > 3 ? h(ui.Disclosure, { title: `Earlier runs (${runs.length - 3})`, glyph: "clock" },
              h(ui.ListGroup, null, ...runs.slice(3).map(runRow))) : null)
        : fullState.loading ? h(ui.Skeleton, { layout: "item" }) : null,
      !isProject
        ? (() => {
            const agent = agents.find(full?.lastRun?.agent ?? job.lastResult?.agent);
            if (!agent) return null;
            return h(ui.ListGroup, { label: "Assigned agent" },
              h(ui.SelectRow, {
                avatar: agentAvatar(agent),
                title: agent.name,
                subtitle: "Runs this recurring job",
                meta: "Profile",
                onOpen: () => agents.open(agent.pubkey),
              }));
          })()
        : null,
      isProject && !graduating && !compact
        ? h(ui.Actions, null,
            h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => setGraduating(true) }, "Graduate to recurring job"))
        : null,
      sendToSection,
      missing.length
        ? h(ui.Notice, { title: "Some skills this job needs are off" },
            ui.Line(`Runs skip this business until ${missing.map((skill) => skill.name).join(", ")} ${missing.length === 1 ? "is" : "are"} on${missing.some((skill) => skill.missing?.length) ? ` (waiting on ${[...new Set(missing.flatMap((skill) => skill.missing ?? []))].join(", ")})` : ""}.`),
            h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: onSkills }, "Go to Skills")))
        : null,
      skills.length
        ? (compact
            ? h(ui.Disclosure, { title: `Skills it uses (${skills.length})`, glyph: "sparkles" },
                h(ui.Group, null, ...skills.map((skill) => h(ui.Row, {
                  key: skill.name,
                  title: skill.name,
                  trailing: skill.state === "on" ? ui.Value("On") : ui.Alert(skill.state === "waiting" ? "Waiting" : "Off"),
                }))))
            : h(ui.Stack, { gap: 2 },
                h(ui.SectionTitle, { title: "Skills it uses" }),
                h(ui.Group, null, ...skills.map((skill) => h(ui.Row, {
                  key: skill.name,
                  title: skill.name,
                  trailing: skill.state === "on" ? ui.Value("On") : ui.Alert(skill.state === "waiting" ? "Waiting" : "Off"),
                })))))
        : null,
      // Raw agent prompt stays tucked away behind an opt-in disclosure so the page stays clean and inviting.
      !compact && full?.instructions
        ? h(ui.Stack, { gap: 2 },
            h(ui.Group, null, h(ui.Row, {
              icon: h(ui.Glyph, { name: "file" }),
              title: isProject ? "Scope & agent instructions" : "Agent instructions",
              description: showPrompt ? "Showing full prompt" : "Collapsed by default — expand to inspect or verify the full prompt",
              trailing: h(ui.Button, { size: "sm", variant: "outline", onClick: () => setShowPrompt((v) => !v) }, showPrompt ? "Hide prompt" : "Show prompt"),
            })),
            showPrompt
              ? h(ui.ContextBox, { label: "Full prompt" }, ui.Paragraph(full.instructions))
              : null)
        : null);

    // Reviews always open in the production Core page. Only conversations
    // and reports need an embedded pane beside the job brief.
    if (activeThread) {
      return h(ui.Split, {
        label: `${job.name} workspace`,
        listHeader: header,
        list: briefContent,
        detail: (narrow) => h(JobThreadPane, {
          thread: activeThread,
          session,
          narrow,
          reviewsCount: jobRev.total,
          waitingReviews: waiting.length,
          onSwitchToReviews: jobRev.items.length > 0
            ? () => openReview(waiting[0] ?? jobRev.items[0])
            : null,
          onOpenInChannel: openChannel ? (t) => openChannelKeepJob({ channelId: t.channelId, messageId: t.messageId }) : null,
          onNewInChannel: openChannel ? (t) => openChannelKeepJob({ channelId: t.channelId }) : null,
          onClose: () => setActivePane({ kind: "closed" }),
        }),
        showing: true,
      });
    }

    if (activeReport) {
      return h(ui.Split, {
        label: `${job.name} workspace`,
        listHeader: header,
        list: briefContent,
        detail: (narrow) => h(JobReportPane, {
          report: activeReport,
          hasThread: Boolean(canEmbedThread && embeddable.length > 0),
          narrow,
          onSwitchToThread: () => {
            if (embeddable[0]) setActivePane({ kind: "thread", key: embeddable[0].key });
          },
          onOpenInReports: openTab ? () => openTab("reports", { businessId, params: { job: job.id, reportId: activeReport.id } }) : null,
          onOpenExternal: openExternal,
          onClose: () => setActivePane({ kind: "closed" }),
        }),
        showing: true,
      });
    }

    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: !compact }, briefContent));
  }

  // ---- New job --------------------------------------------------------------------
  function JobForm({ businessId, goalPath = null, initialKind = "project", initialThread = null, onDone, onCancel }) {
    useWorkStore(React, store);
    const goals = Array.isArray(store.goals(businessId).data?.goals) ? store.goals(businessId).data.goals : [];
    const [kind, setKind] = React.useState(initialKind === "recurring" ? "recurring" : "project");
    const [name, setName] = React.useState(initialThread?.title ? initialThread.title.slice(0, 120) : "");
    const [summary, setSummary] = React.useState("");
    const [instructions, setInstructions] = React.useState("");
    const [goal, setGoal] = React.useState(goalPath ?? "");
    const [cadence, setCadence] = React.useState("weekly");
    const [asks, setAsks] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");

    const save = async (event) => {
      event?.preventDefault?.();
      const problem = workJobFormError({ name, instructions });
      if (problem) { setError(problem); return; }
      setSaving(true);
      setError("");
      try {
        const job = await store.createJob(businessId, {
          kind,
          name,
          summary: kind === "project" ? summary : null,
          instructions,
          goalPaths: goal ? [goal] : [],
          schedule: kind === "recurring" ? workSchedule(cadence) : null,
          approval: asks ? "review" : "auto",
          sourceThreadUrl: initialThread?.url ?? null,
        });
        onDone?.(job);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't create the job."));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, { title: kind === "project" ? "New project job" : "New recurring job", navigation: back(onCancel, "Cancel") });
    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
          h(ui.Tabs, {
            variant: "segmented",
            label: "Job type",
            value: kind,
            items: [
              { value: "project", label: "Project (active work)" },
              { value: "recurring", label: "Recurring (scheduled)" },
            ],
            onChange: setKind,
          }),
          initialThread?.url
            ? h(ui.QuietLine, { glyph: "message" }, `Starts linked to ${initialThread.channelName ? `#${initialThread.channelName.replace(/^#/, "")}` : "the selected Buzz thread"}.`)
            : null,
          h(ui.TextField, { label: "Name", rows: 1, maxLength: 160, value: name, onChange: setName, autoFocus: true, disabled: saving, placeholder: kind === "project" ? "Black 4 plugin & Reviews UX" : "Weekly ads check" }),
          kind === "project"
            ? h(ui.TextField, { label: "Current brief", optional: true, rows: 2, maxLength: 2000, value: summary, onChange: setSummary, disabled: saving, placeholder: "One-line summary of what's happening and what done looks like." })
            : null,
          h(ui.TextField, {
            label: kind === "project" ? "Scope & goals" : "What the agent does each time",
            description: "Plain words are fine. Agents read your goals and Context too.",
            rows: 5,
            value: instructions,
            onChange: setInstructions,
            disabled: saving,
            placeholder: kind === "project"
              ? "Coordinate threads, decisions, and PRs for this initiative."
              : "Check Meta and Google ads pacing against budget and flag anything off by more than 10%.",
          }),
          h(ui.Group, null,
            h(ui.Row, { title: "Toward", description: "The durable goal this job works on.", trailing: h(ui.Pill, {
              label: "Goal", value: goal, placeholder: "No goal", disabled: saving, onChange: setGoal,
              options: [{ id: "", label: "No goal" }, ...goals.map((entry) => ({ id: entry.path, label: entry.title || entry.path }))],
            }) }),
            kind === "recurring"
              ? h(ui.Row, { title: "Runs", description: "At 9:00 your time.", trailing: h(ui.Pill, {
                  label: "How often", value: cadence, disabled: saving, onChange: setCadence,
                  options: WORK_CADENCES.map((entry) => ({ id: entry.id, label: entry.label })),
                }) })
              : null,
            kind === "recurring"
              ? h(ui.SwitchRow, { label: "Ask before acting", description: asks ? "Changes wait for your approval in Reviews." : "Approved changes go ahead and are still recorded in Reviews.", checked: asks, disabled: saving, onCheckedChange: setAsks })
              : null),
          error ? ui.ErrorLine(error) : null,
          h(ui.Actions, null,
            h(ui.Button, { variant: "prominent", loading: saving, onClick: save }, kind === "project" ? "Create project" : "Create job"),
            h(ui.Button, { variant: "outline", disabled: saving, onClick: onCancel }, "Cancel")))));
  }

  // ---- Skills -------------------------------------------------------------------
  function SkillsView({ businessId, openExternal }) {
    useWorkStore(React, store);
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
    const where = draft.channelName ? `#${String(draft.channelName).replace(/^#/, "")}` : "Buzz thread";
    const ranked = workRankForThread(workAllJobs(data), draft, search);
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
        setError(String(err?.message ?? err ?? "Black 4 couldn't link that thread."));
      } finally {
        setBusyId(null);
      }
    };
    const header = h(ui.PanelHeader, { title: linked ? "Thread linked" : "Link thread to a job", navigation: back(onCancel, "Close") });
    if (linked) {
      return h(ui.Subview, { header },
        h(ui.PanelBody, null,
          h(ui.EmptyState, {
            glyph: "check",
            title: `Linked to ${linked.name}`,
            description: `${draft.title || where} now shows under this job's threads.`,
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
      chips: [workIsProject(job) ? { label: "Project", tone: "blue" } : { label: "Recurring" }, job.threadCount ? { label: `${job.threadCount} thread${job.threadCount === 1 ? "" : "s"}` } : null].filter(Boolean),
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
          ? h(ui.EmptyState, { glyph: "search", title: "No matching jobs", description: "Start a project job from this thread instead.", frame: "none" })
          : null,
        h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: onNewProject }, "New project job from this thread"))));
  }

  function JobsView({ businessId, params = {}, session = null, compact = true, listCollapsed = false, openTab, openExternal, registerCommands }) {
    useWorkStore(React, store);
    useAgents();
    const currentConv = useActiveConversation();
    const businessReviews = useReviews(businessId);
    const isListVisit = params?.view === "list" && !params?.job;
    const remembered = isListVisit ? null : jobsReadRemembered(businessId);
    const hasParamFilter = Boolean(params?.type || params?.state);
    const [view, setView] = React.useState(params?.view === "skills" ? "skills" : "jobs");
    const [jobId, setJobId] = React.useState(isListVisit ? null : (compact ? (params?.job ?? null) : (params?.job ?? remembered?.jobId ?? null)));
    const [filter, setFilter] = React.useState(() => jobsFilterFrom(hasParamFilter ? params : remembered)); // { type: all|projects|recurring, state: any|attention|paused }
    const visibleJob = React.useRef(null);
    visibleJob.current = jobId;
    const filterRef = React.useRef(filter);
    filterRef.current = filter;
    const [goalFilter, setGoalFilter] = React.useState(params?.goal ?? null);
    const [search, setSearch] = React.useState("");
    const [threadPaneOpen, setThreadPaneOpen] = React.useState(false);
    const [forceShowList, setForceShowList] = React.useState(false);
    const prevListCollapsed = React.useRef(listCollapsed);
    React.useEffect(() => {
      if (prevListCollapsed.current !== listCollapsed) {
        prevListCollapsed.current = listCollapsed;
        if (threadPaneOpen) setForceShowList((v) => !v);
      }
    }, [listCollapsed, threadPaneOpen]);
    const [linkDraft, setLinkDraft] = React.useState(() => (params?.linkThread ? { url: params.linkThread, channelName: params.linkChannel ?? "", title: params.linkTitle ?? "" } : null));
    const [creating, setCreating] = React.useState(() => (params?.newJob ? { goalPath: params.newJob === "1" ? null : params.newJob } : null));

    const selectJob = React.useCallback((nextId) => {
      setJobId(nextId);
      setForceShowList(false);
      if (!nextId) setThreadPaneOpen(false);
      if (businessId && nextId) jobsWriteRemembered(businessId, { jobId: nextId, ...filterRef.current, filter: undefined });
    }, [businessId]);

    const selectFilter = (patch) => {
      const next = { ...filter, ...patch };
      setFilter(next);
      if (businessId) jobsWriteRemembered(businessId, { ...next, filter: undefined });
    };

    const routeParamsFor = React.useCallback((selectedId) => {
      const activeFilter = filterRef.current;
      return {
        ...(selectedId ? { job: selectedId } : { view: "list" }),
        ...(goalFilter ? { goal: goalFilter } : {}),
        ...(activeFilter.type !== "all" ? { type: activeFilter.type } : {}),
        ...(activeFilter.state !== "any" ? { state: activeFilter.state } : {}),
      };
    }, [goalFilter]);

    React.useEffect(() => { if (params?.linkThread) { setLinkDraft({ url: params.linkThread, channelName: params.linkChannel ?? "", title: params.linkTitle ?? "" }); setView("jobs"); setForceShowList(true); } }, [params?.linkThread, params?.linkChannel, params?.linkTitle]);
    React.useEffect(() => { if (params?.newJob) { setCreating({ goalPath: params.newJob === "1" ? null : params.newJob }); setJobId(null); } }, [params?.newJob]);
    React.useEffect(() => {
      if (params?.goal) {
        setGoalFilter(params.goal);
        if (!params?.type && !params?.state) setFilter(jobsFilterFrom(null));
        setSearch("");
        setView("jobs");
        setCreating(null);
        if (!params?.job) setJobId(null);
      }
    }, [params?.goal, params?.job, params?.type, params?.state]);
    React.useEffect(() => {
      if (params?.type || params?.state) setFilter(jobsFilterFrom(params));
    }, [params?.type, params?.state]);
    React.useEffect(() => {
      if (params?.job) { selectJob(params.job); setView("jobs"); setCreating(null); }
      else if (params?.view === "list") {
        setJobId(null);
        setThreadPaneOpen(false);
        setView("jobs");
        setCreating(null);
        if (!params?.goal) setGoalFilter(null);
        if (!params?.type && !params?.state) setFilter(jobsFilterFrom(null));
      }
    }, [params?.job, params?.view, params?.goal, params?.type, params?.state, selectJob]);
    React.useEffect(() => { if (params?.view === "skills") { setView("skills"); setCreating(null); } }, [params?.view]);
    React.useEffect(() => {
      if (!businessId) return;
      void store.loadGoals(businessId).catch(() => {});
      void store.loadSkills(businessId).catch(() => {});
    }, [businessId]);
    React.useEffect(() => {
      if (typeof registerCommands !== "function") return undefined;
      registerCommands({
        getParams: () => view === "skills" ? { view } : routeParamsFor(visibleJob.current),
        create: () => { setCreating({ goalPath: null }); setView("jobs"); },
        openSkills: () => { setCreating(null); setView("skills"); },
        showJobs: () => { setCreating(null); setView("jobs"); setForceShowList(true); },
      });
      return () => registerCommands(null);
    }, [registerCommands, view, routeParamsFor]);

    // Query only the selected business and only when opening Jobs from a
    // thread. Summaries carry a count, but only the detail has all roots.
    const candidates = businessId ? store.goals(businessId).data : null;
    React.useEffect(() => {
      if (!compact || jobId || !currentConv?.rootId || !candidates || view !== "jobs") return;
      let live = true;
      const pending = workAllJobs(candidates).filter(j => j.threadCount > 0);
      async function readLinkedJobs() {
        while (live && pending.length) {
          const job = pending.shift();
          await store.loadJob(businessId, job.id).catch(() => null);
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
    const data = state.data;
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
    const scopedJobs = workAllJobs(data).filter(matchesGoal);
    const counts = jobsFilterCounts(scopedJobs, filter.type);
    // The same choices in every business, a goal's jobs included.
    const filters = [
      h(ui.Tabs, {
        key: "type",
        variant: "segmented",
        label: "Type of job",
        value: filter.type,
        items: [
          { value: "all", label: `All (${counts.all})` },
          { value: "projects", label: `Projects (${counts.projects})` },
          { value: "recurring", label: `Recurring (${counts.recurring})` },
        ],
        onChange: (type) => selectFilter({ type }),
      }),
      h(ui.FilterPills, {
        key: "state",
        label: "Status",
        value: filter.state,
        items: [
          { value: "any", label: "Any status" },
          { value: "attention", label: `Needs attention (${counts.attention})` },
          { value: "paused", label: `Paused (${counts.paused})` },
        ],
        onChange: (state) => selectFilter({ state: state === filter.state ? "any" : state }),
      }),
    ];
    const noMatch = (query) => {
      const kind = filter.type === "projects" ? "projects" : filter.type === "recurring" ? "recurring jobs" : "jobs";
      const filtered = filter.type !== "all" || filter.state !== "any";
      return h(ui.EmptyState, {
        glyph: query || filter.state !== "attention" ? "search" : "check",
        title: query ? "No matching jobs" : filter.state === "attention" ? (filter.type === "all" ? "Nothing needs attention" : `No ${kind} need attention`)
          : filter.state === "paused" ? `No paused ${kind}` : `No ${kind} yet`,
        description: query ? `Nothing${filtered ? " with these filters" : ""} matched "${query}".` : filter.state === "any" ? groupHint(filter.type) : undefined,
        frame: "none",
        action: filtered ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => selectFilter({ type: "all", state: "any" }) }, "Show all jobs") : undefined,
      });
    };
    const groupHint = (key) => (
      key === "projects"
        ? "One-time work with a finish line."
        : key === "recurring"
          ? "Work that repeats on a schedule."
          : undefined
    );
    const goalFilterBanner = goalFilter
      ? h(ui.Notice, { title: `Goal: ${activeGoal?.title || goalFilter}` },
          h(ui.Actions, null,
            openTab && activeGoal
              ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openTab("home", { params: { goal: activeGoal.id || activeGoal.path } }) }, "Back to goal")
              : null,
            h(ui.Button, { size: "sm", variant: "outline", onClick: () => setGoalFilter(null) }, "Show all jobs")))
      : null;

    // Compact side-panel mode: clean single-column drill-in (also used when pinned beside a Buzz channel).
    if (compact) {
      if (creating) {
        return h(JobForm, {
          businessId,
          goalPath: creating.goalPath,
          initialKind: creating.kind ?? "project",
          initialThread: creating.thread ?? null,
          onCancel: () => setCreating(null),
          onDone: (job) => { setCreating(null); setLinkDraft(null); if (job?.id) selectJob(job.id); },
        });
      }
      if (linkDraft?.url && !jobId) {
        return h(LinkThreadPicker, {
          businessId, draft: linkDraft, data, session,
          onCancel: () => setLinkDraft(null),
          onOpenJob: (id) => { setLinkDraft(null); setView("jobs"); selectJob(id); },
          onNewProject: () => setCreating({ goalPath: null, kind: "project", thread: linkDraft }),
        });
      }
      if (jobId && view === "jobs") {
        return h(JobDetail, {
          businessId, jobId, session, compact: true, openTab, openExternal,
          linkDraft, onClearLinkDraft: () => setLinkDraft(null),
          onBack: () => {
            selectJob(null);
            keepPanel?.(panelUrlFor({ tab: "jobs", businessId, params: routeParamsFor(null) }));
          }, onSkills: () => { selectJob(null); setView("skills"); },
        });
      }
      if (view === "skills") {
        const header = h(ui.PanelHeader, { title: "Skills", navigation: back(() => setView("jobs")) });
        return h(ui.Subview, { header }, h(ui.PanelBody, null, h(SkillsView, { businessId, openExternal })));
      }
      const cq = search.trim().toLowerCase();
      let groups = (data ? workJobListGroups(data, filter.type) : [])
        .map((group) => ({
          ...group,
          jobs: group.jobs.filter((job) => matchesGoal(job) && jobsInState(job, filter.state) && (!cq || `${job.name ?? ""} ${job.summary ?? ""} ${workResolveChannel(job, session)?.label ?? ""}`.toLowerCase().includes(cq))),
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
        if (related.size) groups.unshift({ key: "related", label: "Linked to this thread", jobs: [...related.values()] });
      }
      return h(ui.PanelBody, null,
        state.data && state.error ? staleLine(() => void store.loadGoals(businessId, { force: true }).catch(() => {})) : null,
        goalFilterBanner,
        counts.all > 0
          ? h(ui.Stack, { gap: 2 },
              counts.all > 4 ? h(ui.SearchField, { width: "100%", label: "Search jobs", placeholder: "Search jobs or channels", value: search, onChange: setSearch }) : null,
              ...filters)
          : null,
        !data && state.loading ? h(ui.Skeleton, { layout: "list" })
          : !data && state.error ? h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) })
          : !counts.all
            ? h(ui.EmptyState, {
                glyph: "clock",
                title: "No jobs yet",
                description: "Create a project for active multi-thread work, or a recurring job on a schedule.",
                frame: "none",
                action: h(ui.Button, { variant: "prominent", onClick: () => setCreating({ goalPath: null }) }, "New job"),
              })
            : !groups.length
              ? noMatch(search.trim())
              : h(ui.Stack, { gap: 4 },
                  ...groups.map((group) => h(ui.ListGroup, {
                    key: group.key,
                    label: group.label,
                    description: groupHint(group.key),
                    hint: groupHint(group.key),
                    count: group.jobs.length,
                    tone: group.jobs.some(workNeedsAttention) ? "attention" : undefined,
                  }, ...group.jobs.map((job) => jobRow(job, (picked) => {
                    selectJob(picked.id);
                    keepPanel?.(panelUrlFor({ tab: "jobs", businessId, params: routeParamsFor(picked.id) }));
                  }, false, session, businessReviews, data, { compact: true }))))));
    }

    // Full-screen workspace mode: Projects & Recurring cleanly separated, Goal labels on rows,
    // no dangling Skill folders row, and live embedded Buzz thread split beside the Job brief.
    const q = search.trim().toLowerCase();
    const rawGroups = data ? workJobListGroups(data, filter.type) : [];
    const groups = rawGroups
      .map((group) => ({
        ...group,
        jobs: group.jobs.filter((job) => {
          if (!matchesGoal(job) || !jobsInState(job, filter.state)) return false;
          if (!q) return true;
          const goalText = workGoalLabelsForJob(data, job).map((g) => g.title).join(" ");
          const hay = `${job.name ?? ""} ${job.summary ?? ""} ${job.lastResult?.agent ?? ""} ${job.assigneeName ?? ""} ${goalText} ${workResolveChannel(job, session)?.label ?? ""}`.toLowerCase();
          return hay.includes(q);
        }),
      }))
      .filter((group) => group.jobs.length > 0);

    const effectiveJobId = jobId && (params?.job === jobId || !data || workFindJob(data, jobId)) ? jobId : null;
    visibleJob.current = effectiveJobId;

    const listHeader = h(ui.Stack, { gap: 2 },
      goalFilterBanner,
      linkDraft?.url
        ? h(ui.Notice, { title: "Pick a job to link this thread to" },
            ui.Line(linkDraft.title || linkDraft.url),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "prominent", onClick: () => setCreating({ goalPath: null, kind: "project", thread: linkDraft }) }, "New project job"),
              h(ui.Button, { size: "sm", variant: "outline", onClick: () => setLinkDraft(null) }, "Cancel")))
        : null,
      counts.all > 4
        ? h(ui.SearchField, { width: "100%", label: "Search jobs", placeholder: "Search jobs, projects, or goals…", value: search, onChange: setSearch })
        : null,
      ...(counts.all > 0 ? filters : []));

    let listNode;
    if (!data && state.loading) listNode = h(ui.Skeleton, { layout: "list" });
    else if (!data && state.error) listNode = h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) });
    else if (!counts.all) {
      listNode = h(ui.EmptyState, {
        glyph: "clock",
        title: "No jobs yet",
        description: "Create a project for active multi-thread work, or a recurring job on a schedule.",
        frame: "none",
        action: h(ui.Button, { variant: "prominent", onClick: () => setCreating({ goalPath: null }) }, "New job"),
      });
    } else if (!groups.length) {
      listNode = noMatch(search.trim());
    } else {
      listNode = h(ui.Stack, { gap: 4 },
        ...groups.map((group) => h(ui.ListGroup, {
          key: group.key,
          label: group.label,
          description: groupHint(group.key),
          hint: groupHint(group.key),
          count: group.jobs.length,
          tone: group.jobs.some(workNeedsAttention) ? "attention" : undefined,
        }, ...group.jobs.map((job) => jobRow(
          job,
          (picked) => { setCreating(null); setView("jobs"); selectJob(picked.id); },
          view === "jobs" && !creating && job.id === effectiveJobId,
          session,
          businessReviews,
          data,
        )))));
    }

    // Auto-collapse the outer Jobs list when an embedded Buzz thread is open so the
    // Job Brief + Live Thread split uses 100% of the screen cleanly.
    const autoCollapseForThread = Boolean(view === "jobs" && !creating && !linkDraft && effectiveJobId && threadPaneOpen && !forceShowList);
    const effectiveListCollapsed = Boolean(listCollapsed || autoCollapseForThread);

    const detailNode = (narrow) => {
      if (creating) {
        return h(JobForm, {
          businessId,
          goalPath: creating.goalPath,
          initialKind: creating.kind ?? "project",
          initialThread: creating.thread ?? linkDraft,
          onCancel: () => setCreating(null),
          onDone: (job) => { setCreating(null); setLinkDraft(null); setView("jobs"); if (job?.id) selectJob(job.id); },
        });
      }
      if (view === "skills") {
        const header = h(ui.PanelHeader, { title: "Skills", navigation: narrow ? back(() => setView("jobs")) : undefined });
        return h(ui.Subview, { header }, h(ui.PanelBody, { narrow: true }, h(SkillsView, { businessId, openExternal })));
      }
      if (effectiveJobId) {
        return h(JobDetail, {
          businessId,
          jobId: effectiveJobId,
          session,
          compact: false,
          listHidden: effectiveListCollapsed,
          onShowList: () => setForceShowList(true),
          onThreadPaneChange: setThreadPaneOpen,
          linkDraft,
          onClearLinkDraft: () => setLinkDraft(null),
          openTab,
          openExternal,
          onBack: narrow ? () => selectJob(null) : undefined,
          onSkills: () => { setCreating(null); setView("skills"); },
        });
      }
      return h(ui.PanelBody, { narrow: true },
        h(ui.EmptyState, {
          glyph: "clock",
          title: "Choose a job",
          description: counts.all > 0
            ? "Pick a project or recurring job on the left to see its brief, live threads, reviews, and runs."
            : "Create a project for active multi-thread work, or a recurring job on a schedule.",
          frame: "none",
          action: h(ui.Button, { variant: counts.all > 0 ? "outline" : "prominent", onClick: () => setCreating({ goalPath: null }) }, "New job"),
        }));
    };

    return h(ui.Split, {
      label: "Black 4 jobs",
      listHeader: counts.all > 0 || goalFilterBanner || linkDraft?.url ? listHeader : undefined,
      list: h(ui.Stack, { gap: 4 },
        state.data && state.error ? staleLine(() => void store.loadGoals(businessId, { force: true }).catch(() => {})) : null,
        listNode),
      detail: detailNode,
      showing: Boolean(creating || view === "skills" || effectiveJobId),
      collapsed: effectiveListCollapsed,
    });
  }

  // ---- A Black 4 job or goal link in a conversation -----------------------------------
  function WorkLinkCard({ url, onOpen }) {
    useWorkStore(React, store);
    const matched = workMatchUrl(url);
    const businessId = matched?.businessId ?? null;
    React.useEffect(() => { if (businessId) void store.loadGoals(businessId).catch(() => {}); }, [businessId]);
    if (!matched) return null;
    const state = store.goals(businessId);
    const data = state.data;
    let title = matched.tab === "jobs" ? "Black 4 jobs" : "Black 4 goals";
    let subtitle = "Open in the Black 4 panel";
    if (matched.params?.job) {
      const job = workFindJob(data, matched.params.job);
      if (job) { title = job.name; subtitle = `${workHealth(job).word} · ${jobsListSubtitle(job, now())}`; }
    } else if (matched.params?.goal) {
      const goal = workFindGoal(data, matched.params.goal);
      if (goal) { title = goal.title || goal.path; subtitle = [goal.description, workGoalSummary(goal)].filter(Boolean).join(" · "); }
    } else if (matched.params?.view === "skills") {
      title = "Skills";
      subtitle = "Which skill folders this business's agents get";
    }
    return h(ui.MessageCard, { label: "Black 4" },
      h(ui.MessageRow, {
        title,
        subtitle,
        loading: Boolean(state.loading && !data),
        onOpen,
        openLabel: "Open in side panel",
      }));
  }

  return { JobsView, JobDetail, SkillsView, JobForm, WorkLinkCard };
}
