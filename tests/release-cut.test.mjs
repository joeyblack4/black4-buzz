// What customers get while Tools, Data, Company and You are being finished, and the screens tidied for them (2026-12-19).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { readRoadmapPage } from "../src/roadmap/plugin.js";

const model = readFileSync(new URL("../src/workspace/home-model.js", import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, "");
const { workGoalFromText, workGoalMore, workGoalText, workGoalFormError } = new Function(`${model}\nreturn { workGoalFromText, workGoalMore, workGoalText, workGoalFormError };`)();

test("a goal written in one box becomes the name and measure Black 4 keeps", () => {
  assert.deepEqual(workGoalFromText("  Grow online sales to $1.5M by June. "), { goal: "Grow online sales to $1.5M by June.", measure: "Grow online sales to $1.5M by June." });
  assert.deepEqual(workGoalFromText("Grow online sales\n\nFrom $41,000 to $51,000 a month.\nNot wholesale."), { goal: "Grow online sales", measure: "From $41,000 to $51,000 a month.\nNot wholesale." });
  assert.deepEqual(workGoalFromText("Grow online sales from $1.2M to $1.5M this year. Repeat customers matter most, and wholesale doesn't count."),
    { goal: "Grow online sales from $1.2M to $1.5M this year", measure: "Repeat customers matter most, and wholesale doesn't count." });
  const long = "word ".repeat(400).trim(), kept = workGoalFromText(long);
  assert.ok(kept.goal.length <= 200 && kept.measure.length <= 500);
  assert.equal(kept.details, long, "nothing written is lost");
});

test("a goal opens for changes as it was written, saves back the same, and isn't said twice", () => {
  for (const goal of [{ title: "Sell more", description: "From 10 to 20 a week" }, { title: "Sell more", description: null }, { title: "Sell more", description: "Sell more" }]) {
    const back = workGoalFromText(workGoalText(goal));
    assert.equal(back.goal, goal.title);
    assert.equal(back.measure, goal.description || goal.title);
  }
  assert.equal(workGoalMore({ title: "Sell more", description: "Sell more" }), "");
  assert.match(workGoalFormError(" "), /Write the goal first/);
  assert.equal(workGoalFormError("Sell more"), "");
  assert.equal(workGoalFormError("x ".repeat(600)), "", "a new goal can be long");
  assert.match(workGoalFormError("x ".repeat(600), { path: "goals/a.md" }), /under 500 characters/, "a change never writes over the goal's own document");
});

test("a roadmap too long for one answer is read in smaller pieces, whole and in order", async () => {
  const rows = Array.from({ length: 180 }, (_, id) => ({ id })), asked = [];
  const read = async (offset, limit) => {
    asked.push([offset, limit]);
    if (limit > 60) throw new Error("list_roadmap_items answered with 284,774 characters of text; it may send at most 200,000, so nothing was sent.");
    return { items: rows.slice(offset, offset + limit), hasMore: offset + limit < rows.length, total: rows.length };
  };
  const held = {}, page = await readRoadmapPage(read, 0, held);
  assert.deepEqual(page.items, rows.slice(0, 150));
  assert.equal(page.hasMore, true);
  assert.equal(page.total, 180);
  assert.ok(asked.length < 10);
  asked.length = 0;
  await readRoadmapPage(read, 0, held);
  assert.ok(asked.every(([, limit]) => limit <= 60), "a refresh starts with what fitted");
  const rest = await readRoadmapPage(read, 150, held);
  assert.deepEqual([rest.items, rest.hasMore], [rows.slice(150), false]);
});

test("a roadmap that fails for any other reason says so at once, and one ticket too long doesn't loop", async () => {
  let asked = 0;
  await assert.rejects(readRoadmapPage(async () => { asked += 1; throw new Error("Black 4 is not connected."); }), /not connected/);
  assert.equal(asked, 1);
  await assert.rejects(readRoadmapPage(async () => { asked += 1; throw Object.assign(new Error("no"), { code: "result_too_large" }); }), /no/);
  assert.ok(asked < 10);
});

test("a ticket added while the roadmap loads can't make it ask for the same tickets forever", async () => {
  const row = (id) => ({ id: `t${id}` });
  let asked = 0;
  const page = await readRoadmapPage(async (offset, limit) => {
    asked += 1;
    assert.ok(asked < 20, "still asking");
    // Everything after the first answer is what was already read, as when new tickets push the list down.
    return { items: Array.from({ length: limit }, (_, i) => row(i % 50)), hasMore: true, total: 400 };
  }, 0, { size: 50 });
  assert.equal(page.items.length, 50);
  assert.equal(asked, 3);
});

test("no screen a customer sees tells them to upload, create a document or open Tools", () => {
  const read = (name) => readFileSync(new URL(`../src/workspace/${name}`, import.meta.url), "utf8");
  assert.doesNotMatch(read("context-ui.js"), /Upload a file or create a document/);
  assert.doesNotMatch(read("skills-ui.js"), /in Tools so agents/);
});

test("a finished or healthy state is our blue, never green", () => {
  const states = /\? "amber" : "green"|\? "green" : "amber"/;
  for (const name of ["../src/workspace/context-ui.js", "../src/fleet/ui.js", "../plugins/black4/plugin.js", "../plugins/staff/plugin.js"])
    assert.doesNotMatch(readFileSync(new URL(name, import.meta.url), "utf8"), states, name);
});
