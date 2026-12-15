// ---- Black 4 Team & Tools Panel Tab: Buzz UI kit views ----------------------
// Zero className, zero style, zero raw HTML controls.

function teamTabScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { resolveProfile, openAgentProfile } = helpers;

  function useStoreTick() {
    const [, setTick] = React.useState(0);
    const drawn = store.revision;
    React.useEffect(() => {
      const tick = () => setTick((n) => n + 1), off = store.subscribe(tick);
      if (store.revision !== drawn) tick(); // it changed between the draw and this
      return off;
    }, []);
    return drawn;
  }

  function TeamTabView({ businessId, openExternal }) {
    useStoreTick();
    const [query, setQuery] = React.useState("");

    React.useEffect(() => {
      if (businessId) void store.loadAll(businessId).catch(() => {});
    }, [businessId]);

    if (!businessId) {
      return h(ui.PanelBody, null,
        h(ui.EmptyState, { glyph: "user", title: "Choose a business", description: "Select a business above to view its agents and connections.", frame: "none" }));
    }

    const state = store.stateOf(businessId);
    const loading = (state?.bindingsLoading && !state.bindingsLoaded) && (state?.toolsLoading && !state.toolsLoaded);
    if (loading) {
      return h(ui.PanelBody, null, h(ui.Skeleton, { layout: "list" }));
    }

    const bindings = state?.bindings ?? [];
    const activeBindings = bindings.filter(b => !b.revokedAt);
    const matching = activeBindings.filter(b => [resolveProfile?.(b.agentKey)?.name, b.label, b.agentKey]
      .some(value => value?.toLowerCase().includes(query.trim().toLowerCase())));
    const discovery = state?.discovery ?? null;
    const tools = Array.isArray(discovery?.tools) ? discovery.tools : [];
    const unavailable = Array.isArray(discovery?.unavailableConnectors) ? discovery.unavailableConnectors : [];
    const wh = teamTabWarehouseSummary(discovery?.warehouse);

    const agentsSection = activeBindings.length
      ? h(ui.ListGroup, { label: "Agents", count: matching.length },
          ...matching.map((b) => {
            const profile = typeof resolveProfile === "function" ? resolveProfile(b.agentKey) : null;
            const displayName = profile?.name || b.label || teamTabShortKey(b.agentKey);
            const openRow = () => {
              if (typeof openAgentProfile === "function" && openAgentProfile(b.agentKey)) return;
              openExternal?.(teamTabPlatformUrl(businessId, "team"));
            };
            return h(ui.SelectRow, {
              key: `${b.agentKey}:${b.revision}`,
              avatar: h(ui.Avatar, {
                name: displayName,
                picture: profile?.picture ?? undefined,
                size: "compact",
                shape: "squircle",
              }),
              title: displayName,
              subtitle: [
                profile?.name && b.label && profile.name !== b.label ? b.label : null,
                b.principal?.email,
              ].filter(Boolean).join(" · ") || undefined,
              meta: b.lastUsedAt ? reviewsTabFormatAge(b.lastUsedAt) : undefined,
              onOpen: openRow,
            });
          }))
      : null;

    const connectionsSection = tools.length
      ? h(ui.ListGroup, { label: "Connections", count: tools.length },
          ...tools.map((conn) => {
            const label = conn.connector || conn.catalogId || "Connection";
            const logo = typeof bindingToolLogo === "function"
              ? bindingToolLogo(conn.connectionId, label, conn.connector || conn.catalogId)
              : null;
            return h(ui.SelectRow, {
              key: conn.connectionId || `${conn.connector}:${conn.catalogId}`,
              avatar: logo?.src
                ? h(ui.LogoTile, { src: logo.src, size: 32, title: label })
                : h(ui.GlyphTile, { glyph: "key", label }),
              title: label,
              subtitle: conn.account || teamTabConnectionAccess(conn),
              meta: conn.access?.writes ? "Read/Write" : "Read only",
              onOpen: openExternal ? () => openExternal(teamTabPlatformUrl(businessId, "tools")) : undefined,
            });
          }))
      : null;

    const settingsCard = h(ui.Group, null,
      state?.bindingsLoaded && !activeBindings.length
        ? h(ui.Row, {
            title: "Agents",
            description: "None bound yet",
            trailing: openExternal
              ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openExternal(teamTabPlatformUrl(businessId, "team")) }, "Add")
              : undefined,
          })
        : null,
      !tools.length
        ? h(ui.Row, {
            title: "Connected apps",
            description: "Connect Shopify, Google, HubSpot, and more",
            trailing: openExternal
              ? h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openExternal(teamTabPlatformUrl(businessId, "tools")) }, "Connect")
              : undefined,
          })
        : null,
      h(ui.Row, {
        title: "Data Warehouse",
        description: wh.detail,
        trailing: ui.Caption(wh.label),
      }),
      openExternal
        ? h(ui.Row, {
            title: "Team, roles & billing",
            description: "Invites, permissions, and plan",
            trailing: h(ui.Button, { size: "sm", variant: "subtle", onClick: () => openExternal(teamTabPlatformUrl(businessId, "team")) }, "Manage"),
          })
        : null);

    return h(ui.PanelBody, null,
      h(ui.Stack, { gap: 4 },
        unavailable.length > 0
          ? h(ui.Notice, { title: `${unavailable.length} connection${unavailable.length === 1 ? "" : "s"} need attention` },
              h(ui.Stack, { gap: 2 },
                ...unavailable.map((u) => ui.Line(`${u.connectorName}${u.detail ? ` — ${u.detail}` : ""}`)),
                openExternal
                  ? h(ui.Actions, null,
                      h(ui.Button, { size: "sm", variant: "prominent", onClick: () => openExternal(teamTabPlatformUrl(businessId, "tools")) }, "Reconnect"))
                  : null))
          : null,
        state?.bindingsError ? h(ui.Failure, { message: state.bindingsError, retry: () => store.loadAll(businessId, { force: true }).catch(() => {}) }) : null,
        state?.toolsError ? h(ui.Failure, { message: state.toolsError, retry: () => store.loadAll(businessId, { force: true }).catch(() => {}) }) : null,
        activeBindings.length ? h(ui.SearchField, { label: "Find an agent", placeholder: "Find an agent", value: query, onChange: setQuery }) : null,
        query && !matching.length ? ui.Caption("No matching agents") : null,
        agentsSection,
        connectionsSection,
        settingsCard));
  }

  return { TeamTabView };
}
