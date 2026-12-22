// Black 4 Operations (`ai.black4.staff`) moved to its own private release: what Core trusts and when it asks.
import assert from "node:assert/strict";
import test from "node:test";
import { staffReleaseSource, staffNeedsMove, createStaffMove, fetchStaffPluginRelease, STAFF_MOVE_REMIND_MS } from "../plugins/black4/plugin.js";

const sha = "b".repeat(64);
const good = { id: "ai.black4.staff", sha256: sha, url: "https://api.black4.ai/api/v1/agent-hosts/buzz/staff-plugin/download/t.s/black4-staff.json" };

test("only a checksum-pinned Black 4 download from api.black4.ai is an install source", () => {
  assert.deepEqual({ ...staffReleaseSource(good) }, good);
  for (const bad of [
    { ...good, id: "ai.black4" },
    { ...good, sha256: "nothex" },
    { ...good, url: "https://evil.example/api/v1/agent-hosts/buzz/staff-plugin/download/t.s/black4-staff.json" },
    { ...good, url: `${good.url}?x=1` },
    { ...good, url: "https://api.black4.ai/api/v1/agent-hosts/buzz/staff-plugin/download/t.s/other.json" },
    null,
  ]) assert.equal(staffReleaseSource(bad), null, JSON.stringify(bad));
});

test("the release fetch retries once on 401 and passes on Platform Control's refusal", async () => {
  const tokens = [];
  const session = { accessToken: async ({ force }) => { tokens.push(force); return force ? "fresh" : "stale"; } };
  let calls = 0;
  const release = await fetchStaffPluginRelease({ session, request: async (input) => {
    calls += 1;
    if (input.headers.authorization === "Bearer stale") return { status: 401, body: "" };
    return { status: 200, body: JSON.stringify(good) };
  } });
  assert.equal(calls, 2);
  assert.deepEqual(tokens, [false, true]);
  assert.equal(release.url, good.url);
  await assert.rejects(fetchStaffPluginRelease({ session, request: async () => ({ status: 403, body: JSON.stringify({ message: "Black 4 Operations is only available to signed-in Black 4 staff." }) }) }), /only available to signed-in Black 4 staff/);
});

test("the card shows only for staff on the Git copy, at most daily, and goes when the move lands", async () => {
  let source = "git";
  const installer = { sources: ["git", "url"], getInstallationSource: () => source, requestInstall: async () => "updated" };
  assert.equal(staffNeedsMove(installer), true);
  assert.equal(staffNeedsMove({ ...installer, sources: ["git"] }), false, "a Buzz without URL installs keeps the Git copy");
  assert.equal(staffNeedsMove({ ...installer, getInstallationSource: () => "url" }), false);
  assert.equal(staffNeedsMove({ ...installer, getInstallationSource: () => "folder" }), false, "a developer's folder install is left alone");

  let staff = false;
  let clock = 1_000;
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  const shown = [];
  let close;
  const notices = { show: (notice, { signal }) => { shown.push({ notice, signal }); return new Promise((resolve) => { close = resolve; }); } };
  const move = createStaffMove({ installer, notices, storage, eligible: () => staff, fetchRelease: async () => good, now: () => clock });
  move.check();
  assert.equal(shown.length, 0, "not staff: no card");
  staff = true;
  move.check();
  move.check();
  assert.equal(shown.length, 1, "one card at a time");
  close("later");
  await new Promise((resolve) => setImmediate(resolve));
  clock += 60_000;
  move.check();
  assert.equal(shown.length, 1, "closed: not again the same day");
  clock += STAFF_MOVE_REMIND_MS;
  move.check();
  assert.equal(shown.length, 2, "a day later it asks again");
  source = "url";
  move.check();
  assert.equal(shown[1].signal.aborted, true, "the card goes once Staff comes from the release");
});
