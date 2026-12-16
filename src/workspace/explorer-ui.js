// ---- Data Explorer: Buzz UI kit screen inside Data --------------------------
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw controls.

function explorerScreens(React, store, { query: mayQuery = false } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const { QueryView } = explorerQueryScreens(React, store.query);
  const QUERY = Symbol("query");

  const layerSignal = (l) => {
    const tone = explorerLayerTone(l);
    return tone === "green" ? "good" : tone === "blue" ? "moving" : "off";
  };

  function TableDetail({ businessId, summary, detail, onBack, onQuery }) {
    React.useEffect(() => {
      if (summary?.name) void store.loadDetail(businessId, summary.name);
    }, [businessId, summary?.name]);

    const dataset = detail?.dataset ?? summary;
    const columns = explorerColumnsList(detail?.dataset?.columns);
    const columnCount = columns.length || dataset.column_count;

    return h(ui.Subview, {
      header: h(ui.PanelHeader, {
        title: dataset.name || dataset.table,
        navigation: onBack ? h(ui.BackButton, { label: "Explorer", onClick: onBack }) : undefined,
        actions: small("Refresh", () => void store.loadDetail(businessId, summary.name, { force: true }), { loading: Boolean(detail?.loading) }),
      }),
    },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          h(ui.StatusHeader, {
            mark: h(ui.GlyphTile, { glyph: "database", label: dataset.table || dataset.name }),
            title: dataset.table || dataset.name,
            detail: [detail?.dataset?.description, dataset.connector ? `Source: ${dataset.connector}` : null].filter(Boolean).join(" · ") || undefined,
            status: dataset.layer ? h(ui.SignalPill, { tone: layerSignal(dataset.layer) }, dataset.layer) : undefined,
            action: onQuery ? small("Query this table", () => onQuery(dataset.name || dataset.table), { variant: "prominent" }) : undefined,
          }),
          h(ui.CardGrid, { label: "Table stats", fit: true, min: "8rem" },
            h(ui.StatTile, { key: "rows", label: "Rows", value: explorerRowCount(dataset.row_count), words: true }),
            columnCount != null ? h(ui.StatTile, { key: "cols", label: "Columns", value: String(columnCount) }) : null,
            h(ui.StatTile, { key: "refreshed", label: "Last refreshed", value: activityWhen(dataset.last_refresh_at) || "Unknown", words: true })),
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

    const layerCounts = layers.filter((l) => l !== "all").map((l) => ({
      tone: layerSignal(l),
      label: l,
      count: datasets.filter((d) => d.layer === l).length,
    }));

    const controls = h(ui.Stack, { gap: 3 },
      !query.trim() && layer === "all" && layerCounts.length > 0
        ? h(ui.SignalSummary, { label: "Tables by layer", items: layerCounts })
        : null,
      h(ui.Actions, null,
        h(ui.SearchField, { width: "100%", label: "Search tables", placeholder: "Search tables, layers, or connectors…", value: query, onChange: setQuery }),
        small("Refresh", () => void store.load(businessId, { force: true }), { loading: state.loading }),
        mayQuery ? small("Write a query", () => setSelectedName(QUERY), { variant: "prominent" }) : null),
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
