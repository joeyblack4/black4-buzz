import test from "node:test";
import assert from "node:assert/strict";
import { installWorkspace, reviewUrl, workspaceChatTarget } from "../plugins/black4/plugin.js";

const site = "https://app.black4.ai";
const meadow = { businessId: "meadow", name: "Meadow", buzzCommunity: { communityId: "wss://meadow.example.test" } };
const larkfield = { businessId: "larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.test" } };
const ALL_VIEWS = ["work", "context", "home", "jobs", "reviews", "reports", "tools", "data", "company", "team", "you"];
const FULL_CAN = ["business:view", "business:manage", "context:edit", "connections:view", "connections:manage", "data:view", "work:request", "reviews:view", "reviews:approve", "reviews:publish", "users:manage", "agents:build"];
const screensFor = (businesses, views = ALL_VIEWS, can = FULL_CAN) =>
  Object.fromEntries(businesses.map((b) => [b.businessId, { views, can }]));

async function bootWorkspace({ businesses = [meadow, larkfield], origin = "wss://meadow.example.test", account = { kind: "staff" }, opened = [], navTarget = null } = {}) {
  const panels = new Map(), pages = new Map(), links = [], previews = [], effects = [];
  const SmallCard = ({ children, ...props }) => ({ type: SmallCard, props, children });
  const nav = {
    snapshot: () => (navTarget ? { entry: { target: navTarget } } : null),
    open: (dest) => { opened.push(dest); return { status: "opened" }; },
  };
  const ctx = {
    relay: { snapshot: () => ({ origin, viewer: "v".repeat(64) }) },
    reflect: { get: () => null },
    react: {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
      useSyncExternalStore: (_, read) => read(),
      useState: (value) => [typeof value === "function" ? value() : value, () => {}],
      useEffect: (fn) => { effects.push(fn); },
      useReducer: () => [0, () => {}],
      useRef: (current) => ({ current }),
    },
    pages: { register: (p) => pages.set(p.id, p), snapshot: () => [...pages.values()] },
    panels: { register: (p) => panels.set(p.id, p) },
    conversation: {
      ui: { SmallCard },
      registerLink: (l) => links.push(l),
      registerLinkPreview: (p) => previews.push(p),
    },
    effect() {},
  };
  const stableAccount = account && account.screens === undefined
    ? { ...account, screens: screensFor(account.kind === "customer" && Array.isArray(account.businesses) ? account.businesses : businesses) }
    : account;
  const scope = installWorkspace(ctx, {
    account: () => stableAccount,
    listen: () => () => {},
    lookup: (key) => (key === "navigation" ? nav : null),
    sections: { registerCard() {} },
    call: async (name) => {
      if (name === "list_businesses") return { businesses };
      return {};
    },
  });
  await new Promise((done) => setImmediate(done));
  return { scope, panel: panels.get("workspace"), page: pages.get("workspace"), links, previews, SmallCard, opened, effects };
}

test("8b: legacy bookmarks route to matching Buzz workspace screens in both side panel and full page", async () => {
  const { scope, panel, page } = await bootWorkspace();
  try {
    assert.ok(panel);
    assert.ok(page?.route?.validate);
    assert.equal(scope.snapshot().current?.businessId, "meadow");

    const workspaceCases = [
      // Existing canonical targets
      ["/businesses/meadow?zoom=jobs&item=job%3Asw_42", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?item=job%3Asw_42&zoom=jobs", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?zoom=work&item=goal%3Agoals%2Fspring.md", { tab: "home", business: "meadow", goal: "goals/spring.md" }],
      ["/businesses/meadow/context", { tab: "context", business: "meadow" }],
      ["/businesses/meadow/context?doc=ctx_42", { tab: "context", business: "meadow", doc: "ctx_42" }],
      ["/businesses/meadow/context?doc=notes%2FMarch%20plan.md", { tab: "context", business: "meadow", doc: "notes/March plan.md" }],
      ["/context?mode=new", { tab: "context" }],
      ["/roadmap", { tab: "jobs" }],
      ["/businesses/meadow/roadmap", { tab: "jobs", business: "meadow" }],
      ["/businesses/meadow/roadmap?item=card-42", { tab: "jobs", business: "meadow" }],
      ["/buzz-workspace?tab=roadmap&business=meadow", { tab: "jobs", business: "meadow" }],
      ["/buzz-workspace?tab=team&business=meadow", { tab: "tools", business: "meadow" }],
      ["/buzz-workspace?tab=jobs&business=meadow&job=sw_42", { tab: "jobs", business: "meadow", job: "sw_42" }],
      // Newly routed 8b legacy bookmarks
      ["/standing-work?businessId=meadow", { tab: "jobs", business: "meadow", view: "list" }],
      ["/standing-work/sw_42?businessId=meadow", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?zoom=jobs", { tab: "jobs", business: "meadow", view: "list" }],
      ["/businesses/meadow?zoom=work", { tab: "home", business: "meadow" }],
      ["/businesses/meadow/skills", { tab: "jobs", business: "meadow", view: "skills" }],
      ["/businesses/meadow/context/", { tab: "context", business: "meadow" }],
      ["/businesses/meadow/brain?doc=ctx_42", { tab: "context", business: "meadow", doc: "ctx_42" }],
      ["/businesses/meadow/brain/", { tab: "context", business: "meadow" }],
      ["/context?business=meadow&doc=ctx_42", { tab: "context", business: "meadow", doc: "ctx_42" }],
      ["/context?business=meadow", { tab: "context", business: "meadow" }],
      ["/integrations?businessId=meadow", { tab: "tools", business: "meadow" }],
      ["/integrations?businessId=meadow&connection=conn_42", { tab: "tools", business: "meadow", tool: "conn_42" }],
      ["/data?businessId=meadow", { tab: "data", business: "meadow" }],
      ["/data/sources?businessId=meadow", { tab: "data", business: "meadow" }],
      ["/businesses/meadow/settings", { tab: "company", business: "meadow" }],
      ["/agent-activity?businessId=meadow", { tab: "jobs", business: "meadow", view: "activity" }],
    ];

    for (const [path, expected] of workspaceCases) {
      const url = site + path;
      assert.equal(panel.matches(url), true, `${path} should match workspace panel`);
      assert.equal(panel.matches({ url }), true, `${path} object target should match`);
      assert.equal(reviewUrl(url), null, `${path} must not match Reviews`);
      const side = panel.component({ target: url });
      const sideTarget = side.type(side.props);
      assert.deepEqual(sideTarget.props.params, expected, `${path} side panel params`);
      const route = side.props.navigation.target.route;
      assert.equal(page.route.validate(route.params), true, `${path} saved route must validate`);
      const full = page.component({ route });
      assert.deepEqual(full.props.params, expected, `${path} full page params must match side panel`);
    }

    // Reviews URLs stay exclusively on Reviews.
    for (const path of ["/reviews", "/reviews?business=meadow", "/r/rv_example?item=hero&v=3"]) {
      const url = site + path;
      assert.equal(panel.matches(url), false, `${path} must not match workspace panel`);
      assert.equal(reviewUrl(url), url, `${path} must preserve exact Reviews URL`);
    }

    // Deliberately left on the web or deferred until replacement exists.
    const stayedWeb = [
      "/w/meadow",
      "/businesses/meadow/context/brand",
      "/businesses/meadow/context/brand/colors",
      "/standing-work",
      "/data/datasets/reporting/sales?businessId=meadow",
      "/businesses/meadow",
    ];
    for (const path of stayedWeb) {
      const url = site + path;
      assert.equal(panel.matches(url), false, `${path} should remain unmatched`);
      assert.equal(workspaceChatTarget(url), null, `${path} should not claim chat target`);
      assert.equal(reviewUrl(url), null, `${path} must not claim Reviews`);
    }
  } finally {
    scope.dispose();
  }
});

test("8b: /standing-work/:id without a business uses the sole business or shows a picker keeping the job in the link", async () => {
  const bareUrl = site + "/standing-work/sw_42";
  assert.deepEqual(workspaceChatTarget(bareUrl), { tab: "jobs", job: "sw_42" });
  assert.deepEqual(workspaceChatTarget(bareUrl + "/"), { tab: "jobs", job: "sw_42" });
  assert.equal(workspaceChatTarget(site + "/standing-work/sw_42?evil=1"), null);
  assert.equal(workspaceChatTarget(site + "/standing-work/a%2Fb"), null);

  // 1. Exactly one business (mapped community): opens the job in that business directly without guessing.
  const sole = await bootWorkspace({
    businesses: [meadow],
    origin: "wss://meadow.example.test",
    account: { kind: "customer", businesses: [{ businessId: "meadow", name: "Meadow", status: "active" }] },
  });
  try {
    assert.equal(sole.panel.matches(bareUrl), true);
    const side = sole.panel.component({ target: bareUrl });
    const rendered = side.type(side.props);
    assert.deepEqual(rendered.props.params, { tab: "jobs", business: "meadow", job: "sw_42" });
    const full = sole.page.component({ route: side.props.navigation.target.route });
    assert.deepEqual(full.props.params, { tab: "jobs", business: "meadow", job: "sw_42" });
  } finally {
    sole.scope.dispose();
  }

  // 2. Exactly one business (unmapped community): auto-selects the sole business and opens the job there.
  const unboundSole = { businessId: "meadow", name: "Meadow", status: "active" };
  const unmapped = await bootWorkspace({
    businesses: [unboundSole],
    origin: "wss://unmapped.example.test",
    account: { kind: "customer", businesses: [unboundSole] },
  });
  try {
    const side = unmapped.panel.component({ target: bareUrl });
    side.type(side.props);
    assert.equal(unmapped.effects.length > 0, true);
    for (const fn of unmapped.effects.splice(0)) fn();
    assert.equal(unmapped.scope.snapshot().current?.businessId, "meadow");
    const after = side.type(side.props);
    assert.deepEqual(after.props.params, { tab: "jobs", business: "meadow", job: "sw_42" });
  } finally {
    unmapped.scope.dispose();
  }

  // 3. Multiple businesses in a shared community (even when current is set to Black 4):
  //    never guesses; shows the business picker and keeps job=sw_42 in the opened link.
  const own = { businessId: "business-black4", name: "Black 4", status: "active" };
  const sharedMeadow = { businessId: "meadow", name: "Meadow", status: "active" };
  const sharedLarkfield = { businessId: "larkfield", name: "Larkfield", status: "active" };
  const opened = [];
  const navTarget = { kind: "conversation", channelId: "chan_1", scope: { viewer: "v".repeat(64), communityOrigin: "wss://black4.communities.buzz.xyz" } };
  const multi = await bootWorkspace({
    businesses: [own, sharedMeadow, sharedLarkfield],
    origin: "wss://black4.communities.buzz.xyz",
    opened,
    navTarget,
  });
  try {
    assert.equal(multi.scope.snapshot().current?.businessId, "business-black4");
    const side = multi.panel.component({ target: bareUrl });
    const prompt = side.type(side.props);
    assert.equal(prompt.props.title, "Choose a business for this job");
    const popup = prompt.props.action;
    assert.deepEqual(popup.props.options.map((o) => o.id), ["business-black4", "larkfield", "meadow"]);
    popup.props.onChange("larkfield");
    assert.equal(multi.scope.snapshot().current?.businessId, "larkfield");
    assert.equal(opened.length, 1);
    const panelTargetUrl = new URL(opened[0].detail.target);
    assert.equal(panelTargetUrl.pathname, "/buzz-workspace");
    assert.equal(panelTargetUrl.searchParams.get("tab"), "jobs");
    assert.equal(panelTargetUrl.searchParams.get("business"), "larkfield");
    assert.equal(panelTargetUrl.searchParams.get("job"), "sw_42");

    // Full-page route also prompts and keeps job=sw_42 when a business is picked.
    const fullOpened = [];
    const multiFull = await bootWorkspace({
      businesses: [own, sharedMeadow, sharedLarkfield],
      origin: "wss://black4.communities.buzz.xyz",
      opened: fullOpened,
    });
    try {
      const fullPrompt = multiFull.page.component({ route: { version: 1, params: { tab: "jobs", job: "sw_42" } } });
      assert.equal(fullPrompt.props.title, "Choose a business for this job");
      fullPrompt.props.action.props.onChange("meadow");
      assert.equal(multiFull.scope.snapshot().current?.businessId, "meadow");
      assert.deepEqual(fullOpened[0].route.params, { tab: "jobs", business: "meadow", job: "sw_42" });
    } finally {
      multiFull.scope.dispose();
    }

    // Link chip and preview card render safely without guessing or crashing.
    const bizLink = multi.links.find((l) => l.id === "business-item");
    const bizPreview = multi.previews.find((p) => p.id === "business-item");
    assert.equal(bizLink.matches(bareUrl), true);
    assert.equal(bizLink.component({ url: bareUrl }).props.label, "Job");
    assert.equal(bizPreview.matches(bareUrl), true);
    const card = bizPreview.component({ url: bareUrl, open: () => true, dismiss: () => {} });
    assert.equal(card.props.caption, "Choose a business to open");
  } finally {
    multi.scope.dispose();
  }

  // 4. Multiple businesses total, currently inside a single-business community:
  //    never guesses Meadow silently; asks before opening sw_42 in Meadow.
  const openedDedicated = [];
  const dedicated = await bootWorkspace({
    businesses: [meadow, larkfield],
    origin: "wss://meadow.example.test",
    opened: openedDedicated,
  });
  try {
    const side = dedicated.panel.component({ target: bareUrl });
    const prompt = side.type(side.props);
    assert.equal(prompt.props.title, "Choose a business for this job");
    assert.equal(prompt.props.action.children[0], "Open in Meadow");
  } finally {
    dedicated.scope.dispose();
  }
});

test("8b: unknown, duplicate, or cross-business bookmark parameters fail closed", async () => {
  const rejected = [
    "/standing-work/sw_42?businessId=meadow&evil=1",
    "/standing-work?businessId=meadow&businessId=larkfield",
    "/integrations?businessId=meadow&connection=conn_42&evil=1",
    "/integrations?businessId=meadow&tab=admin",
    "/data?businessId=meadow&sql=drop",
    "/data/sources?businessId=meadow&extra=1",
    "/businesses/meadow/settings?edit=1",
    "/businesses/meadow/skills?edit=1",
    "/businesses/meadow/brain?doc=ctx_42&mode=edit",
    "/context?business=meadow&mode=edit",
    "/agent-activity?businessId=meadow&limit=999",
    "/businesses/meadow?zoom=jobs&item=bad",
    "/businesses/meadow/context/brand?doc=ctx_42",
  ];
  for (const path of rejected) {
    assert.equal(workspaceChatTarget(site + path), null, `${path} must be rejected`);
  }

  // Inside Meadow's mapped community, another business's bookmark is unavailable rather than switching silently.
  const { scope, panel, previews, links, SmallCard } = await bootWorkspace();
  try {
    for (const path of [
      "/standing-work/sw_42?businessId=larkfield",
      "/integrations?businessId=larkfield&connection=conn_42",
      "/businesses/larkfield/settings",
    ]) {
      const side = panel.component({ target: site + path });
      assert.equal(side.props.linked, true, `${path} must be marked linked`);
      const rendered = side.type(side.props);
      assert.equal(rendered.props.title, "This link isn’t available in this community", `${path} must refuse foreign community link`);
    }

    // Link chips and small preview cards work for Tools, Data, Company, Skills, and Activity without crashing.
    const bizPreview = previews.find((p) => p.id === "business-item");
    const bizLink = links.find((l) => l.id === "business-item");
    for (const [path, expectedLabel] of [
      ["/integrations?businessId=meadow&connection=conn_42", "Tools"],
      ["/data?businessId=meadow", "Data"],
      ["/businesses/meadow/settings", "Company"],
      ["/businesses/meadow/skills", "Skills"],
      ["/agent-activity?businessId=meadow", "Activity"],
      ["/standing-work/sw_42?businessId=meadow", "Job"],
    ]) {
      const url = site + path;
      assert.equal(bizLink.matches(url), true);
      const chip = bizLink.component({ url });
      assert.equal(chip.props.label, expectedLabel, `${path} LinkChip label`);
      assert.equal(bizPreview.matches(url), true);
      const card = bizPreview.component({ url, open: () => true, dismiss: () => {} });
      assert.ok(card, `${path} preview rendered`);
      if (["Tools", "Data", "Company"].includes(expectedLabel)) {
        assert.equal(card.type, SmallCard, `${path} renders SmallCard directly without workLinkCard`);
      }
    }
  } finally {
    scope.dispose();
  }

  // In a shared/unmapped community with both businesses available, another business's bookmark prompts before switching.
  const sharedMeadow = { businessId: "meadow", name: "Meadow" };
  const sharedLarkfield = { businessId: "larkfield", name: "Larkfield" };
  const shared = await bootWorkspace({ businesses: [sharedMeadow, sharedLarkfield], origin: "wss://shared.example.test" });
  try {
    shared.scope.choose(shared.scope.snapshot(), sharedMeadow);
    assert.equal(shared.scope.snapshot().current?.businessId, "meadow");
    for (const path of [
      "/standing-work/sw_42?businessId=larkfield",
      "/integrations?businessId=larkfield&connection=conn_42",
      "/businesses/larkfield/settings",
    ]) {
      const side = shared.panel.component({ target: site + path });
      assert.equal(side.props.linked, true, `${path} must be marked linked`);
      const rendered = side.type(side.props);
      assert.equal(rendered.props.title, "This link is for Larkfield", `${path} must ask before switching`);
    }
  } finally {
    shared.scope.dispose();
  }
});
