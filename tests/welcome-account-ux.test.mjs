import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";
import { freshPlugin } from "./fakes.mjs";
import { youAsks, youAskExpiryLabel, youAccounts } from "../plugins/black4/plugin.js";

const { welcomeContent } = await freshPlugin();

const copy = join(mkdtempSync(join(tmpdir(), "you-ux-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { youTabStore, youTabScreens };`);
const { youTabStore, youTabScreens } = await import(pathToFileURL(copy));

test("Welcome user walkthrough: renders official 2027 BrandWordmark, pending buzzSetup community join, and expired-invite fallback", () => {
  const states = [];
  let idx = 0;
  const React = {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() }, children: children.flat() }),
    useState: (init) => {
      const i = idx++;
      if (!(i in states)) states[i] = typeof init === "function" ? init() : init;
      return [states[i], (v) => { states[i] = typeof v === "function" ? v(states[i]) : v; }];
    },
    useRef: (v) => ({ current: v }),
    useEffect: () => {},
    useLayoutEffect: () => {},
    useId: () => `id-${idx++}`,
  };
  const expand = (node) => {
    if (!node || typeof node !== "object") return node;
    if (typeof node.type === "function") return expand(node.type(node.props));
    return { ...node, children: (node.children ?? []).map(expand) };
  };
  const textOf = (n) => (typeof n === "string" ? n : !n || typeof n !== "object" ? "" : (n.children ?? []).map(textOf).join(" "));
  const findAll = (n, pred, out = []) => {
    if (!n || typeof n !== "object") return out;
    if (pred(n)) out.push(n);
    for (const c of n.children ?? []) findAll(c, pred, out);
    return out;
  };

  const Welcome = welcomeContent(React);
  const joined = [];
  idx = 0;
  const tree = expand(Welcome({
    account: { name: "Alex Owner", email: "alex@alpine.test" },
    company: "Alpine Bakery",
    waiting: 2,
    buzzSetup: {
      id: "bs_1",
      businessId: "alpine",
      businessName: "Alpine Bakery",
      communityId: "relay:wss://alpine.buzz/",
      communityName: "Alpine Team",
      inviteUrl: "https://buzz.xyz/join/abc",
      expiresAt: "2027-01-03T12:00:00Z",
    },
    onJoinCommunity: (setup) => joined.push(setup),
    onConnectSubscription: () => {},
    onOpenGeneral: () => {},
  }));

  // 2027 BrandWordmark SVG (viewBox 0 0 335 88) is rendered in hero
  const svgs = findAll(tree, (n) => n.type === "svg" && n.props?.viewBox === "0 0 335 88");
  assert.equal(svgs.length, 1, "official 2027 BrandWordmark SVG rendered in Welcome hero");

  const txt = textOf(tree);
  assert.match(txt, /Pending community setup/);
  assert.match(txt, /Join Alpine Team in Buzz/);
  assert.match(txt, /Invite expires 2027-01-03/);

  const joinBtn = findAll(tree, (n) => n.type === "button" && /Join community/.test(textOf(n)))[0];
  assert.ok(joinBtn, "Join community button rendered");
  joinBtn.props.onClick();
  assert.equal(joined.length, 1);
  assert.equal(joined[0].inviteUrl, "https://buzz.xyz/join/abc");

  // Expired invite shows guidance instead of broken join CTA
  idx = 0;
  const expiredTree = expand(Welcome({
    account: { name: "Alex Owner" },
    company: "Alpine Bakery",
    buzzSetup: { id: "bs_2", businessId: "alpine", businessName: "Alpine Bakery", communityName: "Alpine Team", inviteUrl: null, expiresAt: "2027-01-01T00:00:00Z" },
    onJoinCommunity: () => {},
  }));
  assert.match(textOf(expiredTree), /invite has expired/);
  assert.equal(findAll(expiredTree, (n) => n.type === "button" && /Join community/.test(textOf(n))).length, 0);
});

test("My Account user walkthrough: exposes googleAsks mode/expiry/service, businessJobTitles overrides, cleanup/unfinished alerts, verifiedAt, and list_personal_connections tools", async () => {
  assert.equal(youAskExpiryLabel("2027-01-02T12:30:00Z", Date.parse("2027-01-02T12:00:00Z")), "Expires in 30m");
  assert.equal(youAskExpiryLabel("2027-01-02T11:00:00Z", Date.parse("2027-01-02T12:00:00Z")), "Expired");

  const email = "alex@alpine.test";
  const futureExpiry = new Date(Date.now() + 2 * 3600_000).toISOString();
  const profile = {
    email,
    jobTitle: "Owner",
    businessJobTitles: [
      { businessId: "alpine", businessName: "Alpine Bakery", jobTitle: "Head Baker", override: true },
      { businessId: "ridge", businessName: "Ridge Coffee", jobTitle: "Owner", override: false },
    ],
    connections: [{
      provider: "google",
      email,
      writesEnabled: false,
      writeScopesGranted: true,
      verifiedAt: "2027-01-02T01:00:00Z",
      needsReconnect: false,
    }],
    connectionViews: {
      google: { standing: "ready", standingReason: "connected", account: email, serviceAccess: [] },
      microsoft: { standing: "disconnected", standingReason: null, account: null, serviceAccess: [] },
    },
    pendingCleanupProviders: ["microsoft"],
    pendingConnections: [],
    googleAsks: [{
      id: "ask_1",
      app: "Scout",
      service: "gmail",
      tool: "send_message",
      wants: "send an email",
      message: "To: supplier@example.com",
      question: "Allow sending?",
      change: true,
      askedAt: "2027-01-02T00:00:00Z",
      expiresAt: futureExpiry,
      choices: [
        { value: "ALLOW_ONCE", label: "Allow once", allows: true },
        { value: "DENY", label: "Deny", allows: false },
      ],
    }],
    googleReading: { domain: "alpine.test", due: false, answeredAt: "2027-01-01T12:00:00Z", forAdmin: "" },
    apps: [],
    buzz: [],
    microsoftAdminConsent: null,
  };

  const asks = youAsks(profile);
  assert.equal(asks[0].service, "gmail");
  assert.equal(asks[0].tool, "send_message");
  assert.equal(asks[0].change, true);
  assert.equal(asks[0].expiresAt, futureExpiry);

  const accounts = youAccounts(profile);
  assert.equal(accounts[0].verifiedAt, "2027-01-02T01:00:00Z");
  assert.equal(accounts[0].googleReadingAnsweredAt, "2027-01-01T12:00:00Z");

  const calls = [];
  const store = youTabStore(async (name, args) => {
    calls.push({ name, args });
    if (name === "whoami") {
      return {
        email,
        name: "Alex Owner",
        kind: "customer",
        jobTitle: "Owner",
        businesses: [
          { businessId: "alpine", name: "Alpine Bakery", admin: true },
          { businessId: "ridge", name: "Ridge Coffee", permissions: ["reviews:approve"] },
        ],
      };
    }
    if (name === "list_agent_owner_keys") return { links: [] };
    if (name === "list_agent_bindings") return { bindings: [] };
    if (name === "get_my_profile") return profile;
    if (name === "list_personal_connections") {
      return {
        profile: email,
        connections: [{
          provider: "google",
          email,
          writesEnabled: false,
          needsReconnect: false,
          verifiedAt: "2027-01-02T01:00:00Z",
          services: [{ name: "gmail", prefix: "", reads: ["list_messages", "get_message"], changes: ["send_message"] }],
        }],
      };
    }
    return {};
  }, { email });

  const view = drawn((react) => youTabScreens(react, store).YouView, { businessId: "alpine" });
  const overviewText = await view.text();
  assert.match(overviewText, /Makes a change/);
  assert.match(overviewText, /Expires in/);
  assert.match(overviewText, /gmail \/ send_message/);
  assert.match(overviewText, /old sign-in needs cleanup/i);
  assert.match(overviewText, /Cleanup needed/);
  assert.match(overviewText, /Title override: Head Baker/);

  // Drill into Google account -> inspect Account details & tools -> load list_personal_connections
  const detail = drawn((react) => youTabScreens(react, store).YouView, { businessId: "alpine", params: { account: "google" } });
  await detail.text();
  await detail.click("Account details & tools");
  await detail.settle();
  const detailBeforeLoad = await detail.text();
  assert.match(detailBeforeLoad, /Last verified/);
  assert.match(detailBeforeLoad, /External reading approved/);
  assert.match(detailBeforeLoad, /Load available tools/);

  await detail.click("Load available tools");
  await detail.settle();
  const detailAfterLoad = await detail.text();
  assert.match(detailAfterLoad, /list_messages, get_message/);
  assert.match(detailAfterLoad, /send_message/);
  assert.ok(calls.some((c) => c.name === "list_personal_connections"), "list_personal_connections called on demand");
});
