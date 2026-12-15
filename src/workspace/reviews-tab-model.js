// ---- Black 4 Reviews Panel Tab: pure helpers & formatting -------------------
// Zero React, zero network, zero DOM. Tested directly against plugins/black4/plugin.js.

function reviewsTabFormatAge(iso) {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day}d ago`;
  return new Date(ms).toISOString().slice(0, 10);
}

function reviewsTabIsReport(review) {
  return review?.kind === "report";
}

/** Classify a review for the Reviews tab: waiting, approved-not-finished (in_motion), decided, report, or voided. */
function reviewsTabStatusOf(review) {
  if (!review || review.voided) return "voided";
  if (reviewsTabIsReport(review)) return "report";
  if (Number(review.pendingDecisions ?? 0) > 0) return "waiting";
  if (Number(review.pendingExecution ?? 0) > 0) return "in_motion";
  return "decided";
}

function reviewsTabProducerLine(producer) {
  if (!producer || typeof producer !== "object") return "";
  const parts = [];
  if (producer.agent) parts.push(producer.agent);
  if (producer.requestedBy) parts.push(`for ${producer.requestedBy}`);
  return parts.join(" · ");
}
