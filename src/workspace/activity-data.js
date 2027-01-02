// ---- Agent Activity: reactive store -----------------------------------------
// Reads live business agent activity via `get_agent_activity` with cursor pagination.

function activityStore(call, { now } = {}) {
  const age = screenAge(now);
  const listeners = new Set();
  const byBusiness = new Map();
  let revision = 0;
  const emit = () => {
    revision++;
    for (const fn of [...listeners]) { try { fn(); } catch {} }
  };
  const empty = () => ({ data: null, events: [], nextBefore: null, range: "28d", from: null, to: null, loading: false, loadingMore: false, error: null });
  const stateOf = (businessId) => byBusiness.get(businessId) ?? empty();
  const patch = (businessId, next) => {
    byBusiness.set(businessId, { ...stateOf(businessId), ...next });
    emit();
  };

  async function load(businessId, { force = false, range, from, to } = {}) {
    if (!businessId) return;
    const current = stateOf(businessId);
    const nextRange = range ?? current.range ?? "28d";
    const nextFrom = from !== undefined ? from : (range !== undefined ? (range === "28d" ? null : activityRangeFrom(range, typeof now === "function" ? now() : Date.now())) : current.from);
    const nextTo = to !== undefined ? to : (range !== undefined ? null : current.to);
    const rangeChanged = nextRange !== current.range || nextFrom !== current.from || nextTo !== current.to;
    if (current.loading && !rangeChanged) return;
    if (!force && !rangeChanged && current.data && !current.error && age.current(businessId)) return;
    patch(businessId, { loading: true, error: null, range: nextRange, from: nextFrom, to: nextTo });
    try {
      const args = { businessId, ...(nextFrom ? { from: nextFrom } : {}), ...(nextTo ? { to: nextTo } : {}) };
      const data = panelUnwrap(await call("get_agent_activity", args));
      age.seen(businessId);
      patch(businessId, {
        data,
        events: Array.isArray(data?.events) ? data.events : [],
        nextBefore: data?.nextBefore ?? null,
        range: nextRange,
        from: nextFrom,
        to: nextTo,
        loading: false,
        error: null,
      });
    } catch (error) {
      patch(businessId, { loading: false, error: String(error?.message ?? error ?? "Could not load agent activity.") });
    }
  }

  async function loadMore(businessId) {
    if (!businessId) return;
    const current = stateOf(businessId);
    if (current.loading || current.loadingMore || !current.nextBefore) return;
    patch(businessId, { loadingMore: true, error: null });
    try {
      const args = {
        businessId,
        before: current.nextBefore,
        ...(current.from ? { from: current.from } : {}),
        ...(current.to ? { to: current.to } : {}),
      };
      const data = panelUnwrap(await call("get_agent_activity", args));
      const more = Array.isArray(data?.events) ? data.events : [];
      const seen = new Set(current.events.map((e) => e.id));
      const merged = [...current.events, ...more.filter((e) => e && !seen.has(e.id))];
      patch(businessId, {
        events: merged,
        nextBefore: data?.nextBefore ?? null,
        loadingMore: false,
      });
    } catch (error) {
      patch(businessId, { loadingMore: false, error: String(error?.message ?? error ?? "Could not load older activity.") });
    }
  }

  return {
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stateOf,
    load,
    loadMore,
  };
}
