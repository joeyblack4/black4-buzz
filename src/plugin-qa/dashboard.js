// Black 4 Plugin QA dashboard page and the sidebar card that keeps Stop &
// Restore one click away while a run is going. Drawn only with the kit.

export const QA_PAGE = "plugin-qa";
const QA_FILTERS = [
  { value: "all", label: "All" },
  { value: "denied", label: "Denied" },
  { value: "blocked", label: "Blocked" },
  { value: "errors", label: "Errors" },
  { value: "observed", label: "Observed" },
];
const short = (key) => (typeof key === "string" && key ? `${key.slice(0, 8)}…` : "—");
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", second: "2-digit" });

/** The audit entries a filter shows. "Observed" is the real permission outcomes a test recorded, would_deny kept apart from refused. */
export function qaFilterAudit(entries, filter) {
  const pick = {
    all: () => true,
    denied: (entry) => entry.outcome === "denied",
    blocked: (entry) => entry.outcome === "blocked",
    errors: (entry) => entry.outcome === "error",
    observed: (entry) => ["allowed", "refused", "would_deny"].includes(entry.outcome) && entry.tool === "observe",
  }[filter] ?? (() => true);
  return entries.filter(pick).slice().reverse();
}

/** One line describing who and what an audit entry involved. */
export function qaAuditLine(entry) {
  const parts = [
    entry.targetPluginId ? `target ${entry.targetPluginId}` : null,
    entry.channelId ? `channel ${entry.channelId}` : null,
    `driver ${short(entry.driverPubkey)}`,
    entry.viewer ? `viewer ${short(entry.viewer)}` : null,
    entry.executionPubkey ? `executed by ${short(entry.executionPubkey)}` : null,
    entry.executionAttribution === "staff_viewer_session_unclassified" ? "UI test under the signed-in person's session" : entry.executionAttribution === "agent_connection_verified" ? "agent connection verified" : null,
    entry.targetAgentPubkeys?.length ? `agents ${entry.targetAgentPubkeys.map(short).join(", ")}` : null,
    entry.claimedAcceptedBy ? `accepted by ${short(entry.claimedAcceptedBy)} (claimed${entry.verifiedAcceptedBy ? ", verified" : ", unverified"})` : null,
  ];
  return parts.filter(Boolean).join(" · ");
}

export function qaDashboardPage(React, ui, policy, { coverage = () => null, usability = () => null, jobResult = () => null } = {}) {
  const { Page, PanelHeader, PanelBody, Stack, SectionTitle, Group, Row, Button, Badge, Tabs, EmptyState, Note } = ui;
  const h = React.createElement;
  return function PluginQaPage() {
    React.useSyncExternalStore(policy.subscribe, () => policy.version);
    const [filter, setFilter] = React.useState("all");
    const session = policy.session();
    const budgets = policy.budgets();
    const elevation = policy.elevation();
    const last = coverage();
    const seen = usability();
    const lastJob = jobResult();
    const entries = qaFilterAudit(policy.audit(), filter).slice(0, 100);
    const stop = session ? h(Button, { variant: "destructive", size: "sm", onClick: () => policy.stop("stopped") }, "Stop & Restore") : null;
    return h(Page, { label: "Plugin QA", header: h(PanelHeader, { title: "Plugin QA", glyph: "radar", actions: stop }) },
      h(PanelBody, null,
        h(Stack, { gap: "section" },
          h(Stack, { gap: 4 },
            h(SectionTitle, { title: "Run" }),
            session
              ? h(Group, null,
                  h(Row, { title: "Testing", description: session.targetPluginIds === "*" ? "Every plugin and Buzz screen except QA" : [].concat(session.targetPluginIds ?? session.targetPluginId).join(", "),
                    trailing: h(Badge, { tone: session.elevated ? "neutral" : "success" }, session.elevated ? "Elevated" : "Standard") }),
                  session.job ? h(Row, { title: "Job", description: `${session.job.title ?? session.job.id}: ${session.checkTotals.pass} pass, ${session.checkTotals.fail} fail, ${session.checkTotals.not_checked} not checked` }) : null,
                  h(Row, { title: "Mode", description: session.channelId ? `${session.mode} in ${session.channelId}` : session.mode }),
                  h(Row, { title: "Left", description: `${budgets.actionsRemaining} actions, ${budgets.chatTriggersRemaining} chat sends, ${budgets.dailyChatTriggersRemaining} sends today` }),
                  h(Row, { title: "Ends", description: clock(session.expiresAt) }),
                  h(Row, { title: "Stop", description: "Ends the run now and puts Buzz back where you were.", trailing: stop }))
              : h(EmptyState, { glyph: "radar", title: "No run in progress", description: elevation ? `Elevated Mode is on until ${clock(elevation.until)}. Clicking unclassified screens is ${elevation.unclassifiedActions ? "on" : "off"}.` : "An allowed agent starts a run with b4qa_session_start." })),
          last ? h(Stack, { gap: 4 },
            h(SectionTitle, { title: "Last run" }),
            h(Group, null, ...Object.entries(last).map(([part, value]) => h(Row, { key: part, title: part[0].toUpperCase() + part.slice(1),
              trailing: h(Badge, { tone: value === "ran" ? "success" : "neutral" }, value.replace(/_/g, " ")) })))) : null,
          lastJob?.job ? h(Stack, { gap: 4 },
            h(SectionTitle, { title: "Job checks", subtitle: `${lastJob.job.title ?? lastJob.job.id}: ${lastJob.checkTotals?.pass ?? 0} pass, ${lastJob.checkTotals?.fail ?? 0} fail, ${lastJob.checkTotals?.not_checked ?? 0} not checked` }),
            h(Group, null, ...lastJob.checks.map((check) => h(Row, { key: check.id, title: check.expect, description: check.evidence ?? undefined,
              trailing: h(Badge, { tone: check.result === "pass" ? "success" : "neutral" }, check.result.replace(/_/g, " ")) })))) : null,
          seen ? h(Stack, { gap: 4 },
            h(SectionTitle, { title: "Usability", subtitle: `Last snapshot of ${seen.route?.pluginId ?? seen.route?.channelId ?? "the screen"} at ${clock(seen.at)}` }),
            h(Group, null,
              h(Row, { title: "Theme and width", description: `${seen.theme ?? "unknown"}, ${seen.width}px, ${seen.nodes} elements read` }),
              ...[["Overflow", seen.overflow, "Content wider than its box"], ["Zero-size targets", seen.zeroArea, "Controls you cannot click"],
                ["Unnamed controls", seen.unnamed, "Controls a screen reader cannot name"], ["Alerts", seen.alerts, "Errors shown on screen"]]
                .map(([title, count, description]) => h(Row, { key: title, title, description, trailing: h(Badge, { tone: count ? "neutral" : "success" }, String(count)) })))) : null,
          h(Stack, { gap: 4 },
            h(SectionTitle, { title: "Audit log", subtitle: "Newest first. Would-deny is a report-only check; refused was enforced." }),
            h(Tabs, { label: "Audit filter", value: filter, items: QA_FILTERS, onChange: setFilter }),
            entries.length
              ? h(Group, null, ...entries.map((entry) => h(Row, { key: entry.seq, title: `${clock(entry.at)} · ${entry.tool} · ${entry.outcome.replace(/_/g, " ")}${entry.reason ? ` · ${entry.reason}` : ""}`,
                  description: qaAuditLine(entry) })))
              : Note("Nothing here yet.")))));
  };
}

/** The sidebar card: shows a run while it goes, with Stop & Restore, and opens the dashboard. */
export function qaSidebarCard(ui, policy, pluginId) {
  // Buzz reads rows through useSyncExternalStore: the same list until something changes.
  let cached = { version: -1, rows: [] };
  const rows = () => {
    if (cached.version === policy.version) return cached.rows;
    cached = { version: policy.version, rows: build() };
    return cached.rows;
  };
  const build = () => {
    const session = policy.session();
    if (!session) return [{ id: "idle", label: "No run", status: policy.elevation() ? "Elevated" : undefined }];
    return [{ id: "run", label: session.targetPluginIds === "*" ? "Testing all surfaces" : `Testing ${session.targetPluginId}`, status: "Running" }];
  };
  return {
    version: 1,
    id: "plugin-qa",
    title: "Plugin QA",
    icon: ui.glyphImage("radar"),
    rows: { snapshot: () => rows(), subscribe: (listener) => policy.subscribe(listener) },
    select: () => ({ version: 1, kind: "page", pluginId, pageId: QA_PAGE }),
    actions: [{ id: "stop", label: "Stop & Restore", icon: ui.Glyph({ name: "x" }), onSelect: () => { policy.stop("stopped"); } }],
  };
}
