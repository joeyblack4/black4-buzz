// ---- Black 4 Home: Buzz UI kit screens ---------------------------------------
// The goals index shows outcomes. Open one goal to see the jobs behind it.
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw HTML controls.

function homeScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const now = helpers.now ?? (() => Date.now());

  function useGoals(businessId) {
    useWorkStore(React, store);
    useWorkRefresh(React, () => store.loadGoals(businessId, { quiet: true }), [businessId], () => store.changed?.(businessId));
    return store.goals(businessId);
  }

  const back = (onBack, label = "All goals") => h(ui.BackButton, { label, onClick: onBack });

  // ---- New goal / edit goal ---------------------------------------------------
  function GoalForm({ businessId, goal = null, onDone, onCancel, onUnsaved }) {
    const [title, setTitle] = React.useState(goal?.title ?? "");
    const [measure, setMeasure] = React.useState(goal?.description ?? "");
    const [details, setDetails] = React.useState("");
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    useUnsavedText(React, onUnsaved, title !== (goal?.title ?? "") || measure !== (goal?.description ?? "") || Boolean(details.trim()));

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

    const header = h(ui.PanelHeader, { navigation: back(onCancel, goal ? "Back to goal" : undefined), hideTrailing: true });
    return h(ui.Subview, { header },
      h(ui.PanelBody, null,
        h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
          h(ui.TitleBlock, { title: goal ? "Change this goal" : "New goal" }),
          h(ui.TextField, { label: "What do you want to happen?", placeholder: "Grow online sales", rows: 2, maxLength: 200, value: title, onChange: setTitle, autoFocus: true, disabled: saving }),
          h(ui.TextField, { label: "How will you know it worked?", placeholder: "Online sales go from $41,000 to $51,000 a month", rows: 2, value: measure, onChange: setMeasure, disabled: saving }),
          goal
            ? null
            : h(ui.TextField, { label: "Anything else agents should know?", optional: true, placeholder: "The deadline, why it matters, what doesn't count", rows: 4, value: details, onChange: setDetails, disabled: saving }),
          error ? ui.ErrorLine(error) : null,
          h(ui.Actions, null,
            h(ui.Button, { variant: "prominent", loading: saving, onClick: save }, goal ? "Save goal" : "Add goal"),
            h(ui.Button, { variant: "outline", disabled: saving, onClick: onCancel }, "Cancel")))));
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
    const newJob = () => openTab?.("jobs", { params: { newJob: goal.path } });
    const menu = [
      { label: "Change goal", onSelect: onEdit },
      ...(goal.path && openTab ? [{ label: "Read the full goal", onSelect: () => openTab("context", { params: { path: goal.path } }) }] : []),
    ];
    const header = h(ui.PanelHeader, {
      navigation: back(onBack),
      actions: h(ui.Actions, null,
        h(ui.Button, { size: "sm", variant: "outline", onClick: newJob }, "New job"),
        h(ui.Menu, { label: "More goal actions", variant: "ghost", items: menu })),
    });
    return h(ui.Subview, { header },
      h(ui.PanelBody, { narrow: true },
        h(ui.StatusHeader, { mark: h(ui.GlyphTile, { glyph: "radar", tone: "green" }), title: goal.title || goal.path }),
        goal.description ? ui.Paragraph(goal.description)
          : h(ui.Actions, null, h(ui.Button, { size: "text", variant: "link", onClick: onEdit }, "Say how you'll know it worked")),
        jobs.length > 1 ? h(ui.SignalSummary, { label: "How its jobs are going", items: jobsStanding(jobs) }) : null,
        jobs.length
          ? h(ui.Stack, { gap: 2 },
              h(ui.ListGroup, { label: "Jobs working on it" }, ...shown.map((job) => jobRow(job, (picked) => openTab?.("jobs", { params: { job: picked.id, from: goal.id || goal.path } })))),
              shown.length < jobs.length
                ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "ghost", onClick: () => setShowAllJobs(true) }, `Show all ${jobs.length}`)) : null)
          : h(ui.EmptyState, { glyph: "clock", title: "Nothing is working on this yet", description: "Start a job and an agent can help you get there.", frame: "none",
              action: h(ui.Button, { variant: "prominent", onClick: newJob }, "New job") })));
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
    if (view?.kind === "new") {
      return h(GoalForm, { businessId, onUnsaved: setEditing, onCancel: () => setView(null),
        onDone: (saved) => setView({ kind: "goal", ref: saved.path }) });
    }
    if (view?.kind === "edit" && goal) {
      return h(GoalForm, { businessId, goal, onUnsaved: setEditing, onCancel: () => setView({ kind: "goal", ref: goal.id }), onDone: () => setView({ kind: "goal", ref: goal.id }) });
    }
    if (view?.kind === "goal" && goal) {
      return h(GoalDetail, {
        businessId, goal, openTab, openExternal,
        onBack: () => setView(null),
        onEdit: () => setView({ kind: "edit", ref: goal.id }),
      });
    }

    const goals = Array.isArray(data?.goals) ? data.goals : [];
    const newGoal = h(ui.Button, { variant: "outline", size: "sm", onClick: () => setView({ kind: "new" }) }, "New goal");
    const body = h(ui.PanelBody, null,
      state.error ? h(ui.Failure, { message: state.error, retry: () => void store.loadGoals(businessId, { force: true }).catch(() => {}) }) : null,
      goals.length
        ? h(ui.CardGrid, { label: "Goals", min: "16rem", fit: true },
            ...goals.map((entry) => {
              const look = goalLook(entry);
              return h(ui.StatusCard, {
                key: entry.id || entry.path,
                mark: h(ui.GlyphTile, { glyph: "radar", tone: entry.jobs?.length ? "green" : undefined }),
                title: entry.title || entry.path,
                detail: entry.description || undefined,
                status: h(ui.SignalPill, { tone: look.tone }, look.label),
                split: look.split.some((item) => item.count) ? look.split : undefined,
                onOpen: () => setView({ kind: "goal", ref: entry.id || entry.path }),
              });
            }))
        : h(ui.Stack, { gap: 4 },
            h(ui.EmptyState, {
              glyph: "radar",
              title: "What are you working toward?",
              description: "Write it down once. Every agent reads your goals before it starts work.",
              frame: "none",
              action: h(ui.Button, { variant: "prominent", onClick: () => setView({ kind: "new" }) }, "Add a goal"),
            }),
            openTab
              ? h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Get set up in Buzz", subtitle: "Everything your team and agents need lives right here." }),
                  h(ui.ListGroup, null,
                    h(ui.SelectRow, {
                      avatar: h(ui.GlyphTile, { glyph: "key", tone: "blue" }),
                      title: "Connect your tools",
                      subtitle: "Link your store, ads, email, or CRM so agents work with real data.",
                      onOpen: () => openTab("tools", { params: { view: "add" } }),
                    }),
                    h(ui.SelectRow, {
                      avatar: h(ui.GlyphTile, { glyph: "bulb" }),
                      title: "Add business context",
                      subtitle: "Upload company docs or connect SharePoint so agents know how you operate.",
                      onOpen: () => openTab("context"),
                    }),
                    h(ui.SelectRow, {
                      avatar: h(ui.GlyphTile, { glyph: "user" }),
                      title: "Set up your profile and agents",
                      subtitle: "Connect personal accounts, link Buzz keys, and check your local or cloud agents.",
                      onOpen: () => openTab("you"),
                    })))
              : null),
);
    return h(ui.Subview, { header: h(ui.PanelHeader, { title: "Goals", glyph: "radar", actions: goals.length ? newGoal : null }) }, body);
  }

  return { HomeView, GoalForm, GoalDetail };
}
