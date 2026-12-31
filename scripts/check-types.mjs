#!/usr/bin/env node
/**
 * Runs TypeScript checkJs verification across black4-buzz without adding a bundler:
 *   1. `tsconfig.json` (types/, kit/, build scripts, bridge/, machine/) must pass with 0 errors.
 *   2. `tsconfig.plugin.json` (stamped plugins/black4/plugin.js + types/buzz-ctx.d.ts) is
 *      ratcheted: error count may only go down, never up.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export const MAX_PLUGIN_ERRORS = 558;

export function parseTscDiagnostics(output) {
  return String(output ?? "")
    .split(/\r?\n/)
    .filter((line) => /(?:\(\d+,\d+\):|:\d+:\d+ -) error TS\d+:/.test(line));
}

export function evaluatePluginDiagnostics(diagnostics, maxErrors = MAX_PLUGIN_ERRORS) {
  const count = diagnostics.length;
  if (count > maxErrors) {
    return {
      ok: false,
      count,
      message: `plugins/black4/plugin.js checkJs errors grew to ${count} (ceiling ${maxErrors}); fix the new type errors instead of raising the ceiling.`,
    };
  }
  return { ok: true, count, message: `plugins/black4/plugin.js checkJs OK: ${count}/${maxErrors} errors.` };
}

function runTsc(project, repoRoot = root) {
  const tscEntry = path.join(repoRoot, "node_modules/typescript/bin/tsc");
  try {
    const stdout = execFileSync(process.execPath, [tscEntry, "--noEmit", "-p", project, "--pretty", "false"], {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    });
    return { status: 0, output: stdout };
  } catch (err) {
    const combined = `${err?.stdout ?? ""}\n${err?.stderr ?? ""}`;
    return { status: err?.status ?? 1, output: combined };
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const strictRun = runTsc("tsconfig.json");
  const strictErrors = parseTscDiagnostics(strictRun.output);
  if (strictRun.status !== 0 || strictErrors.length > 0) {
    console.error(`ERROR: tsconfig.json checkJs failed with ${strictErrors.length} error(s) (0 allowed):`);
    for (const line of strictErrors.slice(0, 30)) console.error(`  ${line}`);
    if (strictErrors.length === 0 && strictRun.output.trim()) console.error(strictRun.output.trim());
    process.exit(1);
  }
  console.log("tsconfig.json checkJs OK: 0 errors.");

  const pluginRun = runTsc("tsconfig.plugin.json");
  const pluginErrors = parseTscDiagnostics(pluginRun.output);
  const verdict = evaluatePluginDiagnostics(pluginErrors);
  if (!verdict.ok) {
    console.error(`ERROR: ${verdict.message}`);
    for (const line of pluginErrors.slice(0, 30)) console.error(`  ${line}`);
    process.exit(1);
  }
  console.log(verdict.message);
}
