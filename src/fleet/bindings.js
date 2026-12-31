// ---- Who an agent works for: the read model and the Black 4 calls -----------
// Platform Control records, for each agent key, who it works for: the team at a
// business (through the seat), one person (their own tools, narrowed by a
// cap), or Black 4 staff. This file turns a recorded binding into the words the
// screens show (Works for, what it can use, its status) and wraps the four
// Platform Control operations behind one small client, so the screens never see
// the operation names. On screen the words are always "works for", "can use",
// "waiting for Dana to accept": never binding, principal, seat or key.

/** The Platform Control operations (retail-edge #1924). `call(name, args)` is the Black 4 MCP. */
const BINDING_OPERATIONS = Object.freeze({
  set: "set_agent_binding",
  list: "list_agent_bindings",
  revoke: "revoke_agent_binding",
  restore: "restore_agent_binding",
});

/** Every call the screens make, as Platform Control takes it. */
function bindingsClient(call) {
  if (typeof call !== "function") throw new Error("bindingsClient needs the Black 4 call(name, args) function.");
  const list = async (args = {}) => {
    const result = await call(BINDING_OPERATIONS.list, args);
    return Array.isArray(result?.bindings) ? result.bindings : [];
  };
  return {
    /** Agents bound in one business, for one person, or one agent. */
    list,
    /** The whole directory a staff member sees, revoked ones included. */
    listAll: (args = {}) => list({ ...args, includeRevoked: true }),
    /** Creates (or changes) who an agent works for. `draft` is bindingDraftToOperation()'s result. */
    set: (draft) => call(BINDING_OPERATIONS.set, draft),
    /** One agent's current record, revoked or not; null when Platform Control no longer has it. */
    one: async (agentKey) => (await list({ agentKey, includeRevoked: true }))[0] ?? null,
    /** The person's own Accept of a delegated agent: exactly what they saw (`revision` is the record's edit counter,
     * bumped on every change; `updatedAt` is only for display).
     * Platform Control answers 409 agent_binding_changed when it changed underneath them; that reads as one sentence
     * and the screen fetches it again. Personal accounts are a separate step in their profile. */
    accept: async (binding) => {
      try {
        return await call(BINDING_OPERATIONS.set, { agentKey: binding.agentKey, worksFor: "person", accept: true, revision: binding.revision });
      } catch (failure) {
        if (bindingChanged(failure)) throw Object.assign(new Error(BINDING_CHANGED_MESSAGE), { code: "agent_binding_changed", changed: true });
        throw failure;
      }
    },
    revoke: (agentKey) => call(BINDING_OPERATIONS.revoke, { agentKey }),
    /** Staff only. */
    restore: (agentKey) => call(BINDING_OPERATIONS.restore, { agentKey }),
  };
}

const BINDING_CHANGED_MESSAGE = "This assistant changed since you opened it. Review it again.";
const bindingChanged = (failure) => failure?.code === "agent_binding_changed" || failure?.serverCode === "agent_binding_changed"
  || failure?.changed === true || failure?.data?.error?.code === "agent_binding_changed"
  || /agent_binding_changed/.test(String(failure?.message ?? ""));
const bindingUnavailable = (failure) => failure?.code === "unavailable"
  || failure?.serverCode === "unknown_tool" || failure?.serverCode === "tool_not_found"
  || /unknown tool|tool_not_found/i.test(String(failure?.message ?? ""));

/** Strips Platform Control actor-ref prefixes ("black4-mcp:", "agent-host:") and trailing
 * "|<client>|<agent>" metadata so live builtBy matches people and viewer emails. */
function bindingActorEmail(ref) {
  if (!ref) return null;
  const cleaned = String(ref).replace(/^(?:black4-mcp|agent-host|platform-control|workos|user):/i, "").split("|")[0].trim();
  return cleaned || null;
}

const bindingFirstName = (person) => {
  const name = person?.name?.trim();
  if (name) return /^black\s*4$/i.test(name) ? "Black 4" : name.split(/\s+/)[0];
  const email = bindingActorEmail(person?.email) ?? "";
  return email ? email.split("@")[0] : "them";
};

/** The person behind an email or actor ref, from the people the screen knows; the bare email otherwise. */
function bindingPerson(email, people = []) {
  const clean = bindingActorEmail(email);
  if (!clean) return null;
  const key = clean.toLowerCase();
  return people.find((p) => String(p.email ?? "").toLowerCase() === key) ?? { email: clean, name: null };
}

/** One person as the viewer reads them: "you" / "your" when it is the viewer, else their first name. */
function bindingWho(email, { people = [], viewerEmail = null, displayName = null } = {}) {
  const clean = bindingActorEmail(email);
  const person = bindingPerson(clean, people);
  const resolved = displayName && !person?.name ? { ...(person ?? { email: clean }), name: displayName } : person;
  const you = !!clean && !!viewerEmail && clean.toLowerCase() === String(viewerEmail).toLowerCase();
  const first = bindingFirstName(resolved);
  return { you, person: resolved, first, name: you ? "you" : first, Name: you ? "You" : first, poss: you ? "your" : `${first}'s`, Poss: you ? "Your" : `${first}'s`,
    works: you ? "you work" : `${first} works`, can: you ? "you can" : `${first} can` };
}

/** Single display name for a personal agent's owner, shared by "Works for" on the agent's profile and 1h private hints. */
function bindingOwnerDisplayName(worksFor, you = Boolean(worksFor?.you)) {
  if (you) return "you";
  return worksFor?.person?.name ?? worksFor?.chip ?? null;
}

/** Who the agent works for, in words: { kind, chip, sentence }. */
function bindingWorksFor(binding, { people = [], businesses = [], viewerEmail = null } = {}) {
  const businessName = (id) => businesses.find((b) => b.id === id)?.name ?? null;
  const places = (binding.businessIds ?? []).map(businessName).filter(Boolean);
  const at = places.length === 1 ? ` at ${places[0]}` : places.length > 1 ? ` at ${places.length} businesses` : "";
  if (binding.worksFor === "staff") return { kind: "staff", chip: "Black 4 staff", sentence: "Works for Black 4 staff", places };
  if (binding.worksFor === "person") {
    const who = bindingWho(binding.principal?.email, { people, viewerEmail });
    return { kind: "person", chip: who.Name, sentence: `Works for ${who.name}${at}`, person: who.person, you: who.you, places };
  }
  return { kind: "team", chip: "Team agent", sentence: `Works for the team${at}`, places };
}

const BINDING_TOOL_NAMES = Object.freeze({
  shopify: "Shopify", ga: "Google Analytics", ga4: "Google Analytics", gmail: "Gmail", calendar: "Google Calendar",
  klaviyo: "Klaviyo", quickbooks: "QuickBooks", "google-marketing": "Google Marketing", "google-ads": "Google Ads",
  "google-analytics": "Google Analytics", "search-console": "Google Search Console", "google-tag-manager": "Google Tag Manager",
  linear: "Linear", hubspot: "HubSpot", wordpress: "WordPress", woocommerce: "WooCommerce", acumatica: "Acumatica",
  meta: "Meta", stripe: "Stripe", github: "GitHub", gitlab: "GitLab", notion: "Notion", slack: "Slack",
  salesforce: "Salesforce", zoho: "Zoho", ahrefs: "Ahrefs", airtable: "Airtable", asana: "Asana",
  canva: "Canva", framer: "Framer", granola: "Granola", linkedin: "LinkedIn", microsoft: "Microsoft",
  prismic: "Prismic", trello: "Trello", x: "X",
});

const BINDING_TOOL_LOGO_ALIASES = Object.freeze({
  ga: "google-analytics",
  ga4: "google-analytics",
  "google-analytics": "google-analytics",
  "google-analytics-4": "google-analytics",
  gads: "google-ads",
  "google-ads": "google-ads",
  gsc: "search-console",
  "search-console": "search-console",
  "google-search-console": "search-console",
  gtm: "google-tag-manager",
  "google-tag-manager": "google-tag-manager",
  gmail: "google",
  calendar: "google",
  "google-calendar": "google",
  "google-marketing": "google",
  "google-workspace": "google",
  "google-drive": "google",
  "google-docs": "google",
  "google-sheets": "google",
  "google-merchant": "google",
  "google-merchant-center": "google",
  wp: "wordpress",
  wordpress: "wordpress",
  "wordpress-com": "wordpress",
  "wordpress-org": "wordpress",
  woo: "woocommerce",
  woocommerce: "woocommerce",
  "meta-ads": "meta",
  facebook: "meta",
  "facebook-ads": "meta",
  instagram: "meta",
  "bing-ads": "microsoft",
  "microsoft-ads": "microsoft",
  "microsoft-365": "microsoft",
  outlook: "microsoft",
  "prismic-mcp": "prismic",
  "zoho-crm": "zoho",
  "zoho-campaigns": "zoho",
  "zoho-books": "zoho",
  "zoho-mail": "zoho",
});

/** Resolves a bundled provider logo data URL for a tool id, label, or provider slug. Returns null when no logo exists. */
function bindingToolLogo(id, label = "", provider = "") {
  const logos = typeof REVIEW_PROVIDER_LOGOS !== "undefined" ? REVIEW_PROVIDER_LOGOS : null;
  if (!logos) return null;
  const logoKeys = Object.keys(logos).sort((a, b) => b.length - a.length);
  const candidates = [provider, id, String(label ?? "").replace(/\s*\(read\)\s*$/i, "")];
  for (const raw of candidates) {
    const clean = String(raw ?? "").trim().toLowerCase()
      .replace(/^treg:/i, "")
      .replace(/[\s_/]+/g, "-")
      .replace(/^(?:catalog|connection|conn)-/, "")
      .replace(/[^a-z0-9-]+/g, "")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    if (!clean) continue;
    const aliased = BINDING_TOOL_LOGO_ALIASES[clean];
    if (aliased && logos[aliased]) return { key: aliased, src: logos[aliased] };
    if (logos[clean]) return { key: clean, src: logos[clean] };
    for (const [alias, target] of Object.entries(BINDING_TOOL_LOGO_ALIASES)) {
      if (clean.startsWith(`${alias}-`) && logos[target]) return { key: target, src: logos[target] };
    }
    const matched = logoKeys.find((k) => clean === k || clean.startsWith(`${k}-`));
    if (matched) return { key: matched, src: logos[matched] };
  }
  const text = String(label ?? "").trim();
  if (/^Google\b/i.test(text) && logos.google) return { key: "google", src: logos.google };
  if (/^Microsoft\b/i.test(text) && logos.microsoft) return { key: "microsoft", src: logos.microsoft };
  if (/^Zoho\b/i.test(text) && logos.zoho) return { key: "zoho", src: logos.zoho };
  return null;
}

/** One tool as a word: "Shopify (read)". */
function bindingToolLabel(id, { readOnly = false, names = BINDING_TOOL_NAMES } = {}) {
  const name = names[id] ?? BINDING_TOOL_NAMES[String(id ?? "").toLowerCase()] ?? id;
  return readOnly ? `${name} (read)` : name;
}

/** Deduplicated structured tool list for badges/logo tiles so duplicate connections (e.g. two WordPress sites) appear once. */
function bindingToolEntries(ids = [], { readOnlyIds = [], names = BINDING_TOOL_NAMES, providers = {} } = {}) {
  const list = Array.isArray(ids) ? ids : [];
  const roSet = new Set(Array.isArray(readOnlyIds) ? readOnlyIds : []);
  const byKey = new Map();
  for (const rawId of list) {
    if (!rawId) continue;
    const id = String(rawId);
    const provider = providers?.[id] ?? "";
    const baseName = String(names?.[id] ?? bindingConnectorLabel(provider) ?? BINDING_TOOL_NAMES[id.toLowerCase()] ?? id).trim() || id;
    const readOnly = roSet.has(id);
    const label = readOnly ? `${baseName} (read)` : baseName;
    const resolved = bindingToolLogo(id, baseName, provider);
    const dedupeKey = `${baseName.toLowerCase()}|${readOnly ? "ro" : "rw"}`;
    const existing = byKey.get(dedupeKey);
    if (existing) {
      existing.count += 1;
      existing.ids.push(id);
      if (!existing.logo && resolved?.src) {
        existing.logo = resolved.src;
        existing.logoKey = resolved.key;
      }
      existing.title = `${existing.label} (${existing.count} connections)`;
    } else {
      byKey.set(dedupeKey, {
        key: dedupeKey,
        id,
        ids: [id],
        name: baseName,
        label,
        readOnly,
        count: 1,
        logo: resolved?.src ?? null,
        logoKey: resolved?.key ?? null,
        title: label,
      });
    }
  }
  return [...byKey.values()];
}

/** What the agent can use, as one line, deduplicated chips, and structured logo items: team = its seat's tools;
 * person = that person's own tools, narrowed by the cap; staff = answers Black 4 staff only. */
function bindingCanUse(binding, { people = [], names = BINDING_TOOL_NAMES, providers = {}, seatTools = null, viewerEmail = null } = {}) {
  if (binding.worksFor === "staff") return { line: "Answers Black 4 staff only.", chips: [], items: [] };
  if (binding.worksFor === "team") {
    const items = bindingToolEntries(seatTools ?? [], { names, providers });
    const chips = items.map((item) => item.label);
    return { line: chips.length ? `Uses the team's tools: ${chips.join(", ")}` : "Uses the team's tools", chips, items };
  }
  const who = bindingWho(binding.principal?.email, { people, viewerEmail });
  const tools = binding.tools;
  if (!tools || tools.all) return { line: `All company tools ${who.can} use`, chips: [], items: [], readOnly: false };
  const readOnly = Array.isArray(tools.readOnly) ? tools.readOnly : [];
  const items = bindingToolEntries(tools.allowed ?? [], { readOnlyIds: readOnly, names, providers });
  const chips = items.map((item) => item.label);
  return { line: chips.length ? `Within ${who.poss} access: ${chips.join(", ")}` : `Within ${who.poss} access`, chips, items,
    readOnly: chips.length > 0 && (tools.allowed ?? []).every((id) => readOnly.includes(id)) };
}

/** The agent's status, in Buzz's words. `tone` is a kit StatusBadge tone; a wait is never a warning colour.
 *  working — in effect. waiting — delegated, the person hasn't accepted; the agent works as it did before until they do.
 *  later — recorded but not in effect yet (Platform Control does this for staff agents): `detail` is the one line
 *  under the badge, `more` says what is true until then. revoked — refused from its next request. */
function bindingStatus(binding, { people = [], viewerEmail = null } = {}) {
  const none = { detail: null, more: null, rowNote: null };
  if (binding.revokedAt) return { ...none, id: "revoked", label: "Revoked", tone: "stopped", detail: "Stopped. Black 4 can turn it back on." };
  if (binding.worksFor === "person" && binding.delegated && !binding.acceptedAt) {
    const who = bindingWho(binding.principal?.email, { people, viewerEmail });
    return { ...none, id: "waiting", label: `Waiting for ${who.name} to accept`, tone: "unknown", detail: "It keeps working as it did before until then." };
  }
  if (binding.inEffect === false) {
    const builder = bindingWho(binding.builtBy, { people, viewerEmail, displayName: binding.builtByName ?? null });
    const acts = binding.worksFor === "staff" ? `acts as ${builder.name}` : `acts as ${builder.name} everywhere ${builder.works}`;
    return { id: "later", label: "Recorded", tone: "unknown",
      detail: "Saved, but not in effect yet.", more: `For now it ${acts}.`, rowNote: `for now it ${acts}` };
  }
  return { ...none, id: "working", label: "Working", tone: "ok", detail: null };
}

/** The person's own accounts (Gmail, Calendar): managed in My profile → AI apps.
 *  Platform Control sends `personalAccess: null` to anyone other than the person (and before acceptance), so null
 *  never means "not approved": for the person themselves it is omitted; for Admins/staff it says only the person sees it. */
function bindingPersonalAccess(binding, { people = [], you = false } = {}) {
  if (binding.worksFor !== "person") return null;
  const first = bindingFirstName(bindingPerson(binding.principal?.email, people));
  const own = you ? "Your" : `${first}'s`;
  if (binding.personalAccess == null) {
    if (you) return null;
    return { id: "private", status: "private", line: `${own} own accounts: only ${first} sees or approves these`,
      manage: `${first} manages them in their profile.`, you: false };
  }
  const status = binding.personalAccess === "allowed" ? "allowed"
    : binding.personalAccess === "pending" ? `waiting for ${you ? "you" : first} to approve`
    : binding.personalAccess === "revoked" ? "closed" : null;
  if (!status) return null;
  return { id: binding.personalAccess, status, line: `${own} own accounts: ${status}`,
    manage: you ? "Manage in your profile" : `${first} manages them in their profile.`, you };
}

/** Everything one row or card shows about an agent, from its binding. */
function bindingView(binding, context = {}) {
  const names = {
    ...BINDING_TOOL_NAMES,
    ...(context.names ?? {}),
    ...(binding.toolLabels && typeof binding.toolLabels === "object" ? binding.toolLabels : {}),
  };
  const providers = {
    ...(context.providers ?? {}),
  };
  const worksFor = bindingWorksFor(binding, context);
  const status = bindingStatus(binding, context);
  const canUse = bindingCanUse(binding, { ...context, names, providers, seatTools: context.seatToolsOf?.(binding) ?? context.seatTools ?? null });
  const builtByPerson = bindingPerson(binding.builtBy, context.people);
  const builtByDisplay = binding.builtByName || builtByPerson?.name || builtByPerson?.email || null;
  const builtByFirst = binding.builtByName ? bindingFirstName({ name: binding.builtByName }) : builtByPerson ? bindingFirstName(builtByPerson) : null;
  return {
    agentKey: binding.agentKey,
    label: binding.label,
    worksFor,
    status,
    canUse,
    builtBy: builtByDisplay ? `Built by ${builtByDisplay}` : null,
    by: builtByFirst ? `by ${builtByFirst}` : null,
    personal: bindingPersonalAccess(binding, { people: context.people, you: context.viewerEmail && binding.principal?.email && context.viewerEmail.toLowerCase() === binding.principal.email.toLowerCase() }),
    delegated: !!binding.delegated,
    revoked: !!binding.revokedAt,
    accepted: !!binding.acceptedAt,
    inEffect: binding.inEffect !== false && !binding.revokedAt,
  };
}

/** Which "works for" choices this viewer may make, the team first: an agent that belongs to the business is the
 * normal case. A person's own assistant is the special case. A customer Admin never sees the staff choice. */
function bindingWorksForChoices({ staff = false, admin = false, businessName = "your business" } = {}) {
  if (!staff && !admin) return [{ id: "person", title: "Your own assistant", description: "Works for you, within your access. Nobody needs to accept it, and it ends when you leave the company." }];
  const choices = [
    { id: "team", title: `The team at ${businessName}`, description: `Belongs to ${businessName} and stays when people leave. Everyone there can ask it, and it uses the team's tools.` },
    { id: "person", title: "A person's own assistant", description: "For an assistant that really is theirs. They accept it, you choose what it can use within their access, and it ends when they leave the company." },
  ];
  if (staff) choices.push({ id: "staff", title: "Black 4 staff", description: "Works across Black 4 under your staff account. Answers Black 4 staff only — never a customer." });
  return choices;
}

/** For a team agent: what it uses when someone on the team asks it for something. Phase 1 stores the
 * team-tools mode only (per-asker narrowing returns in Phase 2 once the server persists answers_as
 * and trusted asker delivery lands). A person's own assistant always intersects with the asker. */
function bindingAskedByChoices(businessName = "the business") {
  return [
    { id: "team", title: `Use ${businessName}'s tools for anyone on the team`, description: "Anyone who can talk to it can see what those tools can see; changes that matter still need approval in Reviews." },
  ];
}
const bindingAskedByLine = (draft, businessName = "the business") => draft.worksFor === "team"
  ? `When someone on the team asks, it uses ${businessName}'s tools: anyone who can talk to it can see what those tools can see. Changes that matter still need approval in Reviews.`
  : draft.worksFor === "person" ? (() => { const who = bindingWho(draft.personEmail, { people: draft.people ?? [], viewerEmail: draft.viewerEmail ?? null });
    return `When anyone other than ${who.name} asks, it only uses what both of ${who.you ? "you" : "them"} can use.`; })() : null;

/** Who in a shared channel may ask a team agent to use the team's tools: the agent's Audience in Buzz (not a field
 * of set_agent_binding). The business's own people is the default; Everyone is only for an agent holding no business data. */
function bindingAudienceOptions(business) {
  return [
    { id: business?.id ? `business:${business.id}` : "business", label: `People at ${business?.name ?? "the business"}` },
    { id: "anyone", label: "Everyone in the channel", detail: "Only for an agent that holds no business data" },
    { id: "staff", label: "Black 4 staff" },
  ];
}
const bindingAudienceLine = (draft, business) => draft.worksFor !== "team" ? null
  : draft.audience === "anyone" ? "Everyone in the channel can ask it, including guests."
  : draft.audience === "staff" ? "Only Black 4 staff can ask it."
  : `People at ${business?.name ?? "the business"} can ask it in the channel; nobody else.`;

/** How a business runs agents: everyone on their own model subscription, Black 4 running them on a monthly
 * invoice, or a mix the builder asks about. Not part of who the agent works for: it is the agent's "Pays with" in
 * Buzz, so set_agent_binding never carries it. Accepting an agent never moves anyone's model sign-in. */
const BINDING_POLICIES = Object.freeze({
  byo: { id: "byo", label: "Everyone brings their own Claude" },
  black4: { id: "black4", label: "Black 4 runs agents and invoices monthly" },
  mix: { id: "mix", label: "A mix" },
});

/** Whose subscription the agent runs on, as one line, and the choice to make under a mix.
 * `draft.runsOn` ("own" | "black4") is that choice. */
function bindingRunsOn(draft, policy = "black4", { people = [], businesses = [], viewerEmail = null } = {}) {
  const business = businesses.find((b) => b.id === draft.businessId)?.name ?? "the business";
  const ownLabel = draft.worksFor === "person" ? `${bindingWho(draft.personEmail, { people, viewerEmail }).poss} own Claude subscription`
    : draft.worksFor === "staff" ? "your own Claude subscription" : `${business}'s Claude subscription`;
  const own = { id: "own", title: ownLabel[0].toUpperCase() + ownLabel.slice(1), line: `Runs on ${ownLabel}` };
  const black4 = { id: "black4", title: `Black 4, on ${business}'s monthly invoice`, line: `Runs on Black 4, on ${business}'s monthly invoice` };
  if (policy === "byo") return { choice: null, chosen: own, line: own.line };
  if (policy === "mix") {
    const chosen = draft.runsOn === "own" ? own : draft.runsOn === "black4" ? black4 : null;
    return { choice: [own, black4], chosen, line: chosen?.line ?? "Choose whose subscription it runs on" };
  }
  return { choice: null, chosen: black4, line: black4.line };
}

/** The draft the builder keeps, as set_agent_binding takes it. Throws a plain sentence when a step was skipped. */
function bindingDraftToOperation(draft) {
  const label = String(draft.label ?? "").trim();
  if (!label) throw new Error("Give the agent a name.");
  if (!draft.agentKey) throw new Error("The agent needs its key first.");
  if (draft.worksFor === "staff") return { agentKey: draft.agentKey, worksFor: "staff", label };
  if (!draft.businessId) throw new Error("Choose a business.");
  if (draft.worksFor === "team") {
    const tools = draft.allTools !== true
      ? { all: false, allowed: [...new Set(draft.tools ?? [])] }
      : { all: true };
    return { agentKey: draft.agentKey, worksFor: "team", businessId: draft.businessId, label, tools };
  }
  if (draft.worksFor === "person") {
    if (!draft.personEmail) throw new Error("Choose who it works for.");
    if (draft.allTools === true) {
      return { agentKey: draft.agentKey, worksFor: "person", businessId: draft.businessId, personEmail: draft.personEmail, label, tools: { all: true } };
    }
    const allowed = [...new Set(draft.tools ?? [])];
    if (!allowed.length) throw new Error("Choose at least one thing it can use.");
    const readOnlyIds = Array.isArray(draft.readOnlyIds)
      ? draft.readOnlyIds.filter((id) => allowed.includes(id))
      : draft.readOnly ? allowed : [];
    return { agentKey: draft.agentKey, worksFor: "person", businessId: draft.businessId, personEmail: draft.personEmail, label,
      tools: { all: false, allowed, ...(readOnlyIds.length ? { readOnly: readOnlyIds } : {}) } };
  }
  throw new Error("Choose who it works for.");
}

/** Personal access belongs to the assistant in My profile, independently of its company tools. */
function bindingPersonalSetup({ you, first }) {
  if (you) return "An assistant you set up for yourself can use your connected personal email and calendar on first use. If you revoked its access, it stays blocked. Manage access in My profile → AI apps.";
  return `To use connected personal email and calendar, this assistant needs ${first} to allow it in My profile → AI apps. It can use them only on requests from ${first}.`;
}

/** What happens next, in plain words, for the confirmation step. */
function bindingNextSteps(draft, { people = [], businesses = [], viewerEmail = null } = {}) {
  const business = businesses.find((b) => b.id === draft.businessId)?.name ?? "the business";
  if (draft.worksFor === "staff") return [
    `${draft.label || "It"} answers Black 4 staff only and never a customer.`,
    "For now it acts as you.",
  ];
  if (draft.worksFor === "team") {
    const toolNames = { ...BINDING_TOOL_NAMES, ...(draft.toolNames ?? {}) };
    const selected = draft.allTools !== true ? [...new Set(draft.tools ?? [])].map((id) => toolNames[id] ?? id) : null;
    const usesLine = selected === null
      ? `${draft.label || "It"} joins the team at ${business} and can use all current and future connected tools.`
      : selected.length
        ? `${draft.label || "It"} joins the team at ${business} and uses ${selected.join(" and ")}.`
        : `${draft.label || "It"} joins the team at ${business} with no connected tools yet.`;
    return [
      usesLine,
      "Everyone there can ask it. It starts working right away.",
    ];
  }
  const who = bindingWho(draft.personEmail, { people, viewerEmail });
  const first = who.first;
  const toolNames = { ...BINDING_TOOL_NAMES, ...(draft.toolNames ?? {}) };
  const tools = draft.allTools === true ? [] : (draft.tools ?? []).map((id) => bindingToolLabel(id, { readOnly: !!draft.readOnly, names: toolNames }));
  if (who.you) return [
    "It's yours: nobody needs to accept it.",
    draft.allTools === true ? "It can use all the company tools you can use, from its next request."
      : tools.length ? `It can use ${tools.join(" and ")} within your access, from its next request.` : "It works within your access, from its next request.",
    bindingPersonalSetup(who),
  ];
  return [
    `${first} gets a request to accept. Until then it keeps working as it does now.`,
    draft.allTools === true ? `Once ${first} accepts, it can use all the company tools ${first} can use.`
      : tools.length ? `Once ${first} accepts, it can use ${tools.join(" and ")} within ${first}'s access.` : `Once ${first} accepts, it works within ${first}'s access.`,
    bindingPersonalSetup(who),
  ];
}

/** Human label for a connector slug from discover_business_tools (e.g. "google-marketing" -> "Google Marketing"). */
function bindingConnectorLabel(slug) {
  if (!slug) return null;
  const key = String(slug).trim().toLowerCase();
  if (!key) return null;
  if (BINDING_TOOL_NAMES[key]) return BINDING_TOOL_NAMES[key];
  return key.split(/[-_\s]+/).filter(Boolean).map((part) => part[0].toUpperCase() + part.slice(1)).join(" ");
}

const BINDING_ROLE_LABELS = Object.freeze({
  "business-admin": "Admin",
  "business-reviewer": "Reviewer",
  "business-teammate": "Teammate",
  "business-viewer": "Viewer",
});

/** Derives the viewer role and build-agent permission strictly from `account.screens` for one business.
 * Fails closed when `account.screens` or `businessId` is absent; never falls back to Admin in another business. */
function bindingViewerOf(account, businessId = null) {
  if (!account?.kind) return null;
  const staff = account.kind === "staff";
  if (businessId) {
    return {
      email: account.email ?? null,
      name: account.name ?? null,
      staff,
      admin: workspaceCan(account, businessId, "users:manage"),
      canBuild: workspaceCan(account, businessId, "agents:build"),
    };
  }
  const ids = hasServerScreens(account) ? Object.keys(account.screens) : [];
  return {
    email: account.email ?? null,
    name: account.name ?? null,
    staff,
    admin: ids.some((id) => workspaceCan(account, id, "users:manage")),
    canBuild: ids.some((id) => workspaceCan(account, id, "agents:build")),
  };
}

/** Delegated assistants waiting on this viewer to accept. */
function pendingBindingsFor(bindings = [], viewerEmail = null) {
  if (!viewerEmail || !Array.isArray(bindings)) return [];
  const me = String(viewerEmail).toLowerCase();
  return bindings.filter((b) => b && b.worksFor === "person" && b.delegated && !b.acceptedAt && !b.revokedAt
    && String(b.principal?.email ?? "").toLowerCase() === me);
}

/** Reads live bindings plus best-effort people & tool labels from Platform Control.
 * Returns `{ supported: false, ... }` quietly against a server that has not shipped #1924 yet. */
async function loadLiveBindings(call, { viewer, businessId = null } = {}) {
  const empty = { supported: false, businessBindingsComplete: false, businessBindingsFailed: false, bindings: [], people: [], tools: [], seatTools: [], names: {}, providers: {} };
  if (typeof call !== "function" || !viewer) return empty;
  const listStrict = async (args = {}) => {
    const result = await call(BINDING_OPERATIONS.list, args);
    if (!Array.isArray(result?.bindings)) {
      throw Object.assign(new Error("list_agent_bindings returned no bindings array."), { code: "invalid_response" });
    }
    return result.bindings;
  };
  let bindings = [];
  let businessBindingsComplete = false;
  let businessBindingsFailed = false;
  try {
    if (viewer.staff) {
      bindings = await listStrict(businessId ? { businessId, includeRevoked: true } : { includeRevoked: true });
      businessBindingsComplete = true;
    } else {
      const ownPromise = listStrict({});
      let businessPromise = null;
      if (businessId && viewer.admin) {
        businessPromise = listStrict({ businessId }).then(
          (rows) => ({ ok: true, rows }),
          () => ({ ok: false, rows: [] }),
        );
      }
      const ownRows = await ownPromise;
      const businessResult = businessPromise ? await businessPromise : null;
      if (businessResult) {
        businessBindingsComplete = businessResult.ok;
        businessBindingsFailed = !businessResult.ok;
      }
      const seen = new Map();
      for (const rows of [ownRows, ...(businessResult?.ok ? [businessResult.rows] : [])]) {
        for (const row of rows) {
          if (row?.agentKey) seen.set(String(row.agentKey).toLowerCase(), row);
        }
      }
      bindings = [...seen.values()];
    }
  } catch (failure) {
    if (bindingUnavailable(failure)) return empty;
    throw failure;
  }

  const names = {};
  const providers = {};
  for (const b of bindings) {
    if (b?.toolLabels && typeof b.toolLabels === "object") Object.assign(names, b.toolLabels);
  }
  const peopleByEmail = new Map();
  if (viewer.email) {
    peopleByEmail.set(viewer.email.toLowerCase(), { email: viewer.email, name: viewer.name ?? null, staff: !!viewer.staff });
  }
  // What can be chosen one by one: the list Platform Control checks a choice against (list_customer_access), or what
  // it finds when this viewer can't read that. The data warehouse is never chosen on its own: "all tools" carries it.
  const listed = new Map(), found = new Map();

  if (businessId) {
    const reads = [];
    if (viewer.staff || viewer.admin) {
      // list_customer_access contract: { memberships[], toolAccess: { tools: [{ connectionId, label, provider }] }, staff[] }.
      reads.push(call("list_customer_access", { businessId }).then((data) => {
        const memberships = Array.isArray(data?.memberships) ? data.memberships : [];
        for (const member of memberships) {
          if (!member?.email || member.agent || member.status === "inactive" || member.status === "removal_pending") continue;
          const key = String(member.email).toLowerCase();
          peopleByEmail.set(key, {
            email: member.email,
            workosUserId: member.workosUserId || null,
            name: member.name || null,
            role: BINDING_ROLE_LABELS[member.roleSlug] ?? member.roleSlug ?? undefined,
            staff: false,
            buildAgents: member.buildAgents === true,
          });
        }
        const staffRows = Array.isArray(data?.staff) ? data.staff : [];
        for (const member of staffRows) {
          if (!member?.email) continue;
          const key = String(member.email).toLowerCase();
          if (!peopleByEmail.has(key)) peopleByEmail.set(key, { email: member.email, name: member.name || null, staff: true });
        }
        const accessTools = Array.isArray(data?.toolAccess?.tools) ? data.toolAccess.tools : [];
        for (const conn of accessTools) {
          const id = conn?.connectionId;
          if (!id) continue;
          const label = conn.label || bindingConnectorLabel(conn.provider) || id;
          names[id] = label;
          if (conn.provider) providers[id] = conn.provider;
          listed.set(id, { id, name: label, provider: conn.provider ?? undefined, description: bindingConnectorLabel(conn.provider) ?? undefined });
        }
      }, () => {}));
    }
    // discover_business_tools contract: { tools: [{ connectionId, connector, catalogId, ... }] }.
    // Only staff, admins, or people who can build agents pick business tools; a plain Viewer has no tool list.
    if (viewer.staff || viewer.admin || viewer.canBuild) {
      reads.push(call("discover_business_tools", { businessId }).then((data) => {
        const discovered = Array.isArray(data?.tools) ? data.tools : [];
        for (const conn of discovered) {
          const id = conn?.connectionId;
          if (!id) continue;
          const provider = conn.connector || conn.catalogId || undefined;
          const fallbackLabel = bindingConnectorLabel(conn.connector) ?? bindingConnectorLabel(conn.catalogId) ?? id;
          if (!names[id]) names[id] = fallbackLabel;
          if (provider && !providers[id]) providers[id] = provider;
          if ([conn.connector, conn.catalogId].some((kind) => /mdw-warehouse$/.test(kind ?? ""))) continue;
          found.set(id, { id, provider, description: conn.brand ?? undefined });
        }
      }, () => {}));
    }
    await Promise.all(reads);
  }

  const tools = listed.size ? [...listed.values()].map((tool) => ({ ...tool, provider: tool.provider ?? found.get(tool.id)?.provider }))
    : [...found.values()].map((tool) => ({ ...tool, name: names[tool.id] }));
  return {
    supported: true,
    businessBindingsComplete,
    businessBindingsFailed,
    bindings,
    people: [...peopleByEmail.values()],
    tools,
    seatTools: tools.map((tool) => tool.id),
    names,
    providers,
  };
}

/** True when `next` should replace `prev` in a card's local state: different key, strictly higher revision,
 * or on an equal revision anything that does not roll back acceptedAt/revokedAt (so personalAccess and lastUsedAt
 * updates from /profile or refreshes still flow through). */
function bindingShouldUpdate(prev, next) {
  if (!next) return false;
  if (!prev || prev.agentKey !== next.agentKey) return true;
  const prevRev = Number(prev.revision ?? 0);
  const nextRev = Number(next.revision ?? 0);
  if (nextRev !== prevRev) return nextRev > prevRev;
  if (prev.acceptedAt && !next.acceptedAt) return false;
  if (prev.revokedAt && !next.revokedAt) return false;
  return true;
}

export { BINDING_OPERATIONS, BINDING_TOOL_NAMES, BINDING_CHANGED_MESSAGE, bindingsClient, bindingChanged, bindingUnavailable, bindingActorEmail, bindingPerson, bindingFirstName, bindingWho, bindingOwnerDisplayName, bindingWorksFor, bindingAudienceOptions, bindingAudienceLine, bindingToolLogo, bindingToolLabel, bindingToolEntries, bindingCanUse, bindingStatus, bindingPersonalAccess, bindingView, bindingWorksForChoices, bindingAskedByChoices, bindingAskedByLine, BINDING_POLICIES, bindingRunsOn, bindingDraftToOperation, bindingNextSteps, bindingViewerOf, pendingBindingsFor, loadLiveBindings, bindingShouldUpdate };
