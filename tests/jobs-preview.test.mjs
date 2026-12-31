import assert from "node:assert/strict";
import test from "node:test";
import { readJobs, sampleJobs } from "./fixtures/jobs/adapter.js";
import { customers, templates, owners, agents } from "./fixtures/jobs/examples.js";
import { matchingJobs } from "./fixtures/jobs/screen.js";

const jobs = sampleJobs(customers, templates, owners, agents);
test("one job across multiple channels, no channel requirement or cross-customer merge", () => {
  const base = { business_id: 1, job_id: 42, name: "Check stock" };
  const rows = readJobs({ records: [{ ...base, channels: ["east"] }, { ...base, channels: ["west"] },
    { ...base, business_id: 2 }] });
  assert.equal(rows.length, 2);
  assert.notEqual(rows[0].key, rows[1].key);
  assert.equal(rows[0].approver, "Unknown");
});

test("one list, combined filters, parts search, empty results and last job", () => {
  assert.equal(new Set(jobs.map(job => job.key)).size, 200);
  assert.equal(matchingJobs(jobs, { customer: customers[0], owner: owners[0], query: "" }).length, 2);
  assert.deepEqual(matchingJobs(jobs, { query: " Fern PHOTOS " }), [jobs[0]]);
  assert.deepEqual(matchingJobs(jobs, { query: "Missing" }), []);
  assert.deepEqual(matchingJobs(jobs, { query: "maple links" }), [jobs.at(-1)]);
  assert.equal(matchingJobs(jobs, { query: "needs an agent" }).length, 40);
});

test("scheduled, requested, waiting, unassigned, off and completed jobs convey different timing", () => {
  assert.equal(jobs[0].parts.length, 4);
  assert.match(jobs[0].timing[1], /Studio team/);
  assert.equal(jobs[1].timing[0], "Next run");
  assert.equal(jobs[2].timing[1], "Someone to ask");
  assert.equal(jobs[3].state, "Needs an agent");
  assert.equal(jobs[3].output, "No output yet");
  assert.equal(jobs[4].timing[0], "Finished");
  assert.equal(jobs[6].state, "Off");
  assert.deepEqual(new Set(jobs.map(job => job.approver)), new Set(["Noel Pike", "Anyone", "Merchandising team", "Mina Reed", "Leo Bay", "Ari Moss", "Iris Vale"]));
});
