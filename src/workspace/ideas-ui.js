// ---- Black 4 Ideas tab: Buzz UI kit screens (34_IDEAS.md, 696 contract) ----
// Ideas live beside Jobs. Supports add, drag-to-order (plus keyboard & menu
// reorder), Start, Join another job, and Not doing. Drawn strictly with kit/buzz-ui.js.

/** @param {any} React @param {any} store @param {any} helpers */
export function ideasScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const ScheduleFields = helpers.ScheduleFields ?? null;
  const JobAgentControl = helpers.JobAgentControl ?? null;
  const back = (onClick, label = "Back") => h(ui.BackButton, { label, onClick });

  function IdeaCreateForm({ businessId, goalsData, onCancel, onDone, onUnsaved }) {
    const [name, setName] = React.useState("");
    const [why, setWhy] = React.useState("");
    const [instructions, setInstructions] = React.useState("");
    const [kind, setKind] = React.useState("project");
    const [goal, setGoal] = React.useState("");
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    const goals = Array.isArray(goalsData?.goals) ? goalsData.goals : [];
    useUnsavedText(React, onUnsaved, Boolean(name.trim() || why.trim() || instructions.trim()));

    const save = async (event) => {
      event?.preventDefault?.();
      const trimmed = name.trim();
      if (!trimmed) {
        setError("Give this idea a short name.");
        return;
      }
      if (trimmed.length > JOB_LIMITS.name) {
        setError(`Keep the name under ${JOB_LIMITS.name} characters.`);
        return;
      }
      setSaving(true);
      setError("");
      try {
        const created = await store.createIdea(businessId, {
          name: trimmed,
          why: why.trim() || null,
          instructions: instructions.trim() || null,
          goalPaths: goal ? [goal] : [],
          kind,
        });
        onDone?.(created);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save that idea."));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, { navigation: back(onCancel), hideTrailing: true });
    const footer = h(ui.DecisionBar, { status: error ? ui.ErrorLine(error) : ui.Caption("Lands at the bottom of Ideas. Nothing starts until a person says so.") },
      h(ui.Button, { key: "save", variant: "prominent", loading: saving, onClick: save }, "Add idea"),
      h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: onCancel }, "Cancel"));

    return h(ui.Subview, { header, footer },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
          h(ui.TitleBlock, { title: "New idea" }),
          h(ui.TextField, {
            label: "Idea name",
            rows: 1,
            maxLength: JOB_LIMITS.name,
            value: name,
            onChange: setName,
            autoFocus: true,
            disabled: saving,
            placeholder: "Test a win-back email for lapsed buyers",
          }),
          h(ui.TextField, {
            label: "Why it's worth exploring",
            optional: true,
            rows: 2,
            maxLength: JOB_LIMITS.why,
            value: why,
            onChange: setWhy,
            disabled: saving,
            placeholder: "Repeat orders dipped last month.",
          }),
          h(ui.TextField, {
            label: "Notes or rough instructions",
            optional: true,
            rows: 3,
            maxLength: JOB_LIMITS.instructions,
            value: instructions,
            onChange: setInstructions,
            disabled: saving,
            placeholder: "Optional. You can write or refine steps when you start it.",
          }),
          h(ui.ChoiceCards, {
            label: "If started, what kind of job is it?",
            value: kind,
            disabled: saving,
            onChange: setKind,
            options: [
              { id: "project", title: "On-demand", description: "Work on it until it's done." },
              { id: "recurring", title: "Recurring", description: "An agent repeats it on a schedule." },
            ],
          }),
          goals.length ? h(ui.Group, null,
            h(ui.Row, {
              title: "Goal",
              trailing: h(ui.Pill, {
                label: "Goal",
                value: goal,
                placeholder: "No goal",
                disabled: saving,
                onChange: setGoal,
                options: [{ id: "", label: "No goal" }, ...goals.map((entry) => ({ id: entry.path, label: entry.title || entry.path }))],
              }),
            })) : null)));
  }

  function IdeaStartForm({ businessId, idea, fullData, goalsData, onCancel, onStarted, onUnsaved }) {
    const full = fullData?.job ?? idea;
    const assigned = jobAgentState(full, businessId);
    const choice = fullData?.agentChoice ?? null;
    const pickable = Array.isArray(choice?.agents) ? choice.agents.filter((a) => a?.can === true && a.id) : [];
    const goals = Array.isArray(goalsData?.goals) ? goalsData.goals : [];

    // Lock the idea's original version & assigned agent when full detail is available so a
    // concurrent Start by someone else can't silently turn this submit into an edit of an active job.
    const openedVersionRef = React.useRef(typeof full?.version === "number" && full?.status === "idea" ? full.version : null);
    if (openedVersionRef.current === null && typeof full?.version === "number" && full?.status === "idea") {
      openedVersionRef.current = full.version;
    }
    const openedAgentRef = React.useRef(fullData?.job ? (assigned?.id ?? null) : undefined);
    const agentTouchedRef = React.useRef(false);
    const [kind, setKind] = React.useState(full?.kind === "recurring" ? "recurring" : "project");
    const [instructions, setInstructions] = React.useState(String(full?.instructions ?? ""));
    const [schedule, setSchedule] = React.useState(() => jobScheduleDraft(full?.schedule ?? null, full?.endsAt ?? null));
    const [goal, setGoal] = React.useState(Array.isArray(full?.goalPaths) && full.goalPaths[0] ? full.goalPaths[0] : "");
    const [agentId, setAgentId] = React.useState(assigned?.id ?? "");
    React.useEffect(() => {
      if (openedAgentRef.current === undefined && fullData?.job) {
        const nextAssigned = jobAgentState(fullData.job, businessId)?.id ?? null;
        openedAgentRef.current = nextAssigned;
        if ((!agentTouchedRef.current || !agentId) && nextAssigned) setAgentId(nextAssigned);
      }
    }, [fullData?.job, businessId, agentId]);
    const [asks, setAsks] = React.useState(full?.approval !== "auto");
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");

    const recurring = kind === "recurring";
    const movedAway = Boolean(full?.status && full.status !== "idea");
    useUnsavedText(React, onUnsaved, true);

    const start = async (event) => {
      event?.preventDefault?.();
      if (movedAway) {
        setError("Someone else already started or closed this idea.");
        return;
      }
      let builtSchedule = null;
      if (recurring) {
        const read = jobScheduleFrom(schedule);
        if (read.problem) {
          setError(read.problem);
          return;
        }
        builtSchedule = read.schedule;
      }
      setSaving(true);
      setError("");
      try {
        const trimmedInstructions = instructions.trim();
        const result = await store.startIdea(businessId, idea.id, {
          expectedVersion: openedVersionRef.current,
          kind,
          instructions: trimmedInstructions || null,
          schedule: recurring ? builtSchedule : null,
          endsAt: recurring && schedule.ends ? jobEndsAt(schedule.ends) : null,
          goalPaths: goal ? [goal] : [],
          agentId: choice?.mayAssign ? (agentId || null) : undefined,
          expectedAgentId: openedAgentRef.current !== undefined ? openedAgentRef.current : (assigned?.id ?? null),
          approval: recurring && helpers.access?.manage && !asks ? "auto" : "review",
        });
        onStarted?.(result?.job ?? { id: idea.id });
      } catch (err) {
        if (typeof err?.savedVersion === "number") openedVersionRef.current = err.savedVersion;
        setError(String(err?.message ?? err ?? "Black 4 couldn't start this idea."));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, { navigation: back(onCancel, "Back to idea"), hideTrailing: true });
    const footer = h(ui.DecisionBar, { status: error ? ui.ErrorLine(error) : movedAway ? ui.ErrorLine("Someone else already started or closed this idea.") : ui.Caption("Moves this idea into active Jobs.") },
      h(ui.Button, { key: "start", variant: "prominent", loading: saving, disabled: movedAway, onClick: start }, "Start job"),
      h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: onCancel }, "Cancel"));

    const existingAgentId = openedAgentRef.current ?? (assigned?.id ?? null);
    const hasExistingAgent = Boolean(existingAgentId);
    const existingAgentInPickable = hasExistingAgent && pickable.some((a) => a.id === existingAgentId);
    const agentOptions = [
      ...(!hasExistingAgent ? [{ id: "", label: "Choose later" }] : []),
      ...(hasExistingAgent && !existingAgentInPickable ? [{
        id: existingAgentId,
        label: assigned?.name || existingAgentId,
        detail: "Current agent",
      }] : []),
      ...pickable.map((a) => ({ id: a.id, label: a.name || a.id, detail: jobAgentRoleLabel(a.worksFor) })),
    ];

    return h(ui.Subview, { header, footer },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { as: "form", gap: 4, onSubmit: start },
          h(ui.TitleBlock, { title: `Start: ${idea.name}` }),
          h(ui.ChoiceCards, {
            label: "Job type",
            value: kind,
            disabled: saving,
            onChange: setKind,
            options: [
              { id: "project", title: "On-demand", description: "You and your agents work on it until it's done." },
              { id: "recurring", title: "Recurring", description: "An agent repeats it on a schedule." },
            ],
          }),
          h(ui.TextField, {
            label: recurring ? "What should the agent do each time?" : "What needs to get done?",
            optional: true,
            rows: 4,
            maxLength: JOB_LIMITS.instructions,
            value: instructions,
            onChange: setInstructions,
            disabled: saving,
            placeholder: "Leave blank to use the idea name as the starting instruction.",
          }),
          recurring && ScheduleFields ? h(ScheduleFields, { value: schedule, disabled: saving, onChange: setSchedule }) : null,
          h(ui.Group, null,
            choice?.mayAssign && (pickable.length || hasExistingAgent) ? h(ui.Row, {
              title: "Agent",
              description: hasExistingAgent
                ? "Keep this agent or pick another. To remove it, use the idea's agent picker."
                : "Who runs this job once it starts.",
              trailing: h(ui.Pill, {
                label: "Agent",
                value: agentId,
                disabled: saving,
                onChange: (next) => { agentTouchedRef.current = true; setAgentId(next); },
                options: agentOptions,
              }),
            }) : null,
            goals.length ? h(ui.Row, {
              title: "Goal",
              trailing: h(ui.Pill, {
                label: "Goal",
                value: goal,
                placeholder: "No goal",
                disabled: saving,
                onChange: setGoal,
                options: [{ id: "", label: "No goal" }, ...goals.map((entry) => ({ id: entry.path, label: entry.title || entry.path }))],
              }),
            }) : null,
            recurring && helpers.access?.manage ? h(ui.SwitchRow, {
              label: "Ask before acting",
              description: asks ? "Nothing goes out until someone approves it in Reviews." : "It acts without asking first. You can review changes in Reviews.",
              checked: asks,
              disabled: saving,
              onCheckedChange: setAsks,
            }) : null))));
  }

  function IdeaJoinPicker({ businessId, idea, goalsData, onCancel, onJoined }) {
    const openedVersionRef = React.useRef(typeof idea?.version === "number" && idea?.status === "idea" ? idea.version : null);
    if (openedVersionRef.current === null && typeof idea?.version === "number" && idea?.status === "idea") {
      openedVersionRef.current = idea.version;
    }
    const [search, setSearch] = React.useState("");
    const [busyId, setBusyId] = React.useState(null);
    const [error, setError] = React.useState("");
    const candidates = ideasJoinCandidates(goalsData, idea, search);

    const pick = async (targetJob) => {
      if (busyId) return;
      setBusyId(targetJob.id);
      setError("");
      try {
        await store.joinIdea(businessId, idea.id, targetJob.id, openedVersionRef.current);
        onJoined?.(targetJob);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't join this idea into that job."));
      } finally {
        setBusyId(null);
      }
    };

    const header = h(ui.PanelHeader, { title: "Join another job", navigation: back(onCancel, "Back to idea"), hideTrailing: true });
    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 3 },
          h(ui.ContextBox, { label: "Idea" },
            ui.Strong(idea.name),
            ui.Note("Closes this idea and links it to the job you choose.")),
          error ? ui.ErrorLine(error) : null,
          h(ui.SearchField, { width: "100%", label: "Find a job", placeholder: "Search active jobs", value: search, onChange: setSearch }),
          candidates.length
            ? h(ui.ListGroup, { label: search.trim() ? "Matching jobs" : "Active jobs" },
                ...candidates.map((target) => h(ui.SelectRow, {
                  key: target.id,
                  title: target.name,
                  subtitle: target.summary || workResultText(target) || undefined,
                  meta: busyId === target.id ? "Joining…" : undefined,
                  avatar: h(ui.GlyphTile, { glyph: workIsProject(target) ? "sparkles" : "clock", tone: workIsProject(target) ? "blue" : undefined }),
                  onOpen: busyId ? undefined : () => void pick(target),
                })))
            : h(ui.EmptyState, {
                glyph: "search",
                title: search.trim() ? "No matching jobs" : "No open jobs to join",
                description: search.trim() ? "Try another search, or start this idea as its own job." : "Start this idea as a new job instead.",
                frame: "none",
              }))));
  }

  function IdeaDetail({
    businessId,
    idea,
    rank,
    goalsData,
    compact = false,
    initialMode = null,
    onBack,
    onOpenJob,
    onRemoved,
    onUnsaved,
  }) {
    useWorkStore(React, store);
    React.useEffect(() => {
      if (businessId && idea?.id) void store.loadJob(businessId, idea.id).catch(() => {});
    }, [businessId, idea?.id]);

    const [mode, setMode] = React.useState(initialMode); // null | "start" | "join" | "dismiss"
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState("");
    const fullState = store.job(businessId, idea.id);
    const full = fullState.data?.job ?? idea;
    // Lock the version shown when dismissal confirmation is opened so a concurrent
    // Start, pause, block, or edit can never be silently overwritten with "done".
    const dismissVersionRef = React.useRef(
      initialMode === "dismiss" && typeof full?.version === "number" && full?.status === "idea" ? full.version : null,
    );
    if (mode === "dismiss" && dismissVersionRef.current === null && typeof full?.version === "number" && full?.status === "idea") {
      dismissVersionRef.current = full.version;
    }
    const openMode = (next) => {
      if (next === "dismiss") {
        dismissVersionRef.current = typeof full?.version === "number" && full?.status === "idea" ? full.version : null;
      } else {
        dismissVersionRef.current = null;
      }
      setError("");
      setMode(next);
    };
    React.useEffect(() => {
      dismissVersionRef.current = initialMode === "dismiss" && typeof idea?.version === "number" && idea?.status === "idea" ? idea.version : null;
      setMode(initialMode ?? null);
      setError("");
    }, [idea?.id, initialMode]);

    const canAct = ideasMayAct(full, businessId, helpers.access);
    const goalLabels = ideasGoalLabels(full, goalsData);
    const assigned = jobAgentState(full, businessId);
    // Ideas never show "Needs an agent": clear any `needs` cue before handing to JobAgentControl.
    const quietAgent = assigned ? { ...assigned, needs: null } : { id: null, name: null, needs: null };

    if (mode === "start") {
      return h(IdeaStartForm, {
        businessId,
        idea: full,
        fullData: fullState.data,
        goalsData,
        onUnsaved,
        onCancel: () => setMode(null),
        onStarted: (started) => {
          setMode(null);
          onOpenJob?.(started?.id ?? idea.id);
        },
      });
    }
    if (mode === "join") {
      return h(IdeaJoinPicker, {
        businessId,
        idea: full,
        goalsData,
        onCancel: () => setMode(null),
        onJoined: (targetJob) => {
          setMode(null);
          onRemoved?.({ kind: "joined", ideaName: full.name, targetJob });
        },
      });
    }

    const confirmDismiss = async () => {
      setBusy(true);
      setError("");
      try {
        await store.dismissIdea(businessId, idea.id, dismissVersionRef.current);
        dismissVersionRef.current = null;
        setMode(null);
        onRemoved?.({ kind: "dismissed", ideaName: full.name });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't close this idea."));
      } finally {
        setBusy(false);
      }
    };

    const moreMenu = canAct ? [
      { label: "Join another job…", onSelect: () => openMode("join") },
      { label: "Not doing", tone: "danger", onSelect: () => openMode("dismiss") },
    ] : [];

    const actions = canAct ? h(ui.Actions, null,
      h(ui.Button, { size: "sm", variant: "prominent", disabled: busy, onClick: () => openMode("start") }, "Start"),
      !compact ? h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => openMode("join") }, "Join another job") : null,
      moreMenu.length ? h(ui.Menu, { label: "More idea actions", items: moreMenu, variant: "ghost" }) : null) : undefined;

    const header = h(ui.PanelHeader, {
      navigation: onBack ? back(onBack) : undefined,
      actions,
    });

    const instructionsText = jobsWithoutIds(full?.instructions ?? "").trim();
    const whyText = jobsWithoutIds(full?.why ?? "").trim();
    const summaryText = jobsWithoutIds(full?.summary ?? "").trim();

    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          h(ui.TitleBlock, {
            title: full.name,
            subtitle: rank ? `#${rank} in Ideas backlog` : "Ideas backlog",
            trailing: h(ui.SignalPill, { tone: "off", label: "Idea" }),
          }),
          error ? ui.ErrorLine(error) : null,
          mode === "dismiss" ? h(ui.Notice, { title: `Not doing "${full.name}"?` },
            ui.Line("This takes the idea out of the backlog without starting it."),
            h(ui.Actions, null,
              h(ui.Button, { size: "sm", variant: "destructive", loading: busy, onClick: () => void confirmDismiss() }, "Confirm not doing"),
              h(ui.Button, { size: "sm", variant: "outline", disabled: busy, onClick: () => openMode(null) }, "Cancel"))) : null,
          whyText ? h(ui.Stack, { gap: 1 }, h(ui.SectionTitle, { title: "Why" }), ui.Paragraph(whyText)) : null,
          summaryText ? h(ui.Stack, { gap: 1 }, h(ui.SectionTitle, { title: "Summary" }), ui.Paragraph(summaryText)) : null,
          instructionsText && instructionsText !== full.name
            ? h(ui.Stack, { gap: 1 }, h(ui.SectionTitle, { title: "Notes" }), ui.Paragraph(instructionsText))
            : null,
          h(ui.Group, null,
            h(ui.Row, {
              title: "Type if started",
              trailing: ui.Strong(full.kind === "recurring" ? "Recurring" : "On-demand"),
            }),
            goalLabels.length ? h(ui.Row, {
              title: goalLabels.length === 1 ? "Goal" : "Goals",
              trailing: ui.Strong(goalLabels.join(", ")),
            }) : null),
          JobAgentControl && fullState.data?.agentChoice ? h(ui.Stack, { gap: 1 },
            h(ui.SectionTitle, { title: "Planned agent" }),
            ui.Caption("Choosing an agent here never starts the idea."),
            h(JobAgentControl, {
              agent: quietAgent,
              choice: fullState.data.agentChoice,
              onAssign: (agentId, expectedAgentId) => store.setJobAgent(businessId, idea.id, agentId, expectedAgentId),
              onRefresh: () => void store.loadJob(businessId, idea.id, { force: true }).catch(() => {}),
            })) : assigned?.name ? h(ui.Group, null,
              h(ui.Row, { title: "Planned agent", trailing: ui.Strong(assigned.name) })) : null)));
  }

  function IdeasView({
    businessId,
    goalsData = null,
    goalFilter = null,
    compact = true,
    headerActions = null,
    sectionTabs = null,
    leaveWarning = null,
    onOpenJob,
    onUnsaved,
    onClearGoalFilter,
  }) {
    useWorkStore(React, store);
    React.useEffect(() => {
      if (businessId) void store.loadIdeas(businessId).catch(() => {});
    }, [businessId]);
    useWorkRefresh(React, () => store.loadIdeas(businessId, { quiet: true }), [businessId], () => store.changed?.(businessId));

    const ideasState = store.ideas(businessId);
    const serverIdeas = React.useMemo(() => ideasList(ideasState.data), [ideasState.data]);
    const [optimistic, setOptimistic] = React.useState(null);
    React.useEffect(() => { setOptimistic(null); }, [businessId, ideasState.data]);
    const orderedIdeas = optimistic ?? serverIdeas;

    const [search, setSearch] = React.useState("");
    const [selectedId, setSelectedId] = React.useState(null);
    const [selectedMode, setSelectedMode] = React.useState(null); // null | "start" | "join" | "dismiss"
    const [creating, setCreating] = React.useState(false);
    const [drag, setDrag] = React.useState(null); // { id, over }
    const [reordering, setReordering] = React.useState(false);
    const [actionError, setActionError] = React.useState("");
    const [banner, setBanner] = React.useState(null); // { kind, ideaName, targetJob? }

    const canCreate = ideasMayManage(helpers.access);
    const canOrder = ideasMayManage(helpers.access);
    const filtered = ideasFilter(orderedIdeas, { search, goalPath: goalFilter, goalsData, businessId });
    const isFiltered = Boolean(search.trim() || goalFilter);
    const dragEnabled = canOrder && !isFiltered && !reordering && orderedIdeas.length > 1;

    const selectedIdea = selectedId ? orderedIdeas.find((item) => item.id === selectedId) ?? null : null;
    const selectedRank = selectedIdea ? orderedIdeas.findIndex((item) => item.id === selectedIdea.id) + 1 : 0;

    const commitReorder = async (movedId, beforeIdeaId) => {
      const moved = orderedIdeas.find((item) => item.id === movedId);
      if (!moved || reordering) return;
      const previous = orderedIdeas;
      setOptimistic(ideasApplyOrder(previous, movedId, beforeIdeaId));
      setReordering(true);
      setActionError("");
      try {
        await store.reorderIdea(businessId, movedId, beforeIdeaId, typeof moved.version === "number" ? moved.version : null);
      } catch (err) {
        setOptimistic(null);
        setActionError(String(err?.message ?? err ?? "Couldn't save the new order."));
      } finally {
        setReordering(false);
      }
    };

    const moveStep = (ideaId, delta) => {
      const step = ideasMoveStep(orderedIdeas, ideaId, delta);
      if (step.changed) void commitReorder(ideaId, step.beforeIdeaId);
    };

    const newIdeaButton = creating || !canCreate ? null : h(ui.Button, {
      size: "sm",
      variant: "outline",
      onClick: () => { setCreating(true); setSelectedMode(null); setBanner(null); },
    }, "New idea");

    const openIdea = (idea, mode = null) => {
      setCreating(false);
      setBanner(null);
      setSelectedId(idea.id);
      setSelectedMode(mode);
    };

    const onRemoved = (info) => {
      setSelectedId(null);
      setSelectedMode(null);
      setBanner(info);
    };

    const ideaCard = (idea, index) => {
      const rank = orderedIdeas.findIndex((item) => item.id === idea.id) + 1;
      const subtitle = ideasSubtitle(idea, goalsData, businessId);
      const goalLabels = ideasGoalLabels(idea, goalsData);
      const canAct = ideasMayAct(idea, businessId, helpers.access);
      const menuItems = [
        ...(canAct ? [{ label: "Start…", onSelect: () => openIdea(idea, "start") }] : []),
        ...(canAct ? [{ label: "Join another job…", onSelect: () => openIdea(idea, "join") }] : []),
        ...(dragEnabled && index > 0 ? [{ label: "Move up", onSelect: () => moveStep(idea.id, -1) }] : []),
        ...(dragEnabled && index < orderedIdeas.length - 1 ? [{ label: "Move down", onSelect: () => moveStep(idea.id, 1) }] : []),
        ...(dragEnabled && index > 1 ? [{ label: "Move to top", onSelect: () => moveStep(idea.id, "top") }] : []),
        ...(dragEnabled && index < orderedIdeas.length - 2 ? [{ label: "Move to bottom", onSelect: () => moveStep(idea.id, "bottom") }] : []),
        ...(canAct ? [{ label: "Not doing", tone: "danger", onSelect: () => openIdea(idea, "dismiss") }] : []),
      ];

      return h(ui.BoardCard, {
        key: idea.id,
        title: idea.name,
        eyebrow: ui.Caption(goalLabels.length ? `#${rank} · ${goalLabels[0]}` : `#${rank}`),
        summary: subtitle || undefined,
        whole: true,
        compact,
        selected: !creating && selectedId === idea.id,
        onOpen: () => openIdea(idea, null),
        trailing: [
          ...(canAct && !compact ? [h(ui.Button, { key: "start", size: "sm", variant: "outline", onClick: (e) => { e?.stopPropagation?.(); openIdea(idea, "start"); } }, "Start")] : []),
          ...(menuItems.length ? [h(ui.Menu, { key: "menu", label: `Actions for ${idea.name}`, items: menuItems, variant: "ghost" })] : []),
        ],
        ...(dragEnabled ? {
          onKeyDown: (event) => {
            if (event.target?.tagName === "INPUT" || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
            event.preventDefault();
            moveStep(idea.id, event.key === "ArrowUp" ? -1 : 1);
          },
          draggable: true,
          dropBefore: drag?.over === idea.id && drag.id !== idea.id,
          onDragStart: (event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("application/x-black4-idea", idea.id);
            setDrag({ id: idea.id, over: null });
          },
          onDragOver: (event) => {
            if (!drag) return;
            event.preventDefault();
            if (drag.over !== idea.id) setDrag({ ...drag, over: idea.id });
          },
          onDrop: (event) => {
            if (!drag) return;
            event.preventDefault();
            const target = ideasReorderTarget(orderedIdeas, drag.id, idea.id);
            setDrag(null);
            if (target.changed) void commitReorder(drag.id, target.beforeIdeaId);
          },
          onDragEnd: () => setDrag(null),
        } : {}),
      });
    };

    const bannerNode = banner ? h(ui.ContextBox, { label: banner.kind === "joined" ? "Joined" : "Closed" },
      ui.Note(banner.kind === "joined"
        ? `“${banner.ideaName}” joined ${banner.targetJob?.name ?? "that job"}.`
        : `“${banner.ideaName}” was marked Not doing.`),
      h(ui.Actions, null,
        banner.kind === "joined" && banner.targetJob?.id && onOpenJob
          ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => onOpenJob(banner.targetJob.id) }, `Open ${banner.targetJob.name}`)
          : null,
        h(ui.Button, { size: "sm", variant: "subtle", onClick: () => setBanner(null) }, "Dismiss"))) : null;

    const listControls = h(ui.Stack, { gap: 2 },
      goalFilter ? h(ui.Notice, { title: `Goal filter active` },
        h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: onClearGoalFilter }, "Show all ideas"))) : null,
      orderedIdeas.length > 4 || search
        ? h(ui.SearchField, { width: "100%", label: "Search ideas", placeholder: "Search ideas", value: search, onChange: setSearch })
        : null,
      isFiltered && orderedIdeas.length > 1
        ? ui.Caption("Clear filters to drag ideas into order.")
        : dragEnabled ? ui.Caption("Drag ideas to set priority, or use Alt+Up/Down.") : null,
      actionError ? ui.ErrorLine(actionError) : null,
      bannerNode);

    let listBody;
    if (!ideasState.data && ideasState.loading) {
      listBody = h(ui.Skeleton, { layout: "list" });
    } else if (!ideasState.data && ideasState.error) {
      listBody = h(ui.Failure, {
        message: ideasState.error,
        retry: () => void store.loadIdeas(businessId, { force: true }).catch(() => {}),
      });
    } else if (!orderedIdeas.length) {
      listBody = h(ui.EmptyState, {
        glyph: "bulb",
        title: "No ideas yet",
        description: "Put things you might want to explore later here. Nothing starts until a person says so.",
        frame: "none",
        action: canCreate ? h(ui.Button, { variant: "prominent", onClick: () => setCreating(true) }, "New idea") : undefined,
      });
    } else if (!filtered.length) {
      listBody = h(ui.EmptyState, {
        glyph: "search",
        title: "No matching ideas",
        description: "Try a different search or clear filters.",
        frame: "none",
        action: h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setSearch(""); onClearGoalFilter?.(); } }, "Clear filters"),
      });
    } else {
      listBody = h(ui.ListGroup, { label: "Backlog", count: filtered.length, spaced: true }, ...filtered.map(ideaCard));
    }

    if (compact) {
      if (creating) {
        return h(IdeaCreateForm, {
          businessId,
          goalsData,
          onUnsaved,
          onCancel: () => setCreating(false),
          onDone: (created) => {
            setCreating(false);
            if (created?.id) setSelectedId(created.id);
          },
        });
      }
      if (selectedIdea) {
        return h(IdeaDetail, {
          businessId,
          idea: selectedIdea,
          rank: selectedRank,
          goalsData,
          compact: true,
          initialMode: selectedMode,
          onBack: () => { setSelectedId(null); setSelectedMode(null); },
          onOpenJob,
          onRemoved,
          onUnsaved,
        });
      }
      return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Jobs", glyph: "clock", actions: newIdeaButton ?? headerActions }) },
        sectionTabs,
        leaveWarning,
        h(ui.PanelBody, { snug: true },
          h(ui.Stack, { gap: 3 }, listControls, listBody)));
    }

    const detailNode = (narrow) => {
      if (creating) {
        return h(IdeaCreateForm, {
          businessId,
          goalsData,
          onUnsaved,
          onCancel: () => setCreating(false),
          onDone: (created) => {
            setCreating(false);
            if (created?.id) setSelectedId(created.id);
          },
        });
      }
      if (selectedIdea) {
        return h(IdeaDetail, {
          businessId,
          idea: selectedIdea,
          rank: selectedRank,
          goalsData,
          compact: false,
          initialMode: selectedMode,
          onBack: narrow ? () => { setSelectedId(null); setSelectedMode(null); } : undefined,
          onOpenJob,
          onRemoved,
          onUnsaved,
        });
      }
      return h(ui.PanelBody, { narrow: true },
        h(ui.EmptyState, {
          glyph: "bulb",
          title: "Choose an idea",
          description: orderedIdeas.length
            ? "Start it as a job, join it into another job, drag it into priority order, or mark it Not doing."
            : "Add ideas you might want to explore later. Nothing starts until a person says so.",
          frame: "none",
          action: orderedIdeas.length || !canCreate ? undefined : h(ui.Button, { variant: "prominent", onClick: () => setCreating(true) }, "New idea"),
        }));
    };

    const split = h(ui.Split, {
      label: "Black 4 ideas",
      listHeader: orderedIdeas.length > 0 || goalFilter || actionError || banner ? listControls : undefined,
      list: listBody,
      detail: detailNode,
      showing: Boolean(creating || selectedIdea),
    });

    return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Jobs", glyph: "clock", actions: orderedIdeas.length ? newIdeaButton : headerActions }) },
      sectionTabs,
      leaveWarning,
      h(ui.PanelFrame, null, split));
  }

  return { IdeasView, IdeaDetail };
}
