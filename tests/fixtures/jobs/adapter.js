// All provisional server fields live here. Keep the supplied status even when
// a schedule looks healthy. Missing staff only overrides an idle status.
export function readJobs({ records }) {
  const jobs = new Map();
  const identity = (row, id) => JSON.stringify([row.business_id, id]);
  for (const row of records) {
    const key = identity(row, row.job_id);
    if (jobs.has(key)) continue;
    const agent = row.assigned_agent || null;
    const person = row.start_kind === "once" && row.assigned_person || null;
    const ended = Boolean(row.finished) || ["Done", "Put away"].includes(row.status);
    const missing = !ended && !agent && !person && ["Not started", "Paused"].includes(row.status);
    const state = missing ? "Needs an agent" : row.status || "Unknown";
    const pastSchedule = state === "Schedule ended" || state === "Ran out of time";
    const timing = ended ? ["Ended", row.finished] : state === "Needs an agent" ? ["Waiting for", "An agent"]
      : row.hold_reason ? ["Waiting for", row.hold_reason]
      : pastSchedule ? null
      : row.due_text ? ["Next run", row.due_text]
      : row.start_kind === "request" ? ["Waiting for", "Someone to ask"] : null;
    jobs.set(key, { key, title: row.name, customer: row.business_name, owner: row.owner_name || "",
      goal: row.objective, output: row.last_result, full: row.result_text, agent, person, ended, missed: row.missed_time,
      approver: row.approval_label || "Unknown", state, timing: timing?.[1] ? timing : null,
      cadence: { schedule: "Repeats", request: "When asked", once: "One time" }[row.start_kind],
      runs: (row.recent_runs || []).map(([id, label, tone, report]) => ({ id, label, tone, report })),
      parentKey: row.part_of == null ? null : identity(row, row.part_of), nested: false, parts: [] });
  }
  for (const job of jobs.values()) {
    const parent = jobs.get(job.parentKey);
    if (parent && parent.parentKey === null) {
      job.nested = true;
      job.parentTitle = parent.title;
      parent.parts.push(job);
    }
  }
  return [...jobs.values()];
}

export function sampleJobs(customers, templates, owners, agents) {
  const records = [];
  customers.forEach((customer, c) => templates.forEach(([name, goal, output, kind, opt], i) => {
    const base = { business_id: c, business_name: customer, job_id: i, name, objective: goal,
      owner_name: opt.noOwner ? null : owners[(i + c) % owners.length],
      assigned_agent: opt.unassigned || opt.person ? null : agents[(i + c) % agents.length],
      assigned_person: opt.person, status: opt.status, start_kind: kind, finished: opt.done,
      approval_label: [owners[(c + 1) % owners.length], "Anyone", "Merchandising team"][i % 3],
      hold_reason: opt.wait, due_text: opt.due, missed_time: opt.missed, recent_runs: opt.runs, last_result: output,
      result_text: opt.full, channels: opt.channels || [] };
    records.push(base);
    for (const [index, part] of (opt.parts || []).entries()) {
      records.push({ business_id: c, business_name: customer, job_id: i + "/" + index, part_of: i,
        name: part.title, status: part.status, assigned_agent: part.agent, assigned_person: part.person,
        start_kind: "once", owner_name: part.owner, approval_label: base.approval_label,
        last_result: part.output, result_text: part.full, hold_reason: part.wait });
    }
  }));
  return readJobs({ records });
}
