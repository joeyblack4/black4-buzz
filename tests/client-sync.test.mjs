import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createClientSync, installWorkspace } from "../plugins/black4/plugin.js";

const mockReact = { createElement: () => null, Fragment: Symbol("Fragment") };

test("createClientSync: sends If-None-Match, answers 304 from cache, updates on new ETag, and clears on reset", async () => {
  let now = 1_000_000;
  let tokenNum = 0;
  const requests = [];
  let rev = 1;
  const sync = createClientSync({
    origin: "https://api.black4.ai",
    now: () => now,
    session: {
      accessToken: async ({ force } = {}) => {
        if (force) tokenNum += 1;
        return `tok_${tokenNum}`;
      },
    },
    request: async (input) => {
      requests.push(input);
      const etag = `W/"rev_${rev}"`;
      if (input.headers["If-None-Match"] === etag) {
        return { status: 304, headers: { etag }, body: "" };
      }
      return { status: 200, headers: { etag }, body: JSON.stringify({ rev, items: ["a"] }) };
    },
  });

  const first = await sync.get("/api/v1/client/businesses/b1/workspace");
  assert.equal(first.notModified, false);
  assert.deepEqual(first.data, { rev: 1, items: ["a"] });
  assert.equal(requests[0].headers.Authorization, "Bearer tok_0");
  assert.equal(requests[0].headers["If-None-Match"], undefined);

  const second = await sync.get("/api/v1/client/businesses/b1/workspace");
  assert.equal(second.notModified, true);
  assert.deepEqual(second.data, { rev: 1, items: ["a"] });
  assert.equal(requests[1].headers["If-None-Match"], 'W/"rev_1"');

  rev = 2;
  const third = await sync.get("/api/v1/client/businesses/b1/workspace");
  assert.equal(third.notModified, false);
  assert.deepEqual(third.data, { rev: 2, items: ["a"] });
  assert.equal(requests[2].headers["If-None-Match"], 'W/"rev_1"');

  sync.reset();
  const afterReset = await sync.get("/api/v1/client/businesses/b1/workspace");
  assert.equal(afterReset.notModified, false);
  assert.equal(requests[3].headers["If-None-Match"], undefined, "reset clears ETag cache");
});

test("createClientSync: retries once on 401 with forced token refresh and backs off cleanly on 404", async () => {
  let now = 1_000_000;
  let calls = 0;
  let mode = "401-once";
  const sync = createClientSync({
    origin: "https://api.black4.ai",
    now: () => now,
    session: {
      accessToken: async ({ force } = {}) => (force ? "fresh_tok" : "stale_tok"),
    },
    request: async (input) => {
      calls += 1;
      if (mode === "401-once" && input.headers.Authorization === "Bearer stale_tok") {
        return { status: 401, headers: {}, body: "{}" };
      }
      if (mode === "404") return { status: 404, headers: {}, body: "{}" };
      return { status: 200, headers: { etag: 'W/"ok"' }, body: JSON.stringify({ ok: true }) };
    },
  });

  const recovered = await sync.get("/api/v1/client/bootstrap");
  assert.deepEqual(recovered.data, { ok: true });
  assert.equal(calls, 2, "retried once after 401");

  mode = "404";
  assert.equal(await sync.get("/api/v1/client/businesses/b1/context"), null, "404 returns null for MCP fallback");
  const callsAfter404 = calls;
  assert.equal(await sync.get("/api/v1/client/businesses/b1/context"), null, "backs off during 5-minute window");
  assert.equal(calls, callsAfter404, "no extra network request while backed off");

  now += 5 * 60 * 1000 + 1;
  mode = "ok";
  const backOnline = await sync.get("/api/v1/client/businesses/b1/context");
  assert.deepEqual(backOnline.data, { ok: true });
});

function loadWorkspaceDataStores() {
  const read = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
  const src = [
    "function panelUnwrap(x) { return x?.data ?? x; }",
    read("src/workspace/reviews-tab-model.js"),
    read("src/workspace/reviews-tab-data.js"),
    read("src/workspace/reports-tab-model.js"),
    read("src/workspace/reports-tab-data.js"),
    "return { reviewsTabStore, reportsStore };",
  ].join("\n\n");
  return new Function(src)();
}

test("reviewsTabStore and reportsStore use Client Sync API with silent 304 and MCP fallback", async () => {
  const { reviewsTabStore, reportsStore } = loadWorkspaceDataStores();

  const mcpCalls = [];
  const syncPaths = [];
  let syncMode = "200";
  const sync = async (path) => {
    syncPaths.push(path);
    if (syncMode === "null") return null;
    if (syncMode === "304") return { data: null, notModified: true };
    if (path.includes("kind=report")) {
      return { data: { businessId: "b1", reviews: [{ id: "rep1", kind: "report", title: "Weekly" }] }, notModified: false };
    }
    return { data: { businessId: "b1", reviews: [{ id: "rev1", kind: "review", title: "Approve" }] }, notModified: false };
  };
  const call = async (name, args) => {
    mcpCalls.push({ name, args });
    return { businessId: args.businessId, reviews: [{ id: "mcp1", kind: args.kind, title: "From MCP" }] };
  };

  const reviews = reviewsTabStore(call, { sync });
  let reviewEmits = 0;
  reviews.subscribe(() => { reviewEmits += 1; });
  await reviews.load("b1");
  assert.equal(syncPaths[0], "/api/v1/client/businesses/b1/reviews?view=list&kind=review&limit=50");
  assert.equal(reviews.stateOf("b1").reviews[0].id, "rev1");
  assert.equal(mcpCalls.length, 0);

  syncMode = "304";
  const emitsBefore304 = reviewEmits;
  await reviews.load("b1", { force: true, quiet: true });
  assert.equal(reviewEmits, emitsBefore304, "quiet 304 skips subscriber re-render");

  const reports = reportsStore(call, { sync });
  let reportEmits = 0;
  reports.subscribe(() => { reportEmits += 1; });
  syncMode = "200";
  await reports.load("b1", { who: "me" });
  assert.equal(syncPaths[2], "/api/v1/client/businesses/b1/reviews?view=list&kind=report&limit=50&to=me");
  assert.equal(reports.stateOf("b1", "me").reports[0].id, "rep1");
  assert.equal(mcpCalls.length, 0);

  syncMode = "304";
  const reportEmitsBefore304 = reportEmits;
  await reports.load("b1", { force: true, quiet: true, who: "me" });
  assert.equal(reportEmits, reportEmitsBefore304, "quiet report 304 skips subscriber re-render");

  syncMode = "null";
  await reports.load("b1", { force: true, who: "all" });
  assert.equal(mcpCalls.length, 1, "falls back to MCP list_reviews when sync returns null");
  assert.equal(reports.stateOf("b1", "all").reports[0].id, "mcp1");
});

test("installWorkspace registers save-to-context and yields dynamically to legacy Staff (< workspaceVersion 2)", () => {
  const actions = [];
  let legacySaveToContext = false;
  const ctx = {
    react: mockReact,
    effect: () => {},
    relay: { snapshot: () => ({ origin: "https://relay.example.test", viewer: "a".repeat(64) }), subscribe: () => () => {} },
    pages: { register: () => () => {} },
    panels: { register: () => () => {} },
    conversation: {
      registerLink: () => () => {},
      registerLinkPreview: () => () => {},
      registerMessageAction: (action) => { actions.push(action); return () => {}; },
    },
  };
  const ws = installWorkspace(ctx, {
    sections: { registerCard: () => () => {} },
    lookup: () => undefined,
    listen: () => () => {},
    account: () => ({ kind: "customer", email: "user@example.test" }),
    call: async () => ({ businesses: [] }),
    legacySaveToContext: () => legacySaveToContext,
  });
  const saveAction = actions.find((a) => a.id === "save-to-context");
  assert.ok(saveAction, "Core registers save-to-context message action");
  assert.equal(saveAction.matches({ content: "Key decision from chat", delivery: "seen" }), true);
  legacySaveToContext = true;
  assert.equal(saveAction.matches({ content: "Key decision from chat", delivery: "seen" }), false, "yields when legacy Staff owns save-to-context");
  ws.dispose();
});

test("toolKey: the key is only in the body of one request to Black 4, and no error repeats it", async () => {
  const KEY = "tok-fake1", seen = [];
  let answer = () => ({ status: 201, body: JSON.stringify({ connection: { id: "c1", status: "active" } }) });
  const sync = createClientSync({ origin: "https://api.black4.ai", session: { accessToken: async ({ force } = {}) => (force ? "fresh" : "stale") }, request: async (input) => { seen.push(input); return answer(input); } });
  await sync.toolKey("b/1", "catalog-posthog", { connectionId: "c 9" });
  assert.deepEqual([seen[0].method, seen[0].url, seen[0].body], ["GET", "https://api.black4.ai/api/v1/client/businesses/b%2F1/tools/catalog-posthog/key?connectionId=c%209", undefined]);
  await sync.toolKey("b1", "catalog-posthog", { connectionId: "c9", values: { apiKey: KEY } });
  assert.deepEqual(JSON.parse(seen[1].body), { values: { apiKey: KEY }, connectionId: "c9" });
  assert.equal(JSON.stringify({ ...seen[1], body: "" }).includes(KEY), false);

  answer = (input) => input.headers.Authorization === "Bearer stale" ? { status: 401, body: "" } : { status: 201, body: JSON.stringify({ connection: { id: "c1" } }) };
  const before = seen.length;
  await sync.toolKey("b1", "catalog-posthog", { values: { apiKey: KEY } });
  assert.equal(seen.length - before, 2, "a lapsed sign-in is renewed once");

  const fails = async (reply) => { answer = reply; try { await sync.toolKey("b1", "catalog-posthog", { values: { apiKey: KEY } }); } catch (error) { assert.equal(`${error.message}${error.stack}`.includes(KEY), false); return error; } return assert.fail("expected a failure"); };
  assert.equal((await fails(() => { throw new Error(`socket closed sending ${KEY}`); })).code, "offline");
  assert.equal((await fails(() => ({ status: 404, body: JSON.stringify({ code: "not_found", error: "Unknown client sync route." }) }))).code, "unavailable");
  const refused = await fails(() => ({ status: 409, body: JSON.stringify({ code: "site_already_connected", error: "Already connected." }) }));
  assert.deepEqual([refused.message, refused.serverCode], ["Already connected.", "site_already_connected"]);
  await fails(() => ({ status: 502, body: `<html>${KEY}</html>` }));
});

test("createClientSync: an optional address missing on an older Black 4 doesn't switch the others off", async () => {
  const asked = [];
  const sync = createClientSync({
    origin: "https://api.black4.ai", session: { accessToken: async () => "tok" },
    request: async ({ url }) => {
      asked.push(new URL(url).pathname);
      return url.endsWith("/changes") ? { status: 404, headers: {}, body: "{}" } : { status: 200, headers: {}, body: JSON.stringify({ ok: true }) };
    },
  });
  assert.equal(await sync.get("/api/v1/client/businesses/b1/changes", { optional: true }), null);
  assert.deepEqual((await sync.get("/api/v1/client/businesses/b1/workspace"))?.data, { ok: true });
  assert.equal(asked.length, 2);
});

test("read: a screen's read is whole and names its business in the address; what it isn't for goes to /mcp", async () => {
  const requests = [];
  let answer = () => ({ status: 200, headers: { etag: 'W/"one"' }, body: JSON.stringify({ result: { metrics: [] } }) });
  const sync = createClientSync({
    origin: "https://api.black4.ai", session: { accessToken: async () => "tok" },
    request: async (input) => { requests.push(input); return answer(input); },
  });
  assert.deepEqual((await sync.read("inspect_warehouse", { businessId: "b/1", operation: "semantics" }, { timeoutMs: 90_000 })).data, { result: { metrics: [] } });
  const url = new URL(requests[0].url);
  assert.equal(url.pathname, "/api/v1/client/businesses/b%2F1/read/inspect_warehouse");
  assert.deepEqual(JSON.parse(url.searchParams.get("input")), { operation: "semantics" });
  assert.deepEqual([requests[0].method, requests[0].timeoutMs], ["GET", 90_000]);
  await sync.read("get_my_work", { businessId: "b1" });
  assert.equal(requests[1].url, "https://api.black4.ai/api/v1/client/businesses/b1/read/get_my_work");

  requests.length = 0;
  for (const [name, args] of [["save_goal", { businessId: "b1", goal: "Grow" }], ["query_metric", { businessId: "b1", name: "sales" }], ["toString", { businessId: "b1" }],
    ["list_integration_catalog", {}], ["inspect_warehouse", { businessId: "b1", operation: "connections" }], ["inspect_warehouse", { businessId: "b1", operation: "sample_query", sql: "select 1" }]])
    assert.equal(await sync.read(name, args), null, name);
  assert.equal(requests.length, 0, "nothing else is asked at that address");

  // A Black 4 without the address: /mcp is asked, and the other addresses still work.
  answer = ({ url: at }) => (at.includes("/read/") ? { status: 404, headers: {}, body: JSON.stringify({ code: "not_found", error: "Unknown client sync route." }) } : { status: 200, headers: {}, body: "{}" });
  assert.equal(await sync.read("get_my_work", { businessId: "b1" }), null);
  assert.deepEqual((await sync.get("/api/v1/client/businesses/b1/workspace"))?.data, {});
  // So is a sign-in that needs something, which /mcp tells the person about.
  for (const [status, code] of [[401, "invalid_token"], [403, "signin_idle"], [403, "no_black4_access"]]) {
    answer = () => ({ status, headers: {}, body: JSON.stringify({ code, error: "No." }) });
    assert.equal(await sync.read("get_my_work", { businessId: "b1" }), null, code);
  }
  // Black 4's own refusal reads the same here as over /mcp.
  const fails = (respond) => { answer = respond; return sync.read("inspect_warehouse", { businessId: "b1", operation: "semantics" }).then(() => assert.fail("refused"), (error) => [error.code, error.serverCode, error.status, error.message]); };
  assert.deepEqual(await fails(() => ({ status: 409, headers: {}, body: JSON.stringify({ code: "warehouse_not_provisioned", error: "No warehouse yet." }) })), [undefined, "warehouse_not_provisioned", 409, "No warehouse yet."]);
  // A table that's gone is an answer, not a missing address: asking /mcp as well would spend a second of a Free business's calls.
  const gone = { status: 404, headers: {}, body: JSON.stringify({ code: "warehouse_request_refused", error: "That table isn't here any more." }) };
  assert.deepEqual(await fails(() => gone), [undefined, "warehouse_request_refused", 404, "That table isn't here any more."]);
  assert.deepEqual((answer = () => ({ status: 200, headers: {}, body: "{}" }), (await sync.get("/api/v1/client/bootstrap"))?.data), {}, "and the other addresses are still asked");
  for (const body of ["", "<html>", '{"error":"not_found"}']) { answer = () => ({ status: 404, headers: {}, body }); assert.equal(await sync.read("get_my_work", { businessId: "b1" }), null, `no such address: ${body}`); }
  assert.deepEqual(await fails(() => { throw new Error("socket hang up"); }), ["offline", undefined, undefined, "Couldn't reach Black 4. Check your connection and try again."]);
  assert.equal((await fails(() => ({ status: 200, headers: {}, body: "<html>" })))[3], "Black 4 couldn't do this just now. Try again.");
});
