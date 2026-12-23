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

  const guideHandoff = connectionHandoff({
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
  });
  assert.equal(guideHandoff?.headline, "Need IT approval for Microsoft 365?");
  assert.equal(guideHandoff?.requestedAccess, "Read-only mail and calendar");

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
  assert.equal(workspaceCanSee({ kind: "customer", businesses: [{ businessId: "meadowlark", permissions: [] }] }, "meadowlark", "you"), true);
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
    if (name === "list_treg_resources") return { logins: [] };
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
  assert.match(rendered, /Gmail, Calendar, Drive, Docs, Sheets and Slides/);
  assert.match(rendered, /Google asks for read and edit permissions up front/);
  assert.match(rendered, /Black 4 starts read-only until you turn changes on here/);
  assert.match(rendered, /does not connect company Google tools/);
});

test("ToolsView AddTool shows For this business scope preview and setupSpec guide before sign-in", async () => {
  const catalogBusinessIds = [];
  const store = toolsTabStore(async (name, args) => {
    if (name === "get_business_connections") return { connections: [] };
    if (name === "list_treg_resources") return { logins: [] };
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
  let listeners = new Set();
  const fakeStore = {
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    revision: 1,
    businessState: () => ({ source: { mode: "black4", steps: [] }, sourceLoading: false, sourceError: null }),
    loadSource: async () => {},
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
    syncSource: async () => {},
  };
  const screen = drawn(
    (react) => contextSourceScreens(react, fakeStore).ContextSourceView,
    { businessId: "meadowlark", businessName: "Meadowlark", permissions: { view: true, connect: true, sync: true }, onCopyLink: async (text) => { copied.push(text); }, openExternal: (url) => opened.push(url) },
  );
  const rendered = await screen.text();
  assert.match(rendered, /Ask IT to grant the Operations site/);
  assert.match(rendered, /Your SharePoint Admin/);
  await screen.click("Copy message for IT");
  assert.equal(copied[0], "Please approve Black 4 on the Operations SharePoint site.");
  await screen.click("Continue");
  assert.deepEqual(opened, ["https://app.black4.ai/businesses/meadowlark/context?inbox=sharepoint"]);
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
  assert.match(detailText, /Choose Google services/);
  assert.match(detailText, /Available Black 4 tools/);
  assert.match(detailText, /Gmail.*Available/);
  assert.match(detailText, /Docs.*Not granted/);
  assert.match(detailText, /including sending mail/);
  assert.match(detailText, /resets your access switch below to read-only/);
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
  assert.match(rendered, /Calendar.*Available/);
  assert.match(rendered, /Gmail.*Not granted/);
  assert.match(rendered, /make changes through the checked tools \(Calendar\)\./);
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
    if (name === "list_treg_resources") return { logins: [] };
    if (name === "inspect_connection_drafts") {
      return {
        inspection: {
          readOnlyActionsCount: 2,
          verifiedDraftActions: [],
          liveWriteActions: [{ name: "publish_page" }],
          candidateDraftActions: [],
          toolAccess: { updatedAt: "2026-12-20T01:00:00Z", toolsWithoutReview },
          directActions: [
            { name: "create_draft_page", description: "Stage a draft page", autoAllowed: toolsWithoutReview.includes("create_draft_page") },
            { name: "stage_banner", description: "Stage a draft banner", autoAllowed: toolsWithoutReview.includes("stage_banner") },
          ],
        },
      };
    }
    if (name === "set_connection_access") {
      accessCalls.push(args);
      toolsWithoutReview = args.toolsWithoutReview ?? toolsWithoutReview;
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
  assert.equal(accessCalls[0].expectedUpdatedAt, "2026-12-20T01:00:00Z");

  await screen.click("Disconnect");
  assert.match(await screen.text(), /Previously imported pages stay in Context\./);
});

test("AddTool offers a one-click jump to You for personal Google/Microsoft tools and shows on-demand explanations", async () => {
  const opened = [];
  const store = toolsTabStore(async (name) => {
    if (name === "get_business_connections") return { connections: [] };
    if (name === "list_treg_resources") return { logins: [] };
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
    if (name === "list_treg_resources") return { logins: [] };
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
