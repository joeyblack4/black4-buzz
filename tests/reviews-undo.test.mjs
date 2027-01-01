// 5f undo button in Buzz Core Reviews:
// - APP_ONLY_TOOLS blocks check_review_undo and create_review_undo from agents
// - Nothing shows and zero calls happen while the server switch is off (undoAttemptId absent) or returns undo_disabled
// - "Undo this" shows when server answers canUndo: true; double-press sends only one create_review_undo and opens the brand-new undo Review
// - Server's own reason sentence shows when server answers canUndo: false
// - Server refusal on create_review_undo displays cleanly; late responses after reset() are ignored.
// Fictional businesses only.
import assert from "node:assert/strict";
import test from "node:test";
import { freshPlugin, settle } from "./fakes.mjs";
import { drawn } from "./drawn.mjs";

const {
  APP_ONLY_TOOLS,
  appOnly,
  decides,
  reviewData,
  reviewScreens,
  buzzUi,
} = await freshPlugin();

const BUSINESS = "business-crumb";
const answer = (data) => ({ structuredContent: { data }, content: [{ type: "text", text: JSON.stringify({ data }) }] });
const errorAnswer = (code, message) => ({
  isError: true,
  structuredContent: { error: { code, message } },
  content: [{ type: "text", text: JSON.stringify({ error: { code, message } }) }],
});

function makeDecidedReview(undoAttemptId) {
  const review = {
    kind: "black4_review",
    businessId: BUSINESS,
    businessName: "Crumb & Hearth",
    assetId: "rv_prod1",
    title: "Update product title",
    version: 1,
    decideIn: "card",
    items: [{
      key: "item1",
      version: 1,
      title: "Update product title",
      workType: "storefront_content",
      decidable: false,
      status: "decided",
      decision: {
        verdict: "approved",
        reviewer: "Sam Rivera",
        decidedAt: "2027-01-01T00:00:00.000Z",
        executionStatus: "completed",
        releaseOutcome: "went_live",
        changeState: "done",
        resultText: "Shopify confirmed this change.",
        ...(undoAttemptId ? { undoAttemptId } : {}),
      },
    }],
  };
  return { review, item: review.items[0] };
}

function drawDecide(store, props) {
  return drawn((React) => {
    const { Decide } = reviewScreens(React, store, { ui: buzzUi(React), use: () => ({ status: "connected" }) });
    return (p) => React.createElement(Decide, { compose: null, setCompose: () => {}, onReload: () => {}, ...p });
  }, props);
}

test("check_review_undo and create_review_undo are app-only and blocked from agents", () => {
  for (const name of ["check_review_undo", "create_review_undo"]) {
    assert.ok(APP_ONLY_TOOLS.includes(name), `${name} in APP_ONLY_TOOLS`);
    assert.equal(appOnly({ name }), true, `${name} marked appOnly`);
    assert.equal(decides(name, {}), true, `${name} blocked directly`);
    assert.equal(decides("call_tool", { name, arguments: { businessId: BUSINESS, attemptId: "att_1" } }), true, `${name} blocked via call_tool`);
  }
});

test("Decide bar shows nothing and makes zero undo calls while the server switch is off", async () => {
  const called = [];
  const store = reviewData(async (name, args) => { called.push({ name, args }); return answer({}); });
  const { review, item } = makeDecidedReview(undefined);
  const view = drawDecide(store, { review, item });
  const text = await view.text();

  assert.equal(called.length, 0, "no check_review_undo call when undoAttemptId is absent");
  assert.doesNotMatch(text, /Undo this/);
  store.dispose();
});

test("Decide bar stays quiet when server returns code: undo_disabled", async () => {
  const called = [];
  const store = reviewData(async (name, args) => {
    called.push({ name, args });
    if (name === "check_review_undo") return answer({ canUndo: false, code: "undo_disabled", reason: "Undo isn't turned on yet." });
    return answer({});
  });
  const { review, item } = makeDecidedReview("att_disabled");
  const view = drawDecide(store, { review, item });
  const text = await view.text();

  assert.deepEqual(called, [{ name: "check_review_undo", args: { businessId: BUSINESS, attemptId: "att_disabled" } }]);
  assert.doesNotMatch(text, /Undo this/);
  assert.doesNotMatch(text, /Undo isn't turned on yet/);
  store.dispose();
});

test("Decide bar shows 'Undo this', guards double-presses, creates one undo Review, and opens it", async () => {
  const called = [];
  let releaseCreate;
  const store = reviewData(async (name, args) => {
    called.push({ name, args });
    if (name === "check_review_undo") {
      return answer({ canUndo: true, attemptId: args.attemptId, decisionId: "dec_1", actionId: "shopify:update_product", summary: "Put title back to what was there before." });
    }
    if (name === "create_review_undo") {
      await new Promise((resolve) => { releaseCreate = resolve; });
      return answer({ assetId: "rv_undo_new", version: 1, itemKey: "undo", revertsAttemptId: args.attemptId, actionId: "shopify:update_product", summary: "Put title back to what was there before.", reviewUrl: "https://app.black4.ai/r/rv_undo_new?v=1&item=undo" });
    }
    if (name === "review_queue") {
      return answer({ kind: "black4_review_queue", total: 1, listed: 1, truncated: false, reviews: [] });
    }
    return answer({});
  });
  const { review, item } = makeDecidedReview("att_ready");
  const opened = [];
  const view = drawDecide(store, { review, item, onOpenReview: (target) => opened.push(target) });
  const text = await view.text();
  assert.match(text, /Undo this/, "Undo this button renders when canUndo is true");

  // Double-press while create_review_undo is in flight sends only ONE request.
  const words = (node) => node?.text ?? (Array.isArray(node) ? node.map(words).join("") : node && typeof node === "object" ? words(node.props?.children) : node == null || typeof node === "boolean" ? "" : String(node));
  const nodes = await view.settle();
  const undoBtn = nodes.find((n) => n.type === "button" && words(n) === "Undo this");
  assert.ok(undoBtn, "Undo this button node exists");
  const p1 = undoBtn.props.onClick({ stopPropagation() {} });
  const p2 = undoBtn.props.onClick({ stopPropagation() {} });
  await settle();
  assert.equal(called.filter((c) => c.name === "create_review_undo").length, 1, "double-press sends only one create_review_undo");
  const midNodes = await view.settle();
  const disabledBtn = midNodes.find((n) => n.type === "button" && n.props?.disabled === true);
  assert.ok(disabledBtn, "Undo this disables while creating");

  releaseCreate();
  await Promise.all([p1, p2]);
  await settle();
  assert.deepEqual(opened, [{ businessId: BUSINESS, assetId: "rv_undo_new", itemKey: "undo" }], "opens the brand-new undo Review for approval");
  assert.equal(called.filter((c) => c.name === "review_queue").length, 1, "refreshes the waiting queue");
  store.dispose();
});

test("Decide bar shows the server's exact reason sentence when canUndo is false", async () => {
  const reason = "Somebody has changed it since.";
  const store = reviewData(async (name) => {
    if (name === "check_review_undo") return answer({ canUndo: false, code: "live_state_changed", reason, changedFields: ["title"] });
    return answer({});
  });
  const { review, item } = makeDecidedReview("att_changed");
  const view = drawDecide(store, { review, item });
  const text = await view.text();

  assert.doesNotMatch(text, /Undo this/);
  assert.ok(text.includes(reason), `renders server's exact reason sentence (got: ${text})`);
  store.dispose();
});

test("create_review_undo refusal displays cleanly and late check answers after reset() are ignored", async () => {
  let releaseLate;
  const store = reviewData(async (name, args) => {
    if (name === "check_review_undo" && args.attemptId === "att_race") {
      return answer({ canUndo: true, attemptId: args.attemptId, summary: "Put title back." });
    }
    if (name === "create_review_undo") {
      return errorAnswer("already_undone", "An undo for this change is already open.");
    }
    if (name === "check_review_undo" && args.attemptId === "att_late") {
      await new Promise((resolve) => { releaseLate = resolve; });
      return answer({ canUndo: true, attemptId: args.attemptId, summary: "Stale answer" });
    }
    return answer({});
  });

  const { review, item } = makeDecidedReview("att_race");
  const view = drawDecide(store, { review, item });
  await view.text();
  await view.click("Undo this");
  const afterRefusal = await view.text();
  assert.ok(afterRefusal.includes("An undo for this change is already open."), `shows server refusal (got: ${afterRefusal})`);
  assert.doesNotMatch(afterRefusal, /Undo this/);

  const latePromise = store.checkUndo(BUSINESS, "att_late");
  store.reset();
  releaseLate();
  await latePromise;
  assert.equal(store.undoStatus(BUSINESS, "att_late"), null, "late check after reset() is ignored");
  store.dispose();
});
