// ---- Black 4 Company Access: groups, data areas, audit log & timezone UI ----
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.

function companyAccessScreens(React, store, { manage = false, canTimezone = false, staff = false, viewerEmail = null } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const ToolPicker = companyToolPicker(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  function GroupForm({ businessId, state, group, open, onDraft }) {
    const isNew = !group;
    const tools = companyTools(state.access) ?? [];
    const members = accessMembers(state.access);
    const labels = Array.isArray(state.access?.toolAccess?.labels) ? state.access.toolAccess.labels : [];
    const dataAccess = state.dataAccess;
    const initialPolicy = group ? accessGroupPolicy(dataAccess, group.groupId) : null;

    const [name, setName] = React.useState(group?.name ?? "");
    const [picked, setPicked] = React.useState(() => companyToolSelection(group ?? { all: false }, tools));
    const mine = companyMyLevels(state.access, viewerEmail, staff);
    const [pickedMembers, setPickedMembers] = React.useState(Array.isArray(group?.members) ? group.members : []);
    const [pickedLabels, setPickedLabels] = React.useState(Array.isArray(group?.labels) ? group.labels : []);
    const [dataMode, setDataMode] = React.useState(initialPolicy ? (initialPolicy.all ? "all" : "areas") : "inherit");
    const [pickedAreas, setPickedAreas] = React.useState(Array.isArray(initialPolicy?.areas) ? initialPolicy.areas : []);
    const [confirmDelete, setConfirmDelete] = React.useState(false);

    const busy = !!state.busy;
    const problem = accessGroupProblem({ name });
    const dirty = isNew
      ? Boolean(name.trim() || picked.all || picked.allowed.length || pickedMembers.length || pickedLabels.length)
      : true;
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);

    const toggleId = (list, setList, id) => {
      if (busy) return;
      setList(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
    };

    const save = async () => {
      if (problem) return;
      const chosen = dataMode === "inherit" ? null : dataMode === "all" ? { all: true, areas: [] } : { all: false, areas: pickedAreas };
      // Sent only when it changed: an Admin limited to some data may still rename a group they couldn't reset.
      const dataChange = dataAccess?.enabled && !companySameData(chosen, initialPolicy) ? chosen ?? { inherit: true } : undefined;
      const res = await store.saveGroup(businessId, {
        ...(group ? { groupId: group.groupId } : {}),
        name: name.trim(),
        ...picked,
        members: pickedMembers,
        ...(labels.length ? { labels: pickedLabels } : {}),
        ...(dataChange ? { dataAccess: dataChange } : {}),
      });
      if (res.ok) open({ section: "access" }, { keepNotice: true });
    };

    const remove = async () => {
      if (!group) return;
      const res = await store.saveGroup(businessId, { groupId: group.groupId, remove: true });
      if (res.ok) open({ section: "access" }, { keepNotice: true });
    };

    const ownAccess = dataAccess?.ownAccess ?? { all: true, areas: [] };
    const areaGroups = accessAreasBySource(dataAccess?.areas);
    const nothingPicked = accessNothingPicked(dataMode, pickedAreas, "this group");

    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null,
      h(ui.Group, null,
        h(ui.Row, {
          title: "Group name",
          description: "For example Sales, Marketing, or Operations.",
          trailing: h(ui.Input, { value: name, placeholder: "Sales", maxLength: 80, disabled: busy, onChange: (e) => setName(e.target.value) }),
        })),

      // Members
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Members", subtitle: "People in this group inherit its tool and data access." }),
        members.length
          ? h(ui.ListGroup, null, ...members.map((m) => h(ui.SelectRow, {
              key: m.userId,
              title: m.name,
              subtitle: m.email !== m.name ? m.email : undefined,
              picked: pickedMembers.includes(m.userId),
              pickLabel: `Include ${m.name}`,
              onPick: () => toggleId(pickedMembers, setPickedMembers, m.userId),
              onOpen: () => toggleId(pickedMembers, setPickedMembers, m.userId),
            })))
          : ui.Line("No active company members yet.")),

      // Connected tools
      h(ToolPicker, { title: "Tools this group can use", subtitle: "Added to whatever each person already has.", tools, value: picked, onChange: setPicked, disabled: busy, mine }),

      // Job labels (when present)
      labels.length
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Job labels", subtitle: "Reviews from jobs with these labels route to this group." }),
            h(ui.ListGroup, null, ...labels.map((label) => h(ui.SelectRow, {
              key: label.labelId,
              title: label.name,
              picked: pickedLabels.includes(label.labelId),
              pickLabel: `Include ${label.name}`,
              onPick: () => toggleId(pickedLabels, setPickedLabels, label.labelId),
              onOpen: () => toggleId(pickedLabels, setPickedLabels, label.labelId),
            }))))
        : null,

      // Group data access (when enabled)
      dataAccess?.enabled
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Data areas", subtitle: "Narrow which data areas this group's members and agents can read." }),
            h(ui.ChoiceCards, {
              label: "Group data areas",
              value: dataMode,
              disabled: busy,
              onChange: setDataMode,
              options: [
                { id: "inherit", title: "Company default", description: "Follow the company's default data areas." },
                ...(ownAccess.all ? [{ id: "all", title: "All data areas", description: "Read every classified and unclassified area." }] : []),
                { id: "areas", title: "Selected areas only", description: "Pick the specific areas this group can read." },
              ],
            }),
            dataMode === "areas"
              ? h(ui.Stack, { gap: 2 }, ...areaGroups.map((src) => h(ui.ListGroup, { key: src.source, label: src.label },
                  ...src.areas.map((area) => {
                    const allowedArea = accessCanGrantArea(ownAccess, area.id);
                    return h(ui.SelectRow, {
                      key: area.id,
                      title: area.label,
                      subtitle: allowedArea ? undefined : "Not in your own data access",
                      quiet: !allowedArea,
                      picked: pickedAreas.includes(area.id),
                      pickLabel: `Allow ${area.label}`,
                      onPick: () => { if (allowedArea) toggleId(pickedAreas, setPickedAreas, area.id); },
                      onOpen: () => { if (allowedArea) toggleId(pickedAreas, setPickedAreas, area.id); },
                    });
                  }))))
              : null)
        : null,

      dataAccess?.enabled && nothingPicked ? h(ui.Notice, { title: nothingPicked }) : null,
      problem ? ui.ErrorLine(problem) : null,

      confirmDelete && group
        ? h(ui.Notice, { title: `Remove ${group.name}?` },
            h(ui.Stack, { gap: 2 },
              ui.Line("Members keep their own role and direct tool grants, but lose access that came only from this group."),
              h(ui.Actions, null,
                small("Remove group", remove, { variant: "destructive", loading: state.busy === `remove:${group.groupId}`, disabled: busy }),
                small("Keep it", () => setConfirmDelete(false), { variant: "ghost", disabled: busy }))))
        : h(ui.Actions, null,
            small(isNew ? "Create group" : "Save group", save, { variant: "prominent", loading: state.busy === `group:${group?.groupId ?? "new"}`, disabled: busy || Boolean(problem) }),
            small("Cancel", () => open({ section: "access" }), { variant: "ghost", disabled: busy }),
            !isNew ? small("Remove group", () => setConfirmDelete(true), { variant: "destructive", disabled: busy }) : null));
  }

  function DataDefaultForm({ businessId, state, open, onDraft }) {
    const dataAccess = state.dataAccess;
    const current = accessCompanyPolicy(dataAccess);
    const ownAccess = dataAccess?.ownAccess ?? { all: true, areas: [] };
    const [mode, setMode] = React.useState(!current || current.all ? "all" : "areas");
    const [pickedAreas, setPickedAreas] = React.useState(Array.isArray(current?.areas) ? current.areas : []);
    const busy = !!state.busy;

    React.useEffect(() => { onDraft(true); return () => onDraft(false); }, []);

    const toggleArea = (id) => {
      if (busy || !accessCanGrantArea(ownAccess, id)) return;
      setPickedAreas(pickedAreas.includes(id) ? pickedAreas.filter((a) => a !== id) : [...pickedAreas, id]);
    };

    const save = async () => {
      const selection = mode === "all" ? { all: true, areas: [] } : { all: false, areas: pickedAreas };
      const res = await store.saveDefaultDataAccess(businessId, selection);
      if (res.ok) open({ section: "access" }, { keepNotice: true });
    };

    const areaGroups = accessAreasBySource(dataAccess?.areas);
    const nothingPicked = accessNothingPicked(mode, pickedAreas, "people without a rule of their own");
    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null,
      h(ui.SectionTitle, {
        title: "Company default data access",
        subtitle: "Applies to people who have no explicit group or person data policy.",
      }),
      h(ui.ChoiceCards, {
        label: "Default data access",
        value: mode,
        disabled: busy,
        onChange: setMode,
        options: [
          ...(ownAccess.all ? [{ id: "all", title: "All data areas", description: "Everyone with tool access reads all areas by default." }] : []),
          { id: "areas", title: "Selected areas only", description: "Restrict default reads to specific areas." },
        ],
      }),
      mode === "areas"
        ? h(ui.Stack, { gap: 2 }, ...areaGroups.map((src) => h(ui.ListGroup, { key: src.source, label: src.label },
            ...src.areas.map((area) => {
              const allowed = accessCanGrantArea(ownAccess, area.id);
              return h(ui.SelectRow, {
                key: area.id,
                title: area.label,
                subtitle: allowed ? undefined : "Not in your own data access",
                quiet: !allowed,
                picked: pickedAreas.includes(area.id),
                pickLabel: `Allow ${area.label}`,
                onPick: () => toggleArea(area.id),
                onOpen: () => toggleArea(area.id),
              });
            }))))
        : null,
      nothingPicked ? h(ui.Notice, { title: nothingPicked }) : null,
      h(ui.Actions, null,
        small("Save default", save, { variant: "prominent", loading: state.busy === "data-default", disabled: busy }),
        small("Cancel", () => open({ section: "access" }), { variant: "ghost", disabled: busy })));
  }

  function AccessLogView({ businessId, state }) {
    const [outcomeFilter, setOutcomeFilter] = React.useState("all");
    const members = accessMembers(state.access);
    const memberMap = new Map(members.map((m) => [m.userId, m]));
    const personOptions = [{ id: "", label: "Everyone" }, ...members.map((m) => ({ id: m.userId, label: m.name }))];
    const busy = state.busy === "log" || state.busy === "log:more";
    const visible = accessLogFilter(state.log, outcomeFilter);
    const counts = { ok: 0, refused: 0, failed: 0 };
    for (const e of state.log) {
      const o = accessLogOutcome(e);
      if (o === "succeeded") counts.ok += 1;
      else if (o === "refused") counts.refused += 1;
      else counts.failed += 1;
    }

    React.useEffect(() => {
      if (!state.logLoaded && !busy && !state.logError) {
        void store.loadLog(businessId, { person: "" });
      }
    }, [businessId, state.logLoaded]);

    return h(ui.Stack, { gap: 4 },
      state.log.length ? h(ui.SignalSummary, {
        label: "Access log outcomes",
        items: [
          { tone: "bad", label: "Failed", count: counts.failed },
          { tone: "attention", label: "Refused", count: counts.refused },
          { tone: "good", label: "Succeeded", count: counts.ok },
        ],
      }) : null,
      h(ui.Actions, null,
        h(ui.Pill, {
          label: "Filter by person",
          value: state.logPerson,
          options: personOptions,
          onChange: (next) => void store.loadLog(businessId, { person: next }),
        }),
        h(ui.Pill, {
          label: "Filter by outcome",
          value: outcomeFilter,
          options: [
            { id: "all", label: "All calls" },
            { id: "failed", label: "Failed & refused only" },
          ],
          onChange: setOutcomeFilter,
        }),
        small("Refresh", () => void store.loadLog(businessId, { person: state.logPerson }), { loading: state.busy === "log", disabled: busy })),
      state.logError ? h(ui.Failure, { message: state.logError, retry: () => void store.loadLog(businessId, { person: state.logPerson }) }) : null,
      !state.logLoaded && busy ? h(ui.Skeleton, { layout: "list" }) : null,
      state.logLoaded && !visible.length
        ? h(ui.EmptyState, {
            glyph: "list",
            title: outcomeFilter === "failed" && state.log.length ? "No failed or refused calls loaded" : "No activity recorded",
            description: outcomeFilter === "failed" && state.log.length ? "Everything in the loaded log succeeded." : "Tool calls made by people and agents appear here.",
            frame: "none",
          })
        : null,
      visible.length
        ? h(ui.Group, null, ...visible.map((entry) => {
            const row = accessLogRow(entry, memberMap);
            return h(ui.Row, {
              key: row.id,
              title: row.title,
              description: row.subtitle,
              trailing: h(ui.Actions, null,
                row.outcome === "failed" ? h(ui.SignalPill, { tone: "bad" }, "Failed")
                  : row.outcome === "refused" ? h(ui.SignalPill, { tone: "attention" }, "Refused")
                  : h(ui.SignalPill, { tone: "good" }, "OK"),
                row.meta ? ui.Caption(row.meta) : null),
            });
          }))
        : null,
      state.logNextBefore
        ? h(ui.Actions, null, small("Load older", () => void store.loadLog(businessId, { append: true }), { loading: state.busy === "log:more", disabled: busy }))
        : null);
  }

  function ExportView({ businessId, state, copyText, openExternal }) {
    const [from, setFrom] = React.useState("");
    const [to, setTo] = React.useState("");
    const [format, setFormat] = React.useState("json");
    const [copied, setCopied] = React.useState(false);
    const busy = state.busy === "export";
    const problem = accessExportDateProblem({ from, to });
    const record = state.exportRecord;
    const summary = accessExportSummary(record);
    const formatted = record ? accessFormatExport(record, format) : null;

    const doCopy = () => {
      if (!formatted?.text || !copyText) return;
      copyText(formatted.text);
      setCopied(true);
    };

    return h(ui.Stack, { gap: 4 },
      h(ui.SectionTitle, {
        title: "Export business record",
        subtitle: "Copy goals, jobs, runs, skills and Reviews for this business.",
      }),
      h(ui.Group, null,
        h(ui.Row, {
          title: "From date",
          description: "Optional start date (YYYY-MM-DD) for runs and Reviews.",
          trailing: h(ui.Input, { value: from, placeholder: "2026-01-01", maxLength: 10, disabled: busy, onChange: (e) => { setCopied(false); setFrom(e.target.value); } }),
        }),
        h(ui.Row, {
          title: "To date",
          description: "Optional end date (YYYY-MM-DD).",
          trailing: h(ui.Input, { value: to, placeholder: "2026-12-31", maxLength: 10, disabled: busy, onChange: (e) => { setCopied(false); setTo(e.target.value); } }),
        })),
      h(ui.SegmentedField, {
        label: "Format",
        value: format,
        disabled: busy,
        items: [
          { value: "json", label: "JSON" },
          { value: "markdown", label: "Markdown" },
          { value: "csv", label: "CSV" },
        ],
        onChange: (next) => { setCopied(false); setFormat(next); },
      }),
      problem ? ui.ErrorLine(problem) : null,
      state.exportError ? h(ui.Failure, { message: state.exportError }) : null,
      h(ui.Actions, null,
        small(record ? "Refresh export" : "Generate export", () => { setCopied(false); void store.runExport(businessId, { from, to }); }, { variant: "prominent", loading: busy, disabled: busy || Boolean(problem) }),
        formatted && copyText ? small(copied ? "Copied" : `Copy ${format.toUpperCase()}`, doCopy, { disabled: busy }) : null,
        // A plugin can't save a file in Buzz, so the file itself comes from the web app.
        openExternal ? small("Save as a file on the web", () => openExternal(`https://app.black4.ai/businesses/${encodeURIComponent(businessId)}/settings?tab=business`), { variant: "ghost" }) : null),
      summary ? h(ui.Group, null,
        h(ui.Row, { title: "Goals", trailing: ui.Value(String(summary.goals)) }),
        h(ui.Row, { title: "Jobs & runs", trailing: ui.Value(`${summary.jobs} jobs · ${summary.runs} runs`) }),
        h(ui.Row, { title: "Skills", trailing: ui.Value(`${summary.ownSkills} own · ${summary.sharedSkills} shared`) }),
        h(ui.Row, { title: "Reviews", trailing: ui.Value(String(summary.reviews)) })) : null,
      record?.reviews?.truncated || record?.jobs?.truncated
        ? ui.Line("Some older runs or Reviews were trimmed to fit one export. Narrow the date range to export a slice in full.")
        : null);
  }

  function TimezoneView({ businessId, state, open }) {
    const [zone, setZone] = React.useState(state.timezone || "America/Los_Angeles");
    const busy = state.busy === "timezone";
    const problem = accessTimezoneProblem(zone);
    const presetIds = new Set(ACCESS_COMMON_TIMEZONES.map((z) => z.id));

    const save = async () => {
      if (problem) return;
      const res = await store.saveTimezone(businessId, zone);
      if (res.ok) open({ section: "access" }, { keepNotice: true });
    };

    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null,
      h(ui.SectionTitle, {
        title: "Reporting timezone",
        subtitle: "Used to count complete days in warehouse reports and schedule nightly updates.",
      }),
      h(ui.Group, null,
        h(ui.Row, {
          title: "Common timezones",
          trailing: h(ui.Pill, {
            label: "Common timezone",
            value: presetIds.has(zone) ? zone : "",
            placeholder: "Custom",
            options: ACCESS_COMMON_TIMEZONES,
            onChange: setZone,
          }),
        }),
        h(ui.Row, {
          title: "IANA timezone name",
          description: "Exact zone such as America/Los_Angeles or Europe/London.",
          trailing: h(ui.Input, { value: zone, placeholder: "America/Los_Angeles", maxLength: 128, disabled: busy, onChange: (e) => setZone(e.target.value) }),
        })),
      problem ? ui.ErrorLine(problem) : null,
      h(ui.Actions, null,
        small("Save timezone", save, { variant: "prominent", loading: busy, disabled: busy || Boolean(problem) }),
        small("Cancel", () => open({ section: "access" }), { variant: "ghost", disabled: busy })));
  }

  function Overview({ businessId, state, open }) {
    const groups = accessGroupsList(state.access);
    const tools = companyTools(state.access);
    const dataAccess = state.dataAccess;
    const defaultPolicy = accessCompanyPolicy(dataAccess);
    const resources = Array.isArray(dataAccess?.resources) ? dataAccess.resources : [];

    return h(ui.Stack, { gap: 4 },
      state.accessError ? h(ui.Failure, { message: state.accessError, retry: () => void store.load(businessId, { force: true }) }) : null,

      // Access overview stat tiles
      h(ui.CardGrid, { label: "Access overview", min: "10rem", fit: true },
        h(ui.StatTile, {
          key: "groups",
          label: "Access groups",
          value: String(groups.length),
          note: groups.length ? "Team bundles active" : "None yet",
          status: { tone: groups.length ? "good" : "off", label: groups.length ? "Configured" : "No groups" },
        }),
        h(ui.StatTile, {
          key: "areas",
          label: "Data restrictions",
          value: dataAccess?.enabled ? "Active" : "All areas",
          words: true,
          note: dataAccess ? accessDataSelectionWords(defaultPolicy ?? { all: true, areas: [] }, dataAccess.areas) : "Loading…",
          status: { tone: dataAccess?.enabled ? "good" : "off", label: dataAccess?.enabled ? "Restricted" : "Open" },
          onOpen: dataAccess ? () => open({ section: "access", view: "data-default" }) : undefined,
        }),
        h(ui.StatTile, {
          key: "resources",
          label: "Classified resources",
          value: String(resources.length),
          note: resources.length ? "Warehouse & ERP tables" : "None classified",
        })),

      // Access groups
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Access groups", subtitle: "Share tool access, job labels and data areas across a team." }),
        groups.length
          ? h(ui.ListGroup, null, ...groups.map((g) => h(ui.SelectRow, {
              key: g.groupId,
              avatar: h(ui.GlyphTile, { glyph: "people", tone: "purple", label: g.name }),
              title: g.name,
              subtitle: `${toolsPlural((g.members ?? []).length, "person", "people")} · ${companyToolWords(g, tools)}`,
              meta: dataAccess?.enabled ? h(ui.Chip, { label: accessDataSelectionWords(accessGroupPolicy(dataAccess, g.groupId), dataAccess.areas), tone: "blue" }) : undefined,
              onOpen: () => open({ section: "access", group: g.groupId }),
            })))
          : ui.Line("No access groups yet."),
        h(ui.Actions, null, small("New group", () => open({ section: "access", view: "new-group" }), { variant: "prominent" }))),

      // Data access
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Data access", subtitle: "Control which warehouse and ERP areas people and agents can read." }),
        state.dataAccessError
          ? h(ui.Failure, { message: state.dataAccessError, retry: () => void store.load(businessId, { force: true }) })
          : !dataAccess
            ? h(ui.Skeleton, { layout: "item" })
            : h(ui.Stack, { gap: 2 },
                h(ui.Group, null,
                  h(ui.Row, {
                    title: "Area restrictions",
                    description: dataAccess.enabled ? "People read only the data areas granted to them." : "Not restricted — people with tool access can read all areas.",
                    trailing: h(ui.SignalPill, { tone: dataAccess.enabled ? "good" : "off" }, dataAccess.enabled ? "Active" : "All areas"),
                  }),
                  h(ui.Row, {
                    title: "Company default",
                    description: accessDataSelectionWords(defaultPolicy ?? { all: true, areas: [] }, dataAccess.areas),
                    trailing: small("Edit default", () => open({ section: "access", view: "data-default" })),
                  })),
                resources.length
                  ? h(ui.Disclosure, { title: `Classified data resources (${resources.length})` },
                      h(ui.Group, null, ...resources.map((r, idx) => h(ui.Row, {
                        key: `${r.kind}:${r.connector}:${r.resource}:${idx}`,
                        title: `${r.connector} · ${r.resource}`,
                        description: r.areas.join(", "),
                        trailing: ui.Caption(r.kind),
                      }))))
                  : null)),

      // Audit log & reporting timezone
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Audit & reporting" }),
        h(ui.ListGroup, null,
          h(ui.SelectRow, {
            title: "Access log",
            subtitle: "See every tool call made by people and agents in this company.",
            onOpen: () => open({ section: "access", view: "log" }),
          }),
          h(ui.SelectRow, {
            title: "Export business record",
            subtitle: "Copy or download goals, jobs, skills and Reviews in JSON, Markdown or CSV.",
            onOpen: () => open({ section: "access", view: "export" }),
          }),
          canTimezone
            ? h(ui.SelectRow, {
                title: "Reporting timezone",
                subtitle: state.timezone ? `Current: ${state.timezone}` : "Set the timezone used for daily warehouse rollups.",
                onOpen: () => open({ section: "access", view: "timezone" }),
              })
            : null)));
  }

  function View(props) {
    useStore();
    const { businessId, place, open, onDraft, copyText, openExternal } = props;
    const state = store.stateOf(businessId);
    if (!manage) {
      return h(ui.EmptyState, { glyph: "lock", title: "Admins manage access controls", frame: "none", description: "Ask an admin at your company about groups, data areas or the access log." });
    }
    if (!state.access && !state.accessError) return h(ui.Skeleton, { layout: "list" });

    if (place.view === "new-group") return h(GroupForm, { businessId, state, group: null, open, onDraft });
    if (place.group) {
      const group = accessGroupsList(state.access).find((g) => g.groupId === place.group);
      return group
        ? h(GroupForm, { key: group.groupId, businessId, state, group, open, onDraft })
        : h(ui.EmptyState, { title: "This group no longer exists", frame: "none", action: small("Back to Access", () => open({ section: "access" })) });
    }
    if (place.view === "data-default") return h(DataDefaultForm, { businessId, state, open, onDraft });
    if (place.view === "log") return h(AccessLogView, { businessId, state });
    if (place.view === "export") return h(ExportView, { businessId, state, copyText, openExternal });
    if (place.view === "timezone" && canTimezone) return h(TimezoneView, { businessId, state, open });

    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "done" ? ui.Line(state.notice.text, { role: "status" }) : null,
      h(Overview, { businessId, state, open }));
  }

  const head = (place) => {
    if (!manage) return null;
    if (place.view === "new-group") return { title: "New group", back: "Access", to: { section: "access" } };
    if (place.group) return { title: "Edit group", back: "Access", to: { section: "access" } };
    if (place.view === "data-default") return { title: "Default data access", back: "Access", to: { section: "access" } };
    if (place.view === "log") return { title: "Access log", back: "Access", to: { section: "access" } };
    if (place.view === "export") return { title: "Export record", back: "Access", to: { section: "access" } };
    if (place.view === "timezone" && canTimezone) return { title: "Reporting timezone", back: "Access", to: { section: "access" } };
    return null;
  };

  return {
    View,
    head,
    dismiss: store.dismiss,
    load: (businessId) => (manage ? store.load(businessId) : undefined),
  };
}
