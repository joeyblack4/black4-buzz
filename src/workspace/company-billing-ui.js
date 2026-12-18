// ---- Black 4 Company, Billing: what you owe, what you pay for, and who gets the invoices ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function billingScreens(React, store, { view = false, manage = false, staff = false } = {}) {
  const h = React.createElement, ui = buzzUi(React), { small, Confirm, Problem } = companyParts(React);
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const unknown = (what, reason) => h(ui.Row, { title: `Black 4 can't see ${what} right now`, description: reason });

  function Contact({ businessId, state, open }) {
    const { contact, contactError } = state;
    if (!contact) return contactError ? h(ui.Failure, { message: contactError, retry: () => store.loadContact(businessId) }) : h(ui.Skeleton, { layout: "item" });
    return h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Who gets the invoices" }),
      billingUnknown(contact) ? h(ui.Group, null, unknown("this", contact.reason)) : h(React.Fragment, null,
        contact.poRequired && !contact.poNumber ? h(ui.Callout, {
          tone: "attention",
          eyebrow: "Action needed",
          title: "Black 4 is waiting for a PO number",
          detail: "Your invoices are held until you add one.",
          action: manage ? small("Add PO number", () => open({ section: "billing", view: "contact" }), { variant: "prominent" }) : undefined,
        }) : null,
        h(ui.Group, null, ...[["Email", contact.billingEmail || "Not set"], ["Copies", contact.ccEmails?.join(", ") || "Nobody"], ["Billed to", contact.legalName || "Not set"], ["Address", billingAddress(contact.address) || "Not set"],
          ["PO number", contact.poNumber || "None"], ["Time to pay", billingTerms(contact.paymentTermsDays)]].map(([label, value]) => h(ui.Row, { key: label, title: label, description: value }))),
        contact.ccEmails?.length ? ui.Line("Stripe can't copy people by itself. Your Black 4 team adds them there by hand.") : null,
        manage ? h(ui.Actions, null, small("Change", () => open({ section: "billing", view: "contact" }))) : null));
  }

  function Overview(props) {
    const { businessId, state, openExternal } = props, { billing, agreement, error } = state;
    if (!billing) return error ? h(ui.Failure, { message: error, retry: () => store.loadBilling(businessId) }) : h(ui.Skeleton, { layout: "list" });
    const web = small(manage ? "Manage payment" : "Open billing", () => openExternal(billingWebUrl(businessId)));
    if (!billing.account) {
      return h(ui.EmptyState, { glyph: "file", title: "Billing isn't set up yet", frame: "none", description: staff ? "Link this business to its Stripe customer on the web. Its plan and invoices then show here." : "Your Black 4 team sets this up. Your plan and invoices then show here.", action: staff ? web : undefined });
    }
    const plan = billingPlan(billing, agreement), invoices = billingInvoices(billing), payment = billing.payment;
    const lateCount = invoices ? invoices.owed.filter((i) => i.late).length : 0;
    const summaryTiles = [
      invoices ? h(ui.StatTile, {
        key: "owed",
        label: "Open invoices",
        value: invoices.owed.length ? String(invoices.owed.length) : "All paid",
        words: !invoices.owed.length,
        status: { tone: lateCount ? "attention" : invoices.owed.length ? "moving" : "good", label: lateCount ? "Past due" : invoices.owed.length ? "Open" : "Paid" },
        note: lateCount ? `${lateCount} past due` : invoices.owed.length ? "Ready to pay in Stripe" : "Nothing owed right now",
      }) : null,
      plan && plan.length ? h(ui.StatTile, {
        key: "plan",
        label: "Current plan",
        value: plan[0].price,
        words: true,
        note: plan[0].name,
      }) : null,
      !billingUnknown(payment) ? h(ui.StatTile, {
        key: "payment",
        label: "Payment method",
        value: billingMethod(payment?.defaultMethodType),
        words: true,
        status: { tone: payment?.defaultMethodType ? "good" : "attention", label: payment?.defaultMethodType ? "On file" : "Not set" },
      }) : null,
    ].filter(Boolean);
    const row = (invoice) => h(ui.SelectRow, { key: invoice.id, title: invoice.owed ? `${invoice.amount} to pay` : invoice.amount, subtitle: [invoice.title, invoice.words].join(" · "),
      meta: invoice.owed ? h(ui.SignalPill, { tone: invoice.late ? "attention" : "moving" }, invoice.late ? "Past due" : "Open") : invoice.issued,
      trailing: invoice.owed && invoice.url ? small("Pay", () => openExternal(invoice.url), { variant: invoice.late ? "prominent" : "outline" }) : undefined, onOpen: () => openExternal(invoice.url ?? billingWebUrl(businessId)) });
    return h(ui.Stack, { gap: 4 },
      error ? h(ui.Failure, { message: error, retry: () => store.loadBilling(businessId) }) : null,
      billing.stripe?.mode === "test" ? h(ui.Callout, { tone: "moving", title: "This is test billing", detail: "Nothing is charged." }) : null,
      lateCount > 0 ? h(ui.Callout, {
        tone: "attention",
        eyebrow: "Past due",
        title: lateCount === 1 ? "1 invoice is past due" : `${lateCount} invoices are past due`,
        detail: "Use Pay below to settle it in Stripe.",
      }) : null,
      summaryTiles.length ? h(ui.CardGrid, { label: "Billing overview", fit: true, min: "10rem" }, ...summaryTiles) : null,
      invoices?.owed.length ? h(ui.ListGroup, { label: "To pay", count: invoices.owed.length, tone: lateCount ? "attention" : undefined }, ...invoices.owed.map(row)) : null,
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Your plan" }), h(ui.Group, null,
        ...(!plan ? [unknown("your plan", billing.subscriptions?.reason)] : plan.length ? plan.map((line) => h(ui.Row, { key: line.id, title: line.name, description: line.detail || undefined, trailing: ui.Value(line.price) }))
          : agreement === undefined ? [unknown("your plan", "Black 4 couldn't read your agreement. Open Billing again to retry.")] : [h(ui.Row, { title: "No fixed monthly fee", description: "Black 4 bills you by invoice, as your agreement says." })])),
        ui.Line("To change or end your plan, ask your Black 4 team.")),
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "How you pay" }), h(ui.Group, null, billingUnknown(payment) ? unknown("how you pay", payment.reason)
        : h(ui.Row, { title: billingMethod(payment?.defaultMethodType), description: payment?.defaultMethodType ? "Kept by Stripe. Black 4 never sees the details." : "Add one to pay invoices automatically." })),
        h(ui.Actions, null, web, ui.Caption("Opens in your browser."))),
      !invoices ? h(ui.Group, null, unknown("your invoices", billing.invoices?.reason))
        : invoices.past.length ? h(ui.ListGroup, { label: "Invoices", count: invoices.past.length }, ...invoices.past.map(row)) : invoices.owed.length ? null : ui.Line("No invoices yet."),
      h(Contact, props),
      staff ? ui.Line("Held invoices, outside payments and payment terms are on the web.") : null,
      ui.Caption(`Read from Stripe ${reviewsTabFormatAge(billing.asOf)}`));
  }

  function ContactForm({ businessId, state, open, onDraft }) {
    const [opened] = React.useState(state.contact), [draft, setDraft] = React.useState(() => billingDraft(state.contact)), [asking, setAsking] = React.useState(false);
    const busy = !!state.busy, problem = billingContactProblem(opened, draft), change = billingContactChange(opened, draft), dirty = Object.keys(change).length > 0;
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);
    const set = (next) => { store.dismiss(businessId); setAsking(false); setDraft({ ...draft, ...next }); };
    const field = (id, label, extra = {}) => h(ui.TextField, { key: id, label, rows: 1, maxLength: 300, value: draft[id], disabled: busy, onChange: (value) => set({ [id]: value }), ...extra });
    const back = (options) => open({ section: "billing" }, options);
    return h(ui.Stack, { gap: 4 },
      field("billingEmail", "Email", { placeholder: "accounts@larkfield.example", description: "Where Stripe sends invoices and receipts." }),
      field("ccEmails", "Copies", { optional: true, maxLength: 500, description: "Put a comma between addresses. Your Black 4 team then adds them in Stripe by hand." }),
      field("legalName", "Billed to", { maxLength: 256, description: "Your company's legal name." }), field("poNumber", "PO number", { optional: true, maxLength: 140, description: "Printed on every invoice." }),
      ...BILLING_ADDRESS.map(([id, label]) => h(ui.TextField, { key: id, label, optional: true, rows: 1, maxLength: id === "country" ? 2 : id === "postalCode" ? 40 : 200, value: draft.address[id], disabled: busy, placeholder: id === "country" ? "US" : undefined, onChange: (value) => set({ address: { ...draft.address, [id]: value } }) })),
      asking && dirty && !problem ? h(Confirm, { title: "Change who gets your invoices?", lines: billingChangeWords(change), yes: "Save", no: "Go back", state, loading: state.busy === "contact",
          onYes: async () => { if ((await store.saveContact(businessId, change)).ok) back({ keepNotice: true }); }, onNo: () => { store.dismiss(businessId); setAsking(false); } })
        : h(ui.Stack, { gap: 2 }, h(Problem, { state }), problem ? ui.Line(problem, { danger: true, role: "alert" }) : null, h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !dirty || !!problem, onClick: () => { store.dismiss(businessId); setAsking(true); } }, "Continue"), h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => back() }, "Cancel"))));
  }

  function View(props) {
    useStore();
    const { businessId, place } = props, state = store.stateOf(businessId), editing = place.view === "contact" && manage;
    if (!view) return h(ui.EmptyState, { glyph: "file", title: "Admins at your company see billing", frame: "none", description: "Ask one of them about your plan or an invoice." });
    if (editing && !state.contact && !state.contactError) return h(ui.Skeleton, { layout: "item" });
    return h(ui.Stack, { gap: 4 }, state.notice?.tone === "done" ? ui.Line(state.notice.text, { role: "status" }) : null,
      editing && state.contact && !billingUnknown(state.contact) ? h(ContactForm, { ...props, state }) : editing ? h(Contact, { ...props, state }) : h(Overview, { ...props, state }));
  }
  const head = (place) => (place.view === "contact" && manage ? { title: "Who gets the invoices", back: "Billing", to: { section: "billing" } } : null);
  return { View, head, dismiss: store.dismiss, load: (businessId) => (view ? store.load(businessId) : undefined) };
}
