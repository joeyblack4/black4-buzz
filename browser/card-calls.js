// What Core asks of Black 4 while it draws a Review inside an AI app (card.js),
// and how it is answered: from the answer the app already gave, through the app
// under the person's own sign-in, or, where the app gives a card no way to call,
// straight to Black 4 with the decision's own single-use token.
const EXTRAS = "ai.black4/review-card", DIRECT_MS = 15_000, RENEW_MS = 20_000;
/** What a person does on these screens. Everything else Core would read about the business is left alone here. */
const DOES = new Set(["mark_report", "shelve_review", "unshelve_review"]);
/** Core's own reading of the list names none of these; asking for a part of it does. */
const PART = ["businessId", "goal", "job", "label", "area", "only", "query"];

export const dataOf = result => result?.structuredContent?.data ?? null;
const extrasOf = result => result?._meta?.[EXTRAS] ?? {};
const answer = (data, extras) => ({ content: [], structuredContent: { data }, ...(extras ? { _meta: { [EXTRAS]: extras } } : {}) });
const refusal = (message, code = "not_here") => ({ isError: true, content: [{ type: "text", text: message }], structuredContent: { error: { code, message } } });
const json = (status, body) => ({ status, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

/** `first` is the tool result the app drew this card for. `app` says what the app lets a card do: `call(name, args)`
 * where it takes tool calls, and `note(text)`, which the agent reads on its next turn. `pressed()`: the person just
 * pressed something. Core's own regular look at the list never asks the app, which may ask the person each time. */
export function cardCalls(first, app, { now = Date.now, send = globalThis.fetch.bind(globalThis), pressed = () => false } = {}) {
  const shown = dataOf(first), held = new Map(), listeners = new Set(), told = [];
  let revision = 0;
  const changed = () => { revision += 1; for (const listener of listeners) listener(); };

  /** Black 4 answers twice: who may approve it, and who may send it back. Either one is something to do here. */
  const open = item => item.decidable || item.maySendBack === true;
  const good = token => typeof token?.token === "string" && Date.parse(token.expiresAt) - now() > RENEW_MS;
  /** Whether everything still open in it can be decided with what came along. A card scrolled back to a day later can't. */
  const usable = result => (dataOf(result).items ?? []).every(item => !open(item) || good(extrasOf(result).decisionTokens?.[item.key]));
  /** Without tool calls: only what this page can send by itself is offered, the rest is done in Black 4. */
  const alone = result => {
    const data = dataOf(result), { voidToken: _shelving, ...extras } = extrasOf(result);
    return answer(extras.decideUrl && usable(result) ? data : { ...data, decideIn: "reviews" }, extras);
  };
  const keep = result => {
    const data = dataOf(result);
    if (data?.kind !== "black4_review") return result;
    // Who else could review it is a menu, and a menu is cut off by the card's own edge.
    const one = answer({ ...data, canAssign: false }, extrasOf(result));
    held.set(data.assetId, app.call ? one : alone(one));
    changed();
    return held.get(data.assetId);
  };
  keep(first);
  for (const { data, meta } of Object.values(extrasOf(first).opened ?? {})) keep(answer(data, meta));
  /** The review this card was drawn for; null where it was drawn for the list. */
  const review = () => (shown?.kind === "black4_review" ? dataOf(held.get(shown.assetId)) : null);
  /** Core looks in the list for what waits. For one review that list is the review itself. */
  let queue = shown?.kind === "black4_review_queue" ? first : null;
  const narrowed = queue ? Object.fromEntries(PART.filter(part => typeof shown[part] === "string").map(part => [part, shown[part]])) : null;
  const list = async args => {
    if (queue && app.call && pressed()) { const next = await app.call("review_queue", { ...args, ...narrowed }); if (!next.isError) queue = next; }
    if (queue) return queue;
    const { audience, businessId, businessName, assetId, title, items = [] } = review() ?? {};
    const waiting = items.filter(item => open(item) && !item.decision);
    return answer({ kind: "black4_review_queue", audience, total: waiting.length, reviews: waiting.length ? [{ businessId, businessName, assetId, title, items: waiting }] : [] });
  };

  /** One decision, sent by this page itself. The token is all it carries: no cookie, no sign-in. */
  async function direct({ decisionToken, ...decision }) {
    const url = extrasOf(held.get(decision.assetId)).decideUrl;
    if (!/^https:\/\//.test(url ?? "")) return refusal("This app can't send decisions. Decide it in Black 4.");
    const said = await send(url, { method: "POST", credentials: "omit", cache: "no-store", keepalive: true, signal: AbortSignal.timeout(DIRECT_MS),
      headers: { "content-type": "application/json", authorization: `Bearer ${decisionToken}` }, body: JSON.stringify(decision) });
    const body = await said.json().catch(() => null);
    // It is sent once. After a no there is nothing left to send here, so the rest happens in Black 4.
    if (!said.ok) held.set(decision.assetId, answer({ ...dataOf(held.get(decision.assetId)), decideIn: "reviews" }, extrasOf(held.get(decision.assetId))));
    return said.ok ? answer(body?.data) : refusal(typeof body?.error === "string" ? body.error : "Black 4 couldn't save this decision.", body?.code);
  }
  /** What was decided here, for the screen and for the agent: ids only, never a title an agent wrote. */
  const decided = ({ businessId, assetId, itemKey, version, verdict }, saved) => {
    const result = held.get(assetId);
    if (result) held.set(assetId, answer({ ...dataOf(result), items: dataOf(result).items.map(item => (item.key === itemKey ? { ...item, decidable: false, mayApprove: false, maySendBack: false, status: "decided", decision: { ...saved?.decision, verdict } } : item)) }, extrasOf(result)));
    told.push(`- ${verdict}: item ${itemKey} (version ${version}) of review ${assetId} (businessId ${businessId})`);
    app.note?.(`Decisions the person made in the Black 4 review card:\n${told.join("\n")}`);
    changed();
  };

  const once = new Set(); // Reviews Core has read as they came: the next reading is for news.
  async function call(name, args = {}) {
    if (name === "review_queue") {
      if (!PART.some(part => part in args)) return list(args);
      return app.call ? app.call(name, args) : refusal("This app shows the whole list only.");
    }
    if (name === "open_review") {
      const here = held.get(args.assetId);
      if (here && (!app.call || (!once.has(args.assetId) && usable(here)))) { once.add(args.assetId); return here; }
      return app.call ? keep(await app.call(name, args)) : refusal("Ask your agent to show this Review, or open it in Black 4.");
    }
    if (name === "decide_review_item") {
      const result = await (app.call ? app.call(name, args) : direct(args));
      if (!result.isError) decided(args, dataOf(result));
      return result;
    }
    if (DOES.has(name) && app.call) return app.call(name, args);
    // The job behind a Review and its open problems came along with it, so Core warns of them here as in Buzz.
    const jobs = [...held].map(([id, result]) => ({ id, businessId: dataOf(result).businessId, job: extrasOf(result).job })).filter(({ businessId, job }) => job !== undefined && businessId === args.businessId);
    if (name === "list_reviews" && jobs.length) return answer({ reviews: jobs.map(({ id, job }) => ({ id, job: job && { id: job.id, name: job.name } })) });
    const job = name === "get_standing_work" && jobs.find(({ job }) => job?.updates && job.id === args.standingWorkId)?.job;
    if (job) return answer({ job: { id: job.id, name: job.name }, updates: job.updates });
    return refusal("This isn't in the card. Open it in Black 4.");
  }

  /** Core's requests, as host.js answers them on the website. */
  async function ask({ url: raw, body }) {
    const url = new URL(raw);
    if (url.hostname.endsWith(".authkit.app")) return json(200, { access_token: "card", refresh_token: "card", expires_in: 3600 });
    if (url.pathname !== "/mcp" || !body) return json(404, {});
    const { id, method, params } = JSON.parse(body), result = value => json(200, { jsonrpc: "2.0", id, result: value });
    if (method === "initialize") return result({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "black4", version: "1" } });
    if (method === "tools/list") return result({ tools: ["review_queue", "open_review", "decide_review_item", "list_reviews", "get_standing_work", ...(app.call ? DOES : [])].map(name => ({ name, inputSchema: { type: "object" } })) });
    if (method === "tools/call") return result(await call(params.name, params.arguments));
    return { status: 202, headers: {}, body: "" };
  }
  return { ask, call, review, subscribe: listener => { listeners.add(listener); return () => listeners.delete(listener); }, snapshot: () => revision };
}
