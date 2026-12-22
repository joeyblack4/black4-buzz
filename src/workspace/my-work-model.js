// ---- Black 4 Work: what waits on this person, one row per Buzz thread ----
// Pure. Black 4 keeps the rows (get_my_work): what the person pinned, moved and marked done. Buzz, Reviews and Jobs
// say what is on them. No message text is sent to Black 4: a row keeps ids, and this Buzz reads the words live.

const MY_WORK_HEX = /^[0-9a-f]{64}$/;
/** What Black 4 takes in one update. */
const MY_WORK_BATCH = 100;
/** A project job nobody has touched for this long should be moving. */
const MY_WORK_QUIET_MS = 3 * 24 * 60 * 60 * 1000;
/** One direct conversation. */
const MY_WORK_DM = "dm:";
const MY_WORK_NO_NEXT = "No next step recorded yet. Open the thread or ask an agent.";
const MY_WORK_TOOL_WORDS = Object.freeze({ slack: "Slack", gmail: "Gmail", clickup: "ClickUp", hubspot: "HubSpot" });
const MY_WORK_OWN = new Set(["mention", "reply", "review", "job"]);
/** The connected tools a row came from, by name. */
export const myWorkTools = (row) => [...new Set(row.sources.map((source) => source.kind).filter((kind) => !MY_WORK_OWN.has(kind)))]
  .map((kind) => MY_WORK_TOOL_WORDS[kind] ?? kind.charAt(0).toUpperCase() + kind.slice(1).replace(/[_-]+/g, " "));

const myWorkKey = (thread) => thread ? `${thread.channelId}:${thread.rootId}` : null;
/** A direct message with no thread is one conversation: its channel stands in for the thread's first message. */
const myWorkWhole = (thread) => thread.rootId === thread.channelId;
const myWorkIso = (seconds) => new Date(seconds * 1000).toISOString();

/** What Buzz's Activity shows waiting on the person: every mention, and each direct conversation once, whether or not
 * it has been read. Muted channels show only their mentions, as in Activity. */
export function myWorkMentions(inbox, { origin, viewer, channels = new Map(), muted = new Set() } = {}) {
  const out = [];
  for (const row of Array.isArray(inbox?.items) ? inbox.items : []) {
    const item = muted.has(row?.channelId) ? row?.mention : row;
    if (!item?.channelId) continue;
    const channel = channels.get(item.channelId), dm = channel?.channelType === "dm";
    const rootId = dm && !item.threadOnly ? item.channelId : item.rootId ?? item.messageId;
    if (!rootId) continue;
    const messages = (Array.isArray(item.messages) ? item.messages : []).filter((message) => MY_WORK_HEX.test(message?.id) && Number.isFinite(message.createdAt));
    // A direct conversation waits once, on its latest message, however many came before it.
    const waiting = dm ? messages.sort((x, y) => y.createdAt - x.createdAt || (y.id > x.id ? 1 : -1)).slice(0, 1) : messages.filter((message) => message.mentioned);
    for (const message of waiting) {
      // The inbox names one author, so only that one can be told from the person's own message.
      if (message.id === item.latestMessageId && item.authorId === viewer) continue;
      out.push({ thread: { communityOrigin: origin, channelId: item.channelId, rootId }, title: null, goalPath: null, jobId: null,
        kind: dm ? "reply" : "mention", ref: dm ? `${MY_WORK_DM}${rootId}` : message.id, activity: message.id, at: myWorkIso(message.createdAt) });
    }
  }
  return out;
}

/** Reviews this person is asked to decide. `placeOf(threadId)` gives the Buzz thread one came from, when this Buzz can read it. */
export function myWorkReviews(queue, { placeOf = () => null, at }) {
  return reviewListed(queue).filter((entry) => reviewMatchesAssignee(entry, REVIEW_ASSIGNEE_MINE)).map((entry) => ({
    thread: placeOf(entry.threadId), title: plain(entry.title || entry.reviewTitle, 300) || "Review",
    goalPath: entry.goals?.[0]?.path ?? null, jobId: entry.job?.id ?? null,
    kind: "review", ref: `${entry.assetId}/${entry.key}`, activity: `v${entry.version ?? 1}`, at }));
}

/** What no longer waits. A Review has left the queue; the person has written in that thread since, or wrote it themselves. `answered` maps a
 * thread to when they last did. The queue closes nothing unless it listed everything it counts. */
export function myWorkClosed(rows, { queue = null, businessId, answered = new Map(), at }) {
  const listed = queue ? reviewListed(queue) : [];
  const whole = !!queue && listed.length >= (reviewBusinessCounts(queue).find((entry) => entry.businessId === businessId)?.count ?? 0);
  const waiting = new Set(listed.map((entry) => `${entry.assetId}/${entry.key}`));
  return rows.flatMap((row) => row.sources.filter((source) => source.open).flatMap((source) => {
    if (source.kind === "review") return whole && !waiting.has(source.ref) ? [{ kind: source.kind, ref: source.ref, at }] : [];
    // The first version kept every direct message by itself.
    if (source.kind === "reply" && !source.ref.startsWith(MY_WORK_DM)) return [{ kind: source.kind, ref: source.ref, at }];
    const said = ["mention", "reply"].includes(source.kind) && row.thread ? answered.get(myWorkKey(row.thread)) : null;
    return said && said >= Date.parse(source.at) ? [{ kind: source.kind, ref: source.ref, at: new Date(said).toISOString() }] : [];
  }));
}

/** "2 open · 1 review" */
export function myWorkCounts(row) {
  // A direct conversation is one thing waiting, and its title already says so.
  const open = row.sources.filter((source) => source.open && source.kind !== "reply"), reviews = open.filter((source) => source.kind === "review").length, asks = open.length - reviews;
  return [asks ? `${asks} open` : "", reviews ? `${reviews} ${reviews === 1 ? "review" : "reviews"}` : ""].filter(Boolean).join(" · ");
}

/** Where it stands and what's next. The thread itself first, then its job, then its Review. */
export function myWorkLine(row, { live = null, job = null, now = Date.now() } = {}) {
  const next = jobsSanitizeLine(row?.nextStep || job?.nextStep?.text, 200);
  const said = live?.text ? `${live.name ? `${live.name}: ` : ""}${jobsSanitizeLine(live.text, 200)}` : "";
  const stands = said || jobsSanitizeLine(row?.statusLine, 200) || (job ? jobsWhyAttention(job, now) || jobsSanitizeLine(job.latestUpdate?.body, 200) : "");
  // Several Reviews on one thread can belong to different jobs, so no one job's next step speaks for them.
  const reviews = row?.sources?.filter((source) => source.open && source.kind === "review").length ?? 0;
  const what = (reviews > 1 && !row?.nextStep ? `decide ${reviews} Reviews` : next) || (reviews ? "decide the Review" : row?.sources?.some((source) => source.open) ? "reply" : "");
  return [stands, what ? `Next: ${what}` : ""].filter(Boolean).join(" · ") || MY_WORK_NO_NEXT;
}

/** The job a row is about: the one it names, else the one its thread started or belongs to. */
function myWorkJob(row, jobs) {
  if (row.jobId) return jobs.find((job) => job.id === row.jobId) ?? null;
  if (!row.thread) return null;
  return jobs.find((job) => { const link = workParseBuzzLink(job.sourceThreadUrl); return link?.channelId === row.thread.channelId && link.messageId === row.thread.rootId; }) ?? null;
}

/** Jobs of this person's that should be moving and aren't, and that wait on no one's answer. */
function myWorkStalled(jobs, now) {
  return jobs.filter((job) => {
    if (job.mine !== true || ["paused", "done"].includes(job.status) || workHeldUpOn(job) || job.waitingReviews > 0) return false;
    if (workNeedsAttention(job)) return true;
    const last = Math.max(...[job.latestUpdate?.createdAt, job.nextStep?.at, job.updatedAt, job.createdAt].map((at) => Date.parse(at) || 0));
    return workIsProject(job) && last > 0 && now - last > MY_WORK_QUIET_MS;
  });
}

/** The three lists. A job with a row of its own is drawn there and nowhere else. `originOf(channelId)`: the community a
 * job's thread is in, which its link doesn't say. */
export function myWorkGroups({ rows = [], data = null, now = Date.now(), originOf = () => null }) {
  const jobs = workAllJobs(data), goalOf = (path, job) => {
    const goal = path ? workFindGoal(data, path) : null;
    return goal ? { path: goal.path, title: goal.title } : (([first]) => first?.path ? { path: first.path, title: first.title } : null)(workGoalLabelsForJob(data, job));
  };
  const items = rows.map((row) => { const job = myWorkJob(row, jobs); return { id: row.id, row, job, thread: row.thread, title: row.title, goal: goalOf(row.goalPath, job) }; });
  const held = new Set(items.map((item) => item.job?.id).filter(Boolean));
  const threadOf = (job) => { const link = workParseBuzzLink(job.nextStep?.threadUrl ?? job.sourceThreadUrl); const communityOrigin = link?.messageId ? originOf(link.channelId) : null; return communityOrigin ? { communityOrigin, channelId: link.channelId, rootId: link.messageId } : null; };
  return {
    pinned: items.filter((item) => item.row.pin !== null).sort((a, b) => a.row.pin - b.row.pin),
    waiting: items.filter((item) => item.row.pin === null && item.row.state !== "moving"),
    moving: [...items.filter((item) => item.row.pin === null && item.row.state === "moving"), ...myWorkStalled(jobs, now).filter((job) => !held.has(job.id))
      .map((job) => ({ id: `job:${job.id}`, row: null, job, title: job.name, goal: goalOf(null, job), thread: threadOf(job) }))],
  };
}

/** The rows a filter leaves, how many each status has within the goal and job picked, and the goals and jobs to pick from. */
export function myWorkFilter(groups, { status = "all", goal = "", job = "" } = {}) {
  const all = [...groups.pinned, ...groups.waiting, ...groups.moving];
  const fits = (item) => (!goal || item.goal?.path === goal) && (!job || item.job?.id === job);
  // A pinned row is in both of its lists: it counts as waiting while something on it is open.
  const waits = (item) => !!item.row && item.row.state !== "moving" && (item.row.pin === null || item.row.sources.some((source) => source.open));
  const proactive = (item) => item.row?.proactive === true;
  const within = { all: () => true, waiting: waits, moving: (item) => !waits(item), proactive }[status] ?? (() => true);
  const keep = (list) => list.filter((item) => fits(item) && within(item));
  const fitting = all.filter(fits), choices = (of) => [...new Map(all.map(of).filter(Boolean).map((choice) => [choice.id, choice])).values()].sort((a, b) => a.label.localeCompare(b.label));
  return { pinned: keep(groups.pinned), waiting: keep(groups.waiting), moving: keep(groups.moving),
    counts: { all: fitting.length, waiting: fitting.filter(waits).length, moving: fitting.filter((item) => !waits(item)).length, proactive: fitting.filter(proactive).length },
    goals: choices((item) => item.goal && { id: item.goal.path, label: item.goal.title }), jobs: choices((item) => item.job && { id: item.job.id, label: item.job.name }) };
}

/** When something last happened on an item: the last message in its thread, what is open on it, or its job. */
export function myWorkAt(item, live = null) {
  const open = item.row?.sources.filter((source) => source.open).map((source) => source.at) ?? [];
  const times = open.length || live?.at ? open : item.job ? [item.job.latestUpdate?.createdAt, item.job.nextStep?.at, item.job.updatedAt, item.job.createdAt] : [item.row?.updatedAt];
  return Math.max(live?.at ?? 0, ...times.map((at) => Date.parse(at) || 0));
}
/** Waiting and Moving by when something last happened. Pinned keeps the person's own order. */
export function myWorkSort(groups, sort, atOf) {
  const way = sort === "oldest" ? 1 : -1, by = (list) => [...list].sort((a, b) => way * (atOf(a) - atOf(b)));
  return { ...groups, waiting: by(groups.waiting), moving: by(groups.moving) };
}

/** The channels a person can turn on and off for Work, by name. Direct messages always count. */
export const myWorkChannels = (channels, muted = []) => (channels ?? []).filter((channel) => channel?.id && channel.name && channel.channelType !== "dm" && !channel.archived)
  .map((channel) => ({ id: channel.id, name: `#${String(channel.name).replace(/^#/, "")}`, on: !muted.includes(channel.id) })).sort((a, b) => a.name.localeCompare(b.name));

/** The pinned order with `id` moved one step, or dropped just before `before`; null when nothing moves. */
export function myWorkMove(ids, id, to) {
  const from = ids.indexOf(id);
  if (from < 0) return null;
  const rest = ids.filter((other) => other !== id);
  const at = typeof to === "number" ? from + to : to === null ? rest.length : rest.indexOf(to);
  if (at < 0 || at > rest.length || at === from) return null;
  return [...rest.slice(0, at), id, ...rest.slice(at)];
}
