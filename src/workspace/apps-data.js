// ---- Business Apps (Managed Apps): reactive store ---------------------------
// Reads and operates business managed apps via `inspect_managed_app` and `recover_managed_app`.

function appsStore(call, { now } = {}) {
  const age = screenAge(now);
  const listeners = new Set();
  const byBusiness = new Map();
  let revision = 0;
  const emit = () => {
    revision++;
    for (const fn of [...listeners]) { try { fn(); } catch {} }
  };
  const empty = () => ({ apps: null, loading: false, error: null, details: new Map(), records: new Map(), busy: null, notice: null });
  const stateOf = (businessId) => byBusiness.get(businessId) ?? empty();
  const patch = (businessId, next) => {
    byBusiness.set(businessId, { ...stateOf(businessId), ...next });
    emit();
  };

  async function load(businessId, { force = false } = {}) {
    if (!businessId) return;
    const current = stateOf(businessId);
    if (current.loading) return;
    if (!force && current.apps && !current.error && age.current(businessId)) return;
    patch(businessId, { loading: true, error: null });
    try {
      const res = panelUnwrap(await call("inspect_managed_app", { businessId }));
      age.seen(businessId);
      patch(businessId, { apps: appsListNormalized(res), loading: false, error: null });
    } catch (error) {
      patch(businessId, { loading: false, error: String(error?.message ?? error ?? "Could not load business apps.") });
    }
  }

  async function loadApp(businessId, pluginId, { force = false, after } = {}) {
    if (!businessId || !pluginId) return;
    const current = stateOf(businessId);
    const existing = current.details.get(pluginId);
    if (existing?.loading) return;
    if (!force && !after && existing?.data && !existing.error && age.current(`${businessId}:${pluginId}`)) return;
    const nextDetails = new Map(current.details);
    nextDetails.set(pluginId, { data: existing?.data ?? null, loading: true, error: null });
    patch(businessId, { details: nextDetails });
    try {
      const data = panelUnwrap(await call("inspect_managed_app", { businessId, pluginId, ...(after ? { after } : {}) }));
      const updated = new Map(stateOf(businessId).details);
      age.seen(`${businessId}:${pluginId}`);
      updated.set(pluginId, { data, loading: false, error: null });
      patch(businessId, { details: updated });
    } catch (error) {
      const updated = new Map(stateOf(businessId).details);
      updated.set(pluginId, { data: existing?.data ?? null, loading: false, error: String(error?.message ?? error ?? "Could not inspect app.") });
      patch(businessId, { details: updated });
    }
  }

  async function loadRecord(businessId, pluginId, recordId) {
    if (!businessId || !pluginId || !recordId) return;
    const key = `${pluginId}:${recordId}`;
    const current = stateOf(businessId);
    const nextRecords = new Map(current.records);
    nextRecords.set(key, { data: current.records.get(key)?.data ?? null, loading: true, error: null });
    patch(businessId, { records: nextRecords });
    try {
      const data = panelUnwrap(await call("inspect_managed_app", { businessId, pluginId, recordId }));
      const updated = new Map(stateOf(businessId).records);
      updated.set(key, { data: data?.record ?? null, loading: false, error: null });
      patch(businessId, { records: updated });
    } catch (error) {
      const updated = new Map(stateOf(businessId).records);
      updated.set(key, { data: null, loading: false, error: String(error?.message ?? error ?? "Could not load record.") });
      patch(businessId, { records: updated });
    }
  }

  async function recover(businessId, pluginId, { action, expectedVersion }) {
    if (!businessId || !pluginId || !expectedVersion) return { ok: false };
    patch(businessId, { busy: `${pluginId}:${action}`, notice: null });
    try {
      const res = panelUnwrap(await call("recover_managed_app", {
        businessId, pluginId, action, expectedVersion,
        agent: "Black 4 in Buzz", model: "Manual edit (no AI)",
      }));
      await loadApp(businessId, pluginId, { force: true });
      patch(businessId, {
        busy: null,
        notice: { tone: "done", text: action === "rollback" ? `Rolled back to ${res?.activeVersion ?? "previous release"}.` : "Retried active release." },
      });
      return { ok: true };
    } catch (error) {
      patch(businessId, { busy: null, notice: { tone: "problem", text: String(error?.message ?? error ?? "Could not recover app.") } });
      return { ok: false };
    }
  }

  function dismiss(businessId) {
    const current = stateOf(businessId);
    if (!current.notice) return;
    patch(businessId, { notice: null });
  }

  return {
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stateOf,
    load,
    loadApp,
    loadRecord,
    recover,
    dismiss,
  };
}
