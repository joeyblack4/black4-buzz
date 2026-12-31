// Build a disposable Buzz plugin outside the checkout. Never stamped into Core.
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "jobs-fixture-"));
const source = ["../../../kit/buzz-ui.js", "adapter.js", "examples.js", "screen.js"]
  .map(file => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
writeFileSync(join(dir, "manifest.json"), JSON.stringify({
  id: "example.jobs-preview", name: "Jobs preview", apiVersion: 1, description: "Fictional jobs only.",
}));
writeFileSync(join(dir, "plugin.js"), source + `
export const inject = ["react", "pages"];
export function apply(ctx) {
  bindBuzzUi(ctx);
  const rows = sampleJobs(customers, templates, owners, agents);
  ctx.pages.register({ id: "jobs", title: "Jobs", primary: true, layout: "workspace",
    component: jobsScreen(ctx.react, buzzUi(ctx.react), rows) });
}
`);
console.log(dir);
