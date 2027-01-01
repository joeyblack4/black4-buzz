// The page: who is signed in, which place the address names, and Core's own
// screens for it. `/<tab>?business=…&…` are the places Core opens inside Buzz.
import React from "react";
import { createRoot } from "react-dom/client";
import { addressOf, placeOf } from "./address.js";
import { leave, readSession, signOut, startCore } from "./host.js";

const h = React.createElement;
const BASE = new URL(".", import.meta.url).pathname; // where this page is served: "/next/", or "/"
const root = createRoot(document.getElementById("root"));
const dark = matchMedia("(prefers-color-scheme: dark)");
const paint = () => { document.documentElement.dataset.colorMode = dark.matches ? "dark" : "light"; };
paint(); dark.addEventListener("change", paint);

/** A plain page with one thing to do: sign in, or try again. */
const note = (title, text, label, act) => root.render(h("main", { className: "note" }, h("h1", null, title), h("p", null, text), h("button", { type: "button", onClick: act }, label)));
const signIn = (query = {}) => location.assign(`/api/v1/session/workos/login?${new URLSearchParams({ returnTo: location.pathname + location.search, ...query })}`);

class Page extends React.Component {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(error) { console.error(error); }
  render() {
    if (!this.state.broken) return this.props.children;
    return h("main", { className: "note" }, h("h1", null, "This page couldn't open"), h("p", null, "Nothing you saved is lost."), h("button", { type: "button", onClick: () => location.reload() }, "Reload"));
  }
}

async function start() {
  const team = /^w\/([a-z0-9-]+)\/?$/.exec(location.pathname.slice(BASE.length));
  if (team) return location.assign(`/api/v1/session/workos/login?${new URLSearchParams({ workspace: team[1] })}`);
  let session;
  try { session = await readSession(); }
  catch { return note("Black 4 isn't answering", "This is usually over in a minute.", "Try again", () => location.reload()); }
  if (!session) return note("Black 4", "Sign in with your work email to see your business.", "Sign in", () => signIn());

  const core = await import(new URL("core.js", import.meta.url).href);
  let visit = 0, params = {}, touched = false;
  const route = () => ({ version: 1, params }), entry = () => ({ id: String(visit), target: { version: 1, kind: "page", pluginId: "ai.black4", pageId: "workspace", route: route() } });
  /** Core also has pages of their own for these; here they are tabs of the workspace. */
  const ALONE = { "how-agents-work": "guide", reviews: "reviews", reports: "reports" };
  const go = target => {
    if (target?.kind === "settings") return signIn();
    params = { ...(ALONE[target?.pageId] ? { tab: ALONE[target.pageId] } : {}), ...target?.route?.params };
    history.pushState(null, "", addressOf(params, BASE));
    show();
  };
  /** The address follows what is open, so a reload or a bookmark comes back to it. Back undoes what the person opened from a list, not what the screen opened by itself. */
  const showing = target => {
    const next = addressOf(target.route.params, BASE);
    if (next === location.pathname + location.search) return;
    const was = here(), opened = Object.keys(target.route.params).some(key => !(key in was));
    history[touched && opened ? "pushState" : "replaceState"](null, "", next);
    touched = false;
  };
  for (const act of ["click", "keydown"]) addEventListener(act, () => { touched = true; }, true);
  // Before Core's own, so a decision it sends while the tab closes still arrives.
  addEventListener("pagehide", () => leave(true), true); addEventListener("pageshow", () => leave(false));
  const { pages, menu, press } = await startCore(core, { go, entry, showing });
  addEventListener("keydown", press);
  const Row = ({ label, icon, destination }) => h("button", { type: "button", "data-buzz-ui": "", className: "navigation-item", "data-variant": "row", onClick: () => go(destination) },
    icon, h("span", { className: "navigation-item-label" }, label));
  const workspace = pages.get("workspace"), here = () => placeOf(core, new URL(location.href), { base: BASE, opens: workspace.route.validate });
  let open = false; // the menu, on a phone
  const toggle = () => { open = !open; draw(); };
  const draw = () => {
    // The guide is a page of its own in Buzz, with its own heading.
    const Screen = params.tab === "guide" ? pages.get("how-agents-work").component : workspace.component;
    root.render(h("div", { className: "site", "data-menu": open ? "" : undefined },
      h("header", { className: "site-top" }, h("h1", null, menu.card?.title ?? "Black 4"),
        h("button", { type: "button", "aria-expanded": open, onClick: toggle }, open ? "Close" : "Menu")),
      h("nav", { className: "site-menu", "aria-label": "Screens" },
        menu.card ? h(menu.card.component, { Row, selected: params.tab }) : null,
        h("footer", null, h("span", { title: session.email }, session.email), h("button", { type: "button", onClick: signOut }, "Sign out"))),
      h("div", { className: "site-screen" },
        h(Page, { key: `${params.tab} ${params.business}` }, h(Screen, { route: route(), navigation: { target: entry().target, entryId: entry().id } })))));
  };
  const show = () => { visit += 1; open = touched = false; draw(); };
  menu.changed = draw;
  addEventListener("popstate", () => { params = here(); show(); });
  // A link to one of Core's own places opens here, not in another tab.
  document.addEventListener("click", event => {
    const link = event.target.closest?.("a[href]"), linked = link && core.workspaceChatTarget(link.href);
    if (!linked || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    go({ route: { params: linked } });
  });
  params = here();
  history.replaceState(null, "", addressOf(params, BASE));
  show();
}
void start();
