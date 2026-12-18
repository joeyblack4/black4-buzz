// ---- Black 4 Company, Billing: read live, and the one thing that changes here ----

function billingStore(call) {
  let revision = 0;
  const listeners = new Set(), businesses = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) businesses.set(businessId, { billing: null, error: null, agreement: undefined, contact: null, notes: [], contactError: null, reading: 0, contactReading: 0, busy: null, notice: null });
    return businesses.get(businessId);
  };
  const ask = async (name, args) => panelUnwrap(await call(name, args));
  const readProblem = (error, offline) => ((error?.serverCode ?? error?.code) === "offline" ? offline : billingProblem(error));

  async function loadBilling(businessId) {
    const s = stateOf(businessId), read = ++s.reading;
    try {
      const billing = await ask("get_billing", { businessId });
      if (!billing?.asOf) throw new Error("Black 4 couldn't read your billing.");
      // Without a Stripe plan the fixed fees are in the agreement. `undefined`: it couldn't be read, which isn't "no plan".
      const agreement = Array.isArray(billing.subscriptions) && !billing.subscriptions.length ? await ask("get_billing_agreement", { businessId }).then((data) => data?.agreement ?? null, () => undefined) : null;
      if (read !== s.reading) return;
      Object.assign(s, { billing, agreement, error: null });
    } catch (error) { if (read === s.reading) s.error = readProblem(error, "Black 4 couldn't read your billing. Try again."); }
    emit();
  }
  async function loadContact(businessId) {
    const s = stateOf(businessId), read = ++s.contactReading;
    try {
      const data = await ask("get_billing_contact", { businessId });
      if (!data?.contact) throw new Error("Black 4 couldn't read who gets your invoices.");
      if (read !== s.contactReading) return;
      Object.assign(s, { contact: data.contact, notes: data.notes ?? [], contactError: null });
    } catch (error) { if (read === s.contactReading) s.contactError = readProblem(error, "Black 4 couldn't read who gets your invoices. Try again."); }
    emit();
  }

  return {
    stateOf, loadBilling, loadContact,
    load: (businessId) => Promise.all([loadBilling(businessId), loadContact(businessId)]),
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    /** One change at a time. However it ends the contact is read again, so the screen shows what is true. */
    async saveContact(businessId, changed) {
      const s = stateOf(businessId);
      if (s.busy) return { ok: false };
      s.busy = "contact"; s.notice = null; emit();
      let ok = false;
      try { await ask("set_billing_contact", { businessId, ...changed }); ok = true; s.notice = { tone: "done", text: "Saved who gets your invoices." }; }
      catch (error) { s.notice = { tone: "problem", text: billingProblem(error) }; }
      await loadContact(businessId);
      s.busy = null; emit();
      return { ok };
    },
  };
}
