// Goals and jobs: Black 4 may write each job once and let goals name it by id. Every screen reads both shapes the same.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const copy = join(mkdtempSync(join(tmpdir(), "goals-whole-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { workStore, workAllJobs, workGoalsWhole };`);
const { workStore, workAllJobs, workGoalsWhole } = await import(pathToFileURL(copy));

const job = (id, over = {}) => ({ id, name: id, kind: "recurring", status: "active", health: "on_time", goalPaths: [], ...over });
const sweep = job("sweep", { goalPaths: ["goals/a.md", "goals/b.md"] }), triage = job("triage"), report = job("report", { goalPaths: ["goals/b.md"] });
const whole = { businessId: "larkfield", goals: [{ path: "goals/a.md", title: "A", jobs: [sweep] }, { path: "goals/b.md", title: "B", jobs: [sweep, report] }, { path: "goals/c.md", title: "C", jobs: [] }], unlinkedJobs: [triage], gaps: { jobsNotHealthy: [] } };
const once = { businessId: "larkfield", jobs: [sweep, report, triage], goals: [{ path: "goals/a.md", title: "A", jobIds: ["sweep"] }, { path: "goals/b.md", title: "B", jobIds: ["sweep", "report"] }, { path: "goals/c.md", title: "C", jobIds: [] }], unlinkedJobIds: ["triage"], gaps: { jobsNotHealthy: [] } };

test("jobs written once read exactly like jobs written under every goal", () => {
  assert.deepEqual(workGoalsWhole(once), whole);
  assert.equal(workGoalsWhole(whole), whole, "an answer with the jobs in place isn't touched");
  assert.deepEqual(workAllJobs(once).map((one) => one.id), workAllJobs(whole).map((one) => one.id));
  assert.equal(workGoalsWhole(null), null);
});

test("a goal that names a job the answer doesn't hold leaves it out", () => {
  assert.deepEqual(workGoalsWhole({ jobs: [sweep], goals: [{ path: "goals/a.md", jobIds: ["sweep", "gone"] }] }), { goals: [{ path: "goals/a.md", jobs: [sweep] }], unlinkedJobs: [] });
});

test("every way a screen reads goals gives them their jobs", async () => {
  const called = workStore(async () => once);
  assert.deepEqual(await called.loadGoals("larkfield"), whole);
  const synced = workStore(async () => { throw new Error("not asked"); }, { sync: async () => ({ data: { goalsAndJobs: once } }) });
  assert.deepEqual(await synced.loadGoals("larkfield"), whole);
  const fallen = workStore(async () => once, { sync: async () => { throw Object.assign(new Error("down"), { status: 503 }); } });
  assert.deepEqual(await fallen.loadGoals("larkfield"), whole);
});
