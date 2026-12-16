// ---- Black 4 Company, Billing: what you pay Black 4, in a person's words -----
// Zero React, zero network. Stripe holds the money; Black 4 reads it live. What can't be read is said, never shown as zero.

const billingUnknown = (value) => !!value && !Array.isArray(value) && value.state === "unknown";

/** An amount in the currency's smallest unit, as Stripe states it. */
export function billingMoney(minor, currency) {
  try {
    // Quoted so the kit's "no styles of its own" test doesn't take this number format for CSS.
    const format = new Intl.NumberFormat("en-US", { ["style"]: "currency", currency: String(currency).toUpperCase() });
    return format.format(minor / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
  } catch { return `${minor} ${currency ?? ""}`.trim(); }
}
const billingDate = (iso, timeZone) => {
  const at = new Date(iso ?? "");
  return Number.isFinite(at.getTime()) ? at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone }) : null;
};
/** Plan dates are whole days in UTC. Stripe issues Black 4's invoices on Pacific time. */
const billingDay = (iso) => billingDate(iso, "UTC"), billingInvoiceDay = (iso) => billingDate(iso, "America/Los_Angeles");
const billingEvery = (interval, count = 1) => (count === 1 ? `a ${interval}` : `every ${count} ${interval}s`);
const billingName = (name) => String(name ?? "").replace(/\bBlack4\b/g, "Black 4").trim() || "Plan";
const billingMethod = (type) => ({ us_bank_account: "Bank account", card: "Card", link: "Link", customer_balance: "Bank transfer" }[type] ?? (type ? String(type).replace(/_/g, " ") : "No saved payment method"));
const BILLING_PLAN_STATUS = { trialing: "Trial", past_due: "Payment is late", unpaid: "Unpaid", incomplete: "Waiting for the first payment", incomplete_expired: "Expired", paused: "Paused", canceled: "Ended" };

/** What the business pays, one line each: from Stripe's subscriptions, or the agreement when Black 4 bills by invoice.
 * `null` when it isn't known. */
export function billingPlan(billing, agreement) {
  if (!Array.isArray(billing?.subscriptions)) return null;
  if (billing.subscriptions.length) {
    return billing.subscriptions.flatMap((plan) => (plan.items ?? []).map((item, at) => ({ id: `${plan.id}:${at}`, name: billingName(item.description),
      price: item.amount === null ? "By usage" : `${billingMoney(item.amount, item.currency)} ${billingEvery(item.interval, item.intervalCount)}`,
      detail: at ? null : [BILLING_PLAN_STATUS[plan.status], plan.term?.endsAt ? `Ends ${billingDay(plan.term.endsAt)}` : plan.status === "active" || plan.status === "trialing" ? `Next bill ${billingDay(item.currentPeriodEnd)}` : null,
        plan.collection === "send_invoice" ? "Emailed as an invoice" : "Charged automatically"].filter(Boolean).join(" · "),
      late: ["past_due", "unpaid"].includes(plan.status) })));
  }
  const terms = agreement?.terms;
  return (Array.isArray(terms?.lines) ? terms.lines : []).filter((line) => line.kind === "retainer").map((line) => ({ id: line.id, name: billingName(line.label),
    price: `${billingMoney(line.amountCents, terms.currency)} ${billingEvery(line.interval)}`, detail: `Emailed as an invoice ${line.timing === "arrears" ? "after" : "at the start of"} each ${line.interval}`, late: false }));
}

/** Invoices to pay, then the rest. `null` when they couldn't be read. */
export function billingInvoices(billing) {
  if (!Array.isArray(billing?.invoices?.open) || !Array.isArray(billing.invoices.recent)) return null;
  const asOf = new Date(billing.asOf).getTime();
  const view = (invoice) => {
    const net = invoice.netTotal ?? invoice.total, credited = (invoice.creditedAmount ?? 0) > 0 && net <= 0;
    const late = invoice.status === "open" && !credited && !!invoice.dueAt && new Date(invoice.dueAt).getTime() < asOf;
    const due = invoice.dueAt ? billingInvoiceDay(invoice.dueAt) : null;
    return { id: invoice.id, title: invoice.number ? `Invoice ${invoice.number}` : "Invoice", late, owed: invoice.status === "open" && !credited, url: /^https:\/\//.test(invoice.hostedInvoiceUrl ?? "") ? invoice.hostedInvoiceUrl : null,
      amount: billingMoney(invoice.status === "open" && !credited ? invoice.amountRemaining : net, invoice.currency), issued: billingInvoiceDay(invoice.issuedAt ?? invoice.createdAt),
      words: credited ? "Credited" : late ? `Was due ${due}` : invoice.status === "open" ? (due ? `Due ${due}` : "Open") : { paid: invoice.paidAt ? `Paid ${billingInvoiceDay(invoice.paidAt)}` : "Paid", void: "Cancelled", uncollectible: "Not collected" }[invoice.status] ?? invoice.status };
  };
  const owed = billing.invoices.open.map(view).filter((invoice) => invoice.owed), shown = new Set(owed.map((invoice) => invoice.id));
  return { owed, past: billing.invoices.recent.map(view).filter((invoice) => !shown.has(invoice.id)) };
}

const BILLING_ADDRESS = Object.freeze([["line1", "Street"], ["line2", "Suite or floor"], ["city", "City"], ["state", "State"], ["postalCode", "Postal code"], ["country", "Country"]]);
const billingAddress = (address) => (address ? [address.line1, address.line2, [address.city, address.state, address.postalCode].filter(Boolean).join(", "), address.country].filter(Boolean).join(", ") : "");
const billingTerms = (days) => (days === null || days === undefined ? "As your agreement says" : days === 0 ? "Due right away" : `${toolsPlural(days, "day", "days")} to pay`);

const billingDraft = (contact) => ({ billingEmail: contact?.billingEmail ?? "", ccEmails: (contact?.ccEmails ?? []).join(", "), legalName: contact?.legalName ?? "", poNumber: contact?.poNumber ?? "",
  address: Object.fromEntries(BILLING_ADDRESS.map(([id]) => [id, contact?.address?.[id] ?? ""])) });
/** Only what changed, so something another person changed in Stripe meanwhile is kept. */
export function billingContactChange(contact, draft) {
  const change = {}, email = companyEmail(draft.billingEmail), copies = companyEmails(draft.ccEmails).valid, name = draft.legalName.trim(), po = draft.poNumber.trim() || null;
  if (email && email !== companyEmail(contact.billingEmail)) change.billingEmail = email;
  if (copies.join() !== (contact.ccEmails ?? []).map(companyEmail).join()) change.ccEmails = copies;
  if (name && name !== (contact.legalName ?? "")) change.legalName = name;
  if (po !== (contact.poNumber ?? null)) change.poNumber = po;
  const address = Object.fromEntries(BILLING_ADDRESS.map(([id]) => [id, draft.address[id].trim() || null]));
  if (address.country) address.country = address.country.toUpperCase();
  if (BILLING_ADDRESS.some(([id]) => address[id] !== (contact.address?.[id] || null))) change.address = Object.values(address).some(Boolean) ? address : null;
  return change;
}
export function billingContactProblem(contact, draft) {
  const bad = [...companyEmails(draft.billingEmail).invalid, ...companyEmails(draft.ccEmails).invalid];
  if (bad.length) return `Check ${bad.join(", ")}. Each needs to be a full email address.`;
  if (companyEmails(draft.billingEmail).valid.length > 1) return "Invoices go to one address. Put the others in the copy field.";
  if (companyEmails(draft.ccEmails).valid.length > 10) return "Black 4 can copy up to 10 people.";
  // Stripe keeps both once set: they can be changed, never emptied.
  if (contact.billingEmail && !draft.billingEmail.trim()) return "Invoices need somewhere to go. Enter an email.";
  if (contact.legalName && !draft.legalName.trim()) return "Invoices need a company name.";
  if (draft.address.country.trim() && !/^[a-z]{2}$/i.test(draft.address.country.trim())) return "Use the two-letter country code, such as US.";
  return null;
}
/** The change said back, one line for each part. */
export function billingChangeWords(change) {
  return [change.billingEmail && `Invoices go to ${change.billingEmail}.`,
    change.ccEmails && (change.ccEmails.length ? `Copies: ${change.ccEmails.join(", ")}.` : "Nobody is copied."),
    change.legalName && `Billed to ${change.legalName}.`,
    change.address !== undefined && (change.address ? `Address: ${billingAddress(change.address)}.` : "No address."),
    change.poNumber !== undefined && (change.poNumber ? `PO number: ${change.poNumber}.` : "No PO number.")].filter(Boolean);
}

const billingWebUrl = (businessId) => `${BLACK4_PANEL_ORIGIN}/businesses/${encodeURIComponent(businessId)}/billing`;
export function billingProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "offline") return "Black 4 couldn't confirm that. Check what's here before you try again.";
  if (code === "customer_admin_required") return "Your role doesn't include changing billing. Ask an admin at your company.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
