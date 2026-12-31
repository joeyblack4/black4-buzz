// Made-up history, jobs and Review snapshots. No conversation text in history.
const spring = { id: "launch", title: "Launch the spring collection", owner: "Iris Vale",
  goal: "Get all 24 products ready and open the collection.", status: "Done", schedule: "Once" };
const stock = { id: "stock", title: "Check stock levels", owner: "Leo Bay",
  goal: "Keep ads off while products are sold out.", status: "On", schedule: "Every hour" };

export const historyFixture = [
  { id: "spring-3", business: "fern", customer: "Fern & Finch", title: "Published the spring collection", tool: "Shopify",
    field: "Collection page", before: "Hidden", after: "Visible", time: "11:42 AM", askedBy: "Iris Vale",
    item: "spring", version: 3, state: "done", reviewId: "launch-24",
    decision: { reviewId: "launch-24", title: "Open the spring shop", item: "spring", version: 3,
      answer: "yes", person: "Noel Pike", time: "11:39 AM" },
    job: spring, agent: "Pip", run: 4, receipt: "Shopify confirmed 24 visible products." },
  { id: "stock-2", business: "kite", customer: "Kite Loom", title: "Paused the linen tote ad", tool: "Meta Ads",
    field: "Delivery", before: "Active", after: "Paused", time: "11:18 AM", askedBy: "Leo Bay",
    item: "tote", version: 2, state: "done", reviewId: "pause-tote",
    decision: { reviewId: "pause-tote", title: "Pause the linen tote ad", item: "tote", version: 2,
      answer: "yes", person: "Mina Reed", time: "11:16 AM" },
    job: stock, agent: "Wren", run: 26, receipt: "Meta Ads confirmed delivery stopped." },
  { id: "draft-1", business: "copper", customer: "Copper Hollow", title: "Saved a gift guide draft", tool: "WordPress",
    field: "Gift guide", before: "No draft", after: "Draft saved", time: "10:50 AM", askedBy: "Noel Pike",
    item: "guide", version: 1, state: "done",
    exception: { item: "guide", version: 1, reason: "Not required for this draft" },
    job: { id: "gifts", title: "Draft a gift guide", owner: "Noel Pike", goal: "Suggest five gifts under $50.",
      schedule: "When asked", status: "On" }, agent: "Scout", run: 1, receipt: "WordPress confirmed a private draft." },
  { id: "spring-2", business: "fern", customer: "Fern & Finch", title: "Updated the spring collection", tool: "Shopify",
    field: "Product photos", before: "22 photos", after: "24 photos", time: "10:21 AM", askedBy: "Iris Vale",
    item: "spring", version: 2, state: "done", reviewId: "launch-24",
    decision: { reviewId: "launch-24", title: "Open the spring shop", item: "spring", version: 2,
      answer: "yes", person: "Ari Moss", time: "10:18 AM" },
    job: spring, agent: "Pip", run: 3, receipt: "Shopify confirmed 24 photos." },
  { id: "returns-2", business: "bright", customer: "Bright Thimble", title: "Requested a returns page update", tool: "Webflow",
    field: "Return window", before: "14 days", after: "30 days", time: "9:28 AM", askedBy: "June Bell",
    item: "returns", version: 2, state: "waiting", reviewId: "return-window",
    decision: { reviewId: "return-window", title: "Change the return window", item: "returns", version: 1,
      answer: "yes", person: "Iris Vale", time: "9:15 AM" }, agent: "Scout" },
  { id: "mail-1", business: "fern", customer: "Fern & Finch", title: "Spring launch email", tool: "Mailchimp",
    field: "Audience", before: "Unsent", after: "420 subscribers", time: "9:02 AM", askedBy: "Iris Vale",
    item: "email", version: 1, state: "unsure", reviewId: "newsletter",
    decision: { reviewId: "newsletter", title: "Send the spring newsletter", item: "email", version: 1,
      answer: "yes", person: "Ari Moss", time: "9:01 AM" },
    job: { id: "mail", title: "Send the newsletter", owner: "Iris Vale", goal: "Email the spring preview to subscribers.",
      schedule: "Once", status: "Check what happened" }, agent: "Pip", run: 1 },
  { id: "banner-1", business: "copper", customer: "Copper Hollow", title: "Replace the homepage banner", tool: "WordPress",
    field: "Banner", before: "Winter", after: "Spring", time: "8:58 AM", askedBy: "Noel Pike",
    item: "banner", version: 1, state: "failed", reviewId: "refresh",
    decision: { reviewId: "refresh", title: "Replace the winter banner", item: "banner", version: 1,
      answer: "yes", person: "June Bell", time: "8:54 AM" }, agent: "Scout",
    receipt: "WordPress rejected the image because it was too large. The winter banner is still live." },
  { id: "mug-1", business: "kite", customer: "Kite Loom", title: "Published the mug stock count", tool: "Shopify",
    field: "Available mugs", before: "9", after: "6", time: "8:45 AM", askedBy: "Leo Bay",
    item: "mugs", version: 1, state: "done", job: { id: "inventory", title: "Sync inventory", owner: "Leo Bay",
      goal: "Publish the warehouse count to the store.", schedule: "Every hour", status: "On" },
    agent: "Wren", run: 22, exception: { item: "mugs", version: 1, reason: "This job can publish stock counts on its own." },
    receipt: "Shopify confirmed six mugs available." },
  { id: "video-1", business: "bright", customer: "Bright Thimble", title: "Upload the sewing lesson", tool: "YouTube",
    field: "Video", before: "Not uploaded", after: "Private video", time: "8:33 AM", askedBy: "June Bell",
    item: "lesson", version: 1, state: "doing", agent: "Scout",
    exception: { item: "lesson", version: 1, reason: "No approval needed for a private upload." } },
];

// Only a local conversation the viewer can open supplies a quote.
export function localConversation(business, activity) {
  if (business === "fern" && activity === "spring-3") {
    return { canOpen: true, words: "Open the spring shop once all 24 photos are in." };
  }
}
