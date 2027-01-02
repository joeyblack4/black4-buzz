// ---- Black 4 Skills: reactive detail, note and editor store -----------------
// Complements workStore's business skills index with full skill reads (get_skill),
// skill file reads (get_skill_file), business notes (save_skill_note), and
// business/team skill create, edit and archive (save_skill, archive_skill).

function skillsDetailStore(call, workStore, { now } = {}) {
  const age = screenAge(now);
  const listeners = new Set();
  let revision = 0;
  const emit = () => {
    revision++;
    for (const fn of [...listeners]) {
      try { fn(); } catch {}
    }
  };

  const skillsCache = new Map();
  const filesCache = new Map();
  const historyCache = new Map();
  const reachCache = new Map();
  const inflight = new Map();

  const skillKey = (businessId, name) => `${businessId}|${String(name ?? "").toLowerCase()}`;
  const fileKey = (businessId, name, path) => `${businessId}|${String(name ?? "").toLowerCase()}|${path}`;
  const errorText = (error) => String(error?.message ?? error ?? "Request failed.").slice(0, 260);
  const invoke = async (name, args) => contextUnwrap(await call(name, args));

  const dedup = (key, fn) => {
    if (inflight.has(key)) return inflight.get(key);
    const p = Promise.resolve().then(fn).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  async function loadSkill(businessId, name, { force = false } = {}) {
    if (!businessId || !name) return null;
    const key = skillKey(businessId, name);
    const cached = skillsCache.get(key);
    if (!force && cached?.data && !cached.error && age.current(key)) return cached.data;
    return dedup(`skill:${key}`, async () => {
      skillsCache.set(key, { data: cached?.data ?? null, loading: true, error: null });
      emit();
      try {
        const data = await invoke("get_skill", { businessId, name });
        age.seen(key);
        skillsCache.set(key, { data, loading: false, error: null });
        emit();
        return data;
      } catch (error) {
        skillsCache.set(key, { data: cached?.data ?? null, loading: false, error: errorText(error) });
        emit();
        throw error;
      }
    });
  }

  async function loadSkillFile(businessId, name, path, { force = false } = {}) {
    if (!businessId || !name || !path) return null;
    const key = fileKey(businessId, name, path);
    const cached = filesCache.get(key);
    if (!force && cached?.data && !cached.error && age.current(key)) return cached.data;
    return dedup(`file:${key}`, async () => {
      filesCache.set(key, { data: cached?.data ?? null, loading: true, error: null });
      emit();
      try {
        const data = await invoke("get_skill_file", { businessId, name, path });
        age.seen(key);
        filesCache.set(key, { data, loading: false, error: null });
        emit();
        return data;
      } catch (error) {
        filesCache.set(key, { data: cached?.data ?? null, loading: false, error: errorText(error) });
        emit();
        throw error;
      }
    });
  }

  async function saveNote(businessId, input) {
    if (!businessId || !input?.skill) return null;
    const args = { businessId, skill: input.skill };
    if (input.clear === true) args.clear = true;
    else if (input.reviewed === true) args.reviewed = true;
    else if (input.text != null) args.text = String(input.text);
    if (Number.isInteger(input.expectedVersion)) args.expectedVersion = input.expectedVersion;
    const result = await invoke("save_skill_note", args);
    skillsCache.delete(skillKey(businessId, input.skill));
    await workStore.loadSkills(businessId, { force: true }).catch(() => null);
    emit();
    return result;
  }

  async function saveSkill(businessId, input) {
    if (!businessId || !input?.name) return null;
    const args = { name: input.name };
    if (input.team) args.team = input.team;
    else args.ownedBy = businessId;
    if (input.maintainedBy) args.maintainedBy = input.maintainedBy;
    if (input.description != null) args.description = String(input.description).trim();
    if (input.body != null) args.body = String(input.body);
    if (Array.isArray(input.needs)) args.needs = input.needs;
    if (Array.isArray(input.files) && input.files.length) args.files = input.files;
    if (Array.isArray(input.removeFiles) && input.removeFiles.length) args.removeFiles = input.removeFiles;
    if (Number.isInteger(input.expectedVersion)) args.expectedVersion = input.expectedVersion;
    if (input.note) args.note = String(input.note).trim();
    const result = await invoke("save_skill", args);
    skillsCache.delete(skillKey(businessId, input.name));
    historyCache.delete(String(input.name).toLowerCase());
    await workStore.loadSkills(businessId, { force: true }).catch(() => null);
    emit();
    return result;
  }

  async function loadHistory(name, { version, force = false } = {}) {
    if (!name) return null;
    const key = String(name).toLowerCase();
    const cached = historyCache.get(key);
    if (!force && !version && cached?.data && !cached.error && age.current(`history:${key}`)) return cached.data;
    return dedup(`history:${key}:${version ?? ""}`, async () => {
      historyCache.set(key, { data: cached?.data ?? null, loading: true, error: null });
      emit();
      try {
        const data = await invoke("get_skill_history", { name, ...(Number.isInteger(version) ? { version } : {}) });
        age.seen(`history:${key}`);
        historyCache.set(key, { data, loading: false, error: null });
        emit();
        return data;
      } catch (error) {
        historyCache.set(key, { data: cached?.data ?? null, loading: false, error: errorText(error) });
        emit();
        throw error;
      }
    });
  }

  async function loadReach(name, { force = false } = {}) {
    if (!name) return null;
    const key = String(name).toLowerCase();
    const cached = reachCache.get(key);
    if (!force && cached?.data && !cached.error && age.current(`reach:${key}`)) return cached.data;
    return dedup(`reach:${key}`, async () => {
      reachCache.set(key, { data: cached?.data ?? null, loading: true, error: null });
      emit();
      try {
        const data = await invoke("get_skill_reach", { name });
        age.seen(`reach:${key}`);
        reachCache.set(key, { data, loading: false, error: null });
        emit();
        return data;
      } catch (error) {
        reachCache.set(key, { data: cached?.data ?? null, loading: false, error: errorText(error) });
        emit();
        throw error;
      }
    });
  }

  async function archiveSkill(businessId, { name, archived = true }) {
    if (!businessId || !name) return null;
    const result = await invoke("archive_skill", { name, archived });
    skillsCache.delete(skillKey(businessId, name));
    await workStore.loadSkills(businessId, { force: true }).catch(() => null);
    emit();
    return result;
  }

  return {
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    skillState(businessId, name) { return skillsCache.get(skillKey(businessId, name)) ?? { data: null, loading: false, error: null }; },
    fileState(businessId, name, path) { return filesCache.get(fileKey(businessId, name, path)) ?? { data: null, loading: false, error: null }; },
    historyState(name) { return historyCache.get(String(name ?? "").toLowerCase()) ?? { data: null, loading: false, error: null }; },
    reachState(name) { return reachCache.get(String(name ?? "").toLowerCase()) ?? { data: null, loading: false, error: null }; },
    loadSkill,
    loadSkillFile,
    loadHistory,
    loadReach,
    saveNote,
    saveSkill,
    archiveSkill,
  };
}
