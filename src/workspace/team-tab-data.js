// ---- Black 4 Team & Tools Panel Tab: reactive store on bindings + tools -----

function teamTabStore(call) {
  let revision = 0;
  const listeners = new Set();
  const emit = () => {
    revision += 1;
    for (const fn of [...listeners]) {
      try { fn(); } catch {}
    }
  };

  const byBusiness = new Map();
  const inflight = new Map();

  const ensure = (businessId) => {
    let entry = byBusiness.get(businessId);
    if (!entry) {
      entry = {
        bindings: [],
        bindingsLoaded: false,
        bindingsLoading: false,
        bindingsError: null,
        discovery: null,
        toolsLoaded: false,
        toolsLoading: false,
        toolsError: null,
      };
      byBusiness.set(businessId, entry);
    }
    return entry;
  };

  const loadBindings = async (businessId, { force = false } = {}) => {
    if (!businessId) return null;
    const entry = ensure(businessId);
    if (entry.bindingsLoaded && !force) return entry.bindings;
    const key = `bindings:${businessId}`;
    if (inflight.has(key)) return inflight.get(key);
    entry.bindingsLoading = true;
    entry.bindingsError = null;
    emit();
    const job = (async () => {
      try {
        const res = panelUnwrap(await call("list_agent_bindings", { businessId }));
        entry.bindings = Array.isArray(res?.bindings) ? res.bindings : [];
        entry.bindingsLoaded = true;
        entry.bindingsError = null;
        return entry.bindings;
      } catch (err) {
        entry.bindingsError = String(err?.message ?? err ?? "Could not load agent bindings.");
        throw err;
      } finally {
        entry.bindingsLoading = false;
        inflight.delete(key);
        emit();
      }
    })();
    inflight.set(key, job);
    return job;
  };

  const loadTools = async (businessId, { force = false } = {}) => {
    if (!businessId) return null;
    const entry = ensure(businessId);
    if (entry.toolsLoaded && !force) return entry.discovery;
    const key = `tools:${businessId}`;
    if (inflight.has(key)) return inflight.get(key);
    entry.toolsLoading = true;
    entry.toolsError = null;
    emit();
    const job = (async () => {
      try {
        const res = panelUnwrap(await call("discover_business_tools", { businessId }));
        entry.discovery = res ?? null;
        entry.toolsLoaded = true;
        entry.toolsError = null;
        return entry.discovery;
      } catch (err) {
        entry.toolsError = String(err?.message ?? err ?? "Could not load connected tools.");
        throw err;
      } finally {
        entry.toolsLoading = false;
        inflight.delete(key);
        emit();
      }
    })();
    inflight.set(key, job);
    return job;
  };

  const loadAll = async (businessId, opts = {}) => {
    await Promise.allSettled([loadBindings(businessId, opts), loadTools(businessId, opts)]);
    return ensure(businessId);
  };

  const invalidate = (businessId) => {
    if (businessId) {
      const entry = byBusiness.get(businessId);
      if (entry) { entry.bindingsLoaded = false; entry.toolsLoaded = false; }
    } else {
      for (const entry of byBusiness.values()) { entry.bindingsLoaded = false; entry.toolsLoaded = false; }
    }
    emit();
  };

  return {
    loadBindings,
    loadTools,
    loadAll,
    invalidate,
    stateOf: (businessId) => (businessId ? byBusiness.get(businessId) ?? null : null),
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    get revision() { return revision; },
  };
}
