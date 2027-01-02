// ---- Black 4 Data: loading, refreshes and warehouse connections ---------------
// Every read and change is Platform Control's, under the signed-in person. No key is ever typed or
// shown here: Black 4 makes the pair and only its public half leaves the server.

const DATA_POLL_MS = 15_000;

function dataTabStore(call, { wait = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); },
  key = () => `buzz-load-${globalThis.crypto.randomUUID()}` } = {}) {
  let revision = 0, stopped = false;
  const listeners = new Set(), businesses = new Map(), inflight = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) businesses.set(businessId, { loading: null, loadingError: null, places: null, placesError: null, placesEmpty: false, checks: new Map(), setups: new Map(), busy: null, notice: null });
    return businesses.get(businessId);
  };
  const ask = async (name, args) => panelUnwrap(await call(name, args));
  const places = async (businessId, extra = {}) => {
    const answer = (await ask("inspect_warehouse", { businessId, operation: "connections", ...extra }))?.result;
    if (!answer?.home || !Array.isArray(answer.connections)) throw new Error("Black 4 couldn't read where this business's data lives.");
    return answer;
  };
  /** One read at a time of each kind. A read forced by a change waits for an older one, whose answer may predate it. */
  const once = async (id, force, read) => {
    const running = inflight.get(id);
    if (running && !force) return running;
    const job = (async () => { await running?.catch(() => {}); return read(); })();
    inflight.set(id, job);
    try { return await job; } finally { if (inflight.get(id) === job) inflight.delete(id); emit(); }
  };
  const loadSources = (businessId, { force = false } = {}) => once(`sources:${businessId}`, force, async () => {
    const s = stateOf(businessId);
    try {
      const data = await ask("get_warehouse_loading", { businessId });
      if (!Array.isArray(data?.sources)) throw new Error("Black 4 couldn't read what's loading.");
      s.loading = data; s.loadingError = null;
    } catch (error) { s.loadingError = dataProblem(error); }
  });
  const loadPlaces = (businessId, { force = false } = {}) => once(`places:${businessId}`, force, async () => {
    const s = stateOf(businessId);
    try { const { home, connections } = await places(businessId); s.places = { home, connections }; s.placesError = null; s.placesEmpty = false; }
    catch (error) {
      if ((error?.serverCode ?? error?.code) === "warehouse_not_provisioned") { s.placesEmpty = true; s.placesError = null; }
      else s.placesError = dataProblem(error);
    }
  });

  /** One change at a time per business. `busy` names it, so its button shows progress and the others wait. */
  const change = async (businessId, id, run) => {
    const s = stateOf(businessId);
    if (s.busy) return { ok: false };
    s.busy = id; s.notice = null; emit();
    try { return { ok: true, value: await run(s) }; }
    catch (error) { s.notice = { tone: "problem", text: dataProblem(error) }; return { ok: false, error }; }
    finally { s.busy = null; emit(); }
  };
  const hold = (s, saved) => {
    if (!s.places || !saved?.name) return;
    const { setup, ...connection } = saved;
    s.places = { ...s.places, connections: [...s.places.connections.filter((c) => c.name !== saved.name), connection].sort((a, b) => a.name.localeCompare(b.name)) };
    if (setup) s.setups.set(saved.name, setup);
  };

  return {
    stateOf,
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    load: (businessId, { loading = false, places: where = false, force = false } = {}) =>
      Promise.all([loading ? loadSources(businessId, { force }) : null, where ? loadPlaces(businessId, { force }) : null]),
    /** Reads again by itself while something is loading, only for as long as a screen is looking. */
    watch(businessId) {
      let cancel = null, ended = false;
      const next = () => { cancel = wait(async () => {
        if (ended || stopped) return;
        if (stateOf(businessId).loading?.sources.some((source) => source.state === "loading")) await loadSources(businessId);
        if (!ended && !stopped) next();
      }, DATA_POLL_MS); };
      next();
      return () => { ended = true; cancel?.(); };
    },
    /** Starts, retries, refreshes or resumes one source. The server leaves a load already running alone. */
    start: (businessId, source, { resourceId, sync = false, resume = false, label = source.tool } = {}) =>
      change(businessId, `start:${source.sourceKey}:${resourceId ?? ""}`, async (s) => {
        const data = await ask("start_warehouse_loading", { businessId, sourceKey: source.sourceKey, idempotencyKey: key(),
          ...(resourceId ? { resourceId } : {}), ...(sync ? { sync: true } : {}), ...(resume ? { resume: true } : {}) });
        if (Array.isArray(data?.sources)) { const { receiptId, started, ...loading } = data; s.loading = loading; s.loadingError = null; }
        s.notice = { tone: "done", text: data?.started?.length ? `${label} is ${sync ? "updating" : "loading"}. This can take a few minutes.` : `${label} is already up to date or loading.` };
      }),
    /** Pauses nightly ingestion for one source (manage_warehouse_ingestion operation: pause). */
    pause: (businessId, source) =>
      change(businessId, `pause:${source.sourceKey}`, async (s) => {
        await ask("manage_warehouse_ingestion", { businessId, sourceKey: source.sourceKey, operation: "pause", idempotencyKey: key() });
        await loadSources(businessId, { force: true });
        s.notice = { tone: "done", text: `${source.tool} nightly refreshes are paused.` };
      }),
    /** Saves a Snowflake connection. A new one gets a key pair; the person installs its public half. */
    savePlace: (businessId, { name, settings, newKey }) => change(businessId, `save:${name}`, async (s) => {
      const saved = (await ask("save_warehouse_connection", { businessId, name, engine: "snowflake", settings, ...(newKey ? { newKey: true } : {}) }))?.result;
      if (!saved?.name) throw new Error("Black 4 couldn't save these settings. Try again.");
      // New settings make an old check's answer about something else.
      s.checks.delete(name); hold(s, saved);
      void loadPlaces(businessId, { force: true });
      return saved.name;
    }),
    showSetup: (businessId, name) => change(businessId, `setup:${name}`, async (s) => {
      const { setup } = await places(businessId, { connection: name, setup: true });
      if (!setup) throw new Error("Black 4 has no setup command for this connection.");
      s.setups.set(name, setup);
    }),
    checkPlace: (businessId, name) => change(businessId, `check:${name}`, async (s) => {
      s.checks.delete(name);
      const { check } = await places(businessId, { connection: name });
      if (!check) throw new Error("Black 4 couldn't check this connection. Try again.");
      s.checks.set(name, { ...check, at: new Date().toISOString() });
    }),
    removePlace: (businessId, connection) => change(businessId, `remove:${connection.name}`, async (s) => {
      try { await ask("save_warehouse_connection", { businessId, name: connection.name, remove: true }); }
      finally { await loadPlaces(businessId, { force: true }); }
      s.checks.delete(connection.name); s.setups.delete(connection.name);
      s.notice = { tone: "done", text: `${dataPlaceName(connection)} is removed. Nothing in it changed.` };
    }),
    dispose() { stopped = true; listeners.clear(); },
  };
}
