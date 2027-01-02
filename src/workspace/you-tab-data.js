// ---- Black 4 You: the person's own records, and the few changes they make here ----
// These belong to the person, not to a business, so one copy serves every business they open.

const YOU_POLL_MS = 4000, YOU_PROVIDER_DOWN_MS = 15_000, YOU_SIGNIN_MS = 10 * 60_000;

/** `email` is who is signed in. `keysChanged` tells the rest of Core that a linked key was removed, `answered` that the
 * person answered a question from Google, with what came of it. `pending` outlives
 * this store: Buzz makes a new one whenever the session refreshes, often while the person is signing in in their browser. */
function youTabStore(call, { email = null, keysChanged = () => {}, pending = new Map(), now = () => Date.now(),
  answered = () => {}, wait = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); } } = {}) {
  let revision = 0;
  const listeners = new Set(), inflight = new Map(), age = screenAge(now);
  const state = { me: null, meError: null, keys: null, keysError: null, agents: null, agentsError: null,
    profile: null, profileError: null, personalTools: null, personalToolsLoading: false, personalToolsError: null,
    signIn: null, busy: null, notice: null,
    // What came of each question answered here, by its id, and the question about reading that is out.
    answers: {}, reading: null,
    // Last AI app connection check for a business (`{ businessId, loading, result, error }`).
    connectionCheck: null };
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const ask = async (name, args = {}) => panelUnwrap(await call(name, args));
  /** One read at a time of each kind. A read forced by a change waits for an older one, whose answer may predate it. */
  const read = async (kind, force, run) => {
    const running = inflight.get(kind);
    if (running && !force) return running;
    if (state[kind] && !force && age.current(kind)) return undefined;
    const job = (async () => {
      await running?.catch(() => {});
      try { state[kind] = await run(); state[`${kind}Error`] = null; age.seen(kind); }
      catch (error) { state[`${kind}Error`] = youProblem(error); }
    })();
    inflight.set(kind, job);
    try { return await job; } finally { if (inflight.get(kind) === job) inflight.delete(kind); emit(); }
  };
  const list = (value, what) => { if (!Array.isArray(value)) throw new Error(`Black 4 couldn't read ${what}.`); return value; };

  const loadMe = (force) => read("me", force, async () => {
    const me = await ask("whoami");
    if (!me?.email) throw new Error("Black 4 couldn't read who you are.");
    return me;
  });
  const loadKeys = (force) => read("keys", force, async () => list((await ask("list_agent_owner_keys"))?.links, "your Buzz keys"));
  const loadAgents = (force) => read("agents", force, async () => list((await ask("list_agent_bindings", { personEmail: email, includeRevoked: true }))?.bindings, "your agents"));
  // The person's profile as the web shows it. Reading it gives no app any access to their accounts.
  const loadProfile = (force) => read("profile", force, async () => {
    const profile = await ask("get_my_profile");
    if (!Array.isArray(profile?.connections) || !Array.isArray(profile?.apps)) throw new Error("Black 4 couldn't read your accounts.");
    return profile;
  });
  /** Reads the profile for questions a message links to. Black 4 made each before its link was posted, so one read
   * settles which are this person's and still open. All that come on screen together share it. */
  const looked = new Set(); let looking = null;
  const lookFor = (id) => {
    if (looked.has(id)) return looking ?? Promise.resolve();
    looked.add(id);
    return (looking ??= Promise.resolve().then(() => { looking = null; return loadProfile(true); }));
  };
  const load = ({ force = false } = {}) => {
    const left = pending.get("you");
    if (left && !state.signIn) { state.signIn = { ...left, checking: false }; pending.set("you", state.signIn); follow(state.signIn, 0); }
    return Promise.all([loadMe(force), loadKeys(force), loadAgents(force), loadProfile(force)]);
  };

  /** One change at a time. Whatever happens, the screen then shows what Black 4 has now. */
  const change = async (key, run, reload) => {
    if (state.busy) return false;
    state.busy = key; state.notice = null; emit();
    try { const text = await run(); state.notice = text ? { tone: "done", text } : null; return true; }
    catch (error) { state.notice = { tone: "problem", text: youProblem(error) }; return false; }
    finally { await reload(true).catch(() => {}); state.busy = null; emit(); }
  };

  // ---- A sign-in under way in the browser: only "not yet" is asked again by itself ----
  const follow = (signIn, ms = YOU_POLL_MS) => { signIn.cancel?.(); signIn.cancel = wait(() => { void check(signIn); }, ms); };
  const endSignIn = (signIn, notice = null) => {
    if (state.signIn !== signIn) return;
    signIn.cancel?.(); state.signIn = null;
    if (pending.get("you") === signIn) pending.delete("you");
    if (notice) state.notice = notice;
    emit();
  };
  async function check(signIn = state.signIn) {
    if (!signIn || state.signIn !== signIn || signIn.checking) return;
    if (now() >= signIn.until) return endSignIn(signIn, { tone: "problem", text: `The sign-in link for ${signIn.label} expired. Connect it again to get a new one.` });
    signIn.checking = true; emit();
    try {
      await ask("change_my_profile", { action: "finish", provider: signIn.provider, id: signIn.id });
      endSignIn(signIn, { tone: "done", text: signIn.requestWrites ? `${signIn.label} is connected. It can read and edit.` : `${signIn.label} is connected.` });
      await loadProfile(true);
    } catch (error) {
      const code = error?.serverCode ?? error?.code;
      if (state.signIn !== signIn) return;
      if (code === "personal_connect_pending") return follow(signIn);
      if (code === "personal_identity_unavailable" || code === "offline") return follow(signIn, YOU_PROVIDER_DOWN_MS);
      endSignIn(signIn, { tone: "problem", text: youProblem(error) });
      await loadProfile(true);
    } finally { signIn.checking = false; emit(); }
  }

  let checkSeq = 0;
  /** Checks whether an external AI app read this business's context in the last 30 minutes. */
  async function checkConnection(businessId) {
    if (!businessId) return null;
    const seq = ++checkSeq;
    const prev = state.connectionCheck?.businessId === businessId ? state.connectionCheck.result : null;
    state.connectionCheck = { businessId, loading: true, result: prev, error: null };
    emit();
    try {
      const data = await ask("get_agent_connection_status", { businessId });
      if (seq !== checkSeq) return null;
      if (!data || typeof data.connected !== "boolean") throw new Error("Black 4 couldn't check your AI app connection.");
      const result = {
        businessId: typeof data.businessId === "string" && data.businessId ? data.businessId : businessId,
        email: typeof data.email === "string" ? data.email : "",
        connected: data.connected === true,
        hasUsedAgent: data.hasUsedAgent === true,
        contextReadAt: typeof data.contextReadAt === "string" ? data.contextReadAt : null,
        harness: typeof data.harness === "string" && data.harness.trim() ? data.harness.trim() : null,
        checkedAt: typeof data.checkedAt === "string" ? data.checkedAt : null,
      };
      state.connectionCheck = { businessId, loading: false, result, error: null };
      emit();
      return result;
    } catch (error) {
      if (seq !== checkSeq) return null;
      state.connectionCheck = { businessId, loading: false, result: null, error: youProblem(error) };
      emit();
      return null;
    }
  }

  async function loadPersonalTools({ force = false } = {}) {
    if (state.personalToolsLoading) return state.personalTools;
    if (!force && state.personalTools && !state.personalToolsError) return state.personalTools;
    state.personalToolsLoading = true;
    state.personalToolsError = null;
    emit();
    try {
      const data = await ask("list_personal_connections");
      state.personalTools = Array.isArray(data?.connections) ? data.connections : [];
      state.personalToolsError = null;
    } catch (error) {
      state.personalToolsError = youProblem(error);
    } finally {
      state.personalToolsLoading = false;
      emit();
    }
    return state.personalTools;
  }

  return {
    state, load, lookFor, check, checkConnection, loadPersonalTools,
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** Starts a sign-in and gives the page to open. Nothing is connected until the person finishes there. */
    async connect(account, address, { requestWrites = false, googleTools = null } = {}) {
      let link = null;
      await change(`connect:${account.provider}`, async () => {
        const { connect } = await ask("change_my_profile", { action: "start", provider: account.provider, email: address.trim(), ...(requestWrites ? { requestWrites: true } : {}), ...(googleTools?.length ? { googleTools } : {}) });
        if (!connect?.id || !/^https:\/\//.test(connect.connectLink ?? "")) throw new Error("Black 4 couldn't open this sign-in. Try again.");
        state.signIn?.cancel?.();
        link = connect.connectLink;
        state.signIn = { provider: account.provider, label: account.label, id: connect.id, email: connect.email, requestWrites, link, until: now() + YOU_SIGNIN_MS };
        pending.set("you", state.signIn); follow(state.signIn);
        return null;
      }, async () => {});
      return link;
    },
    /** Looks once for a sign-in the person started earlier, on the web or before Buzz restarted. */
    finish: (account) => change(`finish:${account.provider}`, async () => {
      await ask("change_my_profile", { action: "finish", provider: account.provider, id: account.unfinished.id });
      return `${account.label} is connected.`;
    }, loadProfile),
    cancelSignIn(account) {
      const id = state.signIn?.provider === account.provider ? state.signIn.id : account.unfinished?.id;
      if (state.signIn?.provider === account.provider) endSignIn(state.signIn);
      return id ? change(`cancel:${account.provider}`, async () => { await ask("change_my_profile", { action: "cancel", provider: account.provider, id }); return null; }, loadProfile) : Promise.resolve(true);
    },
    setWrites: (account, writes) => change(`access:${account.provider}`, async () => {
      await ask("change_my_profile", { action: "access", provider: account.provider, writesEnabled: writes });
      return writes ? `${account.label} can be read and edited now.` : `${account.label} is read only now.`;
    }, loadProfile),
    disconnect: (account) => change(`disconnect:${account.provider}`, async () => {
      await ask("change_my_profile", { action: "disconnect", provider: account.provider });
      return `${account.label} is disconnected.`;
    }, loadProfile),
    cleanUp: (account) => change(`cleanup:${account.provider}`, async () => {
      await ask("change_my_profile", { action: "retry_cleanup", provider: account.provider });
      return `${account.label} is fully removed.`;
    }, loadProfile),
    setApp: (app, allow) => change(`app:${app.id}`, async () => {
      await ask("change_my_profile", { action: "app", clientId: app.id, allow });
      return allow ? `${app.name} can use your accounts.` : `${app.name} can't use your accounts any more.`;
    }, async () => { await Promise.all([loadProfile(true), loadAgents(true)]); }),
    setAppSchedule: (app, scheduled) => change(`schedule:${app.id}`, async () => {
      await ask("change_my_profile", { action: "app", clientId: app.id, allow: true, scheduled });
      return scheduled ? `${app.name} can read your accounts in your scheduled jobs.` : `${app.name} can't open your accounts in scheduled jobs any more.`;
    }, () => loadProfile(true)),
    /** The person's own answer to Google. One that allows it runs it there and then, once. */
    answerAsk: (id, choice) => change(`ask:${id}:${choice}`, async () => {
      delete state.answers[id];
      try {
        const { google } = await ask("change_my_profile", { action: "googleAsk", id, choice });
        const text = google?.message || "Done.", outcome = google?.outcome ?? "done";
        // Google can come back with one more question, which takes this one's place.
        if (outcome === "again") return text;
        answered(id, outcome);
        if (outcome === "refused") throw new Error(text);
        state.answers[id] = { tone: "done", text };
        return text;
      } catch (error) { state.answers[id] = { tone: "problem", text: youProblem(error) }; throw error; }
    }, loadProfile),
    /** The last step of a company Google sign-in: no choice starts it, each choice answers the question that is out. */
    askReading: (choice) => change(`reading:${choice ?? "start"}`, async () => {
      const out = state.reading;
      let next = null;
      try {
        const { reading } = await ask("change_my_profile", { action: "googleReading", ...(choice ? { token: out?.token, choice } : {}) });
        if (reading?.done) return reading.message || "All set.";
        const question = youQuestion(reading?.ask, true);
        if (!question || !reading.token) throw new Error("Black 4 couldn't read Google's question. Try again.");
        next = { ...question, token: reading.token, progress: typeof reading.progress === "string" ? reading.progress : "", title: `Your agents want to ${reading.ask.wants}` };
        return null;
      } finally { state.reading = next; }
    }, (force) => state.reading ? Promise.resolve() : loadProfile(force)),
    setTitle: (title, businessId) => change("title", async () => {
      await ask("change_my_profile", { action: "jobTitle", jobTitle: title.trim() || null, ...(businessId ? { businessId } : {}) });
      return "Saved.";
    }, async () => { await Promise.all([loadProfile(true), loadMe(true)]); }),
    /** Says yes to exactly the setup the person was shown; a newer one is refused and read again. */
    accept: (agent) => change(`accept:${agent.key}`, async () => {
      await ask("set_agent_binding", { agentKey: agent.key, worksFor: "person", accept: true, revision: agent.binding.revision });
      return `${agent.name} now works for you.`;
    }, loadAgents),
    stop: (agent) => change(`stop:${agent.key}`, async () => {
      await ask("revoke_agent_binding", { agentKey: agent.key });
      return `${agent.name} is stopped.`;
    }, loadAgents),
    removeKey: (key) => change(`key:${key.id}`, async () => {
      await ask("revoke_agent_access", { linkId: key.id });
      if (key.here) keysChanged();
      return `${key.name} is no longer linked to you.`;
    }, loadKeys),
    blockAgent: (agent) => change(`block:${agent.key}`, async () => {
      await ask("revoke_agent_access", { agentKey: agent.key });
      return `${agent.name} is blocked.`;
    }, loadKeys),
    dismiss() { state.notice = null; emit(); },
  };
}
