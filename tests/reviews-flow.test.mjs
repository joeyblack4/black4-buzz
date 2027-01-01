// Reviews end to end: the plugin as Buzz starts it, over fake AuthKit and a
// fake Black 4 MCP that serves the review card's tokens, previews, conflicts
// and answers that never come. A decision reaches decide_review_item only
// after a person's click and its Undo window, once, with its own token.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeAuthKit, fakeMcp, fakeReviews, https, freshPlugin, settle } from "./fakes.mjs";

const LINK = "https://app.black4.ai/r/rv_bakery?v=1&item=hero"; // no business: as agents post them
const PRESENTED_LINK = `${LINK}&card=1`;

async function app(t, options = {}) {
  const { apply, signInStore } = await freshPlugin();
  const reviews = fakeReviews(options.reviews);
  // `queue`: changes what review_queue answers (approved work still open, say).
  if (options.queue) { const answer = reviews.queue; reviews.queue = (args) => options.queue(answer(args), args); }
  const authkit = fakeAuthKit();
  const mcp = fakeMcp(authkit, { answer: reviews.answer((message) => message.params?.name === "whoami"
    ? { result: { content: [{ type: "text", text: '{"kind":"staff","email":"operator@example.test"}' }] } }
    : options.tool?.(message) ?? { result: {} }) });
  const net = https({ authkit, mcp });
  await signInStore.save(authkit.issue().refresh_token);
  const registered = {};
  const tools = new Map();
  const cleanups = [];
  const effects = [];
  const h = (type, props, ...children) => { const kids = children.flat(); return { type, props: { ...(props ?? {}), children: kids }, children: kids }; };
  // Effects run as each render happens; their cleanups at the end.
  const hookStore = new Map();
  let activeSlot = null;
  let hookIndex = 0;
  const React = {
    createElement: h, Fragment: "fragment", Component: class { constructor(props) { this.props = props; } },
    useState: (v) => {
      if (!options.stateful || !activeSlot) return [typeof v === "function" ? v() : v, () => {}];
      const slot = activeSlot;
      const idx = hookIndex++;
      if (!slot.has(idx)) slot.set(idx, typeof v === "function" ? v() : v);
      return [slot.get(idx), (next) => { slot.set(idx, typeof next === "function" ? next(slot.get(idx)) : next); }];
    },
    useRef: (v) => {
      if (!options.stateful || !activeSlot) return { current: v };
      const idx = hookIndex++;
      if (!activeSlot.has(idx)) activeSlot.set(idx, { current: v });
      return activeSlot.get(idx);
    },
    useId: () => "id",
    useLayoutEffect: () => {},
    useEffect: (fn, deps) => {
      if (options.stateful && activeSlot) {
        const idx = hookIndex++;
        const prev = activeSlot.get(idx);
        const same = prev && Array.isArray(deps) && Array.isArray(prev.deps)
          && deps.length === prev.deps.length && deps.every((d, i) => Object.is(d, prev.deps[i]));
        if (same) return;
        if (typeof prev?.off === "function") prev.off();
        const off = fn();
        activeSlot.set(idx, { deps, off });
        if (typeof off === "function") effects.push(off);
        return;
      }
      const off = fn();
      if (typeof off === "function") effects.push(off);
    },
  };
  apply({
    react: React,
    agents: { snapshot: () => ({ running: [] }), addTool: (tool) => { tools.set(tool.name, tool); return () => tools.delete(tool.name); }, register() {}, ...(options.agents ?? {}) },
    settingsCards: { register() {} }, pages: { register: (value) => { if (value.id === "reviews") registered.page = value; if (value.id === "reports") registered.reportsPage = value; } }, panels: { register: (value) => { registered.panel = value; } },
    conversation: {
      registerLink: (value) => { if (value.id === "review-link") registered.link = value; },
      registerLinkPreview: (value) => { registered[value.id] = value; },
      ...(options.legacyConversation ? {} : { registerAccessory: (value) => { if (value.id === "review-decisions") registered.accessory = value; } }),
    },
    browser: options.browser ?? { available: false },
    ...(options.navigation || options.sidebarSections || options.shortcuts ? {
      reflect: {
        get: (name) => (name === "shortcuts" ? options.shortcuts : name === "navigation" ? options.navigation : name === "sidebarSections" ? options.sidebarSections : undefined),
      },
    } : {}),
    ...(options.relay ? { relay: options.relay } : {}),
    effect: (fn) => { const off = fn(); if (off) cleanups.push(off); },
    host: { request: (input, ...rest) => options.http?.(input, reviews) ?? net.request(input, ...rest) },
  });
  // Real timers back first, so stopping the plugin clears its real poll.
  t.after(() => { t.mock.timers.reset(); for (const off of effects.splice(0)) { try { off(); } catch {} } for (const off of cleanups.reverse()) off(); });
  await settle();
  const expand = (node, path = "root") => {
    if (!node || typeof node !== "object") return node;
    if (typeof node.type === "function" && node.type.prototype?.render) { const instance = new node.type(node.props); instance.state ??= {}; return expand(instance.render(), `${path}/C`); }
    if (typeof node.type === "function") {
      const key = `${path}/${node.type.name || "fn"}:${node.props?.key ?? ""}`;
      if (!hookStore.has(key)) hookStore.set(key, new Map());
      const prevSlot = activeSlot;
      const prevIdx = hookIndex;
      activeSlot = hookStore.get(key);
      hookIndex = 0;
      let rendered;
      try { rendered = node.type(node.props); } finally { activeSlot = prevSlot; hookIndex = prevIdx; }
      return expand(rendered, key);
    }
    return { ...node, children: (node.children ?? []).map((child, idx) => expand(child, `${path}/${idx}`)) };
  };
  const find = (node, test) => {
    if (!node || typeof node !== "object") return null;
    if (test(node)) return node;
    for (const child of node.children ?? []) { const found = find(child, test); if (found) return found; }
    return null;
  };
  const all = (node, test, out = []) => {
    if (!node || typeof node !== "object") return out;
    if (test(node)) out.push(node);
    for (const child of node.children ?? []) all(child, test, out);
    return out;
  };
  const text = (node) => typeof node === "string" ? node : !node || typeof node !== "object" ? "" : (node.children ?? []).map(text).join(" ");
  const label = (node) => text(node).replace(/\s+/g, " ").trim();
  const panel = (target = LINK) => expand(registered.panel.component({ target }));
  const page = () => expand({ type: registered.page.component, props: {}, children: [] });
  const button = (view, words) => find(view, (node) => node.type === "button" && (words instanceof RegExp ? words.test(label(node)) : label(node) === words || node.props["aria-label"] === words));
  /** The panel once its review is read (the first render asks; the next shows it), and its job is checked. */
  const shown = async (target) => { for (let i = 0; i < 3; i += 1) { panel(target); await settle(); } return panel(target); };
  return { reviews, mcp, tools, registered, panel, page, shown, button, find, all, label, text, expand };
}
const said = (data) => ({ result: { content: [{ type: "text", text: JSON.stringify({ data }) }] } });
/** The business's list names the review and no job behind it, so nothing can be wrong on one. */
const noJobs = (message) => (message.params?.name === "list_reviews" ? said({ reviews: [{ id: "rv_bakery", job: null }] }) : undefined);
/** Jobs by id, each with its open problems (`null`: the job can't be read). */
const jobsWith = (problems) => (message) => {
  const id = message.params?.name === "get_standing_work" ? message.params.arguments.standingWorkId : null;
  if (!id) return undefined;
  if (!problems[id]) return { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "forbidden", message: "No." } }) }] } };
  return said({ job: { id }, threads: [], updates: problems[id].map((body, at) => ({ id: `u${at}`, kind: "blocker", body, createdAt: "2026-12-15T00:00:00Z" })) });
};
const decided = (a) => a.reviews.calls.filter((call) => call.name === "decide_review_item");

test("a live artifact fits the panel body above the separate decision bar", async (t) => {
  const a = await app(t, {
    reviews: { preview: { url: "https://content.example.test/v/preview/menu.html", contentType: "text/html" } },
    browser: { available: true, View: () => ({ type: "browser-view" }) },
  });
  const view = await a.shown();
  const frame = a.find(view, (node) => node.children?.some((child) => child?.props?.["aria-label"] === "Decision"));
  const [, body, bar] = frame.children;
  assert.ok(a.find(body, (node) => node.type === "browser-view"));
  assert.equal(body.props.style.overflowY, "hidden");
  const article = a.find(body, (node) => node.type === "article");
  assert.equal(article.props.style, undefined, "the kit's fitted layout, which leaves the work its share (kit.test.mjs)");
  assert.equal(article.children.length, 3);
  assert.ok(a.find(article.children[1], (node) => node.type === "browser-view"), "the work sits between the heading and the details");
  assert.equal(a.find(article, (node) => node.type === "figure").props.style.minHeight, 0);
  assert.ok(a.button(bar, "Approve"));
  assert.ok(a.button(bar, "Ask for changes"));
  assert.ok(a.button(bar, "Reject"));
});

test("beside a chat the work opens full size from the line under it, on the same decision, and not while something is unsaved", async (t) => {
  const opened = [];
  const a = await app(t, { stateful: true, reviews: { preview: { url: "https://content.example.test/v/preview/menu.html", contentType: "text/html" } },
    browser: { available: true, View: () => ({ type: "browser-view" }) }, navigation: { open: async (target) => { opened.push(target); return { status: "opened" }; } } });
  const work = (view) => a.find(view, (node) => node.type === "figure");
  a.button(work(await a.shown()), "Open full size").props.onClick();
  await settle();
  assert.deepEqual(opened.map((target) => [target.pageId, target.route.params.asset, target.route.params.item]), [["reviews", "rv_bakery", "hero"]]);
  a.button(a.panel(), "Ask for changes").props.onClick(); await settle();
  a.find(a.panel(), (node) => node.type === "textarea").props.onChange({ target: { value: "Shorter, please" } });
  await settle(); a.panel(); await settle();
  assert.equal(a.button(a.panel(), "Open full size"), null, "leaving would lose the note");
});

test("on the Reviews page with the list open, full size puts the list away and keeps the decision", async (t) => {
  const a = await app(t, { stateful: true, reviews: { preview: { url: "https://content.example.test/v/preview/menu.html", contentType: "text/html" } },
    browser: { available: true, View: () => ({ type: "browser-view" }) } });
  const page = async () => { for (let i = 0; i < 4; i += 1) { a.page(); await settle(); } return a.page(); };
  let view = await page();
  if (a.button(view, /^Show list/)) { a.button(view, /^Show list/).props.onClick(); view = await page(); }
  assert.ok(a.button(view, "Hide list"));
  const question = a.label(a.find(view, (node) => node.type === "h2"));
  a.button(view, "Open full size").props.onClick(); view = await page();
  assert.ok(a.button(view, /^Show list/));
  assert.equal(a.button(view, "Open full size"), null, "nothing bigger to open");
  assert.equal(a.label(a.find(view, (node) => node.type === "h2")), question);
});

test("over a live page the bar is only its buttons, and everything it said is one click away in full", async (t) => {
  const a = await app(t, { stateful: true, tool: noJobs,
    reviews: { preview: { url: "https://content.example.test/v/preview/menu.html", contentType: "text/html" } },
    browser: { available: true, View: () => ({ type: "browser-view" }) },
  });
  const stake = "About 900 visitors a day land here, and the winter prices stay up until it is replaced.";
  const action = "Publish the spring menu at /menu/spring and send /menu/winter there. Nothing else on the site changes.";
  const [hero] = a.reviews.review.items;
  Object.assign(hero, { action, goals: [{ path: "goals/lunches.md", title: "Grow weekday lunches" }],
    producer: { agent: "Wren", agentKey: null, model: "gpt-6", effort: null, app: "agent", person: "ops@example.test", verified: { person: true, agentKey: false } }, card: { ...hero.card, stake: { kind: "customers", text: stake }, ifYes: "Customers see the spring menu." } });
  let view = await a.shown();
  const bar = a.find(view, (node) => node.props?.["aria-label"] === "Decision");
  assert.equal(a.find(bar, (node) => node.props?.["aria-live"] === "polite"), null, "no words beside the buttons");
  for (const verdict of ["Approve", "Ask for changes", "Reject"]) assert.ok(a.button(bar, verdict), verdict);
  assert.doesNotMatch(a.label(view), /Grow weekday lunches|gpt-6/, "the goal and the app are in Details");
  // Closed, it still says what approving does.
  const opener = a.find(view, (node) => node.type === "button" && /^Before you decide/.test(a.label(node)));
  assert.match(a.label(opener), /If you approve: Customers see the spring menu\./);
  opener.props.onClick();
  a.find(view, (node) => node.type === "button" && a.label(node) === "Details").props.onClick();
  view = a.panel();
  const words = a.label(view);
  assert.ok(words.includes(stake), "the whole stake");
  assert.match(words, /If you approve\s*Customers see the spring menu\.\s*What approving allows/);
  assert.ok(words.includes(action), "the whole action, though the card has friendlier words for the result");
  assert.match(words, /Goal\s*Grow weekday lunches/);
  assert.match(words, /Made with\s*gpt-6 · for ops@example\.test/, "the app and the person, and no app called agent");
});

test("initialize declares the MCP Apps extension, so Black 4 may issue decision tokens", async (t) => {
  const a = await app(t);
  const init = a.mcp.calls.find((call) => call.method === "initialize");
  assert.ok(init.params.capabilities.extensions["io.modelcontextprotocol/ui"], "MCP Apps declared");
  assert.equal(a.tools.has("black4_decide_review_item"), false, "the app-only tool is never offered to agents");
  assert.ok(a.tools.has("black4_open_review"));
});

test("a link without its business opens natively; Approve waits 8 s for Undo, then sends once with its own token", async (t) => {
  const a = await app(t);
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  let view = await a.shown();
  // The badge's own queue read already placed this review: no lookup needed.
  assert.equal(a.reviews.calls.find((call) => call.name === "open_review").args.businessId, "business-crumb");
  assert.match(a.label(view), /Change the hero\?/);
  assert.doesNotMatch(JSON.stringify(view), /b4rd_|grant-secret/, "no token or grant on screen");
  a.button(view, "Approve").props.onClick();
  view = a.panel();
  assert.match(a.label(view), /Approving in 8 s/);
  assert.ok(a.button(view, "Undo"));
  t.mock.timers.tick(7900); await settle();
  assert.equal(decided(a).length, 0, "nothing before the Undo window ends");
  t.mock.timers.tick(200); await settle(); await settle();
  assert.equal(decided(a).length, 1, "sent once");
  const sent = decided(a)[0].args;
  assert.deepEqual({ ...sent, decisionToken: "…" }, { businessId: "business-crumb", assetId: "rv_bakery", version: 1, itemKey: "hero", verdict: "approved", decisionToken: "…" });
  assert.match(sent.decisionToken, /^b4rd_/);
  assert.match(a.label(a.panel()), /Approved by Sam Rivera · waiting to run/, "a receipt, and approval is not completion");
  t.mock.timers.tick(20000); await settle();
  assert.equal(decided(a).length, 1, "never twice");
});

test("Undo sends nothing, and Ask for changes needs words before it can be sent", async (t) => {
  const a = await app(t);
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  const view = await a.shown();
  a.button(view, "Approve").props.onClick();
  a.button(a.panel(), "Undo").props.onClick();
  t.mock.timers.tick(10000); await settle();
  assert.equal(decided(a).length, 0, "Undo sent nothing");
  assert.ok(a.button(a.panel(), "Approve"), "back to the choice");
});

test("somebody who may only send it back gets Ask for changes and Reject, the reason there is no Approve, and a saved answer", async (t) => {
  // The job names Morgan. Black 4 answers twice: no to Approve, yes to sending it back.
  const WHY = "Only the person named on this job can approve it. You can still send it back.";
  const theirs = async (options) => {
    const a = await app(t, options);
    Object.assign(a.reviews.review.items[0], { status: "another_approver", decidable: false, mayApprove: false, maySendBack: true, approveWhy: WHY });
    return a;
  };
  const a = await theirs();
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  let view = await a.shown();
  assert.equal(a.button(view, "Approve"), null);
  assert.ok(a.button(view, "Ask for changes") && a.button(view, "Reject"));
  assert.match(a.label(view), /Another approver decides.*Only the person named on this job can approve it/);
  t.mock.timers.reset();

  for (const [name, verdict, send, after] of [["Ask for changes", "changes_requested", /^Send|^Ask/, /Changes asked by Sam Rivera/], ["Reject", "rejected", /^Reject|^Send/, /Rejected by Sam Rivera/]]) {
    const b = await theirs({ stateful: true });
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
    b.button(await b.shown(), name).props.onClick();
    view = b.panel();
    b.find(view, (node) => node.props?.value === "" && typeof node.props?.onChange === "function" && /textarea/.test(node.type)).props.onChange({ target: { value: "Use the winter price." } });
    b.button(b.panel(), send).props.onClick();
    t.mock.timers.tick(8100); await settle(); await settle();
    assert.deepEqual(decided(b).map(({ args }) => [args.itemKey, args.verdict, args.feedback]), [["hero", verdict, "Use the winter price."]]);
    view = b.panel();
    assert.match(b.label(view), after);
    assert.deepEqual(["Approve", "Ask for changes", "Reject"].map((word) => b.button(view, word)), [null, null, null], "nothing left to answer");
    t.mock.timers.reset();
  }
});

test("somebody who may do neither keeps one quiet line, and a server that answers only once means both", async (t) => {
  const a = await app(t);
  Object.assign(a.reviews.review.items[0], { status: "another_approver", decidable: false, mayApprove: false, maySendBack: false });
  let view = await a.shown();
  assert.match(a.label(view), /Another approver decides/);
  assert.deepEqual(["Approve", "Ask for changes", "Reject"].map((word) => a.button(view, word)), [null, null, null]);
  const b = await app(t); // decidable alone, as before the two answers
  view = await b.shown();
  assert.ok(["Approve", "Ask for changes", "Reject"].every((word) => b.button(view, word)));
});

test("in a chat too: an item whose yes is somebody else's can be sent back", async (t) => {
  const a = await app(t, { stateful: true });
  Object.assign(a.reviews.review.items[0], { status: "another_approver", decidable: false, mayApprove: false, maySendBack: true, approveWhy: "Only the person named on this job can approve it. You can still send it back." });
  const draw = () => a.expand(a.registered.accessory.component({ message: { content: LINK }, open: () => true }));
  for (let i = 0; i < 3; i += 1) { draw(); await settle(); }
  const view = draw();
  assert.equal(a.button(view, "Approve"), null);
  assert.ok(a.button(view, "Ask for changes") && a.button(view, "Reject"), a.label(view));
  assert.match(a.label(view), /You can still send it back/);
});

test("a conflict reads the review again and offers the new version; a hung answer is unknown until read again", async (t) => {
  const stale = await app(t, { reviews: { decide: ["stale_review"] } });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  stale.button(await stale.shown(), "Approve").props.onClick();
  t.mock.timers.tick(8100); await settle(); await settle();
  assert.match(stale.label(stale.panel()), /A newer version arrived/);
  assert.ok(stale.button(stale.panel(), "Load the new version"));
  t.mock.timers.reset();

  const hung = await app(t, { reviews: { decide: ["hang"] } });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  hung.button(await hung.shown(), "Approve").props.onClick();
  t.mock.timers.tick(8100); await settle();
  assert.match(hung.label(hung.panel()), /Saving/);
  t.mock.timers.tick(30100); await settle(); await settle(); await settle();
  // The server did record it: read again, the item's own decision settles the receipt.
  assert.match(hung.label(hung.panel()), /Approved by Sam Rivera/);
  assert.equal(decided(hung).length, 1, "not sent a second time");
});

test("without tokens on this connection: one quiet line and Retry, never the website", async (t) => {
  const a = await app(t, { reviews: { cardClient: false } });
  const view = await a.shown();
  assert.match(a.label(view), /Deciding isn't available on this connection yet\./);
  assert.ok(a.button(view, "Retry"));
  assert.equal(a.button(view, "Approve"), null);
  assert.doesNotMatch(JSON.stringify(view), /browser-view|app\.black4\.ai\/reviews|text-danger/);
});

test("outside Buzz: nothing opens beside a chat, the page around it has Sign out, and an app that can't send decisions says where to decide", async (t) => {
  const outside = { relay: { snapshot: () => ({ status: "ready", viewer: null, origin: "https://app.black4.ai", session: { channels: { list: () => ({ channels: [] }) } } }), subscribe: () => () => {} }, stateful: true };
  const inline = async (more) => {
    const a = await app(t, { ...outside, ...more }), draw = () => a.expand(a.registered.accessory.component({ message: { content: LINK }, open: () => true }));
    for (let i = 0; i < 3; i += 1) { draw(); await settle(); }
    return { ...a, view: draw() };
  };
  const card = await inline();
  assert.ok(card.button(card.view, "Approve"));
  assert.ok(card.button(card.view, "Full view"));
  assert.equal(card.button(card.view, "Open beside the chat"), null);
  assert.doesNotMatch(card.label(await card.shown()), /Sign out/);
  const alone = await inline({ reviews: { cardClient: false } });
  assert.match(alone.label(alone.view), /This app can't send your decision\. Open Full view to decide it\./);
  assert.deepEqual(["Approve", "Retry"].map((name) => alone.button(alone.view, name)), [null, null]);
});

test("the Goal filter: drawn only when the server counts goals; a goal is asked of the server, and stepping and counts follow its answer", async (t) => {
  const plain = await app(t);
  plain.page(); await settle();
  assert.equal(plain.find(plain.page(), (node) => node.props?.role === "combobox"), null, "an older queue: no goals, no filter, no empty dropdown");

  const SPRING = { path: "goals/spring-orders.md", title: "More spring orders" };
  const a = await app(t, { reviews: { goals: { hero: [SPRING], price: [] } } });
  a.page(); await settle(); await settle();
  let view = a.page();
  const picker = a.find(view, (node) => node.props?.role === "combobox");
  assert.ok(picker, "the Goal filter");
  assert.equal(picker.props["aria-label"], "Goal");
  const options = [];
  (function walk(node) { if (!node || typeof node !== "object") return; if (node.props?.role === "option") options.push(node); for (const child of node.children ?? []) walk(child); })(view);
  assert.deepEqual(options.map((option) => a.label(option)), ["All goals", "More spring orders · 1", "No goal · 1"], "the server's counts");
  assert.match(a.label(view), /1 of 2/, "all goals: both decisions");
  const arrows = (at) => ["Previous decision (K)", "Next decision (J)"].filter((label) => a.find(at, (node) => node.type === "button" && node.props["aria-label"] === label));
  assert.deepEqual(arrows(view), ["Previous decision (K)", "Next decision (J)"], "two decisions: arrows between them");
  const queueReads = () => a.reviews.calls.filter((call) => call.name === "review_queue").map((call) => call.args);
  options.find((option) => option.props["data-value"] === SPRING.path).props.onClick();
  a.page(); await settle(); await settle();
  assert.deepEqual(queueReads().at(-1), { goal: SPRING.path, embed: false, kind: "review", sort: "assigned_first" }, "the server filters: the queue is capped");
  view = a.page();
  assert.match(a.label(view), /1 of 1/, "the count is the filtered count");
  assert.match(a.label(view), /Change the hero\?/);
  assert.doesNotMatch(a.label(a.find(view, (node) => node.props?.role === "region")), /Change (the )?price/, "the list shows only that goal");
  assert.deepEqual(arrows(view), [], "nothing else within the goal: no arrows to press");
  assert.equal(a.find(view, (node) => node.props?.role === "combobox").props["aria-label"], "Goal", "the filter stays while working");
  const badge = a.expand({ type: a.registered.page.badge, props: {}, children: [] });
  assert.match(JSON.stringify(badge), /2 decisions waiting/, "the dock badge still counts the whole queue");
  options.find((option) => option.props["data-value"] === "none").props.onClick();
  a.page(); await settle(); await settle();
  assert.deepEqual(queueReads().at(-1), { goal: "none", embed: false, kind: "review", sort: "assigned_first" });
  assert.match(a.label(a.page()), /Change the price\?/, "No goal: the other one, opened at once");
});

test("Review links render inline decision cards by default, respect card=0 opt-out, and wake the verified originating thread", async (t) => {
  const OWNER = "a".repeat(64);
  const AGENT = "b".repeat(64);
  const root = "d".repeat(64);
  const channel = "chan-ads";
  const session = { readRemote: async () => [{ id: root, kind: 9, pubkey: OWNER, tags: [["h", channel]] }] };
  const wakes = [];
  const a = await app(t, {
    stateful: true,
    agents: {
      snapshot: () => ({ running: [{ key: AGENT, pubkey: AGENT, owner: OWNER, relay: "wss://crumb.communities.example" }] }),
      wake: (key, wake) => wakes.push({ key, ...wake }),
    },
    relay: { snapshot: () => ({ status: "ready", viewer: OWNER, origin: "https://crumb.communities.example", session }), subscribe: () => () => {} },
  });
  Object.assign(a.reviews.review.items[0], { threadId: root, producer: { agentKey: AGENT, verified: { agentKey: true } } });
  const render = (message) => a.expand(a.registered.accessory.component({ message: typeof message === "string" ? { content: message } : message }));
  assert.ok(a.registered.link.matches(LINK));
  assert.ok(render(`Ready for a decision: ${LINK}.`), "plain /r/... review links render inline cards by default");
  assert.ok(render(`Ready for a decision: [Open Review](${PRESENTED_LINK}).`), "card=1 remains supported");
  assert.equal(render(`Reference: ${LINK}&card=0.`), null, "card=0 explicitly opts out of rendering an inline card");
  assert.equal(render("Reference: https://app.black4.ai/r/rv_bakery?card=0."), null, "?card=0 opts out when it is the only query parameter");
  assert.equal(render("Queue home: https://app.black4.ai/reviews"), null, "queue home links do not draw an inline card");
  assert.equal(render("https://example.test/r/rv_bakery?card=1"), null);
  const quiet = a.registered["review-reference"];
  assert.equal(quiet.matches(LINK), true);
  assert.equal(quiet.matches(PRESENTED_LINK), true, "the message accessory supplies the only card");
  assert.equal(quiet.matches(`${LINK}&card=0`), true);
  assert.equal(quiet.matches("https://app.black4.ai/settings"), false);
  assert.equal(quiet.status(), "checking", "the host excludes quiet links from the preview fold count");
  assert.equal(quiet.component(), null);

  const older = await app(t, { legacyConversation: true });
  const preview = older.registered["review-preview"];
  assert.equal(preview.matches(LINK), true, "older Buzz previews plain /r/... review links by default");
  assert.equal(preview.matches(PRESENTED_LINK), true);
  assert.equal(preview.matches(`${LINK}&card=0`), false, "older Buzz respects card=0 opt-out");
  assert.equal(preview.matches("https://app.black4.ai/reviews"), false);
  assert.ok(preview.order < older.registered["review-reference"].order, "the decision card wins over the quiet preview on older Buzz");

  // A quiet link can still notify the agent in the thread identified by the saved review.
  const quietMessage = { id: "e".repeat(64), channelId: channel, authorId: AGENT, threadRootId: root, content: `Quiet ref: ${LINK}&card=0` };
  assert.equal(render(quietMessage), null);
  const panel = () => a.panel(LINK);
  await a.shown(LINK);
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  a.button(panel(), "Approve").props.onClick();
  t.mock.timers.tick(8100);
  await settle();
  await settle();
  t.mock.timers.tick(1600);
  await settle();
  assert.equal(wakes.length, 1, "deciding a review wakes the posting agent even if its chat link used card=0");
  assert.equal(wakes[0].key, AGENT);
  assert.equal(wakes[0].channel, channel);
  assert.equal(wakes[0].root, root);
});

test("a card in chat clears once its decision is made somewhere else, such as on a phone", async (t) => {
  const waits = [], real = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => (ms === 60_000 ? (waits.push(fn), 0) : real(fn, ms, ...rest));
  t.after(() => { globalThis.setTimeout = real; });
  let elsewhere = false;
  const a = await app(t, { stateful: true, queue: (queue) => (elsewhere ? { ...queue, reviews: queue.reviews.map((review) => ({ ...review, items: review.items.filter((item) => item.key !== "hero") })) } : queue) });
  const card = () => a.expand(a.registered.accessory.component({ message: { content: LINK }, open: () => true }));
  for (let i = 0; i < 6; i += 1) { card(); await settle(); }
  assert.ok(a.button(card(), "Approve"), "it waits here");
  Object.assign(a.reviews.review.items[0], { decidable: false, status: "decided", decision: { id: "dec_phone", verdict: "approved", reviewer: "Sam Rivera", executionStatus: "pending", feedback: null } });
  elsewhere = true;
  assert.ok(a.button(card(), "Approve"), "nothing here has heard yet");
  waits.splice(0).forEach((fn) => fn());
  await settle(); await settle();
  assert.equal(card(), null, "gone within one poll, with no click");
});

test("the message card: two review links share one card, the first one open with inline Approve, Undo, Collapse, Full view, and deduplicated status", async (t) => {
  const SPRING = { path: "goals/spring-orders.md", title: "More spring orders" };
  const a = await app(t, {
    stateful: true,
    reviews: {
      goals: { hero: [SPRING], price: [] },
      preview: { url: "https://content.example.test/v/preview/menu.html", contentType: "text/html" },
    },
    browser: { available: true, View: () => ({ type: "browser-view" }) },
  });
  const [hero] = a.reviews.review.items;
  Object.assign(hero, { change: { method: "PUT", endpoint: "/admin/api/2025-01/pages/7.json", connector: "shopify", connection: "crumb-shop", lines: [], more: 0 } });
  const opened = [];
  const message = { content: `Two for you: ${LINK} and https://app.black4.ai/r/rv_bakery?v=1&item=price, with ${LINK}&card=0 for reference.` };
  const renderCard = () => a.expand(a.registered.accessory.component({ message, open: (url) => { opened.push(url); return true; } }));
  for (let i = 0; i < 6; i += 1) { renderCard(); await settle(); }
  let card = renderCard();
  const words = a.label(card);
  assert.match(words, /Crumb & Co/, "business name in header");
  assert.doesNotMatch(words, /More spring orders/, "the goal is in Details");
  assert.match(words, /copy-bot · Mira/, "maker byline in header");
  assert.match(words, /Asked by Weekly refresh/, "origin in header");
  assert.match(words, /Updates Shopify/, "destination chip under the title");
  assert.doesNotMatch(words, /Waiting for you/, "only waiting reviews show in chat, so a card doesn't repeat it");
  assert.match(words, /Change the hero\?/, "first review headline");
  assert.doesNotMatch(words, /Change the price\?/, "one at a time");
  assert.ok(a.button(card, "2: Change the price?, Couldn't check its job for open problems"), "the second is a click away");
  assert.ok(a.find(card, (node) => node.type === "h2" && a.label(node) === "Change the hero?"), "bold h2 headline");
  assert.ok(a.find(card, (node) => node.type === "img" && /^data:image\//.test(String(node.props?.src ?? ""))), "inline hero capture image");
  assert.equal(a.find(card, (node) => node.type === "browser-view"), null, "never mounts native browser overlay inside scrolling chat");
  assert.doesNotMatch(JSON.stringify(card), /b4rd_|grant-secret/, "no decision token or grant URL on screen");
  assert.ok(a.button(card, "Collapse"), "expanded card offers inline Collapse");
  assert.ok(a.button(card, "Full view"), "Full view button opens full review");
  a.button(card, "Full view").props.onClick();
  assert.deepEqual(opened, [LINK], "Full view falls back to side panel when navigation is absent");
  assert.ok(a.button(card, "Approve"), "inline Approve button");
  assert.ok(a.button(card, "Ask for changes"), "inline Ask for changes button");
  assert.ok(a.button(card, "Reject"), "inline Reject button");
  assert.equal(a.expand(a.registered.accessory.component({ message: { content: "no links here" }, open: () => true })), null);

  // Inline Approve + Undo: once saved, the approved card clears from chat while remaining pending cards stay.
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  a.button(card, "Approve").props.onClick();
  card = renderCard();
  assert.match(a.label(card), /Approving in 8 s/, "8 s Undo countdown inline");
  a.button(card, "Undo").props.onClick();
  t.mock.timers.tick(9000); await settle();
  assert.equal(decided(a).length, 0, "inline Undo cancels decision");

  card = renderCard();
  a.button(card, "Approve").props.onClick();
  t.mock.timers.tick(8100); await settle(); await settle();
  const afterApprove = a.label(renderCard());
  assert.equal(decided(a).length, 1, "inline Approve sends once with token");
  assert.match(afterApprove, /1 of 2 left/); assert.match(afterApprove, /Change the hero\? Approved by/, "what was saved, on one line");
  assert.equal(a.button(renderCard(), "Approve"), null, "the next one never opens by itself, with its Approve where the last one was");
  a.button(renderCard(), "Next decision").props.onClick(); renderCard(); await settle(); card = renderCard();
  assert.match(a.label(card), /Change the price\?/, "the next one, when asked for"); assert.ok(a.button(card, "Approve"));
  a.button(card, "Approve").props.onClick(); t.mock.timers.tick(8100); await settle(); await settle();
  assert.equal(decided(a).length, 2); assert.equal(renderCard(), null, "nothing left to decide, so nothing in the chat");
});

test("the message card: three links share one card, while already-decided or shelved reviews render nothing in chat", async (t) => {
  const navCalls = [];
  let navResult = { status: "opened" };
  const a = await app(t, {
    stateful: true,
    navigation: { open: (target) => { navCalls.push(target); return Promise.resolve(navResult); } },
  });
  // Add a third pending item to the review so one message can carry 3 distinct review links.
  const [hero] = a.reviews.review.items;
  Object.assign(hero, { change: { method: "PUT", endpoint: "/admin/api/2025-01/pages/7.json", connector: "shopify", connection: "crumb-shop", lines: [], more: 0 } });
  const footer = {
    ...hero,
    key: "footer",
    title: "Change footer",
    card: { ...hero.card, question: "Change the footer?" },
    change: null,
    reviewUrl: "https://app.black4.ai/r/rv_bakery?v=1&item=footer",
  };
  a.reviews.review.items.push(footer);
  const openedFallback = [];
  const threeLinks = {
    content: `Three reviews: ${LINK} https://app.black4.ai/r/rv_bakery?v=1&item=price https://app.black4.ai/r/rv_bakery?v=1&item=footer`,
  };
  const renderThree = () => a.expand(a.registered.accessory.component({ message: threeLinks, open: (url) => { openedFallback.push(url); return true; } }));
  for (let i = 0; i < 6; i += 1) { renderThree(); await settle(); }
  let view = renderThree();

  // One card for all three: the first one open, the others by number, nothing ticked.
  assert.match(a.label(view), /3 decisions 1 2 3/);
  assert.equal(a.all(view, (node) => node.type === "button" && a.label(node) === "Approve").length, 1, "one Approve on screen");
  assert.match(a.label(view), /Change the hero\?/); assert.doesNotMatch(a.label(view), /Change the (price|footer)\?/);
  assert.match(a.label(view), /Updates Shopify/, "underlying tool chip");
  assert.doesNotMatch(a.label(view), /Waiting for you/, "only waiting reviews show in chat, so a card doesn't repeat it");

  // Full view navigates to the Reviews dock page directly for this review (without opening the side panel).
  a.button(view, "Full view").props.onClick();
  await settle();
  assert.equal(navCalls.length, 1, "Full view calls navigation.open");
  assert.deepEqual(navCalls[0], {
    version: 1,
    kind: "page",
    pluginId: "ai.black4",
    pageId: "reviews",
    route: { version: 1, params: { business: "business-crumb", asset: "rv_bakery", item: "hero", v: "1" } },
  });
  assert.deepEqual(openedFallback, [], "side panel fallback not called when Reviews dock page opened");

  // If navigation.open declines, Full view falls back to the side panel.
  navResult = { status: "failed", reason: "unavailable" };
  a.button(view, "Full view").props.onClick();
  await settle();
  assert.deepEqual(openedFallback, [LINK], "falls back to side panel if navigation.open declines");
  navResult = { status: "opened" };

  // Folded, it is one row that opens the review beside the chat, as the job and document cards do.
  a.button(view, "Collapse").props.onClick();
  view = renderThree();
  assert.equal(a.button(view, "Approve"), null, "back to a row after Collapse"); assert.ok(a.button(view, "Full view"));
  assert.match(a.label(view), /Crumb & Co · copy-bot · Mira/, "quiet context line in the row");
  assert.ok(a.all(view, (node) => node?.type === "img" && typeof node.props?.src === "string" && node.props.src.startsWith("data:image/svg+xml")).length >= 2, "the row has the tool's logo tile and chip mark");
  const rowButton = a.find(view, (node) => node.type === "button" && node.props?.["aria-label"] === "Open Change the hero? beside the chat");
  assert.equal(rowButton.props["aria-expanded"], undefined, "it opens something, it doesn't expand");
  openedFallback.length = 0;
  rowButton.props.onClick();
  assert.deepEqual(openedFallback, [LINK]);
  assert.equal(navCalls.length, 2, "and never the full page");
  assert.equal(a.button(renderThree(), "Approve"), null, "the card in the chat stays as it was");
  a.button(renderThree(), "Expand").props.onClick(); assert.ok(a.button(renderThree(), "Approve"));
  // Several in one message open together.
  a.button(view, OPEN_TOGETHER).props.onClick();
  assert.deepEqual(openedFallback.slice(1), ["https://app.black4.ai/reviews?only=rv_bakery&pick=rv_bakery~hero&pick=rv_bakery~price&pick=rv_bakery~footer"], "each decision, not only its review");

  // Already-approved (waiting to run or done), rejected, changes-requested, or shelved reviews never draw inline cards in chat.
  const b = await app(t, { stateful: true });
  Object.assign(b.reviews.review.items[0], {
    decidable: false,
    status: "decided",
    decision: { id: "dec_old", verdict: "approved", reviewer: "Sam Rivera", executionStatus: "pending", feedback: null },
  });
  const renderOneDecided = () => b.expand(b.registered.accessory.component({ message: { content: LINK }, open: () => true }));
  renderOneDecided();
  await settle();
  await settle();
  assert.equal(renderOneDecided(), null, "already-approved review renders no inline card in chat");
  assert.equal(b.registered.link.matches(LINK), true, "the inline text link chip still opens Reviews on click");

  // A message mixing 1 pending link + 2 already-decided links renders ONLY the 1 pending review, expanded (not collapsed).
  const c = await app(t, { stateful: true });
  const [cHero, cPrice] = c.reviews.review.items;
  const cFooter = {
    ...cHero,
    key: "footer",
    title: "Change footer",
    card: { ...cHero.card, question: "Change the footer?" },
    decidable: false,
    status: "decided",
    decision: { id: "dec_footer", verdict: "rejected", reviewer: "Sam Rivera", executionStatus: "not_applicable", feedback: "Keep current footer" },
    reviewUrl: "https://app.black4.ai/r/rv_bakery?v=1&item=footer",
  };
  Object.assign(cHero, {
    decidable: false,
    status: "decided",
    decision: { id: "dec_hero", verdict: "approved", reviewer: "Sam Rivera", executionStatus: "pending", feedback: null },
  });
  c.reviews.review.items.push(cFooter);
  const mixedMessage = {
    content: `Status: ${LINK} https://app.black4.ai/r/rv_bakery?v=1&item=price https://app.black4.ai/r/rv_bakery?v=1&item=footer`,
  };
  const renderMixed = () => c.expand(c.registered.accessory.component({ message: mixedMessage, open: () => true }));
  for (let i = 0; i < 3; i += 1) { renderMixed(); await settle(); }
  const mixedView = renderMixed();
  assert.match(c.label(mixedView), /Change the price\?/, "the one pending review still renders");
  assert.doesNotMatch(c.label(mixedView), /Change the hero\?/, "approved review is omitted from chat");
  assert.doesNotMatch(c.label(mixedView), /Change the footer\?/, "rejected review is omitted from chat");
  assert.equal(c.button(mixedView, OPEN_TOGETHER), null, "one decision left: nothing to open together");
  assert.ok(c.button(mixedView, "Open beside the chat"), "an open card can be read beside the chat too");
  assert.ok(c.button(mixedView, "Approve"), "single pending review starts expanded even when paired with 2 decided links");

  // A review-level link (no item param) targets the remaining pending item, then disappears once that last item is approved.
  const reviewLevel = { content: "Review: https://app.black4.ai/r/rv_bakery?v=1" };
  const renderReviewLevel = () => c.expand(c.registered.accessory.component({ message: reviewLevel, open: () => true }));
  for (let i = 0; i < 4; i += 1) { renderReviewLevel(); await settle(); }
  const levelView = renderReviewLevel();
  assert.match(c.label(levelView), /Change the price\?/, "review-level link skips already-decided hero and shows pending price");
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  c.button(levelView, "Approve").props.onClick();
  t.mock.timers.tick(8100); await settle(); await settle();
  t.mock.timers.reset();
  assert.equal(renderReviewLevel(), null, "review-level link renders nothing once every item is decided");

  // A shelved review also renders nothing in chat.
  const d = await app(t, { stateful: true });
  d.reviews.review.shelved = { by: "Sam Rivera", note: "Later" };
  const renderShelved = () => d.expand(d.registered.accessory.component({ message: { content: LINK }, open: () => true }));
  renderShelved();
  await settle();
  await settle();
  assert.equal(renderShelved(), null, "shelved review renders no inline card in chat");
});

const OPEN_TOGETHER = "Open together beside the chat";
/** A message's cards, drawn until their reads land. */
async function cards(a, content) {
  const draw = () => a.expand(a.registered.accessory.component({ message: { content }, open: () => true }));
  for (let i = 0; i < 4; i += 1) { draw(); await settle(); }
  return draw;
}

test("a card in chat says what is wrong on the job before Approve, as the Reviews page does", async (t) => {
  const job = { jobId: "sw_1", jobName: "Menu refresh" }, problem = "The payment provider refuses saved cards.";
  const standing = { job: { id: "sw_1" }, threads: [], updates: [{ id: "b", kind: "blocker", body: problem, createdAt: "2026-12-15T00:00:00Z" }] };
  const tool = (message) => (message.params?.name === "get_standing_work" ? { result: { content: [{ type: "text", text: JSON.stringify({ data: standing }) }] } } : undefined);
  const a = await app(t, { stateful: true, tool });
  for (const item of a.reviews.review.items) item.job = job;
  const card = (await cards(a, LINK))(), words = a.label(card);
  assert.ok(a.button(card, "Approve"));
  assert.match(words, /Open problem on this job/);
  assert.ok(words.indexOf(problem) > words.indexOf("Before you decide") && words.indexOf(problem) < words.indexOf("Approve"), "right above Approve, under everything else");
});

test("a card in chat appears whole, and a job that doesn't answer never holds it for long", async (t) => {
  const a = await app(t, { stateful: true, tool: (message) => (message.params?.name === "get_standing_work" ? new Promise(() => {}) : undefined) });
  for (const item of a.reviews.review.items) item.job = { jobId: "sw_1", jobName: "Menu refresh" };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const draw = await cards(a, LINK);
  assert.match(a.label(draw()), /Change the hero\?/); assert.equal(a.button(draw(), "Approve"), null, "nothing to press before its problems can show");
  t.mock.timers.tick(1500); assert.ok(a.button(draw(), "Approve"));
});

test("one decision is one card, however many links a message has to it", async (t) => {
  const a = await app(t, { stateful: true });
  a.reviews.review.version = 2;
  Object.assign(a.reviews.review.items[1], { decidable: false, status: "decided", decision: { id: "dec_price", verdict: "approved", reviewer: "Sam Rivera", executionStatus: "pending", feedback: null } });
  const count = (view) => a.all(view, (node) => node.type === "button" && a.label(node) === "Approve").length;
  const twice = (await cards(a, `First https://app.black4.ai/r/rv_bakery?v=1&item=hero then https://app.black4.ai/r/rv_bakery?v=2&item=hero and https://app.black4.ai/r/rv_bakery?v=2`))();
  assert.equal(count(twice), 1, "the old version, the new one and the whole review all ask the same thing");
  assert.equal(a.button(twice, OPEN_TOGETHER), null);
  // Alone in an earlier message, an old version waits folded and says why.
  const old = (await cards(a, LINK))();
  assert.equal(count(old), 0); assert.match(a.label(old), /Changed since this message. Now version 2/); assert.ok(a.button(old, "Expand"));
});

/** Several decisions in one message, each with its job: what is ticked, and what was sent. */
async function group(t, { whole = false, keys = ["hero", "price", "footer", "hours"], problems = { sw_ok: [] }, set = () => {}, ...options } = {}) {
  const a = await app(t, { stateful: true, tool: jobsWith(problems), ...options }), [hero] = a.reviews.review.items;
  a.reviews.review.items = keys.map((key) => ({ ...structuredClone(hero), key, title: `Change ${key}`, card: { ...structuredClone(hero.card), question: `Change the ${key}?` }, job: { jobId: "sw_ok", jobName: "Menu refresh" } }));
  set(Object.fromEntries(a.reviews.review.items.map((item) => [item.key, item])));
  const draw = await cards(a, whole ? "https://app.black4.ai/r/rv_bakery?v=1&card=1"
    : keys.map((key) => `https://app.black4.ai/r/rv_bakery?v=1&item=${key}`).join(" "));
  const boxes = () => a.all(draw(), (node) => node.props?.role === "checkbox"), box = (key) => boxes().find((node) => node.props["aria-label"].includes(`the ${key}?`));
  const number = (n) => a.find(draw(), (node) => node.type === "button" && String(node.props["aria-label"] ?? "").startsWith(`${n}: `));
  return { a, draw, box, number, boxes: () => boxes().map((node) => node.props["aria-label"].replace(/^Select /, "")), ticked: () => boxes().filter((node) => node.props["aria-checked"]).map((node) => node.props["aria-label"].match(/the (\w+)\?/)[1]),
    tick: (key) => box(key).props.onClick({ stopPropagation() {} }), count: (words) => a.all(draw(), (node) => node.type === "button" && a.label(node) === words).length,
    sent: () => decided(a).map((call) => [call.args.itemKey, call.args.decision ?? call.args.verdict]) };
}
const clock = (t) => t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
const pass = async (t, ms = 8100) => { t.mock.timers.tick(ms); for (let i = 0; i < 6; i += 1) await settle(); };

test("a message's decisions are decided together in the chat: nothing ticked at first, one bar, one Undo, and only what was ticked is sent", async (t) => {
  const g = await group(t), { a, draw } = g;
  assert.deepEqual(g.ticked(), []); assert.equal(g.count("Approve"), 1); assert.equal(a.button(draw(), /^Approve \d/), null);
  g.tick("price"); g.tick("hours");
  assert.match(a.label(draw()), /2 and 4 selected/); assert.equal(g.count("Approve"), 0, "the group's bar is the only one to press");
  assert.match(a.label(draw()), /Clear the selection to decide only this one/);
  clock(t);
  a.button(draw(), "Approve 2").props.onClick(); for (let i = 0; i < 6; i += 1) await settle();
  assert.match(a.label(draw()), /Approving 2 in 8 s/); assert.equal(g.count("Undo"), 1);
  a.button(draw(), "Undo").props.onClick(); await pass(t);
  assert.deepEqual(g.sent(), [], "Undo stops them all");
  g.tick("price"); g.tick("hours"); a.button(draw(), "Approve 2").props.onClick(); for (let i = 0; i < 6; i += 1) await settle();
  await pass(t);
  assert.deepEqual(g.sent().map(([key]) => key).sort(), ["hours", "price"]);
  assert.match(a.label(draw()), /2 of 4 left 1 2 3 4/, "the numbers stay where they were");
  assert.match(a.label(draw()), /Change the hero\?/, "the one that was open stays open"); assert.equal(g.count("Approve"), 1);
  assert.equal(g.number(2).props.disabled, true); assert.match(g.number(2).props["aria-label"], /^2: Change the price\?, Approved by/);
});

test("closing the window sends the decisions that still wait for Undo, and a browser tab with many asks first", async (t) => {
  const heard = {}, had = globalThis.window;
  globalThis.window = { addEventListener: (name, run) => { heard[name] = run; }, removeEventListener: (name) => { delete heard[name]; } };
  t.after(() => { if (had === undefined) delete globalThis.window; else globalThis.window = had; });
  let origin = "https://app.black4.ai";
  const asks = (at) => { let stopped = false; origin = at; heard.beforeunload({ preventDefault: () => { stopped = true; } }); return stopped; };
  const g = await group(t, { keys: ["hero", "price", ...Array.from({ length: 10 }, (_, i) => `line${i}`)], relay: { snapshot: () => ({ status: "ready", origin }), subscribe: () => () => {} } }), { a, draw } = g;
  clock(t);
  assert.equal(asks("https://app.black4.ai"), false, "nothing waits");
  a.button(draw(), "Select all").props.onClick(); a.button(draw(), "Approve 12").props.onClick(); for (let i = 0; i < 6; i += 1) await settle();
  assert.deepEqual([asks("https://crumb.communities.example"), asks("https://app.black4.ai")], [false, true]);
  assert.equal(g.sent().length, 0);
  heard.pagehide(); for (let i = 0; i < 12; i += 1) await settle();
  assert.equal(g.sent().length, 12);
  assert.equal(asks("https://app.black4.ai"), false, "they have left");
});

test("Select all in chat ticks every box, names the ones with money, risk or no stated stake, and leaves out open problems", async (t) => {
  const g = await group(t, { keys: ["hero", "price", "risk", "spend", "bare", "stuck", "lost"], problems: { sw_ok: [], sw_bad: ["The payment provider refuses saved cards."], sw_gone: null }, set: (by) => {
    by.price.card.stake = { kind: "money", text: "About $400." }; by.risk.card.stake = { kind: "risk", text: "Customers may be charged twice." }; by.spend.card.affects = "spend"; delete by.bare.card.stake;
    by.stuck.job = { jobId: "sw_bad", jobName: "Checkout" }; by.lost.job = { jobId: "sw_gone", jobName: "Old job" };
  } }), { a, draw } = g;
  assert.deepEqual(g.boxes().map((name) => name[0]), ["1", "2", "3", "4", "5"], "one with an open problem, or that couldn't be checked, can't be ticked at all");
  assert.match(a.label(draw()), /Select all leaves out 6 \(open problem\), 7 \(couldn't be checked\)\./);
  const care = /Look at these before you approve: 2, 3 and 4 \(money or risk\), 5 \(stake not stated\)\./; assert.match(a.label(draw()), care);
  a.button(draw(), "Select all").props.onClick();
  assert.deepEqual(g.ticked(), ["hero", "price", "risk", "spend", "bare"]); assert.match(a.label(draw()), /1 to 5 selected/); assert.match(a.label(draw()), care, "still said beside Approve");
  assert.deepEqual(g.sent(), [], "ticking sends nothing"); clock(t);
  a.button(draw(), "Approve 5").props.onClick(); for (let i = 0; i < 6; i += 1) await settle(); await pass(t);
  assert.deepEqual(g.sent().map(([key]) => key).sort(), ["bare", "hero", "price", "risk", "spend"]);
});

test("a ticked decision that changes is dropped, never approved as something else", async (t) => {
  const g = await group(t, { keys: ["hero", "price"] }), { a, draw } = g;
  g.tick("hero"); g.tick("price"); assert.ok(a.button(draw(), "Approve 2"));
  Object.assign(a.reviews.review.items[1], { version: 2, card: { ...a.reviews.review.items[1].card, question: "Change the price to $9?" } }); a.reviews.review.version = 2;
  await settled(() => a.page()); a.button(a.page(), "Refresh").props.onClick(); await settled(() => { a.page(); return draw(); }, 12);
  assert.deepEqual(g.ticked(), ["hero"], "the new version was never ticked"); assert.match(g.number(2).props["aria-label"], /to \$9/);
  clock(t);
  a.button(draw(), "Approve 1").props.onClick(); for (let i = 0; i < 6; i += 1) await settle(); await pass(t);
  assert.deepEqual(g.sent(), [["hero", "approved"]]);
});

test("ticking another decision never hides the Undo of the one just approved", async (t) => {
  const g = await group(t), { a, draw } = g;
  clock(t);
  a.button(draw(), "Approve").props.onClick(); g.tick("price");
  assert.match(a.label(draw()), /Approving in 8 s/); assert.equal(g.count("Undo"), 1); assert.ok(a.button(draw(), "Approve 1"));
  a.button(draw(), "Undo").props.onClick(); await pass(t); assert.deepEqual(g.sent(), []);
});

test("one approved by itself can still be undone after another is ticked and opened", async (t) => {
  const g = await group(t), { a, draw } = g;
  clock(t);
  a.button(draw(), "Approve").props.onClick(); g.tick("price"); g.number(2).props.onClick(); draw(); await settle();
  assert.match(a.label(draw()), /Change the price\?/); assert.match(a.label(draw()), /1: Approving in 8 s Change the hero\? Undo/); assert.equal(g.count("Undo"), 1);
  t.mock.timers.tick(3000); assert.match(a.label(draw()), /1: Approving in 5 s/);
  a.button(draw(), "Undo").props.onClick(); await pass(t); assert.deepEqual(g.sent(), []); assert.deepEqual(g.ticked(), ["price"], "what was ticked stays ticked");
});

test("one link to a review with two pending decisions starts with the same boxes as two item links", async (t) => {
  const keys = ["hero", "price"];
  const single = await group(t, { keys, whole: true }), separate = await group(t, { keys });
  assert.equal(single.boxes().length, 2);
  assert.deepEqual(single.boxes(), separate.boxes());
  assert.deepEqual(single.ticked(), []);
  assert.equal(single.count("Select all"), 1);
  assert.ok(single.a.button(single.draw(), OPEN_TOGETHER));
});

test("one review link with three decisions supports Select all and Undo without approving on selection", async (t) => {
  const keys = ["hero", "price", "footer"];
  const g = await group(t, { keys, whole: true }), { a, draw } = g;
  assert.match(a.label(draw()), /3 decisions 1 2 3/);
  clock(t);
  a.button(draw(), "Select all").props.onClick();
  assert.deepEqual(g.ticked(), keys);
  await pass(t);
  assert.deepEqual(g.sent(), []);
  a.button(draw(), "Approve 3").props.onClick();
  await settle();
  a.button(draw(), "Undo").props.onClick();
  await pass(t);
  assert.deepEqual(g.sent(), []);
  g.tick("price");
  g.tick("footer");
  a.button(draw(), "Approve 2").props.onClick();
  await settle();
  await pass(t);
  assert.deepEqual(g.sent(), [["price", "approved"], ["footer", "approved"]]);
});

test("a review linked as a whole is every decision in it, so saving one never opens another", async (t) => {
  const g = await group(t, { keys: ["hero", "price", "footer"] }), { a } = g;
  const draw = await cards(a, "https://app.black4.ai/r/rv_bakery?v=1 and https://app.black4.ai/r/rv_bakery?v=1&item=price");
  assert.match(a.label(draw()), /3 decisions 1 2 3/); assert.doesNotMatch(a.label(draw()), /leaves out/);
  const ticks = () => a.all(draw(), (node) => node.props?.role === "checkbox" && node.props["aria-checked"]).length;
  a.button(draw(), "Select all").props.onClick(); assert.equal(ticks(), 3, "the ones only the whole review brought in too");
  for (const box of a.all(draw(), (node) => node.props?.role === "checkbox")) box.props.onClick({ stopPropagation() {} });
  assert.equal(ticks(), 0);
  clock(t); a.button(draw(), "Approve").props.onClick(); await pass(t);
  assert.deepEqual(g.sent(), [["hero", "approved"]]);
  assert.match(a.label(draw()), /2 of 3 left 1 2 3 .*Change the hero\? Approved by/); assert.equal(a.button(draw(), "Approve"), null, "nothing opens by itself");
  a.button(draw(), "Next decision").props.onClick(); draw(); await settle(); assert.match(a.label(draw()), /Change the price\?/);
});

test("a decision that changed since the message linked it is ticked by hand, and the line about Select all fits what it can take", async (t) => {
  const a = await app(t, { stateful: true, tool: noJobs }), [hero] = a.reviews.review.items; a.reviews.review.version = 2;
  a.reviews.review.items.push({ ...hero, key: "footer", title: "Change footer", card: { ...hero.card, question: "Change the footer?" } });
  const link = (key, v) => `https://app.black4.ai/r/rv_bakery?v=${v}&item=${key}`, draw = await cards(a, [link("hero", 2), link("price", 1), link("footer", 2)].join(" "));
  const ticked = () => a.all(draw(), (node) => node.props?.role === "checkbox" && node.props["aria-checked"]).map((node) => node.props["aria-label"][7]);
  assert.match(a.label(draw()), /Select all leaves out 2 \(changed since this message\)/);
  a.button(draw(), "Select all").props.onClick(); assert.deepEqual(ticked(), ["1", "3"]);
  // Nothing Select all could take: the line never talks about a button that isn't there, ticked or not.
  const old = await cards(a, [link("hero", 1), link("price", 1)].join(" "));
  assert.equal(a.button(old(), "Select all"), null); assert.match(a.label(old()), /Decide one at a time: 1 and 2 \(changed since this message\)/); assert.doesNotMatch(a.label(old()), /Select all/);
  // All of them money: they can still be taken together.
  const m = await group(t, { keys: ["hero", "price"], set: (by) => { for (const item of Object.values(by)) item.card.stake = { kind: "money", text: "About $400." }; } });
  m.a.button(m.draw(), "Select all").props.onClick(); assert.deepEqual(m.ticked(), ["hero", "price"]); assert.match(m.a.label(m.draw()), /before you approve: 1 and 2 \(money or risk\)/);
});

test("24 in one message, 19 with money or risk and five linked only through their review, are ticked together and sent only by Approve", async (t) => {
  const keys = ["hero", "price", ...Array.from({ length: 22 }, (_, n) => `step${n + 3}`)], named = keys.slice(0, 19);
  const g = await group(t, { keys, set: (by) => { for (const key of named) by[key].card.stake = { kind: key === "hero" ? "risk" : "money", text: "About $400." }; } }), { a } = g;
  const draw = await cards(a, [...named.map((key) => `https://app.black4.ai/r/rv_bakery?v=1&item=${key}`), "https://app.black4.ai/r/rv_bakery?v=1"].join(" "));
  assert.match(a.label(draw()), /24 decisions/); assert.match(a.label(draw()), /Look at these before you approve: 1 to 19 \(money or risk\)\./); assert.doesNotMatch(a.label(draw()), /leaves out|one at a time/);
  a.button(draw(), "Select all").props.onClick();
  clock(t); await pass(t);
  assert.ok(a.button(draw(), "Approve 24")); assert.match(a.label(draw()), /1 to 24 selected/); assert.match(a.label(draw()), /1 to 19 \(money or risk\)/); assert.deepEqual(g.sent(), [], "Select all sends nothing");
  a.button(draw(), "Approve 24").props.onClick(); for (let i = 0; i < 6; i += 1) await settle();
  assert.deepEqual(g.sent(), [], "nor does Approve, until its Undo has passed"); await pass(t); await pass(t);
  assert.deepEqual(g.sent().map(([key]) => key).sort(), [...keys].sort());
});

test("Select all leaves out a revised whole-review item when its only direct link has no version", async (t) => {
  const base = "https://app.black4.ai/r/rv_bakery";
  const old = base + "?v=1", bare = base + "?item=hero", price = base + "?v=2&item=price", current = base + "?v=2&item=hero";
  for (const [label, links, both] of [
    ["old whole review first", [old, bare, price], false],
    ["unversioned item first", [bare, old, price], false],
    ["price stays open", [price, old, bare], false],
    ["current item explicitly linked", [old, bare, price, current], true],
    ["only an unversioned item", [bare, price], true],
  ]) await t.test(label, async (t) => {
    const a = await app(t, { stateful: true, tool: noJobs });
    a.reviews.review.version = 2;
    for (const item of a.reviews.review.items) item.version = 2;
    const draw = await cards(a, links.join(" "));
    if (!both && links[0] !== price) assert.match(a.label(draw()), /Changed since this message/);
    clock(t);
    a.button(draw(), "Select all").props.onClick();
    a.button(draw(), /^Approve [0-9]/).props.onClick();
    await settled(draw);
    await pass(t);
    assert.deepEqual(decided(a).map(c => [c.args.itemKey, c.args.version]).sort(), both ? [["hero", 2], ["price", 2]] : [["price", 2]]);
  });
});

test("the last ticked decision keeps its money warning while the other receipt is shown", async (t) => {
  const g = await group(t, { keys: ["hero", "price"], set: (by) => {
    by.price.card.stake = { kind: "money", text: "About $400." };
  } }), { a, draw } = g;
  clock(t);
  assert.match(a.label(draw()), /2 \(money or risk\)/);
  a.button(draw(), "Approve").props.onClick();
  g.tick("price");
  await pass(t);
  assert.deepEqual(g.sent(), [["hero", "approved"]]);
  assert.ok(a.button(draw(), "Approve 1"));
  assert.match(a.label(draw()), /2 \(money or risk\)/);
});

test("a message keeps every decision linked in its first 12 reviews", async (t) => {
  const a = await app(t);
  const many = a.registered.accessory.component({ message: { content: Array.from({ length: 14 }, (_, n) => `https://app.black4.ai/r/rv_${n}?v=1&item=a https://app.black4.ai/r/rv_${n}?v=1&item=b`).join(" ") }, open: () => true });
  assert.equal(many.props.urls.length, 24); assert.ok(many.props.urls.every((url) => !/rv_1[23]\b/.test(url)));
});

test("one that changed while it was being saved says so by its number", async (t) => {
  const g = await group(t, { keys: ["hero", "price"], reviews: { decide: ["stale_review"] } }), { a, draw } = g;
  g.tick("price"); clock(t); a.button(draw(), "Approve 1").props.onClick(); for (let i = 0; i < 6; i += 1) await settle(); await pass(t);
  assert.match(a.label(draw()), /2: Changed since you picked it\. Open it to read the new version\./);
});

test("one that didn't save says so by its number, and stays to be tried again", async (t) => {
  const g = await group(t, { keys: ["hero", "price", "footer"], reviews: { decide: ["forbidden"] } }), { a, draw } = g;
  g.tick("price"); clock(t);
  a.button(draw(), "Approve 1").props.onClick(); for (let i = 0; i < 6; i += 1) await settle(); await pass(t);
  assert.match(a.label(draw()), /2: Didn't save\. Open it to try again\./); assert.match(a.label(draw()), /3 decisions/);
});

test("the queue the badge polls carries each review's capture into the queue rows, from _meta", async (t) => {
  const a = await app(t);
  const queueView = () => a.expand(a.registered.panel.component({ target: "https://app.black4.ai/reviews" }));
  queueView();
  await settle(); await settle();
  const view = queueView();
  const picture = a.find(view, (node) => node.type === "img" && /^data:image\/png;base64,|^https:\/\//.test(String(node.props.src)));
  assert.ok(picture, "a row shows the review's capture");
  assert.ok(a.reviews.calls.some((call) => call.name === "get_review_file" && call.args.path === "_captures/menu-1440.jpg"), "read through the MCP");
  assert.match(String(picture.props.src), /^data:image\//, "the MCP read it, so the grant link itself is not what the row shows");
});

test("the open review shows its whole question, stake and action; the bar keeps its buttons; no stand-in stake", async (t) => {
  const a = await app(t);
  const stake = "Sets the plan for about $2,400 of promotion spend across both shops, which replaces the tune-up offer approved in the original review's October 19 to November 30 window and moves the Saturday clinics to Sundays.";
  const action = "Accept this document as feedback only. This does not authorize publication, campaign launches, spending, or changes to customer tools. Request changes to have the owning agent revise this document.";
  const question = "Accept the winter service report as the plan for the next six weeks of tune-up promotions across both shops, starting with the Sunday clinics?";
  const [hero, price] = a.reviews.review.items;
  Object.assign(hero, { action, card: { ...hero.card, question, stake: { kind: "money", text: stake } },
    madeBy: `gpt-6 · Wren via agent [nostr:${"cd".repeat(32)}]`,
    producer: { agent: "Wren", agentKey: null, model: "gpt-6", effort: null, app: "agent", person: "ops@example.test", verified: { person: true, agentKey: false } } });
  Object.assign(price, { card: null, action: "Accept these notes." });
  const view = await a.shown();
  const bar = a.find(view, (node) => node.props?.["aria-label"] === "Decision");
  const words = a.label(bar);
  assert.ok(words.includes(stake), "the whole stake");
  assert.ok(words.includes(action), "the whole action");
  for (const verdict of ["Approve", "Ask for changes", "Reject"]) assert.ok(a.button(bar, verdict), `${verdict} is in the bar`);
  // Nothing in the bar or the heading is cut to a line count or an ellipsis.
  const heading = a.find(view, (node) => node.type === "h2" && a.label(node) === question);
  assert.ok(heading, "the whole question");
  const styles = JSON.stringify([bar, heading]);
  assert.doesNotMatch(styles, /ellipsis|LineClamp|"nowrap"/);
  // A long status scrolls inside the bar instead of pushing the buttons off screen.
  const status = a.find(bar, (node) => node.props?.["aria-live"] === "polite");
  assert.equal(status.props.style.overflowY, "auto");
  assert.ok(status.props.style.maxBlockSize);
  // The app and the person are in Details, which names no "agent" app and does not repeat the raw madeBy.
  assert.doesNotMatch(a.label(view), /gpt-6/);
  assert.doesNotMatch(a.label(view), /via agent|nostr:/);
  assert.doesNotMatch(a.label(view), /via agent|nostr:/);
  // An item with no stake and no facts gets no stake line, not the business name.
  const plain = await a.shown("https://app.black4.ai/r/rv_bakery?v=1&item=price");
  const plainBar = a.find(plain, (node) => node.props?.["aria-label"] === "Decision");
  assert.doesNotMatch(a.label(plainBar), /Crumb/);
  assert.ok(a.label(plainBar).includes("Accept these notes."));
});

test("every Review has the same sections before you decide, and one the agent left out says so", async (t) => {
  const SECTIONS = ["Why now", "What's at stake", "If you approve", "If you ask for changes", "If you reject", "Open questions"];
  const a = await app(t);
  const [hero, price] = a.reviews.review.items;
  Object.assign(hero, { card: { question: "Publish the winter menu?", whyNow: "The menu starts Monday.", stake: { kind: "customers", text: "About 4,000 visitors a week" }, ifYes: "The new menu is live on Monday.", ifNo: "Last year's menu stays up.", openQuestions: 2, recommend: { answer: "yes", why: "The photos are ready." } }, brief: { why: "A longer reason." } });
  Object.assign(price, { card: null, brief: null, action: "Accept these notes." });
  const rowsOf = (view) => { const all = a.label(view); return SECTIONS.map((name) => all.indexOf(name)); };
  let view = await a.shown();
  for (const words of ["The menu starts Monday.", "About 4,000 visitors a week", "The new menu is live on Monday.", "Last year's menu stays up.", "2 on the page itself.", "The agent recommends", "Yes: The photos are ready."]) assert.ok(a.label(view).includes(words), words);
  assert.deepEqual(rowsOf(view), [...rowsOf(view)].sort((x, y) => x - y)); assert.ok(!rowsOf(view).includes(-1));
  view = await a.shown("https://app.black4.ai/r/rv_bakery?v=1&item=price");
  assert.ok(!rowsOf(view).includes(-1), "the same sections");
  assert.match(a.label(view), /Why now\s*The agent didn't say\.[\s\S]*If you approve\s*Accept these notes\.[\s\S]*Open questions\s*None listed\./);
});

test("a waiting Review says its job has moved on since it was written, and nothing when it hasn't", async (t) => {
  const a = await app(t);
  assert.doesNotMatch(a.label(await a.shown()), /since this was written/i);
  const b = await app(t);
  const hours = (n) => new Date(Date.now() - n * 3_600_000).toISOString();
  b.reviews.review.newerWork = { job: { id: "sw_menu", name: "Winter menu launch" }, updates: 2, latest: { text: "Two prices changed.", at: hours(2) }, review: null };
  assert.match(b.label(await b.shown()), /Since this was written\s*Winter menu launch has 2 updates since, the latest 2 hours ago\. “Two prices changed\.”[\s\S]*2 updates since this was written[\s\S]*Approve/);
  const c = await app(t);
  c.reviews.review.newerWork = { job: { id: "sw_menu", name: "Weekly menu check" }, updates: 0, latest: null, review: { assetId: "rv_next", publishedAt: hours(3) } };
  assert.match(c.label(await c.shown()), /Weekly menu check ran again and sent in another Review 3 hours ago\.[\s\S]*Newer Review since this was written[\s\S]*Approve/);
  const d = await app(t);
  Object.assign(d.reviews.review.items[0], { decidable: false, status: "decided", decision: { verdict: "approved", decidedAt: hours(1) } });
  d.reviews.review.newerWork = b.reviews.review.newerWork;
  assert.doesNotMatch(d.label(await d.shown()), /since this was written/i, "a decided Review is a record");
});

test("an open decision says what approving writes to and which of the review's decisions it is", async (t) => {
  const a = await app(t);
  const [hero, price] = a.reviews.review.items;
  Object.assign(hero, { change: { method: "PUT", endpoint: "/admin/api/2025-01/pages/7.json", connector: "shopify", connection: "crumb-shop", lines: [], more: 0 } });
  Object.assign(price, { workType: "document_feedback" });
  let view = await a.shown();
  assert.match(a.label(view), /Updates Shopify/, "the system, from the pinned request");
  assert.ok(a.find(view, (node) => node.type === "img" && /^data:image\/svg\+xml;base64,/.test(node.props?.src ?? "")), "with Shopify's own mark beside it");
  assert.match(a.label(view), /Decision 1 of 2 in Winter menu/, "one review, two decisions: this is the first");
  view = await a.shown("https://app.black4.ai/r/rv_bakery?v=1&item=price");
  assert.match(a.label(view), /Writes nothing/, "feedback on a document writes nothing");
  assert.match(a.label(view), /Decision 2 of 2 in Winter menu/);
});

test("feedback you started is still there when you come back to the decision, and Cancel lets it go", async (t) => {
  const PRICE = "https://app.black4.ai/r/rv_bakery?v=1&item=price";
  const a = await app(t, { stateful: true });
  const box = (view) => a.find(view, (node) => node.type === "textarea");
  a.button(await a.shown(), "Ask for changes").props.onClick(); await settle();
  box(a.panel()).props.onChange({ target: { value: "Use the summer photo" } }); await settle();
  assert.equal(box(await a.shown(PRICE)), null, "another decision starts clean");
  a.panel(); await settle(); a.panel(); await settle();
  assert.equal(box(a.panel())?.props.value, "Use the summer photo");
  a.button(a.panel(), "Cancel").props.onClick(); await settle();
  await a.shown(PRICE); a.panel(); await settle(); a.panel(); await settle();
  assert.equal(box(a.panel()), null);
  assert.equal(decided(a).length, 0);
});

test("the Customer menu: every business the server counts, with its count; choosing one asks the server and opens its first decision", async (t) => {
  const businesses = [
    { businessId: "business-crumb", businessName: "Crumb & Co", decisions: 47 },
    { businessId: "business-dune", businessName: "Dune Kites", decisions: 9 },
  ];
  const a = await app(t, { reviews: { businesses } });
  a.page(); await settle(); await settle();
  const view = a.page();
  const picker = a.find(view, (node) => node.props?.role === "combobox" && node.props["aria-label"] === "Customer");
  assert.ok(picker, "the Customer menu, beside Goal");
  const options = [];
  (function walk(node) { if (!node || typeof node !== "object") return; if (node.props?.role === "option") options.push(node); for (const child of node.children ?? []) walk(child); })(view);
  assert.deepEqual(options.map((option) => a.label(option)).filter((words) => /customers|Crumb|Dune/.test(words)), ["All customers · 2", "Crumb & Co · 47", "Dune Kites · 9"],
    "the server's counts, including a business the capped list doesn't hold");
  options.find((option) => option.props["data-value"] === "business-crumb").props.onClick();
  a.page(); await settle(); await settle();
  assert.deepEqual(a.reviews.calls.filter((call) => call.name === "review_queue").map((call) => call.args).at(-1), { businessId: "business-crumb", embed: false, kind: "review", sort: "assigned_first" }, "the server filters by business");
  assert.match(a.label(a.page()), /Change the hero\?/, "its first decision opens");
});

test("the page: its title drawn as Buzz's pages draw theirs, and the Customer and Goal menus kept above the scrolling list", async (t) => {
  const SPRING = { path: "goals/spring-orders.md", title: "More spring orders" };
  const a = await app(t, { reviews: { goals: { hero: [SPRING], price: [] }, businesses: [
    { businessId: "business-crumb", businessName: "Crumb & Co", decisions: 2 }, { businessId: "business-dune", businessName: "Dune Kites", decisions: 9 }] } });
  a.page(); await settle(); await settle();
  const view = a.page();
  const label = a.find(view, (node) => node.props?.className === "panel-header-label");
  assert.ok(label, "the page title sits in Buzz's panel-header-label, inset with its icon");
  assert.equal(a.label(label), "Reviews");
  const region = a.find(view, (node) => node.props?.role === "region" && node.props["aria-label"] === "Decisions waiting");
  const [pinned, scrolling] = region.children.filter(Boolean);
  assert.equal(scrolling.props.style.overflow, "auto", "the list scrolls");
  assert.notEqual(pinned.props.style?.overflow, "auto", "the menus don't scroll with it");
  const menus = (node) => { const out = []; (function walk(n) { if (!n || typeof n !== "object") return; if (n.props?.role === "combobox") out.push(n.props["aria-label"]); for (const c of n.children ?? []) walk(c); })(node); return out; };
  assert.deepEqual(menus(pinned), ["Customer", "Goal"]);
  assert.deepEqual(menus(scrolling), [], "and only once");
});

test("every Reviews header can sign out, and the side panel has a close button", async (t) => {
  const a = await app(t);
  await settle();
  let view = a.page();
  assert.match(a.label(view), /operator@example\.test/, "the page names who is signed in");
  const signOut = a.button(view, "Sign out");
  assert.ok(signOut, "Sign out sits in the page header");
  assert.match(signOut.props.title, /operator@example\.test/);
  // The side panel's queue has it too (no room for the address there).
  const inMenu = (view) => a.button(view, "More") && a.find(view, (node) => node.props?.role === "menuitem" && /Sign out of operator@example\.test/.test(a.label(node)));
  assert.ok(inMenu(a.panel("https://app.black4.ai/reviews")), "Sign out is in the side panel's More menu");
  // A review opened straight into the side panel keeps it in its own header.
  assert.ok(inMenu(await a.shown()), "and in a side-panel review's");
  // Buzz draws a "side" panel under whatever is already open and gives it no close button.
  assert.equal(a.registered.panel.channelPlacement, "tab");
  signOut.props.onClick();
  await settle(); await settle();
  view = a.page();
  assert.equal(a.button(view, "Sign out"), null, "gone once signed out");
  assert.ok(a.button(view, "Sign in to Black 4"), "Sign in in its place");
});

test("in a community recorded for one business, Reviews opens on that business; elsewhere it narrows nothing", async (t) => {
  const listeners = new Set();
  let origin = "wss://crumb.communities.example.test";
  const relay = { snapshot: () => ({ status: "ready", origin }), subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
  const businesses = { businesses: [
    { businessId: "business-crumb", name: "Crumb & Co", status: "active", buzzCommunity: { communityId: "relay:wss://crumb.communities.example.test/", name: "Crumb" } },
    { businessId: "business-a", name: "A", status: "active", buzzCommunity: { communityId: "relay:wss://shared.communities.example.test/", name: "Shared" } },
    { businessId: "business-b", name: "B", status: "active", buzzCommunity: { communityId: "relay:wss://shared.communities.example.test/", name: "Shared" } },
  ] };
  const tool = (message) => message.params?.name === "list_businesses" ? { result: { content: [{ type: "text", text: JSON.stringify({ data: businesses }) }] } } : null;
  const a = await app(t, { relay, tool });
  await settle(); await settle();
  const scoped = () => a.reviews.calls.filter((call) => call.name === "review_queue" && call.args?.businessId);
  a.page(); await settle();
  assert.deepEqual(scoped().map((call) => call.args.businessId), ["business-crumb"], "opens on the community's one business");

  // A community several businesses share narrows nothing: the filter goes back to every business.
  const before = scoped().length;
  origin = "wss://shared.communities.example.test";
  for (const fn of listeners) fn();
  await settle(); await settle();
  a.page(); await settle();
  assert.equal(scoped().length, before, "no business-scoped read in a shared community");
});

test("the side panel follows the open community too, and names a business with nothing waiting", async (t) => {
  let origin = "wss://crumb.communities.example.test";
  const listeners = new Set();
  const relay = { snapshot: () => ({ status: "ready", origin }), subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); } };
  const businesses = { businesses: [
    { businessId: "business-crumb", name: "Crumb & Co", status: "active", buzzCommunity: { communityId: "relay:wss://crumb.communities.example.test/", name: "Crumb" } },
    { businessId: "business-quiet", name: "Quiet Bakery", status: "active", buzzCommunity: { communityId: "relay:wss://quiet.communities.example.test/", name: "Quiet" } },
  ] };
  const tool = (message) => message.params?.name === "list_businesses" ? { result: { content: [{ type: "text", text: JSON.stringify({ data: businesses }) }] } } : null;
  const a = await app(t, { relay, tool });
  await settle(); await settle();
  const scoped = () => a.reviews.calls.filter((call) => call.name === "review_queue" && call.args?.businessId).map((call) => call.args.businessId);
  a.panel("https://app.black4.ai/reviews"); await settle();
  assert.ok(scoped().includes("business-crumb"), "the channel's queue opens on the community's business");

  // A community whose one business has nothing waiting names it, not "this business".
  origin = "wss://quiet.communities.example.test";
  for (const fn of listeners) fn();
  await settle(); await settle();
  const page = a.page(); await settle();
  assert.match(a.label(a.page()), /Quiet Bakery/, "named from list_businesses");
  assert.doesNotMatch(a.label(page), /this business/);
});

test("a link opened while the community's business is still being looked up keeps what it opened", async (t) => {
  const relay = { snapshot: () => ({ status: "ready", origin: "wss://crumb.communities.example.test" }), subscribe: () => () => {} };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const businesses = { businesses: [{ businessId: "business-crumb", name: "Crumb & Co", status: "active", buzzCommunity: { communityId: "relay:wss://crumb.communities.example.test/", name: "Crumb" } }] };
  const tool = (message) => message.params?.name === "list_businesses"
    ? gate.then(() => ({ result: { content: [{ type: "text", text: JSON.stringify({ data: businesses }) }] } })) : null;
  const a = await app(t, { relay, tool });
  await settle();
  // A sidebar row opens Reviews on another business before the answer arrives.
  a.expand({ type: a.registered.page.component, props: { navigation: { entryId: "e1", target: { route: { version: 1, params: { business: "business-other" } } } } }, children: [] });
  await settle();
  release(); await settle(); await settle();
  a.page(); await settle();
  const scoped = a.reviews.calls.filter((call) => call.name === "review_queue" && call.args?.businessId).map((call) => call.args.businessId);
  assert.ok(scoped.includes("business-other"), "the link's business is read");
  assert.ok(!scoped.includes("business-crumb"), "the late answer does not take it over");
});

test("focus: a link to one decision opens it across the whole page; Show list brings the queue back; a plain visit keeps the queue", async (t) => {
  const a = await app(t);
  await settle();
  let view = a.page(); await settle(); await settle();
  view = a.page();
  const list = (node) => a.find(node, (n) => n.props?.role === "region" && n.props["aria-label"] === "Decisions waiting");
  assert.ok(list(view), "a plain visit shows the queue beside the decision");
  assert.ok(a.button(view, "Hide list"), "and offers to hide it");
  // Full view, a sidebar row or a notification: one decision, the whole width.
  a.expand({ type: a.registered.page.component, props: { navigation: { entryId: "e2", target: { route: { version: 1, params: { business: "business-crumb", asset: "rv_bakery", item: "hero" } } } } }, children: [] });
  await settle(); await settle();
  view = a.page();
  assert.equal(list(view), null, "the queue is hidden");
  const show = a.find(view, (n) => n.type === "button" && /^Show list/.test(a.label(n)));
  assert.ok(show, "Show list is offered");
  assert.equal(show.props["aria-keyshortcuts"], "L");
  show.props.onClick();
  await settle();
  view = a.page();
  assert.ok(list(view), "Show list brings the queue back");
});

test("Back restores the decision reached with Next, while a fresh visit opens the original link", async (t) => {
  const a = await app(t);
  const params = { business: "business-crumb", asset: "rv_bakery", item: "hero" };
  const visit = (entryId) => a.expand({ type: a.registered.page.component,
    props: { navigation: { entryId, target: { route: { version: 1, params } } } }, children: [] });
  await settle();
  visit("one"); await settle(); await settle();
  a.page(); await settle();
  const first = visit("one");
  assert.match(a.label(first), /Change the hero\?/);
  a.button(first, "Next decision (J)").props.onClick();
  assert.match(a.label(a.page()), /Change the price\?/);
  visit("two"); await settle();
  assert.match(a.label(a.page()), /Change the hero\?/);
  visit("one"); await settle();
  assert.match(a.label(a.page()), /Change the price\?/);
  assert.deepEqual(decided(a), []);
});

test("a link to an earlier version says that a newer one is open, on the page and beside the chat, and only then", async (t) => {
  const NEWER = /Your link is to version 1\. This is version 3, the newest\./;
  for (const [what, link, review, item, says] of [
    ["the decision changed", { item: "hero", v: "1" }, 3, 3, true],
    ["its agent left this decision alone", { item: "hero", v: "1" }, 3, 1, false],
    ["the whole review moved on", { v: "1" }, 3, 1, true],
    ["nothing newer", { item: "hero", v: "3" }, 3, 3, false],
    ["a link with no version", { item: "hero" }, 3, 3, false],
    ["a version that is no number", { item: "hero", v: "one" }, 3, 3, false],
  ]) await t.test(what, async (t) => {
    const a = await app(t, { stateful: true }), { business, ...params } = { business: "business-crumb", asset: "rv_bakery", ...link };
    a.reviews.review.version = review; a.reviews.review.items[0].version = item;
    assert.ok(a.registered.page.route.validate({ business, ...params }));
    const page = () => a.expand({ type: a.registered.page.component, props: { navigation: { entryId: "e1", target: { route: { version: 1, params: { business, ...params } } } } }, children: [] });
    page(); await settled(page);
    assert.match(a.label(page()), /Change the hero\?/);
    assert.equal(NEWER.test(a.label(page())), says, "on the page");
    a.button(page(), "Next decision (J)").props.onClick();
    assert.doesNotMatch(a.label(page()), /Your link is to version/, "it speaks of the decision the link opened, not of the next one");
    const target = new URL("https://app.black4.ai/r/rv_bakery"); for (const [key, value] of Object.entries(link)) target.searchParams.set(key, value);
    const panel = () => a.expand({ type: a.registered.panel.component, props: { target: target.href }, children: [] });
    panel(); await settled(panel);
    assert.equal(NEWER.test(a.label(panel())), says, "beside the chat");
  });
});

test("a missing linked decision cannot offer approval of the first one instead", async (t) => {
  const a = await app(t);
  const panel = await a.shown(LINK.replace("item=hero", "item=removed"));
  assert.match(a.label(panel), /This decision is no longer available/);
  assert.equal(a.button(panel, "Approve"), null);
});

test("the shelf action names the whole review before a click", async (t) => {
  const a = await app(t, { reviews: { shelf: true } });
  const panel = await a.shown();
  assert.ok(a.button(panel, "Shelve whole review"));
  assert.equal(a.button(panel, "Shelve"), null);
  assert.equal(a.reviews.calls.some(c => c.name === "shelve_review"), false);
});

test("focus inside a business: a link to one decision takes the whole page, and the list can be hidden and shown; a plain visit keeps the queue", async (t) => {
  const a = await app(t, { stateful: true });
  await settle();
  const business = { businessId: "business-crumb", name: "Crumb & Co" };
  // Each is its own place in the page, as Buzz mounts it.
  const at = (params) => () => a.expand({ type: a.registered.page.component, props: { workspaceBusiness: business, params }, children: [] });
  const list = (node) => a.find(node, (n) => n.props?.role === "region" && n.props["aria-label"] === "Decisions waiting");
  const linked = at({ asset: "rv_bakery", item: "hero" });
  linked(); await settle(); await settle();
  let view = linked();
  assert.equal(list(view), null, "the queue is hidden");
  a.find(view, (n) => n.type === "button" && /^Show list/.test(a.label(n))).props.onClick();
  view = linked();
  assert.ok(list(view), "Show list brings the queue back");
  a.button(view, "Hide list").props.onClick();
  assert.equal(list(linked()), null, "and Hide list puts it away again");
});

test("a review opened beside the chat has Full view, which opens that decision across the page", async (t) => {
  const opened = [];
  const a = await app(t, { stateful: true, navigation: { snapshot: () => null, subscribe: () => () => {}, open: async (target) => { opened.push(target); return { status: "opened" }; } } });
  await settle();
  a.panel(); await settle(); await settle();
  const full = a.button(a.panel(), "Full view");
  assert.ok(full, "offered in the panel's own bar");
  full.props.onClick();
  await settle();
  assert.deepEqual(opened.map((target) => [target.pageId, target.route.params]), [["reviews", { business: "business-crumb", asset: "rv_bakery", item: "hero", v: "1" }]]);
});

test("Black 4 system object reviews identify the target by text alone in queue and detail views", async (t) => {
  const { BLACK4_MARK } = await freshPlugin();
  const a = await app(t);
  const [hero] = a.reviews.review.items;
  Object.assign(hero, {
    workType: "document_feedback",
    card: { ...hero.card, area: "Agent jobs" },
    targets: [{ provider: "black4", label: "Black 4", objectLabel: "Jobs", isBlack4System: true }],
  });
  const detail = await a.shown();
  assert.match(a.label(detail), /Updates Black 4 · Jobs/, "detail view explicitly identifies the Black 4 system object");
  const detailLogos = a.all(detail, (node) => node?.type === "img" && node.props?.src === BLACK4_MARK);
  assert.equal(a.label(detail).match(/Updates Black 4 · Jobs/g).length, 1, "said once, under the title");
  assert.equal(detailLogos.length, 0);

  a.page();
  await settle();
  await settle();
  const queueView = a.page();
  assert.match(a.label(queueView), /Updates Black 4 · Jobs/, "queue shows the Black 4 system object label");
  const queueLogos = a.all(queueView, (node) => node?.type === "img" && node.props?.src === BLACK4_MARK);
  assert.equal(queueLogos.length, 0);
});

test("Reviews does not register a redundant Decisions sidebar section", async (t) => {
  const sidebarSections = [];
  const a = await app(t, {
    sidebarSections: {
      register: (section) => { sidebarSections.push(section); return () => {}; },
      registerCard: (section) => { sidebarSections.push(section); return () => {}; },
    },
  });
  assert.equal(sidebarSections.find((s) => s.id === "decisions"), undefined, "Decisions sidebar section is not registered");
  assert.ok(a.registered.page, "Reviews page remains registered");
  assert.ok(a.registered.panel, "Reviews panel remains registered");
  assert.ok(a.registered.accessory, "inline review cards remain registered");
});

// ---- Follow-up: approved work that isn't finished, apart from the decisions ----
const REPORT = "Blocked: writing metafield custom.menu_line returned 409 because the published theme revision no longer matches the approved one.";
const followUps = (count, extra = {}) => Array.from({ length: count }, (_, n) => ({ decisionId: `dec_f${n}`, businessId: "business-crumb", businessName: "Crumb & Co",
  assetId: `rv_follow${n}`, key: "main", title: `Approved change ${n + 1}`, age: `${n + 1}d`, note: REPORT, waitingOn: n ? null : "Menu agent", ...extra }));
const lanes = (a, view) => a.all(view, (node) => node.props?.role === "tab").map((node) => a.label(node));
const lane = (a, view, name) => a.find(view, (node) => node.props?.role === "tab" && a.label(node).startsWith(name));

test("nothing to decide: the list says so and points to the unfinished approved work, which keeps its own list", async (t) => {
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, total: 0, listed: 0, reviews: [], blocked: followUps(19), blockedTotal: 19 }) });
  await settle();
  let view = a.page(); await settle();
  view = a.page();
  assert.deepEqual(lanes(a, view), ["To decide · 0", "Not finished · 19"]);
  assert.equal(a.label(view).match(/Nothing to decide/g).length, 1, "said once");
  assert.doesNotMatch(a.label(view), /All caught up/, "not while approved work is unfinished");
  assert.doesNotMatch(a.label(view), /Approved change/, "approved work is not among the decisions");
  assert.match(a.label(view), /19 approved items aren't finished yet\./);
  a.button(view, "See follow-up").props.onClick();
  view = a.page();
  assert.match(a.label(view), /Already approved\. An agent still has to finish these\./);
  assert.equal(a.all(view, (node) => /^Approved change \d+$/.test(a.label(node)) && !node.children.some((child) => child?.type)).length > 18, true, "every one listed");
  assert.match(a.label(view), /Waiting on Menu agent/);
  assert.doesNotMatch(a.label(view), /metafield|409/, "the technical report stays out of the list");
});

test("both lists: every row leads with a tile, and the long text stays for the opened item", async (t) => {
  const long = "Publish the spring menu page with the new sourdough range, updated allergens and the catering call to action";
  const brief = "The spring menu changed on Monday and the page still shows winter items, so customers ask for bread the bakery no longer makes and leave.";
  const item = (key, title, extra) => ({ key, version: 1, title, action: "x", age: "2d", brief, ...extra });
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, reviews: [{ ...queue.reviews[0], assetId: "rv_rows", title: "Spring menu", items: [
    item("a", long, { workType: "storefront_content", targets: [{ key: "shopify", name: "Shopify" }] }), item("b", "Import contacts", { workType: "crm_update" }), item("c", "No kind at all", {}) ] }],
  blocked: followUps(3).map((entry, n) => ({ ...entry, title: n ? "Same title" : long, reviewTitle: `Job review: Sweep ${n} (v2)`, ...(n ? {} : { targets: [{ key: "shopify", name: "Shopify" }] }) })), blockedTotal: 3 }) });
  await settle();
  a.page(); await settle();
  const tiles = (view, count) => {
    const rows = a.all(view, (node) => node.type === "button" && a.all(node, (child) => child.type === "strong").length === 1 && /\d (day|hour|min)|\dd/.test(a.label(node)));
    assert.equal(rows.length, count);
    for (const row of rows) assert.ok(a.all(row, (node) => node.type === "img" || node.type === "svg").length >= 1, `a leading tile: ${a.label(row)}`);
    return rows.map((row) => a.label(row)).join("\n");
  };
  const decide = tiles(a.page(), 3);
  assert.match(decide, /Publish the spring menu page with the new sourdough range, updated…/);
  assert.doesNotMatch(decide, /no longer makes|call to action/, "the rest is on the opened item");
  lane(a, a.page(), "Not finished").props.onClick();
  const follow = tiles(a.page(), 3);
  assert.match(follow, /Sweep 1 · No agent assigned/); assert.match(follow, /Sweep 2 · No agent assigned/, "two with one title are told apart");
  assert.doesNotMatch(follow, /Sweep 0|call to action|409/);
});

test("old approved work can be taken off Not finished: ticked, asked once, then gone from the list and its count", async (t) => {
  const removed = new Set(), refuse = new Set(["rv_follow2"]), asked = [];
  const old = followUps(3).map((entry) => ({ ...entry, version: 2, attempt: null }));
  // Reported as not finished, though its change ran, may have run, or the server doesn't say.
  const sent = ["ran", "uncertain", undefined].map((attempt, n) => ({ ...followUps(1)[0], assetId: `rv_sent${n}`, decisionId: `dec_x${n}`, title: `Sent change ${n + 1}`, version: 1, attempt }));
  const quiet = ["ran", "uncertain", null].map((attempt, n) => ({ ...followUps(1)[0], assetId: `rv_quiet${n}`, decisionId: `dec_q${n}`, title: `Quiet change ${n + 1}`, version: 1, status: attempt ? "pending" : "in_progress", attempt }));
  const here = (entries) => entries.filter((entry) => !removed.has(entry.assetId));
  const a = await app(t, { stateful: true,
    queue: (queue) => ({ ...queue, total: 0, listed: 0, reviews: [], blocked: [...here(old), ...sent], blockedTotal: here(old).length + 40, stalled: here(quiet), stalledTotal: here(quiet).length }),
    tool: (message) => {
      if (message.params?.name !== "withdraw_review_item") return undefined;
      const args = message.params.arguments; asked.push(args);
      if (refuse.has(args.assetId)) return { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "review_execution_running", message: "A provider attempt is running." } }) }] } };
      removed.add(args.assetId);
      return { result: { content: [{ type: "text", text: JSON.stringify({ data: { assetId: args.assetId, version: args.version, itemKey: args.itemKey, withdrawn: true } }) }] } };
    } });
  await settle(); a.page(); await settle();
  lane(a, a.page(), "Not finished").props.onClick();
  const boxes = (view) => a.all(view, (node) => /^Select (Approved|Quiet|Sent) change/.test(node.props?.["aria-label"] ?? node.props?.label ?? "")).map((node) => node.props["aria-label"] ?? node.props.label);
  let view = a.page();
  assert.deepEqual([...new Set(boxes(view))], ["Select Approved change 1", "Select Approved change 2", "Select Approved change 3", "Select Quiet change 3"], "a change that ran still owes its report");
  assert.match(a.label(view), /Sent change 1.*?Ran · Waiting on Menu agent.*Sent change 2.*?We're not sure it went out · Waiting on Menu agent/);
  a.button(view, "Select the 3 that never ran").props.onClick();
  view = a.page();
  assert.match(a.label(view), /3 selected/);
  a.button(view, "Remove 3").props.onClick();
  view = a.page();
  assert.match(a.label(view), /Remove these 3\? No agent will do them, and you can't undo this\. The approval stays on record under Decided\./);
  assert.equal(asked.length, 0, "asked first");
  a.button(view, "Remove 3").props.onClick();
  await settle(); await settle();
  assert.deepEqual(asked.map(({ reason, onlyIfNotRun, ...args }) => args).sort((x, y) => (x.assetId < y.assetId ? -1 : 1)), old.map(({ businessId, assetId, key, version }) => ({ businessId, assetId, version, itemKey: key })));
  assert.ok(asked.every((args) => args.onlyIfNotRun === true), "Black 4 checks again that it never ran");
  view = a.page();
  assert.doesNotMatch(a.label(view), /Approved change [12]/);
  assert.match(a.label(view), /Approved change 3/, "the one Black 4 refused stays, and says why");
  assert.match(a.label(view), /1 couldn't be removed\. A provider attempt is running\./);
  assert.deepEqual(lanes(a, view), ["To decide · 0", "Not finished · 44"]);
  assert.equal(decided(a).length, 0);
  // An agent said it started this one, so some of it may be live: said before it goes, counted beside what never began.
  const tick = () => a.find(a.page(), (node) => node.props?.role === "checkbox" && node.props["aria-label"] === "Select Quiet change 3").props.onClick({ stopPropagation() {} });
  tick();
  a.button(a.page(), "Remove 2").props.onClick();
  assert.match(a.label(a.page()), /Remove these 2\? .*An agent had started 1 of them, so some of that may already be live\./);
  a.button(a.page(), "Cancel").props.onClick();
  a.button(a.page(), "Clear").props.onClick();
  tick();
  a.button(a.page(), "Remove 1").props.onClick();
  assert.match(a.label(a.page()), /Remove “Quiet change 3”\? .*An agent had started it, so some of it may already be live\./);
});

test("only finished work: All caught up, and no Follow-up tab", async (t) => {
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, total: 0, listed: 0, reviews: [] }) });
  await settle();
  a.page(); await settle();
  const view = a.page();
  assert.deepEqual(lanes(a, view), []);
  assert.match(a.label(view), /All caught up/);
});

test("the next decision opens at its top, and coming back to a decision opens it where it was read", async (t) => {
  const a = await app(t, { stateful: true });
  await settle();
  a.page(); await settle(); a.page(); await settle();
  const title = (view) => a.label(a.find(view, (n) => n.type === "button" && n.props["aria-current"])) || a.label(view);
  /** The open decision's own scrolling box, as the browser would attach it. */
  const reader = (view, node) => {
    const body = a.all(view, (n) => n.props?.onWheel && n.props.onScroll).at(-1);
    assert.ok(body, "the open decision keeps its place");
    body.props.ref(node);
    return { node, to(top) { node.scrollTop = top; body.props.onScroll({ target: node, currentTarget: node }); } };
  };
  const box = { scrollTop: 0 };
  let view = a.page();
  const before = title(view);
  reader(view, box).to(300);
  reader(a.page(), box);
  assert.equal(box.scrollTop, 300, "drawing again moves nothing");
  // Back from a job or a conversation: Reviews is drawn afresh.
  const fresh = () => a.expand({ type: a.registered.page.component, props: { key: "again" }, children: [] });
  fresh(); await settle(); fresh(); await settle();
  const again = reader(fresh(), { scrollTop: 0 });
  assert.equal(again.node.scrollTop, 300, "back where it was read");
  a.button(a.page(), "Next decision (J)").props.onClick();
  await settle(); a.page(); await settle();
  view = a.page();
  assert.notEqual(title(view), before, "another decision is open");
  reader(view, box);
  assert.equal(box.scrollTop, 0, "it opens at its top");
});

test("looking at Follow-up keeps the open decision, its Undo and the count", async (t) => {
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, blocked: followUps(2), blockedTotal: 44 }) });
  await settle();
  await settled(() => a.page());
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  let view = a.page();
  assert.deepEqual(lanes(a, view), ["To decide · 2", "Not finished · 44"], "the server's count, not the two it listed");
  a.button(view, "Approve").props.onClick();
  lane(a, a.page(), "Not finished").props.onClick();
  view = a.page();
  assert.match(a.label(view), /Change the hero\?/, "the decision stays open beside the list");
  assert.match(a.label(view), /Showing 2 of 44\./);
  assert.match(a.label(view), /Approving in 8 s/);
  a.button(view, "Undo").props.onClick();
  t.mock.timers.tick(9000); await settle();
  assert.equal(decided(a).length, 0, "Undo still undoes");
  lane(a, a.page(), "To decide").props.onClick();
  view = a.page();
  assert.ok(a.button(view, "Approve"), "and the decision is still there to make");
});

test("an approved item that couldn't finish explains itself in a sentence; the agent's report is one click away", async (t) => {
  const a = await app(t, { queue: (queue) => ({ ...queue, reviews: [], total: 0, blocked: followUps(1, { assetId: "rv_bakery", key: "hero" }) }) });
  Object.assign(a.reviews.review.items[0], { decidable: false, status: "decided",
    decision: { verdict: "approved", decidedAt: "2026-11-18T00:00:00Z", executionStatus: "blocked", releaseOutcome: "did_not_go_live", completedAt: null, reviewer: "Sam Rivera", feedback: null, executedBy: null } });
  const view = await a.shown();
  const words = a.label(view);
  assert.match(words, /Approved by Sam Rivera · couldn't finish/);
  assert.match(words, /The agent couldn't make this change, so it isn't live\. Your team's approval is saved, so there's nothing to decide here\. Waiting on Menu agent\./);
  assert.equal(a.button(view, "Approve"), null);
  // Nothing is left to decide: the reasons stay, closed, without the answers nobody gave.
  assert.doesNotMatch(words, /Before you decide|If you reject|If you ask for changes/);
  assert.equal(a.find(view, (node) => node.type === "button" && a.label(node) === "Why this came up").props["aria-expanded"], false);
  const report = a.find(view, (node) => node.type === "button" && a.label(node) === "What the agent reported");
  assert.ok(report);
  assert.equal(report.props["aria-expanded"], false, "closed until asked for");
});

test("a workspace follow-up keeps its item across panel changes and Back clears the item", async (t) => {
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, blocked: followUps(2), blockedTotal: 2 }) });
  let commands;
  const registerCommands = next => { commands = next; };
  const props = { workspaceBusiness: { businessId: "business-crumb" }, registerCommands };
  const page = () => a.expand({ type: a.registered.page.component, props, children: [] });
  await settle(); page(); await settle(); page(); await settle();
  assert.deepEqual(commands.getParams(), {}, "the automatic preview does not hide the list on a small screen");
  lane(a, page(), "Not finished").props.onClick();
  const row = a.find(page(), node => node.type === "button" && a.label(node).includes("Approved change 2"));
  row.props.onClick();
  const view = page();
  assert.ok(a.find(view, n => n.props?.["aria-label"] === "More"));
  const params = commands.getParams();
  assert.deepEqual(params, { lane: "follow", asset: "rv_follow1", item: "main" });
  const panel = () => a.expand({ type: a.registered.panel.component, props: { ...props, params,
    target: "https://app.black4.ai/r/rv_follow1?business=business-crumb&item=main" }, children: [] });
  const back = a.find(panel(), n => n.type === "button" && a.label(n).trim() === "All reviews");
  back.props.onClick();
  assert.ok(lane(a, panel(), "Not finished"));
  assert.deepEqual(commands.getParams(), { lane: "follow" });
  assert.equal(decided(a).length, 0);
});

test("the side panel decides several at once: pick, Approve 2, one Undo for both", async (t) => {
  const a = await app(t, { stateful: true, tool: noJobs });
  // Mounted as Buzz mounts it, so what is picked is kept from one render to the next.
  const panel = () => a.expand({ type: a.registered.panel.component, props: { target: "https://app.black4.ai/reviews" }, children: [] });
  panel(); await settle(); await settle();
  let view = panel();
  const picks = () => a.all(view, (node) => node.props?.role === "checkbox" && /^Select /.test(node.props["aria-label"] ?? ""));
  assert.equal(picks().length, 2, "every decision can be picked");
  assert.equal(a.button(view, "Approve 2"), null, "nothing to press until something is picked");
  for (let n = 0; n < 2; n++) { picks()[n].props.onClick({ stopPropagation() {} }); view = await settled(panel); }
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  a.button(view, "Approve 2").props.onClick();
  for (let n = 0; n < 6; n++) await settle();
  view = panel();
  assert.match(a.label(view), /Approving 2 in \d+ s/);
  assert.equal(decided(a).length, 0, "nothing is sent while Undo is there");
  a.button(view, "Undo").props.onClick();
  t.mock.timers.tick(9000);
  for (let n = 0; n < 4; n++) await settle();
  assert.equal(decided(a).length, 0, "one Undo stops both");
});

test("the message card: plain chat messages return null immediately with zero hooks or store subscriptions", async (t) => {
  const a = await app(t, { stateful: true });
  const plain = a.registered.accessory.component({ message: { id: "m1", content: "Just a normal chat message" }, open: () => true });
  assert.equal(plain, null, "plain chat message returns null directly without mounting a subscribed child");
  const optOutEl = a.registered.accessory.component({ message: { id: "m2", content: `${LINK}&card=0` }, open: () => true });
  assert.equal(optOutEl?.type?.name, "ReviewWakerNote", "card=0 review link mounts only the lightweight waker note, never the subscribed card body");
  assert.equal(a.expand(optOutEl), null, "card=0 review link renders nothing");
  const activeEl = a.registered.accessory.component({ message: { id: "m3", content: LINK }, open: () => true });
  assert.equal(activeEl?.type?.name, "ReviewMessageCardBody", "expandable /r/ link mounts the subscribed decision card body");
});

test("the Job and Label menus: the server narrows, nothing from outside shows or can be picked meanwhile, and both screens have them", async (t) => {
  const JOB_HERO = { id: "sw_hero", name: "Homepage refresh" }, JOB_PRICE = { id: "sw_price", name: "Price watch" }, STORE = { id: "jl_store", name: "Storefront" };
  const jobOf = { hero: JOB_HERO, price: JOB_PRICE };
  const serve = (value, args) => {
    const keep = (key) => (!args.job || jobOf[key].id === args.job) && (!args.label || key === "hero");
    const reviews = value.reviews.map((review) => ({ ...review, items: review.items.filter((item) => keep(item.key)) })).filter((review) => review.items.length);
    const total = reviews.flatMap((review) => review.items).length;
    const row = (it, reviews) => ({ ...it, reviews, mine: 0 });
    return { ...value, reviews, total, listed: total, ...(args.job ? { job: args.job } : {}), ...(args.label ? { label: args.label } : {}),
      jobs: args.label ? [row(JOB_HERO, 1)] : [row(JOB_HERO, 1), row(JOB_PRICE, 1)], labels: [row(STORE, args.job === JOB_PRICE.id ? 0 : 1)] };
  };
  const a = await app(t, { stateful: true, queue: serve});
  a.panel("https://app.black4.ai/reviews"); await settle(); await settle();
  const all = (node, test, out = []) => { if (node && typeof node === "object") { if (test(node)) out.push(node); for (const child of node.children ?? []) all(child, test, out); } return out; };
  const menus = (view) => all(view, (node) => node.props?.role === "combobox").map((node) => node.props["aria-label"]);
  const option = (view, id) => all(view, (node) => node.props?.role === "option" && node.props["data-value"] === id)[0];
  const reads = () => a.reviews.calls.filter((call) => call.name === "review_queue").map((call) => call.args);
  const panel = () => a.panel("https://app.black4.ai/reviews");
  assert.match(a.label(panel()), /All jobs Homepage refresh Price watch/, "none is yours: no number under Assigned to me");
  a.button(panel(), "All").props.onClick();
  for (const draw of [panel, () => a.page()]) {
    draw(); await settle();
    let view = draw();
    assert.deepEqual(menus(view), ["Job", "Label"], "no goal here, so no Goal menu");
    assert.match(a.label(view), /All jobs.*Homepage refresh · 1.*Price watch · 1/);
    assert.match(a.label(view), /All labels.*Storefront · 1/);
    option(view, "sw_price").props.onClick();
    view = draw();
    assert.deepEqual(menus(view), ["Job", "Label"], "the menus stay while the answer is on its way");
    if (draw === panel) assert.doesNotMatch(a.label(view), /Change|To decide ·/, "no decision from outside the job shows until it arrives");
    await settle(); await settle();
    view = draw();
    assert.equal(reads().at(-1).job, "sw_price", "the server filters: the queue is capped");
    const region = a.find(view, (node) => node.props?.role === "region") ?? view;
    assert.doesNotMatch(a.label(region), /Change (the )?hero/, "only that job's");
    assert.match(a.label(region), /Change price/);
    assert.deepEqual(menus(view), ["Job", "Label"], "a menu with nothing left behind it stays put");
    assert.match(a.label(view), /All labels All labels Storefront (?!·)/, "nothing this job made has the label: still offered, with no number");
    option(view, "all").props.onClick();
    draw(); await settle(); await settle();
    view = draw();
    option(view, "jl_store").props.onClick();
    draw(); await settle(); await settle();
    view = draw();
    assert.equal(reads().at(-1).label, "jl_store");
    assert.equal(option(view, "sw_price"), undefined);
    all(view, (node) => node.props?.role === "option" && node.props["data-value"] === "all")[1].props.onClick();
    draw(); await settle(); await settle();
  }
  const badge = a.expand({ type: a.registered.page.badge, props: {}, children: [] });
  assert.match(JSON.stringify(badge), /2 decisions waiting/, "a narrowed answer never becomes the badge's count");
});

test("a job's decisions that don't arrive say so and can be tried again", async (t) => {
  let down = false, whole = false;
  const a = await app(t, { stateful: true, queue: (value, args) => {
    if (args.job && down) throw new Error("down");
    if (whole) return value;
    return { ...value, jobs: [{ id: "sw_hero", name: "Homepage refresh", reviews: 1, mine: 0 }], ...(args.job ? { job: args.job } : {}) };
  } });
  const panel = () => a.panel("https://app.black4.ai/reviews");
  panel(); await settle(); await settle();
  const option = (node, id) => { if (!node || typeof node !== "object") return null; if (node.props?.role === "option" && node.props["data-value"] === id) return node; for (const child of node.children ?? []) { const found = option(child, id); if (found) return found; } return null; };
  down = true;
  option(panel(), "sw_hero").props.onClick();
  panel(); for (let n = 0; n < 4; n++) await settle();
  const view = panel();
  assert.match(a.label(view), /Could not load decisions\./);
  assert.ok(option(view, "all"), "and the menu is still there to leave by");
  down = false; whole = true;
  a.button(view, "Try again").props.onClick();
  for (let n = 0; n < 4; n++) await settle();
  assert.match(a.label(panel()), /Could not load decisions\./, "a whole queue is never shown as one job's");
  whole = false;
  a.button(panel(), "Try again").props.onClick();
  for (let n = 0; n < 4; n++) await settle();
  assert.match(a.label(panel()), /Change hero/);
});

test("the Label menu shows whenever the server sends labels, even with no labelled job behind the decisions waiting", async (t) => {
  const labels = [{ id: "jl_ads", name: "Google Ads", reviews: 0, mine: 0 }];
  const a = await app(t, { stateful: true, queue: (value, args) => ({ ...value, labels,
    ...(args.label ? { label: args.label, reviews: [], total: 0, listed: 0 } : {}) }) });
  const panel = () => a.panel("https://app.black4.ai/reviews");
  const option = (node, id) => { if (!node || typeof node !== "object") return null; if (node.props?.role === "option" && node.props["data-value"] === id) return node; for (const child of node.children ?? []) { const found = option(child, id); if (found) return found; } return null; };
  panel(); await settle(); await settle();
  a.button(panel(), "All").props.onClick();
  assert.match(a.label(panel()), /All labels All labels Google Ads (?!·)/);
  option(panel(), "jl_ads").props.onClick();
  panel(); for (let n = 0; n < 4; n++) await settle();
  const view = panel();
  assert.match(a.label(view), /Nothing to decide for Google Ads/);
  assert.ok(option(view, "all"), "and the menu is still there to leave by");
});

test("with nothing waiting at all there is no Label menu to choose from", async (t) => {
  const a = await app(t, { stateful: true, queue: (value) => ({ ...value, reviews: [], total: 0, listed: 0, labels: [{ id: "jl_ads", name: "Google Ads", reviews: 0, mine: 0 }] }) });
  a.panel("https://app.black4.ai/reviews"); await settle(); await settle();
  assert.doesNotMatch(a.label(a.panel("https://app.black4.ai/reviews")), /All labels/);
});

test("a message's reviews open together in the side panel: just those, all of them picked at once, then approved", async (t) => {
  let narrowed = true;
  const a = await app(t, { stateful: true, queue: (value, args) => {
    const [own] = value.reviews, [item] = own.items;
    const all = { reviews: [...value.reviews, { ...own, assetId: "rv_other", items: [{ ...item, key: "other", title: "Other decision" }] }], total: 3, listed: 3 };
    if (!args.only) return { ...value, ...all };
    return { ...value, ...(narrowed ? { only: true } : all) };
  }, tool: noJobs });
  const panel = () => a.expand({ type: a.registered.panel.component, props: { target: "https://app.black4.ai/reviews?only=rv_bakery,%3Cbad%3E&pick=rv_bakery~hero&pick=rv_bakery~price&pick=rv_other~other" }, children: [] });
  narrowed = false;
  panel(); for (let n = 0; n < 4; n++) await settle();
  assert.match(a.label(panel()), /Could not load decisions\./, "a whole queue is never shown as one message's");
  narrowed = true;
  a.button(panel(), "Try again").props.onClick();
  for (let n = 0; n < 8; n++) { await settle(); panel(); }
  const asked = a.reviews.calls.filter((call) => call.name === "review_queue").at(-1).args;
  assert.deepEqual([asked.order, asked.only, asked.kind], [["rv_bakery"], true, "review"]);
  let view = panel();
  assert.match(a.label(view), /From this message/);
  assert.match(a.label(view), /Change hero/);
  assert.doesNotMatch(a.label(view), /Other decision|All jobs|Assigned to me/, "nothing else, and no menus over a list this short");
  a.button(view, "Select all").props.onClick();
  view = panel();
  assert.equal(a.button(view, "Select all"), null);
  assert.ok(a.button(view, "Approve 2"));
  a.button(view, "Show every review").props.onClick();
  view = panel();
  assert.equal(a.button(view, "Approve 2"), null, "what was picked belonged to the other list");
  assert.doesNotMatch(a.label(view), /From this message/);
});

test("inline chat report cards show Mark read / Done instead of Approve / Reject, clear on Done, and never wake chat", async (t) => {
  const reportMarks = [];
  const relayPosts = [];
  const reportState = { read: false, done: false };
  const a = await app(t, {
    stateful: true,
    relay: {
      subscribe: () => () => {},
      snapshot: () => ({}),
      sendMessage: async (event) => { relayPosts.push(event); return { ok: true }; },
      publish: async (event) => { relayPosts.push(event); return { ok: true }; },
    },
    tool: (message) => {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (name === "mark_report") {
        reportMarks.push(args);
        if (args.as === "new") { reportState.read = false; reportState.done = false; }
        else { reportState.read = true; if (args.as === "done") reportState.done = true; }
        return { result: { structuredContent: { data: { ok: true, businessId: args.businessId, reviewId: args.reviewId, ...reportState } },
          content: [{ type: "text", text: JSON.stringify({ ok: true, ...reportState }) }] } };
      }
      return { result: {} };
    },
  });
  // Configure the fake review as a read-only report (matching live open_review with reviewKind: "report").
  a.reviews.review = {
    ...a.reviews.review,
    assetId: "rv_report1",
    title: "Weekly Sales Summary",
    reviewKind: "report",
    report: { read: false, done: false },
    focusItemKey: "document-feedback",
    items: [{
      ...a.reviews.review.items[0],
      key: "document-feedback",
      title: "Weekly Sales Summary",
      workType: "document_feedback",
      reviewType: "report",
      action: "Accept this document as feedback only.",
      brief: { reviewType: "report", why: "Weekly recap", expectedResult: "Read only", before: "Prior week", after: "Revenue up 12%." },
      card: null,
      decidable: true, // even when open_review still sets decidable: true for legacy callers
      reviewUrl: "https://app.black4.ai/r/rv_report1?v=1&item=document-feedback",
    }],
  };
  const reportUrl = "https://app.black4.ai/r/rv_report1?v=1";
  const renderCard = () => a.expand({
    type: a.registered.accessory.component,
    props: { message: { id: "m_rep", content: `Here is the weekly report:\n${reportUrl}`, authorId: "agent_pub", channelId: "ch1" }, open: () => true },
    children: [],
  });
  renderCard();
  for (let n = 0; n < 5; n++) await settle();
  let view = renderCard();
  const text = a.label(view);
  assert.match(text, /Weekly Sales Summary/);
  assert.match(text, /A report: nothing to approve/);
  assert.equal(a.button(view, "Approve"), null, "reports must never render Approve");
  assert.equal(a.button(view, "Ask for changes"), null, "reports must never render Ask for changes");
  assert.equal(a.button(view, "Reject"), null, "reports must never render Reject");
  assert.doesNotMatch(text, /If you approve/, "reports must never show BeforeDeciding approval copy");
  assert.ok(a.button(view, "Mark read"), "unread report offers Mark read");
  assert.ok(a.button(view, "Done"), "unread report offers Done");

  // Mark read updates badge to Read without clearing the card or waking chat.
  a.button(view, "Mark read").props.onClick();
  for (let n = 0; n < 4; n++) await settle();
  assert.deepEqual(reportMarks, [{ businessId: "business-crumb", reviewId: "rv_report1", as: "read" }]);
  view = renderCard();
  assert.equal(a.button(view, "Mark read"), null, "already-read report hides Mark read");
  assert.match(a.label(view), /Read · A report: nothing to approve/);
  assert.ok(a.button(view, "Done"));

  // Side panel (ReviewItem) on the same report link also shows Done, never Approve.
  const panelView = () => a.expand({ type: a.registered.panel.component, props: { target: reportUrl }, children: [] });
  panelView();
  for (let n = 0; n < 4; n++) await settle();
  const side = panelView();
  assert.equal(a.button(side, "Approve"), null, "side panel for a report must never render Approve");
  assert.ok(a.button(side, "Done"), "side panel for a report renders Done");

  // Clicking Done on the inline card calls mark_report("done"), clears the inline card from chat, and triggers zero decisions or wakes.
  a.button(view, "Done").props.onClick();
  for (let n = 0; n < 4; n++) await settle();
  assert.deepEqual(reportMarks.at(-1), { businessId: "business-crumb", reviewId: "rv_report1", as: "done" });
  assert.equal(renderCard(), null, "a report marked Done clears from chat");
  assert.equal(decided(a).length, 0, "marking a report Read/Done must never call decide_review_item");
  assert.equal(relayPosts.length, 0, "marking a report Read/Done must never trigger an approval wake ping in chat");
});

test("a Viewer without work:request makes zero mark_report calls and sees no Done or New marks on inline cards, side panel, or Reports page", async (t) => {
  const reportMarks = [];
  const viewerBootstrap = {
    viewer: { kind: "customer", email: "viewer@crumb.example", businesses: [{ businessId: "business-crumb", name: "Crumb", role: "business-viewer" }] },
    screens: { "business-crumb": { views: ["home", "jobs", "context", "reviews", "reports", "work", "company", "you"], can: ["business:view", "reviews:view"] } },
  };
  const a = await app(t, {
    stateful: true,
    http: (input) => {
      if (new URL(input.url).pathname === "/api/v1/client/bootstrap") {
        return { status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(viewerBootstrap) };
      }
      return undefined;
    },
    tool: (message) => {
      const name = message.params?.name;
      const args = message.params?.arguments ?? {};
      if (name === "mark_report") {
        reportMarks.push(args);
        return { result: { isError: true, content: [{ type: "text", text: JSON.stringify({ error: { code: "tool_not_found" } }) }] } };
      }
      if (name === "list_businesses") return { result: { structuredContent: { data: { businesses: [{ businessId: "business-crumb", name: "Crumb" }] } } } };
      if (name === "list_reviews") {
        return { result: { structuredContent: { data: { reviews: [{ id: "rv_vrep", title: "Weekly Sales Summary", kind: "report", updatedAt: "2026-12-31T10:00:00Z", read: false, done: false }] } } } };
      }
      return { result: {} };
    },
  });
  a.reviews.review = {
    ...a.reviews.review,
    assetId: "rv_vrep",
    title: "Weekly Sales Summary",
    reviewKind: "report",
    report: { read: false, done: false },
    focusItemKey: "document-feedback",
    items: [{
      ...a.reviews.review.items[0],
      key: "document-feedback",
      title: "Weekly Sales Summary",
      workType: "document_feedback",
      reviewType: "report",
      action: "Read only.",
      brief: { reviewType: "report", why: "Weekly recap", expectedResult: "Read only", before: "Prior week", after: "Nothing changes" },
      card: null,
      decidable: false,
      reviewUrl: "https://app.black4.ai/r/rv_vrep?v=1&item=document-feedback",
    }],
  };
  const reportUrl = "https://app.black4.ai/r/rv_vrep?v=1";
  const renderCard = () => a.expand({
    type: a.registered.accessory.component,
    props: { message: { id: "m_vrep", content: `Report:\n${reportUrl}`, authorId: "agent_pub", channelId: "ch1" }, open: () => true },
    children: [],
  });
  renderCard();
  for (let n = 0; n < 5; n++) await settle();
  const card = renderCard();
  assert.equal(a.button(card, "Done"), null, "Viewer inline report card hides Done");
  assert.equal(a.button(card, "Mark read"), null, "Viewer inline report card hides Mark read");

  const panelView = () => a.expand({ type: a.registered.panel.component, props: { target: reportUrl }, children: [] });
  panelView();
  for (let n = 0; n < 4; n++) await settle();
  const side = panelView();
  assert.equal(a.button(side, "Done"), null, "Viewer side panel report hides Done");
  assert.equal(a.button(side, "Mark read"), null, "Viewer side panel report hides Mark read");

  const renderReports = () => a.expand({ type: a.registered.reportsPage.component, props: {}, children: [] });
  renderReports();
  for (let n = 0; n < 5; n++) await settle();
  const reportsView = renderReports();
  const reportsText = a.label(reportsView);
  assert.match(reportsText, /Weekly Sales Summary/);
  assert.doesNotMatch(reportsText, /\b1 new\b|\bNew\b/, "Viewer Reports page hides New chip and count");
  assert.equal(a.button(reportsView, "Done"), null, "Viewer Reports page hides Done");
  const badge = a.expand({ type: a.registered.reportsPage.badge, props: {}, children: [] });
  assert.equal(badge, null, "Viewer Reports dock badge stays hidden");
  assert.equal(reportMarks.length, 0, "Viewer triggers zero mark_report calls across every surface");
});

test("inline chat report cards still detect reports on older servers without reviewKind", async (t) => {
  const a = await app(t, { stateful: true });
  a.reviews.review = {
    ...a.reviews.review,
    assetId: "rv_legacy_rep",
    title: "Legacy Report",
    focusItemKey: "document-feedback",
    items: [{
      ...a.reviews.review.items[0],
      key: "document-feedback",
      title: "Legacy Report",
      workType: "document_feedback",
      action: "Accept this document as feedback only.",
      brief: { why: "Summary", expectedResult: "Read only", before: "", after: "Details" },
      card: null,
      decidable: true,
      reviewUrl: "https://app.black4.ai/r/rv_legacy_rep?v=1&item=document-feedback",
    }],
  };
  const url = "https://app.black4.ai/r/rv_legacy_rep?v=1";
  const renderCard = () => a.expand({
    type: a.registered.accessory.component,
    props: { message: { id: "m_leg", content: url }, open: () => true },
    children: [],
  });
  renderCard();
  for (let n = 0; n < 5; n++) await settle();
  const view = renderCard();
  assert.equal(a.button(view, "Approve"), null, "legacy report without reviewKind still never shows Approve");
  assert.ok(a.button(view, "Done"), "legacy report without reviewKind still shows Done");
});

// ---- Decided and Shelved: what was decided, and what was set aside -------------
const pastTool = (answers, seen = []) => (message) => {
  const { name, arguments: args } = message.params ?? {};
  if (name !== "review_decision_history" && name !== "shelved_reviews") return undefined;
  seen.push({ name, args });
  const value = answers[name](args);
  return { result: { structuredContent: { data: value }, content: [{ type: "text", text: JSON.stringify({ data: value }) }] } };
};
const madeDecision = (extra = {}) => ({ id: "dec_1", assetId: "rv_bakery", itemKey: "hero", version: 1, title: "Change the hero", reviewTitle: "Winter menu", workType: "storefront_content", verdict: "approved",
  feedback: null, reviewer: "Sam Rivera", decidedAt: new Date().toISOString(), status: "blocked", outcome: null, note: null, evidence: [], completedAt: null, waitingOn: "Menu agent", withdrawn: false, superseded: false, test: false, ...extra });

test("one business's Reviews lists what was decided and what was shelved, narrows it, and opens the work", async (t) => {
  const seen = [];
  const a = await app(t, { stateful: true, tool: pastTool({
    review_decision_history: () => ({ businessId: "business-crumb", decisions: [madeDecision()], next: null }),
    shelved_reviews: () => ({ businessId: "business-crumb", reviews: [{ assetId: "rv_bakery", title: "Summer idea", version: 1, takeaway: null, items: 1, job: null, shelved: { at: new Date().toISOString(), by: "Sam Rivera", note: "Wait for the budget" } }], next: null }),
  }, seen) });
  let commands;
  const props = { workspaceBusiness: { businessId: "business-crumb" }, registerCommands: (next) => { commands = next; } };
  const page = () => a.expand({ type: a.registered.page.component, props, children: [] });
  await settle(); page(); await settle(); page(); await settle();
  assert.deepEqual(lanes(a, page()), ["To decide · 2", "Decided", "Shelved"], "no Not finished while nothing is");
  assert.equal(seen.length, 0, "neither is read until it is opened");

  lane(a, page(), "Decided").props.onClick();
  page(); await settle();
  let view = page();
  assert.deepEqual(seen[0], { name: "review_decision_history", args: { businessId: "business-crumb", period: "30" } });
  assert.match(a.label(view), /Today/); assert.match(a.label(view), /Change the hero/); assert.match(a.label(view), /Couldn't finish/); assert.match(a.label(view), /Waiting on Menu agent/);
  const row = a.find(view, (node) => node.type === "button" && a.label(node).includes("Couldn't finish"));
  row.props.onClick();
  page(); await settle(); page();
  assert.deepEqual(commands.getParams(), { lane: "decided", asset: "rv_bakery", item: "hero" }, "the panel and the page open on the same decision");
  assert.equal(decided(a).length, 0);

  lane(a, page(), "Shelved").props.onClick();
  page(); await settle();
  view = page();
  assert.equal(seen.at(-1).name, "shelved_reviews");
  assert.match(a.label(view), /Summer idea/); assert.match(a.label(view), /“Wait for the budget”/);
  // Beside a conversation it opens on the same list.
  const panel = () => a.expand({ type: a.registered.panel.component, props: { ...props, params: { lane: "shelved" }, target: "https://app.black4.ai/reviews?business=business-crumb" }, children: [] });
  panel(); await settle(); panel(); await settle();
  assert.match(a.label(panel()), /Summer idea/);
});

test("with every customer's decisions on screen there is no past list to open: both are one business's", async (t) => {
  const a = await app(t, { stateful: true });
  await settle(); a.page(); await settle(); a.page(); await settle();
  assert.deepEqual(lanes(a, a.page()), []);
});

test("a decision made here reaches an open Decided list", async (t) => {
  const seen = [];
  const a = await app(t, { stateful: true, tool: pastTool({ review_decision_history: () => ({ businessId: "business-crumb", decisions: [], next: null }) }, seen) });
  const page = () => a.expand({ type: a.registered.page.component, props: { workspaceBusiness: { businessId: "business-crumb" } }, children: [] });
  await settle(); await settled(page);
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  a.button(page(), "Approve").props.onClick();
  lane(a, page(), "Decided").props.onClick();
  page(); await settle(); page();
  const before = seen.length;
  t.mock.timers.tick(8100); await settle(); await settle();
  assert.equal(decided(a).length, 1);
  page(); await settle();
  assert.equal(seen.length, before + 1, "read again once it is saved");
});

for (const where of ["page", "panel"]) test(`the Reviews ${where} with none of yours says how many the server counts for the team`, async (t) => {
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, total: 107, listed: 50, truncated: true,
    reviews: queue.reviews.map((review) => ({ ...review, assignedToMe: false, assigneeUserId: null, assigneeName: null })) }) });
  const view = () => a.expand({ type: a.registered[where].component, props: where === "panel" ? { target: "https://app.black4.ai/reviews" } : {}, children: [] });
  await settle(); view(); await settle();
  const said = a.label(view());
  assert.match(said, /Nothing assigned to you/);
  assert.match(said, /107 waiting for the team\./);
  assert.doesNotMatch(said, /Decide some to see the rest/);
});

test("what approving allows gets its own line beside the buttons before it gets narrow; a short status doesn't", async (t) => {
  const a = await app(t);
  await settle(); a.page(); await settle();
  const bar = (view) => a.find(view, (node) => node.props?.["aria-label"] === "Decision").children.find((node) => node?.props?.["aria-live"]);
  const asks = await a.shown();
  assert.match(a.label(bar(asks)), /Update the bakery's menu page\./, "the whole of what is approved, beside the choice");
  assert.equal(bar(asks).props.style.flex, "1 1 22rem");
  a.button(asks, "Approve").props.onClick();
  assert.equal(bar(a.panel()).props.style.flex, "1 1 8rem");
  a.button(a.panel(), "Undo").props.onClick();
});

test("an open decision is counted out of as many as the tab says, though the server lists only the first", async (t) => {
  const a = await app(t, { stateful: true, queue: (queue) => ({ ...queue, total: 107, listed: 50, truncated: true }) });
  await settle(); a.page(); await settle(); a.page(); await settle();
  a.button(a.page(), "All").props.onClick(); await settle();
  const said = a.label(a.page());
  assert.match(said, /107 waiting/); assert.match(said, /\b1 of 107\b/);
});

test("Back after choosing a customer keeps the decision that opened, not the one before it", async (t) => {
  const businesses = [{ businessId: "business-crumb", businessName: "Crumb & Co", decisions: 2 }, { businessId: "business-dune", businessName: "Dune Kites", decisions: 9 }];
  const a = await app(t, { stateful: true, reviews: { businesses } });
  const params = { business: "business-crumb", asset: "rv_bakery", item: "hero" };
  const visit = async (entryId) => {
    let view;
    for (let i = 0; i < 4; i++) {
      view = a.expand({ type: a.registered.page.component, props: { navigation: { entryId, target: { route: { version: 1, params } } } }, children: [] });
      await settle();
    }
    return view;
  };
  a.button(await visit("one"), "Next decision (J)").props.onClick();
  const stepped = await visit("one");
  assert.match(a.label(stepped), /Change the price\?/);
  a.find(stepped, (node) => node.type === "button" && /^Show list/.test(a.label(node))).props.onClick();
  a.find(await visit("one"), (node) => node.props?.role === "option" && /^All customers/.test(a.label(node))).props.onClick();
  assert.match(a.label(await visit("one")), /Change the hero\?/, "the first decision opens");
  await visit("two");
  assert.match(a.label(await visit("one")), /Change the hero\?/, "and Back returns to it");
});

const PROBLEM = "The payment provider refuses saved cards.";
const bar = (a, view) => a.find(view, (node) => node.props?.["aria-label"] === "Decision");
const settled = async (draw, times = 5) => { for (let i = 0; i < times; i += 1) { draw(); await settle(); } return draw(); };

test("what could change the answer sits in the decision bar right above Approve, on every surface, and stays while Undo is there", async (t) => {
  const start = (options = {}) => app(t, { stateful: true, tool: jobsWith({ sw_1: [PROBLEM] }), ...options });
  const wire = (a) => { for (const item of a.reviews.review.items) item.job = { jobId: "sw_1", jobName: "Menu refresh" }; return a; };
  const check = (a, view, where) => {
    const strip = bar(a, view), notice = a.find(strip, (node) => node.props?.role === "status" && node.props.style?.flex === "1 0 100%");
    assert.match(a.label(notice), new RegExp(PROBLEM.replace(".", "\\.")), where);
    assert.equal(a.all(view, (node) => typeof node.type === "string" && node.props?.role === "status" && a.label(node).includes(PROBLEM)).length, 1, `${where}: said once`);
    assert.equal(a.find(notice, (node) => node.props?.style?.maxBlockSize || node.props?.style?.overflowY), null, `${where}: never capped or scrolled`);
    assert.ok(strip.children.indexOf(notice) === strip.children.findIndex((child) => a.button(child, "Approve")) - 1, `${where}: the line above the buttons`);
    assert.doesNotMatch(a.label(a.find(view, (node) => node.type === "article") ?? {}).replace(a.label(strip), ""), /refuses saved cards/, `${where}: not in the part that scrolls`);
  };
  const live = { reviews: { preview: { url: "https://content.example.test/v/preview/menu.html", contentType: "text/html" } }, browser: { available: true, View: () => ({ type: "browser-view" }) } };
  const side = wire(await start(live)); check(side, await settled(() => side.panel()), "side panel, live page");
  const page = wire(await start()); check(page, await settled(() => page.page()), "full page");
  const chat = wire(await start()); check(chat, (await cards(chat, LINK))(), "chat");
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  side.button(side.panel(), "Approve").props.onClick();
  assert.ok(side.button(side.panel(), "Undo")); assert.match(side.label(bar(side, side.panel())), /refuses saved cards/, "a problem read after the click is still seen in time");
});

test("Approve waits while the job is still being checked, for eight seconds at most, and says when it couldn't be", async (t) => {
  const slow = (key) => ({ jobId: key, jobName: "Menu" });
  for (const where of ["side panel", "full page", "chat", "several in the panel", "several on the page"]) for (const ends of ["problem", "refused", "never"]) {
    await t.test(`${where}: ${ends}`, async (t) => {
      let release; const gate = new Promise((resolve) => { release = resolve; }), answers = jobsWith({ sw_1: ends === "refused" ? null : [PROBLEM] });
      const keys = new Map();
      const a = await app(t, { stateful: true, shortcuts: { register: (key) => { keys.set(key.id, key.run); } }, tool: (message) => (message.params?.name === "get_standing_work" ? gate.then(() => answers(message)) : undefined),
        queue: (value) => ({ ...value, reviews: value.reviews.map((review) => ({ ...review, items: review.items.map((item) => ({ ...item, job: slow("sw_1") })) })) }) });
      for (const item of a.reviews.review.items) item.job = slow("sw_1");
      const several = where.startsWith("several"), words = several ? "Approve 2" : "Approve";
      t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
      const draw = where === "chat" ? await cards(a, LINK) : /page$/.test(where) ? () => a.page() : () => a.expand({ type: a.registered.panel.component, props: { target: several ? "https://app.black4.ai/reviews" : LINK }, children: [] });
      await settled(draw);
      if (several) for (const at of [0, 1]) { a.all(draw(), (node) => node.props?.role === "checkbox" && /^Select /.test(node.props["aria-label"] ?? ""))[at].props.onClick({ stopPropagation() {} }); await settled(draw); }
      t.mock.timers.tick(1500); let view = await settled(draw);
      const approve = () => a.button(draw(), words), press = () => approve().props.onClick({ preventDefault() {} });
      assert.ok(approve().props.disabled, "nothing to press while it is read"); press();
      if (!several && where !== "chat") { assert.ok(keys.get("reviews.approve")); keys.get("reviews.approve")(); }
      if (!several) assert.ok(!a.button(view, "Reject").props.disabled && !a.button(view, "Ask for changes").props.disabled, "the other answers never wait");
      t.mock.timers.tick(5000); await settled(draw); assert.deepEqual(decided(a), []); assert.ok(approve().props.disabled);
      if (ends === "never") t.mock.timers.tick(2000); else release();
      view = await settled(draw, 8);
      assert.equal(!!approve().props.disabled, several, "only individual decisions allow a warning override");
      if (several) {
        press(); view = await settled(draw);
        assert.equal(a.button(view, "Undo"), null);
        assert.ok(!a.button(view, "Reject 2").props.disabled);
      }
      if (ends === "problem") assert.match(a.label(view), /refuses saved cards/); else assert.match(a.label(view), several ? /2 of these couldn't be checked for open problems/ : /Couldn't check its job for open problems/);
      if (ends === "never") { release(); assert.match(a.label(await settled(draw, 8)), /refuses saved cards/, "an answer that comes later still shows"); }
    });
  }
});

/** A job read, then a minute passes; the next read waits for `release`. */
async function aged(t, target, updates = [], select = false) {
  const keys = new Map(), job = { jobId: "sw_1", jobName: "Menu" }, now = { reads: 0, gate: null, open: null, updates: [] };
  const a = await app(t, { stateful: true, shortcuts: { register: (key) => { keys.set(key.id, key.run); } }, tool: async (message) => { if (message.params?.name !== "get_standing_work") return undefined; now.reads += 1; await now.gate; return jobsWith({ sw_1: now.updates })(message); },
    queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}), reviews: value.reviews.map((review) => ({ ...review, items: review.items.map((item) => ({ ...item, job })) })) }) });
  for (const item of a.reviews.review.items) item.job = job;
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  const draw = () => a.expand({ type: a.registered.panel.component, props: { target }, children: [] });
  let view = await settled(draw);
  if (select) { a.button(view, "Select all").props.onClick(); view = await settled(draw); }
  t.mock.timers.tick(61_000); for (let i = 0; i < 3; i += 1) await settle();
  now.reads = 0; now.updates = updates; let release; now.gate = new Promise((resolve) => { release = resolve; });
  return { a, view, draw, keys, now, release };
}
const BOTH = "https://app.black4.ai/reviews?only=rv_bakery&pick=rv_bakery~hero&pick=rv_bakery~price";

test("a clear answer over a minute old is read again before anything is approved, and nothing is ever approved by itself after", async (t) => {
  for (const where of ["Approve", "A", "Select all", "Approve 2"]) for (const [ends, updates] of [["clear", []], ["problem", [PROBLEM]], ["refused", null]]) await t.test(`${where}: ${ends}`, async (t) => {
    const { a, draw, keys, now, release, view: first } = await aged(t, /all|2/.test(where) ? BOTH : LINK, updates, where === "Approve 2");
    let view = first;
    const press = () => (where === "A" ? keys.get("reviews.approve")() : a.button(view, where).props.onClick({ preventDefault() {} }));
    const went = () => !!(where === "Select all" ? a.button(view, "Approve 2") : a.button(view, "Undo"));
    press(); view = await settled(draw); assert.equal(now.reads, 1); assert.ok(!went(), "never on the old answer");
    if (where !== "Select all") assert.ok(a.button(view, where === "A" ? "Approve" : where).props.disabled, "and it shows that it is looking");
    release(); view = await settled(draw, 8); assert.ok(!went(), "the click before the answer is spent");
    if (ends === "problem") assert.match(a.label(view), where === "Select all" ? /leaves out 2 with an open problem/ : /refuses saved cards/);
    if (ends === "refused") assert.match(a.label(view), /couldn't be checked|Couldn't check its job/);
    if (ends !== "clear" && where === "Select all") return void assert.equal(a.button(view, "Select all"), null, "nothing left to take");
    if (ends !== "clear" && where === "Approve 2") {
      assert.ok(a.button(view, where).props.disabled);
      press(); view = await settled(draw, 8);
      return void assert.ok(!went(), "a blocked or unknown job cannot go in a batch");
    }
    press(); view = await settled(draw, 8); assert.ok(went(), "the next one, with it on screen, goes ahead");
  });
});

test("the pointer reaching the bar reads an old answer early, so one click is enough", async (t) => {
  for (const [words, target] of [["Approve", LINK], ["Approve 2", BOTH]]) await t.test(words, async (t) => {
    const { a, view, draw, now, release } = await aged(t, target, [], words === "Approve 2");
    bar(a, view).props.onPointerEnter(); release(); const ready = await settled(draw, 8);
    assert.equal(now.reads, 1); a.button(ready, words).props.onClick({ preventDefault() {} });
    assert.ok(a.button(await settled(draw, 8), "Undo")); assert.equal(now.reads, 1);
    bar(a, ready).props.onPointerEnter?.(); assert.equal(now.reads, 1, "and a fresh one isn't read again");
  });
});

test("Approve 2 still reading its reviews never lands after the person changed their mind", async (t) => {
  for (const does of ["nothing", "rejects", "opens one", "clears", "picks again"]) await t.test(does, async (t) => {
    const a = await app(t, { stateful: true, tool: noJobs, queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}) }) }), own = a.reviews.handle;
    let release; const gate = new Promise((resolve) => { release = resolve; });
    const draw = () => a.expand({ type: a.registered.panel.component, props: { target: BOTH }, children: [] });
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
    let view = await settled(draw); a.button(view, "Select all").props.onClick(); view = await settled(draw);
    a.reviews.handle = (name, args) => (name === "open_review" ? gate.then(() => own(name, args)) : own(name, args));
    a.button(view, "Approve 2").props.onClick({ preventDefault() {} }); view = await settled(draw); assert.equal(a.button(view, "Undo"), null);
    const box = () => a.find(view, (node) => node.props?.role === "checkbox" && /price/.test(node.props["aria-label"])).props.onClick({ stopPropagation() {} });
    if (does === "rejects") { a.button(view, "Reject 2").props.onClick({ preventDefault() {} }); view = draw(); a.find(view, (node) => node.type === "textarea").props.onChange({ target: { value: "Not these" } }); }
    if (does === "opens one") a.find(view, (node) => node.props?.onClick && /^Change hero/.test(a.label(node)) && node.props.role !== "checkbox").props.onClick({ stopPropagation() {} });
    if (does === "clears") a.button(view, "Clear").props.onClick({ preventDefault() {} });
    if (does === "picks again") { box(); view = draw(); box(); }
    view = await settled(draw); release(); view = await settled(draw, 10);
    if (does === "rejects") assert.ok(a.find(view, (node) => node.type === "textarea" && node.props.value === "Not these"), "what was typed stays");
    t.mock.timers.tick(8100); await settled(draw, 10);
    assert.equal(decided(a).length, does === "nothing" ? 2 : 0);
  });
});

test("deciding several takes only the versions that were picked: one that changed is left out and says so", async (whole) => {
  const start = async (t) => {
    const a = await app(t, { stateful: true, tool: noJobs, queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}) }) });
    const draw = () => a.expand({ type: a.registered.panel.component, props: { target: BOTH }, children: [] });
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
    a.button(await settled(draw), "Select all").props.onClick(); await settled(draw);
    const change = () => { const { review } = a.reviews, hero = review.items.find((item) => item.key === "hero"); review.version = 2; Object.assign(hero, { version: 2, title: "Publish a different offer", card: { ...hero.card, question: "Publish a different offer?" } }); };
    return { a, draw, change };
  };
  for (const verdict of ["approved", "rejected"]) await whole.test(`while it opens them: ${verdict}`, async (t) => {
    const { a, draw, change } = await start(t), own = a.reviews.handle; let release; const gate = new Promise((resolve) => { release = resolve; });
    a.reviews.handle = (name, args) => (name === "open_review" ? gate.then(() => own(name, args)) : own(name, args));
    if (verdict === "approved") a.button(draw(), "Approve 2").props.onClick({ preventDefault() {} });
    else { a.button(draw(), "Reject 2").props.onClick({ preventDefault() {} }); a.find(draw(), (node) => node.type === "textarea").props.onChange({ target: { value: "Not now." } }); a.all(draw(), (node) => node.type === "button" && a.label(node) === "Reject 2").at(-1).props.onClick({ preventDefault() {} }); }
    await settled(draw); change(); release();
    assert.match(a.label(await settled(draw, 10)), /Changed since you picked it: open it to read the new version/);
    t.mock.timers.tick(8100); await settled(draw, 12);
    assert.deepEqual(decided(a).map((call) => [call.args.itemKey, call.args.version, call.args.verdict]), [["price", 1, verdict]]);
  });
  await whole.test("when the list brings the new version, its tick is gone", async (t) => {
    const { a, change } = await start(t), draw = () => a.page(); await settled(draw);
    const box = (view, title) => a.all(view, (node) => node.props?.role === "checkbox" && String(node.props["aria-label"]).startsWith("Select ") && String(node.props["aria-label"]).includes(title))[0];
    for (const title of ["Change hero", "Change price"]) { box(draw(), title).props.onClick({ stopPropagation() {} }); await settled(draw); }
    assert.ok(a.button(draw(), "Approve 2")); change();
    a.button(draw(), "Refresh").props.onClick(); const view = await settled(draw, 12);
    assert.equal(a.button(view, "Approve 2"), null); assert.ok(a.button(view, "Approve 1"));
    assert.equal(box(view, "Publish a different offer").props["aria-checked"], false); assert.equal(box(view, "Change price").props["aria-checked"], true);
    box(view, "Publish a different offer").props.onClick({ stopPropagation() {} }); assert.ok(a.button(await settled(draw), "Approve 2"), "the new version can be picked itself");
  });
});

test("Select all takes only decisions the message linked whose job is known to have no open problem", async (t) => {
  const keys = ["hero", "price", "stuck", "secret", "extra"], jobs = { hero: "sw_ok", price: "sw_ok", stuck: "sw_bad", secret: "sw_no", extra: "sw_ok" };
  const start = async () => {
    const a = await app(t, { stateful: true, tool: jobsWith({ sw_ok: [], sw_bad: [PROBLEM] }),
      queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}), reviews: value.reviews.map((review) => ({ ...review, items: review.items.map((item) => ({ ...item, job: { jobId: jobs[item.key], jobName: "Menu" } })) })) }) });
    const [hero] = a.reviews.review.items;
    for (const key of ["stuck", "secret", "extra"]) a.reviews.review.items.push({ ...hero, key, title: `Change ${key}` });
    return a;
  };
  const open = (a, target) => () => a.expand({ type: a.registered.panel.component, props: { target }, children: [] });
  const linked = `https://app.black4.ai/reviews?only=rv_bakery${keys.filter((key) => key !== "extra").map((key) => `&pick=rv_bakery~${key}`).join("")}`;
  const a = await start(), draw = open(a, linked);
  let view = await settled(draw);
  assert.doesNotMatch(a.label(view), /Change extra/, "a decision of the same review the message didn't link isn't in its list");
  assert.equal(a.all(view, (node) => a.label(node) === "Open problem" && node.type === "span" && !(node.children ?? []).some((child) => child?.type && a.label(child) === "Open problem")).length, 1, "the row says so");
  assert.match(a.label(view), /Select all leaves out 1 with an open problem, and 1 that couldn't be checked for open problems\. Open each to decide\./);
  a.button(view, "Select all").props.onClick();
  view = draw();
  assert.ok(a.button(view, "Approve 2"), "hero and price");
  assert.equal(a.button(view, "Select all"), null);
  assert.doesNotMatch(a.label(bar(a, view)), /refuses saved cards/);
  // A manual pick must never allow bulk approval of a blocked item.
  a.find(view, (node) => node.props?.role === "checkbox" && /stuck/.test(node.props["aria-label"])).props.onClick({ stopPropagation() {} });
  view = draw();
  assert.ok(a.button(view, "Approve 3")); assert.match(a.label(bar(a, view)), /Open problem · Change stuck[\s\S]*refuses saved cards[\s\S]*Approve 3/);
  assert.ok(a.button(view, "Approve 3").props.disabled);
  a.button(view, "Approve 3").props.onClick({ preventDefault() {} });
  view = await settled(draw);
  assert.equal(a.button(view, "Undo"), null);
  a.button(view, "Deselect 1 to review separately").props.onClick();
  view = await settled(draw);
  assert.ok(!a.button(view, "Approve 2").props.disabled);
  assert.equal(decided(a).length, 0);
  // A list that doesn't say which decisions were linked can't be taken all at once.
  const b = await start(), old = await settled(open(b, "https://app.black4.ai/reviews?only=rv_bakery"));
  assert.equal(b.button(old, "Select all"), null); assert.match(b.label(old), /5 this message didn't link by itself/);
});

test("Open together names only decisions the message wrote out: a gone one or a whole review never stands in for another", async (t) => {
  const link = (key) => `https://app.black4.ai/r/rv_bakery?v=1${key ? `&item=${key}` : ""}`;
  const start = async (extra = []) => {
    const a = await app(t, { stateful: true, tool: noJobs, queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}) }) }), [hero] = a.reviews.review.items;
    for (const key of extra) a.reviews.review.items.push({ ...hero, key, title: `Change ${key}`, card: { ...hero.card, question: `Change the ${key}?` } });
    return a;
  };
  /** What Open together opens, then what its Select all takes. */
  const together = async (a, keys) => {
    const opened = [], draw = () => a.expand(a.registered.accessory.component({ message: { content: keys.map(link).join(" ") }, open: (url) => { opened.push(url); return true; } }));
    for (let i = 0; i < 6; i += 1) { draw(); await settle(); }
    const view = draw(), button = a.button(view, OPEN_TOGETHER);
    if (!button) return { a, view, url: null };
    button.props.onClick();
    const panel = () => a.expand({ type: a.registered.panel.component, props: { target: opened[0] }, children: [] }), listed = await settled(panel);
    a.button(listed, "Select all")?.props.onClick();
    return { a, view, url: opened[0], listed: a.label(listed), taken: a.button(panel(), /^Approve \d/) ? a.label(a.button(panel(), /^Approve \d/)) : null, picked: a.all(panel(), (node) => node.props?.role === "checkbox" && node.props["aria-checked"]).map((node) => node.props["aria-label"]) };
  };
  // A decision taken out of its review: its card says so, and nothing opens in its place.
  const gone = await together(await start(), ["removed", "price"]);
  assert.match(gone.a.label(gone.view), /This decision is no longer available/); assert.doesNotMatch(gone.a.label(gone.view), /Change the hero\?/);
  assert.equal(gone.url, null, "one decision is left, so there is nothing to open together");
  const more = await together(await start(["footer"]), ["removed", "price", "footer"]);
  assert.equal(more.url, "https://app.black4.ai/reviews?only=rv_bakery&pick=rv_bakery~price&pick=rv_bakery~footer");
  assert.doesNotMatch(more.listed, /Change hero/); assert.equal(more.picked.length, 2);
  // A review linked as a whole lists all of its own, but only what was written out can be taken together.
  const whole = await together(await start(["footer"]), ["", "price"]);
  assert.equal(whole.url, "https://app.black4.ai/reviews?only=rv_bakery&pick=rv_bakery&pick=rv_bakery~price");
  assert.match(whole.listed, /Change hero/); assert.match(whole.listed, /Change footer/); assert.match(whole.listed, /leaves out 2 this message didn't link by itself/);
  assert.equal(whole.picked.length, 1); assert.match(whole.picked[0], /price/i);
  // The same decision linked both ways was written out.
  const both = await together(await start(), ["", "hero", "price"]);
  assert.equal(both.url, "https://app.black4.ai/reviews?only=rv_bakery&pick=rv_bakery~hero&pick=rv_bakery~price");
  // Once nothing in the review waits, a link to a decision that is gone is as quiet as a decided one.
  const done = await start(); for (const item of done.reviews.review.items) Object.assign(item, { decidable: false, status: "decided", decision: { id: `d_${item.key}`, verdict: "approved", reviewer: "Sam Rivera", executionStatus: "completed", feedback: null } });
  assert.equal((await cards(done, link("removed")))(), null);
});

test("what was picked from one message never carries into the next one's list", async (t) => {
  const a = await app(t, { stateful: true, tool: noJobs, queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}) }) });
  const at = (keys) => () => a.expand({ type: a.registered.panel.component, props: { target: `https://app.black4.ai/reviews?only=rv_bakery${keys.map((key) => `&pick=rv_bakery${key}`).join("")}` }, children: [] });
  const first = at(["~hero", "~price"]); a.button(await settled(first), "Select all").props.onClick(); assert.ok(a.button(first(), "Approve 2"));
  const next = at(["", "~price"]); assert.equal(a.button(await settled(next), /^Approve \d/), null);
  a.button(next(), "Select all")?.props.onClick();
  assert.ok(a.button(next(), "Approve 1"), "only the one this message wrote out");
});

test("deciding one of a message's decisions never moves on to one it didn't link, or to another job's in the same review", async (t) => {
  const run = async (target, jobs = {}, all = false) => {
    const a = await app(t, { stateful: true, tool: noJobs, queue: (value, args) => ({ ...value, ...(args.only ? { only: true } : {}),
      // Listed from the first read, before the review itself gets it below.
      reviews: value.reviews.map((review) => (review.items.some((item) => item.key === "footer") ? review : { ...review, items: [...review.items, { ...review.items[0], key: "footer", title: "Change footer" }] })) }) }), { items } = a.reviews.review, [hero] = items;
    items.push({ ...hero, key: "footer", title: "Change footer", card: { ...hero.card, question: "Change the footer?" } });
    for (const item of items) if (jobs[item.key]) item.job = { jobId: jobs[item.key], jobName: jobs[item.key] };
    const draw = () => a.expand({ type: a.registered.panel.component, props: { target }, children: [] });
    // Showing everyone's work must not widen what a message's own list moves on to.
    if (all) { const queue = () => a.expand({ type: a.registered.panel.component, props: { target: "https://app.black4.ai/reviews" }, children: [] });
      a.button(await settled(queue), "All").props.onClick(); }
    let view = await settled(draw);
    a.find(view, (node) => node.props?.onClick && /^Change hero/.test(a.label(node)) && node.props.role !== "checkbox")?.props.onClick({ stopPropagation() {} });
    view = await settled(draw); assert.match(a.label(view), /Change the hero\?/);
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
    a.button(view, "Approve").props.onClick(); draw();
    t.mock.timers.tick(8100); for (let i = 0; i < 4; i += 1) { await settle(); draw(); }
    t.mock.timers.tick(1000); for (let i = 0; i < 4; i += 1) { await settle(); draw(); }
    t.mock.timers.reset();
    assert.deepEqual(decided(a).map((call) => call.args.itemKey), ["hero"]);
    return a.label(draw());
  };
  for (const all of [false, true]) {
    const linked = await run("https://app.black4.ai/reviews?only=rv_bakery&pick=rv_bakery~hero&pick=rv_bakery~footer", {}, all);
    assert.match(linked, /Change the footer\?/); assert.doesNotMatch(linked, /Change the price\?/);
  }
  assert.match(await run(LINK, { hero: "sw_a", price: "sw_b", footer: "sw_a" }), /Change the footer\?/, "price is another job's");
});

test("after a decision the next one is the same review's, then the same job's, and another job's never opens by itself", async (t) => {
  const a = await app(t, { stateful: true, tool: jobsWith({ sw_a: [], sw_b: [PROBLEM] }), queue: (value, args) => {
    const [own] = value.reviews.length ? value.reviews : [{ businessId: "business-crumb", businessName: "Crumb & Co", items: [] }];
    const job = (id) => ({ jobId: id, jobName: id });
    const other = (assetId, key, id) => ({ businessId: own.businessId, businessName: own.businessName, assetId, title: key, version: 1, items: [{ key, version: 1, title: `Change ${key}`, workType: "storefront_content", age: "2h", job: job(id) }] });
    // Another job's blocked email first: the queue's own order must not decide what comes next.
    const others = [other("rv_email", "email", "sw_b"), ...(a?.done ? [] : [other("rv_same", "banner", "sw_a")])].filter((review) => !a?.gone?.has(review.assetId));
    const mine = own.items.length ? [{ ...own, items: own.items.map((item) => ({ ...item, job: job("sw_a"), workType: item.key === "price" ? "pricing" : item.workType })) }] : [];
    return { ...value, total: 9, listed: 9, reviews: [others[0], ...mine, ...others.slice(1)].filter(Boolean) };
  } });
  const { review } = a.reviews, [hero] = review.items, own = a.reviews.handle;
  review.items.push({ ...hero, key: "footer", title: "Change footer", card: { ...hero.card, question: "Change the footer?" } });
  for (const item of review.items) item.job = { jobId: "sw_a", jobName: "sw_a" };
  const others = { rv_email: ["email", "sw_b"], rv_same: ["banner", "sw_a"] };
  a.reviews.handle = (name, args) => {
    const [key, job] = others[args?.assetId] ?? [];
    if (name === "decide_review_item" && key) { a.reviews.calls.push({ name, args }); a.gone = new Set([...(a.gone ?? []), args.assetId]); return said({ next: "Saved.", decision: { id: `d_${key}`, businessId: args.businessId, assetId: args.assetId, version: args.version, itemKey: args.itemKey, feedback: null, verdict: args.verdict, reviewer: "Sam Rivera", decidedAt: new Date().toISOString(), executionStatus: "pending" } }); }
    if (name !== "open_review" || !key) return own(name, args);
    return { result: { structuredContent: { data: { ...review, assetId: args.assetId, title: key, focusItemKey: key, decideIn: "card", items: [{ ...hero, decidable: true, decision: null, status: "awaiting_decision", key, title: `Change ${key}`, card: { ...hero.card, question: `Change the ${key}?` }, job: { jobId: job, jobName: job } }] } }, content: [],
      _meta: { "ai.black4/review-card": { decisionTokens: { [key]: { token: `b4rd_${key}`, version: 1, expiresAt: new Date(Date.now() + 9e5).toISOString() } }, previews: {}, beforePreviews: {} } } } };
  };
  const draw = () => a.expand({ type: a.registered.panel.component, props: { target: LINK }, children: [] }), asks = (view) => /Change the (\w+)\?/.exec(a.label(view))?.[1];
  await settled(draw);
  const decide = async () => {
    t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
    a.button(draw(), "Approve").props.onClick(); draw();
    t.mock.timers.tick(8100); for (let i = 0; i < 4; i += 1) { await settle(); draw(); }
    t.mock.timers.tick(1000); for (let i = 0; i < 4; i += 1) { await settle(); draw(); }
    t.mock.timers.reset();
    return draw();
  };
  assert.equal(asks(draw()), "hero");
  assert.equal(asks(await decide()), "price", "in the review's own order, whatever the queue's");
  assert.equal(asks(await decide()), "footer");
  assert.equal(asks(await decide()), "banner", "then the job's other review");
  let view = await decide();
  assert.equal(asks(view), "banner", "nothing left for this job: it stays where it is");
  assert.equal(a.button(view, "Approve"), null);
  a.button(view, "Next decision").props.onClick(); view = await settled(draw);
  assert.equal(asks(view), "email", "another job's only when asked for");
  assert.match(a.label(bar(a, view)), /refuses saved cards/);
});

test("an unshelved review is back at once: after an unchanged poll, while a poll runs, and in one customer's list", async (t) => {
  for (const [running, listing] of [[false, false], [true, false], [false, true]]) {
    let hold = null, reads = [];
    const a = await app(t, { stateful: true, reviews: { shelf: true, businesses: [{ businessId: "business-crumb", businessName: "Crumb & Co", decisions: 2 }, { businessId: "business-dune", businessName: "Dune Kites", decisions: 1 }] },
      queue: (value) => (a?.reviews.review.shelved ? { ...value, total: 0, listed: 0, reviews: [] } : value),
      tool: (message) => {
        const name = message.params?.name; if (!/^(un)?shelve_review$/.test(name ?? "")) return undefined;
        a.reviews.review.shelved = name === "shelve_review" ? { by: "Mira", at: "2026-12-05T19:00:00Z", note: null } : null;
        return said({ review: { businessId: "business-crumb", assetId: "rv_bakery", shelved: a.reviews.review.shelved }, next: "ok" });
      },
      http: (input, reviews) => {
        const { pathname } = new URL(input.url), json = (value) => ({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
        if (pathname === "/api/v1/client/bootstrap") return Promise.resolve(json({ viewer: { kind: "staff", email: "operator@example.test" }, businesses: { businesses: [] }, plugin: { oldest: 1 }, reviewQueue: reviews.queue({}) }));
        if (pathname !== "/api/v1/client/queue") return null;
        const body = JSON.stringify(reviews.queue({})), etag = `"${body.length}"`, same = input.headers["If-None-Match"] === etag;
        reads.push(same ? 304 : 200);
        const answer = same ? { status: 304, headers: { etag }, body: "" } : { status: 200, headers: { etag, "content-type": "application/json" }, body };
        return hold ? new Promise((resolve) => hold.push(() => resolve(answer))) : Promise.resolve(answer);
      } });
    const draw = () => a.page(), lists = (view) => /Change hero/.test(a.label(a.find(view, (node) => node.type === "ul") ?? {}));
    let view = await settled(draw);
    a.button(view, "Refresh").props.onClick(); view = await settled(draw);
    a.find(view, (node) => node.props?.role === "option" && /^Crumb & Co/.test(a.label(node))).props.onClick(); view = await settled(draw);
    assert.ok(lists(view));
    a.button(view, "Shelve whole review").props.onClick(); view = await settled(draw);
    assert.equal(lists(view), false, "shelved");
    if (running) { hold = []; a.button(view, "Refresh").props.onClick(); await settle(); await settle(); await settle(); assert.equal(hold.length, 1, "a poll is on its way"); }
    let late = null;
    if (listing) {
      // The customer's own list is being read, and will answer with how things were before Unshelve.
      const own = a.reviews.handle, held = [];
      a.reviews.handle = (name, args) => { const answer = own(name, args); return name === "review_queue" && args?.businessId && late ? new Promise((resolve) => held.push(() => resolve(answer))) : answer; };
      late = held; a.button(view, "Refresh").props.onClick(); view = await settled(draw); assert.equal(held.length, 1, "the customer's list is on its way");
    }
    const before = reads.length;
    a.button(view, "Unshelve").props.onClick(); view = await settled(draw);
    if (running) {
      assert.equal(reads.length, before, "nothing sent on top of it");
      const polls = hold; hold = null; polls[0](); view = await settled(draw);
      assert.equal(reads.length, before + 1, "exactly one more read after it");
    }
    else if (listing) { const held = late; late = null; held[0](); view = await settled(draw); }
    else assert.equal(reads.at(-1), 304, "the server's queue is what this Buzz last read");
    assert.ok(lists(view), running ? "back though a poll was running" : "back though the server said nothing changed");
  }
});

test("bulk approval belongs to the list while the open decision keeps its own warning", async t => {
  const job = key => ({ jobId: key === "hero" ? "sw_bad" : "sw_ok", jobName: "Menu" });
  const a = await app(t, { stateful: true, tool: jobsWith({ sw_bad: [PROBLEM], sw_ok: [] }),
    queue: value => ({ ...value, reviews: value.reviews.map(review => ({ ...review, items: review.items.map(item => ({ ...item, job: job(item.key) })) })) }) });
  for (const item of a.reviews.review.items) item.job = job(item.key);
  const draw = () => a.page();
  let view = await settled(draw);
  const tick = title => a.find(view, node => node.props?.role === "checkbox" && node.props["aria-label"].includes(title)).props.onClick({ stopPropagation() {} });
  tick("price"); view = await settled(draw);
  const list = a.find(view, node => node.props?.["aria-label"] === "Decisions waiting");
  assert.ok(list && a.button(list, "Approve 1"));
  assert.match(a.label(list), /Selected · Change price/);
  assert.doesNotMatch(a.label(list), /refuses saved cards/);
  assert.match(a.label(view), /refuses saved cards/);
  assert.equal(a.button(view, "Approve"), null);
  tick("hero"); view = await settled(draw);
  assert.ok(a.button(view, "Approve 2").props.disabled);
  a.button(view, "Clear").props.onClick();
  assert.ok(a.button(await settled(draw), "Approve"));
  assert.equal(decided(a).length, 0);
});

test("Back restores the same message's picks, a new visit to that link starts empty", async t => {
  let id = "original";
  const navigation = { snapshot: () => ({ entry: { id, target: { kind: "conversation", detail: { target: BOTH } } } }),
    subscribe: () => () => {}, open: async () => ({ status: "opened" }) };
  const a = await app(t, { stateful: true, navigation, tool: noJobs, queue: (value, args) => ({ ...value, only: !!args.only }) });
  const mount = path => settled(() => a.expand({ type: a.registered.panel.component, props: { target: BOTH }, children: [] }, path));
  a.button(await mount("before"), "Select all").props.onClick();
  assert.ok(a.button(await mount("before"), "Approve 2"));
  assert.ok(a.button(await mount("after"), "Approve 2"));
  id = "new";
  assert.equal(a.button(await mount("other"), "Approve 2"), null);
  assert.equal(decided(a).length, 0);
});

test("a job disclosed only while opening a selected decision stops the whole approval", async t => {
  const a = await app(t, { stateful: true, tool: noJobs, queue: (value, args) => ({ ...value, only: !!args.only }) });
  const draw = () => a.expand({ type: a.registered.panel.component, props: { target: BOTH }, children: [] });
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"], now: Date.now() });
  a.button(await settled(draw), "Select all").props.onClick();
  const view = await settled(draw);
  a.reviews.review.items[0].job = { jobId: "sw_new", jobName: "New job" };
  a.button(view, "Approve 2").props.onClick({ preventDefault() {} });
  const after = await settled(draw, 10);
  assert.equal(a.button(after, "Undo"), null);
  assert.match(a.label(after), /2 couldn't be approved here/);
  t.mock.timers.tick(8100);
  await settled(draw);
  assert.equal(decided(a).length, 0);
});

// Append to tests/reviews-flow.test.mjs. Uses its existing fake MCP, render helpers and clock.
test("a whole-review link stays on its saved item even when the second item is also linked", async (t) => {
  const a = await app(t, { stateful: true, tool: noJobs });
  const draw = await cards(a, [LINK.split("&")[0], LINK.replace("hero", "price")].join(" "));
  assert.match(a.label(draw()), /Change the hero\?/);
  clock(t);
  a.button(draw(), "Approve").props.onClick();
  await pass(t);
  const view = await settled(draw);
  assert.deepEqual(decided(a).map((call) => call.args.itemKey), ["hero"]);
  assert.doesNotMatch(a.label(view), /Change the price\?/);
  assert.equal(a.button(view, "Approve"), null);
  a.button(view, "Next decision").props.onClick();
  assert.match(a.label(await settled(draw)), /Change the price\?/);
});

test("an individual Undo still cancels the first decision after ticking and opening another number", async (t) => {
  const g = await group(t), { a, draw } = g;
  clock(t);
  a.button(draw(), "Approve").props.onClick();
  g.tick("price");
  assert.equal(g.count("Undo"), 1);
  g.number(2).props.onClick();
  const view = await settled(draw);
  const undo = a.button(view, "Undo");
  if (undo) undo.props.onClick();
  await pass(t);
  assert.deepEqual(g.sent(), [], "Undo must remain available through the countdown");
  assert.ok(undo);
});

test("an old link to a decision isn't made current by the whole review linked beside it", async (t) => {
  const link = (v, key) => `https://app.black4.ai/r/rv_bakery?v=${v}${key ? `&item=${key}` : ""}`;
  const whole = [link(2, "price"), link(1, "hero"), link(2)], orders = [whole, [whole[2], whole[1], whole[0]], [whole[1], whole[2], whole[0]]];
  for (const links of orders) {
    const a = await app(t, { stateful: true, tool: noJobs }); a.reviews.review.version = 2;
    const draw = await cards(a, links.join(" ")), ticked = () => a.all(draw(), (node) => node.props?.role === "checkbox" && node.props["aria-checked"]).map((node) => node.props["aria-label"]);
    a.button(draw(), "Select all").props.onClick();
    assert.equal(ticked().length, 1, links.join(" ")); assert.match(ticked()[0], /Change the price/); assert.match(a.label(draw()), /leaves out \d \(changed since this message\)/);
  }
  // Linked again at its newest version, it is what the message meant.
  const b = await app(t, { stateful: true, tool: noJobs }); b.reviews.review.version = 2;
  const again = await cards(b, [...whole, link(2, "hero")].join(" ")); b.button(again(), "Select all").props.onClick(); assert.ok(b.button(again(), "Approve 2"));
});

test("Select all uses the version of the explicit item link", async (t) => {
  const whole = LINK.split("&")[0].replace("v=1", "v=2");
  const price = whole + "&item=price", current = whole + "&item=hero";
  for (const [label, links, expected] of [
    ["old item alone beside price", [price, LINK], ["price"]],
    ["whole review alone beside price", [price, whole], ["price", "hero"]],
    ["old whole review alone beside price", [price, LINK.split("&")[0]], ["price"]],
    ["old item and current whole review", [price, LINK, whole], ["price"]],
    ["current whole review before old item", [price, whole, LINK], ["price"]],
    ["explicit current item too", [price, LINK, whole, current], ["price", "hero"]],
    ["current item and old whole review", [price, current, LINK.split("&")[0]], ["price", "hero"]],
    ["old item and one with no version", [price, LINK, LINK.replace("v=1&", "")], ["price"]],
    ["one with no version before the old item", [price, LINK.replace("v=1&", ""), LINK], ["price"]],
    ["one with no version and the current item", [price, LINK.replace("v=1&", ""), current, LINK], ["price", "hero"]],
    ["old whole review and one with no version", [price, LINK.split("&")[0], LINK.replace("v=1&", "")], ["price"]],
    ["one with no version before the old whole review", [price, LINK.replace("v=1&", ""), LINK.split("&")[0]], ["price"]],
    ["current whole review and one with no version", [price, whole, LINK.replace("v=1&", "")], ["price", "hero"]],
    ["only one with no version", [price, LINK.replace("v=1&", "")], ["price", "hero"]],
  ]) await t.test(label, async (t) => {
    const a = await app(t, { stateful: true, tool: noJobs });
    a.reviews.review.version = 2;
    for (const item of a.reviews.review.items) item.version = 2;
    const draw = await cards(a, links.join(" "));
    assert.match(a.label(draw()), /Change the price\?/);
    assert.doesNotMatch(a.label(draw()), /Change the hero\?/);
    clock(t);
    a.button(draw(), "Select all").props.onClick();
    const checked = a.all(draw(), node => node.props?.role === "checkbox" && node.props["aria-checked"]).map(n => n.props["aria-label"]);
    a.button(draw(), /^Approve [0-9]/).props.onClick();
    await settled(draw);
    await pass(t);
    assert.deepEqual(decided(a).map(call => [call.args.itemKey, call.args.version]), expected.map(key => [key, 2]), JSON.stringify(checked));
  });
});

test("a collapsed group preview keeps its individual Undo available", async (t) => {
  const g = await group(t), { a, draw } = g;
  clock(t);
  a.button(draw(), "Approve").props.onClick();
  a.button(draw(), "Collapse")?.props.onClick();
  g.tick("price");
  const undo = a.button(draw(), "Undo");
  if (undo) undo.props.onClick();
  await pass(t);
  assert.deepEqual(g.sent(), []);
});

test("waiting reviews search narrows To decide and Not finished, clears picks, and offers Clear search", async (t) => {
  const a = await app(t, {
    stateful: true,
    queue: (value) => ({
      ...value,
      total: 40,
      listed: 3,
      truncated: true,
      blocked: [{ decisionId: "d_blocked", businessId: "business-crumb", businessName: "Crumb & Co", assetId: "rv_bakery", key: "hero", title: "Publish spring banner", waitingOn: "Storefront helper", age: "2d" }],
      blockedTotal: 1,
    }),
  });
  const draw = () => a.page();
  let view = await settled(draw);
  const searchInput = (tree) => a.find(tree, (node) => node.type === "input" && node.props?.type === "search" && node.props?.["aria-label"] === "Search waiting reviews");
  assert.ok(searchInput(view), "search field appears above the waiting list");
  // Pick a decision, then search: selection clears so hidden items are never approved by mistake.
  const box = a.find(view, (node) => node.props?.role === "checkbox" && /Change hero/.test(node.props["aria-label"] ?? ""));
  assert.ok(box);
  box.props.onClick({ stopPropagation() {}, preventDefault() {} });
  view = await settled(draw);
  assert.ok(a.button(view, "Approve 1"));
  searchInput(view).props.onChange({ target: { value: "price" } });
  view = await settled(draw);
  assert.equal(a.button(view, "Approve 1"), null, "searching clears ticked selections");
  assert.match(a.label(view), /Change price/);
  assert.doesNotMatch(a.label(view), /Change hero/);
  assert.match(a.label(view), /Searching the first 3 of 40 waiting decisions\./);
  // Empty search state offers Clear search.
  searchInput(view).props.onChange({ target: { value: "no-such-review" } });
  view = await settled(draw);
  assert.match(a.label(view), /Nothing matches.*Nothing matched "no-such-review"\./);
  a.button(view, "Clear search").props.onClick();
  view = await settled(draw);
  assert.match(a.label(view), /Change hero.*Change price/);
  // Follow-up ("Not finished") list also responds to the same search field.
  a.button(view, /Not finished/).props.onClick();
  view = await settled(draw);
  assert.match(a.label(view), /Publish spring banner/);
  searchInput(view).props.onChange({ target: { value: "elsewhere" } });
  view = await settled(draw);
  assert.match(a.label(view), /Nothing matches.*Nothing matched "elsewhere"\./);
  a.button(view, "Clear search").props.onClick();
  view = await settled(draw);
  assert.match(a.label(view), /Publish spring banner/);
});

test("copying a review link copies the canonical URL in both the full item and inline card, and handles clipboard errors", async (t) => {
  const prevClipboard = Object.getOwnPropertyDescriptor(globalThis.navigator, "clipboard");
  const copied = [];
  let failCopy = false;
  Object.defineProperty(globalThis.navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: async (value) => {
        if (failCopy) throw new Error("denied");
        copied.push(value);
      },
    },
  });
  t.after(() => {
    if (prevClipboard) Object.defineProperty(globalThis.navigator, "clipboard", prevClipboard);
    else delete globalThis.navigator.clipboard;
  });
  const a = await app(t, { stateful: true });
  clock(t);
  // Full Reviews item header Copy review link button.
  const drawPage = () => a.page();
  let view = await settled(drawPage);
  const copyBtn = a.button(view, "Copy review link");
  assert.ok(copyBtn, "full review item offers Copy review link");
  await copyBtn.props.onClick();
  view = await settled(drawPage);
  assert.deepEqual(copied, ["https://app.black4.ai/r/rv_bakery?v=1&item=hero"]);
  assert.ok(a.button(view, "Review link copied"), "button confirms copy");
  t.mock.timers.tick(2100);
  view = await settled(drawPage);
  assert.ok(a.button(view, "Copy review link"), "label resets after 2 seconds");
  // Inline review card Copy review link button.
  const drawCard = await cards(a, LINK);
  const inlineBtn = a.button(drawCard(), "Copy review link");
  assert.ok(inlineBtn, "inline review card offers Copy review link");
  await inlineBtn.props.onClick();
  assert.equal(copied.at(-1), "https://app.black4.ai/r/rv_bakery?v=1&item=hero");
  // Clipboard failure does not claim copied or throw.
  failCopy = true;
  const before = copied.length;
  await a.button(await settled(drawPage), "Copy review link").props.onClick();
  view = await settled(drawPage);
  assert.equal(copied.length, before);
  assert.ok(a.button(view, "Copy review link"), "failed copy does not show copied confirmation");
});
