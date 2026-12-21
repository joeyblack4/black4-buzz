// ---- Reviews: what its job knows that a person should see before deciding ------
// The job's open problems and what was last said in its conversations, read when
// a review is opened. It says what is there; it never says the review is wrong.

const REVIEW_JOB_KEEP_MS = 60_000, REVIEW_CHECK_WAIT_MS = 8_000, REVIEW_TALK_SHOWN = 2;

/** The job behind a review, read once a minute at most. Signing out forgets it. */
function reviewJobDetails(call, { now = () => Date.now() } = {}) {
  let held = new Map(); // "business|job" -> { at, data, reading }
  return {
    peek: (businessId, jobId) => held.get(`${businessId}|${jobId}`)?.data ?? null,
    /** What the held answer is worth: "reading" (being read again), "sure", "old" (over a minute ago) or "failed". */
    held(businessId, jobId) {
      const entry = held.get(`${businessId}|${jobId}`);
      return entry?.reading ? "reading" : !entry?.sure ? "failed" : now() - entry.at < REVIEW_JOB_KEEP_MS ? "sure" : "old";
    },
    async read(businessId, jobId) {
      const mine = held, id = `${businessId}|${jobId}`;
      if (!mine.has(id)) mine.set(id, { at: -Infinity, data: null, sure: false, reading: null });
      const entry = mine.get(id);
      if (!entry.reading && now() - entry.at >= REVIEW_JOB_KEEP_MS) {
        entry.reading = (async () => {
          try {
            const answer = await call("get_standing_work", { standingWorkId: jobId, businessId });
            const value = answer?.isError ? null : readAnswer(answer);
            const detail = value?.data ?? value;
            entry.sure = detail?.job?.id === jobId;
            if (entry.sure) entry.data = detail;
          } catch { entry.sure = false; /* What was known stays on screen, but no longer counts as checked. */ } finally { entry.at = now(); entry.reading = null; }
        })();
      }
      await entry.reading;
      return mine === held ? entry.data : null;
    },
    reset() { held = new Map(); },
  };
}

/** The problems recorded on the job that nobody has marked sorted, newest first. */
function reviewJobProblems(detail) {
  return (Array.isArray(detail?.updates) ? detail.updates : [])
    .filter((update) => update?.kind === "blocker" && !update.resolvedAt && plain(update.body, 400))
    .sort((a, b) => (Date.parse(b.createdAt ?? "") || 0) - (Date.parse(a.createdAt ?? "") || 0))
    .map((update) => ({ id: update.id, text: jobsNoteLine(update.body).line, at: update.createdAt ?? null, by: plain(update.agent ?? "", 80), threadUrl: update.threadUrl ?? null }));
}

/** What is known about open problems behind each of these decisions, read a few jobs at a time: `standing(entry)` is
 * "clear", "blocked", "checking" or "unknown" (it couldn't be read), and `problem(entry)` the newest one. Only "clear"
 * may be taken along by Select all: what couldn't be read is never called clear. Approve waits while it is "checking",
 * for eight seconds at most, however many are asked for at once: a Black 4 that doesn't answer never keeps anyone from
 * deciding. A clear answer over a minute old still reads "clear" on screen, but `sureThen` checks it again at the click. */
function reviewProblems({ jobs, jobDetails, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) }) {
  const asked = new Map(); // "business|asset|key" -> "late" (still going, no longer waited for) or "done"
  const key = (entry) => `${entry.businessId}|${entry.assetId}|${entry.key}`;
  const jobOf = (entry) => reviewJobOf(entry) ?? jobs.peek(entry.businessId, entry.assetId);
  const detailOf = (entry) => { const job = jobOf(entry); return job ? jobDetails.peek(entry.businessId, job.id) : null; };
  const problem = (entry) => reviewJobProblems(detailOf(entry))[0] ?? null;
  const heldOf = (entry) => { const job = jobOf(entry); return job ? jobDetails.held(entry.businessId, job.id) : null; };
  const standing = (entry) => {
    if (problem(entry)) return "blocked";
    const job = jobOf(entry), held = heldOf(entry), how = asked.get(key(entry));
    if (["reading", "old"].includes(held) && how === "late") return "unknown";
    if (held === "reading") return "checking";
    if (held === "sure" || held === "old" || (!job && jobs.knows(entry.businessId, entry.assetId))) return "clear";
    return how === "done" || how === "late" ? "unknown" : "checking";
  };
  /** Reads what isn't known yet or is a minute old, calling `each` when that starts and as answers come. */
  const read = async (entries, each) => {
    const left = new Set(entries), waiting = [...left];
    const work = async () => {
      for (let entry = waiting.shift(); entry; entry = waiting.shift()) {
        try {
          const job = jobOf(entry) ?? await jobs.find(entry.businessId, entry.assetId);
          if (job) await jobDetails.read(entry.businessId, job.id);
        } catch { /* unknown, and said so */ }
        left.delete(entry);
        asked.set(key(entry), "done");
        each?.();
      }
    };
    const all = Promise.all([work(), work(), work(), work()]);
    if (entries.some((entry) => standing(entry) === "checking")) each?.(); // a clear answer no longer counts while it is read again
    let timer;
    await Promise.race([all, new Promise((resolve) => { timer = setTimer(() => { for (const entry of left) asked.set(key(entry), "late"); each?.(); resolve(); }, REVIEW_CHECK_WAIT_MS); })]);
    clearTimer(timer);
  };
  return {
    jobOf, problem, standing, read,
    /** Does `go` on answers from the last minute. Older clear ones are read again first: still clear, it goes ahead;
     * anything else is on screen by then (`each`) and waits for a new click. `still()`: the same thing is still asked for. */
    async sureThen(entries, go, { each, still = () => true } = {}) {
      if (entries.some((entry) => standing(entry) === "checking")) return;
      const old = entries.filter((entry) => standing(entry) === "clear" && heldOf(entry) === "old");
      if (!old.length) { go(); return; }
      await read(old, each);
      if (still() && old.every((entry) => standing(entry) === "clear" && heldOf(entry) !== "old")) go();
    },
    reset() { asked.clear(); },
  };
}

/** The job's conversations, leaving out the one the review itself was sent from (the maker's line opens that).
 * `source`: the one the job was started from. It is often about something else by now, so it is quoted last. */
function reviewJobTalk(detail, { businessId, jobId, threadId, session } = {}) {
  const started = String(detail?.job?.sourceThreadUrl ?? ""), from = workParseBuzzLink(started)?.messageId ?? null;
  const asked = /[?&]id=([a-f0-9]{64})\b/i.exec(started)?.[1] ?? from;
  return workDedupeThreads(workScopedThreads(detail, businessId, jobId), null, session)
    .filter((thread) => thread.messageId && thread.messageId !== threadId)
    .map((thread) => (thread.messageId === from ? { ...thread, source: true, asked } : thread));
}

/** What people last said in them, the likeliest to bear on the decision first. The message that started the job is
 * why the job exists, which its own page says. */
function reviewTalkSaid(threads, said) {
  return threads.map((thread) => ({ ...thread, live: said.get(thread.key) ?? null }))
    .filter((thread) => thread.live?.text && !(thread.source && [thread.asked, thread.messageId].includes(thread.live.id)))
    .sort((a, b) => Number(!!a.source) - Number(!!b.source) || b.live.at - a.live.at);
}

/** Decisions of one review whose keys are the same but for a version ("pricing-v1", "pricing-v2"), both still waiting.
 * Says they are versions of one thing and which is which. It never hides one: two may be choices, not a redo. */
function reviewVersionOf(entry, siblings) {
  const parts = (key) => /^(.+?)[-_.]v(\d{1,3})$/i.exec(String(key ?? ""));
  const mine = parts(entry?.key);
  if (!mine) return null;
  const others = (siblings ?? []).filter((other) => other.key !== entry.key && parts(other.key)?.[1].toLowerCase() === mine[1].toLowerCase())
    .map((other) => ({ key: other.key, title: other.title, version: Number(parts(other.key)[2]) }))
    .sort((a, b) => b.version - a.version);
  return others.length ? { version: Number(mine[2]), others } : null;
}
