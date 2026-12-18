// Company → Brand: the kit agents work from, its website read, its brands and the sign-in page.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "brand-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyTabStore, companyTabScreens, brandStore, brandScreens };`);
const { companyTabStore, companyTabScreens, brandStore, brandScreens, companyPermissions, brandColorOk, brandSwatch, brandParts, brandMissing, brandLocked, brandDraftProblem, brandEdit, brandWebsite, brandFound, brandProblem, workspaceCall } = await import(pathToFileURL(copy));

const entry = (id, over = {}) => ({ id, status: "suggested", evidence: [], channels: [], ...over });
const moss = entry("moss", { status: "approved", name: "Moss", value: "#2d7a58", role: "Primary", usage: "" });
const gold = entry("gold", { name: "Marigold", value: "#e0a13a", role: "Accent", usage: "" });
const logo = entry("logo", { kind: "logo", name: "logo.png", role: "Primary logo", usage: "", rights: "unknown", usageState: "unknown", preview: { sha256: "abc" } });
const kit = (over = {}) => ({ state: "recorded", kitRevision: 4, updatedAt: new Date().toISOString(), name: "Larkfield", website: "https://larkfield.example/", colors: [moss, gold], typography: [], rules: [], assets: [], sources: [], situations: [], omitted: { entries: [] }, ...over });
const signIn = (over = {}) => ({ branding: null, revision: 3, signInPath: "/sign-in/larkfield", primaryLogo: null, ...over });
const refuse = (serverCode, message = serverCode) => Object.assign(new Error(message), { serverCode });
const offline = () => Object.assign(new Error("gone"), { code: "offline" });
function rig(answers = {}, options) {
  const calls = [];
  const call = async (name, args) => { calls.push([name, args]); const answer = { get_brand_context: kit(), list_business_brands: { brands: [] }, check_brand_import: { import: null }, get_workspace_branding: signIn(), ...answers }[name];
    const value = typeof answer === "function" ? await answer(args) : answer; if (value instanceof Error) throw value; return structuredClone(value ?? {}); };
  return { store: brandStore(call, options), call, calls, named: (name) => calls.filter(([called]) => called === name).map(([, args]) => args) };
}
function draw({ manage = true, staff = false, ...params } = {}, answers) {
  const { store, call, calls, named } = rig(answers), went = [];
  return { calls, named, store, went, writes: () => calls.filter(([name]) => /^(?:save|import|apply)_/.test(name)),
    ...drawn((react) => companyTabScreens(react, companyTabStore(call), { manage: false, parts: { brand: brandScreens(react, store, { manage, staff, businessName: "Larkfield" }) } }).CompanyView,
      { businessId: "larkfield", params: { section: "brand", ...params }, openExternal: (url) => went.push(url), openTab() {} }) };
}

test("who may change the brand, and who may see billing, comes from Platform Control", () => {
  const account = (over) => ({ kind: "customer", businesses: [{ businessId: "larkfield", permissions: [], ...over }] });
  assert.deepEqual(companyPermissions(account({ permissions: ["business:view"] }), "larkfield"), { staff: false, brand: false, billing: false, billingManage: false });
  assert.deepEqual(companyPermissions(account({ permissions: ["billing:view"] }), "larkfield"), { staff: false, brand: false, billing: true, billingManage: false });
  assert.deepEqual(companyPermissions(account({ admin: true }), "larkfield"), { staff: false, brand: true, billing: true, billingManage: true });
  assert.equal(companyPermissions(account({ admin: true }), "wren").brand, false, "another business");
  assert.equal(companyPermissions({ kind: "staff" }, "larkfield").brand, true);
  assert.equal(companyPermissions(null, "larkfield").billing, false);
});

test("a color is drawn only when it is a color", () => {
  for (const ok of ["#2d7a58", "#fff", "rgb(45, 122, 88)", "hsl(153 46% 33%)"]) assert.ok(brandColorOk(ok), ok);
  for (const no of ["moss", "#12", "", null, 'red"/><script>', "url(https://x.example)", '#fff" onload="x']) { assert.equal(brandColorOk(no), false); assert.equal(brandSwatch(no), null); }
  assert.match(brandSwatch("#2d7a58"), /^data:image\/svg\+xml,/);
});

test("what a website read measured never looks like what people chose", () => {
  const parts = brandParts(kit({ colors: [moss, entry("gray", { value: "#eee", palette: false })], typography: [entry("a", { family: "Fraunces" }), entry("b", { status: "observed", family: "Inter" })],
    rules: [entry("v", { category: "voice", title: "Warm" }), entry("w", { status: "observed", category: "layout", title: "Width" })], assets: [logo, entry("proof", { kind: "other" }), entry("pic", { kind: "image" })] }));
  assert.deepEqual(parts.colors.map((c) => c.id), ["moss"]);
  assert.deepEqual([parts.fonts.map((f) => f.id), parts.seenFonts.map((f) => f.id)], [["a"], ["b"]]);
  assert.deepEqual(parts.rules.map((g) => [g.id, g.rows.length]), [["voice", 1]]);
  assert.deepEqual(parts.seenRules.map((r) => r.id), ["w"]);
  assert.deepEqual([parts.logos.length, parts.pictures.length], [1, 0], "a picture nobody can open isn't listed");
  assert.equal(brandParts({ state: "not_recorded" }), null);
  assert.deepEqual(brandMissing(kit()), ["a logo", "fonts", "how you sound"]);
  assert.deepEqual(brandMissing(null), [], "an unread kit isn't an empty one");
});

test("an entry is checked before it is sent, and sends only what the form shows", () => {
  const draft = { name: " Fern ", value: "#2D7A58", role: "Links", usage: "" };
  assert.match(brandDraftProblem("color", { ...draft, name: " " }, kit()).text, /Name/);
  assert.equal(brandDraftProblem("color", { ...draft, value: "green" }, kit()).field, "value");
  assert.match(brandDraftProblem("color", draft, kit()).text, /already has this one/);
  assert.equal(brandDraftProblem("color", draft, kit(), moss), null);
  assert.deepEqual(brandEdit("color", draft, gold), { colors: [{ id: "gold", name: "Fern", value: "#2D7A58", role: "Links", usage: "" }] });
  assert.deepEqual(brandEdit("rule", { category: "voice", title: "Warm", guidance: "Be warm.", appliesWhen: "" }), { rules: [{ category: "voice", title: "Warm", guidance: "Be warm.", appliesWhen: "" }] });
  assert.equal(brandLocked("color", moss), "approved");
  assert.equal(brandLocked("rule", { status: "observed" }), "seen");
  assert.equal(brandLocked("color", gold), null);
});

test("a website address is read the way people type it", () => {
  assert.equal(brandWebsite("larkfield.example"), "https://larkfield.example/");
  for (const no of ["", "larkfield", "ftp://larkfield.example", "javascript:alert(1)", "https://pat:secret@larkfield.example"]) assert.equal(brandWebsite(no), null, no);
  assert.equal(brandFound({ pages: 1, palette: 4, logos: 1, fonts: 0, images: 0 }), "Found 1 logo and 4 colors on 1 page.");
  assert.match(brandFound({ pages: 2, palette: 0, logos: 0, fonts: 0, images: 0 }), /found no logo/);
});

test("the rest of a long kit is asked for, at the revision that was read", async () => {
  const late = entry("late", { category: "voice", title: "Late orders", appliesWhen: "An order is late" });
  const { store, named } = rig({ get_brand_context: ({ entryIds }) => entryIds ? kit({ colors: [], rules: [{ ...late, guidance: "Say sorry once." }] }) : kit({ situations: [late], omitted: { entries: [{ id: "lost" }] } }) });
  await store.load("larkfield", null);
  assert.deepEqual(named("get_brand_context")[1], { businessId: "larkfield", kitRevision: 4, entryIds: ["late", "lost"] });
  const { kit: read, partial } = store.kitOf("larkfield", null);
  assert.equal(read.rules[0].guidance, "Say sorry once.");
  assert.equal(read.colors.length, 2);
  assert.equal(partial, true, "one never came");
  assert.deepEqual(named("check_brand_import"), [], "only someone who can change the brand may ask about its website read");
});

test("a change names the revision it was made on, and never writes over someone else's", async () => {
  let now = kit();
  const { store, named } = rig({ get_brand_context: () => now });
  await store.loadKit("larkfield", null);
  await store.saveEntry("larkfield", null, "color", { ...gold, name: "Gold" }, gold);
  const [sent] = named("save_brand_kit");
  assert.deepEqual([sent.kitRevision, sent.colors[0].id, sent.colors[0].name, "brand" in sent], [4, "gold", "Gold", false]);
  now = kit({ kitRevision: 5, colors: [moss, { ...gold, name: "Amber" }] });
  await store.loadKit("larkfield", null);
  assert.equal((await store.saveEntry("larkfield", null, "color", { ...gold, name: "Honey" }, gold)).ok, false);
  assert.equal((await store.removeEntry("larkfield", null, "color", gold)).ok, false);
  assert.equal(named("save_brand_kit").length, 1);
  assert.match(store.stateOf("larkfield").notice.text, /Someone changed this/);
});

test("one change runs at a time, and the kit is read again however it ends", async () => {
  let release;
  const { store, named } = rig({ save_brand_kit: () => new Promise((done) => { release = done; }) });
  await store.loadKit("larkfield", "wren");
  const first = store.removeEntry("larkfield", "wren", "color", gold);
  assert.equal((await store.removeEntry("larkfield", "wren", "color", gold)).ok, false);
  release(offline()); await first;
  assert.equal(named("save_brand_kit").length, 1);
  assert.deepEqual([named("save_brand_kit")[0].brand, named("save_brand_kit")[0].retire], ["wren", ["gold"]]);
  assert.equal(named("get_brand_context").length, 2);
  assert.match(store.stateOf("larkfield").notice.text, /couldn't confirm/);
  assert.equal(store.stateOf("larkfield").busy, null);
});

test("a picture is put together from its pieces, and shown only when it is that picture", async () => {
  const pieces = { 0: { contentType: "image/png", sha256: "abc", contentBase64: "AAAA", nextOffset: 3 }, 3: { contentType: "image/png", sha256: "abc", contentBase64: "BBB=", nextOffset: null } };
  const good = rig({ get_brand_asset: ({ offset }) => pieces[offset] });
  good.store.loadPicture("larkfield", null, logo); good.store.loadPicture("larkfield", null, logo);
  assert.equal(good.store.pictureOf("larkfield", null, logo), undefined);
  for (let i = 0; i < 4; i += 1) await new Promise((done) => setImmediate(done));
  assert.equal(good.store.pictureOf("larkfield", null, logo), "data:image/png;base64,AAAABBB=");
  assert.equal(good.named("get_brand_asset").length, 2);
  assert.deepEqual({ ...good.named("get_brand_asset")[0], length: 0 }, { businessId: "larkfield", assetId: "logo", variant: "preview", delivery: "chunk", offset: 0, length: 0 });
  assert.equal(good.named("get_brand_asset")[0].length % 3, 0);
  for (const bad of [{ ...pieces[3], sha256: "other" }, { ...pieces[3], contentType: "text/html" }, { ...pieces[3], contentBase64: '"/><script>' }, offline()]) {
    const { store } = rig({ get_brand_asset: bad });
    store.loadPicture("larkfield", null, logo);
    for (let i = 0; i < 4; i += 1) await new Promise((done) => setImmediate(done));
    assert.equal(store.pictureOf("larkfield", null, logo), null);
  }
});

test("a website read is followed until it ends, or until the screen is left", async () => {
  const ticks = [], wait = (fn) => { ticks.push(fn); return () => { ticks.length = 0; }; };
  let status = "running";
  const { store, named } = rig({ check_brand_import: () => ({ import: { id: "run", status, website: "https://larkfield.example/" } }) }, { wait });
  const stop = store.follow("larkfield", null);
  await ticks.shift()(); assert.equal(ticks.length, 1);
  status = "succeeded"; await ticks.shift()(); assert.equal(ticks.length, 0);
  assert.equal(named("check_brand_import").length, 2);
  stop();
  status = "running"; const leave = store.follow("larkfield", null); leave(); assert.equal(ticks.length, 0);
});

test("brand changes stay on this business, say a person made them, and send no name where none is taken", async () => {
  const calls = [], current = { current: { businessId: "larkfield" }, account: { name: "Pat Doe" }, staff: false };
  const call = workspaceCall({ valid: () => true }, current, async (name, args) => { calls.push([name, args]); return {}; });
  for (const name of ["save_brand_kit", "import_brand_from_website", "apply_brand_import", "save_business_brand"]) {
    await assert.rejects(call(name, { businessId: "other" }), /Business changed/);
    await call(name, { businessId: "larkfield" });
    assert.deepEqual(calls.pop(), [name, { businessId: "larkfield", agent: "Black 4 in Buzz", model: "Manual edit (no AI)" }]);
  }
  await call("save_workspace_branding", { businessId: "larkfield" });
  assert.deepEqual(calls.pop(), ["save_workspace_branding", { businessId: "larkfield" }]);
  assert.match(brandProblem(refuse("customer_admin_required")), /Ask an admin/);
});

test("an entry changes only after it is said back, and a failure stays beside the button", async () => {
  const screen = draw({ item: "gold" }, { save_brand_kit: refuse("busy", "Black 4 is busy.") });
  await screen.click("Edit");
  await assert.rejects(screen.click("Continue"), /can be pressed/, "nothing changed yet");
  await screen.type("Name", "Gold");
  await screen.click("Continue");
  assert.match(await screen.text(), /Save Gold\?.*Every agent starts using it right away/);
  assert.deepEqual(screen.writes(), []);
  await screen.click("Save");
  assert.deepEqual(screen.writes().map(([name, args]) => [name, args.colors[0].name]), [["save_brand_kit", "Gold"]]);
  assert.match(await screen.text(), /Save Gold\?.*Black 4 is busy\..*Go back/);
});

test("removing asks first", async () => {
  const screen = draw({ item: "gold" });
  await screen.click("Remove");
  assert.match(await screen.text(), /Remove Marigold\?/);
  assert.deepEqual(screen.writes(), []);
  await screen.click("Remove");
  assert.deepEqual(screen.named("save_brand_kit")[0].retire, ["gold"]);
  assert.match(await screen.text(), /Removed Marigold\. Agents no longer use it\./);
});

test("what a person approved is never offered for change here", async () => {
  const customer = draw({ item: "moss" }), text = await customer.text();
  assert.match(text, /only your Black 4 team can change it/);
  await assert.rejects(customer.click("Edit"), /a Edit button/); await assert.rejects(customer.click("Remove"), /a Remove button/);
  const staff = draw({ item: "moss", staff: true });
  await staff.click("Change it on the web");
  assert.deepEqual(staff.went, ["https://app.black4.ai/businesses/larkfield/context/brand"]);
});

test("someone who can't change the brand reads it, is told who can, and is offered nothing to change", async () => {
  const screen = draw({ manage: false });
  const text = await screen.text();
  assert.match(text, /Moss.*Marigold.*Admins at your company can change the Brand Kit\./);
  assert.doesNotMatch(text, /Add a color|Read website|Add another brand|People/);
  assert.equal(screen.named("check_brand_import").length, 0);
  assert.doesNotMatch(await draw({ manage: false, item: "gold" }).text(), /Edit|Remove/);
  assert.match(await draw({ manage: false, view: "website" }).text(), /Moss/, "a link to a change opens the kit instead");
  assert.match(await draw({ manage: false, view: "signin" }).text(), /Admins at your company can change the name and logo\./);
  assert.match(await draw({ manage: false }, { get_brand_context: { state: "not_recorded" } }).text(), /No Brand Kit yet.*Ask an admin/);
});

test("a kit that can't be read says so, and never looks empty", async () => {
  const text = await draw({}, { get_brand_context: offline() }).text();
  assert.match(text, /couldn't read the Brand Kit/);
  assert.doesNotMatch(text, /No Brand Kit yet|yourself/);
});

test("what a website read found is added only after a confirmation", async () => {
  const run = { id: "run-1", status: "succeeded", website: "https://larkfield.example/", finishedAt: new Date().toISOString(), appliedAt: null, found: { pages: 3, palette: 2, logos: 1, fonts: 0, images: 0, warnings: [] } };
  const screen = draw({ view: "website" }, { check_brand_import: { import: run }, apply_brand_import: { conflicts: ["moss"] } });
  await screen.click("Add to Brand Kit");
  assert.match(await screen.text(), /Add this to the Brand Kit\?.*approved, changed or removed stays as it is/);
  assert.deepEqual(screen.writes(), []);
  await screen.click("Add to Brand Kit");
  assert.deepEqual(screen.writes(), [["apply_brand_import", { businessId: "larkfield", kitRevision: 4, importId: "run-1" }]]);
  assert.match(await screen.text(), /kept yours/);
});

test("a new brand gets its own name and a safe address, after a confirmation", async () => {
  const wren = { brandId: "wren-goods", name: "Wren Goods", website: null, description: null, status: "active", revision: 2, resources: [] };
  const screen = draw({ view: "brands" }, { list_business_brands: { brands: [wren] } });
  await screen.click("Add a brand");
  await screen.type("Name", "Wren goods!");
  assert.match(await screen.text(), /already have a brand with this name/);
  await assert.rejects(screen.click("Continue"), /can be pressed/);
  await screen.type("Name", "Old Mill"); await screen.type("Website", "http://mill.example");
  assert.match(await screen.text(), /starts with https/);
  await screen.type("Website", "mill.example");
  await screen.click("Continue");
  assert.deepEqual(screen.writes(), []);
  await screen.click("Add brand");
  assert.deepEqual(screen.named("save_business_brand"), [{ businessId: "larkfield", brandId: "old-mill", name: "Old Mill", website: "https://mill.example/", description: null }]);
});

test("archiving a brand asks first and names the revision it was opened at", async () => {
  const wren = { brandId: "wren", name: "Wren", website: "https://wren.example/", description: "Tools", status: "active", revision: 2, resources: [] };
  const screen = draw({ view: "brands" }, { list_business_brands: { brands: [wren] } });
  const row = (await screen.settle()).find((n) => n.props?.["aria-label"] === "Open Wren" || (n.type === "button" && JSON.stringify(n.props.children ?? "").includes("Wren")));
  assert.ok(row); row.props.onClick({ stopPropagation() {} });
  await screen.click("Archive");
  assert.match(await screen.text(), /Archive Wren\?/);
  assert.deepEqual(screen.writes(), []);
  await screen.click("Archive");
  assert.deepEqual(screen.named("save_business_brand"), [{ businessId: "larkfield", brandId: "wren", name: "Wren", website: "https://wren.example/", description: "Tools", status: "archived", expectedRevision: 2 }]);
});

test("the sign-in page changes only after a confirmation, and only where there is one", async () => {
  assert.match(await draw({ view: "signin" }, { get_workspace_branding: signIn({ signInPath: null }) }).text(), /isn't set up yet/);
  const plain = draw({ view: "signin" });
  assert.match(await plain.text(), /ask your Black 4 team to approve a main logo/);
  await plain.click("Continue"); await plain.click("Save");
  assert.deepEqual(plain.named("save_workspace_branding"), [{ businessId: "larkfield", displayName: "Larkfield", expectedRevision: 3, logoKitRevision: null }]);
  const screen = draw({ view: "signin" }, { get_workspace_branding: signIn({ primaryLogo: { assetId: "logo", kitRevision: 4 }, branding: { displayName: "Larkfield", logoUrl: "/logo.png" } }) });
  await screen.pick("Your Brand Kit's main logo");
  await screen.click("Continue");
  assert.match(await screen.text(), /Change your sign-in page\?.*your Brand Kit's main logo.*Anyone with the link/);
  assert.deepEqual(screen.writes(), []);
  await screen.click("Save");
  assert.deepEqual(screen.named("save_workspace_branding"), [{ businessId: "larkfield", displayName: "Larkfield", expectedRevision: 3, logoKitRevision: 4 }]);
  await screen.click("Use Black 4's page"); await screen.click("Go back to Black 4's");
  assert.deepEqual(screen.named("save_workspace_branding")[1], { businessId: "larkfield", displayName: null, expectedRevision: 3 });
});
