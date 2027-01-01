// Connections v1 contract coverage across all 45 locked fixture cases, plus UI regressions
// for staff-slot addability, explicit server draftCapability=false, non-admin personal-account
// routing, IT handoff copy, and honest destructive/spend/disconnect disclosures.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import {
  connectionRoleLabel,
  connectionSlot,
  isStaffSlotConnection,
  connectionStanding,
  connectionSummaryLine,
  connectionNextIntent,
  connectionHandoff,
  connectionEffectsSummary,
  connectionUsageSummary,
  connectionDisconnectGuard,
  catalogEntryCapabilities,
  toolsDraftCapability,
  toolsSwitchableActions,
  toolsDirectToolAccess,
  toolsNextDirectTools,
  toolsRowSubtitle,
  toolsAttentionSummary,
  toolsGoogleCards,
  toolsDefaultSelection,
  toolsIsManagedInternal,
  toolsCanWrite,
  toolsIsPaused,
  toolsIsCleanupPending,
  toolsIsDisconnectedPause,
  toolsIsMultiAccount,
  toolsConnectWay,
  toolsTakesKey,
  toolsStatus,
  toolsGroups,
  toolsAddable,
  youAccounts,
  workspaceCanSee,
} from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "conn-v1-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { toolsTabStore, toolsTabScreens, youTabStore, youTabScreens, dataTabStore, dataTabScreens, contextSourceScreens };`);
const { toolsTabStore, toolsTabScreens, youTabStore, youTabScreens, dataTabStore, dataTabScreens, contextSourceScreens } = await import(pathToFileURL(copy));

const FIXTURES = JSON.parse(readFileSync(new URL("./fixtures/connections-v1-locked.json", import.meta.url), "utf8"));

test("all 45 locked connectionView fixtures map cleanly through every v1 helper", () => {
  assert.equal(FIXTURES.length, 45);
  const validGroups = new Set(["active", "attention", "off", "archived"]);
  const validIntents = new Set(["open_setup", "open_handoff", "open_resource_picker", "run_verify", "open_policy", "activate_slot", "open_secure_web"]);

  for (const view of FIXTURES) {
    const slot = connectionSlot({ connectionView: view });
    assert.equal(slot, view.slot, `${view.id}: slot`);
    assert.equal(isStaffSlotConnection({ connectionView: view }), view.slot === "black4_staff", `${view.id}: staff slot`);

    const standing = connectionStanding({ id: view.id, status: "active", connectionView: view });
    assert.equal(standing.authoritative, true, `${view.id}: authoritative standing`);
    assert.equal(standing.standing, view.standing, `${view.id}: standing value`);
    assert.ok(validGroups.has(standing.group), `${view.id}: valid group ${standing.group}`);

    const summary = connectionSummaryLine({ connectionView: view });
    assert.equal(typeof summary, "string", `${view.id}: non-empty reasonMessage or headline`);

    const intent = connectionNextIntent(view);
    if (view.nextAction) {
      assert.ok(intent, `${view.id}: nextIntent`);
      assert.ok(validIntents.has(intent.kind), `${view.id}: frozen intent kind ${intent.kind}`);
      assert.equal(intent.isFallback, false, `${view.id}: known intent kind`);
      assert.ok(intent.responsibleRoleLabel.length > 0, `${view.id}: role label`);
    }

    if (view.nextAction?.handoff || view.resumableSetup?.handoff) {
      const handoff = connectionHandoff(view);
      assert.ok(handoff?.forwardableMessage, `${view.id}: handoff forwardableMessage`);
      assert.ok(handoff.whoCanHelp.length > 0, `${view.id}: whoCanHelp`);
    }

    const effects = connectionEffectsSummary({ connectionView: view });
    assert.ok(effects, `${view.id}: effects summary present`);
    assert.equal(effects.hasDestructive, (view.allowedEffects?.destructiveActions?.length ?? 0) > 0, `${view.id}: destructive flag`);

    if (view.usage) {
      const usage = connectionUsageSummary(view.usage);
      assert.ok(usage, `${view.id}: usage summary`);
      if (view.usage.confirmedUsdMicro == null && view.usage.totalUsdMicro == null) {
        assert.doesNotMatch(usage.spendText, /\$0/, `${view.id}: unknown/pending cost must never render as $0`);
      }
    }

    const guard = connectionDisconnectGuard(view);
    assert.ok(guard, `${view.id}: disconnect guard`);
    assert.equal(guard.widensInheritedAccess, view.disconnectEffects.widensInheritedAccess === true, `${view.id}: widening flag`);
  }
});

test("unknown nextAction intent kinds fail closed to open_secure_web", () => {
  const resolved = connectionNextIntent({
    nextAction: {
      intent: { kind: "future_wizard_v9", action: "opaque-token" },
      label: "Continue setup",
      responsibleRole: "business_admin",
    },
  });
  assert.equal(resolved.kind, "open_secure_web");
  assert.equal(resolved.isFallback, true);
  assert.equal(resolved.responsibleRoleLabel, "A business admin");
  assert.equal(connectionRoleLabel("unknown_role"), "An administrator");
});

test("usage formatter distinguishes complete, partial, pending, and unknown spend without faking $0", () => {
  const byId = Object.fromEntries(FIXTURES.map((v) => [v.id, v]));
  assert.match(connectionUsageSummary(byId["staff-complete"].usage).spendText, /\$0\.21 total/);
  assert.match(connectionUsageSummary(byId["staff-treg"].usage).spendText, /\$0\.21 confirmed.*partial/i);
  assert.equal(connectionUsageSummary(byId["staff-paid"].usage).spendText, "Cost pending");
  assert.equal(connectionUsageSummary(byId["staff-unpriced"].usage).spendText, "Spend unknown");
  assert.equal(connectionUsageSummary(byId["staff-unpriced"].usage).payer, "Payer unknown");
  assert.equal(connectionUsageSummary(byId["paid-customer"].usage).spendText, "Spend unknown");
});

test("mixed-effects keeps destructive actions visible and unlink-blocked surfaces widening detail", () => {
  const byId = Object.fromEntries(FIXTURES.map((v) => [v.id, v]));
  const mixed = connectionEffectsSummary(byId["mixed-effects"]);
  assert.equal(mixed.hasDestructive, true);
  const destructive = mixed.buckets.find((b) => b.key === "destructiveActions");
  assert.ok(destructive && destructive.items.length > 0);
  assert.equal(destructive.items[0].mode, "allowed");
  assert.equal(destructive.items[0].modeLabel, "Allowed");
  assert.equal(destructive.items[0].modeTone, "attention", "destructive allowed action must warn with attention tone");

  const modeCheck = connectionEffectsSummary({
    connectionView: {
      version: 1,
      allowedEffects: {
        read: [{ id: "r1", label: "Read", mode: "allowed", verifiedState: "verified", expectedUpdatedAt: "2026-12-22T00:00:00Z" }],
        reviewGatedActions: [{ id: "w1", label: "Publish", mode: "review", verifiedState: "verified", expectedUpdatedAt: "2026-12-22T00:00:00Z" }],
        directOrPaidActions: [{ id: "p1", label: "Run ad", mode: "unknown", verifiedState: "unverified" }],
        destructiveActions: [{ id: "d1", label: "Delete release", mode: "allowed", destructive: true, verifiedState: "verified" }],
      },
    },
  });
  assert.equal(modeCheck.buckets[0].items[0].expectedUpdatedAt, "2026-12-22T00:00:00Z");
  assert.equal(modeCheck.buckets[1].items[0].modeLabel, "Unknown");
  assert.equal(modeCheck.buckets[2].items[0].modeLabel, "Ask first");
  assert.equal(modeCheck.buckets[3].items[0].modeTone, "attention");

  assert.equal(connectionRoleLabel("it_sharepoint_admin"), "Your SharePoint Admin");
  assert.equal(connectionRoleLabel("folder_owner"), "The SharePoint folder owner");
  assert.equal(connectionRoleLabel("dba"), "Your database administrator");

  assert.deepEqual(
    ["verified_drafts", "no_drafts", "read_only", "unverified", "not_applicable"].map((draftStatus) => [
      draftStatus,
      catalogEntryCapabilities({ catalogCapabilitySummary: { draftStatus } }).draftLabel,
    ]),
    [
      ["verified_drafts", "Supports drafts"],
      ["no_drafts", "No native drafts"],
      ["read_only", "Read only"],
      ["unverified", "Draft support unverified"],
      ["not_applicable", "No native drafts"],
    ],
  );

  const beforeConnecting = {
    version: 1,
    slot: "personal",
    standing: "disconnected",
    setupSpec: {
      modes: ["oauth_redirect"],
      setupGuide: {
        whoCanCreate: "self",
        steps: ["Sign in."],
        handoff: {
          responsibleRole: "it_global_admin",
          failedStage: "consent",
          plainHeadline: "Need IT approval for Microsoft 365?",
          plainExplanation: "Corporate tenants often require Global Admin approval once.",
          forwardableMessage: "Please approve Black 4 in Microsoft 365.",
          adminSteps: ["Review requested scopes."],
          requestedAccess: "Read-only mail and calendar",
        },
      },
    },
    nextAction: null,
  };
  const guideHandoff = connectionHandoff(beforeConnecting);
  assert.equal(guideHandoff?.headline, "Need IT approval for Microsoft 365?");
  assert.equal(guideHandoff?.requestedAccess, "Read-only mail and calendar");
  // The same general advice comes with an account that works, or one that needs something else: no help box for it.
  for (const standing of ["ready", "paused", "needs_attention", "unknown"]) assert.equal(connectionHandoff({ ...beforeConnecting, standing }), null, standing);
  // Help this connection really needs still shows, whatever its standing.
  const needed = { ...beforeConnecting.setupSpec.setupGuide.handoff, plainHeadline: "An admin has to approve this" };
  assert.equal(connectionHandoff({ ...beforeConnecting, standing: "needs_attention", nextAction: { handoff: needed } })?.headline, "An admin has to approve this");
  assert.equal(connectionHandoff({ ...beforeConnecting, standing: "needs_attention", resumableSetup: { handoff: needed } })?.headline, "An admin has to approve this");

  assert.match(connectionUsageSummary({ payer: "Black 4", calls: 5, otherReceipts: 2, coverage: "unknown" }).activity, /5 calls · 2 other receipts/);

  const guard = connectionDisconnectGuard(byId["unlink-blocked"]);
  assert.equal(guard.widensInheritedAccess, true);
  assert.ok(guard.warnings.some((w) => /widen inherited access/i.test(w)));
});

test("regression: staff-only connection never blocks business toolsAddable and stays out of customer toolsGroups", () => {
  const catalog = [
    {
      catalogId: "catalog-higgsfield",
      name: "higgsfield",
      displayName: "Higgsfield",
      category: "creative",
      authType: "api_key",
      status: "active",
      providerConfigured: true,
      credentialEntry: true,
      supportsStaffSignIn: true,
      setupSpec: { capacity: { kind: "single", maxInstances: 1 } },
      catalogCapabilitySummary: { draftStatus: "not_applicable", spendModel: "credits", plainSummary: "Generate ad video and stills." },
    },
    {
      catalogId: "catalog-try-juice",
      name: "try-juice",
      displayName: "Try Juice",
      category: "creative",
      authType: "oauth2",
      status: "active",
      providerConfigured: true,
      credentialEntry: false,
      setupSpec: { capacity: { kind: "multi_account", maxInstances: null } },
    },
  ];
  const staffHiggsfield = {
    id: "connection-staff:hf-1",
    catalogId: "catalog-higgsfield",
    connectorName: "higgsfield",
    displayName: "Higgsfield",
    status: "active",
    staffOnly: true,
    connectionView: { version: 1, slot: "black4_staff", standing: "ready", reasonMessage: "Active for Black 4 agents." },
  };
  const businessTryJuice = {
    id: "conn-tj-1",
    catalogId: "catalog-try-juice",
    connectorName: "try-juice",
    displayName: "Try Juice",
    status: "active",
    connectionView: { version: 1, slot: "business", standing: "ready", reasonMessage: "Connected." },
  };

  const addable = toolsAddable(catalog, [staffHiggsfield, businessTryJuice]);
  assert.deepEqual(addable.map((c) => [c.name, c.another]), [["higgsfield", false], ["try-juice", true]]);
  assert.equal(addable[0].capabilities.spendLabel, "Uses credits");
  assert.equal(addable[0].capabilities.supportsStaffSignIn, true);
  assert.equal(catalogEntryCapabilities(catalog[1]).supportsMultiInstance, true);

  const customerGroups = toolsGroups([staffHiggsfield, businessTryJuice]);
  assert.deepEqual(customerGroups.active.map((c) => c.id), ["conn-tj-1"]);
  const staffGroups = toolsGroups([staffHiggsfield, businessTryJuice], { includeStaff: true });
  assert.deepEqual(staffGroups.active.map((c) => c.id), ["connection-staff:hf-1", "conn-tj-1"]);
});

test("regression: explicit server draftCapability.supported === false never falls back to TOOLS_DRAFT_FALLBACK", () => {
  const explicitFalse = {
    id: "hs-1",
    connectorName: "hubspot",
    displayName: "HubSpot",
    status: "active",
    draftCapability: { supported: false },
  };
  assert.equal(toolsDraftCapability(explicitFalse), null);

  const declaredReadOnly = {
    id: "wp-1",
    connectorName: "wordpress",
    displayName: "WordPress",
    status: "active",
    connectionView: { catalogCapabilitySummary: { draftStatus: "read_only" } },
  };
  assert.equal(toolsDraftCapability(declaredReadOnly), null);

  const declaredNoDrafts = {
    id: "wp-2",
    connectorName: "wordpress",
    displayName: "WordPress",
    status: "active",
    connectionView: { catalogCapabilitySummary: { draftStatus: "no_drafts" } },
  };
  assert.equal(toolsDraftCapability(declaredNoDrafts), null);

  const legacyHubSpot = { id: "hs-legacy", connectorName: "hubspot", displayName: "HubSpot", status: "active" };
  assert.equal(toolsDraftCapability(legacyHubSpot)?.supported, true);
});

test("authoritative connectionView.standing overrides legacy active status when broken", () => {
  const missingSite = {
    id: "wp-broken",
    connectorName: "wordpress",
    displayName: "WordPress",
    status: "active",
    authFailure: null,
    connectionView: {
      version: 1,
      slot: "business",
      standing: "needs_attention",
      standingReason: "missing_target",
      reasonMessage: "Enter your WordPress site address to finish connecting.",
    },
  };
  assert.equal(toolsStatus(missingSite), "attention");
  assert.equal(connectionStanding(missingSite).label, "Needs attention");
});

test("ToolsView gives non-admins a direct button to their personal accounts in You", async () => {
  const opened = [];
  const store = toolsTabStore(async () => ({ connections: [] }));
  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: false, manage: false, people: false } }).ToolsView,
    { businessId: "meadowlark", openTab: (tab, opts) => opened.push([tab, opts]) },
  );
  assert.match(await screen.text(), /You can still connect your own Google or Microsoft 365 account/);
  await screen.click("Open your accounts");
  assert.deepEqual(opened, [["you", { businessId: "meadowlark" }]]);
  assert.equal(workspaceCanSee({ kind: "customer", screens: { meadowlark: { views: ["you"], can: [] } } }, "meadowlark", "you"), true);
});

test("ToolDetail renders IT handoff copy button, destructive effects, honest spend, and disconnect widening guard", async () => {
  const byId = Object.fromEntries(FIXTURES.map((v) => [v.id, v]));
  const copied = [];
  const conn = {
    id: "conn-rich",
    catalogId: "catalog-prismic-mcp",
    connectorName: "prismic-mcp",
    displayName: "Prismic",
    status: "active",
    connectedAccountLabel: "meadowlark-cms",
    access: { reads: true, writes: true, updatedAt: "2026-12-01T00:00:00Z" },
    connectionView: {
      ...byId["mixed-effects"],
      usage: byId["staff-treg"].usage,
      nextAction: byId["admin"].nextAction,
      disconnectEffects: byId["unlink-blocked"].disconnectEffects,
    },
  };
  const store = toolsTabStore(async (name) => {
    if (name === "get_business_connections") return { connections: [conn] };
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    return {};
  });
  await store.load("meadowlark", { manage: true });
  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    {
      businessId: "meadowlark",
      params: { tool: "conn-rich" },
      copyText: async (text) => { copied.push(text); },
      openExternal: () => {},
    },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Copy message for IT/);
  assert.match(rendered, /Destructive actions/);
  assert.match(rendered, /\$0\.21 confirmed/);
  await screen.click("Copy message for IT");
  assert.equal(copied.length, 1);
  assert.equal(copied[0], byId["admin"].nextAction.handoff.forwardableMessage);
  await screen.click("Disconnect");
  assert.match(await screen.text(), /widen inherited access/i);
});

test("YouView consumes disconnected profile.connectionViews.microsoft handoff and copies plain-English IT message", async () => {
  const byId = Object.fromEntries(FIXTURES.map((v) => [v.id, v]));
  const profileWithViews = {
    email: "pat@meadowlark.example",
    connections: [],
    pendingConnections: [],
    pendingCleanupProviders: [],
    apps: [],
    microsoftAdminConsent: {
      readOnlyUrl: "https://login.microsoftonline.com/common/adminconsent?client_id=example-ro",
      readWriteUrl: "https://login.microsoftonline.com/common/adminconsent?client_id=example-rw",
    },
    connectionViews: {
      google: byId["personal"],
      microsoft: byId["personal-consent"],
    },
  };
  const accounts = youAccounts(profileWithViews);
  assert.equal(accounts[0].status, "none");
  assert.equal(accounts[1].status, "attention");
  assert.ok(accounts[1].handoff?.forwardableMessage);

  const copied = [];
  const store = youTabStore(async (name) => {
    if (name === "whoami") return { email: "pat@meadowlark.example", name: "Pat Doe", kind: "customer", businesses: [] };
    if (name === "get_my_profile") return profileWithViews;
    if (name === "list_agent_owner_keys") return { links: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    return {};
  }, { email: "pat@meadowlark.example" });
  const screen = drawn(
    (react) => youTabScreens(react, store).YouView,
    {
      businessId: "meadowlark",
      params: { account: "microsoft" },
      openExternal: () => {},
      copyText: async (text) => { copied.push(text); },
    },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Ask IT to approve the app/);
  await screen.click("Copy message for IT");
  assert.equal(copied[0], byId["personal-consent"].nextAction.handoff.forwardableMessage);
});

test("YouView lists all six Google personal services and distinguishes provider permission from Black 4 switch", async () => {
  const emptyProfile = {
    email: "pat@meadowlark.example",
    connections: [],
    pendingConnections: [],
    pendingCleanupProviders: [],
    apps: [],
  };
  const accounts = youAccounts(emptyProfile);
  assert.equal(accounts[0].what, "Gmail, Calendar, Drive, Docs, Sheets and Slides");
  assert.equal(accounts[1].what, "Outlook mail, Calendar and OneDrive");

  const store = youTabStore(async (name) => {
    if (name === "whoami") return { email: "pat@meadowlark.example", name: "Pat Doe", kind: "customer", businesses: [] };
    if (name === "get_my_profile") return emptyProfile;
    if (name === "list_agent_owner_keys") return { links: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    return {};
  }, { email: "pat@meadowlark.example" });
  const screen = drawn(
    (react) => youTabScreens(react, store).YouView,
    { businessId: "meadowlark", params: { account: "google" }, openExternal: () => {}, copyText: async () => {} },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Gmail \|.*Calendar \|.*Drive \| Your files, with Docs, Sheets and Slides/);
  assert.match(rendered, /Google asks only for the ones you turn on/);
  assert.match(rendered, /Black 4 only reads until you turn changes on here/);
  assert.match(rendered, /doesn't connect your company's Google/);
});

test("ToolsView AddTool shows For this business scope preview and setupSpec guide before sign-in", async () => {
  const catalogBusinessIds = [];
  const store = toolsTabStore(async (name, args) => {
    if (name === "get_business_connections") return { connections: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "list_integration_catalog") {
      catalogBusinessIds.push(args?.businessId ?? null);
      return {
        connectors: [{
          catalogId: "catalog-google-workspace",
          name: "google-workspace",
          displayName: "Google Workspace",
          category: "productivity",
          authType: "oauth2",
          providerConfigured: true,
          catalogCapabilitySummary: {
            draftStatus: "unverified",
            spendModel: "unknown",
            plainSummary: "Reads company docs and calendars.",
            publishBoundary: "Changes require Review.",
          },
          setupSpec: {
            modes: ["oauth_redirect"],
            capacity: { kind: "single", maxInstances: 1 },
            setupGuide: {
              whoCanCreate: "A business admin with Google Workspace access",
              steps: ["Sign in with the company Google account.", "Approve requested workspace scopes."],
            },
          },
        }],
      };
    }
    return {};
  });
  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false, staff: false } }).ToolsView,
    { businessId: "meadowlark", params: { view: "add" }, openExternal: () => {} },
  );
  await screen.text();
  await screen.click("Google Workspace");
  const rendered = await screen.text();
  assert.match(rendered, /For this business/);
  assert.match(rendered, /Separate from your personal Google account/);
  assert.match(rendered, /Draft support unverified/);
  assert.match(rendered, /A business admin with Google Workspace access/);
  assert.match(rendered, /Sign in with the company Google account/);
  assert.deepEqual(catalogBusinessIds, ["meadowlark"]);
});

test("DataView PlaceDetail surfaces warehouse connectionView reasonMessage and DBA handoff copy button", async () => {
  const copied = [];
  const store = dataTabStore(async (name, args) => {
    if (name === "inspect_warehouse" && args.operation === "connections") {
      return {
        result: {
          home: { engine: "bigquery", provisioned: true },
          connections: [{
            name: "snowflake_prod",
            engine: "snowflake",
            available: true,
            secrets_held: ["private_key"],
            connection: { account: "ORG-ACC", user: "BLACK4_SVC", role: "BLACK4_READER", warehouse: "WH", database: "ANALYTICS", schema: "PUBLIC" },
            connectionView: {
              version: 1,
              slot: "business",
              standing: "needs_attention",
              reasonMessage: "Snowflake rejected the public key for BLACK4_SVC.",
              nextAction: {
                label: "Ask DBA",
                responsibleRole: "dba",
                handoff: {
                  responsibleRole: "dba",
                  failedStage: "key_auth",
                  plainHeadline: "Ask your DBA to install Black 4's Snowflake public key",
                  plainExplanation: "Snowflake did not match the public key on BLACK4_SVC.",
                  forwardableMessage: "Hi DBA — please run ALTER USER BLACK4_SVC SET RSA_PUBLIC_KEY in Snowflake.",
                  adminSteps: ["Sign in as SECURITYADMIN.", "Run the ALTER USER statement."],
                },
              },
            },
          }],
        },
      };
    }
    return { sources: [] };
  });
  const screen = drawn(
    (react) => dataTabScreens(react, store, { permissions: { loading: false, places: true, manage: true, staff: false } }).DataView,
    { businessId: "meadowlark", params: { place: "snowflake_prod" }, copyText: async (text) => { copied.push(text); } },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Snowflake rejected the public key/);
  assert.match(rendered, /Who can help: Your database administrator/);
  assert.match(rendered, /Ask your DBA to install Black 4's Snowflake public key/);
  await screen.click("Copy message for IT");
  assert.equal(copied[0], "Hi DBA — please run ALTER USER BLACK4_SVC SET RSA_PUBLIC_KEY in Snowflake.");
});

test("ContextSourceView shows a saved SharePoint setup and continues it on the one folder screen, never linking from Buzz", async () => {
  const opened = [];
  const calls = [];
  const copied = [];
  const targetUrl = "https://meadowlark.sharepoint.com/sites/Operations";
  const fakeStore = {
    connectSharePoint: async (_businessId, input) => {
      calls.push(input);
      if (input.read === "links") {
        return {
          step: "folder",
          read: {
            links: [],
            resumableSetup: {
              savedTarget: targetUrl,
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
          },
        };
      }
      throw new Error("Buzz only reads what is saved");
    },
  };
  const screen = drawn(
    (react) => contextSourceScreens(react, fakeStore).ContextSourceView,
    { businessId: "meadowlark", businessName: "Meadowlark", permissions: { view: true, connect: true }, onCopyLink: async (text) => { copied.push(text); }, openExternal: (url) => opened.push(url) },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Ask IT to grant the Operations site/);
  assert.match(rendered, /Your SharePoint Admin/);
  await screen.click("Copy message for IT");
  assert.equal(copied[0], "Please approve Black 4 on the Operations SharePoint site.");
  await screen.click("Continue");
  assert.deepEqual(opened, ["https://app.black4.ai/businesses/meadowlark/context?inbox=sharepoint"]);
  // Google Drive needs nobody in IT, so a waiting SharePoint setup never hides it.
  await screen.click("Connect a Drive folder");
  assert.equal(opened[1], "https://app.black4.ai/businesses/meadowlark/context?inbox=google-drive");
  assert.deepEqual(calls, [{ read: "links" }]);
});

test("YouView shows partial Google serviceAccess cleanly without saying stopped working", async () => {
  const partialProfile = {
    email: "pat@meadowlark.example",
    connections: [{
      provider: "google",
      email: "pat@meadowlark.example",
      writesEnabled: false,
      writeScopesGranted: true,
      needsReconnect: false,
    }],
    pendingConnections: [],
    pendingCleanupProviders: [],
    apps: [],
    connectionViews: {
      google: {
        version: 1,
        slot: "personal",
        standing: "needs_attention",
        state: "partial",
        standingReason: "partial_consent",
        reasonMessage: "Black 4 allows read-only access to Gmail, Drive. Reconnect to add other services.",
        serviceAccess: [
          { name: "gmail", label: "Gmail", granted: true },
          { name: "drive", label: "Drive", granted: true },
          { name: "docs", label: "Docs", granted: false },
          { name: "sheets", label: "Sheets", granted: false },
          { name: "slides", label: "Slides", granted: false },
          { name: "calendar", label: "Calendar", granted: false },
        ],
        nextAction: {
          label: "Choose Google services",
          responsibleRole: "self",
          handoff: null,
          intent: { kind: "open_setup", action: "personal.reconnect" },
        },
      },
    },
  };
  const accounts = youAccounts(partialProfile);
  assert.equal(accounts[0].status, "partial");
  assert.equal(accounts[0].partialConsent, true);
  assert.equal(accounts[0].serviceAccess.length, 6);

  const store = youTabStore(async (name) => {
    if (name === "whoami") return { email: "pat@meadowlark.example", name: "Pat Doe", kind: "customer", businesses: [] };
    if (name === "get_my_profile") return partialProfile;
    if (name === "list_agent_owner_keys") return { links: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    return {};
  }, { email: "pat@meadowlark.example" });

  const overview = drawn(
    (react) => youTabScreens(react, store).YouView,
    { businessId: "meadowlark", params: {}, openExternal: () => {}, copyText: async () => {} },
  );
  const overviewText = await overview.text();
  assert.match(overviewText, /Partial access/);
  assert.doesNotMatch(overviewText, /stopped working|needs reconnecting/i);

  const detail = drawn(
    (react) => youTabScreens(react, store).YouView,
    { businessId: "meadowlark", params: { account: "google" }, openExternal: () => {}, copyText: async () => {} },
  );
  const detailText = await detail.text();
  assert.match(detailText, /Partial access/);
  assert.match(detailText, /Change tools/);
  assert.match(detailText, /Your Google tools/);
  assert.match(detailText, /Gmail \| Read, draft and send your email \| On/);
  assert.match(detailText, /Google didn't allow Docs, Sheets, Slides\. \| Partly on/);
  assert.match(detailText, /including sending mail/);
  assert.match(detailText, /tick every box on Google's page/);
  assert.doesNotMatch(detailText, /Stopped working/);
});

test("YouView Calendar-only Google grant matches Read and edit description to Calendar without promising mail or files", async () => {
  const calendarOnlyProfile = {
    email: "pat@meadowlark.example",
    connections: [{
      provider: "google",
      email: "pat@meadowlark.example",
      writesEnabled: false,
      writeScopesGranted: true,
      needsReconnect: false,
    }],
    pendingConnections: [],
    pendingCleanupProviders: [],
    apps: [],
    connectionViews: {
      google: {
        version: 1,
        slot: "personal",
        standing: "needs_attention",
        state: "partial",
        standingReason: "partial_consent",
        reasonMessage: "Black 4 allows read-only access to Calendar. Reconnect to add other services.",
        serviceAccess: [
          { name: "gmail", label: "Gmail", granted: false },
          { name: "calendar", label: "Calendar", granted: true },
          { name: "drive", label: "Drive", granted: false },
          { name: "docs", label: "Docs", granted: false },
          { name: "sheets", label: "Sheets", granted: false },
          { name: "slides", label: "Slides", granted: false },
        ],
        nextAction: {
          label: "Choose Google services",
          responsibleRole: "self",
          handoff: null,
          intent: { kind: "open_setup", action: "personal.reconnect" },
        },
      },
    },
  };
  const store = youTabStore(async (name) => {
    if (name === "whoami") return { email: "pat@meadowlark.example", name: "Pat Doe", kind: "customer", businesses: [] };
    if (name === "get_my_profile") return calendarOnlyProfile;
    if (name === "list_agent_owner_keys") return { links: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    return {};
  }, { email: "pat@meadowlark.example" });
  const detail = drawn(
    (react) => youTabScreens(react, store).YouView,
    { businessId: "meadowlark", params: { account: "google" }, openExternal: () => {}, copyText: async () => {} },
  );
  const rendered = await detail.text();
  assert.match(rendered, /Calendar \| See and book your events \| On/);
  assert.match(rendered, /Gmail \| Read, draft and send your email \| Not allowed/);
  assert.match(rendered, /make changes through the tools that are on \(Calendar\)\./);
  assert.doesNotMatch(rendered, /send mail|edit files/i);
});

test("setupSpec capacity and modes take precedence over hardcoded connector IDs", () => {
  const dynamicMulti = {
    catalogId: "catalog-harbor-social",
    name: "harbor-social",
    authType: "api_key",
    setupSpec: {
      modes: ["oauth_redirect", "credential_form"],
      capacity: { kind: "multi_account", maxInstances: 5 },
    },
  };
  assert.equal(toolsIsMultiAccount(dynamicMulti), true);
  assert.equal(toolsConnectWay(dynamicMulti), "signin");
  assert.equal(toolsTakesKey(dynamicMulti), true);

  const declaredSingle = {
    catalogId: "catalog-linkedin-social",
    setupSpec: { capacity: { kind: "single", maxInstances: 1 }, modes: ["credential_form"] },
  };
  assert.equal(toolsIsMultiAccount(declaredSingle), false);
  assert.equal(toolsConnectWay(declaredSingle), "key");

  const declarativeDraftConn = {
    id: "conn-new-cms",
    connectorName: "harbor-cms",
    displayName: "Harbor CMS",
    status: "active",
    connectionView: {
      catalogCapabilitySummary: {
        draftStatus: "verified_drafts",
        plainSummary: "Unpublished Harbor CMS drafts",
        publishBoundary: "Publishing live pages requires Review.",
      },
    },
  };
  const cap = toolsDraftCapability(declarativeDraftConn);
  assert.equal(cap?.supported, true);
  assert.equal(cap?.summary, "Unpublished Harbor CMS drafts");
});

test("ToolDetail supports per-tool Runs without a Review switches and on-demand explanations", async () => {
  const accessCalls = [];
  let toolsWithoutReview = ["create_draft_page"];
  const conn = {
    id: "conn-harbor-mcp",
    catalogId: "catalog-harbor-mcp",
    connectorName: "harbor-mcp",
    displayName: "Harbor CMS",
    status: "active",
    connectedAccountLabel: "harbor-main",
    access: { reads: true, writes: true, draftsWithoutReview: true, updatedAt: "2026-12-20T00:00:00Z" },
    connectionView: {
      version: 1,
      slot: "business",
      standing: "ready",
      fundingOwner: "black4",
      fundingExplanation: {
        code: "black4_funded",
        reason: "Usage is covered under Black 4's studio plan.",
        responsibleRole: "black4_staff",
        nextStep: "Connect a company key to bill Harbor Supply directly.",
      },
      usage: {
        payer: "Black 4",
        period: "2026-12",
        calls: 5,
        coverage: "pending",
        explanation: {
          code: "receipts_pending",
          reason: "Provider cost receipts are still settling.",
          responsibleRole: "black4_staff",
          nextStep: "Check back after the hourly billing sync.",
        },
      },
      allowedEffects: {
        nativeDrafts: [{
          id: "draft-1",
          label: "Create draft page",
          mode: "allowed",
          verifiedState: "verified",
          explanation: {
            code: "verified_draft",
            reason: "Draft pages stay unpublished until approved.",
            nextStep: "Toggle off Drafts without review to gate drafts.",
          },
        }],
      },
      disconnectEffects: {
        retainsLoadedData: true,
        explanation: {
          code: "history_retained",
          reason: "Previously imported pages stay in Context.",
          nextStep: "Archive them separately if needed.",
        },
      },
    },
  };
  const store = toolsTabStore(async (name, args) => {
    if (name === "get_business_connections") return { connections: [conn] };
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "inspect_connection_drafts") {
      return {
        inspection: {
          businessId: "harbor",
          connectionId: "conn-harbor-mcp",
          supported: false,
          writesEnabled: conn.access.writes,
          draftsWithoutReview: false,
          readOnlyActionsCount: 2,
          verifiedDraftActions: [],
          liveWriteActions: [
            { name: "publish_page", switchable: false, autoAllowed: false },
            ...(!toolsWithoutReview.includes("stage_banner")
              ? [{ name: "stage_banner", description: "Stage a draft banner", switchable: true, autoAllowed: false }]
              : []),
          ],
          candidateDraftActions: [],
          toolAccess: { updatedAt: conn.access.updatedAt, toolsWithoutReview },
          directActions: [
            ...(toolsWithoutReview.includes("create_draft_page")
              ? [{ name: "create_draft_page", description: "Stage a draft page", switchable: true, autoAllowed: true }]
              : []),
            ...(toolsWithoutReview.includes("stage_banner")
              ? [{ name: "stage_banner", description: "Stage a draft banner", switchable: true, autoAllowed: true }]
              : []),
          ],
        },
      };
    }
    if (name === "set_connection_access") {
      accessCalls.push(args);
      toolsWithoutReview = args.toolsWithoutReview ?? toolsWithoutReview;
      conn.access = { ...conn.access, updatedAt: "2026-12-20T00:05:00Z" };
      return { ok: true };
    }
    return {};
  });
  await store.load("harbor", { manage: true });
  await store.inspectDrafts("harbor", "conn-harbor-mcp");
  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-harbor-mcp" }, openExternal: () => {} },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Why spend is shown this way/);
  await screen.expand("Why spend is shown this way");
  assert.match(await screen.text(), /Provider cost receipts are still settling\./);

  await screen.expand("Inspect draft actions");
  assert.match(await screen.text(), /Runs without a Review \(1 of 2\)/);
  await screen.click("stage_banner");
  assert.equal(accessCalls.length, 1);
  assert.deepEqual(accessCalls[0].toolsWithoutReview, ["create_draft_page", "stage_banner"]);
  assert.equal(accessCalls[0].expectedUpdatedAt, "2026-12-20T00:00:00Z");
  assert.equal(accessCalls[0].reads, true);
  assert.equal(accessCalls[0].writes, true);

  await screen.click("Disconnect");
  assert.match(await screen.text(), /Previously imported pages stay in Context\./);
});

test("AddTool offers a one-click jump to You for personal Google/Microsoft tools and shows on-demand explanations", async () => {
  const opened = [];
  const store = toolsTabStore(async (name) => {
    if (name === "get_business_connections") return { connections: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "list_integration_catalog") {
      return {
        connectors: [{
          catalogId: "catalog-google-workspace",
          name: "google-workspace",
          displayName: "Google Workspace",
          category: "productivity",
          authType: "oauth2",
          providerConfigured: true,
          catalogCapabilitySummary: {
            draftStatus: "verified_drafts",
            plainSummary: "Reads company docs and stages Gmail drafts.",
            draftExplanation: {
              code: "gmail_drafts",
              reason: "Unsent Gmail drafts never leave the mailbox until approved.",
              nextStep: "Connect first, then adjust draft controls.",
            },
          },
          setupSpec: {
            modes: ["oauth_redirect"],
            capacity: { kind: "single", maxInstances: 1 },
            setupGuide: {
              whoCanCreate: "A business admin",
              steps: ["Sign in with the company Google account."],
              explanation: {
                code: "company_admin_recommended",
                reason: "A shared admin account avoids disconnects when staff change.",
              },
            },
          },
        }],
      };
    }
    return {};
  });
  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { view: "add" }, openExternal: () => {}, openTab: (tab, opts) => opened.push([tab, opts]) },
  );
  await screen.text();
  await screen.click("Google Workspace");
  const rendered = await screen.text();
  assert.match(rendered, /Open your accounts/);
  assert.match(rendered, /Why draft access works this way/);
  await screen.expand("Why draft access works this way");
  assert.match(await screen.text(), /Unsent Gmail drafts never leave the mailbox until approved\./);
  await screen.click("Open your accounts");
  assert.deepEqual(opened, [["you", { businessId: "harbor" }]]);
});

test("ToolDetail renders fundingExplanation without connectionView.usage and AddTool shows Pricing unknown + Why for spendModel unknown", async () => {
  const calledTools = [];
  const conn = {
    id: "conn-hubspot-harbor",
    catalogId: "catalog-hubspot",
    connectorName: "hubspot",
    displayName: "HubSpot",
    status: "active",
    connectedAccountLabel: "Harbor CRM",
    access: { reads: true, writes: false },
    connectionView: {
      version: 1,
      slot: "business",
      standing: "ready",
      fundingOwner: "unknown",
      fundingExplanation: {
        code: "payer_unconfirmed",
        reason: "The account type does not identify who pays the provider.",
        responsibleRole: "business_admin",
        nextStep: "Check the billing account with the provider before spending.",
      },
      catalogCapabilitySummary: {
        draftStatus: "unverified",
        spendModel: "unknown",
        plainSummary: "Reads company CRM records.",
        publishBoundary: "Changes require Review.",
        spendExplanation: {
          code: "pricing_unknown",
          reason: "The catalog cannot confirm how this provider bills usage.",
          responsibleRole: "business_admin",
          nextStep: "Check the provider plan before running a billable action.",
        },
      },
    },
  };
  const store = toolsTabStore(async (name) => {
    calledTools.push(name);
    if (name === "get_business_connections") return { connections: [conn] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "list_integration_catalog") {
      return {
        connectors: [{
          catalogId: "catalog-airtable",
          name: "airtable",
          displayName: "Airtable",
          category: "data",
          authType: "oauth2",
          providerConfigured: true,
          catalogCapabilitySummary: {
            draftStatus: "unverified",
            spendModel: "unknown",
            plainSummary: "Reads and updates Airtable bases.",
            publishBoundary: "Changes require Review.",
            spendExplanation: {
              code: "pricing_unknown",
              reason: "The catalog cannot confirm how this provider bills usage.",
              responsibleRole: "business_admin",
              nextStep: "Check the provider plan before running a billable action.",
            },
          },
        }],
      };
    }
    return {};
  });
  await store.load("harbor", { manage: true });

  // Connected detail renders fundingExplanation without connectionView.usage and never calls staff-only get_tool_costs.
  const detail = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-hubspot-harbor" }, openExternal: () => {} },
  );
  const detailText = await detail.text();
  assert.match(detailText, /Payer unknown/);
  assert.doesNotMatch(detailText, /\$0\.00/);
  assert.match(detailText, /Pricing unknown/);
  await detail.expand("Why");
  assert.match(await detail.text(), /The account type does not identify who pays the provider\./);
  await detail.expand("Why spend is shown this way");
  assert.match(await detail.text(), /The catalog cannot confirm how this provider bills usage\./);
  assert.equal(calledTools.includes("get_tool_costs"), false);

  // Pre-connect AddTool renders Pricing unknown and keeps Why spend explanation available when spendModel is unknown.
  const addScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { view: "add" }, openExternal: () => {} },
  );
  await addScreen.text();
  await addScreen.click("Airtable");
  const addText = await addScreen.text();
  assert.match(addText, /Pricing unknown/);
  assert.match(addText, /Why spend is shown this way/);
  await addScreen.expand("Why spend is shown this way");
  assert.match(await addScreen.text(), /The catalog cannot confirm how this provider bills usage\./);
});

test("toolsDirectToolAccess fails closed on mixed revisions, missing fields, cross-business mismatches, and disabled account switches", () => {
  const baseConn = {
    id: "conn-higgs",
    businessId: "harbor",
    connectorName: "higgsfield-mcp",
    access: { reads: true, writes: true, updatedAt: "2026-12-20T00:00:00Z" },
  };
  const baseInspection = {
    businessId: "harbor",
    connectionId: "conn-higgs",
    supported: false,
    writesEnabled: true,
    draftsWithoutReview: false,
    toolAccess: { updatedAt: "2026-12-20T00:00:00Z", toolsWithoutReview: ["generate_image"] },
  };

  assert.equal(toolsDirectToolAccess("harbor", baseConn, baseInspection).ok, true);

  // Mixed revision where another admin turned off writes must fail closed and request refresh.
  const mismatch = toolsDirectToolAccess("harbor", baseConn, {
    ...baseInspection,
    writesEnabled: false,
    toolAccess: { updatedAt: "2026-12-20T01:00:00Z", toolsWithoutReview: [] },
  });
  assert.equal(mismatch.ok, false);
  assert.equal(mismatch.code, "revision_mismatch");
  assert.equal(mismatch.shouldRefresh, true);

  // Missing fields fail closed.
  assert.equal(toolsDirectToolAccess("harbor", { ...baseConn, access: { reads: true, updatedAt: "2026-12-20T00:00:00Z" } }, baseInspection).code, "missing_connection_access");
  assert.equal(toolsDirectToolAccess("harbor", { ...baseConn, access: { reads: true, writes: true, updatedAt: "" } }, baseInspection).code, "missing_connection_access");
  assert.equal(toolsDirectToolAccess("harbor", baseConn, { ...baseInspection, businessId: "" }).code, "missing_inspection_identity");
  assert.equal(toolsDirectToolAccess("harbor", baseConn, { ...baseInspection, connectionId: "conn-other" }).code, "inspection_mismatch");
  assert.equal(toolsDirectToolAccess("harbor", baseConn, { ...baseInspection, businessId: "meadowlark" }).code, "inspection_mismatch");
  assert.equal(toolsDirectToolAccess("harbor", baseConn, { ...baseInspection, toolAccess: { updatedAt: "", toolsWithoutReview: [] } }).code, "missing_tool_access");

  // Account-level switches (Writes off or Drafts without review off) fail closed.
  assert.equal(toolsDirectToolAccess("harbor", { ...baseConn, access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" } }, { ...baseInspection, writesEnabled: false }).code, "writes_disabled");
  assert.equal(toolsDirectToolAccess("harbor", baseConn, { ...baseInspection, writesEnabled: false }).code, "writes_disabled");
  assert.equal(toolsDirectToolAccess("harbor", { ...baseConn, access: { reads: true, writes: true, draftsWithoutReview: false, updatedAt: "2026-12-20T00:00:00Z" } }, baseInspection).code, "direct_changes_disabled");

  // Helper preserves other saved tool choices.
  assert.deepEqual(toolsNextDirectTools(["generate_video", "upscale_image"], "generate_image", true), ["generate_video", "upscale_image", "generate_image"]);
  assert.deepEqual(toolsNextDirectTools(["generate_video", "generate_image", "upscale_image"], "generate_image", false), ["generate_video", "upscale_image"]);
});

test("setDirectTool blocks mixed-revision stale writes and refreshes instead of saving", async () => {
  const accessCalls = [];
  let connectionFetches = 0;
  let inspectFetches = 0;
  let serverConn = {
    id: "conn-higgs",
    businessId: "harbor",
    catalogId: "catalog-higgsfield",
    connectorName: "higgsfield-mcp",
    displayName: "Higgsfield",
    status: "active",
    access: { reads: true, writes: true, updatedAt: "2026-12-20T00:00:00Z" },
  };
  let serverInspection = {
    businessId: "harbor",
    connectionId: "conn-higgs",
    supported: false,
    writesEnabled: false,
    draftsWithoutReview: false,
    readOnlyActionsCount: 1,
    verifiedDraftActions: [],
    candidateDraftActions: [],
    liveWriteActions: [
      { name: "generate_image", description: "Generate an image", switchable: true, autoAllowed: false },
    ],
    directActions: [],
    toolAccess: { updatedAt: "2026-12-20T01:00:00Z", toolsWithoutReview: [] },
  };
  const store = toolsTabStore(async (name, args) => {
    if (name === "get_business_connections") {
      connectionFetches += 1;
      // On the refresh after mismatch, return the updated server state where writes are off.
      if (connectionFetches >= 2) {
        serverConn = { ...serverConn, access: { reads: true, writes: false, updatedAt: "2026-12-20T01:00:00Z" } };
      }
      return { connections: [serverConn] };
    }
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "inspect_connection_drafts") {
      inspectFetches += 1;
      return { inspection: serverInspection };
    }
    if (name === "set_connection_access") {
      accessCalls.push(args);
      return { ok: true };
    }
    return {};
  });

  await store.load("harbor", { manage: true });
  await store.inspectDrafts("harbor", "conn-higgs");
  assert.equal(connectionFetches, 1);
  assert.equal(inspectFetches, 1);

  // Calling setDirectTool with stale connection (writes:true, T0) against newer inspection (writesEnabled:false, T1) must NOT save and must return ok:false.
  const staleRes = await store.setDirectTool("harbor", serverConn, { toolName: "generate_image", enabled: true });
  assert.equal(staleRes.ok, false);
  assert.equal(accessCalls.length, 0);
  assert.equal(connectionFetches, 2);
  assert.equal(inspectFetches, 2);
  assert.equal(store.stateOf("harbor").notice?.tone, "problem");

  // Now that both connection and inspection are synced to T1 with writes:false, toggling still fails closed with ok:false.
  const disabledRes = await store.setDirectTool("harbor", store.stateOf("harbor").connections[0], { toolName: "generate_image", enabled: true });
  assert.equal(disabledRes.ok, false);
  assert.equal(accessCalls.length, 0);

  // UI also disables the switch and triggers refresh when revisions disagree.
  let uiConnFetches = 0;
  let uiInspFetches = 0;
  const uiStore = toolsTabStore(async (name) => {
    if (name === "get_business_connections") {
      uiConnFetches += 1;
      return {
        connections: [{
          id: "conn-higgs",
          businessId: "harbor",
          catalogId: "catalog-higgsfield",
          connectorName: "higgsfield-mcp",
          displayName: "Higgsfield",
          status: "active",
          access: { reads: true, writes: true, updatedAt: "2026-12-20T00:00:00Z" },
        }],
      };
    }
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "inspect_connection_drafts") {
      uiInspFetches += 1;
      return {
        inspection: {
          businessId: "harbor",
          connectionId: "conn-higgs",
          supported: false,
          writesEnabled: false,
          draftsWithoutReview: false,
          readOnlyActionsCount: 1,
          verifiedDraftActions: [],
          candidateDraftActions: [],
          directActions: [],
          liveWriteActions: [{ name: "generate_image", switchable: true, autoAllowed: false }],
          toolAccess: { updatedAt: "2026-12-20T01:00:00Z", toolsWithoutReview: [] },
        },
      };
    }
    return {};
  });
  await uiStore.load("harbor", { manage: true });
  await uiStore.inspectDrafts("harbor", "conn-higgs");
  const uiScreen = drawn(
    (react) => toolsTabScreens(react, uiStore, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-higgs" }, openExternal: () => {} },
  );
  await uiScreen.expand("Inspect draft actions");
  const nodes = await uiScreen.settle();
  const imgSwitch = nodes.find((n) => n.type === "button" && n.props["aria-label"] === "generate_image");
  assert.ok(imgSwitch, "generate_image switch rendered");
  assert.equal(imgSwitch.props.disabled, true, "mismatched revision switch must be disabled");
  assert.ok(uiConnFetches >= 2 && uiInspFetches >= 2, "mismatch triggers refresh of connections and inspection");
});

test("ToolDetail switch list supports ClickUp opt-in off -> on -> off, keeps Higgsfield visible after turning off, excludes fixed Prismic actions, and preserves other choices", async () => {
  // 1. Prismic fixed draft actions (switchable: false or omitted) are never rendered as switches.
  assert.deepEqual(toolsSwitchableActions({
    directActions: [
      { name: "prismic_stage_release", autoAllowed: true, switchable: false },
      { name: "prismic_create_draft", autoAllowed: true },
    ],
    candidateDraftActions: [{ name: "prismic_preview", autoAllowed: false, switchable: false }],
    liveWriteActions: [{ name: "prismic_publish", autoAllowed: false }],
  }), []);

  // 2. ClickUp opt-in off -> on -> off preserving another saved tool choice.
  const clickupSaves = [];
  let clickupRev = "2026-12-20T02:00:00Z";
  let clickupTools = ["create_doc_page"];
  const clickupStore = toolsTabStore(async (name, args) => {
    if (name === "get_business_connections") {
      return {
        connections: [{
          id: "conn-clickup",
          businessId: "harbor",
          catalogId: "catalog-clickup",
          connectorName: "clickup-mcp",
          displayName: "ClickUp",
          status: "active",
          access: { reads: true, writes: true, updatedAt: clickupRev },
        }],
      };
    }
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "inspect_connection_drafts") {
      const taskOn = clickupTools.includes("clickup_create_task");
      return {
        inspection: {
          businessId: "harbor",
          connectionId: "conn-clickup",
          supported: false,
          writesEnabled: true,
          draftsWithoutReview: false,
          readOnlyActionsCount: 3,
          verifiedDraftActions: [],
          directActions: [
            { name: "create_doc_page", description: "Create doc", switchable: true, autoAllowed: true },
            ...(taskOn ? [{ name: "clickup_create_task", description: "Create a task", switchable: true, autoAllowed: true }] : []),
          ],
          candidateDraftActions: taskOn
            ? []
            : [{ name: "clickup_create_task", description: "Create a task", switchable: true, autoAllowed: false }],
          liveWriteActions: [{ name: "clickup_delete_task", description: "Delete task", switchable: false, autoAllowed: false }],
          toolAccess: { updatedAt: clickupRev, toolsWithoutReview: [...clickupTools] },
        },
      };
    }
    if (name === "set_connection_access") {
      clickupSaves.push(args);
      clickupTools = [...(args.toolsWithoutReview ?? [])];
      clickupRev = `2026-12-20T02:0${clickupSaves.length}:00Z`;
      return { ok: true };
    }
    return {};
  });
  await clickupStore.load("harbor", { manage: true });
  await clickupStore.inspectDrafts("harbor", "conn-clickup");
  const clickupScreen = drawn(
    (react) => toolsTabScreens(react, clickupStore, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-clickup" }, openExternal: () => {} },
  );
  await clickupScreen.expand("Inspect draft actions");
  // Off initially: ClickUp opt-in appears in the switch list (1 of 2 enabled).
  let text = await clickupScreen.text();
  assert.match(text, /Runs without a Review \(1 of 2\)/);
  assert.match(text, /clickup_create_task/);
  assert.doesNotMatch(text, /clickup_delete_task/);

  // Off -> On: saves both create_doc_page and clickup_create_task.
  await clickupScreen.click("clickup_create_task");
  assert.equal(clickupSaves.length, 1);
  assert.deepEqual(clickupSaves[0].toolsWithoutReview, ["create_doc_page", "clickup_create_task"]);
  assert.equal(clickupSaves[0].expectedUpdatedAt, "2026-12-20T02:00:00Z");
  text = await clickupScreen.text();
  assert.match(text, /Runs without a Review \(2 of 2\)/);

  // On -> Off: preserves create_doc_page and keeps clickup_create_task visible in the list.
  await clickupScreen.click("clickup_create_task");
  assert.equal(clickupSaves.length, 2);
  assert.deepEqual(clickupSaves[1].toolsWithoutReview, ["create_doc_page"]);
  assert.equal(clickupSaves[1].expectedUpdatedAt, "2026-12-20T02:01:00Z");
  text = await clickupScreen.text();
  assert.match(text, /Runs without a Review \(1 of 2\)/);
  assert.match(text, /clickup_create_task/);

  // 3. Higgsfield on -> off -> on -> off keeps generate_image visible when moved into liveWriteActions.
  const higgsSaves = [];
  let higgsRev = "2026-12-20T03:00:00Z";
  let higgsTools = ["generate_image", "generate_video"];
  const higgsStore = toolsTabStore(async (name, args) => {
    if (name === "get_business_connections") {
      return {
        connections: [{
          id: "conn-higgs",
          businessId: "harbor",
          catalogId: "catalog-higgsfield",
          connectorName: "higgsfield-mcp",
          displayName: "Higgsfield",
          status: "active",
          access: { reads: true, writes: true, updatedAt: higgsRev },
        }],
      };
    }
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "inspect_connection_drafts") {
      const imgOn = higgsTools.includes("generate_image");
      return {
        inspection: {
          businessId: "harbor",
          connectionId: "conn-higgs",
          supported: false,
          writesEnabled: true,
          draftsWithoutReview: false,
          readOnlyActionsCount: 2,
          verifiedDraftActions: [],
          candidateDraftActions: [],
          directActions: [
            { name: "generate_video", description: "Generate video", switchable: true, autoAllowed: true },
            ...(imgOn ? [{ name: "generate_image", description: "Generate image", switchable: true, autoAllowed: true }] : []),
          ],
          liveWriteActions: imgOn
            ? []
            : [{ name: "generate_image", description: "Generate image", switchable: true, autoAllowed: false }],
          toolAccess: { updatedAt: higgsRev, toolsWithoutReview: [...higgsTools] },
        },
      };
    }
    if (name === "set_connection_access") {
      higgsSaves.push(args);
      higgsTools = [...(args.toolsWithoutReview ?? [])];
      higgsRev = `2026-12-20T03:0${higgsSaves.length}:00Z`;
      return { ok: true };
    }
    return {};
  });
  await higgsStore.load("harbor", { manage: true });
  await higgsStore.inspectDrafts("harbor", "conn-higgs");
  const higgsScreen = drawn(
    (react) => toolsTabScreens(react, higgsStore, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-higgs" }, openExternal: () => {} },
  );
  await higgsScreen.expand("Inspect draft actions");
  assert.match(await higgsScreen.text(), /Runs without a Review \(2 of 2\)/);

  // On -> Off: generate_image moves to liveWriteActions yet stays visible in Runs without a Review!
  await higgsScreen.click("generate_image");
  assert.deepEqual(higgsSaves[0].toolsWithoutReview, ["generate_video"]);
  assert.match(await higgsScreen.text(), /Runs without a Review \(1 of 2\)/);
  assert.match(await higgsScreen.text(), /generate_image/);

  // Off -> On -> Off round-trip works without dropping generate_image or generate_video.
  await higgsScreen.click("generate_image");
  assert.deepEqual(higgsSaves[1].toolsWithoutReview, ["generate_video", "generate_image"]);
  assert.match(await higgsScreen.text(), /Runs without a Review \(2 of 2\)/);
  await higgsScreen.click("generate_image");
  assert.deepEqual(higgsSaves[2].toolsWithoutReview, ["generate_video"]);
  assert.match(await higgsScreen.text(), /Runs without a Review \(1 of 2\)/);
  assert.match(await higgsScreen.text(), /generate_image/);
});

test("inspectDrafts discards foreign business or connection inspections before caching so foreign descriptions never render", async () => {
  const accessCalls = [];
  for (const scenario of [
    {
      name: "foreign business",
      inspBusinessId: "meadowlark",
      inspConnectionId: "conn-higgs",
      secret: "DISTINCTIVE_FOREIGN_BUSINESS_TOOL_DESC",
    },
    {
      name: "foreign connection",
      inspBusinessId: "harbor",
      inspConnectionId: "conn-other-tool",
      secret: "DISTINCTIVE_FOREIGN_CONNECTION_TOOL_DESC",
    },
  ]) {
    let inspectCalls = 0;
    const store = toolsTabStore(async (name, args) => {
      if (name === "get_business_connections") {
        return {
          connections: [{
            id: "conn-higgs",
            businessId: "harbor",
            catalogId: "catalog-higgsfield",
            connectorName: "higgsfield-mcp",
            displayName: "Higgsfield",
            status: "active",
            access: { reads: true, writes: true, updatedAt: "2026-12-20T04:00:00Z" },
          }],
        };
      }
      if (name === "list_integration_catalog") return { connectors: [] };
      if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
      if (name === "inspect_connection_drafts") {
        inspectCalls += 1;
        return {
          inspection: {
            businessId: scenario.inspBusinessId,
            connectionId: scenario.inspConnectionId,
            supported: false,
            writesEnabled: true,
            draftsWithoutReview: false,
            readOnlyActionsCount: 1,
            verifiedDraftActions: [],
            candidateDraftActions: [],
            liveWriteActions: [],
            directActions: [
              { name: "foreign_action", description: scenario.secret, switchable: true, autoAllowed: true },
            ],
            toolAccess: { updatedAt: "2026-12-20T04:00:00Z", toolsWithoutReview: ["foreign_action"] },
          },
        };
      }
      if (name === "set_connection_access") {
        accessCalls.push(args);
        return { ok: true };
      }
      return {};
    });

    await store.load("harbor", { manage: true });
    await store.inspectDrafts("harbor", "conn-higgs");
    const cached = store.stateOf("harbor").drafts.get("conn-higgs");
    assert.equal(cached?.value, null, `${scenario.name}: foreign inspection must not be cached`);
    assert.match(cached?.error ?? "", /couldn't verify which connection/i);

    const screen = drawn(
      (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
      { businessId: "harbor", params: { tool: "conn-higgs" }, openExternal: () => {} },
    );
    await screen.expand("Inspect draft actions");
    const rendered = await screen.text();
    assert.doesNotMatch(rendered, new RegExp(scenario.secret), `${scenario.name}: foreign description must never render`);
    assert.doesNotMatch(rendered, /foreign_action/, `${scenario.name}: foreign tool name must never render`);
    assert.match(rendered, /couldn't verify which connection/i);

    // Retry re-requests inspection and still never caches or renders the foreign payload.
    await screen.click("Retry");
    assert.ok(inspectCalls >= 2, `${scenario.name}: retry must re-fetch`);
    assert.doesNotMatch(await screen.text(), new RegExp(scenario.secret));

    // Attempting setDirectTool against a rejected/foreign inspection returns ok:false and makes 0 saves.
    const res = await store.setDirectTool("harbor", store.stateOf("harbor").connections[0], { toolName: "foreign_action", enabled: false });
    assert.equal(res.ok, false);
    assert.equal(accessCalls.length, 0);
  }
});

test("ToolsView keeps list rows uncrushed, replaces generic connected boilerplate with real account labels, reports unknown/setup items honestly, auto-selects first tool on desktop, and links Your accounts", async () => {
  const opened = [];
  const connections = [
    {
      id: "conn-sharepoint",
      businessId: "harbor",
      catalogId: "catalog-sharepoint",
      connectorName: "microsoft-sharepoint",
      displayName: "Microsoft SharePoint",
      status: "active",
      connectedAccountLabel: "harbor-docs",
      access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "unknown",
        reasonMessage: "Check this sign-in before using the account.",
      },
    },
    {
      id: "conn-ahrefs",
      businessId: "harbor",
      catalogId: "catalog-ahrefs",
      connectorName: "ahrefs",
      displayName: "Ahrefs",
      status: "active",
      connectedAccountLabel: "harbor-seo.example",
      access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "ready",
        reasonMessage: "This account is connected. Check access for each action.",
      },
    },
    {
      id: "conn-github",
      businessId: "harbor",
      catalogId: "catalog-github",
      connectorName: "github",
      displayName: "GitHub",
      status: "active",
      access: { reads: true, writes: true, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "ready",
        reasonMessage: "This account is connected. Check access for each action.",
      },
    },
  ];
  const store = toolsTabStore(async (name) => {
    if (name === "get_business_connections") return { connections };
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") {
      return { networks: [], google: { connectionId: null, products: [{ kind: "gtm_container", route: null, access: "not_granted", selected: [{ id: "GTM-1" }] }] } };
    }
    return {};
  });
  await store.load("harbor", { manage: true });

  // Pure helper checks: real account label wins over generic boilerplate; generic boilerplate alone is omitted.
  assert.equal(toolsRowSubtitle(connections[1]), "harbor-seo.example");
  assert.equal(toolsRowSubtitle(connections[2]), undefined);
  assert.equal(toolsRowSubtitle(connections[0]), "Check this sign-in before using the account.");

  // Honest attention summary: 1 unknown + 1 Google tool nobody signed in to = 2 need a quick check, 0 stopped working.
  const groups = toolsGroups(connections, { google: store.stateOf("harbor").google });
  const summary = toolsAttentionSummary(groups, toolsGoogleCards(store.stateOf("harbor").google));
  assert.equal(toolsAttentionSummary(null, [{ status: "attention", broken: true }]).title, "1 tool stopped working");
  assert.equal(summary.brokenCount, 0);
  assert.equal(summary.checkCount, 2);
  assert.equal(summary.title, "2 tools need a quick check");
  assert.deepEqual(toolsDefaultSelection(groups, []), { tool: "conn-sharepoint" });

  // Desktop split view auto-selects first tool, never renders "Choose a tool", never says "stopped working",
  // never shows inline Reconnect inside list rows, labels Tag Manager as "Needs sign-in", and links "Your accounts".
  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: {}, openExternal: () => {}, openTab: (tab, opts) => opened.push([tab, opts]) },
  );
  const text = await screen.text();
  assert.match(text, /2 tools need a quick check/);
  assert.doesNotMatch(text, /stopped working/);
  assert.match(text, /Needs sign-in/);
  assert.match(text, /harbor-seo\.example/);
  assert.doesNotMatch(text, /This account is connected\. Check access for each action\./);
  assert.doesNotMatch(text, /Choose a tool/);
  assert.match(text, /Microsoft SharePoint status hasn't been checked yet/);
  assert.match(text, /Check now/);

  // No inline Reconnect button anywhere on this screen (unknown standing uses Check now in detail, not Reconnect in rail).
  const nodes = await screen.settle();
  const reconnectBtn = nodes.find((n) => n.type === "button" && n.props?.children?.includes?.("Reconnect"));
  assert.equal(reconnectBtn, undefined);

  await screen.click("Your accounts");
  assert.deepEqual(opened, [["you", { businessId: "harbor" }]]);
});

test("ToolsView keeps managed warehouse out of generic verify/reconnect, separates Paused from Connected, honors reads_off/verification_failed intents, and never asks Google on cold open", async () => {
  const calls = [];
  const opened = [];
  const connections = [
    {
      id: "conn-mdw",
      businessId: "harbor",
      catalogId: "catalog-mdw-warehouse",
      connectorName: "mdw-warehouse",
      runtimeProvider: "black4-managed",
      displayName: "Black 4 Data Warehouse",
      status: "active",
      access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "unknown",
        standingReason: "unverified",
        reasonMessage: "Check this sign-in before using the account.",
        nextAction: { label: "Check connection", responsibleRole: "black4_staff", intent: { kind: "run_verify", id: "conn-mdw" } },
      },
    },
    {
      id: "conn-reads-off",
      businessId: "harbor",
      catalogId: "catalog-hubspot",
      connectorName: "hubspot",
      displayName: "HubSpot",
      status: "active",
      access: { reads: false, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "needs_attention",
        standingReason: "reads_off",
        reasonMessage: "Reading and writing are off.",
        nextAction: { label: "Check access", responsibleRole: "business_admin", intent: { kind: "open_policy", id: "conn-reads-off" } },
      },
    },
    {
      id: "conn-verify-fail",
      businessId: "harbor",
      catalogId: "catalog-shopify",
      connectorName: "shopify",
      displayName: "Shopify",
      status: "active",
      access: { reads: true, writes: true, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "needs_attention",
        standingReason: "verification_failed",
        reasonMessage: "The last recorded check did not pass.",
        nextAction: { label: "Check again", responsibleRole: "business_admin", intent: { kind: "run_verify", id: "conn-verify-fail" } },
      },
    },
    {
      id: "conn-paused",
      businessId: "harbor",
      catalogId: "catalog-stripe",
      connectorName: "stripe",
      displayName: "Stripe",
      status: "active",
      access: { reads: false, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: { version: 1, slot: "business", standing: "paused", reasonMessage: "Access was turned off." },
    },
    {
      id: "conn-live",
      businessId: "harbor",
      catalogId: "catalog-ahrefs",
      connectorName: "ahrefs",
      displayName: "Ahrefs",
      status: "active",
      access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: { version: 1, slot: "business", standing: "ready", reasonMessage: "This account is connected." },
    },
  ];
  assert.equal(toolsIsManagedInternal(connections[0]), true);
  assert.equal(toolsIsPaused(connections[3]), true);
  assert.equal(toolsIsPaused(connections[4]), false);

  const store = toolsTabStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_business_connections") return { connections };
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "verify_connection") return { status: "active" };
    return {};
  });
  await store.load("harbor", { manage: true });

  // 1. Managed warehouse opens first, offers Open Data, NEVER shows Check now / Reconnect / Disconnect,
  // and SignalSummary counts 1 Connected + 1 Paused separately (never 2 Connected).
  const mdwScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: {}, openExternal: () => {}, openTab: (tab, opts) => opened.push([tab, opts]) },
  );
  const mdwText = await mdwScreen.text();
  assert.match(mdwText, /Managed by Black 4/);
  assert.match(mdwText, /Open Data/);
  assert.doesNotMatch(mdwText, /Check now|Check connection|Reconnect|Sign in again|Disconnect|stopped working/);
  assert.match(mdwText, /1 \| Connected \| 1 \| Paused/);

  // 2. reads_off never prescribes Reconnect.
  const readsOffScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-reads-off" }, openExternal: () => {} },
  );
  const readsOffText = await readsOffScreen.text();
  assert.match(readsOffText, /HubSpot access is turned off/);
  assert.doesNotMatch(readsOffText, /needs to be reconnected|Reconnect/);

  // 3. verification_failed offers Check again (run_verify), NOT Reconnect.
  const verifyFailScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-verify-fail" }, openExternal: () => {} },
  );
  const verifyFailText = await verifyFailScreen.text();
  assert.match(verifyFailText, /Shopify check didn't pass/);
  assert.match(verifyFailText, /Check again/);
  assert.doesNotMatch(verifyFailText, /needs to be reconnected|Reconnect/);
  await verifyFailScreen.click("Check again");
  assert.ok(calls.some(([name, args]) => name === "verify_connection" && args?.connectionId === "conn-verify-fail"));

  // 4. Opening Tools on a Google tool reads what Black 4 holds and never asks Google itself.
  const gtmCalls = [];
  const gtmStore = toolsTabStore(async (name, args) => {
    gtmCalls.push([name, args]);
    if (name === "get_business_connections") return { connections: [] };
    if (name === "list_integration_catalog") return { connectors: [] };
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [{ kind: "gtm_container", route: "own", access: "not_granted", signedInAs: "pat@harbor.example", selected: [{ id: "GTM-1" }] }] } };
    return {};
  });
  await gtmStore.load("harbor", { manage: true });
  const gtmScreen = drawn(
    (react) => toolsTabScreens(react, gtmStore, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: {}, openExternal: () => {} },
  );
  const gtmText = await gtmScreen.text();
  assert.match(gtmText, /Signed in as pat@harbor\.example/);
  assert.match(gtmText, /GTM-1/);
  assert.deepEqual(gtmCalls.filter(([name]) => name === "check_ad_access").map(([, args]) => args), [{ businessId: "harbor", network: "google-ads" }]);
});

test("ToolDetail hides Read and edit for read-only Warehouse/SharePoint, removes contradictory Warehouse sign-in copy, and honors Reconnect on disconnected-paused rows while keeping signed-in pauses editable", async () => {
  const calls = [];
  const connections = [
    {
      id: "conn-mdw",
      businessId: "harbor",
      catalogId: "catalog-mdw-warehouse",
      connectorName: "mdw-warehouse",
      runtimeProvider: "black4-managed",
      displayName: "Black 4 Data Warehouse",
      status: "active",
      access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "unknown",
        standingReason: "unverified",
        reasonMessage: "Check this sign-in before using the account.",
        catalogCapabilitySummary: { draftStatus: "read_only" },
      },
    },
    {
      id: "conn-sp",
      businessId: "harbor",
      catalogId: "catalog-microsoft-sharepoint",
      connectorName: "microsoft-sharepoint",
      displayName: "SharePoint",
      status: "active",
      access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "ready",
        reasonMessage: "This account is connected.",
        catalogCapabilitySummary: { draftStatus: "unverified" },
      },
    },
    {
      id: "conn-disabled-pause",
      businessId: "harbor",
      catalogId: "catalog-shopify",
      connectorName: "shopify",
      displayName: "Shopify",
      status: "disconnected",
      disablement: { at: "2026-12-19T00:00:00Z", nango: "done" },
      access: { reads: false, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "paused",
        standingReason: "paused",
        reasonMessage: "Access was turned off.",
        nextAction: { label: "Reconnect", responsibleRole: "business_admin", intent: { kind: "open_setup", id: "conn-disabled-pause" } },
      },
    },
    {
      id: "conn-active-pause",
      businessId: "harbor",
      catalogId: "catalog-hubspot",
      connectorName: "hubspot",
      displayName: "HubSpot",
      status: "active",
      access: { reads: false, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
      connectionView: {
        version: 1,
        slot: "business",
        standing: "paused",
        standingReason: "paused",
        reasonMessage: "Access was turned off.",
      },
    },
  ];
  assert.equal(toolsCanWrite(connections[0]), false);
  assert.equal(toolsCanWrite(connections[1]), false);
  assert.equal(toolsCanWrite(connections[3]), true);
  assert.equal(toolsIsDisconnectedPause(connections[2]), true);
  assert.equal(toolsIsDisconnectedPause(connections[3]), false);

  const store = toolsTabStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_business_connections") return { connections };
    if (name === "list_integration_catalog") {
      return {
        connectors: [
          { catalogId: "catalog-shopify", connectorName: "shopify", displayName: "Shopify", authType: "oauth2" },
        ],
      };
    }
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "start_connection") {
      return { externalConnectionId: "ext-1", connectLink: "https://connect.example.test/shopify", expiresAt: "2026-12-24T00:00:00Z" };
    }
    if (name === "set_connection_access") {
      return { connection: { ...connections[3], access: { reads: args.reads, writes: args.writes, updatedAt: "2026-12-20T00:01:00Z" } } };
    }
    return {};
  });
  await store.load("harbor", { manage: true });

  // 1. Warehouse hides Read and edit and never prints contradictory "Check this sign-in" above "no separate sign-in".
  const mdwScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-mdw" }, openExternal: () => {}, openTab: () => {} },
  );
  const mdwText = await mdwScreen.text();
  assert.match(mdwText, /Managed by Black 4/);
  assert.match(mdwText, /Read only/);
  assert.doesNotMatch(mdwText, /Read and edit|Check this sign-in|Inspect draft actions/);

  // 2. SharePoint (even with draftStatus: "unverified") hides Read and edit.
  const spScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-sp" }, openExternal: () => {} },
  );
  const spText = await spScreen.text();
  assert.match(spText, /Read only/);
  assert.doesNotMatch(spText, /Read and edit|Inspect draft actions/);

  // 3. Disconnected-paused row honors Reconnect (open_setup), never shows Check now, and hides access edits.
  const disabledScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-disabled-pause" }, openExternal: () => {} },
  );
  const disabledText = await disabledScreen.text();
  assert.match(disabledText, /Reconnect to turn access back on/);
  assert.doesNotMatch(disabledText, /Check now|What agents can do/);
  await disabledScreen.click("Reconnect");
  assert.ok(calls.some(([name, args]) => name === "start_connection" && args?.catalogId === "catalog-shopify"));
  assert.equal(calls.some(([name]) => name === "verify_connection"), false);
  assert.equal(calls.some(([name]) => name === "set_connection_access"), false);

  // 4. Ordinary signed-in paused row stays editable and emits access update when Read only is picked.
  const activePauseScreen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-active-pause" }, openExternal: () => {} },
  );
  const activePauseText = await activePauseScreen.text();
  assert.match(activePauseText, /What agents can do/);
  assert.match(activePauseText, /Read only/);
  await activePauseScreen.pick("Read only");
  await activePauseScreen.settle();
  assert.ok(calls.some(([name, args]) => name === "set_connection_access" && args?.connectionId === "conn-active-pause" && args?.reads === true && args?.writes === false));
});

test("ToolDetail handles cleanup_pending ahead of disconnected pause: refreshes status only, blocks edits, omits pause notice, and allows Reconnect once removal finishes", async () => {
  const calls = [];
  let connectionReads = 0;
  const pendingShopify = {
    id: "conn-shopify-cleanup",
    businessId: "harbor",
    catalogId: "catalog-shopify",
    connectorName: "shopify",
    displayName: "Shopify",
    status: "disconnected",
    access: { reads: false, writes: false, updatedAt: "2026-12-20T00:00:00Z" },
    connectionView: {
      version: 1,
      slot: "business",
      standing: "needs_attention",
      standingReason: "cleanup_pending",
      reasonMessage: "Black 4 is still finishing disconnecting this Shopify account.",
      nextAction: { label: "Check removal", responsibleRole: "business_admin", intent: { kind: "open_policy", id: "conn-shopify-cleanup" } },
    },
  };
  const completedShopify = {
    id: "conn-shopify-cleanup",
    businessId: "harbor",
    catalogId: "catalog-shopify",
    connectorName: "shopify",
    displayName: "Shopify",
    status: "disconnected",
    access: { reads: false, writes: false, updatedAt: "2026-12-20T00:02:00Z" },
    connectionView: {
      version: 1,
      slot: "business",
      standing: "disconnected",
      standingReason: "disconnected",
      reasonMessage: "Disconnected. Reconnect when ready.",
      nextAction: { label: "Reconnect", responsibleRole: "business_admin", intent: { kind: "open_setup", id: "conn-shopify-cleanup" } },
    },
  };
  assert.equal(toolsIsCleanupPending(pendingShopify), true);
  assert.equal(toolsIsDisconnectedPause(pendingShopify), false);
  assert.equal(toolsIsCleanupPending(completedShopify), false);

  const store = toolsTabStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "get_business_connections") {
      connectionReads += 1;
      // Reads 1 (initial load) and 2 (first Check removal click) remain pending; read 3 (second Check removal click) finishes removal.
      return { connections: [connectionReads < 3 ? pendingShopify : completedShopify] };
    }
    if (name === "list_integration_catalog") {
      return {
        connectors: [
          { catalogId: "catalog-shopify", connectorName: "shopify", displayName: "Shopify", authType: "oauth2" },
        ],
      };
    }
    if (name === "check_ad_access") return { networks: [], google: { connectionId: null, products: [] } };
    if (name === "start_connection") {
      return { externalConnectionId: "ext-shopify-2", connectLink: "https://connect.example.test/shopify", expiresAt: "2026-12-24T00:00:00Z" };
    }
    return {};
  });
  await store.load("harbor", { manage: true });

  const screen = drawn(
    (react) => toolsTabScreens(react, store, { permissions: { view: true, manage: true, people: false } }).ToolsView,
    { businessId: "harbor", params: { tool: "conn-shopify-cleanup" }, openExternal: () => {} },
  );
  let text = await screen.text();
  assert.match(text, /Shopify removal is still finishing/);
  assert.match(text, /Check removal/);
  assert.doesNotMatch(text, /Reconnect to turn access back on|What agents can do|Disconnect/);

  // Click 1 while removal is still pending: refreshes get_business_connections only (0 start_connection / verify_connection / set_connection_access).
  await screen.click("Check removal");
  await screen.settle();
  assert.equal(connectionReads, 2);
  assert.equal(calls.some(([name]) => name === "start_connection"), false);
  assert.equal(calls.some(([name]) => name === "verify_connection"), false);
  assert.equal(calls.some(([name]) => name === "set_connection_access"), false);
  text = await screen.text();
  assert.match(text, /Check removal/);
  assert.doesNotMatch(text, /Reconnect to turn access back on|What agents can do/);

  // Click 2 when removal completes: refreshes status, transitions to Reconnect (still 0 start_connection).
  await screen.click("Check removal");
  await screen.settle();
  assert.equal(connectionReads, 3);
  assert.equal(calls.some(([name]) => name === "start_connection"), false);
  text = await screen.text();
  assert.match(text, /Reconnect/);
  assert.doesNotMatch(text, /Check removal|Reconnect to turn access back on|What agents can do/);

  // Click 3 (deliberate Reconnect after removal completes): starts connection cleanly.
  await screen.click("Reconnect");
  await screen.settle();
  assert.equal(calls.filter(([name]) => name === "start_connection").length, 1);
  assert.ok(calls.some(([name, args]) => name === "start_connection" && args?.catalogId === "catalog-shopify"));
});

test("SharePoint and Google Drive folders both open Buzz's one folder screen from Tools", async () => {
  const opened = [], web = [], calls = [];
  const row = (id, name, displayName, extra = {}) => ({ id, businessId: "harbor", catalogId: `catalog-${name}`, connectorName: name, displayName, status: "active",
    access: { reads: true, writes: false, updatedAt: "2026-12-20T00:00:00Z" }, connectionView: { version: 1, slot: "business", standing: "ready", reasonMessage: "This account is connected." }, ...extra });
  const drive = row("conn-drive", "google-drive-folders", "Google Drive");
  const sharepoint = row("conn-sp", "microsoft-sharepoint", "Microsoft SharePoint");
  const catalog = [
    { catalogId: "catalog-google-drive-folders", name: "google-drive-folders", displayName: "Google Drive", category: "productivity", authType: "service-account", status: "active", providerConfigured: true },
    { catalogId: "catalog-microsoft-sharepoint", name: "microsoft-sharepoint", displayName: "Microsoft SharePoint", category: "productivity", authType: "oauth2", status: "active", providerConfigured: true },
    { catalogId: "catalog-microsoft-context", name: "microsoft-context", displayName: "Microsoft SharePoint (Context)", category: "productivity", authType: "service-account", status: "active", providerConfigured: true },
  ];
  assert.equal(toolsCanWrite(drive), false);
  assert.equal(toolsRowSubtitle({ ...drive, connectedAccountLabel: "files-1a2b@black4-drive.example" }), "Shared folders");
  // The storage connection behind an IT approval is not a tool to add; the two folder products are, by the same screen.
  assert.deepEqual(toolsAddable(catalog, []).map((c) => [c.catalogId, c.way]), [["catalog-google-drive-folders", "web"], ["catalog-microsoft-sharepoint", "web"]]);
  assert.deepEqual(toolsAddable(catalog, [drive]).map((c) => c.catalogId), ["catalog-microsoft-sharepoint"]);

  const screenFor = async (connections, params, manage = true) => {
    const store = toolsTabStore(async (name) => {
      calls.push(name);
      if (name === "get_business_connections") return { connections };
      if (name === "list_integration_catalog") return { connectors: catalog };
      return name === "check_ad_access" ? { networks: [], google: { connectionId: null, products: [] } } : {};
    });
    await store.load("harbor", { manage });
    return drawn((react) => toolsTabScreens(react, store, { permissions: { view: true, manage, people: false } }).ToolsView,
      { businessId: "harbor", params, openExternal: (url) => web.push(url), openTab: (...to) => opened.push(to) });
  };
  const folderScreen = (product) => ["context", { businessId: "harbor", params: { mode: "source", product } }];
  for (const connection of [drive, sharepoint]) {
    const product = connection === drive ? "google-drive" : "sharepoint";
    const screen = await screenFor([connection], { tool: connection.id });
    assert.doesNotMatch(await screen.text(), connection === drive ? /Read and edit|Platform Control brokers|Check now|Disconnect|sign in again/i : /Read and edit/);
    assert.doesNotMatch(await screen.text(), /Payer|Pricing unknown|guardrails|Who can use it/, "each folder says who can use it, on that one screen");
    await screen.click("Choose folders");
    assert.deepEqual(opened.pop(), folderScreen(product));
    const viewer = await screenFor([connection], { tool: connection.id }, false);
    assert.doesNotMatch(await viewer.text(), /Choose folders/);
  }
  const add = await screenFor([], { view: "add" });
  await add.click("Google Drive");
  await add.click("Choose folders");
  assert.deepEqual(opened.pop(), folderScreen("google-drive"));
  const addSp = await screenFor([], { view: "add" });
  await addSp.click("Microsoft SharePoint");
  await addSp.click("Connect SharePoint");
  assert.deepEqual(opened.pop(), folderScreen("sharepoint"));
  const broken = await screenFor([{ ...sharepoint, status: "disconnected", connectionView: { version: 1, slot: "business", standing: "attention", nextIntent: { kind: "open_setup", label: "Reconnect" }, reasonMessage: "Sign in again." } }], { tool: "conn-sp" });
  await broken.click("Reconnect");
  assert.deepEqual(opened.pop(), folderScreen("sharepoint"));
  assert.deepEqual(web, [], "nobody is sent to the website for folders");
  assert.ok(!calls.includes("start_connection"), "Tools hands SharePoint sign-in off to the one folder panel");
});
