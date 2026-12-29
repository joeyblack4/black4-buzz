// Google's question in the chat: drawn for the one person it is for, answered there, and heard by the agent that posted it.
import test from "node:test";
import assert from "node:assert/strict";
import { drawn } from "./drawn.mjs";
import { installWorkspace, googleAsksIn, googleAskOf, googleAskWaker } from "../plugins/black4/plugin.js";

const hex = (c) => c.repeat(64), ONE = "11111111-2222-4333-8444-555555555555", TWO = ONE.replace(/^1/, "2"), link = (id) => `https://app.black4.ai/profile?ask=${id}#google-asks`;
const PAT = hex("a"), SCOUT = hex("b"), ROOT = hex("d"), ORIGIN = "https://larkfield.example", email = "pat@larkfield.example";
const settle = async () => { for (let i = 0; i < 4; i += 1) await new Promise((done) => setImmediate(done)); };
const choices = [{ value: "ALLOW_TOOL_ALWAYS", label: "Always allow this tool", allows: true }, { value: "ALLOW_ONCE", label: "Allow once", allows: true }, { value: "ALLOW_OWNER_ALWAYS", label: "Always allow for dana@alder.example", allows: true }, { value: "DENY_ONCE", label: "Don't allow", allows: false }];
const ask = (id, over = {}) => ({ id, app: "Scout", service: "gmail", tool: "get_thread", wants: "open an email", change: false, message: "**From:** dana@alder.example", question: "Allow Black 4 to read it?", choices, ...over });
const business = { businessId: "larkfield", name: "Larkfield", buzzCommunity: { communityId: ORIGIN } };

/** The card under a message in a community, for a signed-in person whose profile holds `asks`. */
function chat({ asks = [ask(ONE)], outcome = { outcome: "done", message: "Done. Your agent can carry on." }, content = `Google needs your yes: ${link(ONE)}`, authorId = SCOUT, owner = PAT, host = null, businesses = [business], signedIn = true } = {}) {
  const calls = [], wakes = [], sent = [], parts = {};
  const held = { asks }, session = { outbox: { supports: () => true, sendHeld: (event, _hold, recovery, active) => { assert.equal(active(), true); sent.push({ ...event, recovery }); return hex("9"); }, acknowledge() {} } };
  const account = signedIn ? { kind: "customer", name: "Pat Doe", email, businesses } : null;
  const shown = drawn((react) => {
    const ctx = { react, effect() {}, pages: { register() {} }, panels: { register: (item) => { parts.panel = item; } }, relay: { snapshot: () => ({ origin: ORIGIN, viewer: PAT, session }) },
      agents: { snapshot: () => ({ running: [{ key: "scout", pubkey: SCOUT, owner, relay: "wss://larkfield.example" }] }), wake: async (key, wake) => { wakes.push({ key, ...wake }); } },
      conversation: { registerAccessory: (item) => { parts.card = item; }, registerLink: (item) => { (parts.chips ??= []).push(item); }, registerLinkPreview: (item) => { (parts.previews ??= []).push(item); } } };
    installWorkspace(ctx, { sections: { registerCard() {} }, account: () => account, listen: () => () => {}, hosted: { hostOf: () => host },
      call: async (name, args) => { calls.push([name, args]);
        if (name === "list_businesses") return { businesses };
        if (name === "get_my_profile") return { email, connections: [], apps: [], googleAsks: held.asks };
        if (name === "change_my_profile") { const said = typeof outcome === "function" ? outcome(args, held) : outcome; if (said.outcome !== "again") held.asks = held.asks.filter((one) => one.id !== args.id); return { ok: true, connect: null, google: said }; }
        return {}; } });
    return parts.card.component;
  }, { message: { id: hex("e"), channelId: "ops", authorId, threadRootId: ROOT, content } });
  const named = (name) => calls.filter(([called]) => called === name).map(([, args]) => args);
  return { ...shown, parts, wakes, sent, named, held, async press(label) { await shown.click(label); await settle(); } };
}

test("only the exact link Black 4 gives agents is a question", () => {
  assert.equal(googleAskOf(link(ONE)), ONE);
  for (const other of [link(ONE).replace("app.black4.ai", "app.black4.ai.example"), link(ONE).replace("#google-asks", ""), link("not-an-id"), `${link(ONE)}x`, link(ONE).replace("?ask", "?a=1&ask"), "https://app.black4.ai/profile#google-asks"]) assert.equal(googleAskOf(other), null, other);
  assert.deepEqual(googleAsksIn(`See [this](${link(ONE)}), ${link(TWO)} and again ${link(ONE)}`), [ONE, TWO]);
  assert.deepEqual([googleAsksIn(null), googleAsksIn("hello")], [[], []]);
});

test("the question is drawn whole under the message, with the lasting answer first for reading", async () => {
  const s = chat(), text = await s.text();
  assert.match(text, /Waiting for your yes.*Scout wants to open an email.*From: dana@alder\.example.*Allow Black 4 to read it\?.*Always allow this tool.*Allow once.*Don't allow.*Or only:.*Always allow for dana/s);
  assert.equal(s.parts.panel.matches(link(ONE)), true, "the link itself opens You");
  assert.ok(s.parts.chips.some((chip) => chip.matches(link(ONE))) && s.parts.previews.some((card) => card.matches(link(ONE)) && card.status?.() === "checking"), "and has no web card of its own");
});

test("a change leads with this once", async () => {
  const s = chat({ asks: [ask(ONE, { change: true, wants: "send an email", choices: [choices[1], choices[0], choices[3]] })] });
  assert.match(await s.text(), /Allow once.*Don't allow.*Or stop asking:.*Always allow this tool/s);
});

test("anyone the question isn't for sees the link alone, and many links cost one read", async () => {
  const s = chat({ asks: [], content: `${link(ONE)} ${link(TWO)}` });
  assert.equal(await s.text(), ""); await s.text();
  assert.equal(s.named("get_my_profile").length, 1);
  const plain = chat({ content: "Nothing to answer here" });
  assert.equal(await plain.text(), "");
  assert.equal(plain.named("get_my_profile").length, 0, "a message with no question reads nothing");
  const out = chat({ signedIn: false });
  assert.equal(await out.text(), "");
  assert.equal(out.named("get_my_profile").length, 0);
});

test("one press answers it, says what came of it, and wakes the agent in its thread", async () => {
  const s = chat(); await s.text();
  await s.press("Always allow this tool");
  assert.deepEqual(s.named("change_my_profile"), [{ action: "googleAsk", id: ONE, choice: "ALLOW_TOOL_ALWAYS" }]);
  const after = await s.text();
  assert.match(after, /Done\. Your agent can carry on\./); assert.doesNotMatch(after, /Waiting for your yes/);
  assert.deepEqual(s.wakes.map(({ key, channel, root }) => [key, channel, root]), [["scout", "ops", ROOT]]);
  assert.match(s.wakes[0].text, new RegExp(`ask=${ONE}.*Pat Doe allowed it.*same call_personal_provider call again.*writeKey`, "s"));
  assert.doesNotMatch(s.wakes[0].text, /dana|email/, "nothing of what was read travels in the wake");
  assert.equal(s.sent.length, 0, "an agent here needs no message in the chat");
});

test("a no and a refusal reach the agent as that, and one more question reaches nobody yet", async () => {
  const no = chat({ outcome: { outcome: "denied", message: "Nothing happened. Your agent was told no." } }); await no.text(); await no.press("Don't allow");
  assert.match(no.wakes[0].text, /said no.*don't try another way round/s);
  const refused = chat({ outcome: { outcome: "refused", message: "Google refused this." } }); await refused.text(); await refused.press("Allow once");
  assert.match(refused.wakes[0].text, /Google refused it/);
  assert.match(await refused.text(), /Google refused this\./);
  const again = chat({ outcome: (_args, held) => { held.asks = [ask(ONE, { question: "And this one?" })]; return { outcome: "again", message: "Google has one more question." }; } });
  await again.text(); await again.press("Allow once");
  assert.equal(again.wakes.length, 0);
  assert.match(await again.text(), /And this one\?/);
});

test("a press that fails keeps the question, says why, and wakes nobody", async () => {
  const s = chat({ outcome: () => { throw new Error("Your Google account is set to Read only."); } }); await s.text();
  await s.press("Allow once");
  assert.match(await s.text(), /Waiting for your yes.*set to Read only/s);
  assert.equal(s.wakes.length, 0);
});

test("an agent on a Black 4 machine gets a short reply that says nothing private; anyone else's agent hears nothing", async () => {
  const hosted = chat({ owner: hex("c"), host: { kind: "cloud", name: "Scout" } }); await hosted.text(); await hosted.press("Allow once");
  assert.equal(hosted.wakes.length, 0);
  assert.deepEqual(hosted.sent.map(({ kind, content, tags }) => [kind, content, tags]), [[9, "@Scout I allowed it. Make the same call again and carry on here.", [["h", "ops"], ["e", ROOT, "", "reply"], ["p", SCOUT]]]]);
  for (const host of [null, { kind: "desktop", name: "Scout" }]) {
    const theirs = chat({ owner: hex("c"), host }); await theirs.text(); await theirs.press("Allow once");
    assert.deepEqual([theirs.wakes.length, theirs.sent.length], [0, 0]);
  }
});

test("it works where no one business is open", async () => {
  const s = chat({ businesses: [{ ...business, buzzCommunity: undefined }, { businessId: "alder", name: "Alder" }] });
  assert.match(await s.text(), /Scout wants to open an email/);
  await s.press("Allow once");
  assert.equal(s.wakes.length, 1);
});

test("nobody is told once the community or the person changed", async () => {
  const wakes = [], session = {}, view = { viewer: PAT, origin: ORIGIN, session };
  const waker = googleAskWaker({ relay: () => ({ snapshot: () => view }), agents: () => ({ snapshot: () => ({ running: [{ key: "scout", pubkey: SCOUT, owner: PAT, relay: "wss://larkfield.example" }] }), wake: async (key) => { wakes.push(key); } }) });
  waker.note(ONE, { id: ROOT, channelId: "ops", authorId: SCOUT });
  await waker.answered(TWO, "done"); await waker.answered(ONE, "again");
  view.session = {}; await waker.answered(ONE, "done");
  assert.deepEqual(wakes, []);
  view.session = session; await waker.answered(ONE, "done");
  assert.deepEqual(wakes, ["scout"]);
});
