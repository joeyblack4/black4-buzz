// ---- Black 4 Home & Jobs: shared reactive store ------------------------------
// One store per business `call`, shared by the Home and Jobs & Skills tabs so a
// pause, a new goal or a skill switch shows in both at once. Platform Control decides
// who may do what; every write re-reads what it changed.

const WORK_TTL_MS = 60 * 1000;
const WORK_STORES = new WeakMap();

function workErrorText(error) {
  return String(error?.message ?? error ?? "Black 4 didn't answer.").slice(0, 260);
}

function workErrorCode(error) {
  const code = error?.serverCode ?? error?.code;
  return typeof code === "string" && code ? code : null;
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

function workStore(call, { now = () => Date.now(), sync = null, changes = null } = {}) {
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
  const ideas = new Map();
  let assignment = 0;
  const inflight = new Map();
  const blank = () => ({ data: null, loading: false, error: null, errorCode: null, loadedAt: 0 });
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
  const ahead = new Set(); // reads nobody is showing yet
  // `quiet`: a refresh nobody asked for. What is on screen stays as it is until
  // the answer differs, and a passing failure says nothing.
  // `after`: start only once any read already under way has ended (it may predate a write).
  const read = (map, kind, key, name, args, { force = false, quiet = false, after = false, unseen = false } = {}) => {
    const state = entry(map, key);
    const flight = `${kind}:${key}`;
    if (after && inflight.has(flight)) {
      return inflight.get(flight).catch(() => {}).then(() => read(map, kind, key, name, args, { force: true, quiet }));
    }
    if (!force && !quiet && state.data && !state.error && (now() - state.loadedAt) < WORK_TTL_MS) return Promise.resolve(state.data);
    // `unseen`: read ahead for a screen that isn't showing it, so nothing is drawn again for it.
    const silent = unseen || (quiet && Boolean(state.data));
    // A screen that opens onto a read already under way must still be told when it lands.
    if (!unseen && ahead.has(flight) && inflight.has(flight)) return inflight.get(flight).finally(emit);
    if (unseen && !inflight.has(flight)) ahead.add(flight);
    return dedup(flight, async () => {
      if (!silent) {
        state.loading = true;
        state.error = null;
        state.errorCode = null;
        emit();
      }
      let changed = !silent;
      try {
        const answer = (await invoke(name, args)) ?? null, data = kind === "goals" ? workGoalsWhole(answer) : answer;
        // The Jobs API reports the agent ID, without an assignment revision.
        // Remember changes across detail visits and refreshes, even when the original agent is picked again.
        if (kind === "job" && (!state.assignment ||
          jobAgentState(data?.job, args.businessId)?.id !== jobAgentState(state.data?.job, args.businessId)?.id)) {
          state.assignment = ++assignment;
        }
        if (state.error || workDiffers(data, state.data)) {
          state.data = data;
          changed = true;
        }
        state.error = null;
        state.errorCode = null;
        state.loadedAt = now();
        return state.data;
      } catch (error) {
        if (!silent) {
          state.error = workErrorText(error);
          state.errorCode = workErrorCode(error);
        }
        throw error;
      } finally {
        if (!silent) state.loading = false;
        ahead.delete(flight);
        if (changed && !unseen) emit();
      }
    });
  };

  const loadGoals = (businessId, options = {}) => {
    if (!businessId) return Promise.resolve(null);
    if (typeof sync !== "function") return read(goals, "goals", businessId, "get_goals_and_jobs", { businessId }, options);
    const { force = false, quiet = false, after = false } = options;
    const state = entry(goals, businessId);
    const flight = `goals:${businessId}`;
    if (after && inflight.has(flight)) {
      return inflight.get(flight).catch(() => {}).then(() => loadGoals(businessId, { force: true, quiet }));
    }
    if (!force && !quiet && state.data && !state.error && (now() - state.loadedAt) < WORK_TTL_MS) return Promise.resolve(state.data);
    const silent = quiet && Boolean(state.data);
    return dedup(flight, async () => {
      if (!silent) { state.loading = true; state.error = null; state.errorCode = null; emit(); }
      let changed = !silent;
      try {
        const synced = await sync(`/api/v1/client/businesses/${encodeURIComponent(businessId)}/workspace`).catch((err) => {
          if (err?.status === 403 || err?.status === 404 || err?.status === 409) throw err;
          return null;
        });
        if (synced) {
          const ts = now();
          if (synced.notModified && state.data) {
            state.error = null;
            state.errorCode = null;
            state.loadedAt = ts;
            const sk = entry(skills, businessId);
            if (sk.data) sk.loadedAt = ts;
            return state.data;
          }
          const nextGoals = workGoalsWhole(synced.data?.goalsAndJobs ?? null);
          if (state.error || workDiffers(nextGoals, state.data)) {
            state.data = nextGoals;
            changed = true;
          }
          state.error = null;
          state.errorCode = null;
          state.loadedAt = ts;
          if (synced.data?.skills !== undefined) {
            const sk = entry(skills, businessId);
            if (sk.error || JSON.stringify(synced.data.skills) !== JSON.stringify(sk.data)) {
              sk.data = synced.data.skills;
              changed = true;
            }
            sk.error = null;
            sk.errorCode = null;
            sk.loadedAt = ts;
          }
          return state.data;
        }
        const data = workGoalsWhole((await invoke("get_goals_and_jobs", { businessId })) ?? null);
        if (state.error || workDiffers(data, state.data)) {
          state.data = data;
          changed = true;
        }
        state.error = null;
        state.errorCode = null;
        state.loadedAt = now();
        return state.data;
      } catch (error) {
        if (!silent) {
          state.error = workErrorText(error);
          state.errorCode = workErrorCode(error);
        }
        throw error;
      } finally {
        if (!silent) state.loading = false;
        if (changed) emit();
      }
    });
  };

  const loadSkills = (businessId, options) => businessId
    ? read(skills, "skills", businessId, "get_business_skills", { businessId }, options)
    : Promise.resolve(null);

  const loadJob = (businessId, jobId, options) => (businessId && jobId)
    ? read(jobs, "job", `${businessId}|${jobId}`, "get_standing_work", { standingWorkId: jobId, businessId }, options)
    : Promise.resolve(null);

  const loadIdeas = (businessId, options) => businessId
    ? read(ideas, "ideas", businessId, "list_standing_work", { businessId, status: "idea" }, options)
    : Promise.resolve(null);

  /** Add a new idea to the bottom of the business's backlog (title + businessId are enough). */
  async function createIdea(businessId, { name = "", why = null, summary = null, instructions = null, goalPaths = [], kind = "project" } = {}) {
    const isProject = kind === "project";
    const answer = await invoke("create_standing_work", {
      ...(isProject ? { kind: "project" } : {}),
      status: "idea",
      name: String(name ?? "").trim(),
      ...(summary && String(summary).trim() ? { summary: String(summary).trim() } : {}),
      ...(why && String(why).trim() ? { why: String(why).trim() } : {}),
      ...(instructions && String(instructions).trim() ? { instructions: String(instructions).trim() } : {}),
      businessIds: [businessId],
      ...(goalPaths.length ? { goalPaths } : {}),
    });
    await Promise.all([
      loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Move an idea ahead of `beforeIdeaId` (`null` moves it to the end of the backlog). */
  async function reorderIdea(businessId, ideaId, beforeIdeaId, expectedVersion = null) {
    let version = expectedVersion;
    if (typeof version !== "number") {
      const fresh = await loadJob(businessId, ideaId, { force: true, after: true });
      version = fresh?.job?.version;
    }
    if (typeof version !== "number") throw new Error("Black 4 didn't return this idea's version.");
    const answer = await invoke("update_standing_work", {
      standingWorkId: ideaId,
      expectedVersion: version,
      beforeIdeaId: beforeIdeaId ?? null,
    });
    await loadIdeas(businessId, { force: true, after: true }).catch(() => {});
    return answer?.job ?? null;
  }

  /** Start an idea: checks the form's original version so another person's Start can't turn into
   * an edit of an active job, saves any form edits while still an idea, then starts via
   * `assign_owner({ start: true })` when an agent is chosen (inspecting `results[0]` and surfacing
   * its `reason` on refusal) or `update_standing_work({ status: "active" })` when starting alone. */
  async function startIdea(businessId, ideaId, { expectedVersion = null, kind = null, instructions = null, schedule = null, endsAt = null, goalPaths = null, agentId = undefined, expectedAgentId = undefined, approval = "review" } = {}) {
    const reread = () => Promise.all([
      loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, ideaId, { force: true, after: true }).catch(() => null),
    ]);
    const fresh = await loadJob(businessId, ideaId, { force: true, after: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this idea's version.");
    if (job.status !== "idea") {
      await reread();
      throw new Error("Someone else already started or closed this idea. Refresh to see its current status.");
    }
    if (typeof expectedVersion === "number" && job.version !== expectedVersion) {
      await reread();
      throw new Error("Someone else changed this idea while you had it open. Review the latest version before starting.");
    }
    const baseVersion = typeof expectedVersion === "number" ? expectedVersion : job.version;
    const isRecurring = (kind ?? job.kind) === "recurring";
    const trimmedInstructions = instructions !== null ? String(instructions).trim() : null;
    const edits = {
      ...(kind && kind !== job.kind ? { kind } : {}),
      ...(trimmedInstructions && trimmedInstructions !== String(job.instructions ?? "").trim() ? { instructions: trimmedInstructions } : {}),
      ...(isRecurring && schedule ? { schedule } : {}),
      ...(isRecurring && endsAt ? { endsAt } : {}),
      ...(Array.isArray(goalPaths) && JSON.stringify(goalPaths) !== JSON.stringify(job.goalPaths ?? []) ? { goalPaths } : {}),
    };
    const chosenAgent = typeof agentId === "string" && agentId.trim() ? agentId.trim() : null;
    const currentAgent = jobAgentState(job, businessId)?.id ?? null;
    if (!chosenAgent && agentId === null && (currentAgent || expectedAgentId)) {
      await reread();
      throw new Error("Remove the agent on the idea before starting it without one.");
    }
    let started = job;
    let agentResult = null;

    if (chosenAgent) {
      // Save any form edits while the job is still an idea, pinned to the form's original version.
      let savedVersion = null;
      if (Object.keys(edits).length > 0) {
        const saved = await invoke("update_standing_work", {
          standingWorkId: ideaId,
          expectedVersion: baseVersion,
          ...edits,
        });
        started = saved?.job ?? started;
        if (saved?.job?.status === "idea" && typeof saved.job.version === "number") savedVersion = saved.job.version;
      }
      const answer = await invoke("assign_owner", {
        businessId,
        jobIds: [ideaId],
        agent: chosenAgent,
        expectedAgent: expectedAgentId !== undefined ? expectedAgentId : currentAgent,
        start: true,
      });
      const row = Array.isArray(answer?.results)
        ? (answer.results.find((item) => item?.id === ideaId) ?? answer.results[0])
        : null;
      const [, , refreshed] = await reread();
      if (!row) {
        throw Object.assign(new Error("Couldn't confirm starting this idea. Refresh and try again."), savedVersion !== null ? { savedVersion } : {});
      }
      if (row.status === "refused" || (Number(answer?.refused) > 0 && row.status !== "changed" && row.status !== "unchanged")) {
        const reason = typeof row.reason === "string" && row.reason.trim() ? row.reason.trim() : jobAgentAssignError(row);
        throw Object.assign(new Error(reason), savedVersion !== null ? { savedVersion } : {});
      }
      agentResult = row;
      started = refreshed?.job ?? { ...started, status: "active" };
    } else {
      // Start never clears an existing agent — removing an agent stays on the idea's own agent picker.
      const answer = await invoke("update_standing_work", {
        standingWorkId: ideaId,
        expectedVersion: baseVersion,
        status: "active",
        ...edits,
      });
      started = answer?.job ?? job;
      await reread();
    }

    if (approval === "auto" && started?.id && typeof started.version === "number") {
      try {
        started = (await invoke("change_job_settings", { standingWorkId: started.id, expectedVersion: started.version, approval: "auto" }))?.job ?? started;
        await reread();
      } catch (err) {
        started = { ...started, stillAsks: String(err?.message ?? err) };
      }
    }
    return { job: started, agentResult };
  }

  /** Close an idea as "Not doing" without starting it.
   * Requires the version shown at confirmation and verifies the job is still an
   * unchanged idea before writing, so a newly started/paused/blocked/edited job
   * can never be silently marked done. */
  async function dismissIdea(businessId, ideaId, expectedVersion) {
    if (typeof expectedVersion !== "number") {
      throw new Error("Reload this idea before closing it.");
    }
    const fresh = await loadJob(businessId, ideaId, { force: true, after: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this idea's version.");
    if (job.status !== "idea") {
      await Promise.all([
        loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
        loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      ]);
      throw new Error("Someone else already started or closed this idea. Refresh to see its current status.");
    }
    if (job.version !== expectedVersion) {
      await loadIdeas(businessId, { force: true, after: true }).catch(() => {});
      throw new Error("This idea changed while you had it open. Review the latest version before closing it.");
    }
    const answer = await invoke("update_standing_work", {
      standingWorkId: ideaId,
      expectedVersion,
      status: "done",
    });
    await Promise.all([
      loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Return an idea closed as "Not doing" back to the ideas backlog (status: "idea").
   * Requires the version shown and verifies status is still "done" with ending "not_doing". */
  async function restoreIdea(businessId, ideaId, expectedVersion) {
    if (typeof expectedVersion !== "number") {
      throw new Error("Reload this job before returning it to Ideas.");
    }
    const fresh = await loadJob(businessId, ideaId, { force: true, after: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this job's version.");
    if (job.status !== "done" || job.ending !== "not_doing") {
      await Promise.all([
        loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
        loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      ]);
      throw new Error("This job is no longer closed as Not doing. Refresh to see its current status.");
    }
    if (job.version !== expectedVersion) {
      await loadGoals(businessId, { force: true, after: true }).catch(() => {});
      throw new Error("This job changed while you had it open. Review the latest version before returning it to Ideas.");
    }
    const answer = await invoke("update_standing_work", {
      standingWorkId: ideaId,
      expectedVersion,
      status: "idea",
    });
    await Promise.all([
      loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, ideaId, { force: true, after: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Close an idea and link it into an existing job (`joinJobId`).
   * Requires the version shown and verifies the job is still an unchanged idea before writing. */
  async function joinIdea(businessId, ideaId, joinJobId, expectedVersion) {
    if (!joinJobId) throw new Error("Choose a job to join this idea into.");
    if (typeof expectedVersion !== "number") {
      throw new Error("Reload this idea before joining it to another job.");
    }
    const fresh = await loadJob(businessId, ideaId, { force: true, after: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this idea's version.");
    if (job.status !== "idea") {
      await Promise.all([
        loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
        loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      ]);
      throw new Error("Someone else already started or closed this idea. Refresh to see its current status.");
    }
    if (job.version !== expectedVersion) {
      await loadIdeas(businessId, { force: true, after: true }).catch(() => {});
      throw new Error("This idea changed while you had it open. Review the latest version before joining it.");
    }
    const answer = await invoke("update_standing_work", {
      standingWorkId: ideaId,
      expectedVersion,
      status: "done",
      joinJobId,
    });
    await Promise.all([
      loadIdeas(businessId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, joinJobId, { force: true, after: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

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
    await loadGoals(businessId, { force: true, after: true }).catch(() => {});
    return saved;
  }

  /** A new recurring or project job for this business; the lists re-read so it shows at once. */
  async function createJob(businessId, { kind = "recurring", name, summary = null, why = null, instructions, goalPaths = [], schedule = null, approval = "review", sourceThreadUrl = null,
    skills = [], contextPaths = [], businessNotes = null, assigneeUserId = null, endsAt = null } = {}) {
    const isProject = kind === "project";
    const answer = await invoke("create_standing_work", {
      ...(isProject ? { kind: "project" } : {}),
      name: String(name ?? "").trim(),
      ...(summary && String(summary).trim() ? { summary: String(summary).trim() } : {}),
      ...(why && String(why).trim() ? { why: String(why).trim() } : {}),
      instructions: String(instructions ?? "").trim(),
      businessIds: [businessId],
      goalPaths,
      ...(skills.length ? { skills } : {}),
      ...(contextPaths.length ? { contextPaths } : {}),
      ...(businessNotes ? { businessNotes } : {}),
      ...(assigneeUserId ? { assigneeUserId } : {}),
      approval: "review",
      ...(!isProject && schedule ? { schedule } : {}),
      ...(endsAt ? { endsAt } : {}),
      ...(sourceThreadUrl ? { sourceThreadUrl } : {}),
    });
    let job = answer?.job ?? null;
    // Letting a job act without a yes is its own step, which only a person takes. If it fails the job is there and asks first.
    if (approval === "auto" && job?.id) {
      try { job = (await invoke("change_job_settings", { standingWorkId: job.id, expectedVersion: job.version, approval: "auto" }))?.job ?? job; }
      catch (err) { job = { ...job, stillAsks: String(err?.message ?? err) }; }
    }
    await loadGoals(businessId, { force: true, after: true }).catch(() => {});
    return job;
  }

  /** What the person changed on one job, against the version they opened. If someone saved it first nothing is saved:
   * the error carries the job as it is now. */
  async function saveJob(businessId, jobId, version, changes) {
    if (typeof version !== "number") throw new Error("Black 4 didn't return this job's version.");
    let answer, failure = null;
    try { answer = await invoke("change_job_settings", { standingWorkId: jobId, expectedVersion: version, ...changes }); }
    catch (err) { failure = err; }
    const [fresh] = await Promise.all([
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => null),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
    ]);
    if (!failure) return answer?.job ?? null;
    const moved = /changed elsewhere/i.test(String(failure?.message ?? failure)) ? fresh?.job : null;
    throw Object.assign(new Error(String(failure?.message ?? failure)), moved ? { fresh: moved } : {});
  }

  /** Pause, resume, block, or complete: the version comes from a fresh read, never from a cached list. */
  async function setJobStatus(businessId, jobId, status) {
    const fresh = await loadJob(businessId, jobId, { force: true, after: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this job's version.");
    if (job.status === status) {
      await loadGoals(businessId, { force: true, after: true }).catch(() => {});
      return job;
    }
    const answer = await invoke("update_standing_work", { standingWorkId: jobId, expectedVersion: job.version, status });
    await Promise.all([
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Graduate a project job into a scheduled recurring job while preserving all linked threads and updates. */
  async function graduateJob(businessId, jobId, schedule, access) {
    const fresh = await loadJob(businessId, jobId, { force: true, after: true });
    const job = fresh?.job;
    if (!job || typeof job.version !== "number") throw new Error("Black 4 didn't return this job's version.");
    if (!jobMayRepeat(job, businessId, access)) throw new Error("This job changed. Check its current settings before scheduling it.");
    const answer = await invoke("update_standing_work", {
      standingWorkId: jobId,
      expectedVersion: job.version,
      kind: "recurring",
      status: "active",
      ...(schedule ? { schedule } : {}),
    });
    await Promise.all([
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => {}),
    ]);
    return answer?.job ?? null;
  }

  /** Who a job's reports are for, and whether only they see it. Saved against the version on screen: if the job changed
   * since, nothing is saved and the fresh names show, so a stale screen never puts someone back. */
  async function saveJobAudience(businessId, jobId, version, change) {
    if (typeof version !== "number") throw new Error("Black 4 didn't return this job's version.");
    const reread = () => Promise.all([
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => {}),
    ]);
    let answer;
    try {
      answer = await invoke("update_standing_work", { standingWorkId: jobId, expectedVersion: version, ...change });
    } catch (err) {
      await reread();
      if (/changed elsewhere/i.test(String(err?.message ?? err))) throw new Error("Someone else just changed this job. Check who gets its reports, then try again.");
      throw err;
    }
    await reread();
    return answer?.job ?? null;
  }
  /** People and teams: an id, me, an email, or a name; none: everyone. */
  const setJobSendTo = (businessId, jobId, sendTo, version) => saveJobAudience(businessId, jobId, version, { sendTo: [...sendTo] });
  const setJobPrivate = (businessId, jobId, isPrivate, version) => saveJobAudience(businessId, jobId, version, { private: isPrivate });

  /** Black 4 staff confirm they read a customer's job words, pinned to the version on screen.
   * If someone edited the job since, nothing is saved and the fresh text is read so nobody allows unseen words. */
  async function allowCustomerWords(businessId, jobId, version) {
    if (typeof version !== "number") throw new Error("Black 4 didn't return this job's version.");
    const reread = () => Promise.all([
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => {}),
    ]);
    let answer;
    try {
      answer = await invoke("update_standing_work", {
        standingWorkId: jobId,
        expectedVersion: version,
        clearCustomerWords: true,
      });
    } catch (err) {
      await reread();
      if (/changed elsewhere/i.test(String(err?.message ?? err))) {
        throw new Error("Someone else just changed this job. Read the latest instructions before allowing it.");
      }
      throw err;
    }
    await reread();
    return answer?.job ?? null;
  }

  /** Who approves this job's Reviews for `businessId`: "anyone", a team, or a person. */
  async function setJobApprover(businessId, jobId, approver) {
    const value = String(approver ?? "").trim();
    if (!businessId || !jobId || !value) throw new Error("Choose who approves this job.");
    const answer = await invoke("assign_owner", { approver: value, jobIds: [jobId], businessId });
    const result = Array.isArray(answer?.results) ? answer.results.find((row) => row?.id === jobId) ?? answer.results[0] : null;
    if (result?.status === "refused" || (Number(answer?.refused) > 0 && result?.status !== "changed" && result?.status !== "unchanged")) {
      throw new Error(String(result?.reason || "Black 4 couldn't change who approves this job."));
    }
    await Promise.all([
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
    ]);
    return result ?? answer ?? null;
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
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => {}),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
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
    await loadGoals(businessId, { force: true, after: true }).catch(() => {});
    return answer;
  }

  /** Assigns or clears the agent that runs one job at one business, checking expectedAgent so concurrent writes don't silently overwrite each other. */
  async function setJobAgent(businessId, jobId, agentId, expectedAgentId) {
    if (!businessId || !jobId) throw new Error("Choose a job before assigning an agent.");
    const answer = await invoke("assign_owner", {
      agent: agentId ?? null,
      expectedAgent: expectedAgentId ?? null,
      jobIds: [jobId],
      businessId,
    });
    const entry = Array.isArray(answer?.results) ? answer.results[0] : null;
    await Promise.all([
      loadJob(businessId, jobId, { force: true, after: true }).catch(() => null),
      loadGoals(businessId, { force: true, after: true }).catch(() => {}),
    ]);
    if (!entry) throw new Error("Couldn't confirm the agent change. Refresh and try again.");
    if (entry.status === "refused") {
      return { status: "refused", code: entry.code ?? null, reason: entry.reason ?? "Couldn't change this job's agent." };
    }
    return { status: entry.status ?? "changed", agent: entry.agents?.[businessId] ?? null };
  }

  function invalidate(businessId) {
    if (businessId) {
      for (const map of [goals, skills, ideas]) map.delete(businessId);
      for (const key of [...jobs.keys()]) if (key.startsWith(`${businessId}|`)) jobs.delete(key);
    } else {
      goals.clear();
      skills.clear();
      jobs.clear();
      ideas.clear();
    }
    emit();
  }

  return {
    goals: (businessId) => goals.get(businessId) ?? blank(),
    skills: (businessId) => skills.get(businessId) ?? blank(),
    job: (businessId, jobId) => jobs.get(`${businessId}|${jobId}`) ?? blank(),
    ideas: (businessId) => ideas.get(businessId) ?? blank(),
    loadGoals,
    loadSkills,
    loadJob,
    loadIdeas,
    saveGoal,
    createJob,
    createIdea,
    reorderIdea,
    startIdea,
    dismissIdea,
    restoreIdea,
    joinIdea,
    saveJob,
    setJobStatus,
    setJobAgent,
    graduateJob,
    setJobSendTo, setJobPrivate, setJobApprover, allowCustomerWords,
    recordActivity,
    changeSkills,
    invalidate,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get revision() { return revision; },
    changed: (businessId) => changes?.(businessId, "work") ?? null,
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
    findByPubkey(pubkey) {
      const wanted = String(pubkey ?? "").trim().toLowerCase();
      if (!wanted) return null;
      const hit = list().find((agent) => typeof agent?.pubkey === "string" && agent.pubkey.trim().toLowerCase() === wanted);
      return hit ? { pubkey: hit.pubkey, name: hit.name, picture: hit.picture ?? null } : null;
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

const WORK_REFRESH_MS = 20 * 1000;
/** How often an open screen asks whether anything changed. That answer is tiny; its whole list is not. */
const WORK_ASK_MS = 5 * 1000;
/** A list on screen is never read again sooner than this, however busy its business is. */
const WORK_SOONEST_MS = 10 * 1000;
/** With that answer to go by, the whole list is still read this often, for what no change marks: a job becoming late. */
const WORK_FULL_MS = 60 * 1000;
/** Screens open together share one answer. */
const WORK_MARK_SHARE_MS = 3 * 1000;
/** After no answer, screens go back to reading every 20 s for this long before it's asked for again. */
const WORK_MARK_PAUSE_MS = 60 * 1000;

/** "Has anything changed?" per business, from Black 4: one mark for `reviews`, one for `work` (goals and jobs), one
 * for `context`. The same mark means nothing was written since. Null when Black 4 can't say, such as an older server
 * or no connection; the screen then just reads on its own clock. */
export function changeMarks(sync, { now = () => Date.now() } = {}) {
  if (typeof sync !== "function") return null;
  const asked = new Map();
  let pausedUntil = 0;
  return async (businessId, area) => {
    if (!businessId || now() < pausedUntil) return null;
    let last = asked.get(businessId);
    if (!last || now() - last.at >= WORK_MARK_SHARE_MS) {
      last = { at: now(), answer: Promise.resolve().then(() => sync(`/api/v1/client/businesses/${encodeURIComponent(businessId)}/changes`, { optional: true, timeoutMs: 10_000 }))
        .then((res) => res?.data ?? null, () => null) };
      asked.set(businessId, last);
    }
    const mark = (await last.answer)?.[area];
    if (typeof mark === "string" && mark) return mark;
    pausedUntil = now() + WORK_MARK_PAUSE_MS;
    return null;
  };
}

/** What a screen read counts as current for a minute: opening it later reads it again, with the last answer on screen
 * meanwhile. Agents and other people change these while Buzz stays open for days. `seen(key)` after each good read. */
const SCREEN_CURRENT_MS = 60 * 1000;
function screenAge(now = () => Date.now()) {
  const at = new Map();
  return { seen(key) { at.set(key, now()); }, current: (key) => at.has(key) && now() - at.get(key) < SCREEN_CURRENT_MS };
}

/** After this long with no mouse, key or scroll in Buzz, nobody is taken to be looking. */
const WORK_AWAY_MS = 5 * 60 * 1000;
/** Whether a fresh answer says anything new. Each carries the time it was made, which alone is not news: drawing every
 * list again for it, every few seconds, is what made a busy business slow. */
function workDiffers(next, held) {
  const told = (value) => JSON.stringify(value, (key, part) => (key === "asOf" ? undefined : part));
  return told(next) !== told(held);
}

/** How often an open screen still reads while nobody is there, so a wall display stays roughly right. */
const WORK_AWAY_REFRESH_MS = 5 * 60 * 1000;
const WORK_TOUCHES = ["pointerdown", "pointermove", "keydown", "wheel"];

/** Keep an open screen current: agents add goals and move jobs while a person is
 * looking. Reads at once, then every 20 s, and on coming back to the window, only while visible.
 * With `changed` (a mark that moves when something was written), it asks for the mark every 5 s instead and
 * reads when it moved, so news shows in seconds and an unchanged list is read once a minute.
 * A window left open on a desk stays "visible" all night, so once nobody has touched Buzz for a while
 * it reads every few minutes instead, and again at the first touch. */
export function workRefresher(refresh, { doc = null, now = () => Date.now(), every = setInterval, stop = clearInterval, changed = null } = {}) {
  let touchedAt = now(), readAt = -Infinity;
  // The mark what's on screen was read under; null while Black 4 can't say.
  let mark = null, asking = false, closed = false;
  const ask = (then) => {
    if (typeof changed !== "function" || asking) return;
    asking = true;
    void Promise.resolve().then(changed).catch(() => null).then((next) => { asking = false; if (!closed) then(next ?? null); });
  };
  const read = (known) => {
    if (doc?.visibilityState === "hidden") return;
    readAt = now();
    // Asked for before the list, so a write in between moves the next mark and is never missed.
    if (known) mark = known; else ask((next) => { mark = next; });
    try { void Promise.resolve(refresh()).catch(() => {}); } catch { /* The next read tries again. */ }
  };
  const tick = () => {
    const since = now() - readAt;
    if (now() - touchedAt >= WORK_AWAY_MS && since < WORK_AWAY_REFRESH_MS) return;
    // A timer runs a little early or late; half a tick of slack keeps the beat.
    if (since >= (mark ? WORK_FULL_MS : WORK_REFRESH_MS) - WORK_ASK_MS / 2) { read(); return; }
    if (!mark || doc?.visibilityState === "hidden" || since < WORK_SOONEST_MS - WORK_ASK_MS / 2) return;
    ask((next) => { if (next && next !== mark) read(next); else mark = next; });
  };
  const touched = () => {
    const away = now() - touchedAt >= WORK_AWAY_MS;
    touchedAt = now();
    if (away && now() - readAt > WORK_REFRESH_MS * 1.5) read();
  };
  const shown = () => { touchedAt = now(); read(); };
  read();
  const timer = every(tick, WORK_ASK_MS);
  timer?.unref?.();
  doc?.addEventListener?.("visibilitychange", shown);
  for (const touch of WORK_TOUCHES) doc?.addEventListener?.(touch, touched, { passive: true, capture: true });
  return () => {
    closed = true;
    stop(timer);
    doc?.removeEventListener?.("visibilitychange", shown);
    for (const touch of WORK_TOUCHES) doc?.removeEventListener?.(touch, touched, { capture: true });
  };
}

/** `changed`: the store's own "has anything changed?" for what this screen shows, when it has one. */
function useWorkRefresh(React, refresh, deps, changed = null) {
  React.useEffect(() => workRefresher(refresh, { doc: typeof document === "undefined" ? null : document, changed }), deps);
}

/** Tells the workspace this screen holds text nobody has saved, so moving on can't lose it. */
function useUnsavedText(React, onUnsaved, unsaved) {
  React.useEffect(() => {
    if (!unsaved) return undefined;
    onUnsaved?.(true);
    return () => onUnsaved?.(false);
  }, [onUnsaved, unsaved]);
}

const WORK_LIVE_THREADS = 12;
const WORK_LIVE_FILTERS = 3;

/** The last thing said in each linked conversation, from messages the signed-in person can read in Buzz.
 * Nobody has to file an update for a job to show that people and agents are working on it. */
export function workLiveReplies(events, session, worth = null) {
  const latest = new Map();
  for (const event of Array.isArray(events) ? events : []) {
    if (event?.kind !== 9 || !Number.isFinite(event.created_at)) continue;
    let profile;
    try { profile = session?.profiles?.snapshot?.()?.get?.(event.pubkey); } catch { /* The time still helps without a name. */ }
    if (worth && !worth(event, profile)) continue;
    const tags = Array.isArray(event.tags) ? event.tags : [];
    const channelId = tags.find((tag) => tag[0] === "h")?.[1];
    if (!channelId) continue;
    const refs = tags.filter((tag) => tag[0] === "e" && tag[1]);
    const root = (refs.find((tag) => tag[3] === "root") ?? refs[0])?.[1] ?? event.id;
    const key = `${channelId}:${root}`, known = latest.get(key);
    if (known && (known.at > event.created_at * 1000 || (known.at === event.created_at * 1000 && known.id > event.id))) continue;
    latest.set(key, { id: event.id, at: event.created_at * 1000, text: String(event.content ?? "").trim(),
      pubkey: event.pubkey, name: profile && !profile.nameIsFallback ? profile.name : "" });
  }
  return latest;
}

/** Words worth quoting to someone about to decide: not their own, and not a bare "go" or "thanks". */
export function workWorthQuoting(event, viewer = null) {
  if (viewer && event?.pubkey === viewer) return false;
  const words = String(event?.content ?? "").replace(/(?:https?|buzz|nostr):\S+|@[\w.-]+/g, " ").match(/[\p{L}\p{N}$%]+/gu) ?? [];
  return words.length >= 4;
}

/** Whether a person wrote it: an agent's account, or an agent's words posted for it, is not one. Nobody known yet is not
 * called a person; their profile is asked for, and the message counts once it says who they are. */
export function workSaidByPerson(event, profile) {
  if ((Array.isArray(event?.tags) ? event.tags : []).some((tag) => tag?.[0] === "relayed-from")) return false;
  return Boolean(profile) && !profile.nameIsFallback && profile.isAgent !== true && !profile.ownerPubkey;
}

/** The message a job started from, when the signed-in person can read it in Buzz: who asked, when, and in what words. */
function useWorkOpening(React, session, messageId) {
  const [found, setFound] = React.useState(null);
  React.useEffect(() => {
    if (!messageId || typeof session?.observe !== "function") return undefined;
    let open = true, asked = false, view = null, off = null;
    const read = () => {
      if (!open || !view) return;
      const [message] = workLiveReplies((view.snapshot()?.events ?? []).filter((event) => event.id === messageId), session).values();
      if (!message) return;
      if (!message.name && !asked) { asked = true; void Promise.resolve(session.profiles?.ensure?.([message.pubkey])).then(read, () => {}); }
      setFound({ messageId, message });
    };
    try {
      view = session.observe([{ kinds: [9], ids: [messageId], limit: 1 }]);
      off = view.subscribe(read);
      void Promise.resolve(view.refresh()).then(read, () => {});
      read();
    } catch { /* An older Buzz, or too many open views: the job still says where it started. */ }
    return () => { open = false; try { off?.(); view?.dispose?.(); } catch { /* Already gone with its session. */ } };
  }, [session, messageId]);
  return found?.messageId === messageId ? found.message : null;
}

/** Follows the newest message in each of these conversations while the screen is open. `opening`: a conversation
 * nobody has replied to yet gives the message that started it. */
function useWorkLiveReplies(React, session, threads, { opening = false, worth = null, deep = 1 } = {}) {
  const wanted = threads.filter((thread) => thread.channelId && thread.messageId).slice(0, WORK_LIVE_THREADS);
  const key = wanted.map((thread) => `${thread.channelId}:${thread.messageId}`).sort().join(",");
  const [replies, setReplies] = React.useState(null);
  React.useEffect(() => {
    if (!key || typeof session?.observe !== "function") { setReplies(null); return undefined; }
    const filters = key.split(",").map((entry) => {
      const at = entry.lastIndexOf(":");
      return { kinds: [9], "#h": [entry.slice(0, at)], "#e": [entry.slice(at + 1)], limit: deep };
    });
    if (opening) filters.push({ kinds: [9], ids: key.split(",").map((entry) => entry.slice(entry.lastIndexOf(":") + 1)), limit: filters.length });
    const views = [], offs = [];
    let asked = "", open = true;
    const latest = () => workLiveReplies(views.flatMap((view) => view.snapshot()?.events ?? []), session, worth);
    const read = () => {
      if (!open) return;
      const map = latest();
      const nameless = [...map.values()].filter((reply) => !reply.name);
      // Who wrote it decides whether it is worth showing: everyone in it has to be known, not only the last.
      let known = null;
      try { known = worth ? session.profiles?.snapshot?.() ?? null : null; } catch { /* Asked for below. */ }
      const strangers = worth ? views.flatMap((view) => view.snapshot()?.events ?? []).filter((event) => event?.pubkey && (known?.get?.(event.pubkey)?.nameIsFallback ?? true)) : [];
      const people = [...new Set([...nameless, ...strangers].map((reply) => reply.pubkey))].sort();
      if (people.length && people.join() !== asked) {
        asked = people.join();
        void Promise.resolve(session.profiles?.ensure?.(people)).then(() => { if (open) setReplies({ key, map: latest() }); }, () => {});
      }
      setReplies({ key, map });
    };
    // Buzz refuses a read of more than four filters, so a job with many conversations takes a few.
    for (let at = 0; at < filters.length; at += WORK_LIVE_FILTERS) {
      try {
        const view = session.observe(filters.slice(at, at + WORK_LIVE_FILTERS));
        views.push(view);
        offs.push(view.subscribe(read));
        void Promise.resolve(view.refresh()).catch(() => {});
      } catch { /* An older Buzz, or too many open views: the saved times still show. */ }
    }
    if (views.length) read();
    return () => {
      open = false;
      for (const off of offs) { try { off?.(); } catch { /* Already gone with its session. */ } }
      for (const view of views) { try { view.dispose?.(); } catch { /* As above. */ } }
    };
  }, [session, key]);
  return replies?.key === key ? replies.map : new Map();
}

/** Re-render on every store change. */
function useWorkStore(React, store) {
  const [, setTick] = React.useState(0);
  const drawn = store.revision;
  React.useEffect(() => {
    const tick = () => setTick((n) => n + 1), off = store.subscribe(tick);
    // A read can land between the draw and this: without catching up, the screen keeps the old answer.
    if (store.revision !== drawn) tick();
    return off;
  }, [store]);
  return drawn;
}
