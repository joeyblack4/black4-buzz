// Job history only. All decisions and live queue counts belong to Core Reviews.
function reviewsTabStore(call, { sync, changes = null } = {}) {
  const listeners = new Set();
  const emit = () => {
    for (const fn of [...listeners]) {
      try { fn(); } catch {}
    }
  };

  // Default bucket per business holds unfiltered kind="review" (changes only); alternate kinds
  // (e.g. "report" or "all") and filtered queries cache in separate slices so badges and facets stay stable.
  const byBusiness = new Map();
  const bySlice = new Map();
  const inflight = new Map();

  const blank = () => ({
    reviews: [],
    toDecide: null,
    truncated: false,
    loading: false,
    loaded: false,
    version: 0,
    error: null,
  });

  const sliceKey = (businessId, kind = "review", filters = null) => {
    const normalized = kind || "review";
    const filterKey = filters?.job || "";
    if (normalized === "review" && !filterKey) return null;
    return `${businessId}\u0000${normalized}\u0000${filterKey}`;
  };

  const ensure = (businessId, kind = "review", filters = null) => {
    const key = sliceKey(businessId, kind, filters);
    if (!key) {
      let entry = byBusiness.get(businessId);
      if (!entry) {
        entry = blank();
        byBusiness.set(businessId, entry);
      }
      return entry;
    }
    let entry = bySlice.get(key);
    if (!entry) {
      entry = blank();
      bySlice.set(key, entry);
    }
    return entry;
  };

  const load = async (businessId, { force = false, quiet = false, kind = "review", filters = null } = {}) => {
    if (!businessId) return null;
    const normalized = kind || "review";
    const normFilters = filters;
    const filterKey = normFilters?.job || "";
    const entry = ensure(businessId, normalized, normFilters);
    if (entry.loaded && !force) return entry;
    const key = `list:${businessId}:${normalized}:${filterKey}`;
    if (inflight.has(key)) return inflight.get(key);
    // `quiet`: a refresh nobody asked for. What is on screen stays, and a passing failure says nothing.
    const silent = quiet && entry.loaded;
    if (!silent) {
      entry.loading = true;
      entry.error = null;
      emit();
    }
    const job = (async () => {
      let unchanged = false;
      try {
        const args = { businessId, kind: normalized, limit: 50, ...(filterKey ? { job: filterKey } : {}) };
        let res = null;
        if (typeof sync === "function") {
          const syncPath = `/api/v1/client/businesses/${encodeURIComponent(businessId)}/reviews?view=list&kind=${encodeURIComponent(normalized)}&limit=50${filterKey ? `&job=${encodeURIComponent(filterKey)}` : ""}`;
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
        if (!res) res = panelUnwrap(await call("list_reviews", args));
        if (!Array.isArray(res?.reviews) || (res.businessId && res.businessId !== businessId)
          || res.reviews.some((row) => !row?.id || (row.businessId && row.businessId !== businessId))) {
          throw new Error("Couldn't load this business's reviews. Try again.");
        }
        const rows = res.reviews;
        entry.reviews = normalized === "review" ? rows.filter((r) => !reviewsTabIsReport(r)) : rows;
        entry.toDecide = res?.toDecide ?? null;
        entry.truncated = Boolean(res?.truncated);
        entry.loaded = true;
        entry.version += 1;
        entry.error = null;
        return entry;
      } catch (err) {
        if (!silent) entry.error = String(err?.message ?? err ?? "Could not load reviews.");
        throw err;
      } finally {
        entry.loading = false;
        inflight.delete(key);
        if (!unchanged || !silent) emit();
      }
    })();
    inflight.set(key, job);
    return job;
  };

  const stateOf = (businessId, kindOrOpts = "review") => {
    if (!businessId) return null;
    const opts = kindOrOpts && typeof kindOrOpts === "object"
      ? kindOrOpts
      : { kind: kindOrOpts || "review", filters: null };
    const key = sliceKey(businessId, opts.kind, opts.filters);
    if (!key) return byBusiness.get(businessId) ?? null;
    return bySlice.get(key) ?? null;
  };


  // How each decided review ended. The list says how many decisions still need an agent, not which way they went.
  const outcomes = new Map(); // "business|review|state" -> words, or null while it is read or when it can't say
  const outcomeKey = (businessId, review) => `${businessId}|${review.id}|${review.latestVersion ?? ""}|${review.updatedAt ?? ""}|${review.pendingExecution ?? 0}`;
  const readOutcome = async (businessId, review) => {
    if (!businessId || !review?.id || Number(review.pendingDecisions ?? 0) > 0) return;
    const key = outcomeKey(businessId, review);
    if (outcomes.has(key)) return;
    if (outcomes.size > 100) outcomes.clear();
    outcomes.set(key, null);
    try {
      const raw = await call("open_review", { businessId, assetId: review.id }), data = panelUnwrap(raw);
      if (raw?.isError || data?.kind !== "black4_review" || data.businessId !== businessId || data.assetId !== review.id) throw new Error("Couldn't read this review.");
      outcomes.set(key, jobReviewOutcome(data.items));
      emit();
    } catch { outcomes.delete(key); } // asked again the next time it is shown
  };
  const outcomeOf = (businessId, review) => (review?.id ? outcomes.get(outcomeKey(businessId, review)) ?? null : null);

  return { load, stateOf, readOutcome, outcomeOf, changed: (businessId) => changes?.(businessId, "reviews") ?? null, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); } };
}
