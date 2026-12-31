// The Context tab's Link a folder screen. Black 4 has one way to use SharePoint from Context: a person links a
// folder on Black 4's own page, and agents read it. The older way (moving the whole Context into one synced
// SharePoint folder, `sync_context_source` and `connect_context_sharepoint` with a site and folder) is gone from
// this tab for good; the last test here keeps it from coming back.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceCall } from "../plugins/black4/plugin.js";
import { drawn } from "./drawn.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/screens.js",
    "src/workspace/connections-v1-model.js",
    "src/workspace/context-model.js",
    "src/workspace/context-data.js",
    "src/workspace/context-source-ui.js",
  ]
    .map((path) => readFileSync(join(root, path), "utf8").replace(/^export /gm, ""))
    .concat("return { contextStore, contextSourcePermissions, contextSourceScreens };")
    .join("\n"),
)();
const { contextStore, contextSourcePermissions, contextSourceScreens } = mod;

const business = { businessId: "alpine", name: "Alpine Bakery" };
const admin = { view: true, connect: true };
const viewer = { view: true, connect: false };

/** A store over a recording `call`, answering `connect_context_sharepoint` with `saved` as the resumable setup. */
function recording(saved = null) {
  const calls = [];
  const call = workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "connect_context_sharepoint") return { step: "folder", read: { links: [], resumableSetup: saved } };
      return {};
    },
  );
  return { calls, store: contextStore(call) };
}

test("contextSourcePermissions: strictly reads server screens for context visibility and business:manage", () => {
  const withScreens = (kind, views, can) => ({ kind, screens: { alpine: { views, can } } });
  assert.deepEqual(contextSourcePermissions(withScreens("staff", ["context"], ["business:manage"]), "alpine"), admin);
  assert.deepEqual(contextSourcePermissions(withScreens("customer", ["context"], ["business:manage"]), "alpine"), admin);
  assert.deepEqual(contextSourcePermissions(withScreens("customer", ["context"], ["context:edit"]), "alpine"), viewer);
  assert.deepEqual(contextSourcePermissions(withScreens("customer", ["context"], ["business:view"]), "alpine"), viewer);
  assert.deepEqual(contextSourcePermissions(withScreens("customer", ["jobs"], ["business:manage"]), "alpine"), { view: false, connect: true });
  assert.deepEqual(contextSourcePermissions({ kind: "staff" }, "alpine"), { view: false, connect: false });
  assert.deepEqual(contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", admin: true, permissions: ["business:manage"] }] }, "alpine"), { view: false, connect: false });
});

test("contextStore.connectSharePoint only reads what Black 4 saved, attributed through workspaceCall", async () => {
  const { calls, store } = recording();
  const res = await store.connectSharePoint("alpine", { read: "links" });
  assert.deepEqual(res.read, { links: [], resumableSetup: null });
  assert.deepEqual(calls, [{
    name: "connect_context_sharepoint",
    args: { businessId: "alpine", read: "links", agent: "Black 4 in Buzz", model: "Manual edit (no AI)", requestedBy: "Pat" },
  }]);
  assert.equal(store.syncSource, undefined);
  assert.equal(store.loadSource, undefined);
});

test("an admin links a SharePoint or Google Drive folder on Black 4's own page in one press; a viewer is told who can", async () => {
  const { calls, store } = recording();
  const opened = [];
  const screen = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: (url) => opened.push(url) },
  );
  const text = await screen.text();
  assert.match(text, /Link a folder/);
  assert.match(text, /Link a SharePoint folder/);
  assert.match(text, /Link a Google Drive folder/);
  for (const gone of [/Where Context lives/, /Move Context/, /Sync now/, /Approve Black 4 in Microsoft/, /Default/, /Kept in/, /Word, Excel/, /Not imported/]) {
    assert.doesNotMatch(text, gone);
  }
  await screen.click("Link a folder");
  await screen.click("Link a Drive folder");
  assert.deepEqual(opened, [
    "https://app.black4.ai/businesses/alpine/context?inbox=sharepoint",
    "https://app.black4.ai/businesses/alpine/context?inbox=google-drive",
  ]);
  assert.deepEqual(calls.map((c) => c.name), ["connect_context_sharepoint"]);

  const viewed = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: viewer, openExternal: () => assert.fail("a viewer opens nothing") },
  );
  const viewerText = await viewed.text();
  assert.match(viewerText, /An administrator links folders.*Ask an administrator of Alpine Bakery/s);
  assert.doesNotMatch(viewerText, /Link a (?:SharePoint|Google Drive) folder/);
  assert.doesNotMatch(viewerText, /Connect SharePoint/);
  assert.equal(calls.length, 1, "a viewer's screen asks Black 4 nothing");
});

test("a saved SharePoint setup waiting on IT shows who can help and continues on Black 4's page", async () => {
  const { store } = recording({
    savedTarget: "https://alpine.sharepoint.com/sites/Operations",
    chosenMethod: "app",
    version: "sp-v9",
    handoff: {
      responsibleRole: "it_sharepoint_admin",
      failedStage: "grant",
      plainHeadline: "Ask IT to grant the Operations site",
      plainExplanation: "SharePoint blocked Black 4 from reading Operations.",
      forwardableMessage: "Please approve Black 4 on the Operations SharePoint site.",
      adminSteps: ["Grant Sites.Selected on Operations."],
    },
  });
  const opened = [], copied = [];
  const screen = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: (url) => opened.push(url), onCopyLink: (text) => copied.push(text) },
  );
  const text = await screen.text();
  assert.match(text, /Ask IT to grant the Operations site/);
  assert.match(text, /Saved folder: https:\/\/alpine\.sharepoint\.com\/sites\/Operations/);
  assert.match(text, /Link a Google Drive folder/);
  await screen.click("Copy message for IT");
  assert.deepEqual(copied, ["Please approve Black 4 on the Operations SharePoint site."]);
  await screen.click("Continue");
  assert.deepEqual(opened, ["https://app.black4.ai/businesses/alpine/context?inbox=sharepoint"]);
});

test("the Context tab never again sends sync_context_source, or connect_context_sharepoint without read", async () => {
  // In the words: nothing under src/ names the retired tool, and every connectSharePoint call says `read`.
  const files = readdirSync(join(root, "src"), { recursive: true }).filter((f) => f.endsWith(".js"));
  const named = files.filter((f) => readFileSync(join(root, "src", f), "utf8").includes("sync_context_source"));
  assert.deepEqual(named, [], "sync_context_source is the old way; the Context tab offers it no more");
  for (const f of files) {
    const text = readFileSync(join(root, "src", f), "utf8");
    for (const [whole, args] of text.matchAll(/connectSharePoint\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
      if (/^businessId, input = \{\}$/.test(args.trim())) continue; // the store's own definition
      assert.match(args, /\bread\s*:/, `${f}: ${whole} must only read what Black 4 saved`);
    }
  }
  // In deed: an admin presses everything the screen draws, and Black 4 hears only reads.
  const { calls, store } = recording();
  const screen = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {}, onCopyLink: () => {} },
  );
  const buttons = (await screen.settle()).filter((n) => n.type === "button" && !n.props.disabled);
  assert.ok(buttons.length >= 2, "the screen draws its link buttons");
  for (const button of buttons) await button.props.onClick({ stopPropagation() {} });
  await screen.settle();
  assert.ok(calls.length >= 1);
  for (const { name, args } of calls) {
    assert.equal(name, "connect_context_sharepoint", `${name} is not a read the Context tab may make`);
    assert.equal(args.read, "links", `connect_context_sharepoint without read: ${JSON.stringify(args)}`);
    for (const old of ["tenantId", "siteUrl", "folderPath"]) assert.equal(args[old], undefined, `${old} belongs to the old way`);
  }
});
