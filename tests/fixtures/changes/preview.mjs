import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "changes-fixture-"));
const source = ["../../../kit/buzz-ui.js", "fixtures.js", "adapter.js", "screen.js"]
  .map(file => readFileSync(new URL(file, import.meta.url), "utf8")).join("\n");
writeFileSync(join(dir, "manifest.json"), JSON.stringify({
  id: "example.changes-preview", name: "Changes preview", apiVersion: 1, description: "Fictional changes only.",
}));
writeFileSync(join(dir, "plugin.js"), source + `
export const inject = ["react", "pages"];
export function apply(ctx) {
  bindBuzzUi(ctx);
  ctx.pages.register({ id: "changes", title: "Changes", primary: true, layout: "workspace",
    component: changeScreen(ctx.react, buzzUi(ctx.react), historyFixture.map(row => adaptChange(row, localConversation))) });
}
`);
console.log(dir);
