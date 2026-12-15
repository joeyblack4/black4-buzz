import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installWorkspace, workspaceCall } from "../plugins/black4/plugin.js";

const { contextScreens, contextStore } = new Function(
  ["kit/buzz-ui.js", "src/workspace/context-model.js", "src/workspace/context-data.js", "src/workspace/context-ui.js"]
    .map(path => readFileSync(new URL("../" + path, import.meta.url), "utf8"))
    .concat("return { contextScreens, contextStore };").join("\n")
)();
const business = { businessId: "alpine", name: "Alpine Bakery", buzzCommunity: { communityId: "wss://alpine.example.test" } };
const h = (type, props, ...children) => ({ type, props: props ?? {}, children });
function find(node, label) {
  if (!node || typeof node !== "object") return;
  if (node.props?.label === label || node.children?.includes(label)) return node.props;
  for (const child of node.children ?? []) {
    const found = find(child, label);
    if (found) return found;
  }
}

test("chat card opens only a blank editor in the selected workspace and performs no document read or write", async () => {
  let panel, card, instruction, opened = 0;
  const calls = [];
  const account = { kind: "staff" };
  const ctx = {
    react: { createElement: h, useSyncExternalStore: (_, read) => read() },
    agents: { addInstructions: item => { instruction = item; } },
    conversation: { registerLinkPreview: item => { card = item; } },
    panels: { register: item => { panel = item; } }, pages: { register() {} },
    relay: { snapshot: () => ({ origin: business.buzzCommunity.communityId }) }, effect() {},
  };
  const session = installWorkspace(ctx, {
    sections: { registerCard() {} }, account: () => account, listen: () => () => {},
    call: async name => { calls.push(name); return { businesses: [business] }; },
  });
  await new Promise(resolve => setImmediate(resolve));
  const url = "https://app.black4.ai/context?mode=new";
  assert.ok(instruction.text.includes(url));
  assert.ok(card.matches(url) && panel.matches(url));
  for (const other of [url + "&business=other", url + "&path=internal/x.md", url.replace("app.black4.ai","other.example")]) {
    assert.ok(!card.matches(other) && !panel.matches(other));
  }
  const row = card.component({ open: () => opened++ }).children[0];
  assert.equal(row.props.title, "Add to Alpine Bakery Context");
  row.props.onOpen();
  assert.equal(opened, 1);
  assert.deepEqual(panel.component({ target: url }).props.navigation.target.route.params, { tab: "context", mode: "new" });
  assert.deepEqual(calls, ["list_businesses"]);
  session.dispose();
});

for (const staff of [true, false]) for (const upload of [true, false]) {
  test("Context create carries complete metadata and preserves the destination · " +
    (staff ? "staff" : "customer") + (upload ? " file" : " text"), async () => {
    const requests = [];
    const call = workspaceCall({ valid: () => true }, { current: business, staff, account: { name: "Pat" } },
      async (name, args) => {
        if (name !== "save_context_document") return {};
        requests.push(args);
        return { ...args, id: "doc-1", revision: 1 };
      });
    const store = contextStore(call);
    const props = { businessId: "alpine", initial: { upload, group: "Operations & rules" } };
    const state = [];
    let index;
    const react = { createElement: h, useState(init) {
      const i = index++;
      if (!(i in state)) state[i] = init;
      return [state[i], value => state[i] = value];
    } };
    const { ContextDocEditor } = contextScreens(react, store, { staff, businessName: business.name });
    const draw = () => { index = 0; return ContextDocEditor(props); };
    const action = () => find(draw().props.footer, upload ? "Upload document" : "Create document");
    assert.ok(action().disabled);
    if (upload) {
      await find(draw(), "Drop a file or click to browse").onPick(new File(["One."], "Policy.txt", { type: "text/plain" }));
    } else {
      find(draw(), "Title").onChange("Policy");
      find(draw(), "Document content (Markdown)").onChange("One.");
    }
    assert.equal(action().disabled, false);
    await action().onClick();
    assert.equal(requests.length, 1);
    const input = requests[0];
    assert.equal(input.path, "operations/policy.md");
    assert.deepEqual(input.contextMetadata, { version: 1, groups: ["Operations & rules"], links: [] });
    assert.equal(input.audience, staff ? "customer" : undefined);
    assert.equal(upload ? atob(input.file.contentBase64) : input.body, "One.");
    assert.equal(store.businessState("alpine").documents[0].path, input.path);
    // An edit must preserve the existing links on the server.
    await store.saveDocument({ businessId: "alpine", path: input.path, body: "Two.", note: "Change policy", expectedRevision: 1 });
    assert.ok(!("contextMetadata" in requests[1]));
  });
}
