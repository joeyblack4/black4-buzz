import assert from "node:assert/strict";
import test from "node:test";
import { drawn } from "./drawn.mjs";
import { moneyMapLayout, moneyMapScreen, readMoneyMap, workspaceCall } from "../plugins/black4/plugin.js";

const businessId = "brook", mapKey = "default";
const map = { businessId, mapKey, title: "Flow", notes: [],
  lanes: [{ id: "sales", title: "Sales", order: 2 }, { id: "web", title: "Web", order: 1 }],
  nodes: [
    { id: "deal", laneId: "sales", title: "Deal", status: "planned", order: 0 },
    { id: "site", laneId: "web", title: "Site", status: "live", connectionId: "one", connectionHealth: "warning", order: 1,
      children: [{ id: "a", title: "Quote form", status: "attention" }] },
  ],
  edges: [{ id: "edge", fromNodeId: "site", toNodeId: "deal" }, { id: "bad", fromNodeId: "site", toNodeId: "absent" }],
};

test("diagram sorts lanes, searches child records and draws only visible paths", () => {
  const layout = moneyMapLayout(map);
  assert.deepEqual([...layout.points.keys()], ["site", "deal"]);
  assert.deepEqual(layout.edges.map(e => e.id), ["edge"]);
  assert.equal(moneyMapLayout(map, " QUOTE ").edges.length, 0);
  assert.deepEqual([...moneyMapLayout(map, "quote").points.keys()], ["site"]);
  assert.deepEqual([...moneyMapLayout(map, "", "attention").points.keys()], ["site"]);
  assert.equal(moneyMapLayout(map, "", "live").columns.length, 1);
  assert.equal(moneyMapLayout(map, "unmatched").points.size, 0);
});

test("the signed-in read rejects partial, foreign and wrong-map responses", async () => {
  for (const value of [null, {}, { ...map, businessId: "wrong" }, { ...map, mapKey: "other" }, { ...map, nodes: null }])
    await assert.rejects(readMoneyMap(async () => value, businessId, mapKey));
  assert.deepEqual(await readMoneyMap(async () => ({ data: map }), businessId, mapKey), map);
});

function draw(access, view = false, update = true) {
  const sent = [], opened = [];
  const call = async (name, args) => {
    sent.push([name, args]);
    if (name === "get_money_map") return { data: map };
    return { ok: update, businessId, mapKey };
  };
  const screen = drawn(react => moneyMapScreen(react, call, { access, tools: { view, manage: false }, loading: false }),
    { businessId, openTab: (...args) => opened.push(args), params: { node: "site" } });
  return { screen, sent, opened };
}
test("off makes no reads, view has no mutations, Tools keeps its own gate", async () => {
  const off = draw(null);
  await off.screen.text();
  assert.deepEqual(off.sent, []);
  const { screen, sent } = draw("view");
  await screen.click("Expand all");
  assert.match(await screen.text(), /Quote form/);
  assert.doesNotMatch(await screen.text(), /Add a note|Sync connections|Open connection/);
  assert.deepEqual(sent, [["get_money_map", { businessId }]]);
  const permitted = draw("view", true);
  await permitted.screen.click("Open connection");
  assert.deepEqual(permitted.opened, [["tools", { params: { tool: "one" } }]]);
});

test("editing posts one note, re-reads and handles failure without leaving private details visible", async () => {
  for (const success of [true, false]) {
    const { screen, sent } = draw("edit", false, success);
    await screen.click("Notes");
    await screen.type("Add a note", " Test note ");
    await screen.click("Save note");
    const content = await screen.text();
    assert.deepEqual(sent[1], ["update_money_map", { businessId, mapKey, nodeId: "site", noteText: "Test note", action: "add_note" }]);
    if (success) assert.equal(sent[2][0], "get_money_map");
    else assert.doesNotMatch(content, /Quote form/);
  }
});

test("a grant removed during a request invalidates the response", async () => {
  const membership = { businessId, permissions: ["money-map:view"] };
  const current = { account: { kind: "customer", businesses: [membership] }, current: { businessId } };
  const call = workspaceCall({ valid: () => true }, current, async () => { membership.permissions = []; return map; });
  await assert.rejects(readMoneyMap(call, businessId), { code: "forbidden" });
});

test("expanded forms replace the broad path and preserve the destination for each item", () => {
  const site = { ...map.nodes[1], children: [{ id: "form", title: "Quote", tool: "crm", targetNodeIds: ["deal"] }] };
  const deal = { ...map.nodes[0], children: [{ id: "form", title: "Review" }] };
  const sample = { ...map, nodes: [site, deal] };
  const expanded = new Map([["site", true], ["deal", true]]);
  const layout = moneyMapLayout(sample, "", "all", expanded);
  assert.equal(layout.ports.size, 2);
  assert.equal(layout.wires.length, 1);
  assert.equal(layout.wires[0].fromChildId, "form");
  assert.equal(layout.wires[0].toNodeId, "deal");
  assert.equal(moneyMapLayout(sample, "", "all", expanded, "crm").points.size, 1);
});
