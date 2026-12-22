// Stamps the plugin's own source modules into plugins/black4/plugin.js, the
// way kit/build.mjs stamps the Buzz UI kit. Buzz runs no build, so the
// installed plugin stays one file and the stamped copy is committed;
// `--check` refuses one that no longer matches its sources.
//   node src/build.mjs [--check]
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { BEGIN, END } from "../kit/build.mjs";

/** Each module: its marker name and its source files, stamped in order. */
const sharedFleet = ["src/fleet/team.js", "src/fleet/businesses.js", "src/fleet/roster.js", "src/fleet/navigation.js"];
export const MODULES = [
  { name: "app-bridge", files: ["src/app-bridge/bridge.js"] },
  { name: "workspace", files: [
    "src/workspace/money-map.js",
    "src/workspace/home-model.js",
    "src/workspace/job-look-model.js",
    "src/workspace/home-data.js",
    "src/workspace/home-ui.js",
    "src/workspace/skills-model.js",
    "src/workspace/skills-data.js",
    "src/workspace/skills-ui.js",
    "src/workspace/activity-model.js",
    "src/workspace/activity-data.js",
    "src/workspace/activity-ui.js",
    "src/workspace/job-edit-model.js",
    "src/workspace/job-edit-ui.js",
    "src/workspace/jobs-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/context-data.js",
    "src/workspace/context-source-model.js",
    "src/workspace/context-source-ui.js",
    "src/workspace/context-ui.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/reviews-tab-data.js",
    "src/workspace/reports-tab-model.js",
    "src/workspace/reports-tab-data.js",
    "src/workspace/reports-tab-ui.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/tools-tab-data.js",
    "src/workspace/tools-settings-ui.js",
    "src/workspace/tools-tab-ui.js",
    "src/workspace/apps-model.js",
    "src/workspace/apps-data.js",
    "src/workspace/apps-ui.js",
    "src/workspace/numbers-model.js",
    "src/workspace/numbers-data.js",
    "src/workspace/numbers-records.js",
    "src/workspace/numbers-ui.js",
    "src/workspace/explorer-model.js",
    "src/workspace/explorer-query.js",
    "src/workspace/explorer-data.js",
    "src/workspace/explorer-ui.js",
    "src/workspace/data-tab-model.js",
    "src/workspace/data-tab-data.js",
    "src/workspace/data-tab-ui.js",
    "src/workspace/you-tab-model.js",
    "src/workspace/you-tab-data.js",
    "src/workspace/you-tab-ui.js",
    "src/workspace/company-tab-model.js",
    "src/workspace/company-tab-data.js",
    "src/workspace/company-tools-model.js",
    "src/workspace/company-tools-ui.js",
    "src/workspace/company-tab-ui.js",
    "src/workspace/company-access-model.js",
    "src/workspace/company-access-data.js",
    "src/workspace/company-access-ui.js",
    "src/workspace/company-brand-model.js",
    "src/workspace/company-brand-data.js",
    "src/workspace/company-brand-ui.js",
    "src/workspace/company-billing-model.js",
    "src/workspace/company-billing-data.js",
    "src/workspace/company-billing-ui.js",
    "src/workspace/company-details.js",
    "src/workspace/my-work-model.js",
    "src/workspace/my-work-data.js",
    "src/workspace/my-work-ui.js",
    "src/workspace/shortcuts.js",
    "src/workspace/part.js",
  ] },
  { name: "reviews", files: ["src/reviews/logos.js", "src/reviews/data.js", "src/reviews/context.js", "src/reviews/ui.js", "src/reviews/wake.js", "src/reviews/reports.js", "src/reviews/past.js", "src/reviews/carry.js", "src/reviews/part.js"] },
  { name: "updates", files: ["src/updates/watch.js", "src/updates/stock.js", "src/updates/staff-move.js"] },
  { name: "guide", files: ["src/guide/agent-guide.js"] },
  { name: "welcome", files: ["src/welcome/welcome.js"] },
  { name: "fleet", files: [...sharedFleet, "src/fleet/bindings.js", "src/fleet/builder.js", "src/fleet/assignments.js", "src/fleet/agent-model.js", "src/fleet/model-marks.js", "src/fleet/team-directory.js"] },
];
export const TARGET = "plugins/black4/plugin.js";
export const begin = (name) => `// ---- ${name}: stamped from src/${name}/ by \`npm run build\`; edit it there ----`;
export const end = (name) => `// ---- end ${name} ----`;

const root = new URL("..", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

/** `text` with the module's block replaced by `body`, or null without a block. */
export function stampModule(text, name, body) {
  const at = text.indexOf(begin(name));
  if (at < 0) return null;
  const stop = text.indexOf(end(name), at);
  if (stop < 0) throw new Error(`the ${name} block starts but never ends (${end(name)})`);
  return `${text.slice(0, at)}${begin(name)}\n${body.trimEnd()}\n${text.slice(stop)}`;
}
export const moduleBody = (module) => module.files.map((file) => read(file).trimEnd()).join("\n\n");

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const check = process.argv.includes("--check");
  let text = read(TARGET);
  const original = text;
  for (const module of MODULES) {
    const next = stampModule(text, module.name, moduleBody(module));
    if (next === null) { console.error(`${TARGET} has no ${module.name} block (${begin(module.name)})`); process.exit(1); }
    text = next;
  }
  const staffPath = "plugins/staff/plugin.js";
  const roadmapSource = read("src/roadmap/plugin.js");
  const roadmapStart = roadmapSource.indexOf('const PLUGIN = "black4.roadmap";');
  if (roadmapStart < 0) throw new Error("The Roadmap entry point is missing.");
  const coreRoadmapBody = roadmapSource.slice(roadmapStart)
    .replace('const PLUGIN = "black4.roadmap";', 'const PLUGIN = "ai.black4";')
    .replace(/^export /gm, "");
  text = stampModule(text, "roadmap", `function applyCoreRoadmap(ctx, mount) {\n${coreRoadmapBody.trimEnd()}\napply(ctx, mount);\n}`);
  if (text === null) { console.error(`${TARGET} has no roadmap block (${begin("roadmap")})`); process.exit(1); }
  const roadmap = roadmapSource.slice(roadmapStart)
    .replace('const PLUGIN = "black4.roadmap";', 'const PLUGIN = "ai.black4.staff";')
    .replace(/^export /gm, "");
  const staff = [
    "// Generated by src/build.mjs. Edit src/staff, src/fleet or the Roadmap source.",
    `// ---- buzz-ui kit: stamped from kit/buzz-ui.js by \`npm run kit\`; edit it there ----\n${read("kit/buzz-ui.js").trimEnd()}\n// ---- end buzz-ui kit ----`,
    read("src/staff/entry.js").trimEnd(),
    read("src/updates/watch.js").trimEnd(),
    moduleBody({ files: [...sharedFleet, "src/fleet/model.js", "src/fleet/quotas.js", "src/fleet/logos.js", "src/fleet/subscriptions.js", "src/fleet/scout.js", "src/fleet/data.js", "src/fleet/ui.js", "src/fleet/part.js"] }),
    `function applyStaffRoadmap(ctx) {\n${roadmap.trimEnd()}\napply(ctx);\n}\n`,
  ].join("\n\n");
  const pluginQaPath = "plugins/plugin-qa/plugin.js";
  const pluginQa = [
    "// Generated by src/build.mjs. Edit src/plugin-qa.",
    [BEGIN, read("kit/buzz-ui.js").trimEnd(), END].join("\n"),
    moduleBody({ files: ["src/plugin-qa/entry.js", "src/plugin-qa/policy.js", "src/plugin-qa/settings.js", "src/plugin-qa/tools.js", "src/plugin-qa/act.js", "src/plugin-qa/capture.js", "src/plugin-qa/dashboard.js"] }),
    "",
  ].join("\n\n");
  let stale = false;
  const outputs = [
    [TARGET, original, text],
    [staffPath, check ? read(staffPath) : null, staff],
    [pluginQaPath, check ? read(pluginQaPath) : null, pluginQa],
  ];
  for (const [path, before, after] of outputs) {
    if (before === after) continue;
    if (check) { console.error(`${path} holds an old copy of src/: run npm run build`); stale = true; }
    else { writeFileSync(new URL(path, root), after); console.log(`built ${path}`); }
  }
  if (stale) process.exit(1);
}
