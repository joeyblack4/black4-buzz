// ---- Reports: what jobs tell you, apart from the Reviews you decide ----------
// A report (list_reviews kind "report") is only read: nothing to approve. Each
// person marks a report read by opening it and Done to take it off their own
// list (mark_report); a newer version comes back. "For me" holds the reports
// whose job sends to you or names nobody; "Everyone" holds every report.

/** Unread for you: not yet read or marked Done. */
function coreReportIsNew(report) {
  return !!report && !report.voided && report.read !== true && report.done !== true;
}

/** Reports of every business, newest first; Done ones only with `showDone`. */
function coreReportsShown(lists, { showDone = false } = {}) {
  const time = (report) => Date.parse(report?.updatedAt ?? "") || 0;
  return lists.flatMap((list) => list.reports.map((report) => ({ ...report, businessId: list.businessId, businessName: list.businessName })))
    .filter((report) => !report.voided && (showDone || report.done !== true))
    .sort((a, b) => time(b) - time(a));
}

/** One store per bridge call: the signed-in person's businesses, and each one's reports for "me" or "all". */
function coreReportsData(call, { maxBusinesses = 8 } = {}) {
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch {} } };
  // readAnswer throws Black 4's own refusal.
  const dataOf = (result) => {
    const data = readAnswer(result);
    return data?.data && data.kind === undefined ? data.data : data;
  };
  let businesses = null;
  let totalBusinesses = 0;
  const lists = new Map(); // who -> { lists: [{ businessId, businessName, reports }], totalBusinesses, loading, error, loaded }
  const flights = new Map();
  const state = (who) => lists.get(who) ?? { lists: [], totalBusinesses, loading: false, error: null, loaded: false };

  const load = (who = "me", { force = false } = {}) => {
    const now = state(who);
    if (now.loaded && !force) return Promise.resolve(now);
    if (flights.has(who)) return flights.get(who);
    lists.set(who, { ...now, loading: true, error: null });
    emit();
    const flight = (async () => {
      try {
        if (!businesses || force) {
          const answer = dataOf(await call("list_businesses", {}));
          const allBusinesses = (answer?.businesses ?? []).filter((row) => typeof row?.businessId === "string");
          totalBusinesses = allBusinesses.length;
          businesses = allBusinesses.slice(0, maxBusinesses);
        }
        const read = await Promise.all(businesses.map(async (business) => {
          const answer = dataOf(await call("list_reviews", { businessId: business.businessId, kind: "report", limit: 30, ...(who === "me" ? { to: "me" } : {}) }));
          // An older Platform Control ignores kind: keep only what it marks a report.
          const reports = (answer?.reviews ?? []).filter((report) => report && (!report.kind || report.kind === "report"));
          return { businessId: business.businessId, businessName: business.name ?? "", reports };
        }));
        lists.set(who, { lists: read, totalBusinesses, loading: false, error: null, loaded: true });
      } catch (error) {
        lists.set(who, { ...state(who), loading: false, error });
      } finally {
        flights.delete(who);
        emit();
      }
      return state(who);
    })();
    flights.set(who, flight);
    return flight;
  };

  /** Your own read, Done or back on your list: shown at once, put back if Black 4 refuses. */
  const mark = async (businessId, reportId, as) => {
    const before = new Map([...lists].map(([who, entry]) => [who, entry]));
    const patch = (report) => report.id !== reportId ? report
      : as === "new" ? { ...report, read: false, done: false }
      : { ...report, read: true, done: as === "done" ? true : !!report.done };
    for (const [who, entry] of lists) {
      lists.set(who, { ...entry, lists: entry.lists.map((list) => list.businessId !== businessId ? list : { ...list, reports: list.reports.map(patch) }) });
    }
    emit();
    try {
      return dataOf(await call("mark_report", { businessId, reviewId: reportId, as }));
    } catch (error) {
      for (const [who, entry] of before) lists.set(who, entry);
      emit();
      throw error;
    }
  };

  /** Reflects a mark_report saved from an inline chat card without another network round-trip. */
  const syncMark = (businessId, reportId, as) => {
    let touched = false;
    const patch = (report) => {
      if (report.id !== reportId) return report;
      touched = true;
      return as === "new" ? { ...report, read: false, done: false } : { ...report, read: true, done: as === "done" ? true : !!report.done };
    };
    for (const [who, entry] of lists) {
      lists.set(who, { ...entry, lists: entry.lists.map((list) => list.businessId !== businessId ? list : { ...list, reports: list.reports.map(patch) }) });
    }
    if (touched) emit();
  };

  return {
    load,
    mark,
    syncMark,
    state,
    unread: () => coreReportsShown(state("me").lists).filter(coreReportIsNew).length,
    reset() { businesses = null; lists.clear(); flights.clear(); emit(); },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}

/** The Reports dock page and its badge. `ReviewItem` draws the report's own page; its footer is Done, never Approve. */
function coreReportsScreens(React, reports, { ui, ReviewItem, useConnection, NotConnected, accountActions = () => [], say = () => {}, canMarkReport = (_account, _businessId) => true }) {
  const h = React.createElement;
  const useReports = () => {
    const [, setTick] = React.useState(0);
    React.useEffect(() => { const off = reports.subscribe(() => setTick((n) => n + 1)); setTick((n) => n + 1); return off; }, []);
  };
  const markAs = (report, as) => { void reports.mark(report.businessId, report.id, as).catch((error) => say(String(error?.message ?? "Couldn't save that. Try again."))); };
  const age = (iso) => {
    const ms = Date.now() - (Date.parse(iso ?? "") || 0);
    if (!iso || !Number.isFinite(ms)) return "";
    const minutes = Math.round(ms / 60000);
    if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
    const hours = Math.round(minutes / 60);
    return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
  };

  function ReportsPage() {
    useReports();
    const link = useConnection();
    const [who, setWho] = React.useState("me");
    const [showDone, setShowDone] = React.useState(false);
    const [search, setSearch] = React.useState("");
    const [openId, setOpenId] = React.useState(null);
    const connected = link.status === "connected";
    React.useEffect(() => { if (connected) void reports.load(who); }, [who, connected]);
    const now = reports.state(who);
    const canMark = (report) => canMarkReport(link.account, report?.businessId);
    const all = coreReportsShown(now.lists, { showDone: true });
    const needle = search.trim().toLowerCase();
    const matchesSearch = (r) => !needle || [r.title, r.takeaway, r.job?.name, r.businessName].filter(Boolean).join(" ").toLowerCase().includes(needle);
    const shown = all.filter((report) => (!canMark(report) || showDone || report.done !== true) && matchesSearch(report));
    const doneCount = all.filter((report) => canMark(report) && report.done === true).length;
    const several = now.lists.length > 1;
    const truncatedBusinesses = (now.totalBusinesses ?? 0) > now.lists.length;
    const open = all.find((report) => report.id === openId) ?? null;
    const openReport = (report) => {
      setOpenId(report.id);
      if (canMark(report) && !report.read && !report.done) markAs(report, "read");
    };

    let list;
    if (!connected) list = h(NotConnected, { link });
    else if (now.error && !now.loaded) list = h(ui.Failure, { message: String(now.error.message ?? now.error).slice(0, 300), retry: () => void reports.load(who, { force: true }), retryLabel: "Try again" });
    else if (!now.loaded) list = h(ui.Skeleton, { layout: "list" });
    else if (!shown.length) list = h(ui.EmptyState, { glyph: "inbox", title: needle ? "No matching reports" : all.length ? "All done" : "No reports yet",
      description: needle ? `Nothing matched "${search.trim()}".` : all.length ? "Every report here is off your list." : who === "me" ? "Reports your jobs send to you show here." : "Reports from your jobs show here.", frame: "none" });
    else list = h(ui.ListGroup, null, ...shown.map((report) => h(ui.SelectRow, {
      key: `${report.businessId}/${report.id}`,
      title: report.title || "Report",
      subtitle: [report.takeaway, report.job?.name, several ? report.businessName : null].filter(Boolean).join(" · ") || undefined,
      meta: age(report.updatedAt),
      selected: report.id === openId,
      chips: [
        canMark(report) && coreReportIsNew(report) ? { label: "New", tone: "blue" } : canMark(report) && report.done ? { label: "Done" } : null,
        report.private ? { label: "Private" } : null,
      ].filter(Boolean),
      onOpen: () => openReport(report),
    })));

    const listHeader = connected ? h(ui.Stack, { gap: 2 },
      h(ui.Tabs, { label: "Whose reports", value: who, items: [{ value: "me", label: "For me" }, { value: "all", label: "Everyone" }],
        onChange: (value) => { setWho(value); setOpenId(null); } }),
      all.length > 0 || search ? h(ui.SearchField, { width: "100%", label: "Search reports", placeholder: "Search reports", value: search, onChange: setSearch }) : null,
      truncatedBusinesses ? ui.Caption(`Showing reports from your first ${now.lists.length} of ${now.totalBusinesses} businesses.`) : null,
      doneCount ? h(ui.Button, { variant: "ghost", size: "sm", onClick: () => setShowDone((on) => !on) }, showDone ? "Hide done" : `Show done (${doneCount})`) : null) : null;

    const bar = open
      ? (canMark(open)
        ? h(ui.DecisionBar, { status: ui.Caption(open.done ? "Done: off your list until a newer report" : "A report: nothing to approve") },
            !open.done && open.read ? h(ui.Button, { key: "unread", variant: "ghost", onClick: () => markAs(open, "new") }, "Mark unread") : null,
            h(ui.Button, { key: "done", variant: open.done ? "outline" : "brand", onClick: () => markAs(open, open.done ? "new" : "done") }, open.done ? "Back on my list" : "Done"))
        : h(ui.DecisionBar, { status: ui.Caption("A report: nothing to approve") }))
      : null;
    const detail = open
      ? h(ReviewItem, { key: `${open.businessId}/${open.id}`, entry: { businessId: open.businessId, assetId: open.id }, bar, onBack: () => setOpenId(null) })
      : h(ui.EmptyState, { glyph: "inbox", title: shown.length ? "Choose a report" : "Nothing to read", description: "Reports are what your jobs tell you. There's nothing to approve here.", frame: "none" });
    const anyMarkable = now.lists.some((entry) => canMarkReport(link.account, entry.businessId));
    const unread = coreReportsShown(reports.state("me").lists).filter((report) => canMarkReport(link.account, report.businessId) && coreReportIsNew(report)).length;
    return h(ui.Page, { label: "Reports", fill: true, header: h(ui.PanelHeader, { title: "Reports", glyph: "inbox",
      meta: connected && now.loaded && anyMarkable ? (unread ? h(ui.Chip, { label: `${unread} new`, tone: "blue" }) : h(ui.Badge, { tone: "success" }, "All read")) : null,
      actions: [...accountActions(link, true), h(ui.IconButton, { key: "refresh", label: "Refresh", glyph: "refresh", large: true, onClick: () => void reports.load(who, { force: true }) })] }) },
      h(ui.Split, { key: "split", label: "Reports", list, listHeader, detail, showing: !!open }));
  }

  /** New reports for you; nothing while not connected (Reviews' badge already asks you to sign in). */
  function ReportsBadge() {
    useReports();
    const link = useConnection();
    React.useEffect(() => { if (link.status === "connected") void reports.load("me"); }, [link.status]);
    const unread = link.status === "connected"
      ? coreReportsShown(reports.state("me").lists).filter((report) => canMarkReport(link.account, report.businessId) && coreReportIsNew(report)).length
      : 0;
    return unread ? ui.CountBadge({ count: unread, label: `${unread} new Black 4 report${unread === 1 ? "" : "s"}` }) : null;
  }

  return { ReportsPage, ReportsBadge };
}

export { coreReportIsNew, coreReportsShown, coreReportsData, coreReportsScreens };
