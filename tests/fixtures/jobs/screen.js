export function matchingJobs(jobs, { customer, owner, query }) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return jobs.filter(job => {
    if (customer && customer !== job.customer || owner && owner !== job.owner) return false;
    const text = [job.title, job.customer, job.owner, job.agent || "Needs an agent", job.cadence,
      job.state, ...job.parts.map(part => part.title)].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function jobsScreen(React, ui, jobs) {
  const h = React.createElement;
  const empty = { customer: "", owner: "", query: "" };
  const choices = (field, label) => [{ id: "", label },
    ...[...new Set(jobs.map(job => job[field]))].sort().map(id => ({ id, label: id }))];
  const customers = choices("customer", "All customers");
  const owners = choices("owner", "All owners");
  const pill = text => h(ui.SignalPill, {
    tone: ["Done", "Completed"].includes(text) ? "good" : ["Waiting", "Needs an agent"].includes(text)
      ? "attention" : text === "In progress" ? "moving" : "off",
  }, text);

  function Detail({ job, back }) {
    const [label, value] = job.timing;
    const done = job.parts.filter(part => part.status === "Done").length;
    return h(ui.PanelBody, { narrow: true },
      back && h(ui.Actions, null, h(ui.BackButton, { label: "Jobs", onClick: back, autoFocus: true })),
      h(ui.StatusHeader, { title: job.title, detail: job.customer + " · " + job.cadence,
        status: job.state !== job.cadence && pill(job.state) }),
      h(ui.Stack, { gap: 2 }, ui.Heading("Goal"), ui.Paragraph(job.goal)),
      h(ui.Stack, { gap: 2 }, ui.Heading("Latest output"), ui.Paragraph(job.output)),
      h(ui.FactList, { label: "Job details", items: [
        { label: "Owner", value: job.owner },
        { label: "Agent", value: job.agent || "Needs an agent" },
        { label: "Approver", value: job.approver },
        { label, value },
      ] }),
      job.parts.length > 0 && h(ui.Section, { title: "Parts", action: ui.Caption(done + " of " + job.parts.length + " done") },
        h(ui.Group, null, ...job.parts.map(part =>
          h(ui.Row, { key: part.title, title: part.title, trailing: pill(part.status) })))));
  }

  return function Jobs() {
    const [filter, setFilter] = React.useState(empty);
    const [opened, setOpened] = React.useState(null);
    const place = React.useMemo(() => ({ top: 0 }), [filter]);
    const search = React.useRef(null);
    const rows = matchingJobs(jobs, filter);
    const current = rows.find(row => row.key === opened) || rows[0];
    function update(patch) {
      setOpened(null);
      setFilter({ ...filter, ...patch });
    }
    function reset() {
      update(empty);
      search.current?.focus();
    }
    const header = h(ui.PanelHeader, { title: "Jobs", glyph: "decisions", meta: ui.Caption("Fixture preview") });
    const filters = h(ui.Stack, { gap: 2 },
      h(ui.SearchField, { width: "100%", label: "Search jobs", placeholder: "Search jobs", inputRef: search,
        value: filter.query, onChange: query => update({ query }) }),
      h(ui.Actions, null,
        h(ui.Native, { label: "Customer", options: customers, value: filter.customer, onChange: customer => update({ customer }) }),
        h(ui.Native, { label: "Owner", options: owners, value: filter.owner, onChange: owner => update({ owner }) }),
        Object.values(filter).some(Boolean) && h(ui.Button, { size: "sm", variant: "ghost", onClick: reset }, "Reset")));
    const list = rows.length ? h(ui.ListGroup, { label: rows.length + " of " + jobs.length + " jobs" },
      ...rows.map(job => h(ui.SelectRow, { key: job.key, title: job.title, meta: job.cadence,
        subtitle: job.customer + " · " + job.owner, selected: job === current,
        status: !job.agent ? { label: "Needs an agent", tone: "attention" }
          : job.state !== job.cadence ? { label: job.state, tone: job.state === "Waiting" ? "attention" : "off" } : null,
        onOpen: () => setOpened(job.key) })))
      : h(ui.EmptyState, { title: "No matching jobs", description: "Try a different customer, owner or search.",
        action: h(ui.Button, { onClick: reset }, "Clear filters") });
    return h(ui.Page, { label: "Jobs", header, fill: true },
      h(ui.Split, { label: "Job list", listHeader: filters, list, showing: opened !== null, place,
        detail: narrow => current && h(Detail, { key: current.key, job: current, back: narrow && (() => {
          setOpened(null);
          requestAnimationFrame(() => search.current?.focus({ preventScroll: true }));
        }) }) }));
  };
}
