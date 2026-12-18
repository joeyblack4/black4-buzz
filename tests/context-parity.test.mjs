import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { workspaceCall } from "../plugins/black4/plugin.js";

const mod = new Function(
  [
    "src/workspace/context-model.js",
    "src/workspace/context-data.js",
  ]
    .map((p) => readFileSync(new URL("../" + p, import.meta.url), "utf8").replace(/^export /gm, ""))
    .concat("return { contextNormalizeMetadata, contextWithGroup, contextUpsertLink, contextRemoveLink, contextAboutKeyProblem, contextAddAbout, contextRemoveAbout, contextStore };")
    .join("\n"),
)();

const {
  contextNormalizeMetadata,
  contextWithGroup,
  contextUpsertLink,
  contextRemoveLink,
  contextAboutKeyProblem,
  contextAddAbout,
  contextRemoveAbout,
  contextStore,
} = mod;

test("context metadata helpers preserve links & about tags across regroup, link edits and tag edits", () => {
  const initial = {
    version: 1,
    groups: ["Operations & rules"],
    links: [{ id: "lnk_doc2", targetDocumentId: "doc2", mode: "read_with" }],
    about: [{ kind: "metric", key: "net_revenue" }],
  };
  const regrouped = contextWithGroup(initial, "Business & goals");
  assert.deepEqual(regrouped.groups, ["Business & goals"]);
  assert.equal(regrouped.links.length, 1);
  assert.deepEqual(regrouped.about, [{ kind: "metric", key: "net_revenue" }]);

  const linked = contextUpsertLink(regrouped, "doc3", "reference");
  assert.equal(linked.links.length, 2);
  assert.equal(linked.links[1].targetDocumentId, "doc3");
  assert.equal(linked.links[1].mode, "reference");

  const switched = contextUpsertLink(linked, "doc3", "read_with");
  assert.equal(switched.links.length, 2);
  assert.equal(switched.links[1].mode, "read_with");

  const removedLink = contextRemoveLink(switched, "lnk_doc2");
  assert.deepEqual(removedLink.links.map((l) => l.targetDocumentId), ["doc3"]);

  assert.equal(contextAboutKeyProblem("net_revenue"), "");
  assert.match(contextAboutKeyProblem("Net Revenue"), /lowercase/);
  assert.match(contextAboutKeyProblem(""), /glossary key/);

  const tagged = contextAddAbout(removedLink, "object", "order");
  assert.deepEqual(tagged.about, [{ kind: "metric", key: "net_revenue" }, { kind: "object", key: "order" }]);
  assert.equal(contextAddAbout(tagged, "object", "order").about.length, 2);

  const untagged = contextRemoveAbout(tagged, "metric", "net_revenue");
  assert.deepEqual(untagged.about, [{ kind: "object", key: "order" }]);
  assert.deepEqual(contextNormalizeMetadata(null), { version: 1, groups: [], links: [] });
});

test("contextStore uploads file attachments on existing docs with expectedRevision and loads agent bundle preview", async () => {
  const calls = [];
  const call = workspaceCall(
    { valid: () => true },
    { current: { businessId: "alpine", name: "Alpine" }, staff: false, account: { name: "Pat" } },
    async (name, args) => {
      calls.push({ name, args });
      if (name === "save_context_document") {
        return {
          id: "doc1",
          businessId: "alpine",
          path: args.newPath ?? args.path,
          title: args.title ?? "Returns",
          revision: (args.expectedRevision ?? 0) + 1,
          body: args.body ?? "Extracted text",
          bodyBytes: 14,
          updatedAt: "2026-12-16T00:00:00Z",
          file: args.file ? { name: args.file.name, contentType: args.file.contentType, sizeBytes: 5 } : null,
          contextMetadata: args.contextMetadata ?? { version: 1, groups: [], links: [] },
        };
      }
      if (name === "get_context_bundle") {
        return {
          businessId: "alpine",
          status: "complete",
          selection: { documentIds: args.documentIds ?? [], paths: args.paths ?? [] },
          documents: [
            { id: "doc1", path: "operations/returns.md", title: "Returns", revision: 2, body: "Body", bodyBytes: 4, bodySha256: "abc", reasons: [{ kind: "selected" }] },
          ],
          unavailable: [],
          budget: { maxBytes: 60000, usedBytes: 4, maxDocuments: 100 },
          delivery: { id: "del1", purpose: "ui_preview", createdAt: "2026-12-16T00:00:00Z" },
        };
      }
      if (name === "get_context_defaults") return { topics: [] };
      return {};
    },
  );

  const store = contextStore(call);
  const saved = await store.uploadDocument({
    businessId: "alpine",
    path: "operations/returns.md",
    expectedRevision: 1,
    note: "Replaced policy PDF",
    contextMetadata: { version: 1, groups: ["Operations & rules"], links: [{ id: "lnk_doc2", targetDocumentId: "doc2", mode: "read_with" }] },
    file: { name: "returns-v2.pdf", contentType: "application/pdf", bytes: new Uint8Array([1, 2, 3, 4, 5]) },
  });
  assert.equal(saved.revision, 2);
  const saveCall = calls.find((c) => c.name === "save_context_document");
  assert.equal(saveCall.args.expectedRevision, 1);
  assert.equal(saveCall.args.file.name, "returns-v2.pdf");
  assert.equal(saveCall.args.contextMetadata.links[0].targetDocumentId, "doc2");

  const bundle = await store.loadBundle("alpine", { documentId: "doc1" });
  assert.equal(bundle.status, "complete");
  assert.equal(bundle.documents.length, 1);
  assert.equal(store.bundleState("alpine", "doc1").data.budget.usedBytes, 4);
  assert.deepEqual(calls.find((c) => c.name === "get_context_bundle").args, { businessId: "alpine", documentIds: ["doc1"] });
});

test("a person reads their own edits under their name, and everyone else's as Black 4 recorded them", async () => {
  const revisions = [{ revision: 2, changedBy: "Pat@Alpine.example" }, { revision: 1, changedBy: "sam@alpine.example" }];
  const call = workspaceCall(
    { valid: () => true },
    { current: { businessId: "alpine", name: "Alpine" }, staff: false, account: { name: "Pat", email: "pat@alpine.example" } },
    async () => ({ businessId: "alpine", revisions }),
  );
  const history = await call("get_context_history", { businessId: "alpine", path: "PROFILE.md" });
  assert.deepEqual(history.revisions.map((rev) => rev.changedBy), ["Pat", "sam@alpine.example"]);
});

test("a large file goes ahead of its save in pieces Buzz will carry, and a lost answer is asked again", async () => {
  const PART = 720 * 1024, bytes = new Uint8Array(PART * 4 + 7).map((_, i) => i % 251);
  const calls = [], got = new Map();
  let lost = true;
  const store = contextStore(async (name, args) => {
    calls.push({ name, args });
    // Buzz refuses a request over 1 MiB, whatever is in it.
    assert.ok(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }).length < 1024 * 1024 - 8192, name);
    if (name === "prepare_context_upload") return { uploadId: "ctxup-1" };
    if (name === "send_context_file_part") {
      if (args.part === 2 && lost) { lost = false; throw new Error("The request timed out."); }
      got.set(args.part, Buffer.from(args.contentBase64, "base64"));
      return { uploadId: "ctxup-1", part: args.part, parts: 5 };
    }
    if (name === "save_context_document") return { id: "doc9", path: args.path, title: args.title, revision: 1, body: "" };
    return { topics: [] };
  });
  const progress = [];
  await store.uploadDocument({ businessId: "alpine", path: "sources/catalog.pdf", title: "Catalog", file: { name: "catalog.pdf", contentType: "application/pdf", bytes }, onProgress: (share) => progress.push(share) });
  const prepared = calls.find((call) => call.name === "prepare_context_upload").args;
  assert.equal(prepared.sizeBytes, bytes.length);
  assert.equal(prepared.sha256, createHash("sha256").update(bytes).digest("hex"));
  assert.equal(prepared.path, "sources/catalog.pdf");
  assert.deepEqual(Buffer.concat([0, 1, 2, 3, 4].map((part) => got.get(part))), Buffer.from(bytes));
  assert.deepEqual(calls.find((call) => call.name === "save_context_document").args.file, { name: "catalog.pdf", contentType: "application/pdf", uploadId: "ctxup-1" });
  assert.deepEqual(progress, [0, 0.2, 0.4, 0.6, 0.8, 1]);
});

test("a file that can't be sent saves nothing, and one too large is refused before anything is sent", async () => {
  const calls = [];
  const store = contextStore(async (name) => { calls.push(name); if (name === "prepare_context_upload") return { uploadId: "ctxup-1" }; throw new Error("Can't reach Black 4."); });
  const file = (size) => ({ name: "big.pdf", contentType: "application/pdf", bytes: new Uint8Array(size) });
  await assert.rejects(store.uploadDocument({ businessId: "alpine", path: "big.pdf", file: file(3 * 1024 * 1024) }), /Can't reach Black 4/);
  assert.ok(!calls.includes("save_context_document"));
  calls.length = 0;
  await assert.rejects(store.uploadDocument({ businessId: "alpine", path: "big.pdf", file: file(20 * 1024 * 1024 + 1) }), /20 MB or smaller/);
  assert.deepEqual(calls, []);
});

test("a document's download opens only Black 4's own file link", async () => {
  let url = "https://api.black4.ai/api/v1/client/files/abc.def-_1";
  const store = contextStore(async (name, args) => { assert.equal(name, "get_context_file_link"); assert.deepEqual(args, { businessId: "alpine", documentId: "doc1" }); return { url }; });
  assert.equal(await store.fileLink("alpine", "doc1"), url);
  for (url of ["https://api.black4.ai.example/api/v1/client/files/abc.def", "https://api.black4.ai/mcp", "javascript:alert(1)", undefined]) await assert.rejects(store.fileLink("alpine", "doc1"), /didn't send a link/);
});
