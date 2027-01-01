import test from "node:test";
import assert from "node:assert/strict";
import { buzzUi, workJobThreads, workDedupeThreads, workLinkReports, workProjectSuggestions, workspacePublicThread, workspaceThreadNavigation, workspaceBusinesses, workspaceCall, workspaceCanSee, workspaceChatTarget, openBusinessTools, workspaceSession, installWorkspace, reviewAssigneeChoice } from "../plugins/black4/plugin.js";

const [a, b] = ["alpine", "brook"].map(name => ({ name, businessId: name, buzzCommunity: { communityId: "wss://" + name + ".example.test" } }));
const STAFF_VIEWS = ["work", "context", "home", "jobs", "reviews", "reports", "tools", "data", "company", "admin", "team", "you"];
const CUSTOMER_VIEWS = ["context", "home", "jobs", "reviews", "reports", "you"];
const FULL_CAN = ["business:view", "business:manage", "context:edit", "connections:view", "connections:manage", "data:view", "work:request", "reviews:view", "reviews:approve", "reviews:publish", "users:manage", "agents:build"];
const screensFor = (ids, views, can = FULL_CAN) => Object.fromEntries(ids.map(id => [id, { views, can }]));
const staff = { kind: "staff", screens: screensFor(["alpine", "brook", "business-black4"], STAFF_VIEWS) };
const admin = { kind: "customer", businesses: [{ ...a, admin: true }], screens: screensFor(["alpine"], CUSTOMER_VIEWS) };
const tick = () => new Promise(resolve => setImmediate(resolve));
function harness(person = staff, list = () => [a,b]) {
  let origin = a.buzzCommunity.communityId;
  const changes = new Set();
  const subscribe = fn => { changes.add(fn); return () => changes.delete(fn); };
  const reader = { snapshot: () => ({ selected: origin }), subscribe };
  const ctx = { relay: { snapshot: () => ({ origin: a.buzzCommunity.communityId }) }, reflect: { get: key => key === "communityReader" ? reader : null } };
  const config = { ctx, list, account: () => person, listen: subscribe };
  return { ...config, switchTo(row, next = person) { origin = row.buzzCommunity.communityId; person = next; changes.forEach(fn => fn()); } };
}
test("match the exact selected communityId before the relay or previous business", () => {
  assert.equal(workspaceBusinesses([a,b],staff,"https://BROOK.example.test/chat").current, b);
  assert.equal(workspaceBusinesses([a,b],staff,"wss://other.brook.example.test").current, null);
  assert.deepEqual(workspaceBusinesses([a,b],admin,b.buzzCommunity.communityId), {current:null,choices:[]});
  assert.equal(workspaceBusinesses([a,b],admin,a.buzzCommunity.communityId).current,a);
  assert.equal(workspaceBusinesses([a,{...b,buzzCommunity:a.buzzCommunity}],staff,a.buzzCommunity.communityId).current,null);
  assert.equal(workspaceBusinesses([{...a,status:"retired"}],staff,a.buzzCommunity.communityId).current,null);
});
test("in a browser tab, without a community, a person opens any business they may see, and nobody else's", () => {
  const site = "https://app.black4.ai", c = { ...a, businessId: "cove", name: "cove" };
  const both = { kind: "customer", businesses: [], screens: screensFor(["alpine", "brook"], CUSTOMER_VIEWS) };
  assert.deepEqual(workspaceBusinesses([a, b], admin, site), { current: a, choices: [a] });
  assert.deepEqual(workspaceBusinesses([a, b, c], both, site), { current: null, choices: [a, b] });
  assert.deepEqual(workspaceBusinesses([a, { ...b, status: "retired" }], both, site), { current: a, choices: [a] });
  assert.deepEqual(workspaceBusinesses([b], admin, site), { current: null, choices: [] });
  for (const other of ["https://app.black4.ai.example.test", "https://api.black4.ai"]) assert.equal(workspaceBusinesses([a, b], both, other).current, null);
});
test("the shared community opens the authorized internal workspace and keeps explicit business switching", async () => {
  const shared = { buzzCommunity: { communityId: "wss://black4.communities.buzz.xyz" } };
  const own = { businessId: "business-black4", status: "active", name: "Internal" };
  const sim = harness(staff, () => [a, own, b]);
  sim.switchTo(shared);
  const scope = workspaceSession(sim);
  await tick();
  const initial = scope.snapshot();
  assert.equal(initial.current, own);
  assert.deepEqual(initial.choices, [a,own,b]);
  scope.choose(initial, { ...b });
  assert.equal(scope.snapshot(), initial, "foreign option ignored");
  scope.choose(initial, b);
  assert.equal(scope.valid(initial), false);
  assert.equal(scope.snapshot().current, b);
  assert.equal(scope.snapshot().loading, false);
  scope.choose(initial, own);
  assert.equal(scope.snapshot().current, b, "stale menu ignored");
  sim.switchTo(a);
  assert.equal(scope.snapshot().current, null);
  await tick();
  assert.equal(scope.snapshot().current, a);
  sim.switchTo(shared);
  await tick();
  assert.equal(scope.snapshot().current, own);
  sim.switchTo(shared, admin);
  await tick();
  assert.equal(scope.snapshot().current, null);
  assert.deepEqual(scope.snapshot().choices, []);
  scope.dispose();
});

test("the shared workspace never selects a customer, an ambiguous record or a lookalike host", () => {
  const host = "black4.communities.buzz.xyz";
  const own = {businessId:"business-black4",status:"active",name:"Internal"};
  const other = {...a,name:"Black4",buzzCommunity:{communityId:host}};
  for (const rows of [[other], [own,own], [{...own,status:"retired"}], [{...own,status:"paused"}]]) {
    assert.equal(workspaceBusinesses(rows,staff,host).current,null);
  }
  assert.deepEqual(workspaceBusinesses([other,own],admin,host),{current:null,choices:[]});
  assert.equal(workspaceBusinesses([own],staff,"wss://"+host+".example.test").current,null);
  assert.equal(workspaceBusinesses([own],staff,"wss://"+host+":444").current,null);
  assert.equal(workspaceBusinesses([own],staff,"").current,null);
});

test("change clears the old selection before the new list arrives, drops late responses and invalidates old writes", async () => {
  let late, reads = 0;
  const sim = harness(staff, () => ++reads === 2 ? new Promise(resolve => { late = resolve; }) : [a,b]);
  const scope = workspaceSession(sim);
  await tick();
  const first = scope.snapshot();
  assert.equal(first.current,a);
  let finish;
  const old = workspaceCall(scope, first, () => new Promise(resolve => { finish = resolve; }));
  const pending = old("get_goals_and_jobs",{businessId:a.businessId});
  sim.switchTo(b);
  assert.equal(scope.snapshot().current,null);
  await tick();
  sim.switchTo(a);
  await tick();
  late([b]);
  finish({businessId:a.businessId});
  await assert.rejects(pending,/Business changed/);
  await assert.rejects(old("save_goal",{businessId:a.businessId}),/Business changed/);
  assert.equal(scope.snapshot().current,a);
  sim.switchTo(b); await tick();
  assert.equal(scope.snapshot().current,b);
  sim.switchTo(b,admin); await tick();
  assert.equal(scope.snapshot().current,null);
  sim.switchTo(a,null);
  assert.equal(scope.snapshot().current,null);
  scope.dispose();
});
test("a business someone just made opens once their sign-in includes it, and not over a draft", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const c = { name: "cedar", businessId: "cedar", buzzCommunity: a.buzzCommunity }, mine = { kind: "customer", businesses: [{ ...a, admin: true }], screens: screensFor([a.businessId], CUSTOMER_VIEWS) };
  let rows = [a], renewed = 0, busy = false;
  const sim = harness(mine, () => rows);
  const scope = workspaceSession({ ...sim, renew: () => { renewed += 1; sim.switchTo(a, { kind: "customer", businesses: rows.map(row => ({ ...row, admin: true })), screens: screensFor(rows.map(row => row.businessId), CUSTOMER_VIEWS) }); }, busy: () => busy });
  await tick(); assert.equal(scope.snapshot().current, a);
  const ready = scope.openNew(scope.snapshot(), c.businessId); await tick();
  assert.equal(renewed, 0, "nothing on screen moves until it's there");
  rows = [a, c]; t.mock.timers.tick(5_000); await tick(); await tick();
  assert.equal(await ready, true); assert.equal(renewed, 1); assert.equal(scope.snapshot().current, c); assert.deepEqual(scope.snapshot().choices, [a, c]);
  const never = scope.openNew(scope.snapshot(), "nowhere"); await tick();
  for (let i = 0; i < 26; i += 1) { t.mock.timers.tick(5_000); await tick(); }
  assert.equal(await never, false); assert.equal(scope.snapshot().current, c); assert.equal(renewed, 1);
  scope.choose(scope.snapshot(), a); busy = true;
  assert.equal(await scope.openNew(scope.snapshot(), c.businessId), false, "someone typing keeps their page"); assert.equal(renewed, 1);
  scope.dispose();
});
test("scope every work request, including job mutations without a business argument", async () => {
  const scope = workspaceSession(harness(admin));
  await tick();
  const calls = [];
  const call = workspaceCall(scope,scope.snapshot(), async (name,args) => {
    calls.push([name,args]); return { businessId:a.businessId, unlinkedJobs:[{id:"my-job"}] };
  });
  await assert.rejects(call("get_goals_and_jobs",{businessId:b.businessId}));
  await assert.rejects(call("create_standing_work",{businessIds:["alpine","brook"]}));
  await assert.rejects(call("update_standing_work",{standingWorkId:"foreign-job"}));
  await assert.rejects(call("save_context_document",{businessId:"alpine",audience:"internal"}));
  assert.equal(calls.length,0);
  await call("get_goals_and_jobs",{businessId:a.businessId});
  await call("update_standing_work",{standingWorkId:"my-job"});
  await call("save_goal",{businessId:"alpine"});
  assert.equal(calls[2][1].model,"Manual edit (no AI)");
  scope.dispose();
});
test("the business card replaces the extra primary pin and keeps basic navigation on sign-out", async () => {
  const sim = harness();
  let legacy = false;
  const pages = [], cards = [];
  const ctx = { ...sim.ctx, react: { createElement: () => null }, pages:{ register:p=>pages.push(p) }, effect:()=>{} };
  const scope = installWorkspace(ctx, { ...sim, legacyStaff: () => legacy, call:async()=>({businesses:[a,b]}), sections:{registerCard:card=>{cards.push(card);return ()=>cards.pop()}} });
  await tick();
  assert.deepEqual(pages.map(p=>[p.title,p.primary]),[["Roadmap moved to Jobs",false],["Black 4",false]]);
  assert.equal(cards.length,1);
  legacy = true;
  scope.syncCard();
  assert.equal(cards.length,0);
  legacy = false;
  scope.syncCard();
  assert.equal(cards.length,1);
  const workspacePage = pages.find(p => p.id === "workspace");
  assert.equal(workspacePage.route.validate({tab:"jobs"}),true);
  assert.equal(workspacePage.route.validate({tab:"roadmap"}),true);
  assert.equal(workspacePage.route.validate({tab:"staff"}),false);
  sim.switchTo(a,null);
  assert.deepEqual(cards.map(c => c.title), ["Black 4"]);
  assert.ok(!cards[0].actions.some(a => a.id === "tools"));
  sim.switchTo(a,admin);
  await tick();
  assert.deepEqual(cards.map(c => c.title), [a.name]);
  scope.dispose();
});

test("Flat sidebar shows all role-appropriate destinations with no All Features popover and moves How it works to the card menu", async () => {
  const sim = harness(admin);
  let card, registered = [{ pluginId: "ai.black4", id: "black4-agents" }];
  const menuUpdates = [];
  const effects = [];
  const react = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_, read) => read(), useReducer: () => [0, () => {}],
    useEffect(fn) { effects.push(fn); },
  };
  (buzzUi.hosts ??= new WeakMap()).set(react, { Popover: () => null, IconButton: () => null });
  const ctx = { ...sim.ctx, react, pages: { register() {}, snapshot: () => registered }, effect() {} };
  const scope = installWorkspace(ctx, { ...sim, call: async () => ({ businesses: [a] }), lookup: () => null,
    sections: { registerCard: c => { card = c; } } });
  const flatten = (node) => {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return flatten(node.type(node.props));
    if (node.props?.label) return [node];
    return flatten(node.children);
  };
  const render = (extra = {}) => {
    effects.length = 0;
    const tree = card.component({ Row: "row", ...extra });
    effects.splice(0).forEach(fn => fn());
    return flatten(tree);
  };
  const labels = rows => rows.map(row => row.props.label);

  // Admin with full views sees Admin (not Tools), Agents, My Account — no All Features, no How it works row when setMenuActions exists.
  const fullAdmin = {
    kind: "customer",
    businesses: [{ ...a, admin: true }],
    screens: screensFor([a.businessId], ["context", "home", "jobs", "reviews", "reports", "data", "tools", "company", "admin", "you"], FULL_CAN),
  };
  sim.switchTo(a, fullAdmin);
  await tick();
  const adminRows = render({ setMenuActions: actions => menuUpdates.push(actions) });
  assert.deepEqual(labels(adminRows), ["Context", "Goals", "Jobs", "Reviews", "Reports", "Data", "Agents", "Admin", "My Account"]);
  assert.ok(!labels(adminRows).includes("All Features"));
  assert.ok(!labels(adminRows).includes("Tools"));
  assert.ok(!labels(adminRows).includes("How it works"));
  assert.deepEqual(menuUpdates.at(-1)?.map(item => item.label), ["How it works"]);

  // Non-admin (even when server still lists company & tools) never sees Admin or Tools in the sidebar.
  const member = {
    kind: "customer",
    businesses: [{ ...a, admin: false }],
    screens: screensFor([a.businessId], ["context", "home", "jobs", "reviews", "reports", "tools", "company", "you"], ["business:view", "context:edit", "connections:view", "reviews:view"]),
  };
  sim.switchTo(a, member);
  await tick();
  const memberRows = render({ setMenuActions: actions => menuUpdates.push(actions) });
  assert.deepEqual(labels(memberRows), ["Context", "Goals", "Jobs", "Reviews", "Reports", "Agents", "My Account"]);

  registered = [];
  assert.deepEqual(labels(render({ setMenuActions: actions => menuUpdates.push(actions) })), ["Context", "Goals", "Jobs", "Reviews", "Reports", "My Account"]);
  scope.dispose();
});

test("Agents opens Core's full roster from a chat or page only while that page is available", async () => {
  const sim = harness();
  const roster = { pluginId: "ai.black4", id: "black4-agents" };
  let registered = [roster], card, page;
  const ctx = { ...sim.ctx,
    react: { createElement: (type, props, ...children) => ({ type, props, children }),
      useSyncExternalStore: (_, read) => read(), useReducer: () => [0, () => {}], useEffect() {} },
    pages: { register: p => { page = p; }, snapshot: () => registered }, effect() {} };
  const scope = installWorkspace(ctx, { ...sim, call: async () => ({ businesses: [a,b] }),
    sections: { registerCard: c => { card = c; } },
    lookup: () => null });
  await tick();
  const flatten = (node) => {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return flatten(node.type(node.props));
    if (node.props?.label) return [node];
    return flatten(node.children);
  };
  const row = kind => flatten(card.component({ Row: "row", target: { kind } })).find(c => c?.props.label === "Agents");
  for (const kind of ["conversation", "page"]) {
    assert.ok(row(kind));
  }
  assert.equal(page.primary, false);
  assert.equal(page.conversationNavigation, true);
  assert.deepEqual(card.actions, []);
  const guide = card.component({ Row: "row" }).children.at(-1).props;
  assert.equal(guide.label, "How it works");
  const guideGlyph = guide.icon.type(guide.icon.props);
  assert.equal(guideGlyph.props.style.flex, "0 0 1.25rem");
  assert.equal(guideGlyph.children[0].props.width, "1rem");
  const agentsGlyph = row("page").props.icon.type(row("page").props.icon.props);
  assert.equal(agentsGlyph.props.width, "1rem");
  assert.deepEqual(guide.destination, { version: 1, kind: "page", pluginId: "ai.black4", pageId: "how-agents-work" });
  assert.equal(page.route.validate({ tab: "company", business: a.businessId }), true);
  registered = [{ ...roster, pluginId: "example.other" }];
  assert.equal(row("page"), undefined);
  registered = [roster];
  sim.switchTo(a,admin); await tick();
  assert.ok(row("conversation"));
  sim.switchTo(b, { ...admin, businesses: [{ ...b, admin: true }], screens: screensFor([b.businessId], CUSTOMER_VIEWS) }); await tick();
  assert.equal(row("page"), undefined, "don't open the previous relay's agent roster");
  ctx.relay.snapshot = () => ({ origin: b.buzzCommunity.communityId });
  assert.ok(row("page"));
  sim.switchTo(b,admin); await tick();
  const memberRows = flatten(card.component({ Row: "row" }));
  assert.deepEqual(memberRows.map(r => r.props.label), ["Context", "Goals", "Jobs", "Reviews", "Reports", "Agents", "My Account", "How it works"]);
  assert.deepEqual(memberRows.map(r => r.props.destination.pageId), ["workspace", "workspace", "workspace", "reviews", "reports", "black4-agents", "workspace", "how-agents-work"]);
  assert.ok(!card.actions.some(a => a.id === "tools"));
  assert.equal(scope.snapshot().current, null);
  sim.switchTo(b, null);
  const signedOut = flatten(card.component({ Row: "row" }));
  assert.deepEqual(signedOut.map(r => r.props.destination.pageId), ["workspace", "workspace", "workspace", "reviews", "reports", "workspace", "how-agents-work"]);
  scope.dispose();
});

test("customer uploads and edits let Platform Control infer visibility while staff can still set it", async () => {
  const customerScope = workspaceSession(harness(admin));
  const staffScope = workspaceSession(harness(staff));
  await tick();
  const writes = [];
  const save = async (name, input) => { writes.push(input); return input; };
  const customer = workspaceCall(customerScope, customerScope.snapshot(), save);
  const staffCall = workspaceCall(staffScope, staffScope.snapshot(), save);
  const doc = { businessId:a.businessId, path:"sources/guide.md", audience:"customer" };
  const file = { name:"guide.txt", contentType:"text/plain", contentBase64:"R3VpZGU=" };
  await customer("save_context_document",{...doc,file});
  await customer("save_context_document",{...doc,expectedRevision:1,body:"Updated guide"});
  for (const sent of writes) assert.equal(Object.hasOwn(sent,"audience"),false);
  assert.deepEqual(writes[0].file,file);
  assert.equal(writes[1].expectedRevision,1);
  await assert.rejects(customer("save_context_document",{...doc,path:"internal/brief.md"}),/reserved/);
  await assert.rejects(customer("save_context_document",{...doc,newPath:"sources/meetings/brief.md"}),/reserved/);
  assert.equal(writes.length,2);
  await staffCall("save_context_document",{...doc,path:"internal/guide.md",audience:"internal"});
  assert.equal(writes[2].audience,"internal");
  customerScope.dispose();
  staffScope.dispose();
});

test("sidebar uses the exact business name once without a logo and clears it before a late response", async () => {
  const sim = harness();
  const cards = [];
  const names = [{ ...a, name: "Alpine & Co." }, { ...b, name: "Brook-Labs" }];
  let resume;
  const ctx = { ...sim.ctx, react: { createElement: () => null }, pages: { register() {} }, effect() {} };
  const scope = installWorkspace(ctx, { ...sim,
    call: () => new Promise(resolve => { resume = () => resolve({ businesses: names }); }),
    sections: { registerCard(row) { cards.push(row); return () => cards.splice(cards.indexOf(row), 1); } } });
  const check = title => {
    assert.equal(cards.length, 1);
    assert.equal(cards[0].id, "black4");
    assert.equal(cards[0].title, title);
    assert.equal(cards[0].icon, undefined);
  };
  await tick(); resume(); await tick();
  check("Alpine & Co.");
  sim.switchTo(b);
  check("Business");
  await tick();
  const late = resume;
  sim.switchTo(a); await tick(); resume(); await tick();
  late(); await tick();
  check("Alpine & Co.");
  sim.switchTo(b); await tick(); resume(); await tick();
  check("Brook-Labs");
  sim.switchTo(b, admin); await tick(); resume(); await tick();
  check("Black 4");
  sim.switchTo(a, null);
  check("Black 4");
  scope.dispose();
});

test("customer index excludes foreign or internal records and cannot open private paths", async () => {
  const scope = workspaceSession(harness(admin));
  await tick();
  const visible = { path: "sources/guide.md", businessId: a.businessId };
  const documents = [visible, {path:"internal/plan.md"}, {path:"notes/hidden.md",audience:"internal"},
    {path:"sources/meetings/notes.md"}, {path:"sources/other.md",businessId:b.businessId}];
  let reads = 0;
  const call = workspaceCall(scope, scope.snapshot(), async (name) => {
    reads++;
    if (name === "get_context_document") return documents[2];
    return {data:{businessId:a.businessId,context:{state:"read",documents},documents}};
  });
  for (const name of ["get_business_context", "recall_context"]) {
    const data = await call(name, {businessId:a.businessId});
    assert.deepEqual(data.context.documents, [visible]);
    assert.deepEqual(data.documents, [visible]);
  }
  await assert.rejects(call("get_context_document",{businessId:a.businessId,path:"internal/plan.md"}));
  assert.equal(reads,2);
  await assert.rejects(call("get_context_document",{businessId:a.businessId,path:"notes/hidden.md"}));
  scope.dispose();
});

test("a hundred changes with the relay still behind never reuse a previous scope", async () => {
  const sim = harness({ kind: "customer", businesses: [{ ...a, admin: true }, { ...b, admin: true }], screens: screensFor([a.businessId, b.businessId], CUSTOMER_VIEWS) });
  const scope = workspaceSession(sim);
  await tick();
  for (let i = 0; i < 100; i++) {
    const before = scope.snapshot();
    const next = i % 2 ? a : b;
    sim.switchTo(next);
    assert.equal(scope.valid(before),false);
    assert.equal(scope.snapshot().current,null);
    await tick();
    assert.equal(scope.snapshot().current.businessId,next.businessId);
  }
  scope.dispose();
});

test("opening another thread carries the job, honors host refusal and ignores a superseded click", async () => {
  const sim = harness(admin);
  const scope = workspaceSession(sim);
  await tick();
  const s = scope.snapshot();
  const viewer = "c".repeat(64), first = "a".repeat(64), second = "b".repeat(64);
  const origin = a.buzzCommunity.communityId;
  sim.ctx.relay.snapshot = () => ({ viewer, origin });
  let target, finish;
  const nav = {
    snapshot: () => ({ entry: { target } }),
    open: async t => {
      if (t.inline === first) return new Promise(resolve => { finish = resolve; });
      if (t.channelId === "unavailable") return { status: "failed" };
      if (t.channelId !== "ignored") target = t;
      return { status: "opened" };
    },
  };
  const { openChannelBesidePanel: jump, activeConversation } = workspaceThreadNavigation(sim.ctx, nav, scope, s);
  const panelUrl = "https://app.black4.ai/buzz-workspace?tab=jobs&business=alpine&job=project";
  const old = jump({ channelId: "work", messageId: first, panelUrl });
  assert.equal((await jump({ channelId: "team", messageId: second, panelUrl })).ok, true);
  finish({ status: "failed" });
  assert.equal((await old).superseded, true);
  assert.deepEqual(target, { version: 1, kind: "conversation", scope: { viewer, communityOrigin: origin },
    channelId: "team", inline: second, detail: { target: panelUrl, rootId: second } });
  assert.deepEqual(activeConversation(), { channelId: "team", rootId: second });
  for (const channelId of ["unavailable", "ignored", "bad channel"]) {
    assert.equal((await jump({ channelId, messageId: second, panelUrl })).ok, false);
  }
  assert.equal((await jump({ channelId: "team", messageId: "bad", panelUrl })).reason, "malformed_thread");
  sim.switchTo(b, admin);
  assert.equal((await jump({ channelId: "work", messageId: second, panelUrl })).ok, false);
  assert.equal(activeConversation(), null);
  scope.dispose();
});

test("a picked job rewrites its visit and an unavailable channel never leaves it", async () => {
  const sim = harness(admin);
  const scope = workspaceSession(sim);
  await tick();
  const origin = a.buzzCommunity.communityId, viewer = "c".repeat(64), opened = [];
  const url = job => "https://app.black4.ai/buzz-workspace?tab=jobs&business=alpine" + job;
  let known = new Set(["work"]), target = { version: 1, kind: "conversation", channelId: "work", scope: { viewer, communityOrigin: origin },
    inline: "a".repeat(64), detail: { target: url("&view=list"), rootId: "a".repeat(64) } };
  const channels = { get: id => known.has(id) ? { id } : undefined,
    resolve: async ([id]) => { if (id === "offline") throw new Error("offline"); if (id === "public") known.add(id); } };
  sim.ctx.relay.snapshot = () => ({ viewer, origin, session: { channels } });
  const nav = { snapshot: () => ({ entry: { target } }), open: async (t, options) => { opened.push([t, options]); target = t; return { status: "opened" }; } };
  const { keepPanel, openChannelBesidePanel: jump } = workspaceThreadNavigation(sim.ctx, nav, scope, scope.snapshot());
  const before = target;
  keepPanel(url("&job=p"));
  keepPanel(url("&job=p"));
  assert.deepEqual(opened, [[{ ...before, detail: { ...before.detail, target: url("&job=p") } }, { replace: true, focus: "preserve", sidebar: "preserve" }]]);
  for (const channelId of ["private", "offline"]) {
    assert.deepEqual(await jump({ channelId, messageId: "b".repeat(64), panelUrl: url("&job=p") }), { ok: false, reason: "inaccessible", canOpenChannel: false });
  }
  assert.equal(opened.length, 1);
  assert.equal((await jump({ channelId: "public", messageId: "b".repeat(64), panelUrl: url("&job=p") })).ok, true);
  target = { ...before, detail: { target: "https://example.org/other" } };
  keepPanel(url("&job=q"));
  assert.equal(opened.length, 2, "another plugin's panel is left alone");
  target = { ...before, detail: { target: url("&view=list").replace("tab=jobs","tab=reports") } };
  keepPanel(url("&job=q"));
  target = before;
  keepPanel(url("&job=q").replace("business=alpine","business=brook"));
  assert.equal(opened.length, 2, "keepPanel cannot replace Reports or target another business");
  scope.dispose();
});

test("quick linking requires verified public channel metadata and an exact thread", () => {
  const current = { channelId: "sales", rootId: "b".repeat(64) };
  const resolve = change => workspacePublicThread({ channels: { list: () => ({ channels: [
    { id: "sales", channelType: "stream", visibility: "public", ...change },
  ] }) } }, current);
  assert.equal(resolve({}), "buzz://message?channel=sales&id=" + current.rootId);
  for (const change of [{channelType:"dm"}, {channelType:"solo"}, {private:true}, {visibility:"private"},
    {visibility:undefined}, {hidden:true}, {metadataPending:true}, {cached:true}, {metadataCached:true}, {id:"other"}]) {
    assert.equal(resolve(change), null);
  }
  current.rootId = "invalid";
  assert.equal(resolve({}), null);
});

test("project replies survive duplicate links and sort by reply time, independent of link time", () => {
  const channel = { id: "work", channelType: "stream", visibility: "public" };
  const session = { channels: { list: () => ({ channels: [channel] }) } };
  const url = id => "buzz://message?channel=work&id=" + id.repeat(64);
  const old = { channelId: channel.id, threadId: "a".repeat(64), url: url("a"), lastActivityAt: "2026-11-08T12:00:00Z" };
  const pr = { repo: "example/core", prNumber: 101, threadUrl: url("b"), status: "merged" };
  const fresh = { businessId: "north", standingWorkId: "project", channelId: channel.id,
    threadId: "b".repeat(64), url: url("b"), lastParticipant: "Taylor", lastReplyAt: "2026-11-07T12:00:00Z",
    links: [pr, { ...pr, prNumber: 102, threadUrl: old.url }] };
  const read = threads => {
    const detail = { job: { id: "project" }, threads };
    return workDedupeThreads(workJobThreads(detail, "north", session, "project"), null, session);
  };
  const rows = read([old, fresh, { ...fresh, lastReplyAt: "2026-11-06T12:00:00Z", lastParticipant: "Riley" }]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].participant, "Taylor");
  assert.deepEqual(rows[0].references, [{ label: "example/core#101", reports: [] }]);
  assert.equal(rows[1].replyAt, 0);
  assert.deepEqual(read([{ ...fresh, businessId: "south" }, { ...fresh, standingWorkId: "other" }, { ...fresh, url: old.url }]), []);
  channel.visibility = "private";
  assert.equal(read([fresh])[0].participant, null);
  assert.deepEqual(read([fresh])[0].references, []);
});

test("merge and deployment are independent reports, with no promotion from free-form status", () => {
  const mergedAt = "2026-11-07T12:00:00Z";
  const merged = { status: "merged", prState: "merged", prVerifiedAt: "2026-11-07T12:01:00Z", mergedAt };
  const deploymentEvidence = { target: "staging", verifiedAt: mergedAt, verifiedBy: "Operator" };
  assert.deepEqual(workLinkReports({ status: "merged" }), []);
  assert.deepEqual(workLinkReports({ ...merged, mergedAt: null }), []);
  assert.deepEqual(workLinkReports({ ...merged, prVerifiedAt: "invalid" }), []);
  assert.deepEqual(workLinkReports({ ...merged, mergedAt: "2026-11-08T00:00:00Z" }), []);
  assert.deepEqual(workLinkReports(merged), ["Reported merged"]);
  assert.deepEqual(workLinkReports({ deploymentEvidence }), ["Deployment reported · staging"]);
  assert.deepEqual(workLinkReports({ ...merged, deploymentEvidence }), ["Reported merged", "Deployment reported · staging"]);
});

test("shared repo suggestions require another visible project and never contribute a linked thread", () => {
  const hint = { reason: "shared_repo", repo: "example/core", standingWorkId: "next", businessId: "north",
    suggested: true, standingWorkName: "Untrusted title", threadUrl: "buzz://message?channel=team&id=abc" };
  const other = { id: "next", name: "Navigation", kind: "project", status: "active" };
  const goals = { businessId: "north", unlinkedJobs: [other, { ...other, id: "finished", status: "done" }] };
  const detail = { job: { id: "project" }, suggestedConnections: [hint, hint, { ...hint, standingWorkId: "hidden" },
    { ...hint, standingWorkId: "finished" }] };
  assert.deepEqual(workProjectSuggestions(detail, goals, "north", "project"), [{ id: "next", name: "Navigation", repo: "example/core" }]);
  assert.deepEqual(workProjectSuggestions(detail, goals, "south", "project"), []);
  assert.deepEqual(workProjectSuggestions(detail, goals, "north", "other"), []);
  assert.deepEqual(workJobThreads(detail, "north", null, "project"), []);
});

test("Core opens beside the last scoped chat from a feature page and forgets it across viewers", async () => {
  const sim = harness();
  let page, panel, target = { kind: "page", pageId: "how-agents-work" }, change, cleanup;
  const seen = [];
  const navigation = { snapshot: () => ({ entry: { target } }),
    subscribe(fn) { change = fn; return () => { change = null; }; },
    async open(t) { seen.push(t); return { status: "opened" }; } };
  let viewer = "a".repeat(64);
  const origin = a.buzzCommunity.communityId;
  const ctx = { ...sim.ctx, effect(fn) { cleanup = fn(); },
    relay: { snapshot: () => ({ viewer, origin }) },
    react: { createElement: (type, props) => ({ type, props }), useSyncExternalStore: (_, read) => read() },
    pages: { register(p) { page = p; } }, panels: { register(p) { panel = p; } } };
  const scope = installWorkspace(ctx, { ...sim, lookup: k => k === "navigation" ? navigation : undefined,
    call: async () => ({ businesses: [a,b] }), sections: { registerCard() {} } });
  await tick();
  const launch = () => scope.Launcher({ web: {} }).props.onClick();
  assert.equal(panel.addressable, true);
  assert.equal(panel.inline, false);
  assert.equal(panel.channelPlacement, "side");
  assert.equal(page.conversationNavigation, true);
  assert.equal(page.placement, "dock");
  await launch();
  assert.equal(seen.pop().pageId, "workspace", "a fresh visit does not invent a thread");
  const chat = { kind: "conversation", channelId: "one", scope: { viewer, communityOrigin: origin },
    inline: "b".repeat(64), inlineMessage: "c".repeat(64), inlineChannel: "two" };
  target = chat; change();
  target = { kind: "page", pageId: "how-agents-work" }; change();
  await launch();
  const restored = seen.pop();
  assert.equal(restored.channelId, "one");
  assert.equal(restored.inlineMessage, chat.inlineMessage);
  assert.equal(restored.detail.rootId, chat.inline);
  assert.equal(restored.detail.channelId, "two");
  assert.equal(panel.matches(restored.detail.target), true);
  for (const tab of ["context","home","jobs","reviews","reports","roadmap"]) {
    assert.equal(panel.matches("https://app.black4.ai/buzz-workspace?tab=" + tab), true);
  }
  viewer = "d".repeat(64);
  await launch();
  assert.equal(seen.pop().pageId, "workspace");
  cleanup();
  assert.equal(change, null);
});

test("a review's job opens beside the chat on screen, else on its page, and only in its own business", async () => {
  const sim = harness();
  let target = null, panel;
  let viewer = "a".repeat(64);
  const seen = [], origin = a.buzzCommunity.communityId;
  const navigation = { snapshot: () => ({ entry: { target } }), subscribe: () => () => {}, async open(t) { seen.push(t); return { status: "opened" }; } };
  const ctx = { ...sim.ctx, effect() {}, relay: { snapshot: () => ({ viewer, origin }) },
    react: { createElement: (type, props) => ({ type, props }), useSyncExternalStore: (_, read) => read() },
    pages: { register() {} }, panels: { register(p) { panel = p; } } };
  const scope = installWorkspace(ctx, { ...sim, lookup: k => k === "navigation" ? navigation : undefined,
    call: async () => ({ businesses: [a, b] }), sections: { registerCard() {} } });
  await tick();
  assert.equal(scope.jobOpener(b.businessId, "sw_1"), null, "another business's job is not opened here");
  assert.equal(scope.jobOpener(a.businessId, ""), null);
  target = { kind: "conversation", channelId: "one", scope: { viewer, communityOrigin: origin } };
  await scope.jobOpener(a.businessId, "sw_1")();
  const chat = seen.pop();
  assert.equal(chat.channelId, "one", "the reader keeps the chat");
  assert.equal(panel.matches(chat.detail.target), true);
  assert.equal(new URL(chat.detail.target).searchParams.get("job"), "sw_1");
  target = { kind: "page", pluginId: "ai.black4", pageId: "workspace" };
  await scope.jobOpener(a.businessId, "sw_1")();
  const page = seen.pop();
  assert.equal(page.pageId, "workspace");
  assert.deepEqual(page.route.params, { job: "sw_1", business: a.businessId, tab: "jobs" });
  // A review card's link: beside the chat it was clicked in, and the host's own opener only when there is none to keep.
  const review = "https://app.black4.ai/r/rv_1", plain = [];
  target = { kind: "conversation", channelId: "one", scope: { viewer, communityOrigin: origin } };
  await scope.openBeside(review, () => plain.push(review));
  assert.deepEqual([seen.at(-1).channelId, seen.pop().detail.target, plain.length], ["one", review, 0]);
  const group = "https://app.black4.ai/reviews?only=rv_1&pick=rv_1~a&pick=rv_1~b";
  ctx.panels.requestOpen = () => assert.fail("must preserve the group's own history entry");
  await scope.openBeside(group, () => assert.fail("should open beside chat"));
  target = seen.pop();
  assert.equal(target.detail.target, group);
  await scope.jobOpener(a.businessId, "sw_1")();
  assert.deepEqual(seen.pop(), page, "push a job page over the group so Back can restore it");
  viewer = "d".repeat(64);
  await scope.openBeside(review, () => plain.push(review));
  assert.deepEqual([seen.length, plain], [0, [review]]);
  scope.dispose();
});

test("unmapped customer members choose explicitly, never over a conflicting, retired or forbidden mapping", async () => {
  const origin = a.buzzCommunity.communityId;
  const unbound = { businessId: "own", name: "Orchard", status: "active" };
  const customer = { kind: "customer", businesses: [{ ...unbound, admin: false }], screens: screensFor([unbound.businessId], CUSTOMER_VIEWS, ["business:view"]) };
  const result = rows => workspaceBusinesses(rows, customer, origin);
  assert.deepEqual(result([unbound]), { current: null, choices: [unbound] });
  for (const rows of [[a,unbound], [{...a,status:"retired"},unbound], [{...unbound,status:"retired"}],
    [{...unbound,buzzCommunity:b.buzzCommunity}], [{...unbound,buzzCommunity:{}}]]) {
    assert.deepEqual(result(rows), { current: null, choices: [] });
  }
  assert.deepEqual(workspaceBusinesses([unbound], customer, "wss://black4.communities.buzz.xyz").choices, []);
  assert.deepEqual(workspaceBusinesses([unbound], admin, origin).choices, []);
  const sim = harness(customer, () => [unbound]);
  const session = workspaceSession(sim);
  await tick();
  session.choose(session.snapshot(), unbound);
  assert.equal(session.snapshot().current, unbound);
  sim.switchTo(b);
  assert.equal(session.snapshot().current, null);
  session.dispose();
});

test("Activity cards and sidebar share the focused thread even after a tab covers it", async () => {
  const sim = harness();
  let card, focus, changed, changedFocus;
  const previews = [];
  const viewer = "d".repeat(64), origin = a.buzzCommunity.communityId;
  const location = {viewer,communityOrigin:origin};
  const activity = {kind:"page",pluginId:"buzz.inbox",pageId:"inbox"};
  let target = activity;
  const seen = [];
  const navigation = { snapshot: () => ({entry:{target}}), subscribe(fn){ changed = fn; },
    open(t) { seen.push(t); return {status:"opened"}; } };
  const ctx = { ...sim.ctx, relay:{snapshot:()=>({origin,viewer})}, pages:{register(){},snapshot:()=>[]},
    conversation:{registerLinkPreview(p){previews.push(p);}},
    panels:{register(){},requestOpen(){throw Error("cannot replace Activity's pane");}},effect(){},
    react:{createElement:(type,props,...children)=>({type,props,children}),useSyncExternalStore:(_,read)=>read(),
      useReducer:()=>[0,()=>{}],useEffect(){}} };
  const scope = installWorkspace(ctx, { ...sim, lookup: k => k === "navigation" ? navigation :
    k === "conversationFocus" ? {snapshot:()=>focus, subscribe(fn){changedFocus=fn;return ()=>{changedFocus=null;};}} : null,
    call:async()=>({businesses:[a]}),sections:{registerCard(c){card=c;}} });
  await tick();
  const flatten = (node) => {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return flatten(node.type(node.props));
    if (node.props?.key) return [node];
    return flatten(node.children);
  };
  const click = async tab => {
    await flatten(card.component({Row:"row",target})).find(c=>c.props.key===tab).props.onClick();
    assert.equal(seen.length,1);
    return seen.pop();
  };
  const thread = {channelId:"new",threadId:"e".repeat(64),scope:location,pane:"side"};
  assert.equal((await click("jobs")).pageId,"workspace","no conversation has been seen");
  focus = thread;
  changedFocus();
  for (const url of [
    "https://app.black4.ai/businesses/alpine/context?doc=ctx-mission",
    "https://app.black4.ai/businesses/alpine?zoom=jobs&item=job%3Aone",
    "https://app.black4.ai/businesses/alpine?zoom=work&item=goal%3Agoals%2Fone.md",
    "https://app.black4.ai/context?mode=new"
  ]) {
    const item = previews.find(p => p.matches(url)).component({ url, open(){assert.fail("host opener would cover Activity");} });
    await (item.props.open ?? item.children[0].props.onOpen)();
    const visit = seen.pop();
    assert.equal(visit.inline,thread.threadId);
    assert.equal(visit.detail.target,url);
    assert.equal(visit.detail.rootId,thread.threadId);
  }
  focus = undefined;
  changedFocus();
  assert.equal((await click("context")).inline,thread.threadId);
  focus = thread;
  assert.equal((await click("home")).inline, thread.threadId);
  target = {kind:"conversation",channelId:"previous",scope:location}; changed();
  target = activity; changed();
  changedFocus();
  focus = undefined; changedFocus();
  for (const tab of ["home","context","jobs","reviews","reports"]) {
    const visit = await click(tab);
    assert.equal(visit.channelId,"new");
    assert.equal(visit.inline,thread.threadId);
    assert.equal(visit.detail.rootId,thread.threadId);
    assert.equal(new URL(visit.detail.target).searchParams.get("tab"),tab);
  }
  target = await click("jobs");
  focus = {...thread,threadId:null,pane:"main"};
  changed();
  target = {kind:"page",pluginId:"ai.black4",pageId:"workspace"};
  changed(); // Buzz reports the outgoing channel before retiring its focus.
  focus = undefined;
  changedFocus();
  const returned = await click("jobs");
  assert.equal(returned.inline, thread.threadId);
  assert.equal(returned.detail.rootId, thread.threadId);
  target = activity;
  focus = {...thread,threadId:null};
  assert.equal((await click("jobs")).channelId,"new");
  for (focus of [ {...thread,scope:null}, {...thread,scope:{...location,viewer:"other"}},
    {...thread,scope:{...location,communityOrigin:b.buzzCommunity.communityId}}]) {
    assert.equal((await click("context")).pageId,"workspace");
  }
  focus = null;
  assert.equal((await click("context")).pageId,"workspace","a mismatched scope invalidates memory");
  scope.dispose();
  assert.equal(changedFocus,null);
});

test("resolve only the viewer's own retained membership alias", async () => {
  const sim = harness(admin);
  let viewer = "one";
  sim.ctx.reflect.get = () => ({
    snapshot: () => ({ selected: "primary", viewer: "one" }),
    retained: loc => {
      assert.deepEqual(loc,{viewer:"one",communityOrigin:"primary"});
      return {viewer,origin:a.buzzCommunity.communityId};
    }
  });
  const session = workspaceSession(sim);
  await tick();
  assert.equal(session.snapshot().current,a);
  viewer="two";
  assert.equal(session.valid(session.snapshot()),false);
  session.reload(); await tick();
  assert.equal(session.snapshot().current,null);
  session.dispose();
});

test("every role in a business sees the same workspace, and nobody sees a business they don't belong to", async () => {
  const roles = [{ admin: true, permissions: ["business:view", "business:manage", "data:view"] }, { admin: false, permissions: ["business:view","work:request","reviews:view"] },
    { admin: false, permissions: ["business:view","reviews:view"] }, {}];
  const shown = [];
  for (const role of roles) {
    const person = { kind: "customer", businesses: [{ ...a, ...role }], screens: screensFor([a.businessId], CUSTOMER_VIEWS, role.admin ? FULL_CAN : (role.permissions ?? [])) };
    const sim = harness(person);
    let card;
    const react = { createElement: (type, props, ...children) => ({ type, props, children }), Fragment: "fragment",
      useSyncExternalStore: (_, read) => read(), useReducer: () => [0, () => {}], useEffect() {} };
    const ctx = { ...sim.ctx, react, pages: { register() {}, snapshot: () => [{ pluginId: "ai.black4", id: "black4-agents" }] }, effect() {} };
    const scope = installWorkspace(ctx, { ...sim, call: async () => ({ businesses: [a, b] }), lookup: () => null,
      sections: { registerCard: c => { card = c; } } });
    const flatten = (node) => {
      if (!node || typeof node !== "object") return [];
      if (Array.isArray(node)) return node.flatMap(flatten);
      if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return flatten(node.type(node.props));
      if (node.props?.label) return [node.props.label];
      return flatten(node.children);
    };
    const labels = () => flatten(card.component({ Row: "row" }));
    const before = labels();
    await tick();
    assert.equal(scope.snapshot().current, a);
    assert.equal(card.title, a.name);
    assert.equal(workspaceCanSee(person, a.businessId), true);
    assert.deepEqual(card.actions, [], "Business tools is on Agents");
    shown.push(labels());
    assert.deepEqual(before, labels(), "the rows don't change while Black 4 connects");
    sim.switchTo(b); await tick();
    assert.equal(scope.snapshot().current, null);
    assert.deepEqual(scope.snapshot().choices, []);
    scope.dispose();
  }
  for (const rows of shown) assert.deepEqual(rows, ["Context", "Goals", "Jobs", "Reviews", "Reports", "Agents", "My Account", "How it works"]);
  assert.equal(workspaceCanSee({ kind: "customer", screens: screensFor([a.businessId], CUSTOMER_VIEWS) }, b.businessId), false);
  assert.equal(workspaceCanSee(null, a.businessId), false);
  assert.equal(workspaceCanSee({ kind: "customer" }, a.businessId), false);
  assert.equal(workspaceCanSee(staff, b.businessId), true);
  for (const role of roles) assert.equal(workspaceCanSee({ kind: "customer", screens: screensFor([a.businessId], CUSTOMER_VIEWS, role.permissions ?? []) }, a.businessId, "you"), true, "customer always sees You");
  for (const tab of ["tools", "team", "data", "company"]) {
    assert.equal(workspaceCanSee(staff, b.businessId, tab), true, `staff: ${tab}`);
    for (const role of roles) assert.equal(workspaceCanSee({ kind: "customer", screens: screensFor([a.businessId], CUSTOMER_VIEWS, role.permissions ?? []) }, a.businessId, tab), false, `customer: ${tab}`);
  }
  assert.equal(workspaceCanSee({ kind: "customer", businesses: [{ ...a, status: "retired" }] }, a.businessId), false);
});

test("the Business tools button and old Team pages open Tools, and every page Core links to exists", async () => {
  const sim = harness(staff);
  let page;
  const ctx = { ...sim.ctx,
    react: { createElement: (type, props, ...children) => ({ type, props, children }), useRef: v => ({ current: v }),
      useMemo: f => f(), useCallback: f => f, useSyncExternalStore: (_, read) => read() },
    pages: { register(p) { page = p; } }, panels: { register() {} }, effect() {} };
  const scope = installWorkspace(ctx, { ...sim, lookup: () => undefined, call: async () => ({ businesses: [a,b] }), sections: { registerCard() {} } });
  await tick();
  const shown = params => {
    const node = page.component({ route: { params } }), screen = node.type(node.props);
    return [screen.props.header.props.title, screen.children[0].props.tab, screen.children[0].props.params.tab];
  };
  const old = { tab: "team", business: a.businessId };
  assert.equal(page.route.validate(old), true, "still open, or in Back, from before Tools replaced it");
  assert.deepEqual(shown(old), ["Admin", "admin", "admin"]);
  assert.deepEqual(shown(old), shown({ ...old, tab: "tools" }));
  const pages = [], webs = [], doors = { openPage: (params) => pages.push(params), openWeb: (url) => webs.push(url) };
  openBusinessTools(staff, a.businessId, doors);
  assert.deepEqual(pages, [{ tab: "admin", section: "tools", business: a.businessId }]);
  assert.ok(page.route.validate(pages[0]));
  openBusinessTools(admin, a.businessId, doors);
  assert.equal(pages.length, 1, "Admin isn't granted when admin screen is absent");
  assert.deepEqual(webs, [`https://app.black4.ai/integrations?businessId=${a.businessId}`]);
  scope.dispose();
});

test("a customer who lands on a screen that isn't theirs is told who has it, and nothing of it is drawn", async () => {
  const sim = harness(admin);
  let page;
  const ctx = { ...sim.ctx,
    react: { createElement: (type, props, ...children) => ({ type, props, children }), useRef: v => ({ current: v }),
      useMemo: f => f(), useCallback: f => f, useSyncExternalStore: (_, read) => read() },
    pages: { register(p) { page = p; } }, panels: { register() {} }, effect() {} };
  const scope = installWorkspace(ctx, { ...sim, lookup: () => undefined, call: async () => ({ businesses: [a,b] }), sections: { registerCard() {} } });
  await tick();
  assert.equal(scope.snapshot().current, a);
  for (const tab of ["tools", "team", "data", "company"]) {
    const node = page.component({ route: { params: { tab, business: a.businessId } } });
    assert.equal(node.props.title, "This screen is for your company's Admins", tab);
    assert.equal(node.props.action, undefined);
  }
  for (const compact of [true, false]) {
    // Brand Kit moved into Context, so legacy company/brand links open Context › Brand even for roles without Admin.
    const pageOrPanel = page.component({ compact, route: { params: { business: a.businessId, tab: "company", section: "brand" } } });
    assert.equal(pageOrPanel.props.params.tab, "context");
    assert.equal(pageOrPanel.props.params.section, "brand");
    const detailsDenied = page.component({ compact, route: { params: { business: a.businessId, tab: "company", section: "details" } } });
    assert.equal(detailsDenied.props.title, "This screen is for your company's Admins");
  }
  assert.equal(typeof page.component({ route: { params: { tab: "jobs", business: a.businessId } } }).type, "function");
  scope.dispose();
});

test("in a browser tab the address says which business it is, and a review's own link needs none", async () => {
  const both = { kind: "customer", businesses: [], screens: screensFor(["alpine", "brook"], CUSTOMER_VIEWS) }, site = "https://app.black4.ai";
  const effects = [], opened = [], cards = [], every = { id: "reviews", component() {} };
  const showed = [], nav = { showing(target) { showed.push(target.route.params); }, open(target) { opened.push(target.route.params); return { status: "opened" }; }, snapshot: () => ({}), subscribe: () => () => {} };
  let page;
  const ctx = { relay: { origin: site, snapshot: () => ({ origin: site }) },
    react: { createElement: (type, props, ...children) => ({ type, props, children }), Fragment: "fragment", useRef: v => ({ current: v }), useState: v => [v, () => {}], useReducer: () => [0, () => {}],
      useMemo: f => f(), useCallback: f => f, useEffect: f => { effects.push(f); }, useSyncExternalStore: (_, read) => read() },
    pages: { register(p) { page = p; }, snapshot: () => [every], subscribe: () => () => {} }, panels: { register() {} }, effect() {} };
  const scope = installWorkspace(ctx, { list: () => [a, b], account: () => both, listen: () => () => {}, lookup: key => key === "navigation" ? nav : undefined, call: async () => ({ businesses: [a, b] }),
    sections: { registerCard(card) { cards.push(card); } } });
  await tick();
  const draw = params => { effects.length = 0; const node = page.component({ route: { params } }); effects.splice(0).forEach(run => run()); return node; };
  assert.equal(scope.snapshot().current, null);

  const review = draw({ tab: "reviews", asset: "rv_1" });
  assert.equal(review.type, every.component);
  assert.deepEqual(review.props.route, { version: 1, params: { asset: "rv_1" } });
  assert.equal(scope.snapshot().current, null, "a review's link picks no business");
  review.props.registerCommands({ getParams: () => ({ asset: "rv_2", item: "hero" }) });
  review.props.registerCommands(null);
  assert.deepEqual(showed.splice(0), [{ tab: "reviews", asset: "rv_2", item: "hero" }], "the address follows what is open");

  draw({ tab: "jobs", business: "cove" });
  assert.equal(scope.snapshot().current, null, "a business that isn't theirs is never chosen");
  draw({ tab: "jobs", business: "alpine" });
  assert.equal(scope.snapshot().current, a);
  draw({ tab: "jobs", business: "brook" });
  assert.equal(scope.snapshot().current, b, "another address is another business");
  for (const compact of [false, true]) {
    const node = page.component({ route: { params: { tab: "home", business: "brook" } }, compact });
    node.type(node.props).children[0].props.registerCommands({ getParams: () => ({ goal: "g1" }) });
  }
  assert.deepEqual(showed, [{ tab: "home", goal: "g1", business: "brook" }], "a page has an address, a panel beside a chat has none");

  const find = (node, label) => !node || typeof node !== "object" ? undefined : Array.isArray(node) ? node.map(n => find(n, label)).find(Boolean)
    : node.props?.label === label ? node : typeof node.type === "function" && /^(BusinessPicker|BusinessRows|SidebarList)$/.test(node.type.name) ? find(node.type(node.props), label) : find(node.children, label);
  const menu = selected => cards.at(-1).component({ Row: "row", selected });
  assert.deepEqual(["Goals", "Reviews"].map(label => find(menu("home"), label)?.props.selected), [true, false]);
  opened.length = 0;
  find(menu("home"), "Switch business").props.onChange("alpine");
  assert.deepEqual(opened, [{ tab: "home", business: "alpine" }], "the address moves with the business, on the same screen");
  assert.equal(scope.snapshot().current, a);
  scope.dispose();
});

test("Reports expansion and return use the current selection and drop cleared filters", async () => {
  const sim = harness(admin);
  const viewer = "d".repeat(64), origin = a.buzzCommunity.communityId;
  const chat = { kind: "conversation", channelId: "project", inline: "a".repeat(64), inlineMessage: "b".repeat(64),
    scope: { viewer, communityOrigin: origin } };
  let page, target = chat;
  const nav = { snapshot: () => ({ entry: { target } }), open(t) { target = t; return { status: "opened" }; } };
  const ctx = { ...sim.ctx, relay: { snapshot: () => ({ viewer, origin }) },
    react: { createElement: (type, props, ...children) => ({ type, props, children }), useRef: v => ({ current: v }),
      useMemo: f => f(), useCallback: f => f, useSyncExternalStore: (_, read) => read() },
    pages: { register(p) { page = p; } }, panels: { register() {} }, effect() {} };
  const scope = installWorkspace(ctx, { ...sim, lookup: k => k === "navigation" ? nav : undefined,
    call: async () => ({ businesses: [a,b] }), sections: { registerCard() {} } });
  await tick();
  const move = (compact, params, selection) => {
    const node = page.component({ route: { params }, compact });
    const content = node.type(node.props);
    content.children[0].props.registerCommands({ getParams: () => selection });
    const button = content.props.trailing ?? content.props.header.props.actions;
    return button.props.onClick();
  };
  const base = { tab: "reports", business: a.businessId };
  await move(true, { ...base, job: "old", reportId: "first" }, { who: "all", reportId: "second" });
  assert.deepEqual(target.route.params, { ...base, who: "all", reportId: "second" });
  const wide = target;
  await move(false, wide.route.params, { reportId: "third" });
  assert.equal(target.inlineMessage, chat.inlineMessage);
  assert.equal(target.inline, chat.inline);
  assert.deepEqual(Object.fromEntries(new URL(target.detail.target).searchParams), { ...base, reportId: "third" });
  await move(true, wide.route.params, {});
  assert.deepEqual(target.route.params, base);
  scope.dispose();
});

test("linked report threads use the selected business mapping and never borrow another relay's panel", async () => {
  const sim = harness(staff);
  const origin = "wss://black4.communities.buzz.xyz";
  sim.switchTo({ buzzCommunity: { communityId: origin } });
  const scope = workspaceSession(sim);
  await tick();
  scope.choose(scope.snapshot(), b);
  const s = scope.snapshot(), viewer = "f".repeat(64), root = "a".repeat(64);
  const ctx = { relay: { snapshot: () => ({ origin, viewer }) } };
  const seen = [];
  let response = { status: "failed", reason: "denied" };
  const nav = { open(t) { seen.push(t); return response; } };
  const jump = workspaceThreadNavigation(ctx, nav, scope, s).openChannelBesidePanel;
  const request = { channelId: "reports", messageId: root,
    panelUrl: "https://app.black4.ai/buzz-workspace?tab=reports&business=brook&reportId=second" };
  assert.equal((await jump(request)).ok, false);
  assert.deepEqual(seen[0], { version: 1, kind: "conversation", channelId: "reports", threadRootId: root,
    messageId: root, scope: { viewer, communityOrigin: b.buzzCommunity.communityId } });
  response = { status: "superseded" };
  assert.equal((await jump(request)).superseded, true);
  response = { status: "opened" };
  assert.equal((await jump(request)).ok, true);
  nav.open = () => { throw new Error("Unavailable"); };
  assert.equal((await jump(request)).ok, false);
  scope.dispose();
});

test("the sidebar business picker switches the shared workspace without icon actions", async () => {
  const other = { ...b, buzzCommunity: a.buzzCommunity };
  const sim = harness({ kind: "customer", businesses: [{ ...a, admin: true }, { ...other, admin: true }], screens: screensFor([a.businessId, other.businessId], CUSTOMER_VIEWS) });
  let card;
  const ctx = { ...sim.ctx, pages:{register(){},snapshot:()=>[]}, effect(){},
    react:{createElement:(type,props,...children)=>({type,props,children}),useSyncExternalStore:(_,read)=>read(),
      useReducer:()=>[0,()=>{}],useEffect(){}} };
  const scope = installWorkspace(ctx, { ...sim, call: async () => ({ businesses: [other,a] }),
    sections: { registerCard(c){card=c;} } });
  await tick();
  const draw = node => node.type(node.props);
  const picker = () => {
    const first = card.component({ Row:"row" }).children[0];
    return draw(scope.snapshot().current ? draw(first).children[0] : first).props;
  };
  assert.deepEqual(picker().options.map(o => o.id), [a.businessId,b.businessId]);
  picker().onChange(a.businessId);
  assert.equal(card.title, a.name);
  assert.equal(picker().placeholder, "Switch business");
  assert.equal(picker().value, "");
  assert.equal(picker().options.find(o => o.detail === "Current").id, a.businessId);
  assert.deepEqual(card.actions, []);
  const first = scope.snapshot();
  picker().onChange(b.businessId);
  assert.ok(!scope.valid(first));
  assert.equal(card.title, other.name);
  assert.equal(picker().options.find(o => o.detail === "Current").id, b.businessId);
  scope.dispose();
});

test("repeat sidebar clicks reset only the list requested and protect unfinished edits", async t => {
  const sim = harness(admin);
  const commands = { current: null };
  const opened = [];
  let card, page;
  const ctx = { ...sim.ctx, pages: { register(p) { page = p; } }, effect() {},
    react: { createElement: (type, props, ...children) => ({ type, props, children }),
      useRef: () => commands, useMemo: fn => fn(), useCallback: fn => fn, useReducer: () => [0, () => {}],
      useEffect() {}, useSyncExternalStore: (_, read) => read() } };
  const scope = installWorkspace(ctx, { ...sim, lookup: () => null,
    call: async () => ({ businesses: [a] }), sections: { registerCard(c) { card = c; } } });
  t.after(scope.dispose);
  await tick();
  const flatten = (node) => {
    if (!node || typeof node !== "object") return [];
    if (Array.isArray(node)) return node.flatMap(flatten);
    if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return flatten(node.type(node.props));
    if (node.props?.key) return [node];
    return flatten(node.children);
  };
  const click = tab => {
    return flatten(card.component({ Row: "row", open: target => opened.push(target) })).find(row => row.props.key === tab).props.onClick();
  };
  const view = (tab, route = {}) => {
    const node = page.component({ route: { params: { business: a.businessId, tab, ...route } }, compact: true });
    return node.type(node.props).children;
  };
  const before = view("context")[0].props;
  const reports = () => view("reports")[0].props.key;
  const report = () => view("reports", { reportId: "abc" })[0].props.key;
  const initial = reports(), detail = report();
  before.registerCommands({ editing: true });
  await click("context");
  await click("reports");
  assert.equal(opened.length, 0);
  assert.equal(view("context")[0].props.key, before.key);
  assert.ok(view("context")[1], "explains why the edit stayed open");
  before.registerCommands(null);
  assert.equal(view("context")[1], null);
  await click("reports");
  const first = reports();
  assert.notEqual(first, initial);
  assert.equal(report(), detail, "never replay a deep link while leaving");
  await click("reports");
  assert.notEqual(reports(), first);
  assert.equal(view("context")[0].props.key, before.key);
  assert.equal(opened.length, 2);
  assert.deepEqual(opened[0], opened[1], "same address, no throwaway history parameters");
});

test("a button elsewhere never opens Context over an unsaved document", async t => {
  const sim = harness(admin);
  const commands = { current: null }, opened = [];
  let page;
  const nav = { open: dest => opened.push(dest), snapshot: () => null };
  const ctx = { ...sim.ctx, pages: { register(p) { page = p; } }, effect() {},
    react: { createElement: (type, props, ...children) => ({ type, props, children }),
      useRef: () => commands, useMemo: fn => fn(), useCallback: fn => fn, useReducer: () => [0, () => {}],
      useEffect() {}, useSyncExternalStore: (_, read) => read() } };
  const scope = installWorkspace(ctx, { ...sim, lookup: name => name === "navigation" ? nav : null,
    call: async () => ({ businesses: [a] }), sections: { registerCard() {} } });
  t.after(scope.dispose);
  await tick();
  const view = tab => {
    const node = page.component({ route: { params: { business: a.businessId, tab } }, compact: false });
    return node.type(node.props).children;
  };
  const folders = () => view("reports")[0].props.openTab("context", { businessId: a.businessId, params: { mode: "source" } });
  view("context")[0].props.registerCommands({ editing: true });
  await folders();
  assert.equal(opened.length, 0, "the draft stays on screen");
  assert.ok(view("context")[1], "and says why");
  await view("reports")[0].props.openTab("jobs");
  assert.equal(opened.length, 1, "other screens still open");
  view("context")[0].props.registerCommands(null);
  await folders();
  assert.deepEqual(opened[1].route.params, { mode: "source", business: a.businessId, tab: "context" });
});

test("opening a job's conversation in another channel puts the job back when Buzz drops it", async () => {
  const origin = a.buzzCommunity.communityId, viewer = "d".repeat(64), root = "b".repeat(64);
  const url = "https://app.black4.ai/buzz-workspace?tab=jobs&business=acme&job=sw_1";
  const jump = async ({ detail, shown = false, during }) => {
    const sim = harness(admin), scope = workspaceSession({ ...sim, ctx: { ...sim.ctx, relay: { snapshot: () => ({ origin, viewer }) } } });
    await tick();
    const opened = [], asked = [], waits = [];
    let target = null;
    const nav = { snapshot: () => ({ entry: { target } }), open(t, how) { opened.push([t, how]);
      target = { ...t, inline: root, scope: { viewer, communityOrigin: origin } };
      if (!how && !detail) delete target.detail; else if (detail) target.detail = { target: url };
      return { status: "opened" }; } };
    const ctx = { relay: { snapshot: () => ({ origin, viewer }) }, panels: { requestOpen: (r) => asked.push(r) } };
    const threads = workspaceThreadNavigation(ctx, nav, scope, scope.snapshot(), { panelShown: () => shown,
      wait: async (ms) => { waits.push(ms); during?.((t) => { target = t; }); } });
    const answer = await threads.openChannelBesidePanel({ channelId: "beta", messageId: root, panelUrl: url });
    for (let i = 0; i < 10; i++) await tick();
    scope.dispose();
    return { answer, repairs: opened.slice(1), asked, waits };
  };
  const lost = await jump({});
  assert.equal(lost.answer.ok, true);
  assert.ok(lost.repairs.length >= 1, "the visit lost its panel: ask for it again");
  assert.equal(lost.repairs[0][0].detail.target, url);
  assert.equal(lost.repairs[0][1].replace, true, "no extra step for Back");
  const hidden = await jump({ detail: true });
  assert.equal(hidden.repairs.length, 0);
  assert.deepEqual(hidden.asked[0], { channelId: "beta", target: url, rootId: root });
  const fine = await jump({ shown: true });
  assert.deepEqual([fine.repairs.length, fine.asked.length], [0, 0], "a job that stayed is left alone");
  const left = await jump({ during: (go) => go({ kind: "conversation", channelId: "alpha", scope: { viewer, communityOrigin: origin } }) });
  assert.deepEqual([left.repairs.length, left.asked.length], [0, 0], "never pulls back someone who moved on");
});

test("the Reviews row counts what Reviews opens on: yours, or everyone's once that is chosen", async () => {
  const sim = harness();
  let card, hear;
  const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children });
  const ctx = { ...sim.ctx, react: { createElement, useState: value => [value, () => {}], useReducer: () => [0, () => {}], useEffect() {}, useSyncExternalStore: (_, read) => read() },
    pages: { register() {}, snapshot: () => [] }, effect() {} };
  const assignee = reviewAssigneeChoice(null);
  const scope = installWorkspace(ctx, { ...sim, assignee, onQueue: fn => { hear = fn; return () => {}; }, call: async () => ({ businesses: [a,b] }),
    sections: { registerCard: c => { card = c; } }, lookup: () => null });
  await tick();
  const find = node => {
    if (Array.isArray(node)) { for (const child of node) { const found = find(child); if (found) return found; } return null; }
    if (!node?.props) return null;
    if (node.props.label === "Reviews") return node;
    if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return find(node.type(node.props));
    return find(node.children);
  };
  const row = () => String(find(card.component({ Row: "row", target: { kind: "page" } })).props.trailing);
  const none = row();
  hear({ kind: "black4_review_queue", total: 49, reviews: [], businesses: [{ businessId: a.businessId, businessName: a.name, decisions: 40, mine: 3 }, { businessId: b.businessId, businessName: b.name, decisions: 9, mine: 9 }] });
  assert.equal(row(), "3");
  assignee.set("all");
  assert.equal(row(), "40");
  assignee.set("mine");
  hear({ kind: "black4_review_queue", total: 40, reviews: [], businesses: [{ businessId: a.businessId, businessName: a.name, decisions: 40, mine: 0 }] });
  assert.equal(row(), none, "none of yours: no number, though the team has 40");
  scope.dispose();
});

test("clicking Reviews from Settings restores the side panel when Buzz drops it on landing in the channel", async () => {
  const origin = a.buzzCommunity.communityId, viewer = "e".repeat(64);
  const runCase = async ({ dropDetail = true, requestOpenWorks = true, shownAfterFirst = false, moveAway = false }) => {
    let current = { version: 1, kind: "conversation", channelId: "devops", scope: { viewer, communityOrigin: origin } };
    const navListeners = new Set(), opened = [], asked = [];
    const nav = {
      snapshot: () => ({ entry: { target: current } }),
      subscribe: (fn) => { navListeners.add(fn); return () => navListeners.delete(fn); },
      open(t, how) {
        opened.push([t, how]);
        current = { ...t };
        if (!how && dropDetail) delete current.detail;
        return { status: "opened" };
      },
    };
    const sim = harness(admin);
    let card, shown = false;
    const createElement = (type, props, ...children) => ({ type, props: props ?? {}, children });
    const ctx = {
      ...sim.ctx,
      relay: { snapshot: () => ({ origin, viewer }), subscribe: () => () => {} },
      react: { createElement, useState: value => [value, () => {}], useReducer: () => [0, () => {}], useEffect() {}, useSyncExternalStore: (_, read) => read() },
      pages: { register() {}, snapshot: () => [] },
      panels: { register() {}, requestOpen: (r) => { asked.push(r); if (requestOpenWorks) shown = true; return requestOpenWorks; } },
      effect() {},
    };
    let waitCount = 0;
    const scope = installWorkspace(ctx, {
      ...sim,
      call: async () => ({ businesses: [a] }),
      sections: { registerCard: c => { card = c; } },
      lookup: name => name === "navigation" ? nav : null,
      panelShown: (want) => shown && want === "reviews",
      wait: async () => {
        waitCount += 1;
        if (shownAfterFirst && waitCount === 1) shown = true;
        if (moveAway && waitCount === 1) current = { version: 1, kind: "conversation", channelId: "other", scope: { viewer, communityOrigin: origin } };
      },
    });
    await tick();
    // Simulate being on Settings -> Plugins right after installing an update (last conversation is #devops).
    current = { version: 1, kind: "settings", section: "plugins" };
    for (const fn of navListeners) fn();
    const find = node => {
      if (Array.isArray(node)) { for (const child of node) { const found = find(child); if (found) return found; } return null; }
      if (!node?.props) return null;
      if (node.props.label === "Reviews") return node;
      if (typeof node.type === "function" && /^(BusinessRows|SidebarList)$/.test(node.type.name)) return find(node.type(node.props));
      return find(node.children);
    };
    const reviewsRow = find(card.component({ Row: "row", target: current }));
    await reviewsRow.props.onClick();
    for (let i = 0; i < 10; i++) await tick();
    scope.dispose();
    return { opened, asked, shown };
  };

  // Case 1: Buzz drops detail on landing in #devops; requestOpen restores Reviews panel right beside #devops.
  const recovered = await runCase({ dropDetail: true, requestOpenWorks: true });
  assert.equal(recovered.opened.length, 1);
  assert.equal(recovered.asked.length, 1, "re-opens the dropped Reviews panel once via requestOpen");
  assert.match(recovered.asked[0].target, /tab=reviews/);

  // Case 2: If requestOpen returns false, falls back to replace nav.open with detail intact.
  const fallback = await runCase({ dropDetail: true, requestOpenWorks: false });
  assert.ok(fallback.opened.length >= 2, "falls back to replace nav.open when requestOpen declines");
  assert.equal(fallback.opened[1][1].replace, true);
  assert.match(fallback.opened[1][0].detail.target, /tab=reviews/);

  // Case 3: If the panel opened normally, restore does nothing.
  const clean = await runCase({ dropDetail: false, shownAfterFirst: true });
  assert.equal(clean.asked.length, 0);
  assert.equal(clean.opened.length, 1);

  // Case 4: If user navigated to another channel before settle, never pulls them back.
  const moved = await runCase({ dropDetail: true, moveAway: true });
  assert.equal(moved.asked.length, 0);
  assert.equal(moved.opened.length, 1);
});

test("the map screen Core had is gone for everyone: an old link says so, whatever the grant", async t => {
  const sim = harness(admin);
  let card, page, panel;
  const ctx = { ...sim.ctx, pages: { register(p) { page = p; } }, effect() {},
    panels: { register(p) { panel = p; } },
    react: { createElement: (type, props, ...children) => ({ type, props, children }),
      useRef: () => ({ current: null }), useMemo: fn => fn(), useCallback: fn => fn, useReducer: () => [0, () => {}],
      useEffect() {}, useSyncExternalStore: (_, read) => read() } };
  const scope = installWorkspace(ctx, { ...sim, lookup: () => null,
    call: async () => ({ businesses: [a, b] }), sections: { registerCard(c) { card = c; } } });
  t.after(scope.dispose);
  await tick();
  const row = () => {
    const rows = card.component({ Row: "row" }).children[0];
    return rows.type(rows.props).children.find(r => r.props.key === "money-map");
  };
  const screen = () => page.component({ route: { params: { tab: "money-map" } }, compact: true });
  assert.equal(page.route.validate({ tab: "money-map" }), true);
  assert.equal(row(), undefined);
  assert.equal(screen().props.title, "This view is unavailable.");
  const staffAccount = {
    kind: "staff",
    screens: {
      [a.businessId]: { views: [...STAFF_VIEWS, "money-map"], can: [...FULL_CAN, "money-map:view"] },
      [b.businessId]: { views: STAFF_VIEWS, can: FULL_CAN },
    },
  };
  sim.switchTo(a, staffAccount); await tick();
  assert.equal(row(), undefined, "Business Map is its own plugin");
  assert.equal(screen().props.title, "This view is unavailable.");
  // A server that still lists the screen brings nothing back.
  sim.switchTo(a, { kind: "staff", screens: { [a.businessId]: { views: ["jobs", "money-map"], can: ["money-map:edit"] } } }); await tick();
  assert.equal(row(), undefined);
  assert.equal(screen().props.title, "This view is unavailable.");
  sim.switchTo(a, { kind: "customer", screens: screensFor([a.businessId], [...CUSTOMER_VIEWS, "money-map"], [...FULL_CAN, "money-map:view", "money-map:edit"]) });
  await tick();
  assert.equal(row(), undefined);
  assert.equal(screen().props.title, "This view is unavailable.");
  const link = panel.component({ target: "https://app.black4.ai/buzz-workspace?tab=money-map&business=alpine" });
  assert.equal(link.type(link.props).props.title, "This view is unavailable.");
  sim.switchTo(b, staffAccount); await tick();
  assert.equal(row(), undefined);
  assert.equal(screen().props.title, "This view is unavailable.");
});

test("Team Agents and How it works open beside chat when Black 4 lists the screens itself", async t => {
  const sim = harness(admin);
  let page;
  const ctx = { ...sim.ctx, pages: { register(p) { if (p.id === "workspace") page = p; } }, effect() {}, panels: { register() {} },
    react: { createElement: (type, props, ...children) => ({ type, props, children }),
      useRef: () => ({ current: null }), useMemo: fn => fn(), useCallback: fn => fn, useReducer: () => [0, () => {}],
      useEffect() {}, useSyncExternalStore: (_, read) => read() } };
  const scope = installWorkspace(ctx, { ...sim, lookup: () => null, call: async () => ({ businesses: [a, b] }), sections: { registerCard() {} } });
  t.after(scope.dispose);
  await tick();
  const screen = (tab) => page.component({ route: { params: { tab, business: a.businessId } }, compact: true });
  // The exact list Platform Control sends: neither page is on it.
  const views = ["work", "context", "home", "jobs", "reviews", "reports", "tools", "data", "company", "team", "roadmap", "you"];
  for (const kind of ["staff", "customer"]) {
    sim.switchTo(a, { kind, businesses: [a], screens: { [a.businessId]: { views, can: [] } } }); await tick();
    for (const tab of ["agents", "guide"]) {
      assert.notEqual(screen(tab).props.title, "This view is unavailable.", `${kind} ${tab}`);
      assert.equal(screen(tab).props.params.tab, tab);
    }
    assert.equal(screen("money-map").props.title, "This view is unavailable.");
  }
  // Someone with no screens in this business still gets nothing.
  sim.switchTo(a, { kind: "customer", businesses: [a], screens: { [a.businessId]: { views: [], can: [] } } }); await tick();
  for (const tab of ["agents", "guide"]) assert.notEqual(screen(tab)?.props?.params?.tab, tab);
});

test("workspace links fit Buzz's small preview rail and keep their open and dismiss actions", async () => {
  const sim = harness();
  const previews = [], effects = [];
  const SmallCard = () => null, dismiss = async () => {};
  const title = "Campaign scorecard and revised targets for the rest of the quarter";
  const ctx = { ...sim.ctx, effect() {}, pages: { register() {} }, panels: { register() {} },
    conversation: { ui: { SmallCard }, registerLinkPreview(p) { previews.push(p); } },
    react: { createElement: (type, props, ...children) => ({ type, props, children }),
      useSyncExternalStore: (_, read) => read(), useState: value => [value, () => {}],
      useEffect: fn => effects.push(fn), useReducer: () => [0, () => {}] } };
  const scope = installWorkspace(ctx, { ...sim, lookup: () => null, sections: { registerCard() {} },
    call: async name => name === "list_businesses" ? { businesses: [a] }
      : name === "get_business_context" ? { documents: [{ id: "note", title, path: "internal/plan.md" }] } : {} });
  await tick();
  let opened = 0;
  const render = url => {
    let card = previews.find(p => p.matches(url)).component({ url, dismiss, open() { opened++; return true; } });
    while (card.type !== SmallCard && typeof card.type === "function") card = card.type(card.props);
    assert.equal(card.type, SmallCard);
    assert.equal(card.props.url, url);
    assert.equal(card.props.dismiss, dismiss);
    return card.props;
  };
  const base = "https://app.black4.ai/businesses/alpine";
  const doc = base + "/context?doc=note";
  assert.equal(render(doc).loading, true);
  const cleanups = effects.splice(0).map(fn => fn());
  await tick();
  const loaded = render(doc);
  assert.equal(loaded.title, title);
  assert.equal(loaded.caption, "Staff only · alpine · Internal");
  assert.equal(loaded.loading, false);
  assert.equal(loaded.open(), true);
  await loaded.action.props.onClick();
  assert.equal(opened, 2);
  for (const url of [base + "?zoom=jobs&item=job%3Aone", base + "?zoom=work&item=goal%3Agoals%2Fone.md",
    base + "/roadmap", base + "/roadmap?item=card-42",
    "https://app.black4.ai/context?mode=new", "https://app.black4.ai/businesses/other/context?doc=note"]) {
    assert.ok(render(url).caption);
  }
  const roadmapCard = render(base + "/roadmap?item=card-42");
  assert.equal(roadmapCard.title, "Jobs");
  assert.equal(roadmapCard.caption, "Open in the Black 4 panel");
  assert.equal(roadmapCard.loading, false);
  assert.equal(roadmapCard.action.children[0], "Open");
  for (const cleanup of cleanups) cleanup?.();
  scope.dispose();
});

test("job threads use centered history visits and prefer a verified shared channel over a different business relay", async () => {
  const sim = harness(staff), origin = "https://black4.communities.buzz.xyz";
  sim.switchTo({ buzzCommunity: { communityId: origin } });
  const scope = workspaceSession(sim);
  await tick();
  scope.choose(scope.snapshot(), b);
  const s = scope.snapshot(), viewer = "f".repeat(64), root = "a".repeat(64);
  const channel = { channelType: "stream", name: "design", viewerMembership: { pubkey: viewer, joined: true } };
  const relay = { viewer, origin, session: { channels: { get: id => id === "design" ? channel : null } } };
  const client = { viewer, memberships: [] };
  const ctx = { relay: { snapshot: () => relay }, reflect: { get: () => ({ snapshot: () => client }) } };
  const job = { kind: "page", pageId: "workspace", route: { params: { job: "job1" } } };
  const history = [job];
  let index = 0;
  const nav = { open(t, options) {
    assert.ok(!options?.replace);
    history[++index] = t;
    return { status: "opened" };
  }, snapshot: () => ({ entry: { target: history[index] } }) };
  const threads = workspaceThreadNavigation(ctx, nav, scope, s);
  const request = { jobThread: true, channelId: "design", messageId: root };
  assert.equal(threads.localJobChannel("design")?.name, "design");
  assert.deepEqual(await threads.openChannelBesidePanel(request), { ok: true });
  for (let i = 0; i < 3; i++) {
    assert.equal(history[--index], job);
    assert.deepEqual(history[++index], { version: 1, kind: "conversation", channelId: "design", inline: root, scope: { viewer, communityOrigin: origin } });
  }
  index = 0;
  channel.viewerMembership.pubkey = "someone-else";
  assert.equal((await threads.openChannelBesidePanel(request)).ok, false);
  assert.equal(index, 0, "no visit to an inaccessible community");
  client.memberships.push({ id: b.buzzCommunity.communityId });
  assert.equal((await threads.openChannelBesidePanel({ ...request, channelId: "remote" })).ok, true);
  assert.equal(history[index].scope.communityOrigin, "https://brook.example.test");
  assert.equal(history[index].detail, undefined);
  scope.dispose();
});

test("retired Roadmap links, saved pins, and board routes land cleanly in Jobs without calling Roadmap tools", async () => {
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/businesses/b1/roadmap"), { tab: "jobs", business: "b1", view: "list" });
  assert.deepEqual(workspaceChatTarget("https://app.black4.ai/businesses/b1/roadmap?item=card-42"), { tab: "jobs", business: "b1", view: "list" });
  assert.equal(workspaceChatTarget("https://app.black4.ai/businesses/b1/roadmap?evil=1"), null);

  const sim = harness();
  const pages = new Map();
  let panel;
  const ctx = {
    ...sim.ctx,
    react: { createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }), useSyncExternalStore: (_, read) => read() },
    pages: { register: p => { pages.set(p.id, p); }, snapshot: () => [...pages.values()] },
    panels: { register: p => { panel = p; } },
    effect() {},
  };
  const scope = installWorkspace(ctx, { ...sim, call: async () => ({ businesses: [a] }), sections: { registerCard() {} }, lookup: () => null });
  await tick();
  assert.equal(panel.matches("https://app.black4.ai/roadmap"), true);
  assert.equal(panel.matches("https://app.black4.ai/businesses/b1/roadmap"), true);
  assert.equal(panel.matches("https://app.black4.ai/buzz-workspace?tab=roadmap"), true);
  const board = pages.get("board");
  assert.ok(board, "compatibility board page stays registered for old Buzz bookmarks");
  assert.equal(board.primary, false);
  const rendered = JSON.stringify(board.component());
  assert.match(rendered, /Roadmap has retired/);
  assert.match(rendered, /Open Jobs/);
  scope.dispose();
});
