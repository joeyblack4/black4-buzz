/** An open screen must not read all night for nobody: on 2026-12-16 job screens left open overnight read every
 * 20 seconds until morning, the largest share of one customer's traffic. */
import assert from "node:assert/strict";
import test from "node:test";

import { workRefresher } from "../src/workspace/home-data.js";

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
