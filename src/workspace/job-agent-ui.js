// ---- Black 4 Jobs: "Needs an agent" and choosing another one (4e.1) ---------
// One reusable part used by today's JobDetail and ready unchanged for the new
// Jobs screen (#473). Only what the server says counts: who may assign, which
// agents can be picked, and why one can't. Drawn strictly with kit/buzz-ui.js.

/** Server-reported agent state for a job at one business. Never inferred locally. */
export function jobAgentState(job, businessId) {
  const fromMap = businessId && job?.businessAgents && typeof job.businessAgents === "object"
    ? job.businessAgents[businessId]
    : null;
  const raw = fromMap ?? job?.agent ?? null;
  if (!raw || typeof raw !== "object") return null;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : null,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : null,
    needs: typeof raw.needs === "string" && raw.needs.trim() ? raw.needs.trim() : null,
  };
}

/** True only when the server explicitly says this job "Needs an agent". */
export function jobNeedsAgent(job, businessId) {
  return jobAgentState(job, businessId)?.needs === "Needs an agent";
}

/** Plain-English label for an agent's scope in the chooser. */
export function jobAgentRoleLabel(worksFor) {
  if (worksFor === "person") return "Personal agent";
  if (worksFor === "staff") return "Black 4 agent";
  return "Team agent";
}

/** Turns a refused assign_owner result or error into one clear sentence. */
export function jobAgentAssignError(problem) {
  const code = problem?.code ?? problem?.serverCode ?? null;
  const reason = typeof problem?.reason === "string" ? problem.reason.trim()
    : typeof problem?.message === "string" ? problem.message.trim() : "";
  if (reason && !/^[a-z0-9_]+$/i.test(reason)) return reason;
  if (code === "job_agent_changed") return "Someone else just changed this job's agent. Refresh before changing it.";
  if (code === "agent_not_here") return "That agent was turned off or no longer works at this business. Choose another agent.";
  if (code === "standing_work_busy") return "Someone else is changing this job's agent right now. Try again in a moment.";
  if (code === "standing_work_personal") return "This is one person's own job: only an agent of theirs can take it.";
  if (code === "standing_work_customer_words") return "A customer wrote this job: Black 4 staff need to review it before a Black 4 agent can run it.";
  return "Couldn't change this job's agent. Refresh and try again.";
}

/** Resolve a personal job assignment to one of the viewer's own local Buzz agents. */
export function jobAgentToTell(choice, assigned, roster, viewer, origin) {
  const host = workspaceHost(origin);
  if (!host || !viewer || !choice?.mayAssign || !assigned?.id || !assigned.name || assigned.needs) return null;
  const nameKey = (name) => {
    const label = String(name ?? "").trim();
    return (/^[\x20-\x7e]*$/.test(label) ? label.replace(/ +/g, " ") : label).toLowerCase();
  };
  const named = nameKey(assigned.name);
  const choices = choice.agents?.filter((item) => item.id === assigned.id || nameKey(item.name) === named) ?? [];
  const picked = choices[0];
  if (choices.length !== 1 || picked.id !== assigned.id || picked.worksFor !== "person" || !picked.can) return null;
  const localCommunity = (agent) => workspaceHost(agent.relay) === host;
  const running = (roster?.running ?? []).filter(localCommunity);
  const agents = [...new Map([...(roster?.agents ?? []).filter(localCommunity), ...running]
    .map((agent) => [agent.key || agent.pubkey, agent])).values()];
  const matches = agents.filter((agent) => nameKey(agent.name) === named);
  const agent = matches[0];
  if (matches.length !== 1 || agent.place !== "here" || agent.owner !== viewer || !agent.pubkey || !agent.key ||
      agents.some((other) => other.pubkey === assigned.id && other.pubkey !== agent.pubkey)) return null;
  return { ...agent, running: running.some((entry) => entry.key === agent.key && entry.pubkey === agent.pubkey && entry.owner === viewer && entry.place === "here") };
}

/** The server's job summary describes the current slot and when it is due. */
export function jobAgentCanTellNow(job, now) {
  if (job?.status !== "active" || job.lastRun?.state === "running") return false;
  if (workIsProject(job)) return true;
  const slot = Date.parse(job.slotAt), next = Date.parse(job.nextSlotAt), due = Date.parse(job.dueBy);
  // When the schedule only starts counting at the next slot, dueBy is that slot plus its grace period.
  const minutes = job.schedule?.everyMinutes;
  const grace = (minutes ? Math.max(15, Math.min(minutes / 2, 60)) : 60) * 60_000;
  return job.slotCovered === false && slot <= now && now < next && due === slot + grace;
}

/** Use Buzz's normal sender for both a job thread and the fallback chat. */
export function jobAgentMessenger({ messages, here, roster, valid, originOf, openThread, now = Date.now }) {
  const sending = new Set();
  const slotOf = (job) => workIsProject(job) ? null : job.slotAt;
  const postKey = (job, id, assignment) => `tell-job-agent:${JSON.stringify([workspaceHost(here()?.origin), job.id, id, assignment, slotOf(job)])}`;
  const posted = (businessId, job, id, assignment) => messages.stateOf(businessId).posts.get(postKey(job, id, assignment));
  const agentFor = (choice, assigned) => {
    const state = here();
    return myWorkCanPost(state?.session) ? jobAgentToTell(choice, assigned, roster(), state.viewer, state.origin) : null;
  };

  function sourceThread(job, { session, origin, viewer }, agent) {
    const url = job.sourceThreadUrl ?? "";
    if (job.private || !/^buzz:\/\/(message|channel)\b/i.test(url)) return null;
    let native;
    try { native = new URL(url); } catch { return null; }
    const link = workParseBuzzLink(url) ?? (native.hostname === "channel" ? { channelId: native.searchParams.get("id"), messageId: null } : null);
    if (!link?.channelId || !/^[a-z0-9][a-z0-9._-]{0,255}$/i.test(link.channelId) ||
      workspaceHost(originOf(link.channelId)) !== workspaceHost(origin) ||
      (link.messageId && !/^[a-f0-9]{64}$/i.test(link.messageId))) return null;
    const source = session.channels?.get?.(link.channelId);
    if (!source || source.cached || source.metadataCached || source.metadataPending || source.archived || source.readOnly ||
      !source.viewerMembership?.joined || source.viewerMembership.pubkey !== viewer || !source.members?.includes(agent.pubkey)) return null;
    return { channelId: link.channelId, rootId: link.messageId || link.channelId, place: source.name || "the job conversation" };
  }

  function isAgentChat(channelId, { session, viewer }, agent) {
    const chat = session.channels?.get?.(channelId);
    return chat?.channelType === "dm" && chat.members?.length === 2 && chat.members.includes(viewer) && chat.members.includes(agent.pubkey);
  }

  async function askAgent({ businessId, job, id, assignment, latest, retry = false }) {
    const state = here(), key = postKey(job, id, assignment);
    if (!state || !assignment || !valid() || !myWorkCanPost(state.session) || sending.has(key)) return;
    const prior = posted(businessId, job, id, assignment);
    if (retry ? prior?.state !== "failed" : prior) return;
    const read = () => {
      const current = here();
      if (!valid() || current?.session !== state.session || current?.viewer !== state.viewer || current?.origin !== state.origin) return null;
      const latestAssignment = latest();
      const { job: fresh, choice, assigned } = latestAssignment;
      if (latestAssignment.assignment !== assignment || assigned?.id !== id || !fresh ||
        slotOf(fresh) !== slotOf(job) || !jobAgentCanTellNow(fresh, now())) return null;
      const agent = agentFor(choice, assigned);
      return agent?.running ? { job: fresh, agent } : null;
    };
    const seen = read();
    if (!seen) throw new Error("The job or agent changed. Check the assignment before sending.");
    sending.add(key);
    try {
      const { agent } = seen, { session, origin } = state;
      const source = sourceThread(seen.job, state, agent);
      const channelId = prior?.thread.channelId ?? source?.channelId ??
        await session.directMessages?.open?.([agent.pubkey], AbortSignal.timeout(15_000));
      const rootId = prior?.thread.rootId ?? source?.rootId ?? channelId;
      if (!channelId || (!source && !isAgentChat(channelId, state, agent))) {
        throw new Error("Buzz couldn't confirm a chat with only you and this agent.");
      }
      const checked = () => {
        const current = read();
        if (current?.agent.key !== agent.key) return null;
        const target = sourceThread(current.job, state, current.agent);
        if (target ? target.channelId !== channelId || target.rootId !== rootId
          : channelId !== rootId || !isAgentChat(channelId, state, current.agent)) return null;
        return current.job;
      };
      const fresh = checked();
      if (!fresh || (prior && (!prior.people.includes(agent.pubkey) || prior.thread.communityOrigin !== origin))) {
        throw new Error("The job or conversation changed. Check the assignment before sending.");
      }
      const stillHere = () => checked() ? state : null;
      if (retry) {
        await messages.retryPost(businessId, key, stillHere);
        return;
      }
      const title = jobsSanitizeLine(fresh.name, 200);
      const place = source?.place ?? `chat with ${agent.name}`;
      await messages.post(businessId, [key], { kind: "tell-job-agent", thread: { communityOrigin: origin, channelId, rootId }, place,
        text: `@${agent.name} you have the job “${title}”. Please start it now.\n${workWebUrl(businessId, { jobId: job.id })}`,
        people: [agent.pubkey] }, stillHere);
    } finally { sending.delete(key); }
  }

  return { agentFor, askAgent, posted, openThread, subscribe: messages.subscribe };
}

/**
 * Reusable "Needs an agent" & agent-picker component factory.
 * Drop into today's JobDetail or the new Jobs screen (#473) unchanged:
 *   <JobAgentControl
 *     agent={{ id, name, needs }}           // from server businessAgents[businessId] or job.agent
 *     choice={{ mayAssign, agents }}         // from server agentChoice
 *     onAssign={(agentId, expectedAgentId) => Promise<{ status, code?, reason?, agent? }>}
 *     onRefresh={() => void reload()}        // optional: refreshes server state after a conflict
 *     onOpenAgent={(agentId) => void open()} // optional: opens the agent in Buzz
 *   />
 */
function jobAgentControls(React) {
  const h = React.createElement;
  const ui = buzzUi(React);

  function JobAgentControl({
    agent = null,
    choice = null,
    onAssign = null,
    onRefresh = null,
    onOpenAgent = null,
    tell = null,
    error: controlledError = null,
    onError = null,
    disabled = false,
  }) {
    // An unassigned job (expectedAgent: null) is a real starting point.
    const [pickerStart, setPickerStart] = React.useState(null);
    const open = pickerStart !== null;
    const [saving, setSaving] = React.useState(false);
    const [savingId, setSavingId] = React.useState(null);
    const [localError, setLocalError] = React.useState("");
    const [telling, setTelling] = React.useState(false);
    const [tellError, setTellError] = React.useState("");
    const activeError = typeof onError === "function" ? (controlledError || "") : localError;
    const setActiveError = (next) => {
      if (typeof onError === "function") onError(next || "");
      else setLocalError(next || "");
    };

    const currentId = agent?.id ?? null;
    const currentName = agent?.name ?? null;
    const needsAgent = agent?.needs === "Needs an agent";
    const mayAssign = Boolean(choice?.mayAssign === true && typeof onAssign === "function");
    const candidates = Array.isArray(choice?.agents) ? choice.agents : [];
    const pickable = candidates.filter((item) => item?.can === true && typeof item.id === "string" && item.id);
    const unavailable = candidates.filter((item) => item && item.can === false && typeof item.name === "string");

    const togglePicker = () => {
      setActiveError("");
      setPickerStart(open ? null : { expectedAgent: currentId });
    };
    const choose = async (nextAgentId) => {
      if (!pickerStart || !mayAssign || saving || disabled) return;
      // A quiet refresh can change the current agent while the picker is open.
      if (pickerStart.expectedAgent !== currentId) {
        setPickerStart(null);
        setActiveError(jobAgentAssignError({ code: "job_agent_changed" }));
        return;
      }
      setSaving(true);
      setSavingId(nextAgentId === null ? "__none__" : nextAgentId);
      setActiveError("");
      try {
        const res = await onAssign(nextAgentId, pickerStart.expectedAgent);
        if (res?.status === "refused") {
          if (res.code === "job_agent_changed") setPickerStart(null);
          setActiveError(jobAgentAssignError(res));
          return;
        }
        if (res?.status === "changed") setTellError("");
        setPickerStart(null);
      } catch (err) {
        setPickerStart(null);
        setActiveError(jobAgentAssignError(err));
      } finally {
        setSaving(false);
        setSavingId(null);
      }
    };

    const toggleLabel = open
      ? "Close"
      : needsAgent || !currentId
        ? "Choose an agent"
        : "Change agent";

    const summary = needsAgent
      ? h(ui.Notice, { title: "Needs an agent" },
          h(ui.Stack, { gap: 2 },
            ui.Line(mayAssign
              ? "No active agent is assigned to this job here, so it won't run until you choose one."
              : "No active agent is assigned to this job here. Ask an admin to choose one."),
            mayAssign
              ? h(ui.Actions, null,
                  h(ui.Button, {
                    size: "sm",
                    variant: open ? "outline" : "prominent",
                    disabled: disabled || saving,
                    onClick: togglePicker,
                  }, toggleLabel))
              : null))
      : h(ui.Group, null,
          h(ui.Row, {
            title: "Agent",
            description: currentName
              ? (agent?.needs ? `${currentName} · ${agent.needs}` : currentName)
              : "No agent assigned yet",
            trailing: h(ui.Actions, null,
              currentId && onOpenAgent
                ? h(ui.Button, { size: "sm", variant: "ghost", disabled: saving, onClick: () => onOpenAgent(currentId) }, "Open")
                : null,
              mayAssign
                ? h(ui.Button, {
                    size: "sm",
                    variant: "outline",
                    disabled: disabled || saving,
                    onClick: togglePicker,
                  }, toggleLabel)
                : null),
          }));

    const refusal = activeError
      ? h(ui.Notice, { title: "Couldn't change agent" },
          h(ui.Stack, { gap: 2 },
            ui.Line(activeError),
            h(ui.Actions, null,
              onRefresh
                ? h(ui.Button, {
                    size: "sm",
                    variant: "outline",
                    disabled: saving,
                    onClick: () => { setActiveError(""); onRefresh(); },
                  }, "Refresh")
                : null,
              h(ui.Button, {
                size: "sm",
                variant: "ghost",
                disabled: saving,
                onClick: () => setActiveError(""),
              }, "Dismiss"))))
      : null;

    const picker = open && mayAssign
      ? h(ui.Stack, { gap: 3 },
          pickable.length > 0
            ? h(ui.Stack, { gap: 2 },
                h(ui.SectionTitle, { title: "Available agents" }),
                h(ui.ListGroup, null,
                  ...pickable.map((item) => {
                    const isCurrent = item.id === currentId;
                    const isBusy = saving && savingId === item.id;
                    return h(ui.SelectRow, {
                      key: item.id,
                      title: item.name,
                      subtitle: isBusy ? "Assigning…" : jobAgentRoleLabel(item.worksFor),
                      status: isCurrent ? { label: "Current", tone: "good" } : undefined,
                      onOpen: saving || disabled || isCurrent ? undefined : () => void choose(item.id),
                    });
                  })))
            : h(ui.Notice, { title: "No agent can take this job right now" },
                ui.Line("Turn on or add an eligible agent for this business first.")),
          unavailable.length > 0
            ? h(ui.Stack, { gap: 2 },
                h(ui.SectionTitle, { title: "Can't take this job" }),
                // Rows nobody can press belong in the card, not in the list: its items are the rows you pick from.
                h(ui.Group, null,
                  ...unavailable.map((item) => h(ui.Row, {
                    key: item.id,
                    title: item.name,
                    description: item.why || "Can't take this job right now.",
                    trailing: ui.Caption(jobAgentRoleLabel(item.worksFor)),
                  }))))
            : null,
          h(ui.Actions, null,
            currentId
              ? h(ui.Button, {
                  size: "sm",
                  variant: "outline",
                  loading: saving && savingId === "__none__",
                  disabled: saving || disabled,
                  onClick: () => void choose(null),
                }, "Unassign agent")
              : null,
            h(ui.Button, {
              size: "sm",
              variant: "ghost",
              disabled: saving,
              onClick: () => { setActiveError(""); setPickerStart(null); },
            }, "Cancel")))
      : null;

    const recipient = tell?.recipient;
    const post = recipient ? tell.post : null;
    const tellNow = async (retry = false) => {
      setTelling(true);
      setTellError("");
      try { await tell.send(retry); }
      catch (error) { setTellError(String(error?.message ?? "Buzz couldn't send the message.")); }
      finally { setTelling(false); }
    };
    const invitation = !recipient ? null
      : post?.state === "sent" ? h(ui.Row, { title: `Sent to ${post.place}`, trailing: h(ui.Button, { size: "sm", variant: "ghost", onClick: () => tell.open(post.thread) }, "Open conversation") })
      : post?.state === "failed" ? h(ui.Row, { title: post.error,
        trailing: recipient.running && tell.due ? h(ui.Button, { size: "sm", variant: "outline", loading: telling,
          disabled: disabled || saving || telling, onClick: () => tellNow(true) }, "Try again") : null })
      : !recipient.running ? ui.Line(`${recipient.name} isn't running.`)
      : tell.due ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", loading: telling || post?.state === "sending", disabled: disabled || saving || telling || post?.state === "sending", onClick: () => tellNow() }, `Tell ${recipient.name} now`))
      : tell.repeating ? ui.Line(`${recipient.name} takes it at the next time, if this computer is on.`) : null;
    if (!agent && !mayAssign && !refusal) return null;
    return h(ui.Stack, { gap: 3 }, summary, refusal, picker, invitation, recipient && tellError ? ui.Line(tellError) : null);
  }

  return { JobAgentControl };
}
