import assert from "node:assert/strict";
import test from "node:test";
import * as core from "../../plugins/black4/plugin.js";
import { addressOf, placeOf } from "../address.js";
import { leave, startCore } from "../host.js";

const API = "https://api.black4.ai", json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** Core started on this page, with every request it makes. `answer` stands in for app.black4.ai. */
async function started(answer = () => json({}, 401), more = {}) {
  const asked = [];
  globalThis.fetch = async (url, init = {}) => { asked.push({ url: String(url), ...init }); return answer(String(url), init); };
  let ctx;
  const made = await startCore({ ...core, apply: given => { ctx = given; core.apply(given); } }, { go: () => {}, ...more });
  return { asked, ctx, ...made };
}

test("Core starts on this page with its screens and its menu, and without what only Buzz has", async () => {
  const { pages, menu } = await started();
  for (const id of ["workspace", "reviews", "reports", "how-agents-work"]) assert.equal(typeof pages.get(id)?.component, "function", id);
  assert.equal(pages.has("black4-agents"), false);
  assert.equal(typeof menu.card.component, "function");
});

test("a request goes to this same address with the person's cookie, never with a token", async () => {
  const { ctx, asked } = await started(() => json({ fine: true }));
  const answer = await ctx.host.request({ url: `${API}/mcp?x=1`, method: "POST", headers: { Authorization: "Bearer secret", authorization: "Bearer secret", Accept: "application/json" }, body: "{}" });
  assert.deepEqual([answer.status, JSON.parse(answer.body)], [200, { fine: true }]);
  // Core asks for its own session in the background; that isn't this request.
  assert.deepEqual(asked.filter(({ url }) => url !== "/api/v1/session"), [{ url: "/mcp?x=1", method: "POST", headers: { Accept: "application/json" }, body: "{}", credentials: "same-origin" }]);
  for (const url of ["https://elsewhere.example/mcp", "https://api.black4.ai.elsewhere.example/mcp", "http://api.black4.ai/mcp"]) {
    await assert.rejects(ctx.host.request({ url }), /doesn't ask/);
  }
  assert.deepEqual(asked.filter(({ url }) => /elsewhere|^http:/.test(url)), []);
});

test("Core's sign-in is as good as the website session: gone with it, and an outage is not a sign-out", async () => {
  const refresh = ctx => ctx.host.request({ url: "https://any.authkit.app/oauth2/token", method: "POST", body: "grant_type=refresh_token" });
  assert.equal((await refresh((await started(() => json({ authenticated: true }))).ctx)).status, 200);
  for (const gone of [() => json({ authenticated: false }), () => json({}, 401)]) assert.equal((await refresh((await started(gone)).ctx)).status, 400);
  await assert.rejects(refresh((await started(() => json({}, 503))).ctx), /503/);
});

test("only Black 4's own previews are framed, without the page's rights", async () => {
  const { View } = (await started()).ctx.browser;
  for (const url of [undefined, "javascript:alert(1)", "https://app.black4.ai/r/rv_1", "https://review.black4.ai.elsewhere.example/v/1"]) assert.equal(View({ url }), null);
  const frame = View({ url: "https://review.black4.ai/v/1" });
  assert.equal(frame.type, "iframe");
  assert.doesNotMatch(frame.props.sandbox, /top-navigation/);
});

test("a PDF gets the browser's own reader, and nothing else leaves the sandbox", async () => {
  const { View } = (await started()).ctx.browser, url = "https://review.black4.ai/v/1", file = contentType => View({ url, contentType, label: "The menu" });
  assert.deepEqual([file("application/pdf").props.sandbox, file("application/pdf").props.title], [undefined, "The menu"]);
  for (const type of ["text/html; charset=utf-8", "text/html;x=application/pdf", "application/pdfx", "image/svg+xml", null, undefined]) assert.notEqual(file(type).props.sandbox, undefined, String(type));
});

test("a decision sent while the tab closes outlives the page, without asking about the sign-in first", async (t) => {
  const { ctx, asked } = await started(() => json({}));
  t.after(() => leave(false));
  leave(true); asked.length = 0;
  assert.equal((await ctx.host.request({ url: "https://any.authkit.app/oauth2/token", method: "POST", body: "grant_type=refresh_token" })).status, 200);
  await ctx.host.request({ url: `${API}/mcp`, method: "POST", body: "{}" });
  assert.deepEqual(asked.map(({ url, keepalive }) => [url, keepalive]), [["/mcp", true]]);
});

test("Core's keys work on the Reviews screen, and never while the person types", async (t) => {
  let tab = "reviews", asking = null;
  globalThis.document = { querySelector: () => asking, activeElement: null, addEventListener() {}, removeEventListener() {} };
  t.after(() => { delete globalThis.document; });
  const { ctx, press } = await started(undefined, { entry: () => ({ id: "1", target: { kind: "page", pluginId: "ai.black4", pageId: "workspace", route: { params: { tab } } } }) });
  let ran = 0;
  const onReviews = () => ctx.reflect.get("navigation").snapshot().entry.target.route.params.tab === "reviews";
  ctx.reflect.get("shortcuts").register({ id: "test", binding: [{ key: "q" }, { key: "ArrowDown" }], when: onReviews, run: () => { ran += 1; } });
  const hit = (more = {}) => { const was = ran; let stopped = false; press({ key: "q", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, target: {}, preventDefault: () => { stopped = true; }, ...more }); return [ran - was, stopped]; };
  assert.deepEqual([hit(), hit({ key: "Q" }), hit({ key: "ArrowDown" })], [[1, true], [1, true], [1, true]]);
  assert.deepEqual(hit({ repeat: true }), [0, true], "a held key acts once");
  for (const other of [{ key: "x" }, { metaKey: true }, { ctrlKey: true }, { shiftKey: true }, { altKey: true }, { defaultPrevented: true }, { target: { closest: () => ({}) } }]) assert.deepEqual(hit(other), [0, false], JSON.stringify(other));
  asking = {}; assert.deepEqual(hit(), [0, false], "a question on screen comes first");
  asking = null; tab = "jobs"; assert.deepEqual(hit(), [0, false], "another screen has other keys");
});

test("old website addresses open the screen that took their place", async () => {
  const { pages } = await started(), opens = pages.get("workspace").route.validate;
  const at = (path, base = "/next/") => placeOf(core, new URL(`https://app.black4.ai${base}${path}`), { base, opens });
  const shop = { business: "business-shop" };
  for (const [path, place] of [
    ["", { tab: "jobs" }],
    ["r/rv_abc-1", { tab: "reviews", asset: "rv_abc-1" }],
    ["r/rv_abc-1?item=hero%20image&v=2", { tab: "reviews", asset: "rv_abc-1", item: "hero image", v: "2" }],
    ["integrations?businessId=business-shop", { tab: "admin", ...shop, section: "tools" }],
    ["integrations", { tab: "tools" }],
    ["businesses/business-shop/context", { tab: "context", ...shop }],
    ["businesses/business-shop/settings", { tab: "admin", ...shop, section: "details" }],
    ["businesses/business-shop", { tab: "work", ...shop }],
    ["businesses/business-shop/onboarding", { tab: "jobs", ...shop }],
    ["profile", { tab: "you" }],
    ["reviews", { tab: "reviews" }],
    ["data?businessId=business-shop", { tab: "data", ...shop }],
    ["tools?business=business-shop&tool=conn-1", { tab: "tools", ...shop, tool: "conn-1" }],
    ["no/such/page", { tab: "jobs" }],
    ["__proto__", { tab: "jobs" }],
  ]) for (const base of ["/next/", "/"]) assert.deepEqual(at(path, base), place, `${base}${path}`);
});

test("an address and its place are the same both ways", async () => {
  const { pages } = await started(), opens = pages.get("workspace").route.validate;
  for (const place of [{ tab: "jobs", business: "business-shop", job: "sw_1" }, { tab: "reviews", asset: "rv_1" }, { tab: "reviews", asset: "rv_1", item: "hero", v: "2" }, { tab: "context", business: "business-shop", doc: "notes/a & b.md" }, { tab: "guide" }]) {
    assert.deepEqual(placeOf(core, new URL(addressOf(place, "/next/"), "https://app.black4.ai"), { base: "/next/", opens }), place);
  }
});

test("the page names every file it needs, which is how the server finds them", async () => {
  const { readdirSync, readFileSync } = await import("node:fs"), site = new URL("../site/", import.meta.url), read = name => readFileSync(new URL(name, site), "utf8");
  const named = [...read("index.html").matchAll(/ (?:href|src)="([a-z0-9][a-z0-9.-]*)"/gi)].map(match => match[1]);
  assert.deepEqual([...named].sort(), [...readdirSync(site).filter(name => name !== "index.html"), "core.js"].sort());
  for (const css of ["style.css", "page.css"]) for (const [, name] of read(css).matchAll(/url\(["']?(?!data:)([^"')]+)/g)) assert.ok(named.includes(name.replace("./", "")), `${css}: ${name}`);
});
