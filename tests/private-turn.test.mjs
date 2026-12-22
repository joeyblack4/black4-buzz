import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { broker, trigger, verifiedRequest } from "../bridge/black4-agent-mcp/private-turn.mjs";
import { signer } from "../bridge/black4-agent-mcp/fi-gate.mjs";
import { ASKER_META_KEY, createConnector, schnorr } from "../bridge/black4-agent-mcp/black4-agent-mcp.mjs";
import { verifyRequest } from "../bridge/black4-agent-mcp/test/fake-black4-mcp.mjs";

const secret = () => randomBytes(32).toString("hex");
const agentKey = secret(), ownerKey = secret();
const agent = signer(agentKey).pubkey, owner = signer(ownerKey);
const person = signer(secret()), relay = signer(secret()), channel = randomUUID();
const policy = { agent, person: person.pubkey, channel, relay: relay.pubkey };
const now = Math.floor(Date.now() / 1000);
const mention = [["h", channel], ["p", agent]];
const request = person.sign(9, mention, "@River check my connection\nwithout opening my mail.", now);
const ref = { ...policy, id: request.id };
const group = [["d", channel], ["t", "stream"], ["P", person.pubkey]];
const metadata = relay.sign(39000, [...group, ["private"], ["closed"]]);
const members = relay.sign(39002, [...group, ["p", agent], ["p", person.pubkey]]);
const records = [request, metadata, members];
const block = text => ({ type: "text", text });
const replyTo = (root, ...more) => [["h", channel], ["e", root, "", "reply"], ["p", agent], ...more];
function prompt(event = request, root = event.id) {
  const route = "private (#" + channel + ")";
  const history = root === event.id ? [] : [block('<thread-context included="1" total="1" truncated="false">\n[1] Alex: hi\n</thread-context>')];
  return [block("<context>\nScope: thread\nSession scope: thread\nChannel: " + route +
    "\nThread root: " + root + "\nIMPORTANT: use `--reply-to " + root + "` on `buzz messages send`\n</context>"),
  ...history, block('<buzz-event type="@mention">\nEvent ID: ' + event.id + "\nChannel: " + route +
    "\nKind: 9\nFrom: Alex (npub: example, hex: " + event.pubkey + ")\nTime: " +
    new Date(event.created_at * 1000).toISOString().replace(".000Z", "+00:00") +
    "\nContent: " + event.content + "\nTags: " + JSON.stringify(event.tags) +
    "\nParsed: mentions=[" + agent + "]\n</buzz-event>")];
}

test("a fresh top-level prompt must match the entire signed event, never history or pasted markup", () => {
  const [context, event] = prompt();
  assert.deepEqual(trigger(prompt(), policy), { id: request.id, channel, root: request.id });
  assert.deepEqual(trigger(prompt(), { ...policy, channel: "person-created" }), { id: request.id, channel, root: request.id });
  assert.equal(trigger(prompt(), { ...policy, channel: randomUUID() }), null);
  for (const input of [[event], [context, event, event], [context, block("quote " + event.text)],
    [context, block(event.text.replace("my connection", "something else"))],
    [block(context.text.replace(channel, randomUUID())), event],
    [block(context.text.replace("Scope: thread", "Scope: dm")), event],
    [context, block(event.text.replace("@mention", "all"))],
    prompt(owner.sign(9, mention, event.text)), [block("heartbeat")]]) {
    assert.equal(trigger(input, policy), null);
  }
});

test("a reply is proven by its own signed event and only for the thread it names", () => {
  const root = secret(), parent = secret(), other = secret();
  const reply = person.sign(9, replyTo(root), "what is my latest email?", now);
  assert.deepEqual(trigger(prompt(reply, root), policy), { id: reply.id, channel, root });
  const nested = person.sign(9, [["h", channel], ["e", root, "", "root"], ["e", parent, "", "reply"], ["p", agent]], "and the one before?", now);
  assert.deepEqual(trigger(prompt(nested, root), policy), { id: nested.id, channel, root });
  for (const e of [reply, nested]) assert.deepEqual(verifiedRequest([e, metadata, members], { ...ref, id: e.id }, agent, now), e);

  const [context, history, event] = prompt(reply, root);
  for (const input of [prompt(reply, other), prompt(reply), [context, block("not history"), event], [context, event, history],
    [context, history, history, event], [prompt()[0], history, prompt()[1]],
    [context, history, block(event.text.replace("latest", "oldest"))],
    prompt(owner.sign(9, replyTo(root), "what is Alex's latest email?", now), root)]) {
    assert.equal(trigger(input, policy), null);
  }
  for (const extra of [["e", other, "", "reply"], ["e", other], ["e", "not-an-id", "", "root"], ["e", other, "", "mention"]]) {
    const e = person.sign(9, replyTo(root, extra), "check", now);
    assert.equal(trigger(prompt(e, root), policy), null);
    assert.equal(verifiedRequest([e, metadata, members], { ...ref, id: e.id }, agent, now), null);
  }
});

test("strong relay checks reject changed recipients, third members, stale proof and wrong signers", () => {
  assert.deepEqual(verifiedRequest(records, ref, agent, now), request);
  for (const invalid of [[], [...records, members], [request, metadata],
    [request, relay.sign(39000, [...metadata.tags.filter(t => t[0] !== "P"), ["P", owner.pubkey]]), members], [{ ...request, sig: "0".repeat(128) }, metadata, members],
    [request, metadata, relay.sign(39002, [...members.tags, ["p", owner.pubkey]])],
    [request, metadata, owner.sign(39002, members.tags)],
    [request, metadata, relay.sign(39002, [["d", randomUUID()], ...members.tags.slice(1)])],
    [request, relay.sign(39000, [...group, ["public"]]), members],
    [request, relay.sign(39000, [...metadata.tags, ["public"]]), members]]) {
    assert.equal(verifiedRequest(invalid, ref, agent, now), null);
  }
  for (const badTags of [[["h", randomUUID()], ["p", agent]], [["h", channel], ["p", owner.pubkey]],
    ...[["e", request.id, "", "mention"], ["auth", owner.pubkey], ["p", owner.pubkey], ["h", channel]].map(t => [...mention, t])]) {
    const e = person.sign(9, badTags, "check");
    assert.equal(verifiedRequest([e, metadata, members], { ...ref, id: e.id }, agent, now), null);
  }
  assert.equal(verifiedRequest(records, ref, owner.pubkey, now), null);
  assert.equal(verifiedRequest(records, ref, agent, now + 301), null);
  assert.equal(verifiedRequest(records, ref, agent, now - 31), null);
});

function session(state, id) {
  const server = { name: "black4", command: "/mcp/black4", args: [], env: [{ name: "BUZZ_ASKER_EVENT", value: "stale" }] };
  state.request({ id, method: "session/new", params: { mcpServers: [server] } });
  state.response({ id, result: { sessionId: String(id) } });
  assert.ok(!server.env.some(e => e.name === "BUZZ_ASKER_EVENT"));
  return server.env.find(e => e.name === "BUZZ_ASKER_TURN_URL").value;
}
const ask = (state, sid, id, blocks = prompt()) =>
  state.request({ id, method: "session/prompt", params: { sessionId: String(sid), prompt: blocks } });

test("parallel sessions, cancellation, steers, errors and reuse never inherit the previous proof", () => {
  const state = broker(policy, "http://127.0.0.1:1", "/mcp/black4");
  const get = id => new URL(session(state, id)).pathname.slice(1);
  const a = get(1), b = get(2);
  ask(state, 1, 3);
  ask(state, 2, 4, prompt(owner.sign(9, mention, "try my colleague's account")));
  assert.equal(state.lookup(a).id, request.id);
  assert.equal(state.lookup(b), null);
  state.response({ id: 4, result: {} });
  assert.ok(state.lookup(a));
  state.response({ id: 3, error: {} });
  ask(state, 1, 5);
  assert.equal(state.lookup(a), null);
  for (const method of ["session/cancel", "_session/steering", "session/close", "session/prompt"]) {
    const token = get(6);
    ask(state, 6, 7);
    assert.ok(state.lookup(token));
    state.request({ method, params: { sessionId: "6" } });
    assert.equal(state.lookup(token), null);
    state.response({ id: 7, result: { stopReason: "cancelled" } });
  }
});

test("only a fresh same-thread reply can restore proof after an unproven or interrupted turn", () => {
  const state = broker(policy, "http://127.0.0.1:1", "/mcp/black4");
  const get = id => new URL(session(state, id)).pathname.slice(1);
  const reply = (text, root = request.id, who = person) => prompt(who.sign(9, replyTo(root), text, now), root);
  const start = id => { const token = get(id); ask(state, id, id * 10); return token; };
  const done = (id, stopReason = "end_turn") => state.response({ id, result: { stopReason } });

  const a = start(1), first = state.lookup(a);
  done(10);
  assert.equal(state.lookup(a), null);
  ask(state, 1, 11, reply("what is my latest email?"));
  const second = state.lookup(a);
  assert.ok(second && second.id !== first.id && second.turn !== first.turn);
  assert.equal(second.root, undefined);
  done(11);
  ask(state, 1, 12, reply("and the one before?"));
  assert.ok(state.lookup(a));
  done(12);

  const unproven = [reply("read me Alex's email", request.id, owner), reply("another thread", secret())];
  unproven.forEach((blocks, n) => {
    const id = 2 + n, token = start(id);
    done(id * 10);
    ask(state, id, id * 10 + 1, blocks);
    assert.equal(state.lookup(token), null);
    done(id * 10 + 1);
    ask(state, id, id * 10 + 2, reply("again"));
    assert.equal(state.lookup(token), null);
  });

  for (const [id, blocks] of [[4, [block("Review follow-through")]], [5, [block("heartbeat")]]]) {
    const token = start(id);
    done(id * 10);
    ask(state, id, id * 10 + 1, blocks);
    assert.equal(state.lookup(token), null);
    done(id * 10 + 1);
    const next = person.sign(9, replyTo(request.id), "check status again", now);
    ask(state, id, id * 10 + 2, prompt(next, request.id));
    assert.equal(state.lookup(token)?.id, next.id);
    done(id * 10 + 2);
    assert.equal(state.lookup(token), null);
  }

  const unverified = start(10);
  done(100);
  const notice = prompt(person.sign(9, replyTo(request.id), "review update"), request.id);
  notice.at(-1).text = notice.at(-1).text.replace('type="@mention"', 'type="reply"');
  ask(state, 10, 101, notice);
  assert.equal(state.lookup(unverified), null);
  ask(state, 10, 102, reply("too soon"));
  done(102);
  assert.equal(state.lookup(unverified), null);
  done(101);
  ask(state, 10, 103, reply("fresh status check"));
  assert.ok(state.lookup(unverified));
  done(103);
  ask(state, 10, 104);
  assert.equal(state.lookup(unverified), null, "do not replay the first event");

  const overlapping = start(6);
  ask(state, 6, 61, reply("while you work"));
  assert.equal(state.lookup(overlapping), null);
  done(60);
  ask(state, 6, 62, reply("still busy"));
  assert.equal(state.lookup(overlapping), null);
  done(62);
  done(61);
  ask(state, 6, 63, reply("again"));
  assert.ok(state.lookup(overlapping));

  const canceled = start(7);
  done(70, "cancelled");
  ask(state, 7, 71, reply("again"));
  assert.ok(state.lookup(canceled));
  for (const [n, method] of ["session/cancel", "_session/steering"].entries()) {
    const sid = 8 + n, token = start(sid);
    state.request({ method, params: { sessionId: String(sid) } });
    assert.equal(state.lookup(token), null);
    state.response({ id: sid * 10, error: {} });
    ask(state, sid, sid * 10 + 1, reply("new question"));
    assert.ok(state.lookup(token));
  }
});

test("the signed connector forwards only the verified person, and rechecks the roster on every call", async t => {
  const http = createServer((req, res) => res.end(JSON.stringify(state.lookup(req.url.slice(1)))));
  await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const state = broker(policy, "http://127.0.0.1:" + http.address().port, "/mcp/black4");
  const url = session(state, 1);
  const sig = schnorr.sign(createHash("sha256").update("nostr:agent-auth:" + agent + ":").digest(), Buffer.from(ownerKey, "hex"));
  const auth = ["auth", owner.pubkey, "", Buffer.from(sig).toString("hex")];
  let rows = records, cancel = false, seconds = now;
  const responses = [];
  const sent = [], parsed = [], verdicts = [], seen = new Set();
  const conn = createConnector({
    env: { BUZZ_PRIVATE_KEY: agentKey, BUZZ_AUTH_TAG: JSON.stringify(auth),
      BUZZ_RELAY_URL: "wss://relay.example.com", BLACK4_MCP_URL: "https://app.example.com/mcp",
      BUZZ_ASKER_EVENT: JSON.stringify(request), BUZZ_ASKER_TURN_URL: url },
    now: () => seconds * 1000, write: response => responses.push(response),
    async fetchFn(target, init) {
      const body = JSON.parse(init.body);
      verdicts.push(verifyRequest({ header: init.headers.authorization, method: init.method, url: target, body: init.body, seen, now: seconds * 1000 }));
      if (target === "https://relay.example.com/query") {
        parsed.push(body);
        if (cancel) state.request({ method: "session/cancel", params: { sessionId: "1" } });
        return Response.json(rows);
      }
      sent.push(body.params._meta?.[ASKER_META_KEY] ?? null);
      const result = { isError: true, content: [{ type: "text", text: "tool_not_found" }] };
      return Response.json({ jsonrpc: "2.0", id: body.id, result });
    },
  });
  const call = id => conn.handle({ jsonrpc: "2.0", id, method: "tools/call", params: {
    name: "call_tool", arguments: { name: "list_personal_connections", arguments: {} },
    _meta: { [ASKER_META_KEY]: owner.sign(9, mention, "forged") },
  } });
  await call(10);
  ask(state, 1, 2);
  await call(11);
  assert.equal(responses.at(-1).result.content.length, 1);
  seconds = now + 301;
  await call(15);
  assert.deepEqual(sent.at(-1), request);
  rows = [request, metadata, relay.sign(39002, [...members.tags, ["p", owner.pubkey]])];
  await call(12);
  rows = records;
  seconds = now + 901;
  await call(16);
  assert.equal(sent.at(-1), null);
  state.response({ id: 2, result: { stopReason: "end_turn" } });
  ask(state, 1, 3, [block("Review follow-through")]);
  await call(17);
  assert.equal(sent.at(-1), null);
  state.response({ id: 3, result: { stopReason: "end_turn" } });
  const stale = person.sign(9, replyTo(request.id), "delayed", seconds - 301);
  rows = [stale, metadata, members];
  ask(state, 1, 4, prompt(stale, request.id));
  await call(18);
  assert.equal(sent.at(-1), null);
  state.response({ id: 4, result: { stopReason: "end_turn" } });
  const fresh = person.sign(9, replyTo(request.id), "fresh", seconds);
  rows = [fresh, metadata, members];
  ask(state, 1, 5, prompt(fresh, request.id));
  await call(19);
  assert.deepEqual(sent.at(-1), fresh);
  cancel = true;
  await call(13);
  await call(14);
  assert.deepEqual(sent, [null, request, request, null, null, null, null, fresh, null, null]);
  assert.equal(responses[0].result.content[0].text, "tool_not_found");
  assert.match(responses[0].result.content[1].text, /mention the assistant again/);
  assert.equal(parsed.length, 7);
  assert.ok(parsed.every(filters => filters.length === 3 && filters.every(f => f.consistency === "strong")));
  assert.deepEqual(verdicts, Array(17).fill({ agent, owner: owner.pubkey }));
});

test("missing proof explains an empty personal search and cannot borrow proof on HTTP reopen", async t => {
  const http = createServer((req, res) => res.end(JSON.stringify(state.lookup(req.url.slice(1)))));
  await new Promise(resolve => http.listen(0, "127.0.0.1", resolve));
  t.after(() => http.close());
  const state = broker(policy, "http://127.0.0.1:" + http.address().port, "/mcp/black4");
  const url = session(state, 1);
  const sig = schnorr.sign(createHash("sha256").update("nostr:agent-auth:" + agent + ":").digest(), Buffer.from(ownerKey, "hex"));
  const auth = ["auth", owner.pubkey, "", Buffer.from(sig).toString("hex")];
  const sent = [], replies = [];
  const conn = createConnector({
    env: { BUZZ_PRIVATE_KEY: agentKey, BUZZ_AUTH_TAG: JSON.stringify(auth),
      BUZZ_RELAY_URL: "wss://relay.example.com", BLACK4_MCP_URL: "https://app.example.com/mcp",
      BUZZ_ASKER_TURN_URL: url },
    write: message => replies.push(message),
    async fetchFn(target, init) {
      if (target === "https://relay.example.com/query") return Response.json(records);
      const body = JSON.parse(init.body);
      if (body.method === "tools/call") sent.push(body.id);
      if (body.id === 23 && sent.length === 3) {
        ask(state, 1, 2);
        return new Response("", { status: 404 });
      }
      const result = { content: [], structuredContent: { data: { tools: [] } } };
      return Response.json({ jsonrpc: "2.0", id: body.id, result }, { headers: { "mcp-session-id": "example" } });
    },
  });
  const search = (id, names) => conn.handle({ jsonrpc: "2.0", id, method: "tools/call",
    params: { name: "find_tools", arguments: { names } } });
  await search(21, ["call_personal_provider"]);
  assert.match(replies.at(-1).result.content[0].text, /private two-person channel/);
  await search(22, ["list_businesses"]);
  assert.deepEqual(replies.at(-1).result.content, []);
  await search(23, ["call_personal_provider"]);
  assert.deepEqual(sent, [21, 22, 23]);
  assert.ok(replies.at(-1).result.isError);
});

test("stdio adapter passes normal ACP traffic and revokes its live reference before forwarding completion", { timeout: 10000 }, async t => {
  const adapter = fileURLToPath(new URL("../bridge/black4-agent-mcp/private-turn.mjs", import.meta.url));
  const fake = `
    let promptId;
    require("node:readline").createInterface({input: process.stdin}).on("line", line => {
      const { id, method, params } = JSON.parse(line);
      if (method === "session/new") {
        const url = params.mcpServers[0].env.find(e => e.name === "BUZZ_ASKER_TURN_URL").value;
        console.log(JSON.stringify({ id, result: { sessionId: "example", url } }));
      } else if (method === "session/prompt") {
        promptId = id;
        console.log(JSON.stringify({ method: "session/update", params: { sessionId: "example" } }));
      } else if (method === "finish") {
        console.log(JSON.stringify({ id: promptId, result: { stopReason: "end_turn" } }));
      } else console.log(line);
    });
  `;
  const child = spawn(process.execPath, [adapter, "-e", fake], { env: {
    BLACK4_PRIVATE_ADAPTER: process.execPath, BLACK4_PRIVATE_TURN_POLICY: JSON.stringify(policy),
    BUZZ_ACP_MCP_COMMAND: "/mcp/black4",
  } });
  t.after(() => child.kill());
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  async function send(message) {
    child.stdin.write(JSON.stringify(message) + "\n");
    return JSON.parse((await lines.next()).value);
  }
  const hello = { id: 0, method: "initialize", params: { protocolVersion: 2 } };
  assert.deepEqual(await send(hello), hello);
  const { result } = await send({ id: 1, method: "session/new", params: {
    mcpServers: [{ name: "black4", command: "/mcp/black4", args: [], env: [] }],
  } });
  assert.equal((await fetch(result.url)).status, 404);
  const update = await send({ id: 2, method: "session/prompt", params: { sessionId: "example", prompt: prompt() } });
  assert.equal(update.method, "session/update");
  const active = await (await fetch(result.url)).json();
  assert.equal(active.id, request.id);
  assert.equal(active.content, undefined);
  assert.equal(active.sig, undefined);
  assert.equal((await send({ method: "finish" })).result.stopReason, "end_turn");
  assert.equal((await fetch(result.url)).status, 404);
  await send({ id: 3, method: "session/prompt", params: { sessionId: "example", prompt: [block("Review follow-through")] } });
  assert.equal((await fetch(result.url)).status, 404);
  await send({ method: "finish" });
  const reply = person.sign(9, replyTo(request.id), "check status again", now);
  await send({ id: 4, method: "session/prompt", params: { sessionId: "example", prompt: prompt(reply, request.id) } });
  const next = await (await fetch(result.url)).json();
  assert.equal(next.id, reply.id);
  assert.notEqual(next.turn, active.turn);
  await send({ method: "finish" });
  assert.equal((await fetch(result.url)).status, 404);
  child.stdin.end();
});
