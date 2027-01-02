// ---- Agent Activity: pure model (zero React, zero network) ------------------

const ACTIVITY_RANGES = Object.freeze([
  { value: "7d", label: "7 days", days: 7 },
  { value: "28d", label: "28 days", days: 28 },
  { value: "90d", label: "90 days", days: 90 },
]);

function activityRangeFrom(range, nowMs = Date.now()) {
  const days = ACTIVITY_RANGES.find((r) => r.value === range)?.days;
  if (!days) return null;
  const from = new Date(nowMs - days * 86_400_000);
  return Number.isFinite(from.getTime()) ? from.toISOString().slice(0, 10) : null;
}

function activityChangeStateLabel(state) {
  if (state === "waiting") return { label: "Waiting", tone: "moving" };
  if (state === "doing") return { label: "Running", tone: "moving" };
  if (state === "done") return { label: "Done", tone: "good" };
  if (state === "failed") return { label: "Failed", tone: "bad" };
  if (state === "unsure") return { label: "Unsure", tone: "attention" };
  return null;
}

const ACTIVITY_FILTER_GROUPS = Object.freeze([
  { value: "all", label: "All" },
  { value: "reviews", label: "Reviews" },
  { value: "published", label: "Went live" },
  { value: "context", label: "Context" },
  { value: "writes", label: "Writes" },
]);

function activityMatchesFilter(kind, filter = "all") {
  if (!filter || filter === "all") return true;
  if (filter === "reviews") return kind === "review_published" || kind === "review_decided";
  if (filter === "published") return kind === "change_published" || kind === "channel_action";
  if (filter === "context") return kind === "context_edited";
  if (filter === "writes") return kind === "agent_write";
  return true;
}

function activityFilterEvents(events, { filter = "all", query = "" } = {}) {
  const q = String(query ?? "").trim().toLowerCase();
  return (Array.isArray(events) ? events : []).filter((item) => {
    if (!item || !activityMatchesFilter(item.kind, filter)) return false;
    if (!q) return true;
    const hay = [item.subject, item.kindLabel, item.agent, item.model, item.harness, item.person, item.requestedBy, item.outcome]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

function activityTotals(data) {
  const rows = Array.isArray(data?.byAgent) ? data.byAgent : [];
  const totals = { published: 0, decided: 0, approved: 0, rejected: 0, changesRequested: 0, executed: 0, wentLive: 0, contextEdits: 0, agentWrites: 0 };
  for (const row of rows) {
    for (const key of Object.keys(totals)) totals[key] += Number(row?.[key] ?? 0) || 0;
  }
  const approvalRate = totals.decided > 0 ? Math.round((totals.approved / totals.decided) * 100) : null;
  return { ...totals, approvalRate };
}

function activityKindTone(kind) {
  if (kind === "change_published" || kind === "channel_action") return "good";
  if (kind === "review_published" || kind === "review_decided") return "blue";
  if (kind === "agent_write") return "amber";
  return undefined;
}

function activityWhen(iso) {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const diffMin = Math.round((Date.now() - ms) / 60_000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ${diffHr === 1 ? "hour" : "hours"} ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 14) return `${diffDay} ${diffDay === 1 ? "day" : "days"} ago`;
  try {
    return new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  } catch {
    return String(iso).slice(0, 10);
  }
}

function activityActorLine(item) {
  if (!item) return "";
  const parts = [];
  if (item.agent) parts.push(item.agent);
  else if (item.person) parts.push(item.person);
  if (item.model && item.model !== item.agent) parts.push(item.model);
  if (item.outcome) parts.push(item.outcome);
  return parts.join(" · ");
}
