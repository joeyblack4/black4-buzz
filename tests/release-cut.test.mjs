// What customers get while Tools, Data, Company and You are being finished, and the screens tidied for them (2026-12-19).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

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

test("no screen a customer sees tells them to upload, create a document or open Tools", () => {
  const read = (name) => readFileSync(new URL(`../src/workspace/${name}`, import.meta.url), "utf8");
  assert.doesNotMatch(read("context-ui.js"), /Upload a file or create a document/);
  assert.doesNotMatch(read("skills-ui.js"), /in Tools so agents/);
});

test("a finished or healthy state is our blue, never green", () => {
  const states = /\? "amber" : "green"|\? "green" : "amber"/;
  for (const name of ["../src/workspace/context-ui.js", "../plugins/black4/plugin.js"])
    assert.doesNotMatch(readFileSync(new URL(name, import.meta.url), "utf8"), states, name);
});
