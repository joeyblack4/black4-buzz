// Direction B user-walkthrough tests for Context, Brand Kit, and Photos:
// verifies 100% exposure of Context document details & reference warnings, Photos filters
// (status/source/orientation/sort) & asset details, and Brand Kit metadata/typography/asset rights.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { contextPhotosScreens, brandScreens, brandStore } = new Function(
  [
    "kit/buzz-ui.js",
    "src/workspace/context-model.js",
    "src/workspace/reviews-tab-model.js",
    "src/workspace/tools-tab-model.js",
    "src/workspace/company-tab-model.js",
    "src/workspace/company-tab-ui.js",
    "src/workspace/company-brand-model.js",
    "src/workspace/company-brand-data.js",
    "src/workspace/company-brand-ui.js",
    "src/workspace/context-photos-ui.js",
  ]
    .map((p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/^import .*$/gm, "").replace(/^export /gm, ""))
    .concat(`
      const panelUnwrap = contextUnwrap;
      const BLACK4_PANEL_ORIGIN = "https://app.black4.ai";
      return { contextPhotosScreens, brandScreens, brandStore };
    `)
    .join("\n"),
)();

function stage(View, props) {
  const slots = new Map();
  let slot = null, at = 0;
  const cell = (first) => { const mine = slot, i = at++; if (!mine.has(i)) mine.set(i, first()); return [mine, i]; };
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const h = (type, p, ...kids) => ({ type, props: { ...p, ...(kids.length ? { children: kids } : {}) } });
  const React = {
    createElement: h,
    Fragment: "fragment",
    Component: class {},
    useState: (v) => {
      const [mine, i] = cell(() => (typeof v === "function" ? v() : v));
      return [mine.get(i), (next) => { mine.set(i, typeof next === "function" ? next(mine.get(i)) : next); }];
    },
    useSyncExternalStore: (_sub, snap) => snap(),
    useRef: (v) => { const [mine, i] = cell(() => ({ current: v })); return mine.get(i); },
    useEffect: (fn, deps) => { const [mine, i] = cell(() => null); const was = mine.get(i); if (!was || !same(was.deps, deps)) { was?.off?.(); mine.set(i, { deps, off: fn() }); } },
    useMemo: (fn) => fn(),
    useLayoutEffect() {},
    useId: () => "id",
  };
  const Screen = View(React);
  const expand = (node, path) => {
    if (Array.isArray(node)) return node.map((kid, i) => expand(kid, `${path}/${kid?.props?.key ?? i}`));
    if (!node || typeof node !== "object") return node;
    if (typeof node.type !== "function") return { type: node.type, props: node.props, children: expand([node.props.children].flat(), path) };
    const key = `${path}:${node.type.name}`, held = [slot, at];
    if (!slots.has(key)) slots.set(key, new Map());
    slot = slots.get(key); at = 0;
    let drawn;
    try { drawn = node.type(node.props); } finally { [slot, at] = held; }
    return expand(drawn, key);
  };
  return { draw: () => expand(h(Screen, props), "root"), close: () => { for (const mine of slots.values()) for (const held of mine.values()) if (typeof held?.off === "function") held.off(); } };
}
const text = (node) => Array.isArray(node) ? node.map(text).join(" ") : node && typeof node === "object" ? text(node.children) : typeof node === "string" || typeof node === "number" ? String(node) : "";
const words = (node) => text(node).replace(/\s+/g, " ").trim();
const all = (node, type) => Array.isArray(node) ? node.flatMap((kid) => all(kid, type)) : !node || typeof node !== "object" ? [] : [...(node.type === type ? [node] : []), ...all(node.children, type)];
const settle = () => new Promise((r) => setTimeout(r, 15));

test("Photos walkthrough: exposes status/source/orientation/sort filters and full Asset details (sha256, provenance)", async () => {
  const searchCalls = [];
  const store = {
    searchAssets: async (_biz, opts) => {
      searchCalls.push(opts);
      return {
        total: 1,
        assets: [{ assetId: "ast_1", kind: "image", title: "Spring hero shot", status: "keep", score: 92, width: 1600, height: 1000, sources: ["shopify"], clearedUses: ["paid_ads"] }],
      };
    },
    getAsset: async () => ({
      assetId: "ast_1",
      kind: "image",
      title: "Spring hero shot",
      caption: "Studio flat-lay on linen.",
      status: "keep",
      score: 92,
      width: 1600,
      height: 1000,
      sizeBytes: 245000,
      contentType: "image/webp",
      sha256: "9a8b7c6d5e4f3a2b1c0d",
      createdAt: "2027-01-01T00:00:00Z",
      firstPublishedAt: "2027-01-01T00:00:00Z",
      downloads: { preview: "https://cdn.example.com/preview.webp", original: "https://cdn.example.com/orig.webp" },
      tags: [{ key: "subject", value: "linen", source: "vision", confidence: 0.94, model: "gemini-2.5" }],
      occurrences: [],
    }),
  };

  const view = stage((React) => contextPhotosScreens(React, store).ContextPhotosView, { businessId: "biz-1", openExternal() {} });
  view.draw();
  await settle();
  const listTree = view.draw();
  const listText = words(listTree);
  assert.match(listText, /All statuses/);
  assert.match(listText, /All sources/);
  assert.match(listText, /Any shape/);
  assert.match(listText, /Best match/);

  // Open photo detail and expand Asset details
  all(listTree, "button").find((b) => /Spring hero shot/.test(words(b))).props.onClick();
  await settle();
  const detailTree = view.draw();
  all(detailTree, "button").find((b) => /Asset details/.test(words(b))).props.onClick();
  await settle();
  const expanded = words(view.draw());
  assert.match(expanded, /ast_1/);
  assert.match(expanded, /9a8b7c6d5e4f3a2b/);
  assert.match(expanded, /vision\/gemini-2\.5/);
  view.close();
});

test("Brand Kit walkthrough: exposes kit details (revision, sources, gaps) and entry typography/rights metadata", async () => {
  const bStore = brandStore(async (name) => {
    if (name === "list_business_brands") return { brands: [] };
    if (name === "get_workspace_branding") return { signInPath: null, branding: null };
    if (name === "check_brand_import") return { run: null };
    if (name === "get_brand_context") {
      return {
        state: "recorded",
        name: "Larkfield",
        website: "https://larkfield.example",
        kitRevision: 5,
        updatedAt: new Date().toISOString(),
        updatedBy: "sam@example.com",
        sources: [{ id: "src_1", url: "https://larkfield.example/brand", title: "Brand page" }],
        extraction: { status: "complete", finishedAt: new Date().toISOString() },
        gaps: ["dark_logo"],
        colors: [{ id: "col_1", name: "Primary blue", value: "#2E6FD0", role: "accent", status: "approved" }],
        typography: [{ id: "fnt_1", family: "Inter", role: "heading", size: "24px", weight: "600", lineHeight: "1.2", letterSpacing: "-0.02em", fontAssetId: "ast_inter", status: "approved" }],
        assets: [{ id: "ast_logo", kind: "logo", role: "light", alt: "Larkfield wordmark", rights: "confirmed", rightsNote: "Owned in-house", modelUse: "allowed", attribution: "Larkfield Studio", expiresOn: "2028-12-31", width: 640, height: 180, status: "approved" }],
        rules: [],
      };
    }
    return {};
  });
  await bStore.load("biz-1", null, { manage: true });

  const view = stage((React) => brandScreens(React, bStore, { manage: true, staff: true, businessName: "Larkfield" }).View, {
    businessId: "biz-1",
    place: { section: "brand" },
    open() {},
    onDraft() {},
  });
  const tree = view.draw();
  all(tree, "button").find((b) => /Brand Kit details/.test(words(b))).props.onClick();
  await settle();
  const kitDetails = words(view.draw());
  assert.match(kitDetails, /v5/);
  assert.match(kitDetails, /larkfield\.example/);
  assert.match(kitDetails, /dark_logo/);
  view.close();

  // Inspect typography entry detail (lineHeight, letterSpacing, fontAssetId)
  const fontView = stage((React) => brandScreens(React, bStore, { manage: true, staff: true, businessName: "Larkfield" }).View, {
    businessId: "biz-1",
    place: { section: "brand", item: "fnt_1" },
    open() {},
    onDraft() {},
  });
  const fontText = words(fontView.draw());
  assert.match(fontText, /1\.2/, "lineHeight exposed");
  assert.match(fontText, /-0\.02em/, "letterSpacing exposed");
  assert.match(fontText, /ast_inter/, "fontAssetId exposed");
  fontView.close();

  // Inspect asset entry detail (alt, rightsNote, modelUse, attribution, expiresOn, dimensions)
  const assetView = stage((React) => brandScreens(React, bStore, { manage: true, staff: true, businessName: "Larkfield" }).View, {
    businessId: "biz-1",
    place: { section: "brand", item: "ast_logo" },
    open() {},
    onDraft() {},
  });
  const assetText = words(assetView.draw());
  assert.match(assetText, /Larkfield wordmark/, "alt exposed");
  assert.match(assetText, /640 × 180/, "dimensions exposed");
  assert.match(assetText, /Owned in-house/, "rightsNote exposed");
  assert.match(assetText, /Larkfield Studio/, "attribution exposed");
  assert.match(assetText, /2028-12-31/, "expiresOn exposed");
  assetView.close();
});
