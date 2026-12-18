import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const ESBUILD_VERSION = "0.25.5";

/** Minifies a self-contained ESM plugin bundle with esbuild while preserving function names
 * for React DevTools / error stacks and verifying valid ESM syntax with `node --check`. */
export function minifyPluginFile(filePath, { esbuildBin = process.env.ESBUILD_BIN || "" } = {}) {
  const before = readFileSync(filePath, "utf8");
  const args = ["--loader=js", "--minify", "--format=esm", "--keep-names"];
  const after = esbuildBin
    ? execFileSync(esbuildBin, args, { input: before, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 })
    : execFileSync("npx", ["--yes", `esbuild@${ESBUILD_VERSION}`, ...args], { input: before, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 });
  if (!after || after.length >= before.length) {
    throw new Error(`esbuild minification did not shrink ${filePath} (${before.length} -> ${after.length})`);
  }
  writeFileSync(filePath, after);
  execFileSync(process.execPath, ["--check", filePath], { stdio: "pipe" });
  return { beforeBytes: Buffer.byteLength(before), afterBytes: Buffer.byteLength(after) };
}

export function packStockPlugins(directory, buzzodz, previousCore, { esbuildBin = process.env.ESBUILD_BIN || "" } = {}) {
  if (!directory || !buzzodz || !/^[a-f0-9]{64}$/.test(previousCore ?? "")) {
    throw new Error("Usage: node scripts/pack-stock-plugins.mjs <output> <buzzodz> <production Core SHA-256>");
  }
  const output = resolve(directory);
  mkdirSync(output, { recursive: true });
  const scratch = mkdtempSync(join(output, ".pack-"));

  try {
    const core = join(scratch, "black4");
    cpSync("plugins/black4", core, { recursive: true });
    const coreFile = join(core, "plugin.js");
    const coreCode = readFileSync(coreFile, "utf8");
    const stock = "const STOCK_BUZZ_DOWNLOAD = false;";
    const pin = 'const STOCK_PREVIOUS_CORE = "";';
    if (!coreCode.includes(stock) || !coreCode.includes(pin)) throw new Error("Missing stock update markers in Core.");
    writeFileSync(coreFile, coreCode.replace(stock, "const STOCK_BUZZ_DOWNLOAD = true;")
      .replace(pin, `const STOCK_PREVIOUS_CORE = "${previousCore}";`));
    const coreStats = minifyPluginFile(coreFile, { esbuildBin });
    process.stderr.write(`minified ai.black4: ${(coreStats.beforeBytes / 1024).toFixed(1)} KB -> ${(coreStats.afterBytes / 1024).toFixed(1)} KB (-${((1 - coreStats.afterBytes / coreStats.beforeBytes) * 100).toFixed(1)}%)\n`);

    const subs = join(scratch, "subscriptions");
    cpSync("plugins/subscriptions", subs, { recursive: true });
    const subsStats = minifyPluginFile(join(subs, "plugin.js"), { esbuildBin });
    process.stderr.write(`minified ai.black4.subscriptions: ${(subsStats.beforeBytes / 1024).toFixed(1)} KB -> ${(subsStats.afterBytes / 1024).toFixed(1)} KB (-${((1 - subsStats.afterBytes / subsStats.beforeBytes) * 100).toFixed(1)}%)\n`);

    for (const [id, input, file] of [
      ["ai.black4", core, "black4-core.json"],
      ["ai.black4.subscriptions", subs, "black4-local-subscriptions.json"],
    ]) {
      const pack = execFileSync(buzzodz, ["plugin", "pack", input, join(output, file)], { encoding: "utf8" });
      if (JSON.parse(pack).id !== id) throw new Error(`Unexpected plugin in ${file}.`);
      process.stdout.write(pack);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory, buzzodz, previousCore] = process.argv.slice(2);
  packStockPlugins(directory, buzzodz, previousCore);
}
