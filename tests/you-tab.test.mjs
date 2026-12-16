// You in the workspace: the signed-in person's own agents, keys and accounts, and nobody else's.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { youRole, youBusinesses, youAgents, youKeys, youAccounts, youProblem, workspaceCall } from "../plugins/black4/plugin.js";

// The store is the workspace's own, so a copy of the plugin hands it over.
const copy = join(mkdtempSync(join(tmpdir(), "you-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { youTabStore };`);
const { youTabStore } = await import(pathToFileURL(copy));

const email = "pat@larkfield.example", hex = (c) => c.repeat(64);
const binding = (agentKey, over = {}) => ({ agentKey, worksFor: "person", principal: { email }, businessIds: ["larkfield"], label: `Agent ${agentKey[0]}`, tools: { all: true },
  builtBy: email, builtByName: "Pat Doe", delegated: false, acceptedAt: "2026-12-01T00:00:00Z", revokedAt: null, createdAt: "2026-12-01T00:00:00Z", revision: 3, lastUsedAt: null, inEffect: true, personalAccess: "pending", ...over });
const link = (linkId, over = {}) => ({ linkId, ownerKey: hex("1"), email, label: null, linkedAt: "2026-11-01T00:00:00Z", lastUsedAt: null, revokedAt: null, agents: [], ...over });
const refuse = (serverCode, message = serverCode) => Object.assign(new Error(message), { serverCode });
function rig(answers, options = {}) {
  const calls = [];
  const store = youTabStore(async (name, args) => { calls.push([name, args]); const answer = answers[name]; const value = typeof answer === "function" ? await answer(args) : answer;
    if (value instanceof Error) throw value; return value; }, { email, ...options });
  return { store, calls, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}
const answers = { whoami: { email, name: "Pat Doe", kind: "customer", businesses: [] }, list_agent_owner_keys: { links: [link("one")] }, list_agent_bindings: { bindings: [binding(hex("a"))] } };

test("a role is named from what the person may do, and this business comes first", () => {
  assert.equal(youRole({ admin: true }), "Admin");
  assert.equal(youRole({ permissions: ["reviews:approve"] }), "Reviewer");
  assert.equal(youRole({ permissions: ["reviews:approve-own"] }), "Teammate");
  assert.equal(youRole({}), "Viewer");
  const me = { businesses: [{ businessId: "a", name: "Alder" }, { businessId: "b", name: "Birch", admin: true }] };
  assert.deepEqual(youBusinesses(me, "b").map((b) => [b.name, b.role, b.here]), [["Birch", "Admin", true], ["Alder", "Viewer", false]]);
  assert.deepEqual(youBusinesses({ businesses: "all" }, "b"), [], "staff have every business, so no list");
});

test("only this person's agents show, with the ones asking first apart", () => {
  const groups = youAgents([
    binding(hex("a")), binding(hex("b"), { delegated: true, acceptedAt: null, builtByName: "Sam Roe" }), binding(hex("c"), { revokedAt: "2026-12-02T00:00:00Z" }),
    binding(hex("d"), { principal: { email: "sam@larkfield.example" } }), binding(hex("e"), { worksFor: "team" }), binding(hex("f"), { worksFor: "staff", principal: { email: email.toUpperCase() } }),
  ], { email, businesses: [{ businessId: "larkfield", name: "Larkfield" }], nameOf: (key) => key === hex("a") ? "Helper" : null });
  assert.deepEqual(Object.entries(groups).map(([name, list]) => [name, list.map((a) => a.key[0])]), [["asking", ["b"]], ["working", ["f", "a"]], ["stopped", ["c"]]]);
  assert.equal(groups.working[1].name, "Helper");
  assert.equal(groups.working[1].where, "Larkfield");
  assert.equal(youAgents([binding(hex("a"), { businessIds: ["larkfield", "x"] })], { email, businesses: [{ businessId: "larkfield", name: "Larkfield" }] }).working[0].where, "Larkfield and 1 more", "a business with no name here is still counted");
  assert.equal(groups.stopped[0].personal, null, "a stopped agent has no say over their accounts");
  assert.equal(groups.asking[0].setUp, "Set up for you by Sam Roe");
});

test("keys put this Buzz first, leave out removed ones, and say which agents are blocked", () => {
  const agents = [{ agentKey: hex("a"), lastUsedAt: "2026-12-01T00:00:00Z", agentLabel: null, blocked: true }, { agentKey: hex("b"), lastUsedAt: "2026-11-01T00:00:00Z", agentLabel: "Scout", blocked: false }];
  const keys = youKeys([link("old", { lastUsedAt: "2026-12-09T00:00:00Z" }), link("mine", { ownerKey: hex("A"), agents }), link("gone", { revokedAt: "x" })], { viewer: hex("a") });
  assert.deepEqual(keys.map((k) => [k.id, k.here]), [["mine", true], ["old", false]]);
  assert.deepEqual(keys[0].agents.map((a) => [a.name, a.blocked]), [["Scout", false], ["Agent aaaaaaaa…aaaa", true]]);
});

test("accounts say what is connected, what stopped working, and what isn't there", () => {
  assert.deepEqual(youAccounts([{ provider: "google", email, writesEnabled: false, needsReconnect: false }]).map((a) => [a.provider, a.status, a.access]), [["google", "active", "Read only"], ["microsoft", "none", null]]);
  assert.equal(youAccounts([{ provider: "microsoft", email, writesEnabled: true, needsReconnect: true }])[1].status, "attention");
  assert.match(youProblem(refuse("personal_app_approval_required")), /AI apps in your profile/);
});

test("opening the screen never reads the person's own accounts: that read lets Buzz use them", async () => {
  const { store, named } = rig({ ...answers, list_personal_connections: { connections: [] } });
  await store.load(); await store.load({ force: true });
  assert.equal(named("list_personal_connections").length, 0);
  await store.loadAccounts();
  assert.deepEqual(named("list_personal_connections"), [{}]);
  assert.deepEqual(store.state.accounts, []);
});

test("one part that can't be read leaves the others on screen", async () => {
  const { store } = rig({ ...answers, list_agent_owner_keys: new Error("Keys are down.") });
  await store.load();
  assert.equal(store.state.keysError, "Keys are down.");
  assert.equal(store.state.me.email, email);
  assert.equal(store.state.agents.length, 1);
});

test("accepting says yes to the setup that was shown; a newer one is read again", async () => {
  const { store, named } = rig({ ...answers, set_agent_binding: refuse("agent_binding_changed") });
  await store.load();
  assert.equal(await store.accept({ key: hex("a"), name: "Helper", binding: binding(hex("a")) }), false);
  assert.deepEqual(named("set_agent_binding"), [{ agentKey: hex("a"), worksFor: "person", accept: true, revision: 3 }]);
  assert.equal(named("list_agent_bindings").length, 2);
  assert.match(store.state.notice.text, /changed since you opened it/);
});

test("one change at a time, and Settings hears only about this Buzz's own key", async () => {
  let release, told = 0;
  const { store, named } = rig({ ...answers, revoke_agent_access: () => new Promise((done) => { release = done; }) }, { keysChanged: () => { told += 1; } });
  const other = store.removeKey({ id: "two", name: "Old laptop", here: false });
  assert.equal(await store.blockAgent({ key: hex("b"), name: "Scout" }), false);
  release({ revoked: "link" }); assert.equal(await other, true);
  assert.equal(told, 0);
  const mine = store.removeKey({ id: "one", name: "This Mac", here: true });
  release({ revoked: "link" }); await mine;
  assert.equal(told, 1);
  assert.deepEqual(named("revoke_agent_access"), [{ linkId: "two" }, { linkId: "one" }]);
});

/** The workspace's own gate in front of every call, for a staff member: Platform Control would let them change anyone's. */
function gate(over = {}) {
  const calls = [], state = { valid: true };
  const data = { list_agent_owner_keys: { links: [link("one", { agents: [{ agentKey: hex("b") }] }), link("theirs", { email: "sam@larkfield.example", agents: [{ agentKey: hex("c") }] })] },
    list_agent_bindings: { bindings: [binding(hex("a")), binding(hex("d"), { principal: { email: "sam@larkfield.example" } }), binding(hex("e"), { worksFor: "team" })] }, ...over };
  const call = workspaceCall({ valid: () => state.valid }, { current: { businessId: "larkfield" }, account: { name: "Pat Doe", email }, staff: true }, async (name, args) => { calls.push([name, args]); return data[name] ?? {}; });
  return { call, calls, state };
}
const mine = { personEmail: email, includeRevoked: true };

test("reads are only ever about the person signed in", async () => {
  const { call, calls } = gate();
  for (const [name, args] of [["list_agent_owner_keys", { everyone: true }], ["whoami", { businessId: "larkfield" }], ["list_personal_connections", { email: "sam@larkfield.example" }],
    ["list_agent_bindings", { personEmail: "sam@larkfield.example" }], ["list_agent_bindings", { personEmail: email, agentKey: hex("d") }]]) await assert.rejects(call(name, args), /isn't yours/, name);
  assert.equal(calls.length, 0);
  assert.deepEqual((await call("list_agent_owner_keys", {})).links.map((l) => l.linkId), ["one"]);
  assert.deepEqual((await call("list_agent_bindings", mine)).bindings.map((b) => b.agentKey[0]), ["a"]);
  await assert.rejects(call("list_agent_bindings", { businessId: "other" }), /Business changed/);
});

test("a change must name a key or an agent Black 4 just listed as theirs", async () => {
  const { call, calls } = gate();
  const accept = (agentKey, over = {}) => call("set_agent_binding", { agentKey, worksFor: "person", accept: true, revision: 3, ...over });
  await assert.rejects(call("revoke_agent_access", { linkId: "one" }), /isn't yours/, "nothing has been listed yet");
  await call("list_agent_owner_keys", {}); await call("list_agent_bindings", mine);
  calls.length = 0;
  await assert.rejects(call("revoke_agent_access", { linkId: "theirs" }), /isn't yours/);
  await assert.rejects(call("revoke_agent_access", { agentKey: hex("c") }), /isn't yours/);
  await assert.rejects(call("revoke_agent_access", { linkId: "one", agentKey: hex("c") }), /isn't yours/);
  await assert.rejects(call("revoke_agent_binding", { agentKey: hex("d") }), /isn't yours/);
  await assert.rejects(accept(hex("d")), /isn't yours/);
  await assert.rejects(accept(hex("a"), { worksFor: "staff" }), /isn't yours/);
  await assert.rejects(accept(hex("a"), { accept: undefined }), /isn't yours/);
  await assert.rejects(accept(hex("a"), { revision: undefined }), /isn't yours/);
  await assert.rejects(accept(hex("a"), { tools: { all: true } }), /isn't yours/);
  assert.equal(calls.length, 0);
  await call("revoke_agent_access", { linkId: "one" }); await call("revoke_agent_access", { agentKey: hex("b") }); await call("revoke_agent_binding", { agentKey: hex("a") });
  await accept(hex("a"));
  assert.deepEqual(calls.map(([name]) => name), ["revoke_agent_access", "revoke_agent_access", "revoke_agent_binding", "set_agent_binding"]);
  assert.deepEqual(calls[2][1], { agentKey: hex("a") }, "the revoke tools take no attribution");
  assert.equal(calls[3][1].requestedBy, "Pat Doe");
});

test("an answer that arrives after the person changed is dropped", async () => {
  const held = gate();
  const late = held.call("whoami", {});
  held.state.valid = false;
  await assert.rejects(late, /Business changed/);
});
