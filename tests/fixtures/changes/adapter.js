// The proposed history response and local conversation lookup meet only here.
// Job and Review snapshots are scoped to the activity's business by the server.
function reviewFor(decision, reviewId, agent) {
  if (!reviewId || decision?.reviewId !== reviewId || !decision.person) return null;
  const details = { id: reviewId, title: decision.title, person: decision.person, time: decision.time };
  switch (decision.answer) {
    case "yes":
      return { ...details, label: "Approved", role: "Approved by", tone: "good", approved: true };
    case "no":
      return { ...details, label: "Rejected", role: "Rejected by", tone: "off", approved: false,
        outcome: "Nothing was sent. This decision is final. Trying again needs a new Review." };
    case "change this":
      return { ...details, label: "Changes asked", role: "Reviewer", tone: "moving", approved: false,
        outcome: decision.person + " asked for changes. Nothing was sent. " +
          (agent || "The agent") + " needs to prepare the next version." };
    default:
      return null;
  }
}

export function adaptChange(record, conversationFor = () => undefined) {
  const { business, id, item, version, decision, job, reviewId, state } = record;
  const revision = version == null || version === "" ? null : "Version " + version;
  const matches = source => item && revision && source?.item === item && source.version === version;
  const review = matches(decision) ? reviewFor(decision, reviewId, record.agent) : null;
  const reason = matches(record.exception) && record.exception.reason;
  const conversation = business && id && record.askedBy && conversationFor(business, id);
  let waiting = ["Needs someone to say yes", revision ? revision + " was not sent." : "Nothing was sent."];
  if (review && !review.approved) waiting = [review.label, review.outcome, review.tone];
  else if (review || reason) waiting = ["Waiting", "Waiting to start. Nothing has been sent."];
  const [label, outcome, tone = "attention"] = {
    waiting,
    doing: ["In progress", "Work is under way. No result yet.", "moving"],
    done: ["Done", record.receipt || "Marked done.", "good"],
    failed: ["Failed", record.receipt || "The attempt failed.", "bad"],
    unsure: ["Check what happened", "We don't know if this went through. Check " + (record.tool || "the tool") + " before anyone sends it again."],
  }[state] || ["Status unavailable", "No result recorded."];
  return {
    key: JSON.stringify([business, id]), customerId: business, customer: record.customer,
    title: record.title, tool: record.tool, time: record.time, status: { label, tone }, outcome,
    requester: record.askedBy || "Not recorded", quote: conversation?.canOpen === true ? conversation.words : undefined,
    review, approval: review ? null : reason || "No approval recorded",
    job: job?.id ? { id: job.id, name: job.title, owner: job.owner, goal: job.goal,
      schedule: job.schedule, status: job.status } : null,
    run: record.run && "Run " + record.run, agent: record.agent || "Not recorded",
    revision, change: { label: record.field, before: record.before, after: record.after, changed: true },
    column: state === "done" ? "After" : state === "waiting" ? "Proposed" : "Target",
  };
}
