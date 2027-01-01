// ---- Black 4 Reports: one store per bridge `call`, on list_reviews kind "report" ----

const REPORTS_STORES = new WeakMap();

function reportsStoreFor(call) {
  if (typeof call !== "function") return reportsStore(call);
  let store = REPORTS_STORES.get(call);
  if (!store) {
    store = reportsStore(call);
    REPORTS_STORES.set(call, store);
  }
  return store;
}

function reportsStore(call, { sync, changes = null } = {}) {
  const listeners = new Set();
  const emit = () => { for (const fn of [...listeners]) { try { fn(); } catch {} } };
  // One list per business and whom it is for: "me" (reports whose job sends to you, or names nobody) or "all".
  // A job's page reads its own short list (job set), so its latest report shows however busy the business is.
  const byBusiness = new Map();
  const inflight = new Map();
  const keyOf = (businessId, who, job = null) => `${businessId}\u0000${who === "all" ? "all" : "me"}${job ? `\u0000${job}` : ""}`;

  // Keep concurrent reads from overwriting a newer mark. Never carry a mark
  // onto a different version of the same report.
  const marks = new Map();
  // When each report was opened to everyone, by revision: an older list still on its way can't close it again.
  const shared = new Map();
  let revision = 0;
  const markKey = (businessId, id) => `${businessId}\u0000${id}`;
  const apply = (businessId, row, since) => {
    // A list read before this report was shared still calls it private.
    if (row.private && (shared.get(markKey(businessId, row.id)) ?? 0) > since) row = { ...row, private: undefined };
    const edit = marks.get(markKey(businessId, row.id));
    if (!edit || (!edit.pending && edit.revision <= since) || edit.version !== row.latestVersion) return row;
    const next = { ...row, read: edit.as !== "new", done: edit.as === "done" };
    if (edit.pending) edit.before.set(next, row);
    return next;
  };

  const ensure = (businessId, who, job = null) => {
    const key = keyOf(businessId, who, job);
    let entry = byBusiness.get(key);
    if (!entry) {
      entry = { businessId, who: who === "all" ? "all" : "me", job: job || null, reports: [], truncated: false, loading: false, loaded: false, error: null };
      byBusiness.set(key, entry);
    }
    return entry;
  };

  const load = async (businessId, { force = false, quiet = false, who = "me", job = null } = {}) => {
    if (!businessId) return null;
    const entry = ensure(businessId, who, job);
    const key = keyOf(businessId, who, job);
    if (entry.loaded && !force) return entry;
    if (inflight.has(key)) return inflight.get(key);
    const since = revision;
    // `quiet`: a refresh nobody asked for. What is on screen stays, and a passing failure says nothing.
    const silent = quiet && entry.loaded;
    if (!silent) {
      entry.loading = true;
      entry.error = null;
      emit();
    }
    const task = (async () => {
      let unchanged = false;
      try {
        const limit = entry.job ? 10 : 50;
        let res = null;
        if (typeof sync === "function") {
          const syncPath = `/api/v1/client/businesses/${encodeURIComponent(businessId)}/reviews?view=list&kind=report&limit=${limit}${entry.job ? `&job=${encodeURIComponent(entry.job)}` : ""}${entry.who === "me" ? "&to=me" : ""}`;
          const syncRes = await sync(syncPath).catch((err) => {
            if (err?.status === 403 || err?.status === 404 || err?.status === 409) throw err;
            return null;
          });
          if (syncRes?.notModified && entry.loaded) {
            unchanged = true;
            return entry;
          }
          if (syncRes?.data) res = syncRes.data;
        }
        if (!res) res = panelUnwrap(await call("list_reviews", { businessId, kind: "report", limit, ...(entry.job ? { job: entry.job } : {}), ...(entry.who === "me" ? { to: "me" } : {}) }));
        if (!Array.isArray(res?.reviews) || (res.businessId && res.businessId !== businessId)
          || res.reviews.some((row) => !row?.id || (row.businessId && row.businessId !== businessId))) {
          throw new Error("Couldn't load this business's reports. Try again.");
        }
        // An older Platform Control ignores kind: keep only what it marks a report.
        entry.reports = res.reviews.filter((r) => (!r?.kind || r.kind === "report")
          // An older Platform Control ignores job too.
          && (!entry.job || reportsJobOf(r)?.jobId === entry.job)).map((row) => apply(businessId, row, since));
        entry.truncated = Boolean(res?.truncated);
        entry.loaded = true;
        entry.error = null;
        entry.version = (entry.version ?? 0) + 1;
        return entry;
      } catch (err) {
        if (!silent) entry.error = String(err?.message ?? err ?? "Could not load reports.");
        throw err;
      } finally {
        entry.loading = false;
        inflight.delete(key);
        if (!unchanged || !silent) emit();
      }
    })();
    inflight.set(key, task);
    return task;
  };

  // As in Core's reader, only the work preview goes to the browser. Never pass
  // the response metadata (which may also hold decision tokens) to the UI.
  const readReport = async (businessId, report) => {
    const raw = await call("open_review", { businessId, assetId: report.id });
    const data = panelUnwrap(raw);
    if (raw?.isError || data?.kind !== "black4_review" || data.businessId !== businessId || data.assetId !== report.id) {
      throw new Error("Couldn't load this report. Try again or open it on the web.");
    }
    const item = data.items?.find((entry) => entry.key === data.focusItemKey) ?? data.items?.[0];
    if (!item || (report.latestVersion && item.version < report.latestVersion)) {
      throw new Error("This version is unavailable. Refresh Reports to get the latest version.");
    }
    const { url: preview, contentType: type } = raw?._meta?.["ai.black4/review-card"]?.previews?.[item.key] ?? {};
    const show = item.card?.show;
    const text = (show?.type === "text" && show.after) || item.brief?.after;
    const takeaway = reportsTakeaway(report) || (typeof item.takeaway === "string" ? item.takeaway.replace(/\s+/g, " ").trim() : "");
    return {
      url: typeof preview === "string" && /^https:\/\//.test(preview) ? preview : null,
      ...(typeof type === "string" ? { type } : {}),
      text: typeof text === "string" ? text.trim() : "",
      takeaway: takeaway || "",
    };
  };

  const confirmMark = (businessId, reportId, result, expectedAs) => {
    if (
      result?.reviewId !== reportId
      || result.ok === false
      || typeof result.read !== "boolean"
      || typeof result.done !== "boolean"
      || result.done !== (expectedAs === "done")
      || result.read !== (expectedAs !== "new")
      || (result.businessId && result.businessId !== businessId)
    ) {
      throw new Error("Couldn't confirm this change.");
    }
    return result;
  };

  // Your own read or Done on one report (mark_report): shown at once, put back if Platform Control refuses.
  // Platform Control's mark_report("read") keeps done_version intact, so restoring a Done report to Read
  // runs two steps: "new" (clears done_version) then "read". If step 2 fails after step 1 succeeded,
  // local state commits the server's actual "new" state and flags err.partialState = "new" so retry is safe.
  const mark = async (businessId, reportId, as, selectedVersion) => {
    const key = markKey(businessId, reportId);
    const prevMark = marks.get(key);
    if (prevMark?.pending) throw new Error("Already saving this report.");
    const lists = [...byBusiness.values()].filter((entry) => entry.businessId === businessId);
    const matching = lists.flatMap((entry) => entry.reports).filter((r) => r.id === reportId);
    const version = selectedVersion ?? matching[0]?.latestVersion;
    const clearThenRead = as === "read" && (matching.some(reportsIsDone) || (prevMark?.as === "done" && prevMark.version === version));
    const edit = { as, version, pending: true, before: new Map() };
    marks.set(key, edit);
    for (const entry of lists) entry.reports = entry.reports.map((r) => r.id === reportId ? apply(businessId, r, revision) : r);
    emit();
    let clearedOnServer = false;
    try {
      if (clearThenRead) {
        confirmMark(businessId, reportId, panelUnwrap(await call("mark_report", { businessId, reviewId: reportId, as: "new" })), "new");
        clearedOnServer = true;
      }
      const result = confirmMark(businessId, reportId, panelUnwrap(await call("mark_report", { businessId, reviewId: reportId, as })), as);
      edit.pending = false;
      edit.revision = ++revision;
      edit.before.clear();
      return result;
    } catch (err) {
      if (clearedOnServer) {
        edit.as = "new";
        edit.pending = false;
        edit.revision = ++revision;
        for (const entry of byBusiness.values()) {
          if (entry.businessId !== businessId) continue;
          entry.reports = entry.reports.map((r) => {
            if (r.id !== reportId) return r;
            const base = edit.before.get(r) ?? r;
            return edit.version !== undefined && base.latestVersion !== edit.version
              ? base
              : { ...base, read: false, done: false };
          });
        }
        edit.before.clear();
        const partial = err instanceof Error ? err : new Error(String(err ?? "Couldn't confirm this change."));
        partial.partialState = "new";
        throw partial;
      }
      if (prevMark) marks.set(key, prevMark);
      else marks.delete(key);
      for (const entry of byBusiness.values()) entry.reports = entry.reports.map((r) => edit.before.get(r) ?? r);
      throw err;
    } finally {
      emit();
    }
  };

  // Opens a report only you see to the whole company. Nothing is shown as shared until Platform Control says so.
  const share = async (businessId, reportId) => {
    const result = panelUnwrap(await call("mark_report", { businessId, reviewId: reportId, as: "shared" }));
    if (result?.reviewId !== reportId || result.ok === false) throw new Error("Couldn't confirm this change.");
    shared.set(markKey(businessId, reportId), ++revision);
    for (const entry of byBusiness.values()) {
      if (entry.businessId === businessId) entry.reports = entry.reports.map((r) => r.id === reportId ? { ...r, private: undefined } : r);
    }
    emit();
    return result;
  };
  // Reads again every list already shown for this business: who can see a report is only ever what Platform Control says.
  const refresh = (businessId) => Promise.all([...byBusiness.values()].filter((entry) => entry.businessId === businessId && (entry.loaded || entry.error))
    .map(async (entry) => {
      // A read already on its way may have started before the change.
      await inflight.get(keyOf(businessId, entry.who, entry.job))?.catch(() => {});
      return load(businessId, { force: true, who: entry.who, job: entry.job });
    }));

  return {
    load,
    readReport,
    mark,
    share,
    refresh,
    changed: (businessId) => changes?.(businessId, "reviews") ?? null,
    saving: (businessId, id) => Boolean(marks.get(markKey(businessId, id))?.pending),
    unreadCount: (businessId) => reportsUnreadCount(byBusiness.get(keyOf(businessId, "me"))?.reports ?? []),
    invalidate(businessId) {
      for (const entry of byBusiness.values()) if (!businessId || entry.businessId === businessId) entry.loaded = false;
      emit();
    },
    stateOf: (businessId, who = "me", job = null) => (businessId ? byBusiness.get(keyOf(businessId, who, job)) ?? null : null),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}
