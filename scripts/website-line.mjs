// Every pull request says what black4.ai should show for it, so nothing ships
// without reaching the website's feature carousel. Run by
// .github/workflows/website-line.yml with the description in PR_BODY.
import { pathToFileURL } from "node:url";

/** The cards on black4.ai. A change that announces a new one adds it here. */
export const FEATURES = ["money-map", "context", "agents", "reviews", "goals", "jobs", "reports", "skills", "tools", "data", "numbers", "company", "roadmap"];

const HOW = `Add one of these lines to the pull request description:
  Website: reviews - One plain sentence customers will understand.
  Website: new notes "Notes" - What the new feature does, in one sentence.
  Website: none
Features: ${FEATURES.join(", ")}. Add a new one to FEATURES in scripts/website-line.mjs.`;

/** What is wrong with the description, or null when the website can read it. */
export function websiteProblem(body) {
  // A bare address is prose, not an answer.
  const lines = ((body ?? "").replace(/<!--[\s\S]*?-->/g, "").match(/^Website:.*$/gim) ?? [])
    .filter(line => !/^Website:\s*https?:/i.test(line));
  if (!lines.length) return `There is no "Website:" line.\n${HOW}`;
  const isNone = line => /^Website:\s*none\.?\s*$/i.test(line);
  if (lines.length > 1 && lines.some(isNone)) return `"Website: none" can't sit beside another Website line.\n${HOW}`;
  for (const line of lines) {
    if (isNone(line)) continue;
    const match = line.replace(/^Website:\s*/i, "").trim().match(/^(?:new\s+([a-z][a-z-]*)\s+"[^"]+"|([a-z][a-z-]*))\s+[-–—]\s+\S.*$/);
    if (!match) return `The website can't read this line: ${line}\n${HOW}`;
    const feature = match[1] ?? match[2];
    if (!FEATURES.includes(feature)) return `The website has no "${feature}" card.\n${HOW}`;
  }
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problem = websiteProblem(process.env.PR_BODY);
  if (problem) { console.error(problem); process.exit(1); }
  console.log("The website line is readable.");
}
