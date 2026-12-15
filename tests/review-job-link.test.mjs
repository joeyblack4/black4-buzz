// A review names the job behind it and leads back to it, for a customer too.
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";

const { reviewJobs, reviewJobOf } = await import(`data:text/javascript;base64,${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url)).toString("base64")}`);
const answer = (reviews) => ({ content: [{ type: "text", text: JSON.stringify({ businessId: "biz", reviews }) }] });

test("the job comes from the review itself when Black 4 names it", () => {
  assert.deepEqual(reviewJobOf({ job: { jobId: "sw_1", jobName: "Menu check" } }), { id: "sw_1", name: "Menu check" });
  assert.deepEqual(reviewJobOf({ origin: { kind: "job", job: { jobId: "sw_2", jobName: "Price watch" } } }), { id: "sw_2", name: "Price watch" });
  assert.equal(reviewJobOf({ origin: { kind: "request", requestedBy: "Dana" } }), null);
});

test("otherwise the business's list names it, read once for every review on it", async () => {
  let reads = 0, now = 1e6;
  const jobs = reviewJobs(async (name, args) => {
    reads += 1;
    assert.equal(name, "list_reviews");
    assert.equal(args.businessId, "biz");
    return answer([{ id: "rv_1", job: { id: "sw_1", name: "Menu check" } }, { id: "rv_2", job: null }]);
  }, { now: () => now });
  const [first, second] = await Promise.all([jobs.find("biz", "rv_1"), jobs.find("biz", "rv_2")]);
  assert.deepEqual(first, { id: "sw_1", name: "Menu check" });
  assert.equal(second, null);
  assert.equal(await jobs.find("biz", "rv_9"), null);
  assert.equal(reads, 1);
  now += 61_000;
  await jobs.find("biz", "rv_9");
  assert.equal(reads, 2, "a review that arrived since is looked for again");
});

test("a failed read leaves the review without a job, and signing out forgets the last account's", async () => {
  const failing = reviewJobs(async () => { throw new Error("offline"); });
  assert.equal(await failing.find("biz", "rv_1"), null);
  let release;
  const jobs = reviewJobs(() => new Promise((done) => { release = done; }));
  const late = jobs.find("biz", "rv_1");
  jobs.reset();
  release(answer([{ id: "rv_1", job: { id: "sw_1", name: "Menu check" } }]));
  assert.equal(await late, null);
  assert.equal(jobs.peek("biz", "rv_1"), null);
});

test("a review opened from its job names it before any read", () => {
  const jobs = reviewJobs(async () => assert.fail("no read needed"));
  jobs.note("biz", "rv_old", { id: "sw_1", name: "Menu check" });
  assert.deepEqual(jobs.peek("biz", "rv_old"), { id: "sw_1", name: "Menu check" });
});
