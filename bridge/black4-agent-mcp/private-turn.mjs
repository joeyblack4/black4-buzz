// Host-side turn proof adapter for the stock buzz-acp 0.5.30 Claude wire format.
// Supports two strict modes:
//   - "private" (default): strict 2-member private stream for delegated personal tools.
//   - "asker": verified channel/thread/DM asker proof for shared business-seat or
//     staff agents (narrows access to agent ∩ asker; never widens).
// The harness sends separate ACP text blocks. Never search user text or history
// for a trigger. A turn reference contains no message, signature or key material.
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { verifyEvent } from "./fi-gate.mjs";

const hash = value => createHash("sha256").update(value).digest("hex");
const hex = /^[a-f0-9]{64}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const nonce = () => randomBytes(32).toString("hex");
const tags = (event, key) => event.tags.filter(t => t[0] === key);
const only = (event, key, value) => {
  const matches = tags(event, key);
  return matches.length === 1 && matches[0][1] === value;
};
const MAX_SEEN_IDS = 2000;
// Standing context sections emitted in fixed order on turn 1 only by pinned
// buzz-acp 0.5.30 for legacy-protocol harnesses (e.g. codex-acp) that do not
// receive systemPrompt on session/new.
const STANDING_TAGS = [
  "base",
  "agent-instructions",
  "team-instructions",
  "core-memory",
  "huddle-instructions",
  "channel-canvas",
];

function stripStandingPrefix(texts) {
  let i = 0, tagCursor = 0;
  while (i < texts.length && tagCursor < STANDING_TAGS.length) {
    const text = texts[i];
    let matched = -1;
    for (let t = tagCursor; t < STANDING_TAGS.length; t++) {
      const tag = STANDING_TAGS[t];
      if (text.startsWith("<" + tag + ">") && text.endsWith("</" + tag + ">")) {
        matched = t;
        break;
      }
    }
    if (matched < 0) break;
    tagCursor = matched + 1;
    i++;
  }
  return texts.slice(i);
}

function validEventShape(e) {
  return Boolean(e && Array.isArray(e.tags) &&
    e.tags.every(t => Array.isArray(t) && t.length && t.every(v => typeof v === "string")) &&
    typeof e.content === "string" && Number.isSafeInteger(e.created_at) &&
    /^[0-9a-f]{128}$/.test(e.sig) && verifyEvent(e));
}

function rememberSeen(seen, id) {
  seen.add(id);
  while (seen.size > MAX_SEEN_IDS) seen.delete(seen.values().next().value);
}

// The thread a message belongs to: its own id at the top level, the root its
// `e` tags name in a reply, null when those tags are anything else.
function threadRoot(event) {
  const refs = tags(event, "e");
  if (!refs.length) return event.id;
  if (!refs.every(t => hex.test(t[1]) && t[1] !== event.id)) return null;
  const [root, reply] = ["root", "reply"].map(mark => refs.filter(t => t[3] === mark));
  if (refs.length === 1 && reply.length === 1) return reply[0][1];
  return refs.length === 2 && root.length === 1 && reply.length === 1 ? root[0][1] : null;
}

function parseMention(blocks) {
  if (!Array.isArray(blocks) || blocks.length < 2 || blocks.length > 3 ||
      !blocks.every(b => b?.type === "text" && typeof b.text === "string")) return null;
  const texts = blocks.map(b => b.text), context = texts[0], event = texts.at(-1);
  // A reply carries the thread so far in a block of its own. It is never read.
  const history = texts.length === 3 ? texts[1] : null;
  if (history !== null && !(history.startsWith("<thread-context ") && history.endsWith("\n</thread-context>"))) return null;
  if (event.length > 65536) return null;
  const route = /^<context>\nScope: thread\nSession scope: thread\nChannel: ([^\n]+)\n/.exec(context);
  const match = /^<buzz-event type="@mention">\nEvent ID: ([0-9a-f]{64})\nChannel: ([^\n]+)\nKind: 9\nFrom: [^\n]+hex: ([0-9a-f]{64})\)\nTime: ([^\n]+)\nContent: ([\s\S]*)\nTags: (\[[^\n]+\])(?:\nParsed: [^\n]*)?\n<\/buzz-event>$/.exec(event);
  if (!match || !route || !context.endsWith("\n</context>")) return null;
  const [, id, channel, author, time, content, rawTags] = match;
  const root = /\nThread root: ([0-9a-f]{64})\n/.exec(context)?.[1];
  const channelId = /\(#([a-f0-9-]+)\)$/.exec(channel)?.[1] ?? channel;
  if (channel !== route[1] || !uuid.test(channelId) ||
      !root || (history !== null && root === id) ||
      !context.includes("--reply-to " + root + "`") ||
      !content.trim()) return null;
  // Bind every byte of the rendered request to the event recovered from
  // the relay. Edits, batches and merged turns get no proof.
  try {
    const tags = JSON.parse(rawTags);
    return hash(JSON.stringify([0, author, Date.parse(time) / 1000, 9, tags, content])) === id &&
      threadRoot({ id, tags }) === root ? { id, channel: channelId, root, author } : null;
  } catch { return null; }
}

function parseAskerPrompt(blocks, { allowStandingPrefix = false } = {}) {
  if (!Array.isArray(blocks) || !blocks.length ||
      !blocks.every(b => b?.type === "text" && typeof b.text === "string")) return null;
  const rawTexts = blocks.map(b => b.text);
  // Standing sections (turn 1 of legacy-protocol harnesses only) and prior
  // history are in their own blocks and are never read or searched.
  const texts = allowStandingPrefix ? stripStandingPrefix(rawTexts) : rawTexts;
  if (texts.length < 2 || texts.length > 3) return null;
  const context = texts[0], event = texts.at(-1);
  const history = texts.length === 3 ? texts[1] : null;
  if (event.length > 65536 || !context.endsWith("\n</context>")) return null;
  const route = /^<context>\nScope: (channel|thread|dm)\nSession scope: (channel|thread|dm conversation)\nChannel: ([^\n]+)\n/.exec(context);
  const match = /^<buzz-event type="(@mention|dm)">\nEvent ID: ([0-9a-f]{64})\nChannel: ([^\n]+)\nKind: 9\nFrom: [^\n]+hex: ([0-9a-f]{64})\)\nTime: ([^\n]+)\nContent: ([\s\S]*)\nTags: (\[[^\n]+\])(?:\nParsed: [^\n]*)?\n<\/buzz-event>$/.exec(event);
  if (!match || !route) return null;
  const [, scope, sessionScope, routeChannel] = route;
  const [, eventType, id, channel, author, time, content, rawTags] = match;
  const channelId = /\(#([a-f0-9-]+)\)$/.exec(channel)?.[1] ?? channel;
  if (channel !== routeChannel || !uuid.test(channelId) || !content.trim()) return null;
  const root = /\nThread root: ([0-9a-f]{64})\n/.exec(context)?.[1] ?? null;
  if (scope === "channel") {
    if (sessionScope !== "channel" || eventType !== "@mention" || history !== null || root !== null) return null;
  } else if (scope === "thread") {
    if ((sessionScope !== "thread" && sessionScope !== "channel") || eventType !== "@mention" || !root) return null;
    if (history !== null && (!(history.startsWith("<thread-context ") && history.endsWith("\n</thread-context>")) || root === id)) return null;
  } else if (scope === "dm") {
    if (sessionScope !== "dm conversation" || (eventType !== "dm" && eventType !== "@mention")) return null;
    if (history !== null && !(
      (history.startsWith("<conversation-context ") && history.endsWith("\n</conversation-context>")) ||
      (history.startsWith("<thread-context ") && history.endsWith("\n</thread-context>"))
    )) return null;
  } else {
    return null;
  }
  try {
    const parsedTags = JSON.parse(rawTags);
    const createdAt = Date.parse(time) / 1000;
    if (!Number.isSafeInteger(createdAt)) return null;
    if (hash(JSON.stringify([0, author, createdAt, 9, parsedTags, content])) !== id) return null;
    const derivedRoot = threadRoot({ id, tags: parsedTags });
    if (scope === "thread" && derivedRoot !== root) return null;
    if (scope === "channel" && derivedRoot !== id) return null;
    if (scope === "dm" && root && derivedRoot !== root) return null;
    return { id, channel: channelId, root: root ?? id, author, scope, mentioned: eventType === "@mention", tags: parsedTags };
  } catch { return null; }
}

function matchesPolicy(event, policy) {
  if (policy.mode === "asker") {
    if (!hex.test(policy.agent) || event.author === policy.agent) return false;
    if (event.mentioned && !tags(event, "p").some(t => t[1] === policy.agent)) return false;
    const allow = event.scope === "dm" ? policy.dmAllowed : policy.allowed;
    return Array.isArray(allow) && allow.includes(event.author);
  }
  return event.author === policy.person &&
    (policy.channel === "person-created" || event.channel === policy.channel);
}

export function trigger(blocks, policy, options = {}) {
  const event = policy.mode === "asker"
    ? parseAskerPrompt(blocks, { allowStandingPrefix: Boolean(policy.allowStandingPrefix && options?.firstTurn) })
    : parseMention(blocks);
  if (!event || !matchesPolicy(event, policy)) return null;
  if (policy.mode === "asker") {
    const { id, channel, root, author, scope, mentioned } = event;
    return { id, channel, root, author, dm: scope === "dm", mentioned };
  }
  const { id, channel, root } = event;
  return { id, channel, root };
}

// A delayed first request still expires at five minutes. Only the same live
// turn that already passed a complete check can continue, up to a fixed cap
// from the signed timestamp. Never cache a signature, roster or permission.
export function verifiedRequest(rows, ref, agent, now, continuing = false) {
  if (!Array.isArray(rows) || rows.length !== 3 || !hex.test(ref.id) ||
      !hex.test(ref.person) || !uuid.test(ref.channel) || !hex.test(ref.relay) ||
      ref.agent !== agent || agent === ref.person ||
      !rows.every(validEventShape)) return null;
  const [event, meta, roster] = [9, 39000, 39002].map(kind => rows.find(e => e.kind === kind));
  if (!event || !meta || !roster || event.id !== ref.id || event.pubkey !== ref.person ||
      event.created_at > now + 30 || now - event.created_at > (continuing ? 900 : 300) ||
      !only(event, "h", ref.channel) || !only(event, "p", agent) ||
      !threadRoot(event) || ["auth", "relayed_from", "delegation"].some(key => tags(event, key).length)) return null;
  if (![meta, roster].every(e => e.pubkey === ref.relay && only(e, "d", ref.channel)) ||
      tags(meta, "t")[0]?.[1] !== "stream" || !only(meta, "P", ref.person) ||
      !only(meta, "private", undefined) || !only(meta, "closed", undefined) ||
      ["public", "open", "archived", "auto_join"].some(key => tags(meta, key).length)) return null;
  const members = tags(roster, "p").map(t => t[1]);
  if (members.length !== 2 || !members.includes(agent) || !members.includes(ref.person)) return null;
  const { id, pubkey, created_at, kind, content, sig } = event;
  return { id, pubkey, created_at, kind, tags: event.tags, content, sig };
}

// Shared/staff asker proof: verifies the signed kind-9 triggering event from
// the relay with strong consistency. Allows multi-mentions and NIP-OA `auth`
// tags (verified by Platform Control's verifyAskerEvent); rejects spoofable
// `relayed_from`/`delegation` tags, stale events, wrong channels, and self.
export function verifiedAskerRequest(rows, ref, agent, now, continuing = false) {
  if (!Array.isArray(rows) || rows.length !== 1 || !hex.test(ref.id) ||
      !hex.test(ref.author) || !uuid.test(ref.channel) ||
      ref.agent !== agent || agent === ref.author ||
      !validEventShape(rows[0])) return null;
  const event = rows[0];
  if (event.kind !== 9 || event.id !== ref.id || event.pubkey !== ref.author ||
      event.created_at > now + 30 || now - event.created_at > (continuing ? 900 : 300) ||
      !only(event, "h", ref.channel) ||
      ["relayed_from", "delegation"].some(key => tags(event, key).length)) return null;
  if ((!ref.dm || ref.mentioned) && !tags(event, "p").some(t => t[1] === agent)) return null;
  const { id, pubkey, created_at, kind, content, sig } = event;
  return { id, pubkey, created_at, kind, tags: event.tags, content, sig };
}

// Read the live turn twice so a cancel, completion, or steer while the
// authenticated relay query is in flight cannot authorize the outgoing call.
export async function resolveTurn(endpoint, agent, query, now = Date.now, current = {}) {
  try {
    if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-f0-9]{64}$/.test(endpoint)) return null;
    const read = async () => {
      const res = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(1000) });
      return res.ok ? res.json() : null;
    };
    const ref = await read();
    if (!ref || !hex.test(ref.id) || !hex.test(ref.turn) || !uuid.test(ref.channel) || ref.agent !== agent) return null;
    const isAsker = ref.mode === "asker";
    const filters = isAsker
      ? [{ ids: [ref.id], kinds: [9], consistency: "strong", limit: 1 }]
      : [{ ids: [ref.id], kinds: [9] },
          ...[39000, 39002].map(kind => ({ kinds: [kind], "#d": [ref.channel] }))]
          .map(filter => ({ ...filter, consistency: "strong", limit: 1 }));
    const rows = await query(filters);
    const continuing = current.turn === ref.turn && current.id === ref.id;
    const nowSec = Math.floor(now() / 1000);
    const proof = isAsker
      ? verifiedAskerRequest(rows, ref, agent, nowSec, continuing)
      : verifiedRequest(rows, ref, agent, nowSec, continuing);
    if (!proof || (await read())?.turn !== ref.turn) return null;
    current.turn = ref.turn;
    current.id = ref.id;
    return proof;
  } catch { return null; }
}

// Separate random capability per session, even when a worker serves multiple
// sessions. Keep the thread binding separate from the short-lived proof.
// Count even unproven prompts until they settle. An overlapping or cancelled
// turn cannot recover access by finishing out of order.
export function broker(policy, origin, command) {
  const isAsker = policy.mode === "asker";
  const pending = new Map(), sessions = new Map(), active = new Map(), prompts = new Map();
  function revoke(session) {
    if (session) active.delete(session.token);
  }
  function close(session) {
    revoke(session);
    if (session && sessions.get(session.sid) === session) sessions.delete(session.sid);
  }
  return {
    lookup: token => active.get(token) ?? null,
    request({ id, method, params }) {
      if (!method || !params) return;
      if (method === "session/new" && id != null) {
        const servers = params.mcpServers;
        if (!Array.isArray(servers) || servers.length !== 1 || servers[0]?.command !== command ||
            servers[0].name !== "black4" || !Array.isArray(servers[0].env)) return;
        const token = nonce();
        const server = servers[0];
        server.env = server.env.filter(e => !e.name.startsWith("BUZZ_ASKER_"));
        server.env.push(
          { name: "BUZZ_ASKER_STRIP_MODEL_META", value: "1" },
          { name: "BUZZ_ASKER_TURN_URL", value: origin + "/" + token },
          ...(isAsker ? [{ name: "BUZZ_ASKER_MODE", value: "asker" }] : []),
        );
        pending.set(id, { token });
        return;
      }
      const session = sessions.get(params.sessionId);
      if (!session) return;
      if (method === "session/prompt") {
        revoke(session);
        if (id == null || prompts.has(id)) {
          close(prompts.get(id));
          return close(session);
        }
        const firstTurn = session.turns === 0;
        session.turns++;
        const event = isAsker
          ? parseAskerPrompt(params.prompt, { allowStandingPrefix: Boolean(policy.allowStandingPrefix && firstTurn) })
          : parseMention(params.prompt);
        if (!isAsker && event && (!matchesPolicy(event, policy) ||
            (session.root && (session.root !== event.root || session.channel !== event.channel)))) {
          return close(session);
        }
        prompts.set(id, session);
        session.running++;
        if (!event || !matchesPolicy(event, policy) || session.seen.has(event.id)) return;
        if (!isAsker) {
          session.root = event.root;
          session.channel = event.channel;
          session.seen.add(event.id);
        } else {
          rememberSeen(session.seen, event.id);
        }
        if (session.running !== 1) return;
        active.set(session.token, isAsker
          ? { mode: "asker", agent: policy.agent, id: event.id, channel: event.channel, author: event.author, dm: event.scope === "dm", mentioned: event.mentioned, turn: nonce() }
          : { ...policy, id: event.id, channel: event.channel, turn: nonce() });
      } else if (/close|delete|load|resume/i.test(method)) {
        close(session);
      } else if (/steer|cancel/i.test(method)) {
        revoke(session);
      }
    },
    response({ id, method, result, error }) {
      if (method || id == null) return;
      if (pending.has(id)) {
        const sid = result?.sessionId;
        if (!error && typeof sid === "string" && sid) {
          close(sessions.get(sid));
          sessions.set(sid, { ...pending.get(id), sid, running: 0, turns: 0, seen: new Set() });
        }
        pending.delete(id);
      }
      const session = prompts.get(id);
      if (!session) return;
      prompts.delete(id);
      session.running--;
      revoke(session);
    },
    clear() { pending.clear(); sessions.clear(); active.clear(); prompts.clear(); },
  };
}

async function run() {
  const { BLACK4_PRIVATE_TURN_POLICY: config, BLACK4_PRIVATE_ADAPTER: adapter, BUZZ_ACP_LAUNCH_PREFIX: _prefix, ...env } = process.env;
  const policy = JSON.parse(config);
  const command = adapter || process.argv[2];
  const args = adapter ? process.argv.slice(2) : process.argv.slice(3);
  if (!command) throw new Error("missing adapter command");
  let state;
  const server = createServer((req, res) => {
    const ref = req.method === "GET" && state?.lookup(req.url.slice(1));
    res.writeHead(ref ? 200 : 404, { "cache-control": "no-store", "content-type": "application/json" });
    res.end(JSON.stringify(ref || null));
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", () => resolve(undefined)));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  state = broker(policy, "http://127.0.0.1:" + port, env.BUZZ_ACP_MCP_COMMAND);
  const child = spawn(command, args, { env, stdio: ["pipe", "pipe", "inherit"] });
  const stop = () => {
    state.clear();
    server.close();
    server.closeAllConnections();
    process.stdin.pause();
  };
  const fail = () => { stop(); child.kill(); process.exitCode = 1; };
  child.once("error", fail);
  child.stdin.on("error", fail);
  child.once("close", code => { stop(); process.exitCode ||= code ?? 1; });
  for (const signal of /** @type {const} */ (["SIGINT", "SIGTERM"])) process.once(signal, () => { stop(); child.kill(signal); });
  async function pipe(input, output, inspect) {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      const frame = JSON.parse(line);
      inspect(frame);
      if (!output.write(JSON.stringify(frame) + "\n")) await new Promise(resolve => output.once("drain", resolve));
    }
    state.clear();
    if (input === process.stdin) child.stdin.end();
  }
  await Promise.all([pipe(process.stdin, child.stdin, state.request), pipe(child.stdout, process.stdout, state.response)]);
}

function isEntrypoint() {
  if (!process.argv[1]) return false;
  const self = fileURLToPath(import.meta.url);
  if (process.argv[1] === self) return true;
  try { return realpathSync(process.argv[1]) === realpathSync(self); } catch { return false; }
}

if (isEntrypoint()) run().catch(() => {
  console.error("Private turn adapter stopped. No requester proof available.");
  process.exit(1);
});
