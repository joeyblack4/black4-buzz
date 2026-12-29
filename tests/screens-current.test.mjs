// Buzz stays open for days while agents and other people change things. Opening a screen again
// must show what is true now, with the last answer on screen until the new one is here.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const STORES = ["toolsTabStore", "youTabStore", "activityStore", "appsStore", "explorerStore", "companyAccessStore", "skillsDetailStore", "contextStore"];
const copy = join(mkdtempSync(join(tmpdir(), "current-")), "plugin.mjs");
writeFileSync(copy, `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { ${STORES.join(", ")} };`);
const plugin = await import(pathToFileURL(copy));

const id = "larkfield";
/** `answers(turn)` is what Black 4 says the first time and the second; `shown` is what the screen holds. */
const screens = {
  "Tools, its connections": { make: (call, o) => plugin.toolsTabStore(call, o), open: (s) => s.load(id), shown: (s) => s.stateOf(id).connections?.[0].status,
    answers: (turn) => ({ get_business_connections: { connections: [{ id: "c", status: ["active", "reauth_required"][turn] }] } }), want: ["active", "reauth_required"] },
  "Tools, its Google": { make: (call, o) => plugin.toolsTabStore(call, o), open: (s) => s.load(id, { manage: true }), shown: (s) => s.stateOf(id).google?.google.connectionId,
    answers: (turn) => ({ get_business_connections: { connections: [] }, check_ad_access: { networks: [], google: { connectionId: `g${turn}`, products: [] } } }), want: ["g0", "g1"] },
  "A tool's own settings": { make: (call, o) => plugin.toolsTabStore(call, o), open: (s) => s.loadSettings(id, "c"), shown: (s) => s.stateOf(id).settings.get("c")?.value?.websites.list.length,
    answers: (turn) => ({ get_tool_settings: { canChange: true, websites: { max: 5, list: Array(turn + 1).fill({ url: "example.com" }) } } }), want: [1, 2] },
  "You, your agents": { make: (call, o) => plugin.youTabStore(call, { email: "pat@example.com", ...o }), open: (s) => s.load(), shown: (s) => s.state.agents?.length,
    answers: (turn) => ({ whoami: { email: "pat@example.com" }, list_agent_owner_keys: { links: [] }, get_my_profile: { connections: [], apps: [] }, list_agent_bindings: { bindings: Array(turn + 1).fill({}) } }), want: [1, 2] },
  "Agent activity": { make: (call, o) => plugin.activityStore(call, o), open: (s) => s.load(id), shown: (s) => s.stateOf(id).events[0]?.id,
    answers: (turn) => ({ get_agent_activity: { events: [{ id: `e${turn}` }] } }), want: ["e0", "e1"] },
  "Warehouse tables": { make: (call, o) => plugin.explorerStore(call, o), open: (s) => s.load(id), shown: (s) => s.stateOf(id).datasets?.[0].name,
    answers: (turn) => ({ inspect_warehouse: { result: { datasets: [{ name: `t${turn}` }] } } }), want: ["t0", "t1"] },
  "A business app": { make: (call, o) => plugin.appsStore(call, o), open: (s) => s.loadApp(id, "plug_1"), shown: (s) => s.stateOf(id).details.get("plug_1")?.data?.revision,
    answers: (turn) => ({ inspect_managed_app: { revision: turn } }), want: [0, 1] },
  "Who can use what": { make: (call, o) => plugin.companyAccessStore(call, o), open: (s) => s.load(id), shown: (s) => s.stateOf(id).access?.revision,
    answers: (turn) => ({ list_customer_access: { revision: turn }, get_data_access: {} }), want: [0, 1] },
  "A skill": { make: (call, o) => plugin.skillsDetailStore(call, {}, o), open: (s) => s.loadSkill(id, "Pricing"), shown: (s) => s.skillState(id, "Pricing").data?.body,
    answers: (turn) => ({ get_skill: { body: `v${turn}` } }), want: ["v0", "v1"] },
  "A Context page": { make: (call, o) => plugin.contextStore(call, o), open: (s) => s.loadDocument(id, "goals/a.md"), shown: (s) => s.docState(id, "goals/a.md")?.doc?.body,
    answers: (turn) => ({ get_context_document: { path: "goals/a.md", body: `v${turn}` } }), want: ["v0", "v1"] },
};

for (const [name, screen] of Object.entries(screens)) test(`${name}: opened again after a minute, it's read again with the last answer still showing`, async () => {
  let at = 1_000_000, turn = 0, hold = null, calls = 0;
  const store = screen.make(async (tool) => { calls += 1; await hold; const answer = screen.answers(turn)[tool]; if (!answer) throw new Error(`unexpected ${tool}`); return answer; }, { now: () => at });
  await screen.open(store);
  assert.equal(screen.shown(store), screen.want[0]);
  const first = calls; turn = 1; at += 30_000;
  await screen.open(store);
  assert.equal(calls, first, "opened again within a minute, nothing is asked");
  at += 31_000; let release; hold = new Promise((done) => { release = done; });
  const again = screen.open(store);
  await new Promise((done) => setImmediate(done));
  assert.ok(calls > first); assert.equal(screen.shown(store), screen.want[0], "the last answer stays until the new one is here");
  release(); await again;
  assert.equal(screen.shown(store), screen.want[1]);
});

test("a tool setting saved while it was being read again isn't undone by the older answer", async () => {
  let at = 1_000_000, release; const websites = (...urls) => ({ canChange: true, websites: { max: 5, list: urls.map((url) => ({ url })) } });
  let slow = null;
  const store = plugin.toolsTabStore(async (tool) => { if (tool === "save_tool_settings") return websites("a.example", "b.example"); if (tool === "get_tool_settings") { await slow; return websites("a.example"); } return { connections: [] }; }, { now: () => at });
  await store.loadSettings(id, "c"); at += 61_000; slow = new Promise((done) => { release = done; });
  const reading = store.loadSettings(id, "c");
  assert.equal((await store.saveSettings(id, { id: "c" }, { websites: [{ url: "a.example" }, { url: "b.example" }] })).ok, true);
  release(); await reading;
  assert.equal(store.stateOf(id).settings.get("c").value.websites.list.length, 2);
});
