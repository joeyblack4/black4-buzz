// Which of Core's places an address names, and the address of a place. The old
// website's addresses keep working: Core knows most of them, the rest are here.
const OLD = { integrations: "tools", sources: "data", profile: "you", goals: "home", inbox: "reviews" };
const said = (params) => Object.fromEntries(Object.entries(params).filter(([, value]) => typeof value === "string" && value));

/** `base` is where the page is served ("/next/", or "/"). `opens(params)` says whether Core has such a place. */
export function placeOf(core, url, { base, opens }) {
  const path = (url.pathname.startsWith(base) ? url.pathname.slice(base.length) : url.pathname.slice(1)).replace(/\/+$/, "");
  const review = /^r\/([A-Za-z0-9_-]+)$/.exec(path);
  if (review) return said({ tab: "reviews", asset: review[1], item: url.searchParams.get("item"), v: url.searchParams.get("v") });
  const known = core.workspaceChatTarget(`${core.BLACK4_APP_URL}/${path}${url.search}`);
  if (known) return known;
  const { businessId, ...rest } = Object.fromEntries(url.searchParams), business = rest.business ?? businessId ?? /^businesses\/([^/]+)/.exec(path)?.[1];
  const place = said({ tab: OLD[path] ?? path, ...rest, business });
  return opens(place) ? place : said({ tab: "jobs", business }); // Core's own first screen
}

export function addressOf({ tab = "jobs", ...rest }, base) {
  const query = new URLSearchParams(said(rest));
  return `${base}${tab}${query.size ? `?${query}` : ""}`;
}
