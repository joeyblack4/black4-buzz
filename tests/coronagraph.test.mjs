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
