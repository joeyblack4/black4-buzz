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

test("200 top-level jobs, searchable parts and customer-specific parents", () => {
  const main = matchingJobs(jobs, { query: "" });
  assert.equal(main.length, 200);
  assert.equal(new Set(jobs.map(job => job.key)).size, 280);
  assert.equal(matchingJobs(jobs, { customer: customers[0], owner: owners[0], query: "" }).length, 4);
  const [part] = matchingJobs(jobs, { query: " Fern PHOTOS " });
  assert.equal(part.parentKey, main[0].key);
  assert.equal(part.person, "Leo Bay");
  assert.equal(main[0].parts[2], part);
  assert.equal(main[0].parts.length, 4);
  assert.deepEqual(matchingJobs(jobs, { query: "Missing" }), []);
  assert.deepEqual(matchingJobs(jobs, { query: "maple links" }), [main.at(-1)]);
  assert.equal(matchingJobs(jobs, { state: "Needs an agent", query: "" }).length, 40);
  assert.equal(matchingJobs(jobs, { state: "Needs help", query: "" }).length, 20);
});

test("use the server status, never infer it from cadence, and distinguish a person from an owner", () => {
  function job(fields) {
    return readJobs({ records: [{ job_id: 1, business_id: 1, start_kind: "schedule", assigned_agent: "Pip", ...fields }] })[0];
  }
  for (const status of ["Done", "Put away", "Needs an agent", "Ready to close", "Under way", "Not started",
    "Paused", "Running", "Needs help", "Check what happened", "Late", "Trying again", "Up next", "Waiting", "With a person", "On"]) {
    assert.equal(job({ status }).state, status);
  }
  for (const status of ["Done", "Put away"]) {
    assert.equal(job({ status, assigned_agent: null }).state, status);
  }
  assert.equal(job({ status: "Paused", assigned_agent: null, owner_name: "Noel" }).state, "Needs an agent");
  assert.equal(job({ status: "Paused", assigned_agent: null, assigned_person: "Noel" }).state, "Needs an agent");
  const person = job({ start_kind: "once", status: "With a person", assigned_agent: null, assigned_person: "Noel" });
  assert.equal(person.state, "With a person");
  assert.equal(person.person, "Noel");
  assert.equal(person.owner, "");
  assert.equal(person.timing, null);
});

test("output and history remain distinct from timing and status", () => {
  const main = matchingJobs(jobs, { query: "" });
  assert.equal(main[1].timing[0], "Next run");
  assert.equal(main[1].runs.at(-1).report, main[1].full);
  assert.equal(main[2].timing[1], "Someone to ask");
  assert.equal(main[3].goal, null);
  assert.equal(main[4].state, "Done");
  assert.equal(main[5].state, "Needs help");
  assert.equal(main[7].state, "Check what happened");
  assert.equal(main[9].state, "Late");
});
