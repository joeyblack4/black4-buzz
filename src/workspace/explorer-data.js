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
      const said = new Map((current.datasets ?? []).filter((d) => d.description).map((d) => [explorerTableName(d), d.description]));
      patch(businessId, { datasets: datasets.map((d) => ({ ...d, description: d.description || said.get(explorerTableName(d)) || "" })), dataAccess: payload?.dataAccess ?? null, loading: false, error: null });
      void describeReady(businessId, datasets);
    } catch (error) {
      if ((error?.serverCode ?? error?.code) === "warehouse_not_provisioned") {
        patch(businessId, { datasets: [], dataAccess: null, loading: false, error: null });
      } else {
        patch(businessId, { loading: false, error: dataProblem(error) });
      }
    }
  }

  /** What each ready-made table holds, in its own words. The list is useful without it, so it arrives after and may fail quietly. */
  async function describeReady(businessId, datasets) {
    for (const layer of new Set(datasets.filter(explorerIsReady).map((d) => d.layer))) {
      try {
        const res = panelUnwrap(await call("inspect_warehouse", { businessId, operation: "schema", layer }));
        const rows = (res?.result ?? res?.answer ?? res)?.datasets;
        const said = new Map((Array.isArray(rows) ? rows : []).filter((d) => d?.description).map((d) => [explorerTableName(d), String(d.description)]));
        if (said.size) patch(businessId, { datasets: (stateOf(businessId).datasets ?? []).map((d) => (said.has(explorerTableName(d)) ? { ...d, description: said.get(explorerTableName(d)) } : d)) });
      } catch {}
    }
  }

  /** `rows`: this person may read rows, so the table comes with its first few, and with its columns as a query names them. */
  async function readTable(businessId, summary, rows) {
    const table = explorerTableName(summary);
    if (rows && /^[A-Za-z0-9_]{1,200}$/.test(table)) {
      try {
        const res = panelUnwrap(await call("inspect_warehouse", { businessId, operation: "describe", table, ...(/^[a-z_]{1,32}$/.test(summary.layer ?? "") ? { layer: summary.layer } : {}) }));
        const found = res?.result ?? res?.answer ?? res;
        if (Array.isArray(found?.schema)) return { ...summary, description: found.description || summary.description, row_count: found.row_count ?? summary.row_count, last_refresh_at: found.last_refresh_at ?? summary.last_refresh_at, columns: found.schema, sample: found.sample ?? null };
      } catch {}
    }
    const res = panelUnwrap(await call("inspect_warehouse", { businessId, operation: "schema", keys: [summary.name || table] }));
    const listed = (res?.result ?? res?.answer ?? res)?.datasets;
    return Array.isArray(listed) ? listed.find((d) => explorerTableName(d) === table) ?? listed[0] ?? null : null;
  }

  async function loadDetail(businessId, summary, { force = false, rows = false } = {}) {
    const datasetName = explorerTableName(summary);
    if (!businessId || !datasetName) return;
    const current = stateOf(businessId);
    const existing = current.details.get(datasetName);
    if (existing?.loading) return;
    if (!force && existing?.dataset && !existing.error && age.current(`${businessId}:${datasetName}`)) return;
    const nextMap = new Map(current.details);
    nextMap.set(datasetName, { dataset: existing?.dataset ?? null, loading: true, error: null });
    patch(businessId, { details: nextMap });
    try {
      const found = await readTable(businessId, summary, rows);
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

  /** A short-lived signed link that downloads a table as CSV in the person's browser. */
  async function tableCsvLink(businessId, table, { limit = 500 } = {}) {
    const link = panelUnwrap(await call("get_warehouse_table_csv_link", { businessId, table, limit }));
    if (!/^https:\/\/api\.black4\.ai\/api\/v1\/client\/downloads\/[\w.-]+$/.test(link?.url ?? "")) {
      throw new Error("Black 4 didn't send a link for this file. Try again.");
    }
    return link.url;
  }

  return {
    query: explorerQueryStore(call, emit),
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stateOf,
    load,
    loadDetail,
    tableCsvLink,
  };
}
