// ---- Black 4 Home & Jobs: pure model for goals, jobs and skills --------------
// Zero React, zero network. Shared by the Home tab (src/home) and the Jobs & Skills tab (src/jobs).
// Reads Platform Control's get_goals_and_jobs and get_business_skills answers as they are.

const WORK_ORIGIN = "https://app.black4.ai";

const WORK_HEALTH = Object.freeze({
  on_time: Object.freeze({ word: "On time", tone: "ok", rank: 4 }),
  running: Object.freeze({ word: "Running", tone: "working", rank: 3 }),
  late: Object.freeze({ word: "Running late", tone: "warning", rank: 1 }),
  failing: Object.freeze({ word: "Not working", tone: "down", rank: 0 }),
  blocked: Object.freeze({ word: "Stuck", tone: "warning", rank: 0 }),
  paused: Object.freeze({ word: "Paused", tone: "stopped", rank: 5 }),
  done: Object.freeze({ word: "Done", tone: "stopped", rank: 6 }),
  not_doing: Object.freeze({ word: "Not doing", tone: "stopped", rank: 6 }),
  joined: Object.freeze({ word: "Joined", tone: "stopped", rank: 6 }),
  idea: Object.freeze({ word: "Idea", tone: "stopped", rank: 7 }),
  never_run: Object.freeze({ word: "Not run yet", tone: "unknown", rank: 2 }),
});

const WORK_PROJECT_ACTIVE = Object.freeze({ word: "Active", tone: "working", rank: 2 });

const WORK_UPDATE_LABELS = Object.freeze({
  moving: "Progress",
  decision: "Decision",
  shipped: "Finished",
  question: "Question",
  blocker: "Problem",
  note: "Update",
});

const WORK_UPDATE_TONES = Object.freeze({
  moving: "blue",
  decision: "green",
  shipped: "good",
  question: "amber",
  blocker: "amber",
  note: undefined,
});

const WORK_LINK_STATUS_TONES = Object.freeze({
  merged: "good",
  shipped: "good",
  open: "blue",
  draft: "amber",
  closed: undefined,
});

function workIsProject(job) {
  return job?.kind === "project";
}

const WORK_RESULT = Object.freeze({
  running: "Running now", skipped: "Skipped", done: "Completed", succeeded: "Completed",
  no_action: "Nothing needed", partial: "Partly completed", failed: "Failed",
  stopped: "Stopped", expired: "Timed out", unknown: "Result unknown",
});

const WORK_SKIP = Object.freeze({
  paused: "the job is paused",
  customer_inactive: "the business is inactive",
  skills_off: "a skill it needs is off",
  unknown: "its skills couldn't be read",
  other: "",
});

function workHealth(job) {
  if (job?.status === "idea") return WORK_HEALTH.idea;
  if (job?.status === "done" && job?.ending === "not_doing") return WORK_HEALTH.not_doing;
  if (job?.status === "done" && job?.ending === "joined") return WORK_HEALTH.joined;
  if (workIsProject(job) && (job?.status === "active" || (!job?.status && job?.health === "on_time"))) {
    return WORK_PROJECT_ACTIVE;
  }
  return WORK_HEALTH[job?.health] ?? WORK_HEALTH.never_run;
}

/** The goals and jobs of a business with every goal's jobs in place. Black 4 may write each job once and let the goals
 * name it by id, so a job that serves three goals isn't sent three times. An answer with the jobs in place stays as it is. */
function workGoalsWhole(data) {
  if (!Array.isArray(data?.jobs)) return data;
  const { jobs, unlinkedJobIds, ...rest } = data, byId = new Map(jobs.filter((job) => job?.id).map((job) => [job.id, job]));
  const named = (ids) => (Array.isArray(ids) ? ids : []).map((id) => byId.get(id)).filter(Boolean);
  return { ...rest, goals: (Array.isArray(rest.goals) ? rest.goals : []).map(({ jobIds, ...goal }) => ({ ...goal, jobs: goal.jobs ?? named(jobIds) })), unlinkedJobs: rest.unlinkedJobs ?? named(unlinkedJobIds) };
}

/** Every job covering the business once, goal jobs first (a job can serve several goals). */
function workAllJobs(answer) {
  const seen = new Map(), data = workGoalsWhole(answer);
  for (const goal of Array.isArray(data?.goals) ? data.goals : []) {
    for (const job of Array.isArray(goal?.jobs) ? goal.jobs : []) if (job?.id && !seen.has(job.id)) seen.set(job.id, job);
  }
  for (const job of Array.isArray(data?.unlinkedJobs) ? data.unlinkedJobs : []) if (job?.id && !seen.has(job.id)) seen.set(job.id, job);
  return [...seen.values()];
}

/** Jobs for linking a Buzz thread: the likeliest first. Active project jobs whose
 * name, brief, latest update or threads share words with the thread's title or
 * channel rank as likely; a search narrows both lists. Done jobs stay out. */
function workRankForThread(jobs, draft = {}, search = "") {
  const words = (text) => new Set(String(text ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3));
  const want = words(`${draft.title ?? ""} ${draft.channelName ?? ""}`);
  const q = String(search ?? "").trim().toLowerCase();
  const open = (Array.isArray(jobs) ? jobs : []).filter((job) => job?.id && job.status !== "done"
    && (!q || [job.name, job.summary, job.latestUpdate?.body].filter(Boolean).join(" ").toLowerCase().includes(q)));
  const scored = open.map((job) => {
    const have = words([job.name, job.summary, job.latestUpdate?.body].filter(Boolean).join(" "));
    let score = 0;
    for (const w of want) if (have.has(w)) score += 1;
    if (workIsProject(job)) score += 0.5;
    return { job, score };
  }).sort((a, b) => b.score - a.score || String(a.job.name).localeCompare(String(b.job.name)));
  const likely = scored.filter((entry) => q ? true : entry.score >= 1 || (workIsProject(entry.job) && entry.score > 0)).slice(0, q ? 50 : 5).map((entry) => entry.job);
  const rest = q ? [] : scored.map((entry) => entry.job).filter((job) => !likely.includes(job));
  return { likely, rest };
}

function workFindJob(data, jobId) {
  return workAllJobs(data).find((job) => job.id === jobId) ?? null;
}

function workFindGoal(data, ref) {
  if (!ref) return null;
  const goals = Array.isArray(data?.goals) ? data.goals : [];
  return goals.find((goal) => goal.id === ref || goal.path === ref) ?? null;
}

/** A job is missing skills when one it needs is off or waits on a connection. */
function workMissingSkills(job) {
  return (Array.isArray(job?.skills) ? job.skills : []).filter((skill) => skill?.state && skill.state !== "on");
}

/** What a job is held up on: the person its saved next step waits on, or its newest update when an agent asked
 * something or hit a problem. Whichever was said last wins, so a newer next step that waits on nobody clears an old
 * question. Null when the job is paused or done.
 * Black 4 can't read the conversation itself, so a wait nobody saved isn't known here. */
function workHeldUpOn(job) {
  if (["paused", "done", "idea"].includes(job?.status)) return null;
  const latest = job?.latestUpdate, step = job?.nextStep;
  const asked = latest?.body && ["question", "blocker"].includes(latest.kind) && !latest.resolvedAt ? latest : null;
  if (!step?.text || (asked && Date.parse(asked.createdAt) > Date.parse(step.at))) return asked;
  return step.waitingOn ? { kind: "waiting", who: step.waitingOn, body: step.text, threadUrl: step.threadUrl, createdAt: step.at } : null;
}

/** How a hold reads in a few words: who it waits on when that was saved. */
const workHeldUpLabel = (held) => held.kind === "waiting" ? `Waiting on ${held.who}` : held.kind === "question" ? "Waiting for a reply" : "Stuck";

// Any server-reported reason the agent can't run this job while it's active (e.g. "Needs an agent", "Needs Black 4's OK").
function workAgentNeed(job) {
  if (["paused", "done", "idea"].includes(job?.status)) return null;
  const text = typeof job?.agent?.needs === "string" ? job.agent.needs.trim() : "";
  return text || null;
}

// The summary names the current agent. A previous run says nothing about who has it now.
function workMissingAgent(job) {
  return workAgentNeed(job) === "Needs an agent";
}

function workNeedsAttention(job) {
  if (job?.status === "idea") return false;
  if (workAgentNeed(job)) return true;
  return job?.waitingReviews > 0 || Boolean(workHeldUpOn(job)) || job?.health === "late" || job?.health === "failing" || job?.health === "blocked" || job?.status === "blocked" || workMissingSkills(job).length > 0;
}

function workCounts(data) {
  const jobs = workAllJobs(data);
  const count = (health) => jobs.filter((job) => job.health === health).length;
  const projects = jobs.filter(workIsProject).length;
  const recurring = jobs.length - projects;
  return {
    goals: Array.isArray(data?.goals) ? data.goals.length : 0,
    jobs: jobs.length,
    projects,
    recurring,
    healthy: count("on_time") + count("running"),
    late: count("late"),
    failing: count("failing"),
    blocked: count("blocked"),
    paused: count("paused"),
    done: count("done"),
    neverRun: count("never_run"),
    attention: jobs.filter(workNeedsAttention).length,
    goalsWithoutJobs: Array.isArray(data?.gaps?.goalsWithoutJobs) ? data.gaps.goalsWithoutJobs.length : 0,
  };
}

/** "3 hours ago" style ages; null when the time can't be read. */
function workAgo(at, now = Date.now()) {
  const ms = typeof at === "number" ? at : Date.parse(at ?? "");
  if (!Number.isFinite(ms)) return null;
  const seconds = Math.max(0, Math.round((now - ms) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "1 minute ago" : `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  const days = Math.round(hours / 24);
  if (days < 60) return days === 1 ? "1 day ago" : `${days} days ago`;
  return `${Math.round(days / 30)} months ago`;
}

/** One plain line for a job's latest result for this business. */
/** Nothing to look at: working as it should, or at rest because someone said so. */
function workQuietHealth(job) {
  return !workNeedsAttention(job) && !["never_run", "late", "failing", "blocked"].includes(job?.health) && !["paused", "done"].includes(job?.status);
}

function workResultText(job, now = Date.now()) {
  if (workIsProject(job)) {
    const latest = job?.latestUpdate;
    if (latest?.body) {
      const prefix = WORK_UPDATE_LABELS[latest.kind] ?? "Update";
      const ago = workAgo(latest.createdAt, now);
      return `${prefix}: ${latest.body}${ago ? ` · ${ago}` : ""}`;
    }
    if (job?.summary) return job.summary;
    const threads = Number(job?.threadCount ?? 0);
    const links = Number(job?.linkCount ?? 0);
    const bits = [
      threads > 0 ? `${threads} thread${threads === 1 ? "" : "s"}` : null,
      links > 0 ? `${links} link${links === 1 ? "" : "s"}` : null,
    ].filter(Boolean);
    if (bits.length) return bits.join(" · ");
    if (job?.status === "done") {
      if (job?.ending === "not_doing") return "Not doing";
      if (job?.ending === "joined") return "Joined another job";
      return "Done";
    }
    return job?.status === "blocked" ? "Stuck. Needs a person." : "No updates yet";
  }
  const last = job?.lastResult;
  if (!last) return job?.health === "never_run" ? "Hasn’t run yet" : "Open it to see past runs";
  // The time on a summary is when the run started, so "ran" is all it can say.
  const ago = workAgo(last.finishedAt ?? last.at, now);
  const ran = (word) => [word, ago].filter(Boolean).join(" ");
  if (last.state === "running") return ago ? `Running now, started ${ago}` : "Running now";
  if (last.state === "skipped") return last.skipReason && WORK_SKIP[last.skipReason] ? `Skipped last time: ${WORK_SKIP[last.skipReason]}` : ran("Skipped");
  if (["failed", "expired"].includes(last.state)) return ran("Last run failed");
  if (last.state === "partial") return ran("Partly finished");
  if (last.state === "stopped") return ran("Stopped");
  if (last.state === "unknown") return ago ? `Started ${ago}, result not known` : "Result not known";
  return ran("Ran");
}

/** The goals and the jobs toward each, plus jobs serving no goal, filtered for a list. */
function workSections(data, filter = "all") {
  const keep = (job) => filter === "attention" ? workNeedsAttention(job)
    : filter === "paused" ? job.status === "paused"
    : filter === "projects" ? workIsProject(job)
    : filter === "recurring" ? !workIsProject(job)
    : true;
  const byHealth = (a, b) => (workHealth(a).rank - workHealth(b).rank) || String(a.name).localeCompare(String(b.name));
  const sections = [];
  for (const goal of Array.isArray(data?.goals) ? data.goals : []) {
    const jobs = (Array.isArray(goal.jobs) ? goal.jobs : []).filter(keep).sort(byHealth);
    if (jobs.length || filter === "all") sections.push({ key: `goal:${goal.id}`, label: goal.title || goal.path, goal, jobs });
  }
  const unlinked = (Array.isArray(data?.unlinkedJobs) ? data.unlinkedJobs : []).filter(keep).sort(byHealth);
  if (unlinked.length) sections.push({ key: "unlinked", label: "Not toward a goal", goal: null, jobs: unlinked });
  return sections;
}

/** What needs a person, most urgent first: failing, late, missing skills, then goals with no job. */
function workAttention(data) {
  const items = [];
  const jobs = workAllJobs(data);
  for (const health of ["failing", "late"]) {
    for (const job of jobs.filter((entry) => entry.health === health)) {
      items.push({ key: `job:${job.id}`, kind: "job", jobId: job.id, title: job.name, detail: workResultText(job), tone: workHealth(job).tone, label: workHealth(job).word });
    }
  }
  for (const job of jobs.filter((entry) => entry.health !== "failing" && entry.health !== "late")) {
    const missing = workMissingSkills(job);
    if (!missing.length) continue;
    const names = missing.map((skill) => skill.name).slice(0, 3).join(", ");
    items.push({ key: `skills:${job.id}`, kind: "skills", jobId: job.id, title: job.name, detail: `Needs ${names}`, tone: "warning", label: "Skills off" });
  }
  const goals = Array.isArray(data?.goals) ? data.goals : [];
  for (const path of Array.isArray(data?.gaps?.goalsWithoutJobs) ? data.gaps.goalsWithoutJobs : []) {
    const goal = goals.find((entry) => entry.path === path);
    items.push({ key: `goal:${path}`, kind: "goal", goalPath: path, title: goal?.title || path, detail: "No job works toward this goal yet", tone: "unknown", label: "No job" });
  }
  return items;
}

/** A goal's job health in a few words ("2 on-demand · 3 on time · 1 late"). */
function workGoalSummary(goal) {
  const jobs = Array.isArray(goal?.jobs) ? goal.jobs : [];
  const atWork = jobs.filter((job) => !["paused", "done"].includes(job.status)).length;
  const attention = jobs.filter(workNeedsAttention).length;
  if (!jobs.length) return "No jobs yet";
  if (!atWork) return jobs.every((job) => job.status === "done") ? "Jobs finished" : "Jobs paused";
  const working = `${atWork} job${atWork === 1 ? "" : "s"} working on it`;
  return attention ? `${working} · ${attention} need${attention === 1 ? "s" : ""} attention` : working;
}

function workGoalTone(goal) {
  const jobs = Array.isArray(goal?.jobs) ? goal.jobs : [];
  if (!jobs.length) return "unknown";
  if (jobs.some((job) => job.health === "failing")) return "down";
  if (jobs.some((job) => job.health === "blocked" || job.status === "blocked" || job.health === "late")) return "warning";
  if (jobs.every((job) => job.health === "paused" || job.status === "done")) return "stopped";
  return "ok";
}

/** A goal is written in one box. Its first line (or first sentence) is its name and the rest says how it's going to be
 * measured, the two things save_goal keeps. Words too long for the measure go along whole, as the goal's details. */
function workGoalFromText(text) {
  const all = String(text ?? "").trim(), line = all.split(/\n/, 1)[0].trim();
  const sentence = all.includes("\n") || line.length <= 80 ? null : /^(.{8,199}?[^\s.!?])[.!?]\s+(?=\S)/.exec(line);
  let goal = sentence ? sentence[1] : line, rest = all.slice(sentence ? sentence[0].length : line.length).trim();
  if (goal.length > 200) { rest = all; goal = `${goal.slice(0, 198).replace(/\s+\S*$/, "")}…`; }
  const measure = rest || goal;
  return measure.length > 500 ? { goal, measure: `${measure.slice(0, 498).replace(/\s+\S*$/, "")}…`, details: all } : { goal, measure };
}

/** What a goal says beyond its name. A goal written in one line keeps that line as its measure too: it isn't said twice. */
function workGoalMore(goal) {
  const more = String(goal?.description ?? "").trim();
  return more === String(goal?.title ?? "").trim() ? "" : more;
}

/** The goal as its one box holds it. */
const workGoalText = (goal) => [goal?.title, workGoalMore(goal)].filter(Boolean).join("\n\n");

/** The form's own checks before save_goal (Platform Control checks again). `goal`: the saved goal being changed. */
function workGoalFormError(text, goal = null) {
  if (!String(text ?? "").trim()) return "Write the goal first, like Grow online sales to $51,000 a month.";
  // A change keeps the goal's own document as it is, so there is nowhere to put words past its limit.
  if (goal && workGoalFromText(text).details) return "Keep it under 500 characters. Put the rest in the goal's document in Context.";
  return "";
}

/** How often a new job runs, as Platform Control's schedule (09:00 in the viewer's time zone). */
const WORK_CADENCES = Object.freeze([
  Object.freeze({ id: "daily", label: "Every day" }),
  Object.freeze({ id: "weekdays", label: "Weekdays" }),
  Object.freeze({ id: "weekly", label: "Every Monday" }),
  Object.freeze({ id: "none", label: "Only when asked" }),
]);

function workSchedule(cadence, timezone) {
  const zone = timezone || (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } })();
  const at = { times: ["09:00"], ...(zone ? { timezone: zone } : {}) };
  if (cadence === "daily") return at;
  if (cadence === "weekdays") return { ...at, days: [1, 2, 3, 4, 5] };
  if (cadence === "weekly") return { ...at, days: [1] };
  return null;
}

/** The new-job form's own checks before create_standing_work (Platform Control checks again). */
function workJobFormError({ name, instructions } = {}) {
  if (!String(name ?? "").trim()) return "Name the job, like Weekly ads check.";
  if (String(name).trim().length > 160) return "Keep the name under 160 characters.";
  if (!String(instructions ?? "").trim()) return "Say what needs to get done, in a sentence or two.";
  return "";
}

/** Skill folders as switches: what's on, and why a switch can't move. */
function workSkillFolders(skillsData) {
  const canChange = skillsData?.canChange === true;
  const skills = Array.isArray(skillsData?.skills) ? skillsData.skills : [];
  return (Array.isArray(skillsData?.folders) ? skillsData.folders : []).map((folder) => {
    const own = skills.filter((skill) => skill.folder === folder.name);
    const waitingOn = Array.isArray(folder.waitingOn) ? folder.waitingOn : [];
    const required = folder.customerRequired === true && folder.on === true;
    const locked = !canChange || required;
    const lockedReason = !canChange ? "You can't change skills for this business." : required ? "Always on for every business." : "";
    const count = Array.isArray(folder.skills) ? folder.skills.length : own.length;
    const description = [
      `${count} skill${count === 1 ? "" : "s"}`,
      waitingOn.length ? `waiting on ${waitingOn.slice(0, 3).join(", ")}` : "",
      lockedReason,
    ].filter(Boolean).join(" · ");
    return { name: folder.name, on: folder.on === true, locked, required, description, waitingOn, skills: own };
  });
}

/** Platform Control web addresses the panel hands deeper work to. */
function workWebUrl(businessId, { area, jobId, goalId, skills = false } = {}) {
  if (!businessId) return WORK_ORIGIN;
  const base = `${WORK_ORIGIN}/businesses/${encodeURIComponent(businessId)}`;
  if (skills) return `${base}/skills`;
  if (jobId) return `${base}?zoom=jobs&item=${encodeURIComponent(`job:${jobId}`)}`;
  if (goalId) return `${base}?zoom=work&item=${encodeURIComponent(`goal:${goalId}`)}`;
  if (area) return `${base}?zoom=${encodeURIComponent(area)}`;
  return base;
}

/** Platform Control addresses that open a panel tab: Home's goals area and its Jobs / Skills / Activity pages. */
function workMatchUrl(url) {
  let parsed;
  try { parsed = new URL(String(url ?? "")); } catch { return null; }
  if (parsed.origin !== WORK_ORIGIN) return null;
  const path = parsed.pathname.replace(/\/+$/, "");
  const queryBiz = () => {
    const raw = (parsed.searchParams.get("businessId") ?? parsed.searchParams.get("business") ?? "").trim();
    return raw && !raw.includes("/") ? raw : null;
  };
  const standing = /^\/standing-work(?:\/([^/]+))?$/.exec(path);
  if (standing) {
    const businessId = queryBiz();
    if (!businessId) return null;
    if (!standing[1]) return { tab: "jobs", businessId, params: { view: "list" } };
    let job;
    try { job = decodeURIComponent(standing[1]); } catch { return null; }
    return job ? { tab: "jobs", businessId, params: { job } } : null;
  }
  if (path === "/agent-activity") {
    const businessId = queryBiz();
    return businessId ? { tab: "jobs", businessId, params: { view: "activity" } } : null;
  }
  const business = /^\/businesses\/([^/]+)(\/skills|\/roadmap)?$/.exec(path);
  if (!business) return null;
  let businessId;
  try { businessId = decodeURIComponent(business[1]); } catch { return null; }
  if (business[2] === "/skills") return { tab: "jobs", businessId, params: { view: "skills" } };
  if (business[2] === "/roadmap") return { tab: "jobs", businessId, params: { view: "list" } };
  const zoom = parsed.searchParams.get("zoom");
  const item = parsed.searchParams.get("item") ?? "";
  if (zoom === "jobs") return { tab: "jobs", businessId, params: item.startsWith("job:") ? { job: item.slice(4) } : { view: "list" } };
  if (zoom === "work") return { tab: "home", businessId, params: item.startsWith("goal:") ? { goal: item.slice(5) } : {} };
  return null;
}

/** Cmd+K rows for the panel's search (Black4PanelTab.searchItems): goals open in Home. */
function workGoalSearchItems(data) {
  const goals = Array.isArray(data?.goals) ? data.goals : [];
  return goals.filter((goal) => goal?.id || goal?.path).map((goal) => ({
    id: goal.id ?? goal.path,
    label: goal.title || goal.path,
    detail: workGoalSummary(goal),
    keywords: [goal.description, goal.path, "goal"].filter(Boolean).join(" "),
    params: { goal: goal.id ?? goal.path },
    priority: ["down", "warning"].includes(workGoalTone(goal)) ? 20 : 0,
  }));
}

/** Parse a Buzz message or channel link stored on a job (e.g. sourceThreadUrl). */
function workParseBuzzLink(url) {
  const raw = String(url ?? "").trim();
  if (!raw) return null;
  let parsed;
  try { parsed = new URL(raw); } catch { return null; }
  if (parsed.protocol === "buzz:") {
    const host = (parsed.hostname || "").toLowerCase();
    const channelId = parsed.searchParams.get("channel")
      || (host === "channel" ? parsed.pathname.replace(/^\/+|\/+$/g, "") : "")
      || "";
    if (!channelId) return null;
    const messageId = parsed.searchParams.get("thread") || parsed.searchParams.get("id") || parsed.searchParams.get("message") || null;
    return { channelId, messageId };
  }
  const channelId = parsed.searchParams.get("channel") || "";
  if (channelId && parsed.pathname.includes("message")) {
    return { channelId, messageId: parsed.searchParams.get("id") || null };
  }
  return null;
}

/** Resolve any Buzz thread link (sourceThreadUrl or standing_work_threads entry) against live Buzz channels. */
function workResolveThread(thread, session) {
  const url = typeof thread === "string" ? thread : thread?.url;
  const link = workParseBuzzLink(url);
  const channelId = (typeof thread === "object" && thread?.channelId) || link?.channelId || null;
  const messageId = (typeof thread === "object" && (thread?.threadId || thread?.messageId)) || link?.messageId || null;
  if (!channelId) return null;
  let channel = null;
  try {
    const channels = session?.channels;
    if (typeof channels?.get === "function") channel = channels.get(channelId) ?? null;
    else if (typeof channels?.snapshot === "function") {
      const snap = channels.snapshot();
      if (typeof snap?.get === "function") channel = snap.get(channelId) ?? null;
      else if (Array.isArray(snap)) channel = snap.find((entry) => entry?.id === channelId) ?? null;
    } else if (Array.isArray(channels)) {
      channel = channels.find((entry) => entry?.id === channelId) ?? null;
    }
  } catch {}
  const storedName = typeof thread === "object" && typeof thread?.channelName === "string" && thread.channelName.trim()
    ? thread.channelName.trim().replace(/^#/, "")
    : null;
  const liveName = typeof channel?.name === "string" && channel.name.trim() ? channel.name.trim().replace(/^#/, "") : null;
  const name = liveName ?? storedName;
  return {
    channelId,
    messageId,
    name,
    label: name ? `#${name}` : messageId ? "Chat thread" : "Chat channel",
  };
}

/** Resolve a job's linked Buzz channel against the active Buzz session's channel directory. */
function workResolveChannel(job, session) {
  return workResolveThread(job?.sourceThreadUrl, session);
}

/** Reviews produced by this job, sorted with waiting reviews first then newest first. */
function workJobReviews(jobId, reviews = []) {
  if (!jobId || !Array.isArray(reviews)) return { total: 0, waiting: 0, items: [] };
  const matched = reviews.filter((review) => {
    if (!review?.id || review.voided || review.kind === "report") return false;
    const producerJobId = review.producer?.job?.jobId ?? review.job?.id ?? review.job?.jobId ?? null;
    return producerJobId === jobId;
  });
  matched.sort((a, b) => {
    const aWait = Number(a.pendingDecisions ?? 0) > 0 ? 0 : 1;
    const bWait = Number(b.pendingDecisions ?? 0) > 0 ? 0 : 1;
    if (aWait !== bWait) return aWait - bWait;
    return (Date.parse(b.updatedAt ?? "") || 0) - (Date.parse(a.updatedAt ?? "") || 0);
  });
  const waiting = matched.reduce((sum, review) => sum + Number(review.pendingDecisions ?? 0), 0);
  return { total: matched.length, waiting, items: matched };
}

/** Concise goal label(s) that a job feeds, derived from the business's goals list. */
function workShortGoalLabel(title, max = 34) {
  const clean = String(title ?? "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 14 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

function workGoalLabelsForJob(data, job) {
  if (!job) return [];
  const goals = Array.isArray(data?.goals) ? data.goals : [];
  const paths = new Set(Array.isArray(job.goalPaths) ? job.goalPaths : []);
  const matched = [];
  const seen = new Set();
  for (const goal of goals) {
    if (!goal) continue;
    const hasJob = Array.isArray(goal.jobs) && goal.jobs.some((entry) => entry?.id === job.id);
    const hasPath = Boolean(goal.path && paths.has(goal.path));
    if (!hasJob && !hasPath) continue;
    const key = goal.id ?? goal.path ?? goal.title;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const title = String(goal.title || goal.path || "").trim();
    if (!title) continue;
    matched.push({ id: goal.id ?? key, path: goal.path ?? null, title, shortTitle: workShortGoalLabel(title) });
  }
  return matched;
}

/** A clean 1-2 line human summary for any job (never dumps raw prompt walls of text). */
function workBriefSummary(job, max = 220) {
  const explicit = String(job?.summary ?? "").replace(/\s+/g, " ").trim();
  if (explicit) return explicit;
  let text = String(job?.instructions ?? "").trim();
  if (!text) return "";
  // Strip markdown links to their label, raw URLs, Buzz/UUID/hex parentheticals, and numbered step walls.
  text = text
    .replace(/\[([^\]]+)\]\((?:https?|buzz):\/\/[^)]+\)/gi, "$1")
    .replace(/\([^)]*(?:channel\s*id|thread\s*id|buzz:\/\/|https?:\/\/|[a-f0-9]{20,})[^)]*\)/gi, "")
    .replace(/(?:https?|buzz):\/\/\S+/gi, "")
    .replace(/\b[a-f0-9]{24,}\b/gi, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  // Stop before numbered execution steps (" 1. Read ...", " 2. Use ...") when an overview sentence precedes them.
  const stepIdx = text.search(/\s+1\.\s+[A-Z]/);
  if (stepIdx > 24) text = text.slice(0, stepIdx).trim();
  // Keep at most the first two clean sentences.
  const sentences = text.match(/[^.!?]+[.!?]+/g);
  if (sentences && sentences.length > 0) {
    let picked = sentences[0].trim();
    if (sentences.length > 1 && (picked.length + sentences[1].trim().length + 1) <= max) {
      picked = `${picked} ${sentences[1].trim()}`;
    }
    text = picked;
  }
  if (text.length > max) {
    const cut = text.slice(0, max - 1);
    const space = cut.lastIndexOf(" ");
    text = `${(space > 40 ? cut.slice(0, space) : cut).trimEnd()}…`;
  }
  return text.replace(/[\s,;:–—-]+$/, "").trim();
}

/** Jobs by kind, On-demand then Recurring. The API calls an on-demand job a "project". */
function workJobListGroups(data, filter = "all") {
  const all = workAllJobs(data);
  const keep = (job) => filter === "attention" ? workNeedsAttention(job)
    : filter === "paused" ? job.status === "paused"
    : filter === "projects" ? workIsProject(job)
    : filter === "recurring" ? !workIsProject(job)
    : true;
  const filtered = all.filter(keep);
  const byProjectOrder = (a, b) => {
    const aDone = a.status === "done" ? 1 : 0;
    const bDone = b.status === "done" ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    const aAt = Date.parse(a.latestUpdate?.createdAt ?? a.updatedAt ?? "") || 0;
    const bAt = Date.parse(b.latestUpdate?.createdAt ?? b.updatedAt ?? "") || 0;
    if (aAt !== bAt) return bAt - aAt;
    return String(a.name).localeCompare(String(b.name));
  };
  const byHealth = (a, b) => (workHealth(a).rank - workHealth(b).rank) || String(a.name).localeCompare(String(b.name));
  const projects = filtered.filter(workIsProject).sort(byProjectOrder);
  const recurring = filtered.filter((job) => !workIsProject(job)).sort(byHealth);
  if (filter === "attention" || filter === "paused") {
    const combined = [...projects, ...recurring];
    return combined.length ? [{ key: filter, label: filter === "paused" ? "Paused" : "Needs attention", jobs: combined }] : [];
  }
  // What needs a person first, then work under way, then what is at rest, folded.
  const atRest = (job) => ["paused", "done"].includes(job.status) && !workNeedsAttention(job);
  const working = (job) => !atRest(job) && !workNeedsAttention(job);
  const both = [...projects, ...recurring];
  return [
    { key: "attention", label: "Needs attention", jobs: both.filter(workNeedsAttention).sort(byHealth) },
    { key: "projects", label: "On-demand", jobs: projects.filter(working) },
    { key: "recurring", label: "Recurring", jobs: recurring.filter(working) },
    { key: "rest", label: "Paused and finished", jobs: both.filter(atRest), folded: true },
  ].filter((group) => group.jobs.length);
}

/** Concise chip label for a matched PR/MR/doc link (never a 60-char title in a chip). */
function workShortLinkLabel(label, url = "") {
  const raw = String(label ?? "").trim();
  const ref = /([a-z0-9._-]+#\d{1,6})/i.exec(raw);
  if (ref) return ref[1];
  const gh = /\/([^/]+)\/pull\/(\d+)/i.exec(String(url ?? ""));
  if (gh) return `${gh[1]}#${gh[2]}`;
  const gl = /\/([^/]+)\/-\/merge_requests\/(\d+)/i.exec(String(url ?? ""));
  if (gl) return `${gl[1]}!${gl[2]}`;
  return workShortGoalLabel(raw || "Link", 24);
}

/** Clean 1-2 line human headline for a job update body (trims markdown noise & excessive length). */
function workUpdateHeadline(body, max = 160) {
  const clean = String(body ?? "")
    .replace(/\[([^\]]+)\]\((?:https?|buzz):\/\/[^)]+\)/gi, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > 40 ? cut.slice(0, space) : cut).replace(/[\s,;:(–—-]+$/, "")}…`;
}

/** Runs can cover multiple businesses. Read the selected result only. Older
 * writers include Buzz permalinks, or a channel and an explicit event ID,
 * in the summary even when the job has no standing_work_threads rows. */
function workRunResult(run, businessId, session) {
  const rows = Array.isArray(run.businesses) ? run.businesses : [];
  const scoped = rows.find((entry) => entry.businessId === businessId);
  const summary = String(scoped?.summary || (!rows.length || (scoped && rows.length === 1) ? run.summary : "") || "");
  const refs = [];
  const add = (channelId, messageId, title) => {
    if (!/^[a-z0-9][a-z0-9._-]{0,255}$/i.test(channelId || "") || !/^[a-f0-9]{64}$/i.test(messageId || "")) return;
    refs.push({ channelId, title, messageId: messageId.toLowerCase(), lastActivityAt: run.finishedAt ?? run.startedAt });
  };
  const buzzUrl = /buzz:\/\/message\?[^\s<>()\[\]"']+/gi;
  const caption = (index) => {
    const before = summary.slice(0, index).replace(/[\s:(]+$/, "");
    const phrase = before.split(/[.!?]\s+|\n/).pop().replace(/buzz:\/\/\S+/gi, "").trim();
    return phrase.length >= 12 && !/[a-f0-9]{32}/i.test(phrase) ? workUpdateHeadline(phrase, 88) : "";
  };
  for (const match of summary.matchAll(buzzUrl)) {
    const url = match[0];
    const ref = workParseBuzzLink(url.replace(/[.,;:!?]+$/, ""));
    if (ref) add(ref.channelId, ref.messageId, caption(match.index));
  }
  for (const match of summary.matchAll(/#([\w-]+)\s+\(event\s+([a-f0-9]{64})\)/gi)) {
    const [, name, id] = match;
    const directory = session?.channels;
    let channels;
    try { channels = Array.isArray(directory) ? directory : directory?.list?.()?.channels; } catch { continue; }
    if (!Array.isArray(channels)) continue;
    const matches = channels.filter((ch) => ch.name === name && ch.type !== "dm");
    if (matches.length === 1) add(matches[0].id, id, caption(match.index));
  }
  const threads = workDedupeThreads(refs, null, session);
  // Each conversation it names is offered below as its own row: the raw link goes, a link's words stay.
  const text = summary.replace(/\[([^\]\n]*)\]\(buzz:\/\/[^)\s]*\)/gi, "$1").replace(buzzUrl, "")
    .replace(/\(event [a-f0-9]{64}\)/gi, "").replace(/[ \t]+([.,;:!?)])/g, "$1").trim();
  return { ...run, summary: text, threads, reviewIds: Array.isArray(scoped?.reviewIds) ? scoped.reviewIds : [] };
}

// A free-form status is not PR evidence. The operation records caller reports,
// so keep deployment separate and never present this as a live provider check.
export function workLinkReports(link) {
  const reports = [];
  if (!link) return reports;
  const dated = value => typeof value === "string" && Number.isFinite(Date.parse(value));
  if (["open", "draft", "merged", "closed"].includes(link.prState) && dated(link.prVerifiedAt)
    && (link.prState !== "merged" || (dated(link.mergedAt) && Date.parse(link.mergedAt) <= Date.parse(link.prVerifiedAt)))) {
    reports.push("Reported " + link.prState);
  }
  const deployment = link.deploymentEvidence;
  if (dated(deployment?.verifiedAt) && typeof deployment.target === "string" && deployment.target.trim()
    && typeof deployment.verifiedBy === "string" && deployment.verifiedBy.trim()) {
    reports.push("Deployment reported · " + deployment.target.trim());
  }
  return reports;
}

function workScopedThreads(detail, businessId, jobId) {
  if (!Array.isArray(detail?.threads) || (detail.job?.id && detail.job.id !== jobId)) return [];
  return detail.threads.filter(t => {
    if (!t) return false;
    if (t.businessId === undefined && t.standingWorkId === undefined) return true; // Older servers.
    const ref = workParseBuzzLink(t.url);
    return t.businessId === businessId && t.standingWorkId === jobId &&
      (!ref || ((!t.channelId || ref.channelId === t.channelId) && (!t.threadId || ref.messageId === t.threadId)));
  });
}

// Use the selected business's own Jobs list for names and navigation. A hint
// never grants access, contributes a linked thread, or changes the project.
export function workProjectSuggestions(detail, goals, businessId, jobId) {
  if (!Array.isArray(detail?.suggestedConnections) || detail.job?.id !== jobId ||
      (goals?.businessId && goals.businessId !== businessId)) return [];
  const jobs = new Map(workAllJobs(goals).map(job => [job.id, job]));
  const found = new Map();
  for (const hint of detail.suggestedConnections) {
    if (hint?.suggested !== true || hint.businessId !== businessId ||
        hint.reason !== "shared_repo" || !/^[\w.-]+(?:\/[\w.-]+)+$/.test(hint.repo)) continue;
    const other = jobs.get(hint.standingWorkId);
    if (!workIsProject(other) || other.id === jobId || other.status === "done" || found.has(other.id)) continue;
    found.set(other.id, { id: other.id, name: other.name, repo: hint.repo });
  }
  return [...found.values()];
}

function workThreadEvidence(item, session, resolved) {
  const blank = { replyAt: 0, participant: null, references: [] };
  if (!item?.standingWorkId || !item.businessId || !resolved.messageId) return blank;
  const ref = workParseBuzzLink(item.url);
  if (ref?.channelId !== resolved.channelId || ref.messageId !== resolved.messageId) return blank;
  if (!workspacePublicThread(session, { channelId: resolved.channelId, rootId: resolved.messageId })) return blank;
  const replyAt = Date.parse(item.lastReplyAt ?? "") || 0;
  const participant = replyAt && typeof item.lastParticipant === "string" ? item.lastParticipant.trim() : null;
  const references = [];
  for (const link of Array.isArray(item.links) ? item.links : []) {
    const thread = workParseBuzzLink(link?.threadUrl);
    if (thread?.channelId !== ref.channelId || thread.messageId !== ref.messageId ||
        !/^[\w.-]+(?:\/[\w.-]+)+$/.test(link.repo) || !Number.isSafeInteger(link.prNumber) || link.prNumber <= 0) continue;
    references.push({ label: link.repo + "#" + link.prNumber, reports: workLinkReports(link) });
  }
  return { replyAt, participant, references };
}

/** Resolve and deduplicate linked Buzz threads for a job (prefers titled entries, drops duplicate keys
 * and redundant untitled channel-root stubs when specific threads in that channel already exist). */
export function workDedupeThreads(threads = [], fallbackChannel = null, session = null) {
  const byKey = new Map();
  const isGenericTitle = (title, label) => {
    const t = String(title ?? "").trim().toLowerCase();
    if (!t) return true;
    if (t === String(label ?? "").trim().toLowerCase()) return true;
    return t === "linked buzz thread" || t === "linked channel";
  };
  const ingest = (item, idx) => {
    const resolved = workResolveThread(item, session);
    if (!resolved?.channelId) return;
    const msg = resolved.messageId ? String(resolved.messageId).trim() : "";
    const key = `${resolved.channelId}:${msg}`;
    const rawTitle = typeof item === "object" ? String(item.title ?? "").trim() : "";
    const title = rawTitle || resolved.label;
    const lastActivityAt = typeof item === "object" ? (item.lastActivityAt ?? null) : null;
    const entry = {
      ...resolved,
      messageId: msg || null,
      key,
      id: (typeof item === "object" && item.id) ? item.id : `thread-${idx}`,
      url: typeof item === "string" ? item : (item?.url ?? ""),
      title,
      hasCustomTitle: !isGenericTitle(rawTitle, resolved.label),
      lastActivityAt,
      ...workThreadEvidence(item, session, resolved),
    };
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, entry);
      return;
    }
    const existingTs = Date.parse(existing.lastActivityAt ?? "") || 0;
    const nextTs = Date.parse(entry.lastActivityAt ?? "") || 0;
    byKey.set(key, {
      ...existing,
      title: (!existing.hasCustomTitle && entry.hasCustomTitle) ? entry.title : existing.title,
      hasCustomTitle: existing.hasCustomTitle || entry.hasCustomTitle,
      url: existing.url || entry.url,
      replyAt: Math.max(existing.replyAt, entry.replyAt),
      participant: entry.replyAt > existing.replyAt ? entry.participant : existing.participant,
      references: [...new Map([...existing.references, ...entry.references].map(r => [r.label, r])).values()],
      lastActivityAt: nextTs > existingTs ? entry.lastActivityAt : existing.lastActivityAt,
    });
  };
  for (let i = 0; i < (Array.isArray(threads) ? threads.length : 0); i += 1) {
    ingest(threads[i], i);
  }
  if (fallbackChannel?.channelId) {
    ingest({ ...fallbackChannel, id: "source-thread" }, 0);
  }
  const all = [...byKey.values()];
  const channelsWithThreads = new Set(all.filter((t) => Boolean(t.messageId)).map((t) => t.channelId));
  return all.filter((t) => Boolean(t.messageId) || !channelsWithThreads.has(t.channelId))
    .sort((a, b) => b.replyAt - a.replyAt);
}

/** Match an update row to its explicit artifact URL or a referenced PR/link on the same job. */
function workMatchUpdateLink(update, links = []) {
  if (update?.artifactUrl) {
    return {
      url: update.artifactUrl,
      label: update.artifactLabel || "Open link",
      shortLabel: workShortLinkLabel(update.artifactLabel, update.artifactUrl),
    };
  }
  const body = String(update?.body ?? "");
  if (!body || !Array.isArray(links) || !links.length) return null;
  const refs = [...body.matchAll(/([a-z0-9._-]+\/[a-z0-9._-]+|[a-z0-9._-]+)?#(\d{1,6})\b/gi)];
  for (const match of refs) {
    const repoHint = (match[1] ?? "").toLowerCase();
    const num = match[2];
    const hit = links.find((link) => {
      const hay = `${link?.label ?? ""} ${link?.url ?? ""}`.toLowerCase();
      const hasNum = hay.includes(`#${num}`) || hay.includes(`/pull/${num}`) || hay.includes(`/merge_requests/${num}`);
      if (!hasNum) return false;
      return !repoHint || hay.includes(repoHint);
    });
    if (hit?.url) {
      const short = repoHint ? `${match[1]}#${num}` : `#${num}`;
      return { url: hit.url, label: short, shortLabel: short };
    }
  }
  return null;
}

/** Distinct Buzz channels connected to a job, for 1-click channel navigation. */
function workJobChannels(threads = [], fallbackChannel = null, session = null) {
  const seen = new Map();
  const add = (resolved) => {
    if (!resolved?.channelId || seen.has(resolved.channelId)) return;
    seen.set(resolved.channelId, {
      channelId: resolved.channelId,
      name: resolved.name ?? null,
      label: resolved.label ?? "Chat channel",
    });
  };
  for (const item of Array.isArray(threads) ? threads : []) {
    add(workResolveThread(item, session));
  }
  if (fallbackChannel) add(fallbackChannel);
  return [...seen.values()];
}

/** Match a live Buzz thread/channel against loaded jobs to surface persistent Job context. */
export function workJobThreads(detail, businessId, session, jobId) {
  const rows = (key) => Array.isArray(detail?.[key]) ? detail[key] : [];
  return [
    ...workScopedThreads(detail, businessId, jobId),
    ...rows("updates").map((u) => u.threadUrl).filter(Boolean),
    ...rows("links").map((link) => link.url).filter((url) => url?.startsWith("buzz://message?")),
    ...rows("runs").flatMap((run) => workRunResult(run, businessId, session).threads.map((ref) => ({
      ...ref, title: ref.hasCustomTitle ? ref.title : "From a run",
    }))),
  ];
}

/** The agent that last worked on a job and when: its last run, or the newest note an agent filed. */
export function jobWorkedBy(job, full, updates = []) {
  const run = full?.lastRun?.agent ? { name: full.lastRun.agent, at: full.lastRun.finishedAt ?? full.lastRun.startedAt ?? full.lastRun.at ?? null }
    : job?.lastResult?.agent ? { name: job.lastResult.agent, at: job.lastResult.at ?? null } : null;
  const note = updates.filter((update) => update?.agent && update.createdAt).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const filed = note ? { name: note.agent, at: note.createdAt } : null;
  const when = (entry) => Date.parse(entry?.at ?? "") || 0;
  const last = run && filed ? (when(filed) > when(run) ? filed : run) : run ?? filed;
  // An id is not a name anyone knows.
  return last && !/^(?:act|usr|agent)_[a-zA-Z0-9]{4,}$/.test(last.name) ? last : null;
}

/** What a person gets from a job, always a line: the written words, else who may write them is asked to. */
export function jobDeliversFact({ summary = "", write } = {}) {
  return summary ? { label: "Delivers", value: summary }
    : { label: "Delivers", value: write ? "Say what this job delivers" : "Nobody wrote down what it delivers", onOpen: write };
}

/** Why a job exists, as facts: the written reason and who asked, else the message it started from in its own words,
 * else that nobody wrote it down, which opens the editor for someone who may. */
export function jobWhyFacts({ why = "", asked = null, words = "", place = "", askedAgo = "", madeAgo = "", open, write } = {}) {
  const who = asked?.name ?? "";
  if (why) {
    const from = who ? [who, askedAgo].filter(Boolean).join(", ") : place;
    return [{ label: "Why", value: why }, ...(from ? [{ label: who ? "Asked by" : "Started in", value: from, onOpen: open }] : [])];
  }
  if (who) return [{ label: "Why", value: [who, "asked", askedAgo].filter(Boolean).join(" "), quote: words || undefined, onOpen: open }];
  if (place) return [{ label: "Why", value: `Started in ${place}`, onOpen: open }];
  return [{ label: "Why", value: write ? "Say why this job exists" : "Nobody wrote down why", note: madeAgo ? `Set up ${madeAgo}` : undefined, onOpen: write }];
}

/** The newest thing a job made, to open in one click: its latest report, a review it sent, or a code change it linked.
 * Other links may be what the job reads, not what it made, so they count only once marked shipped. Null: none yet. */
export function jobLatestWork({ report = null, reviews = [], links = [] } = {}) {
  const at = (iso) => Date.parse(iso ?? "") || 0;
  const of = (review) => (Number(review.pendingDecisions ?? 0) > 0 ? "Review, waiting for a decision" : Number(review.pendingExecution ?? 0) > 0 ? "Review, decided and not finished" : "Review");
  const code = (link) => ["pr", "mr"].includes(link.kind) && link.status !== "closed";
  const made = [
    report ? { kind: "report", item: report, title: report.title || "Untitled report", what: "Report", at: at(report.updatedAt) } : null,
    ...reviews.filter((review) => review?.id && review.kind !== "report").map((review) => ({ kind: "review", item: review, title: review.title || "Untitled review", what: of(review), at: at(review.updatedAt) })),
    ...links.filter((link) => /^https?:/.test(link?.url ?? "") && link.label && (code(link) || link.status === "shipped"))
      .map((link) => ({ kind: "link", item: link, title: link.label, what: code(link) ? "Code change" : "Shipped", at: at(link.updatedAt) })),
  ].filter(Boolean);
  return made.sort((a, b) => b.at - a.at)[0] ?? null;
}

/** How a decided review ended, from its own decisions: a review can be part approved and part sent back. Null while
 * anything waits, or when its decisions don't say. */
export function jobReviewOutcome(items) {
  const live = (Array.isArray(items) ? items : []).filter((item) => item && item.withdrawn !== true && !item.withdrawn?.reason && !item.decision?.withdrawn);
  if (!live.length || live.some((item) => !item.decision?.verdict)) return null;
  const of = (verdict) => live.filter((item) => item.decision.verdict === verdict);
  const approved = of("approved"), back = of("changes_requested").length, rejected = of("rejected").length;
  const open = approved.filter((item) => !["completed", "not_applicable"].includes(item.decision.executionStatus)).length;
  if (approved.length === live.length) return `Review, approved${open ? " and not finished" : " and finished"}`;
  if (back === live.length) return "Review, sent back for changes";
  if (rejected === live.length) return "Review, rejected";
  return `Review, ${[approved.length ? `${approved.length} approved${open ? ` (${open === approved.length ? "" : `${open} `}not finished)` : ""}` : "", back ? `${back} sent back for changes` : "", rejected ? `${rejected} rejected` : ""].filter(Boolean).join(", ")}`;
}

/** The person who answers for a job: its reviewer, else whoever set it up. */
export function jobOwnerName(job, reviewer, viewerEmail = null) {
  const email = String(reviewer?.email ?? (reviewer ? "" : job?.owner) ?? "").trim();
  const name = String(reviewer?.name ?? "").trim() || email;
  return email && viewerEmail && email.toLowerCase() === String(viewerEmail).toLowerCase() ? `${name === email ? "You" : `${name} (you)`}` : name;
}

function workFindJobForThread(data, jobDetailLookup, channelId, messageId, businessId = data?.businessId, session = null) {
  if (!channelId) return null;
  const jobs = workAllJobs(data);
  const matchesLink = (raw) => {
    const parsed = typeof raw === "string" ? workParseBuzzLink(raw) : raw;
    if (!parsed) return false;
    const ch = parsed.channelId;
    const msg = parsed.threadId ?? parsed.messageId ?? null;
    if (ch !== channelId) return false;
    if (messageId && msg) return msg === messageId;
    return !messageId && !msg;
  };
  for (const job of jobs) {
    const detail = typeof jobDetailLookup === "function" ? jobDetailLookup(job.id) : null;
    const threads = workScopedThreads(detail, businessId, job.id);
    if (threads.some((t) => matchesLink(t) || matchesLink(t?.url))) return job;
    if (matchesLink(job.sourceThreadUrl) || matchesLink(job.latestUpdate?.threadUrl)) return job;
  }
  for (const job of jobs) {
    const detail = jobDetailLookup?.(job.id);
    if (workJobThreads(detail, businessId, session, job.id).some(matchesLink)) return job;
  }
  return null;
}

/** Cmd+K rows for jobs: each job once, the ones needing someone first. */
function workJobSearchItems(data, now = Date.now()) {
  return workAllJobs(data).map((job) => ({
    id: job.id,
    label: job.name || "Untitled job",
    detail: `${workHealth(job).word} · ${workResultText(job, now)}`,
    keywords: [job.lastResult?.agent, job.assigneeName, "job"].filter(Boolean).join(" "),
    params: { job: job.id },
    priority: workNeedsAttention(job) ? 30 : 0,
  }));
}
