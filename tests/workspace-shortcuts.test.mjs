import test from "node:test";
import assert from "node:assert/strict";
import { workspaceCanSee, workspacePins, workspaceShortcuts } from "../plugins/black4/plugin.js";

const choices = ["context", "jobs", "reports", "reviews", "tools", "agents", "data"].map(id =>
  ({ id, label: id === "agents" ? "Team Agents" : id, trailing: id === "reports" ? "7" : undefined }));
const ids = rows => rows.map(r => r.id);
const defaults = ["context", "jobs", "reviews", "reports"];

test("customer defaults follow the account until the device has a saved layout", () => {
  const saved = new Map();
  const storage = () => ({ getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) });
  const pins = workspacePins(storage);
  const customer = { kind: "customer" };
  const six = [...defaults, "home", "agents"];
  assert.deepEqual(pins.snapshot(customer), six);
  assert.equal(pins.snapshot(customer), pins.snapshot(customer));
  assert.deepEqual(pins.snapshot({ kind: "staff" }), defaults);
  assert.equal(saved.size, 0);
  for (const layout of [defaults, ["reports", "jobs"], []]) {
    pins.save(layout);
    assert.deepEqual(workspacePins(storage).snapshot(customer), layout);
  }
});

test("Black 4 pins survive reopening and an empty choice, independently of shell pins", () => {
  const saved = new Map([["plugin-pins", "unchanged"]]);
  const storage = () => ({ getItem: key => saved.get(key), setItem: (k, v) => saved.set(k, v) });
  const pins = workspacePins(storage);
  const view = () => workspaceShortcuts(choices, pins.snapshot(), pins.save);
  assert.deepEqual(ids(view().pinned), defaults);
  assert.deepEqual(ids(view().rows), [...defaults, "data", "agents", "tools"]);
  assert.equal(view().pinned.at(-1).trailing, "7");
  view().change("data");
  assert.deepEqual(workspacePins(storage).snapshot(), ["context", "data", "jobs", "reviews", "reports"]);
  for (const row of view().pinned) view().change(row.id);
  assert.deepEqual(workspacePins(storage).snapshot(), []);
  assert.equal(view().rows.length, choices.length);
  assert.equal(saved.get("plugin-pins"), "unchanged");
  assert.equal(saved.size, 2);
});

test("dragging into, through and out of pins preserves unavailable destinations without displaying them", () => {
  const pins = workspacePins(() => { throw Error("blocked"); });
  const view = (rows = choices) => workspaceShortcuts(rows, pins.snapshot(), pins.save);
  view().change("tools", "context", false);
  assert.deepEqual(ids(view().pinned), ["tools", ...defaults]);
  view().change("context", "jobs", true);
  assert.deepEqual(ids(view().pinned), ["tools", "jobs", "context", "reviews", "reports"]);
  const allowed = choices.filter(row => row.id !== "tools");
  assert.equal(ids(view(allowed).rows).includes("tools"), false);
  view(allowed).change("jobs", "data");
  assert.equal(ids(view().pinned).includes("tools"), true);
  assert.equal(ids(view().pinned).includes("jobs"), false);
  const before = pins.snapshot();
  view(allowed).change("tools");
  view().change("data", "jobs");
  view().change("agents", "agents");
  assert.deepEqual(pins.snapshot(), before);
});

test("bad device storage and changes from a second window", () => {
  let text = "broken", notify;
  const pins = workspacePins(() => ({ getItem: () => text }), {
    addEventListener: (_, fn) => { notify = fn; },
    removeEventListener: (_, fn) => { assert.equal(fn, notify); notify = null; },
  });
  assert.deepEqual(pins.snapshot(), defaults);
  let updates = 0;
  const off = pins.subscribe(() => updates++);
  text = '["jobs","jobs","bogus",1]';
  notify({ key: "plugin-pins" });
  assert.equal(updates, 0);
  notify({ key: "ai.black4.workspace-pins.v1" });
  assert.deepEqual(pins.snapshot(), ["jobs"]);
  assert.equal(updates, 1);
  off();
  assert.equal(notify, null);
});

test("a saved staff Money Map pin stays out of a granted customer's menu and shortcuts", () => {
  const grants = ["money-map:view"];
  const staff = { kind: "staff", screens: { brook: { views: ["context", "jobs", "reports", "reviews", "tools", "data", "money-map"], can: grants } } };
  const customer = { kind: "customer", screens: { brook: { views: ["context", "jobs", "reports", "reviews"], can: grants } } };
  const pins = workspacePins(() => ({ getItem: () => '["money-map","jobs"]' }));
  const rows = [...choices, { id: "money-map", label: "Money Map" }];
  const menu = account => workspaceShortcuts(rows.filter(row => workspaceCanSee(account, "brook", row.id)), pins.snapshot(), pins.save);
  assert.deepEqual(ids(menu(staff).pinned), ["money-map", "jobs"]);
  assert.deepEqual(ids(menu(customer).pinned), ["jobs"]);
  assert.equal(ids(menu(customer).rows).includes("money-map"), false);
  menu(customer).change("money-map");
  assert.deepEqual(ids(menu(staff).pinned), ["money-map", "jobs"]);
});
