// ---- Black 4 Jobs: the form a person edits or copies a job with ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

/** `helpers`: contextStore (the files a job can read), peopleStore (who can review), access ({ staff, manage, email }). */
function jobEditScreens(React, store, helpers = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const context = helpers.contextStore ?? null, people = helpers.peopleStore ?? null, access = helpers.access ?? null;

  function useStore(other) {
    const [, tick] = React.useState(0);
    React.useEffect(() => other?.subscribe?.(() => tick((n) => n + 1)), []);
  }

  /** When a job runs: set times on chosen days, every so often, or only when asked. `said: false`: the screen says it back itself. */
  function ScheduleFields({ value, onChange, disabled, said = true }) {
    const set = (change) => onChange({ ...value, ...change });
    const own = jobOwnZone(), read = jobScheduleFrom(value);
    const zones = [...new Set([own, value.zone, ...JOB_ZONES])];
    const every = [...new Set([...JOB_EVERY, value.every])].sort((a, b) => a - b);
    const toggle = (day) => set({ days: value.days.includes(day) ? value.days.filter((other) => other !== day) : [...value.days, day].sort() });
    return h(ui.Stack, { gap: 4 },
      h(ui.SegmentedField, { label: "When it runs", value: value.way, disabled, onChange: (way) => set({ way }),
        items: [{ value: "times", label: "Set times" }, { value: "every", label: "Every so often" }, { value: "none", label: "When asked" }] }),
      value.way === "times" ? h(ui.TextField, { label: "Times", rows: 1, value: value.times, disabled, onChange: (times) => set({ times }), placeholder: "9:00 AM, 4:30 PM", description: "Put a comma between times." }) : null,
      value.way === "times" ? h(ui.ChipRow, null, ...JOB_DAY_NAMES.map((name, day) =>
        h(ui.Button, { key: name, size: "sm", variant: value.days.includes(day) ? "prominent" : "outline", disabled, "aria-label": name, "aria-pressed": value.days.includes(day), onClick: () => toggle(day) }, name.slice(0, 3)))) : null,
      value.way === "none" ? null : h(ui.Group, null,
        value.way === "every"
          ? h(ui.Row, { title: "How often", trailing: h(ui.Pill, { label: "How often", value: String(value.every), disabled, onChange: (id) => set({ every: Number(id) }), options: every.map((minutes) => ({ id: String(minutes), label: jobEveryWords(minutes) })) }) })
          : h(ui.Row, { title: "Time zone", trailing: h(ui.Pill, { label: "Time zone", value: value.zone, disabled, onChange: (zone) => set({ zone }), options: zones.map((zone) => ({ id: zone, label: jobZoneName(zone), detail: zone === own ? "Yours" : undefined })) }) }),
        h(ui.Row, { title: "Last day", description: value.ends ? "It stops after this day." : "Leave empty to keep it going.",
          trailing: h(ui.Input, { type: "date", controlSize: "sm", width: "10rem", value: value.ends, disabled, "aria-label": "Last day", onChange: (event) => set({ ends: event.target.value }) }) })),
      read.problem ? ui.ErrorLine(read.problem) : said ? ui.Line(jobScheduleSaid(read.schedule)) : null);
  }

  /** The things a job names, each with a way off, and one way to add another. */
  function Picked({ subtitle, empty, items, options, addLabel, full, disabled, onAdd, onRemove }) {
    const left = options.filter((option) => !items.some((item) => item.id === option.id));
    return h(ui.Stack, { gap: 2 },
      ui.Caption(subtitle),
      items.length ? h(ui.Group, null, ...items.map((item) => h(ui.Row, { key: item.id, title: item.label, description: item.detail,
        trailing: h(ui.IconButton, { label: `Remove ${item.label}`, glyph: "x", disabled, onClick: () => onRemove(item.id) }) }))) : ui.Line(empty),
      left.length && !full ? h(ui.Actions, null, h(ui.Pill, { label: addLabel, placeholder: addLabel, value: "", disabled, options: left, onChange: onAdd })) : null);
  }

  /** `copy`: a new job that starts as this one. `done(job)` gets the saved job. */
  function JobEditor({ businessId, job, copy = false, onDone, onCancel, onUnsaved }) {
    useWorkStore(React, store);
    useStore(context);
    useStore(people);
    const [base] = React.useState(job);
    const [version, setVersion] = React.useState(job.version);
    const [draft, setDraft] = React.useState(() => copy ? jobCopyDraft(job, businessId) : jobDraft(job, businessId));
    const [typing, setTyping] = React.useState(false);
    const [saving, setSaving] = React.useState(false), [error, setError] = React.useState("");
    const set = (change) => setDraft((now) => ({ ...now, ...change }));
    const recurring = base.kind !== "project", several = !copy && (!!base.allActive || (base.businessIds ?? []).length > 1);
    const changes = copy ? null : jobChanges(base, draft, businessId), unread = recurring && !!jobScheduleFrom(draft.schedule).problem, changed = copy || unread || Object.keys(changes).length > 0;
    useUnsavedText(React, onUnsaved, changed);
    React.useEffect(() => {
      void store.loadSkills(businessId).catch(() => {});
      void context?.loadBusiness?.(businessId)?.catch?.(() => {});
      if (access?.people) void people?.loadPeople?.(businessId);
    }, [businessId]);

    const goals = Array.isArray(store.goals(businessId).data?.goals) ? store.goals(businessId).data.goals : [];
    const known = store.skills(businessId).data, skills = [...(known?.ownSkills ?? []), ...(known?.teamSkills ?? []), ...(known?.skills ?? [])];
    const off = (name) => { const skill = skills.find((entry) => entry.name === name); return skill && skill.state !== "on" ? (skill.state === "waiting" ? "Waiting for a tool" : "Off for this business") : undefined; };
    const documents = (context?.businessState?.(businessId)?.documents ?? []).filter((doc) => doc?.path && (access?.staff || !contextIsInternal(doc)));
    const fileLabel = (path) => documents.find((doc) => doc.path === path)?.title || path;
    const members = people?.stateOf?.(businessId)?.people?.memberships ?? [];
    const team = members.filter((member) => member.status === "active" && !member.agent && member.workosUserId).map((member) => ({ id: member.workosUserId, label: member.name?.trim() || member.email, detail: member.name?.trim() ? member.email : undefined }));
    const saved = base.businessAssignees?.[businessId] ?? (base.assigneeUserId ? { userId: base.assigneeUserId, name: base.assigneeName, email: base.assigneeEmail } : null);
    const reviewers = [{ id: "", label: "Nobody in particular" }, ...team,
      ...(saved?.userId && !team.some((person) => person.id === saved.userId) ? [{ id: saved.userId, label: saved.name || saved.email || "The person set now" }] : []),
      ...(team.length ? [] : [{ id: "me", label: "Me" }]), { id: "?", label: "Someone else…" }];
    const fileIds = [...new Set([...draft.files, ...draft.ownFiles])];
    const mayLetGo = !base.personal && !!(access?.staff || access?.manage), letsGo = !draft.asks && (copy || base.approval !== "auto");
    const problem = jobDraftProblem(draft, { recurring }) || (typing && !draft.reviewer.includes("@") ? "Enter the reviewer's email." : "");

    const save = async (event) => {
      event?.preventDefault?.();
      if (saving) return;
      if (problem) { setError(problem); return; }
      if (!changed) { onCancel?.(); return; }
      setSaving(true);
      setError("");
      try {
        onDone?.(copy ? await store.createJob(businessId, jobNewFields(draft, businessId, { kind: base.kind })) : await store.saveJob(businessId, base.id, version, changes));
      } catch (err) {
        if (err?.fresh) { setVersion(err.fresh.version); setError(jobConflictWords(base, err.fresh, changes, businessId)); }
        else setError(String(err?.message ?? err ?? "Black 4 couldn't save this job."));
      } finally { setSaving(false); }
    };

    // What most people never change stays closed, with what it holds on the same line.
    const names = (labels) => labels.length ? labels.join(", ") : "None", stopped = draft.skills.filter(off);
    const more = [
      { id: "goals", title: "Goals", summary: names(draft.goals.map((path) => goals.find((goal) => goal.path === path)?.title || path)),
        content: h(ui.Stack, { gap: 2 },
          goals.length ? ui.Caption("Its results count toward these.") : ui.Line("There are no goals yet."),
          goals.length ? h(ui.ListGroup, null, ...goals.map((goal) => {
            const on = draft.goals.includes(goal.path), flip = () => { if (!saving) set({ goals: on ? draft.goals.filter((path) => path !== goal.path) : [...draft.goals, goal.path] }); };
            return h(ui.SelectRow, { key: goal.path, title: goal.title || goal.path, picked: on, pickLabel: `Work toward ${goal.title || goal.path}`, onPick: flip, onOpen: flip });
          })) : null) },
      { id: "skills", title: "Skills", summary: stopped.length ? `${jobList(stopped)} ${stopped.length === 1 ? "isn't" : "aren't"} on` : names(draft.skills),
        content: h(Picked, { subtitle: "How-to guides the agent follows.", empty: "None. The agent works from the instructions alone.", addLabel: "Add a skill", disabled: saving, full: draft.skills.length >= JOB_LIMITS.skills,
          items: draft.skills.map((name) => ({ id: name, label: name, detail: off(name) })), options: [...new Map(skills.map((skill) => [skill.name, { id: skill.name, label: skill.name, detail: off(skill.name) }])).values()].sort((a, b) => a.label.localeCompare(b.label)),
          onAdd: (name) => set({ skills: [...draft.skills, name] }), onRemove: (name) => set({ skills: draft.skills.filter((other) => other !== name) }) }) },
      { id: "files", title: "Files to read", summary: names(fileIds.map(fileLabel)),
        content: h(Picked, { subtitle: "From Context, read in full on every run.", empty: "None yet.", addLabel: "Add a file", disabled: saving, full: fileIds.length >= JOB_LIMITS.files,
          items: fileIds.map((path) => ({ id: path, label: fileLabel(path), detail: fileLabel(path) === path ? undefined : path })), options: documents.map((doc) => ({ id: doc.path, label: doc.title || doc.path, detail: doc.title ? doc.path : undefined })).sort((a, b) => a.label.localeCompare(b.label)),
          onAdd: (path) => set(several ? { ownFiles: [...draft.ownFiles, path] } : { files: [...draft.files, path] }),
          onRemove: (path) => set({ files: draft.files.filter((other) => other !== path), ownFiles: draft.ownFiles.filter((other) => other !== path) }) }) },
      { id: "note", title: "Note for this business", summary: draft.note.trim().split("\n")[0] || "None",
        content: h(ui.TextField, { label: "Note", rows: 3, maxLength: JOB_LIMITS.note, value: draft.note, disabled: saving, onChange: (note) => set({ note }), description: "Anything the agent should know that isn't in the instructions." }) },
    ];
    const footer = h(ui.DecisionBar, { status: error ? ui.ErrorLine(error) : ui.Caption(copy ? jobSetupSaid(draft, { recurring }) : jobChangedSaid([...Object.keys(changes), ...(unread ? ["schedule"] : [])])) },
      h(ui.Button, { key: "save", variant: "brand", loading: saving, disabled: !changed, onClick: save }, copy ? "Create job" : letsGo ? "Save and let it act" : "Save"),
      h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: onCancel }, "Cancel"));

    return h(ui.Subview, { footer, header: h(ui.PanelHeader, { navigation: h(ui.BackButton, { label: copy ? "Back to the job" : "Back without saving", onClick: onCancel }), hideTrailing: true }) },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { as: "form", gap: "section", onSubmit: save },
          h(ui.Stack, { gap: 4 },
            h(ui.TitleBlock, { title: copy ? "Copy this job" : "Edit job", subtitle: copy ? "A new job with the same setup. Change what's different." : undefined }),
            several ? h(ui.Notice, { title: "This job runs for other businesses too" }, ui.Line("The reviewer, the note and files you add are for this business alone. Everything else changes for all of them.")) : null,
            h(ui.TextField, { label: "Name", rows: 1, maxLength: JOB_LIMITS.name, value: draft.name, disabled: saving, onChange: (name) => set({ name }) }),
            h(ui.TextField, { label: "What it delivers", optional: true, rows: 2, maxLength: JOB_LIMITS.summary, value: draft.summary, disabled: saving, onChange: (summary) => set({ summary }), placeholder: "A price list on the site that's right every Monday." }),
            h(ui.TextField, { label: "Why it exists", optional: true, rows: 2, maxLength: JOB_LIMITS.why, value: draft.why, disabled: saving, onChange: (why) => set({ why }), placeholder: "Regulars kept calling to ask about prices.", description: "So anyone who opens this job knows what led to it." }),
            h(ui.TextField, { label: recurring ? "What should the agent do each time?" : "What needs to get done?", rows: 8, maxLength: JOB_LIMITS.instructions, value: draft.instructions, disabled: saving, onChange: (instructions) => set({ instructions }) })),
          recurring
            ? h(ScheduleFields, { value: draft.schedule, disabled: saving, onChange: (schedule) => set({ schedule }) })
            : h(ui.Group, null,
                h(ui.Row, {
                  title: "Due date",
                  description: draft.due ? "Target completion date for this job." : "Optional target completion date.",
                  trailing: h(ui.Input, { type: "date", controlSize: "sm", width: "10rem", value: draft.due ?? "", disabled: saving, "aria-label": "Due date", onChange: (event) => set({ due: event.target.value }) }),
                })),
          h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Who signs off" }),
            h(ui.Group, null,
              h(ui.Row, { title: "Reviewer", description: "Its Reviews go to them first.", trailing: h(ui.Pill, { label: "Reviewer", value: typing ? "?" : draft.reviewer, disabled: saving, options: reviewers,
                onChange: (id) => { setTyping(id === "?"); set({ reviewer: id === "?" ? "" : id }); } }) }),
              typing ? h(ui.Row, { title: "Their email", trailing: h(ui.Input, { controlSize: "sm", type: "email", value: draft.reviewer, disabled: saving, placeholder: "name@company.com", "aria-label": "Reviewer's email", onChange: (event) => set({ reviewer: event.target.value.trim() }) }) }) : null,
              mayLetGo ? h(ui.SwitchRow, { label: "Ask before acting", checked: draft.asks, disabled: saving, onCheckedChange: (asks) => set({ asks }),
                description: draft.asks ? "Nothing goes out until someone approves it in Reviews." : "It makes changes by itself. You can look back at them in Reviews." }) : null),
            letsGo ? h(ui.Notice, { title: "It won't ask anyone first" }, ui.Line("Once you save, an agent running this job can publish and change things in your tools without a yes. You can turn asking back on at any time.")) : null),
          h(ui.Accordion, { label: "More about this job", items: more }))));
  }

  return { JobEditor, ScheduleFields };
}
