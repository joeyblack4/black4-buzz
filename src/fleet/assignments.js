// ---- Personal cloud assistants: assign & accept (stock Buzz DM + Bestie) ----
// Pure helpers and Buzz UI kit screens (kit/buzz-ui.js only) for the
// admin-prepared personal assistant handoff:
// 1. Admin / Black 4 staff creates a pending cloud_agent_assignment for a
//    teammate on <Company> Cloud (funded by the company cloud pool by default).
// 2. Teammate sees "Your personal assistant is ready" at the top of Black 4
//    Team Agents (and Settings), clicks Accept, and Buzz creates the agent
//    under their own Buzz key so stock Buzz lets them DM it and set it as
//    their Bestie immediately.

/** True when a cloud_agent_assignment is addressed to the signed-in viewer. */
function assignmentForViewer(assignment, viewer) {
  if (!assignment || !viewer) return false;
  const viewerEmail = typeof viewer.email === "string" ? viewer.email.trim().toLowerCase() : "";
  const assigneeEmail = typeof assignment.assigneeEmail === "string" ? assignment.assigneeEmail.trim().toLowerCase() : "";
  if (viewerEmail && assigneeEmail && viewerEmail === assigneeEmail) return true;
  if (viewer.workosUserId && assignment.assigneeWorkosUserId && viewer.workosUserId === assignment.assigneeWorkosUserId) return true;
  return false;
}

/** Splits pending assignments into those addressed to the signed-in viewer
 * (ready for them to Accept) and those waiting on other teammates (shown to
 * admins/staff with a Cancel action). */
function splitPendingAssignments(assignments = [], viewer = null) {
  const mine = [];
  const waiting = [];
  for (const item of Array.isArray(assignments) ? assignments : []) {
    if (!item || item.status !== "pending") continue;
    if (assignmentForViewer(item, viewer)) mine.push(item);
    else waiting.push(item);
  }
  return { mine, waiting };
}

/** Keeps assignments whose cloud host is registered in the active Buzz
 * community separate from offers that belong to another community. */
function scopeAssignmentsToHosts(assignments = [], hosts = []) {
  const hostIds = new Set(
    (Array.isArray(hosts) ? hosts : [])
      .map((entry) => (typeof entry === "string" ? entry : entry?.id ?? entry?.hostId ?? ""))
      .map((id) => String(id).trim().toLowerCase())
      .filter(Boolean),
  );
  const inCommunity = [];
  const otherCommunity = [];
  for (const item of Array.isArray(assignments) ? assignments : []) {
    if (!item) continue;
    const target = typeof item.hostId === "string" ? item.hostId.trim().toLowerCase() : "";
    if (target && hostIds.has(target)) inCommunity.push(item);
    else otherCommunity.push(item);
  }
  return { inCommunity, otherCommunity };
}

/** Teammates eligible for the assignment picker (non-staff, excluding the
 * signed-in viewer so delegated builders with a self-only directory fall back
 * cleanly to manual email entry). */
function teammatePickerOptions(people = [], viewerEmail = "") {
  const self = typeof viewerEmail === "string" ? viewerEmail.trim().toLowerCase() : "";
  const seen = new Set();
  const options = [];
  for (const person of Array.isArray(people) ? people : []) {
    const email = typeof person?.email === "string" ? person.email.trim() : "";
    if (!email || person.staff) continue;
    const key = email.toLowerCase();
    if (self && key === self) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    options.push({
      id: email,
      email,
      workosUserId: person.workosUserId ?? "",
      name: person.name ?? "",
      label: person.name ? `${person.name} (${email})` : email,
      detail: person.role,
    });
  }
  return options;
}

/** Cloud hosts where the signed-in person is allowed to assign a personal
 * assistant to a teammate (staff, business admin, or explicit canAssign grant). */
function assignableCloudHosts(hosts = [], viewer = null) {
  if (!Array.isArray(hosts)) return [];
  const staff = viewer?.staff === true;
  return hosts.filter((host) => {
    if (!host || host.kind !== "cloud" || !host.businessId) return false;
    if (staff) return true;
    if (host.capabilities && typeof host.capabilities.canAssign === "boolean") return host.capabilities.canAssign;
    return viewer?.admin === true;
  });
}

/** Suggested default name for a teammate's personal assistant. */
function defaultAssistantName(person) {
  const raw = typeof person?.name === "string" && person.name.trim()
    ? person.name.trim().split(/\s+/)[0]
    : typeof person?.email === "string" && person.email.includes("@")
      ? person.email.split("@")[0].split(/[._-]/)[0]
      : "";
  const clean = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
  return clean ? `${clean}'s Assistant` : "Personal Assistant";
}

/** Builds the POST /v1/agent-hosts/:hostId/assignments body from form state.
 * Throws a plain sentence if required fields are missing. */
function buildPersonalAssignmentPayload(draft = {}) {
  const email = typeof draft.assigneeEmail === "string" ? draft.assigneeEmail.trim().toLowerCase() : "";
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Choose a teammate (or enter a valid work email).");
  }
  const name = typeof draft.name === "string" ? draft.name.trim() : "";
  if (!name) throw new Error("Give the assistant a name.");
  if (name.length > 80) throw new Error("Keep the assistant name under 80 characters.");
  const instructions = typeof draft.instructions === "string" ? draft.instructions.trim().slice(0, 20_000) : "";
  const harness = typeof draft.harness === "string" && draft.harness.trim() ? draft.harness.trim().toLowerCase() : "claude";
  const billingMode = draft.billingMode === "personal" ? "personal" : "business_pool";
  const payload = {
    ...(typeof draft.assigneeWorkosUserId === "string" && draft.assigneeWorkosUserId.trim()
      ? { assigneeWorkosUserId: draft.assigneeWorkosUserId.trim() }
      : {}),
    assigneeEmail: email,
    name,
    instructions,
    harness,
    billingMode,
    respondTo: "owner-only",
    dmRespondTo: "owner-only",
  };
  return payload;
}

/** Buzz UI kit screens for creating, waiting on, and accepting personal cloud
 * assistants. Drawn strictly with kit/buzz-ui.js components. */
function personalAssignmentScreens(React) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const {
    Page, PanelHeader, PanelBody, SectionTitle, Group, Row, Button, IconButton, Input, TextField,
    Pill, Disclosure, InfoCard, Stack, Actions, Caption, Heading,
    ErrorLine, StatusBadge,
  } = ui;

  /** Shown prominently to a teammate who has pending (or just-accepted)
   * personal cloud assistants ready to turn on under their own Buzz key. */
  const PendingAssignmentsSection = ({
    items = [],
    otherCommunity = [],
    accepted = [],
    busyId = "",
    error = "",
    canCreate = true,
    onAccept,
    onDecline,
    onOpenAgent,
  }) => {
    if (!items.length && !otherCommunity.length && !accepted.length) return null;
    return h(Stack, { gap: 2 },
      h(SectionTitle, { title: "Your personal assistant" }),
      h(Group, null,
        ...items.map((assignment) => {
          const funded = assignment.billingMode === "business_pool"
            ? "Funded by your company's cloud pool"
            : "Runs on your credentials";
          const by = assignment.createdByEmail ? `Set up by ${assignment.createdByEmail} · ` : "";
          const working = busyId === assignment.assignmentId;
          return h(Row, {
            key: assignment.assignmentId,
            title: assignment.name,
            description: `${by}${funded}. Private to you — ready for direct messages and Bestie once you accept.`,
            trailing: h(Actions, null,
              onDecline ? h(Button, {
                size: "sm",
                variant: "subtle",
                disabled: Boolean(busyId),
                onClick: () => void onDecline(assignment),
              }, "Decline") : null,
              h(Button, {
                size: "sm",
                variant: "prominent",
                disabled: Boolean(busyId) || !canCreate,
                loading: working,
                onClick: () => void onAccept?.(assignment),
              }, working ? "Setting up…" : "Accept assistant")),
          });
        }),
        ...otherCommunity.map((assignment) => h(Row, {
          key: `other-${assignment.assignmentId}`,
          title: assignment.name,
          description: "Ready in another Buzz community — switch to that company's community in Buzz to accept.",
          trailing: h(StatusBadge, { tone: "unknown" }, "Other community"),
        })),
        ...accepted.map((entry) => h(Row, {
          key: `accepted-${entry.assignmentId || entry.pubkey}`,
          title: `${entry.name} is ready`,
          description: "Open it in Buzz to start a direct message, or choose Make my bestie in its menu so it keeps you briefed.",
          trailing: h(Button, {
            size: "sm",
            variant: "prominent",
            onClick: () => onOpenAgent?.(entry.pubkey),
          }, "Open assistant"),
        }))),
      error ? ErrorLine(error) : null);
  };

  /** Shown to admins & Black 4 staff when personal assistants are waiting on
   * teammates to click Accept in Buzz. */
  const WaitingAssignmentsSection = ({
    items = [],
    hosts = [],
    busyId = "",
    error = "",
    onCancel,
  }) => {
    if (!items.length) return null;
    const hostLabelOf = (id) => hosts.find((entry) => entry.id === id)?.label ?? id;
    return h(Stack, { gap: 2 },
      h(SectionTitle, { title: "Waiting for teammates to accept" }),
      h(Group, null,
        ...items.map((assignment) => {
          const working = busyId === assignment.assignmentId;
          return h(Row, {
            key: assignment.assignmentId,
            title: assignment.name,
            description: `For ${assignment.assigneeEmail} · Runs on ${hostLabelOf(assignment.hostId)}`,
            trailing: h(Actions, null,
              h(StatusBadge, { tone: "working" }, "Waiting"),
              onCancel ? h(Button, {
                size: "sm",
                variant: "subtle",
                disabled: Boolean(busyId),
                loading: working,
                onClick: () => void onCancel(assignment),
              }, "Cancel") : null),
          });
        })),
      error ? ErrorLine(error) : null);
  };

  const CUSTOM_EMAIL_OPTION = "__custom_email__";

  /** Zero-jargon screen for Black 4 staff, Customer Admins, or permitted
   * builders to prepare a personal cloud assistant for a teammate. */
  const CreatePersonalAssistant = ({
    hosts = [],
    initialHostId = null,
    viewer = null,
    loadBusinessContext,
    onCreate,
    onClose,
  }) => {
    const defaultHost = hosts.find((entry) => entry.id === initialHostId) ?? hosts[0] ?? null;
    const [hostId, setHostId] = React.useState(defaultHost?.id ?? "");
    const [people, setPeople] = React.useState([]);
    const [loadingContext, setLoadingContext] = React.useState(false);
    const [manualEmail, setManualEmail] = React.useState(false);
    const [assigneeEmail, setAssigneeEmail] = React.useState("");
    const [assigneeWorkosUserId, setAssigneeWorkosUserId] = React.useState("");
    const [name, setName] = React.useState("");
    const [nameTouched, setNameTouched] = React.useState(false);
    const [instructions, setInstructions] = React.useState("");
    const [harness, setHarness] = React.useState("claude");
    const [billingMode, setBillingMode] = React.useState("business_pool");
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState("");

    const selectedHost = hosts.find((entry) => entry.id === hostId) ?? defaultHost;

    React.useEffect(() => {
      if (!selectedHost?.businessId || typeof loadBusinessContext !== "function") return undefined;
      let alive = true;
      setLoadingContext(true);
      void loadBusinessContext(selectedHost.businessId).then(
        (ctxData) => {
          if (!alive) return;
          const nextPeople = teammatePickerOptions(ctxData?.people, viewer?.email);
          setPeople(nextPeople);
          if (nextPeople.length > 0 && !manualEmail && !nextPeople.some((p) => p.email.toLowerCase() === assigneeEmail.toLowerCase())) {
            const first = nextPeople[0];
            setAssigneeEmail(first.email);
            setAssigneeWorkosUserId(first.workosUserId ?? "");
            if (!nameTouched) setName(defaultAssistantName(first));
          }
        },
        () => {},
      ).finally(() => { if (alive) setLoadingContext(false); });
      return () => { alive = false; };
    }, [selectedHost?.businessId]);

    const choosePerson = (value) => {
      if (value === CUSTOM_EMAIL_OPTION) {
        setManualEmail(true);
        setAssigneeEmail("");
        setAssigneeWorkosUserId("");
        return;
      }
      setManualEmail(false);
      const match = people.find((p) => p.email.toLowerCase() === String(value).toLowerCase()) ?? null;
      setAssigneeEmail(match?.email ?? String(value));
      setAssigneeWorkosUserId(match?.workosUserId ?? "");
      if (!nameTouched) setName(defaultAssistantName(match ?? { email: value }));
    };

    const submit = async () => {
      setError("");
      if (!selectedHost) { setError("Choose a cloud host first."); return; }
      let payload;
      try {
        payload = buildPersonalAssignmentPayload({
          assigneeWorkosUserId,
          assigneeEmail,
          name,
          instructions,
          harness,
          billingMode,
        });
      } catch (validationError) {
        setError(String(validationError?.message ?? validationError));
        return;
      }
      setBusy(true);
      try {
        const created = await onCreate(selectedHost.id, payload);
        onClose?.(created);
      } catch (failure) {
        setError(String(failure?.message ?? failure));
      } finally {
        setBusy(false);
      }
    };

    const personOptions = people.length > 0
      ? [
          ...people.map((p) => ({ id: p.email, label: p.label, detail: p.detail })),
          { id: CUSTOM_EMAIL_OPTION, label: "Enter another email…" },
        ]
      : [];
    const showManualInput = manualEmail || personOptions.length === 0;
    const hostLabel = selectedHost?.label ?? "Company Cloud";
    const personLabel = people.find((p) => p.email.toLowerCase() === assigneeEmail.toLowerCase())?.name || assigneeEmail || "your teammate";
    const fundingLead = billingMode === "personal"
      ? `Runs on ${hostLabel} using ${personLabel}'s own model credentials.`
      : `Runs on ${hostLabel} and is funded by the company cloud pool.`;

    return h(Page, {
      label: "Set up personal assistant",
      fill: true,
      header: h(PanelHeader, {
        title: "New personal assistant",
        navigation: h(IconButton, { glyph: "back", label: "Back to Team Agents", onClick: () => onClose?.(null) }),
      }),
    },
      h(PanelBody, null,
        h(Stack, { gap: 4 },
          Heading("Create a personal cloud assistant for a teammate"),
          h(InfoCard, {
            glyph: "user",
            tone: "blue",
            title: `Private to ${personLabel}`,
            lead: fundingLead,
          }, Caption("Once they click Accept in Buzz, it runs under their own Buzz identity so they can DM it and set it as their Bestie immediately.")),
          h(Group, null,
            hosts.length > 1 ? h(Row, {
              title: "Company cloud",
              description: "Which company's cloud host runs this assistant.",
              trailing: h(Pill, {
                label: "Company cloud",
                value: hostId,
                disabled: busy,
                options: hosts.map((entry) => ({ id: entry.id, label: entry.label })),
                onChange: (next) => { setHostId(next); setManualEmail(false); setAssigneeEmail(""); setAssigneeWorkosUserId(""); if (!nameTouched) setName(""); },
              }),
            }) : null,
            personOptions.length > 0 ? h(Row, {
              title: "Teammate",
              description: loadingContext ? "Loading teammates…" : "Only they will see and accept this assistant.",
              trailing: h(Pill, {
                label: "Teammate",
                value: showManualInput ? CUSTOM_EMAIL_OPTION : assigneeEmail,
                disabled: busy,
                options: personOptions,
                onChange: choosePerson,
              }),
            }) : null,
            showManualInput ? h(Row, {
              title: "Teammate email",
              description: loadingContext ? "Loading teammates…" : "Enter the teammate's work email in this business.",
              trailing: h(Input, {
                value: assigneeEmail,
                placeholder: "teammate@company.com",
                disabled: busy,
                onChange: (event) => {
                  const next = event.target.value;
                  setAssigneeEmail(next);
                  setAssigneeWorkosUserId("");
                  if (!nameTouched && next.includes("@")) setName(defaultAssistantName({ email: next }));
                },
              }),
            }) : null,
            h(Row, {
              title: "Assistant name",
              description: "How it appears in their Buzz DMs and Bestie bar.",
              trailing: h(Input, {
                value: name,
                maxLength: 80,
                placeholder: "Assistant name",
                disabled: busy,
                onChange: (event) => { setName(event.target.value); setNameTouched(true); },
              }),
            })),
          h(TextField, {
            label: "Instructions",
            optional: true,
            rows: 4,
            maxLength: 20_000,
            placeholder: "Describe their role, daily workflow, or how this assistant should help them…",
            value: instructions,
            disabled: busy,
            onChange: setInstructions,
          }),
          h(InfoCard, {
            glyph: "lock",
            tone: "green",
            title: "Uses their Black 4 access",
            lead: "Runs under their own Buzz identity and uses their existing Black 4 account access once accepted.",
          }, Caption("The assistant can answer DMs from your teammate and from other agents they own. Your teammate can set it as their Bestie."),
            assigneeEmail.trim() ? Caption(bindingPersonalSetup({
              you: assignmentForViewer({ assigneeEmail, assigneeWorkosUserId }, viewer),
              first: "your teammate",
            })) : null),
          h(Disclosure, { title: "Advanced options (runtime & funding)" },
            h(Group, null,
              h(Row, {
                title: "Runtime",
                description: "Defaults to Claude Code on the company cloud.",
                trailing: h(Pill, {
                  label: "Runtime",
                  value: harness,
                  disabled: busy,
                  options: [
                    { id: "claude", label: "Claude Code" },
                    { id: "codex", label: "Codex" },
                    { id: "grok", label: "Grok Build" },
                  ],
                  onChange: setHarness,
                }),
              }),
              h(Row, {
                title: "Funding",
                description: "Who pays for this assistant's model usage.",
                trailing: h(Pill, {
                  label: "Funding",
                  value: billingMode,
                  disabled: busy,
                  options: [
                    { id: "business_pool", label: "Company cloud pool" },
                    { id: "personal", label: "Teammate's own credentials" },
                  ],
                  onChange: setBillingMode,
                }),
              }))),
          error ? ErrorLine(error) : null,
          h(Actions, null,
            h(Button, { variant: "subtle", disabled: busy, onClick: () => onClose?.(null) }, "Cancel"),
            h(Button, { variant: "prominent", loading: busy, disabled: busy, onClick: () => void submit() }, "Create personal assistant")))));
  };

  return { PendingAssignmentsSection, WaitingAssignmentsSection, CreatePersonalAssistant };
}

export { assignmentForViewer, splitPendingAssignments, scopeAssignmentsToHosts, teammatePickerOptions, assignableCloudHosts, defaultAssistantName, buildPersonalAssignmentPayload, personalAssignmentScreens };
