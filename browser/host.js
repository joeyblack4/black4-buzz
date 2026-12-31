// Just enough of Buzz to draw Black 4 Core's own screens in a browser tab
// (browser/README.md). Core is the released plugin, unchanged: it asks for what
// Buzz gives a plugin, and this answers what a page can. There is no community
// here, so no channels, agents, chats or panels.
import React from "react";

const OURS = new Set(["https://api.black4.ai", "https://app.black4.ai"]);
const PREVIEWS = "https://review.black4.ai";
const nothing = () => () => {};
const json = (status, body) => ({ status, headers: {}, body: JSON.stringify(body) });

/** The person's website session, or null when nobody is signed in. An outage throws. */
export async function readSession() {
  const answer = await fetch("/api/v1/session", { headers: { accept: "application/json" }, credentials: "same-origin" });
  const session = answer.ok ? await answer.json() : answer.status === 401 ? null : undefined;
  if (session === undefined) throw new Error(`Black 4 answered ${answer.status}.`);
  return session?.authenticated ? session : null;
}

/** Ends the website session, then leaves the way WorkOS asks, or back to this page. */
export async function signOut() {
  const answer = await fetch("/api/v1/session/workos/logout", { method: "POST", credentials: "same-origin" }).then(r => r.json()).catch(() => ({}));
  if (answer.logoutUrl) location.assign(answer.logoutUrl); else location.reload();
}

let leaving = false;
/** The tab is closing (or came back): what Core still sends has to outlive the page. */
export const leave = closing => { leaving = closing; };

/** Core's requests. The browser signs them with the website's own cookie; Core never holds a token here. */
async function request({ url: raw, method = "GET", headers = {}, body }) {
  const url = new URL(raw);
  if (url.hostname.endsWith(".authkit.app")) {
    // Core keeping its sign-in fresh: it is as fresh as the website session.
    return leaving || await readSession() ? json(200, { access_token: "browser", refresh_token: "browser", expires_in: 300 }) : json(400, { error: "invalid_grant" });
  }
  // The machines agents run on belong to Team Agents, which isn't here, and their door knows no browser.
  if (url.pathname.startsWith("/v1/agent-hosts")) return json(401, {});
  if (!OURS.has(url.origin)) throw new Error(`Black 4 doesn't ask ${url.origin} from a browser.`);
  const sent = Object.fromEntries(Object.entries(headers).filter(([name]) => name.toLowerCase() !== "authorization"));
  const answer = await fetch(url.pathname + url.search, { method, headers: sent, body, credentials: "same-origin", ...(leaving ? { keepalive: true } : {}) });
  return { status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() };
}

/** What a Review or report shows, in a frame of its own. Only Black 4's own preview address is framed. */
function View({ url, label = "Preview", contentType }) {
  if (!url?.startsWith(`${PREVIEWS}/`)) return null;
  return React.createElement("iframe", { src: url, title: label, referrerPolicy: "no-referrer",
    // Chrome won't show a PDF in a sandbox. The server says what is one, and it can't run as a page.
    sandbox: /^application\/pdf\b/i.test(contentType) ? undefined : "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads",
    style: { width: "100%", height: "100%", border: 0, background: "#fff" } });
}

const TYPING = "input, textarea, select, [contenteditable], [role=textbox]", ASKING = 'dialog[open], [aria-modal="true"]';
/** Core's keyboard shortcuts, by Buzz's rules: exact modifiers, and none while the person types or answers a question. */
function shortcuts(apple = /Mac|iP/.test(navigator.platform)) {
  const all = [];
  const matches = (event, { key, mod, shift, alt }) => key.toLowerCase() === event.key?.toLowerCase() && !!shift === event.shiftKey && !!alt === event.altKey
    && !!mod === (apple ? event.metaKey : event.ctrlKey) && !(apple ? event.ctrlKey : event.metaKey);
  return { register: shortcut => { all.push(shortcut); }, press(event) {
    if (event.defaultPrevented || event.target.closest?.(TYPING) || document.querySelector(ASKING)) return;
    const hit = all.find(({ binding, when }) => [binding].flat().some(keys => matches(event, keys)) && (!when || when()));
    if (!hit) return;
    event.preventDefault();
    if (!event.repeat) void hit.run();
  } };
}

/** Starts Core and gives back its pages, its side panels, what it puts on a chat message (`cards`), and its sidebar card, which is the menu
 * here. `go(target)` shows another place in it, `entry()` is the place on screen, and `showing(target)` hears what the
 * person opened there. Inside an AI app (card.js), `ask` takes the requests and nothing is framed. */
export async function startCore(core, { go, entry = () => null, showing, ask = request, end = signOut, browser = { available: true, View } }) {
  Object.assign(core.signInStore, { load: async () => "browser", save: async () => {}, clear: end });
  const pages = new Map(), cards = new Map(), panels = new Map(), agents = { running: [] };
  const session = { scope: [], channels: { list: () => ({ channels: [] }), get: () => undefined, subscribeList: nothing }, canvas: {}, subscribeLive: nothing, readRemote: async () => [] };
  // Black 4's own address stands in for a community: Core then lets people open every business they belong to.
  const relay = { status: "ready", origin: core.BLACK4_APP_URL, viewer: null, session };
  const menu = { card: null, changed: () => {} };
  const keys = shortcuts();
  const services = {
    navigation: { snapshot: () => ({ entry: entry() }), subscribe: nothing, open: target => { go(target); return true; }, showing },
    shortcuts: { register: keys.register },
    sidebarSections: { registerCard: card => { menu.card = card; menu.changed(); } },
  };
  const ctx = {
    react: React, pluginOwner: { id: "ai.black4", revision: "browser" }, host: { request: ask }, browser,
    relay: { snapshot: () => relay, subscribe: nothing },
    agents: { snapshot: () => agents, subscribe: nothing, addTool: nothing, addInstructions: nothing, register: nothing, types: () => [] },
    // Team Agents shows the agents running in Buzz, so it has no page here, and Core then leaves it out of the menu.
    pages: { register: page => { if (page.id !== "black4-agents") pages.set(page.id, { ...page, pluginId: "ai.black4" }); return () => pages.delete(page.id); }, snapshot: () => [...pages.values()], subscribe: nothing },
    panels: { register: panel => { panels.set(panel.id, panel); return () => panels.delete(panel.id); }, requestOpen: () => false }, settingsCards: { register: nothing }, sidebarSections: services.sidebarSections,
    conversation: { registerLink: nothing, registerLinkPreview: nothing, registerAccessory: card => { cards.set(card.id, card); return () => cards.delete(card.id); }, registerMessageAction: nothing, registerTool: nothing, ui: {} },
    reflect: { get: name => services[name] ?? null }, provide: (name, service) => { services[name] = service; },
    effect: start => { start(); }, plugin: part => { part.apply(ctx); return { dispose() {} }; },
  };
  core.apply(ctx);
  return { pages, panels, cards, menu, press: keys.press };
}
