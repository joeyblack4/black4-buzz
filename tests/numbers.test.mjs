// Data, Numbers: what each number means and its value, the business's answers, and disputing one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { settle } from "./fakes.mjs";
import { numbersPermissions, numbersSplit, numbersReads, numbersFrom, numbersText, numbersStanding, numbersUnconfirmed, numbersUnconfirmedLabel, numbersMatch, numbersList, numbersWho, numbersRange, numbersProof, numbersPeriod, numbersMonths, numbersTyped, numbersBefore, numbersOwnPeriod, numbersDaily, numbersChange, numbersComplete, numbersShort, numbersSplits, numbersParts, numbersDates, numbersThings, numbersCounts, recordText, recordLine, recordFacts } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "numbers-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { numbersStore, numbersScreens };`);
const { numbersStore, numbersScreens } = await import(pathToFileURL(copy));

const metric = (key, object = "order", over = {}) => ({ key, label: key, object, objects: [object], description: `${key} counted`, type: "simple", unit: "", format: "number", unbound_objects: [], unmapped_fields: [], verified_status: "needs_review", ...over });
const semantics = (...metrics) => ({ result: { objects: [{ key: "order", plural: "Orders" }], metrics } });
const answer = (values, over = {}) => ({ result: { value: Object.values(values)[0], values: [values], window: { start: "2026-11-15", end: "2026-12-14" }, datasets: [], ...over } });
function rig(answers, options) {
  const calls = [];
  const store = numbersStore(async (name, args) => { calls.push([name, args]); const held = answers[name]; return typeof held === "function" ? held(args) : held; }, options);
  return { store, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}

test("reading, answering and disputing each follow their own permission", () => {
  const may = (can, kind = "customer") => numbersPermissions({ kind, screens: { larkfield: { views: ["data"], can } } }, "larkfield");
  assert.deepEqual(may(["data:view"]), { view: true, answer: false, dispute: false, records: false });
  assert.deepEqual(may(["data:view", "work:request"]), { view: true, answer: true, dispute: false, records: false });
  assert.deepEqual(may(["work:request", "connections:manage"]), { view: false, answer: false, dispute: false, records: false });
  assert.deepEqual(numbersPermissions({ kind: "customer", screens: { other: { views: ["data"], can: ["data:view", "business:manage"] } } }, "larkfield"), { view: false, answer: false, dispute: false, records: false });
  assert.deepEqual(may(["data:view", "work:request", "connections:manage", "business:manage"], "staff"), { view: true, answer: true, dispute: true, records: true });
  assert.deepEqual(numbersPermissions({ kind: "staff" }, "larkfield"), { view: false, answer: false, dispute: false, records: false });
  assert.equal(may(["data:view", "business:manage"]).records, true);
  assert.equal(may(["business:manage"]).records, false);
});

test("only numbers the data can answer are asked for, together when they share a thing", () => {
  const metrics = [metric("b"), metric("a"), metric("leads", "lead"), metric("gap", "order", { unmapped_fields: ["order.x"] }), metric("later", "customer", { unbound_objects: ["customer"] }), metric("fixed", null, { objects: [] }), metric("outside", "order", { type: "external" })];
  assert.deepEqual(numbersSplit(metrics).waiting.map((m) => m.key), ["gap", "later"]);
  assert.deepEqual(numbersReads(metrics), [["a", "b"], ["leads"], ["fixed"], ["outside"]]);
  const many = Array.from({ length: 45 }, (_, i) => metric(`n${i}`));
  assert.deepEqual(numbersReads(many).map((keys) => keys.length), [20, 20, 5]);
});

test("an unknown value is never a zero, and freshness is the stalest part's", () => {
  const read = Object.fromEntries(numbersFrom(["a", "b"], answer({ a: 0, b: null }, { datasets: [{ freshness_as_of: "2026-12-15T09:00:00Z" }, { freshness_as_of: "2026-12-10T09:00:00Z" }] })));
  assert.equal(numbersText(read.a.value), "0");
  assert.equal(numbersText(read.b.value), "Unknown");
  assert.equal(read.a.asOf, "2026-12-10T09:00:00Z");
  const [[, half]] = numbersFrom(["a"], answer({ a: 1 }, { datasets: [{ freshness_as_of: "2026-12-15T09:00:00Z" }, {}] }));
  assert.equal(half.asOf, null, "one part of unknown age makes the whole unknown");
  assert.deepEqual(numbersFrom(["a", "b"], { result: { value: 3, values: [{ value: 3 }] } }).map(([, v]) => v.value), [3, null], "the single value belongs to the first number only");
});

test("values and standing read the way people say them", () => {
  assert.equal(numbersText(184230.4, { format: "currency" }), "$184,230");
  assert.equal(numbersText(-87.5, { unit: "USD" }), "-$87.50");
  assert.equal(numbersText(0.0345, { format: "percent" }), "3.5%");
  assert.equal(numbersText(3.456, { unit: "ratio" }), "3.46");
  assert.equal(numbersText(61240), "61,240");
  assert.equal(numbersStanding({ verified_status: "disputed", certification: { certified: true } }).label, "Disputed", "a dispute outranks an old check");
  assert.equal(numbersStanding({ verified_status: "agent_inferred" }).label, "Not confirmed yet");
  assert.equal(numbersStanding({ verified_status: "business_confirmed" }).label, "Confirmed");
  assert.equal(numbersMatch(metric("net", "order", { synonyms: ["Revenue"] }), " reven "), true);
  assert.equal(numbersMatch(metric("net"), "leads"), false);
  assert.equal(numbersList(["a", "b", "c", "d"]), "a, b and 2 more");
  assert.equal(numbersWho("black4-mcp:pat@larkfield.example|client_01|nostr:abc|Codex"), "pat@larkfield.example with Codex");
  assert.equal(numbersRange("2026-11-15", "2026-12-14"), "Nov 15 to Dec 14");
  assert.equal(numbersRange(null, "2026-12-14"), "");
});

test("one broken number doesn't hide the others it was read with", async () => {
  const { store, named } = rig({ inspect_warehouse: semantics(metric("a"), metric("b"), metric("c")), get_glossary_questions: { questions: [] },
    query_metric: (args) => { if ([args.name, ...(args.also ?? [])].includes("b")) throw new Error("b is broken"); return answer({ [args.name]: 7 }); } });
  await store.load("larkfield"); await store.loadValues("larkfield");
  const values = store.stateOf("larkfield").values.get("last_30_days"), totals = () => named("query_metric").filter((args) => args.window === "last_30_days").length;
  assert.equal(values.get("a").value, 7); assert.equal(values.get("c").value, 7);
  assert.equal(values.get("b").problem, "b is broken");
  assert.equal(totals(), 4, "once together, then once each");
  assert.equal(named("query_metric").filter((args) => args.name === "b" && args.window !== "last_30_days").length, 0, "a number that couldn't be read isn't asked for its days");
  await store.loadValues("larkfield");
  assert.equal(totals(), 4, "a period already read isn't asked for again");
});

test("switching the period keeps each period's answers apart", async () => {
  let release; const slow = new Promise((done) => { release = done; });
  const { store } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: { questions: [] },
    query_metric: async ({ window }) => { if (window === "last_30_days") { await slow; return answer({ a: 30 }); } return answer({ a: 7 }); } });
  await store.load("larkfield"); const first = store.loadValues("larkfield");
  await store.setWindow("larkfield", "last_7_days"); release(); await first;
  const { values } = store.stateOf("larkfield");
  assert.equal(values.get("last_7_days").get("a").value, 7);
  assert.equal(values.get("last_30_days").get("a").value, 30);
});

test("an answer is sent once in the person's words, and the list is read again", async () => {
  const question = { object: "order", questionId: "gift", question: "?", state: "open" }; let state = "open", release; const held = new Promise((done) => { release = done; });
  const { store, named } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: () => ({ questions: [{ ...question, state }] }),
    answer_glossary_question: async () => { await held; state = "waiting"; return {}; } });
  await store.load("larkfield");
  const first = store.answer("larkfield", question, "  When it's used. ");
  assert.equal((await store.answer("larkfield", question, "Again")).ok, false);
  release(); assert.equal((await first).ok, true);
  assert.deepEqual(named("answer_glossary_question"), [{ businessId: "larkfield", object: "order", questionId: "gift", answer: "When it's used." }]);
  assert.equal(store.stateOf("larkfield").questions[0].state, "waiting");
});

test("a dispute carries its reason, and a refused one says why and changes nothing", async () => {
  let refuse = false;
  const { store, named } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: { questions: [] },
    set_warehouse_definition_status: () => { if (refuse) throw Object.assign(new Error("raw"), { serverCode: "customer_permission_required" }); return {}; } });
  await store.load("larkfield");
  await store.dispute("larkfield", metric("a"), " Counts refunds ");
  assert.deepEqual(named("set_warehouse_definition_status"), [{ businessId: "larkfield", kind: "metric", key: "a", status: "disputed", note: "Counts refunds" }]);
  refuse = true;
  assert.equal((await store.settle("larkfield", metric("a"))).ok, false);
  assert.match(store.stateOf("larkfield").notice.text, /admin at your company/);
  assert.equal(store.stateOf("larkfield").busy, null);
});

test("a business with no warehouse is empty, not broken, and a failed read keeps what was shown", async () => {
  let fail = Object.assign(new Error("none"), { serverCode: "warehouse_not_provisioned" });
  const { store } = rig({ inspect_warehouse: () => { if (fail) throw fail; return semantics(metric("a")); }, get_glossary_questions: () => { if (fail) throw fail; return { questions: [] }; } });
  const s = store.stateOf("larkfield");
  await store.load("larkfield"); assert.equal(s.empty, true); assert.equal(s.error, null); assert.equal(s.questionsError, null);
  fail = null; await store.load("larkfield", { force: true }); assert.equal(s.empty, false); assert.equal(s.model.metrics.length, 1);
  fail = new Error("Black 4 is offline."); await store.load("larkfield", { force: true });
  assert.equal(s.model.metrics.length, 1); assert.equal(s.error, "Black 4 is offline.");
});

const check = (over = {}) => ({ id: "check-1", report: "Finance report", period: "2026-10-01..2026-10-31", theirs: 412, ours: 412, matched: true, current: true, ...over });
test("a comparison says both figures, and proves nothing once the count has changed", () => {
  const proof = (over) => numbersProof(metric("a", "order", { certification: { certified: false, latestCheck: check(over) } }));
  assert.equal(numbersProof(metric("a")), null);
  assert.deepEqual(proof(), { tone: "good", title: "It matches your report", text: "Finance report says 412. Black 4 counts 412 for October 2026.", checkId: "check-1" });
  assert.deepEqual([proof({ ours: 390, matched: false }).tone, proof({ ours: 390, matched: false }).checkId], ["bad", null]);
  assert.deepEqual([proof({ current: false }).checkId, /compare it again/.test(proof({ current: false }).text)], [null, true]);
  assert.equal(numbersPeriod("2026-10-05..2026-10-11"), "Oct 5 to Oct 11");
  assert.deepEqual(numbersMonths(new Date(2026, 0, 31), 2), [{ id: "2025-12", label: "December 2025" }, { id: "2025-11", label: "November 2025" }], "only months that are over");
});

test("a figure is read the way a report prints it, and anything else is refused", () => {
  const typed = (text, format = "number") => numbersTyped(text, { format });
  assert.deepEqual([typed("$81,250.40", "currency"), typed(" 412 "), typed("(300)"), typed("-5"), typed("12.5%", "percent"), typed("12.5", "percent"), typed("7%")], [81250.4, 412, -300, -5, 0.125, 0.125, 0.07]);
  for (const text of ["", "about 400", "4-5", "1.2.3", "$"]) assert.equal(typed(text), null, text);
});

function detail(over, permissions = { view: true, answer: true, dispute: true }, answers = {}) {
  const held = metric("leads", "order", over), { store, named } = rig({ inspect_warehouse: semantics(held), get_glossary_questions: { questions: [] }, query_metric: answer({ leads: 7 }), confirm_warehouse_definition: {}, record_metric_check: {}, ...answers });
  return { named, store, ...drawn((react) => numbersScreens(react, store, { permissions }).NumbersSection, { businessId: "larkfield", place: { section: "numbers", number: "leads" }, open() {}, onDraft() {}, openExternal() { throw new Error("opened the web"); } }) };
}
test("a person confirms a number in Buzz, with the comparison that proves it when there is one", async () => {
  const plain = detail({});
  await plain.click("Yes, we count it this way");
  assert.deepEqual(plain.named("confirm_warehouse_definition"), [{ businessId: "larkfield", kind: "metric", key: "leads" }]);
  assert.match(await plain.text(), /Leads is confirmed/);
  const proven = detail({ verified_status: "business_confirmed", certification: { certified: false, latestCheck: check() } });
  await proven.click("Yes, we count it this way");
  assert.equal(proven.named("confirm_warehouse_definition")[0].checkId, "check-1", "already confirmed, now certified by the match");
  const off = detail({ certification: { certified: false, latestCheck: check({ ours: 1, matched: false }) } });
  await off.click("Yes, we count it this way");
  assert.equal("checkId" in off.named("confirm_warehouse_definition")[0], false, "a figure that doesn't match proves nothing");
  for (const [over, permissions] of [[{ verified_status: "business_confirmed" }], [{ verified_status: "disputed" }], [{}, { view: true, answer: true, dispute: false, records: false }]]) assert.doesNotMatch(await detail(over, permissions).text(), /Yes, we count it this way/);
});

test("comparing with a report sends the month and the figure, and confirms nothing", async () => {
  const view = detail({ format: "percent" });
  await view.click("Compare with our report");
  await view.type("Which report?", " Finance report ");
  await view.type("What does it say?", "about 12");
  assert.match(await view.text(), /Type just the number/);
  await assert.rejects(view.click("Compare"), /can be pressed/);
  await view.type("What does it say?", "12.5%");
  const [, second] = numbersMonths(); await view.choose("Month", second.label);
  await view.click("Compare");
  assert.deepEqual(view.named("record_metric_check"), [{ businessId: "larkfield", name: "leads", period: second.id, theirs: 0.125, report: "Finance report" }]);
  assert.equal(view.named("confirm_warehouse_definition").length, 0);
  assert.doesNotMatch(await detail({}, { view: true, answer: false, dispute: true }).text(), /Compare with our report/);
});

const held = (over = {}) => ({ value: 110, before: 100, from: "2026-11-15", to: "2026-12-14", zone: "America/Los_Angeles", asOf: "2026-12-15T11:00:00Z", since: "2026-10-16", ...over });
test("a period is compared with the same number of days right before it", () => {
  assert.deepEqual(numbersBefore("2026-11-15", "2026-12-14"), { from: "2026-10-16", to: "2026-11-14", days: 30 });
  assert.equal(numbersBefore(null, null), null);
  const up = { direction: "up" }, down = { direction: "down" };
  assert.deepEqual(numbersChange(held(), up), { direction: "up", tone: "good", text: "10%", than: "vs the 30 days before", before: 100 });
  assert.equal(numbersChange(held(), down).tone, "bad", "a cost that rose isn't good news");
  assert.equal(numbersChange(held({ value: 90 }), down).tone, "good");
  assert.equal(numbersChange(held(), { direction: "neutral" }).tone, "even");
  assert.deepEqual([numbersChange(held({ value: 100.01 }), up).text, numbersChange(held({ value: 100.01 }), up).tone], ["No change", "even"]);
  assert.equal(numbersChange(held({ value: 0.35, before: 0.33 }), { ...up, format: "percent" }).text, "2 pts");
});

test("no change is claimed when either period may be missing days", () => {
  const up = { direction: "up" };
  assert.equal(numbersChange(held({ asOf: "2026-12-14T20:00:00Z" }), up), null, "the last day hasn't finished arriving");
  assert.equal(numbersComplete(held({ asOf: "2026-12-15T05:00:00Z" })), false, "still the 14th where the business is");
  assert.equal(numbersChange(held({ asOf: null }), up), null, "unknown freshness");
  assert.equal(numbersChange(held({ since: "2026-11-05" }), up), null, "the data began part way through the earlier period");
  assert.equal(numbersChange(held({ since: null }), up), null);
  assert.equal(numbersChange(held({ before: 0 }), up), null); assert.equal(numbersChange(held({ before: null }), up), null); assert.equal(numbersChange(held({ value: null }), up), null);
});

test("a day the data says nothing about is a gap, not a zero", () => {
  const rows = { result: { values: [{ period: "2026-12-10", value: 5, a: 5, b: 0 }, { period: "2026-12-13T00:00:00", value: 7, a: 7, b: null }, { period: "2026-11-01", value: 1, a: 1, b: 2 }] } };
  const days = Object.fromEntries(numbersDaily(["a", "b"], rows, "2026-12-10", "2026-12-13"));
  assert.deepEqual(days.a.points.map((p) => p.value), [5, null, null, 7]);
  assert.deepEqual(days.b.points.map((p) => p.value), [0, null, null, null], "a real zero stays a zero");
  assert.equal(days.a.since, "2026-11-01"); assert.equal(days.a.points[0].label, "Dec 10");
});

test("long figures are shortened only where they wouldn't fit", () => {
  assert.equal(numbersShort(184230, { format: "currency" }), "$184,230"); assert.equal(numbersShort(1240000, { format: "currency" }), "$1.2M");
  assert.equal(numbersShort(-1240000, { unit: "usd" }), "-$1.2M"); assert.equal(numbersShort(20000, {}, 1e4), "20K"); assert.equal(numbersShort(null, {}), "Unknown");
});

/** Answers as Black 4 does: 10 a day, 8 a day before that, nothing on Dec 10. */
const counted = ({ name, also = [], window, grain }) => {
  const [from, to] = window === "last_30_days" ? ["2026-11-15", "2026-12-14"] : window.split(".."), keys = [name, ...also], each = (value) => Object.fromEntries(keys.map((key) => [key, value]));
  const days = []; for (let at = Date.parse(from); at <= Date.parse(to); at += 864e5) days.push(new Date(at).toISOString().slice(0, 10));
  return { result: { window: { start: from, end: to, timezone: "UTC" }, datasets: [{ freshness_as_of: "2026-12-15T09:00:00Z" }],
    values: grain === "day" ? days.filter((day) => day !== "2026-12-10").map((period) => ({ period, ...each(period < "2026-11-15" ? 8 : 10) })) : [each(window === "last_30_days" ? 290 : 240)] } };
};
test("the list shows each number's figure and change, and its page every day", async () => {
  const { store, named } = rig({ inspect_warehouse: semantics(metric("leads", "order", { direction: "up" }), metric("orders", "order", { verified_status: "business_confirmed" })), get_glossary_questions: { questions: [{ object: "order", questionId: "gift", question: "Do gift cards count?", state: "open", affects: ["Leads"] }] }, query_metric: counted });
  const opened = [], at = (place) => drawn((react) => numbersScreens(react, store, { permissions: { view: true, answer: true, dispute: true } }).NumbersSection, { businessId: "larkfield", place, open: (next) => opened.push(next), onDraft() {} });
  await store.load("larkfield"); await store.loadValues("larkfield");
  const list = await at({ section: "numbers" }).text();
  assert.match(list, /Only you can answer \| Do gift cards count\?/); assert.match(list, /Orders \| 290.*Leads \| 290 \| 21% \| vs the 30 days before/, "confirmed numbers come first");
  assert.deepEqual(named("query_metric").map((args) => [args.window, args.grain]), [["last_30_days", "total"], ["2026-10-16..2026-11-14", "total"], ["2026-10-16..2026-12-14", "day"]], "one read for the values, one for the period before, one for the days");
  const page = at({ section: "numbers", number: "leads" });
  assert.match(await page.text(), /290 \| 21% \| vs the 30 days before \(240\)/);
  await page.click("See every day");
  assert.match(await page.text(), /Dec 10 \| No data \| Dec 9 \| 10/);
});

const refused = (message) => Object.assign(new Error(message), { serverCode: "warehouse_request_refused" });
test("a number that only answers for its own days is read for those, and says so", async () => {
  const { store, named } = rig({ inspect_warehouse: semantics(metric("commits", null, { type: "sql", objects: [] })), get_glossary_questions: { questions: [] },
    query_metric: (args) => { if (args.window || args.grain) throw refused("MDW request failed (422): validation: metric 'commits' has no query spec"); return { result: { value: 571, values: [{ value: 571 }], window: null, grain: null, datasets: [{ freshness_as_of: "2026-12-15T08:00:00Z" }], metric: { window: "trailing 7 days", queryable: false } } }; } });
  const at = (place) => drawn((react) => numbersScreens(react, store, { permissions: { view: true, answer: true, dispute: true } }).NumbersSection, { businessId: "larkfield", place, open() {}, onDraft() {} });
  await store.load("larkfield"); await store.loadValues("larkfield");
  const list = await at({ section: "numbers" }).text();
  assert.match(list, /571/); assert.match(list, /Always the last 7 days/); assert.doesNotMatch(list, /couldn't read/i);
  const page = await at({ section: "numbers", number: "commits" }).text();
  assert.match(page, /571/); assert.match(page, /Always the last 7 days, whatever period you pick\./);
  assert.doesNotMatch(page, /Compare with our report|isn't compared yet/, "nothing is offered or said about a period it doesn't follow");
  assert.equal(named("query_metric").length, 2, "refused once for the period, then asked for its own");
  await store.setWindow("larkfield", "last_7_days");
  assert.equal(named("query_metric").length, 3, "asked straight away from then on");
  assert.deepEqual(["trailing 7 days", "last_30_days", "7 final days (2-day lag)", "current", "latest snapshot", "day", ""].map(numbersOwnPeriod),
    ["Always the last 7 days", "Always the last 30 days", "Always the last 7 days that are complete", "Always the latest count", "Always the latest count", "Always its own period", "Always its own period"]);
});

test("a total for days nobody picked is never shown under the picked ones", async () => {
  // This one can answer for a period, but not for this one. Asked without a period it answers for 30 days.
  const month = { result: { value: 900, values: [{ value: 900 }], window: { start: "2026-11-15", end: "2026-12-14" }, datasets: [], metric: { queryable: true, window: "last 30 days" } } };
  const { store, named } = rig({ inspect_warehouse: semantics(metric("fees", null, { type: "sql", objects: [] })), get_glossary_questions: { questions: [] },
    query_metric: (args) => { if (args.window === "last_7_days") throw refused("MDW request failed (422): validation: too few days"); return month; } });
  await store.load("larkfield"); await store.setWindow("larkfield", "last_7_days");
  const fees = () => store.stateOf("larkfield").values.get(store.stateOf("larkfield").window).get("fees");
  assert.equal(fees().value, null); assert.match(fees().problem, /can't count this number/); assert.equal(fees().said, "too few days");
  await store.setWindow("larkfield", "last_30_days");
  assert.equal(fees().value, 900); assert.equal(fees().own, undefined);
  assert.equal(named("query_metric").filter((args) => !args.window).length, 1, "it isn't remembered as one that only knows its own days");
  // Its definition changes from one that only knows its own days to one that answers for a period.
  let changed = false;
  const other = rig({ inspect_warehouse: semantics(metric("fees", null, { type: "sql", objects: [] })), get_glossary_questions: { questions: [] },
    query_metric: (args) => { if (!args.window && !changed) return { result: { ...month.result, window: null, metric: { queryable: false, window: "trailing 7 days" } } }; if (!changed) throw refused("MDW request failed (422): validation: no query spec"); return month; } });
  await other.store.load("larkfield"); await other.store.loadValues("larkfield");
  assert.equal(other.store.stateOf("larkfield").values.get("last_30_days").get("fees").own, "Always the last 7 days");
  changed = true; await other.store.setWindow("larkfield", "previous_month");
  const now = other.store.stateOf("larkfield").values.get("previous_month").get("fees");
  assert.equal(now.value, 900); assert.equal(now.own, undefined);
  assert.equal(other.named("query_metric").some((args) => args.window === "previous_month" && args.grain === "total"), true, "then it's asked for the picked days");
});

test("a number the data won't count says so plainly, and keeps the data's own words behind a click", async () => {
  const { store, named } = rig({ inspect_warehouse: semantics(metric("talks"), metric("fees", null, { type: "sql", objects: [] }), metric("till", null, { type: "external", objects: [] })), get_glossary_questions: { questions: [] },
    query_metric: (args) => { throw refused(args.name === "till" ? "MDW request failed (422): validation: Warehouse query failed: 000666: Your account is suspended." : "MDW request failed (422): validation: Warehouse query failed: 400 No matching signature"); } });
  const at = (number) => drawn((react) => numbersScreens(react, store, { permissions: { view: true } }).NumbersSection, { businessId: "larkfield", place: { section: "numbers", number }, open() {}, onDraft() {} });
  await store.load("larkfield"); await store.loadValues("larkfield");
  assert.deepEqual(named("query_metric").map((args) => [args.name, args.window ?? null]).sort(), [["fees", null], ["fees", "last_30_days"], ["talks", "last_30_days"], ["till", "last_30_days"]], "only a number written as its own query is asked again without the period");
  const talks = at("talks");
  assert.match(await talks.text(), /can't count this number until its definition or its data is fixed\. \| Retry/); assert.doesNotMatch(await talks.text(), /MDW|No matching signature/);
  await talks.click("What the data said");
  assert.match(await talks.text(), /400 No matching signature/); assert.doesNotMatch(await talks.text(), /MDW|validation/);
  assert.match(await at("till").text(), /The connected warehouse this number comes from didn't let Black 4 read it\./);
});

test("a number whose days can't be read still shows its value", async () => {
  const { store } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (args.window !== "last_30_days") throw new Error("no days"); return counted(args); } });
  await store.load("larkfield"); await store.loadValues("larkfield");
  const a = store.stateOf("larkfield").values.get("last_30_days").get("a");
  assert.deepEqual([a.value, a.before, a.points, a.problem], [290, null, [], undefined]);
});

const bound = (...fields) => ({ binding: { fields: Object.fromEntries(fields.map((name) => [name, name])) } });
test("a number is split only by what its data holds", () => {
  const objects = [{ key: "visit", ...bound("channel", "campaign_id", "campaign_name", "step", "step_order") }, { key: "order", ...bound("channel") }, { key: "ghost" }];
  const by = (dimensions, ...of) => numbersSplits({ dimensions, objects: of }, objects).map((choice) => choice.id);
  assert.deepEqual(by(["channel", "landing_page"], "visit"), ["channel"], "declared, but this business's data has no landing page");
  assert.deepEqual(by(["campaign_id", "campaign_name", "step", "step_order"], "visit"), ["campaign_name", "step"], "a name stands for its id, and a thing for its order");
  assert.deepEqual(by(["channel", "campaign_id"], "visit", "order"), ["channel"], "every part of the number has to answer");
  assert.deepEqual(by(["channel"], "ghost"), []);
  assert.deepEqual(by(["orders.channel"]), []);
  assert.equal(numbersSplits({ dimensions: ["campaign_name"], objects: ["visit"] }, objects)[0].label, "Campaign");
});

test("a split reads biggest first, names what has no name, and never makes an unknown a zero", () => {
  const rows = numbersParts("channel", { result: { values: [{ channel: "Direct", value: 2 }, { channel: null, value: 9 }, { channel: "Email", value: null }, { channel: "Search", value: 1200 }] } }, { key: "sessions" });
  assert.deepEqual(rows.map((row) => [row.label, row.text, row.value]), [["Search", "1,200", 1200], ["Not set", "9", 9], ["Direct", "2", 2], ["Email", "Unknown", null]]);
  assert.equal(numbersParts("paid", { result: { values: [{ paid: true, value: 1 }] } }, {})[0].label, "Yes");
  assert.equal(numbersParts("channel", { result: {} }, {}), null, "an answer without rows isn't an empty one");
});

test("the days a person picks: both, in order, over, and a year at most", () => {
  const at = (from, to) => numbersDates(from, to, "2026-12-16");
  assert.deepEqual(at("2026-11-03", "2026-11-20"), { window: "2026-11-03..2026-11-20", problem: "" });
  assert.deepEqual(at("2026-11-03", ""), { window: null, problem: "" });
  assert.match(at("2026-11-20", "2026-11-03").problem, /after the last/);
  assert.match(at("2026-11-20", "2026-12-16").problem, /Today/);
  assert.match(at("2025-01-01", "2026-12-01").problem, /year or less/);
  assert.equal(at("2026-02-30x", "2026-12-01").window, null);
});

test("a number's page splits it, keeps each period's split apart, and asks again after a failure", async () => {
  let broken = true;
  const held = { ...semantics(metric("leads", "order", { dimensions: ["channel", "plan"], objects: ["order"] })) };
  held.result.objects = [{ key: "order", plural: "Orders", ...bound("channel", "plan") }];
  const { store, named } = rig({ inspect_warehouse: held, get_glossary_questions: { questions: [] }, query_metric: (args) => {
    if (!args.by) return counted(args);
    if (args.by[0] === "plan" && broken) throw new Error("no plans today");
    return { result: { values: [{ [args.by[0]]: "Walk-in", value: 40 }, { [args.by[0]]: "Website", value: 250 }], truncated: args.by[0] === "plan" } };
  } });
  await store.load("larkfield"); await store.loadValues("larkfield");
  const page = drawn((react) => numbersScreens(react, store, {}).NumbersSection, { businessId: "larkfield", place: { section: "numbers", number: "leads" }, open() {}, onDraft() {} });
  await page.text(); await settle();
  assert.match(await page.text(), /Website \| 250 \| Walk-in \| 40/);
  const leads = store.stateOf("larkfield").model.metrics[0];
  await store.split("larkfield", leads, "channel");
  assert.equal(named("query_metric").filter((args) => args.by).length, 1, "a split already read isn't asked for again");
  await store.split("larkfield", leads, "plan");
  assert.equal(store.splitOf("larkfield", leads, "plan").problem, "no plans today");
  broken = false; await store.split("larkfield", leads, "plan", { force: true });
  assert.equal(store.splitOf("larkfield", leads, "plan").cut, true);
  store.stateOf("larkfield").window = "previous_month";
  assert.equal(store.splitOf("larkfield", leads, "channel"), null);
});

const order = { key: "order", label: "Order", plural: "Orders", key_field: "order_id", time_field: "order_date", ...bound("order_id", "order_date", "net_revenue"),
  fields: [["order_id", "STRING"], ["order_date", "DATE"], ["customer_id", "STRING"], ["net_revenue", "NUMERIC"], ["quantity", "INT64"], ["channel", "STRING"], ["is_wholesale", "BOOL"]].map(([name, type]) => ({ name, type })) };

test("a record reads the way people say it, and what it doesn't say is left out", () => {
  const row = { order_id: "1042", order_date: "2026-12-14", customer_id: "c9", net_revenue: "1280.5", quantity: 0, channel: "Website", discounts: "5.00", is_wholesale: true, currency: "cad" };
  assert.deepEqual(recordLine(row, order), { key: "1042", title: "Order 1042", subtitle: "Dec 14, 2026 · Website · Wholesale", meta: "1,280.50 CAD" });
  assert.equal(recordLine({ name: "Maple Street", order_id: 7 }, order).title, "Maple Street");
  assert.equal(recordLine({ order_id: "8", net_revenue: 0 }, order).meta, "$0.00", "nothing charged is a real zero");
  assert.equal(recordLine({ order_id: "8" }, order).meta, "", "an amount the row doesn't give isn't one");
  assert.deepEqual(recordLine({ channel: "Email" }, { ...order, key_field: null }), { key: null, title: "Order", subtitle: "Email", meta: "" });
  assert.deepEqual(recordFacts({ order_id: "8", quantity: 0, channel: null, note: "Gift" }, order).map((fact) => [fact.label, fact.text]), [["Order ID", "8"], ["Quantity", "0"], ["Note", "Gift"]]);
  const beside = [{ direction: "to", rows: [{ customer_id: "c9" }] }];
  assert.deepEqual(recordFacts(row, order, beside).map((fact) => fact.label), ["Order ID", "Order date", "Net revenue", "Quantity", "Channel", "Wholesale", "Discounts"], "neither the currency nor the id of the customer shown beside it");
  assert.ok(recordFacts(row, order, []).some((fact) => fact.text === "c9"), "an id nothing explains stays");
  assert.equal(recordText("order_id", 10442, { type: "INT64" }), "10442", "an id is never given commas");
  assert.equal(recordText("amount", "12", { type: "NUMERIC", currency: "points" }), "$12.00");
  assert.equal(recordText("refunds", -4.5), "-$4.50");
});

test("a number opens only things whose table is known, and counts rows only when it's counted straight from them", () => {
  assert.deepEqual(numbersThings({ objects: ["order", "ghost", "lead"] }, [order, { key: "ghost", plural: "Ghosts", binding: null }]).map((thing) => thing.key), ["order"]);
  assert.equal(numbersCounts(metric("orders"), "order"), true);
  assert.equal(numbersCounts(metric("orders"), "customer"), false);
  assert.equal(numbersCounts(metric("rate", "order", { type: "ratio" }), "order"), false);
});

function opened(over = {}, records = true) {
  const model = semantics(metric("orders"), metric("rate", "order", { type: "ratio" })); model.result.objects = [order, { key: "customer", label: "Customer", plural: "Customers", key_field: "customer_id", time_field: "first_order_date", ...bound("customer_id"), fields: [{ name: "name", type: "STRING" }] }];
  const own = rig({ get_glossary_questions: { questions: [] }, query_metric: counted, inspect_warehouse: (args) => args.operation === "semantics" ? model : (over[args.operation] ?? (() => ({ result: { rows: [] } })))(args) });
  const went = [], screen = numbersScreens, at = (place) => drawn((react) => screen(react, own.store, { permissions: { view: true, records } }).NumbersSection, { businessId: "larkfield", place: { section: "numbers", ...place }, open: (next) => went.push(next), onDraft() {} });
  return { ...own, went, at, asked: (operation) => own.named("inspect_warehouse").filter((args) => args.operation === operation), ready: async () => { await own.store.load("larkfield"); await own.store.loadValues("larkfield"); } };
}

test("the rows behind a number are the ones it counts, over the days its figure covers", async () => {
  const b4 = opened({ object_rows: () => ({ result: { rows: [{ order_id: "1042", order_date: "2026-12-14", net_revenue: 80 }], truncated: false } }) });
  await b4.ready();
  assert.match(await b4.at({ number: "orders" }).text(), /Counted from.*Orders/);
  const list = b4.at({ number: "orders", records: "order" });
  await list.text(); await settle();
  assert.match(await list.text(), /1 order counted in Orders, Nov 15 to Dec 14\..*Order 1042 \| \$80\.00 \| Dec 14, 2026/);
  assert.deepEqual(b4.asked("object_rows"), [{ businessId: "larkfield", operation: "object_rows", object: "order", window: "2026-11-15..2026-12-14", limit: 50, definitionKey: "orders" }]);
  const worked = b4.at({ number: "rate", records: "order" });
  await worked.text(); await settle();
  assert.match(await worked.text(), /by order date, Nov 15 to Dec 14\. Rate is worked out from other numbers, so it may not use every one/);
  assert.equal("definitionKey" in b4.asked("object_rows")[1], false);
});

test("a full list says it's the newest, an empty one says so, and a refused one can be tried again", async () => {
  let rows = () => { throw new Error("The warehouse is busy."); };
  const b4 = opened({ object_rows: () => rows() });
  await b4.ready();
  const list = b4.at({ number: "orders", records: "order" });
  await list.text(); await settle();
  assert.match(await list.text(), /The warehouse is busy/);
  rows = () => ({ result: {} }); await list.click("Retry"); await settle();
  assert.match(await list.text(), /can't read/, "an answer without rows isn't an empty list");
  rows = () => ({ result: { rows: Array.from({ length: 50 }, (_, i) => ({ order_id: String(i) })), truncated: false } }); await list.click("Retry"); await settle();
  assert.match(await list.text(), /The newest 50 orders counted/);
  rows = () => ({ result: { rows: [], truncated: false } });
  await b4.store.records("larkfield", "order", "2026-11-15..2026-12-14", "orders", { force: true });
  assert.match(await list.text(), /No orders in this period/);
});

test("a record opens with what it belongs to, and each step back is one step", async () => {
  const b4 = opened({ object_record: ({ recordKey }) => ({ result: recordKey === "gone" ? { record: null, linked: [] } : { record: { order_id: "1042", net_revenue: 80 }, linked: [{ direction: "to", label: "placed by", object: "customer", rows: [{ customer_id: "c9", name: "Maple Street" }] }, { direction: "from", label: "of", object: "unheard_of", rows: [{ id: 1 }] }] } }) });
  await b4.ready();
  const one = b4.at({ number: "orders", records: "order", record: "1042" });
  await one.text(); await settle();
  assert.match(await one.text(), /Net revenue \| \$80\.00.*Customer \| Maple Street/);
  const gone = b4.at({ number: "orders", records: "order", record: "gone" });
  await gone.text(); await settle();
  assert.match(await gone.text(), /isn't here any more/);
  const { backOf, titleOf } = numbersScreens({ createElement() {}, createContext: () => null }, b4.store, { permissions: { view: true, records: true } });
  assert.deepEqual(backOf("larkfield", { number: "orders", records: "order", record: "1042" }), { label: "Orders", to: { number: "orders", records: "order" } });
  assert.deepEqual(backOf("larkfield", { number: "orders", records: "order" }), { label: "Orders", to: { number: "orders" } });
  assert.deepEqual(backOf("larkfield", { number: "orders" }), { label: "Numbers", to: { section: "numbers" } });
  const customer = { number: "orders", records: "customer", record: "c9", via: [{ records: "order", record: "1042" }] };
  assert.deepEqual(backOf("larkfield", customer), { label: "Order 1042", to: { number: "orders", records: "order", record: "1042", via: [] } }, "a customer opened from an order goes back to that order");
  assert.equal(titleOf("larkfield", { number: "orders", records: "order", record: "1042" }), "Order 1042");
  assert.equal(titleOf("larkfield", { number: "orders", records: "order", record: "unread" }), "Order");
});

test("someone who can't see single records reads the number and never asks for its rows", async () => {
  const b4 = opened({}, false);
  await b4.ready();
  assert.match(await b4.at({ number: "orders" }).text(), /Counted from \| Orders/, "it still says what it counts");
  assert.ok(!(await b4.at({ number: "orders" }).text()).includes("See the orders"));
  const list = b4.at({ number: "orders", records: "order" });
  assert.match(await list.text(), /290/, "a link to the rows opens the number instead");
  assert.equal(b4.asked("object_rows").length, 0);
});

const kept = (result, refreshing) => ({ ...result, stored: { computedAt: "2026-12-14T09:00:00Z", refreshing } });
test("an answer Black 4 is still counting again shows at once, then gives way to the newer one", async () => {
  let turn = 0; const seen = [];
  const { store, named } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: { questions: [] },
    query_metric: (args) => kept(args.window === "last_30_days" ? answer({ a: turn ? 31 : 12 }) : counted(args), !turn) },
  { wait: async () => { const a = store.stateOf("larkfield").values.get("last_30_days").get("a"); seen.push([a.value, a.again]); turn += 1; } });
  await store.open("larkfield");
  const a = store.stateOf("larkfield").values.get("last_30_days").get("a");
  assert.deepEqual(seen, [[12, true]], "the last answer is on screen while the newer one is counted");
  assert.deepEqual([a.value, a.again, a.before], [31, false, 240]);
  assert.equal(named("query_metric").length, 6, "asked once more, for the figure and its days");
});

test("Black 4 is asked again only a few times, and a failed try keeps the figure", async () => {
  let waits = 0;
  const { store, named } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: { questions: [] },
    query_metric: (args) => { if (waits === 1) throw new Error("gone"); return kept(args.window === "last_30_days" ? answer({ a: 12 }) : counted(args), true); } }, { wait: async () => { waits += 1; } });
  await store.open("larkfield");
  const a = store.stateOf("larkfield").values.get("last_30_days").get("a");
  assert.deepEqual([a.value, a.problem, a.again], [12, undefined, false]);
  assert.equal(waits, 5); assert.ok(named("query_metric").length <= 18);
  const split = rig({ query_metric: () => kept({ result: { values: [{ channel: "Walk-in", value: 4 }], truncated: false } }, true) }, { wait: async () => { waits += 1; } });
  waits = 0; await split.store.split("larkfield", metric("a"), "channel");
  assert.deepEqual([split.store.splitOf("larkfield", metric("a"), "channel").rows[0].value, split.named("query_metric").length], [4, 6]);
});

test("numbers left open are read again once they're old, and the old figure stays until then", async () => {
  let at = 0, value = 12, offline = false, hold = null;
  const { store, named } = rig({ inspect_warehouse: () => { if (offline) throw new Error("offline"); return semantics(metric("a")); }, get_glossary_questions: { questions: [] },
    query_metric: async (args) => { await hold; return args.window === "last_30_days" ? answer({ a: value }) : counted(args); } }, { now: () => at });
  const shown = () => store.stateOf("larkfield").values.get("last_30_days").get("a"), asked = () => named("query_metric").length;
  await store.open("larkfield"); const first = asked();
  at += 29 * 60_000; await store.open("larkfield");
  assert.equal(asked(), first, "looking again soon after asks for nothing");
  value = 31; at += 2 * 60_000; let release; hold = new Promise((done) => { release = done; });
  const again = store.open("larkfield"); await settle();
  assert.deepEqual([shown().value, shown().reading], [12, undefined]);
  release(); await again;
  assert.equal(shown().value, 31);
  offline = true; at += 31 * 60_000; await store.open("larkfield");
  assert.deepEqual([shown().value, !!store.stateOf("larkfield").error], [31, true], "a failed read says so and keeps what was known");
  offline = false; await store.open("larkfield"); assert.ok(store.stateOf("larkfield").error, "not asked again straight away");
  at += 61_000; value = 40; await store.open("larkfield");
  assert.deepEqual([shown().value, store.stateOf("larkfield").error], [40, null]);
});

// Four numbers from each of three things: three reads for the values, then each one's change and days.
const many = () => semantics(...["order", "lead", "visit"].flatMap((thing) => [1, 2, 3, 4].map((n) => metric(`${thing}_${n}`, thing))));
const figures = (args, value = 5) => { const keys = [args.name, ...(args.also ?? [])], row = Object.fromEntries(keys.map((key) => [key, value]));
  return answer(args.grain === "day" ? { period: "2026-12-14", ...row } : row); };
const busyError = () => Object.assign(new Error("Black 4 answered HTTP 429: {\"error\":\"too_many_requests\"}."), { code: "http", status: 429 });
const read30 = (store) => store.stateOf("larkfield").values.get("last_30_days");

test("a busy Black 4 is asked again shortly, never once for every number, and once more when it has had a minute", async () => {
  let at = 0, busy = true;
  const { store, named } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (busy) throw busyError(); return figures(args); } }, { now: () => at, wait: async () => {} });
  await store.open("larkfield");
  assert.equal(named("query_metric").length, 9, "three reads, three tries each");
  assert.deepEqual([...new Set([...read30(store).values()].map((held) => held.problem))], ["Black 4 is busy right now."]);
  at += 30_000; await store.open("larkfield"); assert.equal(named("query_metric").length, 9, "not straight away");
  busy = false; at += 31_000; await store.open("larkfield");
  assert.ok([...read30(store).values()].every((held) => held.value === 5 && !held.problem && held.shaped));
  const settled = named("query_metric").length; at += 61_000; await store.open("larkfield");
  assert.equal(named("query_metric").length, settled, "nothing is left to ask for");
});

test("a moment's refusal is never seen", async () => {
  let refused = 0;
  const { store } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (args.name === "lead_1" && refused < 2) { refused += 1; throw busyError(); } return figures(args); } }, { wait: async () => {} });
  await store.open("larkfield");
  assert.equal(refused, 2); assert.ok([...read30(store).values()].every((held) => held.value === 5));
});

test("changing the period quickly never asks for too much at once, and only finishes the one on screen", async () => {
  let live = 0, most = 0;
  const { store, named } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] }, query_metric: async (args) => { live += 1; most = Math.max(most, live); await new Promise((done) => setTimeout(done, 2)); live -= 1; return figures(args); } });
  const s = store.stateOf("larkfield"); await store.load("larkfield"); const runs = [store.loadValues("larkfield")];
  for (const window of ["last_7_days", "last_90_days", "previous_month", "year_to_date", "last_7_days", "last_90_days"]) runs.push(store.setWindow("larkfield", window));
  await Promise.all(runs);
  assert.ok(most <= 8, `${most} at once`);
  assert.ok([...s.values.get("last_90_days").values()].every((held) => held.value === 5 && held.shaped), "the last one picked is complete");
  const asked = named("query_metric"), days = asked.filter((args) => args.grain === "day").length;
  assert.equal(days, 3, "periods left behind aren't read to the end: only the last one gets its days");
  await store.setWindow("larkfield", "last_30_days");
  assert.ok([...read30(store).values()].every((held) => held.value === 5 && held.shaped), "coming back finishes it");
});

test("one read that never answers holds back only its own numbers", async () => {
  const { store } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] }, query_metric: (args) => (args.name === "lead_1" ? new Promise(() => {}) : figures(args)) });
  await store.load("larkfield"); void store.loadValues("larkfield"); await settle(); await settle();
  const held = read30(store);
  assert.equal(held.get("lead_1").reading, true);
  for (const key of ["order_1", "visit_4"]) assert.deepEqual([held.get(key).value, held.get(key).shaped], [5, true]);
});

test("trying again asks for what's missing, also what was still being read, and leaves the rest alone", async () => {
  let broken = true, stuck = true; const bad = (args) => [args.name, ...(args.also ?? [])].includes("order_2");
  const { store, named } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] },
    query_metric: (args) => { if (broken && bad(args)) throw new Error("It no longer matches its data."); if (stuck && args.name === "lead_1") return new Promise(() => {}); return figures(args); } });
  await store.load("larkfield"); void store.loadValues("larkfield"); await settle(); await settle();
  assert.equal(read30(store).get("order_2").problem, "It no longer matches its data."); assert.equal(read30(store).get("order_1").value, 5);
  const before = named("query_metric").length; broken = stuck = false;
  await store.loadValues("larkfield", { failed: "all" });
  assert.ok([...read30(store).values()].every((held) => held.value === 5 && held.shaped && !held.problem));
  const asked = named("query_metric").slice(before).flatMap((args) => [args.name, ...(args.also ?? [])]);
  assert.deepEqual([...new Set(asked)].sort(), ["lead_1", "lead_2", "lead_3", "lead_4", "order_2"]);
});

test("a figure stays when reading it again fails for a reason that isn't the number's", async () => {
  let at = 0, error = null;
  const { store } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (error) throw error; return figures(args, at ? 9 : 5); } }, { now: () => at, wait: async () => {} });
  await store.open("larkfield"); at += 31 * 60_000; error = Object.assign(new Error("Could not reach Black 4 (timed out)."), { code: "offline" });
  await store.open("larkfield"); assert.deepEqual([read30(store).get("lead_1").value, read30(store).get("lead_1").problem], [5, undefined]);
  error = null; at += 61_000; await store.open("larkfield"); assert.equal(read30(store).get("lead_1").value, 9);
  error = new Error("It no longer matches its data."); at += 31 * 60_000;
  await store.open("larkfield"); assert.deepEqual([read30(store).get("lead_1").value, read30(store).get("lead_1").problem], [null, "It no longer matches its data."]);
});

test("the list and a number's page say what couldn't be read, and Retry reads it", async () => {
  let broken = true;
  const { store } = rig({ inspect_warehouse: semantics(metric("leads"), metric("orders")), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (broken && [args.name, ...(args.also ?? [])].includes("orders")) throw new Error("It no longer matches its data."); return counted(args); } });
  const at = (place) => drawn((react) => numbersScreens(react, store, { permissions: { view: true } }).NumbersSection, { businessId: "larkfield", place, open() {}, onDraft() {} });
  await store.load("larkfield"); await store.loadValues("larkfield");
  assert.match(await at({ section: "numbers" }).text(), /Black 4 couldn't read one of these numbers\. \| Retry/);
  const page = at({ section: "numbers", number: "orders" });
  assert.match(await page.text(), /It no longer matches its data\. \| Retry/);
  broken = false; await page.click("Retry"); await settle(); await settle();
  assert.match(await page.text(), /290/); assert.doesNotMatch(await at({ section: "numbers" }).text(), /couldn't read|Retry/);
});

test("a change and its days stay when only they can't be read again, and come back soon", async () => {
  let at = 0, busy = false;
  const { store, named } = rig({ inspect_warehouse: semantics(metric("a")), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (busy && args.window !== "last_30_days") throw busyError(); return counted(args); } }, { now: () => at, wait: async () => {} });
  const a = () => read30(store).get("a"), drawnDays = () => a().points.filter((point) => point.value !== null).length;
  await store.open("larkfield"); const before = a().before, days = drawnDays(); assert.ok(before > 0 && days > 0);
  busy = true; at += 31 * 60_000; await store.open("larkfield");
  assert.deepEqual([a().value, a().before, drawnDays(), a().problem], [290, before, days, undefined]);
  busy = false; at += 61_000; await store.open("larkfield"); assert.equal(a().soon, undefined, "asked for again after a minute");
  const settled = named("query_metric").length; at += 61_000; await store.open("larkfield"); assert.equal(named("query_metric").length, settled);
});

test("days that couldn't be read the first time are asked for again soon, and Retry asks for everything missing", async () => {
  let at = 0, busy = true;
  const { store } = rig({ inspect_warehouse: many(), get_glossary_questions: { questions: [] }, query_metric: (args) => { if (busy && (args.grain === "day" || args.name === "visit_1")) throw busyError(); return figures(args); } }, { now: () => at, wait: async () => {} });
  await store.open("larkfield");
  assert.deepEqual([read30(store).get("order_1").value, read30(store).get("order_1").points, read30(store).get("visit_1").problem], [5, [], "Black 4 is busy right now."]);
  busy = false; await store.loadValues("larkfield", { failed: "all" });
  assert.ok([...read30(store).values()].every((held) => held.value === 5 && held.points.some((point) => point.value === 5) && held.soon === undefined));
});

const compared = (key, comparison = {}, over = {}) => metric(key, "order", {
  certification: { certified: false, latestCheck: check({ id: "check-" + key, metricKey: key, ...comparison }) }, ...over,
});

test("Confirm all passes each current match and skips numbers without usable proof", async () => {
  const { store, named } = rig({
    inspect_warehouse: semantics(
      compared("orders"), compared("leads"), metric("unchecked"), compared("stale", { current: false }),
      compared("mismatch", { matched: false }), compared("unknown", { id: null }), compared("blank", { id: " " }),
      compared("wrong", { metricKey: "leads" }), compared("invalid", { current: "false" }),
      compared("disputed", {}, { verified_status: "disputed" }), compared("waiting", {}, { unbound_objects: ["order"] }),
    ),
    get_glossary_questions: { questions: [] },
    confirm_warehouse_definition: {},
  });
  await store.load("larkfield");
  const model = store.stateOf("larkfield").model;
  assert.deepEqual(numbersUnconfirmed(model).numbers.map((m) => m.checkId), ["check-leads", "check-orders"]);
  assert.equal((await store.confirmAll("larkfield", model)).ok, true);
  assert.deepEqual(named("confirm_warehouse_definition"), [
    { businessId: "larkfield", kind: "metric", key: "leads", checkId: "check-leads" },
    { businessId: "larkfield", kind: "metric", key: "orders", checkId: "check-orders" },
  ]);
});

test("confirm all only covers unconfirmed bound things and ready numbers, and confirms them after a check", async () => {
  const model = {
    objects: [
      { key: "order", plural: "Orders", binding: { verified_status: "needs_review" } },
      { key: "customer", plural: "Customers", binding: { verified_status: "business_confirmed" } },
      { key: "refund", plural: "Refunds", binding: { verified_status: "disputed" } },
      { key: "ghost", plural: "Ghosts", binding: null },
    ],
    metrics: [
      compared("leads", {}, { verified_status: "agent_inferred" }),
      metric("unchecked"),
      metric("orders", "order", { verified_status: "business_confirmed" }),
      metric("margin", "order", { verified_status: "disputed" }),
      metric("later", "ghost", { unbound_objects: ["ghost"], verified_status: "needs_review" }),
    ],
  };
  const pending = numbersUnconfirmed(model);
  assert.deepEqual(pending.things.map((thing) => thing.key), ["order"]);
  assert.deepEqual(pending.numbers.map((item) => item.key), ["leads"]);
  assert.equal(numbersUnconfirmedLabel(pending), "1 thing and 1 number");
  assert.equal(numbersUnconfirmedLabel({ things: [], numbers: [metric("a"), metric("b")] }), "2 numbers");
  assert.equal(numbersUnconfirmedLabel({ things: [], numbers: [] }), "");

  let confirmed = false;
  const { store, named } = rig({
    inspect_warehouse: () => ({
      result: {
        objects: model.objects.map((o) => (confirmed && o.key === "order" ? { ...o, binding: { verified_status: "business_confirmed" } } : o)),
        metrics: model.metrics.map((m) => (confirmed && m.key === "leads" ? { ...m, verified_status: "business_confirmed" } : m)),
      },
    }),
    get_glossary_questions: { questions: [] },
    query_metric: counted,
    confirm_warehouse_definition: () => { confirmed = true; return {}; },
  });
  await store.load("larkfield"); await store.loadValues("larkfield");

  const viewer = drawn((react) => numbersScreens(react, store, { permissions: { view: true, answer: true, dispute: false } }).NumbersSection, { businessId: "larkfield", place: { section: "numbers" }, open() {}, onDraft() {} });
  assert.doesNotMatch(await viewer.text(), /Confirm all/);

  const admin = drawn((react) => numbersScreens(react, store, { permissions: { view: true, answer: true, dispute: true } }).NumbersSection, { businessId: "larkfield", place: { section: "numbers" }, open() {}, onDraft() {} });
  assert.match(await admin.text(), /Confirm all eligible · 1 thing and 1 number/);
  await admin.click("Confirm all eligible · 1 thing and 1 number");
  assert.match(await admin.text(), /Confirm 1 thing and 1 number as right for this business\?/);
  assert.match(await admin.text(), /Things: Orders\./);
  assert.match(await admin.text(), /Numbers: Leads\./);
  assert.match(await admin.text(), /Only numbers with a current match/);
  assert.equal(named("confirm_warehouse_definition").length, 0, "nothing is confirmed until the person confirms");
  await admin.click("Confirm 1 thing and 1 number");
  await settle();
  assert.deepEqual(named("confirm_warehouse_definition"), [
    { businessId: "larkfield", kind: "binding", key: "order" },
    { businessId: "larkfield", kind: "metric", key: "leads", checkId: "check-leads" },
  ]);
  const after = await admin.text();
  assert.match(after, /Confirmed 1 thing and 1 number/);
  assert.doesNotMatch(after, /Confirm all/);
});

test("confirm all stops on an error, reloads what was confirmed, and reports how far it got", async () => {
  let count = 0;
  const { store, named } = rig({
    inspect_warehouse: () => ({
      result: {
        objects: [{ key: "order", plural: "Orders", binding: { verified_status: count > 0 ? "business_confirmed" : "needs_review" } }],
        metrics: [compared("leads")],
      },
    }),
    get_glossary_questions: { questions: [] },
    confirm_warehouse_definition: (args) => {
      if (args.kind === "metric") throw new Error("Black 4 is busy right now.");
      count += 1;
      return {};
    },
  });
  await store.load("larkfield");
  const res = await store.confirmAll("larkfield", store.stateOf("larkfield").model);
  assert.equal(res.ok, false);
  assert.match(store.stateOf("larkfield").notice.text, /Confirmed 1 of 2 before an error: Black 4 is busy right now\./);
  assert.equal(store.stateOf("larkfield").model.objects[0].binding.verified_status, "business_confirmed", "reloaded so the confirmed binding reflects server state");
  assert.equal(named("inspect_warehouse").length, 3);
  assert.equal(named("confirm_warehouse_definition").length, 2, "never retry a failed metric without proof");
});

test("Confirm all refuses a changed batch or an unavailable refresh before writing", async () => {
  for (const current of [
    semantics(compared("orders"), compared("extra")),
    semantics(compared("replacement")),
    semantics(compared("orders", {}, { description: "Changed definition" })),
    semantics(compared("orders", {}, { verified_status: "disputed" })),
    semantics(compared("orders", { id: "different-proof" })),
    semantics(compared("orders", { matched: false })),
    semantics(compared("orders", { current: false })),
    semantics(metric("orders")),
    null,
  ]) {
    let response = semantics(compared("orders"));
    const { store, named } = rig({
      inspect_warehouse: () => response,
      get_glossary_questions: { questions: [] },
    });
    await store.load("larkfield");
    const displayed = store.stateOf("larkfield").model;
    response = current;
    assert.equal((await store.confirmAll("larkfield", displayed)).ok, false);
    assert.equal(named("confirm_warehouse_definition").length, 0);
  }
});

test("A refreshed list invalidates the old prompt even with identical proof", async () => {
  const { store, named } = rig({
    inspect_warehouse: () => semantics(compared("orders")),
    get_glossary_questions: { questions: [] },
  });
  await store.load("larkfield");
  const displayed = store.stateOf("larkfield").model;
  await store.load("larkfield", { force: true });
  assert.equal((await store.confirmAll("larkfield", displayed)).ok, false);
  assert.equal(named("confirm_warehouse_definition").length, 0);
});

test("A lost comparison stops the entire batch before even a binding can be written", async () => {
  const current = semantics(compared("orders"));
  current.result.objects[0].binding = { verified_status: "needs_review" };
  let reads = 0;
  const { store, named } = rig({
    inspect_warehouse: () => {
      if (++reads === 2) current.result.metrics[0].certification.latestCheck.current = false;
      return current;
    },
    get_glossary_questions: { questions: [] },
  });
  await store.load("larkfield");
  assert.equal((await store.confirmAll("larkfield", store.stateOf("larkfield").model)).ok, false);
  assert.equal(named("confirm_warehouse_definition").length, 0);
});
