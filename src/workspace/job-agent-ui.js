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

    if (!agent && !mayAssign && !refusal) return null;
    return h(ui.Stack, { gap: 3 }, summary, refusal, picker);
  }

  return { JobAgentControl };
}
