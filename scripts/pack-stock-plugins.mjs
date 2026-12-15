import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [directory, buzzodz, previousCore] = process.argv.slice(2);
if (!directory || !buzzodz || !/^[a-f0-9]{64}$/.test(previousCore ?? "")) {
  throw new Error("Usage: node scripts/pack-stock-plugins.mjs <output> <buzzodz> <production Core SHA-256>");
}
const output = resolve(directory);
mkdirSync(output, { recursive: true });
const scratch = mkdtempSync(join(output, ".pack-"));

try {
  const core = join(scratch, "black4");
  cpSync("plugins/black4", core, { recursive: true });
  const codeFile = join(core, "plugin.js");
  const code = readFileSync(codeFile, "utf8");
  const stock = "const STOCK_BUZZ_DOWNLOAD = false;";
  const pin = 'const STOCK_PREVIOUS_CORE = "";';
  if (!code.includes(stock) || !code.includes(pin)) throw new Error("Missing stock update markers in Core.");
  writeFileSync(codeFile, code.replace(stock, "const STOCK_BUZZ_DOWNLOAD = true;")
    .replace(pin, `const STOCK_PREVIOUS_CORE = "${previousCore}";`));

  for (const [id, input, file] of [
    ["ai.black4", core, "black4-core.json"],
    ["ai.black4.subscriptions", "plugins/subscriptions", "black4-local-subscriptions.json"],
  ]) {
    const pack = execFileSync(buzzodz, ["plugin", "pack", input, join(output, file)], { encoding: "utf8" });
    if (JSON.parse(pack).id !== id) throw new Error(`Unexpected plugin in ${file}.`);
    process.stdout.write(pack);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
