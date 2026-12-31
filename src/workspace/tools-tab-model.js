// ---- Black 4 Tools: what a business's connections say, in a person's words ----
// Zero React, zero network. Platform Control decides who may read or change a
// connection; this only chooses what to show and which sign-ins start in Buzz.

// Google is one connection with a sign-in for each tool, since one person may open Analytics and another Search Console.
// `tool` and `kind` are Black 4's names for each. Google Ads takes no sign-in: the account is linked to Black 4's.
const TOOLS_GOOGLE_ID = "catalog-google-marketing";
const TOOLS_GOOGLE = Object.freeze([
  { provider: "google-analytics", tool: "analytics", kind: "ga4_property", label: "Google Analytics", what: "Website traffic, pages, events and purchases.", unit: "property", units: "properties" },
  { provider: "google-search-console", tool: "searchConsole", kind: "gsc_site", label: "Search Console", what: "How your sites show up in Google Search.", unit: "site", units: "sites" },
  { provider: "google-tag-manager", tool: "tagManager", kind: "gtm_container", label: "Tag Manager", what: "The tags that measure your websites.", unit: "container", units: "containers" },
  { provider: "google-ads", tool: "ads", kind: "google_ads_customer", label: "Google Ads", what: "Campaigns, spend and results.", unit: "account", units: "accounts" },
]);
// Reconnecting one of these names the exact account; any other tool has one per business.
const TOOLS_BY_ACCOUNT = new Set(["catalog-linkedin-member", "catalog-linkedin-social", "catalog-x-social", "catalog-salesforce"]);
// One key for each website, so a business can add another.
const TOOLS_BY_SITE = new Set(["catalog-wordpress", "catalog-woocommerce"]);
// These take a key or a sign-in, and the sign-in is the easier one.
const TOOLS_SIGNIN_TOO = new Set(["catalog-prismic-mcp"]);
// One thing to know before the sign-in opens. `at` is the call that carries the answer.
const TOOLS_QUESTIONS = Object.freeze({
  "catalog-jira": { key: "jiraSiteUrl", at: "finish", label: "Your Jira address", placeholder: "yourcompany.atlassian.net", why: "Agents can read only this site.",
    wrong: "Enter your Jira Cloud address, such as yourcompany.atlassian.net.",
    read: (text) => { const name = /^(?:https:\/\/)?([a-z0-9-]+)(?:\.atlassian\.net(?:[/?#].*)?)?$/i.exec(text)?.[1]; return name ? `https://${name.toLowerCase()}.atlassian.net` : null; } },
  "catalog-prismic-mcp": { key: "prismicRepository", at: "finish", label: "Your Prismic repository", placeholder: "your-repository", why: "Agents can use only this repository.",
    wrong: "Enter the repository's name, the first part of its prismic.io address.",
    read: (text) => { const name = /^(?:https:\/\/)?([a-z0-9][a-z0-9-]{0,62})(?:(?:\.cdn)?\.prismic\.io(?:[/?#].*)?)?$/i.exec(text)?.[1]; return name ? name.toLowerCase() : null; } },
  "catalog-salesforce": { key: "salesforceEnvironment", at: "start", label: "Which Salesforce is it?", choices: [
    { id: "production", title: "Live", description: "The org your company works in." },
    { id: "sandbox", title: "Sandbox", description: "A test copy of your org." }],
    // Either way goes through an app in the company's own Salesforce, so its admin has something to do first.
    ways: { key: "salesforceAuthFlow", label: "Who should agents work as?", choices: [
      { id: "browser", title: "Whoever signs in", description: "Someone signs in to Salesforce on the next page." },
      { id: "client_credentials", title: "A user your admin picks", description: "Nobody signs in. The app itself is trusted." }] },
    setup: (way) => ({ whoCanCreate: "A Salesforce admin, once.", steps: [
      "In Salesforce Setup, open External Client App Manager and make an app named Black 4. Set Distribution State to Local.",
      way === "client_credentials"
        ? "Turn on OAuth with the callback URL https://api.nango.dev/oauth/callback and the scope api. Turn on Client Credentials Flow, then under Policies set Run As to the user agents should work as. Give that user only the access agents need."
        : "Turn on OAuth with the callback URL https://api.nango.dev/oauth/callback and the scopes api, id, openid and refresh_token. Require the secret for the Web Server and Refresh Token flows.",
      "Connect below. On the page that opens, enter the app's Consumer Key as Client ID, its Consumer Secret as Client Secret, and your Salesforce address as Hostname, such as yourcompany.my.salesforce.com. A new app can take 30 minutes to start working."] }) },
});
/** What a new sign-in to this tool has to know first, or null. */
export const toolsQuestion = (catalogId) => TOOLS_QUESTIONS[catalogId] ?? null;
/** A typed or pasted answer as the server takes it: { value } or { problem }. */
export function toolsAnswer(catalogId, text) {
  const question = toolsQuestion(catalogId), given = String(text ?? "").trim();
  if (!question) return { value: null, problem: null };
  const value = question.choices ? (question.choices.some((choice) => choice.id === given) ? given : null) : given ? question.read(given) : null;
  return { value, problem: value || !given ? null : question.wrong ?? "Choose one to continue." };
}
// Which tools have more to set than reading and editing, by what it is.
const TOOLS_SETTINGS = Object.freeze({ ahrefs: "websites", gitlab: "groups", ...Object.fromEntries(
  ["x-social", "meta-social", "linkedin-social", "linkedin-member", "linkedin-ads", "x-ads", "meta-ads", "meta-ads-mcp", "reddit-ads", "youtube"].map((name) => [name, "social"])) });
export const toolsSettingsKind = (connection) => TOOLS_SETTINGS[connection?.connectorName] ?? null;
// Each kind of act in a person's words; Black 4's own label stands in for one that is new.
const TOOLS_ACTIONS = Object.freeze({ read: "See posts and results", publish: "Publish posts", edit_delete: "Edit or delete posts", engage: "Reply and react", moderate: "Moderate comments",
  lists: "Manage lists", profile: "Change the profile", direct_message: "Send direct messages", ads_read: "See ads and results", ads_mutate: "Change ads or spend" });
export const toolsActionName = (row) => TOOLS_ACTIONS[row?.action] ?? row?.label ?? "Something else";
const TOOLS_ACCOUNTS = Object.freeze({ facebook_page: "Facebook page", instagram_business_account: "Instagram account", linkedin_organization: "Company page", linkedin_member: "Personal profile",
  x_account: "X account", youtube_channel: "YouTube channel", meta_ad_account: "Ad account", linkedin_ad_account: "Ad account", reddit_ad_account: "Ad account", x_ad_account: "Ad account" });
/** What an account is, since a page and an Instagram account often share a name. */
export const toolsAccountKind = (row) => TOOLS_ACCOUNTS[row?.type] ?? null;
const TOOLS_MODES = Object.freeze([{ id: "automatic", label: "Allowed", tone: "good" }, { id: "approval_required", label: "Ask first", tone: "attention" }, { id: "disabled", label: "Never", tone: "off" }]);
/** Whether a social/ads action family is a live write/publish that requires an approved Review through call_provider. */
export const toolsSocialActionRequiresReview = (action) => action !== "read" && action !== "ads_read";
/** Honest per-row explanation for a social/ads action policy so "Allowed" never contradicts the live Review gate. */
export function toolsSocialActionHint(row) {
  if (!row) return undefined;
  if (row.locked) return row.locked;
  if (toolsSocialActionRequiresReview(row.action)) {
    if (row.mode === "disabled") return "Blocked — even an approved Review cannot run this.";
    if (row.mode === "approval_required") return "Always asks in Reviews first.";
    return "Policy allows this action; live changes still ask in Reviews first.";
  }
  return row.mode === "disabled" ? "Blocked." : "Look action — runs without a Review.";
}
/** Plain-English completion notice after a browser sign-in finishes, agreeing with the actual publish/Review gate. */
export function toolsConnectNotice(signIn, connection) {
  const label = signIn?.label || toolsName(connection?.displayName);
  const connectionId = connection?.id;
  const missingScope = connection?.scopeStatus?.status === "missing_scope"
    || connection?.connectionView?.standingReason === "missing_scope";
  if (missingScope) {
    return {
      tone: "problem",
      text: `${label} is connected, but some permissions weren't granted. Reconnect it if agents need them.`,
      connectionId,
      choose: false,
      missingScope: true,
    };
  }
  const choose = Boolean(!signIn?.connectionId && toolsSettingsKind(connection) === "social" && connection?.access?.writes === true);
  return {
    tone: "done",
    text: `${label} is connected.`,
    ...(choose ? { detail: "Choose which accounts agents can use and which actions are on. Publishing or changing anything live still asks in Reviews first." } : {}),
    connectionId,
    choose,
  };
}
const TOOL_CARD_BUCKET_META = Object.freeze([
  { kind: "look", title: "Look", subtitle: "Read or measure. No yes needed." },
  { kind: "draft", title: "Draft", subtitle: "Make or edit a native draft — nothing goes live." },
  { kind: "publish", title: "Publish", subtitle: "Goes live or changes something live. One Review each." },
]);
/** Resolve a connector's canonical 3b toolCard from the catalog by connector name (or catalogId), keeping direct toolCard compatible. */
export function toolsCatalogCard(record, catalog = null) {
  if (record?.toolCard && typeof record.toolCard === "object") return record.toolCard;
  if (!record || !Array.isArray(catalog) || !catalog.length) return null;
  const name = String(record.connectorName ?? record.name ?? "").trim().toLowerCase();
  const catalogId = String(record.catalogId ?? "").trim();
  const match = catalog.find((entry) => {
    if (!entry || typeof entry !== "object") return false;
    if (name && String(entry.name ?? "").trim().toLowerCase() === name) return true;
    return Boolean(catalogId && String(entry.catalogId ?? "").trim() === catalogId);
  });
  return match?.toolCard && typeof match.toolCard === "object" ? match.toolCard : null;
}
/** Canonical 3b Look / Draft / Publish card normalized for Buzz Tools (both connected tools and catalog entries).
 * Unknown action kinds fail closed to Publish. Returns null when the server did not include a toolCard. */
export function toolsCardSummary(record, { catalog = null, access = null, canWrite = null } = {}) {
  const raw = toolsCatalogCard(record, catalog) ?? (Array.isArray(record?.actions) && typeof record?.what === "string" ? record : null);
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.actions)) return null;
  const what = String(raw.what ?? "").trim();
  const unproven = raw.unproven === true;
  const grouped = { look: [], draft: [], publish: [] };
  let hasMoney = false;
  let hasBlockedDrafts = false;
  for (const item of raw.actions) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id ?? "").trim();
    const name = String(item.name ?? id).trim();
    if (!name) continue;
    const kind = item.kind === "look" || item.kind === "draft" || item.kind === "publish" ? item.kind : "publish";
    const money = item.money === true;
    const blocked = item.blocked === true;
    if (money) hasMoney = true;
    if (kind === "draft" && blocked) hasBlockedDrafts = true;
    grouped[kind].push({ id: id || name, name, kind, money, blocked });
  }
  const counts = { look: grouped.look.length, draft: grouped.draft.length, publish: grouped.publish.length, total: grouped.look.length + grouped.draft.length + grouped.publish.length };
  if (!counts.total && !what) return null;
  const readOnly = !unproven && counts.look > 0 && counts.draft === 0 && counts.publish === 0;
  const effectiveFor = (kind, items) => {
    if (!access) return null;
    const paused = access.reads === false && access.writes === false;
    if (kind === "look") return access.reads === false ? { label: "Paused", tone: "off" } : { label: "Allowed", tone: "good" };
    if (canWrite === false) return { label: "Read-only tool", tone: "off" };
    if (paused) return { label: "Paused", tone: "off" };
    if (access.writes !== true) return { label: "Read only", tone: "off" };
    if (kind === "draft") {
      if (access.draftsWithoutReview === false) return { label: "Ask first", tone: "attention" };
      if (items.length && items.every((item) => item.blocked)) return { label: "Ask first today", tone: "attention" };
      return { label: "Allowed", tone: "good" };
    }
    return { label: "Ask first", tone: "attention" };
  };
  const buckets = TOOL_CARD_BUCKET_META
    .filter(({ kind }) => grouped[kind].length > 0)
    .map((meta) => ({
      ...meta,
      items: grouped[meta.kind],
      effective: effectiveFor(meta.kind, grouped[meta.kind]),
    }));
  const summaryParts = readOnly
    ? ["Look only"]
    : [
        counts.look ? `Look (${counts.look})` : null,
        counts.draft ? `Draft (${counts.draft})` : null,
        counts.publish ? `Publish (${counts.publish})` : null,
      ].filter(Boolean);
  return {
    what,
    unproven,
    readOnly,
    hasMoney,
    hasBlockedDrafts,
    counts,
    buckets,
    summaryLine: summaryParts.join(" · "),
  };
}
/** Plain-English explanation shown on a read-only connection so people with Edit access know why agents still cannot write. */
export function toolsReadOnlyExplanation(connection, catalog = null) {
  if (!connection || toolsCanWrite(connection, catalog)) return null;
  const label = toolsName(connection.displayName);
  return `${label} only connects read only in Black 4. Even people with Edit access can only look things up here — agents cannot make changes.`;
}
/** Distinguishes connected, verified, and permitted states for one tool connection. */
export function toolsConnectionFacts(connection, { catalog = null, canWrite = toolsCanWrite(connection, catalog), standing = connectionStanding(connection) } = {}) {
  if (!connection) return null;
  const accountLabel = String(connection.connectedAccountLabel ?? "").trim() || null;
  const owner = connection.connectionView?.accountOwner === "black4"
    ? "Black 4's sign-in"
    : connection.connectionView?.accountOwner === "customer"
      ? "Your company's sign-in"
      : null;
  const connected = connection.status === "disconnected"
    ? "Disconnected"
    : [accountLabel || "Signed in", owner].filter(Boolean).join(" · ");
  const verifiedAt = connection.connectionView?.checkedAt ?? connection.lastVerifiedAt ?? null;
  const verified = connection.authFailure
    ? "Last sign-in failed"
    : standing.reason === "verification_failed"
      ? "Last check did not pass"
      : !verifiedAt || standing.reason === "unverified"
        ? "Not verified yet"
        : `Verified ${reviewsTabFormatAge(verifiedAt)}`;
  const missingScope = connection.scopeStatus?.status === "missing_scope" || standing.reason === "missing_scope";
  const permittedParts = [
    toolsAccessWords(connection.access),
    !canWrite ? "Read-only tool" : null,
    missingScope ? "Some permissions missing" : null,
  ].filter(Boolean);
  return {
    connected,
    verified,
    permitted: permittedParts.join(" · "),
    isVerified: Boolean(verifiedAt && !connection.authFailure && standing.reason !== "verification_failed" && standing.reason !== "unverified"),
    missingScope,
  };
}
/** How many acts are allowed, asked about first and never done, leaving out what there is none of. */
export function toolsModeCounts(actions) {
  return TOOLS_MODES.map((mode) => ({ ...mode, count: (actions ?? []).filter((row) => row.mode === mode.id).length })).filter((mode) => mode.count);
}
/** A typed website as Black 4 takes it: { value } or { problem }. */
export function toolsWebsite(text, held = []) {
  const given = String(text ?? "").trim();
  if (!given) return { value: null, problem: null };
  const host = /^(?:https?:\/\/)?([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:[/?#].*)?$/i.exec(given)?.[1]?.toLowerCase();
  if (!host) return { value: null, problem: "Enter a web address, such as example.com." };
  const bare = (name) => toolsResourceName(name).toLowerCase().replace(/^www\./, "").replace(/\/.*$/, "");
  if (held.some((site) => bare(site.url) === bare(host))) return { value: null, problem: "That website is already here." };
  return { value: `https://${host}`, problem: null };
}
const TOOLS_CATEGORIES = Object.freeze({ ads: "Marketing", marketing: "Marketing", social: "Social", ecommerce: "Online store", crm: "Customers and sales", cms: "Website",
  productivity: "Work", workspace: "Work", "knowledge-base": "Work", engineering: "Engineering", creative: "Creative", erp: "Operations", finance: "Operations",
  communication: "Messaging", channels: "Messaging", analytics: "Analytics" });
const toolsPlural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** What this person may do with the business's tools. Authoritative `screens[businessId].can` wins when present. */
export function toolsPermissions(account, businessId) {
  if (typeof workspaceCan === "function") {
    const has = (permission) => workspaceCan(account, businessId, permission);
    return { view: has("connections:view") || has("connections:manage"), manage: has("connections:manage"), people: has("users:manage") };
  }
  if (account?.kind === "staff") return { view: true, manage: true, people: true };
  const row = Array.isArray(account?.businesses) ? account.businesses.find((b) => b?.businessId === businessId) : null;
  const held = Array.isArray(row?.permissions) ? row.permissions : [];
  const has = (permission) => row?.admin === true || held.includes(permission);
  return { view: has("connections:view") || has("connections:manage"), manage: has("connections:manage"), people: has("users:manage") };
}

/** "Klaviyo (MCP)" and "Meta Ads REST" name our plumbing; people know the product. */
export function toolsName(name) {
  return String(name ?? "").replace(/\s*\((?:remote )?(?:mcp|rest api|direct rest)\)\s*$/i, "").replace(/\s+(?:mcp|rest|api)$/i, "").replace(/\s+organic(?: social)?$/i, "").trim() || "Tool";
}

export function toolsAccessWords(access) {
  if (!access?.reads && !access?.writes) return "Paused";
  return access.writes ? "Read and edit" : "Read only";
}

const TOOLS_DRAFT_TOOLTIP =
  "Agents create native drafts or OFF items only — nothing goes live. Your Review shows the real draft, and approving it publishes from draft to live.";

const TOOLS_DRAFT_FALLBACK = Object.freeze({
  hubspot: { summary: "OFF workflows, email drafts, and CMS page or blog drafts", publishNote: "Activating workflows, sending emails, or publishing live pages always requires an approved Review." },
  wordpress: { summary: "Draft posts, pages, and WooCommerce products", publishNote: "Publishing or editing live posts, pages, products, or site options always requires an approved Review." },
  woocommerce: { summary: "Draft products", publishNote: "Publishing or editing live products, coupons, or orders always requires an approved Review." },
  "prismic-mcp": { summary: "Unpublished releases, draft documents, and media assets", publishNote: "Publishing a release live always requires an approved Review." },
  "prismic-cms": { summary: "Unpublished migration release documents and media assets", publishNote: "Publishing live documents always requires an approved Review." },
  "google-marketing": { summary: "Unpublished Tag Manager workspaces and versions", publishNote: "Publishing a Tag Manager version or changing live Google Ads/Analytics always requires an approved Review." },
  "google-workspace": { summary: "Unsent Gmail drafts", publishNote: "Sending emails or changing other live Workspace items always requires an approved Review." },
  webflow: { summary: "Unpublished CMS collection item drafts", publishNote: "Publishing live items or editing published content always requires an approved Review." },
});

/** Draft-staging capability for a connection, from Platform Control or the known fallback list.
 * Never overrides an explicit server declaration that drafts are not supported. */
export function toolsDraftCapability(connection) {
  if (connection?.draftCapability?.supported === true) {
    return {
      supported: true,
      summary: connection.draftCapability.summary,
      publishNote: connection.draftCapability.publishNote,
      whyTooltip: connection.draftCapability.whyTooltip || TOOLS_DRAFT_TOOLTIP,
    };
  }
  if (connection?.draftCapability?.supported === false) return null;
  const declaredStatus = connection?.connectionView?.catalogCapabilitySummary?.draftStatus;
  if (declaredStatus === "no_drafts" || declaredStatus === "not_applicable" || declaredStatus === "read_only") return null;
  if (declaredStatus === "verified_drafts") {
    const summary = connection?.connectionView?.catalogCapabilitySummary?.plainSummary?.trim();
    const publishNote = connection?.connectionView?.catalogCapabilitySummary?.publishBoundary?.trim();
    if (summary) {
      return {
        supported: true,
        summary,
        publishNote: publishNote || "Publishing live changes always requires an approved Review.",
        whyTooltip: TOOLS_DRAFT_TOOLTIP,
      };
    }
  }
  const key = String(connection?.connectorName ?? "").trim().toLowerCase();
  const fallback = TOOLS_DRAFT_FALLBACK[key === "google" ? "google-workspace" : key];
  return fallback ? { supported: true, ...fallback, whyTooltip: TOOLS_DRAFT_TOOLTIP } : null;
}

/** Allowed by default (true) on every draft-capable tool unless explicitly turned off. */
export function toolsDraftsWithoutReview(connection) {
  return toolsDraftCapability(connection) ? connection?.access?.draftsWithoutReview !== false : false;
}

/** Switchable MCP tools from a draft inspection, combining direct, candidate and live lists
 * and filtering strictly on `switchable === true` so opt-in tools stay visible off -> on -> off
 * and fixed draft actions (such as Prismic) are never offered as switches. */
export function toolsSwitchableActions(inspection) {
  if (!inspection || typeof inspection !== "object") return [];
  const combined = [
    ...(Array.isArray(inspection.directActions) ? inspection.directActions : []),
    ...(Array.isArray(inspection.candidateDraftActions) ? inspection.candidateDraftActions : []),
    ...(Array.isArray(inspection.liveWriteActions) ? inspection.liveWriteActions : []),
  ];
  const seen = new Set();
  return combined
    .filter((action) => action && action.switchable === true && typeof action.name === "string" && action.name.trim().length > 0)
    .filter((action) => {
      if (seen.has(action.name)) return false;
      seen.add(action.name);
      return true;
    })
    .sort((left, right) => left.name.localeCompare(right.name));
}

/** Single-source guard deciding whether per-tool "Runs without a Review" switches can be saved.
 * Fails closed on missing fields, cross-business/connection mismatches, mismatched revisions,
 * or account-level switches that have writes or direct changes turned off. */
export function toolsDirectToolAccess(businessId, connection, inspection) {
  const biz = typeof businessId === "string" ? businessId.trim() : "";
  const connId = typeof connection?.id === "string" ? connection.id.trim() : "";
  if (!biz || !connId) {
    return { ok: false, code: "missing_identity", reason: "Missing business or connection identity.", shouldRefresh: false, access: null };
  }
  const connBiz = typeof connection.businessId === "string" ? connection.businessId.trim() : "";
  if (connBiz && connBiz !== biz) {
    return { ok: false, code: "business_mismatch", reason: "This connection belongs to a different business.", shouldRefresh: true, access: null };
  }
  const connAccess = connection.access;
  const connRev = typeof connAccess?.updatedAt === "string" ? connAccess.updatedAt.trim() : "";
  if (!connAccess || typeof connAccess.reads !== "boolean" || typeof connAccess.writes !== "boolean" || !connRev) {
    return {
      ok: false,
      code: "missing_connection_access",
      reason: "Refresh permissions to load the connection's current access revision before changing tool switches.",
      shouldRefresh: true,
      access: null,
    };
  }
  if (!inspection || typeof inspection !== "object") {
    return {
      ok: false,
      code: "missing_inspection",
      reason: "Refresh permissions to inspect this tool's current actions before changing switches.",
      shouldRefresh: true,
      access: null,
    };
  }
  const inspBiz = typeof inspection.businessId === "string" ? inspection.businessId.trim() : "";
  const inspConn = typeof inspection.connectionId === "string" ? inspection.connectionId.trim() : "";
  if (!inspBiz || !inspConn) {
    return {
      ok: false,
      code: "missing_inspection_identity",
      reason: "Refresh permissions to verify which connection was inspected before changing tool switches.",
      shouldRefresh: true,
      access: null,
    };
  }
  if (inspBiz !== biz || inspConn !== connId) {
    return {
      ok: false,
      code: "inspection_mismatch",
      reason: "Loaded tool actions belong to a different connection or business. Refresh before changing tool switches.",
      shouldRefresh: true,
      access: null,
    };
  }
  const toolAccess = inspection.toolAccess;
  const inspRev = typeof toolAccess?.updatedAt === "string" ? toolAccess.updatedAt.trim() : "";
  const savedTools = Array.isArray(toolAccess?.toolsWithoutReview)
    && toolAccess.toolsWithoutReview.every((item) => typeof item === "string" && item.trim().length > 0)
    ? toolAccess.toolsWithoutReview
    : null;
  if (!toolAccess || !inspRev || !savedTools) {
    return {
      ok: false,
      code: "missing_tool_access",
      reason: "Refresh permissions to load current tool settings before changing switches.",
      shouldRefresh: true,
      access: null,
    };
  }
  if (connRev !== inspRev) {
    return {
      ok: false,
      code: "revision_mismatch",
      reason: "Permissions changed since this list loaded. Refresh before changing tool switches.",
      shouldRefresh: true,
      access: null,
    };
  }
  if (connAccess.writes !== true || inspection.writesEnabled !== true) {
    return {
      ok: false,
      code: "writes_disabled",
      reason: "Turn on Read and edit above before changing tool switches.",
      shouldRefresh: false,
      access: null,
    };
  }
  const draftCap = toolsDraftCapability(connection);
  if (
    connAccess.draftsWithoutReview === false
    || ((inspection.supported === true || Boolean(draftCap)) && inspection.draftsWithoutReview === false)
  ) {
    return {
      ok: false,
      code: "direct_changes_disabled",
      reason: "Direct changes without review are turned off for this connection.",
      shouldRefresh: false,
      access: null,
    };
  }
  return {
    ok: true,
    code: "ready",
    reason: "Connection and inspection revisions match.",
    shouldRefresh: false,
    access: {
      reads: connAccess.reads,
      writes: connAccess.writes,
      ...(typeof connAccess.draftsWithoutReview === "boolean" ? { draftsWithoutReview: connAccess.draftsWithoutReview } : {}),
      updatedAt: connRev,
      toolsWithoutReview: [...savedTools],
    },
  };
}

/** Updates one switchable tool in `toolsWithoutReview` while preserving all other saved choices. */
export function toolsNextDirectTools(currentToolsWithoutReview, toolName, enabled) {
  const selected = Array.isArray(currentToolsWithoutReview) ? currentToolsWithoutReview : [];
  if (enabled) return [...new Set([...selected, toolName])];
  return selected.filter((name) => name !== toolName);
}

/** active, attention or off. Prefers authoritative `connectionView.standing` when present. */
export function toolsStatus(connection) {
  if (connection?.connectionView?.standing) {
    const standing = connectionStanding(connection);
    return standing.group === "archived" ? "off" : standing.group;
  }
  if (connection?.status === "disconnected") return "off";
  return connection?.authFailure || connection?.status !== "active" ? "attention" : "active";
}

/** A business's connections in reading order: what needs a person, what works, what is off.
 * Staff-only Black 4 tool slots are kept out of customer business lists by default.
 * Google's tools each have their own row, so the connection behind them gets one only when it needs something itself. */
export function toolsGroups(connections, { google = null, includeStaff = false } = {}) {
  const groups = { attention: [], active: [], off: [] };
  for (const connection of Array.isArray(connections) ? connections : []) {
    if (!connection?.id || ["planned", "archived"].includes(connection.status)) continue;
    if (connection?.connectionView?.standing === "archived") continue;
    if (!includeStaff && isStaffSlotConnection(connection)) continue;
    const status = toolsStatus(connection);
    if (connection.catalogId === TOOLS_GOOGLE_ID && status === "active" && toolsGoogleCards(google).some((card) => card.status !== "none")) continue;
    groups[status].push(connection);
  }
  const order = (a, b) => toolsName(a.displayName).localeCompare(toolsName(b.displayName)) || String(a.connectedAccountLabel ?? "").localeCompare(String(b.connectedAccountLabel ?? ""));
  for (const list of Object.values(groups)) list.sort(order);
  return groups;
}

const GENERIC_CONNECTED_SUMMARY = /^this account is connected\.?(?:\s+check access for each action\.?)?$/i;
const GENERIC_UNVERIFIED_SIGNIN = /^check this sign-in\b/i;
const TOOLS_MANAGED_INTERNAL = new Set(["mdw-warehouse", "platform-work-ledger", "google-drive-folders"]);
const TOOLS_READ_ONLY_CONNECTORS = new Set([
  "ahrefs",
  "gitlab",
  "jev",
  "openai",
  "mdw-warehouse",
  "microsoft-sharepoint",
  "google-drive-folders",
]);
/** Tools whose folders are chosen on Black 4's one folder screen, and the name that screen opens by. */
const TOOLS_FOLDERS = Object.freeze({ "microsoft-sharepoint": "sharepoint", "google-drive-folders": "google-drive" });
export function toolsFolderProduct(tool) {
  const name = String(tool?.connectorName ?? tool?.name ?? tool?.catalogId ?? "").trim().toLowerCase().replace(/^catalog-/, "");
  return Object.hasOwn(TOOLS_FOLDERS, name) ? TOOLS_FOLDERS[name] : null;
}

/** True for Black 4-managed runtime-native connections (e.g., Black 4 Data Warehouse, Work Ledger)
 * whose credentials are brokered by Platform Control and must never use generic OAuth/verify controls. */
export function toolsIsManagedInternal(connection) {
  const name = String(connection?.connectorName ?? "").trim().toLowerCase();
  return Boolean(
    connection?.runtimeProvider === "black4-managed"
    || TOOLS_MANAGED_INTERNAL.has(name)
    || connection?.catalogId === "catalog-mdw-warehouse"
    || connection?.catalogId === "catalog-platform-work-ledger",
  );
}

/** False for connectors that only support read access (never offer Read and edit / writes:true). */
export function toolsCanWrite(connection, catalog = null) {
  if (toolsIsManagedInternal(connection)) return false;
  const name = String(connection?.connectorName ?? "").trim().toLowerCase();
  if (TOOLS_READ_ONLY_CONNECTORS.has(name)) return false;
  if (connection?.connectionView?.catalogCapabilitySummary?.draftStatus === "read_only") return false;
  if (toolsCardSummary(connection, { catalog })?.readOnly === true) return false;
  return true;
}

/** True when a connection is paused (standing === "paused" or both reads and writes turned off). */
export function toolsIsPaused(connection) {
  const standing = connectionStanding(connection);
  if (standing.standing === "paused") return true;
  return Boolean(connection?.access && connection.access.reads === false && connection.access.writes === false);
}

/** True when a connection is finishing remote removal/cleanup and cannot be edited or reconnected yet. */
export function toolsIsCleanupPending(connection) {
  if (!connection) return false;
  const standing = connectionStanding(connection);
  return standing.reason === "cleanup_pending";
}

/** True when a paused/disabled connection is disconnected (or carries an open_setup reconnect intent)
 * and must be reconnected before business access can be changed. Ordinary signed-in pauses stay editable;
 * connections with pending cleanup are handled separately and cannot reconnect yet. */
export function toolsIsDisconnectedPause(connection) {
  if (!connection || toolsIsManagedInternal(connection) || toolsIsCleanupPending(connection)) return false;
  const standing = connectionStanding(connection);
  const nextIntent = connectionNextIntent(connection?.connectionView ?? null);
  return Boolean(
    connection.status === "disconnected"
    || connection.disablement
    || (standing.standing === "paused" && nextIntent?.kind === "open_setup"),
  );
}

/** Scannable one-line subtitle for a row in the narrow Tools list rail.
 * Prefers the real connected account/domain over generic healthy boilerplate so
 * every connected row doesn't repeat the same sentence. */
export function toolsRowSubtitle(connection) {
  const status = toolsStatus(connection);
  const summary = connectionSummaryLine(connection);
  const account = String(connection?.connectedAccountLabel ?? "").trim() || null;
  // Its account is the address folders are shared with, which means nothing in a list.
  if (toolsFolderProduct(connection) === "google-drive") return status === "attention" && summary ? summary : "Shared folders";
  if (toolsIsManagedInternal(connection)) {
    if (account) return account;
    return summary && !GENERIC_UNVERIFIED_SIGNIN.test(summary) && !GENERIC_CONNECTED_SUMMARY.test(summary)
      ? summary
      : "Managed by Black 4";
  }
  if (toolsIsCleanupPending(connection)) {
    return summary || account || "Removal is still finishing.";
  }
  if (status === "attention") {
    return summary || account || "Stopped working. Open to reconnect.";
  }
  if (status === "off") {
    if (account) return account;
    return summary && !GENERIC_CONNECTED_SUMMARY.test(summary) ? summary : undefined;
  }
  if (account) return account;
  if (summary && !GENERIC_CONNECTED_SUMMARY.test(summary)) return summary;
  return undefined;
}

/** Honest breakdown of attention items: distinguishes broken sign-ins from
 * unverified/unknown status, access-paused states (reads_off), failed checks
 * (verification_failed / run_verify), or Google tools waiting for somebody to sign in. */
export function toolsAttentionSummary(groups, googleCards = []) {
  const attentionTools = Array.isArray(groups?.attention) ? groups.attention : [];
  const attentionGoogle = (Array.isArray(googleCards) ? googleCards : []).filter((card) => card.status === "attention");
  let brokenCount = 0;
  let checkCount = 0;
  for (const conn of attentionTools) {
    const standing = connectionStanding(conn);
    const nextIntent = connectionNextIntent(conn?.connectionView ?? null);
    const checkOnly = (
      toolsIsManagedInternal(conn)
      || standing.standing === "unknown"
      || standing.standing === "waiting_on_it"
      || standing.reason === "reads_off"
      || standing.reason === "verification_failed"
      || standing.reason === "cleanup_pending"
      || nextIntent?.kind === "run_verify"
      || nextIntent?.kind === "open_policy"
    );
    if (checkOnly) checkCount += 1;
    else brokenCount += 1;
  }
  for (const card of attentionGoogle) {
    if (card.broken) brokenCount += 1;
    else checkCount += 1;
  }
  const total = brokenCount + checkCount;
  if (!total) return null;
  if (brokenCount > 0 && checkCount === 0) {
    return {
      brokenCount,
      checkCount,
      title: brokenCount === 1 ? "1 tool stopped working" : `${brokenCount} tools stopped working`,
      detail: "Select a tool below to reconnect it so agents and scheduled jobs can keep running.",
    };
  }
  if (brokenCount > 0 && checkCount > 0) {
    return {
      brokenCount,
      checkCount,
      title: `${brokenCount} stopped working · ${checkCount} need a check`,
      detail: "Select a tool below to reconnect broken accounts, adjust access, or confirm setup.",
    };
  }
  return {
    brokenCount,
    checkCount,
    title: checkCount === 1 ? "1 tool needs a quick check" : `${checkCount} tools need a quick check`,
    detail: "Select a tool below to check status, adjust access, or choose which accounts to use.",
  };
}

/** First tool in reading order (attention -> connected -> disconnected) for desktop split view
 * so opening Tools shows real detail instead of an empty right pane. */
export function toolsDefaultSelection(groups, googleCards = []) {
  const ordered = (tools, cards) => [
    ...(Array.isArray(tools) ? tools : []).map((c) => ({ label: toolsName(c.displayName), pick: { tool: c.id } })),
    ...(Array.isArray(cards) ? cards : []).map((g) => ({ label: g.label, pick: { google: g.provider } })),
  ].sort((a, b) => a.label.localeCompare(b.label));
  const cards = Array.isArray(googleCards) ? googleCards : [];
  const activeTools = Array.isArray(groups?.active) ? groups.active : [];
  const buckets = [
    ordered(groups?.attention, cards.filter((g) => g.status === "attention")),
    ordered(activeTools.filter((c) => !toolsIsPaused(c)), cards.filter((g) => g.status === "active")),
    ordered(activeTools.filter(toolsIsPaused), []),
    ordered(groups?.off, []),
  ];
  for (const bucket of buckets) {
    if (bucket.length) return bucket[0].pick;
  }
  return null;
}

/** A property or site as a person names it, without Google's own prefixes. */
export const toolsResourceName = (name) => String(name ?? "").replace(/^sc-domain:/, "").replace(/^https?:\/\//, "").replace(/\/$/, "");
/** Google at one business, one card per tool, from Black 4's own answer (check_ad_access): whose access reads it, and
 * what is chosen in it. `none` is a tool this business doesn't use. */
export function toolsGoogleCards(answer) {
  return TOOLS_GOOGLE.map((product) => {
    const card = (state, who, selected, more = {}) => {
      const chosen = (Array.isArray(selected) ? selected : []).map((item) => ({ id: item.id, name: toolsResourceName(item.name || item.id) }));
      const status = state === "working" ? "active" : state === "broken" || chosen.length ? "attention" : "none";
      return { ...product, status, who, broken: state === "broken", chosen, own: false, connectionId: answer?.google?.connectionId ?? null, ...more,
        summary: status === "none" ? null : status === "attention" || !chosen.length ? who : `${toolsPlural(chosen.length, product.unit, product.units)}: ${chosen.map((item) => item.name).join(", ")}` };
    };
    if (product.tool === "ads") {
      const ads = (answer?.networks ?? []).find((network) => network?.network === "google-ads"), selected = ads?.selected ?? [];
      const linked = selected.filter((account) => account.route === "agency").length;
      if (ads?.state === "removed") return card("broken", "Black 4's link was removed in Google Ads", selected);
      if (selected.length && linked === selected.length) return card("working", "Linked to Black 4", selected);
      if (linked) return card("waiting", `${linked} of ${selected.length} accounts linked to Black 4`, selected);
      if (ads?.route === "link_pending") return card("waiting", "Waiting for your OK in Google Ads", selected);
      if (ads?.route === "own_sign_in") return card("working", "On an earlier sign-in", selected);
      return card("waiting", "Not linked to Black 4 yet", selected);
    }
    const tool = (answer?.google?.products ?? []).find((item) => item?.kind === product.kind), selected = tool?.selected;
    if (tool?.access === "access_removed") return card("broken", "Black 4's access was removed in Google", selected);
    if (tool?.route === "own") return card("working", tool.signedInAs ? `Signed in as ${tool.signedInAs}` : "Signed in", selected, { own: true });
    if (tool?.route === "agency") return card("working", "Read with Black 4's Google account", selected);
    return card("waiting", "Nobody has signed in yet", selected);
  });
}

/** Whether a connector holds one connection per account (preferring server `setupSpec.capacity.kind`). */
export function toolsIsMultiAccount(connectorOrId) {
  if (connectorOrId && typeof connectorOrId === "object") {
    const kind = connectorOrId.setupSpec?.capacity?.kind ?? connectorOrId.connectionView?.setupSpec?.capacity?.kind;
    if (kind === "multi_account") return true;
    if (kind === "single" || kind === "multi_site") return false;
    return TOOLS_BY_ACCOUNT.has(connectorOrId.catalogId);
  }
  return TOOLS_BY_ACCOUNT.has(connectorOrId);
}

/** Whether a tool can be connected with a key someone types (preferring server `setupSpec.modes`). */
export function toolsTakesKey(connector) {
  if (!connector) return false;
  const modes = connector.setupSpec?.modes;
  if (Array.isArray(modes) && modes.length) {
    if (modes.includes("credential_form") || modes.includes("api_key")) return true;
    if (modes.includes("oauth_redirect") && !connector.credentialEntry) return false;
  }
  return connector.credentialEntry === true || /^(?:api_key|basic)$/.test(connector.authType ?? "");
}

/** How a tool is connected: signed in from Buzz, with a key typed here, or on the web page.
 * Prefers server `setupSpec.modes` over legacy hardcoded IDs. */
export function toolsConnectWay(connector) {
  // Letting Black 4 in and choosing the folder happen together, on that one screen.
  if (toolsFolderProduct(connector)) return "web";
  const modes = Array.isArray(connector?.setupSpec?.modes) ? connector.setupSpec.modes : [];
  if (modes.length) {
    if (modes.includes("oauth_redirect")) return "signin";
    if (modes.includes("credential_form") || modes.includes("api_key")) return "key";
  }
  if (TOOLS_SIGNIN_TOO.has(connector.catalogId)) return "signin";
  if (toolsTakesKey(connector)) return "key";
  return /^oauth/.test(connector.authType ?? "") ? "signin" : "web";
}

/** Where the key is made, once the address it needs has been typed. Null when that isn't known. */
export function toolsKeyPage(setup, values = {}) {
  let known = true;
  const url = String(setup?.createUrl ?? "").replace(/\{(\w+)\}/g, (_, name) => {
    const value = String(values[name] ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
    if (!/^[a-z0-9][a-z0-9.-]*$/i.test(value)) known = false;
    return value;
  });
  return known && /^https:\/\/[a-z0-9.-]+(?:[/?#]|$)/i.test(url) ? url : null;
}
/** A failed key in the person's words, with the fix for that answer when the tool's setup names one. */
export function toolsKeyProblem(setup, text) {
  const said = String(text ?? "").trim(), hint = (Array.isArray(setup?.errorHints) ? setup.errorHints : []).find((h) => h?.match && said.includes(h.match));
  return hint?.fix ? `${said} ${hint.fix}` : said;
}

/** The tools this business can add. Ones Black 4 can't connect yet are left out, not shown broken.
 * Black 4 staff-only slots never block a customer from connecting their own business account. */
export function toolsAddable(catalog, connections = []) {
  const active = new Set(
    (connections ?? [])
      .filter((c) => !isStaffSlotConnection(c) && ["active", "warning"].includes(c.status))
      .map((c) => c.catalogId),
  );
  return (Array.isArray(catalog) ? catalog : [])
    // A tool that takes a key can be ready before anyone has connected it, so Black 4 answers for those when asked.
    .filter((c) => c?.catalogId && c.status !== "planned" && (c.credentialEntry || (c.providerConfigured && !c.connectUnavailableReason))
      && c.catalogId !== TOOLS_GOOGLE_ID && (/^(?:oauth[12]|api_key|basic)$/.test(c.authType ?? "") || toolsFolderProduct(c)))
    .filter((c) => {
      const caps = catalogEntryCapabilities(c);
      return !active.has(c.catalogId) || TOOLS_BY_ACCOUNT.has(c.catalogId) || TOOLS_BY_SITE.has(c.catalogId) || caps.supportsMultiInstance;
    })
    .map((c) => ({
      ...c,
      label: toolsName(c.displayName),
      what: c.what ?? c.toolCard?.what ?? undefined,
      group: TOOLS_CATEGORIES[c.category] ?? "More",
      way: toolsConnectWay(c),
      another: active.has(c.catalogId),
      capabilities: catalogEntryCapabilities(c),
    }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

/** The web page for one tool, for what only it can do (a key to paste, an extra account). */
export function toolsWebUrl(businessId, catalogId = null, connectionId = null) {
  const query = new URLSearchParams({ businessId, ...(catalogId ? { connect: catalogId } : {}), ...(connectionId ? { connection: connectionId } : {}) });
  return `${BLACK4_PANEL_ORIGIN}/integrations?${query}`;
}

const toolsLevel = (selection, id) => {
  if (!selection) return 0;
  if ((selection.warehouseOnly ?? []).includes(id)) return 1;
  if ((selection.readOnly ?? []).includes(id)) return 2;
  return selection.all || (selection.allowed ?? []).includes(id) ? 3 : 0;
};
/** Who at the company can use one tool, from their own setting and their groups'. A person with no setting has every tool. */
export function toolsPeople(access, connectionId) {
  const saved = access?.toolAccess;
  if (!saved) return null;
  const byPerson = new Map();
  for (const m of (access.memberships ?? [])) {
    if (m?.status !== "active" || m.agent || m.kind === "agent" || m.actorKind === "agent" || m.isAgent === true) continue;
    const key = (typeof m.personId === "string" && m.personId.trim())
      ? `person:${m.personId.trim()}`
      : (typeof m.workosUserId === "string" && m.workosUserId.trim() ? `account:${m.workosUserId.trim()}` : `membership:${m.id ?? ""}`);
    const own = (saved.people ?? []).find((p) => p.workosUserId === m.workosUserId) ?? { all: true };
    const groups = (saved.groups ?? []).filter((g) => (g.members ?? []).includes(m.workosUserId));
    const level = Math.max(toolsLevel(own, connectionId), ...groups.map((g) => toolsLevel(g, connectionId)));
    const name = m.name?.trim() || m.email;
    const prev = byPerson.get(key);
    if (!prev || level > prev.level) {
      byPerson.set(key, { id: m.workosUserId, name, email: m.email, level, words: ["No access", "Reports only", "Read only", "Read and edit"][level] });
    }
  }
  return [...byPerson.values()].sort((a, b) => b.level - a.level || a.name.localeCompare(b.name));
}

/** A failed call as one sentence a person can act on. */
export function toolsProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (code === "connect_session_pending") return null;
  if (code === "stale_social_configuration" || code === "stale_tracked_sites") return "Someone changed this a moment ago, so yours wasn't saved. This is how it is now.";
  if (code === "x_ads_not_ready") return "Check the connection for this ad account before agents can change ads or spend.";
  if (code === "connection_access_denied" || code === "customer_admin_required") return "Your role doesn't include changing this tool. Ask an admin at your company.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
