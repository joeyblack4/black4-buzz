import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const MARKER = "<!-- black4-pr-attribution -->";
const REVIEW_STATES = new Map([
  ["APPROVED", "Approved"],
  ["CHANGES_REQUESTED", "Requested changes"],
  ["COMMENTED", "Commented"],
  ["DISMISSED", "Dismissed"],
]);

// Attribution is supplied by contributors. Only copy short public labels.
// GitHub's actor, review state and commit are separate from these labels.
function field(body, name) {
  const lines = (body ?? "").replace(/<!--[^]*?-->/g, "").split(/\r?\n/);
  const prefixes = [name + ":", "- " + name + ":"];
  const matching = lines.filter(line => prefixes.some(prefix => line.startsWith(prefix)));
  if (matching.length !== 1) return "";
  const line = matching[0];
  const value = line.slice(line.indexOf(":") + 1).trim().replaceAll("`", "");
  return /^[\p{L}\p{N} ._()\/-]{1,100}$/u.test(value) ? value : "";
}

function actor(user) {
  const login = user?.login;
  if (!login || !/^[A-Za-z0-9-]{1,100}(\[bot\])?$/.test(login)) return "Unavailable";
  const handle = login.replace(/\[bot\]$/, "");
  const path = login.endsWith("[bot]") ? "apps/" + handle : handle;
  return "[`" + login + "`](https://github.com/" + path + ")";
}

function timestamp(value) {
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) ? value : "";
}

export function mergeAttribution(pr, reviews, commit, repo) {
  const agent = field(pr.body, "Agent");
  const owner = field(pr.body, "Human owner");
  const area = field(pr.body, "Work area");
  const mergeAgent = field(commit.commit.message, "Merge-agent");
  const submitted = reviews.filter(review => REVIEW_STATES.has(review.state));
  const hasAgent = Boolean(agent || mergeAgent || submitted.some(review => field(review.body, "Review-agent")));
  const base = "https://github.com/" + repo;
  const link = base + "/pull/" + pr.number;
  const lines = [
    MARKER,
    "### Merge attribution",
    "",
    "- GitHub PR author · " + actor(pr.user),
    "- GitHub merger · " + actor(pr.merged_by),
    "- Merge commit · [`" + commit.sha.slice(0, 12) + "`](" + base + "/commit/" + commit.sha + ")",
  ];
  if (timestamp(pr.merged_at)) lines.push("- Merged at · " + pr.merged_at);
  if (agent) lines.push("- Author agent (declared) · " + agent);
  if (owner) lines.push("- Human owner (declared) · " + owner);
  if (area) lines.push("- Work area · " + area);
  if (hasAgent) lines.push("- Merge agent (declared) · " + (mergeAgent || "Unavailable"));
  lines.push("", "**Submitted GitHub reviews**", "");
  for (const review of submitted) {
    const reviewAgent = field(review.body, "Review-agent");
    const reviewOwner = field(review.body, "Review-owner");
    const attribution = [reviewAgent && "agent " + reviewAgent, reviewOwner && "on behalf of " + reviewOwner].filter(Boolean).join(", ");
    const sha = review.commit_id;
    const revision = /^[0-9a-f]{40}$/.test(sha) ? " on `" + sha.slice(0, 12) + "`" : "";
    const state = REVIEW_STATES.get(review.state);
    const label = Number.isSafeInteger(review.id) ? "[" + state + "](" + link + "#pullrequestreview-" + review.id + ")" : state;
    const time = timestamp(review.submitted_at);
    const details = [actor(review.user), label + revision, time, attribution && "declared " + attribution].filter(Boolean);
    lines.push("- " + details.join(" · "));
  }
  if (!submitted.length) lines.push("- GitHub records no submitted reviews.");
  return { hasAgent, body: lines.join("\n") };
}

function gh(args, input) {
  return execFileSync("gh", args, { input, encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

function get(endpoint) {
  return JSON.parse(gh(["api", endpoint]));
}

function list(endpoint) {
  return JSON.parse(gh(["api", "--paginate", "--slurp", endpoint])).flat();
}

function main() {
  const [number, mode] = process.argv.slice(2);
  const repo = process.env.GITHUB_REPOSITORY ?? "joeyblack4/black4-buzz";
  if (!/^[1-9][0-9]*$/.test(number ?? "") || (mode !== undefined && mode !== "--publish")) {
    throw new Error("Usage: node scripts/pr-attribution.mjs <merged PR number> [--publish]");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new Error("Invalid GitHub repository.");
  const root = "repos/" + repo;
  const pull = root + "/pulls/" + number;
  const pr = get(pull);
  if (!pr.merged || pr.base.ref !== "main") throw new Error("The PR must already be merged to main.");
  const commit = get(root + "/commits/" + pr.merge_commit_sha);
  const record = mergeAttribution(pr, list(pull + "/reviews?per_page=100"), commit, repo);
  if (mode === undefined) {
    console.log(record.body);
    return;
  }
  if (!record.hasAgent) return;
  const comments = root + "/issues/" + number + "/comments";
  const existing = list(comments + "?per_page=100").find(comment =>
    comment.user?.login === "github-actions[bot]" && comment.body?.startsWith(MARKER + "\n")
  );
  if (existing) return;
  gh(["api", "--method", "POST", comments, "--input", "-"], JSON.stringify({ body: record.body }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
