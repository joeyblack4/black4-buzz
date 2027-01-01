import assert from "node:assert/strict";
import test from "node:test";

import { evaluatePluginDiagnostics, parseTscDiagnostics } from "../scripts/check-types.mjs";

test("parseTscDiagnostics extracts both colon and paren TypeScript error lines", () => {
  const sample = [
    "kit/buzz-ui.js(14,38): error TS2339: Property 'hosts' does not exist.",
    "bridge/black4-agent-mcp/fi-gate.mjs:115:31 - error TS2345: Argument not assignable.",
    "  Some continuation line",
    "plugins/black4/plugin.js(471,29): error TS2367: Unintentional comparison.",
  ].join("\n");
  assert.equal(parseTscDiagnostics(sample).length, 3);
});

test("evaluatePluginDiagnostics passes at or below ceiling and fails above", () => {
  const ok = evaluatePluginDiagnostics(["a", "b"], 2);
  assert.equal(ok.ok, true);
  assert.equal(ok.count, 2);

  const bad = evaluatePluginDiagnostics(["a", "b", "c"], 2);
  assert.equal(bad.ok, false);
  assert.match(bad.message, /grew to 3 \(ceiling 2\)/);
});
