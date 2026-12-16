// contracts/panel-tools.json is what Platform Control promises not to rename or remove. Its tests read a copy
// of this file, so a tool Core calls that isn't listed could break there with nothing failing.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const { tools } = JSON.parse(readFileSync(join(root, "contracts/panel-tools.json"), "utf8"));
const sources = readdirSync(join(root, "src"), { recursive: true }).filter((file) => file.endsWith(".js") && file !== join("roadmap", "plugin.js")).map((file) => join(root, "src", file));
// The sign-in and connection part of plugin.js is written by hand, so the built file is read too.
const core = readFileSync(join(root, "plugins/black4/plugin.js"), "utf8");

/** Tool names given to a call: `ask("get_x"`, `call("get_x"`, `name: "get_x", arguments`, `const PASS_TOOL = "get_x"`. */
const CALLS = [/\b(?:ask|call|callBlack4|invoke|read)\(\s*"([a-z]+(?:_[a-z0-9]+)+)"/g, /name: "([a-z]+(?:_[a-z0-9]+)+)", arguments/g, /\b[A-Z]+_TOOL = "([a-z]+(?:_[a-z0-9]+)+)"/g];
const calledIn = (text) => CALLS.flatMap((pattern) => [...text.matchAll(pattern)].map((match) => match[1]));
// How Core reaches a tool the server didn't list by name; not a tool of its own.
const THE_WAY_IN = new Set(["call_tool", "find_tools"]);

test("every Black 4 tool Core calls is in the contract Platform Control checks", () => {
  const called = new Set([...sources.flatMap((file) => calledIn(readFileSync(file, "utf8"))), ...calledIn(core)]);
  assert.ok(called.size > 100, `found ${called.size} calls`);
  const missing = [...called].filter((name) => !tools[name] && !THE_WAY_IN.has(name)).sort();
  assert.deepEqual(missing, [], "add each to contracts/panel-tools.json with the fields it sends, then copy the file to retail-edge packages/contracts/fixtures/buzz-panel/");
});
