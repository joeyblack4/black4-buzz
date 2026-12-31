// Builds browser/site/app.js and card.js: each page and React in one file. The built
// copies are committed, as the plugins are; `--check` refuses one that no longer matches.
//   node browser/build.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = new URL(".", import.meta.url);
for (const [source, name] of [["main.js", "app.js"], ["card.js", "card.js"]]) {
  const { outputFiles: [{ text }] } = await build({
    absWorkingDir: fileURLToPath(here), entryPoints: [source], bundle: true, write: false, minify: true, format: "esm", target: "es2022",
    legalComments: "inline", loader: { ".css": "text" }, define: { "process.env.NODE_ENV": '"production"' },
  });
  const built = new URL(`site/${name}`, here);
  if (!process.argv.includes("--check")) writeFileSync(built, text);
  else if (readFileSync(built, "utf8") !== text) { console.error(`browser/site/${name} is out of date: run npm run build --prefix browser`); process.exit(1); }
}
