// Company → Billing: what is owed, what it's for, and who gets the invoices. Nothing unread is shown as zero.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "billing-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyTabStore, companyTabScreens, billingStore, billingScreens, billingDraft };`);
const { companyTabStore, companyTabScreens, billingStore, billingScreens, billingDraft, billingMoney, billingPlan, billingInvoices, billingContactChange, billingContactProblem, billingChangeWords, billingProblem, workspaceCall } = await import(pathToFileURL(copy));

const day = (n) => new Date(Date.now() + n * 864e5).toISOString();
const unknown = { state: "unknown", reason: "Stripe didn't answer." };
const invoice = (id, over = {}) => ({ id, number: id, status: "open", currency: "usd", total: 5000, amountRemaining: 5000, issuedAt: day(-40), dueAt: day(10), paidAt: null, hostedInvoiceUrl: `https://invoice.stripe.com/i/${id}`, ...over });
const plan = (over = {}) => ({ id: "sub", status: "active", collection: "send_invoice", items: [{ description: "Black4 Growth", amount: 240000, currency: "usd", interval: "month", intervalCount: 1, currentPeriodEnd: "2026-12-28T00:00:00Z" }], ...over });
const billing = (over = {}) => ({ asOf: new Date().toISOString(), account: { id: "x" }, stripe: { mode: "live" }, payment: { defaultMethodType: "card" }, subscriptions: [plan()], invoices: { open: [], recent: [] }, ...over });
const contact = (over = {}) => ({ billingEmail: "accounts@larkfield.example", ccEmails: ["pat@larkfield.example"], legalName: "Larkfield LLC", address: { line1: "12 Mill Lane", line2: null, city: "Riverside", state: "CA", postalCode: "92501", country: "US" }, poNumber: null, poRequired: false, paymentTermsDays: 30, ...over });
const offline = () => Object.assign(new Error("gone"), { code: "offline" });
function rig(answers = {}) {
  const calls = [];
  const call = async (name, args) => { calls.push([name, args]); const answer = { get_billing: billing(), get_billing_agreement: { agreement: null }, get_billing_contact: { contact: contact(), notes: [] }, ...answers }[name];
    const value = typeof answer === "function" ? await answer(args) : answer; if (value instanceof Error) throw value; return structuredClone(value ?? {}); };
  return { store: billingStore(call), call, calls, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}
function draw({ view = true, manage = true, staff = false, at } = {}, answers) {
  const { store, call, calls, named } = rig(answers), went = [];
  return { calls, named, store, went, ...drawn((react) => companyTabScreens(react, companyTabStore(call), { manage: false, parts: { billing: billingScreens(react, store, { view, manage, staff }) } }).CompanyView,
    { businessId: "larkfield", params: { section: "billing", ...(at ? { view: at } : {}) }, openExternal: (url) => went.push(url) }) };
}

test("money reads in its own currency", () => {
  assert.equal(billingMoney(240000, "usd"), "$2,400.00");
  assert.equal(billingMoney(500, "jpy"), "¥500");
});

test("the plan comes from Stripe, then from the agreement, and is never guessed", () => {
  assert.deepEqual(billingPlan(billing()).map((line) => [line.name, line.price, line.detail]), [["Black 4 Growth", "$2,400.00 a month", "Next bill Dec 28, 2026 · Emailed as an invoice"]]);
  assert.match(billingPlan(billing({ subscriptions: [plan({ status: "past_due", collection: "charge_automatically" })] }))[0].detail, /Payment is late · Charged automatically/);
  assert.equal(billingPlan(billing({ subscriptions: unknown })), null);
  const agreement = { terms: { currency: "usd", lines: [{ id: "a", kind: "retainer", label: "Monthly", amountCents: 180000, interval: "month", timing: "advance" }, { id: "b", kind: "usage" }] } };
  assert.deepEqual(billingPlan(billing({ subscriptions: [] }), agreement).map((line) => line.price), ["$1,800.00 a month"]);
  assert.deepEqual(billingPlan(billing({ subscriptions: [] }), null), []);
});

test("invoices to pay come first, once each, and a credited one isn't owed", () => {
  const list = billingInvoices(billing({ invoices: { open: [invoice("late", { dueAt: day(-3) }), invoice("soon", { amountRemaining: 2000 }), invoice("credited", { creditedAmount: 5000, netTotal: 0 })], recent: [invoice("late"), invoice("credited", { creditedAmount: 5000, netTotal: 0 }), invoice("paid", { status: "paid", paidAt: day(-1) })] } }));
  assert.deepEqual(list.owed.map((i) => [i.id, i.late, i.amount]), [["late", true, "$50.00"], ["soon", false, "$20.00"]]);
  assert.deepEqual(list.past.map((i) => [i.id, i.words.split(" ")[0]]), [["credited", "Credited"], ["paid", "Paid"]]);
  assert.equal(billingInvoices(billing({ invoices: unknown })), null);
  assert.equal(billingInvoices(billing({ invoices: { open: [invoice("odd", { hostedInvoiceUrl: "javascript:alert(1)" })], recent: [] } })).owed[0].url, null);
});

test("only what changed in the contact is sent, and it is checked first", () => {
  const now = contact(), draft = (over = {}) => ({ ...billingDraft(now), ...over });
  assert.deepEqual(billingContactChange(now, draft()), {});
  assert.deepEqual(billingContactChange(now, draft({ ccEmails: "", poNumber: " PO-7 " })), { ccEmails: [], poNumber: "PO-7" });
  assert.deepEqual(billingContactChange(now, draft({ address: { ...draft().address, country: "ca" } })).address.country, "CA");
  assert.deepEqual(billingContactChange(now, draft({ address: { line1: "", line2: "", city: "", state: "", postalCode: "", country: "" } })), { address: null });
  assert.match(billingContactProblem(now, draft({ billingEmail: "nope" })), /full email address/);
  assert.match(billingContactProblem(now, draft({ billingEmail: "" })), /somewhere to go/);
  assert.match(billingContactProblem(now, draft({ billingEmail: "a@larkfield.example, b@larkfield.example" })), /one address/);
  assert.match(billingContactProblem(now, draft({ legalName: " " })), /company name/);
  assert.match(billingContactProblem(now, draft({ address: { ...draft().address, country: "Canada" } })), /two-letter/);
  assert.equal(billingContactProblem(now, draft()), null);
  assert.deepEqual(billingChangeWords({ ccEmails: [], poNumber: null }), ["Nobody is copied.", "No PO number."]);
});

test("a contact change stays on this business and says who made it", async () => {
  const calls = [], current = { current: { businessId: "larkfield" }, account: { name: "Pat Doe" }, staff: false };
  const call = workspaceCall({ valid: () => true }, current, async (name, args) => { calls.push([name, args]); return {}; });
  await assert.rejects(call("set_billing_contact", { businessId: "other" }), /Business changed/);
  await call("set_billing_contact", { businessId: "larkfield" });
  assert.deepEqual(calls, [["set_billing_contact", { businessId: "larkfield", agent: "Black 4 in Buzz", model: "Manual edit (no AI)", requestedBy: "Pat Doe" }]]);
  assert.match(billingProblem(Object.assign(new Error("x"), { serverCode: "customer_admin_required" })), /Ask an admin/);
});

test("someone without billing is told who sees it, and nothing is read", async () => {
  const screen = draw({ view: false, manage: false, at: "contact" });
  assert.match(await screen.text(), /Admins at your company see billing/);
  assert.deepEqual(screen.calls, []);
});

test("someone who may only look is offered no change", async () => {
  const text = await draw({ manage: false, at: "contact" }).text();
  assert.match(text, /Larkfield LLC/);
  assert.doesNotMatch(text, /Continue|\| Change \|/);
});

test("an invoice is paid in Stripe, and payment is managed on the web", async () => {
  const screen = draw({}, { get_billing: billing({ invoices: { open: [invoice("late", { dueAt: day(-3) })], recent: [] } }) });
  await screen.click("Pay"); await screen.click("Manage payment");
  assert.deepEqual(screen.went, ["https://invoice.stripe.com/i/late", "https://app.black4.ai/businesses/larkfield/billing"]);
});

test("what Stripe didn't say is never shown as nothing", async () => {
  const lost = await draw({}, { get_billing: billing({ subscriptions: unknown, invoices: unknown, payment: unknown }), get_billing_contact: { contact: unknown } }).text();
  for (const part of ["your plan", "your invoices", "how you pay"]) assert.match(lost, new RegExp(`can't see ${part} right now`));
  assert.doesNotMatch(lost, /No invoices yet|No fixed monthly fee|No saved payment/);
  const agreement = await draw({}, { get_billing: billing({ subscriptions: [] }), get_billing_agreement: offline() }).text();
  assert.match(agreement, /couldn't read your agreement/);
  assert.doesNotMatch(agreement, /No fixed monthly fee/);
  assert.match(await draw({}, { get_billing: offline() }).text(), /couldn't read your billing/);
  assert.match(await draw({}, { get_billing: billing({ account: null }) }).text(), /Billing isn't set up yet/);
  assert.match(await draw({}, { get_billing: billing({ stripe: { mode: "test" } }) }).text(), /test billing/);
  assert.match(await draw({}, { get_billing_contact: { contact: contact({ poRequired: true }) } }).text(), /waiting for a PO number/);
});

test("who gets the invoices changes only after it is said back, and a failure stays beside the button", async () => {
  let answer = new Error("Stripe is busy.");
  const screen = draw({ at: "contact" }, { set_billing_contact: () => answer });
  await assert.rejects(screen.click("Continue"), /can be pressed/);
  await screen.type("Email", "Bills@Larkfield.example");
  await screen.click("Continue");
  assert.match(await screen.text(), /Change who gets your invoices\?.*Invoices go to bills@larkfield.example\./);
  assert.deepEqual(screen.named("set_billing_contact"), []);
  await screen.click("Save");
  assert.match(await screen.text(), /Change who gets your invoices\?.*Stripe is busy\..*Go back/);
  answer = {};
  await screen.click("Save");
  assert.deepEqual(screen.named("set_billing_contact")[1], { businessId: "larkfield", billingEmail: "bills@larkfield.example" });
  assert.match(await screen.text(), /Saved who gets your invoices\./);
});

test("one change runs at a time", async () => {
  let release;
  const { store, named } = rig({ set_billing_contact: () => new Promise((done) => { release = done; }) });
  const first = store.saveContact("larkfield", { poNumber: "1" });
  assert.equal((await store.saveContact("larkfield", { poNumber: "2" })).ok, false);
  release({}); await first;
  assert.deepEqual(named("set_billing_contact"), [{ businessId: "larkfield", poNumber: "1" }]);
  assert.equal(named("get_billing_contact").length, 1);
});
