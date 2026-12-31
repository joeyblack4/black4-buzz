import assert from "node:assert/strict";
import test from "node:test";
import { readJobs, sampleJobs } from "./fixtures/jobs/adapter.js";
import { customers, templates, owners, agents } from "./fixtures/jobs/examples.js";
import { matchingJobs, runHistory } from "./fixtures/jobs/screen.js";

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

test("show a single run and a missed latest run separately from earlier output", () => {
  const [guide] = matchingJobs(jobs, { query: "Fern gift" });
  assert.deepEqual(runHistory(guide, guide.runs[0]), {
    label: "Last run · Dec 30 · Done", single: true, report: null });
  const [late] = matchingJobs(jobs, { query: "Fern links" });
  assert.deepEqual(runHistory(late, late.runs.at(-1)), {
    label: "Recent runs · Jan 1 · Missed", single: false, report: "No run recorded." });
  assert.equal(runHistory(late, late.runs.at(-2)).report, late.full);
  assert.equal(runHistory(guide, undefined), null);
});

test("a schedule can expire while the job is still open", () => {
  const records = ["Schedule ended", "Ran out of time"].map((status, job_id) => ({
    job_id, status, start_kind: "schedule", due_text: "Jan 5", hold_reason: job_id ? "A decision" : null }));
  const [parent, waiting] = readJobs({ records });
  assert.equal(parent.state, "Schedule ended");
  assert.equal(parent.ended, false);
  assert.equal(parent.timing, null);
  assert.equal(waiting.state, "Ran out of time");
  assert.equal(waiting.ended, false);
  assert.deepEqual(waiting.timing, ["Waiting for", "A decision"]);
});

test("an absent agent cannot mask an unresolved send or progress on a parent", () => {
  for (const status of ["Check what happened", "Needs help", "Ready to close", "Under way", "Running", "Late", "Waiting", "Unknown"]) {
    const [row] = readJobs({ records: [{ job_id: 4, status, hold_reason: "Verify delivery" }] });
    assert.equal(row.state, status);
    assert.deepEqual(row.timing, ["Waiting for", "Verify delivery"]);
  }
  const [late] = matchingJobs(jobs, { query: "Maple links" });
  assert.match(late.missed, /Jan 1/);
  assert.match(late.timing[1], /Jan 2/);
});

test("only children with an accessible top-level parent leave the unfiltered list", () => {
  const records = [
    { job_id: 0, business_id: 1, name: "Top" },
    { job_id: 1, business_id: 1, part_of: 0, name: "Part" },
    { job_id: 2, business_id: 1, part_of: 1, name: "Deep" },
    { job_id: 3, business_id: 2, part_of: 0, name: "Other" },
    { job_id: 4, business_id: 1, part_of: 9, name: "Orphan" },
  ];
  const all = readJobs({ records });
  assert.deepEqual(matchingJobs(all, { query: "" }).map(x => x.title), ["Top", "Deep", "Other", "Orphan"]);
  assert.equal(all[0].parts[0], all[1]);
  assert.equal(all[1].parts.length, 0);
  assert.equal(all[3].parentTitle, undefined);
});
