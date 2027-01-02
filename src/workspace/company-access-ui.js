// ---- Black 4 Company Access: teams, audit log & timezone UI ----------------
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.

function companyAccessScreens(React, store, { manage = false, canTimezone = false } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  function AccessLogView({ businessId, state }) {
    const [outcomeFilter, setOutcomeFilter] = React.useState("all");
    const [query, setQuery] = React.useState("");
    const [expandedId, setExpandedId] = React.useState(null);
    const members = accessMembers(state.access);
    const memberMap = new Map(members.map((m) => [m.userId, m]));
    const personOptions = [{ id: "", label: "Everyone" }, ...members.map((m) => ({ id: m.userId, label: m.name }))];
    const busy = state.busy === "log" || state.busy === "log:more";
    const wanted = query.trim().toLowerCase();
    const visible = accessLogFilter(state.log, outcomeFilter).filter((entry) => {
      if (!wanted) return true;
      return [entry?.operation, entry?.effect, entry?.code, entry?.app, entry?.agentKey, entry?.connectionId, entry?.workosUserId, entry?.askerWorkosUserId]
        .some((v) => String(v ?? "").toLowerCase().includes(wanted));
    });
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
      state.log.length ? h(ui.SearchField, { label: "Filter log entries", placeholder: "Search operation, code, app, agent or connection…", value: query, onChange: setQuery }) : null,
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
        ? h(ui.Stack, { gap: 2 },
            h(ui.ListGroup, { label: "Tool calls", count: visible.length }, ...visible.map((entry) => {
              const row = accessLogRow(entry, memberMap);
              const isOpen = expandedId === row.id;
              return h(React.Fragment, { key: row.id },
                h(ui.SelectRow, {
                  title: row.title,
                  subtitle: row.subtitle,
                  selected: isOpen,
                  meta: h(ui.Actions, null,
                    row.outcome === "failed" ? h(ui.SignalPill, { tone: "bad" }, "Failed")
                      : row.outcome === "refused" ? h(ui.SignalPill, { tone: "attention" }, "Refused")
                      : h(ui.SignalPill, { tone: "good" }, "OK"),
                    row.meta ? ui.Caption(row.meta) : null),
                  onOpen: () => setExpandedId(isOpen ? null : row.id),
                }),
                isOpen
                  ? h(ui.Group, null,
                      h(ui.Row, { title: "Operation", trailing: ui.Value(`${entry.operation || "—"} (${entry.effect || "—"})`) }),
                      h(ui.Row, { title: "Timestamp", trailing: ui.Value(entry.at || "—") }),
                      h(ui.Row, { title: "Caller kind", trailing: ui.Value(entry.kind || "—") }),
                      entry.workosUserId ? h(ui.Row, { title: "Caller", trailing: ui.Value(memberMap.get(entry.workosUserId)?.email || entry.workosUserId) }) : null,
                      entry.askerWorkosUserId ? h(ui.Row, { title: "Requested by", trailing: ui.Value(memberMap.get(entry.askerWorkosUserId)?.name || entry.askerWorkosUserId) }) : null,
                      entry.agentKey ? h(ui.Row, { title: "Agent key", trailing: ui.Value(entry.agentKey) }) : null,
                      entry.app ? h(ui.Row, { title: "App / client", trailing: ui.Value(entry.app) }) : null,
                      entry.connectionId ? h(ui.Row, { title: "Connection ID", trailing: ui.Value(entry.connectionId) }) : null,
                      entry.code ? h(ui.Row, { title: "Error code", trailing: ui.Value(entry.code) }) : null,
                      Number.isFinite(entry.ms) ? h(ui.Row, { title: "Duration", trailing: ui.Value(`${entry.ms} ms`) }) : null,
                      entry.id ? h(ui.Row, { title: "Entry ID", trailing: ui.Value(entry.id) }) : null)
                  : null);
            })))
        : null,
      state.logNextBefore
        ? h(ui.Actions, null, small("Load older", () => void store.loadLog(businessId, { append: true }), { loading: state.busy === "log:more", disabled: busy }))
        : null);
  }

  function ExportView({ businessId, state, copyText, openExternal }) {
    const fromId = React.useId();
    const toId = React.useId();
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
          controlId: fromId,
          trailing: h(ui.Input, { id: fromId, "aria-label": "From date", value: from, placeholder: "2026-01-01", maxLength: 10, disabled: busy, onChange: (e) => { setCopied(false); setFrom(e.target.value); } }),
        }),
        h(ui.Row, {
          title: "To date",
          description: "Optional end date (YYYY-MM-DD).",
          controlId: toId,
          trailing: h(ui.Input, { id: toId, "aria-label": "To date", value: to, placeholder: "2026-12-31", maxLength: 10, disabled: busy, onChange: (e) => { setCopied(false); setTo(e.target.value); } }),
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
        small(record ? "Refresh export" : "Generate export", () => { setCopied(false); void store.runExport(businessId, { from, to }); }, { variant: "brand", loading: busy, disabled: busy || Boolean(problem) }),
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

  function TimezoneView({ businessId, state, open, backSection = "details" }) {
    const zoneId = React.useId();
    const [zone, setZone] = React.useState(state.timezone || "");
    const [dirty, setDirty] = React.useState(false);
    const busy = state.busy === "timezone";
    React.useEffect(() => {
      if (!dirty) setZone(state.timezone || "");
    }, [state.timezone, dirty]);
    const trimmed = String(zone ?? "").trim();
    const problem = trimmed ? accessTimezoneProblem(zone) : "";
    const presetIds = new Set(ACCESS_COMMON_TIMEZONES.map((z) => z.id));
    const editZone = (next) => { setDirty(true); setZone(next); };

    const save = async () => {
      if (!trimmed || problem) return;
      const res = await store.saveTimezone(businessId, trimmed);
      if (res.ok) {
        setDirty(false);
        open({ section: backSection }, { keepNotice: true });
      }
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
            placeholder: trimmed ? "Custom" : "Choose a timezone",
            options: ACCESS_COMMON_TIMEZONES,
            onChange: editZone,
          }),
        }),
        h(ui.Row, {
          title: "IANA timezone name",
          description: "Exact zone such as America/Los_Angeles or Europe/London.",
          controlId: zoneId,
          trailing: h(ui.Input, { id: zoneId, "aria-label": "IANA timezone name", value: zone, placeholder: "America/Los_Angeles", maxLength: 128, disabled: busy, onChange: (e) => editZone(e.target.value) }),
        })),
      problem ? ui.ErrorLine(problem) : null,
      h(ui.Actions, null,
        small("Save timezone", save, { variant: "brand", loading: busy, disabled: busy || !trimmed || Boolean(problem) }),
        small("Cancel", () => open({ section: backSection }), { variant: "ghost", disabled: busy })));
  }

  function Overview({ businessId, state, open }) {
    return h(ui.Stack, { gap: 4 },
      state.accessError ? h(ui.Failure, { message: state.accessError, retry: () => void store.load(businessId, { force: true }) }) : null,
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Audit & export" }),
        h(ui.ListGroup, null,
          h(ui.SelectRow, {
            title: "Access log",
            subtitle: "See every tool call made by people and agents in this company.",
            onOpen: () => open({ section: "audit", view: "log" }),
          }),
          h(ui.SelectRow, {
            title: "Export business record",
            subtitle: "Copy or download goals, jobs, skills and Reviews in JSON, Markdown or CSV.",
            onOpen: () => open({ section: "audit", view: "export" }),
          }))));
  }

  function View(props) {
    useStore();
    const { businessId, place, open, copyText, openExternal } = props;
    const state = store.stateOf(businessId);
    if (!manage) {
      return h(ui.EmptyState, { glyph: "lock", title: "Admins manage audit controls", frame: "none", description: "Ask an admin at your company about the access log or exports." });
    }
    if (!state.access && !state.accessError) return h(ui.Skeleton, { layout: "list" });

    if (place.view === "log") return h(AccessLogView, { businessId, state });
    if (place.view === "export") return h(ExportView, { businessId, state, copyText, openExternal });
    if (place.view === "timezone" && canTimezone) return h(TimezoneView, { key: businessId, businessId, state, open, backSection: place.section === "details" ? "details" : "audit" });

    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "done" ? ui.Line(state.notice.text, { role: "status" }) : null,
      h(Overview, { businessId, state, open }));
  }

  const head = (place) => {
    if (!manage) return null;
    if (place.view === "log") return { title: "Access log", back: "Audit", to: { section: "audit" } };
    if (place.view === "export") return { title: "Export record", back: "Audit", to: { section: "audit" } };
    if (place.view === "timezone" && canTimezone) return { title: "Reporting timezone", back: "Details", to: { section: "details" } };
    return null;
  };

  return {
    View,
    TimezoneView,
    head,
    dismiss: store.dismiss,
    load: (businessId) => (manage ? store.load(businessId) : undefined),
  };
}
