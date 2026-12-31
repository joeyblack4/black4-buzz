// Provisional wire vocabulary lives here only. One row per business/job,
// independent of how many conversations refer to it.
export function readJobs({ records }) {
  const seen = new Set();
  return records.flatMap(row => {
    const key = JSON.stringify([row.business_id, row.job_id]);
    if (seen.has(key)) return [];
    seen.add(key);
    const agent = row.assigned_agent || null;
    const cadence = { schedule: "Repeats", request: "When asked", once: "One time" }[row.start_kind];
    const state = row.finished ? "Completed" : !row.enabled ? "Off" : !agent ? "Needs an agent"
      : row.hold_reason ? "Waiting" : row.start_kind === "once" ? "In progress" : cadence;
    const timing = row.finished ? ["Finished", row.finished] : !row.enabled ? ["Start", "Off"]
      : !agent ? ["Waiting for", "An agent"] : row.hold_reason ? ["Waiting for", row.hold_reason]
      : row.start_kind === "request" ? ["Waiting for", "Someone to ask"]
      : row.start_kind === "once" ? ["Finish", "When all parts are done"]
      : ["Next run", row.due_text || "Schedule unavailable"];
    return [{ key, title: row.name, customer: row.business_name, owner: row.owner_name,
      goal: row.objective, output: row.last_result || "No output yet", agent,
      approver: row.approval_label || "Unknown", cadence, state, timing,
      parts: (row.steps || []).map(([title, status]) => ({ title, status })) }];
  });
}

export function sampleJobs(customers, templates, owners, agents) {
  return readJobs({ records: customers.flatMap((customer, c) => templates.map(
    ([name, goal, output, kind, options = {}], i) => ({
      business_id: c, business_name: customer, job_id: i, name, objective: goal,
      owner_name: owners[(i + c) % owners.length],
      assigned_agent: options.unassigned ? null : agents[(i + c) % agents.length],
      approval_label: [owners[(c + 1) % owners.length], "Anyone", "Merchandising team"][i % 3],
      start_kind: kind, enabled: !options.off, finished: options.done,
      hold_reason: options.wait, due_text: options.due, steps: options.parts,
      last_result: output, channels: options.channels || [],
    })) ) });
}
