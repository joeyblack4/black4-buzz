// ---- Black 4 You: who you are here, the agents that act for you, and your own accounts ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function youTabScreens(React, store, { viewer = () => null, nameOf = () => null, openSettings = () => {} } = {}) {
  const h = React.createElement, ui = buzzUi(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const person = (name) => h(ui.Avatar, { name });
  const bot = (name) => h(ui.Avatar, { name, shape: "squircle" });
  const used = (at) => at ? `Last used ${reviewsTabFormatAge(at)}` : "Not used yet";

  /** A change that takes access away says what happens, then asks once more. */
  function Confirm({ title, line, action, keep = "Keep it", trigger, onConfirm }) {
    const [asking, setAsking] = React.useState(false), busy = !!store.state.busy;
    if (!asking) return h(ui.Actions, null, small(trigger, () => setAsking(true), { variant: "ghost", disabled: busy }));
    return h(ui.Notice, { title }, h(ui.Stack, { gap: 2 }, ui.Line(line),
      h(ui.Actions, null, small(action, () => { setAsking(false); onConfirm(); }, { variant: "destructive", disabled: busy }), small(keep, () => setAsking(false)))));
  }
  function Messages() {
    const { notice } = store.state;
    return !notice ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: store.dismiss, retryLabel: "Dismiss" }) : ui.Line(notice.text, { role: "status" });
  }
  const part = (value, error, draw) => error ? h(ui.Failure, { message: error, retry: () => store.load({ force: true }) }) : !value ? h(ui.Skeleton, { layout: "list" }) : draw();

  function Accounts({ openExternal }) {
    const { accounts, accountsError, accountsLoading } = store.state;
    const manage = small("Manage in your profile", () => openExternal(youProfileUrl("personal-accounts")));
    const logo = (a) => { const found = bindingToolLogo(a.provider, a.label, a.provider); return found?.src ? h(ui.LogoTile, { src: found.src, size: 32, title: a.label }) : h(ui.GlyphTile, { glyph: "key", label: a.label }); };
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: "Your own accounts", subtitle: "Your own email, calendar and files. Admins at your company never see them." }),
      accountsError ? h(React.Fragment, null, ui.Line(accountsError, { role: "alert", danger: true }), h(ui.Actions, null, small("Try again", store.loadAccounts, { loading: accountsLoading }), manage))
        : !accounts ? h(React.Fragment, null, ui.Line("Showing them here also lets Black 4 in Buzz use them. You can turn that off under AI apps in your profile."),
            h(ui.Actions, null, small("Show my accounts", store.loadAccounts, { loading: accountsLoading }), manage))
        : h(React.Fragment, null,
            h(ui.Group, null, ...youAccounts(accounts).map((a) => h(ui.Row, { key: a.provider, icon: logo(a), title: a.label,
              description: a.status === "none" ? a.what : a.status === "attention" ? `${a.email} stopped working. Sign in again to fix it.` : a.email,
              trailing: a.status === "active" ? ui.Value(a.access) : small(a.status === "none" ? "Connect" : "Reconnect", () => openExternal(youProfileUrl("personal-accounts"))) }))),
            h(ui.Actions, null, small("Check again", store.loadAccounts, { loading: accountsLoading }), manage)));
  }

  function Overview({ businessId, agents, keys, open, openExternal }) {
    const { me, meError, keysError, agentsError } = store.state;
    const places = youBusinesses(me, businessId), name = me?.name?.trim() || me?.email;
    const agentRow = (agent) => h(ui.SelectRow, { key: agent.key, avatar: bot(agent.name), title: agent.name, quiet: agent.stopped,
      subtitle: agent.asking ? `${agent.setUp}. It's waiting for you to accept.` : agent.where || agent.canUse,
      meta: agent.asking || agent.stopped ? undefined : agent.state, onOpen: () => open({ agent: agent.key }) });
    return h(ui.Stack, { gap: "section" },
      part(me, meError, () => h(ui.Stack, { gap: 2 },
        h(ui.Group, null, h(ui.Row, { icon: person(name), title: name,
          description: [me.name ? me.email : null, me.jobTitle].filter(Boolean).join(" · ") || undefined,
          trailing: me.kind === "staff" ? ui.Value("Black 4 staff") : places.length === 1 ? ui.Value(places[0].role) : undefined })),
        h(ui.Actions, null, small("Edit job title", () => openExternal(youProfileUrl()))))),
      places.length > 1 ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Where you work" }),
        h(ui.Group, null, ...places.map((b) => h(ui.Row, { key: b.id, title: b.name, description: [b.here ? "Open now" : null, b.jobTitle].filter(Boolean).join(" · ") || undefined, trailing: ui.Value(b.role) })))) : null,
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Agents that work for you", subtitle: "An agent never gets more access than you have." }),
        part(store.state.agents, agentsError, () => h(ui.Stack, { gap: 4 },
          agents.asking.length ? h(ui.ListGroup, { label: "Waiting for you", count: agents.asking.length, tone: "attention" }, ...agents.asking.map(agentRow)) : null,
          agents.working.length ? h(ui.ListGroup, null, ...agents.working.map(agentRow)) : null,
          !agents.asking.length && !agents.working.length ? ui.Line("None yet. An agent you set up in Buzz, or one an admin sets up for you, shows here.") : null,
          agents.stopped.length ? h(ui.Disclosure, { title: `Stopped (${agents.stopped.length})` }, h(ui.ListGroup, null, ...agents.stopped.map(agentRow))) : null))),
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Your Buzz keys", subtitle: "Your agents on a linked key act as you in Black 4." }),
        part(store.state.keys, keysError, () => h(React.Fragment, null,
          keys.length ? h(ui.ListGroup, null, ...keys.map((key) => h(ui.SelectRow, { key: key.id, avatar: h(ui.GlyphTile, { glyph: "key", label: key.name }), title: key.name,
            subtitle: [key.here ? "The one you're using now" : null, key.agents.length ? toolsPlural(key.agents.length, "agent", "agents") : "No agents", used(key.lastUsedAt)].filter(Boolean).join(" · "), onOpen: () => open({ key: key.id }) })))
            : ui.Line("No Buzz key is linked to you, so your agents can't use Black 4 yet."),
          keys.some((key) => key.here) ? null : h(ui.Actions, null, small("Link my agents", openSettings))))),
      h(Accounts, { openExternal }));
  }

  function AgentDetail({ agent, openExternal }) {
    const busy = !!store.state.busy, accounts = { allowed: "It can use them.", pending: "Waiting for you to allow it.", revoked: "You turned this off.", }[agent.personal];
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null,
        h(ui.Row, { icon: bot(agent.name), title: agent.state, description: agent.statusLine ?? used(agent.binding.lastUsedAt) }),
        agent.where ? h(ui.Row, { title: "Where it works", description: agent.where }) : null,
        h(ui.Row, { title: "What it can use", description: agent.canUse }),
        h(ui.Row, { title: agent.setUp, description: reviewsTabFormatAge(agent.binding.createdAt) || undefined }),
        accounts ? h(ui.Row, { title: "Your own accounts", description: accounts, trailing: small("Change", () => openExternal(youProfileUrl("personal-apps"))) }) : null),
      agent.asking ? h(ui.Stack, { gap: 2 },
        ui.Paragraph("If you accept, it can use the company tools above as soon as it's next asked something. Your own email, calendar and files stay closed to it until you allow them in your profile."),
        h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy, loading: store.state.busy === `accept:${agent.key}`, onClick: () => store.accept(agent) }, "Accept"))) : null,
      agent.stopped ? null : h(Confirm, { trigger: agent.asking ? "Decline" : "Stop this agent", title: agent.asking ? `Decline ${agent.name}?` : `Stop ${agent.name}?`, action: agent.asking ? "Decline" : "Stop it",
        keep: agent.asking ? "Not now" : "Keep it", line: "Black 4 refuses it everywhere from its next request. Only Black 4 can turn it back on.", onConfirm: () => store.stop(agent) }));
  }

  function KeyDetail({ item, back }) {
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { title: youShortKey(item.key),
        description: [item.here ? "The one you're using now" : null, used(item.lastUsedAt)].filter(Boolean).join(" · ") })),
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Agents that have used it", subtitle: "They act as you, unless they work for someone else." }),
        item.agents.length ? h(ui.Stack, { gap: 4 }, ...item.agents.map((agent) => h(ui.Stack, { key: agent.key, gap: 2 },
          h(ui.Group, null, h(ui.Row, { icon: bot(agent.name), title: agent.name, description: agent.blocked ? "Blocked. Black 4 refuses it." : used(agent.lastUsedAt) })),
          agent.blocked ? null : h(Confirm, { trigger: `Block ${agent.name}`, title: `Block ${agent.name}?`, action: "Block it",
            line: "Black 4 refuses it everywhere from its next request. This can't be undone: to use Black 4 again it needs a new key.", onConfirm: () => store.blockAgent(agent) })))) : ui.Line("No agent has used this key yet.")),
      h(Confirm, { trigger: "Remove this key", title: `Remove ${item.name}?`, action: "Remove it",
        line: `${item.here ? "This is the key you're using now. " : ""}Every agent on it loses Black 4 from its next request. You can link it again in Settings, under Black 4.`, onConfirm: () => void store.removeKey(item).then((removed) => { if (removed) back(); }) }));
  }

  function YouView({ businessId, business, params = {}, openExternal, registerCommands }) {
    useStore();
    const { state } = store;
    const [place, setPlace] = React.useState(() => params.agent ? { agent: params.agent } : params.key ? { key: params.key } : {});
    React.useEffect(() => { void store.load(); }, []);
    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({ editing: false, getParams: () => place });
      return () => registerCommands(null);
    }, [registerCommands, place]);
    const open = (next) => { store.dismiss(); setPlace(next); };
    const named = (key) => nameOf(key)?.name || null;
    const businesses = Array.isArray(state.me?.businesses) ? state.me.businesses : business ? [business] : [];
    const agents = youAgents(state.agents, { email: state.me?.email, businesses, nameOf: named });
    const keys = youKeys(state.keys, { viewer: viewer(), nameOf: named });
    const agent = place.agent ? Object.values(agents).flat().find((a) => a.key === place.agent) : null;
    const item = place.key ? keys.find((k) => k.id === place.key) : null;
    const inside = !!(place.agent || place.key);
    const waiting = inside && !agent && !item && (!(place.agent ? state.agents && state.me : state.keys) && !(place.agent ? state.agentsError || state.meError : state.keysError));
    return h(React.Fragment, null,
      h(ui.PanelHeader, inside ? { title: agent?.name ?? item?.name ?? "You", navigation: h(ui.BackButton, { label: "You", onClick: () => open({}) }) } : { title: "You", glyph: "user" }),
      h(ui.PanelBody, { narrow: true }, h(Messages),
        waiting ? h(ui.Skeleton, { layout: "list" })
          : agent ? h(AgentDetail, { key: agent.key, agent, openExternal })
          : item ? h(KeyDetail, { key: item.id, item, back: () => setPlace({}) })
          : inside ? h(ui.EmptyState, { title: place.agent ? "This agent isn't here any more" : "This key isn't linked to you any more", frame: "none", action: small("Back to You", () => setPlace({})) })
          : h(Overview, { businessId, agents, keys, open, openExternal })));
  }
  return { YouView };
}
