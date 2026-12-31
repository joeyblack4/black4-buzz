// ---- Black 4 Tools: one tool's own settings ----------------------------------
// What agents may do on a social or ads account, which GitLab groups they read, which websites Ahrefs
// follows. Drawn only with the Buzz UI kit. A change saves when it is made, except picking several at once.

function toolsSettingsParts(React, ui, store) {
  const h = React.createElement;
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  const heading = (title, subtitle) => h(ui.SectionTitle, { title, subtitle });

  function Social({ social, save, saving, frozen, access, problemAt }) {
    const [leaving, setLeaving] = React.useState(null);
    const send = (change, part) => save({ social: { version: social.version, ...change } }, part);
    const counts = toolsModeCounts(social.actions), ads = social.actions.some((row) => row.action === "ads_mutate");
    const spends = social.actions.some((row) => row.action === "ads_mutate" && row.mode !== "disabled");
    const account = (row, active) => ({ type: row.type, id: row.id, active });
    const live = social.accounts.filter((row) => row.active);
    // Agents can't spend from an ad account nobody has checked, so moving to one turns that off first.
    const choose = (id) => send({ accounts: social.accounts.filter((row) => row.active !== (row.id === id)).map((row) => account(row, row.id === id)),
      actions: spends ? [{ action: "ads_mutate", mode: "disabled" }] : [] }, "accounts");
    const flip = (row) => row.active && !social.canTurnBackOn ? setLeaving(row) : send({ accounts: [account(row, !row.active)] }, "accounts");
    return h(React.Fragment, null,
      h(ui.Stack, { gap: 3 },
        heading("Allowed actions on this account", "Publishing or changing anything live still asks in Reviews first. Choose Never to block an action completely."),
        counts.length > 1 && social.actions.length > 2 ? h(ui.SignalSummary, { label: "Allowed actions on this account", items: counts }) : null,
        access?.writes ? null : ui.Caption(access?.reads ? "Agents can only look things up right now. Choose Read and edit above for the rest to apply." : "This tool is paused, so none of this applies until you turn it back on above."),
        h(ui.Group, null, ...social.actions.map((row) => h(ui.Row, { key: row.action, title: toolsActionName(row), description: toolsSocialActionHint(row),
          trailing: h(ui.Popup, { label: toolsActionName(row), value: row.mode, disabled: frozen || !!row.locked,
            options: TOOLS_MODES.map(({ id, label }) => ({ id, label })), onChange: (mode) => send({ actions: [{ action: row.action, mode }] }, row.action) }) }))),
        problemAt((part) => part !== "accounts")),
      !social.accounts.length ? h(ui.Stack, { gap: 2 }, heading(ads ? "Ad account" : "Accounts"), ui.Paragraph(social.canTurnBackOn ? "No account found yet. Check the connection above to look for them." : "No account is on. Check the connection above to look for one. If it was turned off, Black 4 has to turn it back on."), problemAt((part) => part === "accounts"))
        : social.oneAccount && social.accounts.length > 1 ? h(ui.Stack, { gap: 2 },
            heading("Which ad account to use", spends ? "Changing it stops agents spending until you check the connection again." : undefined),
            h(ui.ChoiceCards, { label: "Which ad account to use", value: live[0]?.id ?? null, disabled: frozen, options: social.accounts.map((row) => ({ id: row.id, title: row.name, description: row.id })), onChange: choose }), problemAt((part) => part === "accounts"))
        : h(ui.Stack, { gap: 2 },
            heading("Which accounts to use", live.length ? undefined : "None is on, so agents can't use this tool."),
            h(ui.Group, null, ...social.accounts.map((row) => social.oneAccount ? h(ui.Row, { key: row.id, title: row.name, description: row.id })
              : h(ui.SwitchRow, { key: `${row.type}:${row.id}`, label: row.name, description: row.locked ?? toolsAccountKind(row) ?? undefined, checked: row.active, disabled: frozen || !!row.locked, onCheckedChange: () => flip(row) }))),
            problemAt((part) => part === "accounts"),
            leaving ? h(ui.Notice, { title: `Stop using ${leaving.name}?` }, h(ui.Stack, { gap: 2 },
              ui.Line("Agents stop using it right away. You can't turn it back on yourself: Black 4 has to."),
              h(ui.Actions, null,
                small("Stop using it", () => { setLeaving(null); void send({ accounts: [account(leaving, false)] }, "accounts"); }, { variant: "destructive", disabled: frozen, loading: saving === "accounts" }),
                small("Keep it", () => setLeaving(null))))) : null));
  }

  function Websites({ websites, save, saving, frozen, problemAt }) {
    const [text, setText] = React.useState("");
    const { list, max } = websites, next = toolsWebsite(text, list), [asked, setAsked] = React.useState(false);
    const sites = (kept) => kept.map((site) => ({ url: site.url, ...(site.label ? { label: site.label } : {}) }));
    // The list is saved whole: Black 4 refuses it if someone else changed the one shown here.
    const seen = list.map((site) => site.url);
    const add = async (event) => {
      event?.preventDefault?.();
      if (frozen) return;
      if (!next.value) return setAsked(true);
      if ((await save({ websites: [...sites(list), { url: next.value }], websitesSeen: seen }, "add")).ok) { setText(""); setAsked(false); }
    };
    return h(ui.Stack, { gap: 2 },
      heading("Websites to follow", `Up to ${max}.`),
      list.length ? h(ui.Group, null, ...list.map((site) => h(ui.Row, { key: site.url, title: site.label || toolsResourceName(site.url), description: site.label ? toolsResourceName(site.url) : undefined,
        // Ahrefs always follows one; stopping altogether is Paused or Disconnect.
        trailing: list.length > 1 ? small("Remove", () => save({ websites: sites(list.filter((other) => other !== site)), websitesSeen: seen }, `remove:${site.url}`), { variant: "ghost", disabled: frozen, loading: saving === `remove:${site.url}` }) : undefined }))) : null,
      problemAt(() => true),
      list.length >= max ? null : h(ui.Stack, { as: "form", gap: 2, onSubmit: add },
        h(ui.TextField, { label: "Add a website", rows: 1, maxLength: 200, placeholder: "example.com", value: text, disabled: frozen, error: asked && next.problem ? next.problem : undefined,
          onChange: (value) => { setText(value); setAsked(false); } }),
        h(ui.Actions, null, small("Add it", add, { type: "submit", disabled: frozen || !text.trim(), loading: saving === "add" }))));
  }

  function Groups({ gitlab, save, saving, frozen, retry, problemAt }) {
    const saved = (gitlab.groups ?? []).filter((group) => group.selected).map((group) => group.id);
    const [chosen, setChosen] = React.useState(() => new Set(saved)), [query, setQuery] = React.useState("");
    const title = heading("Which GitLab groups to use", "Agents can read every project in the groups you tick.");
    if (!gitlab.groups) return h(ui.Stack, { gap: 2 }, title, h(ui.Failure, { message: "GitLab didn't answer, so its groups can't be shown. What's chosen still applies.", retry }));
    if (!gitlab.groups.length) return h(ui.Stack, { gap: 2 }, title, ui.Paragraph("This GitLab account isn't in any group. Sign in again with one that is."));
    const gone = gitlab.selected - saved.length, changed = chosen.size !== saved.length || saved.some((id) => !chosen.has(id));
    const toggle = (id) => setChosen((held) => { const next = new Set(held); if (!next.delete(id)) next.add(id); return next; });
    const wanted = query.trim().toLowerCase(), shown = gitlab.groups.filter((group) => !wanted || `${group.name} ${group.path}`.toLowerCase().includes(wanted));
    return h(ui.Stack, { gap: 2 }, title,
      gitlab.selected ? ui.Caption(`Agents can read ${toolsPlural(gitlab.projects, "project", "projects")} now.`) : h(ui.Callout, { title: "Choose a group to get started", detail: "Agents can't read anything in GitLab until you do." }),
      gitlab.groups.length > 8 ? h(ui.SearchField, { label: "Find a group", placeholder: "Find a group", value: query, onChange: setQuery }) : null,
      h(ui.ListGroup, null, ...shown.map((group) => h(ui.SelectRow, { key: group.id, title: group.name, subtitle: group.path, picked: chosen.has(group.id), pickLabel: `Use ${group.name}`, onPick: () => toggle(group.id), onOpen: () => toggle(group.id) }))),
      gone > 0 ? ui.Line(`${toolsPlural(gone, "chosen group", "chosen groups")} can't be reached with this sign-in any more. Saving leaves ${gone === 1 ? "it" : "them"} out.`) : null,
      gitlab.someProjectsOnly && changed ? ui.Line("Only some projects are open to agents now. Saving opens every project in the groups you ticked.") : null,
      problemAt(() => true),
      h(ui.Actions, null, small("Save", () => save({ gitlabGroups: [...chosen].sort((a, b) => a - b) }, "groups"), { variant: "prominent", disabled: frozen || !chosen.size || (!changed && !gone), loading: saving === "groups" })));
  }

  /** Shown only for a tool that has settings of its own, to someone who manages the business's tools. */
  return function ToolSettings({ businessId, state, connection }) {
    const kind = toolsSettingsKind(connection), held = state.settings.get(connection.id), read = !!held;
    const [problem, setProblem] = React.useState(null);
    React.useEffect(() => { if (kind) void store.loadSettings(businessId, connection.id); }, [businessId, connection.id, kind, read]);
    if (!kind) return null;
    const retry = () => store.loadSettings(businessId, connection.id, { force: true });
    if (held?.error) return h(ui.Failure, { message: held.error, retry });
    if (!held?.value) return h(ui.Skeleton, { layout: "list" });
    const { canChange, social, websites, gitlab } = held.value, prefix = `settings:${connection.id}:`;
    const shared = { problemAt: (here) => problem && here(problem.part) ? ui.ErrorLine(problem.text) : null,
      save: async (change, part) => { setProblem(null); const result = await store.saveSettings(businessId, connection, change, part); if (!result.ok) setProblem({ part, text: result.problem }); return result; },
       frozen: !canChange || !!state.busy, saving: state.busy?.startsWith(prefix) ? state.busy.slice(prefix.length) : null };
    return h(React.Fragment, null,
      social ? h(Social, { ...shared, social, access: connection.access }) : null,
      websites ? h(Websites, { ...shared, websites }) : null,
      // A saved change remounts the list, so it starts from what was saved.
      gitlab ? h(Groups, { key: JSON.stringify([gitlab.selected, (gitlab.groups ?? []).filter((group) => group.selected).map((group) => group.id)]), ...shared, gitlab, retry }) : null,
      canChange ? null : ui.Caption("Your access to this tool is read only, so you can see these but not change them."));
  };
}
