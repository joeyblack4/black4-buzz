// The Black 4 card starts at the top of Buzz's sidebar once, and then stays where its person puts it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { placeWorkspaceCardFirst } from "../plugins/black4/plugin.js";

const CARD = "plugin:ai.black4/black4", SCOPE = "https://relay.example:viewer";
const KEY = `buzz-view.v1:${JSON.stringify([SCOPE, "channel-sidebar"])}`;
const device = (view) => {
  const held = new Map(view === undefined ? [] : [[KEY, typeof view === "string" ? view : JSON.stringify(view)]]);
  return { held, getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, value) };
};
const place = (store, scope = SCOPE, told = []) => ({ placed: placeWorkspaceCardFirst(scope, () => store, (event) => told.push(event)), told, view: () => JSON.parse(store.held.get(KEY)) });

test("a card Buzz never placed goes first, and Buzz is told at once", () => {
  const store = device(), { placed, told, view } = place(store);
  assert.equal(placed, true);
  // Buzz reads a card as first only ahead of one of its own sections.
  assert.deepEqual(view().contributionOrder, [CARD, "pages"]);
  assert.equal(told.length, 1);
  assert.deepEqual([told[0].key, told[0].oldValue, told[0].storageArea === store], [KEY, null, true]);
});

test("what the person arranged and folded is kept, in order", () => {
  const order = ["pages", "plugin:ai.black4/team-agents", "group:g1", "plugin:other/card", "dms"];
  const { view } = place(device({ collapsed: ["dms"], scrollTop: 40, contributionOrder: order }));
  assert.deepEqual(view(), { collapsed: ["dms"], scrollTop: 40, contributionOrder: [CARD, ...order] });
  const cards = place(device({ contributionOrder: ["other/card", "plugin:another/card"] }));
  assert.deepEqual(cards.view().contributionOrder, [CARD, "pages", "other/card", "plugin:another/card"]);
});

test("a card someone already has in their order never moves", () => {
  const saved = { contributionOrder: ["pages", "channels", "dms", CARD] };
  const { placed, told, view } = place(device(saved));
  assert.deepEqual([placed, told.length, view()], [false, 0, saved]);
  const store = device(); place(store);
  assert.equal(place(store).placed, false);
});

test("anything unexpected is left alone", () => {
  for (const view of ["not json", "[]", "7", { contributionOrder: "pages" }]) {
    const store = device(view), before = store.held.get(KEY);
    assert.equal(place(store).placed, false);
    assert.equal(store.held.get(KEY), before);
  }
  assert.equal(place(device(), "").placed, false);
  assert.equal(placeWorkspaceCardFirst(SCOPE, () => { throw new Error("blocked"); }), false);
});
