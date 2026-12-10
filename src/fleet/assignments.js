// ---- Personal cloud assistants: assign & accept (stock Buzz DM + Bestie) ----
// Pure helpers and Buzz UI kit screens (kit/buzz-ui.js only) for the
// admin-prepared personal assistant handoff:
// 1. Admin / Black 4 staff creates a pending cloud_agent_assignment for a
//    teammate on <Company> Cloud (funded by the company cloud pool, optional
//    tool cap, private owner-only DM/Bestie).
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
    Page, PanelHeader, PanelBody, SectionTitle, Group, Row, Button, Input, TextField,
    Pill, SwitchRow, Checkbox, Disclosure, InfoCard, Stack, Actions, Caption, Heading,
    Line, Alert, StatusBadge,
  } = ui;

  /** Shown prominently to a teammate who has pending (or just-accepted)
   * personal cloud assistants ready to turn on under their own Buzz key. */
  const PendingAssignmentsSection = ({
    items = [],
    accepted = [],
    busyId = "",
    error = "",
    canCreate = true,
    onAccept,
    onDecline,
    onOpenAgent,
  }) => {
    if (!items.length && !accepted.length) return null;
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
        ...accepted.map((entry) => h(Row, {
          key: `accepted-${entry.assignmentId || entry.pubkey}`,
          title: `${entry.name} is ready`,
          description: "Open it in Buzz to start a direct message, or set it as your Bestie so it keeps you briefed.",
          trailing: h(Button, {
            size: "sm",
            variant: "prominent",
            onClick: () => onOpenAgent?.(entry.pubkey),
          }, "Open assistant"),
        }))),
      error ? h(Alert, { tone: "danger" }, Line(error)) : null);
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
              h(StatusBadge, { tone: "muted" }, "Waiting"),
              onCancel ? h(Button, {
                size: "sm",
                variant: "subtle",
                disabled: Boolean(busyId),
                loading: working,
                onClick: () => void onCancel(assignment),
              }, "Cancel") : null),
          });
        })),
      error ? h(Alert, { tone: "danger" }, Line(error)) : null);
  };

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
          const nextPeople = (Array.isArray(ctxData?.people) ? ctxData.people : [])
            .filter((p) => p?.email && !p.staff);
          setPeople(nextPeople);
          if (nextPeople.length > 0 && !nextPeople.some((p) => p.email.toLowerCase() === assigneeEmail.toLowerCase())) {
            const first = nextPeople[0];
            setAssigneeEmail(first.email);
            setAssigneeWorkosUserId(first.workosUserId ?? "");
            if (!nameTouched) setName(defaultAssistantName(first));
          } else if (!nextPeople.length && viewer?.staff && viewer?.email && !assigneeEmail) {
            setAssigneeEmail(viewer.email);
          }
        },
        () => {},
      ).finally(() => { if (alive) setLoadingContext(false); });
      return () => { alive = false; };
    }, [selectedHost?.businessId]);

    const choosePerson = (email) => {
      const match = people.find((p) => p.email.toLowerCase() === String(email).toLowerCase()) ?? null;
      setAssigneeEmail(match?.email ?? String(email));
      setAssigneeWorkosUserId(match?.workosUserId ?? "");
      if (!nameTouched) setName(defaultAssistantName(match ?? { email }));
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

    const personOptions = people.map((p) => ({
      id: p.email,
      label: p.name ? `${p.name} (${p.email})` : p.email,
      detail: p.role,
    }));
    const hostLabel = selectedHost?.label ?? "Company Cloud";
    const personLabel = people.find((p) => p.email.toLowerCase() === assigneeEmail.toLowerCase())?.name || assigneeEmail || "your teammate";

    return h(Page, { label: "Set up personal assistant", fill: true },
      h(PanelHeader, {
        title: "New personal assistant",
        onBack: () => onClose?.(null),
      }),
      h(PanelBody, null,
        h(Stack, { gap: 4 },
          Heading("Create a personal cloud assistant for a teammate"),
          h(InfoCard, {
            glyph: "user",
            tone: "blue",
            title: `Private to ${personLabel}`,
            lead: `Runs on ${hostLabel} and is funded by the company cloud pool.`,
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
                onChange: (next) => { setHostId(next); setAssigneeEmail(""); setAssigneeWorkosUserId(""); if (!nameTouched) setName(""); },
              }),
            }) : null,
            personOptions.length > 0 ? h(Row, {
              title: "Teammate",
              description: loadingContext ? "Loading teammates…" : "Only they will see and accept this assistant.",
              trailing: h(Pill, {
                label: "Teammate",
                value: assigneeEmail,
                disabled: busy,
                options: personOptions,
                onChange: choosePerson,
              }),
            }) : h(Row, {
              title: "Teammate email",
              description: loadingContext ? "Loading teammates…" : "Enter the teammate's work email in this business.",
              trailing: h(Input, {
                value: assigneeEmail,
                placeholder: "teammate@company.com",
                disabled: busy,
                onChange: (event) => { setAssigneeEmail(event.target.value); setAssigneeWorkosUserId(""); },
              }),
            }),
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
            title: "Works within their Black 4 permissions",
            lead: "Uses only the company tools they already have access to in Black 4.",
          }, Caption("Personal Gmail and Calendar stay off until they allow them on My profile.")),
          h(Disclosure, { title: "Advanced options (harness & funding)" },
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
          error ? h(Alert, { tone: "danger" }, Line(error)) : null,
          h(Actions, null,
            h(Button, { variant: "subtle", disabled: busy, onClick: () => onClose?.(null) }, "Cancel"),
            h(Button, { variant: "prominent", loading: busy, disabled: busy, onClick: () => void submit() }, "Create personal assistant")))));
  };

  return { PendingAssignmentsSection, WaitingAssignmentsSection, CreatePersonalAssistant };
}

export { assignmentForViewer, splitPendingAssignments, assignableCloudHosts, defaultAssistantName, buildPersonalAssignmentPayload, personalAssignmentScreens };
