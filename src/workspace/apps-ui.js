// ---- Business Apps (Managed Apps): Buzz UI kit screen inside Tools ----------
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw controls.

function appsScreens(React, store, { canManage = false } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  function AppDetail({ businessId, app, detail, state, onBack }) {
    const [recordId, setRecordId] = React.useState(null);
    React.useEffect(() => {
      setRecordId(null);
      if (app?.pluginId) void store.loadApp(businessId, app.pluginId);
    }, [businessId, app?.pluginId]);

    const data = detail?.data;
    const records = Array.isArray(data?.page?.records) ? data.page.records : [];
    const actions = appsActionsList(data?.actions);
    const activeRecord = recordId ? state.records.get(`${app.pluginId}:${recordId}`) : null;

    const pickRecord = (id) => {
      setRecordId(id);
      void store.loadRecord(businessId, app.pluginId, id);
    };

    return h(ui.Subview, {
      header: h(ui.PanelHeader, {
        title: app.name || app.pluginId,
        navigation: onBack ? h(ui.BackButton, { label: "Apps", onClick: onBack }) : undefined,
        actions: small("Refresh", () => void store.loadApp(businessId, app.pluginId, { force: true }), { loading: Boolean(detail?.loading) }),
      }),
    },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          state.notice
            ? (state.notice.tone === "problem"
                ? h(ui.Failure, { message: state.notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" })
                : ui.Line(state.notice.text, { role: "status" }))
            : null,
          detail?.error ? h(ui.Failure, { message: detail.error, retry: () => void store.loadApp(businessId, app.pluginId, { force: true }) }) : null,
          detail?.loading && !data
            ? h(ui.Skeleton, { layout: "list" })
            : data
              ? h(ui.Stack, { gap: 4 },
                  h(ui.StatusHeader, {
                    mark: h(ui.GlyphTile, { glyph: "sparkles", label: data.name || app.name }),
                    title: data.name || app.name,
                    detail: data.version ? `Release ${data.version}` : app.pluginId,
                    status: h(ui.SignalPill, { tone: data.health?.state === "failed" ? "attention" : "good" }, appsHealthChip(data).label),
                  }),
                  data.health?.state === "failed"
                    ? h(ui.Callout, {
                        tone: "bad",
                        eyebrow: "Latest failure",
                        title: data.health.message || data.health.errorCode || "App error",
                        action: canManage && data.canRecover
                          ? h(ui.Actions, null,
                              small("Retry", () => void store.recover(businessId, app.pluginId, { action: "retry", expectedVersion: data.version }), { variant: "prominent", loading: state.busy === `${app.pluginId}:retry` }),
                              data.rollbackTo
                                ? small("Roll back", () => void store.recover(businessId, app.pluginId, { action: "rollback", expectedVersion: data.version }), { loading: state.busy === `${app.pluginId}:rollback` })
                                : null)
                          : undefined,
                      })
                    : null,
                  actions.length
                    ? h(ui.Stack, { gap: 2 },
                        h(ui.SectionTitle, { title: "Available actions", subtitle: "Actions agents and people can run through this app." }),
                        h(ui.Group, null, ...actions.map((act) => h(ui.Row, {
                          key: act.id,
                          title: act.label,
                          description: act.description || undefined,
                          trailing: h(ui.SignalPill, { tone: act.mode === "read" ? "moving" : "off" }, act.mode),
                        }))))
                    : null,
                  h(ui.Stack, { gap: 2 },
                    h(ui.SectionTitle, { title: `Records (${records.length})` }),
                    records.length
                      ? h(ui.ListGroup, null, ...records.map((rec) => h(ui.SelectRow, {
                          key: rec.recordId,
                          title: rec.label || rec.recordId,
                          subtitle: `Rev ${rec.revision}`,
                          meta: activityWhen(rec.updatedAt),
                          selected: recordId === rec.recordId,
                          onOpen: () => pickRecord(rec.recordId),
                        })))
                      : ui.Line("No records saved in this app yet."),
                    data.page?.next
                      ? h(ui.Actions, null, small("Next page", () => void store.loadApp(businessId, app.pluginId, { after: data.page.next }), { loading: Boolean(detail?.loading) }))
                      : null),
                  recordId
                    ? h(ui.Stack, { gap: 2 },
                        h(ui.SectionTitle, { title: "Selected record" }),
                        activeRecord?.loading
                          ? h(ui.Skeleton, { layout: "list" })
                          : activeRecord?.error
                            ? h(ui.Failure, { message: activeRecord.error })
                            : activeRecord?.data
                              ? h(ui.Group, null, ...appsRecordEntries(activeRecord.data.values).map((entry) => h(ui.Row, {
                                  key: entry.key,
                                  title: entry.key,
                                  trailing: ui.Value(entry.value),
                                })))
                              : null)
                    : null)
              : null)));
  }

  function AppsSection({ businessId, compact = false }) {
    useStore();
    const state = store.stateOf(businessId);
    const [selectedId, setSelectedId] = React.useState(null);

    React.useEffect(() => {
      setSelectedId(null);
      void store.load(businessId);
    }, [businessId]);

    const apps = state.apps ?? [];
    const selected = selectedId ? apps.find((a) => a.pluginId === selectedId) ?? null : null;
    const detail = selected ? state.details.get(selected.pluginId) : null;

    if (compact && selected) {
      return h(AppDetail, { businessId, app: selected, detail, state, onBack: () => setSelectedId(null) });
    }

    const listBody = state.loading && !state.apps
      ? h(ui.Skeleton, { layout: "list" })
      : state.error && !state.apps
        ? h(ui.Failure, { message: state.error, retry: () => void store.load(businessId, { force: true }) })
        : !apps.length
          ? h(ui.EmptyState, {
              glyph: "sparkles",
              title: "No business apps yet",
              description: "Custom apps built for this business appear here once approved in Reviews.",
              frame: "none",
            })
          : h(ui.ListGroup, null, ...apps.map((app) => h(ui.SelectRow, {
              key: app.pluginId,
              avatar: h(ui.GlyphTile, { glyph: "sparkles", label: app.name || app.pluginId }),
              title: app.name || app.pluginId,
              subtitle: app.presentation?.summary || app.pluginId,
              selected: selectedId === app.pluginId,
              onOpen: () => setSelectedId(app.pluginId),
            })));

    if (compact) {
      return h(ui.Stack, { gap: 4 },
        h(ui.Actions, null, small("Refresh", () => void store.load(businessId, { force: true }), { loading: state.loading })),
        listBody);
    }

    return h(ui.Split, {
      label: "Business apps",
      listHeader: h(ui.Actions, null, small("Refresh", () => void store.load(businessId, { force: true }), { loading: state.loading })),
      list: listBody,
      showing: Boolean(selected),
      detail: (narrow) => selected
        ? h(AppDetail, { businessId, app: selected, detail, state, onBack: narrow ? () => setSelectedId(null) : undefined })
        : h(ui.PanelBody, { narrow: true },
            h(ui.EmptyState, {
              glyph: "sparkles",
              title: "Choose an app",
              description: "Inspect records, available actions, and live health for your business's apps.",
              frame: "none",
            })),
    });
  }

  return { AppsSection };
}
