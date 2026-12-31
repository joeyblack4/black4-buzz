import test from "node:test";
import assert from "node:assert/strict";
import { installWorkspace, reviewUrl, workspaceChatTarget } from "../plugins/black4/plugin.js";

const site = "https://app.black4.ai";
const meadow = { businessId: "meadow", name: "Meadow", buzzCommunity: { communityId: "wss://meadow.example.test" } };
const larkfield = { businessId: "larkfield", name: "Larkfield", buzzCommunity: { communityId: "wss://larkfield.example.test" } };

async function bootWorkspace({ businesses = [meadow, larkfield], origin = "wss://meadow.example.test" } = {}) {
  const panels = new Map(), pages = new Map(), links = [], previews = [];
  const SmallCard = ({ children, ...props }) => ({ type: SmallCard, props, children });
  const ctx = {
    relay: { snapshot: () => ({ origin, viewer: "v".repeat(64) }) },
    reflect: { get: () => null },
    react: {
      createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
      useSyncExternalStore: (_, read) => read(),
      useState: (value) => [typeof value === "function" ? value() : value, () => {}],
      useEffect: () => {},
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
  const staffAccount = { kind: "staff" };
  const scope = installWorkspace(ctx, {
    account: () => staffAccount,
    listen: () => () => {},
    lookup: () => null,
    sections: { registerCard() {} },
    call: async (name) => {
      if (name === "list_businesses") return { businesses };
      return {};
    },
  });
  await new Promise((done) => setImmediate(done));
  return { scope, panel: panels.get("workspace"), page: pages.get("workspace"), links, previews, SmallCard };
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
      ["/standing-work?businessId=meadow", { tab: "jobs", business: "meadow" }],
      ["/standing-work/sw_42?businessId=meadow", { tab: "jobs", business: "meadow", job: "sw_42" }],
      ["/businesses/meadow?zoom=jobs", { tab: "jobs", business: "meadow" }],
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

    // Deliberately left on the web or deferred until replacement / cross-business lookup exists.
    const stayedWeb = [
      "/w/meadow",
      "/businesses/meadow/context/brand",
      "/businesses/meadow/context/brand/colors",
      "/standing-work/sw_42",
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
