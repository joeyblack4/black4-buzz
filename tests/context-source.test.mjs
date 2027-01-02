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
  assert.match(initial, /Connect a SharePoint folder/);
  assert.match(initial, /Connect a Google Drive folder/);
  assert.doesNotMatch(initial, /Link a folder|Linked SharePoint|Unlink/i);

  // Open SharePoint picker -> lists permitted sites
  await screen.click("Choose a folder");
  const sitesText = await screen.text();
  assert.match(sitesText, /Operations/);
  assert.equal(calls.some((c) => c.name === "connect_context_sharepoint" && c.args.read === "sites"), true);

  // Open permitted site -> lists permitted folders (connectable) and files (non-selectable)
  await screen.click("Open");
  const browseText = await screen.text();
  assert.match(browseText, /Policies/);
  assert.match(browseText, /Permitted folder/);
  assert.match(browseText, /Budget\.xlsx/);
  assert.match(browseText, /File \(not selectable\)/);

  // Connect the permitted Policies folder
  await screen.click("Connect folder");
  const connectedText = await screen.text();
  assert.match(connectedText, /Connected Policies/);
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
  await screen.click("Choose a Drive folder");
  const sharedText = await screen.text();
  assert.match(sharedText, /drive-alpine@black4\.ai/);
  assert.match(sharedText, /Brand Docs/);

  // Open Brand Docs -> subfolder Q1 Guides is selectable, Pricing.pdf is non-selectable
  await screen.click("Open");
  const subText = await screen.text();
  assert.match(subText, /Q1 Guides/);
  assert.match(subText, /Pricing\.pdf/);
  assert.match(subText, /File \(not selectable\)/);

  await screen.click("Connect folder");
  const connectedText = await screen.text();
  assert.match(connectedText, /Connected Q1 Guides/);
  assert.equal(
    calls.some((c) => c.name === "connect_google_drive" && c.args.action === "use" && c.args.url === "https://drive.google.com/drive/folders/fld_1_sub"),
    true,
  );

  // Viewer cannot choose or connect folders and triggers zero calls
  const viewerCallsBefore = calls.length;
  const viewed = drawn(
    (react) => contextSourceScreens(react, store).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", permissions: viewer, openExternal: () => assert.fail("a viewer opens nothing") },
  );
  const viewerText = await viewed.text();
  assert.match(viewerText, /An administrator connects folders.*Ask an administrator of Alpine Bakery/s);
  assert.doesNotMatch(viewerText, /Connect a (?:SharePoint|Google Drive) folder/);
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
  await grantScreen.click("Choose a folder");
  await grantScreen.click("Open");
  await grantScreen.click("Connect folder");
  const grantText = await grantScreen.text();
  assert.doesNotMatch(grantText, /Connected Policies/);
  assert.match(grantText, /The folder was not linked\./);
  assert.match(grantText, /Microsoft approval needed/);

  // 2. Multi-library site (drive: null) must not offer "Connect this folder" for the site itself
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
  await multiScreen.click("Choose a folder");
  await multiScreen.click("Open");
  const siteLibsText = await multiScreen.text();
  assert.match(siteLibsText, /Choose a library in Operations/);
  assert.doesNotMatch(siteLibsText, /Connect this folder/);
  // Opening a library enables "Connect this folder"
  await multiScreen.click("Open");
  const insideLibText = await multiScreen.text();
  assert.match(insideLibText, /Connect this folder/);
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
  await noAddrScreen.click("Choose a Drive folder");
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
  await errScreen.click("Choose a Drive folder");
  const errText = await errScreen.text();
  assert.match(errText, /Google couldn't answer just now/);
  assert.doesNotMatch(errText, /No shared Drive folders yet/);
  await errScreen.click("Retry");
  const retryText = await errScreen.text();
  assert.match(retryText, /Ops Folder/);
});

test("6d.1: SharePoint and Drive never announce Connected when the refreshed list omits the exact folder (case-sensitive Drive ID)", async () => {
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
  await spScreen.click("Choose a folder");
  await spScreen.click("Open");
  await spScreen.click("Connect folder");
  const spText = await spScreen.text();
  assert.doesNotMatch(spText, /Connected Policies\.|Folder linked\./i);
  assert.match(spText, /Could not confirm Policies was connected/i);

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
  await driveScreen.click("Choose a Drive folder");
  await driveScreen.click("Connect folder");
  const driveText = await driveScreen.text();
  assert.doesNotMatch(driveText, /Connected Policies\.|Black 4 can use this folder\./i);
  assert.match(driveText, /Could not confirm Policies was connected/i);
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
    if (provider === "Drive") await screen.click("Choose a Drive folder");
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

test("8h: SharePoint Way 1 signs in right in the panel, offers IT approval note, connects a folder, and sets visibility in one flow", async () => {
  const site = "https://alpine.sharepoint.com/sites/Operations";
  const folderUrl = `${site}/Documents/Policies`;
  const approvalUrl = "https://login.microsoftonline.com/organizations/v2.0/adminconsent?client_id=11111111-2222-4333-8444-555555555555&state=signin.alpine";
  const connectLink = "https://connect.nango.dev/session-sp-1";
  const calls = [];
  const opened = [];
  const copied = [];
  let signedInAccount = null;
  let finalizeAttempts = 0;
  let links = [];
  let shares = [];
  const teams = [{ id: "ops", name: "Operations" }, { id: "sales", name: "Sales" }];

  const call = workspaceCall({ valid: () => true }, { current: business, staff: false, account: { name: "Pat" } }, async (name, args) => {
    calls.push({ name, args });
    if (name === "start_connection") {
      assert.equal(args.catalogId, "catalog-microsoft-sharepoint");
      return { externalConnectionId: "ext-sp-1", connectLink, expiresAt: new Date(Date.now() + 600_000).toISOString() };
    }
    if (name === "finalize_connection") {
      assert.equal(args.catalogId, "catalog-microsoft-sharepoint");
      assert.equal(args.externalConnectionId, "ext-sp-1");
      finalizeAttempts++;
      if (finalizeAttempts === 1) {
        const pending = new Error("Finish the Microsoft sign-in in the other tab.");
        pending.serverCode = "connect_session_pending";
        throw pending;
      }
      signedInAccount = "alex@alpine.example";
      return { connection: { id: "conn-sp-1", businessId: "alpine", status: "active" } };
    }
    if (name === "connect_context_sharepoint") {
      const access = { ...(signedInAccount ? { account: signedInAccount, failing: false } : {}), app: false, approvalUrl };
      if (args.read === "links") return { step: "folder", read: { links: [...links], shares: [...shares], teams, access } };
      if (args.read === "sites") return { step: "folder", read: { links: [...links], sites: [{ name: "Operations", url: site }] } };
      if (args.read === "browse") {
        return {
          step: "folder",
          drive: { id: "lib-1", name: "Documents" },
          read: { links: [...links], url: `${site}/Documents`, parent: site, items: [{ name: "Policies", folder: true, url: folderUrl }] },
        };
      }
      if (args.read === "link") {
        assert.equal(args.via, "signin");
        links = [args.siteUrl];
        shares = [{ url: args.siteUrl, audience: "managers", teams: [] }];
        return { step: "folder", read: { links: [...links], shares: [...shares], teams } };
      }
      if (args.read === "share") {
        shares = [{ url: args.siteUrl, audience: args.teams.includes("*") ? "everyone" : "managers", teams: [] }];
        return { step: "folder", read: { links: [...links], shares: [...shares], teams } };
      }
    }
    return {};
  });

  const store = contextStore(call);
  const screen = drawn(
    (react) => contextSourceScreens(react, store, { pollMs: 10 }).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", initialSource: "sharepoint", permissions: admin, openExternal: (url) => opened.push(url), onCopyLink: (text) => copied.push(text) },
  );

  // 1. Lands directly on SharePoint sign-in with IT approval folded to one quiet line without calling read:"sites" while signed out
  const initialText = await screen.text();
  assert.match(initialText, /Connect a folder/);
  assert.match(initialText, /Sign in with Microsoft/);
  assert.match(initialText, /Microsoft asks for IT approval\?/);
  assert.doesNotMatch(initialText, /If Microsoft asks for IT approval|Copy message for IT|Open approval link/);
  assert.doesNotMatch(initialText, /Link a folder|Linked SharePoint|Unlink|site approval/i);
  assert.equal(calls.some((c) => c.name === "connect_context_sharepoint" && c.args.read === "sites"), false);

  // 2. Opening the quiet disclosure reveals the IT approval box (outline button, exact copied text) and Open approval link
  await screen.expand("Microsoft asks for IT approval?");
  const expandedText = await screen.text();
  assert.match(expandedText, /If Microsoft asks for IT approval/);
  assert.match(expandedText, /Need admin approval/);
  assert.doesNotMatch(expandedText, /or an AADSTS error/i);
  const wordsOf = (n) => (Array.isArray(n) ? n.map(wordsOf).join("") : n && typeof n === "object" ? wordsOf(n.props?.children) : n == null || typeof n === "boolean" ? "" : String(n));
  const copyItButton = (await screen.settle()).find((n) => n.type === "button" && wordsOf(n) === "Copy message for IT");
  assert.ok(copyItButton, "Copy message for IT button is rendered once opened");
  assert.equal(copyItButton.props["data-variant"], "outline", "Copy message for IT stays outline, never a second black button");
  await screen.click("Copy message for IT");
  assert.equal(copied.length, 1);
  assert.match(copied[0], /Alpine Bakery/);
  assert.match(copied[0], /Files\.Read\.All/);
  assert.match(copied[0], /Sites\.Read\.All/);
  assert.match(copied[0], /what the signed-in account can already read/i);
  assert.match(copied[0], /limits agent reads to the specific SharePoint folders we connect/i);
  assert.match(copied[0], /Global Administrator or Cloud Application Administrator/);
  assert.ok(copied[0].includes(approvalUrl));
  await screen.click("Open approval link");
  assert.deepEqual(opened, [approvalUrl]);

  // 3. Sign in with Microsoft -> opens Nango link, polls past connect_session_pending, loads sites automatically
  await screen.click("Sign in");
  await screen.settle();
  assert.deepEqual(opened, [approvalUrl, connectLink]);
  await new Promise((r) => setTimeout(r, 60));
  const afterSignIn = await screen.text();
  assert.match(afterSignIn, /Signed in as alex@alpine\.example/);
  assert.match(afterSignIn, /Operations/);
  assert.ok(finalizeAttempts >= 2);

  // 4. Open site -> connect folder -> immediately set visibility to Everyone in the same panel
  await screen.click("Open");
  await screen.click("Connect folder");
  const afterConnect = await screen.text();
  assert.match(afterConnect, /Connected Policies/);
  assert.match(afterConnect, /Connected SharePoint folders/);
  assert.match(afterConnect, /Visible to managers only/);

  await screen.click("Visibility");
  await screen.pick("Everyone");
  await screen.click("Save");
  const afterShare = await screen.text();
  assert.match(afterShare, /Visible to everyone/);
});

test("8h: SharePoint disconnect, failing sign-in, cancel polling, and paste-address browse work cleanly in one panel", async () => {
  const site = "https://alpine.sharepoint.com/sites/Finance";
  const folderUrl = `${site}/Documents/Invoices`;
  const calls = [];
  let connected = true;
  let failing = false;
  let finalizeCount = 0;

  const call = workspaceCall({ valid: () => true }, { current: business, staff: false, account: { name: "Pat" } }, async (name, args) => {
    calls.push({ name, args });
    if (name === "get_business_connections") {
      return { connections: connected ? [{ id: "conn-sp-9", catalogId: "catalog-microsoft-sharepoint", connectorName: "microsoft-sharepoint", status: failing ? "warning" : "active" }] : [] };
    }
    if (name === "disable_connection") {
      assert.equal(args.connectionId, "conn-sp-9");
      connected = false;
      return { ok: true };
    }
    if (name === "start_connection") {
      return { externalConnectionId: "ext-cancel", connectLink: "https://connect.nango.dev/cancel", expiresAt: new Date(Date.now() + 600_000).toISOString() };
    }
    if (name === "finalize_connection") {
      finalizeCount++;
      const err = new Error("Waiting");
      err.serverCode = "connect_session_pending";
      throw err;
    }
    if (name === "connect_context_sharepoint") {
      const access = { ...(connected ? { account: "alex@alpine.example", failing } : {}), app: false, approvalUrl: "https://login.microsoftonline.com/organizations/v2.0/adminconsent?client_id=11111111-2222-4333-8444-555555555555" };
      if (args.read === "links") return { step: "folder", read: { links: [], shares: [], teams: [], access } };
      if (args.read === "sites") return { step: "folder", read: { links: [], sites: [] } };
      if (args.read === "browse") {
        return { step: "folder", drive: { id: "lib-f", name: "Documents" }, read: { links: [], url: folderUrl, parent: site, items: [] } };
      }
    }
    return {};
  });

  const store = contextStore(call);
  const screen = drawn(
    (react) => contextSourceScreens(react, store, { pollMs: 20 }).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", initialSource: "sharepoint", permissions: admin, openExternal: () => {} },
  );

  // Paste address opens folder directly even when site search returned empty
  const text = await screen.text();
  assert.match(text, /Signed in as alex@alpine\.example/);
  assert.match(text, /No SharePoint sites listed yet/);
  await screen.type("Or paste a SharePoint folder address", folderUrl);
  await screen.click("Open address");
  assert.match(await screen.text(), /Browsing Invoices/);
  assert.equal(calls.some((c) => c.name === "connect_context_sharepoint" && c.args.read === "browse" && c.args.siteUrl === folderUrl), true);

  // Disconnect sign-in requires confirmation with Tools' impact warning before calling disable_connection
  await screen.click("Disconnect sign-in");
  const confirmText = await screen.text();
  assert.match(confirmText, /Disconnect alex@alpine\.example\?/);
  assert.match(confirmText, /Folders connected with this Microsoft sign-in stop working/);
  assert.equal(calls.some((c) => c.name === "disable_connection"), false, "one press never disables without confirmation");
  await screen.click("Keep it");
  assert.doesNotMatch(await screen.text(), /Disconnect alex@alpine\.example\?/);
  assert.equal(calls.some((c) => c.name === "disable_connection"), false);

  await screen.click("Disconnect sign-in");
  await screen.click("Confirm disconnect");
  const afterDisconnect = await screen.text();
  assert.match(afterDisconnect, /Disconnected Microsoft sign-in\./);
  assert.match(afterDisconnect, /Sign in with Microsoft/);
  assert.equal(calls.some((c) => c.name === "disable_connection" && c.args.connectionId === "conn-sp-9"), true);

  // Cancel stops pending sign-in polling
  await screen.click("Sign in");
  assert.match(await screen.text(), /Finish signing in to SharePoint/);
  await screen.click("Cancel");
  const countAfterCancel = finalizeCount;
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(finalizeCount, countAfterCancel);
});

test("8h: account switch clears previous browse state, drops late responses, and rejects unconfirmed sign-in or disconnect", async () => {
  const oldSite = "https://alpine.sharepoint.com/sites/Old";
  const newSite = "https://alpine.sharepoint.com/sites/New";
  let currentAccount = "first@alpine.example";
  let connectionsList = [{
    id: "conn-sp-1",
    catalogId: "catalog-microsoft-sharepoint",
    connectorName: "microsoft-sharepoint",
    connectedAccountLabel: "first@alpine.example",
    status: "active",
    connectionView: {
      version: 1,
      slot: "business",
      standing: "ready",
      disconnectEffects: {
        stopsDependencies: ["Weekly SharePoint digest"],
        retainsProviderGrant: true,
        widensInheritedAccess: true,
        wideningDetail: { parentLabel: "Business Microsoft app", parentAudience: "All admins" },
        explanation: { reason: "Read-only SharePoint folders depend on this sign-in.", nextStep: "Sign in again to restore them." },
      },
    },
  }];
  let resolveLateBrowse;
  let browseCalls = 0;
  let nextAccountOnFinalize = "second@alpine.example";

  const call = workspaceCall({ valid: () => true }, { current: business, staff: false, account: { name: "Pat" } }, async (name, args) => {
    if (name === "get_business_connections") return { connections: connectionsList };
    if (name === "disable_connection") return { ok: true };
    if (name === "start_connection") {
      return { externalConnectionId: "ext-sw", connectLink: "https://connect.nango.dev/sw", expiresAt: new Date(Date.now() + 600_000).toISOString() };
    }
    if (name === "finalize_connection") {
      currentAccount = nextAccountOnFinalize;
      return { connection: { id: "conn-sp-2", businessId: "alpine", status: "active" } };
    }
    if (name === "connect_context_sharepoint") {
      const access = { ...(currentAccount ? { account: currentAccount, failing: false } : {}), app: false };
      if (args.read === "links") return { step: "folder", read: { links: [], shares: [], teams: [], access } };
      if (args.read === "sites") {
        return {
          step: "folder",
          read: {
            links: [],
            sites: currentAccount === "first@alpine.example"
              ? [{ name: "Old", url: oldSite }]
              : [{ name: "New", url: newSite }],
          },
        };
      }
      if (args.read === "browse") {
        browseCalls++;
        if (browseCalls === 2) {
          return new Promise((resolve) => { resolveLateBrowse = resolve; });
        }
        return {
          step: "folder",
          drive: { id: "lib-old", name: "Documents" },
          read: { links: [], url: `${oldSite}/Documents`, parent: oldSite, items: [{ name: "Previous list", folder: true, url: `${oldSite}/Documents/Previous` }] },
        };
      }
    }
    return {};
  });

  const store = contextStore(call);
  const screen = drawn(
    (react) => contextSourceScreens(react, store, { pollMs: 10 }).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", initialSource: "sharepoint", permissions: admin, openExternal: () => {} },
  );

  // 1. Open Old site folder, then start a late browse on a subfolder and switch account before it resolves
  assert.match(await screen.text(), /Signed in as first@alpine\.example/);
  await screen.click("Open");
  assert.match(await screen.text(), /Previous list/);

  // Trigger tools disconnect guard warning and verify missing connection refuses to claim Disconnected
  await screen.click("Disconnect sign-in");
  const guardText = await screen.text();
  assert.match(guardText, /Stops: Weekly SharePoint digest\./);
  assert.match(guardText, /provider's own app permission stays active/);
  assert.match(guardText, /Warning: disconnecting this may widen inherited access via Business Microsoft app/);
  await screen.click("Keep it");

  // Missing connection -> error, never "Disconnected Microsoft sign-in."
  connectionsList = [];
  await screen.click("Disconnect sign-in");
  const missingConnText = await screen.text();
  assert.match(missingConnText, /couldn't find an active Microsoft sign-in/i);
  assert.doesNotMatch(missingConnText, /Disconnected Microsoft sign-in\./);

  // Start late browse, then switch account -> old browse cleared & late response ignored
  const lateClick = screen.click("Open");
  await new Promise((r) => setTimeout(r, 5));
  await screen.click("Switch account");
  await screen.settle();
  await new Promise((r) => setTimeout(r, 40));
  resolveLateBrowse?.({
    step: "folder",
    drive: { id: "lib-old", name: "Documents" },
    read: { links: [], url: `${oldSite}/Documents/Previous`, parent: `${oldSite}/Documents`, items: [{ name: "Stale folder", folder: true }] },
  });
  await lateClick.catch(() => {});
  const switchedText = await screen.text();
  assert.match(switchedText, /Signed in as second@alpine\.example/);
  assert.match(switchedText, /New/);
  assert.doesNotMatch(switchedText, /Previous list|Stale folder|Browsing Old/);

  // 2. Switch account where refresh returns no account -> never announces Signed in
  nextAccountOnFinalize = null;
  await screen.click("Switch account");
  await screen.settle();
  await new Promise((r) => setTimeout(r, 40));
  const unconfirmedText = await screen.text();
  assert.match(unconfirmedText, /Could not confirm your Microsoft sign-in/);
  assert.doesNotMatch(unconfirmedText, /Signed in as|Signed in to SharePoint/);

  // 3. links returns an account, then sites returns sign_in_required -> never shows "Signed in as..." beside "Sign in with Microsoft"
  let sitesRequireSignIn = false;
  const raceCall = workspaceCall({ valid: () => true }, { current: business, staff: false, account: { name: "Pat" } }, async (name, args) => {
    if (name === "start_connection") {
      return { externalConnectionId: "ext-race", connectLink: "https://connect.nango.dev/race", expiresAt: new Date(Date.now() + 600_000).toISOString() };
    }
    if (name === "finalize_connection") {
      sitesRequireSignIn = true;
      return { connection: { id: "conn-sp-race", businessId: "alpine", status: "active" } };
    }
    if (name === "connect_context_sharepoint") {
      if (args.read === "links") {
        return {
          step: "folder",
          read: {
            links: [],
            shares: [],
            teams: [],
            access: { ...(sitesRequireSignIn ? { account: "revoked@alpine.example", failing: false } : {}), app: false },
          },
        };
      }
      if (args.read === "sites") {
        const err = new Error("Sign in with Microsoft first, then choose a site.");
        err.serverCode = "sign_in_required";
        throw err;
      }
    }
    return {};
  });
  const raceStore = contextStore(raceCall);
  const raceScreen = drawn(
    (react) => contextSourceScreens(react, raceStore, { pollMs: 10 }).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", initialSource: "sharepoint", permissions: admin, openExternal: () => {} },
  );
  assert.match(await raceScreen.text(), /Sign in with Microsoft/);
  await raceScreen.click("Sign in");
  await raceScreen.settle();
  await new Promise((r) => setTimeout(r, 40));
  const raceText = await raceScreen.text();
  assert.match(raceText, /Sign in with Microsoft/);
  assert.doesNotMatch(raceText, /Signed in as|revoked@alpine\.example/);
});

test("8h polish: IT approval stays folded by default and opens automatically only after a sign-in comes back without working", async () => {
  const approvalUrl = "https://login.microsoftonline.com/organizations/v2.0/adminconsent?client_id=11111111-2222-4333-8444-555555555555&state=signin.alpine";
  const connectLink = "https://connect.nango.dev/session-sp-it";
  let mode = "pending"; // "pending" | "finalize_fail" | "failing_after_finalize" | "sites_sign_in_required"
  let linksAccess = { app: false, approvalUrl };
  const copied = [];

  const call = workspaceCall({ valid: () => true }, { current: business, staff: false, account: { name: "Pat" } }, async (name, args) => {
    if (name === "start_connection") {
      return { externalConnectionId: `ext-${mode}`, connectLink, expiresAt: new Date(Date.now() + 600_000).toISOString() };
    }
    if (name === "finalize_connection") {
      if (mode === "pending") {
        const pending = new Error("Waiting");
        pending.serverCode = "connect_session_pending";
        throw pending;
      }
      if (mode === "finalize_fail") {
        throw new Error("Need admin approval (AADSTS90097).");
      }
      if (mode === "failing_after_finalize") {
        linksAccess = { account: "alex@alpine.example", failing: true, app: false, approvalUrl };
        return { connection: { id: "conn-sp-fail", businessId: "alpine", status: "warning" } };
      }
      if (mode === "sites_sign_in_required") {
        linksAccess = { account: "alex@alpine.example", failing: false, app: false, approvalUrl };
        return { connection: { id: "conn-sp-race", businessId: "alpine", status: "active" } };
      }
    }
    if (name === "connect_context_sharepoint") {
      if (args.read === "links") return { step: "folder", read: { links: [], shares: [], teams: [], access: linksAccess } };
      if (args.read === "sites" && mode === "sites_sign_in_required") {
        const err = new Error("Sign in with Microsoft first, then choose a site.");
        err.serverCode = "sign_in_required";
        throw err;
      }
    }
    return {};
  });

  const store = contextStore(call);
  const screen = drawn(
    (react) => contextSourceScreens(react, store, { pollMs: 10 }).ContextSourceView,
    { businessId: "alpine", businessName: "Alpine Bakery", initialSource: "sharepoint", permissions: admin, openExternal: () => {}, onCopyLink: (text) => copied.push(text) },
  );

  // 1. Folded on initial load, while waiting on sign-in, and after Cancel
  const initial = await screen.text();
  assert.match(initial, /Microsoft asks for IT approval\?/);
  assert.doesNotMatch(initial, /If Microsoft asks for IT approval|Copy message for IT/);

  await screen.click("Sign in");
  const waiting = await screen.text();
  assert.match(waiting, /Finish signing in to SharePoint/);
  assert.match(waiting, /Microsoft asks for IT approval\?/);
  assert.doesNotMatch(waiting, /If Microsoft asks for IT approval|Copy message for IT/);

  await screen.click("Cancel");
  assert.doesNotMatch(await screen.text(), /If Microsoft asks for IT approval|Copy message for IT/);

  // 2. Auto-opens when finalize_connection comes back with an error, and copies the exact note unchanged
  mode = "finalize_fail";
  await screen.click("Sign in");
  await screen.settle();
  await new Promise((r) => setTimeout(r, 40));
  const afterFinalizeFail = await screen.text();
  assert.match(afterFinalizeFail, /Need admin approval \(AADSTS90097\)/);
  assert.match(afterFinalizeFail, /If Microsoft asks for IT approval/);
  assert.match(afterFinalizeFail, /Copy message for IT/);
  await screen.click("Copy message for IT");
  assert.equal(copied.length, 1);
  assert.match(copied[0], /Files\.Read\.All, Sites\.Read\.All, User\.Read/);
  assert.ok(copied[0].includes(approvalUrl));

  // 3. Auto-opens when finalize_connection finishes but refreshed access is failing
  mode = "failing_after_finalize";
  await screen.click("Sign in");
  await screen.settle();
  await new Promise((r) => setTimeout(r, 40));
  const afterFailingRefresh = await screen.text();
  assert.match(afterFailingRefresh, /isn't working yet/i);
  assert.match(afterFailingRefresh, /If Microsoft asks for IT approval/);
  assert.match(afterFailingRefresh, /Copy message for IT/);

  // 4. Auto-opens when sites returns sign_in_required right after sign-in
  mode = "sites_sign_in_required";
  await screen.click("Sign in again");
  await screen.settle();
  await new Promise((r) => setTimeout(r, 40));
  const afterSitesReject = await screen.text();
  assert.match(afterSitesReject, /Sign in with Microsoft/);
  assert.match(afterSitesReject, /If Microsoft asks for IT approval/);
  assert.match(afterSitesReject, /Copy message for IT/);
});
