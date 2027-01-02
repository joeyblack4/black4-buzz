import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workspaceCall } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/home-model.js",
    "src/workspace/home-data.js",
    "src/workspace/company-tab-model.js",
    "src/workspace/company-tab-data.js",
    "src/workspace/company-tools-model.js",
    "src/workspace/company-tools-ui.js",
    "src/workspace/company-access-model.js",
    "src/workspace/company-access-data.js",
    "src/workspace/company-access-ui.js",
    "src/workspace/company-details.js",
    "src/workspace/company-tab-ui.js",
    "src/workspace/activity-model.js",
    "src/workspace/activity-data.js",
    "src/workspace/activity-ui.js",
    "src/workspace/skills-model.js",
    "src/workspace/skills-data.js",
    "src/workspace/skills-ui.js",
  ]
    .map((path) => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat(
      "const bindingToolLogo = () => null, panelUnwrap = (x) => x;",
      "return { companyTabStore, companyTabScreens, companyDetailsStore, companyDetailsScreens, companyAccessStore, companyAccessScreens, companyPastRequests, companyToolLevelChip, activityStore, activityScreens, activityRangeFrom, workStore, workSkillFolders, skillsDetailStore, skillsValidateDraft, skillsScreens };",
    )
    .join("\n"),
)();

const {
  companyTabStore,
  companyTabScreens,
  companyDetailsStore,
  companyDetailsScreens,
  companyAccessStore,
  companyAccessScreens,
  companyPastRequests,
  companyToolLevelChip,
  activityStore,
  activityScreens,
  activityRangeFrom,
  workStore,
  workSkillFolders,
  skillsDetailStore,
  skillsValidateDraft,
  skillsScreens,
} = mod;

function renderTree(element) {
  if (element == null || typeof element !== "object") return element;
  if (Array.isArray(element)) return element.map(renderTree);
  if (typeof element.type === "function") {
    return renderTree(element.type({ ...(element.props ?? {}), children: element.children }));
  }
  return {
    ...element,
    props: element.props
      ? Object.fromEntries(
          Object.entries(element.props).map(([k, v]) => [k, v && typeof v === "object" && ("type" in v || Array.isArray(v)) ? renderTree(v) : v]),
        )
      : {},
    children: Array.isArray(element.children) ? element.children.map(renderTree) : [],
  };
}

function textOf(node) {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (typeof node === "object") {
    const parts = [];
    for (const k of ["title", "description", "subtitle", "label", "message", "value", "eyebrow", "detail", "text"]) {
      if (typeof node.props?.[k] === "string") parts.push(node.props[k]);
    }
    if (Array.isArray(node.props?.chips)) {
      for (const chip of node.props.chips) if (chip?.label) parts.push(chip.label);
    }
    for (const k of ["header", "trailing", "actions", "meta", "children"]) {
      if (node.props?.[k] != null) parts.push(textOf(node.props[k]));
    }
    if (Array.isArray(node.children)) parts.push(node.children.map(textOf).join(" "));
    return parts.filter(Boolean).join(" ");
  }
  return "";
}

function findAll(node, pred, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const item of node) findAll(item, pred, out);
    return out;
  }
  if (pred(node)) out.push(node);
  for (const k of ["header", "trailing", "actions", "meta", "children"]) {
    if (node.props?.[k] != null) findAll(node.props[k], pred, out);
  }
  if (Array.isArray(node.children)) findAll(node.children, pred, out);
  return out;
}

function makeReact() {
  const states = [];
  let idx = 0;
  return {
    reset() { idx = 0; },
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    Fragment: ({ children }) => children,
    useId: () => `id-${idx++}`,
    useRef: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = { current: init };
      return states[i];
    },
    useState: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
    },
    useEffect: () => {},
    useLayoutEffect: () => {},
    useSyncExternalStore: (_, snap) => snap(),
  };
}

test("Company user walkthrough: exposes data areas, businessMap.inherited, orgId, staff roster, 30d access requests, hasPubkey, offboarding jobs, updatedAt, and access log drill-in", async () => {
  assert.equal(companyToolLevelChip("work").tone, "blue");
  assert.equal(companyPastRequests([
    { id: "r1", status: "pending", askedAt: "2027-01-02T00:00:00Z" },
    { id: "r2", status: "declined", askedAt: "2026-12-20T00:00:00Z", decidedAt: "2026-12-21T00:00:00Z" },
  ]).length, 1);

  const accessPayload = {
    businessId: "alpine",
    binding: { businessId: "alpine", organizationId: "org_alpine_99", businessName: "Alpine Bakery" },
    reportingTimezone: "America/Los_Angeles",
    staff: [{ workosUserId: "st_1", email: "chris@black4.ai", name: "Chris Staff", moneyMapAccess: "edit" }],
    memberships: [
      { id: "m_admin", workosUserId: "u_admin", email: "owner@alpine.test", name: "Alex Owner", roleSlug: "business-admin", status: "active" },
      { id: "m_sam", workosUserId: "u_sam", email: "sam@alpine.test", name: "Sam Reviewer", roleSlug: "business-reviewer", status: "active", moneyMapAccess: "view", buildAgents: true },
    ],
    invitations: [],
    toolAccess: { tools: [], people: [], groups: [] },
  };
  const requestsPayload = {
    businessId: "alpine",
    requests: [
      { id: "req_1", email: "new@alpine.test", status: "pending", askedAt: "2027-01-02T00:00:00Z", decidedAt: null, decidedBy: null, note: "Need access", hasPubkey: true },
      { id: "req_2", email: "old@alpine.test", status: "declined", askedAt: "2026-12-15T00:00:00Z", decidedAt: "2026-12-16T00:00:00Z", decidedBy: "Alex Owner", note: "Wrong org", hasPubkey: false },
    ],
  };
  const personAccessPayload = {
    businessId: "alpine",
    person: { id: "u_sam", name: "Sam Reviewer", email: "sam@alpine.test", status: "active", role: { slug: "business-reviewer", name: "Reviewer" } },
    access: {
      active: true,
      screens: [{ id: "reviews", shown: true, why: "Reviewer role" }],
      tools: { known: true, list: [] },
      data: { known: true, areas: ["sales", "marketing"], records: true, why: "Reviewer sees sales & marketing." },
      agents: { build: true, change: true, why: "Enabled by Admin." },
      businessMap: { known: true, level: "edit", inherited: "view", change: { off: "view", view: "view", edit: "edit" }, why: "Personal grant." },
    },
  };

  let removedSam = false;
  const store = companyTabStore(async (name) => {
    if (name === "list_customer_access") {
      return {
        ...accessPayload,
        memberships: removedSam ? accessPayload.memberships.filter((m) => m.id !== "m_sam") : accessPayload.memberships,
      };
    }
    if (name === "list_access_requests") return requestsPayload;
    if (name === "list_agent_bindings") return { bindings: [] };
    if (name === "get_person_access") return personAccessPayload;
    if (name === "revoke_customer_access") {
      removedSam = true;
      return {
        businessId: "alpine",
        revoked: "membership",
        id: "m_sam",
        offboarding: {
          agentLinksRevoked: 2,
          agentSeatEnded: true,
          jobsTheyOwn: [{ jobId: "sw_weekly", name: "Weekly Ads Audit", shared: true }],
        },
      };
    }
    return {};
  });

  await store.load("alpine");
  await store.loadPersonAccess("alpine", "u_sam");

  const openedTabs = [];
  const react = makeReact();
  const { CompanyView } = companyTabScreens(react, store, { manage: true, staff: true, viewerEmail: "owner@alpine.test", businessName: "Alpine Bakery" });
  react.reset();
  const listTree = renderTree(CompanyView({ businessId: "alpine", openTab: (t, p) => openedTabs.push({ t, p }) }));
  const listText = textOf(listTree);
  assert.match(listText, /Buzz key included/);
  assert.match(listText, /Recent access requests \(1\)/);
  assert.match(listText, /Organization & Black 4 staff \(1\)/);
  // Open each disclosure cleanly in its own render instance (avoiding hook-slot shift from nested disclosures)
  const openDisclosureAndRead = (labelRe) => {
    const r = makeReact();
    const View = companyTabScreens(r, store, { manage: true, staff: true, viewerEmail: "owner@alpine.test", businessName: "Alpine Bakery" }).CompanyView;
    r.reset();
    const tree = renderTree(View({ businessId: "alpine", openTab: (t, p) => openedTabs.push({ t, p }) }));
    const btn = findAll(tree, (n) => n.type === "button" && typeof n.props?.onClick === "function" && labelRe.test(textOf(n)))[0];
    assert.ok(btn, `disclosure button matching ${labelRe} should exist`);
    btn.props.onClick();
    r.reset();
    return textOf(renderTree(View({ businessId: "alpine", openTab: (t, p) => openedTabs.push({ t, p }) })));
  };
  assert.match(openDisclosureAndRead(/Recent access requests/), /old@alpine\.test/);
  const orgText = openDisclosureAndRead(/Organization & Black 4 staff/);
  assert.match(orgText, /org_alpine_99/);
  assert.match(orgText, /Chris Staff/);
  assert.match(openDisclosureAndRead(/What each role can do/), /Exact role permissions/);

  // Inspect Person detail -> data.areas + businessMap.inherited
  const personReact = makeReact();
  const PersonCompanyView = companyTabScreens(personReact, store, { manage: true, staff: true, viewerEmail: "owner@alpine.test", businessName: "Alpine Bakery" }).CompanyView;
  personReact.reset();
  const personText = textOf(renderTree(PersonCompanyView({ businessId: "alpine", params: { person: "m_sam" } })));
  assert.match(personText, /Data areas/);
  assert.match(personText, /sales, marketing/);
  assert.match(personText, /Role default: view/);

  // Remove Sam -> verify offboarding summary & clickable job link
  await store.remove("alpine", { id: "m_sam", name: "Sam Reviewer", email: "sam@alpine.test", memberships: [{ id: "m_sam", email: "sam@alpine.test", status: "active" }] });
  const postReact = makeReact();
  const PostView = companyTabScreens(postReact, store, { manage: true, staff: true, viewerEmail: "owner@alpine.test", businessName: "Alpine Bakery" }).CompanyView;
  postReact.reset();
  const postTree = renderTree(PostView({ businessId: "alpine", openTab: (t, p) => openedTabs.push({ t, p }) }));
  const postText = textOf(postTree);
  assert.match(postText, /Sam Reviewer offboarding summary/);
  assert.match(postText, /2 agent links revoked/);
  assert.match(postText, /Weekly Ads Audit/);

  // Company details updatedAt
  const dStore = companyDetailsStore(async () => ({ businessId: "alpine", name: "Alpine Bakery", legalName: "Alpine LLC", website: "https://alpine.example", updatedAt: "2027-01-01T12:00:00Z" }));
  await dStore.load("alpine");
  const dReact = makeReact();
  const DetailsView = companyDetailsScreens(dReact, dStore, { manage: true }).View;
  dReact.reset();
  const detailsText = textOf(renderTree(DetailsView({ businessId: "alpine", onDraft: () => {} })));
  assert.match(detailsText, /Last updated/);

  // Access log row drill-in exposes app, askerWorkosUserId, connectionId, agentKey
  const aStore = companyAccessStore(async (name) => {
    if (name === "list_customer_access") return accessPayload;
    if (name === "get_access_log") {
      return {
        businessId: "alpine",
        entries: [{
          id: "log_42",
          at: "2027-01-02T01:00:00Z",
          kind: "customer",
          workosUserId: "u_sam",
          app: "buzz-desktop",
          agentKey: "agent_scout_1",
          askerWorkosUserId: "u_admin",
          connectionId: "conn_shopify_9",
          operation: "get_orders",
          effect: "read",
          outcome: "error",
          code: "read_only_denied",
          ms: 142,
        }],
        nextBefore: null,
      };
    }
    return {};
  });
  await aStore.load("alpine");
  await aStore.loadLog("alpine", { person: "" });
  const lReact = makeReact();
  const AuditView = companyAccessScreens(lReact, aStore, { manage: true }).View;
  lReact.reset();
  const logTree = renderTree(AuditView({ businessId: "alpine", place: { section: "audit", view: "log" }, open: () => {} }));
  const rowBtn = findAll(logTree, (n) => typeof n.props?.onClick === "function" && /get_orders/.test(textOf(n)))[0];
  assert.ok(rowBtn, "clickable log row should exist");
  rowBtn.props.onClick();
  lReact.reset();
  const expandedText = textOf(renderTree(AuditView({ businessId: "alpine", place: { section: "audit", view: "log" }, open: () => {} })));
  assert.match(expandedText, /buzz-desktop/);
  assert.match(expandedText, /agent_scout_1/);
  assert.match(expandedText, /conn_shopify_9/);
  assert.match(expandedText, /Alex Owner/);
});

test("Activity user walkthrough: range picker sends from, exposes approved/changes/rejected, resultText, changeState, and hasNewerVersion", async () => {
  assert.equal(activityRangeFrom("7d", Date.parse("2027-01-08T00:00:00Z")), "2027-01-01");

  const calls = [];
  const store = activityStore(async (name, args) => {
    calls.push({ name, args });
    return {
      from: args.from || "2026-12-05",
      to: "2027-01-02",
      businessId: "alpine",
      generatedAt: "2027-01-02T00:00:00Z",
      source: "platform_control",
      freshness: "live",
      note: "Live summary",
      byAgent: [{ agent: "Scout", published: 5, decided: 4, approved: 3, rejected: 1, changesRequested: 0, approvalRate: 0.75, executed: 3, wentLive: 2, contextEdits: 1, agentWrites: 0 }],
      byModel: [{ model: "gemini-3", published: 5, decided: 4, approved: 3, rejected: 1, changesRequested: 0, approvalRate: 0.75, executed: 3, wentLive: 2, contextEdits: 1, agentWrites: 0 }],
      events: [{
        id: "ev_1",
        kind: "change_published",
        at: "2027-01-02T00:00:00Z",
        kindLabel: "Change published",
        businessId: "alpine",
        businessName: "Alpine Bakery",
        agent: "Scout",
        model: "gemini-3",
        harness: "buzz",
        person: "Alex",
        requestedBy: "Alex",
        subject: "Update Google Ads budget",
        outcome: "Approved",
        link: "https://app.black4.ai/businesses/alpine/reviews/rev_1",
        resultText: "Budget increased from $50/day to $65/day cleanly.",
        changeState: "done",
        hasNewerVersion: true,
        verifiedPublisher: { person: "Alex", agentKey: "pk_scout" },
      }],
      nextBefore: null,
    };
  }, { now: () => Date.parse("2027-01-02T12:00:00Z") });

  await store.load("alpine");
  await store.load("alpine", { range: "7d", force: true });
  assert.equal(calls[1].args.from, "2026-12-26");

  const react = makeReact();
  const { ActivityView } = activityScreens(react, store);
  react.reset();
  const tree = renderTree(ActivityView({ businessId: "alpine", compact: true }));
  const text = textOf(tree);
  assert.match(text, /Last 7 days/);
  assert.match(text, /1 rejected/);
  assert.match(text, /3 executed/);
  assert.match(text, /Superseded/);

  // Click into EventDetail
  const eventBtn = findAll(tree, (n) => typeof n.props?.onClick === "function" && /Update Google Ads budget/.test(textOf(n)))[0];
  assert.ok(eventBtn, "activity event row should be clickable");
  eventBtn.props.onClick();
  react.reset();
  const detailText = textOf(renderTree(ActivityView({ businessId: "alpine", compact: true })));
  assert.match(detailText, /Budget increased from \$50\/day to \$65\/day cleanly/);
  assert.match(detailText, /A newer version exists/);
  assert.match(detailText, /Change state/);
  assert.match(detailText, /pk_scout/);
});

test("Skills user walkthrough: fixes 64/1200 validation limits, exposes toolsUnknown, folder flags, sources, warnings, files[], and staff history/reach", async () => {
  assert.match(skillsValidateDraft({ name: "a".repeat(65), description: "Ok", body: "# Steps" }), /64 characters/);
  assert.match(skillsValidateDraft({ name: "bad--slug", description: "Ok", body: "# Steps" }), /single hyphens/);
  assert.equal(skillsValidateDraft({ name: "valid-slug", description: "x".repeat(900), body: "# Steps" }), "");
  assert.match(skillsValidateDraft({ name: "valid-slug", description: "x".repeat(1201), body: "# Steps" }), /1200 characters/);

  const folders = workSkillFolders({
    canChange: true,
    folders: [{ name: "Ops", on: true, defaultOn: true, customerVisible: false, customerRequired: false, setBy: "staff", skills: 2, waitingOn: [] }],
    skills: [],
  });
  assert.match(folders[0].description, /default on/);
  assert.match(folders[0].description, /staff-only folder/);
  assert.match(folders[0].description, /set by Black 4/);

  const sampleSkills = {
    businessId: "alpine",
    canChange: true,
    toolsUnknown: true,
    teams: [],
    folders: [{ name: "Ops", on: true, defaultOn: true, customerVisible: true, customerRequired: false, setBy: "customer", skills: 1, waitingOn: [] }],
    skills: [{ name: "copychief", folder: "Ops", version: 4, description: "Ad review", needs: [], reason: "folder", state: "on", missing: [] }],
    teamSkills: [],
    ownSkills: [],
    counts: { on: 1, waiting: 0, off: 0 },
  };
  const call = workspaceCall(
    { valid: () => true },
    { current: { businessId: "alpine", name: "Alpine Bakery" }, staff: true, account: { name: "Joey" } },
    async (name, args) => {
      if (name === "get_business_skills") return sampleSkills;
      if (name === "get_skill") {
        return {
          businessId: "alpine",
          name: args.name,
          version: 4,
          folder: "Ops",
          body: "# Steps",
          files: [{ path: "references/guide.md", sizeBytes: 512, sha256: "abcdef1234567890" }],
          sources: [{ url: "https://docs.example/ads", title: "Official Ads Guide", kind: "vendor", watch: true, reviewedAt: "2026-12-30" }],
          updatedAt: "2027-01-01T00:00:00Z",
          delivery: { id: "dlv_1", at: "2027-01-02T00:00:00Z" },
        };
      }
      if (name === "get_skill_history") {
        return {
          name: args.name,
          version: 4,
          versions: [{ version: 4, current: true, description: "Ad review", needs: [], files: 1, note: "Tightened rubric", createdBy: "Joey", agent: null, model: null, requestedBy: null, createdAt: "2027-01-01T00:00:00Z" }],
        };
      }
      if (name === "get_skill_reach") {
        return { name: args.name, businesses: [{ businessId: "alpine" }], waiting: [], turnedOff: [] };
      }
      if (name === "save_skill") {
        return { name: args.name, version: 1, outcome: "created", warnings: ["Unknown tool `old_tool` referenced."], ownedBy: args.ownedBy };
      }
      return {};
    },
  );

  const work = workStore(call);
  const detail = skillsDetailStore(call, work);
  await work.loadSkills("alpine");
  await detail.loadSkill("alpine", "copychief");
  await detail.loadHistory("copychief");
  await detail.loadReach("copychief");

  const listReact = makeReact();
  const { SkillsWorkspaceView, SkillDetail } = skillsScreens(listReact, work, detail, { staff: true });
  listReact.reset();
  const listText = textOf(renderTree(SkillsWorkspaceView({ businessId: "alpine", businessName: "Alpine Bakery", jobs: [] })));
  assert.match(listText, /Tool status couldn't be checked/);
  assert.match(listText, /set by your team/);

  const detailReact = makeReact();
  const Detail = skillsScreens(detailReact, work, detail, { staff: true }).SkillDetail;
  detailReact.reset();
  const detailTree = renderTree(Detail({
    businessId: "alpine",
    businessName: "Alpine Bakery",
    skillsData: sampleSkills,
    item: sampleSkills.skills[0],
    kind: "shared",
    jobs: [],
    onBack: () => {},
  }));
  const collapsedDetailText = textOf(detailTree);
  assert.match(collapsedDetailText, /abcdef123456/);
  assert.match(collapsedDetailText, /Sources \(1\)/);
  assert.match(collapsedDetailText, /Skill record/);
  assert.match(collapsedDetailText, /Version history \(staff\)/);
  assert.match(collapsedDetailText, /Business reach \(staff\)/);
  // Open each disclosure cleanly in its own render instance
  const openSkillDisclosure = (labelRe) => {
    const r = makeReact();
    const V = skillsScreens(r, work, detail, { staff: true }).SkillDetail;
    r.reset();
    const t = renderTree(V({ businessId: "alpine", businessName: "Alpine Bakery", skillsData: sampleSkills, item: sampleSkills.skills[0], kind: "shared", jobs: [], onBack: () => {} }));
    const btn = findAll(t, (n) => n.type === "button" && typeof n.props?.onClick === "function" && labelRe.test(textOf(n)))[0];
    assert.ok(btn, `disclosure matching ${labelRe} should exist`);
    btn.props.onClick();
    r.reset();
    return textOf(renderTree(V({ businessId: "alpine", businessName: "Alpine Bakery", skillsData: sampleSkills, item: sampleSkills.skills[0], kind: "shared", jobs: [], onBack: () => {} })));
  };
  assert.match(openSkillDisclosure(/Sources/), /Official Ads Guide/);
  assert.match(openSkillDisclosure(/Skill record/), /dlv_1/);
  assert.match(openSkillDisclosure(/Version history/), /Tightened rubric/);
  assert.match(openSkillDisclosure(/Business reach/), /Active businesses/);
});
