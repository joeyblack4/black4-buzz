// ---- Black 4 Data: can I trust these numbers, and where do they live? ---------
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function dataTabScreens(React, store, { permissions = { loading: true, places: true, manage: false, staff: false }, numbers = null, explorer = null } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const mark = (id, label) => {
    const logo = typeof bindingToolLogo === "function" ? bindingToolLogo(id, label, id) : null;
    return logo?.src ? h(ui.LogoTile, { src: logo.src, size: 32, title: label }) : h(ui.GlyphTile, { glyph: "database", label });
  };
  /** A row's small icon slot holds a logo, but squeezes a round glyph: leave it out there. */
  const rowMark = (id, label) => (typeof bindingToolLogo === "function" && bindingToolLogo(id, label, id)?.src ? mark(id, label) : undefined);
  const sourceMark = (source) => mark(source.sourceKey.replace(/--.*$/, ""), source.tool.replace(/\s*\(.*\)$/, ""));
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  const run = (businessId, source, action, { open, openTab }) => {
    if (action.id === "tools") return openTab?.("tools", { businessId, params: dataToolsPlace(source) });
    if (action.id === "choose") return open({ source: source.sourceKey });
    return store.start(businessId, source, { sync: action.id === "sync_now", resume: action.id === "resume" });
  };
  const actionButton = (props, source, variant = "outline") => {
    const action = dataSourceAction(source, permissions);
    if (!action) return undefined;
    return small(action.label, () => run(props.businessId, source, action, props), { variant, disabled: !!props.state.busy, loading: props.state.busy === `start:${source.sourceKey}:` });
  };

  function Loading(props) {
    const { businessId, state, open, openTab } = props;
    const [query, setQuery] = React.useState("");
    if (state.loadingError && !state.loading) return h(ui.Failure, { message: state.loadingError, retry: () => store.load(businessId, { loading: true, force: true }) });
    if (!state.loading) return h(ui.Skeleton, { layout: "list" });
    const { sources, attention, exportLinks, warehouseReadable } = state.loading;
    const wanted = query.trim().toLowerCase(), match = (word) => !wanted || String(word ?? "").toLowerCase().includes(wanted);
    const groups = dataGroups(sources.filter((source) => match(source.tool)));
    const links = (exportLinks ?? []).filter((link) => match(link.tool)), fix = wanted ? [] : dataToolsToFix(attention);
    const pill = ({ tone, label }) => h(ui.SignalPill, { tone, busy: tone === "moving" }, label);
    const card = (source) => h(ui.StatusCard, { key: source.sourceKey, mark: sourceMark(source), title: source.tool, detail: dataSourceNote(source), status: pill(dataSignal(dataSourceGroup(source), source)),
      // An up-to-date source keeps its button inside, so the page stays calm.
      action: dataSourceGroup(source) === "fresh" ? undefined : actionButton(props, source, dataSourceGroup(source) === "attention" ? "brand" : "outline"), onOpen: () => open({ source: source.sourceKey }) });
    const exportCard = (link, group) => h(ui.StatusCard, { key: link.linkId, mark: mark(link.provider, link.tool), title: link.tool, detail: link.message, status: pill(dataSignal(group)), onOpen: () => open({ link: link.linkId }) });
    const linksBy = (tone) => links.filter((link) => dataExportTone(link) === tone);
    // What needs a person comes first, then what's moving: one grid, in the order it matters.
    const held = [["attention", "attention"], ["loading", "waiting"], ["ready", null], ["fresh", "fresh"]].map(([group, tone]) => ({ group, sources: groups[group], links: tone ? linksBy(tone) : [] }));
    const cards = held.flatMap(({ group, sources: rows, links: more }) => [...rows.map(card), ...more.map((link) => exportCard(link, group))]);
    const summary = [...held.map(({ group, sources: rows, links: more }) => ({ ...dataSignal(group), count: rows.length + more.length })), { ...dataSignal("off"), count: groups.off.length }];
    if (!sources.length && !(exportLinks ?? []).length) {
      return h(ui.EmptyState, { glyph: "database", title: "Nothing is loading yet", frame: "none",
        description: "Connect a tool like your store, ads or CRM, and Black 4 loads its data here every night.",
        action: openTab ? h(ui.Button, { variant: "brand", onClick: () => openTab("tools", { businessId, params: { view: "add" } }) }, "Add a tool") : undefined });
    }
    return h(ui.Stack, { gap: 4 },
      state.loadingError ? h(ui.Failure, { message: state.loadingError, retry: () => store.load(businessId, { loading: true, force: true }) }) : null,
      warehouseReadable === false ? ui.Line("Black 4 couldn't read the warehouse just now, so some of this may be out of date.", { role: "status" }) : null,
      wanted ? null : h(ui.SignalSummary, { label: "How your data stands", items: summary }),
      fix.length ? h(ui.Callout, { title: `${toolsPlural(fix.length, "tool needs", "tools need")} signing in again`, detail: fix.map((a) => toolsName(a.tool)).join(", "), onOpen: openTab ? () => openTab("tools", { businessId, params: {} }) : undefined }) : null,
      sources.length > 8 ? h(ui.SearchField, { label: "Find a source", placeholder: "Find a source", value: query, onChange: setQuery }) : null,
      cards.length ? h(ui.CardGrid, { label: "Your sources" }, ...cards) : null,
      wanted && !cards.length && !groups.off.length ? ui.Caption(`No source matches “${query.trim()}”.`) : null,
      groups.off.length ? h(ui.Disclosure, { key: wanted ? "found" : "off", title: `Not loading (${groups.off.length})`, defaultOpen: !!wanted }, h(ui.ListGroup, null, ...groups.off.map((source) => h(ui.SelectRow, { key: source.sourceKey, avatar: sourceMark(source), title: source.tool, subtitle: dataSourceLine(source), quiet: true, onOpen: () => open({ source: source.sourceKey }) })))) : null);
  }

  function Places({ businessId, state, open }) {
    if (state.placesEmpty && !state.places) {
      return h(ui.Section, { title: "Where your data lives", glyph: "server" },
        ui.Caption("No data connected yet. Black 4 sets up your warehouse when your first tool loads."));
    }
    if (state.placesError && !state.places) return h(ui.Failure, { message: state.placesError, retry: () => store.load(businessId, { places: true, force: true }) });
    if (!state.places) return h(ui.Skeleton, { layout: "list" });
    const { home, connections } = state.places;
    return h(ui.Section, { title: "Where your data lives", glyph: "server" }, h(ui.ListGroup, null,
      h(ui.SelectRow, { key: "home", avatar: mark(home.engine, dataEngineName(home.engine)), title: "Black 4's warehouse",
        subtitle: home.provisioned ? `Your tools load here every night. Runs on ${dataEngineName(home.engine)}.` : "Set up when your first tool loads.", onOpen: () => open({ place: "home" }) }),
      ...connections.map((c) => {
        const check = state.checks.get(c.name);
        const view = check?.connectionView ?? c.connectionView ?? null;
        const subtitle = check
          ? check.signed_in
            ? (view?.reasonMessage || "Connected. Black 4 reads it and never changes it.")
            : (view?.reasonMessage || "Couldn't sign in")
          : (view?.reasonMessage || [c.connection.database, c.connection.schema].filter(Boolean).join(" · ") || "Read in place");
        return h(ui.SelectRow, { key: c.name, avatar: mark(c.engine, dataEngineName(c.engine)), title: dataPlaceName(c), subtitle, onOpen: () => open({ place: c.name }) });
      }),
      permissions.manage ? h(ui.SelectRow, { key: "new", avatar: mark("snowflake", "Snowflake"), title: "Connect Snowflake", subtitle: "Keep your numbers where they are. Black 4 only reads them.", onOpen: () => open({ view: "snowflake" }) }) : null));
  }

  function SourceDetail(props) {
    const { businessId, state, source, openTab } = props;
    const choices = source.choices ?? [], more = source.alsoAvailable ?? [], group = dataSourceGroup(source), act = dataSourceAction(source, permissions);
    // "Update it now." under an Update now button says nothing; without the button it is the advice.
    const said = dataSourceStep(source), step = act?.id === "sync_now" && said === "Update it now." ? "" : said;
    const pick = (choice) => h(ui.Row, { key: choice.resourceId, title: choice.label, description: choice.label === choice.resourceId ? undefined : choice.resourceId,
      trailing: small("Load", () => store.start(businessId, source, { resourceId: choice.resourceId, label: choice.label }), { disabled: !!state.busy, loading: state.busy === `start:${source.sourceKey}:${choice.resourceId}` }) });
    const loadResources = Array.isArray(source.load?.resources) ? source.load.resources : [];
    const canPause = Boolean(permissions.manage && source.state === "loaded" && typeof store.pause === "function");
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, { mark: sourceMark(source), detail: dataSourceNote(source), status: h(ui.SignalPill, { tone: dataSignal(group).tone, busy: group === "loading" }, dataSignal(group, source).label),
        action: source.action === "choose" ? undefined : actionButton(props, source, group === "attention" ? "brand" : "outline") }),
      ["needs_access", "needs_go", "paused"].includes(source.state) ? ui.Paragraph(source.message) : null,
      step ? ui.Paragraph(step) : null,
      source.state === "loading" && (source.load?.estimatedFinishAt || loadResources.length)
        ? h(ui.StudioCard, { padded: true },
            h(ui.Stack, { gap: 3 },
              ui.Strong("First load progress"),
              source.load?.estimatedFinishAt ? ui.Caption(`Estimated finish around ${new Date(source.load.estimatedFinishAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}${Number.isFinite(source.load?.requestsPerMinute) ? ` · ${source.load.requestsPerMinute} req/min` : ""}`) : null,
              ...loadResources.map((res) => {
                const landed = Number.isFinite(res.rowsLanded) ? res.rowsLanded : 0;
                const total = Number.isFinite(res.providerTotal) && res.providerTotal > 0 ? res.providerTotal : null;
                const pct = Number.isFinite(res.percent) ? res.percent : total ? Math.round((landed / total) * 100) : 0;
                const countLabel = total ? `${landed.toLocaleString("en-US")} / ${total.toLocaleString("en-US")} rows` : `${landed.toLocaleString("en-US")} rows`;
                return h(ui.ProgressBar, { key: res.name, percent: pct, value: ui.Strong(dataSetName(res.name, source.sourceKey)), label: `${countLabel}${Number.isFinite(res.percent) ? ` (${Math.round(res.percent)}%)` : ""}`, tone: res.status === "failed" ? "bad" : "brand" });
              })))
        : null,
      choices.length && permissions.manage ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Which one should Black 4 load?" }), h(ui.Group, null, ...choices.map(pick))) : null,
      source.landed?.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "What's in it" }),
        h(ui.Group, null, ...source.landed.map((set) => h(ui.Row, { key: set.name, title: dataSetName(set.name, source.sourceKey),
          description: !set.lastLandedAt ? "Nothing has arrived yet" : `Updated ${reviewsTabFormatAge(set.lastLandedAt)}${set.status === "stale" ? ". Running late." : ""}`,
          trailing: Number.isFinite(set.rows) ? ui.Value(toolsPlural(set.rows, "row", "rows").replace(/^\d+/, (n) => Number(n).toLocaleString("en-US"))) : undefined })))) : null,
      more.length && permissions.manage ? h(ui.Disclosure, { title: `More you can load (${more.length})` }, h(ui.Group, null, ...more.map(pick))) : null,
      h(ui.Disclosure, { title: "Technical details", glyph: "settings" },
        h(ui.Stack, { gap: 2 },
          h(ui.FactList, { items: [
            { label: "Source key", value: source.sourceKey },
            source.state ? { label: "State", value: source.state } : null,
            source.lastLandedAt ? { label: "Last landed", value: source.lastLandedAt } : null,
            source.connectionId ? { label: "Connection ID", value: source.connectionId } : null,
          ].filter(Boolean) }),
          source.detail ? ui.Pre(source.detail) : null)),
      (source.connectionId && openTab && act?.id !== "tools") || canPause
        ? h(ui.Actions, null,
            source.connectionId && openTab && act?.id !== "tools" ? small("Open its connection", () => openTab("tools", { businessId, params: { tool: source.connectionId } }), { variant: "ghost" }) : null,
            canPause ? small("Pause nightly refresh", () => store.pause(businessId, source), { variant: "ghost", disabled: !!state.busy, loading: state.busy === `pause:${source.sourceKey}` }) : null)
        : null);
  }

  function LinkDetail({ link, openExternal }) {
    const setup = link.setup, fact = (title, value) => h(ui.Row, { key: title, title, trailing: ui.Value(value) });
    const metaItems = [
      link.state ? { label: "Status", value: link.state } : null,
      link.datasetId ? { label: "Dataset ID", value: link.datasetId } : null,
      link.since ? { label: "Active since", value: link.since } : null,
      link.waitingOn ? { label: "Waiting on", value: link.waitingOn } : null,
      link.lastLandedAt ? { label: "Last landed", value: reviewsTabFormatAge(link.lastLandedAt) || link.lastLandedAt } : null,
    ].filter(Boolean);
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: rowMark(link.provider, link.tool), title: link.tool, description: link.message })),
      link.nextStep ? ui.Paragraph(link.nextStep) : null,
      metaItems.length ? h(ui.FactList, { label: "Export details", items: metaItems }) : null,
      setup ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Enter these in Search Console", subtitle: "A verified owner of the site has to do this." }),
        h(ui.Group, null, fact("Cloud project ID", setup.project), fact("Dataset name", setup.dataset), fact("Dataset location", setup.location)),
        h(ui.Actions, null, small("Open Search Console", () => openExternal(setup.url), { variant: "brand" }),
          setup.connectedLogin === "not_owner" ? small("See who owns the site", () => openExternal(setup.ownersUrl)) : null)) : null,
      link.detail ? h(ui.Disclosure, { title: "Technical details", glyph: "settings" }, ui.Pre(link.detail)) : null);
  }

  function SnowflakeForm({ businessId, state, connection, onSaved, onCancel }) {
    const [values, setValues] = React.useState(() => Object.fromEntries(DATA_SNOWFLAKE_FIELDS.map(({ key }) => [key, connection?.connection?.[key] ?? ""])));
    const name = connection?.name ?? dataNewPlaceName(state.places?.connections), filled = DATA_SNOWFLAKE_FIELDS.every(({ key }) => values[key].trim());
    const holdsKey = !!connection?.secrets_held?.includes("private_key"), saving = state.busy === `save:${name}`;
    const save = async () => {
      const settings = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
      const result = await store.savePlace(businessId, { name, settings, newKey: !holdsKey });
      if (result.ok) onSaved(result.value);
    };
    return h(ui.FormSheet, {
      onSubmit: save,
      actions: [
        h(ui.Button, { key: "cancel", variant: "ghost", onClick: onCancel }, "Cancel"),
        h(ui.Button, { key: "save", variant: "brand", disabled: !filled || !!state.busy, loading: saving, onClick: save }, holdsKey ? "Save" : "Save and continue"),
      ],
    }, ...DATA_SNOWFLAKE_FIELDS.map(({ key, label, placeholder, description }) => h(ui.TextField, { key, label, placeholder, description: connection ? undefined : description, rows: 1, maxLength: 256,
      value: values[key], disabled: saving, onChange: (value) => setValues((held) => ({ ...held, [key]: value })) })));
  }

  function SnowflakeKey({ setup, copyText }) {
    const [second, setSecond] = React.useState(false), [copied, setCopied] = React.useState(false), sql = dataSetupSql(setup.sql, second);
    const copy = async () => { try { await copyText(sql); setCopied(true); } catch { setCopied(false); } };
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: "Let Black 4 sign in", subtitle: "Run this once in Snowflake, as someone who can change the service user. It holds no secret." }),
      ui.Pre(sql),
      h(ui.Group, null, h(ui.SwitchRow, { id: "black4-snowflake-second-key", label: "This user already has a key", description: "Uses its second key slot, so whatever uses the first keeps working.", checked: second,
        onCheckedChange: (next) => { setSecond(next); setCopied(false); } })),
      copyText ? h(ui.Actions, null, small(copied ? "Copied" : "Copy command", copy, { variant: "prominent" })) : null);
  }

  function PlaceDetail({ businessId, state, connection, open, copyText }) {
    const [editing, setEditing] = React.useState(false), [leaving, setLeaving] = React.useState(false), [copiedHandoff, setCopiedHandoff] = React.useState(false);
    const { name } = connection, label = dataPlaceName(connection), busy = !!state.busy, check = state.checks.get(name), setup = state.setups.get(name);
    const snowflake = connection.engine === "snowflake", ready = connection.available && connection.secrets_held.length > 0;
    const canRemove = Boolean(permissions.staff && permissions.manage);
    const hasActions = Boolean(permissions.manage && (snowflake || canRemove));
    const view = check?.connectionView ?? connection.connectionView ?? null;
    const handoff = typeof connectionHandoff === "function" ? connectionHandoff(view) : null;
    const checkButton = (variant) => small(check ? "Check again" : "Check connection", () => store.checkPlace(businessId, name), { variant, disabled: busy || !ready, loading: state.busy === `check:${name}` });
    const statusDescription = !connection.available
      ? "Black 4 can't use this kind of warehouse right now."
      : check?.signed_in
        ? `Connected. Checked ${reviewsTabFormatAge(check.at)}.`
        : check
          ? (view?.reasonMessage || "Black 4 couldn't sign in.")
          : (view?.reasonMessage || "Black 4 reads this and never changes it.");
    const copyHandoff = async () => {
      if (!handoff?.forwardableMessage || !copyText) return;
      try { await copyText(handoff.forwardableMessage); setCopiedHandoff(true); } catch { setCopiedHandoff(false); }
    };
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: rowMark(connection.engine, label), title: label,
        description: statusDescription,
        trailing: checkButton(setup || check ? "outline" : "prominent") })),
      handoff ? h(ui.Stack, { gap: 2 },
        h(ui.Callout, {
          tone: "attention",
          eyebrow: `Who can help: ${handoff.whoCanHelp}`,
          title: handoff.headline,
          detail: handoff.explanation || undefined,
          action: copyText && handoff.forwardableMessage ? small(copiedHandoff ? "Copied" : "Copy message for IT", copyHandoff, { variant: "prominent" }) : undefined,
        }),
        handoff.adminSteps?.length ? h(ui.Disclosure, { title: "Steps for IT / DBA" }, h(ui.Stack, { gap: 2 },
          ...handoff.adminSteps.map((step, idx) => h(React.Fragment, { key: idx }, ui.Paragraph(`${idx + 1}. ${step}`))))) : null)
        : check && !check.signed_in ? h(ui.Notice, { title: "Black 4 couldn't sign in" }, ui.Line(check.problem || "Check the settings, and that the command was run in Snowflake.")) : null,
      setup && !check?.signed_in && permissions.manage ? h(SnowflakeKey, { setup, copyText }) : null,
      check?.signed_in ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Metrics Black 4 can read" }),
        check.metrics_problem ? ui.Paragraph(`Black 4 signed in but couldn't list the metrics. ${check.metrics_problem}`)
          : check.metrics?.length ? h(ui.Group, null, ...check.metrics.map((metric) => h(ui.Row, { key: `${metric.object}.${metric.metric}`, title: metric.metric, description: metric.description || metric.object })))
          : ui.Paragraph("None yet. Black 4 reads metrics defined in semantic views, so this role needs access to at least one.")) : null,
      editing ? h(SnowflakeForm, { businessId, state, connection, onSaved: () => setEditing(false), onCancel: () => setEditing(false) })
        : h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Settings" }),
          h(ui.Group, null, ...Object.entries(connection.connection).sort(([a], [b]) => dataFieldOrder(a) - dataFieldOrder(b)).map(([key, value]) =>
            h(ui.Row, { key, title: DATA_SNOWFLAKE_FIELDS.find((f) => f.key === key)?.label ?? dataSetName(key), trailing: ui.Value(value) })))),
      !hasActions || editing ? null : leaving && canRemove
        ? h(ui.Notice, { title: `Remove ${label}?` }, h(ui.Stack, { gap: 2 }, ui.Line("Numbers that come from it stop working. Nothing in the warehouse itself changes."),
            h(ui.Actions, null,
              small("Remove", async () => { const gone = await store.removePlace(businessId, connection); if (gone.ok) open({}, { keep: true }); else setLeaving(false); }, { variant: "destructive", disabled: busy, loading: state.busy === `remove:${name}` }),
              small("Keep it", () => setLeaving(false)))))
        : h(ui.Actions, null,
            snowflake ? small("Change settings", () => setEditing(true), { disabled: busy }) : null,
            snowflake && ready && !setup ? small("Show setup command", () => store.showSetup(businessId, name), { disabled: busy, loading: state.busy === `setup:${name}` }) : null,
            canRemove ? small("Remove", () => setLeaving(true), { variant: "ghost", disabled: busy }) : null));
  }
  const dataFieldOrder = (key) => { const at = DATA_SNOWFLAKE_FIELDS.findIndex((f) => f.key === key); return at < 0 ? 99 : at; };

  function HomeDetail({ home }) {
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: rowMark(home.engine, dataEngineName(home.engine)), title: "Black 4's warehouse",
        description: home.provisioned ? "Ready. Your connected tools load here every night." : "Not set up yet. It's made when your first tool loads." })),
      ui.Paragraph(`It runs on ${dataEngineName(home.engine)}, in a space kept separate for your business. Your agents answer from it, and say how fresh each number is.`));
  }

  function DataView({ businessId, params = {}, compact = false, openExternal, openTab, copyText, registerCommands }) {
    useStore(); numbers?.useNumbers?.();
    const state = store.stateOf(businessId), able = permissions.loading || permissions.places, [draft, setDraft] = React.useState(false);
    const [place, setPlace] = React.useState(() => params.source ? { source: params.source } : params.place ? { place: params.place } : params.link ? { link: params.link }
      : numbers && params.number ? { number: params.number, ...(params.records ? { records: params.records, ...(params.record ? { record: params.record } : {}) } : {}) } : numbers && params.question ? { question: params.question } : numbers && params.section === "numbers" ? { section: "numbers" }
      : explorer && params.section === "explorer"
        ? { section: "explorer", ...(params.table ? { table: params.table } : {}), ...(params.layer ? { layer: params.layer } : {}) }
      : params.view === "snowflake" && permissions.manage ? { view: "snowflake" } : {});
    React.useEffect(() => { if (able) void store.load(businessId, { loading: permissions.loading, places: permissions.places }); }, [businessId]);
    React.useEffect(() => (permissions.loading ? store.watch(businessId) : undefined), [businessId]);
    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({ editing: place.view === "snowflake" || draft, getParams: () => place });
      return () => registerCommands(null);
    }, [registerCommands, place, draft]);
    // The sidebar row is the same for everyone, so this says who can help instead of vanishing.
    if (!able) return h(ui.PanelBody, null, h(ui.EmptyState, { glyph: "database", title: "Your role doesn't include data", description: "An admin at your company can see what's loading and where it lives.", frame: "none" }));
    const open = (next, { keep = false } = {}) => { if (!keep) store.dismiss(businessId); setPlace(next); };
    const source = place.source ? state.loading?.sources.find((s) => s.sourceKey === place.source) : null;
    const link = place.link ? state.loading?.exportLinks?.find((l) => l.linkId === place.link) : null;
    const connection = place.place && place.place !== "home" ? state.places?.connections.find((c) => c.name === place.place) : null;
    const home = place.place === "home" ? state.places?.home : null;
    const counting = !!(place.number || place.question), inside = counting || !!(place.source || place.link || place.place || place.view);
    const back = counting ? numbers.backOf(businessId, place) : { label: "Data", to: {} };
    const title = counting ? numbers.titleOf(businessId, place) : source?.tool ?? link?.tool ?? (connection ? dataPlaceName(connection) : home ? "Black 4's warehouse" : place.view ? "Connect Snowflake" : "Data");
    const shared = { businessId, state, open, openTab, openExternal, copyText }, notice = state.notice;
    const waiting = (place.source || place.link) && !state.loading && !state.loadingError || (place.place || place.view) && !state.places && !state.placesError;
    const problem = inside && !counting && (place.source || place.link ? !state.loading && state.loadingError : !state.places && state.placesError);
    const tabItems = [
      { value: "sources", label: "Sources" },
      ...(numbers ? [{ value: "numbers", label: "Numbers" }] : []),
      ...(explorer ? [{ value: "explorer", label: "Explorer" }] : []),
    ];
    const exploring = Boolean(explorer && place.section === "explorer");
    return h(React.Fragment, null,
      h(ui.PanelHeader, inside ? { title, navigation: h(ui.BackButton, { label: back.label, onClick: () => open(back.to) }) } : { title, glyph: "database" }),
      inside || tabItems.length < 2 ? null : h(ui.Toolbar, { flush: true }, h(ui.Tabs, { label: "Data", value: place.section ?? "sources", items: tabItems,
        onChange: (section) => open(section === "sources" ? {} : { section }) })),
      exploring
        ? h(ui.PanelFrame, null, h(explorer.ExplorerSection, {
            businessId, copyText, openExternal, sources: state.loading?.sources, compact,
            initialTable: place.table ?? null,
            initialLayer: place.layer ?? null,
            onTableChange: (table) => setPlace(table ? { section: "explorer", table } : { section: "explorer" }),
            onTableMissing: () => open({}),
          }))
        : h(ui.PanelBody, { key: JSON.stringify(place), narrow: true },
        counting || place.section === "numbers" ? h(numbers.NumbersSection, { businessId, place, open, openTab, openExternal, onDraft: setDraft })
        : h(React.Fragment, null, !notice ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" }) : ui.Line(notice.text, { role: "status" }),
        waiting ? h(ui.Skeleton, { layout: "list" })
          : problem ? h(ui.Failure, { message: problem, retry: () => store.load(businessId, { loading: permissions.loading, places: permissions.places, force: true }) })
          : place.view === "snowflake" ? h(ui.Stack, { gap: 4 }, ui.Paragraph("Black 4 reads your Snowflake metrics where they are and never changes anything. Ask whoever runs Snowflake for a service user with a read-only role."),
              h(SnowflakeForm, { businessId, state, onSaved: (name) => open({ place: name }), onCancel: () => open({}) }))
          : source ? h(SourceDetail, { key: source.sourceKey, ...shared, source })
          : link ? h(LinkDetail, { key: link.linkId, link, openExternal })
          : connection ? h(PlaceDetail, { key: connection.name, ...shared, connection })
          : home ? h(HomeDetail, { home })
          : inside ? h(ui.EmptyState, { title: "This isn't here any more", frame: "none", action: small("All data", () => open({})) })
          : h(ui.Stack, { gap: 4 }, permissions.loading ? h(Loading, shared) : null, permissions.places ? h(Places, shared) : null))));
  }
  return { DataView };
}
