import assert from "node:assert/strict";
import test from "node:test";
import { createClientSync } from "../plugins/black4/plugin.js";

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
