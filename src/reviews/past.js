// ---- Reviews already decided, and the ones set aside -------------------------
// Two lists beside the queue: Decided (review_decision_history) and Shelved
// (shelved_reviews). Both tools are the plugin's alone, read for one business
// at a time, a page at a time; the work itself opens as any review does.

const REVIEW_DECIDED = "decided", REVIEW_SHELVED = "shelved";
const reviewIsPast = (lane) => lane === REVIEW_DECIDED || lane === REVIEW_SHELVED;
const REVIEW_PAST_START = Object.freeze({ verdict: "", period: "30", search: "" });

/** What became of a decision, in a word or two and a tone (the kit's signals):
 * green it's live or done, blue an agent has it, amber it needs a person,
 * purple a new version came, gray nothing more happens. */
function reviewPastState(decision) {
  if (decision.withdrawn) return { tone: "off", label: "Withdrawn" };
  if (decision.verdict === "rejected") return { tone: "off", label: "Rejected" };
  const newer = decision.superseded || decision.hasNewerVersion;
  if (decision.verdict === "changes_requested") return newer ? { tone: "ready", label: "New version came" } : { tone: "moving", label: "Changes asked" };
  if (decision.changeState === "done") return decision.outcome === "went_live" ? { tone: "good", label: "Live" } : { tone: "good", label: "Done" };
  if (decision.changeState === "unsure") return { tone: "attention", label: "We're not sure it went out" };
  if (decision.changeState === "failed") return { tone: "attention", label: "Couldn't finish" };
  if (decision.changeState === "doing") return { tone: "moving", label: "Being done" };
  if (decision.changeState === "waiting") {
    if (decision.status === "not_applicable") return { tone: "good", label: "Approved" };
    if (newer) return { tone: "ready", label: "New version came" };
    return { tone: "moving", label: "Approved, not started" };
  }
  if (decision.status === "completed") return decision.outcome === "went_live" ? { tone: "good", label: "Live" }
    : decision.outcome === "did_not_go_live" ? { tone: "off", label: "Done, not live" } : { tone: "good", label: "Done" };
  if (decision.status === "blocked") return { tone: "attention", label: "Couldn't finish" };
  if (decision.status === "not_applicable") return { tone: "good", label: "Approved" };
  // Approved, then a newer version came before anyone ran it: this one no longer applies.
  if (decision.status === "pending" && newer) return { tone: "ready", label: "New version came" };
  return { tone: "moving", label: decision.status === "in_progress" ? "Being done" : "Approved, not started" };
}

/** The heading a day falls under: Today, Yesterday, This week, then its month. */
function reviewPastDay(at, now = Date.now()) {
  const day = new Date(at);
  if (!Number.isFinite(day.getTime())) return "Earlier";
  const midnight = (value) => { const date = new Date(value); return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime(); };
  // Rounded: a day is 23 or 25 hours long when the clocks change.
  const days = Math.round((midnight(now) - midnight(day)) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Last 7 days";
  return day.toLocaleDateString(undefined, { month: "long", ...(day.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
}
const reviewPastDate = (at) => { const day = new Date(at); return Number.isFinite(day.getTime()) ? day.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : ""; };
/** A row's own day or, under Today and Yesterday, its time. */
const reviewPastWhen = (at, now = Date.now()) => ["Today", "Yesterday"].includes(reviewPastDay(at, now)) ? new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : reviewPastDate(at);
/** What a person wrote, in their own words: the row cuts it at two lines, the opened review has it all. */
const reviewQuoted = (text) => { const words = plain(text, 180).replace(/\s+/g, " ").trim(); return words ? `“${words}${String(text).trim().length > 180 ? "…" : ""}”` : null; };

/** One answer's entry as every list of reviews draws it: what to open, its words, its state and its day. */
function reviewPastEntry(kind, businessId, entry) {
  const key = kind === REVIEW_DECIDED ? entry.itemKey : undefined;
  const row = reviewRow({ ...entry, reviewTitle: entry.reviewTitle ?? entry.title });
  const system = row.destination?.shortLabel ?? null;
  const base = { id: kind === REVIEW_DECIDED ? entry.id : entry.assetId, businessId, assetId: entry.assetId, key, title: row.title, row };
  if (kind === REVIEW_SHELVED) {
    const jobName = plain(entry.job?.jobName ?? entry.job?.name ?? "", 80) || null;
    const itemCount = Number.isInteger(entry.items) && entry.items > 1 ? `${entry.items} items` : null;
    const versionText = Number.isInteger(entry.version) && entry.version > 1 ? `v${entry.version}` : null;
    const takeaway = typeof entry.takeaway === "string" && entry.takeaway.trim() ? plain(entry.takeaway, 180) : null;
    const shelfNote = reviewQuoted(entry.shelved?.note) ?? (entry.shelved?.by ? `Set aside by ${plain(entry.shelved.by, 80)}` : null);
    return {
      ...base,
      at: entry.shelved?.at,
      metaChips: [jobName ? { label: jobName, glyph: "clock" } : null, itemCount ? { label: itemCount } : null, versionText ? { label: versionText } : null].filter(Boolean),
      line: [system, shelfNote, takeaway].filter(Boolean).join(" · "),
    };
  }
  // Server's resultText leads on failed/unsure; otherwise what a person said, then resultText, then who it waits on, then which work it was.
  const quote = reviewQuoted(entry.feedback);
  const result = typeof entry.resultText === "string" && entry.resultText.trim() ? plain(entry.resultText, 180) : null;
  const urgentResult = result && (entry.changeState === "unsure" || entry.changeState === "failed");
  const said = urgentResult ? [result, quote].filter(Boolean).join(" · ")
    : quote ?? result ?? (entry.status === "blocked" && entry.waitingOn ? `Waiting on ${plain(entry.waitingOn, 80)}` : null);
  return { ...base, at: entry.decidedAt, state: reviewPastState(entry), test: entry.test === true, line: said ? [system, said].filter(Boolean).join(" · ") : row.line };
}

/** The pages read so far, per list, business and filters. What is held shows at once while it is read again. */
function reviewPast(call, { keep = 12 } = {}) {
  const tools = { [REVIEW_DECIDED]: "review_decision_history", [REVIEW_SHELVED]: "shelved_reviews" };
  let lists = new Map(); // key -> { entries, next, loading, more, error, loaded }
  let turn = 0; // moves on when what is held may be out of date
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const EMPTY = Object.freeze({ entries: [], next: null, loading: false, more: false, error: null, loaded: false });
  const keyOf = (kind, { businessId, verdict = "", period = "30", search = "" }) =>
    JSON.stringify([kind, businessId, ...(kind === REVIEW_DECIDED ? [verdict, period] : []), search.trim().toLowerCase()]);
  const state = (kind, scope) => lists.get(keyOf(kind, scope)) ?? EMPTY;

  const read = async (kind, scope, { more = false } = {}) => {
    const key = keyOf(kind, scope), held = lists, before = state(kind, scope), began = turn;
    if (more ? before.more || before.loading || !before.next : before.loading) return;
    const set = (patch) => { if (held === lists) { const now = { ...state(kind, scope), ...patch }; lists.delete(key); lists.set(key, now); for (const old of lists.keys()) { if (lists.size <= keep) break; lists.delete(old); } emit(); } };
    set(more ? { more: true, error: null } : { loading: true, error: null });
    try {
      const search = scope.search?.trim();
      const answer = readAnswer(await call(tools[kind], { businessId: scope.businessId, ...(search ? { search } : {}), ...(more ? { cursor: before.next } : {}),
        ...(kind === REVIEW_DECIDED ? { period: scope.period === "all" ? "all" : "30", ...(scope.verdict ? { verdict: scope.verdict } : {}) } : {}) }));
      const data = answer?.data ?? answer;
      const page = kind === REVIEW_DECIDED ? data?.decisions : data?.reviews;
      // An answer without its list is not an empty one.
      if (!Array.isArray(page)) throw new Error("Black 4 sent an answer Reviews can't read.");
      const entries = page.map((entry) => reviewPastEntry(kind, scope.businessId, entry));
      const known = new Set(more ? before.entries.map((entry) => entry.id) : []);
      set({ entries: more ? [...before.entries, ...entries.filter((entry) => !known.has(entry.id))] : entries, next: data?.next ?? null, loading: false, more: false, loaded: true });
      // Something changed while it was on its way: this answer may miss it.
      if (!more && held === lists && turn !== began) void read(kind, scope);
    } catch (error) { set({ loading: false, more: false, error }); }
  };
  return {
    state, read, get turn() { return turn; },
    /** What is held may be out of date: the list on screen reads again. */
    stale() { turn += 1; emit(); },
    /** Off the shelf: gone from the list at once. */
    unshelved(assetId) {
      for (const [key, list] of lists) if (JSON.parse(key)[0] === REVIEW_SHELVED) lists.set(key, { ...list, entries: list.entries.filter((entry) => entry.assetId !== assetId) });
      turn += 1; emit();
    },
    reset() { lists = new Map(); turn += 1; emit(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

/** The two lists on screen. `rowTile` is the queue's own tile, so one system looks the same in every list. */
function reviewPastScreens(React, past, { ui, rowTile }) {
  const h = React.createElement;
  const READS = { approved: "Approved", changes_requested: "Changes asked", rejected: "Rejected" };

  /** Reads the list for what is chosen, and again when something changed; a search waits for the typing to stop. */
  const usePast = (lane, businessId, filters, connected) => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => past.subscribe(() => setTick((n) => n + 1)), []);
    const [search, setSearch] = React.useState(filters.search);
    React.useEffect(() => {
      if (search === filters.search) return undefined;
      if (!filters.search) { setSearch(""); return undefined; }
      const timer = setTimeout(() => setSearch(filters.search), 300);
      return () => clearTimeout(timer);
    }, [filters.search, search]);
    const on = reviewIsPast(lane) && !!businessId && connected;
    const scope = { businessId, verdict: filters.verdict, period: filters.period, search };
    React.useEffect(() => { if (on) void past.read(lane, scope); }, [on, lane, businessId, filters.verdict, filters.period, search, past.turn]);
    const list = on ? past.state(lane, scope) : null;
    return { on, list, entries: list?.entries ?? [], settled: search === filters.search, retry: () => void past.read(lane, scope), more: () => void past.read(lane, scope, { more: true }) };
  };

  /** Search, and for Decided which decisions and how far back. */
  function PastFilters({ lane, filters, onFilters }) {
    const set = (patch) => onFilters({ ...filters, ...patch });
    return h(ui.Stack, { gap: 2 },
      h(ui.SearchField, { value: filters.search, width: "100%", onChange: (search) => set({ search }),
        ...(lane === REVIEW_DECIDED ? { label: "Search decisions", placeholder: "Search titles, feedback and results" } : { label: "Search shelved reviews", placeholder: "Search shelved reviews" }) }),
      lane === REVIEW_DECIDED ? h(ui.Actions, null,
        h(ui.Pill, { key: "verdict", label: "Decision", value: filters.verdict || "all", onChange: (verdict) => set({ verdict: verdict === "all" ? "" : verdict }),
          options: [{ id: "all", label: "All decisions" }, ...Object.entries(READS).map(([id, label]) => ({ id, label }))] }),
        h(ui.Pill, { key: "period", label: "How far back", value: filters.period, onChange: (period) => set({ period }),
          options: [{ id: "30", label: "Last 30 days" }, { id: "all", label: "All time" }] })) : null);
  }

  function PastList({ lane, pastList, filters, onFilters, selected, onOpen }) {
    const { list, entries, settled, retry, more } = pastList;
    if (list.error && !entries.length) return h(ui.Failure, { message: lane === REVIEW_DECIDED ? "Could not load past decisions." : "Could not load shelved reviews.", retry, retryLabel: "Try again" });
    if (!entries.length && (!list.loaded || !settled)) return h(ui.Skeleton, { layout: "list" });
    if (!entries.length) {
      const narrowed = filters.search.trim() || (lane === REVIEW_DECIDED && filters.verdict);
      const reach = lane === REVIEW_DECIDED && filters.period !== "all" ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => onFilters({ ...filters, period: "all" }) }, "Look at all time") : undefined;
      return h(ui.EmptyState, { frame: "none", glyph: narrowed ? "search" : lane === REVIEW_DECIDED ? "decisions" : "inbox", action: reach,
        title: narrowed ? "Nothing matches" : lane === REVIEW_DECIDED ? (reach ? "Nothing decided in the last 30 days" : "Nothing decided yet") : "Nothing shelved",
        description: narrowed || lane === REVIEW_DECIDED ? undefined : "Shelve good work that can't run yet, and it waits here." });
    }
    // Decisions fall under their day; the shelf is one list, each with the day it was set aside.
    const groups = [];
    for (const entry of entries) {
      const label = lane === REVIEW_DECIDED ? reviewPastDay(entry.at) : undefined;
      const group = groups.at(-1);
      if (group && group.label === label) group.entries.push(entry); else groups.push({ label, entries: [entry] });
    }
    return h(ui.Stack, { gap: 4 },
      ...groups.map((group, at) => h(ui.ListGroup, { key: `${group.label ?? "all"}-${at}`, label: group.label },
        ...group.entries.map((entry) => h(ui.SelectRow, { key: entry.id, title: entry.title, subtitle: entry.line || undefined, meta: lane === REVIEW_DECIDED ? reviewPastWhen(entry.at) : reviewPastDate(entry.at), avatar: rowTile(entry.row),
          status: entry.state, chips: [...(entry.metaChips ?? []), ...(entry.test ? [{ label: "Test" }] : [])].length ? [...(entry.metaChips ?? []), ...(entry.test ? [{ label: "Test" }] : [])] : undefined,
          selected: !!selected && selected.assetId === entry.assetId && (!entry.key || selected.itemKey === entry.key), onOpen: () => onOpen(entry) })))),
      list.error ? h(ui.Failure, { message: "Could not load more.", retry: list.next ? more : retry, retryLabel: "Try again" })
        : list.next ? h(ui.Actions, null, h(ui.Button, { variant: "outline", size: "sm", loading: list.more, onClick: more }, lane === REVIEW_DECIDED ? "Load older decisions" : "Load more")) : null);
  }
  return { usePast, PastFilters, PastList };
}
