export function matchingJobs(jobs, { customer, owner, state, query }) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return jobs.filter(job => {
    if (job.nested && !customer && !owner && !state && !query.trim()) return false;
    if (customer && customer !== job.customer || owner && owner !== job.owner || state && state !== job.state) return false;
    const text = [job.title, job.customer, job.owner, job.agent, job.person, job.cadence, job.state].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function runHistory(job, run) {
  if (!run) return null;
  const single = job.runs.length === 1;
  const covered = run === job.runs.at(-1) && (run.report === job.output || run.report === job.full);
  return { label: (single ? "Last run" : "Recent runs") + " · " + run.label,
    single, report: covered ? null : run.report };
}

export function jobsScreen(React, ui, jobs) {
  const h = React.createElement;
  const empty = { customer: "", owner: "", state: "", query: "" };
  const choices = (field, label) => [{ id: "", label },
    ...[...new Set(jobs.map(job => job[field]).filter(Boolean))].sort().map(id => ({ id, label: id }))];
  const customers = choices("customer", "All customers");
  const many = customers.length > 2;
  const owners = choices("owner", "All owners");
  const states = choices("state", "All statuses");
  const mainCount = jobs.filter(job => !job.nested).length;
  const byKey = new Map(jobs.map(job => [job.key, job]));
  function status(job) {
    const label = job.state;
    const tone = ["Late", "Needs help", "Check what happened", "Needs an agent", "Waiting", "Ran out of time"].includes(label)
      ? "attention" : label === "Done" ? "good" : ["Under way", "Running", "Trying again"].includes(label) ? "moving" : "off";
    return { label, tone };
  }

  function Output({ job }) {
    const [expanded, expand] = React.useState(false);
    const [run, pick] = React.useState(job.runs.at(-1));
    const history = runHistory(job, run);
    return h(ui.Stack, { gap: 2 },
      ui.Heading("Latest output"), ui.Paragraph(job.output || "No output yet"),
      job.full && h(ui.Actions, null, h(ui.Button, { variant: "link", size: "text",
        "aria-expanded": expanded, onClick: () => expand(!expanded) }, expanded ? "Hide full output" : "View full output")),
      expanded && ui.Paragraph(job.full),
      history && (history.single ? ui.Caption(history.label)
        : h(ui.RunStrip, { items: job.runs, label: history.label,
          value: run.id, onChange: id => pick(job.runs.find(item => item.id === id)) })),
      history?.report && ui.Line(history.report));
  }

  function Detail({ job, back, parent, open }) {
    const done = job.parts.filter(part => part.ended).length;
    return h(ui.PanelBody, { narrow: true },
      (back || parent) && h(ui.Actions, null,
        back && h(ui.BackButton, { label: "Jobs", onClick: back, autoFocus: !parent }),
        parent && h(ui.BackButton, { label: parent.title, onClick: () => open(parent), autoFocus: true })),
      h(ui.StatusHeader, { title: job.title, detail: [many && job.customer, job.cadence].filter(Boolean).join(" · "),
        status: h(ui.SignalPill, { tone: status(job).tone }, job.state) }),
      job.goal && h(ui.Stack, { gap: 2 }, ui.Heading("Goal"), ui.Paragraph(job.goal)),
      h(Output, { job }),
      h(ui.FactList, { label: "Job details", items: [
        job.owner && { label: "Owner", value: job.owner },
        job.person ? { label: "Assigned to", value: job.person }
          : { label: "Agent", value: job.agent || (job.state === "Needs an agent" ? job.state : "None") },
        { label: "Approver", value: job.approver },
        job.missed && { label: "Missed", value: job.missed },
        job.timing && { label: job.timing[0], value: job.timing[1] },
      ] }),
      job.parts.length > 0 && h(ui.Section, { title: "Parts", action: ui.Caption(done + " of " + job.parts.length + " ended") },
        h(ui.ListGroup, null, ...job.parts.map(part => h(ui.SelectRow, { key: part.key, title: part.title,
          subtitle: part.agent || part.person, status: status(part), onOpen: () => open(part) })))));
  }

  return function Jobs() {
    const [filter, setFilter] = React.useState(empty);
    const [opened, setOpened] = React.useState(null);
    const [origin, setOrigin] = React.useState(null);
    const place = React.useMemo(() => ({ top: 0 }), [filter]);
    const search = React.useRef(null);
    const returnTo = React.useRef(null);
    const rows = matchingJobs(jobs, filter);
    const current = byKey.get(opened || origin) || rows[0];
    const highlighted = rows.includes(current) ? current.key
      : rows.some(job => job.key === current?.parentKey) ? current.parentKey : origin;
    const filtered = Object.values(filter).some(Boolean);
    function update(patch) {
      setOpened(null);
      setOrigin(null);
      setFilter({ ...filter, ...patch });
    }
    function reset() {
      update(empty);
      search.current?.focus();
    }
    function back() {
      returnTo.current = origin;
      setOpened(null);
    }
    function rowTitle(job) {
      // Split unmounts the list on narrow screens. Restore the original button
      // after it remounts, including when we drilled into one of its parts.
      return React.cloneElement(ui.Strong(job.title), { ref: node => {
        if (node && returnTo.current === job.key) {
          returnTo.current = null;
          node.closest("button")?.focus({ preventScroll: true });
        }
      } });
    }
    const header = h(ui.PanelHeader, { title: "Jobs", glyph: "clock", meta: ui.Caption("Fixture preview") });
    const filters = h(ui.Stack, { gap: 2 },
      h(ui.SearchField, { width: "100%", label: "Search jobs", placeholder: "Search jobs", inputRef: search,
        value: filter.query, onChange: query => update({ query }) }),
      h(ui.Actions, null,
        many && h(ui.Native, { label: "Customer", options: customers, value: filter.customer, onChange: customer => update({ customer }) }),
        h(ui.Native, { label: "Owner", options: owners, value: filter.owner, onChange: owner => update({ owner }) }),
        h(ui.Native, { label: "Status", options: states, value: filter.state, onChange: state => update({ state }) }),
        filtered && h(ui.Button, { size: "sm", variant: "ghost", onClick: reset }, "Reset")));
    const resultCount = rows.length === 1 ? "1 result" : rows.length + " results";
    const list = rows.length ? h(ui.ListGroup, { label: filtered ? resultCount : mainCount + " jobs" },
      ...rows.map(job => h(ui.SelectRow, { key: job.key, title: rowTitle(job), meta: job.cadence,
        subtitle: [many && job.customer, job.owner, job.parentTitle && "Part of " + job.parentTitle].filter(Boolean).join(" · "),
        selected: job.key === highlighted, status: job.state === "On" ? undefined : status(job),
        onOpen: () => { setOrigin(job.key); setOpened(job.key); } })))
      : h(ui.EmptyState, { title: "No matching jobs", description: "Try a different customer, owner or search.",
        action: h(ui.Button, { onClick: reset }, "Clear filters") });
    return h(ui.Page, { label: "Jobs", header, fill: true },
      h(ui.Split, { label: "Job list", listHeader: filters, list, showing: opened !== null, place,
        detail: narrow => current && h(Detail, { key: current.key, job: current, back: narrow && back,
          parent: current.nested && byKey.get(current.parentKey), open: job => { setOrigin(origin || current.key); setOpened(job.key); } }) }));
  };
}
