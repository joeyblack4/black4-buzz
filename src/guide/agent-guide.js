// ---- How Black 4 Works: bundled system explainer guide & setup summary -------
// Drawn only with the Buzz UI kit. Opens like Buzz's own Agents page: a hero
// with the four-step system flow across it, then tabs for the overview
// (Context, Goals, Jobs, Agents, Reports, Reviews), the person's own agents
// (real rows, never a sample), common questions and the technical detail, kept
// folded away.

const AGENT_GUIDE_PAGE = "how-agents-work";
const AGENT_GUIDE_TITLE = "How Black 4 Works";
/** The page's dock glyph: a light bulb, so it isn't a second Black 4 mark beside Black 4 team. */
const AGENT_GUIDE_GLYPH = "bulb";

/** The guide's six building blocks: icon, name and one short sentence, each opening its screen. */
const AGENT_GUIDE_STEPS = Object.freeze([
  {
    screen: "context",
    glyph: "edit",
    title: "Context",
    body: "Your company's notes, playbooks and uploaded files.",
  },
  {
    screen: "goals",
    glyph: "circleDot",
    title: "Goals",
    body: "The business targets your team is working toward.",
  },
  {
    screen: "jobs",
    glyph: "clock",
    title: "Jobs",
    body: "Recurring or on-demand work your agents handle.",
  },
  {
    screen: "agents",
    glyph: "robot",
    title: "Agents",
    body: "Digital teammates you can ask in chat or run 24/7.",
  },
  {
    screen: "reports",
    glyph: "inbox",
    title: "Reports",
    body: "Finished updates to read, with nothing to approve.",
  },
  {
    screen: "reviews",
    glyph: "circleCheck",
    title: "Reviews",
    body: "Changes wait here for your OK, unless you let a job act on its own.",
  },
]);

/** Each step's tint (Buzz's categorical pairs), in the order of the steps. */
const AGENT_GUIDE_TONES = Object.freeze(["blue", "green", "amber", "purple", "blue", "green"]);

/** The flow across the hero: the four system stages, each an agent from Buzz's
 * own avatar packs (carried by the kit; nothing remote of our own), in the
 * mock's cyan, yellow, teal and pink. */
// Labels alternate above and below the line, so neighbours never meet in a narrow window.
const AGENT_GUIDE_FLOW = Object.freeze([
  { title: "Context & Goals", detail: "notes and targets", pack: "fuzzies-3", name: "Context & Goals", glyph: "edit", tone: "blue" },
  { title: "Jobs & Agents", detail: "scheduled or on-demand", pack: "buzzies-1", name: "Jobs & Agents", glyph: "clock", tone: "amber", below: true },
  { title: "Reports", detail: "updates to read", pack: "fuzzies-7", name: "Reports", glyph: "inbox", tone: "green" },
  { title: "Reviews", detail: "you say yes", pack: "fuzzies-6", name: "Reviews", glyph: "check", tone: "purple", below: true },
]);
const AGENT_GUIDE_GATE = Object.freeze({ label: "Human" });

/** The page's sections, one shown at a time. Technical details stays folded at the end of Common questions. */
const AGENT_GUIDE_TABS = Object.freeze([
  { value: "overview", label: "Overview" },
  { value: "agents", label: "Your agents" },
  { value: "questions", label: "Common questions" },
]);

/** Common questions, answered in a sentence or two. Fictional names only. */
const AGENT_GUIDE_QUESTIONS = Object.freeze([
  {
    question: "Can an agent spend money or email a customer on its own?",
    answer: "Not by default. It drafts the change and opens a Review, and nothing goes out until a person approves it. A job runs on its own only if someone lets it act without asking, and those runs still show in Reviews.",
  },
  {
    question: "What is the difference between Reports and Reviews?",
    answer: "Reports are finished updates to read, search and mark Done — nothing changes when you open one. Reviews hold edits to live systems like Shopify, Google Ads or your CRM, waiting for your OK unless you let a job act on its own.",
  },
  {
    question: "How do Context, Goals and Jobs fit together?",
    answer: "Context holds the playbooks, notes and files your business works from. Goals name the outcomes you want to reach. Jobs are the recurring or on-demand work agents run using that Context to move those Goals forward.",
  },
  {
    question: "If Sam asks my agent something, whose access does it use?",
    answer: "Yours. An agent always works as its owner. For a shared channel, use a team agent set to one business, or set your own agent's Audience to Only me.",
  },
  {
    question: "What happens when I close my laptop?",
    answer: "Local agents stop until Buzz is open again. Cloud agents keep running, and so do their scheduled jobs.",
  },
  {
    question: "What can a team agent for one business see?",
    answer: "Only that business, through Black 4 tools. It has no files or terminal on anyone's computer.",
  },
]);

/** The technical detail, kept out of the way until someone opens it. */
const AGENT_GUIDE_DETAILS = Object.freeze([
  "Context, Goals, Jobs, Reports and Reviews all sync with Platform Control through the Black 4 MCP, scoped strictly to the selected business.",
  "Every Black 4 request an agent makes is signed with its Buzz key and its owner's NIP-OA attestation. No passwords or API keys are handed to the model.",
  "Settings → Black 4 → Agent access links your Buzz identity to your Black 4 account so your agents can use Black 4. You can remove the link at any time.",
  "Platform Control decides which businesses, connections and skills an account can reach. Black 4 in Buzz never widens that.",
  "Audience settings: Only me (owner-only), Staff (staff), One business (business), Anyone in channel (anyone). Direct messages always stay with the agent's owner.",
]);

/** Structured setup summary for an agent, shown at the top of its view so
 * where it runs, who can wake it, and which Black 4 identity it acts as are
 * unmistakable at a glance. */
function agentSetupSummary({ machine, respondTo, businessRows = [], createdBy, yours = true, account, agentLink, access = "full", local = false } = {}) {
  const isCloud = !local && machine?.kind === "cloud";
  const location = local
    ? { label: "Local computer", badge: "Local", tone: "neutral", detail: "Runs on this computer while Buzz is open." }
    : isCloud
      ? { label: machine?.label || "Black 4 Cloud", badge: "Cloud · 24/7", tone: "success", detail: "Runs 24/7 in the cloud, even when your computer is off." }
      : { label: machine?.label || "Black 4 hardware", badge: "Hosted · 24/7", tone: "success", detail: "Runs continuously on a dedicated Black 4 machine." };

  const rawAudience = String(respondTo || (local ? "anyone" : ""));
  let audience;
  if (rawAudience === "owner-only") {
    audience = { label: "Owner only", badge: "Owner only", tone: "neutral", open: false, detail: "Only the agent's owner can wake or message it." };
  } else if (rawAudience === "staff") {
    audience = { label: "Black 4 staff", badge: "Staff", tone: "neutral", open: true, detail: "Any verified Black 4 staff member can @mention it in channels. Actions still run under its linked Black 4 identity." };
  } else if (rawAudience.startsWith("business:")) {
    const bizId = rawAudience.slice("business:".length);
    const bizName = (businessRows ?? []).find((row) => row.id === bizId)?.name || bizId;
    audience = {
      label: bizName,
      badge: `Business · ${bizName}`,
      tone: "neutral",
      open: true,
      detail: access === "platform"
        ? `Staff and ${bizName} members can @mention it in channels. Restricted to Black 4 tools only.`
        : `Staff and ${bizName} members can @mention it in channels. Actions still run under its linked Black 4 identity.`,
    };
  } else if (rawAudience === "anyone") {
    audience = {
      label: "Anyone in channel",
      badge: "Anyone in channel",
      tone: "neutral",
      open: true,
      detail: local
        ? "Anyone in a shared channel can @mention it while Buzz is open. Actions run under your linked Black 4 identity."
        : "Anyone in a shared channel can @mention it. Actions still run under its linked Black 4 identity.",
    };
  } else {
    audience = { label: "Checking…", badge: "Checking…", tone: "neutral", open: false, detail: "Reading who can wake this agent." };
  }

  let identity;
  const linked = agentLink?.status === "linked";
  if (yours === false && createdBy) {
    identity = {
      label: `${createdBy}’s Black 4 account`,
      badge: "Owner’s seat",
      tone: "neutral",
      detail: access === "platform"
        ? "Acts with its creator's Black 4 identity · Black 4 tools only (writes gated by Reviews)."
        : "Acts with its creator's Black 4 identity · writes to customer systems require human approval in Reviews.",
    };
  } else if (account?.email) {
    identity = {
      label: account.email,
      badge: linked ? "Linked" : agentLink?.status ? "Not linked" : "Connected",
      tone: linked ? "success" : "neutral",
      detail: access === "platform"
        ? "Acts as your Black 4 account · Black 4 tools only (no shell or local files)."
        : "Acts as your Black 4 account · writes to customer systems require human approval in Reviews.",
    };
  } else {
    identity = {
      label: "Linked Black 4 account",
      badge: linked ? "Linked" : "Sign in",
      tone: linked ? "success" : "neutral",
      detail: "Signs Black 4 MCP requests with the agent's key and its owner's NIP-OA attestation.",
    };
  }

  return { location, audience, identity };
}

/** Compact, unmistakable setup card rendered at the top of an open agent. */
function agentSetupSummaryView(React, { summary, onOpenGuide }) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { SectionTitle, Group, Row, Badge, Button, Stack, Actions } = ui;
  return h("div", null,
    h(SectionTitle, { title: "How this agent is set up" }),
    h(Stack, { gap: 2 },
      h(Group, null,
        h(Row, {
          title: "Where it runs",
          description: summary.location.detail,
          trailing: h(Badge, { tone: summary.location.tone }, summary.location.badge),
        }),
        h(Row, {
          title: "Who can wake it",
          description: summary.audience.detail,
          trailing: h(Badge, { tone: summary.audience.tone }, summary.audience.badge),
        }),
        h(Row, {
          title: "Black 4 identity",
          description: `${summary.identity.label} · ${summary.identity.detail}`,
          trailing: h(Badge, { tone: summary.identity.tone }, summary.identity.badge),
        })),
      onOpenGuide
        ? h(Actions, null, h(Button, { size: "sm", variant: "subtle", onClick: onOpenGuide }, AGENT_GUIDE_TITLE))
        : null));
}

// ---- "Your agents right now": real rows from Buzz and Black 4 hosts ---------

/** An audience value's label, in the guide's words. */
function guideAudienceLabel(respondTo, businessRows = []) {
  const value = String(respondTo ?? "");
  if (value === "owner-only") return "Only me";
  if (value === "staff") return "Staff";
  if (value === "anyone") return "Anyone in channel";
  if (value.startsWith("business:")) {
    const id = value.slice("business:".length);
    return (businessRows ?? []).find((row) => row.id === id)?.name || "One business";
  }
  return "";
}

/** What Black 4 hosts say about the person's agents, kept for the guide: the
 * hardware part offers a `list` while it is mounted (`use`), the guide reads
 * and refreshes it. No provider means no hosts to ask: the page then shows
 * only what Buzz knows. */
function hostedAgentsStore() {
  let provider = null;
  let state = { status: "idle", rows: [], error: null };
  let inflight = null;
  const listeners = new Set();
  const notify = () => { for (const listener of [...listeners]) { try { listener(); } catch {} } };
  const set = (next) => { state = { ...state, ...next }; notify(); };
  const refresh = () => {
    if (!provider) return Promise.resolve();
    if (inflight) return inflight;
    const mine = provider;
    set({ status: "loading", error: null });
    inflight = Promise.resolve()
      .then(() => mine.list())
      .then((rows) => { if (provider === mine) set({ status: "ready", rows: Array.isArray(rows) ? rows : [], error: null }); },
        (error) => { if (provider === mine) set({ status: "failed", error: String(error?.message ?? error) }); })
      .finally(() => { inflight = null; });
    return inflight;
  };
  return {
    use(next) {
      provider = next ?? null;
      if (!provider) { set({ status: "idle", rows: [], error: null }); return; }
      void refresh();
    },
    read: () => state,
    refresh,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
}

/** The rows of "Your agents right now": Buzz's agents owned by the viewer,
 * each told more by a Black 4 host's `list` where one holds it (audience,
 * access, where it runs), plus hosted agents the host says are the viewer's
 * that this Buzz does not list. A row is risky when the agent acts with the
 * person's full seat and anyone, or any staff member, may wake it. */
function guideAgentRows({ local = [], viewer = null, hosted = { status: "idle", rows: [] }, businessRows = [] } = {}) {
  const mine = (Array.isArray(local) ? local : []).filter((agent) => agent?.pubkey && (!viewer || agent.owner === viewer));
  const byKey = new Map();
  for (const row of hosted?.rows ?? []) if (row?.pubkey) byKey.set(String(row.pubkey).toLowerCase(), row);
  const seen = new Set();
  const rows = [];
  const build = (agent, host) => {
    const pubkey = String(agent?.pubkey ?? host?.pubkey);
    const name = agent?.name || host?.name || pubkey.slice(0, 8);
    const picture = agent?.picture ?? host?.picture ?? undefined;
    const place = host ? (host.machine?.kind === "cloud" ? "cloud" : "hosted") : agent?.place === "here" ? "local" : agent?.place === "elsewhere" ? "elsewhere" : "hosted";
    const runsOn = place === "cloud" ? "Cloud · 24/7" : place === "hosted" ? (host?.machine?.label ? `${host.machine.label} · 24/7` : "Hosted · 24/7") : place === "elsewhere" ? "Another computer" : "Local";
    const audience = host ? String(host.respondTo ?? "") : "";
    const audienceLabel = guideAudienceLabel(audience, businessRows);
    // A hosted agent its host has not described yet: nothing is assumed about it.
    const unread = !host && place !== "local" && place !== "elsewhere";
    const access = host?.access === "platform" ? "platform" : unread ? "" : "full";
    const scoped = access === "platform";
    const accessLabel = unread ? "" : scoped ? (audience.startsWith("business:") ? "One business only" : "Black 4 tools only") : "Your full Black 4 seat";
    const risky = !scoped && (audience === "anyone" || audience === "staff");
    const summary = risky ? `${audienceLabel} on your full seat`
      : audience === "owner-only" ? "Only you can ask"
      : audience.startsWith("business:") ? `Team agent · ${audienceLabel}`
      : audience === "anyone" || audience === "staff" ? `${audienceLabel} · Black 4 tools only`
      : place === "local" || place === "elsewhere" ? "Audience set in Agents" : "";
    rows.push({ id: pubkey, pubkey, name, picture, place, runsOn, audience, audienceLabel, access, accessLabel, risky, summary, unread, hostedBy: host?.machine?.label ?? null });
  };
  for (const agent of mine) {
    const key = String(agent.pubkey).toLowerCase();
    seen.add(key);
    build(agent, byKey.get(key));
  }
  for (const [key, host] of byKey) if (!seen.has(key) && host.yours !== false) build(null, host);
  rows.sort((a, b) => Number(b.risky) - Number(a.risky) || a.name.localeCompare(b.name));
  return { rows, loading: hosted?.status === "loading" && !(hosted.rows ?? []).length, error: hosted?.status === "failed" ? hosted.error || "Black 4 hosts did not answer." : null };
}

/** The guide's view of the person's agents: Buzz's `agents` and `relay`
 * (whose they are), the hosted store, and `businesses` (a business's name
 * for an audience), read together and refreshed on demand. */
function guideAgentSource({ agents, relay, hosted, businesses } = {}) {
  const listeners = new Set();
  let businessRows = null;
  let businessRead = null;
  const notify = () => { for (const listener of [...listeners]) { try { listener(); } catch {} } };
  const readBusinesses = () => {
    if (businessRows || typeof businesses !== "function" || businessRead) return;
    businessRead = Promise.resolve().then(() => businesses())
      .then((rows) => { businessRows = Array.isArray(rows) ? rows : []; }, () => {})
      .finally(() => { businessRead = null; notify(); });
  };
  const read = () => {
    let viewer = null;
    let local = [];
    try { viewer = relay?.snapshot?.()?.viewer ?? null; } catch {}
    try { local = agents?.snapshot?.()?.agents ?? []; } catch {}
    return guideAgentRows({ local, viewer, hosted: hosted?.read?.() ?? { status: "idle", rows: [] }, businessRows: businessRows ?? [] });
  };
  return {
    read,
    subscribe(listener) {
      listeners.add(listener);
      const offs = [];
      for (const service of [agents, relay, hosted]) { try { offs.push(service?.subscribe?.(notify)); } catch {} }
      return () => { listeners.delete(listener); for (const off of offs) { try { off?.(); } catch {} } };
    },
    refresh() { readBusinesses(); try { void hosted?.refresh?.(); } catch {} },
  };
}

/** The bundled "How Black 4 Works" page in Buzz, drawn solely with the Buzz UI
 * kit. `source`: a guideAgentSource; `openAgent(pubkey)`: Buzz's Agents page
 * on that agent (where its Audience is changed); `openScreen(screen)`: opens
 * one of the six Black 4 screens when its card is clicked. */
function agentGuidePage(React, { openReviews, openSettings, openAgent, openScreen, source, reviews } = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const { Page, PanelHeader, PanelBody, Stack, SectionTitle, Columns, InfoCard, Chip, Paragraph, Line, Caption, Disclosure, Accordion, Button, Tabs, Hero, FlowStrip,
    RosterTable, AvatarCell, Avatar, StatusBadge, Skeleton, EmptyState, Note, Strong, QuietLine, AVATARS } = ui;
  const packUrl = (id) => AVATARS.find((avatar) => avatar.id === id)?.url;
  const flow = AGENT_GUIDE_FLOW.map((stage) => ({ ...stage, picture: packUrl(stage.pack) }));
  const openFor = (screen) => {
    if (typeof openScreen === "function") return () => openScreen(screen);
    if (screen === "reviews" && typeof openReviews === "function") return openReviews;
    if (screen === "agents" && typeof openAgent === "function") return () => openAgent();
    return undefined;
  };

  /** The person's agents, as the source reads them now, kept current. */
  const useAgents = () => {
    const [state, setState] = React.useState(() => (source ? source.read() : { rows: [], loading: false, error: null }));
    React.useEffect(() => {
      if (!source) return undefined;
      const sync = () => setState(source.read());
      const off = source.subscribe(sync);
      source.refresh();
      sync();
      return off;
    }, []);
    return state;
  };

  function AgentsNow() {
    const { rows, loading, error } = useAgents();
    const columns = [
      { key: "agent", label: "Agent", wrap: true },
      { key: "runsOn", label: "Runs on" },
      { key: "audience", label: "Audience" },
      { key: "access", label: "Access" },
      { key: "action", label: "", align: "end" },
    ];
    const table = rows.length ? h(RosterTable, { label: "Your agents right now", columns, rows: rows.map((row) => ({
      id: row.id,
      cells: {
        agent: h(AvatarCell, { avatar: h(Avatar, { name: row.name, picture: row.picture, size: "small", shape: "squircle" }) },
          Strong(row.name),
          row.summary ? h(QuietLine, { glyph: row.risky ? "alert" : row.access === "platform" ? "lock" : "user" }, row.summary) : null),
        runsOn: h(Chip, { label: row.runsOn, tone: row.place === "cloud" ? "amber" : undefined }),
        audience: row.audienceLabel
          ? (row.risky ? h(StatusBadge, { tone: "warning", title: "Anyone who can see the channel can put this agent to work with your access." }, row.audienceLabel)
            : h(Chip, { label: row.audienceLabel, tone: row.audience === "owner-only" ? "blue" : row.audience.startsWith("business:") ? "green" : undefined }))
          : Caption(row.unread ? "Not read yet" : "Set in Agents"),
        access: row.accessLabel ? Line(row.accessLabel) : Caption("Not read yet"),
        action: row.risky && openAgent ? h(Button, { size: "sm", variant: "outline", onClick: () => openAgent(row.pubkey) }, "Open agent") : null,
      },
    })) }) : null;
    return h("section", { "aria-label": "Your agents right now" },
      h(Stack, { gap: 2 },
        h(SectionTitle, { title: "Your agents right now", subtitle: rows.some((row) => row.risky)
          ? "An agent marked Anyone in channel or Staff works with your full seat for whoever asks. Open it to narrow its Audience."
          : "Where each of your agents runs, who can wake it, and whose access it uses." }),
        table,
        loading && !rows.length ? h(Skeleton, { layout: "list" }) : null,
        !loading && !rows.length && !error ? h(EmptyState, { glyph: "robot", title: "No agents yet", description: "Make one in Agents. It will show here with where it runs and who can ask it.",
          action: openAgent ? h(Button, { size: "sm", variant: "subtle", onClick: () => openAgent() }, "Open Agents") : undefined }) : null,
        error ? Note(`Black 4 hosted agents are not shown: ${error}`) : null));
  }

  return function AgentGuidePage({ openInPanel } = {}) {
    const [tab, setTab] = React.useState("overview");
    const section = tab === "agents" ? h(AgentsNow)
      : tab === "questions" ? h("section", { "aria-label": "Common questions" },
        h(Stack, { gap: 3 },
          h(SectionTitle, { title: "Common questions" }),
          h(Accordion, { label: "Common questions", open: [AGENT_GUIDE_QUESTIONS[0].question],
            items: AGENT_GUIDE_QUESTIONS.map((item) => ({ id: item.question, title: item.question, content: Paragraph(item.answer) })) }),
          h(Disclosure, { title: "Technical details", glyph: "settings", defaultOpen: false },
            h(Stack, { gap: 2 }, ...AGENT_GUIDE_DETAILS.map((line, index) => h("div", { key: String(index) }, Paragraph(line)))))))
      : h("section", { "aria-label": "How it works" },
        h(Columns, { label: "How it works", min: "18rem" },
          ...AGENT_GUIDE_STEPS.map((step, index) => h(InfoCard, {
            key: step.screen,
            glyph: step.glyph,
            tone: AGENT_GUIDE_TONES[index],
            title: step.title,
            onClick: openInPanel ? () => openInPanel(step.screen) : openFor(step.screen),
          }, Line(step.body)))));
    return h(Page, {
      label: AGENT_GUIDE_TITLE,
      header: h(PanelHeader, { title: AGENT_GUIDE_TITLE, glyph: AGENT_GUIDE_GLYPH }),
    },
      h(PanelBody, null,
        h(Stack, { gap: "section" },
          h(Hero, { label: "How Black 4 works", title: "How Black 4 runs work for your business",
            lede: "Context holds what you know, Goals set the target, and Jobs put agents to work. Read updates in Reports, and approve changes in Reviews unless you let a job act on its own." },
            h(FlowStrip, { label: "How Black 4 connects your business", stages: flow, compact: !!openInPanel, gate: AGENT_GUIDE_GATE })),
          h(Tabs, { label: "Guide sections", value: tab, items: AGENT_GUIDE_TABS.map((item) => ({ ...item })), onChange: setTab }),
          section)));
  };
}
