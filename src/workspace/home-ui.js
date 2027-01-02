// ---- Black 4 Home: Buzz UI kit screens ---------------------------------------
// The goals index shows outcomes. Open one goal to see the jobs behind it.
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw HTML controls.

function homeScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const now = helpers.now ?? (() => Date.now());
  const can = helpers.canOpen ?? (() => true);
  const canEditGoals = helpers.canEditGoals !== false;
  const canCreateJobs = helpers.canCreateJobs !== false;

  function useGoals(businessId) {
    useWorkStore(React, store);
    useWorkRefresh(React, () => store.loadGoals(businessId, { quiet: true }), [businessId], () => store.changed?.(businessId));
    return store.goals(businessId);
  }

  const back = (onBack, label = "All goals") => h(ui.BackButton, { label, onClick: onBack });

  // ---- New goal / edit goal ---------------------------------------------------
  function GoalForm({ businessId, goal = null, onDone, onCancel, onUnsaved, openTab }) {
    const initialTitle = String(goal?.title ?? "").trim();
    const initialMeasure = workGoalMore(goal) || initialTitle;
    const [title, setTitle] = React.useState(initialTitle);
    const [measure, setMeasure] = React.useState(goal ? initialMeasure : "");
    const [details, setDetails] = React.useState("");
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    const dirty = goal
      ? (title !== initialTitle || measure !== initialMeasure || details.trim().length > 0)
      : (title.trim().length > 0 || measure.trim().length > 0 || details.trim().length > 0);
    useUnsavedText(React, onUnsaved, dirty);

    const save = async (event) => {
      event?.preventDefault?.();
      if (saving) return;
      const cleanTitle = title.trim();
      const cleanMeasure = (measure.trim() || cleanTitle);
      if (!cleanTitle) { setError("Write the goal first, like Grow online sales to $51,000 a month."); return; }
      if (cleanTitle.length > 200) { setError("Keep the goal title under 200 characters."); return; }
      if (cleanMeasure.length > 500) { setError("Keep the measure under 500 characters. Put extra context in Details."); return; }
      setSaving(true);
      setError("");
      try {
        const cleanDetails = details.trim();
        const saved = await store.saveGoal(businessId, {
          goal: cleanTitle,
          measure: cleanMeasure,
          ...(cleanDetails ? { details: cleanDetails } : {}),
          ...(goal ? { path: goal.path, expectedRevision: goal.revision } : {}),
        });
        onDone?.(saved);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save the goal."));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, { navigation: back(onCancel, goal ? "Back to goal" : undefined), hideTrailing: true });
    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: true },
        h(ui.FormSheet, {
          title: goal ? "Change this goal" : "New goal",
          subtitle: "Every agent reads your goals before starting work.",
          error,
          onSubmit: save,
          actions: [
            h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: onCancel }, "Cancel"),
            h(ui.Button, { key: "save", variant: "brand", loading: saving, onClick: save }, goal ? "Save goal" : "Add goal"),
          ],
        },
        h(ui.Stack, { gap: 1 },
          ui.Caption("Goal"),
          h(ui.Input, { "aria-label": "Goal", placeholder: "Grow online sales to $51,000 a month by June", maxLength: 200, value: title, onChange: (e) => setTitle(e.target.value), autoFocus: true, disabled: saving })),
        h(ui.TextField, { label: "How you'll measure it", description: "State the concrete target or outcome so agents know what counts as progress.",
          placeholder: "Move monthly net merchandise revenue from $41,000 to $51,000 with contribution margin above 35%.", rows: 3, maxLength: 500, value: measure, onChange: setMeasure, disabled: saving }),
        goal
          ? h(ui.Disclosure, { title: "Goal document & details", summary: goal.path },
              h(ui.Stack, { gap: 2 },
                h(ui.TextField, { label: "Replace full details (optional)", description: "Leave blank to keep the existing document body unchanged.", rows: 4, maxLength: 20000, value: details, onChange: setDetails, disabled: saving }),
                goal.path && openTab ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => openTab("context", { params: { path: goal.path } }) }, "Open full document in Context")) : null))
          : h(ui.TextField, { label: "Details for agents (optional)", description: "Constraints, priorities, or context agents should respect.", placeholder: "Focus on core repeat-buyer SKUs; pause low-margin clearance spend.", rows: 4, maxLength: 20000, value: details, onChange: setDetails, disabled: saving }))));
  }

  function jobRow(job, onOpen) {
    const look = jobLook(job), isProject = workIsProject(job);
    return h(ui.SelectRow, {
      key: job.id,
      avatar: h(ui.Marked, look, h(ui.GlyphTile, { glyph: isProject ? "sparkles" : "clock", tone: isProject ? "blue" : undefined })),
      title: job.name,
      subtitle: jobsListSubtitle(job, now()),
      meta: workQuietHealth(job) ? jobsListWhen(job, now()) : h(ui.SignalPill, { tone: look.tone }, look.label),
      onOpen: () => onOpen(job),
    });
  }

  // ---- One goal ---------------------------------------------------------------
  function GoalDetail({ businessId, goal, onBack, onEdit, openTab }) {
    const [showAllJobs, setShowAllJobs] = React.useState(false);
    const SHOWN = 8;
    const jobs = workJobListGroups({ unlinkedJobs: Array.isArray(goal.jobs) ? goal.jobs : [] }).flatMap((group) => group.jobs);
    const shown = showAllJobs || jobs.length <= SHOWN + 1 ? jobs : jobs.slice(0, SHOWN);
    const activeJobs = jobs.filter((job) => !["paused", "done"].includes(job.status));
    const healthyJobs = activeJobs.filter((job) => !workNeedsAttention(job));
    const healthPct = activeJobs.length ? Math.round((healthyJobs.length / activeJobs.length) * 100) : 0;
    const updatedAgo = goal.updatedAt ? workAgo(goal.updatedAt, now()) : null;
    const maintainedLabel = goal.maintainedBy === "black4" ? "Maintained by Black 4" : goal.maintainedBy === "customer" ? "Maintained by your team" : null;
    const newJob = () => openTab?.("jobs", { params: { newJob: goal.path } });
    const menu = [
      ...(canEditGoals ? [{ label: "Change goal", onSelect: onEdit }] : []),
      ...(goal.path && openTab ? [{ label: "Read the full goal", onSelect: () => openTab("context", { params: { path: goal.path } }) }] : []),
    ];
    const header = h(ui.PanelHeader, {
      navigation: back(onBack),
      actions: canCreateJobs || menu.length ? h(ui.Actions, null,
        canCreateJobs ? h(ui.Button, { size: "sm", variant: "brand", onClick: newJob }, "New job") : null,
        menu.length ? h(ui.Menu, { label: "More goal actions", variant: "ghost", items: menu }) : null) : undefined,
    });
    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: true },
        h(ui.StatusHeader, {
          mark: h(ui.GlyphTile, { glyph: "radar", tone: jobs.length ? "blue" : undefined }),
          title: goal.title || goal.path,
          detail: [maintainedLabel, updatedAgo ? `Updated ${updatedAgo}` : null].filter(Boolean).join(" · ") || undefined,
        }),
        workGoalMore(goal) ? h(ui.TakeawayBox, { eyebrow: null }, workGoalMore(goal)) : null,
        activeJobs.length
          ? h(ui.StudioCard, { padded: true },
              h(ui.Stack, { gap: 2 },
                h(ui.ProgressBar, {
                  percent: healthPct,
                  value: `${healthyJobs.length} of ${activeJobs.length} active`,
                  label: healthyJobs.length === activeJobs.length ? "All on track" : `${activeJobs.length - healthyJobs.length} need attention`,
                  tone: healthyJobs.length === activeJobs.length ? "brand" : "warn",
                }),
                jobs.length > 1 ? h(ui.SignalSummary, { label: "How its jobs are going", items: jobsStanding(jobs) }) : null))
          : null,
        jobs.length
          ? h(ui.Stack, { gap: 2 },
              h(ui.ListGroup, { label: "Jobs working on it", count: jobs.length }, ...shown.map((job) => jobRow(job, (picked) => openTab?.("jobs", { params: { job: picked.id, from: goal.id || goal.path } })))),
              shown.length < jobs.length
                ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "ghost", onClick: () => setShowAllJobs(true) }, `Show all ${jobs.length}`)) : null)
          : h(ui.EmptyState, { glyph: "clock", title: "Nothing is working on this yet", description: "Start a job and an agent can help you get there.", frame: "none",
              action: canCreateJobs ? h(ui.Button, { variant: "brand", onClick: newJob }, "New job") : undefined }),
        h(ui.Disclosure, { title: "Goal details", summary: goal.path },
          h(ui.FactList, { items: [
            goal.path ? { label: "Document path", value: goal.path, onOpen: openTab ? () => openTab("context", { params: { path: goal.path } }) : undefined } : null,
            maintainedLabel ? { label: "Maintained by", value: goal.maintainedBy === "black4" ? "Black 4" : "Your team" } : null,
            Number.isFinite(goal.revision) ? { label: "Revision", value: `v${goal.revision}` } : null,
            updatedAgo ? { label: "Last updated", value: `${updatedAgo} (${goal.updatedAt})` } : null,
            goal.id ? { label: "Goal ID", value: goal.id } : null,
          ].filter(Boolean) }))));
  }

  // ---- Home overview ------------------------------------------------------------
  function HomeView({ businessId, business, registerCommands, params = {}, openTab, openExternal }) {
    const state = useGoals(businessId);
    const [view, setView] = React.useState(() => (params?.goal ? { kind: "goal", ref: params.goal } : null));
    const [editing, setEditing] = React.useState(false);
    React.useEffect(() => {
      if (!registerCommands) return;
      registerCommands({ editing, getParams: () => view?.ref ? { goal: view.ref } : {} });
      return () => registerCommands(null);
    }, [registerCommands, view?.ref, editing]);
    React.useEffect(() => { if (params?.goal) setView({ kind: "goal", ref: params.goal }); }, [params?.goal]);

    // A goal that isn't in the list is looked for once more before the screen says so.
    const [checked, setChecked] = React.useState(null);
    const missing = view?.kind === "goal" && state.data && !workFindGoal(state.data, view.ref) ? view.ref : null;
    React.useEffect(() => {
      if (!missing || !businessId) return undefined;
      let live = true;
      const done = () => { if (live) setChecked(missing); };
      store.loadGoals(businessId, { force: true, after: true }).then(done, done);
      return () => { live = false; };
    }, [missing, businessId]);

    if (!businessId) {
      return h(ui.PanelBody, null, h(ui.EmptyState, { glyph: "search", title: "Pick a business", description: "Choose a business at the top to see its goals and jobs.", frame: "none" }));
    }
    const data = state.data;
    if (!data && state.loading) return h(ui.PanelBody, null, h(ui.Skeleton, { layout: "list" }));
    if (!data && state.error) {
      return h(ui.PanelBody, null, h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) }));
    }

    const goal = view?.ref ? workFindGoal(data, view.ref) : null;
    const showGoals = () => setView(null);
    if (view?.kind === "goal" && !goal) {
      // A link can be newer than what is loaded: wait for the read under way before saying it's gone.
      const header = h(ui.PanelHeader, { navigation: back(showGoals) });
      return h(ui.Subview, { header }, h(ui.PanelBody, null, checked !== view.ref
        ? h(ui.Skeleton, { layout: "item" })
        : h(ui.EmptyState, { glyph: "search", title: "This goal isn't here", description: "It may have been renamed or removed, or it belongs to another business.", frame: "none",
            action: h(ui.Button, { size: "sm", variant: "outline", onClick: showGoals }, "Show all goals") })));
    }
    if (view?.kind === "new" && canEditGoals) {
      return h(GoalForm, { businessId, openTab, onUnsaved: setEditing, onCancel: () => setView(null),
        onDone: (saved) => setView({ kind: "goal", ref: saved.path }) });
    }
    if (view?.kind === "edit" && goal && canEditGoals) {
      return h(GoalForm, { businessId, goal, openTab, onUnsaved: setEditing, onCancel: () => setView({ kind: "goal", ref: goal.id }), onDone: () => setView({ kind: "goal", ref: goal.id }) });
    }
    if (view?.kind === "goal" && goal) {
      return h(GoalDetail, {
        businessId, goal, openTab, openExternal,
        onBack: () => setView(null),
        onEdit: () => setView({ kind: "edit", ref: goal.id }),
      });
    }

    const goals = Array.isArray(data?.goals) ? data.goals : [];
    const unlinkedJobs = Array.isArray(data?.unlinkedJobs) ? data.unlinkedJobs : [];
    const gaps = data?.gaps ?? {};
    const goalsWithoutJobs = Array.isArray(gaps.goalsWithoutJobs) ? gaps.goalsWithoutJobs : [];
    const jobsMissingSkills = Array.isArray(gaps.jobsMissingSkills) ? gaps.jobsMissingSkills : [];
    const jobsNotHealthy = Array.isArray(gaps.jobsNotHealthy) ? gaps.jobsNotHealthy : [];
    const gapTotal = goalsWithoutJobs.length + jobsMissingSkills.length + jobsNotHealthy.length;
    const gapParts = [
      jobsNotHealthy.length ? `${jobsNotHealthy.length} ${jobsNotHealthy.length === 1 ? "job needs attention" : "jobs need attention"}` : null,
      jobsMissingSkills.length ? `${jobsMissingSkills.length} ${jobsMissingSkills.length === 1 ? "job missing skills" : "jobs missing skills"}` : null,
      goalsWithoutJobs.length ? `${goalsWithoutJobs.length} ${goalsWithoutJobs.length === 1 ? "goal without a job" : "goals without jobs"}` : null,
    ].filter(Boolean);
    const firstGapAction = jobsNotHealthy.length && openTab
      ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => openTab("jobs", { params: { job: jobsNotHealthy[0] } }) }, "Open job")
      : jobsMissingSkills.length && openTab
        ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => openTab("jobs", { params: { job: jobsMissingSkills[0] } }) }, "Fix skills")
        : goalsWithoutJobs.length
          ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => setView({ kind: "goal", ref: goalsWithoutJobs[0] }) }, "Open goal")
          : null;
    const asOfAgo = data?.asOf ? workAgo(data.asOf, now()) : null;
    const newGoal = canEditGoals ? h(ui.Button, { variant: "brand", size: "sm", onClick: () => setView({ kind: "new" }) }, "New goal") : null;
    const body = h(ui.PanelBody, null,
      state.error ? h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) }) : null,
      data?.note ? h(ui.StudioCard, { padded: true }, h(ui.Stack, { gap: 1 }, ui.Caption("Note"), ui.Note(data.note))) : null,
      gapTotal > 0 ? h(ui.Callout, { tone: jobsNotHealthy.length ? "bad" : "attention", title: "Coverage gaps", detail: gapParts.join(" · "), action: firstGapAction }) : null,
      goals.length
        ? h(ui.CardGrid, { label: "Goals", min: "16rem", fit: true },
            ...goals.map((entry) => {
              const look = goalLook(entry);
              const entryJobs = Array.isArray(entry.jobs) ? entry.jobs : [];
              const dots = entryJobs.slice(0, 10).map((job) => {
                const jLook = jobLook(job);
                return { id: job.id, tone: jLook.tone, label: `${job.name}: ${jLook.label}` };
              });
              const footBits = [
                look.foot,
                entry.maintainedBy === "black4" ? "Black 4" : null,
                entry.updatedAt ? workAgo(entry.updatedAt, now()) : null,
              ].filter(Boolean).join(" · ");
              return h(ui.StatusCard, {
                key: entry.id || entry.path,
                mark: h(ui.GlyphTile, { glyph: "radar", tone: entryJobs.length ? "blue" : undefined }),
                title: entry.title || entry.path,
                detail: workGoalMore(entry) || undefined,
                status: look.need ? h(ui.SignalPill, { tone: "attention" }, look.label) : dots.length ? h(ui.RunDots, { label: look.foot, items: dots }) : undefined,
                foot: footBits,
                onOpen: () => setView({ kind: "goal", ref: entry.id || entry.path }),
              });
            }))
        : h(ui.Stack, { gap: 4 },
            h(ui.EmptyState, {
              glyph: "radar",
              title: "What are you working toward?",
              description: "Write it down once. Every agent reads your goals before it starts work.",
              frame: "none",
              action: canEditGoals ? h(ui.Button, { variant: "brand", onClick: () => setView({ kind: "new" }) }, "Add a goal") : undefined,
            }),
            openTab
              ? h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Get set up in Buzz", subtitle: "Everything your team and agents need lives right here." }),
                  h(ui.ListGroup, null,
                    can("tools") ? h(ui.SelectRow, {
                      avatar: h(ui.GlyphTile, { glyph: "key" }),
                      title: "Connect your tools",
                      subtitle: "Link your store, ads, email, or CRM so agents work with real data.",
                      onOpen: () => openTab("tools", { params: { view: "add" } }),
                    }) : null,
                    h(ui.SelectRow, {
                      avatar: h(ui.GlyphTile, { glyph: "bulb" }),
                      title: "Read your business context",
                      subtitle: "Ask an agent to write down how you operate. It shows up here.",
                      onOpen: () => openTab("context"),
                    }),
                    can("you") ? h(ui.SelectRow, {
                      avatar: h(ui.GlyphTile, { glyph: "user" }),
                      title: "Set up your profile and agents",
                      subtitle: "Connect personal accounts, link Buzz keys, and check your local or cloud agents.",
                      onOpen: () => openTab("you"),
                    }) : null))
              : null),
      unlinkedJobs.length
        ? h(ui.Disclosure, { title: "Jobs not linked to a goal", summary: `${unlinkedJobs.length} ${unlinkedJobs.length === 1 ? "job" : "jobs"}` },
            h(ui.Stack, { gap: 2 },
              ui.Caption("These jobs run for this business without a linked goal."),
              h(ui.ListGroup, null, ...unlinkedJobs.map((job) => jobRow(job, (picked) => openTab?.("jobs", { params: { job: picked.id } }))))))
        : null,
      asOfAgo ? ui.Caption(`Updated ${asOfAgo}`) : null);
    return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Goals", glyph: "radar", actions: goals.length ? newGoal : null }) }, body);
  }

  return { HomeView, GoalForm, GoalDetail };
}
