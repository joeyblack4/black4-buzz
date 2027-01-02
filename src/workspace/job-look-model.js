// ---- Black 4 Jobs at a glance: a job's state as one mark and word, a list's as counts, a run as a brick ----
// Pure. Colour carries meaning only: green went well, amber needs a person, blue is moving, red failed, gray is at rest.

const JOB_LOOKS = Object.freeze({
  failing: { tone: "bad", label: "Not working" }, late: { tone: "attention", label: "Running late" }, blocked: { tone: "attention", label: "Stuck" },
  running: { tone: "moving", label: "Running now", busy: true }, never_run: { tone: "off", label: "Not run yet" },
  paused: { tone: "off", label: "Paused" }, done: { tone: "good", label: "Done" },
  not_doing: { tone: "off", label: "Not doing" }, joined: { tone: "off", label: "Joined" }, idea: { tone: "off", label: "Idea" },
});

/** One job's state: { tone, label, busy }. A state Black 4 doesn't know is never drawn as good. */
export function jobLook(job) {
  if (job?.status === "idea") return JOB_LOOKS.idea;
  const is = (state) => job?.status === state || job?.health === state;
  const agentNeed = workAgentNeed(job);
  if (agentNeed) return { tone: "attention", label: agentNeed };
  if (is("blocked")) return JOB_LOOKS.blocked;
  if (is("done")) {
    if (job?.ending === "not_doing") return JOB_LOOKS.not_doing;
    if (job?.ending === "joined") return JOB_LOOKS.joined;
    return JOB_LOOKS.done;
  }
  if (is("paused")) return JOB_LOOKS.paused;
  if (job?.health === "failing") return JOB_LOOKS.failing;
  if (workMissingSkills(job).length) return { tone: "attention", label: "A skill is off" };
  if (job?.health === "late") return JOB_LOOKS.late;
  if (workIsProject(job)) return { tone: "moving", label: "Active" };
  return job?.health === "on_time" ? { tone: "good", label: "On time" } : JOB_LOOKS[job?.health] ?? JOB_LOOKS.never_run;
}

/** How the work under way stands, what needs a person first. What is paused or done is folded below the list, with its own count. */
export function jobsStanding(jobs) {
  const count = { attention: 0, moving: 0, good: 0, waiting: 0, rest: 0 };
  for (const job of jobs) {
    const look = jobLook(job);
    const atRest = look === JOB_LOOKS.paused || look === JOB_LOOKS.done || look === JOB_LOOKS.not_doing || look === JOB_LOOKS.joined || look === JOB_LOOKS.idea;
    count[workNeedsAttention(job) ? "attention" : atRest ? "rest" : look.tone === "off" ? "waiting" : look.tone] += 1;
  }
  return [{ tone: "attention", label: count.attention === 1 ? "needs attention" : "need attention", count: count.attention }, { tone: "moving", label: "active", count: count.moving },
    { tone: "good", label: "on time", count: count.good }, { tone: "ready", label: "not run yet", count: count.waiting }];
}

/** A goal's card: how its jobs stand, never whether the goal itself is being met (Black 4 doesn't measure that).
 * `bricks`: one for each job under way. `foot`: what opening the card shows. */
export function goalLook(goal) {
  const jobs = Array.isArray(goal?.jobs) ? goal.jobs : [], bricks = jobsStanding(jobs).filter((item) => item.count), under = bricks.reduce((sum, item) => sum + item.count, 0);
  const need = bricks.find((item) => item.tone === "attention")?.count ?? 0;
  return { need, bricks, label: need ? (need === 1 ? "1 job needs a look" : `${need} jobs need a look`) : "", foot: under ? (jobs.length === 1 ? "See its job" : `See its ${jobs.length} jobs`) : workGoalSummary(goal) };
}

const JOB_RUN_TONES = Object.freeze({ ok: "good", working: "moving", warning: "attention", down: "bad" });
/** The runs Black 4 sent, oldest first, as bars: { id, tone, label, busy }. The kit draws these as bricks: blue went well, not green. */
export function jobRunBars(runs, businessId, nowMs = Date.now(), { timeZone } = {}) {
  return (Array.isArray(runs) ? runs : []).map((run) => {
    const outcome = jobsRunOutcome(run, businessId), when = jobsFormatLocalTime(run?.finishedAt ?? run?.startedAt, nowMs, { timeZone });
    return { id: run.id, tone: outcome.failed ? "bad" : JOB_RUN_TONES[outcome.tone] ?? "off", busy: outcome.tone === "working", word: outcome.shortLabel, label: [outcome.label, when].filter(Boolean).join(", ") };
  }).reverse();
}

/** "Last 12 runs: 10 went well, 1 failed". Only counts what is on screen. */
export function jobRunsLine(bars) {
  const n = (...tones) => bars.filter((bar) => tones.includes(bar.tone)).length;
  const parts = [[n("good"), "went well"], [n("bad"), "failed"], [n("attention"), "partly done"], [n("moving"), "running"], [n("off"), "skipped or not known"]].filter(([count]) => count).map(([count, word]) => `${count} ${word}`);
  return `Last ${bars.length} runs: ${parts.join(", ")}`;
}
