// ---- Black 4 Company: choosing tools and data, the same way for a person, a group and an invitation ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

/** Every tool or chosen ones, and how far each goes. `mine`: what the Admin holds (`companyMyLevels`); `groups`: what already comes another way. */
function companyToolPicker(React) {
  const h = React.createElement, ui = buzzUi(React);
  return function ToolPicker({ title = "Tools they can use", subtitle = "Their agents get the same access they do.", tools, value, onChange, disabled, mine = null, groups = [], allowReports = true, unread = "Black 4 couldn't read your tools just now." }) {
    const everything = groups.find((group) => group.all);
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title, subtitle }),
      h(ui.ChoiceCards, { label: title, value: value.all ? "all" : "some", disabled, onChange: (id) => onChange(companyToolMode(value, id === "all", tools)),
        options: [{ id: "some", title: "Only the tools you pick", description: "A tool connected later stays off until you add it." },
          { id: "all", title: "Every connected tool", description: mine ? "Only someone who has every tool can choose this." : "Including any connected later.", disabled: !!mine && !value.all }] }),
      everything ? ui.Line(`${everything.name} already gives them every tool, whatever you pick here.`) : null,
      value.all ? null : !tools ? ui.Line(unread) : !tools.length ? ui.Line("No tools are connected yet.")
        : h(ui.Stack, { gap: 2 }, h(ui.Group, null, ...tools.map((tool) => {
          const logo = bindingToolLogo(tool.id, tool.label, tool.provider), level = companyLevelOf(value, tool);
          const rawOpts = companyLevelOptions(tool, level, mine);
          const opts = allowReports ? rawOpts : rawOpts.filter((o) => o.id !== "reports");
          return h(ui.Row, { key: tool.id, icon: logo?.src ? h(ui.LogoTile, { src: logo.src, size: 32, title: tool.label }) : h(ui.GlyphTile, { glyph: "key", label: tool.label }), title: tool.label,
            description: (everything ? null : companyThroughGroups(groups, tool)) ?? undefined,
            trailing: h(ui.Pill, { label: `Access to ${tool.label}`, value: !allowReports && level === "reports" ? "none" : level, options: opts, disabled, onChange: (id) => onChange(companySetLevel(value, tool.id, id)) }) });
        })), allowReports ? ui.Line("Reports only means loaded data, never the live tool.") : null));
  };
}

/** One person's tools and data areas on their own screen, saved together. */
function companyPersonAccess(React, store, { staff = false, viewerEmail = null } = {}) {
  const h = React.createElement, ui = buzzUi(React), { small, Problem } = companyParts(React), ToolPicker = companyToolPicker(React);

  function DataPicker({ person, data, tools, dataAccess, value, onChange, disabled }) {
    const mine = dataAccess.ownAccess ?? { all: true, areas: [] };
    const way = !value ? "inherit" : value.all ? "all" : "areas";
    const shown = companyDataAreas(dataAccess.areas, tools, value?.areas);
    const choose = (id) => onChange(id === "inherit" ? null : id === "all" ? { all: true, areas: [] } : { all: false, areas: companyStartAreas(value ?? data.inherited, dataAccess.areas, mine) });
    const toggle = (id) => { if (!disabled && accessCanGrantArea(mine, id)) onChange({ all: false, areas: value.areas.includes(id) ? value.areas.filter((other) => other !== id) : [...value.areas, id] }); };
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: person.you ? "Data you can read" : "Data they can read", subtitle: "Only from the tools above." }),
      h(ui.ChoiceCards, { label: "Data they can read", value: way, disabled, onChange: choose, options: [
        { id: "inherit", title: data.from === "groups" ? "What their teams get" : "Same as the company", description: accessDataSelectionWords(data.inherited, dataAccess.areas), disabled: !mine.all && way !== "inherit" },
        { id: "areas", title: "Only the areas you pick", description: "Choose them below." },
        { id: "all", title: "All data", description: mine.all ? "Including data nobody has sorted yet." : "Only someone who can read all data can choose this.", disabled: !mine.all && way !== "all" }] }),
      way !== "areas" ? null : h(ui.Stack, { gap: 3 }, ...accessAreasBySource(shown).map((source) => h(ui.ListGroup, { key: source.source, label: source.label }, ...source.areas.map((area) => {
        const can = accessCanGrantArea(mine, area.id);
        return h(ui.SelectRow, { key: area.id, title: area.label, subtitle: can ? undefined : "You can't read this yourself", quiet: !can, picked: value.areas.includes(area.id), pickLabel: `Let them read ${area.label}`, onPick: () => toggle(area.id), onOpen: () => toggle(area.id) });
      })))));
  }

  return function PersonAccess({ businessId, state, person, open, onDraft }) {
    const tools = companyTools(state.access), dataAccess = state.dataAccess;
    const [toolDraft, setTools] = React.useState(null), [dataDraft, setData] = React.useState(undefined);
    React.useEffect(() => { void store.loadDataAccess(businessId); }, [businessId]);
    const saved = companyToolSelection(companyOwnTools(state.access, person.userId), tools), data = companyPersonData(dataAccess, state.access, person.userId);
    const chosen = toolDraft ?? saved, area = dataDraft === undefined ? data.own : dataDraft;
    const toolsChanged = !companySameTools(chosen, saved), dataChanged = !!dataAccess && !companySameData(area, data.own), changed = toolsChanged || dataChanged;
    React.useEffect(() => { onDraft(changed); return () => onDraft(false); }, [changed]);
    const mine = companyMyLevels(state.access, viewerEmail, staff), groups = companyGroupsOf(state.access, person.userId);
    const beyond = saved.all ? (mine ? tools ?? [] : []) : companyBeyondMine(saved, tools, mine);
    const paused = dataAccess?.enabled === false, busy = !!state.busy;
    const save = async () => {
      const result = await store.setAccess(businessId, person, { ...(toolsChanged ? { tools: chosen } : {}), ...(dataChanged ? { dataAccess: area ?? { inherit: true } } : {}) });
      if (result.ok) open({ person: person.id }, { keepNotice: true });
    };
    if (!tools) return h(ui.Failure, { message: "Black 4 couldn't read your tools just now.", retry: () => store.load(businessId) });
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: h(ui.Avatar, { name: person.name, size: "compact" }), title: `${person.name}${person.you ? " (you)" : ""}`, description: [person.name === person.email ? null : person.email, person.roleName].filter(Boolean).join(" · ") })),
      paused ? ui.Line("Black 4 has paused access changes for now. What's saved still applies.") : null,
      person.you && !staff ? ui.Line("If you take something away from yourself, only another Admin can give it back.") : null,
      beyond.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Tools they can use" }), ui.Line(`${person.name} can use tools you can't, so an Admin who has them needs to change this: ${saved.all ? "every connected tool" : beyond.map((tool) => tool.label).join(", ")}.`))
        : h(ToolPicker, { title: person.you ? "Tools you can use" : "Tools they can use", subtitle: person.you ? "Your agents get the same access you do." : undefined, tools, value: chosen, onChange: setTools, disabled: busy || paused, mine, groups }),
      state.dataError ? h(ui.Failure, { message: state.dataError, retry: () => store.loadDataAccess(businessId, { force: true }) })
        : !dataAccess ? h(ui.Skeleton, { layout: "list" })
        : h(DataPicker, { person, data, tools, dataAccess, value: area, onChange: setData, disabled: busy || paused }),
      h(Problem, { state }),
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || paused || !changed, loading: state.busy === `access:${person.id}`, onClick: save }, "Save"),
        !paused && !beyond.length && person.userId && chosen.all === false && chosen.allowed.length > 0
          ? small("Name this team", () => open({ view: "new-team", prefill: { members: [person.userId], tools: chosen, clearDirectMembers: [person.userId], backTo: { person: person.id, view: "tools" } } }), { disabled: busy })
          : null,
        small("Cancel", () => open({ person: person.id }), { variant: "ghost", disabled: busy })));
  };
}
