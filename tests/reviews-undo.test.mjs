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

function drawReviewItem(store, props) {
  return drawn((React) => {
    const { ReviewItem } = reviewScreens(React, store, {
      ui: buzzUi(React),
      use: () => ({ status: "connected", account: { email: "sam@crumb.example" } }),
    });
    return (p) => React.createElement(ReviewItem, p);
  }, props);
}

const openAnswer = (data, meta = {}) => ({
  structuredContent: { data },
  _meta: { "ai.black4/review-card": meta },
  content: [{ type: "text", text: JSON.stringify({ data }) }],
});

for (const embedded of [false, true]) {
  const mode = embedded ? "embedded" : "standalone";

  test(`ReviewItem (${mode}): local approve then reopen after completion refreshes receipt and checks undo`, async () => {
    let clock = 1_000_000;
    let completed = false;
    const called = [];
    const store = reviewData(async (name, args) => {
      called.push({ name, args });
      if (name === "open_review") {
        return openAnswer({
          kind: "black4_review",
          businessId: BUSINESS,
          businessName: "Crumb & Hearth",
          assetId: "rv_local_approve",
          title: "Update product title",
          version: 1,
          decideIn: "card",
          items: [{
            key: "item1",
            version: 1,
            title: "Update product title",
            workType: "storefront_content",
            decidable: !completed,
            status: completed ? "decided" : "pending",
            decision: completed ? {
              verdict: "approved",
              reviewer: "Sam Rivera",
              decidedAt: "2027-01-01T00:00:00.000Z",
              executionStatus: "completed",
              releaseOutcome: "went_live",
              changeState: "done",
              resultText: "Shopify confirmed this change.",
              undoAttemptId: "att_after_approve",
            } : null,
          }],
        }, completed ? {} : { decisionTokens: { item1: { token: "tok_1", version: 1, expiresAt: "2027-01-01T01:00:00.000Z" } } });
      }
      if (name === "decide_review_item") {
        return answer({
          decision: {
            verdict: "approved",
            reviewer: "Sam Rivera",
            decidedAt: "2027-01-01T00:00:00.000Z",
            executionStatus: "pending",
            changeState: "waiting",
          },
        });
      }
      if (name === "check_review_undo") {
        return answer({ canUndo: true, attemptId: args.attemptId, decisionId: "dec_1", actionId: "shopify:update_product", summary: "Put title back." });
      }
      return answer({});
    }, { now: () => clock, undoMs: 1 });

    const entry = { businessId: BUSINESS, assetId: "rv_local_approve", itemKey: "item1" };
    const first = drawReviewItem(store, { entry, embedded });
    await first.text();
    await first.click("Approve");
    await new Promise((resolve) => setTimeout(resolve, 25));
    await settle();
    const pendingText = await first.text();
    assert.doesNotMatch(pendingText, /Undo this/, "no Undo this while still waiting to run");

    // Execution finishes on server; advance clock and reopen same version.
    completed = true;
    clock += 60 * 60 * 1000;
    const reopened = drawReviewItem(store, { entry, embedded });
    const reopenedText = await reopened.text();
    assert.doesNotMatch(reopenedText, /waiting to run/i, "stale local waiting receipt is replaced by server done decision");
    assert.match(reopenedText, /Shopify confirmed this change\./);
    assert.match(reopenedText, /Undo this/);
    assert.equal(called.filter((c) => c.name === "check_review_undo" && c.args.attemptId === "att_after_approve").length, 1);
    store.dispose();
  });

  test(`ReviewItem (${mode}): changing live value, advancing clock 1h, and reopening rechecks undo`, async () => {
    let clock = 2_000_000;
    let changedLive = false;
    const checks = [];
    const store = reviewData(async (name, args) => {
      if (name === "open_review") return openAnswer(makeDecidedReview("att_recheck").review);
      if (name === "check_review_undo") {
        checks.push(args);
        if (!changedLive) return answer({ canUndo: true, attemptId: args.attemptId, decisionId: "dec_1", actionId: "shopify:update_product", summary: "Put title back." });
        return answer({ canUndo: false, code: "live_state_changed", reason: "Somebody has changed it since.", changedFields: ["title"] });
      }
      return answer({});
    }, { now: () => clock });

    const entry = { businessId: BUSINESS, assetId: "rv_prod1", itemKey: "item1" };
    const first = drawReviewItem(store, { entry, embedded });
    assert.match(await first.text(), /Undo this/);
    assert.equal(checks.length, 1);

    changedLive = true;
    clock += 60 * 60 * 1000;
    const reopened = drawReviewItem(store, { entry, embedded });
    const text = await reopened.text();
    assert.equal(checks.length, 2, "reopening triggers a second live check_review_undo");
    assert.doesNotMatch(text, /Undo this/, "stale Undo this button is gone");
    assert.ok(text.includes("Somebody has changed it since."), `shows fresh server reason (got: ${text})`);
    store.dispose();
  });

  test(`ReviewItem (${mode}): switching from item A to B while undo creates does not navigate away, and A keeps Open undo review`, async () => {
    let releaseCreate;
    const opened = [];
    const twoItemReview = {
      kind: "black4_review",
      businessId: BUSINESS,
      businessName: "Crumb & Hearth",
      assetId: "rv_two",
      title: "Two updates",
      version: 1,
      decideIn: "card",
      items: [
        {
          key: "itemA",
          version: 1,
          title: "Item A",
          workType: "storefront_content",
          decidable: false,
          status: "decided",
          decision: { verdict: "approved", reviewer: "Sam Rivera", decidedAt: "2027-01-01T00:00:00.000Z", executionStatus: "completed", releaseOutcome: "went_live", changeState: "done", resultText: "Shopify confirmed A.", undoAttemptId: "att_A" },
        },
        {
          key: "itemB",
          version: 1,
          title: "Item B",
          workType: "storefront_content",
          decidable: false,
          status: "decided",
          decision: { verdict: "approved", reviewer: "Sam Rivera", decidedAt: "2027-01-01T00:00:00.000Z", executionStatus: "completed", releaseOutcome: "went_live", changeState: "done", resultText: "Shopify confirmed B.", undoAttemptId: "att_B" },
        },
      ],
    };
    const store = reviewData(async (name, args) => {
      if (name === "open_review") return openAnswer(twoItemReview);
      if (name === "check_review_undo") return answer({ canUndo: true, attemptId: args.attemptId, decisionId: `dec_${args.attemptId}`, actionId: "shopify:update_product", summary: "Put it back." });
      if (name === "create_review_undo") {
        await new Promise((resolve) => { releaseCreate = resolve; });
        return answer({ assetId: "rv_undo_A", version: 1, itemKey: "undo", revertsAttemptId: args.attemptId, actionId: "shopify:update_product", summary: "Put A back.", reviewUrl: "https://app.black4.ai/r/rv_undo_A?v=1&item=undo" });
      }
      if (name === "review_queue") return answer({ kind: "black4_review_queue", total: 1, listed: 1, truncated: false, reviews: [] });
      return answer({});
    });

    const entryA = { businessId: BUSINESS, assetId: "rv_two", itemKey: "itemA" };
    const entryB = { businessId: BUSINESS, assetId: "rv_two", itemKey: "itemB" };
    const onOpenReview = (target) => opened.push(target);
    let setCurrent;
    const view = drawn((React) => {
      const { ReviewItem } = reviewScreens(React, store, {
        ui: buzzUi(React),
        use: () => ({ status: "connected", account: { email: "sam@crumb.example" } }),
      });
      return () => {
        const [entry, setEntry] = React.useState(entryA);
        setCurrent = setEntry;
        return React.createElement(ReviewItem, { entry, embedded, onOpenReview });
      };
    }, {});
    assert.match(await view.text(), /Undo this/);

    const words = (node) => node?.text ?? (Array.isArray(node) ? node.map(words).join("") : node && typeof node === "object" ? words(node.props?.children) : node == null || typeof node === "boolean" ? "" : String(node));
    const nodes = await view.settle();
    const undoBtn = nodes.find((n) => n.type === "button" && words(n) === "Undo this");
    assert.ok(undoBtn, "Undo this button present on item A");
    const creating = undoBtn.props.onClick({ stopPropagation() {} });
    await settle();

    // Switch to item B before item A's undo creation completes.
    setCurrent(entryB);
    await view.text();
    releaseCreate();
    await creating;
    await settle();

    assert.deepEqual(opened, [], "must not navigate away from item B when item A's undo creation finishes");

    // Return to item A: the created undo Review stays reachable via Open undo review.
    setCurrent(entryA);
    const textA = await view.text();
    assert.match(textA, /Open undo review/, "item A keeps created undo Review reachable");
    await view.click("Open undo review");
    assert.deepEqual(opened, [{ businessId: BUSINESS, assetId: "rv_undo_A", itemKey: "undo" }]);
    store.dispose();
  });
}
