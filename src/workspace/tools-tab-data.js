// ---- Black 4 Tools: a business's connections and the sign-ins under way ------
// Every read and change is Platform Control's, under the signed-in person. A sign-in opens in the
// browser; this asks Platform Control until it is done, and never sees a credential.

const TOOLS_POLL_MS = 4000, TOOLS_PROVIDER_DOWN_MS = 15_000, TOOLS_SIGNIN_MS = 30 * 60_000;

/** `pending` outlives this store: Buzz makes a new one whenever the sign-in or community refreshes, often while
 * the person is away in their browser finishing one of these. */
function toolsTabStore(call, { pending = new Map(), toolKey = null, onPeopleChange = (_businessId) => {}, now = () => Date.now(), wait = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); } } = {}) {
  let revision = 0, stopped = false, attemptSeq = 0;
  const listeners = new Set(), businesses = new Map(), age = screenAge(now);
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) {
      businesses.set(businessId, { connections: null, adAccess: [], loading: false, error: null, google: null, googleError: null,
        adNetworks: new Map(), catalog: null, catalogMeta: null, catalogError: null, people: null, peopleError: null,
        toolCosts: null, toolCostsError: null, verifications: new Map(), keyForms: new Map(), settings: new Map(), drafts: new Map(), signIn: null, busy: null, notice: null });
    }
    return businesses.get(businessId);
  };
  const ask = async (name, args) => panelUnwrap(await call(name, args));
  const inflight = new Map();
  /** One read at a time of each kind. A read forced by a change waits for an older one, whose answer may predate it. */
  const once = async (key, force, read) => {
    const running = inflight.get(key);
    if (running && !force) return running;
    const job = (async () => { await running?.catch(() => {}); return read(); })();
    inflight.set(key, job);
    try { return await job; } finally { if (inflight.get(key) === job) inflight.delete(key); emit(); }
  };

  const loadConnections = (businessId, { force = false } = {}) => {
    const s = stateOf(businessId);
    if (s.connections && !force && age.current(`connections:${businessId}`)) return Promise.resolve();
    return once(`connections:${businessId}`, force, async () => {
      s.loading = true; emit();
      try {
        const data = await ask("get_business_connections", { businessId });
        if (!Array.isArray(data?.connections)) throw new Error("Black 4 couldn't read this business's tools.");
        s.connections = data.connections;
        s.adAccess = Array.isArray(data.adAccess) ? data.adAccess : [];
        s.error = null; age.seen(`connections:${businessId}`);
      } catch (error) { s.error = toolsProblem(error); }
      finally { s.loading = false; }
    });
  };
  /** Google, one answer per tool: whose access reads it and what is chosen. Asks Google nothing. */
  const loadGoogle = (businessId, { force = false } = {}) => {
    const s = stateOf(businessId);
    if (s.google && !force && age.current(`google:${businessId}`)) return Promise.resolve();
    return once(`google:${businessId}`, force, async () => {
      try {
        const data = await ask("check_ad_access", { businessId, network: "google-ads" });
        if (!Array.isArray(data?.google?.products)) throw new Error("Black 4 couldn't read this business's Google.");
        s.google = data; s.googleError = null; age.seen(`google:${businessId}`);
      } catch (error) { s.googleError = toolsProblem(error); }
    });
  };
  const load = (businessId, { manage = false, force = false } = {}) => {
    const s = stateOf(businessId), left = pending.get(businessId);
    if (manage && left && !s.signIn) {
      // Cancel any superseded store's timer before resuming the same attempt here.
      left.cancel?.();
      s.signIn = { ...left, businessId, checking: false, problem: null };
      pending.set(businessId, s.signIn);
      follow(businessId, s.signIn, 0);
    }
    return Promise.all([loadConnections(businessId, { force }), manage ? loadGoogle(businessId, { force }) : null]);
  };

  const loadCatalog = (businessId, { force = false } = {}) => {
    const s = stateOf(businessId);
    if (s.catalog && !force) return Promise.resolve();
    return once(`catalog:${businessId}`, force, async () => {
      s.catalogError = null; emit();
      try {
        // Scope the catalog to this business so private MCP servers for other businesses never appear.
        const data = await ask("list_integration_catalog", { businessId });
        if (!Array.isArray(data?.connectors)) throw new Error("Black 4 couldn't read the list of tools.");
        s.catalog = data.connectors;
        s.catalogMeta = { nangoReachable: data.nangoReachable !== false, error: typeof data.error === "string" && data.error.trim() ? data.error.trim() : null };
      } catch (error) { s.catalogError = toolsProblem(error); }
    });
  };
  const loadPeople = (businessId, { force = false } = {}) => {
    const s = stateOf(businessId);
    if (s.people && !force && age.current(`people:${businessId}`)) return Promise.resolve();
    return once(`people:${businessId}`, force, async () => {
      s.peopleError = null;
      try { s.people = await ask("list_customer_access", { businessId }); age.seen(`people:${businessId}`); }
      catch (error) { s.peopleError = toolsProblem(error); }
    });
  };
  /** Monthly paid-tool provider costs for this business (staff only: `get_tool_costs`). */
  const loadToolCosts = (businessId, { force = false } = {}) => {
    const s = stateOf(businessId);
    if (s.toolCosts && !force && age.current(`costs:${businessId}`)) return Promise.resolve();
    return once(`costs:${businessId}`, force, async () => {
      s.toolCostsError = null;
      try {
        const data = await ask("get_tool_costs", { businessId });
        if (!Array.isArray(data?.costs)) throw new Error("Black 4 couldn't read monthly tool costs.");
        s.toolCosts = data; age.seen(`costs:${businessId}`);
      } catch (error) { s.toolCostsError = toolsProblem(error); }
    });
  };
  /** Live or cached ad-network access check and optional account ID binding (`check_ad_access`). */
  const loadAdNetwork = (businessId, network, { check = false, accountId, customerNumber, force = false } = {}) => {
    const s = stateOf(businessId);
    const key = `ad:${businessId}:${network}`;
    const trimmedId = typeof accountId === "string" && accountId.trim() ? accountId.trim() : undefined;
    const trimmedCustomer = typeof customerNumber === "string" && customerNumber.trim() ? customerNumber.trim() : undefined;
    const isLive = Boolean(check || trimmedId);
    if (!isLive && !force && s.adNetworks.get(network)?.value && age.current(key)) return Promise.resolve();
    return once(key, isLive || force, async () => {
      const held = s.adNetworks.get(network)?.value ?? null;
      s.adNetworks.set(network, { value: held, loading: true, error: null }); emit();
      try {
        const data = await ask("check_ad_access", {
          businessId,
          network,
          ...(isLive ? { check: true } : {}),
          ...(trimmedId ? { accountId: trimmedId } : {}),
          ...(trimmedId && trimmedCustomer ? { customerNumber: trimmedCustomer } : {}),
        });
        const entry = (Array.isArray(data?.networks) ? data.networks : []).find((n) => n?.network === network) ?? data?.networks?.[0] ?? null;
        s.adNetworks.set(network, { value: entry, loading: false, error: null });
        if (network === "google-ads" && Array.isArray(data?.google?.products)) {
          s.google = data; s.googleError = null; age.seen(`google:${businessId}`);
        }
        if (entry?.lookup?.binding === "bound_now") {
          await loadConnections(businessId, { force: true });
        }
        age.seen(key);
      } catch (error) { s.adNetworks.set(network, { value: held, loading: false, error: toolsProblem(error) }); }
    });
  };

  /** What agents may do with one tool beyond reading and editing: its accounts, groups or websites. */
  const loadSettings = (businessId, connectionId, { force = false } = {}) => {
    const s = stateOf(businessId);
    const key = `settings:${businessId}:${connectionId}`;
    if (s.settings.get(connectionId)?.value && !force && age.current(key)) return Promise.resolve();
    return once(key, force, async () => {
      // What was read stays on screen while it is read again.
      const held = { value: s.settings.get(connectionId)?.value ?? null, error: null };
      s.settings.set(connectionId, held); emit();
      // A change saved meanwhile is newer than this answer.
      const keep = (next) => { const now = s.settings.get(connectionId); if (!now || now === held) s.settings.set(connectionId, next); };
      try {
        const value = await ask("get_tool_settings", { businessId, connectionId });
        if (typeof value?.canChange !== "boolean") throw new Error("Black 4 couldn't read this tool's settings.");
        keep({ value, error: null }); age.seen(key);
      } catch (error) { keep({ value: null, error: toolsProblem(error) }); }
    });
  };

  const keyId = (catalogId, connectionId) => `${catalogId}:${connectionId ?? ""}`;
  /** The form a tool's key is typed into, as Black 4 describes it. `browser` says an older Black 4 only takes it on its web page. */
  const loadKeyForm = (businessId, catalogId, connectionId, { force = false } = {}) => {
    const s = stateOf(businessId), id = keyId(catalogId, connectionId), held = s.keyForms.get(id);
    if (held?.fields && !force) return Promise.resolve();
    return once(`key:${businessId}:${id}`, force, async () => {
      s.keyForms.set(id, { fields: null, error: null, browser: false }); emit();
      try {
        const form = await toolKey(businessId, catalogId, { connectionId });
        if (!Array.isArray(form?.fields) || !form.fields.length) throw new Error("Black 4 couldn't read what this tool needs.");
        s.keyForms.set(id, { fields: form.fields, error: null, browser: false });
      } catch (error) { s.keyForms.set(id, { fields: null, error: toolsProblem(error), browser: error?.code === "unavailable" }); }
    });
  };

  /** One change at a time per business. `busy` names it, so its button shows progress and the others wait. */
  const change = async (businessId, key, run) => {
    const s = stateOf(businessId);
    if (s.busy) return { ok: false };
    s.busy = key; s.notice = null; emit();
    try { return { ok: true, value: await run(s) }; }
    catch (error) { s.notice = { tone: "problem", text: toolsProblem(error) ?? "Finish the sign-in in your browser first." }; return { ok: false, error }; }
    finally { s.busy = null; emit(); }
  };

  const ownsAttempt = (s, businessId, signIn) => Boolean(
    signIn
    && s.signIn === signIn
    && signIn.businessId === businessId
    && (!pending.has(businessId) || pending.get(businessId) === signIn),
  );
  const endSignIn = (s, signIn, notice = null) => {
    if (!ownsAttempt(s, signIn?.businessId, signIn)) return;
    signIn.cancel?.(); s.signIn = null;
    if (pending.get(signIn.businessId) === signIn) pending.delete(signIn.businessId);
    if (notice) s.notice = notice;
    emit();
  };
  const follow = (businessId, signIn, ms = TOOLS_POLL_MS) => { signIn.cancel?.(); signIn.cancel = wait(() => { void check(businessId, signIn); }, ms); };
  /** Asks once whether a sign-in finished. Only "not yet" is asked again by itself: after any other
   * answer the person sees what happened, because asking again could repeat a change already made. */
  async function check(businessId, signIn = stateOf(businessId).signIn) {
    const s = stateOf(businessId);
    if (stopped || !ownsAttempt(s, businessId, signIn) || signIn.checking) return;
    if (now() >= signIn.until) return endSignIn(s, signIn, { tone: "problem", text: `The sign-in link for ${signIn.label} expired. Connect it again to get a new one.` });
    signIn.checking = true; emit();
    try {
      const data = await ask("finalize_connection", { businessId, catalogId: signIn.catalogId, externalConnectionId: signIn.externalConnectionId,
        ...(signIn.connectionId ? { connectionId: signIn.connectionId } : {}), ...signIn.finish });
      if (!ownsAttempt(s, businessId, signIn)) return;
      const returnedBiz = typeof data?.connection?.businessId === "string" ? data.connection.businessId.trim() : "";
      if (returnedBiz && returnedBiz !== businessId) {
        throw new Error("Black 4 couldn't match this sign-in to the business you started it for. Try again.");
      }
      if (signIn.googleTool) {
        await Promise.all([loadGoogle(businessId, { force: true }), loadConnections(businessId, { force: true })]);
        if (!ownsAttempt(s, businessId, signIn)) return;
        // A person can finish on Google with an account that doesn't open this tool, or leave its box unticked.
        const works = !!s.googleError || toolsGoogleCards(s.google).some((card) => card.tool === signIn.googleTool && card.status === "active");
        return endSignIn(s, signIn, works ? { tone: "done", text: `Signed in to ${signIn.label}.` }
          : { tone: "problem", text: `That Google account doesn't open ${signIn.label}, or its box wasn't ticked. Sign in again with the account that opens it, and tick every box.` });
      }
      endSignIn(s, signIn, toolsConnectNotice(signIn, data?.connection));
      s.settings.clear();
      await loadConnections(businessId, { force: true });
    } catch (error) {
      if (!ownsAttempt(s, businessId, signIn)) return;
      const code = error?.serverCode ?? error?.code;
      if (code === "connect_session_pending") return follow(businessId, signIn);
      if (code === "provider_signin_unavailable") return follow(businessId, signIn, TOOLS_PROVIDER_DOWN_MS);
      signIn.problem = code === "offline" ? "Black 4 couldn't confirm the sign-in. Check again when you're back online." : toolsProblem(error);
      void loadConnections(businessId, { force: true });
    } finally { signIn.checking = false; emit(); }
  }
  const begin = (businessId, signIn) => {
    const s = stateOf(businessId);
    s.signIn?.cancel?.();
    const attempt = { ...signIn, businessId, attemptId: `${businessId}:${++attemptSeq}` };
    s.signIn = attempt;
    pending.set(businessId, attempt);
    follow(businessId, attempt);
    emit();
    return attempt.link;
  };
  const until = (at) => { const parsed = Date.parse(at ?? ""); return Number.isFinite(parsed) ? parsed : now() + TOOLS_SIGNIN_MS; };
  const secure = (link) => { if (!/^https:\/\//.test(link ?? "")) throw new Error("Black 4 couldn't open this sign-in. Try again."); return link; };
  const inspectDrafts = (businessId, connectionId, { force = false } = {}) => {
    const s = stateOf(businessId), held = s.drafts.get(connectionId);
    const heldMatches = Boolean(
      held?.value
      && typeof held.value.businessId === "string" && held.value.businessId.trim() === businessId
      && typeof held.value.connectionId === "string" && held.value.connectionId.trim() === connectionId,
    );
    if (heldMatches && !force) return Promise.resolve();
    return once(`drafts:${businessId}:${connectionId}`, force, async () => {
      s.drafts.set(connectionId, { value: heldMatches ? held.value : null, loading: true, error: null }); emit();
      try {
        const data = await ask("inspect_connection_drafts", { businessId, connectionId, live: true });
        const inspection = data?.inspection;
        if (!inspection || typeof inspection !== "object") {
          throw new Error("Black 4 couldn't inspect this tool's draft actions.");
        }
        const inspBiz = typeof inspection.businessId === "string" ? inspection.businessId.trim() : "";
        const inspConn = typeof inspection.connectionId === "string" ? inspection.connectionId.trim() : "";
        if (!inspBiz || !inspConn || inspBiz !== businessId || inspConn !== connectionId) {
          throw new Error("Black 4 couldn't verify which connection these actions belong to. Try again.");
        }
        s.drafts.set(connectionId, { value: inspection, loading: false, error: null });
      } catch (error) { s.drafts.set(connectionId, { value: null, loading: false, error: toolsProblem(error) }); }
    });
  };

  return {
    stateOf, load, refreshConnections: (businessId) => loadConnections(businessId, { force: true }), loadCatalog, loadPeople, loadToolCosts, loadAdNetwork, loadKeyForm, loadSettings, check,
    canTakeKeys: typeof toolKey === "function",
    keyForm: (businessId, catalogId, connectionId) => stateOf(businessId).keyForms.get(keyId(catalogId, connectionId)) ?? null,
    /** Connects a tool with what was typed. `values` is only passed on: it is in no state, notice or error here.
     * Answers { ok } or { problem }, which the form shows beside what was typed. */
    saveKey: async (businessId, { catalogId, connectionId, label, setup }, values) => {
      let problem = "Finish the other change first.";
      const result = await change(businessId, `key:${catalogId}`, async (s) => {
        let saved;
        try { saved = await toolKey(businessId, catalogId, { connectionId, values }); }
        catch (error) {
          problem = toolsKeyProblem(setup, toolsProblem(error));
          if (error?.code === "offline") void loadConnections(businessId, { force: true });
          return false;
        }
        // The next key for this tool may need a different form: its website is known now.
        for (const id of [...s.keyForms.keys()]) if (id.startsWith(`${catalogId}:`)) s.keyForms.delete(id);
        await loadConnections(businessId, { force: true });
        if (saved?.connection?.status !== "active") {
          problem = toolsKeyProblem(setup, `${label} didn't accept this, so agents can't use it yet. Check each field and save again.`);
          return false;
        }
        s.notice = { tone: "done", text: `${label} is connected.`, connectionId: saved.connection.id };
        return saved.connection.id;
      });
      return result.ok && result.value ? { ok: true, connectionId: result.value } : { ok: false, problem };
    },
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    /** Starts a provider sign-in and gives the page to open. Nothing is connected until the person finishes there. */
    connect: (businessId, { catalogId, connectionId, label, answer = null, worksAs = null, setupSpec = null }) => change(businessId, `connect:${catalogId}`, async () => {
      const multiAccount = toolsIsMultiAccount({ catalogId, setupSpec });
      const exact = connectionId && multiAccount ? { connectionId } : {};
      // A reconnect keeps the site, repository or org it already has, so it carries no answer.
      const question = answer ? toolsQuestion(catalogId) : null, said = question ? { [question.key]: answer, ...(question.ways && worksAs ? { [question.ways.key]: worksAs } : {}) } : {};
      const started = await ask("start_connection", { businessId, catalogId, ...exact, ...(question?.at === "start" ? said : {}) });
      return begin(businessId, { label, catalogId, multiAccount, ...exact, finish: question?.at === "finish" ? said : {}, externalConnectionId: started.externalConnectionId, link: secure(started.connectLink), until: until(started.expiresAt) });
    }),
    /** Signs in to one Google tool. It leaves the other tools' sign-ins as they are. */
    connectGoogle: (businessId, { tool, label }) => change(businessId, `google:${tool}`, async () => {
      const started = await ask("start_connection", { businessId, catalogId: TOOLS_GOOGLE_ID, googleServices: [tool] });
      return begin(businessId, { label, googleTool: tool, catalogId: TOOLS_GOOGLE_ID, finish: {}, externalConnectionId: started.externalConnectionId, link: secure(started.connectLink), until: until(started.expiresAt) });
    }),
    cancelSignIn(businessId) { const s = stateOf(businessId); if (s.signIn) endSignIn(s, s.signIn); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    verify: (businessId, connection) => change(businessId, `verify:${connection.id}`, async (s) => {
      const result = await ask("verify_connection", { businessId, connectionId: connection.id });
      if (result && typeof result === "object") {
        s.verifications.set(connection.id, {
          verifiedAt: result.verifiedAt ?? null,
          status: result.status ?? null,
          detail: result.detail ?? null,
          grantedScopes: Array.isArray(result.grantedScopes) ? result.grantedScopes : null,
          scopeStatus: result.scopeStatus ?? null,
          personStep: result.personStep ?? null,
          next: result.next ?? null,
        });
      }
      // A check is also what finds new accounts and lets an ad account spend.
      await Promise.all([loadConnections(businessId, { force: true }), s.settings.has(connection.id) ? loadSettings(businessId, connection.id, { force: true }) : null]);
      const name = toolsName(connection.displayName), missing = result?.scopeStatus && result.scopeStatus.status !== "complete";
      s.notice = result?.status === "active" && !missing ? { tone: "done", text: `${name} is working.` }
        : { tone: "problem", text: missing ? `${name} works, but it's missing some permissions. Reconnect it to grant them.` : result?.detail || `${name} needs to be reconnected.` };
    }),
    setAccess: (businessId, connection, { reads, writes, draftsWithoutReview, toolsWithoutReview, expectedUpdatedAt }) => change(businessId, `access:${connection.id}`, async (s) => {
      const stamp = expectedUpdatedAt ?? connection.access?.updatedAt;
      try {
        await ask("set_connection_access", { businessId, connectionId: connection.id, reads, writes,
          ...(typeof draftsWithoutReview === "boolean" ? { draftsWithoutReview } : {}),
          ...(Array.isArray(toolsWithoutReview) ? { toolsWithoutReview } : {}),
          ...(stamp ? { expectedUpdatedAt: stamp } : {}) });
      } finally {
        await Promise.all([
          loadConnections(businessId, { force: true }),
          s.drafts.has(connection.id) ? inspectDrafts(businessId, connection.id, { force: true }) : null,
        ]);
      }
    }),
    /** Reloads both the connection access record and its draft inspection so revisions stay aligned. */
    refreshDraftPermissions: (businessId, connectionId) => Promise.all([
      loadConnections(businessId, { force: true }),
      inspectDrafts(businessId, connectionId, { force: true }),
    ]),
    /** Toggles one switchable MCP tool's "Runs without a Review" permission, matching Web BusinessAccessControl.
     * Requires matching nonempty revisions for the same business and connection and fails closed on missing fields,
     * mismatched revisions, non-switchable tools, or disabled account-level switches. */
    setDirectTool: (businessId, connection, { toolName, enabled, inspection: passedInspection, expectedUpdatedAt } = {}) => change(businessId, `direct:${connection?.id ?? "unknown"}:${toolName ?? ""}`, async (s) => {
      const connId = typeof connection?.id === "string" ? connection.id.trim() : "";
      const name = typeof toolName === "string" ? toolName.trim() : "";
      const liveConnection = connId && Array.isArray(s.connections)
        ? s.connections.find((candidate) => candidate.id === connId) ?? null
        : null;
      const staleCallerConnection = Boolean(
        liveConnection
        && connection?.access?.updatedAt
        && liveConnection.access?.updatedAt
        && connection.access.updatedAt !== liveConnection.access.updatedAt,
      );
      const effectiveConnection = liveConnection ?? connection;
      const effectiveInspection = passedInspection ?? (connId ? s.drafts.get(connId)?.value ?? null : null);
      const check = staleCallerConnection
        ? { ok: false, code: "revision_mismatch", reason: "Permissions changed since this list loaded. Refreshed the latest settings.", shouldRefresh: true, access: null }
        : toolsDirectToolAccess(businessId, effectiveConnection, effectiveInspection);
      const callerStampMismatch = Boolean(
        check.ok
        && expectedUpdatedAt !== undefined
        && String(expectedUpdatedAt ?? "").trim() !== check.access.updatedAt,
      );
      const switchable = check.ok ? toolsSwitchableActions(effectiveInspection) : [];
      const isSwitchable = Boolean(name && typeof enabled === "boolean" && switchable.some((item) => item.name === name));
      if (!check.ok || callerStampMismatch || !isSwitchable) {
        const message = callerStampMismatch
          ? "Permissions changed since this list loaded. Refreshed the latest settings."
          : !check.ok
            ? check.reason
            : "This tool action can't be switched directly here.";
        if ((check.shouldRefresh || callerStampMismatch) && connId) {
          await Promise.all([
            loadConnections(businessId, { force: true }),
            inspectDrafts(businessId, connId, { force: true }),
          ]);
        }
        throw new Error(message);
      }
      const nextTools = toolsNextDirectTools(check.access.toolsWithoutReview, name, enabled);
      try {
        await ask("set_connection_access", {
          businessId,
          connectionId: effectiveConnection.id,
          reads: check.access.reads,
          writes: check.access.writes,
          ...(typeof check.access.draftsWithoutReview === "boolean" ? { draftsWithoutReview: check.access.draftsWithoutReview } : {}),
          toolsWithoutReview: nextTools,
          expectedUpdatedAt: check.access.updatedAt,
        });
      } finally {
        await Promise.all([
          loadConnections(businessId, { force: true }),
          inspectDrafts(businessId, effectiveConnection.id, { force: true }),
        ]);
      }
    }),
    /** Live inspection of which actions on one connection allow native draft staging vs. require Review. */
    inspectDrafts: (...args) => inspectDrafts(...args),
    /** Saves one kind of setting: { social }, { websites } or { gitlabGroups }. What comes back is what is true now. */
    saveSettings: async (businessId, connection, settings, part = "") => {
      let problem = "Finish the other change first.";
      const result = await change(businessId, `settings:${connection.id}:${part}`, async (s) => {
        try {
          const value = await ask("save_tool_settings", { businessId, connectionId: connection.id, ...settings });
          if (typeof value?.canChange !== "boolean") throw new Error("Black 4 didn't confirm this change.");
          s.settings.set(connection.id, { value, error: null });
          return true;
        } catch (error) {
          problem = toolsProblem(error);
          // Refused, or never heard back: either way show what Black 4 has now, not what was clicked.
          await loadSettings(businessId, connection.id, { force: true });
          return false;
        }
      });
      // Said beside the setting, which can be far below where the screen's own messages are.
      return result.ok && result.value ? { ok: true } : { ok: false, problem };
    },
    /** Grants or updates one named selected-tool team's access level for a connected tool. */
    setTeamToolAccess: (businessId, group, connectionId, levelId) => change(businessId, `team-tool:${group.groupId}:${connectionId}`, async (s) => {
      const next = companySetLevel({
        all: false,
        allowed: Array.isArray(group.allowed) ? group.allowed : [],
        readOnly: Array.isArray(group.readOnly) ? group.readOnly : [],
        warehouseOnly: Array.isArray(group.warehouseOnly) ? group.warehouseOnly : [],
      }, connectionId, levelId);
      try {
        await ask("set_access_group", {
          businessId,
          groupId: group.groupId,
          name: group.name,
          all: false,
          allowed: next.allowed,
          readOnly: next.readOnly,
          warehouseOnly: next.warehouseOnly,
          members: Array.isArray(group.members) ? group.members : [],
          ...(Array.isArray(group.labels) ? { labels: group.labels } : {}),
        });
      } finally {
        await loadPeople(businessId, { force: true });
        try { await onPeopleChange(businessId); } catch {}
      }
      s.notice = { tone: "done", text: `Updated ${group.name}'s access.` };
    }),
    disconnect: (businessId, connection) => change(businessId, `disconnect:${connection.id}`, async (s) => {
      try { await ask("disable_connection", { businessId, connectionId: connection.id }); }
      finally { await loadConnections(businessId, { force: true }); }
      s.notice = { tone: "done", text: `${toolsName(connection.displayName)} is disconnected. Agents can't use it.` };
    }),
    dispose() { stopped = true; for (const s of businesses.values()) s.signIn?.cancel?.(); listeners.clear(); },
  };
}
