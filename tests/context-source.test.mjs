// The Context tab's Link a folder screen (6d.1).
// Black 4 lets an admin browse and pick ONLY permitted SharePoint and Google Drive folders
// returned by Platform Control right inside Buzz; files are non-selectable, viewers cannot
// link folders, and the retired `sync_context_source` / non-`read` SharePoint flow stays gone.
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

function recording(overrides = {}) {
  const calls = [];
  const state = {
    spLinks: [...(overrides.spLinks ?? [])],
    driveFolders: [...(overrides.driveFolders ?? [])],
    saved: overrides.saved ?? null,
    sites: overrides.sites ?? [{ name: "Operations", url: "https://alpine.sharepoint.com/sites/Operations" }],
    browseItems: overrides.browseItems ?? [
      { name: "Policies", folder: true, url: "https://alpine.sharepoint.com/sites/Operations/Shared%20Documents/Policies" },
      { name: "Budget.xlsx", folder: false },
    ],
    driveAddress: overrides.driveAddress ?? "drive-alpine@black4.ai",
    driveShared: overrides.driveShared ?? [
      { name: "Brand Docs", url: "https://drive.google.com/drive/folders/fld_1", sharedBy: "dana@alpine.example" },
    ],
    driveBrowseItems: overrides.driveBrowseItems ?? [
      { name: "Q1 Guides", url: "https://drive.google.com/drive/folders/fld_1_sub", folder: true },
      { name: "Pricing.pdf", url: "https://drive.google.com/file/d/file_1", folder: false },
    ],
  };
  const call = workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "connect_context_sharepoint") {
        if (args.read === "links") return { step: "folder", read: { links: [...state.spLinks], resumableSetup: state.saved } };
        if (args.read === "sites") return { step: "folder", read: { links: [...state.spLinks], sites: state.sites } };
        if (args.read === "browse") {
          return {
            step: "folder",
            read: {
              links: [...state.spLinks],
              url: args.siteUrl,
              parent: null,
              items: state.browseItems,
            },
          };
        }
        if (args.read === "link") {
          if (args.siteUrl && !state.spLinks.includes(args.siteUrl)) state.spLinks.push(args.siteUrl);
          return { step: "folder", read: { links: [...state.spLinks] } };
        }
        if (args.read === "unlink") {
          state.spLinks = state.spLinks.filter((u) => u !== args.siteUrl);
          return { step: "folder", read: { links: [...state.spLinks] } };
        }
      }
      if (name === "connect_google_drive") {
        if (args.action === "status") return { businessId: "alpine", available: true, address: state.driveAddress, folders: [...state.driveFolders], teams: [] };
        if (args.action === "shared") return { businessId: "alpine", available: true, address: state.driveAddress, folders: [...state.driveFolders], teams: [], shared: state.driveShared };
        if (args.action === "browse") {
          return {
            businessId: "alpine",
            available: true,
            address: state.driveAddress,
            folders: [...state.driveFolders],
            teams: [],
            place: {
              url: args.url,
              name: "Brand Docs",
              path: [{ name: "Brand Docs", url: args.url }],
              items: state.driveBrowseItems,
            },
          };
        }
        if (args.action === "use") {
          state.driveFolders.push({ url: args.url, name: "Q1 Guides", audience: "managers", teams: [] });
          return { businessId: "alpine", available: true, address: state.driveAddress, folders: [...state.driveFolders], teams: [] };
        }
        if (args.action === "remove") {
          state.driveFolders = state.driveFolders.filter((f) => f.url !== args.url);
          return { businessId: "alpine", available: true, address: state.driveAddress, folders: [...state.driveFolders], teams: [] };
        }
      }
      return {};
    },
  );
  return { calls, store: contextStore(call) };
}

test("contextSourcePermissions: staff and business admins may link a folder, everyone else only looks", () => {
  assert.deepEqual(contextSourcePermissions({ kind: "staff" }, "alpine"), admin);
  assert.deepEqual(contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", admin: true, permissions: [] }] }, "alpine"), admin);
  assert.deepEqual(contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", permissions: ["business:manage"] }] }, "alpine"), admin);
  assert.deepEqual(contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", permissions: ["context:edit"] }] }, "alpine"), viewer);
  assert.deepEqual(contextSourcePermissions({ kind: "customer", businesses: [{ businessId: "alpine", permissions: ["business:view"] }] }, "alpine"), viewer);
});

test("6d.1: admin picks only permitted SharePoint folders in Buzz; files stay non-selectable", async () => {
  const { calls, store } = recording();
  const screen = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  const initial = await screen.text();
  assert.match(initial, /Pick a SharePoint folder/);
  assert.match(initial, /Pick a Google Drive folder/);

  // Open SharePoint picker -> lists permitted sites
  await screen.click("Pick a folder");
  const sitesText = await screen.text();
  assert.match(sitesText, /Operations/);
  assert.equal(calls.some((c) => c.name === "connect_context_sharepoint" && c.args.read === "sites"), true);

  // Open permitted site -> lists permitted folders (linkable) and files (non-selectable)
  await screen.click("Open");
  const browseText = await screen.text();
  assert.match(browseText, /Policies/);
  assert.match(browseText, /Permitted folder/);
  assert.match(browseText, /Budget\.xlsx/);
  assert.match(browseText, /File \(not selectable\)/);

  // Link the permitted Policies folder
  await screen.click("Link folder");
  const linkedText = await screen.text();
  assert.match(linkedText, /Linked Policies/);
  assert.equal(
    calls.some((c) => c.name === "connect_context_sharepoint" && c.args.read === "link" && c.args.siteUrl.endsWith("/Policies")),
    true,
  );
});

test("6d.1: admin picks only permitted Google Drive folders in Buzz; viewers make zero calls", async () => {
  const { calls, store } = recording();
  const screen = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await screen.click("Pick a Drive folder");
  const sharedText = await screen.text();
  assert.match(sharedText, /drive-alpine@black4\.ai/);
  assert.match(sharedText, /Brand Docs/);

  // Open Brand Docs -> subfolder Q1 Guides is selectable, Pricing.pdf is non-selectable
  await screen.click("Open");
  const subText = await screen.text();
  assert.match(subText, /Q1 Guides/);
  assert.match(subText, /Pricing\.pdf/);
  assert.match(subText, /File \(not selectable\)/);

  await screen.click("Link folder");
  const linkedText = await screen.text();
  assert.match(linkedText, /Linked Q1 Guides/);
  assert.equal(
    calls.some((c) => c.name === "connect_google_drive" && c.args.action === "use" && c.args.url === "https://drive.google.com/drive/folders/fld_1_sub"),
    true,
  );

  // Viewer cannot pick or link folders and triggers zero calls
  const viewerCallsBefore = calls.length;
  const viewed = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: viewer, openExternal: () => assert.fail("a viewer opens nothing") },
  );
  const viewerText = await viewed.text();
  assert.match(viewerText, /An administrator links folders.*Ask an administrator of Alpine Bakery/s);
  assert.doesNotMatch(viewerText, /Pick a (?:SharePoint|Google Drive) folder/);
  assert.equal(calls.length, viewerCallsBefore, "a viewer's screen asks Black 4 nothing");
});

test("a saved SharePoint setup waiting on IT still shows who can help and continues on Black 4's page", async () => {
  const { store } = recording({
    saved: {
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
  await screen.click("Copy message for IT");
  assert.deepEqual(copied, ["Please approve Black 4 on the Operations SharePoint site."]);
  await screen.click("Continue");
  assert.deepEqual(opened, ["https://app.black4.ai/businesses/alpine/context?inbox=sharepoint"]);
});

test("the Context tab never again sends sync_context_source, or connect_context_sharepoint without read", () => {
  const files = readdirSync(join(root, "src"), { recursive: true }).filter((f) => f.endsWith(".js"));
  const named = files.filter((f) => readFileSync(join(root, "src", f), "utf8").includes("sync_context_source"));
  assert.deepEqual(named, [], "sync_context_source is the old way; the Context tab offers it no more");
  for (const f of files) {
    const text = readFileSync(join(root, "src", f), "utf8");
    for (const [whole, args] of text.matchAll(/connectSharePoint\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)) {
      if (/^businessId, input = \{\}$/.test(args.trim())) continue;
      assert.match(args, /\bread\s*:/, `${f}: ${whole} must always pass read:`);
    }
  }
});
