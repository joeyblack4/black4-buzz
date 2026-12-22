// Who reviews a decision, and who carries it out: a person's choices, saved as Black 4 confirms them.
import test from "node:test";
import assert from "node:assert/strict";
import { freshPlugin, fakeReviews, settle } from "./fakes.mjs";

const plugin = await freshPlugin();
const { reviewCarry, reviewCarrierState, reviewStillRuns, reviewData, APP_ONLY_TOOLS, decides } = plugin;
const review = { businessId: "business-crumb", assetId: "rv_bakery" };
const wire = (value) => ({ structuredContent: { data: value }, content: [{ type: "text", text: JSON.stringify({ data: value }) }] });
const refused = (code, message) => ({ isError: true, structuredContent: { error: { code, message } }, content: [{ type: "text", text: JSON.stringify({ error: { code, message } }) }] });
const follow = (patch = {}) => ({ assetId: "rv_bakery", revision: 4, executor: { actorId: "a1", deploymentId: null, agent: "Oven", kind: "harness", state: "not_checking", lastCheckAt: null }, canClaim: true, standingJob: null,
  targets: [{ id: "t1", actorId: "a2", deploymentId: null, name: "Baker" }, { id: "t2", actorId: "a3", deploymentId: "dep_1", name: "Porter" }], ...patch });

const PEOPLE = [{ userId: "user_mira", name: "Mira", detail: "Marketing", isStaff: false }, { userId: "user_sam", name: "Sam", detail: "Black 4", isStaff: true }];
/** A review store over the fake server, which assigns as Platform Control does. */
async function assigning({ answer, people = PEOPLE } = {}) {
  const server = fakeReviews();
  const asked = [];
  Object.assign(server.review, { canAssign: true, assigneeUserId: null, assigneeName: null, assignedToMe: false });
  const store = reviewData(async (name, args) => {
    if (name === "assign_review") {
      asked.push(args);
      const said = answer?.(args);
      if (said) return said;
      Object.assign(server.review, { assigneeUserId: args.assigneeUserId, assigneeName: PEOPLE.find((one) => one.userId === args.assigneeUserId)?.name ?? null, assignedToMe: args.assigneeUserId === "user_sam" });
      return wire({ review: { ...args, assigneeName: server.review.assigneeName, assigneeEmail: null, assignedToMe: server.review.assignedToMe }, next: "Saved." });
    }
    const { result } = server.handle(name, args);
    if (name === "open_review") result._meta["ai.black4/review-card"].assignableReviewers = people;
    return result;
  });
  const opened = await store.open(review);
  return { store, server, asked, opened, now: () => store.cachedReview(review.businessId, review.assetId) };
}

test("a person gives a review to someone, and takes it back", async () => {
  const { store, asked, opened, now } = await assigning();
  assert.equal(store.canAssign(opened), true);
  assert.deepEqual(store.assignableReviewers(opened), [{ id: "", label: "Unassigned" }, { id: "user_mira", label: "Mira", detail: "Marketing" }, { id: "user_sam", label: "Sam", detail: "Black 4" }]);
  assert.deepEqual(await store.assign(opened, "user_sam"), { ok: true });
  assert.equal(now().assigneeName, "Sam");
  assert.equal(now().assignedToMe, true);
  await store.assign(now(), "");
  assert.equal(now().assigneeUserId, null);
  assert.deepEqual(asked.map((args) => args.assigneeUserId), ["user_sam", null]);
});

test("whoever has it stays in the menu even when Black 4 no longer lists them", async () => {
  const { store, opened } = await assigning({ people: [] });
  const options = store.assignableReviewers({ ...opened, assigneeUserId: "user_gone", assigneeName: "Robin" });
  assert.deepEqual(options.at(-1), { id: "user_gone", label: "Robin" });
});

test("a change Black 4 refused, or didn't confirm, leaves the reviewer as they were", async () => {
  for (const answer of [() => refused("invalid_assignee", "That person left."), () => wire({ ok: true }), () => wire({ review: { assetId: "rv_bakery", assigneeUserId: "user_mira" } })]) {
    const { store, opened, now } = await assigning({ answer });
    assert.deepEqual(await store.assign(opened, "user_sam"), { ok: false });
    assert.equal(now().assigneeUserId, null);
    assert.equal(store.assignStatus(opened).state, "failed");
    assert.ok(store.assignStatus(opened).message);
  }
});

test("nobody is asked to review what is already decided, shelved or not theirs to give", async () => {
  const { store, opened } = await assigning();
  const decided = opened.items.map((item) => ({ ...item, decidable: false, status: "decided", decision: { verdict: "approved" } }));
  assert.equal(store.canAssign({ ...opened, items: decided }), false);
  assert.equal(store.canAssign({ ...opened, shelved: { by: "Mira" } }), false);
  assert.equal(store.canAssign({ ...opened, canAssign: false }), false);
  assert.equal(store.canAssign({ ...opened, decideIn: "reviews" }), false);
});

test("an answer for the sign-in before is dropped", async () => {
  let finish;
  const { store, opened } = await assigning({ answer: () => new Promise((resolve) => { finish = resolve; }) });
  const saving = store.assign(opened, "user_sam");
  store.reset();
  finish(wire({ review: { assetId: "rv_bakery", assigneeUserId: "user_sam" } }));
  assert.equal(await saving, null);
  assert.equal(store.assignStatus(opened), null);
  assert.deepEqual(store.assignableReviewers(opened), [{ id: "", label: "Unassigned" }]);
});

test("an agent can't choose the reviewer", () => {
  assert.ok(APP_ONLY_TOOLS.includes("assign_review"));
  assert.equal(decides("call_tool", { name: "assign_review", arguments: {} }), true);
});

test("approved work goes to the agent the person picked, at the revision they saw", async () => {
  const asked = [];
  let held = follow();
  const carry = reviewCarry(async (name, args) => {
    if (name === "hand_off_review") { asked.push(args); held = follow({ revision: 5, executor: { ...held.executor, agent: args.executor, state: "checking" } }); return wire({ assetId: args.assetId, executor: args.executor, revision: 5, openDecisions: 1 }); }
    return wire(held);
  });
  await carry.read(review);
  assert.equal(await carry.hand(review, held.targets[0], " Oven is off "), true);
  assert.deepEqual(asked[0], { ...review, executor: "Baker", expectedRevision: 4, executorActorId: "a2", reason: "Oven is off" });
  assert.equal(carry.state(review).data.executor.agent, "Baker");
  assert.equal(carry.state(review).handed, "Baker");
  await carry.hand(review, held.targets[1]);
  assert.equal(asked[1].executorDeploymentId, "dep_1");
  assert.equal(asked[1].executorActorId, undefined);
  assert.equal(asked[1].expectedRevision, 5);
  await carry.hand(review, { name: "  Night Shift " });
  assert.equal(asked[2].executor, "Night Shift");
  assert.equal(asked[2].notChecking, true, "a typed name may not be checking now");
});

test("a hand-off Black 4 refused says why and shows who really has it", async () => {
  let reads = 0;
  const carry = reviewCarry(async (name) => {
    if (name === "hand_off_review") return refused("review_executor_conflict", "The executor changed.");
    reads += 1;
    return wire(follow(reads > 1 ? { revision: 6, executor: { actorId: "a9", agent: "Porter", state: "checking" } } : {}));
  });
  await carry.read(review);
  assert.equal(await carry.hand(review, { name: "Baker" }), false);
  await settle();
  const { problem, data, handed } = carry.state(review);
  assert.match(problem, /executor changed/);
  assert.equal(data.executor.agent, "Porter");
  assert.equal(handed, "");
});

test("an answer without who has it is a failure, never nobody", async () => {
  const carry = reviewCarry(async () => wire({ ok: true }));
  await carry.read(review);
  assert.ok(carry.state(review).error);
  assert.equal(carry.state(review).data, null);
  assert.equal(await carry.hand(review, { name: "Baker" }), false);
});

test("how the agent stands, and when it matters", () => {
  const now = Date.parse("2026-12-16T12:00:00Z");
  const at = (patch, job = null) => reviewCarrierState({ executor: { state: "not_checking", lastCheckAt: null, ...patch }, standingJob: job }, now);
  assert.deepEqual(at({ state: "checking", lastCheckAt: "2026-12-16T11:59:00Z" }), { tone: "good", label: "Picking up work", detail: "Last checked Black 4 1 minute ago" });
  assert.equal(at({ lastCheckAt: "2026-12-13T12:00:00Z" }).detail, "Last checked Black 4 3 days ago");
  assert.equal(at({}).detail, "Black 4 has no record of it checking for work");
  assert.equal(at({}, { scheduled: true, jobName: "Weekly menu", scheduleSummary: "Mondays" }).label, "Runs on a schedule");
  assert.equal(at({ state: "unavailable" }).tone, "bad");
  for (const [decision, runs] of [[{ verdict: "approved", executionStatus: "blocked" }, true], [{ verdict: "approved" }, true], [{ verdict: "approved", executionStatus: "completed" }, false],
    [{ verdict: "approved", executionStatus: "pending", withdrawn: true }, false], [{ verdict: "rejected" }, false], [null, false]]) assert.equal(reviewStillRuns(decision), runs);
});

test("work nobody has finished opens who does it, unless that would take the room of the work beside it: then its line says so", () => {
  const h = (type, props, ...children) => ({ type, props: { ...props, children } });
  const { Carrier } = plugin.reviewCarryScreens({ createElement: h }, {}, { ui: { Disclosure: "disclosure" } });
  const at = (props) => { const { defaultOpen, summary } = Carrier({ review: { businessId: "b", assetId: "a" }, decision: { verdict: "approved" }, ...props }).props; return [defaultOpen, summary]; };
  assert.deepEqual(at({ stuck: true }), [true, "Not finished yet"]);
  assert.deepEqual(at({ stuck: true, open: false }), [false, "Not finished yet"]);
  assert.deepEqual(at({}), [false, undefined]);
});
