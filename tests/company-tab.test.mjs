// Company in the workspace: who is at the business, who asked to join, and changes that reach real people.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { COMPANY_ROLES, companyEmails, companyPeople, companyToolWords, companyInviteProblem, companyProblem, workspaceCall } from "../plugins/black4/plugin.js";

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
  const { store, named } = rig({ revoke_customer_access: { offboarding: { jobsTheyOwn: [{ jobId: "1", name: "Monday report", shared: false }] } } });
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

// A small React: enough to draw the screen, click what it drew, and draw it again.
function draw(options, answers, params) {
  const { store, calls } = rig(answers), cells = new Map();
  let path = "", at = 0, effects = [];
  const cell = (make) => { const key = `${path}#${at++}`; if (!cells.has(key)) cells.set(key, make()); return [key, cells.get(key)]; };
  const react = { Fragment: "fragment", createElement: (type, props, ...children) => ({ type, props: { ...props, children } }), createContext: () => null,
    useState(first) { const [key, value] = cell(() => ({ value: typeof first === "function" ? first() : first })); return [value.value, (next) => { cells.get(key).value = typeof next === "function" ? next(cells.get(key).value) : next; }]; },
    useEffect(run, deps) { const [, held] = cell(() => ({})); const now = JSON.stringify(deps); if (held.deps !== now) { held.deps = now; effects.push(run); } },
    useLayoutEffect() { at += 1; }, useRef: (v) => cell(() => ({ current: v }))[1], useMemo: (f) => f(), useCallback: (f) => f, useId: () => `id${at++}`, useSyncExternalStore: (_, read) => read(), useContext: () => null };
  const { CompanyView } = companyTabScreens(react, store, options);
  const paint = () => {
    const nodes = []; effects = [];
    const walk = (node, where) => {
      if (Array.isArray(node)) return node.forEach((child, i) => walk(child, `${where}.${child?.props?.key ?? i}`));
      if (node == null || typeof node === "boolean") return;
      if (typeof node !== "object") { nodes.push({ text: String(node) }); return; }
      if (typeof node.type === "function") { const [was, count] = [path, at]; path = `${where}/${node.type.name}`; at = 0; const out = node.type({ ...node.props, children: node.props.children?.length === 1 ? node.props.children[0] : node.props.children }); [path, at] = [was, count]; return walk(out, `${where}/${node.type.name}`); }
      nodes.push(node); walk(node.props.children, `${where}/${String(node.type)}`);
    };
    walk({ type: CompanyView, props: { businessId: "larkfield", params: params ?? {}, openExternal() {} } }, "root");
    for (const run of effects) run();
    return nodes;
  };
  const settle = async () => { for (let i = 0; i < 4; i += 1) { paint(); await new Promise((done) => setImmediate(done)); } return paint(); };
  const words = (node) => node?.text ?? (Array.isArray(node) ? node.map(words).join("") : node && typeof node === "object" ? words(node.props?.children) : node == null || typeof node === "boolean" ? "" : String(node));
  return { calls, store, settle, text: async () => (await settle()).filter((n) => n.text).map((n) => n.text).join(" | "),
    async click(label) { const hit = (await settle()).find((n) => n.type === "button" && (n.props["aria-label"] === label || words(n) === label)); assert.ok(hit, `a ${label} button`); assert.ok(!hit.props.disabled, `${label} can be pressed`); await hit.props.onClick({ stopPropagation() {} }); },
    async pick(title) { const nodes = await settle(); const at = nodes.findIndex((n) => n.props?.className === "buzz-choice-label" && words(n) === title); assert.ok(at > 0, `a ${title} choice`); nodes.slice(0, at).findLast((n) => n.props?.role === "radio").props.onClick(); } };
}
const writes = (screen) => screen.calls.filter(([name]) => !name.startsWith("list_"));

test("a role changes only after a confirmation that names the person and the role", async () => {
  const screen = draw({ manage: true, viewerEmail: "pat@larkfield.example", businessName: "Larkfield" }, { list_customer_access: access({ memberships: [member("pat", { roleSlug: "business-admin" }), member("sam", { name: "Sam Lee" })] }) }, { person: "om_sam" });
  await screen.pick("Admin");
  assert.deepEqual(writes(screen), []);
  assert.match(await screen.text(), /Make Sam Lee an Admin\?/);
  await screen.click("Make an Admin");
  assert.deepEqual(writes(screen).map(([name, args]) => [name, args.membershipId, args.role]), [["set_customer_role", "om_sam", "business-admin"]]);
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
