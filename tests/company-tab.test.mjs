// Company in the workspace: who is at the business, who asked to join, and changes that reach real people.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { companyPlace, COMPANY_ROLES, companyEmails, companyPeople, companyAgents, companyToolWords, companyInviteProblem, companyProblem, workspaceCall } from "../plugins/black4/plugin.js";

// The store and the screens are the workspace's own, so a copy of the plugin hands them over.
const copy = join(mkdtempSync(join(tmpdir(), "company-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyTabStore, companyTabScreens, companyTools, companyMemberTools };`);
const { companyTabStore, companyTabScreens, companyTools, companyMemberTools } = await import(pathToFileURL(copy));

const member = (id, over = {}) => ({ id: `om_${id}`, workosUserId: `user_${id}`, email: `${id}@larkfield.example`, name: null, roleSlug: "business-reviewer", status: "active", lastSignInAt: null, ...over });
const invitation = (id, over = {}) => ({ id: `inv_${id}`, email: `${id}@larkfield.example`, roleSlug: "business-viewer", status: "pending", expiresAt: null, tools: { all: false, allowed: [] }, ...over });
const access = (over = {}) => ({ businessId: "larkfield", binding: { businessId: "larkfield" }, memberships: [member("pat", { roleSlug: "business-admin", name: "Pat Doe" }), member("sam")], invitations: [], ...over });
const refuse = (serverCode, message = serverCode) => Object.assign(new Error(message), { serverCode });
const offline = () => Object.assign(new Error("gone"), { code: "offline" });
function rig(answers = {}, options) {
  const calls = [];
  const store = companyTabStore(async (name, args) => { calls.push([name, args]); const answer = { list_customer_access: access(), list_access_requests: { requests: [] }, ...answers }[name];
    const value = typeof answer === "function" ? await answer(args) : answer; if (value instanceof Error) throw value; return value ?? {}; }, options);
  return { store, calls, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}
const none = { all: false, allowed: [] };

test("people read by name, agents' seats are left out, and nobody unread looks like nobody", () => {
  const list = companyPeople(access({ memberships: [member("sam", { lastSignInAt: new Date().toISOString() }), member("pat", { roleSlug: "business-admin", name: "Pat Doe" }), member("bot", { agent: { agentKey: "a" } }),
    member("gone", { status: "inactive" }), member("leaving", { status: "removal_pending" }), member("odd", { roleSlug: "member" })], invitations: [invitation("new"), invitation("old", { status: "revoked" })] }), "PAT@larkfield.example");
  assert.deepEqual(list.people.map((p) => [p.name, p.roleName, p.seen]), [["leaving@larkfield.example", "Reviewer", "Being removed"], ["odd@larkfield.example", "No role yet", "Hasn't signed in yet"],
    ["Pat Doe", "Admin", "Hasn't signed in yet"], ["sam@larkfield.example", "Reviewer", "Signed in just now"]]);
  const pat = list.people.find((p) => p.name === "Pat Doe");
  assert.deepEqual([pat.you, pat.editable, pat.onlyAdmin], [true, false, true]);
  assert.equal(list.people.find((p) => p.leaving).editable, false);
  assert.deepEqual(list.invited.map((i) => i.email), ["new@larkfield.example"]);
  assert.equal(companyPeople(null), null);
  assert.equal(companyPeople({ memberships: [] }), null);
  assert.equal(companyPeople(access({ memberships: [], invitations: [invitation("a", { roleSlug: "business-admin", status: "expired" })] })).hasAdmin, false, "an expired invitation is not an Admin");
});

test("the four roles are Platform Control's, each said in plain words", () => {
  assert.deepEqual(COMPANY_ROLES.map((r) => r.id), ["business-admin", "business-reviewer", "business-teammate", "business-viewer"]);
  for (const role of COMPANY_ROLES) assert.ok(role.summary && role.can && role.a.endsWith(role.name));
});

test("an invitation is checked before anything is sent", () => {
  assert.deepEqual(companyEmails("Ana@Larkfield.example, ana@larkfield.example;bo@larkfield.example\nnope"), { valid: ["ana@larkfield.example", "bo@larkfield.example"], invalid: ["nope"] });
  const list = companyPeople(access({ invitations: [invitation("new"), invitation("late", { status: "expired" })] }));
  const problem = (text, answering) => companyInviteProblem(list, companyEmails(text), answering);
  assert.match(problem("nope"), /full email address/);
  assert.match(problem("sam@larkfield.example"), /already in the company/);
  assert.match(problem("new@larkfield.example, late@larkfield.example"), /already been invited/);
  assert.equal(problem("new@larkfield.example", "New@larkfield.example"), null, "someone who was invited and then asked can still be answered");
  assert.equal(problem("ana@larkfield.example"), null);
});

test("tools are named, and an unread list is never shown as no tools", () => {
  const held = access({ toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }, { connectionId: "wh", label: "Warehouse", provider: "mdw-warehouse" }, { connectionId: "ads", label: "Meta Ads REST", provider: "meta-ads" }],
    people: [{ workosUserId: "user_sam", all: false, allowed: ["shop"], readOnly: ["shop"] }] } });
  const tools = companyTools(held);
  assert.deepEqual(tools.map((t) => t.label), ["Shopify", "Meta Ads"]);
  assert.equal(companyTools(access()), null);
  assert.equal(companyMemberTools(access(), "user_sam"), null);
  assert.deepEqual(companyMemberTools(held, "user_sam").given.map((t) => [t.label, t.words]), [["Shopify", "Read only"]]);
  assert.equal(companyMemberTools(held, "user_pat").given.length, 2, "no setting of their own is every tool");
  assert.equal(companyToolWords({ all: true }, tools), "Every connected tool, now and later");
  assert.equal(companyToolWords(none, tools), "No tools yet");
  assert.equal(companyToolWords({ all: false, allowed: ["shop", "ads"], readOnly: ["ads"] }, tools), "Shopify, Meta Ads (read only)");
  assert.equal(companyToolWords({ all: false, allowed: ["shop"] }, null), "1 tool");
});

test("each invitation says its role and tools, and only the ones that failed come back", async () => {
  const { store, named } = rig({ invite_customer_admin: ({ email }) => email.startsWith("bo") ? refuse("plan_limit", "Your plan has no seats left.") : {} });
  await store.load("larkfield");
  const result = await store.invite("larkfield", { emails: ["ana@larkfield.example", "bo@larkfield.example", "cy@larkfield.example"], role: "business-teammate", tools: none, jobTitle: " Buyer " });
  assert.deepEqual(named("invite_customer_admin")[0], { businessId: "larkfield", email: "ana@larkfield.example", role: "business-teammate", tools: none, jobTitle: "Buyer" });
  assert.deepEqual(result, { ok: false, failed: [{ email: "bo@larkfield.example", text: "Your plan has no seats left." }] });
  assert.equal(named("invite_customer_admin").length, 3);
  assert.equal(store.stateOf("larkfield").notice.tone, "problem");
});

test("a lost answer stops the rest, and an invitation that did go is never reported as failed", async () => {
  let invitations = [];
  const answers = { list_customer_access: () => access({ invitations }), invite_customer_admin: () => { invitations = [invitation("ana")]; return offline(); } };
  const { store, named } = rig(answers);
  const sent = await store.invite("larkfield", { emails: ["ana@larkfield.example", "bo@larkfield.example"], role: "business-viewer", tools: none });
  assert.equal(named("invite_customer_admin").length, 1);
  assert.deepEqual(sent.failed, [{ email: "bo@larkfield.example", text: "Not sent yet." }]);
  const unsure = rig({ invite_customer_admin: offline() });
  assert.match((await unsure.store.invite("larkfield", { emails: ["ana@larkfield.example"], role: "business-viewer", tools: none })).failed[0].text, /couldn't confirm/);
  const blind = rig({ invite_customer_admin: offline(), list_customer_access: offline() });
  assert.match((await blind.store.invite("larkfield", { emails: ["ana@larkfield.example"], role: "business-viewer", tools: none })).failed[0].text, /couldn't confirm/, "an unread list proves nothing");
  const again = rig({ invite_customer_admin: offline(), list_customer_access: access({ invitations: [invitation("ana")] }) });
  await again.store.load("larkfield");
  const answer = { id: "ask-1", email: "ana@larkfield.example", status: "pending" };
  assert.match((await again.store.invite("larkfield", { emails: [answer.email], role: "business-viewer", tools: none, request: answer })).failed[0].text, /couldn't confirm/, "it was on the list before this send");
});

test("answering someone who asked names their request, and only for their address", async () => {
  const request = { id: "ask-1", email: "Ana@larkfield.example", status: "pending" };
  const { store, named } = rig({ list_customer_access: access({ invitations: [invitation("ana")] }) });
  await store.load("larkfield");
  await store.invite("larkfield", { emails: ["ana@larkfield.example"], role: "business-viewer", tools: none, request });
  assert.deepEqual(named("invite_customer_admin"), [{ businessId: "larkfield", email: "ana@larkfield.example", role: "business-viewer", tools: none, accessRequestId: "ask-1", resend: true }]);
  await store.decline("larkfield", request);
  assert.deepEqual(named("decline_access_request"), [{ businessId: "larkfield", requestId: "ask-1" }]);
  const plain = rig();
  await plain.store.invite("larkfield", { emails: ["bo@larkfield.example"], role: "business-viewer", tools: none, request });
  assert.equal("accessRequestId" in plain.named("invite_customer_admin")[0], false);
});

test("one change runs at a time, and the list is read again however it ends", async () => {
  let release; const changed = [];
  const { store, named } = rig({ set_customer_role: () => new Promise((done) => { release = done; }), revoke_customer_access: refuse("customer_last_admin", "This is the company's only Admin.") }, { onChange: (id) => changed.push(id) });
  const sam = { id: "om_sam", name: "Sam Lee" };
  const change = store.setRole("larkfield", sam, "business-admin");
  assert.equal((await store.remove("larkfield", sam)).ok, false);
  assert.equal(named("revoke_customer_access").length, 0);
  release({}); await change;
  assert.deepEqual(named("set_customer_role"), [{ businessId: "larkfield", membershipId: "om_sam", role: "business-admin" }]);
  assert.equal(store.stateOf("larkfield").notice.text, "Sam Lee is now an Admin.");
  assert.equal((await store.remove("larkfield", sam)).ok, false);
  assert.equal(store.stateOf("larkfield").notice.text, "This is the company's only Admin.");
  assert.equal(named("list_customer_access").length, 2);
  assert.deepEqual(changed, ["larkfield", "larkfield"]);
});

test("an older read never replaces what a later one found", async () => {
  const waiting = [];
  const { store } = rig({ list_customer_access: () => new Promise((done) => waiting.push(done)) });
  const first = store.load("larkfield"), second = store.load("larkfield");
  await new Promise((done) => setImmediate(done));
  waiting[1](access({ memberships: [member("new")] })); await second;
  waiting[0](access()); await first;
  assert.deepEqual(store.stateOf("larkfield").access.memberships.map((m) => m.id), ["om_new"]);
});

test("removing someone names the jobs that keep running", async () => {
  let members = access().memberships;
  const { store, named } = rig({
    list_customer_access: () => access({ memberships: members }),
    revoke_customer_access: ({ membershipId }) => {
      if (membershipId) members = members.filter((m) => m.id !== membershipId);
      return { offboarding: { jobsTheyOwn: [{ jobId: "1", name: "Monday report", shared: false }] } };
    },
  });
  await store.remove("larkfield", { id: "om_sam", name: "Sam Lee" });
  assert.deepEqual(named("revoke_customer_access"), [{ businessId: "larkfield", membershipId: "om_sam" }]);
  assert.match(store.stateOf("larkfield").notice.text, /Monday report/);
  await store.cancelInvitation("larkfield", { id: "inv_ana", email: "ana@larkfield.example" });
  assert.deepEqual(named("revoke_customer_access")[1], { businessId: "larkfield", invitationId: "inv_ana" });
});

test("people changes stay on this business and say a person made them", async () => {
  const calls = [], current = { current: { businessId: "larkfield" }, account: { name: "Pat Doe" }, staff: false };
  const call = workspaceCall({ valid: () => true }, current, async (name, args) => { calls.push([name, args]); return {}; });
  for (const name of ["invite_customer_admin", "set_customer_role", "revoke_customer_access", "decline_access_request", "setup_customer_access"]) {
    await assert.rejects(call(name, { businessId: "other" }), /Business changed/);
    await call(name, { businessId: "larkfield" });
    assert.deepEqual(calls.pop(), [name, { businessId: "larkfield", agent: "Black 4 in Buzz", model: "Manual edit (no AI)", requestedBy: "Pat Doe" }]);
  }
  assert.match(companyProblem(refuse("customer_admin_required")), /Ask an admin/);
});

function draw(options, answers, params) {
  const { store, calls } = rig(answers);
  return { calls, store, ...drawn((react) => companyTabScreens(react, store, options).CompanyView, { businessId: "larkfield", params: params ?? {}, openExternal() {} }) };
}
const writes = (screen) => screen.calls.filter(([name]) => !/^(list|get)_/.test(name));

test("a role changes only after a confirmation that names the person and the role", async () => {
  const screen = draw({ manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }, { list_customer_access: access({ memberships: [member("pat", { roleSlug: "business-admin" }), member("sam", { name: "Sam Lee" })] }) }, { person: "om_sam" });
  await screen.pick("Admin");
  assert.deepEqual(writes(screen), []);
  assert.match(await screen.text(), /Make Sam Lee an Admin\?/);
  await screen.click("Make an Admin");
  assert.deepEqual(writes(screen).map(([name, args]) => [name, args.membershipId, args.role]), [["set_customer_role", "om_sam", "business-admin"]]);
});

test("an Admin edits a teammate's job title on its own, and not their own here", async () => {
  const people = { list_customer_access: access({ memberships: [member("pat", { roleSlug: "business-admin" }), member("sam", { name: "Sam Lee", jobTitle: "Buyer" })] }) };
  const screen = draw({ manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }, people, { person: "om_sam" });
  assert.doesNotMatch(await screen.text(), /Save job title/, "nothing to save yet");
  await screen.type("Job title", " Store manager ");
  await screen.click("Save job title");
  assert.deepEqual(writes(screen), [["set_customer_role", { businessId: "larkfield", membershipId: "om_sam", jobTitle: "Store manager" }]]);
  const own = draw({ manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }, people, { person: "om_pat" });
  assert.doesNotMatch(await own.text(), /Job title/);
});

test("removing someone asks first", async () => {
  const screen = draw({ manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }, {}, { person: "om_sam" });
  await screen.click("Remove from company");
  assert.deepEqual(writes(screen), []);
  assert.match(await screen.text(), /Remove sam@larkfield.example from Larkfield\?/);
  await screen.click("Remove");
  assert.deepEqual(writes(screen).map(([name]) => name), ["revoke_customer_access"]);
});

test("an answer to a request is sent only after its role is chosen and confirmed", async () => {
  const screen = draw({ manage: true, businessName: "Larkfield" }, { list_access_requests: { requests: [{ id: "ask-1", email: "ana@larkfield.example", status: "pending", askedAt: new Date().toISOString(), note: "I run the store" }] } }, { request: "ask-1" });
  await assert.rejects(screen.click("Continue"), /can be pressed/);
  await screen.pick("Viewer");
  await screen.click("Continue");
  assert.deepEqual(writes(screen), []);
  assert.match(await screen.text(), /Invite ana@larkfield.example as a Viewer\?.*Tools: No tools yet\./);
  await screen.click("Send invitation");
  assert.deepEqual(writes(screen).map(([name, args]) => [name, args.role, args.accessRequestId]), [["invite_customer_admin", "business-viewer", "ask-1"]]);
});

test("declining someone asks first, and a failure says why beside the button", async () => {
  const asked = { list_access_requests: { requests: [{ id: "ask-1", email: "ana@larkfield.example", status: "pending", askedAt: new Date().toISOString() }] }, decline_access_request: refuse("x", "Someone already answered this.") };
  const screen = draw({ manage: true }, asked, { request: "ask-1" });
  await screen.click("Decline");
  assert.deepEqual(writes(screen), []);
  assert.match(await screen.text(), /Decline ana@larkfield.example\?/);
  await screen.click("Decline");
  assert.equal(writes(screen).length, 1);
  assert.match(await screen.text(), /Decline ana@larkfield.example\?.*Someone already answered this\..*Go back/);
  await screen.click("Go back");
  assert.doesNotMatch(await screen.text(), /Someone already answered/);
});

test("nobody is offered a change to their own role, or to the only Admin", async () => {
  const own = draw({ manage: true, viewerEmail: "pat@larkfield.example" }, {}, { person: "om_pat" });
  const text = await own.text();
  assert.match(text, /can't change your own role/);
  assert.doesNotMatch(text, /Remove from company/);
  const last = await draw({ manage: true, staff: true, viewerEmail: "kit@black4.example" }, {}, { person: "om_pat" }).text();
  assert.match(last, /only Admin/);
  assert.doesNotMatch(last, /Remove from company/);
});

test("someone who can't manage people sees the roles and who to ask, and nothing is read", async () => {
  const screen = draw({ manage: false }, {}, { person: "om_sam" });
  const text = await screen.text();
  assert.match(text, /Admins at your company invite people/);
  assert.match(text, /Teammate/);
  assert.deepEqual(screen.calls, []);
});

test("a company without sign-in offers setup to Black 4 staff only", async () => {
  const unbound = { list_customer_access: access({ binding: null, memberships: [], invitations: [] }) };
  assert.doesNotMatch(await draw({ manage: true }, unbound).text(), /Set up company sign-in/);
  const staff = draw({ manage: true, staff: true }, unbound);
  await staff.click("Set up company sign-in");
  assert.deepEqual(writes(staff).map(([name]) => name), ["setup_customer_access"]);
});

test("a link into Company opens only a place that exists, and keeps nothing it can't show", () => {
  assert.deepEqual(companyPlace({ section: "brand", brand: "wren", item: "c1", view: "website" }), { section: "brand", brand: "wren", item: "c1" });
  assert.deepEqual(companyPlace({ section: "brand", view: "nope" }), { section: "brand" });
  // Billing left Company: an old link into it lands on Roles.
  assert.deepEqual(companyPlace({ section: "billing", view: "contact", person: "om_sam" }), { section: "roles" });
  assert.deepEqual(companyPlace({ person: "om_sam" }, false), { section: "roles" });
  assert.deepEqual(companyPlace({ person: "om_sam" }, true), { person: "om_sam" });
  assert.deepEqual(companyPlace({ agent: "a".repeat(64) }, true), { agent: "a".repeat(64) });
  assert.deepEqual(companyPlace({ section: "elsewhere" }, true), {});
});

test("buildAgents toggle, undo cancelled invite, and team agent tool editing / unseat work via workspaceCall", async () => {
  const agentKey = "a".repeat(64);
  const { store, named } = rig({
    list_customer_access: access({
      memberships: [
        member("pat", { roleSlug: "business-admin", name: "Pat Doe", buildAgents: true }),
        member("sam", { name: "Sam Lee", buildAgents: false }),
        member("ada", { roleSlug: "business-admin", name: "Ada Cole" }),
        member("bot", { name: "Scout", agent: { agentKey, label: "Scout", linkId: "lnk-1", seatedAt: "2026-12-01T00:00:00Z" } }),
      ],
      invitations: [invitation("new", { roleSlug: "business-reviewer", tools: { all: false, allowed: ["shop"] }, jobTitle: "Ops" })],
      toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }], people: [] },
    }),
    list_agent_bindings: {
      bindings: [{ agentKey, worksFor: "team", label: "Scout", tools: { all: false, allowed: ["shop"], readOnly: ["shop"] }, principal: { workosUserId: "user_bot", email: "bot@larkfield.example" }, revokedAt: null, inEffect: true }],
    },
  });
  await store.load("larkfield");
  const list = companyPeople(store.stateOf("larkfield").access, "pat@larkfield.example");
  assert.equal(list.people.find((p) => p.id === "om_sam").buildAgents, false);
  assert.equal(list.people.find((p) => p.id === "om_pat").buildAgents, true);
  assert.equal(list.people.find((p) => p.id === "om_ada").buildAgents, false, "what the server didn't say is never guessed from a role");

  await store.setBuildAgents("larkfield", list.people.find((p) => p.id === "om_sam"), true);
  assert.deepEqual(named("set_customer_role"), [{ businessId: "larkfield", membershipId: "om_sam", buildAgents: true }]);

  const inv = list.invited[0];
  await store.cancelInvitation("larkfield", inv);
  assert.equal(store.stateOf("larkfield").lastCancelledInvite.email, inv.email);
  await store.undoCancelInvitation("larkfield");
  assert.deepEqual(named("invite_customer_admin"), [{ businessId: "larkfield", email: inv.email, role: "business-reviewer", tools: { all: false, allowed: ["shop"] }, jobTitle: "Ops" }]);

  const agents = companyAgents(store.stateOf("larkfield").access, store.stateOf("larkfield").bindings);
  assert.equal(agents.length, 1);
  assert.equal(agents[0].label, "Scout");
  assert.equal(agents[0].seated, true);

  await store.setAgentTools("larkfield", agents[0], { all: false, allowed: ["shop"], readOnly: ["shop"], warehouseOnly: ["shop"] });
  assert.deepEqual(named("set_agent_binding"), [{ agentKey, worksFor: "team", businessId: "larkfield", label: "Scout", tools: { all: false, allowed: ["shop"], readOnly: ["shop"] } }]);

  await store.unseatAgent("larkfield", agents[0]);
  assert.deepEqual(named("unseat_agent"), [{ businessId: "larkfield", agentKey }]);
});

test("Company shows map access only when supported and changes only this membership", async () => {
  const options = { manage: true, viewerEmail: "pat@larkfield.example" }, place = { person: "om_sam" };
  const legacy = draw(options, {}, place);
  assert.doesNotMatch(await legacy.text(), /Business Map/);
  const screen = draw(options, { list_customer_access: access({ memberships: [member("sam", { moneyMapAccess: "off" })] }) }, place);
  const pick = (await screen.settle()).find(n => n.type === "select" && n.props["aria-label"] === "Business Map access");
  assert.equal(pick.props.value, "off");
  pick.props.onChange({ target: { value: "view" } });
  await screen.settle();
  assert.deepEqual(writes(screen), [["set_customer_role", { businessId: "larkfield", membershipId: "om_sam", moneyMapAccess: "view" }]]);
  const result = await screen.store.setMoneyMapAccess("larkfield", { editable: false, moneyMapAccess: "off" }, "edit");
  assert.equal(result.ok, false);
  assert.equal(writes(screen).length, 1);
});

test("what may be changed for a person comes from Black 4's answer, whatever their role", async () => {
  const shown = async (roleSlug, answer, building) => {
    const screen = draw({ manage: true, viewerEmail: "pat@larkfield.example" }, {
      list_customer_access: access({ memberships: [member("sam", { roleSlug, moneyMapAccess: "view", buildAgents: true })] }),
      get_person_access: samplePersonAccess({ access: { businessMap: { known: true, level: "view", why: "Said by the server.", ...answer }, agents: { build: true, why: "Said by the server.", ...building } } }),
    }, { person: "om_sam" });
    await screen.settle();
    const nodes = await screen.settle();
    const map = nodes.find((n) => n.type === "select" && n.props["aria-label"] === "Business Map access");
    const agents = nodes.find((n) => n.props?.role === "switch" && n.props?.["aria-label"] === "Can build cloud agents");
    return { closed: map.props.children.flat().filter((option) => option.props.disabled).map((option) => option.props.value), fixed: Boolean(agents.props.disabled), on: agents.props["aria-checked"] };
  };
  // The server's answer for a Viewer's grant and for an Admin's own access, each under the other's role.
  const viewOnly = { change: { off: "off", view: "view", edit: "view" } }, all = { change: { off: "edit", view: "edit", edit: "edit" } };
  assert.deepEqual(await shown("business-admin", viewOnly, { change: true }), { closed: ["edit"], fixed: false, on: true });
  assert.deepEqual(await shown("business-viewer", all, { change: false }), { closed: ["off"], fixed: true, on: true });
  // No word on it: nothing is guessed, and Black 4 decides on the save.
  assert.deepEqual(await shown("business-viewer", {}, {}), { closed: [], fixed: false, on: true });
});

test("staff choose their own business grant explicitly and refresh sign-in only on confirmation", async () => {
  const email = "kit@black4.example", businessId = "larkfield";
  const answers = { list_customer_access: access({ binding: null, staff: [{ email, moneyMapAccess: "off" }] }),
    set_money_map_access: { businessId, email, access: "view" } };
  for (const options of [{ staff: false, viewerEmail: email }, { staff: true, viewerEmail: "other@black4.example" }]) {
    assert.doesNotMatch(await draw({ manage: true, ...options }, answers).text(), /Your Business Map access/);
  }
  let renewals = 0;
  const screen = draw({ manage: true, staff: true, viewerEmail: email, renew: () => { renewals++; } }, answers);
  const pick = (await screen.settle()).find(n => n.type === "select" && n.props["aria-label"] === "Your Business Map access");
  assert.equal(pick.props.value, "off");
  assert.deepEqual(writes(screen), []);
  await pick.props.onChange({ target: { value: "view" } });
  await screen.settle();
  assert.deepEqual(writes(screen), [["set_money_map_access", { businessId, email, access: "view" }]]);
  assert.equal(renewals, 1);
  await pick.props.onChange({ target: { value: "edit" } });
  await screen.settle();
  assert.equal(renewals, 1);
  const current = { staff: true, current: { businessId }, account: { email } };
  const call = workspaceCall({ valid: () => true }, current, async () => ({}));
  for (const change of [{ email: "other@black4.example" }, { businessId: "other" }, { workosUserId: "other" }]) {
    await assert.rejects(call("set_money_map_access", { email, businessId, access: "view", ...change }), /Business changed/);
  }
  current.staff = false;
  await assert.rejects(call("set_money_map_access", { email, businessId, access: "view" }), /Business changed/);
});

test("Company lists each person once by stable id, keeps same-name/email people separate, and deduplicates agents case-insensitively", async () => {
  const keyLower = "a".repeat(64);
  const keyUpper = "A".repeat(64);
  const keyTwo = "b".repeat(64);
  const raw = access({
    memberships: [
      // Same personId across two sign-ins -> collapsed into one person row.
      member("pat_google", { id: "om_pat_1", workosUserId: "user_pat_1", personId: "per_pat", email: "pat@larkfield.example", name: "Pat Doe", roleSlug: "business-admin", lastSignInAt: "2026-12-20T10:00:00Z" }),
      member("pat_ms", { id: "om_pat_2", workosUserId: "user_pat_2", personId: "per_pat", email: "pat.alt@larkfield.example", name: "Pat Doe", roleSlug: "business-teammate", lastSignInAt: "2026-12-29T10:00:00Z" }),
      // Two distinct people who happen to share the same name and email -> NEVER merged.
      member("sam_1", { id: "om_sam_1", workosUserId: "user_sam_1", personId: "per_sam_1", email: "sam@larkfield.example", name: "Sam Lee" }),
      member("sam_2", { id: "om_sam_2", workosUserId: "user_sam_2", personId: "per_sam_2", email: "sam@larkfield.example", name: "Sam Lee" }),
      // Agent seat and kind:"agent" rows -> never listed as people.
      member("bot_seat", { id: "om_bot_1", workosUserId: "user_bot_1", name: "Scout", agent: { agentKey: keyUpper, label: "Scout" } }),
      member("bot_kind", { id: "om_bot_2", workosUserId: "user_bot_2", name: "Helper", kind: "agent", agentKey: keyTwo }),
    ],
    agents: [
      { agentKey: keyTwo.toUpperCase(), label: "Helper", worksFor: "person", principalEmail: "pat@larkfield.example", inEffect: true },
    ],
    invitations: [],
  });
  const bindings = [
    { agentKey: keyLower, worksFor: "team", label: "Scout", revokedAt: null, inEffect: true },
  ];

  const list = companyPeople(raw, "pat.alt@larkfield.example");
  assert.equal(list.people.length, 3, "Pat collapses once; the two Sams stay separate; agents stay out");
  const pat = list.people.find((p) => p.personId === "per_pat");
  assert.ok(pat);
  assert.equal(pat.role, "business-admin");
  assert.equal(pat.you, true, "matches viewer on secondary sign-in email too");
  assert.deepEqual(pat.userIds.sort(), ["user_pat_1", "user_pat_2"]);
  assert.equal(list.people.filter((p) => p.email === "sam@larkfield.example").length, 2);

  const agents = companyAgents(raw, bindings);
  assert.equal(agents.length, 2, "Scout merged across seat + binding despite casing; Helper merged across kind:agent + access.agents");
  assert.deepEqual(agents.map((a) => [a.label, a.agentKey]), [["Helper", keyTwo], ["Scout", keyLower]]);

  // Person screen shows updated Q4 switch label ("Can build cloud agents") and opens via secondary userId or uppercase agentKey.
  const personScreen = draw({ manage: true, viewerEmail: "other@larkfield.example" }, { list_customer_access: raw, list_agent_bindings: { bindings } }, { person: "user_pat_2" });
  const personText = await personScreen.text();
  assert.match(personText, /Pat Doe/);
  assert.match(personText, /Can build cloud agents/);

  const agentScreen = draw({ manage: true, viewerEmail: "other@larkfield.example" }, { list_customer_access: raw, list_agent_bindings: { bindings } }, { agent: keyUpper });
  assert.match(await agentScreen.text(), /Scout/);
});

test("switching businesses during a slow Company load never shows the previous business's results", async () => {
  let resolveSlowA;
  const slowA = new Promise((done) => { resolveSlowA = done; });
  let activeScope = { current: { businessId: "biz-a" }, staff: false, account: { name: "Pat", email: "pat@example.com" } };
  const scope = { valid: (s) => s === activeScope };

  const invoke = async (name, args) => {
    if (name === "list_customer_access" && args.businessId === "biz-a") return slowA;
    if (name === "list_customer_access" && args.businessId === "biz-b") {
      return access({ businessId: "biz-b", binding: { businessId: "biz-b" }, memberships: [member("bea", { name: "Bea Only-B" })] });
    }
    return { requests: [], bindings: [] };
  };

  const scopeA = activeScope;
  const storeA = companyTabStore(workspaceCall(scope, scopeA, invoke));
  const pendingA = storeA.load("biz-a");

  // Switch to biz-b before biz-a responds.
  const scopeB = { current: { businessId: "biz-b" }, staff: false, account: { name: "Pat", email: "pat@example.com" } };
  activeScope = scopeB;
  const storeB = companyTabStore(workspaceCall(scope, scopeB, invoke));
  await storeB.load("biz-b");

  // Now resolve the slow biz-a response late.
  resolveSlowA(access({ businessId: "biz-a", binding: { businessId: "biz-a" }, memberships: [member("ada", { name: "Ada Only-A" })] }));
  await pendingA;

  assert.equal(storeA.stateOf("biz-a").access, null, "stale biz-a response was rejected by workspaceCall");
  const peopleB = companyPeople(storeB.stateOf("biz-b").access);
  assert.deepEqual(peopleB.people.map((p) => p.name), ["Bea Only-B"]);
});

test("removing a person with multiple sign-ins revokes every membership, reports any sign-in that retains access, and leaves other businesses unchanged", async () => {
  const twoSignIns = () => [
    member("admin", { id: "om_admin", workosUserId: "user_admin", email: "admin@larkfield.example", name: "Admin One", roleSlug: "business-admin" }),
    member("pat_google", { id: "om_pat_1", workosUserId: "user_pat_1", personId: "per_pat", email: "pat@larkfield.example", name: "Pat Doe", roleSlug: "business-reviewer" }),
    member("pat_ms", { id: "om_pat_2", workosUserId: "user_pat_2", personId: "per_pat", email: "pat.alt@larkfield.example", name: "Pat Doe", roleSlug: "business-teammate" }),
  ];

  // 1. Secondary sign-in email is also treated as already in the company when inviting.
  const initialList = companyPeople(access({ memberships: twoSignIns() }), "admin@larkfield.example");
  assert.match(companyInviteProblem(initialList, companyEmails("pat.alt@larkfield.example")), /already in the company/);

  // 2. Full removal across two sign-ins in business A leaves business B completely untouched.
  let bizAMembers = twoSignIns();
  const bizBMembers = [member("pat_b", { id: "om_pat_b", workosUserId: "user_pat_1", personId: "per_pat", email: "pat@larkfield.example", name: "Pat Doe", roleSlug: "business-reviewer" })];
  const revokedCalls = [];
  const store = companyTabStore(async (name, args) => {
    if (name === "list_customer_access") {
      return access({ businessId: args.businessId, binding: { businessId: args.businessId }, memberships: args.businessId === "biz-a" ? bizAMembers : bizBMembers });
    }
    if (name === "list_access_requests") return { requests: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    if (name === "revoke_customer_access") {
      revokedCalls.push(args);
      if (args.businessId === "biz-a") bizAMembers = bizAMembers.filter((m) => m.id !== args.membershipId);
      return { offboarding: { jobsTheyOwn: args.membershipId === "om_pat_1" ? [{ jobId: "j1", name: "Weekly digest" }] : [] } };
    }
    return {};
  });
  await store.load("biz-a");
  await store.load("biz-b");
  const patA = companyPeople(store.stateOf("biz-a").access, "admin@larkfield.example").people.find((p) => p.personId === "per_pat");
  assert.equal(patA.memberships.length, 2);

  const fullResult = await store.remove("biz-a", patA);
  assert.equal(fullResult.ok, true);
  assert.deepEqual(revokedCalls, [
    { businessId: "biz-a", membershipId: "om_pat_1" },
    { businessId: "biz-a", membershipId: "om_pat_2" },
  ]);
  assert.match(store.stateOf("biz-a").notice.text, /Pat Doe no longer has access.*Weekly digest/);
  assert.equal(companyPeople(store.stateOf("biz-b").access).people.length, 1, "another business stays untouched");
  assert.equal(companyPeople(store.stateOf("biz-b").access).people[0].id, "om_pat_b");

  // Helper to click a People list row button containing the person's name.
  const openRow = async (screen, name) => {
    const words = (node) => typeof node === "string" ? node : node?.text ?? (Array.isArray(node) ? node.map(words).join(" ") : node && typeof node === "object" ? words(node.props?.children) : "");
    const row = (await screen.settle()).find((n) => n.type === "button" && typeof n.props?.onClick === "function" && words(n).includes(name));
    assert.ok(row, `a ${name} row button`);
    await row.props.onClick({ stopPropagation() {} });
  };

  // 3. Partial failure via People list row click: first sign-in revoked, second fails -> returns to People with notice preserved (never "isn't in the company any more") and names the sign-in that retains access.
  let partialMembers = twoSignIns();
  const partialScreen = draw({ manage: true, viewerEmail: "admin@larkfield.example", businessName: "Larkfield" }, {
    list_customer_access: () => access({ memberships: partialMembers }),
    revoke_customer_access: ({ membershipId }) => {
      if (membershipId === "om_pat_1") {
        partialMembers = partialMembers.filter((m) => m.id !== "om_pat_1");
        return {};
      }
      return refuse("revoke_failed", "WorkOS rejected removal.");
    },
  });
  await openRow(partialScreen, "Pat Doe");
  await partialScreen.click("Remove from company");
  const confirmText = await partialScreen.text();
  assert.match(confirmText, /pat@larkfield\.example and pat\.alt@larkfield\.example \(2 sign-ins\)/);
  await partialScreen.click("Remove");
  const afterPartialText = await partialScreen.text();
  assert.doesNotMatch(afterPartialText, /isn't in the company any more/i);
  assert.doesNotMatch(afterPartialText, /no longer has access/);
  assert.match(afterPartialText, /Removed pat@larkfield\.example, but pat\.alt@larkfield\.example still has access/);
  assert.match(afterPartialText, /WorkOS rejected removal/);
  assert.match(afterPartialText, /Pat Doe/);

  // 3b. Lost reply via People list row click: both removals take effect server-side, second reply is lost -> returns to People with unconfirmed warning visible (never "isn't in the company any more" or "still has access").
  let lostUiMembers = twoSignIns();
  const lostUiScreen = draw({ manage: true, viewerEmail: "admin@larkfield.example", businessName: "Larkfield" }, {
    list_customer_access: () => access({ memberships: lostUiMembers }),
    revoke_customer_access: ({ membershipId }) => {
      lostUiMembers = lostUiMembers.filter((m) => m.id !== membershipId);
      if (membershipId === "om_pat_2") return offline();
      return {};
    },
  });
  await openRow(lostUiScreen, "Pat Doe");
  await lostUiScreen.click("Remove from company");
  await lostUiScreen.click("Remove");
  const afterLostUiText = await lostUiScreen.text();
  assert.doesNotMatch(afterLostUiText, /isn't in the company any more/i);
  assert.doesNotMatch(afterLostUiText, /still ha(?:s|ve) access/i);
  assert.doesNotMatch(afterLostUiText, /no longer has access/i);
  assert.match(afterLostUiText, /didn't get a reply confirming removal of pat\.alt@larkfield\.example/i);

  // 4. Server still returns another active sign-in for the same personId after single-id revoke -> explicitly names the retained sign-in.
  const retainedRig = rig({
    list_customer_access: () => access({
      memberships: [
        member("admin", { id: "om_admin", workosUserId: "user_admin", email: "admin@larkfield.example", roleSlug: "business-admin" }),
        member("pat_ms", { id: "om_pat_2", workosUserId: "user_pat_2", personId: "per_pat", email: "pat.alt@larkfield.example", name: "Pat Doe" }),
      ],
    }),
    revoke_customer_access: {},
  });
  const stalePerson = { id: "om_pat_1", personId: "per_pat", name: "Pat Doe", email: "pat@larkfield.example", memberIds: ["om_pat_1"] };
  const retainedResult = await retainedRig.store.remove("larkfield", stalePerson);
  assert.equal(retainedResult.ok, false);
  assert.equal(retainedRig.store.stateOf("larkfield").notice.tone, "problem");
  assert.match(retainedRig.store.stateOf("larkfield").notice.text, /pat\.alt@larkfield\.example still has access/);
  assert.doesNotMatch(retainedRig.store.stateOf("larkfield").notice.text, /no longer has access/);

  // 5. Both revokes succeed, yet the refreshed list still returns the second ID active -> NEVER excludes acknowledged IDs or claims all access gone.
  let ackListCalls = 0;
  const ackRetainedRig = rig({
    list_customer_access: () => {
      ackListCalls += 1;
      return access({
        memberships: ackListCalls === 1
          ? twoSignIns()
          : twoSignIns().filter((m) => m.id !== "om_pat_1"),
      });
    },
    revoke_customer_access: {},
  });
  await ackRetainedRig.store.load("larkfield");
  const ackPat = companyPeople(ackRetainedRig.store.stateOf("larkfield").access, "admin@larkfield.example").people.find((p) => p.personId === "per_pat");
  const ackResult = await ackRetainedRig.store.remove("larkfield", ackPat);
  assert.equal(ackResult.ok, false);
  assert.deepEqual(ackResult.retained, ["pat.alt@larkfield.example"]);
  assert.equal(ackRetainedRig.store.stateOf("larkfield").notice.tone, "problem");
  assert.match(ackRetainedRig.store.stateOf("larkfield").notice.text, /Removed pat@larkfield\.example, but pat\.alt@larkfield\.example still has access\./);
  assert.doesNotMatch(ackRetainedRig.store.stateOf("larkfield").notice.text, /no longer has access/);

  // 6. Both revokes succeed, but the post-revoke refresh fails (or returns invalid data) leaving stale cached data -> reports uncertainty and never claims all access gone.
  let failRefreshCalls = 0;
  const failedRefreshRig = rig({
    list_customer_access: () => {
      failRefreshCalls += 1;
      if (failRefreshCalls === 1) return access({ memberships: twoSignIns() });
      return offline();
    },
    revoke_customer_access: {},
  });
  await failedRefreshRig.store.load("larkfield");
  const refreshPat = companyPeople(failedRefreshRig.store.stateOf("larkfield").access, "admin@larkfield.example").people.find((p) => p.personId === "per_pat");
  const refreshFailResult = await failedRefreshRig.store.remove("larkfield", refreshPat);
  assert.equal(refreshFailResult.ok, false);
  assert.equal(refreshFailResult.unconfirmed, true);
  assert.equal(failedRefreshRig.store.stateOf("larkfield").notice.tone, "problem");
  assert.match(failedRefreshRig.store.stateOf("larkfield").notice.text, /couldn't refresh the list to confirm whether they still have access/i);
  assert.doesNotMatch(failedRefreshRig.store.stateOf("larkfield").notice.text, /no longer has access/);

  let invalidRefreshCalls = 0;
  const invalidRefreshRig = rig({
    list_customer_access: () => {
      invalidRefreshCalls += 1;
      if (invalidRefreshCalls === 1) return access({ memberships: twoSignIns() });
      return { memberships: null };
    },
    revoke_customer_access: {},
  });
  await invalidRefreshRig.store.load("larkfield");
  const invalidPat = companyPeople(invalidRefreshRig.store.stateOf("larkfield").access, "admin@larkfield.example").people.find((p) => p.personId === "per_pat");
  const invalidResult = await invalidRefreshRig.store.remove("larkfield", invalidPat);
  assert.equal(invalidResult.ok, false);
  assert.equal(invalidResult.unconfirmed, true);
  assert.doesNotMatch(invalidRefreshRig.store.stateOf("larkfield").notice.text, /no longer has access/);

  // 7. Second removal takes effect server-side, but its reply is lost -> refresh shows both gone;
  // notice reports the missing reply as unconfirmed and NEVER says "still has access".
  let lostReplyMembers = twoSignIns();
  const lostReplyRig = rig({
    list_customer_access: () => access({ memberships: lostReplyMembers }),
    revoke_customer_access: ({ membershipId }) => {
      lostReplyMembers = lostReplyMembers.filter((m) => m.id !== membershipId);
      if (membershipId === "om_pat_2") return offline();
      return {};
    },
  });
  await lostReplyRig.store.load("larkfield");
  const lostReplyPat = companyPeople(lostReplyRig.store.stateOf("larkfield").access, "admin@larkfield.example").people.find((p) => p.personId === "per_pat");
  const lostReplyResult = await lostReplyRig.store.remove("larkfield", lostReplyPat);
  assert.equal(lostReplyResult.ok, false);
  assert.equal(lostReplyResult.unconfirmed, true);
  assert.deepEqual(lostReplyResult.retained, []);
  assert.equal(lostReplyRig.store.stateOf("larkfield").notice.tone, "problem");
  assert.match(lostReplyRig.store.stateOf("larkfield").notice.text, /didn't get a reply confirming removal of pat\.alt@larkfield\.example/i);
  assert.doesNotMatch(lostReplyRig.store.stateOf("larkfield").notice.text, /still ha(?:s|ve) access/i);
  assert.doesNotMatch(lostReplyRig.store.stateOf("larkfield").notice.text, /no longer has access/i);
});

const samplePersonAccess = (over = {}) => {
  const { access: accessOver, ...rest } = over;
  const activeAccess = {
    active: true,
    screens: [
      { id: "work", shown: true, why: "Work is shown to every active member." },
      { id: "context", shown: true, why: "Reviewers can read business context." },
      { id: "home", shown: true, why: "Goals is shown to every active member." },
      { id: "jobs", shown: true, why: "Reviewers can view shared jobs." },
      { id: "reviews", shown: true, why: "Reviewers can decide items they are eligible for." },
      { id: "reports", shown: true, why: "Reviewers can read shared Reports." },
      { id: "tools", shown: true, why: "The company's tools and what agents may do in each, without changing them." },
      { id: "data", shown: false, why: "Only the company's Admins see Data for now." },
      { id: "company", shown: true, why: "Roles, Details and Brand; People and Access are for Admins." },
      { id: "admin", shown: false, why: "Only the company's Admins see Admin." },
      { id: "team", shown: true, why: "An older address; it opens Tools." },
      { id: "roadmap", shown: true, why: "An older address; it opens Jobs." },
      { id: "you", shown: true, why: "Their own profile: job titles, their own accounts and the AI apps that may use them." },
    ],
    tools: {
      known: true,
      list: [
        { connectionId: "shop", label: "Shopify", level: "work", why: "Granted read and edit by the Store team." },
        { connectionId: "ads", label: "Meta Ads REST", level: "look", why: "Granted read only personally." },
        { connectionId: "ga", label: "GA4", level: "numbers", why: "Limited to reports only." },
        { connectionId: "klaviyo", label: "Klaviyo", level: "none", why: "Not included in their tool grants." },
      ],
    },
    data: {
      known: true,
      areas: ["orders", "traffic"],
      records: false,
      why: "Their groups' data settings apply to them: only 2 data areas; single records are for the people who run the business.",
    },
    agents: { build: false, why: "It isn't switched on for them; an Admin can do that in Company → People." },
    businessMap: { known: true, level: "view", why: "Viewing Business Map was given to them personally; the Reviewer role alone has none." },
  };
  return {
    businessId: "larkfield",
    person: { id: "user_sam", name: "Sam Lee", email: "sam@larkfield.example", status: "active", role: { slug: "business-reviewer", name: "Reviewer" } },
    access: accessOver?.active === false ? accessOver : { ...activeAccess, ...(accessOver ?? {}) },
    ...rest,
  };
};

test("Person shows server get_person_access in menu order with tools, data, agents, Business Map and every why", async () => {
  const screen = draw(
    { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: access({
        memberships: [member("pat", { roleSlug: "business-admin", name: "Pat Doe" }), member("sam", { name: "Sam Lee" })],
        toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }], people: [] },
      }),
      get_person_access: () => samplePersonAccess(),
    },
    { person: "om_sam" },
  );
  const text = await screen.text();
  assert.deepEqual(
    screen.calls.filter(([name]) => name === "get_person_access").map(([, args]) => args),
    [{ businessId: "larkfield", person: "user_sam" }],
  );
  assert.equal(screen.calls.some(([name]) => name === "get_data_access"), false, "never calls get_data_access");
  assert.match(text, /What they see in Black 4/);
  // Screens stay in server menu order and omit older-Core legacy ids (company, tools, team, roadmap).
  const screensStart = text.indexOf("Screens");
  const toolsStart = text.indexOf("Tools", screensStart);
  assert.ok(screensStart >= 0 && toolsStart > screensStart);
  const screensSlice = text.slice(screensStart, toolsStart);
  const order = ["Work", "Context", "Goals", "Jobs", "Reviews", "Reports", "Data", "Admin", "My Account"];
  let cursor = 0;
  for (const label of order) {
    const next = screensSlice.indexOf(label, cursor);
    assert.ok(next >= cursor, `expected screen ${label} after offset ${cursor}`);
    cursor = next + label.length;
  }
  assert.doesNotMatch(screensSlice, /Roles, Details and Brand/);
  assert.doesNotMatch(screensSlice, /An older address/);
  assert.doesNotMatch(screensSlice, /The company's tools and what agents may do/);
  assert.match(screensSlice, /Only the company's Admins see Admin\./);
  assert.match(text, /Shopify.*Granted read and edit by the Store team\..*Read and edit/);
  assert.match(text, /Meta Ads.*Granted read only personally\..*Read only/);
  assert.match(text, /GA4.*Limited to reports only\..*Reports only/);
  assert.match(text, /Klaviyo.*Not included in their tool grants\..*No access/);
  assert.match(text, /Totals only.*Their groups' data settings apply to them.*Totals only/);
  assert.match(text, /Cloud agents.*It isn't switched on for them.*Off/);
  assert.match(text, /Business Map.*Viewing Business Map was given to them personally.*View/);
  assert.doesNotMatch(text, /Tools they can use/, "client-computed duplicate hides once server access loads");

  // Single records + admin agent-building + edit Business Map (also accepts missing areas once server drops them).
  const adminScreen = draw(
    { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: access({ memberships: [member("pat", { roleSlug: "business-admin", name: "Pat Doe" })] }),
      get_person_access: () => samplePersonAccess({
        person: { id: "user_pat", name: "Pat Doe", email: "pat@larkfield.example", status: "active", role: { slug: "business-admin", name: "Admin" } },
        access: {
          data: { known: true, records: true, why: "They run the business, so they can open single orders, customers and records." },
          agents: { build: true, why: "Admins can always build agents." },
          businessMap: { known: true, level: "edit", why: "Their role, Admin, includes editing Business Map." },
        },
      }),
    },
    { person: "om_pat" },
  );
  const adminText = await adminScreen.text();
  assert.equal(adminScreen.calls.some(([name]) => name === "get_data_access"), false);
  assert.match(adminText, /What you see in Black 4/);
  assert.match(adminText, /Records and totals.*Includes single records/);
  assert.match(adminText, /Cloud agents.*Admins can always build agents\..*Can build/);
  assert.match(adminText, /Business Map.*Their role, Admin, includes editing Business Map\..*Edit/);
});

test("What they see in Black 4 hides legacy older-Core screen ids for Viewer, Reviewer, and Teammate while keeping tool grants", async () => {
  // Exact 13-screen server list from additive client-screens.ts (#2659): company/tools/team/roadmap stay shown:true for older Core, while data and admin are hidden for non-Admins.
  const serverScreensFor = (role) => [
    { id: "work", shown: true, why: "Their own Work list: what waits on them, and nobody else's." },
    { id: "context", shown: true, why: role === "business-viewer" ? "The business's context, read only." : "The business's context; they can read and edit it." },
    { id: "home", shown: true, why: "The business's goals, with the jobs and skills behind them." },
    { id: "jobs", shown: true, why: role === "business-viewer" ? "The business's jobs, read only; they can't add or run one." : "The business's jobs; they can add and run them, and change their own." },
    { id: "reviews", shown: true, why: "The company's Reviews that reach their teams and tools." },
    { id: "reports", shown: true, why: "Reports from the business's jobs, with what is new to them." },
    { id: "tools", shown: true, why: role === "business-viewer" ? "Only a note that an admin at the company manages business tools, and their own accounts in You." : "The company's tools and what agents may do in each, without changing them." },
    { id: "data", shown: false, why: "Only the company's Admins see Data for now." },
    { id: "company", shown: true, why: "Roles, Details and Brand; People and Access are for Admins." },
    { id: "admin", shown: false, why: "Only the company's Admins see Admin." },
    { id: "team", shown: true, why: "An older address; it opens Tools." },
    { id: "roadmap", shown: true, why: "An older address; it opens Jobs." },
    { id: "you", shown: true, why: "Their own profile: job titles, their own accounts and the AI apps that may use them." },
  ];
  for (const [slug, name] of [
    ["business-viewer", "Viewer"],
    ["business-reviewer", "Reviewer"],
    ["business-teammate", "Teammate"],
  ]) {
    const screen = draw(
      { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" },
      {
        list_customer_access: access({
          memberships: [member("pat", { roleSlug: "business-admin", name: "Pat Doe" }), member("sam", { roleSlug: slug, name: "Sam Lee" })],
          toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }], people: [] },
        }),
        get_person_access: () => samplePersonAccess({
          person: { id: "user_sam", name: "Sam Lee", email: "sam@larkfield.example", status: "active", role: { slug, name } },
          access: { screens: serverScreensFor(slug) },
        }),
      },
      { person: "om_sam" },
    );
    const text = await screen.text();
    const screensStart = text.indexOf("Screens");
    const toolsStart = text.indexOf("Tools", screensStart);
    assert.ok(screensStart >= 0 && toolsStart > screensStart, `${slug}: Screens and Tools sections rendered`);
    const screensSlice = text.slice(screensStart, toolsStart);
    for (const shownLabel of ["Work", "Context", "Goals", "Jobs", "Reviews", "Reports", "My Account"]) {
      assert.match(screensSlice, new RegExp(`${shownLabel}[\\s\\S]*?Shown`), `${slug}: ${shownLabel} is Shown`);
    }
    assert.match(screensSlice, /Data[\s\S]*?Only the company's Admins see Data for now\.[\s\S]*?Hidden/, `${slug}: Data is Hidden`);
    assert.match(screensSlice, /Admin[\s\S]*?Only the company's Admins see Admin\.[\s\S]*?Hidden/, `${slug}: Admin is Hidden`);
    for (const legacy of [/\bCompany\b/, /\bTools\b/, /\bTeam\b/, /\bRoadmap\b/]) {
      assert.doesNotMatch(screensSlice, legacy, `${slug}: legacy screen ${legacy} omitted from Screens`);
    }
    // Separate tool grants section remains intact below Screens.
    const toolsSlice = text.slice(toolsStart);
    assert.match(toolsSlice, /Shopify.*Granted read and edit by the Store team\..*Read and edit/, `${slug}: tool grants preserved`);
  }
});

test("Person shows only the server sentence when membership access is inactive, with no screens or rights", async () => {
  const screen = draw(
    { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: access({
        memberships: [member("pat", { roleSlug: "business-admin", name: "Pat Doe" }), member("sam", { name: "Sam Lee", status: "removal_pending" })],
        toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }], people: [] },
      }),
      get_person_access: () => samplePersonAccess({
        person: { id: "user_sam", name: "Sam Lee", email: "sam@larkfield.example", status: "removal_pending", role: { slug: "business-reviewer", name: "Reviewer" } },
        access: { active: false, why: "Their membership is being removed, so they have no active screens or access in this business." },
      }),
    },
    { person: "om_sam" },
  );
  const text = await screen.text();
  assert.match(text, /No active access.*Their membership is being removed, so they have no active screens or access in this business\..*Inactive/);
  assert.doesNotMatch(text, /Screens/);
  assert.doesNotMatch(text, /Cloud agents/);
  assert.doesNotMatch(text, /Business Map/);
  assert.doesNotMatch(text, /Change tools/);
  assert.doesNotMatch(text, /Tools they can use/);
  assert.doesNotMatch(text, /Shopify/, "inactive answer never falls back to legacy client tool rows");
});

test("Person shows server sentences for unknown tools, data, and Business Map, never collapsing them to no access", async () => {
  const screen = draw(
    { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" },
    {
      get_person_access: () => samplePersonAccess({
        access: {
          tools: { known: false, why: "Not known yet. They may have only just joined, or still need to confirm their email." },
          data: { known: false, why: "Data settings couldn't be read just now, so which data areas they see is unknown." },
          businessMap: { known: false, why: "Personal Business Map grants couldn't be read just now, so their Business Map access is unknown." },
        },
      }),
    },
    { person: "om_sam" },
  );
  const text = await screen.text();
  assert.match(text, /Tool access.*Not known yet\. They may have only just joined, or still need to confirm their email\..*Unknown/);
  assert.match(text, /Data access.*Data settings couldn't be read just now, so which data areas they see is unknown\..*Unknown/);
  assert.match(text, /Business Map.*Personal Business Map grants couldn't be read just now, so their Business Map access is unknown\..*Unknown/);
  assert.doesNotMatch(text, /No tools are connected yet/);
  assert.doesNotMatch(text, /No data areas/);
  assert.doesNotMatch(text, /All data areas/);
  assert.doesNotMatch(text, /Business Map \| Personal Business Map grants[^|]*\| (?:Off|View|Edit)\b/);
});

test("stale, mismatched, unsupported, and failed get_person_access reads never display wrong or pre-edit explanations", async () => {
  // 1. Mismatched businessId, mismatched person.id, legacy flat payload, or server error never falls back to legacy client tools.
  const withLegacyTools = access({
    toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }], people: [] },
  });
  const failedRead = draw(
    { manage: true, viewerEmail: "pat@larkfield.example" },
    { list_customer_access: withLegacyTools, get_person_access: () => refuse("server_error", "Platform Control timed out.") },
    { person: "om_sam" },
  );
  const failedText = await failedRead.text();
  assert.match(failedText, /Platform Control timed out\./);
  assert.doesNotMatch(failedText, /Tools they can use/, "failed read never falls back to legacy tools");
  assert.doesNotMatch(failedText, /Shopify/, "failed read never displays legacy Shopify Read and edit");

  const wrongBiz = draw(
    { manage: true, viewerEmail: "pat@larkfield.example" },
    { list_customer_access: withLegacyTools, get_person_access: () => samplePersonAccess({ businessId: "other-biz" }) },
    { person: "om_sam" },
  );
  const wrongBizText = await wrongBiz.text();
  assert.match(wrongBizText, /unexpected access answer/i);
  assert.doesNotMatch(wrongBizText, /Granted read and edit by the Store team/);
  assert.doesNotMatch(wrongBizText, /Tools they can use/);
  assert.doesNotMatch(wrongBizText, /Shopify/);

  const wrongPerson = draw(
    { manage: true, viewerEmail: "pat@larkfield.example" },
    { get_person_access: () => samplePersonAccess({ person: { id: "user_pat", name: "Pat", email: "pat@larkfield.example", status: "active", role: { slug: "business-admin", name: "Admin" } } }) },
    { person: "om_sam" },
  );
  const wrongPersonText = await wrongPerson.text();
  assert.match(wrongPersonText, /unexpected access answer/i);
  assert.doesNotMatch(wrongPersonText, /Granted read and edit by the Store team/);

  const missingAccessEnvelope = draw(
    { manage: true, viewerEmail: "pat@larkfield.example" },
    { get_person_access: () => ({ businessId: "larkfield", person: { id: "user_sam" }, screens: [] }) },
    { person: "om_sam" },
  );
  assert.match(await missingAccessEnvelope.text(), /unexpected access answer/i);

  // 2. Older server returning unknown_tool falls back quietly to existing tools section.
  const older = draw(
    { manage: true, viewerEmail: "pat@larkfield.example" },
    {
      list_customer_access: access({ toolAccess: { tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }], people: [] } }),
      get_person_access: () => refuse("unknown_tool", "No tool get_person_access"),
    },
    { person: "om_sam" },
  );
  const olderText = await older.text();
  assert.doesNotMatch(olderText, /What they see in Black 4/);
  assert.doesNotMatch(olderText, /No tool get_person_access/);
  assert.match(olderText, /Tools they can use/);

  // 3. Out-of-order responses: older slow reply never overwrites a newer reply.
  const resolvers = [];
  const { store } = rig({
    get_person_access: () => new Promise((done) => resolvers.push(done)),
  });
  const first = store.loadPersonAccess("larkfield", "user_sam", { force: true });
  const second = store.loadPersonAccess("larkfield", "user_sam", { force: true });
  resolvers[1](samplePersonAccess({ access: { agents: { build: true, why: "Newer answer won." } } }));
  await second;
  resolvers[0](samplePersonAccess({ access: { agents: { build: false, why: "Stale answer lost." } } }));
  await first;
  assert.equal(store.stateOf("larkfield").personAccess.get("user_sam").data.access.agents.why, "Newer answer won.");

  // 4. Editing a person's role clears stale explanations and reloads; if reload fails, stale rows stay cleared.
  let roleAccessCall = 0;
  let samRole = "business-reviewer";
  const editScreen = draw(
    { manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: () => access({ memberships: [member("pat", { roleSlug: "business-admin" }), member("sam", { name: "Sam Lee", roleSlug: samRole })] }),
      set_customer_role: () => { samRole = "business-admin"; return {}; },
      get_person_access: () => {
        roleAccessCall += 1;
        if (roleAccessCall === 1) return samplePersonAccess({ access: { agents: { build: false, why: "Pre-edit explanation." } } });
        return refuse("server_error", "Platform Control is busy.");
      },
    },
    { person: "om_sam" },
  );
  assert.match(await editScreen.text(), /Pre-edit explanation\./);
  await editScreen.pick("Admin");
  await editScreen.click("Make an Admin");
  const afterEdit = await editScreen.text();
  assert.equal(roleAccessCall, 2, "reloaded person access after role edit");
  assert.doesNotMatch(afterEdit, /Pre-edit explanation\./, "never leaves stale pre-edit explanation behind on reload failure");
  assert.match(afterEdit, /Platform Control is busy\./);
});

test("Person with multiple sign-ins binds tools, role, job title, Business Map, and cloud agents to the selected membership and clears confirmations on switch", async () => {
  const raw = access({
    memberships: [
      member("admin", { id: "om_admin", workosUserId: "user_admin", email: "admin@larkfield.example", roleSlug: "business-admin" }),
      member("pat_1", { id: "om_pat_1", workosUserId: "user_pat_1", personId: "per_pat", email: "pat@larkfield.example", name: "Pat Doe", roleSlug: "business-admin", jobTitle: "Owner", moneyMapAccess: "edit", buildAgents: true }),
      member("pat_2", { id: "om_pat_2", workosUserId: "user_pat_2", personId: "per_pat", email: "pat.alt@larkfield.example", name: "Pat Doe", roleSlug: "business-teammate", jobTitle: "Ops", moneyMapAccess: "off", buildAgents: false }),
    ],
    toolAccess: {
      tools: [{ connectionId: "shop", label: "Shopify", provider: "shopify" }],
      people: [
        { workosUserId: "user_pat_1", all: true, allowed: [], readOnly: [] },
        { workosUserId: "user_pat_2", all: false, allowed: ["shop"], readOnly: [] },
      ],
    },
  });
  const screen = draw(
    { manage: true, viewerEmail: "admin@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: raw,
      get_person_access: ({ person }) => samplePersonAccess({
        person: { id: person, name: "Pat Doe", email: person === "user_pat_1" ? "pat@larkfield.example" : "pat.alt@larkfield.example", status: "active", role: { slug: person === "user_pat_1" ? "business-admin" : "business-teammate", name: person === "user_pat_1" ? "Admin" : "Teammate" } },
        access: { agents: { build: person === "user_pat_1", why: person === "user_pat_1" ? "Primary sign-in builds agents." : "Secondary sign-in cannot build agents." } },
      }),
      set_customer_role: {},
    },
    { person: "om_pat_1" },
  );
  assert.match(await screen.text(), /Primary sign-in builds agents\./);

  // Pending Role confirmation on primary sign-in clears when switching to secondary sign-in.
  await screen.pick("Viewer");
  assert.match(await screen.text(), /Make Pat Doe a Viewer\?/);
  await screen.click("pat.alt@larkfield.example");
  const afterSwitch = await screen.text();
  assert.match(afterSwitch, /Secondary sign-in cannot build agents\./);
  assert.doesNotMatch(afterSwitch, /Make Pat Doe a Viewer\?/, "switching sign-in clears pending role confirmation");

  // Pending Remove confirmation also clears on switch.
  await screen.click("Remove from company");
  assert.match(await screen.text(), /Remove Pat Doe from Larkfield\?/);
  await screen.click("pat@larkfield.example");
  assert.doesNotMatch(await screen.text(), /Remove Pat Doe from Larkfield\?/, "switching sign-in clears pending remove confirmation");
  await screen.click("pat.alt@larkfield.example");

  // 1. Role edit targets om_pat_2.
  await screen.pick("Viewer");
  assert.match(await screen.text(), /Sign-in: pat\.alt@larkfield\.example\./);
  await screen.click("Make a Viewer");

  // 2. Job title edit targets om_pat_2.
  await screen.type("Job title", " Floor lead ");
  await screen.click("Save job title");

  // 3. Business Map edit targets om_pat_2.
  const mapSelect = (await screen.settle()).find((n) => n.type === "select" && n.props["aria-label"] === "Business Map access");
  assert.equal(mapSelect.props.value, "off");
  await mapSelect.props.onChange({ target: { value: "view" } });
  await screen.settle();

  // 4. Cloud agent toggle targets om_pat_2.
  const agentSwitch = (await screen.settle()).find((n) => n.props?.role === "switch" && n.props?.["aria-label"] === "Can build cloud agents");
  assert.ok(agentSwitch, "cloud agents switch present for non-admin secondary sign-in");
  assert.equal(agentSwitch.props["aria-checked"], false);
  await agentSwitch.props.onClick();
  await screen.settle();

  // 5. Change tools -> Save targets om_pat_2 and returns with user_pat_2 selected.
  await screen.click("Change tools");
  assert.match(await screen.text(), /pat\.alt@larkfield\.example · Teammate/);
  await screen.choose("Access to Shopify", "Read only");
  await screen.click("Save");

  assert.deepEqual(writes(screen), [
    ["set_customer_role", { businessId: "larkfield", membershipId: "om_pat_2", role: "business-viewer" }],
    ["set_customer_role", { businessId: "larkfield", membershipId: "om_pat_2", jobTitle: "Floor lead" }],
    ["set_customer_role", { businessId: "larkfield", membershipId: "om_pat_2", moneyMapAccess: "view" }],
    ["set_customer_role", { businessId: "larkfield", membershipId: "om_pat_2", buildAgents: true }],
    ["set_customer_role", { businessId: "larkfield", membershipId: "om_pat_2", tools: { all: false, allowed: ["shop"], readOnly: ["shop"], warehouseOnly: [] } }],
  ]);

  // 6. All-sign-in Remove stays explicitly labeled for both sign-ins and revokes both.
  assert.match(await screen.text(), /Secondary sign-in cannot build agents\./);
  await screen.click("Remove from company");
  assert.match(await screen.text(), /pat@larkfield\.example and pat\.alt@larkfield\.example \(2 sign-ins\)/);
  await screen.click("Remove");
  assert.deepEqual(
    writes(screen).filter(([name]) => name === "revoke_customer_access"),
    [
      ["revoke_customer_access", { businessId: "larkfield", membershipId: "om_pat_1" }],
      ["revoke_customer_access", { businessId: "larkfield", membershipId: "om_pat_2" }],
    ],
  );
});

test("Person clears pending Role and Remove confirmations when the membership list refreshes", async () => {
  // 1. Role confirmation on sign-in 2 clears when a job-title save refreshes the list and sign-in 2 disappears (never demoting sign-in 1).
  let roleList = [
    member("admin", { id: "om_admin", workosUserId: "user_admin", email: "admin@larkfield.example", roleSlug: "business-admin" }),
    member("pat_1", { id: "om_pat_1", workosUserId: "user_pat_1", personId: "per_pat", email: "pat@larkfield.example", name: "Pat Doe", roleSlug: "business-admin", jobTitle: "Owner" }),
    member("pat_2", { id: "om_pat_2", workosUserId: "user_pat_2", personId: "per_pat", email: "pat.alt@larkfield.example", name: "Pat Doe", roleSlug: "business-teammate", jobTitle: "Ops" }),
  ];
  const roleScreen = draw(
    { manage: true, viewerEmail: "admin@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: () => access({ memberships: roleList }),
      get_person_access: ({ person }) => samplePersonAccess({
        person: { id: person, name: "Pat Doe", email: person === "user_pat_1" ? "pat@larkfield.example" : "pat.alt@larkfield.example", status: "active", role: { slug: person === "user_pat_1" ? "business-admin" : "business-teammate", name: person === "user_pat_1" ? "Admin" : "Teammate" } },
      }),
      set_customer_role: (args) => {
        if ("jobTitle" in args) roleList = roleList.filter((m) => m.id !== "om_pat_2");
        return {};
      },
    },
    { person: "om_pat_1" },
  );
  await roleScreen.click("pat.alt@larkfield.example");
  await roleScreen.pick("Viewer");
  assert.match(await roleScreen.text(), /Make Pat Doe a Viewer\?.*Sign-in: pat\.alt@larkfield\.example\./);
  await roleScreen.type("Job title", " Lead ");
  await roleScreen.click("Save job title");
  const afterDrop = await roleScreen.text();
  assert.doesNotMatch(afterDrop, /Make Pat Doe a Viewer\?/, "role confirmation clears when membership list refreshes");
  await assert.rejects(roleScreen.click("Make a Viewer"), /a Make a Viewer button/);
  assert.deepEqual(writes(roleScreen), [
    ["set_customer_role", { businessId: "larkfield", membershipId: "om_pat_2", jobTitle: "Lead" }],
  ]);

  // 2. Remove confirmation armed for 2 sign-ins clears when refresh adds a 3rd sign-in, requiring a fresh selection.
  let removeList = [
    member("admin", { id: "om_admin", workosUserId: "user_admin", email: "admin@larkfield.example", roleSlug: "business-admin" }),
    member("pat_1", { id: "om_pat_1", workosUserId: "user_pat_1", personId: "per_pat", email: "pat@larkfield.example", name: "Pat Doe", roleSlug: "business-reviewer" }),
    member("pat_2", { id: "om_pat_2", workosUserId: "user_pat_2", personId: "per_pat", email: "pat.alt@larkfield.example", name: "Pat Doe", roleSlug: "business-teammate" }),
  ];
  const removeScreen = draw(
    { manage: true, viewerEmail: "admin@larkfield.example", businessName: "Larkfield" },
    {
      list_customer_access: () => access({ memberships: removeList }),
      get_person_access: ({ person }) => samplePersonAccess({
        person: { id: person, name: "Pat Doe", email: "pat@larkfield.example", status: "active", role: { slug: "business-reviewer", name: "Reviewer" } },
      }),
      revoke_customer_access: {},
    },
    { person: "om_pat_1" },
  );
  await removeScreen.click("Remove from company");
  assert.match(await removeScreen.text(), /pat@larkfield\.example and pat\.alt@larkfield\.example \(2 sign-ins\)/);
  // Membership list refreshes with a 3rd sign-in before the Admin clicks Remove.
  removeList = [
    ...removeList,
    member("pat_3", { id: "om_pat_3", workosUserId: "user_pat_3", personId: "per_pat", email: "pat.third@larkfield.example", name: "Pat Doe", roleSlug: "business-viewer" }),
  ];
  await removeScreen.store.load("larkfield");
  const afterRefresh = await removeScreen.text();
  assert.doesNotMatch(afterRefresh, /Remove Pat Doe from Larkfield\?/, "remove confirmation clears on list refresh");
  await assert.rejects(removeScreen.click("Remove"), /a Remove button/);
  assert.deepEqual(writes(removeScreen), []);
  // Re-opening Remove now explicitly shows all 3 sign-ins before any revocation is sent.
  await removeScreen.click("Remove from company");
  assert.match(await removeScreen.text(), /pat@larkfield\.example and pat\.alt@larkfield\.example and pat\.third@larkfield\.example \(3 sign-ins\)/);
});
