// Reports in Core: what jobs tell a customer, apart from the Reviews they decide.
// Fake MCP answers; fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin } from "./fakes.mjs";

const { coreReportsData, coreReportsShown, coreReportIsNew } = await freshPlugin();

const tool = (data) => ({ structuredContent: { data }, content: [{ type: "text", text: JSON.stringify({ data }) }] });
const refusal = (message) => ({ isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "action_not_permitted", message } }) }] });
const report = (id, extra = {}) => ({ id, title: id, kind: "report", updatedAt: "2026-12-13T10:00:00Z", read: false, done: false, job: { id: "sw_1", name: "Weekly sales" }, ...extra });

function fake({ me = {}, all = {}, refuse = false } = {}) {
  const calls = [];
  const call = async (name, args) => {
    calls.push({ name, args });
    if (name === "list_businesses") return tool({ businesses: [{ businessId: "business-crumb", name: "Crumb" }, { businessId: "business-loaf", name: "Loaf" }] });
    if (name === "list_reviews") return tool({ reviews: (args.to === "me" ? me : all)[args.businessId] ?? [] });
    if (name === "mark_report") return refuse ? refusal("This account cannot do that for this business.") : tool({ reviewId: args.reviewId, version: 1, read: true, done: args.as === "done" });
    throw new Error(`unexpected ${name}`);
  };
  return { call, calls };
}

test("Reports reads each business's reports, yours by default and everyone's apart, newest first", async () => {
  const { call, calls } = fake({
    me: { "business-crumb": [report("mine", { updatedAt: "2026-12-12T10:00:00Z" })], "business-loaf": [report("loaf-mine")] },
    // An older Platform Control ignores kind: a review that slips in never shows here.
    all: { "business-crumb": [report("mine"), report("theirs"), { id: "a-change", kind: "review" }] },
  });
  const store = coreReportsData(call);
  await store.load("me");
  await store.load("all");
  assert.deepEqual(calls.filter((c) => c.name === "list_reviews").map((c) => c.args), [
    { businessId: "business-crumb", kind: "report", limit: 30, to: "me" },
    { businessId: "business-loaf", kind: "report", limit: 30, to: "me" },
    { businessId: "business-crumb", kind: "report", limit: 30 },
    { businessId: "business-loaf", kind: "report", limit: 30 },
  ]);
  assert.equal(calls.filter((c) => c.name === "list_businesses").length, 1, "the businesses are read once");
  const mine = coreReportsShown(store.state("me").lists);
  assert.deepEqual(mine.map((r) => [r.id, r.businessName]), [["loaf-mine", "Loaf"], ["mine", "Crumb"]]);
  assert.deepEqual(coreReportsShown(store.state("all").lists).map((r) => r.id), ["mine", "theirs"]);
  assert.equal(store.unread(), 2, "the badge counts your new reports");
});

test("Done takes a report off your list at once, and comes back when Black 4 refuses", async () => {
  const ok = fake({ me: { "business-crumb": [report("weekly")] } });
  const store = coreReportsData(ok.call);
  await store.load("me");
  await store.mark("business-crumb", "weekly", "done");
  assert.deepEqual(ok.calls.at(-1), { name: "mark_report", args: { businessId: "business-crumb", reviewId: "weekly", as: "done" } });
  assert.deepEqual(coreReportsShown(store.state("me").lists), [], "Done hides it");
  assert.equal(coreReportsShown(store.state("me").lists, { showDone: true }).length, 1, "Show done brings it back");
  assert.equal(store.unread(), 0);

  const no = fake({ me: { "business-crumb": [report("weekly")] }, refuse: true });
  const refused = coreReportsData(no.call);
  await refused.load("me");
  await assert.rejects(refused.mark("business-crumb", "weekly", "done"));
  assert.equal(coreReportsShown(refused.state("me").lists).length, 1, "a refused Done puts it back");
  assert.equal(refused.unread(), 1);
});

test("New means not read and not Done by you", () => {
  assert.equal(coreReportIsNew(report("a")), true);
  assert.equal(coreReportIsNew(report("a", { read: true })), false);
  assert.equal(coreReportIsNew(report("a", { done: true })), false);
  assert.equal(coreReportIsNew(report("a", { voided: true })), false);
});
