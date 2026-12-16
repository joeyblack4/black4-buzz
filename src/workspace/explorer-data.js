// ---- Data Explorer: reactive store ------------------------------------------
// Reads live warehouse datasets and table schemas via `inspect_warehouse`.

function explorerStore(call, { now } = {}) {
  const age = screenAge(now);
  const listeners = new Set();
  const byBusiness = new Map();
  let revision = 0;
  const emit = () => {
    revision++;
    for (const fn of [...listeners]) { try { fn(); } catch {} }
  };
  const empty = () => ({ datasets: null, dataAccess: null, loading: false, error: null, details: new Map() });
  const stateOf = (businessId) => byBusiness.get(businessId) ?? empty();
  const patch = (businessId, next) => {
    byBusiness.set(businessId, { ...stateOf(businessId), ...next });
    emit();
  };

  async function load(businessId, { force = false } = {}) {
    if (!businessId) return;
    const current = stateOf(businessId);
    if (current.loading) return;
    if (!force && current.datasets && !current.error && age.current(businessId)) return;
    patch(businessId, { loading: true, error: null });
    try {
      const res = panelUnwrap(await call("inspect_warehouse", { businessId, operation: "schema", compact: true }));
      const payload = res?.result ?? res?.answer ?? res;
      const datasets = Array.isArray(payload?.datasets) ? payload.datasets : [];
      age.seen(businessId);
      patch(businessId, { datasets, dataAccess: payload?.dataAccess ?? null, loading: false, error: null });
    } catch (error) {
      patch(businessId, { loading: false, error: String(error?.message ?? error ?? "Could not inspect warehouse tables.") });
    }
  }

  async function loadDetail(businessId, datasetName, { force = false } = {}) {
    if (!businessId || !datasetName) return;
    const current = stateOf(businessId);
    const existing = current.details.get(datasetName);
    if (existing?.loading) return;
    if (!force && existing?.dataset && !existing.error && age.current(`${businessId}:${datasetName}`)) return;
    const nextMap = new Map(current.details);
    nextMap.set(datasetName, { dataset: existing?.dataset ?? null, loading: true, error: null });
    patch(businessId, { details: nextMap });
    try {
      const res = panelUnwrap(await call("inspect_warehouse", { businessId, operation: "schema", keys: [datasetName] }));
      const payload = res?.result ?? res?.answer ?? res;
      const found = Array.isArray(payload?.datasets) ? payload.datasets.find((d) => d?.name === datasetName) ?? payload.datasets[0] ?? null : null;
      const updated = new Map(stateOf(businessId).details);
      if (found) age.seen(`${businessId}:${datasetName}`);
      updated.set(datasetName, { dataset: found, loading: false, error: found ? null : "Table details unavailable." });
      patch(businessId, { details: updated });
    } catch (error) {
      const updated = new Map(stateOf(businessId).details);
      updated.set(datasetName, { dataset: existing?.dataset ?? null, loading: false, error: String(error?.message ?? error ?? "Could not load table columns.") });
      patch(businessId, { details: updated });
    }
  }

  return {
    query: explorerQueryStore(call, emit),
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stateOf,
    load,
    loadDetail,
  };
}
