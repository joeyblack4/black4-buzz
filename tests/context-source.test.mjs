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
            drive: "browseDrive" in overrides ? overrides.browseDrive : { id: "lib-1", name: "Documents" },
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

test("6d.1: SharePoint grant refusal never reports Linked, and multi-library site hides Link this folder for the site", async () => {
  const site = "https://alpine.sharepoint.com/sites/Operations";
  // 1. Grant refusal on link
  const grantStore = contextStore(workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      if (name !== "connect_context_sharepoint") return {};
      if (args.read === "links") return { step: "folder", read: { links: [] } };
      if (args.read === "sites") return { step: "folder", read: { links: [], sites: [{ name: "Operations", url: site }] } };
      if (args.read === "browse") {
        return {
          step: "folder",
          drive: { id: "lib", name: "Documents" },
          read: { links: [], url: `${site}/Documents`, items: [{ name: "Policies", folder: true, url: `${site}/Documents/Policies` }] },
        };
      }
      if (args.read === "link") {
        return {
          step: "grant",
          consentUrl: "https://login.microsoftonline.com/common/adminconsent",
          read: { links: [], url: site, via: "app" },
          next: "Microsoft has not let Black 4 into this site yet (403). The folder was not linked.",
        };
      }
      return {};
    },
  ));
  const grantScreen = drawn(
    (react) => contextSourceScreens(react, grantStore).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await grantScreen.text();
  await grantScreen.click("Pick a folder");
  await grantScreen.click("Open");
  await grantScreen.click("Link folder");
  const grantText = await grantScreen.text();
  assert.doesNotMatch(grantText, /Linked Policies/);
  assert.match(grantText, /The folder was not linked\./);
  assert.match(grantText, /Microsoft approval needed/);

  // 2. Multi-library site (drive: null) must not offer "Link this folder" for the site itself
  const multiStore = contextStore(workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      if (name !== "connect_context_sharepoint") return {};
      if (args.read === "links") return { step: "folder", read: { links: [] } };
      if (args.read === "sites") return { step: "folder", read: { links: [], sites: [{ name: "Operations", url: site }] } };
      if (args.read === "browse") {
        if (args.siteUrl === site) {
          return {
            step: "folder",
            drive: null,
            read: { links: [], url: site, items: [{ name: "Docs", folder: true, url: `${site}/Docs` }, { name: "Other", folder: true, url: `${site}/Other` }] },
          };
        }
        return {
          step: "folder",
          drive: { id: "lib-docs", name: "Docs" },
          read: { links: [], url: `${site}/Docs`, parent: site, items: [{ name: "Policies", folder: true, url: `${site}/Docs/Policies` }] },
        };
      }
      return {};
    },
  ));
  const multiScreen = drawn(
    (react) => contextSourceScreens(react, multiStore).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await multiScreen.text();
  await multiScreen.click("Pick a folder");
  await multiScreen.click("Open");
  const siteLibsText = await multiScreen.text();
  assert.match(siteLibsText, /Choose a library in Operations/);
  assert.doesNotMatch(siteLibsText, /Link this folder/);
  // Opening a library enables "Link this folder"
  await multiScreen.click("Open");
  const insideLibText = await multiScreen.text();
  assert.match(insideLibText, /Link this folder/);
});

test("6d.1: Drive offers Get address when enabled without address, and surfaces listing errors with retry", async () => {
  // 1. Enabled business without an address -> offers Get address, never says "not enabled"
  const addrCalls = [];
  let addrCreated = null;
  const noAddrStore = contextStore(workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      if (name !== "connect_google_drive") return {};
      addrCalls.push(args.action);
      if (args.action === "status") return { businessId: "alpine", available: true, address: addrCreated, folders: [], teams: [], next: "Get this business's address first." };
      if (args.action === "address") {
        addrCreated = "drive-alpine@black4.ai";
        return { businessId: "alpine", available: true, address: addrCreated, folders: [], teams: [], next: "In Google Drive, share the folder with this address as Viewer." };
      }
      if (args.action === "shared") return { businessId: "alpine", available: true, address: addrCreated, folders: [], teams: [], shared: [] };
      return {};
    },
  ));
  const noAddrScreen = drawn(
    (react) => contextSourceScreens(react, noAddrStore).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await noAddrScreen.text();
  await noAddrScreen.click("Pick a Drive folder");
  const noAddrText = await noAddrScreen.text();
  assert.doesNotMatch(noAddrText, /not enabled/i);
  assert.match(noAddrText, /Get address/);
  assert.deepEqual(addrCalls, ["status"], "does not call shared before an address exists");
  await noAddrScreen.click("Get address");
  const afterAddrText = await noAddrScreen.text();
  assert.match(afterAddrText, /drive-alpine@black4\.ai/);
  assert.equal(addrCalls.includes("address"), true);

  // 2. Drive shared listing error -> surfaced with Try again, never swallowed as empty list
  let failOnce = true;
  const errStore = contextStore(workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      if (name !== "connect_google_drive") return {};
      if (args.action === "status") return { businessId: "alpine", available: true, address: "drive-alpine@black4.ai", folders: [], teams: [] };
      if (args.action === "shared") {
        if (failOnce) {
          failOnce = false;
          throw new Error("Google couldn't answer just now. Try again.");
        }
        return { businessId: "alpine", available: true, address: "drive-alpine@black4.ai", folders: [], teams: [], shared: [{ name: "Ops Folder", url: "https://drive.google.com/drive/folders/ops1" }] };
      }
      return {};
    },
  ));
  const errScreen = drawn(
    (react) => contextSourceScreens(react, errStore).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await errScreen.text();
  await errScreen.click("Pick a Drive folder");
  const errText = await errScreen.text();
  assert.match(errText, /Google couldn't answer just now/);
  assert.doesNotMatch(errText, /No shared Drive folders yet/);
  await errScreen.click("Retry");
  const retryText = await errScreen.text();
  assert.match(retryText, /Ops Folder/);
});

test("6d.1: SharePoint and Drive never announce Linked when the refreshed list omits the exact folder (case-sensitive Drive ID)", async () => {
  const site = "https://alpine.sharepoint.com/sites/Operations";
  const spUrl = `${site}/Documents/Policies`;
  const spStore = contextStore(workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      if (name !== "connect_context_sharepoint") return {};
      if (args.read === "links") return { step: "folder", read: { links: [] } };
      if (args.read === "sites") return { step: "folder", read: { links: [], sites: [{ name: "Operations", url: site }] } };
      if (args.read === "browse") {
        return {
          step: "folder",
          drive: { id: "lib", name: "Documents" },
          read: { links: [], url: `${site}/Documents`, items: [{ name: "Policies", folder: true }] },
        };
      }
      if (args.read === "link") {
        return { step: "folder", read: { links: [spUrl] }, next: "Folder linked. Black 4 read a file." };
      }
      return {};
    },
  ));
  const spScreen = drawn(
    (react) => contextSourceScreens(react, spStore).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await spScreen.text();
  await spScreen.click("Pick a folder");
  await spScreen.click("Open");
  await spScreen.click("Link folder");
  const spText = await spScreen.text();
  assert.doesNotMatch(spText, /Linked Policies\.|Folder linked\./i);
  assert.match(spText, /Could not confirm Policies was linked/i);

  // Drive: returning a different-case ID (aa1234567890 instead of Aa1234567890) or empty folders must not confirm success
  const driveUrl = "https://drive.google.com/drive/folders/Aa1234567890";
  const wrongCaseUrl = "https://drive.google.com/drive/folders/aa1234567890";
  const driveStore = contextStore(workspaceCall(
    { valid: () => true },
    { current: business, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      if (name !== "connect_google_drive") return {};
      const base = { businessId: "alpine", available: true, address: "drive-alpine@black4.ai", teams: [], folders: [] };
      if (args.action === "status") return base;
      if (args.action === "shared") return { ...base, shared: [{ url: driveUrl, name: "Policies" }] };
      if (args.action === "use") {
        return {
          ...base,
          folders: [{ url: wrongCaseUrl, name: "Other", audience: "managers", teams: [] }],
          next: "Black 4 can use this folder.",
        };
      }
      return {};
    },
  ));
  const driveScreen = drawn(
    (react) => contextSourceScreens(react, driveStore).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: admin, openExternal: () => {} },
  );
  await driveScreen.text();
  await driveScreen.click("Pick a Drive folder");
  await driveScreen.click("Link folder");
  const driveText = await driveScreen.text();
  assert.doesNotMatch(driveText, /Linked Policies\.|Black 4 can use this folder\./i);
  assert.match(driveText, /Could not confirm Policies was linked/i);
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

function linkedScreen(provider, onSave, permissions = admin, teams = [{ id: "ops", name: "Operations" }, { id: "sales", name: "Sales" }]) {
  const drive = provider === "Drive";
  const url = drive ? "https://drive.google.com/drive/folders/AbC" : "https://alpine.sharepoint.com/sites/Office/Docs/Shipping";
  const calls = [];
  const call = workspaceCall({ valid: () => true }, { current: business, staff: false, account: { name: "Pat" } }, async (name, args) => {
    const saving = args.action === "share" || args.read === "share";
    if (saving) calls.push({ name, args });
    if (drive && name === "connect_context_sharepoint") return { read: { links: [] } };
    const share = saving ? onSave(args.teams) : { audience: "managers", teams: [] };
    const folders = share ? [{ name: "Shipping", url, ...share }] : [];
    return drive
      ? { businessId: "alpine", available: true, address: "folders@alpine.example", shared: [], folders, teams }
      : { step: "folder", read: { links: [url], shares: folders, teams } };
  });
  const store = contextStore(call);
  const screen = drawn((react) => contextSourceScreens(react, store).ContextSourceView, { businessId: "alpine", permissions });
  return { screen, calls, url };
}

for (const provider of ["SharePoint", "Drive"]) {
  test(provider + " visibility saves one scoped change and shows the audience returned by the server", async () => {
    const { screen, calls, url } = linkedScreen(provider, (ids) => ({
      audience: !ids.length ? "managers" : ids.includes("*") ? "everyone" : "teams",
      teams: ids.length === 2 ? ["sales"] : [],
    }));
    if (provider === "Drive") await screen.click("Pick a Drive folder");
    assert.match(await screen.text(), /Visible to managers only/);
    await screen.click("Visibility");
    assert.match(await screen.text(), /Who can see this folder\?/);
    await screen.pick("Teams");
    const save = (await screen.settle()).find(n => n.type === "button" && n.props["aria-label"] === "Save visibility");
    assert.ok(save?.props.disabled, "empty selection cannot silently become managers only");
    await screen.click("Operations");
    await screen.click("Sales");
    assert.equal(calls.length, 0);
    await screen.click("Save");
    assert.match(await screen.text(), /Visible to Sales/);
    assert.doesNotMatch(await screen.text(), /Operations|team\(s\)|Who can see/);
    for (const [pick, visible] of [["Everyone", /Visible to everyone/], ["Only managers", /Visible to managers only/]]) {
      await screen.click("Visibility");
      await screen.pick(pick);
      await screen.click("Save");
      assert.match(await screen.text(), visible);
    }
    const attribution = { agent: "Black 4 in Buzz", model: "Manual edit (no AI)", requestedBy: "Pat" };
    assert.deepEqual(calls, [["ops", "sales"], ["*"], []].map(teams => provider === "Drive"
      ? { name: "connect_google_drive", args: { ...attribution, businessId: "alpine", action: "share", url, teams } }
      : { name: "connect_context_sharepoint", args: { ...attribution, businessId: "alpine", read: "share", siteUrl: url, teams } }));
  });
}

test("folder visibility keeps the saved line on refusal or missing confirmation and allows cancellation", async () => {
  let attempt = 0;
  const { screen, calls } = linkedScreen("SharePoint", () => {
    if (!attempt++) throw new Error("No longer a manager");
    return null;
  });
  await screen.click("Visibility");
  await screen.pick("Everyone");
  await screen.click("Save");
  assert.match(await screen.text(), /No longer a manager/);
  await screen.click("Save");
  assert.match(await screen.text(), /Could not confirm/);
  await screen.click("Cancel");
  assert.match(await screen.text(), /Visible to managers only/);
  assert.doesNotMatch(await screen.text(), /Visible to everyone|Who can see/);
  assert.equal(calls.length, 2);
  const other = linkedScreen("SharePoint", assert.fail, viewer);
  assert.doesNotMatch(await other.screen.text(), /Visibility|Who can see|Shipping/);
});
