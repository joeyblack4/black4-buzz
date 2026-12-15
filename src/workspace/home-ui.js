// ---- Black 4 Home: Buzz UI kit screens ---------------------------------------
// The goals index shows outcomes. Open one goal to see the jobs behind it.
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw HTML controls.

function homeScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const now = helpers.now ?? (() => Date.now());

  function useGoals(businessId) {
    useWorkStore(React, store);
    React.useEffect(() => {
      if (businessId) void store.loadGoals(businessId).catch(() => {});
    }, [businessId]);
    return store.goals(businessId);
  }

  const back = (onBack, label = "Back to Home") => h(ui.IconButton, { label, glyph: "back", onClick: onBack });

  // ---- New goal / edit goal ---------------------------------------------------
  function GoalForm({ businessId, goal = null, onDone, onCancel, openTab }) {
    const [title, setTitle] = React.useState(goal?.title ?? "");
    const [measure, setMeasure] = React.useState(goal?.description ?? "");
    const [details, setDetails] = React.useState("");
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");

    const save = async (event) => {
      event?.preventDefault?.();
      if (saving) return;
      const problem = workGoalFormError({ goal: title, measure });
      if (problem) { setError(problem); return; }
      setSaving(true);
      setError("");
      try {
        const saved = await store.saveGoal(businessId, {
          goal: title,
          measure,
          ...(goal ? { path: goal.path, expectedRevision: goal.revision } : details.trim() ? { details } : {}),
        });
        onDone?.(saved);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save the goal."));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, {
      title: goal ? "Change goal" : "New goal",
      navigation: back(onCancel, "Cancel"),
    });
    return h(ui.Subview, { header },
      h(ui.PanelBody, null,
        h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
          h(ui.TextField, { label: "Goal", description: "One line, like Grow online revenue.", rows: 2, maxLength: 200, value: title, onChange: setTitle, autoFocus: true, disabled: saving }),
          h(ui.TextField, { label: "How you'd know", description: "The number that tells you it worked, like online revenue $41k to $51k a month.", rows: 3, value: measure, onChange: setMeasure, disabled: saving }),
          goal
            ? h(ui.QuietLine, { glyph: "bulb" },
                "The goal's full write-up is a Context document. ",
                openTab ? h(ui.Button, { size: "text", variant: "link", onClick: () => openTab("context", { params: { path: goal.path } }) }, "Open it in Context") : null)
            : h(ui.TextField, { label: "Why it matters", optional: true, description: "Deadline, what counts, anything an agent should know.", rows: 5, value: details, onChange: setDetails, disabled: saving }),
          error ? ui.ErrorLine(error) : null,
          h(ui.Actions, null,
            h(ui.Button, { variant: "prominent", loading: saving, onClick: save }, goal ? "Save goal" : "Add goal"),
            h(ui.Button, { variant: "outline", disabled: saving, onClick: onCancel }, "Cancel")))));
  }

  function jobRow(job, onOpen) {
    const health = workHealth(job);
    const isProject = workIsProject(job);
    const chips = [];
    if (isProject) chips.push({ label: "Project", tone: "blue" });
    if (isProject && Number(job.threadCount ?? 0) > 0) {
      chips.push({ label: `${job.threadCount} thread${job.threadCount === 1 ? "" : "s"}` });
    }
    if (workMissingSkills(job).length) chips.push({ label: "Skills off", tone: "amber", glyph: "alert" });
    return h(ui.SelectRow, {
      key: job.id,
      avatar: h(ui.GlyphTile, { glyph: isProject ? "sparkles" : "clock", tone: isProject ? "blue" : undefined }),
      title: job.name,
      subtitle: isProject ? (workBriefSummary(job, 140) || workResultText(job, now())) : workResultText(job, now()),
      meta: health.word,
      chips: chips.length ? chips : undefined,
      onOpen: () => onOpen(job),
    });
  }

  // ---- One goal ---------------------------------------------------------------
  function GoalDetail({ businessId, goal, onBack, onEdit, openTab, openExternal }) {
    const [showAllJobs, setShowAllJobs] = React.useState(false);
    const jobs = (Array.isArray(goal.jobs) ? goal.jobs : []).slice()
      .sort((a, b) => (workHealth(a).rank - workHealth(b).rank) || String(a.name).localeCompare(String(b.name)));
    const projects = jobs.filter(workIsProject);
    const recurring = jobs.filter((job) => !workIsProject(job));
    const goalRef = goal.id || goal.path;
    const openJob = (picked) => openTab?.("jobs", { params: { job: picked.id } });
    const openAllInJobs = () => openTab?.("jobs", { params: { goal: goalRef, view: "list" } });
    const VISIBLE_LIMIT = 6;
    const visibleRecurring = showAllJobs ? recurring : recurring.slice(0, VISIBLE_LIMIT);
    const hiddenRecurring = Math.max(0, recurring.length - visibleRecurring.length);
    const header = h(ui.PanelHeader, {
      title: goal.title || goal.path,
      navigation: back(onBack),
      actions: h(ui.Button, { size: "sm", variant: "subtle", onClick: onEdit }, "Edit"),
    });
    return h(ui.Subview, { header },
      h(ui.PanelBody, null,
        goal.description ? ui.Paragraph(goal.description) : ui.Line("No measure yet: say how you'd know it worked."),
        h(ui.ChipRow, null,
          h(ui.Chip, { label: `${jobs.length} job${jobs.length === 1 ? "" : "s"}`, glyph: "clock", tone: jobs.length ? "blue" : "neutral" }),
          h(ui.StatusBadge, { tone: workGoalTone(goal) }, workGoalSummary(goal))),
        h(ui.Actions, null,
          jobs.length && openTab
            ? h(ui.Button, { size: "sm", variant: "prominent", onClick: openAllInJobs }, `Open ${jobs.length} job${jobs.length === 1 ? "" : "s"} in Jobs`)
            : null,
          goal.path && openTab
            ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openTab("context", { params: { path: goal.path } }) }, "Goal doc")
            : null,
          h(ui.Button, { size: "sm", variant: jobs.length ? "outline" : "prominent", onClick: () => openTab?.("jobs", { params: { newJob: goal.path } }) }, "New job")),
        projects.length
          ? h(ui.ListGroup, {
              label: "Projects toward this goal",
              hint: "Ad-hoc, multi-thread initiatives working toward a finish line.",
              count: projects.length,
            },
              ...projects.map((job) => jobRow(job, openJob)))
          : null,
        recurring.length
          ? h(ui.ListGroup, {
              label: projects.length ? "Recurring jobs toward this goal" : "Jobs toward this goal",
              hint: "Ongoing routines that run on a schedule toward this goal.",
              count: recurring.length,
              trailing: hiddenRecurring > 0 && openTab
                ? h(ui.Button, { size: "text", variant: "link", onClick: openAllInJobs }, "See all in Jobs")
                : null,
            },
              ...visibleRecurring.map((job) => jobRow(job, openJob)),
              hiddenRecurring > 0
                ? h(ui.SelectRow, {
                    key: "show-more",
                    title: `Show ${hiddenRecurring} more job${hiddenRecurring === 1 ? "" : "s"}`,
                    subtitle: "Or open in Jobs to search and filter",
                    meta: `${recurring.length} total`,
                    quiet: true,
                    onOpen: () => setShowAllJobs(true),
                  })
                : null)
          : null,
        !jobs.length ? ui.Line("No job works toward this goal yet.") : null));
  }

  // ---- Home overview ------------------------------------------------------------
  function HomeView({ businessId, business, registerCommands, params = {}, openTab, openExternal }) {
    const state = useGoals(businessId);
    const [view, setView] = React.useState(() => (params?.goal ? { kind: "goal", ref: params.goal } : null));
    React.useEffect(() => {
      if (!registerCommands) return;
      registerCommands({ getParams: () => view?.ref ? { goal: view.ref } : {} });
      return () => registerCommands(null);
    }, [registerCommands, view?.ref]);
    React.useEffect(() => { if (params?.goal) setView({ kind: "goal", ref: params.goal }); }, [params?.goal]);

    if (!businessId) {
      return h(ui.PanelBody, null, h(ui.EmptyState, { glyph: "search", title: "Pick a business", description: "Choose a business at the top to see its goals and jobs.", frame: "none" }));
    }
    const data = state.data;
    if (!data && state.loading) return h(ui.PanelBody, null, h(ui.Skeleton, { layout: "list" }));
    if (!data && state.error) {
      return h(ui.PanelBody, null, h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) }));
    }

    const goal = view?.ref ? workFindGoal(data, view.ref) : null;
    if (view?.kind === "new") {
      return h(GoalForm, { businessId, openTab, onCancel: () => setView(null),
        onDone: (saved) => setView({ kind: "goal", ref: saved.path }) });
    }
    if (view?.kind === "edit" && goal) {
      return h(GoalForm, { businessId, goal, openTab, onCancel: () => setView({ kind: "goal", ref: goal.id }), onDone: () => setView({ kind: "goal", ref: goal.id }) });
    }
    if (view?.kind === "goal" && goal) {
      return h(GoalDetail, {
        businessId, goal, openTab, openExternal,
        onBack: () => setView(null),
        onEdit: () => setView({ kind: "edit", ref: goal.id }),
      });
    }

    const goals = Array.isArray(data?.goals) ? data.goals : [];

    return h(ui.PanelBody, null,
      state.error ? h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) }) : null,
      goals.length
        ? h(ui.ListGroup, { label: "Goals", count: goals.length },
            ...goals.map((entry) => {
              const goalJobs = Array.isArray(entry.jobs) ? entry.jobs : [];
              const attentionCount = goalJobs.filter(workNeedsAttention).length;
              const chips = goalJobs.length
                ? [
                    { label: `${goalJobs.length} job${goalJobs.length === 1 ? "" : "s"}`, glyph: "clock" },
                    ...(attentionCount > 0 ? [{ label: `${attentionCount} need${attentionCount === 1 ? "s" : ""} attention`, tone: "amber", glyph: "alert" }] : []),
                  ]
                : [];
              return h(ui.SelectRow, {
                key: entry.id || entry.path,
                avatar: h(ui.GlyphTile, { glyph: "radar", tone: workGoalTone(entry) === "ok" ? "green" : (attentionCount > 0 ? "amber" : undefined) }),
                title: entry.title || entry.path,
                subtitle: entry.description || "No measure yet",
                meta: workGoalWord(entry),
                chips: chips.length ? chips : undefined,
                onOpen: () => setView({ kind: "goal", ref: entry.id || entry.path }),
              });
            }))
        : h(ui.EmptyState, {
            glyph: "bulb",
            title: "No goals yet",
            description: "Write down what the business is trying to achieve. Agents read goals before they work.",
            frame: "none",
            action: h(ui.Button, { variant: "prominent", onClick: () => setView({ kind: "new" }) }, "Add a goal"),
          }),
      goals.length ? h(ui.Actions, null, h(ui.Button, { variant: "outline", size: "sm", onClick: () => setView({ kind: "new" }) }, "New goal")) : null);
  }

  return { HomeView, GoalForm, GoalDetail };
}
