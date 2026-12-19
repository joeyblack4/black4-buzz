// Every pull request says what black4.ai should show for it, so nothing ships
// without reaching the website's feature carousel. Run by
// .github/workflows/website-line.yml with the description in PR_BODY.
import { pathToFileURL } from "node:url";

const HOW = `Add one of these lines to the pull request description:
  Website: reviews - One plain sentence customers will understand.
  Website: new notes "Notes" - What the new feature does, in one sentence.
  Website: none`;

/** What is wrong with the description, or null when the website can read it. */
export function websiteProblem(body) {
  const lines = (body ?? "").replace(/<!--[\s\S]*?-->/g, "").match(/^Website:.*$/gim) ?? [];
  if (!lines.length) return `There is no "Website:" line.\n${HOW}`;
  for (const line of lines) {
    const text = line.replace(/^Website:\s*/i, "").trim();
    if (/^none\.?$/i.test(text) || /^(?:new\s+[a-z][a-z-]*\s+"[^"]+"|[a-z][a-z-]*)\s+[-–—]\s+\S.*$/.test(text)) continue;
    return `The website can't read this line: ${line}\n${HOW}`;
  }
  return null;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problem = websiteProblem(process.env.PR_BODY);
  if (problem) { console.error(problem); process.exit(1); }
  console.log("The website line is readable.");
}
