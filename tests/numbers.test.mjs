// Data, Numbers: what each number means and its value, the business's answers, and disputing one.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { settle } from "./fakes.mjs";
import { numbersPermissions, numbersSplit, numbersReads, numbersFrom, numbersText, numbersStanding, numbersMatch, numbersList, numbersWho, numbersRange, numbersProof, numbersPeriod, numbersMonths, numbersTyped, numbersBefore, numbersDaily, numbersChange, numbersComplete, numbersShort, numbersSplits, numbersParts, numbersDates } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "numbers-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { numbersStore, numbersScreens };`);
const { numbersStore, numbersScreens } = await import(pathToFileURL(copy));

const metric = (key, object = "order", over = {}) => ({ key, label: key, object, objects: [object], description: `${key} counted`, type: "simple", unit: "", format: "number", unbound_objects: [], unmapped_fields: [], verified_status: "needs_review", ...over });
const semantics = (...metrics) => ({ result: { objects: [{ key: "order", plural: "Orders" }], metrics } });
const answer = (values, over = {}) => ({ result: { value: Object.values(values)[0], values: [values], window: { start: "2026-11-15", end: "2026-12-14" }, datasets: [], ...over } });
function rig(answers) {
  const calls = [];
  const store = numbersStore(async (name, args) => { calls.push([name, args]); const held = answers[name]; return typeof held === "function" ? held(args) : held; });
  return { store, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}

test("reading, answering and disputing each follow their own permission", () => {
  const may = (permissions) => numbersPermissions({ kind: "customer", businesses: [{ businessId: "larkfield", permissions }] }, "larkfield");
  assert.deepEqual(may(["data:view"]), { view: true, answer: false, dispute: false });
  assert.deepEqual(may(["data:view", "work:request"]), { view: true, answer: true, dispute: false });
  assert.deepEqual(may(["work:request", "connections:manage"]), { view: false, answer: false, dispute: false });
  assert.deepEqual(numbersPermissions({ kind: "customer", businesses: [{ businessId: "other", admin: true }] }, "larkfield"), { view: false, answer: false, dispute: false });
  assert.deepEqual(numbersPermissions({ kind: "staff" }, "larkfield"), { view: true, answer: true, dispute: true });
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
  for (const [over, permissions] of [[{ verified_status: "business_confirmed" }], [{ verified_status: "disputed" }], [{}, { view: true, answer: true, dispute: false }]]) assert.doesNotMatch(await detail(over, permissions).text(), /Yes, we count it this way/);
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
