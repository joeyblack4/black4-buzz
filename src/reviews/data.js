// ---- Reviews: what the person reads and decides --------------------------------
// Reads go through the Black 4 MCP as the signed-in person. Decisions go
// through `decide_review_item`, an app-only tool, with the single-use decision
// token `open_review` hands this module in its result's `_meta`. The tokens
// live only in this closure: never logged, stored, put in a URL, rendered, or
// handed to anything else. A decision is sent only after `propose` (called by
// a person's click or key press) and its Undo window; disposing the module
// cancels every decision still waiting, so nothing is sent after that.


/** Buzz's web view, where it can show a page, else null. Buzz calls it available
 * only on a Mac, but the desktop app draws it on Windows too, and there a still
 * picture of the page is all a review has without it: no text to copy, no links,
 * nothing to open. Linux and Buzz in a web browser have no such view. */
const pageView = (browser, { navigator = globalThis.navigator, desktop = globalThis.isTauri } = {}) =>
  browser?.View && (browser.available || (desktop && /^Win/i.test(navigator?.platform ?? ""))) ? browser.View : null;

/** The Black 4 review card's private part of a tool result (Platform Control
 * REVIEW_CARD_META_KEY). */
const REVIEW_CARD_META = "ai.black4/review-card";
/** A decision waits this long for Undo before it is sent (the web's buffer). */
const REVIEW_UNDO_MS = 8 * 1000;
/** How long a decision may take before its outcome is unknown and read again. */
const REVIEW_DECIDE_TIMEOUT_MS = 30 * 1000;
/** A token this close to expiry is renewed (open_review again) before use. */
const REVIEW_TOKEN_RENEW_MS = 20 * 1000;
/** A review read this recently is shown again without asking. */
const REVIEW_FRESH_MS = 60 * 1000;
/** Refusals after which the review is read again for its new state. */
const REVIEW_CONFLICTS = Object.freeze(["stale_review", "decision_exists"]);
const REVIEW_TOKEN_CODES = Object.freeze(["decision_token_expired", "decision_token_used", "decision_token_invalid", "decision_token_required"]);
/** Decisions sent at once at most, leaving room for interactive reads. */
const REVIEW_PARALLEL = 3;
const REVIEW_REMOVE_REASON = "Removed from Not finished by a person in Reviews";
/** Reviews read again after one poll at most, when the queue stops listing what a card still shows as waiting. */
const REVIEW_MISSING_READS = 12;
const REVIEW_VERDICTS = Object.freeze(["approved", "changes_requested", "rejected"]);
const REVIEWS_HOME = "https://app.black4.ai/reviews";

/** A review link as a locator, never an authority: `{ kind: "queue",
 * businessId?, only?, picks? }` (`only`: just these reviews, as a message with several opens them; `picks`: which of their
 * decisions it linked, `[{ assetId, itemKey }]`) or `{ kind: "review", assetId, businessId?, itemKey?,
 * version? }`, or null for anything but the Black 4 review surface. */
function reviewLocator(target) {
  const safe = reviewUrl(target);
  if (!safe) return null;
  const url = new URL(safe);
  const businessId = url.searchParams.get("business") || undefined;
  const assetId = url.pathname.match(/^\/r\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!assetId) {
    const only = [...new Set((url.searchParams.get("only") ?? "").split(",").filter((id) => /^[a-zA-Z0-9_-]{1,100}$/.test(id)))].slice(0, 50);
    const picks = url.searchParams.getAll("pick").map((pick) => /^([a-zA-Z0-9_-]{1,100})(?:~(.{1,200}))?$/.exec(pick)).filter((pick) => pick && only.includes(pick[1])).slice(0, 50)
      .map(([, id, itemKey]) => (itemKey ? { assetId: id, itemKey } : { assetId: id }));
    return { kind: "queue", ...(businessId ? { businessId } : {}), ...(only.length ? { only } : {}), ...(only.length && picks.length ? { picks } : {}) };
  }
  const version = Number(url.searchParams.get("v"));
  return { kind: "review", assetId, ...(businessId ? { businessId } : {}),
    ...(url.searchParams.get("item") ? { itemKey: url.searchParams.get("item") } : {}),
    ...(Number.isInteger(version) && version > 0 ? { version } : {}) };
}

/** The address of a panel listing just these decisions, `[{ assetId, itemKey? }]`: one with no key is a review linked as
 * a whole, which lists all of its own and names none. The web's Reviews ignores both. */
const reviewSetLink = (decisions) => { const some = decisions.slice(0, 50);
  return `${REVIEWS_HOME}?only=${[...new Set(some.map((entry) => entry.assetId))].map(encodeURIComponent).join(",")}${some.map((entry) => `&pick=${encodeURIComponent(entry.itemKey ? `${entry.assetId}~${entry.itemKey}` : entry.assetId)}`).join("")}`; };

/** Whether a message linked this very decision. */
const reviewIsPicked = (picks, entry) => !!picks?.some((pick) => pick.assetId === entry.assetId && pick.itemKey === entry.key);
/** A message's reviews with only the decisions it linked. A review it linked as a whole keeps all of its own. */
function reviewPickedQueue(queue, picks) {
  if (!queue || !picks?.length) return queue;
  const reviews = (queue.reviews ?? []).map((review) => (picks.some((pick) => pick.assetId === review.assetId) && !picks.some((pick) => pick.assetId === review.assetId && !pick.itemKey)
    ? { ...review, items: (review.items ?? []).filter((item) => reviewIsPicked(picks, { assetId: review.assetId, key: item.key })) } : review)).filter((review) => review.items?.length);
  const total = reviews.reduce((sum, review) => sum + review.items.length, 0);
  return { ...queue, reviews, total, listed: total };
}

/** What a saved decision moves on to: the same review's next open decision, else the same job's next review, else
 * nothing. Another job's work is never put on screen by itself, with its Approve where the last one was.
 * `jobOf(entry)`: the job behind an entry; `done(id)`: already decided here; `listed`: only what `order` holds, for a list
 * that shows part of a review (a message's own decisions, or the ones assigned to me). */
function reviewAfter(review, item, order, { jobOf = reviewJobOf, done = () => false, listed = false } = {}) {
  if (!review || !item) return null;
  const at = review.items.findIndex((entry) => entry.key === item.key);
  const idOf = (entry) => reviewItemId(review.businessId, review.assetId, entry.key);
  const jobId = (entry) => jobOf({ businessId: review.businessId, assetId: review.assetId, job: entry.job ?? review.job, origin: entry.origin ?? review.origin })?.id;
  const job = jobId(item), elsewhere = (entry) => { const its = jobId(entry); return !!job && !!its && its !== job; };
  const own = [...review.items.slice(at + 1), ...review.items.slice(0, Math.max(at, 0))].find((entry) => entry.decidable === true && !entry.decision
    && !done(idOf(entry)) && !elsewhere(entry) && (!listed || order.some((shown) => shown.id === idOf(entry))));
  if (own) return { businessId: review.businessId, assetId: review.assetId, itemKey: own.key };
  const next = job ? order.find((entry) => entry.businessId === review.businessId && entry.assetId !== review.assetId && jobOf(entry)?.id === job && !done(entry.id)) : null;
  return next ? { businessId: next.businessId, assetId: next.assetId, itemKey: next.key } : null;
}

/** The link for one item, with its business so it opens without a lookup. */
function reviewLink({ assetId, businessId, itemKey, version } = {}) {
  if (!assetId) return businessId ? `${REVIEWS_HOME}?business=${encodeURIComponent(businessId)}` : REVIEWS_HOME;
  const url = new URL(`https://app.black4.ai/r/${encodeURIComponent(assetId)}`);
  if (version) url.searchParams.set("v", String(version));
  if (itemKey) url.searchParams.set("item", itemKey);
  if (businessId) url.searchParams.set("business", businessId);
  return url.href;
}

/** The version a link names, as a page's address carries it (`v`), on the entry it opens. Nothing for one from a list. */
const reviewLinkedAt = (v) => { const version = Number(v); return Number.isInteger(version) && version > 0 ? { kind: "review", version } : {}; };
/** The version shown, when the link that opened it names an older one; else null. A decision its agent left alone keeps
 * its own version while its review moves on, so a link to one decision goes by that decision. */
function reviewSinceLink(link, review, item) {
  const now = link?.itemKey ? item?.version : review?.version;
  return link?.kind === "review" && link.version && now > link.version ? now : null;
}

const reviewItemId = (businessId, assetId, key) => `${businessId}/${assetId}/${key}`;
const reviewAssetKey = (businessId, assetId) => `${businessId}/${assetId}`;

/** The host of a Buzz community, from a relay URL or Platform Control's
 * `relay:wss://host/` community id; "" when it is not one. */
function communityHost(value) {
  try { return new URL(String(value ?? "").replace(/^relay:/, "")).host.toLowerCase(); } catch { return ""; }
}

/** The one business recorded for the Buzz community at `host`, from a
 * `list_businesses` answer: { id, name }, or null when the community holds
 * none or several (several businesses may share one community). */
function reviewCommunityBusiness(result, host) {
  if (!host) return null;
  const value = readAnswer(result);
  const rows = (value?.data ?? value)?.businesses;
  if (!Array.isArray(rows)) return null;
  const here = rows.filter((row) => typeof row?.businessId === "string" && row.status !== "retired" && communityHost(row.buzzCommunity?.communityId) === host);
  return here.length === 1 ? { id: here[0].businessId, name: typeof here[0].name === "string" ? here[0].name : here[0].businessId } : null;
}

/** review_queue's answer as the plugin's own screens read it: its data, and
 * each review's capture (the desktop picture of the page its first listed item
 * opens on) from `_meta["ai.black4/review-card"].captures[assetId]`, which the
 * server keeps out of what a model reads. Never handed to an agent. */
function reviewQueueOf(result) {
  const value = readAnswer(result);
  const queue = value?.data && !value.kind ? value.data : value;
  const captures = result?._meta?.[REVIEW_CARD_META]?.captures;
  if (queue?.kind !== "black4_review_queue" || !captures || typeof captures !== "object") return queue;
  return { ...queue, reviews: (queue.reviews ?? []).map((review) => {
    const link = captures[review.assetId]?.desktop;
    return typeof link?.url === "string" && /^https:\/\//.test(link.url) ? { ...review, capture: { desktop: link } } : review;
  }) };
}

/** Everything waiting, in queue order, one entry per item: what next and
 * previous step through. Approved work that is blocked or stalled is not here. */
function reviewOrder(queue) {
  return reviewGroups(queue).flatMap((group) => group.items);
}
const reviewSaysWhose = (entry) => entry.assignedToMe !== null || Boolean(entry.assigneeUserId) || Boolean(entry.assigneeName);
/** Every waiting item in the order the server listed them. */
function reviewListed(queue) {
  const out = [];
  for (const review of queue?.reviews ?? []) {
    for (const item of review.items ?? []) {
      const assignee = reviewAssigneeOf(review, item);
      out.push({ id: reviewItemId(review.businessId, review.assetId, item.key), businessId: review.businessId, businessName: review.businessName,
        assetId: review.assetId, reviewTitle: review.title, key: item.key, version: item.version, title: item.title, question: item.question,
        stake: item.stake, age: item.age, brief: item.brief, workType: item.workType, threadId: item.threadId ?? review.threadId ?? null,
        targets: Array.isArray(item.targets) ? item.targets : null, change: item.change ?? null,
        madeBy: item.madeBy ?? review.madeBy ?? null, requestedBy: item.requestedBy ?? review.requestedBy ?? null, job: item.job ?? review.job ?? null,
        producer: item.producer ?? review.producer ?? null, origin: item.origin ?? review.origin ?? null,
        assigneeUserId: assignee.userId, assigneeName: assignee.name, assignedToMe: assignee.assignedToMe,
        area: typeof item.area === "string" && item.area.trim() ? item.area.trim() : (typeof item.card?.area === "string" && item.card.area.trim() ? item.card.area.trim() : null),
        testOnly: item.testOnly === true || review.testOnly === true,
        capture: item.capture && typeof item.capture === "object" ? item.capture : review.capture && typeof review.capture === "object" ? review.capture : null,
        goals: reviewGoalsOf(item.goals ?? review.goals), replaces: reviewReplaces(review) });
    }
  }
  // Once the server says whose some are, one it says nothing about is nobody's yet.
  if (out.some(reviewSaysWhose)) for (const entry of out) if (!reviewSaysWhose(entry)) entry.assignedToMe = false;
  return out;
}

// ---- assignees: scope Reviews & notifications to what belongs to you --------
const REVIEW_ASSIGNEE_ALL = "all";
const REVIEW_ASSIGNEE_MINE = "mine";
const REVIEW_ASSIGNEE_UNASSIGNED = "unassigned";

/** Normalizes assignee metadata from a review/item (gracefully null when an
 * older API omits it). Supports flat (`assigneeUserId`, `assigneeName`,
 * `assignedToMe`) and structured (`assignee: { userId, name, email }`) forms. */
function reviewAssigneeOf(review, item) {
  const rawUserId = item?.assigneeUserId ?? item?.assignee?.userId ?? item?.assignee?.id
    ?? review?.assigneeUserId ?? review?.assignee?.userId ?? review?.assignee?.id;
  const userId = typeof rawUserId === "string" && rawUserId.trim() ? rawUserId.trim().slice(0, 120) : null;
  const rawName = item?.assigneeName ?? item?.assignee?.name ?? item?.assignee?.email
    ?? review?.assigneeName ?? review?.assignee?.name ?? review?.assignee?.email;
  const name = typeof rawName === "string" && rawName.trim() ? plain(rawName, 120) || null : null;
  const assignedToMe = typeof item?.assignedToMe === "boolean"
    ? item.assignedToMe
    : typeof review?.assignedToMe === "boolean"
      ? review.assignedToMe
      : null;
  return { userId, name, assignedToMe };
}

/** Human-readable assignee label for a row or item, or "" when unassigned/absent. */
function reviewAssigneeLabel(entry) {
  if (!entry) return "";
  const assignedToMe = typeof entry.assignedToMe === "boolean" ? entry.assignedToMe : null;
  const name = typeof entry.assigneeName === "string" && entry.assigneeName.trim()
    ? entry.assigneeName.trim()
    : reviewAssigneeOf(null, entry).name;
  if (assignedToMe === true) return "Assigned to you";
  if (name) return `Assigned to ${name}`;
  return "";
}

/** True when the queue carries assignee metadata from the server. */
function reviewHasAssignees(queue) {
  if (!queue || typeof queue !== "object") return false;
  if (Number.isInteger(queue.assignedToMe) || Number.isInteger(queue.assignedToMeCount)) return true;
  return reviewListed(queue).some(reviewSaysWhose);
}

/** True when the queue has at least one unassigned waiting review alongside assignee metadata. */
function reviewHasUnassigned(queue) {
  if (!reviewHasAssignees(queue)) return false;
  return reviewListed(queue).some((entry) => {
    const whose = reviewAssigneeOf(null, entry);
    return !whose.userId && !whose.name && whose.assignedToMe !== true;
  });
}

/** Whether an entry matches the active assignee filter ("all", "mine", or "unassigned"). One that doesn't say whose it is (approved
 * work to follow up) is never hidden by "mine". */
function reviewMatchesAssignee(entry, assignee = REVIEW_ASSIGNEE_ALL) {
  if (assignee === REVIEW_ASSIGNEE_UNASSIGNED) {
    const whose = reviewAssigneeOf(null, entry);
    return !whose.userId && !whose.name && whose.assignedToMe !== true;
  }
  if (assignee !== REVIEW_ASSIGNEE_MINE) return true;
  const whose = reviewAssigneeOf(null, entry);
  return whose.assignedToMe === true || (whose.assignedToMe === null && !whose.userId && !whose.name);
}

/** Whose decisions Reviews shows: starts on yours ("Assigned to me") each Buzz session so it never stays stuck on
 * "All" across reloads or restarts (matching Jobs and Reports). The page, the side panel, the sidebar's count and
 * the dock's badge all read this one choice, so they always agree. */
const REVIEW_ASSIGNEE_KEY = "black4.reviews.assignee.v1";
function reviewAssigneeChoice(storage) {
  // Drop any legacy persisted "all" value from earlier builds so existing users start on "Assigned to me".
  try { (typeof storage === "function" ? storage() : storage)?.removeItem?.(REVIEW_ASSIGNEE_KEY); } catch {}
  const listeners = new Set();
  let value = REVIEW_ASSIGNEE_MINE;
  return {
    get: () => value,
    set(next) {
      const chosen = next === REVIEW_ASSIGNEE_ALL ? REVIEW_ASSIGNEE_ALL : next === REVIEW_ASSIGNEE_UNASSIGNED ? REVIEW_ASSIGNEE_UNASSIGNED : REVIEW_ASSIGNEE_MINE;
      if (chosen === value) return;
      value = chosen;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

/** Whether a review item should trigger an unread notification for the current
 * user: true when assigned to them, unassigned, or when assignee metadata is
 * absent (backward-compatible); false when explicitly assigned to someone else. */
function reviewNotifyRelevant(entry) {
  if (!entry || typeof entry !== "object") return false;
  const assignee = reviewAssigneeOf(null, entry);
  if (assignee.assignedToMe === true) return true;
  if (assignee.userId || assignee.name) return false;
  return true;
}

// ---- goals: work the reviews behind one goal first ----------------------------------
/** The Goal filter's values beside a goal's path (paths start with goals/). */
const REVIEW_ALL_GOALS = "all";
const REVIEW_NO_GOAL = "none";
/** The goals a review serves, as the queue lists them: `[{ path, title }]`. */
function reviewGoalsOf(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const goal of value) {
    const path = typeof goal?.path === "string" ? goal.path.trim().slice(0, 300) : "";
    if (!path || path === REVIEW_ALL_GOALS || path === REVIEW_NO_GOAL || out.some((known) => known.path === path)) continue;
    out.push({ path, title: plain(goal.title, 120) || path.replace(/^goals\//, "").replace(/\.md$/, "") });
  }
  return out;
}
/** How many reviews wait behind a choice, and how many of them are mine (left out by an older server, which doesn't say). */
const reviewChoiceCounts = (row) => ({ count: Number.isInteger(row?.reviews) && row.reviews > 0 ? row.reviews : 0, ...(Number.isInteger(row?.mine) && row.mine >= 0 ? { mine: row.mine } : {}) });
/** The Goal filter's choices, as the server counts them for this queue
 * (Platform Control's top-level `goals` and `noGoal`, which ignore the goal
 * asked for): `{ goals: [{ path, title, count }], noGoal }`. The queue is
 * capped, so the plugin never counts for itself. An older server sends none. */
function reviewGoalChoices(queue) {
  const goals = [];
  for (const goal of Array.isArray(queue?.goals) ? queue.goals : []) {
    const [known] = reviewGoalsOf([goal]);
    const counts = reviewChoiceCounts(goal);
    if (known && counts.count && !goals.some((other) => other.path === known.path) && goals.length < 100) goals.push({ ...known, ...counts });
  }
  return { goals, noGoal: Number.isInteger(queue?.noGoal) && queue.noGoal > 0 ? queue.noGoal : 0 };
}
/** The goal in force: the one chosen, while the queue still has it; else all.
 * With no goal anywhere in these entries there is no filter at all. */
function reviewGoalNow(choices, chosen) {
  if (!choices.goals.length || !chosen || chosen === REVIEW_ALL_GOALS) return REVIEW_ALL_GOALS;
  if (chosen === REVIEW_NO_GOAL) return choices.noGoal ? REVIEW_NO_GOAL : REVIEW_ALL_GOALS;
  return choices.goals.some((goal) => goal.path === chosen) ? chosen : REVIEW_ALL_GOALS;
}
/** The Job or Label filter's choices, as the server counts them (`jobs` and `labels`): `[{ id, name, count, mine }]`.
 * Labels are Black 4's own, so a customer's server sends none; an older server sends neither. A job with nothing
 * waiting is left out; a label stays at 0 (`none`), so the menu never vanishes because nobody has labelled a job here. */
function reviewNamedChoices(rows, { none = false } = {}) {
  const out = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = typeof row?.id === "string" ? row.id.trim().slice(0, 200) : "";
    const counts = reviewChoiceCounts(row);
    if (id && id !== REVIEW_ANY && (none || counts.count) && !out.some((other) => other.id === id) && out.length < 200) out.push({ id, name: plain(row.name, 120) || "Unnamed", ...counts });
  }
  return out;
}
const REVIEW_ANY = "all";
/** The job or label in force: the one chosen, while the queue still has it; else all. */
const reviewNamedNow = (choices, chosen) => (chosen && choices.some((choice) => choice.id === chosen) ? chosen : REVIEW_ANY);
/** What one menu offers: the counts of the list on screen (`now`), which follow the other menus' choices, plus the one
 * chosen when nothing is left behind it. Null when the queue has none at all, so a menu doesn't come and go with the others. */
function reviewMenuChoices(all, now, chosen) {
  if (!all.length) return null;
  if (!now || now.some((choice) => choice.id === chosen)) return now ?? all;
  const gone = all.find((choice) => choice.id === chosen);
  return gone ? [...now, { ...gone, count: 0, mine: 0 }] : now;
}
/** The Goal menu's choices in the same shape as the others, "No goal" last. */
function reviewGoalOptions({ goals, noGoal } = { goals: [], noGoal: 0 }) {
  if (!goals.length && !noGoal) return [];
  // Only how many serve no goal is known, not whose: beside counts of your own it shows none.
  const whose = goals.some((goal) => goal.mine !== undefined) ? { mine: 0 } : {};
  return [...goals.map(({ path, title, ...counts }) => ({ id: path, name: title, ...counts })), ...(noGoal ? [{ id: REVIEW_NO_GOAL, name: "No goal", count: noGoal, ...whose }] : [])];
}
/** Business areas listed by `review_queue.areas` (`[{ area, decisions }]`). */
function reviewAreaChoices(queue) {
  const out = [];
  for (const row of Array.isArray(queue?.areas) ? queue.areas : []) {
    const area = typeof row?.area === "string" ? row.area.trim().slice(0, 120) : "";
    const count = Number.isInteger(row?.decisions) && row.decisions > 0 ? row.decisions : 0;
    if (area && area !== REVIEW_ANY && count && !out.some((other) => other.id === area) && out.length < 100) {
      out.push({ id: area, name: plain(area, 120) || area, count });
    }
  }
  return out;
}
/** Whether an entry matches the active area filter. */
function reviewServesArea(entry, area) {
  if (!area || area === REVIEW_ANY) return true;
  const mine = typeof entry?.area === "string" ? entry.area.trim() : (typeof entry?.card?.area === "string" ? entry.card.area.trim() : "");
  return mine ? mine.toLowerCase() === String(area).trim().toLowerCase() : true;
}

/** Whether an entry serves `goal` (a path, "none" or "all"). */
function reviewServes(entry, goal) {
  if (!goal || goal === REVIEW_ALL_GOALS) return true;
  if (goal === REVIEW_NO_GOAL) return !entry.goals?.length;
  return !!entry.goals?.some((candidate) => candidate.path === goal);
}
/** Whether a waiting or follow-up entry matches a free-text search query
 * (title, question, review title, brief, business, job, goals, maker, assignee,
 * waiting-on note, or target tool). */
function reviewMatchesSearch(entry, query) {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  if (!entry) return false;
  const destination = reviewDestination(entry);
  const madeBy = typeof entry.madeBy === "string"
    ? entry.madeBy
    : [entry.madeBy?.name, entry.madeBy?.agent].filter(Boolean).join(" ");
  const job = entry.producer?.job ?? entry.job ?? null;
  const haystack = [
    entry.title,
    entry.question,
    entry.reviewTitle,
    entry.brief,
    entry.businessName,
    entry.workType,
    entry.assigneeName,
    entry.requestedBy,
    madeBy,
    entry.producer?.agent,
    entry.producer?.requestedBy,
    job?.jobName,
    entry.waitingOn,
    entry.why,
    destination?.name,
    destination?.shortLabel,
    ...(Array.isArray(entry.goals) ? entry.goals.map((g) => `${g?.title ?? ""} ${g?.path ?? ""}`) : []),
  ].filter(Boolean).join(" ").toLowerCase();
  return haystack.includes(q);
}

/** What a person works through, in queue order: one business (or all), one
 * goal (or all), one assignee scope (all or mine), and an optional search query.
 * Next, previous, bulk approve and the counts use this. */
function reviewShown(queue, { businessId = null, goal = REVIEW_ALL_GOALS, assignee = REVIEW_ASSIGNEE_ALL, search = "" } = {}) {
  return reviewOrder(queue).filter((entry) => (!businessId || entry.businessId === businessId) && reviewServes(entry, goal) && reviewMatchesAssignee(entry, assignee) && reviewMatchesSearch(entry, search));
}

/** Why approved work sits in "Approved, not finished": the line under its
 * title. Platform Control lists it once nothing has happened to it for ten
 * minutes. Its change already ran (`attempt` ran or uncertain) with no report
 * since, or it was picked up and went quiet, or nobody picked it up. Only the
 * last is "Not started": calling a write that ran "Not started" sends people
 * to rerun it. */
function reviewStalledWhy(entry) {
  const who = entry.waitingOn ? `waiting on ${entry.waitingOn}` : null;
  const inFlight = entry.changeState === "doing" || entry.changeState === "waiting";
  const serverText = !inFlight && typeof entry.resultText === "string" ? plain(entry.resultText, 180) : "";
  if (serverText) return [serverText, who].filter(Boolean).join(" · ");
  if (entry.changeState === "doing") return `Started, no report since · ${who ?? "nobody has reported it"}`;
  if (entry.changeState === "waiting") return `Not started · ${who ?? "nobody has picked it up"}`;
  if (entry.changeState === "unsure") return `We're not sure it went out · ${who ?? "nobody has checked it"}`;
  if (entry.changeState === "failed") return `Couldn't finish · ${who ?? "nobody has reported it"}`;
  if (entry.changeState === "done") return `Done · ${who ?? "nobody has reported it"}`;
  if (entry.attempt === "ran") return `Ran, not reported · ${who ?? "nobody has reported it"}`;
  if (entry.attempt === "uncertain") return `We're not sure it went out · ${who ?? "nobody has checked it"}`;
  if (entry.status === "in_progress") return `Started, no report since · ${who ?? "nobody has reported it"}`;
  return `Not started · ${who ?? "nobody has picked it up"}`;
}

/** Approved work that still needs someone, for the Follow-up list: nothing in
 * it waits for a decision. Work an agent reported it could not finish comes
 * first (its group says so; `why` adds who it waits on). `total` is the server's count when nothing was filtered out (it lists
 * only the newest), else what is shown. */
function reviewFollowUps(queue, { businessId = null, goal = REVIEW_ALL_GOALS, assignee = REVIEW_ASSIGNEE_ALL, search = "" } = {}) {
  const searching = Boolean(String(search ?? "").trim());
  const lane = (entries, count, stuck) => {
    const all = Array.isArray(entries) ? entries : [];
    const shown = all.filter((entry) => (!businessId || entry.businessId === businessId)
      // The server narrows approved work by the goal asked for and doesn't list each one's goals.
      && (goal === REVIEW_ALL_GOALS || (queue?.goal === goal && !Array.isArray(entry.goals)) || reviewServes({ goals: reviewGoalsOf(entry.goals) }, goal))
      && reviewMatchesAssignee(entry, assignee) && reviewMatchesSearch(entry, search));
    return { entries: shown.map((entry) => ({ ...entry, id: reviewItemId(entry.businessId, entry.assetId, entry.key), stuck,
      // Reported as not finished, though its change ran or may have run: the row says so, since it can't be removed.
      why: stuck ? [typeof entry.resultText === "string" && entry.resultText.trim() ? plain(entry.resultText, 180)
        : { ran: "Ran", uncertain: "We're not sure it went out", running: "Being sent" }[entry.attempt], entry.waitingOn ? `Waiting on ${plain(entry.waitingOn, 80)}` : null].filter(Boolean).join(" · ") || null : reviewStalledWhy(entry) })),
      total: !searching && shown.length === all.length && Number.isInteger(count) ? Math.max(count, all.length) : shown.length };
  };
  const stuck = lane(queue?.blocked, queue?.blockedTotal, true);
  const open = lane(queue?.stalled, queue?.stalledTotal, false);
  return { stuck, open, total: stuck.total + open.total };
}

/** What a decided item's state means, in one plain sentence. When the server
 * sends `resultText`, show that exact customer-safe sentence without computing
 * anything locally. `follow` is the item's Follow-up entry when it has one. */
function reviewAfterApproval(decision, follow = null) {
  if (!decision) return null;
  const serverText = typeof decision.resultText === "string" ? decision.resultText.trim() : "";
  if (serverText) {
    const who = decision.verdict === "approved" && decision.changeState !== "done" && follow?.waitingOn
      ? ` Waiting on ${plain(follow.waitingOn, 80)}.` : "";
    return `${serverText}${who}`;
  }
  if (decision.verdict !== "approved") return null;
  const who = follow?.waitingOn ? ` Waiting on ${plain(follow.waitingOn, 80)}.` : "";
  const status = decision.executionStatus;
  if (status === "completed") return decision.releaseOutcome === "did_not_go_live" ? "The agent finished its work, but the change isn't live." : null;
  if (status === "not_applicable") return null;
  if (status === "blocked") {
    return `${decision.releaseOutcome === "went_live" ? "The change is live, but the agent couldn't finish checking it."
      : decision.releaseOutcome === "did_not_go_live" ? "The agent couldn't make this change, so it isn't live."
        : "The agent couldn't finish this change."} Your team's approval is saved, so there's nothing to decide here.${who}`;
  }
  if (follow?.attempt === "ran") return `The change ran, but nobody has confirmed the result yet.${who}`;
  if (status === "in_progress") return follow ? `An agent started this change but hasn't reported back.${who}` : "An agent is making the change now.";
  return `Approving gives permission. An agent still has to make the change${follow ? `, and nobody has started it.${who}` : "."}`;
}

/** The queue grouped by business, in the order businesses first appear. */
function reviewGroups(queue) {
  const groups = new Map();
  for (const entry of reviewListed(queue)) {
    if (!groups.has(entry.businessId)) groups.set(entry.businessId, { businessId: entry.businessId, businessName: entry.businessName, items: [] });
    groups.get(entry.businessId).items.push(entry);
  }
  // Similar work side by side: within a business, items of one work type
  // together, in the order each type first waits.
  for (const group of groups.values()) {
    const first = new Map();
    group.items.forEach((entry, index) => { if (!first.has(entry.workType)) first.set(entry.workType, index); });
    group.items = group.items.map((entry, index) => ({ entry, index })).sort((a, b) => first.get(a.entry.workType) - first.get(b.entry.workType) || a.index - b.index).map(({ entry }) => entry);
  }
  return [...groups.values()];
}

/** Every business with decisions waiting, with how many: `[{ businessId,
 * businessName, count }]`. The queue lists at most 50 items, so counting what
 * it lists shows too few and drops businesses: the server's own `businesses`
 * counts come first. An older server sends none; then what is listed is
 * counted, which is all there is. `mine`: those assigned to this person. */
function reviewBusinessCounts(queue) {
  const listedMine = new Map(), told = reviewHasAssignees(queue);
  for (const entry of reviewListed(queue)) if (reviewMatchesAssignee(entry, REVIEW_ASSIGNEE_MINE)) listedMine.set(entry.businessId, (listedMine.get(entry.businessId) ?? 0) + 1);
  if (Array.isArray(queue?.businesses)) {
    const out = [];
    for (const business of queue.businesses) {
      const businessId = typeof business?.businessId === "string" ? business.businessId : "";
      const count = Number.isInteger(business?.decisions) && business.decisions > 0 ? business.decisions : 0;
      if (!businessId || !count || out.some((known) => known.businessId === businessId) || out.length >= 200) continue;
      const mine = Number.isInteger(business.mine) && business.mine >= 0 ? business.mine : told ? listedMine.get(businessId) ?? 0 : count;
      out.push({ businessId, businessName: plain(business.businessName, 120) || businessId, count, mine });
    }
    return out;
  }
  return reviewGroups(queue).map((group) => ({ businessId: group.businessId, businessName: group.businessName, count: group.items.length, mine: listedMine.get(group.businessId) ?? 0 }));
}
/** How many decisions wait across every business, for the assignee scope in force. */
function reviewWaitingCount(queue, assignee = REVIEW_ASSIGNEE_ALL) {
  if (Number.isInteger(queue?.total) && (assignee !== REVIEW_ASSIGNEE_MINE || !reviewHasAssignees(queue))) return Math.max(0, queue.total);
  return reviewBusinessCounts(queue).reduce((sum, business) => sum + (assignee === REVIEW_ASSIGNEE_MINE ? business.mine : business.count), 0);
}

/** A title that names no decision ("Review this document"): the review's own
 * title says more. */
const REVIEW_GENERIC_TITLE = /^(?:please\s+)?review\s+(?:this|the)\s+(?:document|report|draft|page|file|work|change)s?\.?$/i;
/** What a decision is called: its question, else its title; a generic one
 * gives way to the review's title. */
function reviewHeadline({ question, title, reviewTitle } = {}) {
  const own = String(question || title || "").trim();
  return own && REVIEW_GENERIC_TITLE.test(own) && reviewTitle ? String(reviewTitle) : own || String(reviewTitle || "");
}

/** The system approving writes to, named only from the pinned request (never
 * from the action sentence), as Platform Control's review screen names it:
 * `{ name, state: "known" | "erased" | "report" }`, or null when nothing is
 * pinned. `report`: a document's feedback, which writes nothing. */
const REVIEW_PROVIDER_NAMES = Object.freeze({
  black4: "Black 4",
  "google-tag-manager": "Google Tag Manager", "google-ads": "Google Ads", "google-analytics": "Google Analytics", "search-console": "Google Search Console",
  "google-workspace": "Google Workspace", "google-marketing": "Google Marketing", "google-calendar": "Google Calendar", "google-drive": "Google Drive",
  "google-docs": "Google Docs", "google-sheets": "Google Sheets", "google-slides": "Google Slides", "microsoft-graph": "Microsoft 365",
  "microsoft-ads": "Microsoft Advertising", "bing-ads": "Microsoft Advertising", "prismic-mcp": "Prismic",
  "zoho-crm": "Zoho CRM", "zoho-campaigns": "Zoho Campaigns",
  acumatica: "Acumatica", ahrefs: "Ahrefs", airtable: "Airtable", asana: "Asana", canva: "Canva", framer: "Framer",
  github: "GitHub", gitlab: "GitLab", google: "Google", granola: "Granola", hubspot: "HubSpot", klaviyo: "Klaviyo", linear: "Linear",
  meta: "Meta", microsoft: "Microsoft", notion: "Notion", prismic: "Prismic", salesforce: "Salesforce", shopify: "Shopify",
  slack: "Slack", stripe: "Stripe", trello: "Trello", twitter: "X", x: "X", woocommerce: "WooCommerce", wordpress: "WordPress",
  zoho: "Zoho", linkedin: "LinkedIn",
});
const BLACK4_WORK_TYPES = Object.freeze({
  job_review: "Jobs", standing_work: "Jobs", black4_job: "Jobs",
  skill_upkeep: "Skills", black4_skill: "Skills", skill_note: "Skill notes",
  meaning: "Meaning", black4_meaning: "Meaning",
  context_switch: "Context", black4_context: "Context", managed_app_release: "Apps",
});
const BLACK4_AREAS = Object.freeze({
  "agent jobs": "Jobs", "black 4 jobs": "Jobs", "standing work": "Jobs", jobs: "Jobs",
  "skill library": "Skills", "black 4 skills": "Skills", skills: "Skills", "skill notes": "Skill notes",
  meaning: "Meaning", "semantic views": "Meaning",
  "black 4 context": "Context", "context source": "Context", "managed apps": "Apps",
});
function reviewBlack4Detail(endpoint, connection) {
  const path = String(endpoint ?? "").trim().toLowerCase();
  if (path.startsWith("/standing-work/")) return "Jobs";
  if (/^\/skills\/[^/]+\/notes\//.test(path)) return "Skill notes";
  if (path.startsWith("/skills/")) return "Skills";
  if (path.startsWith("/meaning/")) return "Meaning";
  if (path.startsWith("/managed-app/")) return "Apps";
  if (path.startsWith("/context/")) return "Context";
  const label = String(connection ?? "").trim().toLowerCase();
  if (label === "black 4 jobs" || label === "jobs") return "Jobs";
  if (label === "skill notes") return "Skill notes";
  if (label === "black 4 skill library" || label === "skills") return "Skills";
  if (label === "meaning") return "Meaning";
  if (label === "managed apps" || label === "apps") return "Apps";
  if (label === "context source" || label === "context") return "Context";
  return null;
}
function reviewLogoFor(key, name = "") {
  const normalized = String(key ?? "").toLowerCase().trim().replace(/[\s_]+/g, "-").replace(/^catalog-/, "");
  if (normalized === "prismic-mcp") return REVIEW_PROVIDER_LOGOS.prismic ?? null;
  if (/^(?:bing-ads|microsoft-ads)(?:-|$)/.test(normalized)) return REVIEW_PROVIDER_LOGOS.microsoft ?? null;
  const logoKey = Object.keys(REVIEW_PROVIDER_LOGOS)
    .filter((candidate) => normalized === candidate || normalized.startsWith(`${candidate}-`))
    .sort((a, b) => b.length - a.length)[0]
    ?? (name.startsWith("Google ") ? "google" : name.startsWith("Microsoft ") ? "microsoft" : name.startsWith("Zoho ") ? "zoho" : null);
  return logoKey ? REVIEW_PROVIDER_LOGOS[logoKey] : null;
}
/** The system a connection's own name holds, wherever it sits ("acme-bakery-google-ads-company": Google Ads), or null.
 * The longest name wins, so Google Ads beats Google. */
function reviewProviderWithin(slug) {
  const words = `-${String(slug ?? "").toLowerCase().trim().replace(/[\s_:]+/g, "-")}-`;
  return Object.keys(REVIEW_PROVIDER_NAMES)
    .filter((key) => key !== "black4" && key !== "x" && words.includes(`-${key}-`))
    .sort((a, b) => b.length - a.length)[0] ?? null;
}
function reviewTargetFromSlug(raw) {
  const normalize = (value) => String(value).toLowerCase().trim().replace(/[\s_]+/g, "-");
  if (String(raw).startsWith("black4:")) {
    const token = normalize(String(raw).slice("black4:".length));
    const detail = ({ jobs: "Jobs", job: "Jobs", "standing-work": "Jobs", skills: "Skills", skill: "Skills", "skill-notes": "Skill notes", meaning: "Meaning", apps: "Apps", "managed-app": "Apps", context: "Context", goals: "Goals", roadmap: "Roadmap" })[token] ?? null;
    return { key: "black4", name: "Black 4", detail, systemObject: true };
  }
  const stripped = normalize(String(raw).replace(/^treg:/i, "")).replace(/^(?:catalog|connection|conn)-/, "");
  let key = stripped;
  if (/^google-ads(?:-|$)/.test(stripped)) key = "google-ads";
  else if (/^(?:ga4|google-analytics)(?:-|$)/.test(stripped)) key = "google-analytics";
  else if (/^(?:google-)?search-console(?:-|$)/.test(stripped)) key = "search-console";
  else if (/^google-tag-manager(?:-|$)/.test(stripped)) key = "google-tag-manager";
  else if (/^(?:bing-ads|microsoft-ads)(?:-|$)/.test(stripped)) key = "microsoft-ads";
  else {
    const prefix = Object.keys(REVIEW_PROVIDER_LOGOS)
      .filter((candidate) => candidate !== "black4" && (stripped === candidate || stripped.startsWith(`${candidate}-`)))
      .sort((a, b) => b.length - a.length)[0];
    if (prefix) key = prefix;
    else {
      const segs = stripped.split("-");
      const token = Object.keys(REVIEW_PROVIDER_LOGOS).find((candidate) => candidate !== "black4" && candidate !== "x" && candidate !== "google" && !candidate.includes("-") && segs.includes(candidate));
      if (token) key = token;
    }
  }
  const family = key.split("-")[0];
  const name = REVIEW_PROVIDER_NAMES[key] ?? REVIEW_PROVIDER_NAMES[family] ?? (String(raw).startsWith("treg:") ? plain(String(raw).slice(5), 60) : null);
  return name ? { key, name, systemObject: false } : null;
}
function reviewDestinationFromTargets(targets) {
  const resolved = [];
  const seen = new Set();
  for (const target of targets) {
    if (!target || typeof target !== "object") continue;
    let key = String(target.key ?? "").trim().toLowerCase();
    let rawName = String(target.name ?? "").trim();
    if (!key && !rawName) continue;
    // A connection named after the customer, with no name of its own: call it by its system.
    if (key && (!rawName || rawName.toLowerCase() === key) && !REVIEW_PROVIDER_NAMES[key]) {
      const provider = reviewProviderWithin(key);
      if (provider) { key = provider; rawName = REVIEW_PROVIDER_NAMES[provider]; }
    }
    const systemObject = Boolean(target.systemObject || key === "black4");
    const detail = typeof target.detail === "string" && target.detail.trim() ? plain(target.detail, 60) : null;
    const label = systemObject ? (detail ? `Black 4 · ${detail}` : "Black 4") : plain(rawName || REVIEW_PROVIDER_NAMES[key] || key, 60);
    const id = systemObject ? `black4:${detail ?? ""}` : key || label.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    resolved.push({ key: key || "unknown", label, logo: systemObject ? null : reviewLogoFor(key, label), systemObject });
  }
  if (!resolved.length) return null;
  const system = resolved.map((entry) => entry.label).join(" + ");
  const logos = resolved.map((entry) => entry.logo).filter(Boolean);
  const systemObject = resolved.every((entry) => entry.systemObject);
  return {
    name: `Updates ${system}`,
    system,
    shortLabel: system,
    logo: logos[0] ?? null,
    logos,
    systemObject,
    state: "known",
  };
}
function reviewDestination(item) {
  if (!item || typeof item !== "object") return null;
  const change = item.change;
  if (change && typeof change === "object" && change.erased) {
    return { name: "Request erased · never runs", state: "erased" };
  }
  if (Array.isArray(item.targets) && item.targets.length) {
    const fromTargets = reviewDestinationFromTargets(item.targets);
    if (fromTargets) return fromTargets;
  }
  if (change && typeof change === "object") {
    const normalize = (value) => String(value).toLowerCase().trim().replace(/[\s_]+/g, "-");
    const recorded = String((change.connector === "treg" ? change.connection : change.connector) ?? "").trim();
    if (recorded) {
      let key = normalize(recorded).replace(/^catalog-/, "");
      const endpoint = String(change.endpoint ?? "");
      if (key === "black4") {
        const detail = reviewBlack4Detail(endpoint, change.connection);
        return reviewDestinationFromTargets([{ key: "black4", name: "Black 4", detail, systemObject: true }]);
      }
      if (change.connector === "treg") {
        // Treg connection keys often start with a customer's name: the pinned path names the service.
        const path = endpoint.toLowerCase().split("?")[0];
        const family = path.match(/^\/([^/]+)(?:\/|$)/)?.[1];
        if (/^\/tagmanager\/v2(?:\/|$)/.test(path)) key = "google-tag-manager";
        else if (/^\/crm\/v3\/(?:objects|properties|associations|schemas)(?:\/|$)/.test(path)) key = "hubspot";
        else if (/^\/admin\/api\//.test(path)) key = "shopify";
        else if (/^\/services\/data\/v[\d.]+\//.test(path)) key = "salesforce";
        else if (/^\/wp-json\//.test(path)) key = "wordpress";
        else if (family && Object.hasOwn(REVIEW_PROVIDER_NAMES, family)) key = family;
      }
      if (/^google-ads(?:-|$)/.test(key)) key = "google-ads";
      else if (/^(?:ga4|google-analytics)(?:-|$)/.test(key)) key = "google-analytics";
      else if (/^google-search-console(?:-|$)/.test(key)) key = "search-console";
      else if (/^google-tag-manager(?:-|$)/.test(key)) key = "google-tag-manager";
      else if (key === "prismic-mcp") key = "prismic";
      else if (key === "google-marketing") {
        // A hostname in the pinned request, not the agent's words.
        let host = "";
        try { host = new URL(endpoint).hostname; } catch {}
        if (host === "googleads.googleapis.com") key = "google-ads";
        else if (["analyticsdata.googleapis.com", "analyticsadmin.googleapis.com"].includes(host)) key = "google-analytics";
        else if (/^searchconsole\.googleapis\.com$/.test(host)) key = "search-console";
        else if (host === "tagmanager.googleapis.com") key = "google-tag-manager";
      }
      const family = key.split("-")[0];
      const name = REVIEW_PROVIDER_NAMES[key] ?? REVIEW_PROVIDER_NAMES[family] ?? plain(recorded, 60);
      const logo = reviewLogoFor(key, name);
      return { name: `Updates ${name}`, system: name, shortLabel: name, logo, logos: logo ? [logo] : [], systemObject: false, state: "known" };
    }
  }
  if (Array.isArray(item.brief?.connections) && item.brief.connections.length) {
    const parsed = item.brief.connections.map(reviewTargetFromSlug).filter(Boolean);
    const fromConnections = reviewDestinationFromTargets(parsed);
    if (fromConnections) return fromConnections;
  }
  if (item.brief?.hubspotCreatedContactMarketing) {
    return reviewDestinationFromTargets([{ key: "hubspot", name: "HubSpot" }]);
  }
  const wt = String(item.workType ?? "").trim().toLowerCase();
  if (wt && Object.hasOwn(BLACK4_WORK_TYPES, wt)) {
    return reviewDestinationFromTargets([{ key: "black4", name: "Black 4", detail: BLACK4_WORK_TYPES[wt], systemObject: true }]);
  }
  const isPureReport = item.brief?.reviewType === "report" && !(typeof item.card?.question === "string" && item.card.question.trim());
  const area = typeof item.card?.area === "string" ? item.card.area.trim().toLowerCase() : "";
  if (!isPureReport && area && Object.hasOwn(BLACK4_AREAS, area)) {
    return reviewDestinationFromTargets([{ key: "black4", name: "Black 4", detail: BLACK4_AREAS[area], systemObject: true }]);
  }
  if (item.workType === "document_feedback") return { name: "Writes nothing", state: "report" };
  return null;
}

/** One short line of `text`: its first sentence when that says enough, else
 * cut at a word. The whole of it is on the opened item. */
function reviewShort(text, max = 80) {
  const line = plain(text, 1000).replace(/\s+/g, " ");
  const sentence = /^.{12,}?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
  if (sentence.length <= max) return sentence.replace(/(?<!\.)\.$/, "");
  const cut = sentence.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  // Never ends on a dangling "and the".
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/(?:[\s,;:·–—-]+(?:and|or|the|a|an|of|to|for|in|on|with|by|from))*[\s,;:·–—-]*$/i, "")}…`;
}
/** What a decision is about when no system's logo says it: a glyph for its
 * tile and a word for its line. First match on the kind of work. */
const REVIEW_KINDS = Object.freeze([
  [/document|report|feedback/, "list", "Document"],
  [/email|newsletter|message|sms/, "message", "Message"],
  [/paid|media|_ads?\b|ads?_|campaign|bid/, "radar", "Ads"],
  [/seo|search|keyword/, "search", "Search"],
  [/storefront|content|page|site|product|catalog|post|social/, "edit", "Content"],
  [/price|pricing|invoice|billing|payment|budget/, "money", "Money"],
  [/contact|crm|lead|customer/, "people", "Contacts"],
  [/data|warehouse|metric|query/, "server", "Data"],
  [/code|release|deploy|pull_request/, "terminal", "Code"],
  [/skill|job|standing_work/, "robot", "Agents"],
]);
/** A queue row, the same shape whatever the item: `title` (two lines at
 * most), `line` (where it lands, then which work it belongs to or why, or who
 * it waits on), and its tile: the system's `logo` or a `glyph`, never neither.
 * `twin`: another row has this title, so approved work names its review too.
 * Built from the queue alone, so opening an item never reshuffles its row. */
function reviewRow(entry, { twin = false } = {}) {
  const destination = reviewDestination(entry);
  const known = destination?.state === "known" ? destination : null;
  const work = String(entry.workType ?? "").toLowerCase();
  const [, glyph = "decisions", word = null] = REVIEW_KINDS.find(([kind]) => work && kind.test(work)) ?? [];
  const full = reviewHeadline({ question: entry.question, title: entry.title, reviewTitle: entry.reviewTitle }) || "Untitled decision";
  // "Job review: Weekly sweep (v3)" is, for a person, the weekly sweep: it tells two decisions with one title apart.
  const parent = plain(entry.reviewTitle, 300).replace(/^(?:job|skill) review:\s*/i, "").replace(/\s*\(v\d+\)$/i, "");
  const within = parent && parent.toLowerCase() !== full.toLowerCase() ? reviewShort(parent, 56) : null;
  // Approved work says who it waits on (`why`, from reviewFollowUps); a decision, its reason.
  const about = "stuck" in entry ? [twin ? within : null, entry.why ?? "No agent assigned"] : [within ?? reviewShort(entry.brief, 64)];
  return { title: reviewShort(full, 72), full, line: [known?.shortLabel ?? word, ...about].filter(Boolean).join(" · "), logo: known?.logo ?? null, destination: known, glyph };
}

/** Where a review came from, when the server says (staff only): the Buzz
 * thread and the job run that made it. Flat fields: `threadId`, and `job`
 * { jobId, jobName, runId, startedAt }. */
function reviewOrigin(review, item) {
  const text = (value) => (typeof value === "string" && value.trim() ? plain(value, 200) : undefined);
  const job = item?.job ?? review?.job ?? null;
  const out = {
    threadId: text(item?.threadId ?? review?.threadId),
    jobId: text(job?.jobId),
    jobName: text(job?.jobName),
    runId: text(job?.runId),
  };
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value));
}

/** The job behind a review, `{ id, name }`, when the answer names it. Black 4 staff get it on every
 * review; a customer's answer leaves it out, and reviewJobs finds it. */
function reviewJobOf(review, item) {
  const job = item?.job ?? review?.job ?? item?.origin?.job ?? review?.origin?.job;
  const id = job?.jobId ?? job?.id;
  if (typeof id !== "string" || !id.trim()) return null;
  return { id: id.trim(), name: plain(job.jobName ?? job.name ?? "", 200) || "Job" };
}

/** Finds the job behind a review from the business's own list (list_reviews names it for everyone who
 * may see the review). One read per business, again after a minute only for a review it doesn't hold. */
function reviewJobs(call, { now = () => Date.now(), keepMs = 60_000 } = {}) {
  let held = new Map(); // businessId -> { at, jobs, reading }
  const of = (businessId) => { if (!held.has(businessId)) held.set(businessId, { at: 0, jobs: new Map(), reading: null }); return held.get(businessId); };
  return {
    note(businessId, assetId, job) { if (businessId && assetId && job?.id) of(businessId).jobs.set(assetId, { id: job.id, name: job.name || "Job" }); },
    peek: (businessId, assetId) => held.get(businessId)?.jobs.get(assetId) ?? null,
    /** The list named this review, so no job there means it has none. */
    knows: (businessId, assetId) => held.get(businessId)?.jobs.has(assetId) ?? false,
    async find(businessId, assetId) {
      const known = held, entry = of(businessId);
      if (entry.jobs.has(assetId)) return entry.jobs.get(assetId);
      if (entry.reading || now() - entry.at >= keepMs) {
        entry.reading ??= (async () => {
          try {
            const answer = await call("list_reviews", { businessId, limit: 100 });
            const value = answer?.isError ? null : readAnswer(answer);
            for (const row of (value?.data ?? value)?.reviews ?? []) {
              if (typeof row?.id !== "string" || entry.jobs.has(row.id)) continue;
              entry.jobs.set(row.id, reviewJobOf({ job: row.job ?? row.producer?.job }));
            }
          } catch { /* the review reads fine without it */ } finally { entry.at = now(); entry.reading = null; }
        })();
        await entry.reading;
      }
      // Signed out meanwhile: nothing of the last account comes back.
      return known === held ? entry.jobs.get(assetId) ?? null : null;
    },
    reset() { held = new Map(); },
  };
}

/** `madeBy` as words: the agent key Platform Control appends
 * (" [nostr:<hex>]") is left out; the key is shown as the agent's profile. */
function reviewMadeBy(value) {
  if (typeof value !== "string") return undefined;
  return plain(value.replace(/\s*\[nostr:[0-9a-f]{64}\]\s*$/i, ""), 160) || undefined;
}

/** Who made a review item and what set it off, for its byline:
 * `{ maker: { name, pubkey?, signed, app?, person?, personVerified, agent },
 * origin: { kind: job | request | unknown, text, threadId? } }`.
 * Reads Platform Control's `producer` and `origin` (review-artifact slice A):
 * `pubkey` only when the agent's request was signed (`verified.agentKey`), and
 * `signed` only then; everything else is as the agent reported it. Without
 * them, `madeBy` is shown whole (nothing is parsed out of it), with `job`,
 * `requestedBy` and `threadId`. */
function reviewByline(review, item) {
  const text = (value, max = 160) => (typeof value === "string" && value.trim() ? plain(value, max) : undefined);
  const key = (value) => (/^[0-9a-f]{64}$/i.test(String(value ?? "")) ? String(value).toLowerCase() : undefined);
  const producer = item?.producer ?? review?.producer;
  const said = item?.origin ?? review?.origin;
  const job = item?.job ?? review?.job;
  const threadId = text(said?.threadId ?? item?.threadId ?? review?.threadId, 200);
  const requestedBy = text(item?.requestedBy ?? review?.requestedBy, 120);
  let maker;
  if (producer && typeof producer === "object") {
    const verified = producer.verified ?? {};
    const pubkey = verified.agentKey === true ? key(producer.agentKey) : undefined;
    const model = text(producer.model, 60);
    // "agent" is Platform Control's word for a signed agent whose app it
    // could not name (black4McpHarness), not a harness: it is left out.
    const app = text(producer.app, 60)?.replace(/^agent$/i, "") || undefined;
    maker = { name: text(producer.agent, 80) ?? reviewMadeBy(item?.madeBy ?? review?.madeBy) ?? "An agent", agent: true, signed: !!pubkey,
      ...(pubkey ? { pubkey } : {}),
      ...(model || app ? { app: model && app ? `${model} via ${app}` : model ?? app } : {}),
      ...(text(producer.person, 120) ? { person: text(producer.person, 120), personVerified: verified.person === true } : {}) };
  } else maker = { name: reviewMadeBy(item?.madeBy ?? review?.madeBy) ?? "Unknown maker", agent: false, signed: false };
  let origin;
  const kind = said && typeof said === "object" ? said.kind : undefined;
  if (kind === "job" || (!kind && job && (job.jobName || job.jobId))) {
    const run = kind === "job" ? said.job : job;
    origin = { kind: "job", text: `Scheduled job ${text(run?.jobName, 80) ?? text(run?.jobId, 80) ?? ""}`.trim() };
  // An older item's requestedBy "proactive" said nobody asked (retired 2026-11-28): it names no one.
  } else if (kind === "request" || (!kind && requestedBy && !/^proactive$/i.test(requestedBy))) {
    origin = { kind: "request", text: `Asked by ${text(kind === "request" ? said.requestedBy : requestedBy, 120) ?? "someone"}` };
  } else origin = { kind: "unknown", text: "What started it was not recorded" };
  if (threadId) origin.threadId = threadId;
  return { maker, origin };
}

/** What Black 4 found in the work when it was published, for this item: what to look at first, then notes.
 * Null when the server sent no checks (a customer's view, an older server). */
function reviewChecks(review, item) {
  const checks = review?.checks;
  if (!checks || typeof checks !== "object") return null;
  const hasFindings = Array.isArray(checks.findings);
  const found = hasFindings ? checks.findings : [];
  const here = found.filter((entry) => typeof entry?.message === "string" && entry.message.trim() && (!entry.itemKey || entry.itemKey === item?.key))
    .map((entry) => ({ message: entry.message.trim(), fix: typeof entry.fix === "string" ? entry.fix.trim() : "", warning: entry.severity === "warning" }));
  const score = typeof checks.score === "number" && Number.isFinite(checks.score) ? checks.score : null;
  const notes = Array.isArray(checks.notes) ? checks.notes.map((n) => plain(String(n ?? ""), 300)).filter(Boolean) : [];
  if (!hasFindings && score === null && !notes.length) return null;
  return {
    findings: [...here.filter((entry) => entry.warning), ...here.filter((entry) => !entry.warning)],
    warnings: typeof checks.warnings === "number" ? checks.warnings : here.filter((entry) => entry.warning).length,
    ...(score !== null ? { score } : {}),
    ...(notes.length ? { notes } : {}),
  };
}

/** What a redo replaces, in words: Platform Control's `supersedes` on a
 * review (Reject is final, so redone work comes back as a new review naming
 * the rejected one). Null when it replaces nothing. */
function reviewReplaces(review) {
  const prior = review?.supersedes;
  if (!prior || typeof prior !== "object") return null;
  const title = plain(prior.title, 120) || "an earlier review";
  const why = plain(prior.rejectedFeedback, 240);
  return `Replaces “${title}”, which was rejected${why ? `: ${why}` : ""}`;
}

/** What its job has done since a waiting review was written, as Black 4 found it (`newerWork`): a few words, the whole
 * line, its latest update's words, and the job to open. Null when nothing newer happened. `ago`: says how long ago. */
function reviewNewerWork(review, ago) {
  const newer = review?.newerWork;
  const job = reviewJobOf({ job: newer?.job });
  if (!job) return null;
  const when = (at) => ago(at) ?? "since then";
  const updates = Number.isInteger(newer.updates) && newer.updates > 0 ? newer.updates : 0;
  const lines = [
    newer.review?.publishedAt ? `${job.name} ran again and sent in another Review ${when(newer.review.publishedAt)}.` : null,
    updates ? `${job.name} has ${updates === 1 ? "an update" : `${updates} updates`} since, ${updates === 1 ? "" : "the latest "}${when(newer.latest?.at)}.` : null,
  ].filter(Boolean);
  const short = updates ? `${updates === 1 ? "1 update" : `${updates} updates`} since this was written` : "Newer Review since this was written";
  return lines.length ? { job, short, text: lines.join(" "), latest: updates ? plain(newer.latest?.text, 280) : "" } : null;
}

const capital = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

/** What a person needs before deciding, the same rows in the same order on every Review (Rocha, 2026-12-15). One the
 * agent left out says so: a gap is worth knowing before you approve. */
function reviewBeforeDeciding(item) {
  const card = item?.card ?? {}, brief = item?.brief ?? {};
  const say = (...values) => values.map((value) => (typeof value === "string" ? value.trim() : "")).find(Boolean);
  const open = Number.isInteger(card.openQuestions) ? card.openQuestions : null;
  const recommend = card.recommend?.answer ? `${capital(String(card.recommend.answer))}${card.recommend.why ? `: ${card.recommend.why}` : ""}` : null;
  // Only approving this, and nothing beyond it, is allowed: said in full even when the card has friendlier words.
  const result = say(card.ifYes, brief.expectedResult, item?.action), action = say(item?.action);
  return [
    ["Why now", say(card.whyNow, brief.why) ?? "The agent didn't say."],
    ["What's at stake", [card.stake?.text, ...(card.facts ?? [])].filter(Boolean).join(" · ") || "The agent didn't say."],
    ["If you approve", result ?? "The agent didn't say."],
    ...(action && action !== result ? [["What approving allows", action]] : []),
    ["If you ask for changes", "The agent revises this same Review and brings it back. Nothing runs."],
    ["If you reject", say(card.ifNo) ?? "This Review closes. Nothing runs."],
    ["Open questions", open ? `${open} on the page itself.` : "None listed."],
    ...(recommend ? [["The agent recommends", recommend]] : []),
  ];
}

/** Black 4 answers twice for one person: who may approve an item, and who may send it back (ask for changes, or reject).
 * A server that says nothing about one of them means `decidable`. */
const reviewMayApprove = (item) => (item?.mayApprove ?? item?.decidable) === true;
const reviewMaySendBack = (item) => (item?.maySendBack ?? item?.decidable) === true;

/** An item's state in words, from its own decision fields: approval is never
 * shown as completion. */
function reviewState(item, receipt) {
  if (receipt && receipt.state !== "saved") {
    if (receipt.state === "pending") return { tone: "pending", text: receipt.verdict === "approved" ? "Approving" : receipt.verdict === "rejected" ? "Rejecting" : "Asking for changes" };
    if (receipt.state === "sending") return { tone: "pending", text: "Saving" };
  }
  const decision = receipt?.decision ?? item?.decision;
  if (!decision) {
    if (!item || item.status === "awaiting_decision" || item.decidable) return { tone: "waiting", text: "Waiting for you" };
    const not = { decided: "Decided", newer_version: "A newer version is coming", customer_approver: "The customer's approver decides",
      another_approver: "Another approver decides", administrator_only: "An administrator decides", view_only: "View only" };
    return { tone: "quiet", text: item.withdrawn ? "Taken back by its agent" : not[item.status] ?? "Not yours to decide" };
  }
  const by = decision.reviewer ? ` by ${plain(decision.reviewer, 80)}` : "";
  if (decision.verdict === "changes_requested") return { tone: "done", text: `Changes asked${by}` };
  if (decision.verdict === "rejected") return { tone: "done", text: `Rejected${by}` };
  const stateRun = {
    waiting: decision.executionStatus === "not_applicable" ? "nothing to run" : "waiting to run",
    doing: "running",
    done: decision.releaseOutcome === "went_live" ? "live" : "done",
    failed: "couldn't finish",
    unsure: "we're not sure it went out",
  };
  const hasState = typeof decision.changeState === "string" && Object.hasOwn(stateRun, decision.changeState);
  const run = hasState ? stateRun[decision.changeState]
    : ({ pending: "waiting to run", in_progress: "running", completed: decision.releaseOutcome === "did_not_go_live" ? "done, not live" : "done",
      blocked: "couldn't finish", not_applicable: "nothing to run" }[decision.executionStatus] ?? "waiting to run");
  const done = hasState ? decision.changeState === "done" : decision.executionStatus === "completed";
  return { tone: done ? "done" : "approved", text: `Approved${by} · ${run}` };
}

/** Whether a review opened from `open_review` is a read-only report (marked
 * Read / Done via `mark_report`) rather than a decision waiting for approval. */
function reviewIsReport(review, item = null) {
  if (!review) return false;
  if (review.reviewKind === "report") return true;
  if (review.reviewKind === "review") return false;
  const isReportItem = (entry) => Boolean(entry) && (entry.reviewType === "report"
    || (entry.workType === "document_feedback"
      && (entry.brief?.reviewType === "report" || (!entry.brief?.reviewType && !String(entry.card?.question ?? "").trim()))));
  const live = Array.isArray(review.items) ? review.items.filter((entry) => entry && entry.withdrawn !== true) : [];
  if (live.length) return live.every(isReportItem);
  return isReportItem(item);
}

/** Whether a review item has no pending decision left (already approved,
 * rejected, asked for changes, shelved, or superseded by a newer version), or
 * a report already marked Done by this reader.
 * Settled items do not draw inline cards on the chat surface. */
function reviewItemGone(review, item) {
  if (!review || !item) return false;
  if (reviewIsReport(review, item) && review.report?.done === true) return true;
  return Boolean(item.decision || review.shelved || item.status === "decided" || item.status === "newer_version");
}

/** The item an inline chat card targets for `locator`: exactly the named `itemKey`, never another decision in its place
 * (a report has nothing to approve, so its own page stands in). With none named, the focus item if still pending, else
 * the first pending item, else the focus/first item (which is then recognized as gone). */
function reviewInlineItem(review, itemKey) {
  if (!review?.items?.length) return null;
  const named = itemKey ? review.items.find((candidate) => candidate.key === itemKey) : null;
  if (named || (itemKey && !reviewIsReport(review))) return named ?? null;
  const focus = review.items.find((candidate) => candidate.key === review.focusItemKey) ?? null;
  if (focus && !reviewItemGone(review, focus)) return focus;
  return review.items.find((candidate) => !reviewItemGone(review, candidate)) ?? focus ?? review.items[0];
}

/** Whether a decision is one to pick by hand: money, spend or a risk is at stake, or its agent never said what is. */
const reviewStandsAlone = (item) => !["none", "customers"].includes(item?.card?.stake?.kind) || item.card.affects === "spend";

/** Whether a link names a decision its review no longer has, while the review still waits on others: the card says so. */
const reviewLinkMissing = (review, itemKey) => !!itemKey && !!review?.items?.length && !reviewInlineItem(review, itemKey)
  && review.items.some((item) => !reviewItemGone(review, item));

/** One card steps through a review's decisions, and the next can look just like
 * the last: what was saved, and how many are left. Null until one is decided. */
function reviewProgress(review) {
  const items = review?.items ?? [];
  const left = items.filter((item) => !reviewItemGone(review, item)).length;
  const last = items.filter((item) => item.decision?.verdict && !item.decision.withdrawn)
    .sort((a, b) => String(b.decision.decidedAt ?? "").localeCompare(String(a.decision.decidedAt ?? "")))[0];
  if (!last || !left) return null;
  const did = { approved: "Approved", changes_requested: "Asked for changes on", rejected: "Rejected" }[last.decision.verdict];
  return did ? { saved: `${did} “${reviewShort(last.title, 60)}”`, left: `${left} of ${items.length} left to decide` } : null;
}

/** Retry reads refused at admission. Keep interactive waits bounded and
 * stop retrying when the connection that started the read ends. */
async function retryReviewRead(run, current, { now = Date.now, setTimer = setTimeout } = {}) {
  for (let retry = 0; ; retry += 1) {
    if (!current()) throw Object.assign(new Error("The Black 4 connection changed."), { code: "cancelled" });
    try { return await run(); } catch (error) {
      if (error?.status !== 429 || retry >= 2 || !current()) throw error;
      const header = String(error.retryAfter ?? "").trim();
      const hint = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - now();
      const delay = Math.max(1000 * 2 ** retry, Number.isNaN(hint) ? 0 : hint);
      if (delay > 5000) throw error;
      await new Promise((resolve) => setTimer(resolve, delay));
    }
  }
}

/** A small copy of the top of a picture, for a list row: the whole page at full size costs about 16 MB of memory each.
 * The picture itself where there is no way to draw one. */
async function reviewThumbnail(src, { width = 960, height = 480 } = {}) {
  if (typeof document === "undefined" || typeof Image !== "function") return src;
  try {
    const picture = new Image();
    picture.src = src;
    await picture.decode();
    const scale = Math.min(1, width / picture.naturalWidth), canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.naturalWidth * scale);
    canvas.height = Math.min(height, Math.round(picture.naturalHeight * scale));
    const draw = canvas.getContext("2d");
    draw.fillStyle = "#fff"; // a see-through picture would turn black
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(picture, 0, 0, canvas.width, picture.naturalHeight * scale);
    const small = canvas.toDataURL("image/jpeg", 0.82);
    canvas.width = canvas.height = 0;
    return small.startsWith("data:image/jpeg") ? small : src;
  } catch { return src; }
}

/** The Reviews data: reads, the decision tokens and every decision's receipt.
 * `call(name, args, { timeoutMs })` answers the raw MCP tools/call result. */
function reviewData(call, { now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
  undoMs = REVIEW_UNDO_MS, timeoutMs = REVIEW_DECIDE_TIMEOUT_MS } = {}) {
  const REVIEW_CACHE_LIMITS = { reviews: 100, previews: 60, captures: 60, images: 40, pictures: 40, thumbs: 400 };
  const setBounded = (map, key, value, max) => {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  };
  const tokens = new Map(); // item id -> { token, version, expiresAt }: this closure only
  const voidTokens = new Map(); // asset key -> { token, expiresAt }: this closure only
  const voidStates = new Map(); // asset key -> { state, action, message }
  const shelfStates = new Map(); // asset key -> { state, action, message }
  const assignStates = new Map(); // asset key -> { state, message }
  const reviewers = new Map(); // business id -> the people a review there can be given to
  const reportStates = new Map(); // asset key -> { state, as, message }
  const undoStates = new Map(); // `${businessId}/${attemptId}` -> undo check/create state
  const undoFlights = new Map(); // `${businessId}/${attemptId}` or `create:${businessId}/${attemptId}` -> Promise
  const shelfListeners = new Set(); // hear each shelve and unshelve saved here, so the Shelved list follows
  const missingRead = new Set(); // `${item id}@${version}` missing from the queue and already read again for it
  const reportListeners = new Set(); // notified on saved mark_report so Reports tab stays in sync
  const previews = new Map(); // item id -> { after, before }: { url, contentType }
  const captures = new Map(); // item id -> { capture?, beforeCapture?, searchCapture?, phoneCapture?, beforePhoneCapture? }: the platform's pictures of the page (desktop size, and phone size for a narrow card)
  const reviews = new Map(); // asset key -> { data, readAt }
  const flights = new Map(); // asset key -> a read in flight
  const businesses = new Map(); // assetId -> businessId (locators only)
  const receipts = new Map(); // item id -> receipt
  const timers = new Map(); // item id -> undo timer
  const imageFlights = new Map(); // image key -> read in progress or queued
  const images = new Map(); // image key -> completed read (including missing images)
  const pictures = new Map(); // `${id}/${which}` -> data URL, once read
  const listeners = new Set();
  const decisionListeners = new Set(); // hear each decision this copy saved
  let queue = null;
  // The queue as the server answers it for one business and/or one goal:
  // `${businessId}|${goal}` -> { queue, error, flight }. The whole queue stays `queue`.
  const scoped = new Map();
  let queueFlight = null;
  let serverNeedsBusiness = false;
  let revision = 0;
  let epoch = 0; // moves on at reset: answers to an older connection go nowhere
  let disposed = false;
  const thumbnails = [];
  let thumbnailInFlight = false;
  let foregroundReads = 0;

  const isCurrent = (at) => !disposed && at === epoch;
  // Queue pictures share one slot. A foreground read can start immediately
  // and holds off the next thumbnail until the person has their answer.
  const nextThumbnail = () => {
    if (thumbnailInFlight || foregroundReads || !thumbnails.length || disposed) return;
    thumbnailInFlight = true;
    const { run, resolve, reject } = thumbnails.shift();
    run().then(resolve, reject).finally(() => {
      thumbnailInFlight = false;
      nextThumbnail();
    });
  };
  const read = async (name, args, thumbnail = false) => {
    const at = epoch;
    const current = () => isCurrent(at);
    const run = () => retryReviewRead(() => call(name, args), current, { now, setTimer });
    if (thumbnail) {
      if (!current()) return null;
      return new Promise((resolve, reject) => {
        thumbnails.push({ run, resolve, reject });
        nextThumbnail();
      });
    }
    foregroundReads += 1;
    try {
      const result = await run();
      if (!current()) throw Object.assign(new Error("The Black 4 connection changed."), { code: "cancelled" });
      return result;
    } finally {
      if (at === epoch) foregroundReads -= 1;
      nextThumbnail();
    }
  };

  const changed = () => { revision += 1; for (const listener of [...listeners]) { try { listener(); } catch {} } };
  const remember = (assetId, businessId) => {
    if (!assetId || !businessId) return;
    if (businesses.size >= 500) businesses.delete(businesses.keys().next().value);
    businesses.set(assetId, businessId);
  };
  /** The answer's data, its private part kept apart. */
  const answer = (result) => {
    const meta = result?._meta?.[REVIEW_CARD_META];
    const bare = result && typeof result === "object" ? { ...result } : result;
    if (bare && typeof bare === "object") delete bare._meta;
    const data = readAnswer(bare);
    return { data: data?.data && data.kind === undefined ? data.data : data, meta };
  };

  /** A queue answer squared with the decisions made here. A newer version of
   * an item a person decided is new work, so the old version's receipt no
   * longer speaks for it and is dropped (Reject is final: redone work comes
   * back as a new review, and changes asked for come back as a new version).
   * An item still listed at the very version just decided is from an answer
   * read before the decision: it stays off the list. */
  const reviews_ = reviews; // the cache; `reviews` below is the answer's list
  const squared = (value) => {
    if (!value?.reviews) return value;
    let gone = 0;
    const reviews = value.reviews.map((review) => {
      // A review read before a newer version of one of its items arrived is
      // stale: forget it, so opening it reads the new version.
      const key = reviewAssetKey(review.businessId, review.assetId);
      const cached = reviews_.get(key)?.data;
      if (cached && (review.items ?? []).some((item) => Number.isInteger(item.version)
        && !(cached.items ?? []).some((known) => known.key === item.key && known.version >= item.version))) reviews_.delete(key);
      const items = (review.items ?? []).filter((item) => {
        const id = reviewItemId(review.businessId, review.assetId, item.key);
        const receipt = receipts.get(id);
        if (!receipt || !Number.isInteger(item.version)) return true;
        if (item.version > receipt.version) {
          if (receipt.state === "saved") receipts.delete(id);
          return true;
        }
        if (receipt.state === "saved" && item.version === receipt.version) { gone += 1; return false; }
        return true;
      });
      return items.length === (review.items ?? []).length ? review : { ...review, items };
    }).filter((review) => (review.items ?? []).length);
    return gone ? { ...value, total: Math.max(0, (value.total ?? gone) - gone), reviews } : { ...value, reviews };
  };

  /** A card here that still waits, and that the queue no longer lists, was probably decided somewhere else: on a phone, on
   * the website or by someone else. The queue is capped, so that is never assumed: the review is read again, once until
   * the queue lists it again. What the last answer (`before`) listed goes first. */
  const readMissing = async (before = null) => {
    if (!queue || disposed) return;
    const at = epoch;
    const idsIn = (value) => new Set((value?.reviews ?? []).flatMap((review) => (review.items ?? []).map((item) => reviewItemId(review.businessId, review.assetId, item.key))));
    const listedNow = idsIn(queue), listedBefore = idsIn(before);
    const missing = [];
    for (const { data } of [...reviews.values()].reverse()) {
      const marks = [];
      let was = false;
      for (const item of data.items ?? []) {
        const id = reviewItemId(data.businessId, data.assetId, item.key), mark = `${id}@${item.version}`;
        if (listedNow.has(id)) { missingRead.delete(mark); continue; }
        // One decided here has a receipt, which already speaks for it.
        if (item.decidable !== true || reviewIsReport(data, item) || reviewItemGone(data, item) || receipts.has(id) || missingRead.has(mark)) continue;
        marks.push(mark);
        was ||= listedBefore.has(id);
      }
      if (marks.length) missing.push({ data, marks, was });
    }
    const due = missing.sort((a, b) => Number(b.was) - Number(a.was)).slice(0, REVIEW_MISSING_READS);
    for (const { marks } of due) for (const mark of marks) missingRead.add(mark);
    await Promise.all(Array.from({ length: REVIEW_PARALLEL }, async () => {
      for (let next = due.shift(); next && isCurrent(at); next = due.shift()) {
        const { businessId, assetId } = next.data;
        try { await open({ businessId, assetId }, { fresh: true }); } catch (error) {
          if (!isCurrent(at)) return;
          if (error?.serverCode === "review_not_found") { reviews.delete(reviewAssetKey(businessId, assetId)); changed(); }
          else for (const mark of next.marks) missingRead.delete(mark); // couldn't be read: the next poll tries again
        }
      }
    }));
  };

  const noteQueue = (value) => {
    if (!value || value.kind !== "black4_review_queue") return;
    value = squared(value);
    const before = queue;
    queue = value;
    for (const review of value.reviews ?? []) remember(review.assetId, review.businessId);
    for (const entry of [...(value.blocked ?? []), ...(value.stalled ?? [])]) remember(entry.assetId, entry.businessId);
    changed();
    void readMissing(before);
    // The narrower answers follow the whole queue's poll.
    for (const known of scoped.values()) readScoped(known.scope).catch(() => {});
  };
  /** One way to write each narrowing: nothing chosen is left out. */
  const scopeOf = ({ businessId, goal, area, job, label, only } = {}) => ({ ...(only?.length ? { only } : {}), ...(businessId ? { businessId } : {}), ...(goal && goal !== REVIEW_ALL_GOALS ? { goal } : {}),
    ...(area && area !== REVIEW_ANY ? { area } : {}), ...(job && job !== REVIEW_ANY ? { job } : {}), ...(label && label !== REVIEW_ANY ? { label } : {}) });
  const WHOLE = "{}";
  const scopeKey = (scope) => JSON.stringify(scopeOf(scope));
  /** One read of the queue, as the badge asks for it (QUEUE_ARGS): yours come first, so none of them fall off the end of
   * the capped list and "Assigned to me" never says there are none. */
  const listed = async ({ only, ...scope }) => reviewQueueOf(await read("review_queue", { ...scope, ...(only ? { order: only, only: true } : {}), ...QUEUE_ARGS }));
  /** Reads the queue for one business, goal, job and/or job label, or for named reviews (`only`) (the server filters
   * and counts: the queue is capped). None: the whole queue. */
  const readScoped = (asked) => {
    const scope = scopeOf(asked);
    const key = scopeKey(scope);
    if (key === WHOLE) return readQueue();
    const known = scoped.get(key) ?? { scope, queue: null, error: null, flight: null, again: false };
    if (known.flight) return known.flight;
    const at = epoch;
    known.flight = (async () => {
      try {
        const data = await listed(scope);
        if (data?.kind !== "black4_review_queue") throw new Error("Black 4 answered with something Reviews cannot show.");
        // The answer says what it was narrowed to: one that doesn't is the whole queue, never a job's or a label's.
        if ((scope.area ?? null) !== (data.area ?? null) || (scope.job ?? null) !== (data.job ?? null) || (scope.label ?? null) !== (data.label ?? null) || (!!scope.only && data.only !== true)) throw new Error("Black 4 didn't narrow the decisions.");
        if (at === epoch) { known.queue = squared(data); known.error = null; }
        return data;
      } catch (error) { if (at === epoch) known.error = error; throw error; }
      finally {
        known.flight = null;
        // The shelf changed while this was on its way, so it may be from before: once more.
        if (at === epoch && known.again && scoped.get(key) === known) { known.again = false; readScoped(scope).catch(() => {}); }
        if (at === epoch) changed();
      }
    })();
    // A menu's answer makes room first: a business's own list is what its menus are read from.
    if (scoped.size >= 12 && !scoped.has(key)) scoped.delete(([...scoped].find(([, kept]) => Object.keys(kept.scope).some((part) => part !== "businessId")) ?? [...scoped][0])[0]);
    scoped.set(key, known);
    return known.flight;
  };
  /** The last answer for one narrowing, or null before it is read. */
  const scopedQueue = (scope) => (scopeKey(scope) === WHOLE ? queue : scoped.get(scopeKey(scope))?.queue ?? null);
  const scopedError = (scope) => scoped.get(scopeKey(scope))?.error ?? null;
  const readQueue = () => queueFlight ??= (async () => {
    const at = epoch;
    try {
      const data = await listed({});
      if (data?.kind !== "black4_review_queue") throw new Error("Black 4 answered with something Reviews cannot show.");
      noteQueue(data);
      return data;
    } finally { if (at === epoch) queueFlight = null; }
  })();

  /** Keeps a review's tokens and previews here and returns its data. */
  const keep = (data, meta, startedAt = now()) => {
    const key = reviewAssetKey(data.businessId, data.assetId);
    remember(data.assetId, data.businessId);
    const mintedVoid = meta?.voidToken;
    if (data.decideIn === "card" && typeof mintedVoid?.token === "string") {
      voidTokens.set(key, { token: mintedVoid.token, expiresAt: Date.parse(mintedVoid.expiresAt) || now() + 15 * 60 * 1000 });
    } else voidTokens.delete(key);
    if (Array.isArray(meta?.assignableReviewers)) reviewers.set(data.businessId, meta.assignableReviewers.filter((person) => typeof person?.userId === "string" && person.userId));
    for (const item of data.items ?? []) {
      const id = reviewItemId(data.businessId, data.assetId, item.key);
      const minted = meta?.decisionTokens?.[item.key];
      if (data.decideIn === "card" && (reviewMayApprove(item) || reviewMaySendBack(item)) && typeof minted?.token === "string" && Number.isInteger(minted.version)) {
        tokens.set(id, { token: minted.token, version: minted.version, expiresAt: Date.parse(minted.expiresAt) || now() + 15 * 60 * 1000 });
      } else tokens.delete(id);
      const after = meta?.previews?.[item.key];
      const before = meta?.beforePreviews?.[item.key];
      const search = meta?.searchPreviews?.[item.key];
      if (after || before || search) setBounded(previews, id, { after, before, search }, REVIEW_CACHE_LIMITS.previews); else previews.delete(id);
      // Captures of the item's page (and of its before and search pages), desktop width.
      const shot = (entry, link = entry?.desktop ?? entry?.phone) => { return typeof link?.url === "string" && /^https:\/\//.test(link.url) ? { url: link.url, contentType: link.contentType ?? "image/jpeg" } : null; };
      const capture = shot(meta?.captures?.[item.key]);
      const beforeCapture = shot(meta?.beforeCaptures?.[item.key]);
      const searchCapture = shot(meta?.searchCaptures?.[item.key]);
      const phones = { phoneCapture: shot(null, meta?.captures?.[item.key]?.phone), beforePhoneCapture: shot(null, meta?.beforeCaptures?.[item.key]?.phone) };
      if (capture || beforeCapture || searchCapture) setBounded(captures, id, { capture, beforeCapture, searchCapture, ...phones }, REVIEW_CACHE_LIMITS.captures); else captures.delete(id);
      // A decision the server now shows replaces a receipt still unsure of it, and updates a
      // locally saved receipt once execution completes (e.g. changeState -> "done", undoAttemptId).
      const receipt = receipts.get(id);
      // A newer version is new work: the old version's receipt no longer speaks for it.
      if (receipt?.state === "saved" && Number.isInteger(item.version) && item.version > receipt.version) receipts.delete(id);
      else if (receipt && item.decision && ["saved", "unknown", "conflict"].includes(receipt.state)
        && (!Number.isInteger(item.version) || !Number.isInteger(receipt.version) || item.version >= receipt.version)) {
        receipts.set(id, { ...receipt, state: "saved", decision: item.decision });
      }
      // Fresh review data invalidates any older cached undo availability check so reopen rechecks live.
      const undoAttemptId = typeof item.decision?.undoAttemptId === "string" ? item.decision.undoAttemptId.trim() : "";
      if (undoAttemptId) {
        const uKey = undoKey(data.businessId, undoAttemptId);
        const existingUndo = undoStates.get(uKey);
        if (existingUndo && !["creating", "created"].includes(existingUndo.state) && (existingUndo.checkedAt ?? 0) < startedAt) {
          undoStates.delete(uKey);
        }
      }
    }
    setBounded(reviews, key, { data, readAt: now() }, REVIEW_CACHE_LIMITS.reviews);
    changed();
    return data;
  };

  /** True when a queue answer already lists one of this review's items at a
   * newer version than `data` holds: an answer that was in flight when the
   * newer version was listed. */
  const behindQueue = (data) => [queue, ...[...scoped.values()].map((known) => known.queue)].some((listed) =>
    (listed?.reviews ?? []).some((review) => review.assetId === data.assetId && review.businessId === data.businessId
      && (review.items ?? []).some((item) => Number.isInteger(item.version)
        && !(data.items ?? []).some((known) => known.key === item.key && known.version >= item.version))));
  const ask = async (args, again = true) => {
    const startedAt = now();
    const { data, meta } = answer(await read("open_review", args));
    if (data?.kind !== "black4_review" || data.assetId !== args.assetId || (args.businessId && data.businessId !== args.businessId)) {
      throw new Error("The review Black 4 sent does not match this link.");
    }
    // Never keep or show an answer older than what the queue already lists: read it
    // once more, and if that is behind too (the queue moved again meanwhile),
    // say so instead of showing it; trying again reads afresh.
    if (behindQueue(data)) {
      if (again) return ask(args, false);
      throw Object.assign(new Error("A newer version arrived while this was loading. Try again to read it."), { code: "newer_version" });
    }
    return keep(data, meta, startedAt);
  };
  /** Which business a review belongs to, without asking when it is known. */
  const businessOf = (locator) => locator.businessId || businesses.get(locator.assetId)
    || queue?.reviews?.find((review) => review.assetId === locator.assetId)?.businessId;

  /** One review, read again unless a fresh copy is here. Resolves the
   * business from the link, then what is known, then open_review without it,
   * then the queue (older servers). Rejects with `code: "elsewhere"` (not a
   * fault) when this account's queue does not hold it. */
  const open = async (locator, { fresh = false } = {}) => {
    if (!locator?.assetId) throw new Error("This is not a Black 4 review link.");
    let businessId = businessOf(locator);
    if (businessId) {
      const cached = reviews.get(reviewAssetKey(businessId, locator.assetId));
      if (!fresh && cached && now() - cached.readAt < REVIEW_FRESH_MS) return cached.data;
    }
    const flightKey = `${businessId ?? "?"}/${locator.assetId}`;
    if (flights.has(flightKey)) return flights.get(flightKey);
    const at = epoch;
    const flight = (async () => {
      if (!businessId && !serverNeedsBusiness) {
        try { return await ask({ assetId: locator.assetId, ...(locator.itemKey ? { itemKey: locator.itemKey } : {}) }); } catch (error) {
          // A server that needs businessId refuses the input; it is asked by business from now on.
          if (error?.serverCode === "review_not_found") throw Object.assign(new Error("This review isn't waiting in your queue."), { code: "elsewhere" });
          if (error?.code === "rpc" || /businessId|required|invalid/i.test(String(error?.message))) serverNeedsBusiness = true;
          else throw error;
        }
      }
      if (!businessId) businessId = businessOf(locator) ?? (await readQueue(), businessOf(locator));
      if (!businessId) throw Object.assign(new Error("This review isn't waiting in your queue."), { code: "elsewhere" });
      return ask({ businessId, assetId: locator.assetId });
    })().finally(() => { if (at === epoch) flights.delete(flightKey); });
    flights.set(flightKey, flight);
    return flight;
  };

  const cachedReview = (businessId, assetId) => reviews.get(reviewAssetKey(businessId, assetId))?.data ?? null;
  /** A review already read for this locator, its business found from what is known. */
  const peek = (locator) => { const businessId = locator?.assetId ? businessOf(locator) : null; return businessId ? cachedReview(businessId, locator.assetId) : null; };
  const answerable = (review, item) => !!review && !!item && !reviewIsReport(review, item) && review.decideIn === "card"
    && tokens.has(reviewItemId(review.businessId, review.assetId, item.key));
  /** This person may approve it here. */
  const canDecide = (review, item) => answerable(review, item) && reviewMayApprove(item);
  /** This person may ask for changes or reject it here, also when the yes is somebody else's. */
  const canSendBack = (review, item) => answerable(review, item) && reviewMaySendBack(item);
  const canShelve = (review) => !!review && review.decideIn === "card" && !review.voided
    && voidTokens.has(reviewAssetKey(review.businessId, review.assetId));
  const canVoid = (review) => !!review && review.audience === "staff" && review.decideIn === "card"
    && voidTokens.has(reviewAssetKey(review.businessId, review.assetId));
  const voidStatus = (review) => (review ? voidStates.get(reviewAssetKey(review.businessId, review.assetId)) ?? null : null);
  const shelfStatus = (review) => review ? shelfStates.get(reviewAssetKey(review.businessId, review.assetId)) ?? null : null;
  const reportStatus = (review) => review ? reportStates.get(reviewAssetKey(review.businessId, review.assetId)) ?? null : null;
  const undoKey = (businessId, attemptId) => `${businessId}/${attemptId}`;
  const undoStatus = (businessId, attemptId) => (businessId && attemptId ? undoStates.get(undoKey(businessId, attemptId)) ?? null : null);

  /** Lazily checks whether a succeeded change can be undone right now. Never called while listing Reviews. */
  const checkUndo = async (businessId, attemptId, { force = false } = {}) => {
    if (disposed || !businessId || !attemptId) return null;
    const key = undoKey(businessId, attemptId);
    const existing = undoStates.get(key);
    if (existing && ["creating", "created"].includes(existing.state)) return existing;
    if (!force && existing && existing.state !== "failed" && now() - (existing.checkedAt ?? 0) < REVIEW_FRESH_MS) return existing;
    if (undoFlights.has(key)) return undoFlights.get(key);
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    undoStates.set(key, { state: "checking" });
    changed();
    const flight = (async () => {
      try {
        const { data } = answer(await call("check_review_undo", { businessId, attemptId }, { timeoutMs }));
        if (stale()) return null;
        const checkedAt = now();
        const changedFields = Array.isArray(data?.changedFields) ? data.changedFields.map((f) => plain(String(f ?? ""), 80)).filter(Boolean) : [];
        let next;
        if (data?.canUndo === true) {
          next = { state: "ready", attemptId, decisionId: data.decisionId ?? null, actionId: data.actionId ?? null, summary: plain(data.summary, 240), changedFields, checkedAt };
        } else if (data?.code === "undo_disabled") {
          next = { state: "disabled", code: "undo_disabled", reason: plain(data.reason, 240), changedFields, checkedAt };
        } else {
          next = { state: "unavailable", code: typeof data?.code === "string" ? data.code : "unavailable", reason: plain(data?.reason, 280) || "This change can't be undone right now.", changedFields, checkedAt };
        }
        // Never overwrite an active creation or already-created undo Review with a late check.
        const current = undoStates.get(key);
        if (!current || !["creating", "created"].includes(current.state)) undoStates.set(key, next);
        changed();
        return undoStates.get(key);
      } catch (error) {
        if (stale()) return null;
        const checkedAt = now();
        const next = error?.serverCode === "undo_disabled"
          ? { state: "disabled", code: "undo_disabled", reason: "", checkedAt }
          : { state: "failed", code: error?.serverCode ?? null, message: plain(error?.message ?? error, 240) || "Couldn't check whether this change can be undone.", checkedAt };
        const current = undoStates.get(key);
        if (!current || !["creating", "created"].includes(current.state)) undoStates.set(key, next);
        changed();
        return undoStates.get(key);
      } finally {
        if (mine === epoch) undoFlights.delete(key);
      }
    })();
    undoFlights.set(key, flight);
    return flight;
  };

  /** Opens a brand-new undo Review that someone has to approve. Guarded against double-presses. */
  const createUndo = async (businessId, attemptId) => {
    if (disposed || !businessId || !attemptId) return null;
    const key = undoKey(businessId, attemptId);
    const flightKey = `create:${key}`;
    if (undoFlights.has(flightKey)) return null;
    const existing = undoStates.get(key);
    if (existing?.state === "creating") return null;
    if (existing?.state === "created") return { ok: true, businessId, assetId: existing.assetId, version: existing.version, itemKey: existing.itemKey, summary: existing.summary, reviewUrl: existing.reviewUrl };
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    undoStates.set(key, { state: "creating", summary: existing?.summary ?? "" });
    changed();
    const flight = (async () => {
      try {
        const { data } = answer(await call("create_review_undo", { businessId, attemptId }, { timeoutMs }));
        if (stale()) return null;
        if (typeof data?.assetId !== "string" || !data.assetId) throw new Error("Black 4 didn't return the new undo review.");
        const created = {
          state: "created",
          assetId: data.assetId,
          version: Number.isInteger(data.version) ? data.version : 1,
          itemKey: typeof data.itemKey === "string" && data.itemKey ? data.itemKey : "undo",
          summary: plain(data.summary, 240),
          reviewUrl: typeof data.reviewUrl === "string" ? data.reviewUrl : null,
        };
        undoStates.set(key, created);
        changed();
        Promise.resolve(queueFlight).catch(() => {}).then(() => { if (!stale()) return readQueue(); }).catch(() => {});
        return { ok: true, businessId, assetId: created.assetId, version: created.version, itemKey: created.itemKey, summary: created.summary, reviewUrl: created.reviewUrl };
      } catch (error) {
        if (stale()) return null;
        const code = error?.serverCode ?? null;
        const message = plain(error?.message ?? error, 280) || "Couldn't open an undo review.";
        if (code === "undo_disabled") undoStates.set(key, { state: "disabled", code, reason: message });
        else if (code === "already_undone") undoStates.set(key, { state: "unavailable", code, reason: message });
        else undoStates.set(key, { state: "failed", code, message });
        changed();
        return { ok: false, error, code, message };
      } finally {
        if (mine === epoch) undoFlights.delete(flightKey);
      }
    })();
    undoFlights.set(flightKey, flight);
    return flight;
  };

  /** Marks a read-only report as "read", "done", or "new" via `mark_report`.
   * Never records a decision and never triggers an approval wake in chat. */
  const markReport = async (review, as) => {
    if (disposed || !review?.businessId || !review?.assetId || !["read", "done", "new"].includes(as)) return null;
    const key = reviewAssetKey(review.businessId, review.assetId);
    if (reportStates.get(key)?.state === "saving") return null;
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    const cached = reviews.get(key);
    const prevReport = cached?.data?.report ? { ...cached.data.report } : (review.report ? { ...review.report } : { read: false, done: false });
    const nextReport = as === "new" ? { read: false, done: false } : { read: true, done: as === "done" ? true : Boolean(prevReport.done) };
    if (cached) cached.data = { ...cached.data, report: nextReport };
    reportStates.set(key, { state: "saving", as, message: "" });
    changed();
    try {
      const { data } = answer(await call("mark_report", { businessId: review.businessId, reviewId: review.assetId, as }, { timeoutMs }));
      if (stale()) return null;
      const confirmed = {
        read: typeof data?.read === "boolean" ? data.read : nextReport.read,
        done: typeof data?.done === "boolean" ? data.done : nextReport.done,
      };
      const current = reviews.get(key);
      if (current) current.data = { ...current.data, report: confirmed };
      reportStates.delete(key);
      changed();
      for (const listener of [...reportListeners]) { try { listener({ businessId: review.businessId, assetId: review.assetId, as, report: confirmed }); } catch {} }
      return { ok: true, report: confirmed };
    } catch (error) {
      if (stale()) return null;
      const current = reviews.get(key);
      if (current) current.data = { ...current.data, report: prevReport };
      reportStates.set(key, {
        state: "failed",
        as,
        message: plain(error?.message ?? error, 200) || "Couldn't save that. Try again.",
      });
      changed();
      return { ok: false, error };
    }
  };

  /** Who reviews it can be changed while something waits for a decision, by someone Black 4 lets. */
  const canAssign = (review) => !!review && review.decideIn === "card" && review.canAssign === true && !review.voided
    && (review.items ?? []).some((item) => item.decidable && !reviewItemGone(review, item));
  const assignStatus = (review) => (review ? assignStates.get(reviewAssetKey(review.businessId, review.assetId)) ?? null : null);
  /** The menu: nobody, then the business's people, then Black 4's. Whoever has it now is always in it. */
  const assignableReviewers = (review) => {
    const options = [{ id: "", label: "Unassigned" }];
    for (const person of reviewers.get(review?.businessId) ?? []) {
      if (options.some((option) => option.id === person.userId)) continue;
      const label = String(person.name ?? "").trim() || String(person.email ?? "").trim() || "Someone without a name";
      const detail = person.isStaff ? "Black 4" : String(person.detail ?? "").trim();
      options.push({ id: person.userId, label, ...(detail && detail !== label ? { detail } : {}) });
    }
    const now = reviewAssigneeOf(review, null);
    if (now.userId && !options.some((option) => option.id === now.userId)) options.push({ id: now.userId, label: now.name || "Someone no longer on the list" });
    return options;
  };
  /** Gives a review to someone, or to nobody: a person's own choice, never an agent's. What is held changes at once,
   * then the queue is read again for its counts and order. */
  const assign = async (review, userId) => {
    if (disposed || !review?.businessId || !review?.assetId) return null;
    const key = reviewAssetKey(review.businessId, review.assetId);
    if (assignStates.get(key)?.state === "saving") return null;
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    assignStates.set(key, { state: "saving", message: "" });
    changed();
    try {
      const { data } = answer(await call("assign_review", { businessId: review.businessId, assetId: review.assetId, assigneeUserId: userId || null }, { timeoutMs }));
      if (stale()) return null;
      const saved = data?.review;
      if (!saved || saved.assetId !== review.assetId || (saved.assigneeUserId ?? null) !== (userId || null)) throw new Error("Black 4 didn't confirm who reviews this. Check again before relying on it.");
      const whose = { assigneeUserId: saved.assigneeUserId ?? null, assigneeName: saved.assigneeName ?? null, assigneeEmail: saved.assigneeEmail ?? null, assignedToMe: saved.assignedToMe === true };
      const cached = reviews.get(key);
      if (cached) cached.data = { ...cached.data, ...whose };
      const given = (value) => (value?.reviews ? { ...value, reviews: value.reviews.map((entry) => (entry.assetId === review.assetId && entry.businessId === review.businessId ? { ...entry, ...whose } : entry)) } : value);
      queue = given(queue);
      for (const known of scoped.values()) known.queue = given(known.queue);
      assignStates.delete(key);
      changed();
      // One already on its way may have left before this was saved.
      Promise.resolve(queueFlight).catch(() => {}).then(() => { if (!stale()) return readQueue(); }).catch(() => {});
      return { ok: true };
    } catch (error) {
      if (stale()) return null;
      assignStates.set(key, { state: "failed", message: plain(error?.message ?? error, 200) || "Couldn't change who reviews this." });
      changed();
      return { ok: false };
    }
  };

  /** Takes approved work off Not finished for good: the approval stays on record, and no agent will do it. The ones Black 4
   * confirmed leave every list here at once, before the next read. */
  const withdraw = async (entries) => {
    const at = epoch, waiting = [...entries], gone = [], left = [];
    await Promise.all(Array.from({ length: REVIEW_PARALLEL }, async () => {
      for (let entry = waiting.shift(); entry && at === epoch; entry = waiting.shift()) {
        try {
          const { data } = answer(await call("withdraw_review_item", { businessId: entry.businessId, assetId: entry.assetId, version: entry.version, itemKey: entry.key, onlyIfNotRun: true, reason: REVIEW_REMOVE_REASON }, { timeoutMs }));
          if (data?.withdrawn !== true || data.assetId !== entry.assetId || data.itemKey !== entry.key) throw new Error("Black 4 didn't confirm it. Try again.");
          gone.push(entry);
        } catch (error) { left.push({ entry, why: plain(error?.message ?? error, 200) }); }
      }
    }));
    if (at !== epoch) return null;
    const same = (row) => gone.some((entry) => entry.businessId === row.businessId && entry.assetId === row.assetId && entry.key === row.key && entry.version === row.version);
    const without = (value) => {
      if (!value) return value;
      const next = { ...value };
      for (const [list, count] of [["blocked", "blockedTotal"], ["stalled", "stalledTotal"]]) {
        if (!Array.isArray(value[list])) continue;
        next[list] = value[list].filter((row) => !same(row));
        if (Number.isInteger(value[count])) next[count] = Math.max(0, value[count] - (value[list].length - next[list].length));
      }
      return next;
    };
    queue = without(queue);
    for (const known of scoped.values()) { known.queue = without(known.queue); if (known.flight) known.again = true; }
    for (const entry of gone) reviews.delete(reviewAssetKey(entry.businessId, entry.assetId)); // read again when it is opened next
    changed();
    return { gone, left };
  };

  /** Staff only: voids a review as test work (`void_review`) or restores a voided one (`restore_review`) using its single-use voidToken. */
  const voidReview = async (review, { restore = false, reason = "" } = {}) => {
    if (disposed || !review?.businessId || !review?.assetId) return null;
    const key = reviewAssetKey(review.businessId, review.assetId);
    if (voidStates.get(key)?.state === "saving") return null;
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    const action = restore ? "restore" : "void";
    voidStates.set(key, { state: "saving", action, message: "" });
    changed();
    let token = voidTokens.get(key);
    try {
      if (!token || token.expiresAt - now() < REVIEW_TOKEN_RENEW_MS) {
        await open({ assetId: review.assetId, businessId: review.businessId }, { fresh: true });
        if (stale()) return null;
        token = voidTokens.get(key);
      }
      if (!token) {
        voidStates.set(key, { state: "failed", action, message: restore ? "Restoring isn't available on this review right now." : "Voiding isn't available on this review right now." });
        changed();
        return { ok: false };
      }
      voidTokens.delete(key);
      const trimmed = String(reason ?? "").trim().slice(0, 500);
      const args = {
        businessId: review.businessId,
        assetId: review.assetId,
        voidToken: token.token,
        ...(!restore && trimmed ? { reason: trimmed } : {}),
      };
      const result = await call(restore ? "restore_review" : "void_review", args, { timeoutMs });
      if (stale()) return null;
      const { data } = answer(result);
      const nextVoided = restore ? null : (data?.review?.voided ?? { by: "Staff", at: new Date(now()).toISOString(), ...(trimmed ? { reason: trimmed } : {}) });
      const cached = reviews.get(key);
      if (cached) cached.data = { ...cached.data, voided: nextVoided };
      voidStates.delete(key);
      changed();
      void open({ assetId: review.assetId, businessId: review.businessId }, { fresh: true }).catch(() => {});
      Promise.resolve(queueFlight).catch(() => {}).then(() => { if (!stale()) return readQueue(); }).catch(() => {});
      return { ok: true, voided: nextVoided };
    } catch (error) {
      if (stale()) return null;
      voidStates.set(key, { state: "failed", action, message: plain(error?.message ?? error, 240) || "Couldn't update test status." });
      changed();
      return { ok: false, error };
    }
  };

  /** Shelves or unshelves a review through the app-only tool using its
   * single-use voidToken. A shelved review leaves the queue with no verdict. */
  const shelve = async (review, { unshelve = false, note = "" } = {}) => {
    if (disposed || !review?.businessId || !review?.assetId) return null;
    const key = reviewAssetKey(review.businessId, review.assetId);
    if (shelfStates.get(key)?.state === "saving") return null;
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    const action = unshelve ? "unshelve" : "shelve";
    shelfStates.set(key, { state: "saving", action, message: "" });
    changed();
    let token = voidTokens.get(key);
    try {
      if (!token || token.expiresAt - now() < REVIEW_TOKEN_RENEW_MS) {
        await open({ assetId: review.assetId, businessId: review.businessId }, { fresh: true });
        if (stale()) return null;
        token = voidTokens.get(key);
      }
      if (!token) {
        shelfStates.set(key, { state: "failed", action, message: "Shelving isn't available on this review right now." });
        changed();
        return { ok: false };
      }
      voidTokens.delete(key); // single use, whatever the answer
      const trimmed = String(note ?? "").trim().slice(0, 2000);
      const args = {
        businessId: review.businessId,
        assetId: review.assetId,
        voidToken: token.token,
        ...(!unshelve && trimmed ? { note: trimmed } : {}),
      };
      const result = await call(unshelve ? "unshelve_review" : "shelve_review", args, { timeoutMs });
      if (stale()) return null;
      const { data } = answer(result);
      const nextShelved = unshelve ? null : (data?.review?.shelved ?? { by: "You" });
      const cached = reviews.get(key);
      if (cached) cached.data = { ...cached.data, shelved: nextShelved };
      if (!unshelve) {
        const withoutReview = (value) => {
          if (!value?.reviews?.some((entry) => entry.assetId === review.assetId && entry.businessId === review.businessId)) return value;
          let removed = 0;
          const kept = value.reviews.filter((entry) => {
            if (entry.assetId === review.assetId && entry.businessId === review.businessId) {
              removed += (entry.items ?? []).length;
              return false;
            }
            return true;
          });
          return { ...value, total: Math.max(0, (value.total ?? removed) - removed), reviews: kept };
        };
        queue = withoutReview(queue);
        for (const known of scoped.values()) known.queue = withoutReview(known.queue);
      }
      shelfStates.delete(key);
      for (const known of scoped.values()) if (known.flight) known.again = true;
      for (const listener of [...shelfListeners]) { try { listener({ businessId: review.businessId, assetId: review.assetId, shelved: !unshelve }); } catch {} }
      changed();
      open({ assetId: review.assetId, businessId: review.businessId }, { fresh: true }).catch(() => {});
      return { ok: true, shelved: !unshelve, next: data?.next ?? "" };
    } catch (error) {
      if (stale()) return null;
      shelfStates.set(key, {
        state: "failed",
        action,
        message: plain(error?.message ?? error, 200) || (unshelve ? "Couldn't unshelve this review." : "Couldn't shelve this review."),
      });
      changed();
      open({ assetId: review.assetId, businessId: review.businessId }, { fresh: true }).catch(() => {});
      return { ok: false, error };
    }
  };

  /** An image of the item's work as a data URL, read through get_review_file
   * (the MCP origin only): `which` is "after" (the preview) or "before". */
  /** A picture behind a link the server shared: read through get_review_file
   * (the MCP origin; an image part) when its path is a review file; a capture,
   * which may not be, is shown from its own exact-file link if that read fails. */
  const readPicture = async (businessId, assetId, version, link, { direct = false, thumbnail = false } = {}) => {
    const at = epoch;
    if (!link?.url || !/^image\//.test(String(link.contentType ?? ""))) return null;
    const match = String(link.url).match(/^https:\/\/[^/]+\/v\/[^/]+\/(.+)$/);
    if (match) {
      const path = match[1].split(/[?#]/)[0].split("/").map((part) => { try { return decodeURIComponent(part); } catch { return part; } }).join("/");
      try {
        const result = await read("get_review_file", { businessId, assetId, path, ...(version ? { version } : {}) }, thumbnail);
        if (!isCurrent(at)) return null;
        const part = !result?.isError && (result?.content ?? []).find((entry) => entry?.type === "image" && typeof entry.data === "string");
        if (part && /^image\/(png|jpeg|gif|webp|avif)$/.test(String(part.mimeType))) return `data:${part.mimeType};base64,${part.data}`;
      } catch {}
    }
    return isCurrent(at) && direct && /^https:\/\//.test(link.url) ? link.url : null;
  };
  const pictureFrom = (businessId, assetId, version, link, cacheKey, { direct = false } = {}) => {
    if (images.has(cacheKey)) return images.get(cacheKey);
    if (imageFlights.has(cacheKey)) return imageFlights.get(cacheKey);
    const at = epoch;
    const pending = Promise.resolve().then(() => (isCurrent(at) ? readPicture(businessId, assetId, version, link, { direct }) : null)).catch(() => null);
    imageFlights.set(cacheKey, pending);
    pending.then((src) => {
      if (!isCurrent(at)) return;
      imageFlights.delete(cacheKey);
      setBounded(images, cacheKey, pending, REVIEW_CACHE_LIMITS.images);
      if (!src) return;
      setBounded(pictures, cacheKey, src, REVIEW_CACHE_LIMITS.pictures);
      changed();
    });
    return pending;
  };
  /** An image of the item's work as a data URL (or a capture's own link):
   * `which` is "after" (the preview), "before", or a capture of the page (REVIEW_SHOTS). */
  const REVIEW_SHOTS = ["capture", "beforeCapture", "searchCapture", "phoneCapture", "beforePhoneCapture"];
  /** The link the server gave now for one of the item's pictures. */
  const mediaLink = (id, which) => {
    const shots = captures.get(id);
    return REVIEW_SHOTS.includes(which) ? shots?.[which] : previews.get(id)?.[which];
  };
  /** Pictures are kept by the exact link they were read from, so a new
   * version's work never shows an older version's picture, even one whose
   * read finishes late. */
  const mediaKey = (id, which, link) => `${id}/${which}/${link?.url ?? ""}`;
  const image = (businessId, assetId, key, which = "after") => {
    const id = reviewItemId(businessId, assetId, key);
    const link = mediaLink(id, which);
    const version = cachedReview(businessId, assetId)?.items?.find((entry) => entry.key === key)?.version;
    return pictureFrom(businessId, assetId, version, link, mediaKey(id, which, link), { direct: REVIEW_SHOTS.includes(which) });
  };
  // The list's pictures are kept small and apart from the full ones: a hundred rows of whole-page pictures is gigabytes
  // of memory, and a cache shorter than the list reads every picture again at every refresh.
  const thumbs = new Map(), thumbFlights = new Set();
  const thumbOf = (entry) => {
    const link = entry?.capture?.desktop ?? entry?.capture?.phone ?? entry?.capture;
    if (typeof link?.url !== "string") return null;
    // The queue signs a fresh link on every read, but the file behind it is the same: kept by the version's file.
    const file = String(link.url).match(/^https:\/\/[^/]+\/v\/[^/]+\/([^?#]+)/)?.[1];
    return { link, key: `${entry.businessId}/${entry.assetId}/${file && Number.isInteger(entry.version) ? `${entry.version}/${file}` : link.url}` };
  };
  /** The capture the queue lists for a review, as a small picture of its top, once read. One that can't be read
   * through Black 4 is shown from its own link, always the newest: those expire. */
  const queuePicture = (entry) => {
    const thumb = thumbOf(entry);
    if (!thumb) return null;
    const { key, link } = thumb, kept = thumbs.get(key);
    if (kept) return kept.src ?? (kept.linked ? link.url : null);
    if (thumbFlights.has(key)) return null;
    const at = epoch;
    thumbFlights.add(key);
    void readPicture(entry.businessId, entry.assetId, entry.version, { url: link.url, contentType: link.contentType ?? "image/jpeg" }, { direct: true, thumbnail: true })
      .then(async (src) => (src?.startsWith("data:") ? { src: await reviewThumbnail(src) } : { src: null, linked: !!src })).catch(() => ({ src: null })).then((found) => {
        if (!isCurrent(at)) return;
        thumbFlights.delete(key);
        setBounded(thumbs, key, found, REVIEW_CACHE_LIMITS.thumbs);
        changed(); // no picture: the row gives its room back
      });
    return null;
  };
  /** Whether the queue's picture of this row is still being read: the row keeps its room until then. */
  const queuePictureComing = (entry) => { const thumb = thumbOf(entry); return !!thumb && !queuePicture(entry) && thumbFlights.has(thumb.key); };

  // ---- deciding ----------------------------------------------------------------
  const setReceipt = (id, receipt) => {
    if (receipt) receipts.set(id, receipt); else receipts.delete(id);
    changed();
  };
  /** Marks the cached item decided with the server's own decision. */
  const decided = (receipt, decision) => {
    const cached = reviews.get(reviewAssetKey(receipt.businessId, receipt.assetId));
    if (cached) {
      cached.data = { ...cached.data, items: (cached.data.items ?? []).map((item) => item.key !== receipt.key ? item
        : { ...item, decidable: false, mayApprove: false, maySendBack: false, status: "decided", decision: { ...(item.decision ?? {}), ...decision } }) };
    }
    const without = (value) => {
      if (!value?.reviews?.some((review) => review.assetId === receipt.assetId && review.businessId === receipt.businessId
        && (review.items ?? []).some((item) => item.key === receipt.key))) return value;
      return { ...value, total: Math.max(0, (value.total ?? 1) - 1), reviews: value.reviews
        .map((review) => review.assetId !== receipt.assetId || review.businessId !== receipt.businessId ? review
          : { ...review, items: (review.items ?? []).filter((item) => item.key !== receipt.key) })
        .filter((review) => review.items.length) };
    };
    queue = without(queue);
    for (const known of scoped.values()) known.queue = without(known.queue);
  };
  /** Tells each decision listener a decision this copy sent is saved. */
  const announce = (receipt, decision) => {
    const saved = { businessId: receipt.businessId, businessName: receipt.businessName, assetId: receipt.assetId, key: receipt.key,
      verdict: receipt.verdict, feedback: receipt.feedback, title: receipt.title, version: receipt.version, wakeOrigin: receipt.wakeOrigin, decision };
    for (const listener of [...decisionListeners]) { try { listener(saved); } catch {} }
  };
  /** Reads the review again and settles a receipt from the item's own decision. */
  const settle = async (id, fallback) => {
    const receipt = receipts.get(id);
    if (!receipt) return;
    let item;
    try {
      const data = await open({ assetId: receipt.assetId, businessId: receipt.businessId }, { fresh: true });
      item = data.items?.find((entry) => entry.key === receipt.key);
    } catch {}
    if (disposed || !receipts.get(id)) return; // undone or cleared meanwhile
    if (item && item.version !== receipt.version) {
      setReceipt(id, { ...receipt, state: "conflict", code: "stale_review", message: "A newer version arrived. Read it, then decide again." });
      return;
    }
    if (item?.decision) {
      const mine = item.decision.verdict === receipt.verdict;
      setReceipt(id, { ...receipt, state: mine ? "saved" : "conflict", decision: item.decision,
        message: mine ? "" : "Someone else decided this item first." });
      if (mine) { decided(receipt, item.decision); announce({ ...receipt, feedback: item.decision.feedback ?? "" }, item.decision); }
      return;
    }
    setReceipt(id, { ...receipt, ...fallback });
  };

  const send = async (id) => {
    const receipt = receipts.get(id);
    if (!receipt || disposed) return;
    const mine = epoch;
    const stale = () => mine !== epoch || disposed;
    setReceipt(id, { ...receipt, state: "sending", message: "" });
    let token = tokens.get(id);
    try {
      if (!token || token.expiresAt - now() < REVIEW_TOKEN_RENEW_MS) {
        await open({ assetId: receipt.assetId, businessId: receipt.businessId }, { fresh: true });
        if (stale()) return;
        token = tokens.get(id);
        const item = cachedReview(receipt.businessId, receipt.assetId)?.items?.find((entry) => entry.key === receipt.key);
        if (item?.decision) return settle(id);
        if (!token) {
          setReceipt(id, { ...receipt, state: "conflict", code: "not_decidable", message: "This item can't be decided here any more." });
          return;
        }
      }
      // A renewed token can name a version the person has not seen: nothing is sent.
      if (token.version !== receipt.version) {
        setReceipt(id, { ...receipt, state: "conflict", code: "stale_review", message: "A newer version arrived. Read it, then decide again." });
        return;
      }
    } catch (error) {
      setReceipt(id, { ...receipt, state: "failed", message: plain(error?.message ?? error, 200) || "Couldn't reach Black 4." });
      return;
    }
    tokens.delete(id); // single use, whatever the answer
    let result;
    try {
      let timer;
      const late = new Promise((_, reject) => { timer = setTimer(() => reject(Object.assign(new Error("No answer in time."), { code: "timeout" })), timeoutMs); });
      const ask = () => call("decide_review_item", {
        businessId: receipt.businessId, assetId: receipt.assetId, version: receipt.version, itemKey: receipt.key,
        verdict: receipt.verdict, decisionToken: token.token, ...(receipt.feedback ? { feedback: receipt.feedback } : {}),
      }, { timeoutMs });
      // Too many at once (HTTP 429): the same call with the same token is safe
      // to repeat (Platform Control returns the saved decision), after a pause.
      const attempt = async (left) => {
        try { return await ask(); } catch (error) {
          if (left > 0 && /HTTP 429/.test(String(error?.message)) && !stale()) {
            await new Promise((resolve) => setTimer(resolve, 1500));
            return attempt(left - 1);
          }
          throw error;
        }
      };
      try {
        result = await Promise.race([attempt(3), late]);
      } finally { clearTimer(timer); }
    } catch (error) {
      if (stale()) return;
      // It may or may not have arrived: read before claiming anything.
      if (["timeout", "offline", "http"].includes(error?.code) || !error?.code) {
        setReceipt(id, { ...receipt, state: "unknown", message: "Checking whether it saved…" });
        return settle(id, { state: "unknown", message: "Couldn't confirm it saved." });
      }
      setReceipt(id, { ...receipt, state: "failed", message: plain(error?.message ?? error, 200) });
      return;
    }
    if (stale()) return;
    let data;
    try { data = answer(result).data; } catch (error) {
      const code = error?.serverCode;
      if (REVIEW_CONFLICTS.includes(code)) {
        setReceipt(id, { ...receipt, state: "conflict", code, message: code === "decision_exists" ? "This item was already decided." : "A newer version arrived. Read it, then decide again." });
        return settle(id, { state: "conflict", code, message: receipts.get(id)?.message });
      }
      if (REVIEW_TOKEN_CODES.includes(code)) return settle(id, { state: "failed", code, message: "That decision link lapsed. Try again." });
      setReceipt(id, { ...receipt, state: "failed", code, message: plain(error?.message ?? error, 200) || "Black 4 refused the decision." });
      return;
    }
    const decision = data?.decision;
    if (!decision || decision.itemKey !== receipt.key || decision.verdict !== receipt.verdict
      || (decision.version != null && decision.version !== receipt.version)
      || (decision.businessId != null && decision.businessId !== receipt.businessId)
      || (decision.assetId != null && decision.assetId !== receipt.assetId)) {
      setReceipt(id, { ...receipt, state: "unknown", message: "Checking whether it saved…" });
      return settle(id, { state: "unknown", message: "Couldn't confirm it saved." });
    }
    decided(receipt, decision);
    setReceipt(id, { ...receipt, state: "saved", decision, message: "" });
    announce(receipt, decision);
  };

  // At most REVIEW_PARALLEL decisions in flight (bulk approvals): the server
  // limits a customer's parallel calls.
  const waiting = [];
  let inFlight = 0;
  const enqueue = (id) => { waiting.push(id); pump(); };
  const pump = () => {
    while (inFlight < REVIEW_PARALLEL && waiting.length && !disposed) {
      const id = waiting.shift();
      inFlight += 1;
      send(id).finally(() => { inFlight -= 1; pump(); });
    }
  };
  /** A person chose a verdict: it waits `undoMs` for Undo, then is sent.
   * Ask for changes and Reject need feedback. Returns the receipt, or null. */
  const propose = ({ review, item, verdict, feedback = "" }) => {
    if (disposed || !review || !item || !REVIEW_VERDICTS.includes(verdict)) return null;
    const id = reviewItemId(review.businessId, review.assetId, item.key);
    if (["pending", "sending", "saved"].includes(receipts.get(id)?.state)) return receipts.get(id);
    if (!(verdict === "approved" ? canDecide : canSendBack)(review, item)) return null;
    const note = String(feedback ?? "").trim().slice(0, 8000);
    if (verdict !== "approved" && !note) return null;
    // Local agents may publish through a person's sign-in. The waker can match their
    // post in the recorded thread even when the Review has no verified agent key.
    const wakeOrigin = item.producer
      ? { agent: item.producer.verified?.agentKey === true ? item.producer.agentKey : null, name: item.producer.agent ?? null,
          root: item.threadId, executor: item.executorAgent ?? review.executorAgent, buzz: item.buzz ?? review.buzz }
      : null;
    const receipt = { id, wakeOrigin, state: "pending", verdict, feedback: note, businessId: review.businessId, businessName: review.businessName, assetId: review.assetId,
      key: item.key, version: item.version, title: item.card?.question || item.title, deadline: now() + undoMs, message: "" };
    clearTimer(timers.get(id));
    timers.set(id, setTimer(() => { timers.delete(id); enqueue(id); }, undoMs));
    setReceipt(id, receipt);
    return receipt;
  };
  /** Buzz or the browser tab is closing: whatever still waits goes now, or it would be lost without a word. */
  const flush = () => {
    for (const [id, timer] of timers) { clearTimer(timer); waiting.push(id); }
    timers.clear();
    while (waiting.length && !disposed) void send(waiting.shift());
  };
  /** Stops a decision still in its Undo window: nothing was sent. */
  const undo = (id) => {
    if (receipts.get(id)?.state !== "pending") return false;
    clearTimer(timers.get(id));
    timers.delete(id);
    setReceipt(id, null);
    return true;
  };
  /** The same intent again, now (a person's click). */
  const retry = (id) => {
    const receipt = receipts.get(id);
    if (!receipt || receipt.state !== "failed") return;
    enqueue(id);
  };
  /** Reads an unsure receipt's item again. */
  const recheck = (id) => {
    const receipt = receipts.get(id);
    if (!receipt || !["unknown", "conflict"].includes(receipt.state)) return Promise.resolve();
    return settle(id, { state: receipt.state, message: receipt.message });
  };
  /** Forgets a conflict once the person loads the new version. */
  const clear = (id) => { if (["conflict", "failed", "unknown"].includes(receipts.get(id)?.state)) setReceipt(id, null); };

  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /** Hears each decision this copy saved: `{ businessId, businessName, assetId, key, verdict, feedback, title, decision }`. */
    onDecided(listener) { decisionListeners.add(listener); return () => decisionListeners.delete(listener); },
    get revision() { return revision; },
    get queue() { return queue; },
    flush, noteQueue, withdraw, readMissing: () => readMissing(), readQueue, readScoped, scopedQueue, scopedError, open, cachedReview, peek, canDecide, canSendBack, image,
    /** An image of the work already read (`after`, `before` or `capture`), or null. */
    picture: (businessId, assetId, key, which = "after") => {
      const id = reviewItemId(businessId, assetId, key);
      return pictures.get(mediaKey(id, which, mediaLink(id, which))) ?? null;
    },
    /** Which picture of the work there is to show: the platform's capture, else an image preview. */
    pictureKind: (businessId, assetId, key) => {
      const id = reviewItemId(businessId, assetId, key);
      if (captures.get(id)?.capture) return "capture";
      return /^image\//.test(String(previews.get(id)?.after?.contentType ?? "")) ? "after" : null;
    },
    hasBefore: (businessId, assetId, key) => /^image\//.test(String(previews.get(reviewItemId(businessId, assetId, key))?.before?.contentType ?? "")),
    hasBeforeCapture: (businessId, assetId, key) => !!captures.get(reviewItemId(businessId, assetId, key))?.beforeCapture,
    /** The phone-size picture's name for a view ("after" or "before"), or null when only the desktop one was taken. */
    phoneKind: (businessId, assetId, key, shown) => {
      const kind = shown === "before" ? "beforePhoneCapture" : "phoneCapture";
      return captures.get(reviewItemId(businessId, assetId, key))?.[kind] ? kind : null;
    },
    hasSearchCapture: (businessId, assetId, key) => !!captures.get(reviewItemId(businessId, assetId, key))?.searchCapture,
    queuePicture, queuePictureComing,
    /** The work's own preview link (a page or file the server shared for
     * showing the work), or null. Never a decision token. */
    preview: (businessId, assetId, key) => {
      const link = previews.get(reviewItemId(businessId, assetId, key))?.after;
      return typeof link?.url === "string" && /^https:\/\//.test(link.url) && !/^image\//.test(String(link.contentType ?? "")) ? link.url : null;
    },
    /** The page as it is now, from the review's own bundle (Platform Control's
     * `beforePreviews`), to open live like the work; null without one. */
    beforePreview: (businessId, assetId, key) => {
      const link = previews.get(reviewItemId(businessId, assetId, key))?.before;
      return typeof link?.url === "string" && /^https:\/\//.test(link.url) && !/^image\//.test(String(link.contentType ?? "")) ? link.url : null;
    },
    /** How the page would look in search results, when the review carries that; null without one. */
    searchPreview: (businessId, assetId, key) => {
      const link = previews.get(reviewItemId(businessId, assetId, key))?.search;
      return typeof link?.url === "string" && /^https:\/\//.test(link.url) && !/^image\//.test(String(link.contentType ?? "")) ? link.url : null;
    },
    /** What kind of file such a link is ("text/html", "application/pdf"), or undefined. */
    previewType: (businessId, assetId, key, which = "after") => previews.get(reviewItemId(businessId, assetId, key))?.[which]?.contentType,
    receipt: (id) => receipts.get(id) ?? null,
    /** How many decisions haven't left yet. */
    unsent: () => timers.size + waiting.length,
    /** Forgets everything of the last connection: cancels any decision still in
     * its Undo window (nothing is sent) and drops tokens, reviews and receipts. */
    reset() {
      for (const timer of timers.values()) clearTimer(timer);
      timers.clear();
      waiting.length = 0;
      for (const thumbnail of thumbnails.splice(0)) thumbnail.resolve(null);
      foregroundReads = 0;
      for (const map of [tokens, voidTokens, voidStates, shelfStates, assignStates, reviewers, reportStates, undoStates, undoFlights, previews, captures, reviews, flights, businesses, receipts, imageFlights, images, pictures, thumbs, thumbFlights, scoped, missingRead]) map.clear();
      queue = null;
      queueFlight = null;
      serverNeedsBusiness = false;
      epoch += 1;
      changed();
    },
    receipts: () => [...receipts.values()],
    canShelve, shelfStatus, shelve, canVoid, voidStatus, voidReview, canAssign, assignStatus, assignableReviewers, assign,
    onShelf(listener) { shelfListeners.add(listener); return () => shelfListeners.delete(listener); },
    reportStatus, markReport,
    undoStatus, checkUndo, createUndo,
    onReportMarked(listener) { reportListeners.add(listener); return () => reportListeners.delete(listener); },
    propose, undo, retry, recheck, clear,
    dispose() {
      disposed = true;
      for (const thumbnail of thumbnails.splice(0)) thumbnail.resolve(null);
      for (const timer of timers.values()) clearTimer(timer);
      timers.clear();
      tokens.clear();
      voidTokens.clear();
      voidStates.clear();
      shelfStates.clear();
      assignStates.clear();
      reviewers.clear();
      reportStates.clear();
      undoStates.clear();
      undoFlights.clear();
      listeners.clear();
      decisionListeners.clear();
      reportListeners.clear();
    },
  };
}

/** A word diff of two texts, as runs `{ kind: "same" | "added" | "removed", text }`.
 * Whole words and their spaces; long texts fall back to one removed and one added run. */
function wordDiff(before, after) {
  const split = (text) => String(text ?? "").match(/\s+|[^\s]+/g) ?? [];
  const a = split(before), b = split(after);
  if (a.length * b.length > 250000) return [...(a.length ? [{ kind: "removed", text: a.join("") }] : []), ...(b.length ? [{ kind: "added", text: b.join("") }] : [])];
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const runs = [];
  const push = (kind, text) => { const last = runs[runs.length - 1]; if (last?.kind === kind) last.text += text; else runs.push({ kind, text }); };
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { push("same", a[i]); i++; j++; }
    else if (table[i + 1][j] >= table[i][j + 1]) push("removed", a[i++]);
    else push("added", b[j++]);
  }
  while (i < a.length) push("removed", a[i++]);
  while (j < b.length) push("added", b[j++]);
  return runs;
}
