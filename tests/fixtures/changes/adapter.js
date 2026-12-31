// The proposed history response and local conversation lookup meet only here.
// Job and Review snapshots are scoped to the activity's business by the server.
export function adaptChange(record, conversationFor = () => undefined) {
  const { business, id, item, version, decision, job, reviewId, state } = record;
  const matches = source => item && version != null && source?.item === item && source.version === version;
  const review = matches(decision) && reviewId && decision.reviewId === reviewId &&
    decision.answer === "yes" && decision.person ? {
      id: reviewId, title: decision.title, approver: decision.person, time: decision.time,
    } : null;
  const reason = matches(record.exception) && record.exception.reason;
  const conversation = business && id && record.askedBy && conversationFor(business, id);
  const waiting = review || reason ? ["Waiting", "Waiting to start. Nothing has been sent."]
    : ["Needs someone to say yes", "Version " + version + " was not sent."];
  const [label, outcome, tone = "attention"] = {
    waiting,
    doing: ["In progress", "Work is under way. No result yet.", "moving"],
    done: ["Done", record.receipt || "Marked done.", "good"],
    failed: ["Failed", record.receipt || "The attempt failed.", "bad"],
    unsure: ["Check what happened", "The request went out but no answer came back. Check " + record.tool + " to see whether it succeeded. Do not resend."],
  }[state] || ["Status unavailable", "No result recorded."];
  return {
    key: JSON.stringify([business, id]), customerId: business, customer: record.customer,
    title: record.title, tool: record.tool, time: record.time, status: { label, tone }, outcome,
    requester: record.askedBy || "Not recorded", quote: conversation?.canOpen === true ? conversation.words : undefined,
    review, approval: review?.approver || reason || "No approval recorded",
    job: job?.id ? { id: job.id, name: job.title, owner: job.owner, goal: job.goal,
      schedule: job.schedule, status: job.status } : null,
    run: record.run && "Run " + record.run, agent: record.agent || "Not recorded",
    revision: "Version " + version, change: { label: record.field, before: record.before, after: record.after, changed: true },
    column: state === "done" ? "After" : state === "waiting" ? "Proposed" : "Target",
  };
}
