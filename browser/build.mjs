// Builds browser/site/app.js and card.js: each page and React in one file, and puts
// card.css in card.html. The built copies are committed, as the plugins are; `--check`
// refuses one that no longer matches.
//   node browser/build.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = new URL(".", import.meta.url), read = name => readFileSync(new URL(name, here), "utf8");
function save(name, text) {
  if (!process.argv.includes("--check")) writeFileSync(new URL(name, here), text);
  else if (read(name) !== text) { console.error(`browser/${name} is out of date: run npm run build --prefix browser`); process.exit(1); }
}
for (const [source, name] of [["main.js", "app.js"], ["card.js", "card.js"]]) {
  const { outputFiles: [{ text }] } = await build({
    absWorkingDir: fileURLToPath(here), entryPoints: [source], bundle: true, write: false, minify: true, format: "esm", target: "es2022",
    legalComments: "inline", loader: { ".css": "text" }, define: { "process.env.NODE_ENV": '"production"' },
  });
  save(`site/${name}`, text);
}
save("site/card.html", read("site/card.html").replace(/(<style id="card-style">\n)[\s\S]*?(<\/style>)/, (_all, start, end) => start + read("card.css") + end));
