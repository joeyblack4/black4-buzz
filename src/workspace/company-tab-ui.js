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
      h(ui.Actions, null, small(yes, onYes, { variant: danger ? "destructive" : "prominent", disabled: busy, loading }), small(no, onNo, { variant: "ghost", disabled: busy }))));
  };
  const Problem = ({ state }) => state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null;
  return { small, Confirm, Problem };
}

/** `parts`: the sections that aren't people. Each has `View`, `head(place)` for the places inside it,
 * `load(businessId, place)` and `dismiss(businessId)`. */
function companyTabScreens(React, store, { parts = {}, manage = false, staff = false, viewerEmail = null, businessName = "the company" } = {}) {
  const h = React.createElement, ui = buzzUi(React), { small, Confirm, Problem } = companyParts(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const face = (name) => h(ui.Avatar, { name, size: "compact" });

  function Waiting({ businessId, state, open }) {
    const requests = companyPending(state.requests);
    if (state.requestsError) return h(ui.Failure, { message: state.requestsError, retry: () => store.load(businessId) });
    if (!requests.length) return null;
    return h(ui.ListGroup, { label: "Asked to join", count: requests.length, tone: "attention" }, ...requests.map((r) => h(ui.SelectRow, { key: r.id, avatar: face(r.email), title: r.email,
      subtitle: r.note?.trim() ? `“${r.note.trim()}”` : "Invite or decline", meta: reviewsTabFormatAge(r.askedAt), onOpen: () => open({ request: r.id }) })));
  }

  function PeopleList({ businessId, state, list, open }) {
    const [query, setQuery] = React.useState("");
    const wanted = query.trim().toLowerCase();
    const match = (...words) => !wanted || words.some((word) => String(word ?? "").toLowerCase().includes(wanted));
    const people = list.people.filter((p) => match(p.name, p.email, p.roleName, p.jobTitle));
    const invited = list.invited.filter((i) => match(i.email, i.roleName, i.jobTitle));
    if (!list.people.length && !list.invited.length) {
      return h(ui.Stack, { gap: 4 }, h(Waiting, { businessId, state, open }),
        h(ui.EmptyState, { glyph: "people", title: "Nobody from the company is here yet", frame: "none", description: "Invite its first Admin. They can invite everyone else.",
          action: h(ui.Button, { variant: "prominent", onClick: () => open({ view: "invite" }) }, "Invite someone") }));
    }
    return h(ui.Stack, { gap: 4 },
      h(Waiting, { businessId, state, open }),
      list.people.length + list.invited.length > 8 ? h(ui.SearchField, { label: "Find a person", placeholder: "Find a person", value: query, onChange: setQuery }) : null,
      people.length ? h(ui.ListGroup, { label: "People", count: people.length }, ...people.map((p) => h(ui.SelectRow, { key: p.id, avatar: face(p.name), title: p.you ? `${p.name} (you)` : p.name,
        subtitle: [p.jobTitle, p.seen].filter(Boolean).join(" · "), meta: p.roleName, quiet: p.leaving, onOpen: () => open({ person: p.id }) }))) : null,
      invited.length ? h(ui.ListGroup, { label: "Invited", count: invited.length }, ...invited.map((i) => h(ui.SelectRow, { key: i.id, avatar: face(i.email), title: i.email, subtitle: i.words, meta: i.roleName,
        onOpen: () => open({ invitation: i.id }) }))) : null,
      wanted && !people.length && !invited.length ? ui.Caption(`Nobody matches “${query.trim()}”.`) : null,
      ui.Line("Black 4's own team runs the account with you and always has access. Your agents are in Team Agents."));
  }

  function ToolChoice({ tools, value, onChange, disabled }) {
    const way = value.all ? "all" : "some";
    return h(ui.Stack, { gap: 2 },
      h(ui.SectionTitle, { title: "Tools they can use", subtitle: "Their agents get the same access they do." }),
      h(ui.ChoiceCards, { label: "Tools they can use", value: way, disabled, onChange: (id) => onChange(id === "all" ? { all: true, allowed: [] } : { all: false, allowed: [] }),
        options: [{ id: "some", title: "Only the tools you pick", description: "Start with none and add the ones they need." }, { id: "all", title: "Every connected tool", description: "Including any connected later." }] }),
      way === "all" ? null : !tools ? ui.Line("Black 4 couldn't read your tools just now. You can give them tools after they join.")
        : !tools.length ? ui.Line("No tools are connected yet.")
        : h(ui.ListGroup, null, ...tools.map((tool) => {
          const picked = value.allowed.includes(tool.id), logo = bindingToolLogo(tool.id, tool.label, tool.provider);
          const toggle = () => { if (!disabled) onChange({ all: false, allowed: picked ? value.allowed.filter((id) => id !== tool.id) : [...value.allowed, tool.id] }); };
          return h(ui.SelectRow, { key: tool.id, avatar: logo?.src ? h(ui.LogoTile, { src: logo.src, size: 32, title: tool.label }) : h(ui.GlyphTile, { glyph: "key", label: tool.label }),
            title: tool.label, picked, pickLabel: `Give them ${tool.label}`, onPick: toggle, onOpen: toggle });
        })));
  }

  function Invite({ businessId, state, list, request, open, onDraft }) {
    const [text, setText] = React.useState(request?.email ?? ""), [jobTitle, setJobTitle] = React.useState("");
    const [role, setRole] = React.useState(list.hasAdmin ? null : "business-admin"), [tools, setTools] = React.useState({ all: false, allowed: [] });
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
      request ? h(ui.Group, null, h(ui.Row, { icon: face(request.email), title: request.email, description: request.note?.trim() ? `“${request.note.trim()}”` : `Asked to join ${reviewsTabFormatAge(request.askedAt)}` }))
        : h(ui.TextField, { label: "Email", rows: 2, value: text, disabled: busy, placeholder: "name@company.com", autoFocus: true, onChange: change(setText),
            description: "Add several by putting a comma between them.", error: asking || !/[\s,;]$|\.[a-z]{2,}$/i.test(text) ? undefined : problem ?? undefined }),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Role", subtitle: list.hasAdmin ? undefined : "The first person at a company should be an Admin." }),
        h(ui.ChoiceCards, { label: "Role", value: role, disabled: busy, onChange: change(setRole), options: COMPANY_ROLES.map((r) => ({ id: r.id, title: r.name, description: r.summary })) })),
      h(ToolChoice, { tools: known, value: tools, onChange: change(setTools), disabled: busy }),
      h(ui.TextField, { label: "Job title", optional: true, rows: 1, maxLength: 120, value: jobTitle, disabled: busy, placeholder: "Store manager", onChange: change(setJobTitle), description: "Helps agents pitch their answers. It never changes what they can do." }),
      asking === "decline"
        ? h(Confirm, { title: `Decline ${request.email}?`, lines: ["They won't be told. They can ask again."], yes: "Decline", no: "Go back", state, loading: state.busy === `decline:${request.id}`, onYes: decline, onNo: () => ask(null) })
        : asking && chosen && !problem
        ? h(Confirm, { title: emails.valid.length === 1 ? `Invite ${who} as ${chosen.a}?` : `Invite ${emails.valid.length} people as ${chosen.name}s?`,
            lines: [emails.valid.length === 1 ? null : `${who}.`, chosen.summary, `Tools: ${companyToolWords(tools, known)}.`, `Black 4 emails ${emails.valid.length === 1 ? "them" : "each of them"} an invitation to ${businessName}. It works for 7 days.`],
            yes: emails.valid.length === 1 ? "Send invitation" : "Send invitations", no: "Go back", state, loading: state.busy === "invite", onYes: send, onNo: () => ask(null) })
        : h(ui.Stack, { gap: 2 }, h(Problem, { state }), h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !chosen || !emails.valid.length || !!problem, onClick: () => ask("invite") }, "Continue"),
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

  function Person({ businessId, state, person, open, openExternal, onDraft }) {
    const [role, setRole] = React.useState(null), [removing, setRemoving] = React.useState(false);
    const busy = !!state.busy, next = role && role !== person.role ? companyRole(role) : null;
    const tools = companyMemberTools(state.access, person.userId);
    const remove = async () => { const result = await store.remove(businessId, person); if (result.ok) open({}, { keepNotice: true }); };
    const fresh = (nextRole, nextRemoving) => { store.dismiss(businessId); setRole(nextRole); setRemoving(nextRemoving); };
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: face(person.name), title: person.name === person.email ? person.email : `${person.name}${person.you ? " (you)" : ""}`,
        description: [person.name === person.email ? null : person.email, person.jobTitle, person.seen].filter(Boolean).join(" · ") })),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Role" }),
        !person.editable || person.onlyAdmin
          ? ui.Paragraph(`${person.roleName}. ${companyRole(person.role)?.summary ?? ""} ${person.you ? "You can't change your own role. Another Admin can." : person.onlyAdmin ? "They're the only Admin, so make someone else an Admin first." : ""}`.trim())
          : h(ui.ChoiceCards, { label: `${person.name}'s role`, value: role ?? person.role, disabled: busy, options: COMPANY_ROLES.map((r) => ({ id: r.id, title: r.name, description: r.summary })),
              onChange: (id) => fresh(id, false) }),
        next ? h(Confirm, { title: `Make ${person.name} ${next.a}?`, lines: [`They're ${companyRole(person.role)?.a ?? "without a role"} now.`, `They can: ${next.can}`, next.cannot ? `They can't: ${next.cannot}` : null],
          yes: `Make ${next.a}`, state, loading: state.busy === `role:${person.id}`, onYes: async () => { if ((await store.setRole(businessId, person, next.id)).ok) setRole(null); }, onNo: () => fresh(null, false) }) : null),
      !person.editable ? null : h(JobTitle, { key: person.jobTitle ?? "", businessId, state, person, onDraft }),
      person.leaving ? null : h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: person.you ? "Tools you can use" : "Tools they can use", subtitle: person.you ? "Your agents get the same access you do." : "Their agents get the same access they do." }),
        !tools ? ui.Line("Black 4 couldn't read these tools just now.") : !tools.total ? ui.Line("No tools are connected yet.") : !tools.given.length ? ui.Line("No tools yet.")
          : h(ui.Group, null, ...tools.given.map((tool) => h(ui.Row, { key: tool.id, title: tool.label, trailing: ui.Value(tool.words) }))),
        h(ui.Actions, null, small(person.you ? "Change your tools" : "Change their tools", () => openExternal(companyWebUrl(businessId, { view: "data-access", subject: person.userId }))))),
      !person.editable || person.onlyAdmin ? null : removing
        ? h(Confirm, { title: `Remove ${person.name} from ${businessName}?`, lines: [`${person.name === person.email ? "They" : `${person.email}`} and their agents lose access right away. Jobs they set up keep running.`], yes: "Remove", no: "Keep them", danger: true, state,
            loading: state.busy === `remove:${person.id}`, onYes: remove, onNo: () => fresh(null, false) })
        : h(ui.Actions, null, small("Remove from company", () => fresh(null, true), { variant: "ghost", disabled: busy })));
  }

  function Invitation({ businessId, state, invitation, open }) {
    const [asking, setAsking] = React.useState(null);
    const busy = !!state.busy;
    const ask = (next) => { store.dismiss(businessId); setAsking(next); };
    const finish = async (work) => { const result = await work; if (result.ok) open({}, { keepNotice: true }); };
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, h(ui.Row, { icon: face(invitation.email), title: invitation.email, description: [invitation.jobTitle, invitation.words].filter(Boolean).join(" · ") })),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "When they join" }),
        h(ui.Group, null, h(ui.Row, { title: "Role", description: companyRole(invitation.role)?.summary, trailing: ui.Value(invitation.roleName) }),
          h(ui.Row, { title: "Tools", description: companyToolWords(invitation.tools, companyTools(state.access)) }))),
      asking === "resend" ? h(Confirm, { title: `Send ${invitation.email} their invitation again?`, lines: [`They'll join as ${companyRole(invitation.role)?.a ?? "a member"}.`], yes: "Send again", state, loading: state.busy === `resend:${invitation.id}`,
          onYes: () => finish(store.resend(businessId, invitation)), onNo: () => ask(null) })
        : asking === "cancel" ? h(Confirm, { title: `Cancel ${invitation.email}'s invitation?`, lines: ["The link in their email stops working. You can invite them again."], yes: "Cancel invitation", no: "Keep it", danger: true, state, loading: state.busy === `cancel:${invitation.id}`,
          onYes: () => finish(store.cancelInvitation(businessId, invitation)), onNo: () => ask(null) })
        : h(ui.Actions, null, invitation.canResend ? small("Send again", () => ask("resend"), { disabled: busy }) : null, small("Cancel invitation", () => ask("cancel"), { variant: "ghost", disabled: busy })));
  }

  function Roles({ list }) {
    return h(ui.Stack, { gap: 4 },
      ui.Paragraph("Everyone at the company has one role. Their agents can never do more than they can."),
      ...COMPANY_ROLES.map((role) => {
        const count = list?.people.filter((p) => p.role === role.id).length;
        return h(ui.InfoCard, { key: role.id, title: role.name, lead: role.summary, badge: count ? ui.Caption(toolsPlural(count, "person", "people")) : undefined },
          ui.Line(`Can: ${role.can}`), role.cannot ? ui.Line(`Can't: ${role.cannot}`) : null);
      }),
      ui.Line("Which tools someone can use is set for each person, whatever their role."));
  }

  function People({ businessId, state, place, open, openExternal, onDraft }) {
    const list = companyPeople(state.access, viewerEmail);
    if (!list) return state.error ? null : h(ui.Skeleton, { layout: "list" });
    if (!state.access.binding) {
      return h(ui.EmptyState, { glyph: "people", title: "Company sign-in isn't set up yet", frame: "none",
        description: staff ? `Set it up, then invite ${businessName}'s first Admin. Nobody is emailed yet.` : "Ask Black 4 to turn it on, then you can invite people.",
        action: staff ? h(ui.Button, { variant: "prominent", disabled: !!state.busy, loading: state.busy === "setup", onClick: () => store.setUp(businessId) }, "Set up company sign-in") : undefined });
    }
    const shared = { businessId, state, list, open, openExternal };
    const gone = (title) => h(ui.EmptyState, { title, frame: "none", action: small("All people", () => open({})) });
    if (place.view === "invite") return h(Invite, { ...shared, request: null, onDraft });
    if (place.request) {
      const request = companyPending(state.requests).find((r) => r.id === place.request);
      return request ? h(Invite, { key: request.id, ...shared, request, onDraft }) : !state.requests && !state.requestsError ? h(ui.Skeleton, { layout: "list" }) : gone("This request has been answered");
    }
    if (place.person) {
      const person = list.people.find((p) => p.id === place.person);
      return person ? h(Person, { key: person.id, ...shared, person, onDraft }) : gone("This person isn't in the company any more");
    }
    if (place.invitation) {
      const invitation = list.invited.find((i) => i.id === place.invitation);
      return invitation ? h(Invitation, { key: invitation.id, ...shared, invitation }) : gone("This invitation isn't open any more");
    }
    return h(PeopleList, shared);
  }

  function CompanyView({ businessId, params = {}, openExternal, openTab, registerCommands }) {
    useStore();
    const state = store.stateOf(businessId);
    const [place, setPlace] = React.useState(() => companyPlace(params, manage));
    const [draft, setDraft] = React.useState(false);
    const section = place.section ?? "people", part = parts[section];
    React.useEffect(() => { if (manage) void store.load(businessId); }, [businessId]);
    React.useEffect(() => { void part?.load(businessId, place); }, [businessId, section, place.brand]);
    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({ editing: draft, getParams: () => place });
      return () => registerCommands(null);
    }, [registerCommands, place, draft]);
    const open = (next, { keepNotice = false } = {}) => { if (!keepNotice) (part ?? store).dismiss(businessId); setPlace(next); };
    const inside = part ? part.head(place) : place.view || place.request || place.person || place.invitation
      ? { title: place.person ? "Person" : place.invitation ? "Invitation" : "Invite", back: "People", to: {} } : null;
    const ready = !!state.access?.binding, notice = state.notice;
    // Someone who can't manage people gets no empty People tab.
    const tabs = COMPANY_SECTIONS.filter((s) => (s.id === "people" ? manage : s.id === "roles" || parts[s.id]));
    return h(React.Fragment, null,
      h(ui.PanelHeader, inside ? { title: inside.title, hideTrailing: draft, navigation: h(ui.BackButton, { label: inside.back, onClick: () => open(inside.to) }) }
        : { title: "Company", glyph: "people", actions: manage && ready && section === "people" ? small("Invite", () => open({ view: "invite" })) : undefined }),
      inside || tabs.length < 2 ? null : h(ui.Toolbar, { flush: true }, h(ui.Tabs, { label: "Company", value: section, items: tabs.map((s) => ({ value: s.id, label: s.label })),
        onChange: (id) => open(id === "people" ? {} : { section: id }) })),
      // Each place starts at its top, where what just happened is said. A failure inside one is said beside its button.
      h(ui.PanelBody, { key: JSON.stringify(place), narrow: true }, part ? h(part.View, { businessId, place, open, openTab, openExternal, onDraft: setDraft }) : h(ui.Stack, { gap: 4 },
        !notice || (inside && notice.tone === "problem") ? null : notice.tone === "problem" ? h(ui.Failure, { message: notice.text, retry: () => store.dismiss(businessId), retryLabel: "Dismiss" }) : ui.Line(notice.text, { role: "status" }),
        section === "people" && state.error ? h(ui.Failure, { message: state.error, retry: () => store.load(businessId) }) : null,
        manage ? null : ui.Line("Admins at your company invite people and change their roles."),
        section === "roles" ? h(Roles, { list: companyPeople(state.access, viewerEmail) }) : h(People, { businessId, state, place, open, openExternal, onDraft: setDraft }))));
  }
  return { CompanyView };
}
