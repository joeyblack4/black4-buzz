// ---- Black 4 Home & Jobs: shared reactive store ------------------------------
// One store per business `call`, shared by the Home and Jobs & Skills tabs so a
// pause, a new goal or a skill switch shows in both at once. Platform Control decides
// who may do what; every write re-reads what it changed.

const WORK_TTL_MS = 60 * 1000;
const WORK_STORES = new WeakMap();

function workErrorText(error) {
  return String(error?.message ?? error ?? "Black 4 didn't answer.").slice(0, 260);
}

/** The store for this bridge, created once and shared by every tab that asks. */
function workStoreFor(call) {
  if (typeof call !== "function") return workStore(call);
  let store = WORK_STORES.get(call);
  if (!store) {
    store = workStore(call);
    WORK_STORES.set(call, store);
  }
  return store;
}

function workStore(call, { now = () => Date.now() } = {}) {
  const listeners = new Set();
  let revision = 0;
  const emit = () => {
    revision += 1;
    for (const listener of [...listeners]) {
      try { listener(); } catch {}
    }
  };

  const goals = new Map();
  const skills = new Map();
  const jobs = new Map();
  const inflight = new Map();
  const blank = () => ({ data: null, loading: false, error: null, loadedAt: 0 });
  const entry = (map, key) => {
    if (!map.has(key)) map.set(key, blank());
    return map.get(key);
  };

  const invoke = async (name, args) => {
    if (typeof call !== "function") throw new Error("Black 4 Core isn't connected.");
    return contextUnwrap(await call(name, args));
  };

  const dedup = (key, fn) => {
    if (inflight.has(key)) return inflight.get(key);
    const pending = Promise.resolve().then(fn).finally(() => inflight.delete(key));
    inflight.set(key, pending);
    return pending;
  };

  // Reads into `map[key]`; a failed refresh keeps the last good answer beside its error.
  const read = (map, kind, key, name, args, { force = false } = {}) => {
    const state = entry(map, key);
    if (!force && state.data && !state.error && (now() - state.loadedAt) < WORK_TTL_MS) return Promise.resolve(state.data);
    return dedup(`${kind}:${key}`, async () => {
      state.loading = true;
      state.error = null;
      emit();
      try {
        const data = await invoke(name, args);
        state.data = data ?? null;
        state.loadedAt = now();
        return state.data;
      } catch (error) {
        state.error = workErrorText(error);
        throw error;
      } finally {
        state.loading = false;
        emit();
      }
    });
  };

  const loadGoals = (businessId, options) => businessId
    ? read(goals, "goals", businessId, "get_goals_and_jobs", { businessId }, options)
    : Promise.resolve(null);

  const loadSkills = (businessId, options) => businessId
    ? read(skills, "skills", businessId, "get_business_skills", { businessId }, options)
    : Promise.resolve(null);

  const loadJob = (businessId, jobId, options) => (businessId && jobId)
    ? read(jobs, "job", `${businessId}|${jobId}`, "get_standing_work", { standingWorkId: jobId, businessId }, options)
    : Promise.resolve(null);

  async function saveGoal(businessId, { goal, measure, details, path, expectedRevision } = {}) {
    const saved = await invoke("save_goal", {
      businessId,
      goal: String(goal ?? "").trim(),
      measure: String(measure ?? "").trim(),
      ...(details !== undefined ? { details } : {}),
      ...(path ? { path, expectedRevision } : {}),
    });
    if (!saved?.path || (saved.businessId && saved.businessId !== businessId)) {
      throw new Error("Couldn't confirm the save. Check Goals before trying again.");
    }
    // A read started before the write cannot verify that it landed.
    await inflight.get(`goals:${businessId}`)?.catch(() => {});
    await loadGoals(businessId, { force: true }).catch(() => {});
    return saved;
  }

  /** A new recurring or project job for this business; the lists re-read so it shows at once. */
  async function createJob(businessId, { kind = "recurring", name, summary = null, instructions, goalPaths = [], schedule = null, approval = "review", sourceThreadUrl = null } = {}) {
    const isProject = kind === "project";
    const answer = await invoke("create_standing_work", {
      ...(isProject ? { kind: "project" } : {}),
      name: String(name ?? "").trim(),
      ...(summary && String(summary).trim() ? { summary: String(summary).trim() } : {}),
      instructions: String(instructions ?? "").trim(),
      businessIds: [businessId],
      goalPaths,
      approval,
      ...(!isProject && schedule ? { schedule } : {}),
      ...(sourceThreadUrl ? { sourceThreadUrl } : {}),
    });
    await loadGoals(businessId, { force: true }).catch(() => {});
    return answer?.job ?? null;
  }

  /** Pause, resume, block, or complete: the version comes from a fresh read, never from a cached list. */
  async function setJobStatus(businessId, jobId, status) {
    const fresh = await loadJob(businessId, jobId, { force: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this job's version.");
    if (job.status === status) {
      await loadGoals(businessId, { force: true }).catch(() => {});
      return job;
    }
    const answer = await invoke("update_standing_work", { standingWorkId: jobId, expectedVersion: job.version, status });
    await Promise.all([
      loadGoals(businessId, { force: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Graduate a project job into a scheduled recurring job while preserving all linked threads and updates. */
  async function graduateJob(businessId, jobId, schedule) {
    const fresh = await loadJob(businessId, jobId, { force: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this job's version.");
    const answer = await invoke("update_standing_work", {
      standingWorkId: jobId,
      expectedVersion: job.version,
      kind: "recurring",
      status: "active",
      ...(schedule ? { schedule } : {}),
    });
    await Promise.all([
      loadGoals(businessId, { force: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Who a job's reports are for (people: me, an email, a name or a user id; none: everyone). Fresh version, as above. */
  async function setJobSendTo(businessId, jobId, sendTo) {
    const fresh = await loadJob(businessId, jobId, { force: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this job's version.");
    const answer = await invoke("update_standing_work", { standingWorkId: jobId, expectedVersion: job.version, sendTo: [...sendTo] });
    await Promise.all([
      loadGoals(businessId, { force: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Append a linked thread, living brief update, or PR/MR link to a job (no version lock races). */
  async function recordActivity(businessId, jobId, payload = {}) {
    const answer = await invoke("record_job_activity", {
      standingWorkId: jobId,
      ...(payload.threadUrl ? { threadUrl: payload.threadUrl } : {}),
      ...(payload.channelName ? { channelName: payload.channelName } : {}),
      ...(payload.threadTitle ? { threadTitle: payload.threadTitle } : {}),
      ...(payload.updateKind ? { updateKind: payload.updateKind } : {}),
      ...(payload.body ? { body: payload.body } : {}),
      ...(payload.agent ? { agent: payload.agent } : {}),
      ...(payload.linkUrl ? { linkUrl: payload.linkUrl } : {}),
      ...(payload.linkLabel ? { linkLabel: payload.linkLabel } : {}),
      ...(payload.linkKind ? { linkKind: payload.linkKind } : {}),
      ...(payload.linkStatus ? { linkStatus: payload.linkStatus } : {}),
      ...(payload.resolveUpdateId ? { resolveUpdateId: payload.resolveUpdateId } : {}),
      ...(payload.summary !== undefined ? { summary: payload.summary } : {}),
    });
    await Promise.all([
      loadJob(businessId, jobId, { force: true }).catch(() => {}),
      loadGoals(businessId, { force: true }).catch(() => {}),
    ]);
    return answer;
  }
  /** Turn skill folders on or off (or replay an undo); the answer is the business's skills afterwards. */
  async function changeSkills(businessId, change = {}) {
    const answer = await invoke("set_business_skills", {
      businessId,
      ...(Array.isArray(change.folders) && change.folders.length ? { folders: change.folders } : {}),
      ...(Array.isArray(change.exceptions) && change.exceptions.length ? { exceptions: change.exceptions } : {}),
    });
    const state = entry(skills, businessId);
    if (answer && Array.isArray(answer.folders)) {
      state.data = answer;
      state.loadedAt = now();
      state.error = null;
      emit();
    } else {
      await loadSkills(businessId, { force: true }).catch(() => {});
    }
    // A job's skill state follows the folders.
    await loadGoals(businessId, { force: true }).catch(() => {});
    return answer;
  }

  function invalidate(businessId) {
    if (businessId) {
      for (const map of [goals, skills]) map.delete(businessId);
      for (const key of [...jobs.keys()]) if (key.startsWith(`${businessId}|`)) jobs.delete(key);
    } else {
      goals.clear();
      skills.clear();
      jobs.clear();
    }
    emit();
  }

  return {
    goals: (businessId) => goals.get(businessId) ?? blank(),
    skills: (businessId) => skills.get(businessId) ?? blank(),
    job: (businessId, jobId) => jobs.get(`${businessId}|${jobId}`) ?? blank(),
    loadGoals,
    loadSkills,
    loadJob,
    saveGoal,
    createJob,
    setJobStatus,
    graduateJob,
    setJobSendTo,
    recordActivity,
    changeSkills,
    invalidate,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get revision() { return revision; },
  };
}

/** The community's Buzz agents, so a job shows who runs it as Buzz shows that agent.
 * Platform Control names a run's agent by its display name; a name two agents share matches neither. */
function workAgentDirectory(ctx) {
  const service = () => { try { return ctx?.reflect?.get?.("agents") ?? ctx?.agents ?? null; } catch { return null; } };
  const list = () => { try { return service()?.snapshot?.()?.agents ?? []; } catch { return []; } };
  return {
    find(name) {
      const wanted = String(name ?? "").trim().toLowerCase();
      if (!wanted) return null;
      const hits = list().filter((agent) => agent?.pubkey && String(agent.name ?? "").trim().toLowerCase() === wanted);
      return hits.length === 1 ? { pubkey: hits[0].pubkey, name: hits[0].name, picture: hits[0].picture ?? null } : null;
    },
    /** Opens Buzz's own agent profile; false when this Buzz can't. */
    open(pubkey) {
      let nav;
      try { nav = ctx?.reflect?.get?.("navigation") ?? ctx?.navigation; } catch { nav = null; }
      if (!pubkey || typeof nav?.open !== "function") return false;
      try {
        void Promise.resolve(nav.open({ version: 1, kind: "page", pluginId: "buzz.agents", pageId: "agents", route: { version: 1, params: { agent: pubkey } } })).catch(() => {});
        return true;
      } catch { return false; }
    },
    subscribe(listener) {
      try { return service()?.subscribe?.(listener) ?? (() => {}); } catch { return () => {}; }
    },
  };
}

/** Re-render on every store change. */
function useWorkStore(React, store) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => store.subscribe(() => setTick((n) => n + 1)), [store]);
  return store.revision;
}
