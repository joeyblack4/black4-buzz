// Reviews' Decided and Shelved lists: what became of each decision, the day
// it falls under, pages that follow on, and the lists on the page and in the
// side panel. Fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";

const { reviewPast, reviewPastState, reviewPastDay, reviewPastEntry, reviewPastScreens, APP_ONLY_TOOLS, buzzUi } = await freshPlugin();
const BUSINESS = "business-crumb";
const answer = (data) => ({ structuredContent: { data }, content: [{ type: "text", text: JSON.stringify({ data }) }] });
const decision = (n, extra = {}) => ({ id: `dec_${n}`, assetId: `rv_${n}`, itemKey: "hero", version: 1, title: `Change ${n}`, reviewTitle: "Spring menu", workType: "storefront_content",
  verdict: "approved", feedback: null, reviewer: "Sam Rivera", decidedAt: "2026-12-15T12:00:00.000Z", status: "completed", outcome: "went_live", note: null, evidence: [], completedAt: null,
  waitingOn: null, withdrawn: false, superseded: false, test: false, ...extra });
const shelved = (n, extra = {}) => ({ assetId: `rv_s${n}`, title: `Idea ${n}`, version: 1, takeaway: null, items: 1, job: null, shelved: { at: "2026-12-01T12:00:00.000Z", by: "Sam Rivera", note: null }, ...extra });

test("agents never reach either list: they belong to the person's own screen", () => {
  for (const name of ["review_decision_history", "shelved_reviews"]) assert.ok(APP_ONLY_TOOLS.includes(name), name);
});

test("each decision says what became of it, and only good news is green", () => {
  const said = (extra) => { const { tone, label } = reviewPastState(decision(1, extra)); return `${tone}: ${label}`; };
  assert.equal(said({}), "good: Live");
  assert.equal(said({ outcome: null }), "good: Done");
  assert.equal(said({ outcome: "did_not_go_live" }), "off: Done, not live");
  assert.equal(said({ status: "blocked", outcome: null }), "attention: Couldn't finish");
  assert.equal(said({ status: "in_progress", outcome: null, changeState: "unsure" }), "attention: We're not sure it went out");
  assert.equal(said({ status: "blocked", outcome: null, changeState: "unsure" }), "attention: We're not sure it went out");
  assert.equal(said({ status: "in_progress", outcome: null, changeState: "failed" }), "attention: Couldn't finish");
  assert.equal(said({ status: "in_progress", outcome: null, changeState: "done" }), "good: Done");
  assert.equal(said({ status: "completed", outcome: "went_live", changeState: "done" }), "good: Live");
  assert.equal(said({ status: "completed", outcome: "did_not_go_live", changeState: "done", resultText: "Confirmed live in Shopify." }), "good: Done", "early did_not_go_live corrected to done never shows Done, not live");
  assert.equal(said({ status: "pending", outcome: null, changeState: "doing" }), "moving: Being done");
  assert.equal(said({ status: "pending", outcome: null, changeState: "waiting", hasNewerVersion: true }), "ready: New version came");
  assert.equal(said({ status: "not_applicable", outcome: null, changeState: "waiting" }), "good: Approved");
  // No local attempt inference when changeState is absent or disagrees.
  assert.equal(said({ status: "in_progress", outcome: null, attempt: "uncertain" }), "moving: Being done");
  assert.equal(said({ status: "in_progress", outcome: null }), "moving: Being done");
  assert.equal(said({ status: "pending", outcome: null }), "moving: Approved, not started");
  assert.equal(said({ status: "pending", outcome: null, superseded: true }), "ready: New version came", "it will never run");
  assert.equal(said({ superseded: true }), "good: Live", "a later version doesn't take back what went live");
  assert.equal(said({ verdict: "changes_requested", status: "pending", outcome: null }), "moving: Changes asked");
  assert.equal(said({ verdict: "changes_requested", status: "pending", outcome: null, superseded: true }), "ready: New version came");
  assert.equal(said({ verdict: "rejected", status: "not_applicable", outcome: null }), "off: Rejected");
  assert.equal(said({ withdrawn: true }), "off: Withdrawn");
});

test("decisions fall under the day a person would name", () => {
  const now = new Date(2026, 11, 16, 9).getTime();
  const at = (...parts) => reviewPastDay(new Date(...parts).toISOString(), now);
  assert.equal(at(2026, 11, 16, 0, 5), "Today");
  assert.equal(at(2026, 11, 15, 23, 59), "Yesterday");
  assert.equal(at(2026, 11, 10, 12), "Last 7 days");
  assert.match(at(2026, 10, 3), /November/); assert.doesNotMatch(at(2026, 10, 3), /2026/);
  assert.match(at(2025, 10, 3), /2025/, "another year says so");
  assert.equal(reviewPastDay("nonsense", now), "Earlier");
});

test("a row says what the person said, else who it waits on, else which work it was", () => {
  const line = (extra) => reviewPastEntry("decided", BUSINESS, decision(1, extra)).line;
  assert.match(line({ verdict: "rejected", feedback: "Too busy for a phone screen" }), /“Too busy for a phone screen”/);
  assert.match(line({ verdict: "changes_requested", feedback: "Too long for a phone. Drop the second photo." }), /“Too long for a phone\. Drop the second photo\.”/, "the whole of it, not its first sentence");
  assert.match(line({ status: "blocked", waitingOn: "Menu agent" }), /Waiting on Menu agent/);
  assert.match(line({ changeState: "done", resultText: "Shopify confirmed this change." }), /Shopify confirmed this change\./);
  assert.match(line({ changeState: "unsure", feedback: "Looks good", resultText: "We don't know if this went through. Check Shopify before anyone sends it again." }),
    /We don't know if this went through\. Check Shopify before anyone sends it again\. · “Looks good”/,
    "unsure/failed resultText stays visible even when the approver added a note");
  assert.match(line({}), /Spring menu/);
  assert.match(reviewPastEntry("shelved", BUSINESS, shelved(1, { shelved: { at: "2026-12-01T12:00:00.000Z", by: "Sam Rivera", note: "Wait for the budget" } })).line, /“Wait for the budget”/);
  assert.match(reviewPastEntry("shelved", BUSINESS, shelved(1)).line, /Set aside by Sam Rivera/);
});

test("pages follow on without repeating, a change reads again, and signing out forgets everything", async () => {
  const asked = [];
  let pages = [{ decisions: [decision(1), decision(2)], next: { before: "2026-12-15T12:00:00.000Z", beforeId: "dec_2" } }, { decisions: [decision(2), decision(3)], next: null }];
  const past = reviewPast(async (name, args) => { asked.push({ name, args }); return answer(args.cursor ? pages[1] : pages[0]); });
  const scope = { businessId: BUSINESS, verdict: "", period: "30", search: "" };
  await past.read("decided", scope);
  assert.deepEqual(asked[0], { name: "review_decision_history", args: { businessId: BUSINESS, period: "30" } });
  await past.read("decided", scope, { more: true });
  assert.deepEqual(asked[1].args.cursor, { before: "2026-12-15T12:00:00.000Z", beforeId: "dec_2" });
  assert.deepEqual(past.state("decided", scope).entries.map((entry) => entry.id), ["dec_1", "dec_2", "dec_3"]);
  await past.read("decided", scope, { more: true });
  assert.equal(asked.length, 2, "nothing after the last page");
  assert.equal(past.state("decided", { ...scope, verdict: "rejected" }).loaded, false, "another filter is another list");

  // Signed out while an answer is on its way: it goes nowhere.
  let release;
  pages = [new Promise((resolve) => { release = resolve; })];
  const late = reviewPast(async () => answer(await pages[0]));
  const reading = late.read("decided", scope);
  late.reset();
  release({ decisions: [decision(9)], next: null });
  await reading;
  assert.deepEqual(late.state("decided", scope).entries, []);
});

test("a decision saved while the list is loading is read for, and a failed page keeps the ones shown", async () => {
  const scope = { businessId: BUSINESS, search: "" };
  let reads = 0, hold;
  const past = reviewPast(async (name, args) => {
    reads += 1;
    if (args.cursor) throw new Error("offline");
    if (reads === 1) await new Promise((resolve) => { hold = resolve; });
    return answer({ decisions: Array.from({ length: reads }, (_, n) => decision(n)), next: { before: "2026-12-15T12:00:00.000Z", beforeId: "x" } });
  });
  const first = past.read("decided", scope);
  await settle();
  past.stale();
  hold();
  await first; await settle();
  assert.equal(past.state("decided", scope).entries.length, 2);
  await past.read("decided", scope, { more: true });
  const held = past.state("decided", scope);
  assert.equal(held.entries.length, 2); assert.ok(held.error); assert.ok(held.next, "so it can be tried again");
});

test("an answer without its list is a failure, never an empty list", async () => {
  const past = reviewPast(async () => answer({ ok: true }));
  const scope = { businessId: BUSINESS, search: "" };
  for (const lane of ["decided", "shelved"]) {
    await past.read(lane, scope);
    assert.ok(past.state(lane, scope).error, lane); assert.equal(past.state(lane, scope).loaded, false, lane);
  }
});

test("off the shelf leaves the list at once", async () => {
  const past = reviewPast(async () => answer({ reviews: [shelved(1), shelved(2)], next: null }));
  const scope = { businessId: BUSINESS, search: "" };
  await past.read("shelved", scope);
  past.unshelved("rv_s1");
  assert.deepEqual(past.state("shelved", scope).entries.map((entry) => entry.assetId), ["rv_s2"]);
});

test("an empty list says why, and offers the way out", () => {
  const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat() });
  const React = { createElement: h, Fragment: "fragment", Component: class {}, useState: (v) => [typeof v === "function" ? v() : v, () => {}], useRef: (v) => ({ current: v }), useEffect() {}, useLayoutEffect() {}, useId: () => "id" };
  const ui = buzzUi(React);
  const { PastList } = reviewPastScreens(React, reviewPast(async () => answer({})), { ui, rowTile: () => null });
  const expand = (node) => !node || typeof node !== "object" ? node : typeof node.type === "function" ? expand(node.type({ ...node.props, children: node.children })) : { ...node, children: (node.children ?? []).map(expand) };
  const text = (node) => typeof node === "string" ? node : !node || typeof node !== "object" ? "" : (node.children ?? []).map(text).join(" ");
  const find = (node, words) => !node || typeof node !== "object" ? null : node.type === "button" && text(node).trim() === words ? node : (node.children ?? []).map((child) => find(child, words)).find(Boolean) ?? null;
  const list = { entries: [], next: null, loading: false, more: false, error: null, loaded: true };
  const draw = (lane, filters, patch = {}) => {
    const seen = [];
    const view = expand(h(PastList, { lane, filters: { verdict: "", period: "30", search: "", ...filters }, onFilters: (next) => seen.push(next), onOpen() {}, pastList: { list: { ...list, ...patch }, entries: patch.entries ?? [], settled: true, retry() {}, more() {} } }));
    return { words: text(view).replace(/\s+/g, " "), view, seen };
  };
  const recent = draw("decided", {});
  assert.match(recent.words, /Nothing decided in the last 30 days/);
  find(recent.view, "Look at all time").props.onClick();
  assert.equal(recent.seen[0].period, "all");
  assert.match(draw("decided", { period: "all" }).words, /Nothing decided yet/);
  assert.match(draw("decided", { search: "rye" }).words, /Nothing matches/);
  assert.match(draw("shelved", { verdict: "rejected" }).words, /Nothing shelved/, "the other list's filter says nothing here");
  assert.match(draw("decided", {}, { error: new Error("x"), loaded: false }).words, /Could not load past decisions/);
  assert.doesNotMatch(draw("decided", {}, { loaded: false, loading: true }).words, /Nothing/, "still loading is not empty");
});
