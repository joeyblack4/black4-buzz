// ---- Agent Activity: Buzz UI kit screen inside Jobs -------------------------
// Drawn strictly with kit/buzz-ui.js: zero className, zero style, zero raw controls.

function activityScreens(React, store, { openCoreReview } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  const kindSignal = (kind) => (kind === "change_published" || kind === "channel_action" ? "good" : kind === "review_published" || kind === "review_decided" ? "moving" : kind === "agent_write" ? "attention" : "off");

  function EventDetail({ event, businessId, onBack, openTab, openExternal }) {
    const link = event.link;
    const openLink = () => {
      if (!link) return;
      const target = typeof workspaceChatTarget === "function" ? workspaceChatTarget(link) : null;
      if (target && openTab && target.business === businessId) {
        openTab(target.tab, { params: target.doc ? { path: target.doc } : target.job ? { job: target.job } : target.goal ? { goal: target.goal } : {} });
        return;
      }
      if (typeof reviewLocator === "function" && reviewLocator(link) && openCoreReview) {
        openCoreReview(link, null, businessId);
        return;
      }
      if (openExternal) openExternal(link);
    };

    return h(ui.Subview, {
      header: h(ui.PanelHeader, {
        title: event.kindLabel || "Activity",
        navigation: onBack ? h(ui.BackButton, { label: "Activity", onClick: onBack }) : undefined,
        actions: link ? small("Open", openLink, { variant: "prominent" }) : undefined,
      }),
    },
      h(ui.PanelBody, { narrow: true },
        h(ui.Stack, { gap: 4 },
          h(ui.StatusHeader, {
            mark: h(ui.GlyphTile, { glyph: "clock", label: event.kindLabel || "Activity" }),
            title: event.subject || event.kindLabel || "Event",
            detail: event.outcome || undefined,
            status: h(ui.SignalPill, { tone: kindSignal(event.kind) }, event.kindLabel || event.kind),
          }),
          h(ui.Group, null,
            h(ui.Row, { title: "When", trailing: ui.Value(activityWhen(event.at) || event.at || "—") }),
            event.agent ? h(ui.Row, { title: "Agent", trailing: ui.Value(event.agent) }) : null,
            event.model ? h(ui.Row, { title: "Model", trailing: ui.Value(event.model) }) : null,
            event.harness ? h(ui.Row, { title: "Harness", trailing: ui.Value(event.harness) }) : null,
            event.person ? h(ui.Row, { title: "Person", trailing: ui.Value(event.person) }) : null,
            event.requestedBy ? h(ui.Row, { title: "Requested by", trailing: ui.Value(event.requestedBy) }) : null,
            event.verifiedPublisher?.person
              ? h(ui.Row, { title: "Verified publisher", trailing: ui.Value(event.verifiedPublisher.person) })
              : null))));
  }

  function ActivityView({ businessId, compact = false, openTab, openExternal }) {
    useStore();
    const state = store.stateOf(businessId);
    const [filter, setFilter] = React.useState("all");
    const [query, setQuery] = React.useState("");
    const [selectedId, setSelectedId] = React.useState(null);

    React.useEffect(() => {
      setSelectedId(null);
      void store.load(businessId);
    }, [businessId]);

    const totals = activityTotals(state.data);
    const filtered = activityFilterEvents(state.events, { filter, query });
    const selected = selectedId ? filtered.find((e) => e.id === selectedId) ?? state.events.find((e) => e.id === selectedId) ?? null : null;
    const byAgent = Array.isArray(state.data?.byAgent) ? state.data.byAgent : [];
    const byModel = Array.isArray(state.data?.byModel) ? state.data.byModel : [];

    if (compact && selected) {
      return h(EventDetail, { event: selected, businessId, onBack: () => setSelectedId(null), openTab, openExternal });
    }

    const rowVolume = (row) => (Number(row.published) || 0) + (Number(row.wentLive) || 0) + (Number(row.contextEdits) || 0) + (Number(row.agentWrites) || 0);
    const breakdownItems = (rows, keyField, fallback) => [...rows]
      .sort((a, b) => rowVolume(b) - rowVolume(a))
      .map((row, idx) => ({
        id: row[keyField] || String(idx),
        label: row[keyField] || fallback,
        value: rowVolume(row),
        text: `${rowVolume(row)}${row.approvalRate != null ? ` · ${Math.round(row.approvalRate * 100)}% ok` : ""}`,
      }));

    const directEdits = totals.contextEdits + totals.agentWrites;
    const summary = state.data
      ? h(ui.Stack, { gap: 3 },
          h(ui.Section, {
            title: "Last 28 days",
            glyph: "clock",
            action: small("Refresh", () => void store.load(businessId, { force: true }), { loading: state.loading }),
          },
          h(ui.CardGrid, { label: "Last 28 days activity", fit: true, min: "7.5rem" },
            h(ui.StatTile, { key: "published", label: "Published", value: totals.published.toLocaleString("en-US") }),
            h(ui.StatTile, {
              key: "decided",
              label: "Decided",
              value: totals.decided.toLocaleString("en-US"),
              note: totals.approvalRate !== null ? `${totals.approvalRate}% approved` : undefined,
            }),
            h(ui.StatTile, {
              key: "live",
              label: "Went live",
              value: totals.wentLive.toLocaleString("en-US"),
              status: totals.wentLive > 0 ? { tone: "good", label: "Shipped" } : undefined,
            }),
            directEdits > 0 ? h(ui.StatTile, {
              key: "direct",
              label: "Direct edits",
              value: directEdits.toLocaleString("en-US"),
              note: `${totals.contextEdits} context · ${totals.agentWrites} writes`,
            }) : null)),
          byAgent.length
            ? h(ui.Disclosure, { title: `By agent (${byAgent.length})`, glyph: "sparkles" },
                h(ui.Stack, { gap: 3 },
                  byAgent.length > 1 ? h(ui.BarList, { label: "Activity by agent", items: breakdownItems(byAgent, "agent", "Unknown agent") }) : null,
                  h(ui.Group, null, ...byAgent.map((row, idx) => h(ui.Row, {
                    key: row.agent || idx,
                    title: row.agent || "Unknown agent",
                    description: `${row.published} reviews · ${row.wentLive} live · ${row.contextEdits} context · ${row.agentWrites} writes`,
                    trailing: row.approvalRate != null ? h(ui.SignalPill, { tone: row.approvalRate >= 0.7 ? "good" : "attention" }, `${Math.round(row.approvalRate * 100)}%`) : undefined,
                  })))))
            : null,
          byModel.length
            ? h(ui.Disclosure, { title: `By model (${byModel.length})`, glyph: "bulb" },
                h(ui.Stack, { gap: 3 },
                  byModel.length > 1 ? h(ui.BarList, { label: "Activity by model", items: breakdownItems(byModel, "model", "Unspecified") }) : null,
                  h(ui.Group, null, ...byModel.map((row, idx) => h(ui.Row, {
                    key: row.model || idx,
                    title: row.model || "Unspecified",
                    description: `${row.published} reviews · ${row.wentLive} live · ${row.contextEdits} context · ${row.agentWrites} writes`,
                    trailing: row.approvalRate != null ? h(ui.SignalPill, { tone: row.approvalRate >= 0.7 ? "good" : "attention" }, `${Math.round(row.approvalRate * 100)}%`) : undefined,
                  })))))
            : null)
      : null;

    const controls = h(ui.Stack, { gap: 2 },
      h(ui.SearchField, { width: "100%", label: "Filter activity", placeholder: "Search agent, model, subject, or person…", value: query, onChange: setQuery }),
      h(ui.Tabs, { variant: "segmented", label: "Activity kind", value: filter, items: ACTIVITY_FILTER_GROUPS, onChange: setFilter }));

    const listBody = state.loading && !state.data
      ? h(ui.Skeleton, { layout: "list" })
      : state.error && !state.data
        ? h(ui.Failure, { message: state.error, retry: () => void store.load(businessId, { force: true }) })
        : !filtered.length
          ? h(ui.EmptyState, {
              glyph: "clock",
              title: state.events.length ? "No matching activity" : "No agent activity yet",
              description: state.events.length ? "Try clearing the filter or search." : "Reviews, context edits, and live actions will appear here as agents work.",
              frame: "none",
            })
          : h(ui.Stack, { gap: 3 },
              h(ui.ListGroup, null, ...filtered.map((item) => h(ui.SelectRow, {
                key: item.id,
                title: item.subject || item.kindLabel || "Activity",
                subtitle: activityActorLine(item) || undefined,
                meta: activityWhen(item.at),
                chips: [{ label: item.kindLabel || item.kind, tone: activityKindTone(item.kind) }],
                selected: selectedId === item.id,
                onOpen: () => setSelectedId(item.id),
              }))),
              state.nextBefore
                ? h(ui.Actions, null, small("Load older", () => void store.loadMore(businessId), { loading: state.loadingMore }))
                : null);

    if (compact) {
      return h(ui.PanelBody, null, h(ui.Stack, { gap: 4 }, summary, controls, listBody));
    }

    return h(ui.Split, {
      label: "Agent activity",
      listHeader: controls,
      list: h(ui.Stack, { gap: 4 }, summary, listBody),
      showing: Boolean(selected),
      detail: (narrow) => selected
        ? h(EventDetail, { event: selected, businessId, onBack: narrow ? () => setSelectedId(null) : undefined, openTab, openExternal })
        : h(ui.PanelBody, { narrow: true },
            h(ui.EmptyState, {
              glyph: "clock",
              title: "Select an event",
              description: "Inspect who ran it, which model was used, and jump straight to the underlying Review or Context doc.",
              frame: "none",
            })),
    });
  }

  return { ActivityView };
}
