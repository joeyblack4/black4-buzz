// Company › Buzz: saved invite health, link replacement, expiry, and setup link. Fictional businesses only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import {
  companyBuzzAddress, companyBuzzParseLink, companyBuzzExpiryValue, companyBuzzSetupLink, companyBuzzInviteHealth, companyPlace,
} from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "company-buzz-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { companyBuzzStore, companyBuzzScreens };`);
const { companyBuzzStore, companyBuzzScreens } = await import(pathToFileURL(copy));

const COMMUNITY = {
  communityId: "relay:wss://larkfield.communities.buzz.xyz/",
  name: "Larkfield",
  since: "2026-12-01T00:00:00Z",
  hasInvite: true,
  inviteNeverExpires: true,
  inviteExpiresAt: null,
};

test("community address, invite link parsing, expiry choices, and setup link", () => {
  assert.equal(companyBuzzAddress("relay:wss://larkfield.communities.buzz.xyz/"), "larkfield.communities.buzz.xyz");
  assert.deepEqual(companyBuzzParseLink("https://larkfield.communities.buzz.xyz/invite/abc123"), {
    host: "larkfield.communities.buzz.xyz", inviteUrl: "https://larkfield.communities.buzz.xyz/invite/abc123",
  });
  assert.deepEqual(companyBuzzParseLink("buzz://join?relay=wss%3A%2F%2Flarkfield.communities.buzz.xyz&code=abc123"), {
    host: "larkfield.communities.buzz.xyz", inviteUrl: "buzz://join?relay=wss%3A%2F%2Flarkfield.communities.buzz.xyz&code=abc123",
  });
  assert.deepEqual(companyBuzzParseLink("larkfield.communities.buzz.xyz"), { host: null, inviteUrl: null });
  assert.deepEqual(companyBuzzParseLink("https://larkfield.communities.buzz.xyz/invite/abc?extra=1"), { host: null, inviteUrl: null });
  assert.equal(companyBuzzExpiryValue("never", ""), "never");
  assert.equal(companyBuzzExpiryValue("unknown", ""), null);
  assert.equal(companyBuzzExpiryValue("date", "not-a-date"), null);
  assert.equal(companyBuzzExpiryValue("date", "2027-02-31"), null);
  assert.match(companyBuzzExpiryValue("date", "2027-02-15"), /^2027-02-1[56]T/);
  assert.equal(companyBuzzSetupLink("business-larkfield"), "https://app.black4.ai/businesses/business-larkfield?buzz=setup");
});

test("saved invite health distinguishes missing, reported, never, unknown, expired, expiring soon, healthy, and single-use", () => {
  const now = Date.parse("2026-12-31T12:00:00Z");
  const base = { communityId: COMMUNITY.communityId, name: "Larkfield", since: "2026-12-01T00:00:00Z" };
  assert.equal(companyBuzzInviteHealth({ ...base, dynamicInvitesEnabled: true }, now).status, "dynamic");
  assert.equal(companyBuzzInviteHealth({ ...base, dynamicInvitesEnabled: true }, now).canReplace, false);
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: false }, now).status, "missing");
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: true, inviteReportedAt: "2026-12-31T10:00:00Z" }, now).status, "reported");
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: true, inviteNeverExpires: true }, now).status, "never");
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: true, inviteExpiresAt: null }, now).status, "no_expiry");
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: true, inviteExpiresAt: "2026-12-30T00:00:00Z" }, now).status, "expired");
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: true, inviteExpiresAt: "2027-01-02T00:00:00Z" }, now).status, "expiring_soon");
  assert.equal(companyBuzzInviteHealth({ ...base, hasInvite: true, inviteExpiresAt: "2027-01-20T00:00:00Z" }, now).status, "healthy");
});

test("non-Admins cannot open Company › Buzz through deep links", () => {
  assert.deepEqual(companyPlace({ section: "buzz" }, true), { section: "buzz" });
  assert.deepEqual(companyPlace({ section: "buzz" }, false), { section: "roles" });
});

test("Company › Buzz shows invite health, replaces a link with host validation, and copies the setup link", async () => {
  let community = { ...COMMUNITY, hasInvite: true, inviteNeverExpires: false, inviteExpiresAt: null };
  const calls = [], replaced = [], copied = [];
  const store = companyBuzzStore(async (name, args) => {
    calls.push([name, args]);
    return { business: { businessId: "larkfield", name: "Larkfield" }, buzzCommunity: community };
  }, {
    replaceInvite: async (businessId, body) => {
      replaced.push([businessId, body]);
      community = { ...community, hasInvite: true, inviteNeverExpires: body.inviteExpiresAt === "never", inviteExpiresAt: body.inviteExpiresAt === "never" ? null : body.inviteExpiresAt };
      return { community };
    },
  });
  await store.load("larkfield");
  const s = drawn((react) => companyBuzzScreens(react, store, { manage: true }).View, {
    businessId: "larkfield",
    copyText: async (text) => { copied.push(text); },
    onDraft: () => {},
  });
  assert.match(await s.text(), /Larkfield.*Expiry unknown.*This link may stop working.*Replace link.*Bring someone in/s);
  await s.click("Copy setup link");
  assert.deepEqual(copied, ["https://app.black4.ai/businesses/larkfield?buzz=setup"]);

  await s.click("Replace link");
  // Wrong community host is refused before sending.
  await s.type("New invite link", "https://other.communities.buzz.xyz/invite/wrong");
  assert.match(await s.text(), /That link is for other\.communities\.buzz\.xyz\. This business uses larkfield\.communities\.buzz\.xyz\./);
  assert.equal(replaced.length, 0);

  // Matching host saves with Never expires.
  await s.type("New invite link", "https://larkfield.communities.buzz.xyz/invite/fresh123");
  await s.click("Save link");
  assert.deepEqual(replaced, [["larkfield", { inviteUrl: "https://larkfield.communities.buzz.xyz/invite/fresh123", inviteExpiresAt: "never" }]]);
  assert.match(await s.text(), /Invite link saved\..*Never expires.*People can join/s);
  assert.equal(calls.filter(([n]) => n === "get_business").length, 2);
});

test("single-use invites hide Replace link, and no community shows empty state", async () => {
  const dynStore = companyBuzzStore(async () => ({ buzzCommunity: { ...COMMUNITY, dynamicInvitesEnabled: true } }), { replaceInvite: async () => ({}) });
  await dynStore.load("larkfield");
  const dyn = drawn((react) => companyBuzzScreens(react, dynStore, { manage: true }).View, { businessId: "larkfield", onDraft: () => {} });
  const dynText = await dyn.text();
  assert.match(dynText, /Single-use links.*Fresh link for each person/s);
  assert.doesNotMatch(dynText, /Replace link|Add a link/);

  const bareStore = companyBuzzStore(async () => ({ business: { businessId: "larkfield" } }), { replaceInvite: async () => ({}) });
  await bareStore.load("larkfield");
  const bare = drawn((react) => companyBuzzScreens(react, bareStore, { manage: true }).View, { businessId: "larkfield", onDraft: () => {} });
  assert.match(await bare.text(), /No Buzz community yet/);
});
