// ---- Data Explorer: Buzz UI kit screen inside Data --------------------------
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw controls.

function explorerScreens(React, store, { query: mayQuery = false } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const { QueryView, oneRow, rowsTable } = explorerQueryScreens(React, store.query);
  const QUERY = Symbol("query");
  const mark = (source) => {
    const logo = source.id && typeof bindingToolLogo === "function" ? bindingToolLogo(source.id, source.label, source.id) : null;
    return logo?.src ? h(ui.LogoTile, { src: logo.src, size: 32, title: source.label }) : h(ui.GlyphTile, { glyph: "database", label: source.label });
  };

  function TableDetail({ businessId, summary, sources, detail, onBack, onQuery, onSelectTable, openExternal }) {
    const name = explorerTableName(summary), [open, setOpen] = React.useState(null);
    const [csvBusy, setCsvBusy] = React.useState(false), [csvError, setCsvError] = React.useState("");
    const read = (force) => void store.loadDetail(businessId, summary, { force, rows: mayQuery });
    React.useEffect(() => { setOpen(null); setCsvError(""); read(false); }, [businessId, name]);

    const dataset = detail?.dataset ?? summary, ready = explorerIsReady(summary), source = explorerSource(summary, sources);
    const columns = explorerColumnsList(detail?.dataset?.columns), sample = mayQuery ? explorerSample(detail?.dataset?.sample) : null;
    const rows = explorerRowCount(dataset.row_count), row = open === null ? null : sample?.rows[open];
    const colStats = (col) => {
      const parts = [
        col.description || null,
        col.null_pct != null ? `${Math.round(col.null_pct)}% null` : null,
        col.approx_unique != null ? `~${col.approx_unique.toLocaleString("en-US")} unique` : null,
        col.min != null && col.max != null ? `${col.min} → ${col.max}` : null,
      ].filter(Boolean);
      return parts.join(" · ") || undefined;
    };
    const columnRows = () => h(ui.Group, null, ...columns.map((col) => h(ui.Row, { key: col.name, title: col.name, description: colStats(col), trailing: col.type ? ui.Value(explorerKind(col.type)) : undefined })));
    const downloadCsv = async () => {
      if (csvBusy || typeof store.csvLink !== "function" || !openExternal) return;
      setCsvBusy(true); setCsvError("");
      try {
        const res = await store.csvLink(businessId, name);
        openExternal(res.url);
      } catch (err) {
        setCsvError(String(err?.message ?? err ?? "Couldn't download CSV."));
      } finally { setCsvBusy(false); }
    };
    const lineage = detail?.dataset?.lineage;
    const dependsOn = Array.isArray(lineage?.depends_on) ? lineage.depends_on : [];
    const referencedBy = Array.isArray(lineage?.referenced_by) ? lineage.referenced_by : [];
    const activity = Array.isArray(detail?.dataset?.activity) ? detail.dataset.activity : [];

    return h(ui.Subview, {
      header: h(ui.PanelHeader, {
        // Beside the list there's no way back to draw, so the name leads the page itself.
        title: onBack ? explorerTitle(summary) : undefined,
        navigation: onBack ? h(ui.BackButton, { label: "Explorer", onClick: onBack }) : undefined,
        actions: h(ui.IconButton, { label: "Refresh", glyph: "refresh", onClick: () => read(true), disabled: Boolean(detail?.loading) }),
      }),
    },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          h(ui.StatusHeader, {
            mark: ready ? h(ui.GlyphTile, { glyph: "database", label: "Ready to use", tone: "blue" }) : mark(source),
            title: onBack ? undefined : explorerTitle(summary),
            status: ready ? h(ui.SignalPill, { tone: "good" }, "Ready to use") : h(ui.SignalPill, { tone: "off" }, `As ${source.id ? source.label : "its tool"} sent it`),
            detail: [rows, activityWhen(dataset.last_refresh_at) ? `Updated ${activityWhen(dataset.last_refresh_at)}` : "Never updated"].filter(Boolean).join(" · "),
            action: (onQuery || (openExternal && typeof store.csvLink === "function"))
              ? h(ui.Actions, null,
                  onQuery ? small("Query this table", () => onQuery(name), { variant: "brand" }) : null,
                  openExternal && typeof store.csvLink === "function" ? small("Download CSV", downloadCsv, { loading: csvBusy, disabled: csvBusy }) : null)
              : undefined,
          }),
          csvError ? ui.ErrorLine(csvError) : null,
          dataset.description ? ui.Paragraph(dataset.description) : null,
          detail?.error ? h(ui.Failure, { message: detail.error, retry: () => read(true) }) : null,
          detail?.loading && !columns.length ? h(ui.Skeleton, { layout: "list" })
            : row ? oneRow(sample.columns, row, open, () => setOpen(null))
            : h(React.Fragment, null,
              sample ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Some of its rows" }), rowsTable("Some of its rows", sample.columns, sample.rows, setOpen)) : null,
              columns.length ? sample ? h(ui.Disclosure, { title: `Columns (${columns.length})` }, columnRows()) : h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: `Columns (${columns.length})` }), columnRows())
                : detail && !detail.loading && !detail.error ? ui.Line("Black 4 can't list this table's columns.") : null),
          dependsOn.length || referencedBy.length
            ? h(ui.Disclosure, { title: `Lineage (${dependsOn.length + referencedBy.length})` },
                h(ui.Stack, { gap: 2 },
                  dependsOn.length ? h(ui.ListGroup, { label: "Depends on" }, ...dependsOn.map((dep) => h(ui.SelectRow, { key: dep, title: dep, onOpen: onSelectTable ? () => onSelectTable(dep) : undefined }))) : null,
                  referencedBy.length ? h(ui.ListGroup, { label: "Referenced by" }, ...referencedBy.map((ref) => h(ui.SelectRow, { key: ref, title: ref, onOpen: onSelectTable ? () => onSelectTable(ref) : undefined }))) : null))
            : null,
          detail?.dataset?.transform_sql
            ? h(ui.Disclosure, { title: "Transform SQL", glyph: "settings" }, ui.Pre(detail.dataset.transform_sql))
            : null,
          activity.length
            ? h(ui.Disclosure, { title: `Recent activity (${activity.length})` },
                h(ui.Group, null, ...activity.slice(0, 15).map((evt, idx) => h(ui.Row, {
                  key: evt.id || idx,
                  title: evt.event || evt.action || evt.status || "Update",
                  description: [evt.detail || evt.message, evt.at ? activityWhen(evt.at) : null].filter(Boolean).join(" · ") || undefined,
                }))))
            : null,
          mayQuery ? ui.Caption(`In a query, call it ${name}.`) : null)));
  }

  function ExplorerSection({ businessId, sources, compact = false, copyText, openExternal = null, initialTable = null, initialLayer = null, onTableChange = null, onTableMissing = null }) {
    useStore();
    const state = store.stateOf(businessId);
    const targetKey = initialTable ? `${businessId}|${initialLayer ?? ""}|${initialTable}` : "";
    const initialMatch = initialTable && Array.isArray(state.datasets)
      ? explorerFindDataset(state.datasets, { table: initialTable, layer: initialLayer })
      : null;
    const [view, setView] = React.useState(() => (initialMatch ? (explorerIsReady(initialMatch) ? "ready" : "tools") : "ready"));
    const [query, setQuery] = React.useState("");
    const [selectedName, setSelectedName] = React.useState(() => (initialMatch ? explorerTableName(initialMatch) : null));
    // Back from a table finds the list as it was left: the tools opened, and how far down.
    const kept = React.useRef({ open: {}, places: {} }).current;
    const prevBusiness = React.useRef(businessId);
    const applied = React.useRef(initialMatch ? targetKey : "");

    React.useEffect(() => {
      if (prevBusiness.current !== businessId) {
        prevBusiness.current = businessId;
        setSelectedName(null);
      }
      void store.load(businessId);
    }, [businessId]);

    React.useEffect(() => {
      if (!targetKey || applied.current === targetKey) return;
      if (!Array.isArray(state.datasets) && !state.error) return;
      applied.current = targetKey;
      const hit = Array.isArray(state.datasets)
        ? explorerFindDataset(state.datasets, { table: initialTable, layer: initialLayer })
        : null;
      if (hit) {
        setView(explorerIsReady(hit) ? "ready" : "tools");
        setSelectedName(explorerTableName(hit));
      } else {
        onTableMissing?.();
      }
    }, [targetKey, state.datasets, state.error, initialTable, initialLayer]);

    const selectTable = (name) => {
      applied.current = typeof name === "string" ? `${businessId}||${name}` : "";
      setSelectedName(name);
      onTableChange?.(typeof name === "string" ? name : null);
    };

    const datasets = state.datasets ?? [], wanted = query.trim();
    const all = explorerGroups(datasets, sources), fromTools = datasets.length - all.ready.length;
    // A search looks everywhere, so nobody has to guess which side a table is on.
    const found = wanted ? explorerGroups(explorerFilterDatasets(datasets, { query: wanted, sources }), sources) : all;
    const both = all.ready.length > 0 && fromTools > 0, side = both ? view : all.ready.length ? "ready" : "tools";
    const selected = typeof selectedName === "string" ? datasets.find((d) => explorerTableName(d) === selectedName) ?? null : null;
    const detail = selected ? state.details.get(selectedName) : null;
    const waitingBookmark = Boolean(targetKey && applied.current !== targetKey && !Array.isArray(state.datasets) && !state.error);

    const ask = mayQuery ? (name) => { store.query.write(businessId, explorerTableSql(name)); selectTable(QUERY); } : undefined;
    const queryPage = (onBack) => h(ui.Subview, { header: h(ui.PanelHeader, { title: "Query", navigation: onBack ? h(ui.BackButton, { label: "Explorer", onClick: onBack }) : undefined }) },
      h(ui.PanelBody, null, h(QueryView, { businessId, copyText })));
    const table = (onBack) => h(TableDetail, { key: selectedName, businessId, summary: selected, sources, detail, onBack, onQuery: ask, openExternal, onSelectTable: (t) => { const hit = explorerFindDataset(datasets, { table: t }); if (hit) selectTable(explorerTableName(hit)); } });

    if (compact && mayQuery && selectedName === QUERY) return queryPage(() => selectTable(null));
    if (compact && selected) return table(() => selectTable(null));

    const da = state.dataAccess;
    const accessParts = da ? [
      Array.isArray(da.hiddenAreas) && da.hiddenAreas.length ? `Hidden areas: ${da.hiddenAreas.join(", ")}` : null,
      da.rowScope ? `Row scope: ${da.rowScope}` : null,
      da.columnScope ? `Column scope: ${da.columnScope}` : null,
      da.note || null,
    ].filter(Boolean) : [];
    const accessBanner = accessParts.length ? h(ui.Notice, { title: "Scoped data access" }, ui.Line(accessParts.join(" · "))) : null;

    const controls = h(ui.Stack, { gap: 3 },
      accessBanner,
      h(ui.Actions, null,
        h(ui.SearchField, { width: "100%", label: "Search tables", placeholder: "Search your data, like orders or visits", value: query, onChange: setQuery }),
        mayQuery ? small("Write a query", () => selectTable(QUERY)) : null,
        h(ui.IconButton, { label: "Refresh", glyph: "refresh", onClick: () => void store.load(businessId, { force: true }), disabled: state.loading })),
      both && !wanted ? h(ui.FilterPills, { label: "Which tables", value: side, onChange: setView,
        items: [{ value: "ready", label: `Ready to use (${all.ready.length})` }, { value: "tools", label: `Straight from your tools (${fromTools})` }] }) : null);

    const rowOf = (d, source) => h(ui.SelectRow, {
      key: explorerTableName(d),
      title: explorerTitle(d),
      subtitle: explorerIsReady(d) ? explorerGist(d.description) || explorerTableName(d) : [explorerRowCount(d.row_count), explorerTableName(d)].filter(Boolean).join(" · "),
      meta: activityWhen(d.last_refresh_at),
      quiet: d.row_count === 0,
      avatar: source && wanted ? mark(source) : undefined,
      selected: selectedName === explorerTableName(d),
      onOpen: () => selectTable(explorerTableName(d)),
    });
    const few = fromTools <= 12;
    const toolGroups = found.tools.map((group) => wanted || few
      ? h(ui.ListGroup, { key: group.label, label: group.label, count: group.tables.length }, ...group.tables.map((d) => rowOf(d, group)))
      : h(ui.Disclosure, { key: group.label, title: group.label, summary: toolsPlural(group.tables.length, "table", "tables"), defaultOpen: !!kept.open[group.label], onToggle: (open) => { kept.open[group.label] = open; } }, h(ui.ListGroup, null, ...group.tables.map((d) => rowOf(d)))));
    const readyList = found.ready.length ? h(ui.ListGroup, wanted && found.tools.length ? { label: "Ready to use", count: found.ready.length } : null, ...found.ready.map((d) => rowOf(d))) : null;

    const listBody = (state.loading || waitingBookmark) && !state.datasets
      ? h(ui.Skeleton, { layout: "list" })
      : state.error && !state.datasets
        ? h(ui.Failure, { message: state.error, retry: () => void store.load(businessId, { force: true }) })
        : !found.ready.length && !found.tools.length
          ? h(ui.EmptyState, {
              glyph: "database",
              title: datasets.length ? `Nothing matches “${wanted}”` : "No data here yet",
              description: datasets.length ? "Try another word, or the name of the tool it came from." : "Once a tool loads under Sources, its tables show up here.",
              frame: "none",
            })
          : h(ui.Stack, { gap: 3 }, wanted ? [readyList, ...toolGroups] : side === "ready" ? readyList : toolGroups);

    const place = (kept.places[`${businessId}/${side}/${wanted}`] ??= { top: 0 });
    if (compact) return h(ui.PanelBody, { place }, h(ui.Stack, { gap: 4 }, controls, listBody));

    return h(ui.Split, {
      label: "Tables",
      place,
      listHeader: controls,
      list: listBody,
      showing: Boolean(selected) || (mayQuery && selectedName === QUERY),
      detail: (narrow) => { const back = narrow ? () => selectTable(null) : undefined; return mayQuery && selectedName === QUERY ? queryPage(back) : selected ? table(back)
        : h(ui.PanelBody, { narrow: true },
            h(ui.EmptyState, {
              glyph: "database",
              title: "Choose a table",
              description: mayQuery ? "See some of its rows, what each column holds and how fresh it is." : "See what each column holds and how fresh it is.",
              frame: "none",
            })); },
    });
  }

  return { ExplorerSection };
}
