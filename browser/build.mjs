// Builds browser/site/app.js: the page and React in one file. The built copy is
// committed, as the plugins are; `--check` refuses one that no longer matches.
//   node browser/build.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = new URL(".", import.meta.url);
const { outputFiles: [app] } = await build({
  absWorkingDir: fileURLToPath(here), entryPoints: ["main.js"], bundle: true, write: false, minify: true, format: "esm", target: "es2022",
  legalComments: "inline", define: { "process.env.NODE_ENV": '"production"' },
});
const built = new URL("site/app.js", here);
if (!process.argv.includes("--check")) writeFileSync(built, app.text);
else if (readFileSync(built, "utf8") !== app.text) { console.error("browser/site/app.js is out of date: run npm run build --prefix browser"); process.exit(1); }
