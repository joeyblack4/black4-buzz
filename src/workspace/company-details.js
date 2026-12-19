// ---- Black 4 Company, Details: what the business is called and where it lives online ----
// An agency's admin also adds the businesses of its clients here. Drawn only with the Buzz UI kit. A save goes through only while the details are as the person last saw them.

const COMPANY_DETAILS = Object.freeze([["name", "Business name", 200], ["legalName", "Legal name", 320], ["website", "Website", 320]]);
const companyDetailsDraft = (details) => Object.fromEntries(COMPANY_DETAILS.map(([key]) => [key, details?.[key] ?? ""]));

/** What the form shows: the person's own edits over whatever is saved now. */
export const companyDetailsEdited = (saved, edits) => Object.fromEntries(COMPANY_DETAILS.map(([key]) => [key, edits[key]?.text ?? saved[key]]));

/** A website as Black 4 keeps it. Most people leave off the https://. */
export const companyWebsite = (text) => { const typed = String(text ?? "").trim(); return !typed || /^[a-z][a-z0-9+.-]*:/i.test(typed) ? typed : `https://${typed}`; };
export function companyDetailsProblem(draft) {
  if (!draft.name.trim()) return "Your business needs a name.";
  const site = companyWebsite(draft.website);
  if (!site) return "";
  try { const url = new URL(site); if (/^https?:$/.test(url.protocol) && url.hostname.includes(".")) return ""; } catch {}
  return "That website doesn't look right. Try something like larkfield.example.";
}

function companyDetailsStore(call) {
  let revision = 0;
  const listeners = new Set(), businesses = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => { if (!businesses.has(businessId)) businesses.set(businessId, { details: null, error: null, reading: 0, busy: null, notice: null, added: null }); return businesses.get(businessId); };
  const ask = async (name, args) => { const value = panelUnwrap(await call(name, args)); if (!value?.updatedAt || !value.name) throw new Error("Black 4 couldn't read your business's details."); return value; };
  async function load(businessId) {
    const s = stateOf(businessId), read = ++s.reading;
    try { const details = await ask("get_business_details", { businessId }); if (read !== s.reading) return; s.details = details; s.error = null; }
    catch (error) { if (read === s.reading) s.error = (error?.serverCode ?? error?.code) === "offline" ? "Black 4 couldn't read your business's details. Try again." : companyProblem(error); }
    emit();
  }
  return {
    stateOf, load,
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    note(businessId, text) { stateOf(businessId).notice = { for: "client", tone: "problem", text }; emit(); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    async save(businessId, draft) {
      const s = stateOf(businessId);
      if (s.busy || !s.details) return { ok: false };
      const before = s.details;
      s.busy = "details"; s.notice = null; s.reading += 1; emit();
      let ok = false;
      try {
        const saved = await ask("save_business_details", { businessId, name: draft.name.trim(), legalName: draft.legalName.trim(), website: companyWebsite(draft.website), expectedUpdatedAt: before.updatedAt });
        s.details = { ...saved, agency: saved?.agency ?? before.agency };
        ok = true; s.notice = { tone: "done", text: s.details.name === before.name ? "Saved." : "Saved. Buzz shows the new name everywhere after it restarts." };
      } catch (error) {
        const code = error?.serverCode ?? error?.code;
        s.notice = { tone: "problem", text: code === "stale_business" ? "Someone else changed these while you were typing. What they saved is shown below. Save again to use yours."
          : code === "offline" ? "Black 4 couldn't confirm that. What's saved now is shown below." : companyProblem(error) };
        await load(businessId);
      }
      s.busy = null; emit();
      return { ok };
    },
    /** A client's own business. Asking again with the same name finishes one that stopped halfway, so nothing here makes two. */
    async addClient(businessId, { name, website }) {
      const s = stateOf(businessId), site = companyWebsite(website);
      if (s.busy) return { ok: false };
      s.busy = "client"; s.notice = null; s.added = null; emit();
      try {
        const id = panelUnwrap(await call("add_agency_client", { businessId, name: name.trim(), ...(site ? { website: site } : {}) }))?.clientBusinessId;
        if (!id) throw new Error("Black 4 couldn't add that client. Try again.");
        s.added = { businessId: id, name: name.trim() };
      } catch (error) {
        s.notice = { for: "client", tone: "problem", text: (error?.serverCode ?? error?.code) === "offline" ? "Black 4 couldn't confirm that. Add it again with the same name: it won't be added twice." : companyProblem(error) };
      }
      s.busy = null; emit();
      return { ok: !!s.added };
    },
  };
}

function companyDetailsScreens(React, store, { manage = false, openBusiness = null } = {}) {
  const h = React.createElement, ui = buzzUi(React);

  function Clients({ businessId, state, onDraft }) {
    const [typed, setTyped] = React.useState(null), busy = state.busy === "client", { added } = state;
    const problem = typed?.name.trim() ? companyDetailsProblem(typed) : "", draft = !!typed && !!(typed.name.trim() || typed.website.trim());
    React.useEffect(() => { onDraft(draft); return () => onDraft(false); }, [draft]);
    const start = () => { store.dismiss(businessId); setTyped({ name: "", website: "" }); };
    const field = (key, label, rest) => h(ui.TextField, { label, rows: 1, value: typed[key], disabled: !!state.busy, onChange: (text) => setTyped((now) => ({ ...now, [key]: text })), ...rest });
    const [opening, setOpening] = React.useState(false), alive = React.useRef(true);
    React.useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    // It opens by itself, which takes this screen with it. Still here means it hasn't shown up yet.
    const openAdded = async () => { store.dismiss(businessId); setOpening(true); const there = await openBusiness(added.businessId);
      if (!there && alive.current) { setOpening(false); store.note(businessId, `${added.name} isn't ready to open yet. Try again in a minute.`); } };
    return h(ui.Stack, { gap: 4 }, h(ui.SectionTitle, { title: "Clients", subtitle: "Each client gets a business of its own, with its own people, tools and data." }),
      added ? h(ui.Callout, { tone: "good", eyebrow: "Client added", title: added.name, detail: opening ? "Opening it. A new business can take a minute to show up here." : "You're its Admin. Open it to connect its tools and invite its people." }) : null,
      state.notice?.for === "client" ? h(ui.Failure, { message: state.notice.text }) : null,
      typed ? h(React.Fragment, null,
        field("name", "Client name", { maxLength: 200, autoFocus: true }),
        field("website", "Client website", { maxLength: 320, optional: true, placeholder: "larkfield.example", error: problem || undefined })) : null,
      h(ui.Actions, null,
        typed ? h(ui.Button, { variant: "prominent", disabled: !!state.busy || !typed.name.trim() || !!problem, loading: busy,
          onClick: async () => { if ((await store.addClient(businessId, typed)).ok) setTyped(null); } }, "Add client")
          : added && openBusiness ? h(ui.Button, { variant: "prominent", loading: opening, disabled: opening, onClick: () => void openAdded() }, `Open ${added.name}`) : null,
        typed ? h(ui.Button, { variant: "ghost", disabled: !!state.busy, onClick: () => { store.dismiss(businessId); setTyped(null); } }, "Cancel")
          : h(ui.Button, { variant: "outline", onClick: start }, added ? "Add another" : "Add a client")));
  }

  /** Holds only what this person typed, and what was saved when they started. Anything they leave alone follows what's saved. */
  function Form({ businessId, state, onDraft }) {
    const saved = companyDetailsDraft(state.details), [edits, setEdits] = React.useState({}), busy = !!state.busy;
    const draft = companyDetailsEdited(saved, edits), dirty = COMPANY_DETAILS.some(([key]) => draft[key].trim() !== saved[key]), problem = companyDetailsProblem(draft);
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);
    const save = async () => { if ((await store.save(businessId, draft)).ok) setEdits({}); };
    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "problem" && !state.notice.for ? h(ui.Failure, { message: state.notice.text }) : null,
      ...COMPANY_DETAILS.map(([key, label, maxLength]) => { const replaces = edits[key] && edits[key].was !== saved[key] && saved[key] !== draft[key];
        return h(ui.TextField, { key, label, maxLength, rows: 1, optional: key !== "name", value: draft[key], disabled: busy, placeholder: key === "website" ? "larkfield.example" : undefined,
          description: replaces ? `Now saved as ${saved[key] ? `“${saved[key]}”` : "nothing"}.` : key === "legalName" ? "Its registered name. Who invoices are made out to is under Billing." : undefined,
          onChange: (text) => setEdits({ ...edits, [key]: { text, was: edits[key]?.was ?? saved[key] } }) }); }),
      dirty && problem ? ui.Line(problem, { danger: true, role: "alert" }) : null,
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", onClick: () => void save(), disabled: busy || !dirty || !!problem, loading: state.busy === "details" }, "Save"),
        dirty ? h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => { store.dismiss(businessId); setEdits({}); } }, "Undo changes") : null));
  }

  function View({ businessId, onDraft }) {
    // Two forms share the page: leaving either half typed is leaving a draft.
    const drafts = React.useRef({}), drafting = (key) => (value) => { drafts.current[key] = value; onDraft(Object.values(drafts.current).some(Boolean)); };
    React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
    const state = store.stateOf(businessId), { details, error, notice } = state;
    if (!details) return error ? h(ui.Failure, { message: error, retry: () => void store.load(businessId) }) : h(ui.Skeleton, { layout: "item" });
    return h(ui.Stack, { gap: 4 },
      notice?.tone === "done" ? ui.Line(notice.text, { role: "status" }) : null,
      manage ? h(Form, { key: businessId, businessId, state, onDraft: drafting("details") })
        : h(ui.Group, null, ...COMPANY_DETAILS.map(([key, label]) => h(ui.Row, { key, title: label, trailing: ui.Value(details[key] || "Not set") }))),
      ui.Caption(manage ? "What the business does, its goals and its brand are in Context." : "Admins at your company can change these."),
      details.agency ? h(Clients, { key: `clients:${businessId}`, businessId, state, onDraft: drafting("client") }) : null);
  }
  return { View, head: () => null, dismiss: store.dismiss, load: store.load };
}
