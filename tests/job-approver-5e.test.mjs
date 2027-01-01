// 5e: "Who approves" in the job panel — Anyone, a team, or a person, and "Needs an approver" when can is false. Fictional data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { jobApprover, jobApproverOptions, jobApproverSelectedId, jobMaySetApprover, workspaceCall } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "job-approver-5e-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { workStore, jobsScreens };`);
const { workStore, jobsScreens } = await import(pathToFileURL(copy));

const ADMIN = { staff: false, manage: true, create: true, run: true, people: true, email: "pat@example.com" };
const TEAMMATE = { staff: false, manage: false, create: true, run: true, people: false, email: "sam@example.com" };
const STAFF = { staff: true, manage: true, create: true, run: true, people: true, email: "alex@black4.ai" };

const PEOPLE = {
  memberships: [
    { workosUserId: "user_pat", personId: "acct_00000000000000000000000000000001", status: "active", roleSlug: "business-admin", name: "Pat Lee", email: "pat@example.com" },
    { workosUserId: "user_sam_viewer", personId: "acct_00000000000000000000000000000002", status: "active", roleSlug: "business-viewer", name: "Sam Roe", email: "sam-viewer@example.com" },
    { workosUserId: "user_sam", personId: "acct_00000000000000000000000000000002", status: "active", roleSlug: "business-reviewer", name: "Sam Roe", email: "sam@example.com" },
    { workosUserId: "user_val", personId: "acct_00000000000000000000000000000003", status: "active", roleSlug: "business-viewer", name: "Val View", email: "val@example.com" },
    { workosUserId: "user_bot", status: "active", roleSlug: "business-reviewer", agent: {}, name: "Store Bot", email: "bot@example.com" },
  ],
  toolAccess: {
    groups: [
      { groupId: "grp_000000000000000000000001", name: "Marketing", members: ["user_pat", "user_sam"] },
      { groupId: "grp_000000000000000000000002", name: "Catalog", members: ["user_pat"] },
    ],
  },
};

const baseJob = (over = {}) => ({
  id: "sw_1",
  kind: "recurring",
  status: "active",
  name: "Weekly ads check",
  summary: "Checks spend every Monday.",
  instructions: "Check weekly spend.",
  skills: [],
  goalPaths: [],
  contextPaths: [],
  allActive: false,
  businessIds: ["larkfield"],
  businesses: [{ id: "larkfield", name: "Larkfield" }],
  approval: "review",
  schedule: { times: ["09:00"], days: [1], timezone: "America/New_York" },
  version: 4,
  owner: "pat@example.com",
  businessApprovers: {},
  ...over,
});

test("jobApprover returns null when businessApprovers is absent, and reads per-business approver or Anyone when present", () => {
  assert.equal(jobApprover(baseJob({ businessApprovers: undefined }), "larkfield"), null);
  assert.equal(jobApprover(baseJob({ businessApprovers: null }), "larkfield"), null);
  assert.deepEqual(jobApprover(baseJob(), "larkfield"), { kind: "anyone", id: "anyone", name: "Anyone", can: true });
  assert.deepEqual(
    jobApprover(baseJob({ businessApprovers: { other: { kind: "person", id: "user_sam", name: "Sam Roe", can: true } } }), "larkfield"),
    { kind: "anyone", id: "anyone", name: "Anyone", can: true },
  );
  assert.deepEqual(
    jobApprover(baseJob({ businessApprovers: { larkfield: { kind: "team", id: "grp_000000000000000000000001", name: "Marketing", can: true } } }), "larkfield"),
    { kind: "team", id: "grp_000000000000000000000001", name: "Marketing", can: true },
  );
  assert.deepEqual(
    jobApprover(baseJob({ businessApprovers: { larkfield: { kind: "person", id: "user_gone", name: "Former Lead", can: false } } }), "larkfield"),
    { kind: "person", id: "user_gone", name: "Former Lead", can: false },
  );
});

test("jobMaySetApprover matches server rules: Admins on own or shared jobs, personal owners on theirs, staff on non-personal", () => {
  assert.equal(jobMaySetApprover(baseJob(), "larkfield", ADMIN), true);
  assert.equal(jobMaySetApprover(baseJob({ allActive: true, businessIds: ["larkfield", "other"] }), "larkfield", ADMIN), true, "customer Admin sets their own business's approver on a shared job");
  assert.equal(jobMaySetApprover(baseJob(), "larkfield", TEAMMATE), false);
  assert.equal(jobMaySetApprover(baseJob({ personal: true, owner: "sam@example.com" }), "larkfield", TEAMMATE), true);
  assert.equal(jobMaySetApprover(baseJob({ personal: true, owner: "sam@example.com" }), "larkfield", ADMIN), false);
  assert.equal(jobMaySetApprover(baseJob({ personal: true, owner: "sam@example.com" }), "larkfield", STAFF), false);
  assert.equal(jobMaySetApprover(baseJob({ allActive: true }), "larkfield", STAFF), true);
  assert.equal(jobMaySetApprover(baseJob(), "larkfield", undefined), false);
});

test("jobApproverOptions lists Anyone, named teams, and approvable people while excluding Viewers and agent seats", () => {
  const options = jobApproverOptions(jobApprover(baseJob(), "larkfield"), PEOPLE);
  assert.deepEqual(options.map((o) => o.id), [
    "anyone",
    "grp_000000000000000000000002",
    "grp_000000000000000000000001",
    "user_pat",
    "user_sam",
    "?",
  ]);
  assert.equal(options.find((o) => o.id === "grp_000000000000000000000001")?.detail, "Team · 2 people");
  assert.equal(options.some((o) => o.id === "user_val" || o.id === "user_bot"), false);

  const stale = jobApprover(baseJob({ businessApprovers: { larkfield: { kind: "person", id: "acct_00000000000000000000000000000003", name: "Val View", can: false } } }), "larkfield");
  const withStale = jobApproverOptions(stale, PEOPLE);
  assert.deepEqual(withStale[1], { id: "acct_00000000000000000000000000000003", label: "Val View", detail: "Needs an approver" });

  // Server returns who.person.id (`acct_…`) while assign_owner takes workosUserId (`user_…`):
  // match by personId so the dropdown selects Sam without adding a duplicate entry.
  const samAccount = jobApprover(baseJob({ businessApprovers: { larkfield: { kind: "person", id: "acct_00000000000000000000000000000002", name: "Sam Roe", can: true } } }), "larkfield");
  assert.equal(jobApproverSelectedId(samAccount, PEOPLE), "user_sam");
  const samOptions = jobApproverOptions(samAccount, PEOPLE);
  assert.equal(samOptions.filter((o) => o.label === "Sam Roe").length, 1, "no duplicate person row when businessApprovers uses who.person.id");
  assert.equal(samOptions.some((o) => o.id === "acct_00000000000000000000000000000002"), false);
  assert.equal(samOptions.some((o) => o.id === "user_sam_viewer"), false, "viewer sign-in for same person is excluded");

  // Person still in memberships with can: false (e.g. missing Work on a required tool) updates existing row rather than duplicating.
  const samMissingTool = jobApprover(baseJob({ businessApprovers: { larkfield: { kind: "person", id: "acct_00000000000000000000000000000002", name: "Sam Roe", can: false } } }), "larkfield");
  assert.equal(jobApproverSelectedId(samMissingTool, PEOPLE), "user_sam");
  const missingToolOptions = jobApproverOptions(samMissingTool, PEOPLE);
  assert.equal(missingToolOptions.filter((o) => o.label === "Sam Roe").length, 1);
  assert.equal(missingToolOptions.find((o) => o.id === "user_sam")?.detail, "Needs an approver");
});

/** Render JobDetail over a fake server. */
async function openJob(initialJob, { access = ADMIN, people = PEOPLE, onAssign = null } = {}) {
  let current = initialJob;
  const calls = [];
  const store = workStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_goals_and_jobs") return { goals: [], unlinkedJobs: [current] };
    if (name === "get_standing_work") return { job: current, runs: [], updates: [], links: [] };
    if (name === "assign_owner") {
      if (onAssign) return onAssign(args, (next) => { current = next; });
      const approver = args.approver;
      if (approver === "anyone") {
        const nextMap = { ...(current.businessApprovers ?? {}) };
        delete nextMap[args.businessId];
        current = { ...current, businessApprovers: nextMap };
      } else if (approver.startsWith("grp_")) {
        const g = PEOPLE.toolAccess.groups.find((entry) => entry.groupId === approver);
        current = { ...current, businessApprovers: { ...(current.businessApprovers ?? {}), [args.businessId]: { kind: "team", id: approver, name: g?.name ?? approver, can: true } } };
      } else {
        const m = PEOPLE.memberships.find((entry) => entry.workosUserId === approver || entry.email === approver);
        current = { ...current, businessApprovers: { ...(current.businessApprovers ?? {}), [args.businessId]: { kind: "person", id: m?.personId ?? m?.workosUserId ?? approver, name: m?.name ?? approver, can: true } } };
      }
      return { changed: 1, unchanged: 0, refused: 0, results: [{ kind: "job", id: args.jobIds[0], status: "changed" }] };
    }
    return {};
  });
  await store.loadGoals("larkfield");
  await store.loadJob("larkfield", initialJob.id);
  let peopleLoads = 0;
  const peopleStore = { subscribe: () => () => {}, loadPeople: async () => { peopleLoads++; }, stateOf: () => ({ people }) };
  const view = drawn(
    (react) => jobsScreens(react, store, { access, peopleStore }).JobDetail,
    { businessId: "larkfield", jobId: initialJob.id, compact: true },
  );
  return { ...view, calls, peopleLoads: () => peopleLoads, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}

test("JobDetail omits Who approves when the server omits businessApprovers", async () => {
  const view = await openJob(baseJob({ businessApprovers: undefined }), { access: ADMIN });
  const text = await view.text();
  assert.doesNotMatch(text, /Who approves/);
  assert.equal(view.peopleLoads(), 0, "does not fetch people when server does not support approvers");
});

test("JobDetail shows Who approves and lets an Admin switch between Anyone, a team, a person, and Someone else", async () => {
  const view = await openJob(baseJob());
  const first = await view.text();
  assert.match(first, /Who approves/);
  assert.match(first, /Anyone/);
  assert.doesNotMatch(first, /Needs an approver/);

  await view.choose("Who approves", "Marketing");
  assert.deepEqual(view.named("assign_owner"), [{ approver: "grp_000000000000000000000001", jobIds: ["sw_1"], businessId: "larkfield" }]);
  assert.match(await view.text(), /Marketing.*Team|Team.*Marketing/);

  await view.choose("Who approves", "Sam Roe");
  assert.deepEqual(view.named("assign_owner").at(-1), { approver: "user_sam", jobIds: ["sw_1"], businessId: "larkfield" });
  assert.match(await view.text(), /Sam Roe.*Person|Person.*Sam Roe/);
  // Re-choosing the already-selected person (returned as who.person.id) is a no-op.
  const callsAfterSam = view.named("assign_owner").length;
  await view.choose("Who approves", "Sam Roe");
  assert.equal(view.named("assign_owner").length, callsAfterSam);

  await view.choose("Who approves", "Anyone");
  assert.deepEqual(view.named("assign_owner").at(-1), { approver: "anyone", jobIds: ["sw_1"], businessId: "larkfield" });
  assert.doesNotMatch(await view.text(), /Needs an approver/);

  await view.choose("Who approves", "Someone else…");
  const nodes = await view.settle();
  const input = nodes.find((n) => n.type === "input" && n.props["aria-label"] === "Approver name or email");
  assert.ok(input, "typed fallback input appears");
  input.props.onChange({ target: { value: "alex@black4.ai" } });
  await view.click("Save");
  assert.deepEqual(view.named("assign_owner").at(-1), { approver: "alex@black4.ai", jobIds: ["sw_1"], businessId: "larkfield" });
});

test("JobDetail shows Needs an approver and explains fallback to Anyone when businessApprovers[businessId].can is false", async () => {
  const broken = baseJob({
    businessApprovers: { larkfield: { kind: "team", id: "grp_000000000000000000000001", name: "Marketing", can: false } },
  });
  const adminView = await openJob(broken, { access: ADMIN });
  const adminText = await adminView.text();
  assert.match(adminText, /Who approves/);
  assert.match(adminText, /Needs an approver/);
  assert.match(adminText, /Marketing can no longer approve here, so anyone who can may approve\. Name somebody else, or choose Anyone\./);

  const readOnly = await openJob(broken, { access: TEAMMATE });
  const readText = await readOnly.text();
  assert.match(readText, /Who approves/);
  assert.match(readText, /Needs an approver/);
  assert.match(readText, /Marketing can no longer approve here, so anyone who can may approve\./);
  assert.doesNotMatch(readText, /Name somebody else/);
  const combo = (await readOnly.settle()).find((n) => n.props?.role === "combobox" && n.props["aria-label"] === "Who approves");
  assert.equal(combo, undefined, "read-only viewer gets no approver dropdown");
});

test("JobDetail never labels a valid approver with null display name as Needs an approver", async () => {
  const unnamed = baseJob({
    businessApprovers: { larkfield: { kind: "person", id: "acct_00000000000000000000000000000099", name: null, can: true } },
  });
  const readOnly = await openJob(unnamed, { access: TEAMMATE });
  const readText = await readOnly.text();
  assert.match(readText, /Who approves/);
  assert.match(readText, /Named person/);
  assert.doesNotMatch(readText, /Needs an approver/);

  const adminView = await openJob(unnamed, { access: ADMIN, people: { memberships: [], toolAccess: { groups: [] } } });
  const adminText = await adminView.text();
  assert.match(adminText, /Named person/);
  assert.doesNotMatch(adminText, /Needs an approver/);
});

test("JobDetail surfaces a per-job refusal reason from assign_owner without hiding the screen", async () => {
  const view = await openJob(baseJob(), {
    onAssign: () => ({
      changed: 0,
      unchanged: 0,
      refused: 1,
      results: [{ kind: "job", id: "sw_1", status: "refused", reason: "A Viewer can't approve Reviews." }],
    }),
  });
  await view.choose("Who approves", "Sam Roe");
  assert.match(await view.text(), /A Viewer can't approve Reviews\./);
});

test("workspaceCall scopes assign_owner to the active business and a single known job", async () => {
  const forwarded = [];
  const scope = { valid: () => true };
  const current = { current: { businessId: "larkfield" }, staff: false, account: { kind: "customer", email: "pat@example.com", name: "Pat" } };
  const call = workspaceCall(scope, current, async (name, args) => {
    forwarded.push([name, args]);
    if (name === "get_standing_work") return { job: baseJob() };
    return { changed: 1, unchanged: 0, refused: 0, results: [{ kind: "job", id: "sw_1", status: "changed" }] };
  });
  await call("get_standing_work", { standingWorkId: "sw_1", businessId: "larkfield" });
  await call("assign_owner", { approver: "anyone", jobIds: ["sw_1"], businessId: "larkfield" });
  assert.deepEqual(forwarded.at(-1), ["assign_owner", { approver: "anyone", jobIds: ["sw_1"], businessId: "larkfield" }]);

  for (const bad of [
    { approver: "anyone", jobIds: ["sw_1"], businessId: "other" },
    { approver: "anyone", jobIds: ["sw_unknown"], businessId: "larkfield" },
    { approver: "anyone", jobIds: ["sw_1", "sw_2"], businessId: "larkfield" },
    { approver: "anyone", jobIds: ["sw_1"], reviewIds: ["rv_1"], businessId: "larkfield" },
  ]) {
    await assert.rejects(() => call("assign_owner", bad), /business changed/i, JSON.stringify(bad));
  }
});
