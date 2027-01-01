// Core's own Review screens inside an AI app (Claude, ChatGPT and others that
// draw MCP Apps): one Review as the card Buzz shows in a chat, several as Core's
// Reviews panel. The app frames this page, hands it the tool's answer and takes
// what the person presses (card-calls.js). Nothing it says or hears is logged:
// decision tokens and the person's own words pass through here.
import React from "react";
import { createRoot } from "react-dom/client";
import { addressOf } from "./address.js";
import style from "./card.css";
import { cardCalls, dataOf } from "./card-calls.js";
import { startCore } from "./host.js";

const h = React.createElement, APP = "https://app.black4.ai", ANSWER_MS = 15_000, CALL_MS = 60_000;
// The page starts with the styles of the release it was saved from. These are this release's.
(document.getElementById("card-style") ?? document.head.appendChild(document.createElement("style"))).textContent = style;
const root = createRoot(document.getElementById("root")), app = window.parent;
const note = (title, text) => root.render(h("main", { className: "note", role: "status" }, h("h1", null, title), text ? h("p", null, text) : null));

// ---- the app around this page: JSON-RPC over postMessage ----
const waiting = new Map(), calling = new Set(), hears = {};
let last = 0;
const post = message => app.postMessage({ jsonrpc: "2.0", ...message }, "*");
const say = (method, params = {}) => post({ method, params });
function asks(method, params, ms = ANSWER_MS) {
  const asked = new Promise((resolve, reject) => {
    const id = ++last, late = setTimeout(() => { waiting.delete(id); reject(new Error("The app didn't answer.")); }, ms);
    waiting.set(id, { resolve, reject, late });
    post({ id, method, params });
  });
  calling.add(asked);
  asked.catch(() => {}).then(() => calling.delete(asked));
  return asked;
}
addEventListener("message", ({ source, data }) => {
  if (source !== app || data?.jsonrpc !== "2.0") return;
  if (data.method) {
    const did = hears[data.method]?.(data.params ?? {});
    if (data.id !== undefined) void Promise.resolve(did).then(() => post({ id: data.id, result: {} }));
    return;
  }
  const asked = waiting.get(data.id);
  if (!asked) return;
  waiting.delete(data.id); clearTimeout(asked.late);
  if (data.error) asked.reject(new Error(String(data.error.message ?? "The app refused.").slice(0, 300))); else asked.resolve(data.result);
});

const dark = matchMedia("(prefers-color-scheme: dark)");
let around = {}; // the app's look: theme, safe edges
const paint = () => {
  document.documentElement.dataset.colorMode = (around.theme ?? (dark.matches ? "dark" : "light")) === "dark" ? "dark" : "light";
  for (const side of ["top", "right", "bottom", "left"]) document.documentElement.style.setProperty(`--edge-${side}`, `${Number(around.safeAreaInsets?.[side]) || 0}px`);
};
dark.addEventListener("change", paint);
hears["ui/notifications/host-context-changed"] = changes => { around = { ...around, ...changes }; paint(); };

/** Only the app can open a page. Where it won't, the address is there to copy. */
let unopened = null, redraw = () => {};
const openPage = url => {
  if (!/^https:\/\//.test(url)) return;
  asks("ui/open-link", { url }).then(result => result?.isError, () => true).then(refused => { unopened = refused ? url : null; redraw(); });
};
document.addEventListener("click", event => {
  const link = event.target.closest?.("a[href]");
  if (!link) return;
  event.preventDefault();
  openPage(link.href);
}, true);

/** An app's frame may not use the clipboard the usual way, but a press may still copy what is selected. */
const writeText = async text => {
  const field = Object.assign(document.createElement("textarea"), { value: text }), was = document.activeElement;
  field.style.cssText = "position:fixed;opacity:0";
  document.body.append(field); field.select();
  const copied = document.execCommand("copy");
  field.remove(); was?.focus?.({ preventScroll: true });
  if (!copied) throw new Error("This app doesn't allow copying.");
};
Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });

class Page extends React.Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  render() { return this.state.broken ? h("p", { role: "alert" }, "This couldn't be shown here. ", h("a", { href: `${APP}/reviews` }, "Open it in Black 4")) : this.props.children; }
}

async function start() {
  if (app === window) return note("Black 4", "This page opens inside AI apps such as Claude and ChatGPT.");
  paint();
  note("Opening the Review…");
  const first = new Promise((resolve, reject) => {
    hears["ui/notifications/tool-result"] = resolve;
    hears["ui/notifications/tool-cancelled"] = () => reject(new Error("Black 4 was asked to stop before it answered."));
  });
  new ResizeObserver(([{ target }]) => say("ui/notifications/size-changed", { height: Math.ceil(target.getBoundingClientRect().height) })).observe(document.getElementById("root"));
  const { hostContext, hostCapabilities: can = {} } = await asks("ui/initialize", { protocolVersion: "2026-01-26", appInfo: { name: "Black 4 review card", version: "2" }, appCapabilities: { availableDisplayModes: ["inline"] } });
  around = { ...hostContext, ...around }; paint();
  say("ui/notifications/initialized");
  const result = await first;
  if (result.isError || !dataOf(result)) return note(result.isError ? "Black 4 could not answer" : "Nothing to show here", result.structuredContent?.error?.message ?? "Open it in Black 4 instead.");

  // This release's Core, served next to this file.
  const core = await import(new URL("core.js", import.meta.url).href).catch(() => { throw new Error("Black 4 didn't answer."); });
  const calls = cardCalls(result, {
    call: can.serverTools ? (name, args) => asks("tools/call", { name, arguments: args }, CALL_MS) : undefined,
    note: can.updateModelContext ? text => void asks("ui/update-model-context", { content: [{ type: "text", text }] }).catch(() => {}) : undefined,
  }, { pressed: () => !!navigator.userActivation?.isActive });
  const go = ({ route } = {}) => {
    const { asset, item, ...params } = route?.params ?? {};
    openPage(asset ? core.reviewLink({ assetId: asset, itemKey: item }) : APP + addressOf(params, "/"));
  };
  const { panels, cards } = await startCore(core, { go, ask: calls.ask, end: async () => {}, browser: null });
  const ui = core.buzzUi(React), OnMessage = cards.get("review-decisions").component, Reviews = panels.get("reviews").component;

  /** What became of it, once Core has nothing left to ask: a message in Buzz gives its room back, a card in a chat can't. */
  const Done = ({ review }) => {
    const over = review.items.filter(item => item.decision || review.shelved || !(item.decidable || item.maySendBack));
    return h("div", { className: "done" }, ...over.map(item => h(ui.MessageCard, { key: item.key, label: item.title },
      h(ui.MessageRow, { title: core.reviewHeadline({ question: item.card?.question, title: item.title, reviewTitle: review.title }),
        subtitle: !item.decision && review.shelved ? "Shelved" : core.reviewState(item).text,
        actions: [h(ui.Button, { key: "open", size: "sm", variant: "ghost", onClick: () => openPage(core.reviewLink({ assetId: review.assetId, itemKey: item.key })) }, "Open in Black 4")] }))));
  };
  // Theirs first, as in Buzz; with nothing assigned to them, everyone's.
  const mine = dataOf(result).reviews?.some(({ items }) => items?.some(item => item.assignedToMe)), whose = { assignee: mine ? "mine" : "all" };
  const Card = () => {
    React.useSyncExternalStore(calls.subscribe, calls.snapshot);
    const [, again] = React.useReducer(n => n + 1, 0);
    React.useEffect(() => { redraw = again; }, []);
    const review = calls.review(), link = review && core.reviewLink({ assetId: review.assetId, itemKey: review.focusItemKey && review.items.length > 1 ? review.focusItemKey : undefined });
    return h(React.Fragment, null,
      review ? h(React.Fragment, null,
        h("div", { className: "decisions" }, h(OnMessage, { message: { id: "card", content: link, tags: [] }, open: openPage })),
        h(Done, { review }))
        : h("div", { className: "list" }, h(Reviews, { target: `${APP}/reviews`, params: whose })),
      unopened ? h("p", { className: "unopened" }, "This app didn't open the page. Copy its address: ", h("span", null, unopened)) : null);
  };
  // Closing the card sends what still waits for Undo, as closing a tab does.
  hears["ui/resource-teardown"] = async () => { dispatchEvent(new Event("pagehide")); await new Promise(resolve => setTimeout(resolve)); await Promise.allSettled(calling); };
  root.render(h(Page, null, h(Card)));
}
start().catch(error => note("This couldn't open", `${error.message} Ask again, or open it in Black 4.`));
