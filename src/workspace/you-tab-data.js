// ---- Black 4 You: the person's own records, and the few changes they make here ----
// These belong to the person, not to a business, so one copy serves every business they open.

/** `email` is who is signed in. `keysChanged` tells the rest of Core that a linked key was removed. */
function youTabStore(call, { email = null, keysChanged = () => {} } = {}) {
  let revision = 0;
  const listeners = new Set(), inflight = new Map();
  const state = { me: null, meError: null, keys: null, keysError: null, agents: null, agentsError: null,
    // Reading these lets Buzz use them, so nothing asks until the person does.
    accounts: null, accountsError: null, accountsLoading: false, busy: null, notice: null };
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const ask = async (name, args = {}) => panelUnwrap(await call(name, args));
  /** One read at a time of each kind. A read forced by a change waits for an older one, whose answer may predate it. */
  const read = async (kind, force, run) => {
    const running = inflight.get(kind);
    if (running && !force) return running;
    if (state[kind] && !force) return undefined;
    const job = (async () => {
      await running?.catch(() => {});
      try { state[kind] = await run(); state[`${kind}Error`] = null; }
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
  const load = ({ force = false } = {}) => Promise.all([loadMe(force), loadKeys(force), loadAgents(force)]);

  /** One change at a time. Whatever happens, the screen then shows what Black 4 has now. */
  const change = async (key, run, reload) => {
    if (state.busy) return false;
    state.busy = key; state.notice = null; emit();
    try { state.notice = { tone: "done", text: await run() }; return true; }
    catch (error) { state.notice = { tone: "problem", text: youProblem(error) }; return false; }
    finally { await reload(true).catch(() => {}); state.busy = null; emit(); }
  };

  return {
    state, load,
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async loadAccounts() {
      state.accountsLoading = true; emit();
      try { await read("accounts", true, async () => list((await ask("list_personal_connections"))?.connections, "your accounts")); }
      finally { state.accountsLoading = false; emit(); }
    },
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
