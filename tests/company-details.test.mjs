// Company, Details: the business's name, legal name and website, and never overwriting someone else's change.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { settle } from "./fakes.mjs";
import { companyWebsite, companyDetailsProblem, companyPlace } from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "details-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyDetailsStore, companyDetailsScreens };`);
const { companyDetailsStore, companyDetailsScreens } = await import(pathToFileURL(copy));

/** Black 4 as it answers: a save with an old `updatedAt` is refused. */
function opened({ manage = true } = {}) {
  const server = { businessId: "larkfield", name: "Larkfield", legalName: "Larkfield LLC", website: null, updatedAt: "v1" }, saves = [], drafts = [];
  const store = companyDetailsStore(async (name, args) => {
    if (name === "get_business_details") return { ...server };
    saves.push(args);
    if (args.expectedUpdatedAt !== server.updatedAt) throw Object.assign(new Error("Business details changed."), { serverCode: "stale_business" });
    Object.assign(server, { name: args.name, legalName: args.legalName || null, website: args.website || null, updatedAt: `${server.updatedAt}+` });
    return { ...server, receiptId: "r" };
  });
  const page = drawn((react) => companyDetailsScreens(react, store, { manage }).View, { businessId: "larkfield", onDraft: (dirty) => drafts.push(dirty) });
  return { server, saves, drafts, store, page };
}

test("a website is typed the way people say it, and one that isn't a website is stopped here", () => {
  assert.equal(companyWebsite(" larkfield.example "), "https://larkfield.example");
  assert.equal(companyWebsite("http://larkfield.example/shop"), "http://larkfield.example/shop");
  assert.equal(companyWebsite("  "), "");
  const problem = (over) => companyDetailsProblem({ name: "Larkfield", legalName: "", website: "", ...over });
  assert.equal(problem({}), ""); assert.equal(problem({ website: "larkfield.example/shop" }), "");
  assert.match(problem({ name: "  " }), /needs a name/);
  for (const website of ["larkfield", "javascript:alert(1)", "two words.example", "mailto:a@b.example"]) assert.match(problem({ website }), /doesn't look right/, website);
  assert.deepEqual(companyPlace({ section: "details" }, false), { section: "details" });
});

test("a save sends all three with what the person last saw, and the form settles on what was saved", async () => {
  const b4 = opened();
  await b4.store.load("larkfield");
  await b4.page.type("Website", "larkfield.example"); await b4.page.type("Legal name", "");
  await b4.page.settle(); assert.equal(b4.drafts.at(-1), true, "leaving now asks first");
  await b4.page.click("Save"); await settle();
  assert.deepEqual(b4.saves, [{ businessId: "larkfield", name: "Larkfield", legalName: "", website: "https://larkfield.example", expectedUpdatedAt: "v1" }]);
  assert.match(await b4.page.text(), /Saved\./); assert.equal(b4.drafts.at(-1), false);
  await b4.page.type("Business name", "Larkfield Goods"); await b4.page.click("Save"); await settle();
  assert.match(await b4.page.text(), /after it restarts/);
  assert.equal(b4.saves[1].expectedUpdatedAt, "v1+");
});

test("someone else's change is shown, and only a second save replaces it", async () => {
  const b4 = opened();
  await b4.store.load("larkfield"); await b4.page.type("Legal name", "Larkfield Inc");
  Object.assign(b4.server, { legalName: "Larkfield Holdings", website: "https://larkfield.example", updatedAt: "v2" });
  await b4.page.click("Save"); await settle();
  const seen = await b4.page.text();
  assert.match(seen, /Someone else changed these/); assert.match(seen, /Now saved as “Larkfield Holdings”/); assert.equal(seen.match(/Now saved as/g).length, 1, "the website they left alone just follows");
  assert.equal(b4.server.legalName, "Larkfield Holdings");
  await b4.page.click("Save"); await settle();
  assert.deepEqual([b4.server.legalName, b4.server.website], ["Larkfield Inc", "https://larkfield.example"], "their website is kept");
});

test("a reload while someone types never puts back an old value they left alone", async () => {
  const b4 = opened();
  await b4.store.load("larkfield"); await b4.page.type("Legal name", "Larkfield Inc");
  Object.assign(b4.server, { name: "Larkfield Goods", website: "https://larkfield.example", updatedAt: "v2" });
  await b4.store.load("larkfield"); await b4.page.click("Save"); await settle();
  assert.deepEqual([b4.server.name, b4.server.legalName, b4.server.website], ["Larkfield Goods", "Larkfield Inc", "https://larkfield.example"]);
});

test("someone who can't change them reads them, and an answer without its details is a failure", async () => {
  const b4 = opened({ manage: false });
  await b4.store.load("larkfield");
  assert.match(await b4.page.text(), /Business name \| Larkfield \| Legal name \| Larkfield LLC \| Website \| Not set/);
  assert.ok(!(await b4.page.settle()).some((node) => node.type === "input"));
  const store = companyDetailsStore(async () => ({})), page = drawn((react) => companyDetailsScreens(react, store, {}).View, { businessId: "larkfield", onDraft() {} });
  await store.load("larkfield");
  assert.match(await page.text(), /couldn't read your business's details/);
});

/** An agency: its Details screen also adds clients. `answer` is what Black 4 says to the add. */
function agency(answer, { openBusiness = async () => true, details = {} } = {}) {
  const added = [], drafts = [];
  const store = companyDetailsStore(async (name, args) => {
    if (name === "get_business_details") return { businessId: "birch", name: "Birch Agency", legalName: null, website: null, updatedAt: "v1", agency: { name: "Birch Agency" }, ...details };
    added.push([name, args]); return answer();
  });
  return { added, drafts, store, page: drawn((react) => companyDetailsScreens(react, store, { manage: true, openBusiness }).View, { businessId: "birch", onDraft: (dirty) => drafts.push(dirty) }) };
}

test("an agency adds a client by name and website, then opens it", async () => {
  const went = [], b4 = agency(() => ({ businessId: "birch", clientBusinessId: "fern", receiptId: "r" }), { openBusiness: async (id) => { went.push(id); return true; } });
  await b4.store.load("birch"); await b4.page.click("Add a client");
  await b4.page.type("Client name", " Fern Dairy "); await b4.page.type("Client website", "fern"); await b4.page.settle();
  assert.equal(b4.drafts.at(-1), true, "leaving now asks first");
  assert.match(await b4.page.text(), /doesn't look right/); assert.deepEqual(b4.added, []);
  await b4.page.type("Client website", "fern.example"); await b4.page.click("Add client"); await settle();
  assert.deepEqual(b4.added, [["add_agency_client", { businessId: "birch", name: "Fern Dairy", website: "https://fern.example" }]]);
  assert.match(await b4.page.text(), /Client added/); assert.equal(b4.drafts.at(-1), false);
  await b4.page.click("Open Fern Dairy"); await settle(); assert.deepEqual(went, ["fern"]);
});

test("a client that couldn't be added says so and keeps what was typed; one that isn't there yet can be opened again", async () => {
  let offline = true; const b4 = agency(() => { if (offline) throw Object.assign(new Error("x"), { code: "offline" }); return { clientBusinessId: "fern" }; }, { openBusiness: async () => false });
  await b4.store.load("birch"); await b4.page.click("Add a client"); await b4.page.type("Client name", "Fern Dairy"); await b4.page.click("Add client"); await settle();
  assert.match(await b4.page.text(), /won't be added twice/); assert.doesNotMatch(await b4.page.text(), /Client added/);
  offline = false; await b4.page.click("Add client"); await settle(); assert.deepEqual(b4.added.map(([, args]) => args.name), ["Fern Dairy", "Fern Dairy"]);
  await b4.page.click("Open Fern Dairy"); await settle(); assert.match(await b4.page.text(), /isn't ready to open yet/); await b4.page.click("Open Fern Dairy");
});

test("only an agency is offered clients", async () => {
  for (const details of [{ agency: null }, { agency: undefined }]) { const b4 = agency(() => ({}), { details }); await b4.store.load("birch"); assert.doesNotMatch(await b4.page.text(), /Client/); }
});

test("saving details preserves the agency Clients section when save_business_details omits agency", async () => {
  const b4 = agency(() => ({ businessId: "birch", name: "Birch Agency LLC", legalName: null, website: null, updatedAt: "v2", receiptId: "r" }));
  await b4.store.load("birch");
  assert.match(await b4.page.text(), /Add a client/);
  await b4.page.type("Business name", "Birch Agency LLC");
  await b4.page.click("Save");
  await settle();
  assert.match(await b4.page.text(), /Add a client/);
});
