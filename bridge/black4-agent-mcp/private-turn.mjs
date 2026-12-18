// Optional adapter for the stock buzz-acp 0.5.30 Claude wire format. The
// harness sends separate ACP text blocks. Never search user text or history
// for a trigger. A turn reference contains no message, signature or key material.
import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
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

export function trigger(blocks, policy) {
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
      (policy.channel !== "person-created" && channelId !== policy.channel) ||
      !root || (history !== null && root === id) ||
      author !== policy.person || !context.includes("--reply-to " + root + "`") ||
      !content.trim()) return null;
  // Bind every byte of the rendered request to the event recovered from
  // the relay. Edits, batches and merged turns get no proof.
  try {
    const tags = JSON.parse(rawTags);
    return hash(JSON.stringify([0, author, Date.parse(time) / 1000, 9, tags, content])) === id &&
      threadRoot({ id, tags }) === root ? { id, channel: channelId, root } : null;
  } catch { return null; }
}

export function verifiedRequest(rows, ref, agent, now) {
  if (!Array.isArray(rows) || rows.length !== 3 || !hex.test(ref.id) ||
      !hex.test(ref.person) || !uuid.test(ref.channel) || !hex.test(ref.relay) ||
      ref.agent !== agent || agent === ref.person ||
      !rows.every(e => e && Array.isArray(e.tags) && e.tags.every(t => Array.isArray(t) && t.length && t.every(v => typeof v === "string")) &&
        typeof e.content === "string" && Number.isSafeInteger(e.created_at) &&
        /^[0-9a-f]{128}$/.test(e.sig) && verifyEvent(e))) return null;
  const [event, meta, roster] = [9, 39000, 39002].map(kind => rows.find(e => e.kind === kind));
  if (!event || !meta || !roster || event.id !== ref.id || event.pubkey !== ref.person ||
      event.created_at > now + 30 || now - event.created_at > 300 ||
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

// Read the live turn twice so a cancel, completion, or steer while the
// authenticated relay query is in flight cannot authorize the outgoing call.
export async function resolveTurn(endpoint, agent, query, now = Date.now) {
  try {
    if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/[a-f0-9]{64}$/.test(endpoint)) return null;
    const read = async () => {
      const res = await fetch(endpoint, { redirect: "error", signal: AbortSignal.timeout(1000) });
      return res.ok ? res.json() : null;
    };
    const ref = await read();
    if (!ref || !hex.test(ref.id) || !hex.test(ref.turn) || !uuid.test(ref.channel) || ref.agent !== agent) return null;
    const rows = await query([{ ids: [ref.id], kinds: [9] },
      ...[39000, 39002].map(kind => ({ kinds: [kind], "#d": [ref.channel] }))]
      .map(filter => ({ ...filter, consistency: "strong", limit: 1 })));
    const proof = verifiedRequest(rows, ref, agent, Math.floor(now() / 1000));
    return proof && (await read())?.turn === ref.turn ? proof : null;
  } catch { return null; }
}

// Separate random capability per session, even when a worker serves multiple
// sessions. A session serves one thread, and each of its prompts needs its own
// proof. The first prompt that has none, names another thread, overlaps a
// running one or fails closes the session to proof for good, so a late call
// can only ever meet a later request by the same person in the same thread.
export function broker(policy, origin, command) {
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
        server.env.push({ name: "BUZZ_ASKER_STRIP_MODEL_META", value: "1" },
          { name: "BUZZ_ASKER_TURN_URL", value: origin + "/" + token });
        pending.set(id, { token });
        return;
      }
      const session = sessions.get(params.sessionId);
      if (!session) return;
      if (method === "session/prompt") {
        const event = id == null || session.running ? null : trigger(params.prompt, policy);
        if (!event || (session.root && session.root !== event.root)) return close(session);
        session.root = event.root;
        session.running = true;
        const { root, ...request } = event;
        active.set(session.token, { ...policy, ...request, turn: nonce() });
        prompts.set(id, session);
      } else if (/steer|cancel|close|delete|load|resume/i.test(method)) {
        close(session);
      }
    },
    response({ id, method, result, error }) {
      if (method || id == null) return;
      if (pending.has(id)) {
        const sid = result?.sessionId;
        if (typeof sid === "string" && sid) {
          close(sessions.get(sid));
          sessions.set(sid, { ...pending.get(id), sid });
        }
        pending.delete(id);
      }
      const session = prompts.get(id);
      if (!session) return;
      prompts.delete(id);
      session.running = false;
      if (error || result?.stopReason === "cancelled") close(session);
      else revoke(session);
    },
    clear() { pending.clear(); sessions.clear(); active.clear(); prompts.clear(); },
  };
}

async function run() {
  const { BLACK4_PRIVATE_TURN_POLICY: config, BLACK4_PRIVATE_ADAPTER: adapter, ...env } = process.env;
  const policy = JSON.parse(config);
  let state;
  const server = createServer((req, res) => {
    const ref = req.method === "GET" && state?.lookup(req.url.slice(1));
    res.writeHead(ref ? 200 : 404, { "cache-control": "no-store", "content-type": "application/json" });
    res.end(JSON.stringify(ref || null));
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  state = broker(policy, "http://127.0.0.1:" + server.address().port, env.BUZZ_ACP_MCP_COMMAND);
  const child = spawn(adapter, process.argv.slice(2), { env, stdio: ["pipe", "pipe", "inherit"] });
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
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { stop(); child.kill(signal); });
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

if (process.argv[1] === fileURLToPath(import.meta.url)) run().catch(() => {
  console.error("Private turn adapter stopped. No requester proof available.");
  process.exit(1);
});
