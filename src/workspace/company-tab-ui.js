// ---- Black 4 Company: people, who asked to join, and what each role can do ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

/** What every part of Company asks and says the same way. `state` holds the change under way and its notice. */
function companyParts(React) {
  const h = React.createElement, ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);
  /** A change that reaches people or their agents, said back before it happens. If it fails, it stays open and says why. */
  const Confirm = ({ title, lines = [], yes, no = "Cancel", danger = false, state, loading, onYes, onNo }) => {
    const busy = !!state.busy;
    return h(ui.Notice, { title }, h(ui.Stack, { gap: 2 }, ...lines.filter(Boolean).map((line, i) => h(React.Fragment, { key: i }, ui.Line(line))),
      h(Problem, { state }),
      h(ui.Actions, null, small(yes, onYes, { variant: danger ? "destructive" : "brand", disabled: busy, loading }), small(no, onNo, { variant: "ghost", disabled: busy }))));
  };
  const Problem = ({ state }) => state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null;
  return { small, Confirm, Problem };
}

/** `parts`: the sections that aren't people. Each has `View`, `head(place)` for the places inside it,
 * `load(businessId, place)` and `dismiss(businessId)`. */
function companyTabScreens(React, store, { parts = {}, manage = false, staff = false, renew = null, viewerEmail = null, businessName = "the company" } = {}) {
  const h = React.createElement, ui = buzzUi(React), { small, Confirm, Problem } = companyParts(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const ToolPicker = companyToolPicker(React), PersonAccess = companyPersonAccess(React, store, { staff, viewerEmail });
  // No badge on these: it would cover the one letter they hold.
  const face = (name) => h(ui.Avatar, { name, size: "small" });

  const roleChip = (slug, label) => {
    const tone = slug === "business-admin" ? "purple" : slug === "business-reviewer" ? "blue" : undefined;
    return h(ui.Chip, { label, tone });
  };

  function Waiting({ businessId, state, open }) {
    const requests = companyPending(state.requests);
    if (state.requestsError) return h(ui.Failure, { message: state.requestsError, retry: () => store.load(businessId) });
    if (!requests.length) return null;
    return h(ui.Stack, { gap: 2 },
      ...requests.map((r) => h(ui.Callout, {
        key: r.id,
        tone: "attention",
        mark: face(r.email),
        eyebrow: [`Asked to join · ${reviewsTabFormatAge(r.askedAt)}`, typeof r.hasPubkey === "boolean" ? (r.hasPubkey ? "Buzz key included" : "No Buzz key") : null].filter(Boolean).join(" · "),
        title: r.email,
        detail: r.note?.trim() ? `“${r.note.trim()}”` : "Invite or decline this access request.",
        onOpen: () => open({ request: r.id }),
      })));
  }

  function PeopleList({ businessId, state, list, open, openTab }) {
    const [query, setQuery] = React.useState("");
    const [filter, setFilter] = React.useState("all");
    const wanted = query.trim().toLowerCase();
    const match = (...words) => !wanted || words.some((word) => String(word ?? "").toLowerCase().includes(wanted));
    const agents = companyAgents(state.access, state.bindings);
    const pendingRequests = companyPending(state.requests);
    const pastRequests = companyPastRequests(state.requests);
    const staffRoster = Array.isArray(state.access?.staff) ? state.access.staff : [];
    const offboarding = state.lastOffboarding;
    const tools = companyTools(state.access);
    const teams = accessGroupsList(state.access);
    const namelessTeams = companyNamelessTeams(state.access, list.people);
    const totalTeams = teams.length + namelessTeams.length;
    const people = list.people.filter((p) => (filter === "all" || (filter === "admins" && p.role === "business-admin")) && match(p.name, p.email, p.roleName, p.jobTitle));
    const shownTeams = (filter === "all" || filter === "teams") ? teams.filter((t) => match(t.name, companyToolWords(t, tools))) : [];
    const shownNameless = (filter === "all" || filter === "teams") ? namelessTeams.filter((t) => match(t.label, companyToolWords(t.selection, tools))) : [];
    const invited = (filter === "all" || filter === "invited") ? list.invited.filter((i) => match(i.email, i.roleName, i.jobTitle)) : [];
    const shownAgents = (filter === "all" || filter === "agents") ? agents.filter((a) => match(a.label, a.principalEmail, a.worksFor, a.agentKey)) : [];
    if (!list.people.length && !list.invited.length && !agents.length && !teams.length) {
      return h(ui.Stack, { gap: 4 }, h(Waiting, { businessId, state, open }),
        h(ui.EmptyState, { glyph: "people", title: "Nobody from the company is here yet", frame: "none", description: "Invite its first Admin. They can invite everyone else.",
          action: h(ui.Button, { variant: "brand", onClick: () => open({ view: "invite" }) }, "Invite someone") }));
    }
    const showFilters = list.people.length + list.invited.length + agents.length + totalTeams > 0;
    const filterItems = [
      { value: "all", label: "All" },
      ...(totalTeams ? [{ value: "teams", label: `Teams (${totalTeams})` }] : []),
      { value: "admins", label: `Admins (${list.people.filter((p) => p.role === "business-admin").length})` },
      ...(list.invited.length ? [{ value: "invited", label: `Invited (${list.invited.length})` }] : []),
      ...(agents.length ? [{ value: "agents", label: `Agents (${agents.length})` }] : []),
    ];
    return h(ui.Stack, { gap: 4 },
      // With only people here, the list's own count says it.
      !wanted && pendingRequests.length + list.invited.length + agents.length + totalTeams ? h(ui.SignalSummary, {
        label: "Company directory",
        items: [
          { tone: "attention", label: "Asked to join", count: pendingRequests.length },
          { tone: "good", label: "People", count: list.people.length },
          { tone: "ready", label: "Teams", count: totalTeams },
          { tone: "moving", label: "Invited", count: list.invited.length },
          { tone: "ready", label: "Agents", count: agents.length },
        ],
      }) : null,
      h(Waiting, { businessId, state, open }),
      offboarding
        ? h(ui.Notice, { title: `${offboarding.personName} offboarding summary` },
            h(ui.Stack, { gap: 2 },
              ui.Line([
                offboarding.agentLinksRevoked ? `${offboarding.agentLinksRevoked} agent ${offboarding.agentLinksRevoked === 1 ? "link" : "links"} revoked` : null,
                offboarding.agentSeatEnded ? "Agent seat ended" : null,
                offboarding.accountDeleted ? "Account removed" : null,
              ].filter(Boolean).join(" · ") || "Access removed."),
              offboarding.jobs?.length
                ? h(ui.ListGroup, { label: "Jobs they owned (still running)", count: offboarding.jobs.length },
                    ...offboarding.jobs.map((job) => h(ui.SelectRow, {
                      key: job.jobId,
                      title: job.name,
                      meta: h(ui.Chip, { label: job.shared ? "Shared" : "Personal", tone: job.shared ? "blue" : undefined }),
                      onOpen: openTab ? () => openTab("jobs", { params: { job: job.jobId } }) : undefined,
                    })))
                : null))
        : null,
      showFilters && filterItems.length > 2
        ? h(ui.SegmentedField, { label: "Show", value: filterItems.some((item) => item.value === filter) ? filter : "all", items: filterItems, onChange: setFilter })
        : null,
      list.people.length + list.invited.length + agents.length + totalTeams > 8 ? h(ui.SearchField, { label: "Find a person", placeholder: "Find a person, team or agent", value: query, onChange: setQuery }) : null,
      (filter === "all" || filter === "teams") && (!wanted || shownTeams.length || shownNameless.length)
        ? h(ui.Stack, { gap: 2 },
            shownTeams.length || shownNameless.length
              ? h(ui.ListGroup, { label: "Teams", count: shownTeams.length + shownNameless.length },
                  ...shownTeams.map((t) => h(ui.SelectRow, {
                    key: t.groupId,
                    avatar: h(ui.GlyphTile, { glyph: "people", tone: "purple", label: t.name }),
                    title: t.name,
                    subtitle: `${toolsPlural((t.members ?? []).length, "person", "people")} · ${companyToolWords(t, tools)}`,
                    onOpen: () => open({ team: t.groupId }),
                  })),
                  ...shownNameless.map((nt) => h(ui.SelectRow, {
                    key: `nameless:${nt.key}`,
                    avatar: h(ui.GlyphTile, { glyph: "people", label: nt.label }),
                    title: nt.label,
                    subtitle: companyToolWords(nt.selection, tools),
                    meta: h(ui.Chip, { label: "Name this team" }),
                    onOpen: () => open({ view: "new-team", prefill: { members: nt.members, tools: nt.selection, clearDirectMembers: nt.members } }),
                  })))
              : h(ui.Stack, { gap: 1 },
                  h(ui.SectionTitle, { title: "Teams", subtitle: "Share tools and job labels across people." }),
                  ui.Line("No named teams yet.")),
            !wanted ? h(ui.Actions, null, small("New team", () => open({ view: "new-team" }))) : null)
        : null,
      people.length ? h(ui.ListGroup, { label: filter === "admins" ? "Admins" : "People", count: people.length }, ...people.map((p) => h(ui.SelectRow, { key: p.id,
        avatar: face(p.name),
        title: p.you ? `${p.name} (you)` : p.name,
        subtitle: [p.jobTitle, p.leaving ? p.roleName : p.seen].filter(Boolean).join(" · "), meta: p.leaving ? h(ui.SignalPill, { tone: "attention" }, "Being removed") : roleChip(p.role, p.roleName), quiet: p.leaving, onOpen: () => open({ person: p.id }) }))) : null,
      invited.length ? h(ui.ListGroup, { label: "Invited", count: invited.length }, ...invited.map((i) => h(ui.SelectRow, { key: i.id,
        avatar: face(i.email),
        title: i.email, subtitle: i.status === "expired" ? `${i.roleName} · Send it again for a new link` : i.words,
        meta: i.status === "expired" ? h(ui.SignalPill, { tone: "attention" }, "Expired") : roleChip(i.role, i.roleName),
        onOpen: () => open({ invitation: i.id }) }))) : null,
      shownAgents.length ? h(ui.ListGroup, { label: "Agents", count: shownAgents.length }, ...shownAgents.map((a) => h(ui.SelectRow, { key: a.agentKey,
        avatar: h(ui.Marked, { tone: a.inEffect ? "ready" : "off", label: a.inEffect ? "Active agent" : "Pending" }, h(ui.GlyphTile, { glyph: "sparkles", tone: "purple", label: a.label })),
        title: a.label, subtitle: [a.worksFor === "team" ? "Team seat" : a.principalEmail ? `Works for ${a.principalEmail}` : "Agent", a.lastUsedAt ? `Active ${reviewsTabFormatAge(a.lastUsedAt)}` : null].filter(Boolean).join(" · "),
        chips: [{ label: companyToolWords(a.tools, tools), tone: a.tools?.all ? "blue" : undefined }],
        onOpen: () => open({ agent: a.agentKey }) }))) : null,
      wanted && !people.length && !invited.length && !shownAgents.length && !shownTeams.length && !shownNameless.length ? ui.Caption(`Nobody matches “${query.trim()}”.`) : null,
      !wanted && filter !== "all" && !people.length && !invited.length && !shownAgents.length && !shownTeams.length && !shownNameless.length ? ui.Caption("Nothing in this view.") : null,
      !wanted ? h(ui.Disclosure, { title: "What each role can do" }, h(Roles, { list })) : null,
      !wanted && pastRequests.length
        ? h(ui.Disclosure, { title: `Recent access requests (${pastRequests.length})` },
            h(ui.Group, null, ...pastRequests.map((r) => {
              const statusLabel = r.status === "invited" ? "Invited" : r.status === "declined" ? "Declined" : r.status === "withdrawn" ? "Withdrawn" : r.status;
              const statusTone = r.status === "invited" ? "blue" : r.status === "declined" ? "amber" : undefined;
              return h(ui.Row, {
                key: r.id,
                title: r.email,
                description: [
                  r.askedAt ? `Asked ${reviewsTabFormatAge(r.askedAt)}` : null,
                  r.decidedAt ? `${statusLabel} ${reviewsTabFormatAge(r.decidedAt)}` : null,
                  r.decidedBy ? `by ${r.decidedBy}` : null,
                  typeof r.hasPubkey === "boolean" ? (r.hasPubkey ? "Buzz key included" : "No Buzz key") : null,
                  r.note?.trim() ? `“${r.note.trim()}”` : null,
                ].filter(Boolean).join(" · "),
                trailing: h(ui.Chip, { label: statusLabel, tone: statusTone }),
              });
            })))
        : null,
      !wanted && (state.access?.binding?.organizationId || state.access?.reportingTimezone || staffRoster.length)
        ? h(ui.Disclosure, { title: staffRoster.length ? `Organization & Black 4 staff (${staffRoster.length})` : "Organization details" },
            h(ui.Stack, { gap: 3 },
              h(ui.Group, null,
                state.access?.binding?.organizationId ? h(ui.Row, { title: "Organization ID", trailing: ui.Value(state.access.binding.organizationId) }) : null,
                state.access?.reportingTimezone ? h(ui.Row, { title: "Reporting timezone", trailing: ui.Value(state.access.reportingTimezone) }) : null),
              staffRoster.length
                ? h(ui.Group, null, ...staffRoster.map((member) => h(ui.Row, {
                    key: member.workosUserId || member.email,
                    title: member.name?.trim() || member.email,
                    description: member.name?.trim() ? member.email : undefined,
                    trailing: member.moneyMapAccess
                      ? h(ui.Chip, { label: `Map: ${member.moneyMapAccess}`, tone: member.moneyMapAccess === "edit" ? "blue" : undefined })
                      : h(ui.Chip, { label: "Black 4 staff" }),
                  })))
                : null))
        : null,
      ui.Line("Black 4's own team runs the account with you and always has access."));
  }

  function TeamForm({ businessId, state, team, prefill = null, open, onDraft }) {
    const nameId = React.useId();
    const isNew = !team;
    const tools = companyTools(state.access) ?? [];
    const members = accessMembers(state.access);
    const labels = Array.isArray(state.access?.toolAccess?.labels) ? state.access.toolAccess.labels : [];

    const savedName = String(team?.name ?? "");
    const savedTools = companyToolSelection(team ?? prefill?.tools ?? { all: false }, tools);
    const savedMembers = Array.isArray(team?.members) ? team.members : Array.isArray(prefill?.members) ? prefill.members : [];
    const savedLabels = Array.isArray(team?.labels) ? team.labels : [];

    const [name, setName] = React.useState(savedName);
    const [picked, setPicked] = React.useState(() => savedTools);
    const mine = companyMyLevels(state.access, viewerEmail, staff);
    const [pickedMembers, setPickedMembers] = React.useState(() => savedMembers);
    const [pickedLabels, setPickedLabels] = React.useState(() => savedLabels);
    const [confirmDelete, setConfirmDelete] = React.useState(false);

    const busy = !!state.busy;
    const problem = accessGroupProblem({ name });
    const sameIds = (a, b) => [...new Set(a)].sort().join("\n") === [...new Set(b)].sort().join("\n");
    const dirty = isNew
      ? Boolean(name.trim() || picked.all || picked.allowed.length || pickedMembers.length || pickedLabels.length)
      : Boolean(
          name.trim() !== savedName.trim()
          || !companySameTools(picked, savedTools)
          || !sameIds(pickedMembers, savedMembers)
          || (labels.length > 0 && !sameIds(pickedLabels, savedLabels)),
        );
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);

    const backTo = prefill?.backTo ?? {};
    const toggleId = (list, setList, id) => {
      if (busy) return;
      setList(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
    };

    const save = async () => {
      if (problem) return;
      const clearDirectMembers = isNew && Array.isArray(prefill?.clearDirectMembers)
        ? prefill.clearDirectMembers.filter((uid) => pickedMembers.includes(uid))
        : [];
      const res = await store.saveTeam(businessId, {
        ...(team ? { groupId: team.groupId } : {}),
        name: name.trim(),
        ...picked,
        members: pickedMembers,
        ...(labels.length ? { labels: pickedLabels } : {}),
        ...(clearDirectMembers.length ? { clearDirectMembers } : {}),
      });
      if (res.ok || res.created) open(backTo, { keepNotice: true });
    };

    const remove = async () => {
      if (!team) return;
      const res = await store.saveTeam(businessId, { groupId: team.groupId, remove: true });
      if (res.ok) open({}, { keepNotice: true });
    };

    return h(ui.Stack, { gap: 4 },
      h(Problem, { state }),
      h(ui.Group, null,
        h(ui.Row, {
          title: "Team name",
          description: "For example Sales, Marketing, or Operations.",
          controlId: nameId,
          trailing: h(ui.Input, { id: nameId, "aria-label": "Team name", value: name, placeholder: "Sales", maxLength: 80, disabled: busy, onChange: (e) => setName(e.target.value) }),
        })),
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Members", subtitle: "People in this team inherit its tool access. Agent seats set their own scope." }),
        members.length
          ? h(ui.ListGroup, null, ...members.map((m) => h(ui.SelectRow, {
              key: m.userId,
              title: m.name,
              subtitle: m.email !== m.name ? m.email : undefined,
              picked: pickedMembers.includes(m.userId),
              pickLabel: `Include ${m.name}`,
              onPick: () => toggleId(pickedMembers, setPickedMembers, m.userId),
              onOpen: () => toggleId(pickedMembers, setPickedMembers, m.userId),
            })))
          : ui.Line("No active company members yet.")),
      h(ToolPicker, { title: "Tools this team can use", subtitle: "Added to whatever each person already has.", tools, value: picked, onChange: setPicked, disabled: busy, mine }),
      labels.length
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Job labels", subtitle: "Reviews from jobs with these labels route to this team." }),
            h(ui.ListGroup, null, ...labels.map((label) => h(ui.SelectRow, {
              key: label.labelId,
              title: label.name,
              picked: pickedLabels.includes(label.labelId),
              pickLabel: `Include ${label.name}`,
              onPick: () => toggleId(pickedLabels, setPickedLabels, label.labelId),
              onOpen: () => toggleId(pickedLabels, setPickedLabels, label.labelId),
            }))))
        : null,
      problem ? ui.ErrorLine(problem) : null,
      confirmDelete && team
        ? h(ui.Notice, { title: `Remove ${team.name}?` },
            h(ui.Stack, { gap: 2 },
              ui.Line("Members keep their own role and direct tool grants, but lose access that came only from this team."),
              h(ui.Actions, null,
                small("Remove team", remove, { variant: "destructive", loading: state.busy === `remove-team:${team.groupId}`, disabled: busy }),
                small("Keep it", () => setConfirmDelete(false), { variant: "ghost", disabled: busy }))))
        : h(ui.Actions, null,
            small(isNew ? "Create team" : "Save team", save, { variant: "brand", loading: state.busy === `team:${team?.groupId ?? "new"}`, disabled: busy || Boolean(problem) }),
            small("Cancel", () => open(backTo), { variant: "ghost", disabled: busy }),
            !isNew ? small("Remove team", () => setConfirmDelete(true), { variant: "destructive", disabled: busy }) : null));
  }

  function Invite({ businessId, state, list, request, open, onDraft }) {
    const [text, setText] = React.useState(request?.email ?? ""), [jobTitle, setJobTitle] = React.useState("");
    const [role, setRole] = React.useState(list.hasAdmin ? null : "business-admin"), [tools, setTools] = React.useState({ all: false, allowed: [], readOnly: [], warehouseOnly: [] });
    const [asking, setAsking] = React.useState(null);
    const busy = !!state.busy, known = companyTools(state.access);
    const emails = request ? { valid: [companyEmail(request.email)], invalid: [] } : companyEmails(text);
    const problem = companyInviteProblem(list, emails, request?.email);
    const draft = request ? !!role || !!jobTitle.trim() : !!text.trim() || !!jobTitle.trim();
    React.useEffect(() => { onDraft(draft); return () => onDraft(false); }, [draft]);
    const ask = (next) => { store.dismiss(businessId); setAsking(next); };
    const change = (set) => (value) => { setAsking(null); set(value); };
    const decline = async () => { if ((await store.decline(businessId, request)).ok) open({}, { keepNotice: true }); };
    const send = async () => {
      const result = await store.invite(businessId, { emails: emails.valid, role, tools, jobTitle, request });
      if (result.ok) return open({}, { keepNotice: true });
      setAsking(null);
      // Only the ones that didn't go stay in the form, so sending again never repeats one that did.
      if (!request && result.failed.length) setText(result.failed.map((f) => f.email).join("\n"));
    };
    const who = emails.valid.join(", "), chosen = companyRole(role);
    return h(ui.Stack, { gap: 4 },
      request ? h(ui.Group, null, h(ui.Row, {
        icon: face(request.email),
        title: request.email,
        description: [request.note?.trim() ? `“${request.note.trim()}”` : `Asked to join ${reviewsTabFormatAge(request.askedAt)}`, typeof request.hasPubkey === "boolean" ? (request.hasPubkey ? "Buzz key included" : "No Buzz key") : null].filter(Boolean).join(" · "),
      }))
        : h(ui.TextField, { label: "Email", rows: 2, value: text, disabled: busy, placeholder: "name@company.com", autoFocus: true, onChange: change(setText),
            description: "Add several by putting a comma between them.", error: asking || !/[\s,;]$|\.[a-z]{2,}$/i.test(text) ? undefined : problem ?? undefined }),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Role", subtitle: list.hasAdmin ? undefined : "The first person at a company should be an Admin." }),
        h(ui.ChoiceCards, { label: "Role", value: role, disabled: busy, onChange: change(setRole), options: COMPANY_ROLES.map((r) => ({ id: r.id, title: r.name, description: r.summary })) })),
      h(ToolPicker, { tools: known, value: tools, onChange: change(setTools), disabled: busy, mine: companyMyLevels(state.access, viewerEmail, staff), unread: "Black 4 couldn't read your tools just now. You can give them tools after they join." }),
      h(ui.TextField, { label: "Job title", optional: true, rows: 1, maxLength: 120, value: jobTitle, disabled: busy, placeholder: "Store manager", onChange: change(setJobTitle), description: "Helps agents pitch their answers. It never changes what they can do." }),
      asking === "decline"
        ? h(Confirm, { title: `Decline ${request.email}?`, lines: ["They won't be told. They can ask again."], yes: "Decline", no: "Go back", state, loading: state.busy === `decline:${request.id}`, onYes: decline, onNo: () => ask(null) })
        : asking && chosen && !problem
        ? h(Confirm, { title: emails.valid.length === 1 ? `Invite ${who} as ${chosen.a}?` : `Invite ${emails.valid.length} people as ${chosen.name}s?`,
            lines: [emails.valid.length === 1 ? null : `${who}.`, chosen.summary, `Tools: ${companyToolWords(tools, known)}.`, `Black 4 emails ${emails.valid.length === 1 ? "them" : "each of them"} an invitation to ${businessName}. It works for 7 days.`],
            yes: emails.valid.length === 1 ? "Send invitation" : "Send invitations", no: "Go back", state, loading: state.busy === "invite", onYes: send, onNo: () => ask(null) })
        : h(ui.Stack, { gap: 2 }, h(Problem, { state }), h(ui.Actions, null, h(ui.Button, { variant: "brand", disabled: busy || !chosen || !emails.valid.length || !!problem, onClick: () => ask("invite") }, "Continue"),
            request ? h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => ask("decline") }, "Decline") : null,
            !chosen && emails.valid.length ? ui.Caption("Choose a role first.") : null)));
  }

  function JobTitle({ businessId, state, person, onDraft }) {
    const [title, setTitle] = React.useState(person.jobTitle ?? ""), busy = !!state.busy, changed = title.trim() !== (person.jobTitle ?? "");
    React.useEffect(() => { onDraft(changed); return () => onDraft(false); }, [changed]);
    return h(ui.Stack, { gap: 2 },
      h(ui.TextField, { label: "Job title", optional: true, rows: 1, maxLength: 120, value: title, disabled: busy, placeholder: "Store manager", onChange: setTitle, description: "Helps agents pitch their answers. It never changes what they can do." }),
      changed ? h(ui.Actions, null, small("Save job title", () => { void store.setJobTitle(businessId, person, title); }, { disabled: busy, loading: state.busy === `title:${person.id}` }), small("Undo", () => setTitle(person.jobTitle ?? ""), { variant: "ghost", disabled: busy })) : null);
  }

  function PersonAccessSummary({ businessId, state, person, inspectUserId, setInspectUserId, signIns, open }) {
    const entry = inspectUserId ? (state.personAccess?.get(inspectUserId) ?? null) : null;
    const busy = !!state.busy;
    const data = entry?.data && companyValidPersonAccess(entry.data, businessId, inspectUserId) ? entry.data : null;
    const access = data?.access ?? null;
    const selectedSignIn = signIns.find((m) => m.userId === inspectUserId) ?? null;
    const editTargetId = selectedSignIn?.id ?? person.id;
    const canEditTools = !person.leaving && selectedSignIn?.status !== "removal_pending";

    if (!inspectUserId || entry?.unsupported) return null;

    return h(ui.Stack, { gap: 3 },
      h(ui.SectionTitle, {
        title: person.you ? "What you see in Black 4" : "What they see in Black 4",
        subtitle: "Every screen and tool, and why.",
      }),
      signIns.length > 1
        ? h(ui.SegmentedField, {
            label: "Sign-in",
            value: inspectUserId,
            items: signIns.map((m) => ({ value: m.userId, label: m.email || m.userId })),
            onChange: setInspectUserId,
          })
        : null,
      entry?.error
        ? h(ui.Failure, { message: entry.error, retry: () => void store.loadPersonAccess(businessId, inspectUserId, { force: true }) })
        : !access
          ? h(ui.Skeleton, { layout: "list" })
          : !access.active
            ? h(ui.Stack, { gap: 2 },
                h(ui.Group, null, h(ui.Row, {
                  title: "No active access",
                  description: access.why,
                  trailing: h(ui.Chip, { label: "Inactive" }),
                })),
                h(ui.Actions, null,
                  small("Refresh", () => void store.loadPersonAccess(businessId, inspectUserId, { force: true }), { variant: "ghost", disabled: busy, loading: Boolean(entry?.loading) })))
            : h(ui.Stack, { gap: 3 },
                h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Screens" }),
                  h(ui.Group, null, ...companySidebarAccessScreens(access.screens).map((screen) => h(ui.Row, {
                    key: screen.id,
                    title: companyScreenLabel(screen.id),
                    description: screen.why,
                    trailing: h(ui.Chip, { label: screen.shown ? "Shown" : "Hidden", tone: screen.shown ? "blue" : undefined }),
                  })))),
                h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Tools", subtitle: person.you ? "Your agents get the same access you do." : "Their agents get the same access they do." }),
                  access.tools.known
                    ? (access.tools.list.length
                        ? h(ui.Group, null, ...access.tools.list.map((tool) => {
                            const chip = companyToolLevelChip(tool.level);
                            return h(ui.Row, {
                              key: tool.connectionId,
                              title: toolsName(tool.label),
                              description: tool.why,
                              trailing: h(ui.Chip, { label: chip.label, tone: chip.tone }),
                            });
                          }))
                        : ui.Line("No tools are connected yet."))
                    : h(ui.Group, null, h(ui.Row, {
                        title: "Tool access",
                        description: access.tools.why,
                        trailing: h(ui.Chip, { label: "Unknown", tone: "amber" }),
                      }))),
                h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Data" }),
                  access.data.known
                    ? h(ui.Group, null,
                        h(ui.Row, {
                          title: access.data.records ? "Records and totals" : "Totals only",
                          description: access.data.why,
                          trailing: h(ui.Chip, { label: access.data.records ? "Includes single records" : "Totals only", tone: access.data.records ? "blue" : undefined }),
                        }),
                        access.data.areas !== undefined
                          ? h(ui.Row, {
                              title: "Data areas",
                              description: access.data.areas === "all"
                                ? "Can view every reporting area."
                                : Array.isArray(access.data.areas) && access.data.areas.length
                                  ? access.data.areas.join(", ")
                                  : "No reporting areas enabled.",
                              trailing: h(ui.Chip, {
                                label: access.data.areas === "all"
                                  ? "All areas"
                                  : Array.isArray(access.data.areas) && access.data.areas.length
                                    ? `${access.data.areas.length} ${access.data.areas.length === 1 ? "area" : "areas"}`
                                    : "None",
                                tone: access.data.areas === "all" ? "blue" : undefined,
                              }),
                            })
                          : null)
                    : h(ui.Group, null, h(ui.Row, {
                        title: "Data access",
                        description: access.data.why,
                        trailing: h(ui.Chip, { label: "Unknown", tone: "amber" }),
                      }))),
                h(ui.Stack, { gap: 2 },
                  h(ui.SectionTitle, { title: "Agents & Business Map" }),
                  h(ui.Group, null,
                    h(ui.Row, {
                      title: "Cloud agents",
                      description: access.agents.why,
                      trailing: h(ui.Chip, { label: access.agents.build ? "Can build" : "Off", tone: access.agents.build ? "blue" : undefined }),
                    }),
                    access.businessMap.known
                      ? h(ui.Row, {
                          title: "Business Map",
                          description: [access.businessMap.why, access.businessMap.inherited ? `Role default: ${access.businessMap.inherited}` : null].filter(Boolean).join(" · "),
                          trailing: h(ui.Chip, {
                            label: access.businessMap.level === "edit" ? "Edit" : access.businessMap.level === "view" ? "View" : "Off",
                            tone: access.businessMap.level === "edit" || access.businessMap.level === "view" ? "blue" : undefined,
                          }),
                        })
                      : h(ui.Row, {
                          title: "Business Map",
                          description: access.businessMap.why,
                          trailing: h(ui.Chip, { label: "Unknown", tone: "amber" }),
                        }))),
                h(ui.Actions, null,
                  canEditTools ? small("Change tools", () => open({ person: editTargetId, view: "tools" })) : null,
                  small("Refresh", () => void store.loadPersonAccess(businessId, inspectUserId, { force: true }), { variant: "ghost", disabled: busy, loading: Boolean(entry?.loading) }))));
  }

  function Person({ businessId, state, person, initialSignIn = null, open, onDraft }) {
    const [rolePick, setRolePick] = React.useState(null), [removePick, setRemovePick] = React.useState(null);
    const busy = !!state.busy;
    const signInEmails = Array.isArray(person.emails) && person.emails.length ? person.emails : [person.email].filter(Boolean);
    const activeSignIns = Array.isArray(person.memberships) && person.memberships.length
      ? person.memberships.filter((m) => m?.id && m.status !== "inactive" && m.status !== "removal_pending")
      : [];
    const activeRemoveIds = activeSignIns.map((m) => m.id);
    const inspectableSignIns = (Array.isArray(person.memberships) ? person.memberships : [])
      .filter((m) => m?.userId)
      .filter((m, idx, arr) => arr.findIndex((other) => other.userId === m.userId) === idx);
    const defaultInspectUserId = (initialSignIn && inspectableSignIns.some((m) => m.userId === initialSignIn) ? initialSignIn : null)
      || person.userId || inspectableSignIns[0]?.userId || null;
    const [selectedUserId, setSelectedUserId] = React.useState(defaultInspectUserId);
    const inspectUserId = inspectableSignIns.some((m) => m.userId === selectedUserId) ? selectedUserId : defaultInspectUserId;
    const inspected = companyPersonForSignIn(person, inspectUserId);
    const epoch = state.personAccessEpoch;
    const activeRolePick = rolePick
      && rolePick.epoch === epoch
      && rolePick.membershipId === inspected.id
      && rolePick.userId === inspectUserId
      && rolePick.role !== inspected.role
      ? rolePick
      : null;
    const next = activeRolePick ? companyRole(activeRolePick.role) : null;
    const removing = Boolean(
      removePick
      && removePick.epoch === epoch
      && removePick.memberIds.length === activeRemoveIds.length
      && removePick.memberIds.every((id, idx) => id === activeRemoveIds[idx]),
    );
    const tools = companyMemberTools(state.access, inspected.userId);
    const knownTools = companyTools(state.access);
    const personTeams = companyPersonTeams(state.access, inspected.userId);
    const ownSelection = companyOwnTools(state.access, inspected.userId);
    const ownPicked = companyToolSelection(ownSelection, knownTools);
    const canNameOwnTeam = ownPicked.all === false && ownPicked.allowed.length > 0 && Boolean(inspected.userId);
    const personAccessEntry = inspectUserId ? (state.personAccess?.get(inspectUserId) ?? null) : null;
    const showLegacyTools = !inspected.leaving && (!inspectUserId || Boolean(personAccessEntry?.unsupported));
    // What Black 4 says may be changed for them. Until it answers, nothing here guesses from their role: Black 4 decides on every save.
    const allowed = personAccessEntry?.data?.access?.active ? personAccessEntry.data.access : null;
    const mapChange = allowed?.businessMap.known ? allowed.businessMap.change : null;
    const buildingIsFixed = allowed?.agents.change === false;
    React.useEffect(() => {
      setRolePick(null);
      setRemovePick(null);
    }, [businessId, epoch]);
    React.useEffect(() => {
      if (inspectUserId) void store.loadPersonAccess(businessId, inspectUserId, { force: true });
    }, [businessId, inspectUserId, epoch]);
    const removeTargetText = activeSignIns.length > 1
      ? `${activeSignIns.map((m) => m.email || m.id).join(" and ")} (${activeSignIns.length} sign-ins)`
      : (person.name === person.email ? "They" : person.email);
    const confirmRole = async () => {
      if (!activeRolePick || store.stateOf(businessId).personAccessEpoch !== activeRolePick.epoch || activeRolePick.membershipId !== inspected.id) {
        setRolePick(null);
        return;
      }
      if ((await store.setRole(businessId, inspected, next.id)).ok) setRolePick(null);
    };
    const remove = async () => {
      if (!removePick || store.stateOf(businessId).personAccessEpoch !== removePick.epoch) {
        setRemovePick(null);
        return;
      }
      const result = await store.remove(businessId, person);
      if (result.ok || result.unconfirmed || (Array.isArray(result.retained) && result.retained.length)) {
        open({}, { keepNotice: true });
      }
    };
    const clearPrompts = () => { store.dismiss(businessId); setRolePick(null); setRemovePick(null); };
    const armRole = (nextRole) => {
      store.dismiss(businessId);
      setRemovePick(null);
      setRolePick(nextRole ? { role: nextRole, membershipId: inspected.id, userId: inspectUserId, epoch } : null);
    };
    const armRemove = () => {
      store.dismiss(businessId);
      setRolePick(null);
      setRemovePick({ memberIds: activeRemoveIds, epoch });
    };
    const switchSignIn = (nextUserId) => {
      if (nextUserId === inspectUserId) return;
      clearPrompts();
      setSelectedUserId(nextUserId);
    };
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: face(person.name),
        title: person.name === person.email ? person.email : `${person.name}${person.you ? " (you)" : ""}`,
        status: roleChip(inspected.role, inspected.roleName),
        detail: [signInEmails.length > 1 ? signInEmails.join(", ") : (person.name === person.email ? null : person.email), inspected.jobTitle, person.seen].filter(Boolean).join(" · "),
      }),
      h(PersonAccessSummary, {
        businessId,
        state,
        person,
        inspectUserId,
        setInspectUserId: switchSignIn,
        signIns: inspectableSignIns,
        open,
      }),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Role", subtitle: inspectableSignIns.length > 1 ? `For ${inspected.email}.` : undefined }),
        !inspected.editable || inspected.onlyAdmin
          ? ui.Paragraph(`${inspected.roleName}. ${companyRole(inspected.role)?.summary ?? ""} ${person.you ? "You can't change your own role. Another Admin can." : inspected.onlyAdmin ? "They're the only Admin, so make someone else an Admin first." : ""}`.trim())
          : h(ui.ChoiceCards, { label: `${person.name}'s role`, value: activeRolePick?.role ?? inspected.role, disabled: busy, options: COMPANY_ROLES.map((r) => ({ id: r.id, title: r.name, description: r.summary })),
              onChange: (id) => armRole(id) }),
        next ? h(Confirm, { title: `Make ${person.name} ${next.a}?`, lines: [inspectableSignIns.length > 1 ? `Sign-in: ${inspected.email}.` : null, `They're ${companyRole(inspected.role)?.a ?? "without a role"} now.`, `They can: ${next.can}`, next.cannot ? `They can't: ${next.cannot}` : null],
          yes: `Make ${next.a}`, state, loading: state.busy === `role:${inspected.id}`, onYes: confirmRole, onNo: clearPrompts }) : null),
      !inspected.editable ? null : h(JobTitle, { key: `${inspected.id}:${inspected.jobTitle ?? ""}`, businessId, state, person: inspected, onDraft }),
      inspected.leaving ? null : h(ui.Group, null,
        inspected.moneyMapAccess ? h(ui.Row, { title: "Business Map", description: inspectableSignIns.length > 1 ? `Access for ${inspected.email} at this business only.` : "Access for this business only.",
          trailing: h(ui.Native, { label: "Business Map access", value: inspected.moneyMapAccess, disabled: busy || !inspected.editable || !!next,
            options: [["off", "Off"], ["view", "View"], ["edit", "Edit"]].map(([id, label]) => ({ id, label, unavailable: mapChange ? mapChange[id] !== id : false })),
            onChange: value => { void store.setMoneyMapAccess(businessId, inspected, value); } }) }) : null,
        h(ui.SwitchRow, {
          label: "Can build cloud agents",
          description: `${buildingIsFixed ? allowed.agents.why : "Lets them create their own cloud agent in Buzz."} Anyone can make a local agent on their own computer.`,
          checked: inspected.buildAgents,
          disabled: busy || !inspected.editable || buildingIsFixed,
          onCheckedChange: (checked) => { void store.setBuildAgents(businessId, inspected, checked); },
        })),
      !showLegacyTools ? null : h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: person.you ? "Tools you can use" : "Tools they can use", subtitle: person.you ? "Your agents get the same access you do." : "Their agents get the same access they do." }),
        !tools ? ui.Line("Black 4 couldn't read these tools just now.") : !tools.total ? ui.Line("No tools are connected yet.") : !tools.given.length ? ui.Line("No tools yet.")
          : h(ui.Group, null, ...tools.given.map((tool) => h(ui.Row, { key: tool.id, title: tool.label, trailing: ui.Value(tool.words) }))),
        h(ui.Actions, null, small("Change tools", () => open({ person: inspected.id, view: "tools" })))),
      inspected.leaving || (!personTeams.length && !canNameOwnTeam) ? null : h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: "Teams", subtitle: person.you ? "Teams that grant you tool access." : "Teams that grant them tool access." }),
        personTeams.length
          ? h(ui.ListGroup, null, ...personTeams.map((team) => h(ui.SelectRow, {
              key: team.groupId,
              avatar: h(ui.GlyphTile, { glyph: "people", tone: "purple", label: team.name }),
              title: team.name,
              subtitle: companyToolWords(team, knownTools),
              meta: h(ui.Chip, { label: "Manage" }),
              onOpen: () => open({ team: team.groupId }),
            })))
          : null,
        canNameOwnTeam
          ? h(ui.Actions, null, small("Name this team", () => open({
              view: "new-team",
              prefill: { members: [inspected.userId], tools: ownPicked, clearDirectMembers: [inspected.userId], backTo: { person: person.id } },
            }), { disabled: busy }))
          : null),
      next || removing ? null : h(Problem, { state }),
      !person.editable || person.onlyAdmin ? null : removing
        ? h(Confirm, { title: `Remove ${person.name} from ${businessName}?`, lines: [`${removeTargetText} and their agents lose access right away. Jobs they set up keep running.`], yes: "Remove", no: "Keep them", danger: true, state,
            loading: state.busy === `remove:${person.id}`, onYes: remove, onNo: clearPrompts })
        : h(ui.Actions, null, small("Remove from company", armRemove, { variant: "ghost", disabled: busy })));
  }

  function Invitation({ businessId, state, invitation, open }) {
    const [asking, setAsking] = React.useState(null);
    const busy = !!state.busy;
    const ask = (next) => { store.dismiss(businessId); setAsking(next); };
    const finish = async (work) => { const result = await work; if (result.ok) open({}, { keepNotice: true }); };
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: face(invitation.email),
        title: invitation.email,
        status: h(ui.SignalPill, { tone: invitation.status === "expired" ? "attention" : "moving" }, invitation.status === "expired" ? "Expired" : "Invited"),
        detail: [invitation.jobTitle, invitation.words].filter(Boolean).join(" · "),
      }),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "When they join" }),
        h(ui.Group, null, h(ui.Row, { title: "Role", description: companyRole(invitation.role)?.summary, trailing: ui.Value(invitation.roleName) }),
          h(ui.Row, { title: "Tools", description: companyToolWords(invitation.tools, companyTools(state.access)) }))),
      asking === "resend" ? h(Confirm, { title: `Send ${invitation.email} their invitation again?`, lines: [`They'll join as ${companyRole(invitation.role)?.a ?? "a member"}.`], yes: "Send again", state, loading: state.busy === `resend:${invitation.id}`,
          onYes: () => finish(store.resend(businessId, invitation)), onNo: () => ask(null) })
        : asking === "cancel" ? h(Confirm, { title: `Cancel ${invitation.email}'s invitation?`, lines: ["The link in their email stops working. You can invite them again."], yes: "Cancel invitation", no: "Keep it", danger: true, state, loading: state.busy === `cancel:${invitation.id}`,
          onYes: () => finish(store.cancelInvitation(businessId, invitation)), onNo: () => ask(null) })
        : h(ui.Actions, null, invitation.canResend ? small("Send again", () => ask("resend"), { disabled: busy }) : null, small("Cancel invitation", () => ask("cancel"), { variant: "ghost", disabled: busy })));
  }

  function AgentDetail({ businessId, state, agent, open, onDraft }) {
    const tools = companyTools(state.access);
    const teams = accessGroupsList(state.access);
    const saved = companyToolSelection(agent.tools, tools);
    const [toolDraft, setTools] = React.useState(null);
    const [presetNote, setPresetNote] = React.useState(null);
    const [removing, setRemoving] = React.useState(false);
    const chosen = toolDraft ?? saved;
    const changed = !companySameTools(chosen, saved);
    const busy = !!state.busy;
    const mine = companyMyLevels(state.access, viewerEmail, staff);
    React.useEffect(() => { onDraft(changed); return () => onDraft(false); }, [changed]);
    const applyTeamPreset = (teamId) => {
      const team = teams.find((t) => t.groupId === teamId);
      if (!team) return;
      const { tools: normalized, skippedReportsOnly, cappedByMine } = companyAgentTeamPreset(team, tools, mine);
      const notes = [];
      if (skippedReportsOnly.length) notes.push(`Reports-only tools aren't copied to agent seats (${skippedReportsOnly.join(", ")} skipped).`);
      if (cappedByMine.length) notes.push(`Some tools were capped to your own access (${cappedByMine.join(", ")}).`);
      setPresetNote(notes.length ? notes.join(" ") : null);
      setTools(normalized);
    };
    const save = async () => {
      const result = await store.setAgentTools(businessId, agent, chosen);
      if (result.ok) { setPresetNote(null); setTools(null); }
    };
    const removeSeat = async () => {
      const result = await store.unseatAgent(businessId, agent);
      if (result.ok) open({}, { keepNotice: true });
    };
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: h(ui.Marked, { tone: agent.inEffect ? "ready" : "off", label: agent.inEffect ? "Active agent" : "Pending" }, h(ui.GlyphTile, { glyph: "sparkles", tone: "purple", label: agent.label })),
        title: agent.label,
        status: h(ui.SignalPill, { tone: agent.inEffect ? "ready" : "off" }, agent.worksFor === "team" ? "Team seat" : "Person agent"),
        detail: [agent.worksFor === "team" ? "Dedicated team seat" : agent.principalEmail ? `Works for ${agent.principalEmail}` : "Agent", agent.lastUsedAt ? `Active ${reviewsTabFormatAge(agent.lastUsedAt)}` : null].filter(Boolean).join(" · "),
      }),
      teams.length
        ? h(ui.Stack, { gap: 2 },
            h(ui.Group, null, h(ui.Row, {
              title: "Copy a team's tools",
              description: "An agent holds one tool scope. Pick a team to apply its tools here.",
              trailing: h(ui.Pill, {
                label: "Copy a team's tools",
                value: "",
                placeholder: "Choose a team",
                disabled: busy,
                options: teams.map((t) => ({ id: t.groupId, label: t.name })),
                onChange: applyTeamPreset,
              }),
            })),
            presetNote ? ui.Line(presetNote) : null)
        : null,
      h(ToolPicker, { title: "Tools this agent can use", subtitle: "Changes take effect on its next request.", tools, value: chosen, onChange: (next) => { setPresetNote(null); setTools(next); }, disabled: busy, mine, allowReports: false }),
      h(Problem, { state }),
      changed ? h(ui.Actions, null,
        h(ui.Button, { variant: "brand", disabled: busy, loading: state.busy === `agent-tools:${agent.agentKey}`, onClick: save }, "Save tools"),
        small("Cancel", () => { setPresetNote(null); setTools(null); }, { variant: "ghost", disabled: busy })) : null,
      agent.seated ? (removing
        ? h(Confirm, { title: `Remove ${agent.label}'s seat?`, lines: ["Its next request will be refused and its seat account removed."], yes: "Remove seat", no: "Keep it", danger: true, state,
            loading: state.busy === `unseat:${agent.agentKey}`, onYes: removeSeat, onNo: () => { store.dismiss(businessId); setRemoving(false); } })
        : h(ui.Actions, null, small("Remove seat", () => { store.dismiss(businessId); setRemoving(true); }, { variant: "ghost", disabled: busy }))) : null);
  }

  function Roles({ list }) {
    const ROLE_LOOK = {
      "business-admin": { glyph: "lock", tone: "purple", accent: "purple" },
      "business-reviewer": { glyph: "circleCheck", tone: "blue", accent: "blue" },
      "business-teammate": { glyph: "people", tone: undefined, accent: undefined },
      "business-viewer": { glyph: "search", tone: undefined, accent: undefined },
    };
    const PERMISSION_MATRIX = [
      { label: "View business, Context, Data & Reviews", who: "Admin · Reviewer · Teammate · Viewer" },
      { label: "Ask agents for work & edit Context / Goals", who: "Admin · Reviewer · Teammate" },
      { label: "Create, edit & run Jobs", who: "Admin · Reviewer · Teammate" },
      { label: "Approve or send back own Reviews", who: "Admin · Reviewer · Teammate" },
      { label: "Approve or send back any Review", who: "Admin · Reviewer" },
      { label: "Invite/remove people, set roles & tool access", who: "Admin" },
      { label: "Connect & configure Tools & Data sources", who: "Admin" },
      { label: "Edit Business details, Brand Kit & Skills", who: "Admin" },
      { label: "View Access log & Export business record", who: "Admin" },
    ];
    return h(ui.Stack, { gap: 4 },
      ui.Paragraph("Everyone at the company has one role. Their agents can never do more than they can."),
      h(ui.CardGrid, { label: "Company roles", min: "16rem", fit: true },
        ...COMPANY_ROLES.map((role) => {
          const count = list?.people.filter((p) => p.role === role.id).length;
          const look = ROLE_LOOK[role.id] ?? {};
          return h(ui.InfoCard, {
            key: role.id,
            glyph: look.glyph,
            tone: look.tone,
            accent: look.accent,
            title: role.name,
            lead: role.summary,
            badge: count ? h(ui.Chip, { label: toolsPlural(count, "person", "people"), tone: look.tone }) : undefined,
          },
            ui.Line(`Can: ${role.can}`), role.cannot ? ui.Line(`Can't: ${role.cannot}`) : null);
        })),
      h(ui.Disclosure, { title: "Exact role permissions" },
        h(ui.Group, null, ...PERMISSION_MATRIX.map((row) => h(ui.Row, {
          key: row.label,
          title: row.label,
          description: row.who,
        })))),
      ui.Line("Which tools someone can use is set for each person, whatever their role."));
  }

  function People({ businessId, state, place, open, openExternal, openTab, onDraft }) {
    const list = companyPeople(state.access, viewerEmail);
    if (!list) return state.error ? null : h(ui.Skeleton, { layout: "list" });
    if (!state.access.binding) {
      return h(ui.EmptyState, { glyph: "people", title: "Company sign-in isn't set up yet", frame: "none",
        description: staff ? `Set it up, then invite ${businessName}'s first Admin. Nobody is emailed yet.` : "Ask Black 4 to turn it on, then you can invite people.",
        action: staff ? h(ui.Button, { variant: "brand", disabled: !!state.busy, loading: state.busy === "setup", onClick: () => store.setUp(businessId) }, "Set up company sign-in") : undefined });
    }
    const shared = { businessId, state, list, open, openExternal, openTab };
    const gone = (title) => h(ui.EmptyState, { title, frame: "none", action: small("All people", () => open({})) });
    if (place.view === "invite") return h(Invite, { ...shared, request: null, onDraft });
    if (place.view === "new-team") return h(TeamForm, { key: "new-team", businessId, state, team: null, prefill: place.prefill ?? null, open, onDraft });
    if (place.team) {
      const team = accessGroupsList(state.access).find((g) => g.groupId === place.team);
      return team ? h(TeamForm, { key: team.groupId, businessId, state, team, open, onDraft }) : gone("This team no longer exists");
    }
    if (place.request) {
      const request = companyPending(state.requests).find((r) => r.id === place.request);
      return request ? h(Invite, { key: request.id, ...shared, request, onDraft }) : !state.requests && !state.requestsError ? h(ui.Skeleton, { layout: "list" }) : gone("This request has been answered");
    }
    if (place.person) {
      // Tools names people by their account, everything here by their seat or person id.
      const person = list.people.find((p) =>
        p.id === place.person || p.userId === place.person || p.personId === place.person
        || p.memberIds?.includes(place.person) || p.userIds?.includes(place.person));
      if (!person) return gone("This person isn't in the company any more");
      const target = companyPersonForSignIn(person, place.person);
      if (place.view === "tools" && !target.leaving) return h(PersonAccess, { key: target.id, ...shared, person: target, onDraft });
      return h(Person, { key: person.id, ...shared, person, initialSignIn: target.userId, onDraft });
    }
    if (place.invitation) {
      const invitation = list.invited.find((i) => i.id === place.invitation);
      return invitation ? h(Invitation, { key: invitation.id, ...shared, invitation }) : gone("This invitation isn't open any more");
    }
    if (place.agent) {
      const targetKey = companyAgentKey(place.agent);
      const agent = companyAgents(state.access, state.bindings).find((a) => companyAgentKey(a.agentKey) === targetKey);
      return agent ? h(AgentDetail, { key: agent.agentKey, ...shared, agent, onDraft }) : gone("This agent isn't in the company any more");
    }
    return h(PeopleList, shared);
  }

  function CompanyView({ businessId, params = {}, compact = false, openExternal, openTab, copyText, registerCommands }) {
    useStore();
    const state = store.stateOf(businessId);
    const [place, setPlace] = React.useState(() => {
      const initial = companyPlace(params, manage);
      const section = "section" in initial ? initial.section : null;
      return section && section !== "roles" && !parts[section]
        ? (manage ? {} : { section: "roles" })
        : initial;
    });
    const [draft, setDraft] = React.useState(false);
    const section = place.section ?? "people", part = parts[section];
    React.useEffect(() => { if (manage) void store.load(businessId); }, [businessId]);
    React.useEffect(() => { void part?.load?.(businessId, place); }, [businessId, section, place.brand]);
    React.useEffect(() => {
      if (!registerCommands || section === "tools") return undefined;
      registerCommands({ editing: draft, getParams: () => place });
      return () => registerCommands(null);
    }, [registerCommands, place, draft, section]);
    const open = (next, { keepNotice = false } = {}) => { if (!keepNotice) (part ?? store).dismiss?.(businessId); setPlace(next); };
    const inside = part?.head ? part.head(place) : place.view || place.request || place.person || place.invitation || place.agent || place.team
      ? {
          title: place.team ? "Edit team" : place.view === "new-team" ? "New team" : place.person ? (place.view === "tools" ? "Tools" : "Person") : place.invitation ? "Invitation" : place.agent ? "Agent" : "Invite",
          ...(place.person && place.view === "tools"
            ? { back: "Person", to: { person: place.person } }
            : place.view === "new-team" && place.prefill?.backTo
              ? { back: "Back", to: place.prefill.backTo }
              : { back: "People", to: {} }),
        }
      : null;
    const ready = !!state.access?.binding, notice = state.notice;
    const email = companyEmail(viewerEmail);
    const myAccess = staff && manage && email && !state.error && !inside && section === "people"
      ? state.access?.staff?.find(p => companyEmail(p.email) === email)?.moneyMapAccess : null;
    // Someone who can't manage people gets no empty People tab.
    const tabs = COMPANY_SECTIONS.filter((s) => (s.id === "people" ? manage : Boolean(parts[s.id])));
    const tabsBar = inside || tabs.length < 2
      ? null
      : h(ui.Toolbar, { flush: true }, h(ui.Tabs, {
          label: "Admin",
          value: section,
          items: tabs.map((s) => ({ value: s.id, label: s.label })),
          onChange: (id) => open(id === "people" ? {} : { section: id }),
        }));
    if (section === "tools" && part?.ToolsView) {
      return h(part.ToolsView, {
        businessId,
        params: place,
        compact,
        openExternal,
        openTab,
        copyText,
        embeddedHeader: (actions) => h(React.Fragment, null,
          h(ui.PanelHeader, { title: "Admin", glyph: "settings", actions }),
          tabsBar),
        registerCommands: registerCommands
          ? (cmd) => registerCommands(cmd ? { ...cmd, getParams: () => ({ section: "tools", ...(cmd.getParams?.() ?? {}) }) } : null)
          : undefined,
      });
    }
    return h(React.Fragment, null,
      h(ui.PanelHeader, inside ? { title: inside.title, hideTrailing: draft, navigation: h(ui.BackButton, { label: inside.back, onClick: () => open(inside.to) }) }
        : { title: "Admin", glyph: "settings", actions: manage && ready && section === "people" ? small("Invite", () => open({ view: "invite" })) : undefined }),
      tabsBar,
      // Each place starts at its top, where what just happened is said. A failure inside one is said beside its button.
      h(ui.PanelBody, { key: JSON.stringify(place), narrow: true }, part ? h(part.View, { businessId, place, open, openTab, openExternal, copyText, onDraft: setDraft }) : h(ui.Stack, { gap: 4 },
        !notice || (inside && notice.tone === "problem") ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" })
          : state.lastCancelledInvite ? h(ui.Actions, null, ui.Line(notice.text, { role: "status" }), small("Undo", () => { void store.undoCancelInvitation(businessId); }, { loading: state.busy === "undo-cancel", disabled: !!state.busy }))
          : ui.Line(notice.text, { role: "status" }),
        section === "people" && state.error ? h(ui.Failure, { message: state.error, retry: () => store.load(businessId) }) : null,
        ["off", "view", "edit"].includes(myAccess) ? h(ui.Group, null, h(ui.Row, {
          title: "Your Business Map access", description: "For your staff account at " + businessName + " only.",
          trailing: h(ui.Native, { label: "Your Business Map access", value: myAccess, disabled: !!state.busy,
            options: [{ id: "off", label: "Off" }, { id: "view", label: "View" }, { id: "edit", label: "Edit" }],
            onChange: async level => { if ((await store.setOwnStaffMapAccess(businessId, email, level)).ok) renew?.(); } }),
        })) : null,
        manage ? null : ui.Line("Admins at your company invite people and change their roles."),
        section === "roles" ? h(Roles, { list: companyPeople(state.access, viewerEmail) }) : h(People, { businessId, state, place, open, openExternal, openTab, onDraft: setDraft }))));
  }
  return { CompanyView };
}
