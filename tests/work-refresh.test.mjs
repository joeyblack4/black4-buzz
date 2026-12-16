/** An open screen must not read all night for nobody: on 2026-12-16 job screens left open overnight read every
 * 20 seconds until morning, the largest share of one customer's traffic. */
import assert from "node:assert/strict";
import test from "node:test";

import { changeMarks, workRefresher } from "../src/workspace/home-data.js";

const SECOND = 1000, MINUTE = 60 * SECOND;

function desk({ refresh = () => {} } = {}) {
  const listeners = new Map();
  const doc = {
    visibilityState: "visible",
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: (type, fn) => { if (listeners.get(type) === fn) listeners.delete(type); },
  };
  let at = 0, reads = 0, tick = null;
  const close = workRefresher(() => { reads += 1; return refresh(); }, { doc, now: () => at, every: (fn) => { tick = fn; return 1; }, stop: () => { tick = null; } });
  return {
    doc, listeners, close, ticking: () => Boolean(tick), fire: (type) => listeners.get(type)?.(),
    reads: () => reads,
    pass(ms) { const before = reads; for (const end = at + ms; at < end;) { at += 20 * SECOND; tick?.(); } return reads - before; },
  };
}

test("reads at once, then every 20 seconds while a person is there", () => {
  const screen = desk();
  assert.equal(screen.reads(), 1);
  assert.equal(screen.pass(2 * MINUTE), 6);
});

test("a screen left open overnight reads every five minutes, not every 20 seconds", () => {
  const screen = desk();
  screen.pass(5 * MINUTE);
  const overnight = screen.pass(8 * 60 * MINUTE);
  assert.ok(overnight >= 90 && overnight <= 97, `${overnight} reads in eight hours`);
});

test("the first touch after a break reads at once and goes back to every 20 seconds", () => {
  const screen = desk();
  screen.pass(62 * MINUTE);
  const before = screen.reads();
  screen.fire("pointermove");
  assert.equal(screen.reads(), before + 1);
  for (let i = 0; i < 50; i += 1) screen.fire("pointermove");
  assert.equal(screen.reads(), before + 1, "moving the mouse doesn't read again each time");
  assert.equal(screen.pass(MINUTE), 3);
});

test("a hidden window reads nothing, and reads at once when it's shown", () => {
  const screen = desk();
  screen.doc.visibilityState = "hidden";
  assert.equal(screen.pass(10 * MINUTE), 0);
  screen.fire("pointermove");
  screen.doc.visibilityState = "visible";
  const before = screen.reads();
  screen.fire("visibilitychange");
  assert.equal(screen.reads(), before + 1);
});

test("a failed read doesn't stop the next one, and closing the screen stops everything", async () => {
  const screen = desk({ refresh: () => Promise.reject(new Error("offline")) });
  assert.equal(screen.pass(MINUTE), 3);
  screen.close();
  assert.equal(screen.ticking(), false);
  assert.equal(screen.listeners.size, 0);
});

/** A screen that can ask "has anything changed?": `set(mark)` is what Black 4 answers, null when it can't say. */
function asking({ mark = "a" } = {}) {
  const doc = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  let at = 0, reads = 0, asks = 0, tick = null, answer = mark;
  const close = workRefresher(() => { reads += 1; }, { doc, now: () => at, every: (fn) => { tick = fn; return 1; }, stop: () => { tick = null; },
    changed: async () => { asks += 1; if (answer instanceof Error) throw answer; return answer; } });
  return {
    doc, close, set(next) { answer = next; }, reads: () => reads, asks: () => asks,
    async pass(ms) { const before = reads; for (const end = at + ms; at < end;) { at += 5 * SECOND; tick?.(); await new Promise(setImmediate); } return reads - before; },
  };
}

test("with a change mark, an unchanged list is read once a minute", async () => {
  const screen = asking();
  assert.equal(await screen.pass(4 * MINUTE), 4);
});

test("a change is read within ten seconds, once", async () => {
  const screen = asking();
  await screen.pass(30 * SECOND);
  screen.set("b");
  assert.equal(await screen.pass(10 * SECOND), 1);
  assert.equal(await screen.pass(30 * SECOND), 0, "the same change isn't read again");
});

test("something written while the list is being read shows up next time", async () => {
  const doc = { visibilityState: "visible", addEventListener() {}, removeEventListener() {} };
  let at = 0, reads = 0, tick = null, mark = "a";
  // The write lands after the mark was asked for and while the list is on its way.
  workRefresher(async () => { reads += 1; await new Promise(setImmediate); if (reads === 1) mark = "b"; },
    { doc, now: () => at, every: (fn) => { tick = fn; return 1; }, stop() {}, changed: async () => mark });
  for (let i = 0; i < 3; i += 1) { await new Promise(setImmediate); at += 5 * SECOND; tick(); }
  await new Promise(setImmediate);
  assert.equal(reads, 2);
});

test("a business that changes all the time is read every ten seconds at most", async () => {
  const screen = asking();
  let n = 0;
  let total = 0;
  for (let i = 0; i < 12; i += 1) { screen.set(`m${n += 1}`); total += await screen.pass(5 * SECOND); }
  assert.ok(total >= 4 && total <= 6, `${total} reads in a minute`);
});

test("when Black 4 can't say, the screen reads every 20 seconds as before", async () => {
  for (const mark of [null, new Error("offline")]) {
    const screen = asking({ mark });
    assert.equal(await screen.pass(2 * MINUTE), 6);
  }
});

test("a hidden window doesn't ask either, and neither does one left alone for the night", async () => {
  const hidden = asking();
  await hidden.pass(10 * SECOND);
  hidden.doc.visibilityState = "hidden";
  const before = hidden.asks();
  await hidden.pass(10 * MINUTE);
  assert.equal(hidden.asks(), before);
  const left = asking();
  await left.pass(5 * MINUTE);
  const asks = left.asks();
  await left.pass(60 * MINUTE);
  assert.ok(left.asks() - asks <= 13, `${left.asks() - asks} questions in an hour`);
});

test("screens open together share one question, per business, and stop asking for a minute without an answer", async () => {
  let at = 0, answer = { data: { work: "w1", reviews: "r1", context: "c1" } };
  const paths = [];
  const marks = changeMarks(async (path, options) => { paths.push([path, options?.optional]); return answer; }, { now: () => at });
  assert.deepEqual(await Promise.all([marks("business-a", "work"), marks("business-a", "reviews")]), ["w1", "r1"]);
  assert.deepEqual(paths, [["/api/v1/client/businesses/business-a/changes", true]]);
  assert.equal(await marks("business-b", "context"), "c1");
  assert.equal(paths.length, 2);
  at += 5 * SECOND; answer = null;
  assert.equal(await marks("business-a", "work"), null);
  at += 30 * SECOND;
  assert.equal(await marks("business-a", "work"), null);
  assert.equal(paths.length, 3, "no second question within the minute");
  at += 31 * SECOND; answer = { data: { work: "w2" } };
  assert.equal(await marks("business-a", "work"), "w2");
  assert.equal(changeMarks(null), null);
});
