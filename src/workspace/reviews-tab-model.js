// ---- Black 4 Reviews Panel Tab: pure helpers & formatting -------------------
// Zero React, zero network, zero DOM. Tested directly against plugins/black4/plugin.js.

/** An age in whole words, the same ones Goals and Jobs use (workAgo). */
function reviewsTabFormatAge(iso) {
  const said = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const sec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (sec < 60) return "just now";
  const min = Math.floor(sec / 60);
  if (min < 60) return said(min, "minute");
  const hr = Math.floor(min / 60);
  if (hr < 24) return said(hr, "hour");
  const day = Math.floor(hr / 24);
  if (day < 30) return said(day, "day");
  // Past a month, a date as people say it: "Sep 10", and the year only when it isn't this one.
  const at = new Date(ms);
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(at.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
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
