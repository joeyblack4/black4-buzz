// ---- Data Explorer: Buzz UI kit screen inside Data --------------------------
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw controls.

function explorerScreens(React, store, { query: mayQuery = false } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const { QueryView } = explorerQueryScreens(React, store.query);
  const QUERY = Symbol("query");

  function TableDetail({ businessId, summary, detail, onBack, onQuery }) {
    React.useEffect(() => {
      if (summary?.name) void store.loadDetail(businessId, summary.name);
    }, [businessId, summary?.name]);

    const dataset = detail?.dataset ?? summary;
    const columns = explorerColumnsList(detail?.dataset?.columns);

    return h(ui.Subview, {
      header: h(ui.PanelHeader, {
        title: dataset.name || dataset.table,
        navigation: onBack ? h(ui.BackButton, { label: "Explorer", onClick: onBack }) : undefined,
        actions: small("Refresh", () => void store.loadDetail(businessId, summary.name, { force: true }), { loading: Boolean(detail?.loading) }),
      }),
    },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          h(ui.Group, null,
            h(ui.Row, {
              title: dataset.table || dataset.name,
              description: detail?.dataset?.description || undefined,
              trailing: dataset.layer ? h(ui.Chip, { label: dataset.layer, tone: explorerLayerTone(dataset.layer) }) : undefined,
            }),
            dataset.connector ? h(ui.Row, { title: "Source", trailing: ui.Value(dataset.connector) }) : null,
            h(ui.Row, { title: "Rows", trailing: ui.Value(explorerRowCount(dataset.row_count)) }),
            h(ui.Row, { title: "Last refreshed", trailing: ui.Value(activityWhen(dataset.last_refresh_at) || "Unknown") })),
          onQuery ? h(ui.Actions, null, small("Query this table", () => onQuery(dataset.name || dataset.table))) : null,
          detail?.error ? h(ui.Failure, { message: detail.error, retry: () => void store.loadDetail(businessId, summary.name, { force: true }) }) : null,
          detail?.loading && !columns.length
            ? h(ui.Skeleton, { layout: "list" })
            : columns.length
              ? h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: `Columns (${columns.length})` }),
                  h(ui.Group, null, ...columns.map((col) => h(ui.Row, {
                    key: col.name,
                    title: col.name,
                    description: col.description || undefined,
                    trailing: col.type ? ui.Value(col.type) : undefined,
                  }))))
              : detail && !detail.loading
                ? ui.Line("No column definitions returned for this table.")
                : null)));
  }

  function ExplorerSection({ businessId, compact = false, copyText }) {
    useStore();
    const state = store.stateOf(businessId);
    const [layer, setLayer] = React.useState("all");
    const [query, setQuery] = React.useState("");
    const [selectedName, setSelectedName] = React.useState(null);

    React.useEffect(() => {
      setSelectedName(null);
      void store.load(businessId);
    }, [businessId]);

    const datasets = state.datasets ?? [];
    const layers = explorerLayers(datasets);
    const filtered = explorerFilterDatasets(datasets, { layer, query });
    const selected = typeof selectedName === "string" ? datasets.find((d) => d.name === selectedName) ?? null : null;
    const detail = selected ? state.details.get(selected.name) : null;

    const ask = mayQuery ? (name) => { store.query.write(businessId, explorerTableSql(name)); setSelectedName(QUERY); } : undefined;
    const queryPage = (onBack) => h(ui.Subview, { header: h(ui.PanelHeader, { title: "Query", navigation: onBack ? h(ui.BackButton, { label: "Explorer", onClick: onBack }) : undefined }) },
      h(ui.PanelBody, null, h(QueryView, { businessId, copyText })));

    if (compact && mayQuery && selectedName === QUERY) return queryPage(() => setSelectedName(null));
    if (compact && selected) {
      return h(TableDetail, { businessId, summary: selected, detail, onBack: () => setSelectedName(null), onQuery: ask });
    }

    const controls = h(ui.Stack, { gap: 2 },
      h(ui.Actions, null,
        h(ui.SearchField, { width: "100%", label: "Search tables", placeholder: "Search tables, layers, or connectors…", value: query, onChange: setQuery }),
        small("Refresh", () => void store.load(businessId, { force: true }), { loading: state.loading }),
        mayQuery ? small("Write a query", () => setSelectedName(QUERY)) : null),
      layers.length > 2
        ? h(ui.FilterPills, {
            label: "Layer",
            value: layer,
            items: layers.map((l) => ({ value: l, label: l === "all" ? `All (${datasets.length})` : l })),
            onChange: setLayer,
          })
        : null);

    const listBody = state.loading && !state.datasets
      ? h(ui.Skeleton, { layout: "list" })
      : state.error && !state.datasets
        ? h(ui.Failure, { message: state.error, retry: () => void store.load(businessId, { force: true }) })
        : !filtered.length
          ? h(ui.EmptyState, {
              glyph: "database",
              title: datasets.length ? "No matching tables" : "No warehouse tables yet",
              description: datasets.length ? "Try clearing the search or layer filter." : "Load a source under Sources to see its tables and columns here.",
              frame: "none",
            })
          : h(ui.ListGroup, null, ...filtered.map((d) => h(ui.SelectRow, {
              key: d.name || d.table,
              title: d.name || d.table,
              subtitle: [d.connector, explorerRowCount(d.row_count), d.column_count != null ? `${d.column_count} cols` : null].filter(Boolean).join(" · "),
              meta: activityWhen(d.last_refresh_at),
              chips: d.layer ? [{ label: d.layer, tone: explorerLayerTone(d.layer) }] : undefined,
              selected: selectedName === d.name,
              onOpen: () => setSelectedName(d.name),
            })));

    if (compact) {
      return h(ui.Stack, { gap: 4 }, controls, listBody);
    }

    return h(ui.Split, {
      label: "Warehouse tables",
      listHeader: controls,
      list: listBody,
      showing: Boolean(selected) || (mayQuery && selectedName === QUERY),
      detail: (narrow) => mayQuery && selectedName === QUERY ? queryPage(narrow ? () => setSelectedName(null) : undefined) : selected
        ? h(TableDetail, { businessId, summary: selected, detail, onBack: narrow ? () => setSelectedName(null) : undefined, onQuery: ask })
        : h(ui.PanelBody, { narrow: true },
            h(ui.EmptyState, {
              glyph: "database",
              title: "Choose a table",
              description: "Inspect columns, row counts, and freshness for every dataset in your warehouse.",
              frame: "none",
            })),
    });
  }

  return { ExplorerSection };
}
