// How Core opens Buzz conversations and hands off "Ask in #channel", and how it names communities:
// Buzz's real open-target contract, and an ask that fills the message box but never sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fleetOpenTarget, fleetCreateAskHandoff, fleetMatchesAskTarget, fleetCommunityName, fleetSessionState, fleetSenderTeamLabel, fleetTeam } from "../plugins/black4/plugin.js";

const VIEWER = "1".repeat(64);
const A = "wss://alpha.communities.example.org", B = "wss://bravo.communities.example.org";
const SCOUT = "a".repeat(64);

function stubReact() {
  return {
    Fragment: "fragment",
    createElement: (type, props, ...children) => ({ type, props: { ...(props ?? {}), children: children.flat() } }),
    useState: (init) => [typeof init === "function" ? init() : init, () => {}],
    useMemo: (fn) => fn(),
    useRef: (current) => ({ current }),
    useId: () => "id",
    useEffect: () => {},
    useLayoutEffect: () => {},
    useCallback: (fn) => fn,
    Component: class {},
  };
}

test("opens use Buzz's own targets: a scoped conversation, a thread by its root, and the agent roster for a community", () => {
  assert.deepEqual(fleetOpenTarget({ communityId: B, channelId: "ch-b2" }, VIEWER),
    { version: 1, kind: "conversation", scope: { viewer: VIEWER, communityOrigin: B }, channelId: "ch-b2" });
  assert.deepEqual(fleetOpenTarget({ communityId: B, channelId: "ch-b1", threadId: "th-b1" }, VIEWER),
    { version: 1, kind: "conversation", scope: { viewer: VIEWER, communityOrigin: B }, channelId: "ch-b1", messageId: "th-b1", threadRootId: "th-b1" });
  assert.deepEqual(fleetOpenTarget({ communityId: B, agentPubkey: SCOUT }, VIEWER),
    { version: 1, kind: "page", pluginId: "buzz.agents", pageId: "agents", scope: { viewer: VIEWER, communityOrigin: B }, route: { version: 1, params: { agent: SCOUT } } });
  assert.throws(() => fleetOpenTarget({ communityId: B }, null), /who is signed in/);
  assert.throws(() => fleetOpenTarget({}, VIEWER), /No community/);
});

test("Ask in #channel opens the scoped conversation, pre-addresses via insertMention({pubkey,name}), checks return value, matches existing recipients by pubkey, focuses, and never sends", async () => {
  let clock = 1_000_000;
  let openStatus = "opened";
  const openedTargets = [];
  const registeredTools = [];
  const ctx = {
    react: stubReact(),
    relay: { snapshot: () => ({ viewer: VIEWER, origin: A, session: null }) },
    navigation: {
      open: async (target) => {
        openedTargets.push(target);
        return { status: openStatus };
      },
    },
    conversation: {
      registerTool: (tool) => {
        registeredTools.push(tool);
        return () => {};
      },
    },
  };
  const notices = [];
  const handoff = fleetCreateAskHandoff(ctx, { ttlMs: 15_000, now: () => clock, onNotice: (n) => notices.push(n) });
  assert.equal(registeredTools.length, 1);
  assert.equal(registeredTools[0].id, "black4-ask-agent");

  // 1. Happy path: opens conversation, inserts mention, focuses, never sends, consumes once.
  const res = await handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales", channelName: "#sales" } });
  assert.equal(res.ok, true);
  assert.deepEqual(openedTargets[0], { version: 1, kind: "conversation", scope: { viewer: VIEWER, communityOrigin: A }, channelId: "ch-sales" });

  // Wrong channel / thread / viewer / community fail closed (request stays pending until matching target renders).
  assert.equal(handoff.tryConsume({ channelId: "ch-other", threadRootId: null, scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => true, focus: () => {} }), false);
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: "t1", scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => true, focus: () => {} }), false);
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${A}:${"2".repeat(64)}`, recipients: [], insertMention: () => true, focus: () => {} }), false);
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${B}:${VIEWER}`, recipients: [], insertMention: () => true, focus: () => {} }), false);

  // Accepted insertMention with another recipient already in the draft inserts Scout, focuses, never calls send, and consumes once.
  const OTHER = "f".repeat(64);
  let focused = 0;
  const inserted = [];
  let sent = 0;
  const ok = handoff.tryConsume({
    channelId: "ch-sales",
    threadRootId: null,
    scope: `${A}:${VIEWER}`,
    recipients: [{ pubkey: OTHER, name: "Other" }],
    insertMention: (arg) => { inserted.push(arg); return true; },
    focus: () => { focused += 1; },
    send: () => { sent += 1; },
  });
  assert.equal(ok, true);
  assert.deepEqual(inserted, [{ pubkey: SCOUT, name: "Scout" }]);
  assert.equal(focused, 1);
  assert.equal(sent, 0, "never sends on the customer's behalf");
  assert.equal(handoff.peek(), null, "consumed once");

  // 2. Declined insertMention (false) clears pending immediately, tells customer to mention manually, and a second render without another click does NOT retry.
  await handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales", channelName: "#sales" } });
  let declineCalls = 0;
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => { declineCalls += 1; return false; }, focus: () => { focused += 1; } }), false);
  assert.equal(handoff.peek(), null, "cleared immediately on decline");
  assert.equal(focused, 1, "does not focus on decline");
  assert.equal(notices.length, 1);
  assert.equal(notices[0].message, "Channel opened. Mention Scout to ask.");
  // Second render without another click must NOT call insertMention again.
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => { declineCalls += 1; return true; }, focus: () => { focused += 1; } }), false);
  assert.equal(declineCalls, 1);

  // 3. Throwing insertMention also clears pending immediately, notifies customer, and never retries on a second render.
  await handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales", channelName: "#sales" } });
  let throwCalls = 0;
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => { throwCalls += 1; throw new Error("boom"); }, focus: () => { focused += 1; } }), false);
  assert.equal(handoff.peek(), null, "cleared immediately on exception");
  assert.equal(notices.length, 2);
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => { throwCalls += 1; return true; }, focus: () => { focused += 1; } }), false);
  assert.equal(throwCalls, 1);

  // 4. Already-addressed draft with another recipient + Scout (case-insensitive pubkey): skip insertMention, still focus.
  await handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales" } });
  let duplicateCalls = 0;
  const deduped = handoff.tryConsume({
    channelId: "ch-sales",
    threadRootId: null,
    scope: `${A}:${VIEWER}`,
    recipients: [{ pubkey: OTHER, name: "Other" }, { pubkey: SCOUT.toUpperCase(), name: "Scout" }],
    insertMention: () => { duplicateCalls += 1; return true; },
    focus: () => { focused += 1; },
  });
  assert.equal(deduped, true);
  assert.equal(duplicateCalls, 0);
  assert.equal(focused, 2);

  // 5. Cancelled, superseded, and undefined opens all fail closed and clear pending immediately so later visits never inject a stale mention.
  openStatus = "cancelled";
  await assert.rejects(() => handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales" } }), /cancelled/i);
  assert.equal(handoff.peek(), null);
  openStatus = "superseded";
  await assert.rejects(() => handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales" } }), /opened first/i);
  assert.equal(handoff.peek(), null);
  openStatus = undefined;
  await assert.rejects(() => handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales" } }), /confirm/i);
  assert.equal(handoff.peek(), null);

  // 6. TTL expiry fails closed.
  openStatus = "opened";
  await handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales" } });
  clock += 20_000;
  assert.equal(handoff.tryConsume({ channelId: "ch-sales", threadRootId: null, scope: `${A}:${VIEWER}`, recipients: [], insertMention: () => true, focus: () => {} }), false);
  assert.equal(fleetMatchesAskTarget(null, null, null), false);
  handoff.dispose();
});

test("Ask in #channel matches real Buzz ComposerToolProps `scope` (`${origin}:${viewer}`) exactly, rejecting prefix collisions", async () => {
  const ctx = {
    react: stubReact(),
    relay: { snapshot: () => ({ viewer: VIEWER, origin: A, session: null }) },
    navigation: { open: async () => ({ status: "opened" }) },
    conversation: { registerTool: () => () => {} },
  };
  const handoff = fleetCreateAskHandoff(ctx, { viewerKey: () => VIEWER });
  await handoff.ask({ agent: { pubkey: SCOUT, name: "Scout" }, target: { communityId: A, channelId: "ch-sales" } });

  const inserted = [];
  // Prefix-collision origin must NOT match (real ComposerToolProps have only `scope`, no `viewer`/`communityOrigin`).
  assert.equal(handoff.tryConsume({
    channelId: "ch-sales",
    threadRootId: null,
    scope: `${A}.other:${VIEWER}`,
    recipients: [],
    insertMention: (m) => { inserted.push(m); return true; },
    focus: () => {},
  }), false);
  assert.equal(handoff.tryConsume({
    channelId: "ch-sales",
    threadRootId: null,
    scope: "disconnected",
    recipients: [],
    insertMention: (m) => { inserted.push(m); return true; },
    focus: () => {},
  }), false);
  assert.equal(inserted.length, 0);

  // Exact `${origin}:${viewer}` matches and inserts once.
  assert.equal(handoff.tryConsume({
    channelId: "ch-sales",
    threadRootId: null,
    scope: `${A}:${VIEWER}`,
    recipients: [],
    insertMention: (m) => { inserted.push(m); return true; },
    focus: () => {},
  }), true);
  assert.deepEqual(inserted, [{ pubkey: SCOUT, name: "Scout" }]);
  handoff.dispose();
});

test("session states read the way Buzz spells them", () => {
  assert.equal(fleetSessionState(undefined), "not-open");
  assert.equal(fleetSessionState({ status: "ready" }), "live");
  assert.equal(fleetSessionState({ status: "ready", cached: true }), "cached");
  assert.equal(fleetSessionState({ status: "connecting", cached: true }), "cached");
  assert.equal(fleetSessionState({ status: "error" }), "offline");
  assert.equal(fleetSessionState({ status: "disconnected" }), "offline");
});

test("a community reads by its name, never its address: Buzz's name, then the one business, then the address's first word", () => {
  const id = "wss://bravo-goods.communities.example.org";
  assert.equal(fleetCommunityName({ id, name: "bravo-goods.communities.example.org" }), "Bravo Goods", "Buzz's default name is the address");
  assert.equal(fleetCommunityName({ id, name: "bravo-goods.communities.example.org" }, { id: "b1", name: "Bravo & Co" }), "Bravo & Co");
  assert.equal(fleetCommunityName({ id, name: "bravo-goods.communities.example.org", publishedName: "Bravo HQ" }, { id: "b1", name: "Bravo & Co" }), "Bravo HQ");
  assert.equal(fleetCommunityName({ id, localName: "My Bravo", publishedName: "Bravo HQ" }), "My Bravo", "the person's own rename wins");
  assert.equal(fleetCommunityName({ id, name: "Bravo Goods Team" }), "Bravo Goods Team", "a real name from Buzz is kept");
});

test("a sender is labelled with the team that runs it", () => {
  assert.equal(fleetSenderTeamLabel(fleetTeam({ host: { kind: "hardware" } })), "Black 4 staff agent");
  assert.equal(fleetSenderTeamLabel(fleetTeam({ host: { kind: "cloud", businessId: "b" }, businessName: () => "Bravo Goods" })), "Bravo Goods agent");
  assert.equal(fleetSenderTeamLabel(null), "Team unconfirmed");
});
