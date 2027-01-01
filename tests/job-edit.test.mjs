// Editing and copying a job in the workspace: what the form reads, what it sends, and who gets it. Fictional data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { jobTimes, jobScheduleFrom, jobScheduleSaid, jobMayEdit, jobMayRecord, jobDraft, jobDraftProblem, jobChanges, jobConflictWords, jobChangedSaid, jobSetupSaid, jobsAccess, workspaceCall } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "job-edit-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { workStore, jobEditScreens };`);
const { workStore, jobEditScreens } = await import(pathToFileURL(copy));

const ZONE = "America/New_York", ADMIN = { staff: false, manage: true, run: true, people: true, email: "pat@example.com" };
const job = (over = {}) => ({ id: "sw_1", kind: "recurring", name: "Weekly ads check", instructions: "Check the week.", skills: ["ads"], goalPaths: ["goals/grow.md"], contextPaths: ["brand/voice.md"],
  allActive: false, businessIds: ["larkfield"], approval: "review", schedule: { times: ["09:00"], days: [1], timezone: ZONE }, endsAt: null, version: 4, owner: "pat@example.com", ...over });
const change = (from, edit, id = "larkfield") => jobChanges(from, { ...jobDraft(from, id), ...edit }, id);

test("times are read the way people write them, and an unclear one is asked about", () => {
  assert.deepEqual(jobTimes("4:30 pm, 8am and 17:15").times, ["08:00", "16:30", "17:15"]);
  assert.deepEqual(jobTimes("12 AM, 12pm, 12:05 a.m.").times, ["00:00", "00:05", "12:00"]);
  assert.deepEqual(jobTimes("9:00, 09:00").times, ["09:00"], "the same time once");
  assert.match(jobTimes("9").problem, /morning or the evening/);
  for (const bad of ["25:00", "13pm", "0am", "noonish", "9:75"]) assert.match(jobTimes(bad).problem, /isn't a time/, bad);
  assert.match(jobTimes(" , ").problem, /at least one time/);
});

test("a schedule reads back in words, naming the zone only when it isn't the viewer's", () => {
  assert.equal(jobScheduleSaid({ times: ["09:00", "16:30"], days: [1, 2, 3, 4, 5], timezone: ZONE }, ZONE), "Weekdays at 9:00 AM and 4:30 PM.");
  assert.equal(jobScheduleSaid({ times: ["12:00"], days: [1, 4], timezone: "UTC" }, ZONE), "Mondays and Thursdays at 12:00 PM, UTC.");
  assert.match(jobScheduleSaid({ times: ["12:00"] }, ZONE), /^Every day at 12:00 PM, Pacific Time/, "a schedule without a zone runs on Platform Control's default");
  assert.equal(jobScheduleSaid({ everyMinutes: 120 }), "Every 2 hours, day and night.");
  assert.match(jobScheduleSaid(null), /only when you or an agent asks/);
  assert.match(jobScheduleFrom({ way: "times", times: "9am", days: [], zone: ZONE }).problem, /at least one day/);
  assert.deepEqual(jobScheduleFrom({ way: "times", times: "9am", days: [0, 1, 2, 3, 4, 5, 6], zone: ZONE }).schedule, { times: ["09:00"], timezone: ZONE });
});

test("what a job delivers and why it exists are saved, cleared and copied", async () => {
  const told = job({ summary: "Right prices every Monday.", why: "Regulars kept calling." });
  assert.deepEqual(change(told, {}), {});
  assert.deepEqual(change(job(), { why: " Regulars kept calling. " }), { why: "Regulars kept calling." });
  assert.deepEqual(change(told, { summary: " ", why: "" }), { summary: null, why: null }, "cleared, not left as it was");
  assert.match(jobConflictWords(told, { ...told, why: "Because." }, { why: "Mine" }, "larkfield"), /including why it exists/);
});

test("saving sends only what changed", () => {
  assert.deepEqual(change(job(), {}), {}, "opening and saving changes nothing");
  assert.deepEqual(change(job({ schedule: { times: ["09:00"] } }), {}), {}, "nor does a schedule that names no zone or days");
  assert.deepEqual(change(job({ skills: ["b", "a"] }), { skills: ["a", "b"] }), {}, "order is not a change");
  assert.deepEqual(change(job(), { name: " Ads ", asks: false }), { name: "Ads", approval: "auto" });
  const draft = jobDraft(job(), "larkfield").schedule;
  assert.deepEqual(change(job(), { schedule: { ...draft, way: "every", every: 30 } }), { schedule: { everyMinutes: 30 } });
  assert.deepEqual(change(job(), { schedule: { ...draft, way: "none" } }), { schedule: null });
  const ends = change(job(), { schedule: { ...draft, ends: "2027-03-01" } });
  assert.deepEqual(Object.keys(ends), ["endsAt"], "a last day leaves the schedule alone");
  const there = new Date(ends.endsAt);
  assert.deepEqual([there.getFullYear(), there.getMonth(), there.getDate()], [2027, 2, 1], "the end of that day, where the person is");
  assert.deepEqual(change(job({ kind: "project", schedule: null }), { schedule: { ...draft, way: "every" } }), {}, "ongoing work has no schedule");
});

test("a job for several businesses keeps its reviewer, note and files to the one on screen", () => {
  const several = job({ businessIds: ["larkfield", "other"] });
  assert.deepEqual(change(several, { reviewer: "user_sam", note: "Ours", ownFiles: ["plan.md"] }),
    { businessAssignees: { larkfield: "user_sam" }, businessNotes: { larkfield: "Ours" }, businessContextPaths: { larkfield: ["plan.md"] } });
  assert.deepEqual(change(job(), { reviewer: "user_sam" }), { assigneeUserId: "user_sam" });
  const named = job({ assigneeUserId: "user_pat", businessAssignees: { larkfield: { userId: "user_sam" } } });
  assert.equal(jobDraft(named, "larkfield").reviewer, "user_sam", "the business's own reviewer comes first");
  assert.deepEqual(change(named, { reviewer: "" }), { businessAssignees: { larkfield: "" }, assigneeUserId: null }, "nobody means nobody, not the one behind them");
});

test("Edit is there for who can save: an Admin for their own jobs, and a person for theirs", () => {
  assert.equal(jobMayEdit(job(), "larkfield", ADMIN), true);
  for (const [over, access] of [[{}, { ...ADMIN, manage: false }], [{ businessIds: ["larkfield", "other"] }, ADMIN], [{ allActive: true }, ADMIN], [{ shared: true }, ADMIN], [{ personal: true, owner: "sam@example.com" }, ADMIN],
    [{ personal: true, owner: "sam@example.com" }, { ...ADMIN, staff: true }], [{ personal: true, owner: "" }, { ...ADMIN, email: "" }], [{}, undefined]]) assert.equal(jobMayEdit(job(over), "larkfield", access), false, JSON.stringify(over));
  assert.equal(jobMayEdit(job({ personal: true }), "larkfield", { ...ADMIN, manage: false }), true);
  assert.equal(jobMayEdit(job({ allActive: true }), "larkfield", { ...ADMIN, staff: true }), true);
  const account = {
    kind: "customer",
    email: "Pat@Example.com",
    screens: {
      larkfield: { views: ["jobs"], can: ["business:view"] },
      other: { views: ["jobs"], can: ["business:manage", "work:request", "users:manage"] },
    },
  };
  assert.deepEqual([jobsAccess(account, "larkfield").manage, jobsAccess(account, "other").manage, jobsAccess(account, "gone").manage, jobsAccess(account, "other").email], [false, true, false, "pat@example.com"]);
});

test("jobMayRecord matches server customerActivityScope across staff, Admin, Member and Viewer", () => {
  const STAFF = { staff: true, manage: true, run: true, email: "ops@black4.test" };
  const MEMBER = { staff: false, manage: false, run: true, email: "pat@example.com" };
  const VIEWER = { staff: false, manage: false, run: false, email: "pat@example.com" };
  const repeating = job({ kind: "recurring" });
  const project = job({ kind: "project" });
  const shared = job({ kind: "project", shared: true });
  const allActive = job({ kind: "project", allActive: true });
  const multi = job({ kind: "project", businessIds: ["larkfield", "other"] });
  const ownPersonal = job({ kind: "recurring", personal: true, owner: "pat@example.com" });
  const otherPersonal = job({ kind: "recurring", personal: true, owner: "sam@example.com" });

  // Staff who may manage: allowed everywhere; staff without manage: refused.
  for (const one of [repeating, project, shared, allActive, multi, ownPersonal, otherPersonal]) {
    assert.equal(jobMayRecord(one, "larkfield", STAFF), true);
    assert.equal(jobMayRecord(one, "larkfield", { ...STAFF, manage: false }), false);
  }
  // Admin: company recurring + project + own personal; never shared/allActive/multi or someone else's personal.
  assert.equal(jobMayRecord(repeating, "larkfield", ADMIN), true);
  assert.equal(jobMayRecord(project, "larkfield", ADMIN), true);
  assert.equal(jobMayRecord(ownPersonal, "larkfield", ADMIN), true);
  for (const one of [shared, allActive, multi, otherPersonal]) assert.equal(jobMayRecord(one, "larkfield", ADMIN), false);
  // Member: project + own personal; never company recurring, shared, or someone else's personal.
  assert.equal(jobMayRecord(project, "larkfield", MEMBER), true);
  assert.equal(jobMayRecord(ownPersonal, "larkfield", MEMBER), true);
  for (const one of [repeating, shared, allActive, multi, otherPersonal]) assert.equal(jobMayRecord(one, "larkfield", MEMBER), false);
  // Viewer: refused on every job; manage without run still cannot record on a project or personal job.
  for (const one of [repeating, project, shared, allActive, multi, ownPersonal, otherPersonal]) assert.equal(jobMayRecord(one, "larkfield", VIEWER), false);
  assert.equal(jobMayRecord(project, "larkfield", { ...ADMIN, run: false }), false);
  assert.equal(jobMayRecord(ownPersonal, "larkfield", { ...ADMIN, run: false }), false);
  assert.equal(jobMayRecord(repeating, "larkfield", { ...ADMIN, run: false }), true);
  assert.equal(jobMayRecord(project, "larkfield", undefined), false);
});

/** The editor over a fake server. */
async function editor(from, { props = {}, answers = {}, access = ADMIN } = {}) {
  const calls = [], done = [];
  const replies = { get_goals_and_jobs: { goals: [{ id: "g", path: "goals/grow.md", title: "Grow online", jobs: [] }, { id: "k", path: "goals/keep.md", title: "Keep customers", jobs: [] }] },
    get_business_skills: { folders: [], skills: [{ name: "ads", state: "on" }, { name: "seo", state: "off" }], ownSkills: [{ name: "larkfield-voice", state: "on" }] }, get_standing_work: { job: from },
    change_job_settings: { job: { ...from, version: 5 } }, create_standing_work: { job: { ...from, id: "sw_2", version: 1 } }, ...answers };
  const store = workStore(async (name, args) => { calls.push([name, args]); const answer = typeof replies[name] === "function" ? replies[name](args) : replies[name]; if (answer instanceof Error) throw answer; return answer; });
  await store.loadGoals("larkfield");
  const other = (state) => ({ subscribe: () => () => {}, ...state });
  const contextStore = other({ loadBusiness: async () => {}, businessState: () => ({ documents: [{ path: "brand/voice.md", title: "Our voice" }, { path: "plan.md", title: "The plan" }, { path: "internal/notes.md", title: "Staff notes" }] }) });
  const peopleStore = other({ loadPeople: async () => {}, stateOf: () => ({ people: { memberships: [{ workosUserId: "user_sam", status: "active", name: "Sam Roe", email: "sam@example.com" }, { workosUserId: "user_bot", status: "active", agent: {}, email: "bot@example.com" }] } }) });
  const view = drawn((react) => jobEditScreens(react, store, { contextStore, peopleStore, access }).JobEditor, { businessId: "larkfield", job: from, onDone: (saved) => done.push(saved), onCancel() {}, ...props });
  return { ...view, done, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}

test("the form saves a reviewer, a skill, a file and a goal in one change, against the version that was opened", async () => {
  const view = await editor(job());
  const text = await view.text();
  assert.match(text, /Mondays? at 9:00 AM|Every Monday at 9:00 AM/);
  assert.match(text, /Skills \| ads \| /, "a closed section says what it holds");
  assert.match(text, /Files to read \| Our voice \| /);
  assert.match(text, /Goals \| Grow online \| /);
  assert.match(text, /Nothing changed yet/);
  for (const title of ["Skills", "Files to read", "Note for this business"]) await view.expand(title);
  assert.doesNotMatch(await view.text(), /Staff notes|bot@example/, "nobody is offered a staff file or an agent as reviewer");
  await view.choose("Reviewer", "Sam Roe");
  await view.choose("Add a skill", "larkfield-voice");
  await view.choose("Add a file", "The plan");
  await view.click("Remove ads");
  await view.type("Note", "Skip the sample sale.");
  assert.match(await view.text(), /You changed the skills, the files, the note and the reviewer\./);
  await view.click("Save");
  assert.deepEqual(view.named("change_job_settings"), [{ standingWorkId: "sw_1", expectedVersion: 4, skills: ["larkfield-voice"], contextPaths: ["brand/voice.md", "plan.md"], businessNotes: { larkfield: "Skip the sample sale." }, assigneeUserId: "user_sam" }]);
  await view.settle();
  assert.equal(view.done[0].version, 5);
});

test("letting a job act on its own says what that means before it's saved, and only an Admin is offered it", async () => {
  const view = await editor(job());
  assert.doesNotMatch(await view.text(), /It won't ask anyone first/);
  await view.click("Ask before acting");
  assert.match(await view.text(), /It won't ask anyone first.*without a yes/);
  await view.click("Save and let it act");
  assert.equal(view.named("change_job_settings")[0].approval, "auto");
  assert.doesNotMatch(await (await editor(job(), { access: { ...ADMIN, manage: false } })).text(), /Ask before acting/);
  assert.doesNotMatch(await (await editor(job({ personal: true }))).text(), /Ask before acting/, "a person's own job always asks them");
});

test("a job someone else saved first keeps the person's words, says what both changed, and saves on top when asked again", async () => {
  let fresh = job();
  const view = await editor(job(), { answers: { get_standing_work: () => ({ job: fresh }), change_job_settings: (args) => args.expectedVersion === 4 ? Object.assign(new Error("This job changed elsewhere. Read it again before saving."), {}) : { job: { ...fresh, version: 6 } } } });
  await view.type("Name", "Ads, weekly");
  fresh = job({ name: "Ads review", version: 5 });
  await view.click("Save");
  assert.match(await view.text(), /Someone else just changed this job, including the name/);
  assert.equal(view.done.length, 0);
  await view.click("Save");
  assert.deepEqual(view.named("change_job_settings")[1], { standingWorkId: "sw_1", expectedVersion: 5, name: "Ads, weekly" });
  assert.match(jobConflictWords(job(), job({ instructions: "Other." }), { name: "x" }, "larkfield"), /don't touch theirs/);
});

test("the days picked are told apart from the rest", async () => {
  const view = await editor(job());
  const days = async () => (await view.settle()).filter((node) => node.type === "button" && node.props["aria-pressed"] !== undefined && /day$/.test(node.props["aria-label"] ?? ""));
  const picked = async () => (await days()).filter((node) => node.props["aria-pressed"] === true).map((node) => [node.props["aria-label"], node.props["data-variant"]]);
  assert.deepEqual(await picked(), [["Monday", "prominent"]]);
  await view.click("Thursday");
  assert.deepEqual((await picked()).map(([name]) => name), ["Monday", "Thursday"]);
  assert.equal((await days()).length, 7);
});

test("a closed section says when a skill the job needs isn't on", async () => {
  assert.match(await (await editor(job({ skills: ["ads", "seo"] }))).text(), /Skills \| seo isn't on/);
  assert.match(await (await editor(job({ skills: [], contextPaths: [] }))).text(), /Skills \| None.*Files to read \| None/);
});

test("the bar under the form says what a save changes, and what a new job will do", () => {
  assert.equal(jobChangedSaid([]), "Nothing changed yet.");
  assert.equal(jobChangedSaid(["schedule", "assigneeUserId", "businessAssignees"]), "You changed the schedule and the reviewer.", "one thing once");
  const draft = { ...jobDraft(job({ schedule: { everyMinutes: 60 } }), "larkfield") };
  assert.equal(jobSetupSaid(draft), "Every hour, day and night. It asks before acting.");
  assert.equal(jobSetupSaid({ ...draft, asks: false }), "Every hour, day and night. It acts by itself.");
  assert.equal(jobSetupSaid({ ...draft, schedule: { ...draft.schedule, way: "times", times: "soon" } }), "", "the schedule's own line says what is wrong");
  assert.match(jobSetupSaid(draft, { recurring: false }), /until it's done/);
});

test("what the form can't save is said before anything is sent", async () => {
  const draft = jobDraft(job(), "larkfield");
  assert.match(jobDraftProblem({ ...draft, instructions: "x".repeat(8001) }), /8,000/);
  assert.match(jobDraftProblem({ ...draft, schedule: { ...draft.schedule, times: "soon" } }), /isn't a time/);
  assert.equal(jobDraftProblem({ ...draft, schedule: { ...draft.schedule, times: "soon" } }, { recurring: false }), "");
  const view = await editor(job());
  await view.type("Times", "soon");
  await view.click("Save");
  assert.equal(view.named("change_job_settings").length, 0);
});

test("a copy starts as a new job that asks first, whatever the first one does", async () => {
  const view = await editor(job({ approval: "auto", businessNotes: { larkfield: "Ours" } }), { props: { copy: true } });
  await view.click("Create job");
  const [made] = view.named("create_standing_work");
  assert.deepEqual([made.name, made.approval, made.skills, made.contextPaths, made.businessNotes, made.schedule, made.businessIds], ["Weekly ads check (copy)", "review", ["ads"], ["brand/voice.md"], { larkfield: "Ours" }, { times: ["09:00"], days: [1], timezone: ZONE }, ["larkfield"]]);
  assert.equal(view.named("change_job_settings").length, 0);
  await view.settle();
  assert.equal(view.done[0].id, "sw_2");
});

test("a new job that may act on its own is made asking first, then let go by the person, and says so if that fails", async () => {
  const asked = [], run = (fail) => workStore(async (name, args) => { asked.push([name, args]); if (name === "change_job_settings") { if (fail) throw new Error("Only an Admin can do that."); return { job: { id: "sw_2", version: 2, approval: "auto" } }; } return name === "create_standing_work" ? { job: { id: "sw_2", version: 1 } } : { goals: [] }; });
  const made = await run(false).createJob("larkfield", { name: "A", instructions: "B", approval: "auto" });
  assert.equal(made.approval, "auto");
  assert.equal(asked[0][1].approval, "review");
  assert.deepEqual(asked[1], ["change_job_settings", { standingWorkId: "sw_2", expectedVersion: 1, approval: "auto" }]);
  const held = await run(true).createJob("larkfield", { name: "A", instructions: "B", approval: "auto" });
  assert.deepEqual([held.id, held.stillAsks], ["sw_2", "Only an Admin can do that."]);
});

test("a change is only for a job Black 4 listed here, and only for the business on screen", async () => {
  const sent = [], current = { account: { kind: "customer", email: "pat@example.com" }, current: { businessId: "larkfield" } };
  const call = workspaceCall({ valid: () => true }, current, async (name, args) => { sent.push(name); return name === "get_standing_work" ? { job: { id: "sw_1" } } : {}; });
  const save = (args) => call("change_job_settings", { standingWorkId: "sw_1", expectedVersion: 1, ...args });
  await assert.rejects(save({ name: "A" }), /Business changed/);
  await call("get_standing_work", { standingWorkId: "sw_1", businessId: "larkfield" });
  await save({ name: "A", businessNotes: { larkfield: "Ours" } });
  for (const map of ["businessNotes", "businessContextPaths", "businessAssignees"]) await assert.rejects(save({ [map]: { other: "x" } }), /Business changed/, map);
  await assert.rejects(call("create_standing_work", { businessIds: ["larkfield"], businessNotes: { other: "x" } }), /Business changed/);
  assert.deepEqual(sent, ["get_standing_work", "change_job_settings"]);
});
