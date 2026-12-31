import test from "node:test";
import assert from "node:assert/strict";
import { moneyMapAccess, workspaceCall, workspaceCanSee } from "../plugins/black4/plugin.js";

const businessId = "brook";
const view = "money-map:view", edit = "money-map:edit";
const reviewer = ["business:view", "context:edit", "connections:view", "data:view", "work:request",
  "reviews:view", "reviews:approve", "reviews:publish", "prospecting:view"];
const account = (can, { id = businessId, views = ["reviews"], kind = "customer" } = {}) => ({
  kind,
  screens: { [id]: { views, can } },
});

test("customer grants enable the optional Money Map plugin only", () => {
  for (const person of [
    null,
    { kind: "staff" },
    { kind: "customer", businesses: [{ businessId, permissions: [view, edit], admin: true }] },
    account(reviewer),
    account(view),
    account([view], { id: "other" }),
    { kind: "customer", screens: Object.create({ [businessId]: { views: ["money-map"], can: [view] } }) },
  ]) {
    assert.equal(moneyMapAccess(person, businessId), null);
    assert.equal(workspaceCanSee(person, businessId, "money-map"), false);
  }
  assert.equal(workspaceCanSee(account(reviewer), businessId, "reviews"), true);
  assert.equal(workspaceCanSee(account([view]), businessId, "money-map"), false);
  assert.equal(workspaceCanSee(account([view, edit]), businessId, "money-map"), false);
  assert.equal(moneyMapAccess(account([view]), businessId), "view");
  assert.equal(moneyMapAccess(account([view, edit]), businessId), "edit");
});

test("staff need a named business grant in screens and customers cannot inherit it", () => {
  const staff = screens => ({ kind: "staff", screens });
  for (const screens of [undefined, null, [], { "*": { views: ["money-map"], can: [view] } }, { other: { views: ["money-map"], can: [view] } },
    Object.create({ brook: { views: ["money-map"], can: [view] } }), { brook: { views: ["money-map"], can: view } }, { brook: { views: ["money-map"], can: [view, null] } }]) {
    assert.equal(moneyMapAccess(staff(screens), businessId), null);
  }
  const grants = { brook: { views: ["money-map"], can: [view] }, other: { views: ["money-map"], can: [view, edit] } };
  assert.equal(moneyMapAccess({ kind: "customer", businessPermissions: { brook: [view] } }, businessId), null);
  assert.equal(moneyMapAccess({ kind: "staff", businesses: [{ businessId, permissions: [view] }] }, businessId), null);
  assert.equal(moneyMapAccess(staff(grants), businessId), "view");
  assert.equal(moneyMapAccess(staff(grants), "other"), "edit");
  assert.equal(moneyMapAccess(staff(grants), ["brook"]), null);
  assert.equal(workspaceCanSee(staff(grants), businessId, "money-map"), true);
  delete grants.brook;
  assert.equal(workspaceCanSee(staff(grants), businessId, "money-map"), false);
});

test("the workspace checks reads, edits, business switches and stale responses", async () => {
  let current, finish;
  const scope = { valid: s => s === current };
  const calls = [];
  const as = permissions => {
    current = { account: account(permissions), current: { businessId } };
    return workspaceCall(scope, current, async (name, args) => {
      calls.push(name);
      if (args.pending) await new Promise(resolve => { finish = resolve; });
      return { businessId };
    });
  };
  const denied = as(reviewer);
  await assert.rejects(denied("get_money_map", { businessId }), /permission/);
  const read = as([view]);
  await read("get_money_map", { businessId });
  await assert.rejects(read("update_money_map", { businessId, action: "add_note" }), /permission/);
  const write = as([view, edit]);
  await assert.rejects(write("update_money_map", { businessId: "other" }), /Business changed/);
  await write("update_money_map", { businessId, action: "add_note" });
  const pending = write("get_money_map", { businessId, pending: true });
  as([]);
  finish();
  await assert.rejects(pending, /Business changed/);
  await assert.rejects(write("update_money_map", { businessId }), /Business changed/);
  assert.deepEqual(calls, ["get_money_map", "update_money_map", "get_money_map"]);
});
