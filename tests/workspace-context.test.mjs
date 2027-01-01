import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installWorkspace, workspaceCall } from "../plugins/black4/plugin.js";

const { contextScreens, contextStore, contextRevisionByline, contextDocAuthor, contextFormatAge } = new Function(
  ["kit/buzz-ui.js", "src/workspace/home-model.js", "src/workspace/home-data.js", "src/workspace/context-model.js", "src/workspace/context-data.js", "src/workspace/context-ui.js"]
    .map(path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat("return { contextScreens, contextStore, contextRevisionByline, contextDocAuthor, contextFormatAge };").join("\n")
)();
const business = { businessId: "alpine", name: "Alpine Bakery", buzzCommunity: { communityId: "wss://alpine.example.test" } };
const h = (type, props, ...children) => ({ type, props: props ?? {}, children });
function find(node, label) {
  if (!node || typeof node !== "object") return;
  if (node.props?.label === label || node.children?.includes(label)) return node.props;
  for (const child of node.children ?? []) {
    const found = find(child, label);
    if (found) return found;
  }
}

test("an old Add to Context link opens the selected workspace's Context list, never an editor, and reads or writes no document", async () => {
  let panel, card, instruction, opened = 0;
  const calls = [];
  const account = { kind: "staff", screens: { [business.businessId]: { views: ["context", "jobs", "reviews"], can: ["business:manage", "context:edit"] } } };
  const ctx = {
    react: { createElement: h, useSyncExternalStore: (_, read) => read() },
    agents: { addInstructions: item => { instruction = item; } },
    conversation: { registerLinkPreview: item => { card = item; } },
    panels: { register: item => { panel = item; } }, pages: { register() {} },
    relay: { snapshot: () => ({ origin: business.buzzCommunity.communityId }) }, effect() {},
  };
  const session = installWorkspace(ctx, {
    sections: { registerCard() {} }, account: () => account, listen: () => () => {},
    call: async name => { calls.push(name); return { businesses: [business] }; },
  });
  await new Promise(resolve => setImmediate(resolve));
  const url = "https://app.black4.ai/context?mode=new";
  assert.ok(!instruction.text.includes(url), "agents stop posting it");
  assert.ok(card.matches(url) && panel.matches(url));
  for (const other of [url + "&business=other", url + "&path=internal/x.md", url.replace("app.black4.ai","other.example")]) {
    assert.ok(!card.matches(other) && !panel.matches(other));
  }
  const row = card.component({ open: () => opened++ }).children[0];
  assert.equal(row.props.title, "Alpine Bakery Context");
  assert.equal(row.props.openLabel, "Open");
  row.props.onOpen();
  assert.equal(opened, 1);
  assert.deepEqual(panel.component({ target: url }).props.navigation.target.route.params, { tab: "context" });
  assert.deepEqual(calls, ["list_businesses"]);
  session.dispose();
});

for (const staff of [true, false]) for (const upload of [true, false]) {
  test("Context create carries complete metadata and preserves the destination · " +
    (staff ? "staff" : "customer") + (upload ? " file" : " text"), async () => {
    const requests = [];
    const call = workspaceCall({ valid: () => true }, { current: business, staff, account: { name: "Pat" } },
      async (name, args) => {
        if (name !== "save_context_document") return {};
        requests.push(args);
        return { ...args, id: "doc-1", revision: 1 };
      });
    const store = contextStore(call);
    const props = { businessId: "alpine", initial: { upload, group: "Operations & rules" } };
    const state = [];
    let index;
    const react = { createElement: h, useEffect() {}, useState(init) {
      const i = index++;
      if (!(i in state)) state[i] = init;
      return [state[i], value => state[i] = value];
    } };
    const { ContextDocEditor } = contextScreens(react, store, { staff, businessName: business.name });
    const draw = () => { index = 0; return ContextDocEditor(props); };
    const action = () => find(draw().props.footer, upload ? "Upload document" : "Create document");
    assert.ok(draw().props.header.props.hideTrailing);
    assert.ok(action().disabled);
    if (upload) {
      find(draw(), "Context summary").onChange("Handling rules");
      await find(draw(), "Drop a file or click to browse").onPick(new File(["One."], "Policy.txt", { type: "text/plain" }));
    } else {
      find(draw(), "Title").onChange("Policy");
      find(draw(), "Document content").onChange("One.");
    }
    assert.equal(action().disabled, false);
    await action().onClick();
    assert.equal(requests.length, 1);
    const input = requests[0];
    assert.equal(input.requestedBy, staff ? "Pat · Black 4" : "Pat · Business team");
    assert.equal(input.path, "operations/policy.md");
    assert.deepEqual(input.contextMetadata, { version: 1, groups: ["Operations & rules"], links: [] });
    assert.equal(input.audience, staff ? "customer" : undefined);
    if (upload) {
      assert.equal(input.description, "Handling rules");
      assert.ok(!("body" in input), "a supplied body skips file extraction");
    }
    assert.equal(upload ? atob(input.file.contentBase64) : input.body, "One.");
    assert.equal(store.businessState("alpine").documents[0].path, input.path);
    // An edit must preserve the existing links on the server.
    await store.saveDocument({ businessId: "alpine", path: input.path, body: "Two.", note: "Change policy", expectedRevision: 1 });
    assert.ok(!("contextMetadata" in requests[1]));
  });
}

test("Buzz manual edits show the person even when MCP classifies them as agent activity", () => {
  const manual = { revision: 9, path: "profile.md", changeSource: "agent", agent: "Black 4 in Buzz",
    model: "Manual edit (no AI)", requestedBy: "Alex Gray", changedBy: "black4-mcp:private@example.test|token" };
  const doc = { path: manual.path, revision: 9 };
  assert.deepEqual(contextRevisionByline(manual), { actor: "Alex Gray", badge: "Manual edit", detail: "" });
  assert.equal(contextDocAuthor(doc, { revisions: [manual] }), "Alex Gray");
  for (const bad of [{ revision: 8 }, { path: "other.md" }]) {
    assert.equal(contextDocAuthor(doc, { revisions: [{ ...manual, ...bad }] }), "");
  }
  for (const requestedBy of [null, "alex@example.test", manual.changedBy]) {
    assert.equal(contextRevisionByline({ ...manual, requestedBy }).actor, "Signed-in Buzz user");
  }
  const agent = contextRevisionByline({ ...manual, agent: "Research", model: "Review model" });
  assert.equal(agent.badge, "Agent");
  assert.equal(agent.actor, "Research");
  assert.match(agent.detail, /asked by Alex Gray/);
  // A save Black 4 recorded as the person's own carries no agent: their name, or the address they sign in with.
  const own = { ...manual, changeSource: "staff", agent: null, model: null, requestedBy: null };
  assert.deepEqual(contextRevisionByline({ ...own, changedBy: "alex@example.test" }), { actor: "alex@example.test", badge: "Staff", detail: "" });
  assert.deepEqual(contextRevisionByline({ ...own, changedBy: "Alex Gray", changeSource: "customer" }), { actor: "Alex Gray", badge: "Customer", detail: "" });
  assert.equal(contextRevisionByline(own).actor, "Black 4 staff", "a raw sign-in reference is never shown");
  assert.equal(contextRevisionByline({ changeSource: "sync" }).badge, "Synced");
  assert.equal(contextRevisionByline({ changeSource: "import", changedBy: manual.changedBy }).actor, "Import");
});

test("a delayed author lookup cannot replace a newer edit or cross business boundaries", async () => {
  const requests = [];
  const store = contextStore(() => new Promise(resolve => requests.push(resolve)));
  const load = revision => store.loadHistory("alpine", "profile.md", { revision });
  const early = load(8), current = load(9), same = load(9);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(requests.length, 2);
  requests[1]({ revision: 9, revisions: [{ revision: 9, changedBy: "Sam" }] });
  await Promise.all([current, same]);
  requests[0]({ revision: 8, revisions: [{ revision: 8, changedBy: "Jules" }] });
  await early;
  assert.equal((await load(9)).revision, 9);
  assert.equal(store.historyState("alpine","profile.md").data.revisions[0].changedBy, "Sam");
  assert.equal(store.historyState("brook","profile.md"), null);
});

test("chat links open a specific business item, with a switch before another business can load", async () => {
  const origin = business.buzzCommunity.communityId;
  const account = {
    kind: "customer",
    businesses: [business],
    screens: { [business.businessId]: { views: ["context", "home", "jobs", "reviews", "reports", "you"], can: ["business:view", "context:edit"] } },
  };
  const cards = [], chips = [], calls = [];
  let panel, instruction;
  const ctx = {
    react: { createElement: h, useSyncExternalStore: (_, read) => read() },
    agents: { addInstructions: item => { instruction = item.text; } },
    conversation: { registerLinkPreview: item => cards.push(item), registerLink: item => chips.push(item) },
    panels: { register: item => { panel = item; } }, pages: { register() {} },
    relay: { snapshot: () => ({ origin }) }, effect() {},
  };
  const scope = installWorkspace(ctx, {
    sections: { registerCard() {} }, account: () => account, listen: () => () => {},
    call: async name => { calls.push(name); return { businesses: [business] }; },
  });
  await new Promise(resolve => setImmediate(resolve));
  const base = "https://app.black4.ai/businesses/alpine";
  for (const [suffix, expected] of [
    ["/context", { tab: "context" }],
    ["/context?doc=ctx-a", { tab: "context", doc: "ctx-a" }],
    ["/context?doc=context%2Fpolicy.md", { tab: "context", doc: "context/policy.md" }],
    ["?zoom=work&item=goal%3Agoals%2Fsales.md", { tab: "home", goal: "goals/sales.md" }],
    ["?item=job:abc&zoom=jobs", { tab: "jobs", job: "abc" }],
    ["/skills", { tab: "jobs", view: "skills" }],
    ["/context/brand", { tab: "context", section: "brand" }],
    ["/context/brand/colors", { tab: "context", section: "brand" }],
  ]) {
    const url = base + suffix;
    assert.equal(cards.filter(c => c.matches(url)).length, 1);
    assert.equal(chips.filter(c => c.matches(url)).length, 1);
    assert.ok(panel.matches(url));
    assert.deepEqual(panel.component({ target: url }).props.navigation.target.route.params, { ...expected, business: "alpine" });
  }
  for (const suffix of ["/context?doc=x&doc=y", "/context?doc=x&mode=new", "/context?doc=", "/context/brand?doc=x",
      "?zoom=jobs&item=goal:x", "?zoom=work&item=goal:", "?zoom=jobs&item=job:x&business=other",
      "/context?doc=%00", "/context?doc=x#save", "/context?doc=%FF", "/skills?evil=1"]) {
    assert.ok(!panel.matches(base + suffix) && !cards.some(c => c.matches(base + suffix)), suffix);
  }
  const other = "https://app.black4.ai/businesses/other/context?doc=ctx-secret";
  for (const invalid of [other.replace("app.", "spoof."),other.replace("app.", "user@app."),other.replace("other","%2F")]) {
    assert.ok(!panel.matches(invalid));
  }
  const element = panel.component({ target: other });
  assert.match(element.type(element.props).props.title, /available in this community/);
  const preview = cards.find(c => c.matches(other)).component({ url: other });
  assert.equal(preview.children[0].props.title, "Context");
  assert.equal(preview.children[0].props.openLabel, "Open");
  assert.deepEqual(calls, ["list_businesses"]);
  // Desktop plugin instructions cover only desktop-only composer/list links;
  // shared saved-URL and reporting rules live in Black 4 MCP (ADR-023).
  assert.match(instruction, /attach the file in this chat/);
  assert.ok(!instruction.includes("mode=new"));
  assert.ok(instruction.includes("progress update"));
  for (const moved of ["context?doc=", "goal%3A{path}", "job%3A{job.id}", "job update, run summary"]) {
    assert.ok(!instruction.includes(moved), `shared MCP rule should not be duplicated in desktop plugin: ${moved}`);
  }
  scope.dispose();
});

function contextPanelFixture(store, helpers = {}) {
  const state = [];
  let index;
  const react = {
    createElement: h, useEffect() {}, useSyncExternalStore: (_, read) => read(),
    useState(init) {
      const i = index++;
      if (!(i in state)) state[i] = init;
      return [state[i], v => { state[i] = typeof v === "function" ? v(state[i]) : v; }];
    },
    useRef(value) { return react.useState({ current: value })[0]; },
    useReducer(fn, value) { const [v, set] = react.useState(value); return [v, arg => set(fn(v, arg))]; },
  };
  const screens = contextScreens(react, store, helpers);
  return (screen, props = {}) => {
    index = 0;
    return screens[screen]({ compact: true, embedded: true, businessId: "alpine", ...props });
  };
}

function elementIn(node, matches) {
  if (!node || typeof node !== "object") return;
  if (matches(node)) return node;
  for (const child of node.children ?? []) {
    const result = elementIn(child, matches);
    if (result) return result;
  }
}

test("Context reader keeps the document first and opens History and Links from the menu", () => {
  const doc = { title: "Policy", path: "policy.md", revision: 5, body: "**Bring a receipt.**", audience: "customer" };
  const Markdown = () => {};
  const render = contextPanelFixture({
    docState: () => ({ doc }), businessState: () => ({}), historyState: () => null,
  }, { Markdown });
  const draw = () => render("ContextDocView", { path: doc.path, onBack() {} });
  const header = () => draw().props.header.props;
  assert.equal(header().navigation.props.label, "All documents");
  assert.equal(find(header().actions, "Edit").variant, "outline");
  assert.equal(elementIn(draw(), node => node.type?.name === "Tabs"), undefined);
  const properties = () => elementIn(draw(), n => n.props?.properties).props.properties;
  assert.equal(find(properties(), "Staff only"), undefined);
  const body = elementIn(draw(), node => node.type?.name === "ContextMarkdown");
  const rendered = body.type(body.props);
  assert.equal(rendered.type, Markdown);
  assert.equal(rendered.props.content, doc.body);
  for (const label of ["History", "Links"]) {
    find(header().actions, "Document actions").items.find(i => i.label === label).onSelect();
    assert.equal(header().title, label);
    assert.equal(header().navigation.props.label, "Document");
    header().navigation.props.onClick();
  }
  doc.audience = "internal";
  assert.ok(find(properties(), "Staff only"));
});

test("History opens what a document said before, and says agents use the newest version", () => {
  const doc = { title: "Policy", path: "policy.md", revision: 5, body: "Now.", audience: "customer" };
  const rows = [5, 2].map(revision => ({ revision, path: doc.path, title: "Policy", changeSource: "staff", changedBy: "Alex Gray", changeNote: "Shorter", changedAt: "2026-12-01T00:00:00Z", bodyBytes: 40 }));
  const opened = {}, loads = [];
  const render = contextPanelFixture({
    docState: () => ({ doc }), businessState: () => ({}), historyState: () => ({ data: { revision: 5, revisions: rows } }),
    versionState: (business, path, revision) => opened[`${business}|${path}|${revision}`],
    loadVersion: async (...args) => { loads.push(args); },
  }, { Markdown() {} });
  const draw = () => render("ContextDocView", { path: doc.path, onBack() {} });
  const header = () => draw().props.header.props;
  const history = () => find(header().actions, "Document actions").items.find(i => i.label === "History").onSelect();
  const row = version => elementIn(draw(), n => n.props?.onOpen && String(n.props.title).includes(`v${version}`)).props;
  history();
  assert.deepEqual([row(5).meta, /Shorter/.test(row(2).subtitle)], ["Now", true]);
  row(5).onOpen();
  assert.equal(header().title, undefined, "the newest version is the document itself");
  history(); row(2).onOpen();
  assert.equal(header().title, "Version 2");
  assert.equal(elementIn(draw(), n => n.type?.name === "ContextMarkdown"), undefined, "nothing is shown as that version before it is read");
  opened["alpine|policy.md|2"] = { error: "Couldn't load." };
  elementIn(draw(), n => n.props?.retry).props.retry();
  assert.deepEqual(loads, [["alpine", "policy.md", 2]]);
  opened["alpine|policy.md|2"] = { data: { ...rows[1], body: "# Policy\nBefore." } };
  assert.equal(elementIn(draw(), n => n.type?.name === "ContextMarkdown").props.content.trim(), "Before.");
  assert.equal(JSON.stringify(draw()).match(/"Policy"/g).length, 1, "the name is said once");
  const properties = elementIn(draw(), n => n.props?.properties).props.properties;
  assert.match(JSON.stringify(properties), /Alex Gray.*Shorter.*Your agents use the newest version/);
  opened["alpine|policy.md|2"] = { data: { ...rows[1], body: "" } };
  assert.ok(find(draw(), "No text in this version") || elementIn(draw(), n => n.props?.title === "No text in this version"));
  header().navigation.props.onClick();
  assert.equal(header().title, "History");
  header().navigation.props.onClick();
  assert.equal(header().title, undefined);
});

test("one version is asked for by number and kept, a failure can be tried again, and only that version counts", async () => {
  const calls = [], answers = [new Error("gone"), { revisions: [{ revision: 3, body: "Three" }] }, { revisions: [{ revision: 2, body: "Two" }] }];
  const store = contextStore(async (name, args) => { calls.push([name, args]); const answer = answers.shift(); if (answer instanceof Error) throw answer; return answer; });
  await assert.rejects(store.loadVersion("alpine", "Policy.md", 2));
  assert.ok(store.versionState("alpine", "policy.md", 2).error);
  await assert.rejects(store.loadVersion("alpine", "policy.md", 2), "an answer without that version is never shown as it");
  assert.equal((await store.loadVersion("alpine", "policy.md", 2)).body, "Two");
  assert.equal((await store.loadVersion("alpine", "policy.md", 2)).body, "Two");
  assert.deepEqual(calls.at(-1), ["get_context_history", { businessId: "alpine", path: "policy.md", revision: 2 }]);
  assert.equal(calls.length, 3, "a version never changes, so it is read once");
  assert.equal(store.versionState("brook", "policy.md", 2), null);
});

test("Context offers New document when editable, keeps Refresh in the list menu and ignores a late answer after search changes", async () => {
  const calls = [];
  let finish;
  const render = contextPanelFixture({
    businesses: [business], businessState: () => ({ documents: [] }),
    loadBusiness: async id => calls.push(["refresh", id]),
    recall(id, q) { calls.push([id, q]); return new Promise(resolve => { finish = resolve; }); },
  });
  const draw = () => render("ContextWorkspace");
  const header = () => elementIn(draw(), n => n.props?.glyph === "bulb" || n.props?.navigation).props;
  const menu = find(header().actions, "Context actions").items;
  assert.equal(header().glyph, "bulb");
  assert.ok(find(header().actions, "New document"));
  assert.equal(menu.find((i) => i.label === "Upload"), undefined);
  const search = q => find(draw(), "Search documents").onChange(q);
  const ask = () => elementIn(draw(), n => n.props?.title?.startsWith?.("Ask about"));
  assert.equal(ask(), undefined);
  search("returns");
  assert.deepEqual(calls, []);
  const pending = ask().props.onOpen();
  assert.deepEqual(calls, [["alpine", "returns"]]);
  assert.equal(header().navigation.props.label, "Search results");
  search("hours");
  finish({ memory: { evidence: "Yesterday's answer" } });
  await pending;
  assert.equal(ask().props.title, "Ask about “hours”");
  assert.equal(find(draw(), "Yesterday's answer"), undefined);
  menu.find(i => i.label === "Refresh").onSelect();
  assert.deepEqual(calls.at(-1), ["refresh", "alpine"]);
});

test("a page too narrow for the list and a document gives the document a way back; Context stays in Buzz", () => {
  const doc = { title: "Policy", path: "policy.md", revision: 5, body: "Now.", audience: "customer" }, went = [];
  const render = contextPanelFixture({ businesses: [business], businessState: () => ({ documents: [doc] }), docState: () => ({ doc }), historyState: () => null });
  const draw = () => render("ContextWorkspace", { compact: false, initialPath: doc.path, openExternal() {}, openTab: (...to) => went.push(to) });
  const split = () => elementIn(draw(), n => typeof n.props?.detail === "function").props;
  assert.equal(split().detail(false).props.onBack, null, "the list is beside it");
  split().detail(true).props.onBack();
  assert.equal(split().showing, false);
  const header = elementIn(draw(), n => n.props?.glyph === "bulb");
  const menu = find(header.props.actions, "Context actions");
  const items = menu.items;
  assert.ok(!items.some(i => / on web|in Black 4/.test(i.label)));
  items.find(i => i.label === "Brand Kit").onSelect();
  assert.deepEqual(went, [["company", { businessId: "alpine", params: { section: "brand" } }]]);
});

test("only somebody who may connect a folder is offered it in the Context menu", () => {
  const labels = (connect) => {
    const render = contextPanelFixture({ businesses: [business], businessState: () => ({ documents: [] }) },
      { sourcePermissions: { view: true, connect } });
    const header = elementIn(render("ContextWorkspace", { openExternal() {} }), n => n.props?.glyph === "bulb");
    return find(header.props.actions, "Context actions").items.map((i) => i.label);
  };
  assert.ok(labels(true).includes("Connect a folder"));
  assert.ok(!labels(false).includes("Connect a folder"));
  assert.ok(labels(false).includes("Refresh"));
});

test("Context uses whole words for minutes, hours and days on both list and reader", () => {
  const now = Date.parse("2026-12-14T12:00:00Z");
  for (const [minutes, expected] of [
    [0, "just now"], [1, "1 minute ago"], [15, "15 minutes ago"], [60, "1 hour ago"],
    [180, "3 hours ago"], [24 * 60, "1 day ago"], [30 * 60, "1 day ago"], [48 * 60, "2 days ago"],
  ]) {
    const then = now - minutes * 60_000;
    assert.equal(contextFormatAge(then, now), expected);
    assert.equal(contextFormatAge(new Date(then).toISOString(), now), expected);
  }
  assert.equal(contextFormatAge(null, now), "—");
});

test("visible cards share an authorized index read without switching or loading details", async t => {
  const next = { ...business, businessId: "brook", name: "Brook Market" };
  const account = {
    kind: "customer",
    businesses: [business, next],
    screens: {
      [business.businessId]: { views: ["context", "home", "jobs", "reviews", "reports", "you"], can: ["business:view", "context:edit"] },
      [next.businessId]: { views: ["context", "home", "jobs", "reviews", "reports", "you"], can: ["business:view", "context:edit"] },
    },
  };
  const calls = [], cards = [], effects = [], watched = [];
  const tick = () => new Promise(resolve => setImmediate(resolve));
  let viewer = "one", finish;
  const original = globalThis.IntersectionObserver;
  t.after(() => {
    if (original) globalThis.IntersectionObserver = original;
    else delete globalThis.IntersectionObserver;
  });
  globalThis.IntersectionObserver = class {
    constructor(fn) { this.notify = fn; }
    observe() { watched.push(this); }
    disconnect() {}
  };
  const ctx = {
    react: { createElement: h, useSyncExternalStore: (_, read) => read(), useRef: () => ({ current: {} }),
      useReducer: () => [0, () => {}], useEffect: fn => effects.push(fn) },
    conversation: { registerLinkPreview: card => cards.push(card) },
    panels: { register() {} }, pages: { register() {} }, effect() {},
    relay: { snapshot: () => ({ origin: business.buzzCommunity.communityId, viewer }) },
  };
  const scope = installWorkspace(ctx, {
    sections: { registerCard() {} }, account: () => account, listen: () => () => {},
    call: async (name, args) => {
      if (name === "list_businesses") return { businesses: [business, next] };
      calls.push([name, args]);
      if (name === "get_goals_and_jobs") return { businessId: "brook", goals: [
        { path: "goals/g.md", title: "Raise sales", jobs: [{ id: "j", name: "Daily sales" },
          { id: "wrong", businessId: "alpine", name: "Wrong business" }] },
      ] };
      return new Promise(resolve => { finish = resolve; });
    },
  });
  t.after(scope.dispose);
  await tick();
  scope.choose(scope.snapshot(), business);
  const selected = scope.snapshot();
  const title = suffix => {
    const url = "https://app.black4.ai/businesses/" + suffix;
    const preview = cards.find(c => c.matches(url)).component({ url });
    const node = preview.children[0].props.title;
    return typeof node === "string" ? node : node.type(node.props).children[0];
  };
  const job = "brook?zoom=jobs&item=job%3Aj", goal = "brook?zoom=work&item=goal%3Agoals%2Fg.md";
  const doc = "brook/context?doc=d";
  assert.equal(title("outside?zoom=jobs&item=job%3Aj"), "Job");
  assert.equal(effects.length, 0);
  for (const key of [job, goal, "brook?zoom=jobs&item=job%3Awrong", doc, "brook/context?doc=private"]) title(key);
  for (const run of effects.splice(0)) run();
  watched.forEach(w => w.notify([{ isIntersecting: false }]));
  assert.deepEqual(calls, []);
  watched.forEach(w => w.notify([{ isIntersecting: true }]));
  finish({ businessId: "brook", context: { state: "read", documents: [
    { id: "d", path: "business/policy.md", title: "Policy" },
    { id: "private", path: "internal/secret.md", title: "Private" },
  ] } });
  await tick();
  assert.deepEqual(calls, [["get_goals_and_jobs", { businessId: "brook" }],
    ["get_business_context", { businessId: "brook", bodies: false }]]);
  assert.equal(title(job), "Daily sales");
  assert.equal(title(goal), "Raise sales");
  assert.equal(title(doc), "Policy");
  assert.equal(title("brook/context?doc=private"), "Context");
  assert.equal(title("brook?zoom=jobs&item=job%3Awrong"), "Job");
  assert.equal(scope.snapshot(), selected);
  effects.length = 0;
  title("brook/context?doc=late");
  effects.pop()();
  watched.at(-1).notify([{ isIntersecting: true }]);
  viewer = "two";
  finish({ businessId: "brook", documents: [{ id: "late", title: "Old viewer" }] });
  await tick();
  assert.equal(title(job), "Job");
  viewer = "one";
  assert.equal(title("brook/context?doc=late"), "Context");
});

test("a quiet Context refresh keeps the list on screen, says nothing on a passing failure, and shows what's new", async () => {
  let answer = { data: { business: { businessId: "alpine" }, documents: [{ id: "d1", path: "profile.md", revision: 1 }] } };
  const store = contextStore(async () => { throw new Error("offline"); }, {
    sync: async () => { if (answer instanceof Error) throw answer; return answer; },
    changes: async (businessId, area) => `${businessId}:${area}`,
  });
  assert.equal(await store.changed("alpine"), "alpine:context");
  await store.loadBusiness("alpine", { force: true });
  let drawn = 0;
  store.subscribe(() => { drawn += 1; assert.equal(store.businessState("alpine").loading, false, "never goes back to loading"); });
  answer = { data: answer.data, notModified: true };
  await store.loadBusiness("alpine", { force: true, quiet: true });
  answer = Object.assign(new Error("Can't reach Black 4."), { code: "offline" });
  await store.loadBusiness("alpine", { force: true, quiet: true }).catch(() => {});
  assert.equal(drawn, 0);
  assert.equal(store.businessState("alpine").error, null);
  assert.equal(store.businessState("alpine").documents.length, 1);
  answer = { data: { documents: [{ id: "d1", path: "profile.md", revision: 2 }, { id: "d2", path: "goals/more.md", revision: 1 }] } };
  await store.loadBusiness("alpine", { force: true, quiet: true });
  assert.equal(drawn, 1);
  assert.deepEqual(store.businessState("alpine").documents.map((doc) => doc.revision), [2, 1]);
});
