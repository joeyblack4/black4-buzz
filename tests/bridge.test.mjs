import { readFile } from "node:fs/promises";
// The Black 4 MCP tools, Reviews and the connection lifecycle, over fake
// AuthKit and MCP servers behind host.request: no process, no network.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeAuthKit, fakeMcp, https, freshPlugin, settle, MCP } from "./fakes.mjs";

const { reviewUrl } = await freshPlugin();
const tools = ["whoami", "resolve_channel_business", "open_review"].map((name) => ({
  name, description: name, inputSchema: { type: "object", required: ["channelId"] },
}));

/** A deferred answer: `hold()` returns a promise the test releases later. */
function gate() {
  const held = [];
  return { held, hold: (value) => new Promise((resolve) => held.push({ resolve, value })), release: (value) => { for (const entry of held.splice(0)) entry.resolve(value ?? entry.value); } };
}

async function harness(t, options = {}) {
  const { apply, signInStore } = await freshPlugin();
  const registered = new Map();
  const authkit = fakeAuthKit();
  const held = gate();
  const mcp = fakeMcp(authkit, {
    answer: (message) => {
      if (message.method === "tools/list") return { result: { tools: options.tools ?? tools } };
      const name = message.params?.name;
      const custom = options.answer?.(message);
      if (custom) return custom;
      if (name === "whoami") return { result: { content: [{ type: "text", text: '{"kind":"staff","email":"operator@example.test"}' }] } };
      if (options.holdCalls && message.method === "tools/call") return held.hold({ result: { content: [{ type: "text", text: "late" }] } });
      if (name === "review_queue" && options.queue) return { result: typeof options.queue === "function" ? options.queue() : options.queue };
      return { result: { content: [{ type: "text", text: "readable result" }], _meta: { decisionToken: "hidden-token" } } };
    },
  });
  const net = https({ authkit, mcp, offline: options.offline ?? new Set() });
  const request = async (input) => { await options.beforeRequest?.(input); return options.client && new URL(input.url).pathname.startsWith("/api/v1/client/") ? options.client(new URL(input.url).pathname, input) : net.request(input); };
  if (options.signedIn !== false) await signInStore.save(authkit.issue().refresh_token);
  let cleanup;
  let card;
  let panel;
  let page;
  let link;
  let preview;
  // Children sit in props as well, as React keeps them, for components that render their children.
  const h = (type, props, ...children) => { const kids = children.flat(); return { type, props: { ...(props ?? {}), children: kids }, children: kids }; };
  const ctx = {
    react: { createElement: h, useState: (v) => [typeof v === "function" ? v() : v, () => {}], useEffect: () => {}, useLayoutEffect: () => {}, useRef: (v) => ({ current: v }), useId: (() => { let n = 0; return () => `id-${++n}`; })(), Component: class {} },
    agents: {
      snapshot: () => ({ running: options.running ?? [{ key: "agent", relay: "wss://example.test" }] }),
      addTool: (tool) => { registered.set(tool.name, tool); return () => registered.delete(tool.name); },
      register: () => {},
    },
    relay: options.relay,
    settingsCards: { register: (value) => { card = value; } },
    pages: { register: (value) => { if (value.id === "reviews") page = value; } },
    panels: { register: (value) => { panel = value; } },
    conversation: { registerLink: (value) => { link = value; }, registerLinkPreview: (value) => { preview = value; } },
    browser: { available: options.browserAvailable ?? true, View: "browser-view" },
    effect: (fn) => { const off = fn(); if (off) cleanup = cleanup ? ((a, b) => () => { b(); a(); })(cleanup, off) : off; },
    host: { request },
  };
  apply(ctx);
  let stopped = false;
  const stop = () => { if (!stopped) { stopped = true; cleanup?.(); } };
  t.after(stop);
  const settings = () => expandAll(card.component());
  return {
    registered, mcp, authkit, net, held, page, panel, link, preview, stop, settings,
    reconnect: () => button(settings(), "Reconnect").props.onClick(),
  };
}

// Mount every component element, the way a host would.
const expandAll = (node) => {
  if (!node || typeof node !== "object") return node;
  if (typeof node.type === "function") return expandAll(node.type.prototype?.render ? new node.type(node.props).render() : node.type(node.props));
  return { ...node, children: (node.children ?? []).map(expandAll) };
};
const calls = (mcp, method) => mcp.calls.filter((call) => call.method === method);
const h_queue = (app) => app.mcp.calls.filter((call) => call.params?.name === "review_queue");

const queueText = (queue) => ({ content: [{ type: "text", text: JSON.stringify({ kind: "black4_review_queue", reviews: [], ...queue }) }] });
/** All the text inside a node (a Buzz button keeps its label in a span). */
const textOf = (node) => typeof node === "string" ? node : !node || typeof node !== "object" ? "" : (node.children ?? node.props?.children ?? []).map(textOf).join("");
function button(node, text) {
  if (!node || typeof node !== "object") return;
  if (node.type === "button" && (text === undefined || textOf(node) === text)) return node;
  for (const child of node.children ?? []) { const found = button(child, text); if (found) return found; }
}
// Mount an element whose type is a component, the way a React host would, one level deep.
const render = (element) => (typeof element?.type === "function" ? element.type(element.props) : element);

test("review links preserve exact item/version and refuse unrelated or deceptive destinations", () => {
  const url = "https://app.black4.ai/r/rv_example?item=hero&v=3";
  assert.equal(reviewUrl(url), url);
  assert.equal(reviewUrl("https://app.black4.ai/reviews?business=example"), "https://app.black4.ai/reviews?business=example");
  for (const bad of ["http://app.black4.ai/r/a", "https://app.black4.ai.evil.test/r/a", "https://app.black4.ai@evil.test/r/a", "https://person@app.black4.ai/r/a", "https://review.black4.ai/v/grant/a", "https://app.black4.ai/settings", "https://app.black4.ai:444/r/a", "https://app.black4.ai/r/a/other", null]) assert.equal(reviewUrl(bad), null);
});

test("signed in, it initializes the MCP over HTTPS with the bearer and registers every listed tool", async (t) => {
  const h = await harness(t);
  await settle();
  assert.deepEqual([...h.registered.keys()], tools.map((tool) => `black4_${tool.name}`));
  assert.deepEqual(h.mcp.calls.slice(0, 3).map((call) => call.method), ["initialize", "notifications/initialized", "tools/list"]);
  assert.match(h.registered.get("black4_whoami").description, /People decide/);
  assert.ok(h.mcp.tokens.every((token) => /^access-/.test(token)), "every MCP request carries the access token");
  assert.ok(h.net.requests.every((entry) => [MCP, "https://overjoyed-tea-41.authkit.app"].includes(entry.origin)));
});

test("a forgotten MCP session is opened again and the call still answers", async (t) => {
  const labels = [];
  const h = await harness(t, {
    running: [{ key: "desk", name: "Desk helper", place: "here" }],
    beforeRequest(input) {
      if (new URL(input.url).origin === MCP && JSON.parse(input.body ?? "{}").params?.name === "open_review") {
        labels.push(new Headers(input.headers).get("x-black4-agent"));
      }
    },
  });
  await settle();
  h.mcp.sessions.clear(); // the server restarted
  const value = await h.registered.get("black4_open_review").call({ key: "desk" }, {}, {});
  assert.equal(value, "readable result");
  assert.equal(calls(h.mcp, "initialize").length, 2);
  assert.deepEqual(labels, ["Desk helper", "Desk helper"]);
});

test("signed out, nothing reaches the MCP and the card offers Sign in", async (t) => {
  const h = await harness(t, { signedIn: false });
  await settle();
  assert.equal(h.mcp.calls.length, 0);
  assert.equal(h.registered.size, 0);
  assert.ok(button(h.settings(), "Sign in to Black 4"));
});

test("defaults channel binding to the calling agent's channel and relay", async (t) => {
  const h = await harness(t);
  await settle();
  const tool = h.registered.get("black4_resolve_channel_business");
  assert.ok(tool);
  assert.deepEqual(tool.inputSchema.required, []);
  const controller = new AbortController();
  await tool.call({ key: "agent", signal: controller.signal }, { channel: "channel-a" }, {});
  assert.deepEqual(h.mcp.calls.at(-1).params.arguments, { channelId: "channel-a", communityId: "relay:wss://example.test/" });
});

test("names each local caller from Buzz on direct and wrapped Black 4 tool calls", async (t) => {
  const tools = ["get_standing_work", "assign_owner", "start_next_standing_run", "call_tool"]
    .map((name) => ({ name, inputSchema: { type: "object" } }));
  const requests = [];
  const h = await harness(t, {
    tools,
    running: [
      { key: "desk", name: " Desk   helper ", place: "here" },
      { key: "notes", name: "Notes helper", place: "here" },
      { key: "company", name: "Company helper", place: "hosted" },
      { key: "emoji", name: "Desk helper 🌿", place: "here" },
      { key: "accent", name: "Zoë  Helper", place: "here" },
      { key: "invalid", name: "Zoë\ud800", place: "here" },
    ],
    beforeRequest(input) {
      if (new URL(input.url).origin !== MCP || !input.body) return;
      const { method, params } = JSON.parse(input.body);
      const headers = new Headers(input.headers);
      requests.push({ method, name: params?.name, label: headers.get("x-black4-agent"), encoded: headers.get("x-black4-agent-utf8") });
    },
  });
  await settle();
  const call = (name, key, args) => h.registered.get(`black4_${name}`).call({ key }, {}, args);
  await Promise.all([
    call("get_standing_work", "desk", {}),
    call("assign_owner", "notes", { agent: "Someone else" }),
    call("start_next_standing_run", "desk", { agent: "Someone else" }),
    call("call_tool", "notes", { name: "a_server_tool", arguments: { agent: "Someone else" } }),
  ]);
  await call("get_standing_work", "company", {});
  await call("get_standing_work", "unknown", { agent: "Someone else" });
  assert.equal(await call("get_standing_work", "emoji", {}), "readable result");
  assert.equal(await call("get_standing_work", "accent", {}), "readable result");
  assert.equal(await call("get_standing_work", "invalid", {}), "readable result");

  const labels = (name) => requests.filter((r) => r.method === "tools/call" && r.name === name).map((r) => r.label);
  assert.deepEqual(labels("get_standing_work"), ["Desk helper", null, null, null, null, null]);
  assert.deepEqual(requests.filter((r) => r.encoded !== null), [
    { method: "tools/call", name: "get_standing_work", label: null, encoded: "v1:Desk%20helper%20%F0%9F%8C%BF" },
    { method: "tools/call", name: "get_standing_work", label: null, encoded: "v1:Zo%C3%AB%20%20Helper" },
  ]);
  assert.deepEqual(labels("assign_owner"), ["Notes helper"]);
  assert.deepEqual(labels("start_next_standing_run"), ["Desk helper"]);
  assert.deepEqual(labels("call_tool"), ["Notes helper"]);
  assert.ok(requests.filter((r) => r.method !== "tools/call" || r.name === "whoami").every((r) => r.label === null));
});

test("keeps private MCP metadata out of agent results and removes abort listeners", async (t) => {
  const h = await harness(t);
  await settle();
  const controller = new AbortController();
  let listeners = 0;
  const add = controller.signal.addEventListener.bind(controller.signal);
  const remove = controller.signal.removeEventListener.bind(controller.signal);
  controller.signal.addEventListener = (...args) => { listeners++; return add(...args); };
  controller.signal.removeEventListener = (...args) => { listeners--; return remove(...args); };
  const value = await h.registered.get("black4_open_review").call({ signal: controller.signal }, {}, {});
  assert.equal(value, "readable result");
  assert.equal(listeners, 0);
});

test("agents can never mint a hardware pass: not offered, and refused directly or through call_tool", async (t) => {
  const listed = [...tools, ...["call_tool", "sign_hardware_request"].map((name) => ({ name, description: name, inputSchema: { type: "object" } }))];
  const h = await harness(t, { tools: listed });
  await settle();
  assert.ok(h.registered.has("black4_call_tool"));
  assert.equal(h.registered.has("black4_sign_hardware_request"), false, "never offered to agents");
  const input = { machine: "commerce", op: "list", bodySha256: "x".repeat(43) };
  for (const args of [
    { name: "sign_hardware_request", arguments: input },
    { name: " Sign_Hardware_Request ", arguments: input },
    { name: "call_tool", arguments: { name: "sign_hardware_request", arguments: input } },
  ]) {
    await assert.rejects(h.registered.get("black4_call_tool").call({ key: "agent" }, {}, args), /Agents cannot mint Black 4 hardware passes/);
  }
  // (The plugin's own hardware provider may mint passes for its requests; none for the agent's.)
  assert.equal(h.mcp.calls.filter((call) => JSON.stringify(call).includes(input.bodySha256)).length, 0, "nothing the agent asked for reached Black 4");
  assert.equal(h.mcp.signed.filter((entry) => entry.bodySha256 === input.bodySha256).length, 0);
  assert.equal(await h.registered.get("black4_call_tool").call({ key: "agent" }, {}, { name: "open_review", arguments: {} }), "readable result", "other tools still pass");
});

test("Black 4 out of reach is a retry with the reason, and no tools", async (t) => {
  const h = await harness(t, { offline: new Set([MCP]) });
  await settle();
  assert.equal(h.registered.size, 0);
  const text = JSON.stringify(h.settings());
  assert.match(text, /Not connected/);
  assert.match(text, /Could not reach Black 4 \(error sending request: connection refused\)\. Retrying in 5s\./);
  assert.doesNotMatch(text, /access-|refresh-/, "no token in anything shown");
});

test("turning the plugin off while it connects leaves no tools behind", async (t) => {
  let release;
  const h = await harness(t, { beforeRequest: (input) => input.url.startsWith(MCP) && !release ? new Promise((resolve) => { release = resolve; }) : undefined });
  await settle();
  h.stop();
  release();
  await settle();
  assert.equal(h.registered.size, 0);
});

test("Try again supersedes a connection still starting, without a stale session", async (t) => {
  let release;
  const h = await harness(t, { beforeRequest: (input) => input.url.startsWith(MCP) && !release ? new Promise((resolve) => { release = resolve; }) : undefined });
  await settle();
  button(h.settings(), "Try again").props.onClick();
  await settle();
  release();
  await settle();
  assert.equal(h.registered.size, 3);
  assert.equal(calls(h.mcp, "tools/list").length, 1, "the superseded start never listed tools");
});

test("Stop ends an in-flight call for the agent, and its late answer goes nowhere", async (t) => {
  const h = await harness(t, { holdCalls: true });
  await settle();
  const controller = new AbortController();
  const call = h.registered.get("black4_open_review").call({ signal: controller.signal }, {}, {});
  await settle();
  controller.abort();
  await assert.rejects(call, /Stopped/);
  h.held.release();
  await settle();
});

test("the Reviews badge shows the connected account's waiting count and clears on disconnect", async t => {
  let total = 3;
  const app = await harness(t, { queue: () => queueText({ total }) });
  await settle();
  assert.deepEqual(app.page.badge().children, ["3"]);
  assert.match(app.page.badge().props["aria-label"], /3 decisions waiting for the connected Black 4 account/);
  assert.equal(app.page.badge().props.className, "buzz-count-badge", "Buzz's count badge");
  assert.equal(h_queue(app).length, 1, "one queue read per refresh");
  app.reconnect();
  assert.equal(app.page.badge(), null, "a reconnect clears the count before the new account answers");
  total = 7;
  await settle();
  assert.deepEqual(app.page.badge().children, ["7"]);
  app.stop();
  assert.equal(app.page.badge(), null);
});

test("the Reviews badge hides after a failed refresh and ignores an answer from a replaced connection", async t => {
  const app = await harness(t, { holdCalls: true });
  await settle();
  assert.equal(app.page.badge(), null);
  assert.ok(h_queue(app).length, "the badge asks the queue once connected");
  // Reviews opens each review itself: the minute-by-minute badge read never asks for reviews opened whole.
  // It counts changes to decide only: reports have their own place.
  assert.deepEqual(h_queue(app)[0].params.arguments, { embed: false, kind: "review", sort: "assigned_first" });
  app.reconnect();
  app.held.release({ result: queueText({ total: 42 }) });
  await settle();
  assert.equal(app.page.badge(), null, "the old connection's answer never reaches the badge");
  const failing = await harness(t, { queue: { isError: true, content: [{ type: "text", text: "queue unavailable" }] } });
  await settle();
  assert.equal(failing.page.badge(), null);
  assert.equal(failing.registered.size, tools.length, "a failed queue read does not disturb the agent tools");
});


test("Reviews registers its panel, link chip and message card without reading or deciding anything", async (t) => {
  const h = await harness(t);
  await settle();
  const before = h.mcp.calls.length;
  const url = "https://app.black4.ai/r/rv_example?item=hero&v=3";
  assert.equal(h.panel.matches(url), true);
  assert.equal(h.panel.matches("https://app.black4.ai/reviews"), true);
  assert.equal(typeof h.panel.component({ target: url }).type, "function");
  assert.equal(h.preview.matches(url), true, "older Buzz previews every /r/... review link by default");
  assert.equal(h.preview.matches(`${url}&card=1`), true, "older Buzz previews an explicitly presented review");
  assert.equal(h.preview.matches(`${url}&card=0`), false, "older Buzz respects card=0 opt-out");
  assert.equal(h.preview.matches("https://app.black4.ai/reviews"), false, "queue home links do not draw an inline card");
  assert.equal(h.link.matches(url), true);
  assert.equal(h.mcp.calls.length, before, "registering read nothing");
  let opened;
  const launcher = h.panel.channelLauncher({ available: () => true, pressed: false, toggle: (target) => { opened = target; } });
  launcher.props.onClick();
  assert.equal(opened, "https://app.black4.ai/reviews");
  assert.equal(h.panel.channelLauncher({ available: () => false }), null);
  assert.equal(h.mcp.calls.filter((call) => call.params?.name === "decide_review_item").length, 0);
});

test("the Reviews page is native: the queue beside the item, never the embedded website", async (t) => {
  for (const browserAvailable of [true, false]) {
    const app = await harness(t, { browserAvailable, queue: queueText({ total: 1, reviews: [{ assetId: "rv_a", businessId: "b", businessName: "Sample Bakery", title: "Copy", items: [{ key: "k", version: 1, title: "Change the menu", age: "2h" }] }] }) });
    await settle();
    assert.equal(app.page.id, "reviews");
    assert.equal(app.page.placement, "dock");
    assert.equal(app.page.layout, "workspace");
    assert.equal(typeof app.page.route?.validate, "function", "a sidebar row or notification can open it on a business or item");
    assert.equal(app.page.route.validate({ business: "b", asset: "rv_a", item: "k" }), true);
    assert.equal(app.page.route.validate({ url: "https://evil.test" }), false);
    const text = JSON.stringify(expandAll(app.page.component({})));
    assert.doesNotMatch(text, /browser-view|app\.black4\.ai\/reviews\?experience/);
    assert.match(text, /Sample Bakery/);
    assert.match(text, /Change the menu/);
    assert.equal(app.registered.size, tools.length, "Reviews adds no agent tools");
  }
});

test("a native review offers Connect in place only when nothing is already in progress", async t => {
  const offline = new Set([MCP]);
  const app = await harness(t, { offline });
  await settle();
  const failed = expandAll(app.panel.component({ target: "https://app.black4.ai/reviews" }));
  const connect = button(failed, "Connect Black 4");
  assert.ok(connect, "a failed connection shows Connect where the person is");
  assert.match(JSON.stringify(failed), /connection refused/, "the failure detail is shown");
  offline.clear();
  connect.props.onClick();
  const starting = expandAll(app.panel.component({ target: "https://app.black4.ai/reviews" }));
  assert.equal(button(starting, "Connect Black 4"), undefined, "no second Connect while a connection is in progress");
  await settle();
  assert.equal(app.registered.size, tools.length);
});

test("the native screens draw in Buzz's own parts: no stylesheet or colours of their own, red only for broken", async t => {
  const app = await harness(t);
  await settle();
  const text = JSON.stringify(expandAll(app.panel.component({ target: "https://app.black4.ai/r/rv_a?business=b" })));
  assert.doesNotMatch(text, /"type":"style"/, "no <style> of its own");
  assert.doesNotMatch(text, /#[0-9a-f]{3,8}\b|\brgba?\(|CanvasText/i, "no colours of its own");
  assert.doesNotMatch(text, /text-danger/, "loading is not a fault");
  assert.match(text, /aria-busy/, "a skeleton in the real layout while it loads");
});

test("large catalogs register only direct entry tools plus black4_find_tools and black4_call_tool", async (t) => {
  const large = [
    { name: "whoami", description: "Identity", inputSchema: { type: "object" } },
    { name: "list_businesses", description: "Businesses", inputSchema: { type: "object" } },
    { name: "resolve_channel_business", description: "Resolve channel", inputSchema: { type: "object", required: ["channelId"] } },
    { name: "start_review", description: "Start a review", inputSchema: { type: "object", properties: { threadId: { type: "string" } } } },
    { name: "search_shopify_products", description: "Search live Shopify products", inputSchema: { type: "object", properties: { query: { type: "string" } } }, annotations: { readOnlyHint: true } },
    { name: "sign_hardware_request", description: "Sign hardware", inputSchema: { type: "object" } },
    { name: "renew_signin", description: "Renew sign-in", inputSchema: { type: "object" } },
    { name: "decide_review_item", description: "Decide item", inputSchema: { type: "object" }, _meta: { ui: { visibility: ["app"] } } },
    ...Array.from({ length: 18 }, (_, i) => ({ name: `extra_tool_${i}`, description: `Extra tool ${i}`, inputSchema: { type: "object" } })),
  ];
  const h = await harness(t, { tools: large });
  await settle();
  assert.deepEqual(
    [...h.registered.keys()].sort(),
    ["black4_call_tool", "black4_find_tools", "black4_list_businesses", "black4_resolve_channel_business", "black4_whoami"],
  );
  assert.match(h.registered.get("black4_whoami").description, /black4_find_tools/);

  // find_tools discovers deferred tools and excludes pass/renew/app-only tools
  const found = JSON.parse(await h.registered.get("black4_find_tools").call({}, {}, { query: "shopify" }));
  assert.equal(found.total, 1);
  assert.equal(found.tools[0].name, "search_shopify_products");
  assert.equal(found.tools[0].readOnly, true);

  const allFound = JSON.parse(await h.registered.get("black4_find_tools").call({}, {}, { limit: 50 }));
  const allNames = allFound.tools.map((tool) => tool.name);
  assert.equal(allNames.includes("sign_hardware_request"), false);
  assert.equal(allNames.includes("renew_signin"), false);
  assert.equal(allNames.includes("decide_review_item"), false);

  // call_tool invokes deferred tools (with or without prefix) and preserves guardrails + defaults
  const res = await h.registered.get("black4_call_tool").call({ key: "agent" }, {}, { name: "black4_search_shopify_products", arguments: { query: "tree" } });
  assert.equal(res, "readable result");
  assert.deepEqual(h.mcp.calls.at(-1).params, { name: "search_shopify_products", arguments: { query: "tree" }, _meta: { "ai.black4/buzz-action": "agent" } });

  await h.registered.get("black4_call_tool").call({ key: "agent" }, { channel: "ch-1", root: "thread-1" }, { name: "start_review", arguments: { title: "Check" } });
  assert.deepEqual(h.mcp.calls.at(-1).params, {
    name: "start_review",
    arguments: { title: "Check", threadId: "thread-1" },
    _meta: { "ai.black4/buzz-action": "agent", "ai.black4/buzz-place": { channel: "ch-1", root: "thread-1" } },
  });

  await assert.rejects(
    h.registered.get("black4_call_tool").call({ key: "agent" }, {}, { name: "sign_hardware_request", arguments: {} }),
    /Agents cannot mint Black 4 hardware passes/,
  );
  await assert.rejects(
    h.registered.get("black4_call_tool").call({ key: "agent" }, {}, { name: "renew_signin", arguments: {} }),
    /Agents cannot renew/,
  );
  await assert.rejects(
    h.registered.get("black4_call_tool").call({ key: "agent" }, {}, { name: "decide_review_item", arguments: {} }),
    /Agents cannot decide/,
  );
});

test("black4_find_tools also asks the server's find_tools for tools outside the connection's toolset", async (t) => {
  const catalog = [
    { name: "whoami", description: "Identity", inputSchema: { type: "object" } },
    { name: "find_tools", description: "Search unlisted tools", inputSchema: { type: "object" } },
    { name: "call_tool", description: "Run an unlisted tool", inputSchema: { type: "object" } },
    { name: "get_skill_file", description: "Load a skill file", inputSchema: { type: "object" } },
    ...Array.from({ length: 18 }, (_, i) => ({ name: `extra_tool_${i}`, description: `Extra tool ${i}`, inputSchema: { type: "object" } })),
  ];
  const unlisted = [
    { name: "search_assets", title: "Search assets", description: "Find a business's assets by words, tags, source or likeness.", readOnly: true, inputSchema: { type: "object", properties: { query: { type: "string" } } } },
    { name: "sign_hardware_request", description: "Sign hardware", inputSchema: { type: "object" } },
  ];
  let serverDown = false;
  const h = await harness(t, {
    tools: catalog,
    answer: (message) => {
      if (message.method !== "tools/call" || message.params?.name !== "find_tools") return;
      if (serverDown) return { result: { isError: true, content: [{ type: "text", text: "unavailable" }] } };
      return { result: { content: [{ type: "text", text: JSON.stringify({ tools: unlisted, total: unlisted.length }) }] } };
    },
  });
  await settle();
  const found = JSON.parse(await h.registered.get("black4_find_tools").call({ key: "agent" }, {}, { query: "photos" }));
  assert.deepEqual(found.tools.map((tool) => tool.name), ["search_assets"], "the server's match counts with no keyword hit; hardware stays out");
  assert.equal(found.tools[0].readOnly, true);
  assert.deepEqual(h.mcp.calls.at(-1).params, { name: "find_tools", arguments: { query: "photos", limit: 15 }, _meta: { "ai.black4/buzz-action": "agent" } });

  const both = JSON.parse(await h.registered.get("black4_find_tools").call({ key: "agent" }, {}, { query: "skill assets" }));
  assert.deepEqual(both.tools.map((tool) => tool.name).sort(), ["get_skill_file", "search_assets"]);

  serverDown = true;
  const local = JSON.parse(await h.registered.get("black4_find_tools").call({ key: "agent" }, {}, { query: "skill" }));
  assert.deepEqual(local.tools.map((tool) => tool.name), ["get_skill_file"], "a server failure still answers from the listed tools");

  const res = await h.registered.get("black4_call_tool").call({ key: "agent" }, {}, { name: "search_assets", arguments: { query: "tree" } });
  assert.equal(res, "readable result");
  assert.deepEqual(h.mcp.calls.at(-1).params, { name: "call_tool", arguments: { name: "search_assets", arguments: { query: "tree" } }, _meta: { "ai.black4/buzz-action": "agent" } });
});

test("tool disposers clear registered tools on reconnect/account switch, idle, and sign-out", async (t) => {
  let catalog = [
    { name: "whoami", description: "whoami", inputSchema: { type: "object" } },
    { name: "staff_only_tool", description: "staff tool", inputSchema: { type: "object" } },
  ];
  const h = await harness(t, { tools: [] });
  // Override tools/list by re-running with a dynamic catalog harness
  h.stop();
  const { apply, signInStore } = await freshPlugin();
  const registered = new Map();
  const disposed = [];
  const authkit = fakeAuthKit();
  const mcp = fakeMcp(authkit, {
    answer: (message) => {
      if (message.method === "tools/list") return { result: { tools: catalog } };
      if (message.params?.name === "whoami") return { result: { content: [{ type: "text", text: '{"kind":"staff","email":"operator@example.test"}' }] } };
      return { result: { content: [{ type: "text", text: "ok" }] } };
    },
  });
  const net = https({ authkit, mcp });
  await signInStore.save(authkit.issue().refresh_token);
  let cleanup;
  let card;
  const el = (type, props, ...children) => { const kids = children.flat(); return { type, props: { ...(props ?? {}), children: kids }, children: kids }; };
  apply({
    react: { createElement: el, useState: (v) => [typeof v === "function" ? v() : v, () => {}], useEffect: () => {}, useLayoutEffect: () => {}, useRef: (v) => ({ current: v }), useId: () => "id", Component: class {} },
    agents: {
      snapshot: () => ({ running: [] }),
      addTool: (tool) => {
        registered.set(tool.name, tool);
        return () => { disposed.push(tool.name); registered.delete(tool.name); };
      },
      register: () => {},
    },
    settingsCards: { register: (value) => { card = value; } },
    pages: { register: () => {} },
    panels: { register: () => {} },
    conversation: { registerLink: () => {}, registerLinkPreview: () => {} },
    browser: { available: false },
    effect: (fn) => { const off = fn(); if (off) cleanup = cleanup ? ((a, b) => () => { b(); a(); })(cleanup, off) : off; },
    host: { request: net.request },
  });
  t.after(() => cleanup?.());
  const settings = () => expandAll(card.component());
  await settle();
  assert.deepEqual([...registered.keys()].sort(), ["black4_staff_only_tool", "black4_whoami"]);

  // Reconnect with a different catalog (e.g. account switch): old tools are disposed before registering new ones
  catalog = [
    { name: "whoami", description: "whoami", inputSchema: { type: "object" } },
    { name: "customer_tool", description: "customer tool", inputSchema: { type: "object" } },
  ];
  button(settings(), "Reconnect").props.onClick();
  await settle();
  assert.deepEqual([...registered.keys()].sort(), ["black4_customer_tool", "black4_whoami"]);
  assert.ok(disposed.includes("black4_staff_only_tool"), "previous account's tool was disposed");

  // Idle (HTTP 403 signin_idle): tools are disposed
  mcp.idle = true;
  await assert.rejects(registered.get("black4_customer_tool").call({}, {}, {}), /Approve|14 days|idle/i);
  assert.equal(registered.size, 0, "idle disposes all registered tools");

  // Recover from idle and verify sign-out disposes all registered tools
  mcp.idle = false;
  button(settings(), "Sign out").props.onClick();
  await settle();
  assert.equal(registered.size, 0);

  // Re-sign-in via stored token + Reconnect, then Sign out while connected
  await signInStore.save(authkit.issue().refresh_token);
  button(settings(), "Sign in to Black 4").props.onClick();
  await settle();
  assert.deepEqual([...registered.keys()].sort(), ["black4_customer_tool", "black4_whoami"]);
  button(settings(), "Sign out").props.onClick();
  await settle();
  assert.equal(registered.size, 0, "sign-out disposes all registered tools");
});

test("non-read-only Black 4 tools carry ai.black4/buzz-place metadata from the Buzz thread context", async (t) => {
  const jobTools = ["whoami", "list_standing_work", "create_standing_work", "record_job_activity", "save_context_document", "call_tool"].map((name) => ({
    name, description: name, inputSchema: { type: "object" },
  }));
  const app = await harness(t, { tools: jobTools });
  await settle();
  const channel = "1e0fbad5-34d9-457f-9715-20b984d3c2af";
  const root = "a".repeat(64);
  const agent = "b".repeat(64);

  await app.registered.get("black4_create_standing_work").call({ agent }, { channel, root }, { name: "UX", instructions: "Ship" });
  await app.registered.get("black4_record_job_activity").call({ agent }, { channel, root }, { standingWorkId: "sw_1", body: "Started" });
  await app.registered.get("black4_save_context_document").call({ agent }, { channel, root }, { businessId: "biz", path: "NOTES.md", body: "hi" });
  await app.registered.get("black4_call_tool").call({ agent }, { channel, root }, { name: "update_standing_work", arguments: { standingWorkId: "sw_1", expectedVersion: 1 } });
  await app.registered.get("black4_list_standing_work").call({ agent }, { channel, root }, {});
  await app.registered.get("black4_whoami").call({ agent }, { channel, root }, {});

  const toolCalls = calls(app.mcp, "tools/call").filter((call) => call.params?.name !== "review_queue");
  const byName = (n) => toolCalls.find((call) => call.params?.name === n);
  assert.deepEqual(byName("create_standing_work").params._meta, { "ai.black4/buzz-action": "agent", "ai.black4/buzz-place": { channel, root, agent } });
  assert.deepEqual(byName("record_job_activity").params._meta, { "ai.black4/buzz-action": "agent", "ai.black4/buzz-place": { channel, root, agent } });
  assert.deepEqual(byName("save_context_document").params._meta, { "ai.black4/buzz-action": "agent", "ai.black4/buzz-place": { channel, root, agent } });
  assert.deepEqual(byName("call_tool").params._meta, { "ai.black4/buzz-action": "agent", "ai.black4/buzz-place": { channel, root, agent } });
  const noPlace = { "ai.black4/buzz-action": "agent" };
  assert.deepEqual(byName("list_standing_work").params._meta, noPlace);
  const lastWhoami = toolCalls.filter((call) => call.params?.name === "whoami").at(-1);
  assert.deepEqual(lastWhoami.params._meta, noPlace);
});

test("an agent's call is always marked an agent's, whatever it passes", async (t) => {
  const app = await harness(t, { tools: ["whoami", "save_goal", "call_tool"].map((name) => ({ name, description: name, inputSchema: { type: "object" } })) });
  await settle();
  const claim = { _meta: { "ai.black4/buzz-action": "person" } };
  await app.registered.get("black4_save_goal").call({}, {}, claim);
  await app.registered.get("black4_call_tool").call({}, {}, { name: "save_goal", arguments: {}, ...claim });
  const sent = calls(app.mcp, "tools/call").filter((call) => ["save_goal", "call_tool"].includes(call.params?.name));
  assert.equal(sent.length, 2);
  for (const call of sent) assert.deepEqual(call.params._meta, { "ai.black4/buzz-action": "agent" });
});

test("every call from a screen is marked the person's", async () => {
  const source = await readFile(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8");
  // The sites that call Black 4 without saying a person did: the plugin's own background reads, sign-in renewal, this
  // device's report, and the one door agents use, which says "agent". A new screen goes through screenCall instead.
  const unmarked = [...source.matchAll(/request\(\s*"tools\/call",\s*(?!screenCall\()\{([^\n]*)/g)].map((match) => match[1].trim());
  assert.deepEqual(unmarked, [
    "",
    'name: "review_queue", arguments: QUEUE_ARGS }, { timeoutMs: QUEUE_TIMEOUT_MS }),',
    "name, arguments: args }, { timeoutMs: LINK_TIMEOUT_MS });",
    'name: "whoami", arguments: {} }));',
    'name: "list_businesses", arguments: {} }, { timeoutMs: LINK_TIMEOUT_MS })',
    "name: RENEW_TOOL, arguments: args }, { timeoutMs: LINK_TIMEOUT_MS });",
    'name: "whoami", arguments: {} }, { timeoutMs: LINK_TIMEOUT_MS }); return true; } catch {}',
    "name, arguments: args }, { timeoutMs: CALL_TIMEOUT_MS });",
  ]);
});

/** The screen reads (`/api/v1/client/*`): a bootstrap, and a queue that answers 304 once it has been read. */
const clientReads = ({ oldest, seen = [] } = {}) => (path, input) => {
  seen.push(input);
  const reply = (status, body, etag) => ({ status, headers: { "content-type": "application/json", ...(etag ? { etag } : {}) }, body: body ? JSON.stringify(body) : "" });
  if (path === "/api/v1/client/bootstrap") return reply(200, { viewer: { data: { kind: "staff", email: "operator@example.test" } }, businesses: { businesses: [] }, reviewQueue: null, ...(oldest === undefined ? {} : { plugin: { oldest } }) });
  if (path === "/api/v1/client/queue") return input.headers["If-None-Match"] ? reply(304, null, "one") : reply(200, { kind: "black4_review_queue", reviews: [], total: 0 }, "one");
  return reply(404, { error: "no" });
};

test("an unchanged queue still checks for decisions an agent is waiting on", async (t) => {
  const real = globalThis.setTimeout, minute = [];
  globalThis.setTimeout = (fn, ms, ...rest) => (ms === 60_000 ? (minute.push(fn), 0) : real(fn, ms, ...rest));
  t.after(() => { globalThis.setTimeout = real; });
  const viewer = "1".repeat(64);
  const session = { readRemote: async () => [] };
  const relay = { snapshot: () => ({ status: "ready", viewer, origin: "https://example.test", session }), subscribe: () => () => {} };
  const running = [{ key: "agent", pubkey: "2".repeat(64), owner: viewer, relay: "wss://example.test" }];
  const seen = [];
  const app = await harness(t, { client: clientReads({ seen }), relay, running });
  await settle();
  const asked = () => calls(app.mcp, "tools/call").filter((call) => JSON.stringify(call.params).includes("review_decision_feed")).length;
  const before = asked();
  assert.ok(before > 0, "read with the first queue");
  minute.splice(0).forEach((fn) => fn()); await settle();
  assert.ok(seen.some(request => new URL(request.url).pathname.endsWith("/queue") && request.headers["If-None-Match"] === "one"));
  assert.equal(asked(), before + 1, "and again when the next poll answers 304");
});

test("every request says which Core is asking, to Black 4 only", async (t) => {
  const { CORE_CONTRACT } = await freshPlugin();
  const seen = [], app = await harness(t, { client: clientReads({ seen }) });
  await settle();
  const said = [...seen, ...app.net.requests.filter((request) => request.origin === MCP && request.path === "/mcp")].map((request) => request.headers["black4-plugin"]);
  assert.ok(said.length > 3); assert.ok(said.every((value) => value === `core/${CORE_CONTRACT} unknown`), said.join());
  assert.ok(app.net.requests.filter((request) => request.origin !== MCP).every((request) => !("black4-plugin" in request.headers)), "the sign-in server isn't told");
});

test("the plugin header carries a build and nothing that could break a header", async () => {
  const { pluginHeader, CORE_CONTRACT } = await freshPlugin();
  assert.equal(CORE_CONTRACT, 3);
  assert.deepEqual(pluginHeader("b15745633a54a969a989c87c5c11"), { "black4-plugin": `core/${CORE_CONTRACT} b15745633a54` });
  assert.deepEqual(pluginHeader("a\r\nx: y"), { "black4-plugin": `core/${CORE_CONTRACT} axy` }); assert.deepEqual(pluginHeader(null), { "black4-plugin": `core/${CORE_CONTRACT} unknown` });
});

test("a Core that Black 4 has moved past is told to update, not that the account can't", async () => {
  const { coreOutdated, featureMissing, CORE_CONTRACT } = await freshPlugin();
  assert.deepEqual([undefined, {}, { oldest: "x" }, { oldest: CORE_CONTRACT }, { oldest: CORE_CONTRACT + 1 }].map(coreOutdated), [false, false, false, false, true]);
  assert.match(featureMissing(true), /Update it in Buzz/); assert.match(featureMissing(false), /your account/);
});

test("startup shares one list_businesses answer across Core screens while agent calls stay live", async (t) => {
  const { apply, signInStore } = await freshPlugin();
  const listTools = ["whoami", "list_businesses"].map((name) => ({
    name, description: name, inputSchema: { type: "object" },
  }));
  const sample = { businesses: [{ businessId: "biz-1", name: "Meadowlark", status: "active" }] };

  const runCase = async ({ withBootstrap }) => {
    const provided = new Map();
    const registered = new Map();
    const authkit = fakeAuthKit();
    let listCalls = 0;
    const mcp = fakeMcp(authkit, {
      answer: (message) => {
        if (message.method === "tools/list") return { result: { tools: listTools } };
        const name = message.params?.name;
        if (name === "whoami") return { result: { content: [{ type: "text", text: '{"kind":"staff","email":"operator@example.test"}' }] } };
        if (name === "list_businesses") {
          listCalls += 1;
          return { result: { content: [{ type: "text", text: JSON.stringify(sample) }], structuredContent: { data: sample } } };
        }
        return { result: { content: [{ type: "text", text: "{}" }] } };
      },
    });
    const net = https({ authkit, mcp });
    const request = async (input) => {
      const path = new URL(input.url).pathname;
      if (withBootstrap && path === "/api/v1/client/bootstrap") {
        return {
          status: 200,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ viewer: { data: { kind: "staff", email: "operator@example.test" } }, businesses: sample, reviewQueue: null }),
        };
      }
      return net.request(input);
    };
    await signInStore.save(authkit.issue().refresh_token);
    let cleanup;
    const h = (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() }, children: children.flat() });
    apply({
      pluginOwner: { id: "ai.black4" },
      react: { createElement: h, useState: (v) => [typeof v === "function" ? v() : v, () => {}], useEffect: () => {}, useLayoutEffect: () => {}, useRef: (v) => ({ current: v }), useId: () => "id-1", Component: class {} },
      agents: { snapshot: () => ({ running: [] }), addTool: (tool) => { registered.set(tool.name, tool); return () => registered.delete(tool.name); }, register: () => {} },
      provide: (name, service) => provided.set(name, service),
      settingsCards: { register: () => {} },
      pages: { register: () => {} },
      panels: { register: () => {} },
      conversation: { registerLink: () => {}, registerLinkPreview: () => {} },
      browser: { available: false, View: "browser-view" },
      effect: (fn) => { const off = fn(); if (off) cleanup = cleanup ? ((a, b) => () => { b(); a(); })(cleanup, off) : off; },
      host: { request },
    });
    t.after(() => cleanup?.());
    await settle();
    const staffBridge = provided.get("black4Staff").attach({ hosts: [], request: async () => {} });
    t.after(() => staffBridge.dispose());
    const answers = await Promise.all([
      staffBridge.call("list_businesses", {}),
      staffBridge.call("list_businesses", {}),
      staffBridge.call("list_businesses", {}),
    ]);
    for (const answer of answers) assert.deepEqual(answer.structuredContent?.data, sample);
    const afterScreens = listCalls;
    await registered.get("black4_list_businesses").call({}, {}, {});
    return { afterScreens, afterAgent: listCalls };
  };

  const fromBootstrap = await runCase({ withBootstrap: true });
  assert.equal(fromBootstrap.afterScreens, 0, "bootstrap seeds list_businesses so screens make zero MCP calls");
  assert.equal(fromBootstrap.afterAgent, 1, "agent calls still hit the server directly");

  const withoutBootstrap = await runCase({ withBootstrap: false });
  assert.equal(withoutBootstrap.afterScreens, 1, "without bootstrap, boot and screens share one MCP call");
  assert.equal(withoutBootstrap.afterAgent, 2, "agent calls still hit the server directly");
});
