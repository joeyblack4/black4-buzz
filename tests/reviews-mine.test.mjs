// Reviews opens on the person's own decisions, and every place that counts them agrees (a customer's call, 2026-12-15).
import test from "node:test";
import assert from "node:assert/strict";
import { freshPlugin } from "./fakes.mjs";

const { reviewAssigneeChoice, reviewBusinessCounts, reviewWaitingCount, reviewShown, reviewFollowUps, reviewScreens, reviewData } = await freshPlugin();

const item = (key) => ({ key, version: 1, title: `Change ${key}`, workType: "shopify_update" });
const review = (assetId, assignedToMe, keys, business = "business-crumb") => ({ businessId: business, businessName: business === "business-crumb" ? "Crumb & Co" : "Dune Kites", assetId, title: assetId,
  assignedToMe, ...(assignedToMe ? { assigneeUserId: "user_me", assigneeName: "Pat" } : {}), items: keys.map(item) });
const queueOf = (reviews, more = {}) => ({ kind: "black4_review_queue", total: reviews.flatMap((r) => r.items).length, listed: reviews.flatMap((r) => r.items).length, reviews, assignedToMeCount: 1, unassignedCount: 1, ...more });

test("the choice always starts on yours each session, clears stale storage, and tells everyone who shows a count", () => {
  const disk = new Map([["black4.reviews.assignee.v1", "all"]]);
  const storage = { getItem: (key) => disk.get(key) ?? null, setItem: (key, value) => disk.set(key, value), removeItem: (key) => disk.delete(key) };
  const choice = reviewAssigneeChoice(storage);
  assert.equal(choice.get(), "mine", "stale 'all' from earlier builds is ignored");
  assert.equal(disk.has("black4.reviews.assignee.v1"), false, "stale 'all' key is cleaned up");
  let told = 0;
  const off = choice.subscribe(() => { told += 1; });
  choice.set("all");
  choice.set("all");
  assert.equal(choice.get(), "all");
  assert.equal(told, 1);
  assert.equal(reviewAssigneeChoice(() => storage).get(), "mine", "a fresh session starts back on yours");
  off(); choice.set("mine");
  assert.equal(told, 1);
  assert.equal(choice.get(), "mine");
  // Storage errors never break the session choice.
  const blocked = reviewAssigneeChoice(() => { throw new Error("blocked"); });
  assert.equal(blocked.get(), "mine");
  blocked.set("all");
  assert.equal(blocked.get(), "all");
});

test("a business's count is the server's, for yours and for everyone's; an older server's is counted from the list", () => {
  const reviews = [review("rv_a", true, ["one", "two"]), review("rv_b", false, ["three"]), review("rv_c", false, ["four"], "business-dune")];
  const businesses = [{ businessId: "business-crumb", businessName: "Crumb & Co", decisions: 60, mine: 12 }, { businessId: "business-dune", businessName: "Dune Kites", decisions: 4, mine: 0 }];
  const now = queueOf(reviews, { businesses, total: 64 });
  assert.deepEqual(reviewBusinessCounts(now).map((row) => [row.count, row.mine]), [[60, 12], [4, 0]]);
  assert.deepEqual([reviewWaitingCount(now, "mine"), reviewWaitingCount(now, "all")], [12, 64]);
  const before = queueOf(reviews, { businesses: businesses.map(({ mine, ...row }) => row), total: 64 });
  assert.deepEqual(reviewBusinessCounts(before).map((row) => row.mine), [2, 0]);
  // A server that says nothing about whose they are never hides one.
  const silent = { kind: "black4_review_queue", total: 5, listed: 1, reviews: [{ businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_z", title: "z", items: [item("z")] }] };
  assert.equal(reviewWaitingCount(silent, "mine"), 5);
  assert.equal(reviewShown(silent, { assignee: "mine" }).length, 1);
  // Approved work that doesn't say whose it is stays listed.
  assert.equal(reviewFollowUps({ blocked: [{ decisionId: "d", businessId: "business-crumb", assetId: "rv_a", key: "one", title: "x" }] }, { assignee: "mine" }).total, 1);
});

const stub = () => ({ Fragment: "fragment", Component: class {}, createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
  useState: (v) => [typeof v === "function" ? v() : v, () => {}], useRef: (current) => ({ current }), useMemo: (fn) => fn(), useCallback: (fn) => fn, useId: () => "id", useEffect() {}, useLayoutEffect() {}, useSyncExternalStore: (_, get) => get() });
function drawn(props) {
  const said = (node) => node == null || typeof node === "boolean" ? "" : typeof node !== "object" ? String(node) : Array.isArray(node) ? node.map(said).join("") : said(node.props?.children);
  const React = stub(), store = reviewData(async () => ({}), {});
  store.noteQueue(props.queue);
  const { QueueList } = reviewScreens(React, store, { use: () => ({ status: "connected" }) });
  const seen = { words: [], labels: [], presses: [] };
  (function walk(node) {
    if (node == null || typeof node === "boolean") return;
    if (typeof node !== "object") { seen.words.push(String(node)); return; }
    if (Array.isArray(node)) return node.forEach(walk);
    if (typeof node.type === "function") return walk(node.type(node.props));
    if (node.props?.["aria-label"]) seen.labels.push(node.props["aria-label"]);
    if (node.props?.onClick) seen.presses.push({ words: said(node), run: node.props.onClick });
    walk(node.props?.children);
  })(React.createElement(QueueList, { onOpen() {}, ...props }));
  return { ...seen, text: seen.words.join(" ") };
}

test("with none of yours waiting, the list says how many wait for the team and one click shows them", () => {
  const chosen = [];
  const view = drawn({ queue: queueOf([review("rv_b", false, ["three", "four"])]), assignee: "mine", onAssignee: (value) => chosen.push(value) });
  assert.match(view.text, /Nothing assigned to you/);
  assert.match(view.text, /2 waiting for the team\./);
  assert.doesNotMatch(view.text, /Change three/);
  view.presses.find((press) => press.words === "Show all").run();
  assert.deepEqual(chosen, ["all"]);
  assert.match(drawn({ queue: queueOf([review("rv_b", false, ["three"])]), assignee: "all", onAssignee() {} }).text, /Change three/);
  assert.match(drawn({ queue: queueOf([]), assignee: "mine", onAssignee() {} }).text, /Nothing to decide/, "nothing anywhere isn't called not yours");
});

test("a list the server cut short counts the team's with the server's number, and never says yours are missing", () => {
  const cut = (reviews, props = {}) => drawn({ queue: queueOf(reviews, { total: 107, listed: 2, truncated: true }), assignee: "mine", onAssignee() {}, exact: true, ...props }).text;
  const theirs = [review("rv_b", false, ["three", "four"])];
  assert.match(cut(theirs), /107 waiting for the team\./); assert.doesNotMatch(cut(theirs), /Showing/);
  assert.match(cut(theirs, { exact: false }), /2 or more waiting for the team\./, "a count that isn't for this list isn't used");
  assert.match(cut(theirs, { assignee: "all" }), /Showing 2 of 107\. Decide some to see the rest\./);
  assert.doesNotMatch(cut([review("rv_a", true, ["one"]), review("rv_b", false, ["two"])]), /Showing/, "one of yours, and it is here");
  assert.match(cut([review("rv_a", true, ["one", "two"])]), /Showing 2 of 107/, "all it listed are yours, so more may be");
});

test("the business menu is there only when there is another business to switch to", () => {
  const menu = (businesses, filter) => drawn({ queue: queueOf([review("rv_a", true, ["one"])], { businesses }), filter, onFilter() {}, assignee: "mine" }).labels.includes("Customer");
  const crumb = { businessId: "business-crumb", businessName: "Crumb & Co", decisions: 2 }, dune = { businessId: "business-dune", businessName: "Dune Kites", decisions: 9 };
  assert.equal(menu([crumb], null), false);
  assert.equal(menu([crumb], "business-crumb"), false, "its own business, already chosen");
  assert.equal(menu([crumb, dune], "business-crumb"), true);
  assert.equal(menu([dune], "business-crumb"), true, "the only way to the one with work");
  // Its numbers are the list's: yours under "Assigned to me", everyone's under All.
  const numbers = (assignee) => drawn({ queue: queueOf([review("rv_a", true, ["one"])], { total: 11, businesses: [{ ...crumb, mine: 1 }, { ...dune, mine: 0 }] }), onFilter() {}, onAssignee() {}, assignee }).text;
  assert.match(numbers("mine"), /All customers · 1\b/);
  assert.match(numbers("all"), /All customers · 11/);
});

test("whose a decision is shows only in everyone's list: in yours they are all yours", () => {
  const chips = (assignee) => JSON.stringify(drawn({ queue: queueOf([review("rv_a", true, ["one"])]), assignee, onAssignee() {} }).words).match(/Assigned to you/g)?.length ?? 0;
  assert.equal(chips("mine"), 0);
  assert.equal(chips("all"), 1);
});
