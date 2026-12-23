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
  toolsStatus,
  toolsGroups,
  toolsAddable,
  youAccounts,
  workspaceCanSee,
} from "../plugins/black4/plugin.js";

const copy = join(mkdtempSync(join(tmpdir(), "conn-v1-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { toolsTabStore, toolsTabScreens, youTabStore, youTabScreens };`);
const { toolsTabStore, toolsTabScreens, youTabStore, youTabScreens } = await import(pathToFileURL(copy));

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
