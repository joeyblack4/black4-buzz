import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const ROOT = new URL("..", import.meta.url).pathname;
const SRC_DIR = join(ROOT, "src");

function walkJs(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkJs(full));
    else if (/\.(m?js|cjs)$/.test(entry.name)) files.push(full);
  }
  return files;
}

/**
 * Cloud and local agent parity guardrail (ADR-023):
 * Headless cloud/machine agents (`buzz-acp`) do not load desktop Buzz plugins
 * and never receive `ctx.agents.addInstructions(...)`. Shared Black 4 agent
 * behaviors must live in Black 4 MCP (`black4-retail-edge`), never only here.
 * Only desktop-plugin-local tools or UI-only affordances may be allowlisted.
 */
const ALLOWED_DESKTOP_INSTRUCTIONS = new Map([
  ["src/workspace/part.js", new Set(["context-new"])],
  ["src/roadmap/plugin.js", new Set(["roadmap-capture"])],
]);

const FORBIDDEN_SHARED_PATTERNS = [
  { pattern: /zoom=jobs&item=job/, reason: "Job URLs come from Black 4 MCP tool responses and BLACK4_AGENT_START_INSTRUCTIONS" },
  { pattern: /zoom=work&item=goal/, reason: "Goal URLs come from Black 4 MCP tool responses and BLACK4_AGENT_START_INSTRUCTIONS" },
  { pattern: /context\?doc=\{id\}/, reason: "Document URLs come from Black 4 MCP tool responses and BLACK4_AGENT_START_INSTRUCTIONS" },
  { pattern: /job update, run summary, review title/, reason: "Plain-English reporting rules live in Black 4 MCP BUSINESS_OPERATING_GUIDE" },
  { pattern: /ownerPubkey\/ownerName/, reason: "Customer Roadmap rules live in Black 4 MCP BUSINESS_OPERATING_GUIDE" },
];

test("cloud/local agent parity: desktop plugin addInstructions stay strictly allowlisted and free of shared MCP rules", () => {
  const seenByFile = new Map();
  for (const file of walkJs(SRC_DIR)) {
    const rel = relative(ROOT, file).replaceAll("\\", "/");
    const source = readFileSync(file, "utf8");
    const callMatches = [...source.matchAll(/\.addInstructions\?\.\(\s*\{([\s\S]*?)\}\s*\)|\.addInstructions\(\s*\{([\s\S]*?)\}\s*\)/g)];
    if (!callMatches.length) continue;

    const allowedIds = ALLOWED_DESKTOP_INSTRUCTIONS.get(rel);
    assert.ok(
      allowedIds,
      `Unexpected ctx.agents.addInstructions call in ${rel}. Cloud/machine agents (buzz-acp) do not run desktop plugins — put shared agent behavior in Black 4 MCP (ADR-023).`,
    );

    const seenIds = new Set();
    for (const match of callMatches) {
      const body = match[1] ?? match[2] ?? "";
      const idMatch = body.match(/\bid\s*:\s*["']([^"']+)["']/);
      assert.ok(idMatch, `addInstructions call in ${rel} must declare a static string id.`);
      const id = idMatch[1];
      assert.ok(
        allowedIds.has(id),
        `Unexpected desktop-only instruction id "${id}" in ${rel}. Put shared agent behavior in Black 4 MCP (ADR-023) rather than desktop-only addInstructions.`,
      );
      seenIds.add(id);

      for (const { pattern, reason } of FORBIDDEN_SHARED_PATTERNS) {
        assert.ok(
          !pattern.test(body),
          `Desktop-only instruction "${id}" in ${rel} duplicates a shared Black 4 MCP rule (${reason}).`,
        );
      }
    }
    seenByFile.set(rel, seenIds);
  }

  for (const [rel, expectedIds] of ALLOWED_DESKTOP_INSTRUCTIONS) {
    assert.deepEqual(seenByFile.get(rel) ?? new Set(), expectedIds, `Allowlist entry for ${rel} is out of date.`);
  }
});
