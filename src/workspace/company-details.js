// ---- Black 4 Company, Details: what the business is called and where it lives online ----
// Drawn only with the Buzz UI kit. A save goes through only while the details are as the person last saw them.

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
  const stateOf = (businessId) => { if (!businesses.has(businessId)) businesses.set(businessId, { details: null, error: null, reading: 0, busy: null, notice: null }); return businesses.get(businessId); };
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
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    async save(businessId, draft) {
      const s = stateOf(businessId);
      if (s.busy || !s.details) return { ok: false };
      const before = s.details;
      s.busy = "details"; s.notice = null; s.reading += 1; emit();
      let ok = false;
      try {
        const saved = await ask("save_business_details", { businessId, name: draft.name.trim(), legalName: draft.legalName.trim(), website: companyWebsite(draft.website), expectedUpdatedAt: before.updatedAt });
        s.details = saved;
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
  };
}

function companyDetailsScreens(React, store, { manage = false, accessStore = null, TimezoneView = null, canTimezone = false } = {}) {
  const h = React.createElement, ui = buzzUi(React);

  /** Holds only what this person typed, and what was saved when they started. Anything they leave alone follows what's saved. */
  function Form({ businessId, state, onDraft }) {
    const saved = companyDetailsDraft(state.details), [edits, setEdits] = React.useState({}), busy = !!state.busy;
    const draft = companyDetailsEdited(saved, edits), dirty = COMPANY_DETAILS.some(([key]) => draft[key].trim() !== saved[key]), problem = companyDetailsProblem(draft);
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);
    const save = async () => { if ((await store.save(businessId, draft)).ok) setEdits({}); };
    return h(ui.Stack, { gap: 4 },
      state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null,
      ...COMPANY_DETAILS.map(([key, label, maxLength]) => { const replaces = edits[key] && edits[key].was !== saved[key] && saved[key] !== draft[key];
        return h(ui.TextField, { key, label, maxLength, rows: 1, optional: key !== "name", value: draft[key], disabled: busy, placeholder: key === "website" ? "larkfield.example" : undefined,
          description: replaces ? `Now saved as ${saved[key] ? `“${saved[key]}”` : "nothing"}.` : key === "legalName" ? "Its registered name." : undefined,
          onChange: (text) => setEdits({ ...edits, [key]: { text, was: edits[key]?.was ?? saved[key] } }) }); }),
      dirty && problem ? ui.Line(problem, { danger: true, role: "alert" }) : null,
      h(ui.Actions, null, h(ui.Button, { variant: "brand", onClick: () => void save(), disabled: busy || !dirty || !!problem, loading: state.busy === "details" }, "Save"),
        dirty ? h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => { store.dismiss(businessId); setEdits({}); } }, "Undo changes") : null));
  }

  function View({ businessId, place = {}, open, onDraft }) {
    React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
    React.useSyncExternalStore(
      accessStore ? accessStore.subscribe : () => () => {},
      () => (accessStore ? accessStore.revision : 0),
      () => (accessStore ? accessStore.revision : 0),
    );
    const state = store.stateOf(businessId), { details, error, notice } = state;
    const accessState = accessStore ? accessStore.stateOf(businessId) : null;
    if (canTimezone && /** @type {any} */ (place)?.view === "timezone" && TimezoneView && accessState) {
      return h(TimezoneView, { key: businessId, businessId, state: accessState, open, backSection: "details" });
    }
    if (!details) return error ? h(ui.Failure, { message: error, retry: () => void store.load(businessId) }) : h(ui.Skeleton, { layout: "item" });
    return h(ui.Stack, { gap: 4 },
      notice?.tone === "done" ? ui.Line(notice.text, { role: "status" }) : null,
      accessState?.notice?.tone === "done" ? ui.Line(accessState.notice.text, { role: "status" }) : null,
      manage ? h(Form, { key: businessId, businessId, state, onDraft })
        : h(ui.Group, null, ...COMPANY_DETAILS.map(([key, label]) => h(ui.Row, { key, title: label, trailing: ui.Value(details[key] || "Not set") }))),
      canTimezone && accessState && open
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Reporting" }),
            h(ui.ListGroup, null,
              h(ui.SelectRow, {
                title: "Reporting timezone",
                subtitle: accessState.timezone ? `Current: ${accessState.timezone}` : "Set the timezone used for daily warehouse rollups.",
                onOpen: () => open({ section: "details", view: "timezone" }),
              })))
        : null,
      details.updatedAt
        ? ui.Caption(`Last updated ${typeof reviewsTabFormatAge === "function" ? reviewsTabFormatAge(details.updatedAt) : details.updatedAt.slice(0, 10)}.`)
        : null,
      ui.Caption(manage ? "What the business does, its goals and its brand are in Context." : "Admins at your company can change these."));
  }
  const head = (place) => (canTimezone && place?.view === "timezone" ? { title: "Reporting timezone", back: "Details", to: { section: "details" } } : null);
  const dismiss = (businessId) => { store.dismiss(businessId); accessStore?.dismiss?.(businessId); };
  const load = (businessId) => {
    void store.load(businessId);
    if (canTimezone && accessStore) void accessStore.load(businessId);
  };
  return { View, head, dismiss, load };
}
