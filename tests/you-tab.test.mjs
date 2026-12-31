// You in the workspace: the signed-in person's own agents, keys and accounts, and nobody else's.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { youRole, youBusinesses, youAgents, youKeys, youAccounts, youApps, youTitles, youEmailOk, youProblem, youSetups, youAsks, workspaceCall } from "../plugins/black4/plugin.js";

// The store is the workspace's own, so a copy of the plugin hands it over.
const copy = join(mkdtempSync(join(tmpdir(), "you-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { youTabStore, youTabScreens };`);
const { youTabStore, youTabScreens } = await import(pathToFileURL(copy));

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
const answers = { whoami: { email, name: "Pat Doe", kind: "customer", businesses: [] }, list_agent_owner_keys: { links: [link("one")] }, list_agent_bindings: { bindings: [binding(hex("a"))] }, get_my_profile: { email, connections: [], apps: [], pendingConnections: [] } };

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

const google = (over = {}) => ({ provider: "google", email, writesEnabled: false, writeScopesGranted: true, needsReconnect: false, verifiedAt: "2026-12-01T00:00:00Z", ...over });
const profile = (over = {}) => ({ email, jobTitle: null, connections: [], pendingCleanupProviders: [], pendingConnections: [], apps: [], buzz: [], microsoftAdminConsent: null, ...over });
const app = (clientId, state, over = {}) => ({ clientId, label: clientId, requestedAt: "2026-12-01T00:00:00Z", state, ...over });

test("accounts say what is connected, what stopped working, and what isn't there", () => {
  assert.deepEqual(youAccounts(profile({ connections: [google()] })).map((a) => [a.provider, a.status, a.access]), [["google", "active", "Read only"], ["microsoft", "none", null]]);
  const left = youAccounts(profile({ connections: [google({ needsReconnect: true })], pendingConnections: [{ id: "try", provider: "microsoft", email, requestWrites: false }], pendingCleanupProviders: ["microsoft"] }));
  assert.equal(left[0].status, "attention");
  assert.deepEqual([left[1].unfinished.id, left[1].leftover], ["try", true]);
  assert.deepEqual(["pat@larkfield.example", "pat", "a@b", "a@b.co, c@d.co"].map(youEmailOk), [true, false, false, false]);
});

test("apps waiting for an answer come first, and an agent goes by its own name", () => {
  const list = youApps(profile({ apps: [app("claude", "revoked"), app("codex", "allowed"), app(`nostr:${hex("a")}`, "pending"), app("odd", "mystery")] }), (key) => key === hex("a") ? "Helper" : null);
  assert.deepEqual(list.map((a) => [a.name, a.words, a.agent]), [["Helper", "Waiting for you", hex("a")], ["codex", "Allowed", null], ["claude", "Turned off", null]]);
});

test("an agent someone else set up has a second yes for scheduled jobs, and nothing else does", async () => {
  const id = `nostr:${hex("a")}`; let scheduled = false;
  const s = screen({ get_my_profile: () => profile({ apps: [app(id, "allowed", { label: "Helper", scheduled }), app("codex", "allowed")] }), change_my_profile: (args) => { scheduled = args.scheduled; return { ok: true }; } }, { app: id });
  assert.match(await s.text(), /can't open your accounts in a scheduled job yet.*Someone else runs this agent/s);
  await s.click("Allow in scheduled jobs");
  assert.match(await s.text(), /can't send or change anything in them/);
  await s.click("Stop in scheduled jobs");
  assert.match(await s.text(), /can't open your accounts in a scheduled job yet/);
  assert.deepEqual(s.changes(), [true, false].map((on) => ({ action: "app", clientId: id, allow: true, scheduled: on })));
  assert.doesNotMatch(await screen({ get_my_profile: profile({ apps: [app("codex", "allowed")] }) }, { app: "codex" }).text(), /scheduled jobs/);
  assert.deepEqual(youApps(profile({ apps: [app(id, "pending", { scheduled: false }), app(id, "revoked", { scheduled: false })] })).map((a) => a.scheduled), [null, null]);
});

test("one title for one company; at several, each can have its own", () => {
  const at = (businessId, jobTitle, override) => ({ businessId, businessName: businessId, jobTitle, override });
  assert.deepEqual(youTitles(profile({ jobTitle: "Owner", businessJobTitles: [at("larkfield", "Owner", true)] })).map((t) => [t.businessId, t.title]), [[null, "Owner"]]);
  assert.deepEqual(youTitles(profile({ jobTitle: "Owner", businessJobTitles: [at("a", "Buyer", true), at("b", "Owner", false)] })).map((t) => [t.businessId, t.title]), [[null, "Owner"], ["a", "Buyer"], ["b", ""]]);
});

/** The You screen over a fake Black 4, with sign-in checks run by hand. */
function screen(over = {}, params = {}, options = {}) {
  const timers = [], went = [], copied = [];
  const { store, calls, named } = rig({ ...answers, get_my_profile: profile(), change_my_profile: { ok: true }, ...over }, { wait: (fn, ms) => { const timer = { fn, ms, live: true }; timers.push(timer); return () => { timer.live = false; }; }, ...options });
  const tick = async () => { for (const timer of timers.splice(0)) if (timer.live) timer.fn(); await new Promise((done) => setImmediate(done)); await new Promise((done) => setImmediate(done)); };
  const shown = drawn((react) => youTabScreens(react, store).YouView, { businessId: "larkfield", params, openExternal: (url) => went.push(url), copyText: async (text) => { copied.push(text); } });
  return { store, calls, timers, tick, went, copied, changes: () => named("change_my_profile"), ...shown, async click(label) { await shown.click(label); await shown.settle(); }, async pick(title) { await shown.pick(title); await shown.settle(); } };
}
const started = (over = {}) => ({ ok: true, connect: { id: "try-1", provider: "google", email, requestWrites: false, connectLink: "https://connect.example/one", ...over } });

test("connecting an account: the sign-in opens, the screen keeps asking, then shows it", async () => {
  let done = false, finish = refuse("personal_connect_pending");
  const s = screen({ get_my_profile: () => profile({ connections: done ? [google()] : [] }), change_my_profile: (args) => { if (args.action !== "finish") return started(); if (finish) throw finish; done = true; return { ok: true }; } }, { account: "google" });
  assert.match(await s.text(), /can't change anything until you say so/);
  await s.click("Sign in with Google");
  assert.deepEqual(s.went, ["https://connect.example/one"]);
  assert.match(await s.text(), /Finish signing in to Google/);
  await s.tick(); await s.tick();
  assert.equal(s.changes().filter((c) => c.action === "finish").length, 2, "not yet is asked again");
  finish = refuse("personal_identity_unavailable"); await s.tick();
  assert.equal(s.timers.at(-1).ms, 15000, "slower while the provider is down");
  finish = null; await s.tick();
  assert.match(await s.text(), /Google is connected\..*Read only/);
  assert.deepEqual(s.changes()[0], { action: "start", provider: "google", email, googleTools: ["gmail", "calendar", "drive"] });
  assert.deepEqual(s.changes().at(-1), { action: "finish", provider: "google", id: "try-1" });
  assert.equal(s.timers.filter((t) => t.live).length, 0);
});

const access = (asked, granted = asked) => ["gmail", "calendar", "drive", "docs", "sheets", "slides"].map((name) => ({ name, label: name, asked: asked.includes(name), granted: granted.includes(name) }));
const withTools = (rows, over = {}) => profile({ connections: [google()], connectionViews: { google: { standing: "ready", serviceAccess: rows, ...over } } });

test("a person picks which Google tools to ask for, and the last one can't be turned off", async () => {
  const s = screen({ change_my_profile: started() }, { account: "google" });
  await s.click("Gmail"); await s.click("Drive");
  assert.equal((await s.settle()).find((n) => n.props?.role === "switch" && n.props["aria-label"] === "Calendar").props.disabled, true);
  await s.click("Sign in with Google");
  assert.deepEqual(s.changes()[0].googleTools, ["calendar"]);
});

test("a tool nobody picked is not a problem, and Change tools starts from what is on", async () => {
  const s = screen({ get_my_profile: withTools(access(["calendar"])), change_my_profile: started() }, { account: "google" });
  const text = await s.text();
  assert.match(text, /Gmail \| Read, draft and send your email \| Not chosen/); assert.match(text, /Calendar \| See and book your events \| On/);
  assert.doesNotMatch(text, /Not allowed|Partial|send mail/);
  await s.click("Change tools"); assert.deepEqual(s.changes(), [], "nothing is asked until they continue");
  await s.click("Gmail"); await s.click("Sign in with Google");
  assert.deepEqual(s.changes()[0], { action: "start", provider: "google", email, googleTools: ["gmail", "calendar"] });
});

test("the header names only the tools that are on, and turning changes on keeps the same tools", async () => {
  const held = withTools(access(["calendar"]), { standingReason: "ok" });
  held.connections = [google({ writeScopesGranted: false })];
  const s = screen({ get_my_profile: held, change_my_profile: started({ requestWrites: true }) }, { account: "google" });
  assert.equal((await s.text()).split("Gmail, Calendar, Drive").length, 1);
  await s.pick("Read and edit");
  assert.deepEqual(s.changes(), [{ action: "start", provider: "google", email, requestWrites: true, googleTools: ["calendar"] }]);
});

test("starting an unfinished Google sign-in again asks for the same tools", async () => {
  const s = screen({ get_my_profile: profile({ pendingConnections: [{ id: "old", provider: "google", email, requestWrites: false, googleTools: ["drive"] }] }), change_my_profile: started() }, { account: "google" });
  await s.click("Start again");
  assert.deepEqual(s.changes()[0].googleTools, ["drive"]);
});

test("the wrong address, an expired link or a link that isn't a web page ends the sign-in and says why", async () => {
  let clock = 1000;
  const wrong = screen({ change_my_profile: (args) => { if (args.action === "start") return started(); throw refuse("personal_email_mismatch", "You signed in with a different email address."); } }, { account: "google" });
  await wrong.click("Sign in with Google"); await wrong.tick();
  assert.match(await wrong.text(), /different email address.*Sign in with Google/);
  assert.equal(wrong.timers.filter((t) => t.live).length, 0);
  const late = screen({ change_my_profile: started() }, { account: "google" }, { now: () => clock });
  await late.click("Sign in with Google"); clock += 11 * 60_000; await late.tick();
  assert.match(await late.text(), /link for Google expired/);
  assert.equal(late.changes().length, 1, "an expired link isn't asked about");
  const odd = screen({ change_my_profile: started({ connectLink: "javascript:alert(1)" }) }, { account: "google" });
  await odd.click("Sign in with Google");
  assert.deepEqual(odd.went, []); assert.match(await odd.text(), /couldn't open this sign-in/);
});

test("a sign-in carries on in the next store when the session refreshes", async () => {
  const pending = new Map(), first = screen({ change_my_profile: started() }, { account: "google" }, { pending });
  await first.click("Sign in with Google");
  const next = screen({ change_my_profile: (args) => { if (args.action === "finish") return { ok: true }; return started(); } }, { account: "google" }, { pending });
  assert.match(await next.text(), /Finish signing in to Google/);
  await next.tick(); await first.tick();
  assert.equal(next.changes().length, 1); assert.equal(first.changes().length, 1, "the old one has stopped asking");
  assert.equal(pending.size, 0);
});

test("one left unfinished is never asked about by itself; the person finishes or cancels it", async () => {
  const s = screen({ get_my_profile: profile({ pendingConnections: [{ id: "old", provider: "google", email, requestWrites: false }] }) }, { account: "google" });
  assert.match(await s.text(), /didn't finish/); await s.tick();
  assert.equal(s.changes().length, 0);
  await s.click("Cancel");
  assert.deepEqual(s.changes(), [{ action: "cancel", provider: "google", id: "old" }]);
  await s.click("I finished it");
  assert.deepEqual(s.changes().at(-1), { action: "finish", provider: "google", id: "old" });
});

test("editing turns on here for Google, and goes back to Microsoft to approve when it never did", async () => {
  const g = screen({ get_my_profile: profile({ connections: [google()] }) }, { account: "google" });
  await g.pick("Read and edit");
  assert.deepEqual(g.changes(), [{ action: "access", provider: "google", writesEnabled: true }]); assert.deepEqual(g.went, []);
  await g.pick("Read only"); assert.equal(g.changes().length, 1, "already read only");
  const m = screen({ get_my_profile: profile({ connections: [google({ provider: "microsoft", writeScopesGranted: false })] }), change_my_profile: started({ provider: "microsoft", requestWrites: true }) }, { account: "microsoft" });
  await m.pick("Read and edit");
  assert.deepEqual(m.changes(), [{ action: "start", provider: "microsoft", email, requestWrites: true }]);
  assert.deepEqual(m.went, ["https://connect.example/one"]);
});

test("disconnecting asks once more first", async () => {
  const s = screen({ get_my_profile: profile({ connections: [google()] }) }, { account: "google" });
  await s.click("Disconnect Google"); assert.equal(s.changes().length, 0);
  await s.click("Disconnect");
  assert.deepEqual(s.changes(), [{ action: "disconnect", provider: "google" }]);
});

test("an app is allowed or turned off by name, and an agent someone else set up explains itself", async () => {
  const id = `nostr:${hex("a")}`, s = screen({ get_my_profile: profile({ apps: [app(id, "pending", { label: "Helper" }), app("codex", "allowed")] }) }, { app: id });
  assert.match(await s.text(), /Someone else set this agent up for you/);
  await s.click("Allow");
  assert.deepEqual(s.changes(), [{ action: "app", clientId: id, allow: true }]);
  const on = screen({ get_my_profile: profile({ apps: [app("codex", "allowed")] }) }, { app: "codex" });
  await on.click("Turn off");
  assert.deepEqual(on.changes(), [{ action: "app", clientId: "codex", allow: false }]);
  assert.match(await screen({}, { app: "gone" }).text(), /isn't on your profile any more/);
});

const ask = (over = {}) => ({ id: "ask-1", app: "Ledger", service: "gmail", tool: "send_message", wants: "send an email", message: "**To:** sam@larkfield.example\n**Subject:** Friday \\- lunch\n\nSee [the plan](https://example.test/x)",
  question: "Allow Black 4 to send this?", choices: [{ value: "ALLOW_ONCE", label: "Allow once", allows: true }, { value: "ALWAYS", label: "Always allow for Sam", allows: true }, { value: "DENY_ONCE", label: "Don't allow", allows: false }], ...over });

test("what Google asks about first shows whole on You, and one press answers it", async () => {
  let asks = [ask()];
  const s = screen({ get_my_profile: () => profile({ connections: [google()], googleAsks: asks }), change_my_profile: () => { asks = []; return { ok: true, connect: null, google: { outcome: "done", message: "Done. Your agent can carry on." } }; } });
  const text = await s.text();
  assert.match(text, /Waiting for your yes.*Ledger wants to send an email.*To: sam@larkfield\.example.*Subject: Friday - lunch.*See the plan.*Allow Black 4 to send this\?/s);
  assert.doesNotMatch(text, /\*\*|example\.test/, "no Markdown and no link from the message");
  await s.click("Allow once");
  assert.deepEqual(s.changes(), [{ action: "googleAsk", id: "ask-1", choice: "ALLOW_ONCE" }]);
  const after = await s.text();
  assert.match(after, /Done\. Your agent can carry on\./);
  assert.doesNotMatch(after, /Waiting for your yes/);
});

test("a no is sent as Google's own choice, and what Google refused is said as a problem", async () => {
  const answers = [{ outcome: "denied", message: "Nothing happened. Your agent was told no." }, { outcome: "refused", message: "Google refused this change, and nothing happened." }];
  const s = screen({ get_my_profile: profile({ connections: [google()], googleAsks: [ask()] }), change_my_profile: () => ({ ok: true, connect: null, google: answers.shift() }) });
  await s.text(); await s.click("Don't allow");
  assert.equal(s.changes()[0].choice, "DENY_ONCE");
  assert.deepEqual(s.store.state.notice, { tone: "done", text: "Nothing happened. Your agent was told no." });
  await s.click("Always allow for Sam");
  assert.equal(s.changes()[1].choice, "ALWAYS");
  assert.deepEqual(s.store.state.notice, { tone: "problem", text: "Google refused this change, and nothing happened." });
});

test("a question with no way to say no, or from a server that sends none, is not shown", () => {
  assert.deepEqual(youAsks(profile({ googleAsks: [ask({ choices: [{ value: "ALLOW_ONCE", label: "Allow once", allows: true }] }), ask({ wants: "" })] })), []);
  assert.deepEqual(youAsks(profile()), []);
});

const step = { domain: "larkfield.example", due: true, answeredAt: null, forAdmin: "Hi, please open https://admin.example" };
const readAsk = { service: "gmail", tool: "search_threads", wants: "search your email", message: "", question: "Allow Black 4 to search?", choices: [{ value: "ALLOW_TOOL_ALWAYS", label: "Always allow this tool", allows: true }, { value: "ALLOW_ONCE", label: "Allow once", allows: true }, { value: "DENY_ONCE", label: "Don't allow", allows: false }] };

test("a question a message links to is looked for once, however often it comes on screen", async () => {
  const { store, named } = rig({ get_my_profile: profile() });
  await Promise.all([store.lookFor("one"), store.lookFor("two")]); await store.lookFor("one");
  assert.equal(named("get_my_profile").length, 1);
  await store.lookFor("three");
  assert.equal(named("get_my_profile").length, 2, "a newer question was not there yet");
});

test("a company Google sign-in ends with its questions about reading, one press each", async () => {
  let due = true;
  const replies = [{ done: false, token: "t1", progress: "Question 1 of up to 4", ask: readAsk }, { done: false, token: "t2", ask: { ...readAsk, wants: "open an email" } }, { done: true, message: "All set. Your agents can read without asking you each time." }];
  const s = screen({ get_my_profile: () => profile({ connections: [google()], googleReading: { ...step, due } }), change_my_profile: () => { const reading = replies.shift(); if (reading.done) due = false; return { ok: true, connect: null, reading }; } }, { account: "google" });
  assert.match(await s.text(), /Last step.*Let your agents read what comes from outside larkfield\.example.*Answer Google now.*Not now.*Stop Google asking everyone at larkfield\.example/s);
  await s.click("Answer Google now");
  assert.match(await s.text(), /Last step · Question 1 of up to 4.*Your agents want to search your email.*Always allow this tool.*Allow once.*Don't allow.*lasts 90 days/s);
  await s.click("Always allow this tool");
  const second = await s.text();
  assert.match(second, /want to open an email/); assert.doesNotMatch(second, /Question 1|undefined/, "a server that doesn't count yet leaves the count out");
  await s.click("Allow once");
  assert.deepEqual(s.changes(), [{ action: "googleReading" }, { action: "googleReading", token: "t1", choice: "ALLOW_TOOL_ALWAYS" }, { action: "googleReading", token: "t2", choice: "ALLOW_ONCE" }]);
  const after = await s.text();
  assert.match(after, /All set\. Your agents can read/); assert.doesNotMatch(after, /Last step/);
});

test("the last step can wait, starts over when a question expired, and is offered only where it is ahead", async () => {
  let fails = false;
  const s = screen({ get_my_profile: profile({ connections: [google()], googleReading: step }), change_my_profile: () => { if (fails) throw refuse("google_reading_expired", "That question expired. Start this step again."); return { ok: true, connect: null, reading: { done: false, token: "t1", ask: readAsk } }; } }, { account: "google" });
  await s.click("Answer Google now"); fails = true; await s.click("Allow once");
  assert.match(await s.text(), /That question expired.*Answer Google now/s);
  await s.expand("Stop Google asking everyone"); await s.click("Copy message");
  assert.deepEqual(s.copied, [step.forAdmin]);
  await s.click("Not now");
  assert.doesNotMatch(await s.text(), /Last step/);
  for (const googleReading of [undefined, null, { ...step, due: false }]) assert.equal(youAccounts(profile({ connections: [google()], googleReading }))[0].lastStep, null);
  assert.equal(youAccounts(profile({ connections: [google({ needsReconnect: true })], googleReading: step }))[0].lastStep, null, "a sign-in that stopped working comes first");
  assert.match(await screen({ get_my_profile: profile({ connections: [google()], googleReading: step }) }).text(), /One last step: answer Google’s question once\./);
});

test("an answer about reading carries only the question Black 4 just gave this person", async () => {
  const { call, calls } = gate({ change_my_profile: { ok: true, connect: null, reading: { done: false, token: "t1", ask: readAsk } } });
  for (const args of [{ action: "googleReading", token: "t1", choice: "ALLOW_ONCE" }, { action: "googleReading", choice: "ALLOW_ONCE" }, { action: "googleReading", id: "x" }]) await assert.rejects(call("change_my_profile", args), /isn't yours/, JSON.stringify(args));
  assert.equal(calls.length, 0);
  await call("change_my_profile", { action: "googleReading" });
  await assert.rejects(call("change_my_profile", { action: "googleReading", token: "t2", choice: "ALLOW_ONCE" }), /isn't yours/);
  await assert.rejects(call("change_my_profile", { action: "googleReading", token: "t1" }), /isn't yours/);
  await call("change_my_profile", { action: "googleReading", token: "t1", choice: "ALLOW_ONCE" });
  assert.equal(calls.length, 2);
});

test("an answer may only name a question Black 4 just showed this person", async () => {
  const { call, calls } = gate({ get_my_profile: profile({ googleAsks: [ask()] }) });
  await assert.rejects(call("change_my_profile", { action: "googleAsk", id: "ask-1", choice: "ALLOW_ONCE" }), /isn't yours/, "nothing has been shown yet");
  await call("get_my_profile", {}); calls.length = 0;
  for (const args of [{ action: "googleAsk", id: "other", choice: "ALLOW_ONCE" }, { action: "googleAsk", id: "ask-1" }, { action: "googleAsk", id: "ask-1", choice: "ALLOW_ONCE", clientId: "codex" }]) await assert.rejects(call("change_my_profile", args), /isn't yours/, JSON.stringify(args));
  assert.equal(calls.length, 0);
  await call("change_my_profile", { action: "googleAsk", id: "ask-1", choice: "ALLOW_ONCE" });
  assert.equal(calls.length, 1);
});

test("a Google sign-in from before the new rules still works and asks for one more", async () => {
  const message = "Google changed its rules for AI agents. Sign in once more before February 1 to keep this working. Until then it works as before.";
  const held = withTools(access(["gmail"]), { standingReason: "google_sign_in_again", reasonMessage: message });
  assert.match(await screen({ get_my_profile: held }).text(), /Google needs you to sign in again by January 31/);
  const s = screen({ get_my_profile: held, change_my_profile: started() }, { account: "google" });
  assert.match(await s.text(), /Until then it works as before\./);
  await s.click("Sign in again"); 
  assert.match(await s.text(), /press Advanced, then Go to Black 4.*never sell it/s);
  await s.click("Sign in with Google");
  assert.deepEqual(s.changes()[0].googleTools, ["gmail"], "the same tools, unless they change them");
});

test("a job title saves only what changed, and an empty one clears it", async () => {
  const s = screen({ get_my_profile: profile({ jobTitle: "Owner", businessJobTitles: [{ businessId: "a", businessName: "Alder", jobTitle: "Buyer", override: true }, { businessId: "b", businessName: "Birch", jobTitle: "Owner", override: false }] }) });
  await s.click("Add your job title");
  await s.type("Alder", "");
  await s.click("Save");
  assert.deepEqual(s.changes(), [{ action: "jobTitle", jobTitle: null, businessId: "a" }]);
});

test("a profile that can't be read says so, and the rest of the screen stays", async () => {
  assert.match(await screen({ get_my_profile: new Error("Profiles are down.") }).text(), /Pat Doe.*Agents that work for you.*Profiles are down\./);
  assert.match(await screen({ get_my_profile: new Error("Profiles are down.") }, { account: "google" }).text(), /Profiles are down\./);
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
  for (const [name, args] of [["list_agent_owner_keys", { everyone: true }], ["whoami", { businessId: "larkfield" }], ["get_my_profile", { email: "sam@larkfield.example" }],
    ["list_agent_bindings", { personEmail: "sam@larkfield.example" }], ["list_agent_bindings", { personEmail: email, agentKey: hex("d") }]]) await assert.rejects(call(name, args), /isn't yours/, name);
  assert.equal(calls.length, 0);
  assert.deepEqual((await call("list_agent_owner_keys", {})).links.map((l) => l.linkId), ["one"]);
  assert.deepEqual((await call("list_agent_bindings", mine)).bindings.map((b) => b.agentKey[0]), ["a"]);
  await assert.rejects(call("list_agent_bindings", { businessId: "other" }), /Business changed/);
});

test("a profile change carries only its own fields, and an app must be one Black 4 just showed them", async () => {
  const { call, calls } = gate({ get_my_profile: profile({ apps: [app("codex", "pending")] }) });
  await assert.rejects(call("change_my_profile", { action: "app", clientId: "codex", allow: true }), /isn't yours/, "nothing has been shown yet");
  await call("get_my_profile", {}); calls.length = 0;
  for (const args of [{ action: "app", clientId: "evil", allow: true }, { action: "start", provider: "google", email, clientId: "codex" }, { action: "unlinkBuzz", id: "one" }, { action: "constructor" }, {},
    { action: "jobTitle", jobTitle: "Boss", email: "sam@larkfield.example" }]) await assert.rejects(call("change_my_profile", args), /isn't yours/, JSON.stringify(args));
  assert.equal(calls.length, 0);
  await call("change_my_profile", { action: "app", clientId: "codex", allow: true });
  assert.deepEqual(calls, [["change_my_profile", { action: "app", clientId: "codex", allow: true }]], "no agent is named as the one asking");
  await call("change_my_profile", { action: "start", provider: "google", email, googleTools: ["gmail"] });
  assert.deepEqual(calls.at(-1)[1].googleTools, ["gmail"], "the tools they picked go with the sign-in");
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

const aiApps = (over = {}) => ({ address: "https://black4.example/mcp", firstMessage: "Who am I?", apps: [
  { id: "claude", name: "Claude", developer: false, open: { label: "Add to Claude", href: "https://claude.example/add", note: "Choose Continue, then Add." }, steps: [{ text: "Open Plugins." }, { text: "Paste this.", command: "https://black4.example/mcp" }], notes: ["One connector on Free."] },
  { id: "chatgpt", name: "ChatGPT", developer: false, open: { label: "Open ChatGPT", href: "https://chat.example/plugins" }, steps: [{ text: "Add a server.", command: "https://black4.example/mcp" }], notes: [] },
  { id: "cli", name: "A command line", developer: true, open: { label: "Run it", href: "javascript:alert(1)" }, steps: [{ text: "Run this.", command: "cli add 'https://black4.example/mcp'" }], notes: [] }], ...over });

test("setting up an AI app: one click where it fills Black 4 in, the address ready to paste where it doesn't", async () => {
  const s = screen({ get_my_profile: profile({ aiApps: aiApps() }) });
  assert.match(await s.text(), /Use Black 4 in other AI apps/);
  const claude = screen({ get_my_profile: profile({ aiApps: aiApps() }) }, { setup: "claude" });
  assert.match(await claude.text(), /Choose Continue, then Add\..*Who am I\?/s);
  await claude.click("Add to Claude");
  assert.deepEqual(claude.went, ["https://claude.example/add"]);
  const chat = screen({ get_my_profile: profile({ aiApps: aiApps() }) }, { setup: "chatgpt" });
  await chat.click("Copy address and open ChatGPT");
  assert.deepEqual([chat.copied, chat.went], [["https://black4.example/mcp"], ["https://chat.example/plugins"]]);
});

test("an app's own link scheme is never opened, and a server without the steps shows no section", async () => {
  assert.deepEqual(youSetups({ aiApps: aiApps() }).apps.map((a) => [a.id, a.open?.label ?? null]), [["claude", "Add to Claude"], ["chatgpt", "Open ChatGPT"], ["cli", null]]);
  for (const given of [undefined, { aiApps: { apps: [] } }, { aiApps: aiApps({ apps: [{ id: "x", name: "X", steps: [] }] }) }]) assert.equal(youSetups(given), null);
  assert.doesNotMatch(await screen().text(), /other AI apps/);
});

test("Check my connection calls get_agent_connection_status from both You overview and a setup guide", async () => {
  let reply = { businessId: "larkfield", email, connected: false, hasUsedAgent: false, contextReadAt: null, harness: null, checkedAt: "2026-12-31T00:00:00Z" };
  const s = screen({
    whoami: { email, name: "Pat Doe", kind: "customer", businesses: [{ businessId: "larkfield", name: "Larkfield", admin: true }] },
    get_my_profile: profile({ aiApps: aiApps() }),
    get_agent_connection_status: () => reply,
  });
  assert.match(await s.text(), /Check my connection/);
  await s.click("Check my connection");
  assert.deepEqual(s.calls.filter(([n]) => n === "get_agent_connection_status"), [["get_agent_connection_status", { businessId: "larkfield" }]]);
  assert.match(await s.text(), /Waiting for your AI app to read Larkfield.*Check again/s);
  // Once the AI app reads business context, Check again confirms it.
  reply = { businessId: "larkfield", email, connected: true, hasUsedAgent: true, contextReadAt: new Date(Date.now() - 120_000).toISOString(), harness: "Claude", checkedAt: new Date().toISOString() };
  await s.click("Check again");
  assert.match(await s.text(), /Connected as pat@larkfield\.example · Larkfield.*from Claude\..*Check again/s);
  // Also available inside an individual AI app setup view.
  const detail = screen({
    whoami: { email, name: "Pat Doe", kind: "customer", businesses: [{ businessId: "larkfield", name: "Larkfield", admin: true }] },
    get_my_profile: profile({ aiApps: aiApps() }),
    get_agent_connection_status: () => reply,
  }, { setup: "claude" });
  assert.match(await detail.text(), /Check my connection/);
  await detail.click("Check my connection");
  assert.match(await detail.text(), /Connected as pat@larkfield\.example · Larkfield/);
});

test("Check my connection shows an error on failure, ignores stale replies, hides without a business, and respects business scope", async () => {
  const broken = screen({
    get_my_profile: profile({ aiApps: aiApps() }),
    get_agent_connection_status: () => { throw new Error("Connection status unavailable."); },
  });
  await broken.click("Check my connection");
  assert.match(await broken.text(), /Connection status unavailable\..*Check again/s);
  // Out-of-order replies: a slower first check must not overwrite a newer result.
  const resolvers = [];
  const { store } = rig({
    get_agent_connection_status: () => new Promise((resolve) => { resolvers.push(resolve); }),
  });
  const first = store.checkConnection("larkfield");
  const second = store.checkConnection("larkfield");
  resolvers[1]({ businessId: "larkfield", email, connected: true, hasUsedAgent: true, contextReadAt: null, harness: "Codex" });
  await second;
  resolvers[0]({ businessId: "larkfield", email, connected: false, hasUsedAgent: false, contextReadAt: null, harness: null });
  await first;
  assert.equal(store.state.connectionCheck.result.connected, true);
  assert.equal(store.state.connectionCheck.result.harness, "Codex");
  // Hidden when no businessId is open.
  const { store: noBizStore } = rig({ ...answers, get_my_profile: profile({ aiApps: aiApps() }) });
  const noBiz = drawn((react) => youTabScreens(react, noBizStore).YouView, { businessId: null, params: {} });
  assert.doesNotMatch(await noBiz.text(), /Check my connection/);
  // workspaceCall scopes get_agent_connection_status to the open businessId.
  const { call, calls } = gate({ get_agent_connection_status: { businessId: "larkfield", email, connected: true, hasUsedAgent: true } });
  await assert.rejects(call("get_agent_connection_status", { businessId: "other" }), /Business changed/);
  assert.equal(calls.length, 0);
  const res = await call("get_agent_connection_status", { businessId: "larkfield" });
  assert.equal(res.connected, true);
  assert.deepEqual(calls, [["get_agent_connection_status", { businessId: "larkfield" }]]);
});
