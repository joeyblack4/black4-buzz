// ---- Black 4 Company: choosing tools, the same way for a person, a team and an invitation ----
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

/** One person's tools on their own screen. */
function companyPersonAccess(React, store, { staff = false, viewerEmail = null } = {}) {
  const h = React.createElement, ui = buzzUi(React), { small, Problem } = companyParts(React), ToolPicker = companyToolPicker(React);

  return function PersonAccess({ businessId, state, person, open, onDraft }) {
    const tools = companyTools(state.access);
    const [toolDraft, setTools] = React.useState(null);
    const saved = companyToolSelection(companyOwnTools(state.access, person.userId), tools);
    const chosen = toolDraft ?? saved;
    const changed = !companySameTools(chosen, saved);
    React.useEffect(() => { onDraft(changed); return () => onDraft(false); }, [changed]);
    const mine = companyMyLevels(state.access, viewerEmail, staff), groups = companyGroupsOf(state.access, person.userId);
    const beyond = saved.all ? (mine ? tools ?? [] : []) : companyBeyondMine(saved, tools, mine);
    const busy = !!state.busy;
    const save = async () => {
      const result = await store.setAccess(businessId, person, { tools: chosen });
      if (result.ok) open({ person: person.id }, { keepNotice: true });
    };
    if (!tools) return h(ui.Failure, { message: "Black 4 couldn't read your tools just now.", retry: () => store.load(businessId) });
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: h(ui.Avatar, { name: person.name, size: "compact" }), title: `${person.name}${person.you ? " (you)" : ""}`, description: [person.name === person.email ? null : person.email, person.roleName].filter(Boolean).join(" · ") })),
      person.you && !staff ? ui.Line("If you take something away from yourself, only another Admin can give it back.") : null,
      beyond.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Tools they can use" }), ui.Line(`${person.name} can use tools you can't, so an Admin who has them needs to change this: ${saved.all ? "every connected tool" : beyond.map((tool) => tool.label).join(", ")}.`))
        : h(ToolPicker, { title: person.you ? "Tools you can use" : "Tools they can use", subtitle: person.you ? "Your agents get the same access you do." : undefined, tools, value: chosen, onChange: setTools, disabled: busy, mine, groups }),
      h(Problem, { state }),
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !changed, loading: state.busy === `access:${person.id}`, onClick: save }, "Save"),
        !beyond.length && person.userId && chosen.all === false && chosen.allowed.length > 0
          ? small("Name this team", () => open({ view: "new-team", prefill: { members: [person.userId], tools: chosen, clearDirectMembers: [person.userId], backTo: { person: person.id, view: "tools" } } }), { disabled: busy })
          : null,
        small("Cancel", () => open({ person: person.id }), { variant: "ghost", disabled: busy })));
  };
}
