// 6d.3: Open photos in Buzz (search_assets + get_asset, strictly Buzz UI kit, fail-closed scoping).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { drawn } from "./drawn.mjs";

const copy = join(mkdtempSync(join(tmpdir(), "context-photos-")), "plugin.mjs");
writeFileSync(
  copy,
  `${readFileSync(new URL("../plugins/black4/plugin.js", import.meta.url), "utf8")}\nexport { contextStore, contextScreens, contextPhotosScreens, contextSafePhotoUrl, contextPhotoTitle, contextPhotoCleanTitle, contextPhotoHumanUpdater };`,
);
const { buzzUi, contextStore, contextScreens, contextPhotosScreens, contextSafePhotoUrl, contextPhotoTitle, contextPhotoCleanTitle, contextPhotoHumanUpdater } = await import(pathToFileURL(copy));

const sampleSummary = {
  assetId: "ast_01",
  kind: "image",
  width: 2400,
  height: 1600,
  caption: "Storefront evening display with warm lights.",
  score: 92,
  status: "keep",
  clearedUses: ["website", "proposal"],
  sources: ["shopify", "instagram"],
  title: "Evening storefront hero",
  firstPublishedAt: "2026-12-10T18:00:00Z",
  tags: ["scene:exterior", "lighting:warm"],
  distance: null,
  revision: 3,
};

const sampleDetail = {
  assetId: "ast_01",
  kind: "image",
  width: 2400,
  height: 1600,
  caption: "Storefront evening display with warm lights.",
  score: 92,
  status: "keep",
  statusReason: "Approved for 2026 catalog",
  clearedUses: ["website", "proposal"],
  sha256: "a".repeat(64),
  contentType: "image/jpeg",
  sizeBytes: 1_850_000,
  revision: 3,
  occurrences: [
    {
      source: "shopify",
      locator: "products/winter-display/hero.jpg",
      url: "https://meadowlark.example/products/winter-display",
      title: "Winter Display product page",
      publishedAt: "2026-12-10T18:00:00Z",
      details: {},
      lastSeenAt: "2026-12-30T12:00:00Z",
    },
  ],
  tags: [
    { key: "scene", value: "exterior", source: "agent", confidence: 0.96, model: "haiku" },
    { key: "lighting", value: "warm", source: "person", confidence: null, model: null },
  ],
  downloads: {
    preview: "https://storage.black4.example/signed/preview-ast_01.jpg",
    original: "https://storage.black4.example/signed/original-ast_01.jpg",
    expiresAt: "2026-12-31T12:00:00Z",
  },
  createdAt: "2026-12-10T18:00:00Z",
  updatedAt: "2026-12-30T12:00:00Z",
  updatedBy: "Pat Doe",
};

test("6d.3: contextSafePhotoUrl accepts only credential-free https URLs", () => {
  assert.equal(contextSafePhotoUrl("https://storage.black4.example/photo.jpg"), "https://storage.black4.example/photo.jpg");
  assert.equal(contextSafePhotoUrl("https://user:pass@storage.black4.example/photo.jpg"), null);
  assert.equal(contextSafePhotoUrl("http://storage.black4.example/photo.jpg"), null);
  assert.equal(contextSafePhotoUrl("javascript:alert(1)"), null);
  assert.equal(contextSafePhotoUrl("data:image/png;base64,AAAA"), null);
  assert.equal(contextSafePhotoUrl(""), null);
});

test("6d.3: search and open a photo in Buzz with preview, metadata, tags, cleared uses, and signed original download", async () => {
  const calls = [];
  const opened = [];
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "search_assets") {
      return { businessId: args.businessId, assets: [sampleSummary], total: 1, closest: false };
    }
    if (name === "get_asset") {
      return { businessId: args.businessId, asset: sampleDetail };
    }
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: (url) => opened.push(url),
  });

  const listText = await view.text();
  assert.match(listText, /Evening storefront hero/);
  assert.match(listText, /2400 × 1600/);
  assert.match(listText, /92\/100/);
  assert.match(listText, /Website/);
  assert.deepEqual(calls[0], ["search_assets", { businessId: "meadowlark", kind: "image", thumbnails: true, limit: 40 }]);

  // Open the photo detail view.
  const nodes = await view.settle();
  const searchGroup = nodes.find((n) => n.props?.className === "buzz-input-group");
  assert.equal(searchGroup?.props?.style?.width, "100%");
  const rowBtn = nodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  assert.ok(rowBtn, "photo row button renders");
  rowBtn.props.onClick();

  const detailText = await view.text();
  assert.match(detailText, /Storefront evening display with warm lights/);
  assert.match(detailText, /Approved for 2026 catalog/);
  assert.match(detailText, /scene: exterior/);
  assert.match(detailText, /lighting: warm/);
  assert.match(detailText, /Winter Display product page/);
  assert.deepEqual(calls[1], ["get_asset", { businessId: "meadowlark", assetId: "ast_01", image: false }]);

  const detailNodes = await view.settle();
  const img = detailNodes.find((n) => n.type === "img" && n.props?.src === sampleDetail.downloads.preview);
  assert.ok(img, "signed HTTPS preview renders via CanvasImage");

  await view.click("Open original");
  assert.deepEqual(opened, [sampleDetail.downloads.original]);
});

test("6d.3: non-HTTPS download URLs never render or open, and cross-business/403 errors fail closed", async () => {
  const opened = [];
  const store = contextStore(async (name, args) => {
    if (name === "search_assets" && args.businessId === "forbidden-biz") {
      throw Object.assign(new Error("You do not have permission to view photos for this business."), { status: 403 });
    }
    if (name === "search_assets" && args.businessId === "mismatch-biz") {
      return { businessId: "other-biz", assets: [sampleSummary], total: 1 };
    }
    if (name === "search_assets") {
      return { businessId: args.businessId, assets: [sampleSummary], total: 1 };
    }
    if (name === "get_asset") {
      return {
        businessId: args.businessId,
        asset: {
          ...sampleDetail,
          downloads: {
            preview: "http://insecure.example/preview.jpg",
            original: "javascript:alert(1)",
            expiresAt: "2026-12-31T12:00:00Z",
          },
          occurrences: [{ ...sampleDetail.occurrences[0], url: "javascript:alert(2)" }],
        },
      };
    }
    return {};
  });

  await assert.rejects(() => store.searchAssets("mismatch-biz", {}), /different business/i);

  const deniedView = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "forbidden-biz",
    businessName: "Forbidden",
    onBack: () => {},
    openExternal: (url) => opened.push(url),
  });
  const deniedText = await deniedView.text();
  assert.match(deniedText, /don't have permission/i);
  assert.doesNotMatch(deniedText, /Evening storefront hero/);

  const unsafeView = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: (url) => opened.push(url),
  });
  const listNodes = await unsafeView.settle();
  const rowBtn = listNodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  rowBtn.props.onClick();

  const unsafeText = await unsafeView.text();
  assert.match(unsafeText, /Preview unavailable/);
  assert.doesNotMatch(unsafeText, /Open original/);
  assert.doesNotMatch(unsafeText, /Open source/);
  assert.equal(opened.length, 0);
});

test("6d.3: ContextWorkspace opens Photos cleanly in panel and full page", async () => {
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadowlark", name: "Meadowlark" }] };
    if (name === "get_business_context") return { business: { businessId: "meadowlark", name: "Meadowlark" }, documents: [] };
    if (name === "get_context_defaults") return { groups: [], foundations: [] };
    if (name === "search_assets") return { businessId: args.businessId, assets: [sampleSummary], total: 1 };
    return {};
  });

  for (const compact of [true, false]) {
    const view = drawn(
      (React) => contextScreens({
        ...React,
        useReducer: (reducer, init) => {
          const [val, setVal] = React.useState(init);
          return [val, (action) => setVal((prev) => reducer(prev, action))];
        },
      }, store, { businessName: "Meadowlark" }).ContextWorkspace,
      { businessId: "meadowlark", initialMode: "photos", compact, embedded: true, openExternal: () => {} },
    );
    const text = await view.text();
    assert.match(text, /Photos/, `compact=${compact}`);
    assert.match(text, /Evening storefront hero/, `compact=${compact}`);
  }
});

test("6d.3: missing or cross-business asset_not_found shows calm empty state without leaking server wording", async () => {
  const renderMissing = async (serverMessage) => {
    const store = contextStore(async (name, args) => {
      if (name === "search_assets") return { businessId: args.businessId, assets: [sampleSummary], total: 1 };
      if (name === "get_asset") throw Object.assign(new Error(serverMessage), { serverCode: "asset_not_found" });
      return {};
    });
    const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
      businessId: "meadowlark",
      businessName: "Meadowlark",
      onBack: () => {},
      openExternal: () => {},
    });
    const nodes = await view.settle();
    const rowBtn = nodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row");
    rowBtn.props.onClick();
    return view.text();
  };

  const a = await renderMissing("No asset ast_01.");
  const b = await renderMissing("No asset ast_01 for this business.");
  assert.equal(a, b, "both asset_not_found messages must render identically");
  assert.match(a, /This photo isn't here/);
  assert.match(a, /It may have been removed, or it belongs to another business\./);
  assert.doesNotMatch(a, /No asset|for this business/);
});

test("6d.3: videos show duration and prefer playback URL, and Load more paginates", async () => {
  const calls = [];
  const opened = [];
  const videoSummary = {
    ...sampleSummary,
    assetId: "ast_vid",
    kind: "video",
    durationSeconds: 75,
    title: "Holiday promo cut",
  };
  const secondSummary = {
    ...sampleSummary,
    assetId: "ast_02",
    title: "Second photo",
  };
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "search_assets") {
      if (args.offset === 1) return { businessId: args.businessId, assets: [secondSummary], total: 2 };
      return { businessId: args.businessId, assets: [videoSummary], total: 2 };
    }
    if (name === "get_asset") {
      return {
        businessId: args.businessId,
        asset: {
          ...sampleDetail,
          assetId: "ast_vid",
          kind: "video",
          durationSeconds: 75,
          contentType: "video/mp4",
          downloads: {
            preview: "https://storage.black4.example/signed/vid-preview.jpg",
            original: "https://storage.black4.example/signed/vid-orig.mov",
            playback: "https://storage.black4.example/signed/vid-play.mp4",
            expiresAt: "2026-12-31T12:00:00Z",
          },
        },
      };
    }
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: (url) => opened.push(url),
  });

  const page1 = await view.text();
  assert.match(page1, /Holiday promo cut/);
  assert.match(page1, /1:15/);
  assert.match(page1, /Load more \(1 of 2\)/);

  await view.click("Load more (1 of 2)");
  const page2 = await view.text();
  assert.match(page2, /Holiday promo cut/);
  assert.match(page2, /Second photo/);
  assert.deepEqual(calls[1], ["search_assets", { businessId: "meadowlark", kind: "image", thumbnails: true, limit: 40, offset: 1 }]);

  const nodes = await view.settle();
  const videoRow = nodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  videoRow.props.onClick();
  const detailText = await view.text();
  assert.match(detailText, /Video details/);
  assert.match(detailText, /1:15/);
  await view.click("Open video");
  assert.deepEqual(opened, ["https://storage.black4.example/signed/vid-play.mp4"]);
});

test("6d.3: stale get_asset response from an earlier photo cannot overwrite a newer selection", async () => {
  let resolveFirst;
  const firstPending = new Promise((resolve) => { resolveFirst = resolve; });
  const secondSummary = { ...sampleSummary, assetId: "ast_02", title: "Fresh banner" };
  const secondDetail = {
    ...sampleDetail,
    assetId: "ast_02",
    caption: "Fresh banner caption",
    downloads: {
      preview: "https://storage.black4.example/signed/preview-ast_02.jpg",
      original: "https://storage.black4.example/signed/original-ast_02.jpg",
      expiresAt: "2026-12-31T12:00:00Z",
    },
  };
  const store = contextStore(async (name, args) => {
    if (name === "search_assets") return { businessId: args.businessId, assets: [sampleSummary, secondSummary], total: 2 };
    if (name === "get_asset" && args.assetId === "ast_01") return firstPending;
    if (name === "get_asset" && args.assetId === "ast_02") return { businessId: args.businessId, asset: secondDetail };
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: () => {},
  });

  const listNodes = await view.settle();
  const rows = listNodes.filter((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  assert.equal(rows.length, 2);
  rows[0].props.onClick();
  await view.settle();
  await view.click("Photos");
  const backNodes = await view.settle();
  const rowsAgain = backNodes.filter((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  rowsAgain[1].props.onClick();

  const textBefore = await view.text();
  assert.match(textBefore, /Fresh banner caption/);

  // Late response from ast_01 arrives after ast_02 is already open: must be ignored.
  resolveFirst({ businessId: "meadowlark", asset: sampleDetail });
  const textAfter = await view.text();
  assert.match(textAfter, /Fresh banner caption/);
  assert.doesNotMatch(textAfter, /Storefront evening display/);
});

test("6d.3: opening Photos while editing a Context draft warns instead of discarding the draft", async () => {
  const store = contextStore(async (name, args) => {
    if (name === "list_businesses") return { businesses: [{ businessId: "meadowlark", name: "Meadowlark" }] };
    if (name === "get_business_context") return { business: { businessId: "meadowlark", name: "Meadowlark" }, documents: [] };
    if (name === "get_context_defaults") return { groups: [], foundations: [] };
    if (name === "search_assets") return { businessId: args.businessId, assets: [sampleSummary], total: 1 };
    return {};
  });

  const view = drawn(
    (React) => contextScreens({
      ...React,
      useReducer: (reducer, init) => {
        const [val, setVal] = React.useState(init);
        return [val, (action) => setVal((prev) => reducer(prev, action))];
      },
    }, store, { businessName: "Meadowlark", canEdit: true }).ContextWorkspace,
    { businessId: "meadowlark", initialMode: "new", compact: false, embedded: true, openExternal: () => {} },
  );

  // Type into the new-document title to mark the draft unsaved.
  const nodes = await view.settle();
  const titleInput = nodes.find((n) => (n.type === "input" || n.type === "textarea") && n.props?.placeholder === "Returns policy");
  assert.ok(titleInput, "new document title input rendered");
  titleInput.props.onChange({ target: { value: "Unsaved launch brief" } });
  await view.settle();

  // Trigger Photos from the Context actions menu: draft guard must block it.
  await view.click("Context actions");
  const menuNodes = await view.settle();
  const photosItem = menuNodes.find((n) => n.props?.role === "menuitem" && JSON.stringify(n.props.children).includes("Photos"));
  assert.ok(photosItem, "Photos menuitem rendered");
  photosItem.props.onClick({ stopPropagation() {} });
  const warned = await view.text();
  assert.match(warned, /Save or cancel your draft before opening Photos\./);
  assert.doesNotMatch(warned, /Evening storefront hero/);
});

test("6d.3: typing a query without submitting keeps Load more paging the submitted query", async () => {
  const calls = [];
  const page1Assets = Array.from({ length: 40 }, (_, i) => ({
    ...sampleSummary,
    assetId: `ast_${String(i + 1).padStart(2, "0")}`,
    title: `Photo ${i + 1}`,
  }));
  const page2Assets = [{ ...sampleSummary, assetId: "ast_41", title: "Photo 41" }];
  const winterAssets = [{ ...sampleSummary, assetId: "ast_winter_01", title: "Winter banner" }];
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "search_assets") {
      if (args.query === "winter") {
        return { businessId: args.businessId, assets: winterAssets, total: 1, closest: false };
      }
      if (args.offset === 40) {
        return { businessId: args.businessId, assets: page2Assets, total: 41, closest: false };
      }
      return { businessId: args.businessId, assets: page1Assets, total: 41, closest: false };
    }
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: () => {},
  });

  assert.match(await view.text(), /Load more \(40 of 41\)/);

  // Type "winter" into the search box without submitting.
  const nodes = await view.settle();
  const searchInput = nodes.find((n) => n.type === "input" && n.props?.placeholder?.includes("Search by caption"));
  assert.ok(searchInput, "photo search input rendered");
  searchInput.props.onChange({ target: { value: "winter" } });
  await view.settle();

  // Pressing Load more must page the submitted (empty) query at offset 40, not send "winter" at offset 40.
  await view.click("Load more (40 of 41)");
  const afterMore = await view.text();
  assert.match(afterMore, /Photo 41/);
  assert.doesNotMatch(afterMore, /Winter banner/);
  assert.deepEqual(calls[1], ["search_assets", { businessId: "meadowlark", kind: "image", thumbnails: true, limit: 40, offset: 40 }]);

  // Submitting the search form starts "winter" cleanly at offset 0.
  const formNodes = await view.settle();
  const form = formNodes.find((n) => n.type === "form" && typeof n.props?.onSubmit === "function");
  assert.ok(form, "search form rendered");
  form.props.onSubmit({ preventDefault() {} });
  const afterSubmit = await view.text();
  assert.match(afterSubmit, /Winter banner/);
  assert.doesNotMatch(afterSubmit, /Photo 41/);
  assert.deepEqual(calls[2], ["search_assets", { businessId: "meadowlark", query: "winter", kind: "image", thumbnails: true, limit: 40 }]);
});

test("6d.3: thumbnail-only reel uses Open preview for header and image while videos with playback stay Open video", async () => {
  const opened = [];
  const reelSummary = {
    ...sampleSummary,
    assetId: "ast_reel",
    kind: "video",
    durationSeconds: 18,
    title: "Instagram reel preview",
  };
  const store = contextStore(async (name, args) => {
    if (name === "search_assets") {
      return { businessId: args.businessId, assets: [reelSummary], total: 1, closest: false };
    }
    if (name === "get_asset") {
      return {
        businessId: args.businessId,
        asset: {
          ...sampleDetail,
          assetId: "ast_reel",
          title: "Instagram reel preview",
          kind: "video",
          durationSeconds: 18,
          contentType: "image/jpeg",
          downloads: {
            preview: "https://storage.black4.example/signed/reel-preview.jpg",
            expiresAt: "2026-12-31T12:00:00Z",
          },
        },
      };
    }
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: (url) => opened.push(url),
  });

  const listNodes = await view.settle();
  const rowBtn = listNodes.find((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  assert.ok(rowBtn, "reel row rendered");
  rowBtn.props.onClick();

  const detailText = await view.text();
  assert.match(detailText, /Open preview/);
  assert.doesNotMatch(detailText, /Open video/);

  const detailNodes = await view.settle();
  const headerBtn = detailNodes.find((n) => n.type === "button" && JSON.stringify(n.props?.children ?? "").includes("Open preview"));
  const imageBtn = detailNodes.find((n) => n.type === "button" && n.props?.title === "Open preview");
  assert.ok(headerBtn, "header button uses Open preview");
  assert.ok(imageBtn, "CanvasImage button uses Open preview");
  assert.equal(imageBtn.props["aria-label"], "Open preview: Instagram reel preview");
  headerBtn.props.onClick();
  imageBtn.props.onClick();
  assert.deepEqual(opened, [
    "https://storage.black4.example/signed/reel-preview.jpg",
    "https://storage.black4.example/signed/reel-preview.jpg",
  ]);
});

test("6d.3: contextStore rejects search_assets and get_asset responses missing businessId or assetId", async () => {
  const missingBizSearch = contextStore(async () => ({ assets: [sampleSummary], total: 1 }));
  await assert.rejects(() => missingBizSearch.searchAssets("meadowlark", {}), /different business/i);

  const missingAssetIdSearch = contextStore(async () => ({
    businessId: "meadowlark",
    assets: [{ ...sampleSummary, assetId: "" }],
    total: 1,
  }));
  await assert.rejects(() => missingAssetIdSearch.searchAssets("meadowlark", {}), /without an id/i);

  const missingBizGet = contextStore(async () => ({ asset: sampleDetail }));
  await assert.rejects(() => missingBizGet.getAsset("meadowlark", "ast_01"), /different business/i);

  const missingAssetGet = contextStore(async () => ({ businessId: "meadowlark", asset: null }));
  await assert.rejects(() => missingAssetGet.getAsset("meadowlark", "ast_01"), /different photo/i);

  const missingAssetIdGet = contextStore(async () => ({
    businessId: "meadowlark",
    asset: { ...sampleDetail, assetId: undefined },
  }));
  await assert.rejects(() => missingAssetIdGet.getAsset("meadowlark", "ast_01"), /different photo/i);

  const wrongAssetIdGet = contextStore(async () => ({
    businessId: "meadowlark",
    asset: { ...sampleDetail, assetId: "ast_99" },
  }));
  await assert.rejects(() => wrongAssetIdGet.getAsset("meadowlark", "ast_01"), /different photo/i);
});

test("6d.3 polish: clean headings (never internal ids), row/detail heading match, first-line title without trailing hashtags, and no raw codes", async () => {
  // 1. Multi-line Instagram post with trailing hashtags cuts cleanly on first line <= 80 chars.
  const multiLinePost = "Santa is officially in town! #christmas #holiday #decor\nCome visit the square all weekend.\n#winter #shopping #local";
  assert.equal(contextPhotoCleanTitle(multiLinePost), "Santa is officially in town!");
  assert.equal(contextPhotoCleanTitle("#onlytags #christmas"), "");
  assert.equal(contextPhotoCleanTitle("#store#sale"), "");
  assert.equal(contextPhotoCleanTitle("Window display #store#sale"), "Window display");
  assert.equal(contextPhotoCleanTitle("Window display#store#sale"), "Window display");
  assert.equal(contextPhotoCleanTitle("We're #1"), "We're #1");
  assert.equal(contextPhotoCleanTitle("We're #1 #christmas #sale"), "We're #1");
  assert.equal(contextPhotoCleanTitle("We're #1#sale"), "We're #1");
  assert.equal(contextPhotoCleanTitle("Holiday display #éclair #2026sale"), "Holiday display");
  assert.equal(contextPhotoCleanTitle("Store #42 — #2026sale#éclair"), "Store #42");
  assert.equal(contextPhotoCleanTitle("#éclair #2026sale"), "");
  assert.equal(contextPhotoCleanTitle("asset_image000000000005"), "");
  const longLine = "Our new winter display at the downtown flagship storefront is ready for weekend visitors and holiday events";
  const shortened = contextPhotoCleanTitle(longLine);
  assert.ok(shortened.length <= 80 && shortened.endsWith("…"), `got: ${shortened}`);

  // 2. Fallback order: row title > asset title > first occurrence title > caption > "Photo from <Source>" (never id).
  assert.equal(
    contextPhotoTitle({ assetId: "asset_image000000000005", kind: "image", caption: "", occurrences: [] }, { assetId: "asset_image000000000005", sources: ["instagram"] }),
    "Photo from Instagram",
  );
  assert.equal(
    contextPhotoTitle({ assetId: "asset_video000000000001", kind: "video", occurrences: [{ source: "instagram", title: "" }] }),
    "Video from Instagram",
  );
  assert.equal(
    contextPhotoTitle(
      { assetId: "asset_image000000000007", kind: "image", caption: "Santa sits on a grey bench.", occurrences: [] },
      { assetId: "asset_image000000000007", title: "Santa is officially in town.\n#christmas", sources: ["instagram"] },
    ),
    "Santa is officially in town.",
  );
  assert.equal(
    contextPhotoTitle(
      {
        assetId: "asset_image000000000009",
        kind: "image",
        caption: "Window display in blue.",
        occurrences: [
          { source: "instagram", title: "#sale #winter" },
          { source: "shopify", title: "Shopify secondary title" },
        ],
      },
      { assetId: "asset_image000000000009", title: "#sale #winter", caption: "Window display in blue.", sources: ["instagram"] },
    ),
    "Window display in blue.",
    "detail heading reuses the displayed row title instead of jumping to a secondary occurrence title",
  );
  assert.equal(
    contextPhotoTitle({ assetId: "asset_image000000000008", kind: "image", caption: "Fallback caption", occurrences: [{ source: "instagram", title: "First occurrence title #holiday" }] }),
    "First occurrence title",
  );

  // 3. Machine updater names are hidden; human names stay.
  assert.equal(contextPhotoHumanUpdater("agent:describer"), null);
  assert.equal(contextPhotoHumanUpdater("system:sync"), null);
  assert.equal(contextPhotoHumanUpdater("Pat Doe"), "Pat Doe");

  // 4. End-to-end UI: rows omit raw key:value codes, detail heading matches pressed row, hides agent:describer, and shows source + date instead of raw numeric locator.
  const prodLikeSummary = {
    assetId: "asset_image000000000005",
    kind: "image",
    width: 1080,
    height: 1350,
    caption: "Santa sits on a grey bench in front of a lit pine tree.",
    score: 88,
    status: "keep",
    clearedUses: ["social"],
    sources: ["instagram"],
    title: "Santa is officially in town. #christmas #holiday\nCome visit this weekend!\n#decor #lights",
    firstPublishedAt: "2026-12-14T16:00:00Z",
    tags: ["people:none", "quality:good", "scene:holiday"],
    distance: null,
    revision: 2,
  };
  const captionlessSummary = {
    ...prodLikeSummary,
    assetId: "asset_image000000000006",
    title: "",
    caption: "",
  };
  const prodLikeDetail = {
    ...sampleDetail,
    assetId: "asset_image000000000005",
    title: undefined,
    caption: "Santa sits on a grey bench in front of a lit pine tree.",
    updatedAt: "2026-12-30T12:00:00Z",
    updatedBy: "agent:describer",
    occurrences: [
      {
        source: "instagram",
        locator: "17900000000000000",
        url: "https://instagram.example/p/abc123",
        title: "Santa is officially in town. #christmas\nSecond line",
        publishedAt: "2026-12-14T16:00:00Z",
        details: {},
        lastSeenAt: "2026-12-30T12:00:00Z",
      },
    ],
  };

  const calls = [];
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "search_assets") {
      return { businessId: args.businessId, assets: [prodLikeSummary, captionlessSummary], total: 2, closest: false };
    }
    if (name === "get_asset") {
      return { businessId: args.businessId, asset: prodLikeDetail };
    }
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: () => {},
  });

  const listText = await view.text();
  assert.match(listText, /Santa is officially in town\./);
  assert.match(listText, /Photo from Instagram/);
  assert.doesNotMatch(listText, /asset_image000000000006/, "never show internal asset id in list");
  assert.doesNotMatch(listText, /#christmas|Come visit this weekend/, "strip multi-line post body and trailing hashtags from row title");
  assert.doesNotMatch(listText, /people:none|quality:good/, "leave raw tag codes out of list rows");
  assert.equal(calls[0][1].thumbnails, true, "search_assets asks for thumbnails");

  const listNodes = await view.settle();
  const rows = listNodes.filter((n) => n.type === "button" && n.props?.["data-variant"] === "row");
  rows[0].props.onClick();

  const detailText = await view.text();
  const detailNodes = await view.settle();
  const heading = detailNodes.find((n) => n.type === "h1" || n.type === "h2");
  assert.ok(heading, "detail heading renders");
  assert.match(JSON.stringify(heading.props?.children ?? ""), /Santa is officially in town\./, "detail heading matches pressed row");
  assert.doesNotMatch(detailText, /agent:describer/, "hide machine updater name");
  assert.doesNotMatch(detailText, /17900000000000000/, "never show raw numeric Instagram id under Where it appears");
  assert.match(detailText, /Instagram · Dec 14, 2026/, "show source and date under Where it appears");
});

test("6d.3 thumbnails: asked, shown, null/unsafe fallback icon, failed fallback, refreshed URL recovery, stale error guard, and Reviews wide preview intact", async () => {
  const thumb1 = "https://storage.black4.example/signed/thumb-ast_01-v1.jpg";
  const thumb2 = "https://storage.black4.example/signed/thumb-ast_01-v2.jpg";
  let version = 1;
  const calls = [];
  const store = contextStore(async (name, args) => {
    calls.push([name, args]);
    if (name === "search_assets") {
      return {
        businessId: args.businessId,
        assets: [
          { ...sampleSummary, assetId: "ast_01", title: "Evening storefront hero", thumbnail: version === 1 ? thumb1 : thumb2 },
          { ...sampleSummary, assetId: "ast_02", title: "Missing thumbnail photo", thumbnail: null },
          { ...sampleSummary, assetId: "ast_03", title: "Unsafe thumbnail photo", thumbnail: "http://insecure.example/thumb.jpg" },
        ],
        total: 3,
        closest: false,
      };
    }
    return {};
  });

  const view = drawn((React) => contextPhotosScreens(React, store).ContextPhotosView, {
    businessId: "meadowlark",
    businessName: "Meadowlark",
    onBack: () => {},
    openExternal: () => {},
  });

  const nodes1 = await view.settle();
  // 1. Asked: search_assets requested thumbnails: true.
  assert.equal(calls[0][0], "search_assets");
  assert.equal(calls[0][1].thumbnails, true);

  // 2. Shown: safe HTTPS thumbnail renders in fixed 4.5rem x 3.5rem leading slot with empty alt, lazy, no-referrer, cover/center.
  const imgs1 = nodes1.filter((n) => n.type === "img");
  assert.equal(imgs1.length, 1, "only safe HTTPS thumbnail renders an <img>");
  assert.equal(imgs1[0].props.src, thumb1);
  assert.equal(imgs1[0].props.alt, "");
  assert.equal(imgs1[0].props.loading, "lazy");
  assert.equal(imgs1[0].props.referrerPolicy, "no-referrer");
  assert.equal(imgs1[0].props.style.objectFit, "cover");
  assert.equal(imgs1[0].props.style.objectPosition, "center");

  // 3. Null & unsafe: all three rows render the exact same 4.5rem x 3.5rem tile frame; null & unsafe show the photo icon SVG.
  const mediaFrames = (nodes) => nodes.filter((n) => n.type === "span" && n.props?.style?.width === "4.5rem" && n.props?.style?.height === "3.5rem");
  assert.equal(mediaFrames(nodes1).length, 3, "every photo row renders a fixed 4.5rem x 3.5rem leading slot");
  assert.equal(mediaFrames(nodes1).filter((frame) => frame.props.children?.some((c) => c?.type === "svg")).length, 2, "null and unsafe rows show the photo icon");

  // 4. Failed: dispatching onError replaces the broken image with the same fixed-size photo icon tile.
  const oldOnError = imgs1[0].props.onError;
  assert.equal(typeof oldOnError, "function");
  oldOnError();
  const nodesAfterFail = await view.settle();
  assert.equal(nodesAfterFail.filter((n) => n.type === "img").length, 0, "failed image is replaced by the fallback icon");
  assert.equal(mediaFrames(nodesAfterFail).length, 3, "fixed-size slot stays in place after image failure");
  assert.equal(mediaFrames(nodesAfterFail).filter((frame) => frame.props.children?.some((c) => c?.type === "svg")).length, 3, "all three rows now show the photo icon");

  // 5. Refreshed URL: clicking Refresh with a fresh signed URL renders the new picture again for the same asset.
  version = 2;
  await view.click("Refresh");
  const nodesAfterRefresh = await view.settle();
  const imgs2 = nodesAfterRefresh.filter((n) => n.type === "img");
  assert.equal(imgs2.length, 1, "refreshed URL retries and shows the new picture");
  assert.equal(imgs2[0].props.src, thumb2);

  // 6. Stale error guard: late onError from the old URL after the fresh URL loaded must keep the new picture visible.
  oldOnError();
  const nodesAfterStaleError = await view.settle();
  const imgs3 = nodesAfterStaleError.filter((n) => n.type === "img");
  assert.equal(imgs3.length, 1, "stale error from previous URL does not hide the refreshed picture");
  assert.equal(imgs3[0].props.src, thumb2);

  // 7. Reviews' wide preview slot on SelectRow stays untouched (width 100%, height 5rem, objectPosition top).
  const reviewRowView = drawn((React) => {
    const ui = buzzUi(React);
    return function ReviewRowProbe() {
      return React.createElement(ui.SelectRow, {
        title: "Homepage hero",
        thumbnail: "https://storage.black4.example/review-wide.png",
        onOpen: () => {},
      });
    };
  }, {});
  const reviewNodes = await reviewRowView.settle();
  const wideImg = reviewNodes.find((n) => n.type === "img" && n.props?.src === "https://storage.black4.example/review-wide.png");
  assert.ok(wideImg, "Reviews wide thumbnail still renders");
  assert.equal(wideImg.props.style.width, "100%");
  assert.equal(wideImg.props.style.height, "5rem");
  assert.equal(wideImg.props.style.objectPosition, "top");
});
