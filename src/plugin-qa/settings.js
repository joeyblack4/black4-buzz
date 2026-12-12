// Settings → Plugins → Black 4 Plugin QA: the switch, the allowlists and the
// caps, drawn only with the Buzz UI kit.

const QA_LIMIT_ROWS = [
  ["maxActionsPerSession", "Actions per run", "Clicks, typing and other steps one run may take."],
  ["maxChatTriggersPerSession", "Chat sends per run", "Messages or mentions that can wake an agent."],
  ["maxChatTriggersPerMinute", "Chat sends per minute", "Spread over any 60 seconds."],
  ["maxDailyChatTriggers", "Chat sends per day", "Across every run on this computer."],
  ["sessionTimeoutMinutes", "Run time limit", "Minutes before a run stops and puts Buzz back."],
];

/** The draft the card edits: lists as text, caps as text. */
export function qaDraft(settings) {
  return {
    enabled: settings.enabled,
    allowHumanMentions: settings.allowHumanMentions,
    allowedDriverAgentPubkeys: settings.allowedDriverAgentPubkeys.join("\n"),
    allowedChannelIds: settings.allowedChannelIds.join("\n"),
    allowedTargetAgentPubkeys: settings.allowedTargetAgentPubkeys.join("\n"),
    ...Object.fromEntries(QA_LIMIT_ROWS.map(([name]) => [name, String(settings[name])])),
  };
}

/** `{ patch, errors }` from a draft; any error blocks saving. */
export function qaReadDraft(draft) {
  const drivers = qaParseKeys(draft.allowedDriverAgentPubkeys);
  const channels = qaParseChannels(draft.allowedChannelIds);
  const targets = qaParseKeys(draft.allowedTargetAgentPubkeys);
  const errors = {};
  const keyError = (invalid) => `Use npub or 64-character hex pubkeys. Not valid: ${invalid.slice(0, 3).join(", ")}`;
  if (drivers.invalid.length) errors.allowedDriverAgentPubkeys = keyError(drivers.invalid);
  if (targets.invalid.length) errors.allowedTargetAgentPubkeys = keyError(targets.invalid);
  if (channels.invalid.length) errors.allowedChannelIds = `Not a channel id: ${channels.invalid.slice(0, 3).join(", ")}`;
  const patch = {
    enabled: draft.enabled === true,
    allowHumanMentions: draft.allowHumanMentions === true,
    allowedDriverAgentPubkeys: drivers.values,
    allowedChannelIds: channels.values,
    allowedTargetAgentPubkeys: targets.values,
  };
  for (const [name, title] of QA_LIMIT_ROWS) {
    const limit = QA_LIMITS[name];
    const text = String(draft[name] ?? "").trim();
    const value = text === "" ? NaN : Number(text);
    if (!Number.isInteger(value) || value < limit.min || value > limit.max) errors[name] = `${title}: ${limit.min} to ${limit.max}`;
    else patch[name] = value;
  }
  return { patch, errors };
}

/** The Settings card for one policy store. */
export function qaSettingsCard(React, ui, policy) {
  const { SectionTitle, Group, Row, SwitchRow, Input, TextField, Stack, Actions, Button, Note, ErrorLine } = ui;
  const h = React.createElement;
  return function PluginQaSettings() {
    React.useSyncExternalStore(policy.subscribe, () => policy.version);
    const settings = policy.settings();
    const [draft, setDraft] = React.useState(() => qaDraft(settings));
    const [saved, setSaved] = React.useState(false);
    const { patch, errors } = qaReadDraft(draft);
    const failing = Object.values(errors);
    const set = (name) => (value) => { setSaved(false); setDraft((old) => ({ ...old, [name]: value })); };
    const budgets = policy.budgets();
    const session = policy.session();
    const elevation = policy.elevation();
    const save = () => {
      if (failing.length) return;
      setDraft(qaDraft(policy.saveSettings(patch)));
      setSaved(true);
    };
    return h(Stack, { gap: "section" },
      h(Stack, { gap: 4 },
        h(SectionTitle, { title: "Plugin QA", subtitle: "Lets listed agents test plugins and chats inside the limits below. Black 4 staff only." }),
        h(Group, null,
          h(SwitchRow, { label: "Enable Plugin QA", description: "Off means every QA tool refuses.", checked: draft.enabled, onCheckedChange: set("enabled") }),
          h(SwitchRow, { label: "Staff Elevated Mode",
            description: elevation ? `On until ${new Date(elevation.until).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}. A run may test several plugins and Buzz screens.` : "Lets one run test several plugins and Buzz screens. Turns off after 30 minutes.",
            checked: !!elevation, disabled: !settings.enabled,
            onCheckedChange: (on) => { if (on) policy.elevate(); else policy.revokeElevation(); } }),
          h(SwitchRow, { label: "Allow clicking and typing on unclassified screens",
            description: "During Staff Elevated Mode only. Runs with your own access and is logged that way. Turns off with it.",
            checked: !!elevation?.unclassifiedActions, disabled: !elevation,
            onCheckedChange: (on) => policy.allowUnclassifiedActions(on) }),
          h(SwitchRow, { label: "Allow human mentions", description: "Off means a QA chat may mention only test agents.", checked: draft.allowHumanMentions, onCheckedChange: set("allowHumanMentions") }))),
      h(Stack, { gap: 4 },
        h(SectionTitle, { title: "Who and where" }),
        h(TextField, { label: "Allowed driver agents", description: "Agents that may run QA. One npub or hex pubkey per line.", rows: 3,
          value: draft.allowedDriverAgentPubkeys, onChange: set("allowedDriverAgentPubkeys"), error: errors.allowedDriverAgentPubkeys }),
        h(TextField, { label: "Allowed QA channels", description: "The only channels a QA chat may open or post in. One channel id per line.", rows: 3,
          value: draft.allowedChannelIds, onChange: set("allowedChannelIds"), error: errors.allowedChannelIds }),
        h(TextField, { label: "Allowed test agents", description: "The only agents a QA chat may mention. One npub or hex pubkey per line.", rows: 3,
          value: draft.allowedTargetAgentPubkeys, onChange: set("allowedTargetAgentPubkeys"), error: errors.allowedTargetAgentPubkeys })),
      h(Stack, { gap: 4 },
        h(SectionTitle, { title: "Limits" }),
        h(Group, null, ...QA_LIMIT_ROWS.map(([name, title, description]) => h(Row, { key: name, title, description: `${description} Up to ${QA_LIMITS[name].max}.`,
          trailing: (aria) => h(Input, { ...aria, type: "number", controlSize: "sm", width: "5rem", min: QA_LIMITS[name].min, max: QA_LIMITS[name].max,
            value: draft[name], onChange: (event) => set(name)(event.target.value) }) })))),
      failing.length ? ErrorLine(failing[0]) : saved ? Note("Saved.") : null,
      h(Actions, null,
        h(Button, { variant: "prominent", disabled: failing.length > 0, onClick: save }, "Save"),
        h(Button, { variant: "outline", onClick: () => policy.resetDailyCounters() }, "Reset daily counters"),
        h(Button, { variant: "outline", onClick: () => policy.clearAudit() }, "Clear audit log"),
        session ? h(Button, { variant: "destructive", onClick: () => policy.stop("stopped") }, "Stop & Restore") : null),
      Note(session
        ? `Run in progress on ${session.targetPluginId}. ${budgets.actionsRemaining} actions left.`
        : `No run in progress. ${budgets.dailyChatTriggersUsed} of ${settings.maxDailyChatTriggers} chat sends used today.`));
  };
}
