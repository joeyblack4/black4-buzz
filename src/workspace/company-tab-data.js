// ---- Black 4 Company: the people, who asked to join, and one change at a time ----
// Every read and change is Platform Control's, under the signed-in person.

/** `onChange(businessId)` runs after people change, for other screens that show who can do what. */
function companyTabStore(call, { onChange = () => {} } = {}) {
  let revision = 0;
  const listeners = new Set(), businesses = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) businesses.set(businessId, { access: null, error: null, requests: null, requestsError: null, bindings: null, bindingsError: null, dataAccess: null, dataError: null, personAccess: new Map(), personAccessSeq: new Map(), personAccessEpoch: 0, lastCancelledInvite: null, reading: 0, readingData: 0, busy: null, notice: null });
    return businesses.get(businessId);
  };
  const ask = async (name, args) => panelUnwrap(await call(name, args));

  /** Reads everything again. Only the newest read counts: an older one may have been answered before a change. */
  async function load(businessId) {
    const s = stateOf(businessId), read = ++s.reading;
    emit();
    const [access, asked, bound] = await Promise.allSettled([
      ask("list_customer_access", { businessId }),
      ask("list_access_requests", { businessId }),
      ask("list_agent_bindings", { businessId }),
    ]);
    if (read !== s.reading) return { accessOk: false, stale: true, access: null };
    let accessOk = false;
    if (access.status === "fulfilled" && Array.isArray(access.value?.memberships) && Array.isArray(access.value?.invitations)) {
      s.access = access.value; s.error = null; accessOk = true;
    } else {
      const offline = (access.reason?.serverCode ?? access.reason?.code) === "offline";
      s.error = access.reason && !offline ? companyProblem(access.reason) : "Black 4 couldn't read who is at this company. Try again.";
    }
    // Drop cached per-person explanations on every reload so edits never leave stale "why" rows behind.
    s.personAccess.clear();
    for (const [uid, seq] of s.personAccessSeq.entries()) s.personAccessSeq.set(uid, seq + 1);
    s.personAccessEpoch += 1;
    if (asked.status === "fulfilled" && Array.isArray(asked.value?.requests)) { s.requests = asked.value.requests; s.requestsError = null; }
    else s.requestsError = "Black 4 couldn't check who asked to join.";
    if (bound.status === "fulfilled" && Array.isArray(bound.value?.bindings)) { s.bindings = bound.value.bindings; s.bindingsError = null; }
    else s.bindingsError = null;
    emit();
    return { accessOk, stale: false, access: accessOk ? access.value : null };
  }

  /** Which data areas there are and who is limited to some. Read by the screen that changes them, and by a person's page to name the ones they're limited to. */
  async function loadDataAccess(businessId, { force = false } = {}) {
    const s = stateOf(businessId);
    if (s.dataAccess && !force) return;
    const read = ++s.readingData;
    s.dataError = null; emit();
    try { const value = await ask("get_data_access", { businessId }); if (read === s.readingData) s.dataAccess = value; }
    catch (error) { if (read === s.readingData) s.dataError = companyProblem(error) || "Black 4 couldn't read data access. Try again."; }
    emit();
  }

  /** What one person sees in Black 4 and why (`get_person_access`). Stale/mismatched answers are dropped; errors clear prior data. */
  async function loadPersonAccess(businessId, userId, { force = false } = {}) {
    if (!businessId || !userId) return;
    const s = stateOf(businessId);
    const prev = s.personAccess.get(userId);
    if (!force && (prev?.loading || prev?.data || prev?.unsupported)) return;
    const seq = (s.personAccessSeq.get(userId) ?? 0) + 1;
    s.personAccessSeq.set(userId, seq);
    s.personAccess.set(userId, { data: null, loading: true, error: null, unsupported: false });
    emit();
    try {
      const value = await ask("get_person_access", { businessId, person: userId });
      if (s.personAccessSeq.get(userId) !== seq) return;
      if (companyValidPersonAccess(value, businessId, userId)) {
        s.personAccess.set(userId, { data: value, loading: false, error: null, unsupported: false });
      } else if (!value || (typeof value === "object" && Object.keys(value).length === 0)) {
        s.personAccess.set(userId, { data: null, loading: false, error: null, unsupported: true });
      } else {
        s.personAccess.set(userId, { data: null, loading: false, error: "Black 4 returned an unexpected access answer. Try again.", unsupported: false });
      }
    } catch (error) {
      if (s.personAccessSeq.get(userId) !== seq) return;
      const code = String(error?.serverCode ?? error?.code ?? "").toLowerCase();
      const msg = String(error?.message ?? "");
      const unsupported = code === "unknown_tool" || code === "tool_not_found" || code === "method_not_found" || /unknown tool/i.test(msg);
      s.personAccess.set(userId, unsupported
        ? { data: null, loading: false, error: null, unsupported: true }
        : { data: null, loading: false, error: companyProblem(error), unsupported: false });
    }
    if (s.personAccessSeq.get(userId) === seq) emit();
  }

  /** One change at a time. However it ends, the list is read again, so the screen shows what is true. */
  async function change(businessId, key, run) {
    const s = stateOf(businessId);
    if (s.busy) return { ok: false };
    s.busy = key; s.notice = null; s.lastCancelledInvite = null; emit();
    let outcome;
    try { outcome = { ok: true, value: await run(s) }; }
    catch (error) { s.notice = { tone: "problem", text: companyProblem(error) }; outcome = { ok: false, error }; }
    const refreshed = await load(businessId);
    s.busy = null; emit();
    try { onChange(businessId); } catch {}
    return { ...outcome, refreshed };
  }

  return {
    stateOf, load, loadDataAccess, loadPersonAccess,
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dismiss(businessId) { const s = stateOf(businessId); s.notice = null; s.lastCancelledInvite = null; emit(); },
    /** Sends each invitation in turn and reports the ones that didn't go. Losing the connection stops the rest,
     * and an address that then shows as invited did go: the answer was lost, not the invitation. */
    async invite(businessId, { emails, role, tools, jobTitle = "", request = null }) {
      const failed = [], lost = [];
      const s = stateOf(businessId);
      const result = await change(businessId, "invite", async () => {
        for (const [at, email] of emails.entries()) {
          const answers = request && companyEmail(request.email) === email;
          // Someone who was invited and then asked to join gets the email again, with the role chosen now.
          const again = answers && (s.access?.invitations ?? []).some((i) => companyEmail(i.email) === email && ["pending", "expired"].includes(i.status));
          try {
            await ask("invite_customer_admin", { businessId, email, role, tools, ...(jobTitle.trim() ? { jobTitle: jobTitle.trim() } : {}),
              ...(answers ? { accessRequestId: request.id } : {}), ...(again ? { resend: true } : {}) });
          } catch (error) {
            if ((error?.serverCode ?? error?.code) === "offline") { lost.push({ email, again }); failed.push(...emails.slice(at + 1).map((left) => ({ email: left, text: "Not sent yet." }))); break; }
            failed.push({ email, text: companyProblem(error) });
          }
        }
      });
      if (!result.ok) return { ok: false, failed: [] };
      for (const { email, again } of lost) {
        // One that was already on the list proves nothing about this send.
        if (again || !s.access?.invitations.some((i) => companyEmail(i.email) === email && i.status === "pending")) failed.unshift({ email, text: "Black 4 couldn't confirm this one. Check the list before you send it again." });
      }
      const sent = emails.filter((email) => !failed.some((f) => f.email === email));
      s.notice = failed.length ? { tone: "problem", text: failed.map((f) => `${f.email}: ${f.text}`).join(" ") }
        : { tone: "done", text: sent.length === 1 ? `Invited ${sent[0]} as ${companyRole(role).a}.` : `Invited ${sent.length} people as ${companyRoleName(role)}s.` };
      emit();
      return { ok: !failed.length, failed };
    },
    resend: (businessId, invitation) => change(businessId, `resend:${invitation.id}`, async (s) => {
      await ask("invite_customer_admin", { businessId, email: invitation.email, resend: true });
      s.notice = { tone: "done", text: `Sent ${invitation.email} their invitation again.` };
    }),
    cancelInvitation: (businessId, invitation) => change(businessId, `cancel:${invitation.id}`, async (s) => {
      await ask("revoke_customer_access", { businessId, invitationId: invitation.id });
      s.lastCancelledInvite = { email: invitation.email, role: invitation.role, tools: invitation.tools, jobTitle: invitation.jobTitle };
      s.notice = { tone: "done", text: `Cancelled ${invitation.email}'s invitation. Their link no longer works.` };
    }),
    undoCancelInvitation: (businessId) => {
      const saved = stateOf(businessId).lastCancelledInvite;
      if (!saved) return Promise.resolve({ ok: false });
      return change(businessId, "undo-cancel", async (s) => {
        await ask("invite_customer_admin", {
          businessId,
          email: saved.email,
          role: saved.role,
          ...(saved.tools ? { tools: saved.tools } : {}),
          ...(saved.jobTitle ? { jobTitle: saved.jobTitle } : {}),
        });
        s.notice = { tone: "done", text: `Sent ${saved.email} a fresh invitation.` };
      });
    },
    decline: (businessId, request) => change(businessId, `decline:${request.id}`, async (s) => {
      await ask("decline_access_request", { businessId, requestId: request.id });
      s.notice = { tone: "done", text: `Declined ${request.email}'s request.` };
    }),
    setRole: (businessId, person, role) => change(businessId, `role:${person.id}`, async (s) => {
      await ask("set_customer_role", { businessId, membershipId: person.id, role });
      s.notice = { tone: "done", text: `${person.name} is now ${companyRole(role).a}.` };
    }),
    setOwnStaffMapAccess: (businessId, email, access) => change(businessId, "staff-map", async (s) => {
      const member = s.access?.staff?.find(p => companyEmail(p.email) === email);
      if (!email || !member?.moneyMapAccess || !["off", "view", "edit"].includes(access)) throw new Error("This access change is unavailable.");
      const saved = await ask("set_money_map_access", { businessId, email, access });
      if (saved?.businessId !== businessId || companyEmail(saved.email) !== email || saved.access !== access) throw new Error("Could not confirm access.");
      s.notice = { tone: "done", text: "Your Business Map access has changed." };
    }),
    setMoneyMapAccess: (businessId, person, moneyMapAccess) => change(businessId, `money-map:${person.id}`, async (s) => {
      if (!person.editable || !person.moneyMapAccess || !["off", "view", "edit"].includes(moneyMapAccess) ||
          (moneyMapAccess === "edit" && person.role === "business-viewer")) throw new Error("This access change is unavailable.");
      await ask("set_customer_role", { businessId, membershipId: person.id, moneyMapAccess });
      s.notice = { tone: "done", text: `Business Map access updated for ${person.name}.` };
    }),
    setBuildAgents: (businessId, person, buildAgents) => change(businessId, `build-agents:${person.id}`, async (s) => {
      await ask("set_customer_role", { businessId, membershipId: person.id, buildAgents });
      s.notice = { tone: "done", text: buildAgents ? `${person.name} can now build cloud agents.` : `${person.name} can no longer build cloud agents.` };
    }),
    setAgentTools: (businessId, agent, tools) => change(businessId, `agent-tools:${agent.agentKey}`, async (s) => {
      const cap = tools?.all
        ? { all: true }
        : { all: false, allowed: Array.isArray(tools?.allowed) ? tools.allowed : [], readOnly: Array.isArray(tools?.readOnly) ? tools.readOnly : [] };
      await ask("set_agent_binding", {
        agentKey: agent.agentKey,
        worksFor: agent.worksFor,
        businessId,
        ...(agent.worksFor === "person" && agent.principalEmail ? { personEmail: agent.principalEmail } : {}),
        ...(agent.label ? { label: agent.label } : {}),
        tools: cap,
      });
      s.notice = { tone: "done", text: `Saved tools for ${agent.label}.` };
    }),
    unseatAgent: (businessId, agent) => change(businessId, `unseat:${agent.agentKey}`, async (s) => {
      await ask("unseat_agent", { businessId, agentKey: agent.agentKey });
      s.notice = { tone: "done", text: `Removed ${agent.label}'s seat.` };
    }),
    setJobTitle: (businessId, person, title) => change(businessId, `title:${person.id}`, async (s) => {
      await ask("set_customer_role", { businessId, membershipId: person.id, jobTitle: title.trim() || null });
      s.notice = { tone: "done", text: title.trim() ? `${person.name} is now listed as ${title.trim()}.` : `${person.name}'s job title is cleared.` };
    }),
    /** Tools go as the whole choice, data areas with them or alone, and never with a role: Platform Control takes them that way. */
    setAccess: (businessId, person, { tools, dataAccess }) => change(businessId, `access:${person.id}`, async (s) => {
      try { await ask("set_customer_role", { businessId, membershipId: person.id, ...(tools ? { tools } : {}), ...(dataAccess ? { dataAccess } : {}) }); }
      finally { if (dataAccess) await loadDataAccess(businessId, { force: true }); }
      s.notice = { tone: "done", text: `Saved what ${person.you ? "you" : person.name} can use.` };
    }),
    /** Creates, updates or removes a team (set_access_group), optionally clearing converted direct grants, and refreshes both people and data access. */
    saveTeam: async (businessId, input) => {
      let created = false;
      const clearFailed = [];
      const result = await change(businessId, input.remove ? `remove-team:${input.groupId}` : `team:${input.groupId ?? "new"}`, async (s) => {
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
        try {
          await ask("set_access_group", args);
          if (!input.remove && !input.groupId) created = true;
          const toClear = !input.remove && !input.groupId && Array.isArray(input.clearDirectMembers) ? input.clearDirectMembers : [];
          if (toClear.length) {
            const seen = new Set();
            const targets = (s.access?.memberships ?? []).filter((m) =>
              m?.id && m.workosUserId && toClear.includes(m.workosUserId)
              && !companyIsAgentMembership(m)
              && m.status !== "inactive" && m.status !== "removal_pending"
              && !seen.has(m.id) && seen.add(m.id));
            for (const member of targets) {
              try {
                await ask("set_customer_role", {
                  businessId,
                  membershipId: member.id,
                  tools: { all: false, allowed: [], readOnly: [], warehouseOnly: [] },
                });
              } catch (error) {
                clearFailed.push({ label: member.name?.trim() || member.email || member.id, text: companyProblem(error) });
              }
            }
          }
        } finally {
          if (input.dataAccess || input.remove) await loadDataAccess(businessId, { force: true });
        }
        if (clearFailed.length) {
          const who = clearFailed.map((f) => f.label).join(", ");
          s.notice = { tone: "problem", text: `Team created, but couldn't clear direct tool grants for ${who}. Clear them from their Tools screen.` };
        } else {
          s.notice = { tone: "done", text: input.remove ? "Team removed." : input.groupId ? "Team updated." : "Team created." };
        }
      });
      return clearFailed.length ? { ...result, ok: false, created, clearFailed } : { ...result, created };
    },
    async remove(businessId, person) {
      const rawTargets = Array.isArray(person.memberships) && person.memberships.length
        ? person.memberships.filter((m) => m?.id && m.status !== "inactive" && m.status !== "removal_pending")
        : Array.isArray(person.memberIds) && person.memberIds.length
          ? person.memberIds.map((id) => ({ id, email: person.email }))
          : [{ id: person.id, email: person.email }];
      const targets = rawTargets.length ? rawTargets : [{ id: person.id, email: person.email }];
      const revoked = [], failed = [], jobs = new Set();
      const s = stateOf(businessId);
      const result = await change(businessId, `remove:${person.id}`, async () => {
        if (targets.length === 1) {
          const done = await ask("revoke_customer_access", { businessId, membershipId: targets[0].id });
          revoked.push(targets[0]);
          for (const job of done?.offboarding?.jobsTheyOwn ?? []) if (job?.name) jobs.add(job.name);
          return;
        }
        for (const [at, target] of targets.entries()) {
          try {
            const done = await ask("revoke_customer_access", { businessId, membershipId: target.id });
            revoked.push(target);
            for (const job of done?.offboarding?.jobsTheyOwn ?? []) if (job?.name) jobs.add(job.name);
          } catch (error) {
            failed.push({ ...target, text: companyProblem(error) });
            if ((error?.serverCode ?? error?.code) === "offline") {
              for (const rest of targets.slice(at + 1)) failed.push({ ...rest, text: "Not removed yet." });
              break;
            }
          }
        }
      });
      if (!result.ok) return result;
      const freshAccess = result.refreshed?.accessOk ? result.refreshed.access : null;
      if (!freshAccess) {
        const failedLabels = [...new Set(failed.map((entry) => entry.email || entry.id).filter(Boolean))];
        const reasons = [...new Set(failed.map((entry) => entry.text).filter(Boolean))];
        const suffix = reasons.length ? ` (${reasons.join(" ")})` : "";
        s.notice = {
          tone: "problem",
          text: failedLabels.length
            ? `${failedLabels.join(", ")} could not be removed${suffix}. Black 4 couldn't refresh the list to confirm whether ${person.name} still has access. Refresh to check.`
            : `Black 4 sent the removal for ${person.name}, but couldn't refresh the list to confirm whether they still have access. Refresh to check.`,
        };
        emit();
        return { ok: false, unconfirmed: true, failed };
      }
      const knownIds = new Set([
        ...(person.memberIds ?? []),
        ...(Array.isArray(person.memberships) ? person.memberships.map((m) => m?.id) : []),
        ...targets.map((entry) => entry.id),
        person.id,
      ].filter(Boolean));
      const retained = freshAccess.memberships.filter((m) =>
        m?.id && !companyIsAgentMembership(m)
        && m.status !== "inactive" && m.status !== "removal_pending"
        && ((person.personId && m.personId === person.personId) || knownIds.has(m.id)));
      if (failed.length || retained.length) {
        const retainedIds = new Set(retained.map((m) => m.id));
        const actuallyRemoved = revoked.filter((entry) => !retainedIds.has(entry.id));
        const activeRetainedLabels = [...new Set(retained.map((m) => m.email || m.id).filter(Boolean))];
        const failedActive = failed.filter((entry) => retainedIds.has(entry.id));
        const failedInactive = failed.filter((entry) => !retainedIds.has(entry.id));
        const unconfirmedLabels = [...new Set(failedInactive.map((entry) => entry.email || entry.id).filter(Boolean))];
        if (!retained.length) {
          const reasons = [...new Set(failedInactive.map((entry) => entry.text).filter(Boolean))];
          const suffix = reasons.length ? ` (${reasons.join(" ")})` : "";
          s.notice = {
            tone: "problem",
            text: `Black 4 didn't get a reply confirming removal of ${unconfirmedLabels.join(", ")}${suffix}, though ${person.name} is no longer listed as active. Refresh to verify.`,
          };
          emit();
          return { ok: false, unconfirmed: true, retained: [], failed };
        }
        const removedLabels = [...new Set(actuallyRemoved.map((entry) => entry.email || entry.id).filter(Boolean))];
        const reasons = [...new Set(failedActive.map((entry) => entry.text).filter(Boolean))];
        const verb = activeRetainedLabels.length === 1 ? "still has access" : "still have access";
        const prefix = removedLabels.length ? `Removed ${removedLabels.join(", ")}, but ` : "";
        const suffix = reasons.length ? ` (${reasons.join(" ")})` : ".";
        const unconfirmedNote = unconfirmedLabels.length ? ` Removal reply for ${unconfirmedLabels.join(", ")} was unconfirmed.` : "";
        s.notice = { tone: "problem", text: `${prefix}${activeRetainedLabels.join(", ")} ${verb}${suffix}${unconfirmedNote}` };
        emit();
        return { ok: false, retained: activeRetainedLabels, ...(unconfirmedLabels.length ? { unconfirmed: true } : {}), failed };
      }
      const owned = [...jobs];
      s.notice = { tone: "done", text: `${person.name} no longer has access.${owned.length ? ` ${owned.length === 1 ? "A job" : "Jobs"} they set up will keep running: ${owned.join(", ")}. Pause any you don't want in Jobs.` : ""}` };
      emit();
      return { ok: true };
    },
    setUp: (businessId) => change(businessId, "setup", async (s) => {
      await ask("setup_customer_access", { businessId });
      s.notice = { tone: "done", text: "Company sign-in is ready. Invite its first Admin." };
    }),
  };
}
