// Fictional event history. Keep each change tied to its own revision and job run.
export const changes = [
  { id: "spring-3", customer: "Fern & Finch", title: "Published the spring collection", tool: "Shopify",
    field: "Collection page", before: "Hidden", after: "Visible", time: "11:42 AM",
    request: { person: "Iris Vale", words: "Open the spring shop once all 24 photos are in.", time: "9:10 AM" },
    version: 3, approval: { version: 3, person: "Noel Pike", time: "11:39 AM" },
    job: "Launch the spring collection", agent: "Pip", run: 4, receipt: "Shopify confirmed 24 visible products." },
  { id: "stock-2", customer: "Kite Loom", title: "Paused the linen tote ad", tool: "Meta Ads",
    field: "Delivery", before: "Active", after: "Paused", time: "11:18 AM",
    request: { person: "Leo Bay", words: "Pause delivery while the linen tote is out of stock.", time: "11:02 AM" },
    version: 2, approval: { version: 2, person: "Mina Reed", time: "11:16 AM" },
    job: "Check stock levels", agent: "Wren", run: 26, receipt: "Meta Ads confirmed delivery stopped." },
  { id: "draft-1", customer: "Copper Hollow", title: "Saved a gift guide draft", tool: "WordPress",
    field: "Gift guide", before: "No draft", after: "Draft saved", time: "10:50 AM",
    request: { person: "Noel Pike", words: "Suggest five gifts under $50.", time: "10:31 AM" },
    version: 1, approval: { version: 1, exempt: true }, job: "Draft a gift guide", agent: "Scout", run: 1,
    receipt: "WordPress confirmed a private draft." },
  { id: "spring-2", customer: "Fern & Finch", title: "Updated the spring collection", tool: "Shopify",
    field: "Product photos", before: "22 photos", after: "24 photos", time: "10:21 AM",
    request: { person: "Iris Vale", words: "Add the final two photos.", time: "10:00 AM" },
    version: 2, approval: { version: 2, person: "Ari Moss", time: "10:18 AM" },
    job: "Launch the spring collection", agent: "Pip", run: 3, receipt: "Shopify confirmed 24 photos." },
  { id: "returns-2", customer: "Bright Thimble", title: "Requested a returns page update", tool: "Webflow",
    field: "Return window", before: "14 days", after: "30 days", time: "9:28 AM",
    version: 2, request: null, approval: { version: 1, person: "Iris Vale", time: "9:15 AM" } },
];

export function changeFacts(event) {
  const decision = event.approval;
  const matches = event.version != null && decision?.version === event.version;
  const approved = matches && decision.exempt === true ? "Not required for this draft"
    : matches && decision.person
      ? decision.person + " · " + decision.time + " · Version " + event.version
      : "No approval recorded for this version";
  return [
    { label: "Asked by", value: event.request?.person || "Not recorded", note: event.request?.time, quote: event.request?.words },
    { label: "Approved by", value: approved },
    { label: "Job", value: event.job || "No linked job", note: event.run && "Run " + event.run },
    { label: "Agent", value: event.agent || "Not recorded" },
  ];
}

export function changeScreen(React, ui) {
  const h = React.createElement;
  return function Changes() {
    const [selected, select] = React.useState(null);
    const [showing, show] = React.useState(false);
    const item = changes.find(event => event.id === selected) || changes[0];
    const place = React.useRef({ top: 0 });
    const heading = React.useRef(null);
    const list = h(ui.ListGroup, { label: "January 4, 2027 · Pacific time" },
      ...changes.map(event => h(ui.SelectRow, {
        key: event.id, title: event.title, subtitle: event.customer + " · " + event.tool,
        meta: event.time, selected: item === event, onOpen: () => { select(event.id); show(true); },
        status: !event.receipt && { label: "Unconfirmed", tone: "attention" },
      })));
    const detail = narrow => h(ui.PanelBody, { narrow: true, key: item.id },
      narrow && h(ui.Actions, null, h(ui.BackButton, { label: "Changes", autoFocus: true, onClick: () => {
        show(false);
        requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
      } })),
      h(ui.StatusHeader, { title: item.title, detail: [item.customer, item.tool, item.time].join(" · "),
        status: h(ui.SignalPill, { tone: item.receipt ? "good" : "attention" }, item.receipt ? "Confirmed" : "Unconfirmed") }),
      h(ui.FactList, { label: "Change history", items: changeFacts(item) }),
      h(ui.Section, { title: "Version " + item.version },
        h(ui.ChangeTable, { now: "Before", after: item.receipt ? "After" : "Proposed",
          rows: [{ label: item.field, changed: true, before: item.before, after: item.after }] }),
        ui.Line(item.receipt || "No receipt. The outcome is unknown.")));
    const header = h(ui.PanelHeader, { glyph: "route",
      title: React.cloneElement(ui.Strong("Changes"), { ref: heading, tabIndex: -1 }), meta: ui.Caption("Fixture preview") });
    return h(ui.Page, { label: "Changes", header, fill: true },
      h(ui.Split, { label: "Change list", list, detail, showing, place: place.current }));
  };
}
