// ---- Black 4 Company Access: reactive store for groups, data areas & log ----
// Uses Core's scoped workspaceCall (`call(name, args)`).

function companyAccessStore(call, { companyStore = null, now } = {}) {
  const age = screenAge(now);
  const listeners = new Set();
  const businesses = new Map();
  let revision = 0;
  const emit = () => {
    revision++;
    for (const fn of [...listeners]) {
      try { fn(); } catch {}
    }
  };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) {
      businesses.set(businessId, {
        access: null,
        accessError: null,
        dataAccess: null,
        dataAccessError: null,
        log: [],
        logNextBefore: null,
        logPerson: "",
        logLoaded: false,
        logError: null,
        timezone: null,
        exportRecord: null,
        exportError: null,
        busy: null,
        notice: null,
        reading: 0,
        logReading: 0,
      });
    }
    return businesses.get(businessId);
  };
  const ask = async (name, args) => contextUnwrap(await call(name, args));
  const errText = (err) => companyProblem(err);

  async function load(businessId, { force = false } = {}) {
    if (!businessId) return;
    const s = stateOf(businessId);
    if (!force && s.access && s.dataAccess && !s.accessError && !s.dataAccessError && age.current(businessId)) return;
    const read = ++s.reading;
    s.accessError = null;
    s.dataAccessError = null;
    emit();
    const [accRes, dataRes] = await Promise.allSettled([
      ask("list_customer_access", { businessId }),
      ask("get_data_access", { businessId }),
    ]);
    if (read !== s.reading) return;
    if (accRes.status === "fulfilled" && dataRes.status === "fulfilled") age.seen(businessId);
    if (accRes.status === "fulfilled") { s.access = accRes.value; s.accessError = null; }
    else s.accessError = errText(accRes.reason);
    if (dataRes.status === "fulfilled") { s.dataAccess = dataRes.value; s.dataAccessError = null; }
    else s.dataAccessError = errText(dataRes.reason);
    emit();
  }

  async function loadLog(businessId, { person = "", append = false } = {}) {
    if (!businessId) return;
    const s = stateOf(businessId);
    const read = ++s.logReading;
    s.busy = append ? "log:more" : "log";
    s.logError = null;
    if (!append) s.logPerson = person;
    emit();
    try {
      const args = { businessId, limit: 30 };
      const targetPerson = append ? s.logPerson : person;
      if (targetPerson) args.person = targetPerson;
      if (append && s.logNextBefore) args.before = s.logNextBefore;
      const res = await ask("get_access_log", args);
      if (read !== s.logReading) return;
      const rows = Array.isArray(res?.entries) ? res.entries : [];
      s.log = append ? [...s.log, ...rows] : rows;
      s.logNextBefore = res?.nextBefore ?? null;
      s.logLoaded = true;
      s.logError = null;
    } catch (err) {
      if (read !== s.logReading) return;
      s.logError = errText(err);
    } finally {
      if (read === s.logReading) {
        s.busy = null;
        emit();
      }
    }
  }

  async function saveGroup(businessId, input) {
    const s = stateOf(businessId);
    s.busy = input.remove ? `remove:${input.groupId}` : `group:${input.groupId ?? "new"}`;
    s.notice = null;
    emit();
    try {
      const args = { businessId };
      if (input.groupId) args.groupId = input.groupId;
      if (input.remove) {
        args.remove = true;
      } else {
        if (input.name != null) args.name = String(input.name).trim();
        if (typeof input.all === "boolean") args.all = input.all;
        for (const key of ["allowed", "readOnly", "warehouseOnly"]) if (Array.isArray(input[key])) args[key] = input[key];
        if (Array.isArray(input.members)) args.members = input.members;
        if (Array.isArray(input.labels)) args.labels = input.labels;
        if (input.dataAccess) args.dataAccess = input.dataAccess;
      }
      await ask("set_access_group", args);
      await load(businessId, { force: true });
      if (companyStore?.load) void companyStore.load(businessId, { force: true }).catch(() => {});
      s.notice = { tone: "done", text: input.remove ? "Group removed." : input.groupId ? "Group updated." : "Group created." };
      return { ok: true };
    } catch (err) {
      s.notice = { tone: "problem", text: errText(err) };
      return { ok: false };
    } finally {
      s.busy = null;
      emit();
    }
  }

  async function saveDefaultDataAccess(businessId, dataAccess) {
    const s = stateOf(businessId);
    s.busy = "data-default";
    s.notice = null;
    emit();
    try {
      await ask("set_data_access_default", { businessId, dataAccess });
      await load(businessId, { force: true });
      s.notice = { tone: "done", text: "Saved default data access." };
      return { ok: true };
    } catch (err) {
      s.notice = { tone: "problem", text: errText(err) };
      return { ok: false };
    } finally {
      s.busy = null;
      emit();
    }
  }

  async function saveTimezone(businessId, timezone) {
    const s = stateOf(businessId);
    s.busy = "timezone";
    s.notice = null;
    emit();
    try {
      const res = await ask("set_reporting_timezone", { businessId, timezone: String(timezone).trim() });
      s.timezone = res?.timezone ?? String(timezone).trim();
      s.notice = { tone: "done", text: `Reporting timezone set to ${s.timezone}.` };
      return { ok: true };
    } catch (err) {
      s.notice = { tone: "problem", text: errText(err) };
      return { ok: false };
    } finally {
      s.busy = null;
      emit();
    }
  }

  async function runExport(businessId, { from = "", to = "" } = {}) {
    if (!businessId) return { ok: false };
    const s = stateOf(businessId);
    s.busy = "export";
    s.exportError = null;
    emit();
    try {
      const args = { businessId };
      if (String(from ?? "").trim()) args.from = String(from).trim();
      if (String(to ?? "").trim()) args.to = String(to).trim();
      const res = await ask("export_business_record", args);
      s.exportRecord = res;
      s.exportError = null;
      return { ok: true, record: res };
    } catch (err) {
      s.exportError = errText(err);
      return { ok: false };
    } finally {
      s.busy = null;
      emit();
    }
  }

  function dismiss(businessId) {
    const s = businesses.get(businessId);
    if (!s?.notice) return;
    s.notice = null;
    emit();
  }

  return {
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    stateOf,
    load,
    loadLog,
    saveGroup,
    saveDefaultDataAccess,
    saveTimezone,
    runExport,
    dismiss,
  };
}
