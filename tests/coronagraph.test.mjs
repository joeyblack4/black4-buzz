import assert from "node:assert/strict";
import test from "node:test";
import { apply, coronaDay, coronaMerge, coronaReadDay } from "../plugins/coronagraph/plugin.js";

test("Coronagraph combines each joined community's readable chat and reports unavailable coverage", async () => {
  const day = new Date(2026, 4, 7);
  const at = (hour) => new Date(2026, 4, 7, hour).getTime() / 1000;
  const event = (id, hour, tags = []) => ({ id, kind: 9, created_at: at(hour), tags });
  const byOrigin = {
    alpha: [
      ...Array.from({ length: 499 }, (_, i) => event(`message-${i}`, 11)),
      event("boundary-1", 9),
      event("boundary-2", 9, [["auth", "owner"]]),
      event("earlier", 7),
    ],
    beta: [event("message-0", 11, [["auth", "owner"]])],
    quiet: [],
  };
  const reader = {
    retained({ viewer, communityOrigin }) {
      assert.equal(viewer, "staff-viewer");
      if (communityOrigin === "disconnected") return undefined;
      return {
        status: "ready",
        session: {
          async snapshotRead([{ kinds, since, until, limit }]) {
            assert.deepEqual(kinds, [9]);
            assert.equal(since, day.getTime() / 1000);
            assert.ok(until < coronaDay(day, 1).getTime() / 1000);
            return byOrigin[communityOrigin].filter((entry) => entry.created_at <= until).slice(0, limit);
          },
        },
      };
    },
  };
  const memberships = ["alpha", "beta", "quiet", "disconnected"].map((id) => ({ id }));
  const rows = new Map();
  await coronaReadDay(reader, "staff-viewer", memberships, day, new AbortController().signal, (id, row) => {
    rows.set(id, row);
  }, coronaDay(day, 1).getTime());
  assert.equal(rows.get("quiet").status, "ready");
  assert.equal(rows.get("disconnected").status, "unavailable");
  const combined = coronaMerge([...rows.values()].filter((row) => row.status === "ready"));
  assert.equal(combined.human[11 * 4], 499);
  assert.equal(combined.human[9 * 4], 1);
  assert.equal(combined.human[7 * 4], 1);
  assert.equal(combined.agent[9 * 4], 1);
  assert.equal(combined.agent[11 * 4], 1);
});

test("Coronagraph offers a single dock page only for a staff identity", async () => {
  let identity = null;
  let update;
  let finish;
  const pages = new Map();
  apply({
    react: { createElement() {} },
    communityReader: {},
    effect(run) { finish = run() ?? finish; },
    reflect: {
      get() {
        return {
          snapshot: () => identity,
          subscribe(listener) { update = listener; return () => { update = undefined; }; },
        };
      },
    },
    on: () => () => {},
    plugin({ apply: activate }) {
      activate({ pages: { register(page) { pages.set(page.id, page); } } });
      return { async dispose() { pages.clear(); } };
    },
  });
  const signIn = async (next) => {
    identity = next;
    update();
    await Promise.resolve();
  };
  assert.equal(pages.size, 0);
  await signIn({ staff: false });
  assert.equal(pages.size, 0);
  await signIn({ staff: true });
  assert.deepEqual([...pages.keys()], ["coronagraph"]);
  await signIn(null);
  assert.equal(pages.size, 0);
  await signIn({ staff: true });
  assert.deepEqual([...pages.keys()], ["coronagraph"]);
  finish();
  assert.equal(pages.size, 0);
});

test("Coronagraph excludes the official Buzz community from current and comparison days", async () => {
  const official = "https://buzz.communities.buzz.xyz";
  const included = "https://team.example.com";
  const today = coronaDay(new Date());
  const shownDays = [-1, -8].map((offset) => coronaDay(today, offset).getTime() / 1000);
  const requested = new Set();
  const snapshot = {
    viewer: "staff-viewer",
    memberships: [
      { id: official, name: "Renamed community" },
      { id: included, name: "Buzz" },
      { id: "https://seed.example.com", seeded: true },
    ],
  };
  const react = {
    createElement(type, props, ...children) { return { type, props, children }; },
    useMemo(run) { return run(); },
    useSyncExternalStore(_subscribe, read) { return read(); },
  };
  let page;
  const unsubscribe = () => {};
  const authority = { snapshot: () => ({ staff: true }), subscribe: () => unsubscribe };
  apply({
    react,
    communityReader: {
      snapshot: () => snapshot,
      subscribe: () => unsubscribe,
      retained({ communityOrigin }) {
        requested.add(communityOrigin);
        return {
          status: "ready",
          session: {
            async snapshotRead([{ since }]) {
              if (!shownDays.includes(since)) return [];
              return [{
                id: `${communityOrigin}:${since}`,
                kind: 9,
                created_at: since,
                pubkey: communityOrigin,
                tags: communityOrigin === included ? [] : [["auth", "owner"]],
              }];
            },
          },
        };
      },
    },
    effect(run) { run(); },
    reflect: { get: () => authority },
    on: () => unsubscribe,
    plugin({ apply: activate }) {
      activate({ pages: { register(value) { page = value; } } });
    },
  });
  await Promise.resolve();
  const registered = page.component();
  const rendered = registered.type(registered.props);
  assert.equal(rendered.props.header.props.meta.children[0], "1 community");
  const [historyPage] = rendered.children;
  const { dayHistory } = historyPage.type(historyPage.props).props;
  await dayHistory.ensure();

  assert.deepEqual([...requested], [included]);
  for (const day of shownDays) {
    const row = dayHistory.days.get(day);
    assert.equal(row.total, 1);
    assert.equal(row.human[0], 1);
    assert.equal(row.humans.length, 1);
    assert.equal(row.agents.length, 0);
    assert.equal(row.coverage, "1 of 1 communities fully read");
  }
});
