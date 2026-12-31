export function matchingChanges(changes, { customer, query }) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return changes.filter(row => {
    if (customer && customer !== row.customerId) return false;
    const text = [row.title, row.customer, row.tool, row.status.label, row.requester, row.agent,
      row.job?.name, row.run, row.review?.title, row.review?.person, row.approval, row.change.label, row.revision].join(" ").toLowerCase();
    return words.every(word => text.includes(word));
  });
}

export function changeScreen(React, ui, changes) {
  const h = React.createElement;
  const empty = { customer: "", query: "" };
  const customers = [...new Map(changes.map(row => [row.customerId, row.customer]))]
    .map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));
  const many = customers.length > 1;

  function Detail({ row, back, page, setPage }) {
    const focus = React.useRef(null);
    const { job, review, status } = row;
    // FactList remounts on return. Focus the link that opened this destination.
    function link(label, value, destination, note) {
      return { label, value: h(ui.IconLabel, null, React.cloneElement(ui.Strong(value), { ref: node => {
        if (node && focus.current === destination) {
          focus.current = null;
          node.closest("button")?.focus();
        }
      } }), h(ui.Glyph, { name: "arrowRight", size: 14 })), note, onOpen: () => setPage(destination) };
    }
    const compare = after => h(ui.Section, { title: row.revision || "Change" },
      h(ui.ChangeTable, { now: "Before", after, rows: [row.change] }));
    const returnButton = h(ui.Actions, null, h(ui.BackButton, { label: "Change", autoFocus: true,
      onClick: () => { focus.current = page; setPage(null); } }));
    if (page === "job") return h(ui.PanelBody, { narrow: true, key: page }, returnButton,
      h(ui.StatusHeader, { title: job.name, detail: [row.customer, "Job", job.schedule].join(" · "),
        status: h(ui.SignalPill, { tone: job.status === "Done" ? "good" : job.status === "On" ? "off" : "attention" }, job.status) }),
      h(ui.Section, { title: "Goal" }, ui.Paragraph(job.goal)),
      h(ui.FactList, { label: "Job details", items: [
        { label: "Owner", value: job.owner }, { label: "Agent on run", value: row.agent },
        { label: row.run, value: row.title, note: row.time + " · " + status.label },
      ] }), ui.Line(row.outcome));
    if (page === "review") return h(ui.PanelBody, { narrow: true, key: page }, returnButton,
      h(ui.StatusHeader, { title: review.title, detail: [row.customer, "Review", row.tool].join(" · "),
        status: h(ui.SignalPill, { tone: review.tone }, review.label) }),
      h(ui.FactList, { label: "Review details", items: [
        { label: review.role, value: review.person, note: [review.time, row.revision].filter(Boolean).join(" · ") },
        { label: "Asked by", value: row.requester },
        job && { label: "Job", value: job.name, note: row.run },
      ] }), compare(review.approved ? "Approved" : "Proposed"), ui.Line(row.outcome));
    return h(ui.PanelBody, { narrow: true, key: "change" },
      back && h(ui.Actions, null, h(ui.BackButton, { label: "Changes", autoFocus: !focus.current, onClick: back })),
      h(ui.StatusHeader, { title: row.title, detail: [row.customer, row.tool, row.time].join(" · "),
        status: h(ui.SignalPill, { tone: status.tone }, status.label) }),
      ui.Line(row.outcome),
      h(ui.FactList, { label: "Change history", items: [
        { label: "Asked by", value: row.requester, quote: row.quote },
        review ? link(review.role, review.person, "review", ["Review", review.time, row.revision].filter(Boolean).join(" · "))
          : { label: "Approval", value: row.approval },
        job ? link("Job", job.name, "job", row.run) : { label: "Job", value: "No linked job" },
        { label: "Agent", value: row.agent },
      ] }), compare(row.column));
  }

  return function Changes() {
    const [filter, setFilter] = React.useState(empty);
    const [selected, select] = React.useState(null);
    const [page, setPage] = React.useState(null);
    const place = React.useMemo(() => ({ top: 0 }), [filter]);
    const search = React.useRef(null);
    const returnTo = React.useRef(null);
    const rows = matchingChanges(changes, filter);
    const current = rows.find(row => row.key === selected) || rows[0];
    function update(patch) {
      select(null);
      setPage(null);
      setFilter({ ...filter, ...patch });
    }
    function reset() {
      update(empty);
      search.current?.focus();
    }
    const filters = h(ui.Stack, { gap: 2 },
      h(ui.SearchField, { width: "100%", label: "Search changes", placeholder: "Search changes", inputRef: search,
        value: filter.query, onChange: query => update({ query }) }),
      h(ui.Actions, null,
        many && h(ui.Native, { label: "Customer", options: [{ id: "", label: "All customers" }, ...customers],
          value: filter.customer, onChange: customer => update({ customer }) }),
        (filter.customer || filter.query) && h(ui.Button, { size: "sm", variant: "ghost", onClick: reset }, "Reset")));
    const list = rows.length ? h(ui.ListGroup, { label: "January 4, 2027 · Pacific time", count: rows.length },
      ...rows.map(row => h(ui.SelectRow, {
        key: row.key, title: React.cloneElement(ui.Strong(row.title), { ref: node => {
          if (node && returnTo.current === row.key) {
            returnTo.current = null;
            node.closest("button")?.focus({ preventScroll: true });
          }
        } }), subtitle: many ? row.customer + " · " + row.tool : row.tool,
        meta: row.time, selected: row === current, onOpen: () => { setPage(null); select(row.key); },
        status: row.status.tone === "good" ? undefined : row.status,
      }))) : h(ui.EmptyState, { title: "No matching changes", description: "Try a different customer or search.",
        action: h(ui.Button, { onClick: reset }, "Clear filters") });
    const header = h(ui.PanelHeader, { glyph: "route", title: "Changes", meta: ui.Caption("Fixture preview") });
    return h(ui.Page, { label: "Changes", header, fill: true },
      h(ui.Split, { label: "Change list", listHeader: filters, list, showing: selected !== null, place,
        detail: narrow => current && h(Detail, { row: current, key: current.key, page,
          // The first row is implicit on wide screens. Keep it open if the panel narrows.
          setPage: destination => { select(current.key); setPage(destination); },
          back: narrow && (() => { returnTo.current = current.key; select(null); }) }) }));
  };
}
