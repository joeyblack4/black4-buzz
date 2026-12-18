// ---- Black 4 Data, Numbers: the orders, leads or customers a number is counted from ----
// Each record is the business's own row, as Black 4 reads it. Something the row doesn't say is left out, never zero.

const NUMBERS_RECORDS_LIMIT = 50;
const RECORD_MONEY = /(^|_)(sales|revenue|amount|discounts?|refunds?|price|cost|spend|value|total|budget)$/;

/** What this number is counted from and can be opened: things whose own table is known. */
export function numbersThings(metric, objects = []) {
  return (metric?.objects ?? []).map((key) => objects.find((object) => object.key === key)).filter((object) => object?.binding);
}

/** Whether Black 4 can pick out the very rows a number counts. A number built from others has no rows of its own. */
export const numbersCounts = (metric, key) => metric?.type === "simple" && metric.object === key;

const recordWords = (name) => numbersName({ label: String(name).replace(/^is_/, "") }).replace(/\bid\b/gi, "ID");
/** One value as a person reads it. "" when the row doesn't say. */
export function recordText(name, value, { type = "", currency = "" } = {}) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const text = String(value);
  if ((/DATE|TIME/.test(type) || /_(date|at)$/.test(name)) && /^\d{4}-\d\d-\d\d/.test(text)) return new Date(`${text.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
  const number = typeof value === "number" ? value : /NUMERIC|FLOAT|INT|DECIMAL/.test(type) && /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
  if (number === null || /(^|_)id$/.test(name)) return text;
  if (!RECORD_MONEY.test(name)) return number.toLocaleString("en-US", { maximumFractionDigits: 2 });
  const cents = Math.abs(number).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }), sign = number < 0 ? "-" : "";
  return /^[A-Za-z]{3}$/.test(currency) && currency.toUpperCase() !== "USD" ? `${sign}${cents} ${currency.toUpperCase()}` : `${sign}$${cents}`;
}

/** A row in a list: what it's called, what it was worth and when. An id is used only when there is no name. */
export function recordLine(row, object) {
  const fields = object?.fields ?? [], said = (name) => recordText(name, row?.[name], { type: fields.find((field) => field.name === name)?.type, currency: row?.currency });
  const key = object?.key_field && row?.[object.key_field] != null ? String(row[object.key_field]) : null;
  const called = ["name", "title", "email"].map(said).find(Boolean), money = ["net_revenue", "amount", "price", "spend", "gross_sales"].map(said).find(Boolean);
  const used = new Set(["name", "title", "email", "currency", "net_revenue", "amount", "price", "spend", "gross_sales", object?.key_field, object?.time_field]);
  const rest = fields.filter((field) => !used.has(field.name) && !/(^|_)id$/.test(field.name) && typeof row?.[field.name] === "string" && !/DATE|TIME|NUMERIC|DECIMAL|FLOAT|INT/.test(field.type ?? "") && !RECORD_MONEY.test(field.name)).map((field) => said(field.name)).filter(Boolean).slice(0, 3);
  const flags = fields.filter((field) => field.name.startsWith("is_") && row?.[field.name] === true).map((field) => recordWords(field.name));
  return { key, title: called || (key ? `${object.label} ${key}` : object?.label ?? "Record"), subtitle: [said(object?.time_field), ...rest, ...flags].filter(Boolean).join(" · "), meta: money ?? "" };
}

/** Everything one record says, in the order its kind lists it. Its currency is already in the amounts, and the id of something shown beside it would only repeat it. */
export function recordFacts(row, object, linked = []) {
  const fields = object?.fields ?? [], known = new Set(fields.map((field) => field.name));
  return [...fields, ...Object.keys(row ?? {}).filter((name) => !known.has(name)).map((name) => ({ name }))]
    .map((field) => ({ id: field.name, label: recordWords(field.name), text: recordText(field.name, row?.[field.name], { type: field.type, currency: row?.currency }) }))
    .filter((fact) => fact.text && fact.id !== "currency" && !(fact.id !== object?.key_field && /(^|_)id$/.test(fact.id) && linked.some((link) => link.direction === "to" && link.rows?.some((item) => String(item[fact.id] ?? "") === fact.text))));
}

function recordsScreens(React, store) {
  const h = React.createElement, ui = buzzUi(React);
  const thingOf = (state, key) => state.model.objects.find((object) => object.key === key);

  /** From a number to what it's counted from. */
  function Things({ state, metric, open }) {
    const things = numbersThings(metric, state.model.objects);
    return things.length ? h(ui.ListGroup, { label: "Counted from" }, ...things.map((object) => h(ui.SelectRow, { key: object.key, title: object.plural, subtitle: `See the ${object.plural.toLowerCase()} from this period`, onOpen: () => open({ number: metric.key, records: object.key }) }))) : null;
  }

  const row = (line, at, onOpen) => h(ui.SelectRow, { key: line.key ?? at, title: line.title, subtitle: line.subtitle, meta: line.meta, onOpen });

  function Records({ businessId, state, metric, object, open }) {
    const range = state.values.get(state.window)?.get(metric.key), window = range?.from && range?.to ? `${range.from}..${range.to}` : state.window, only = numbersCounts(metric, object.key) ? metric.key : undefined;
    React.useEffect(() => { void store.records(businessId, object.key, window, only); }, [businessId, object.key, window, only, state.model]);
    const held = store.recordsOf(businessId, object.key, window, only), things = object.plural.toLowerCase();
    if (!held || held.reading) return h(ui.Skeleton, { layout: "list" });
    if (held.problem) return h(ui.Failure, { message: held.problem, retry: () => void store.records(businessId, object.key, window, only, { force: true }) });
    const dated = object.binding.fields?.[object.time_field] ? numbersRange(range?.from, range?.to) : "", when = only ? numbersRange(range?.from, range?.to) : dated;
    const many = held.cut ? `The newest ${held.rows.length} ${things}` : toolsPlural(held.rows.length, object.label.toLowerCase(), things);
    return h(ui.Stack, { gap: 3 },
      held.rows.length ? ui.Caption(only ? `${many} counted in ${numbersName(metric)}${when ? `, ${when}` : ""}.`
        : `${many}${when ? ` by ${recordWords(object.time_field).toLowerCase()}, ${when}` : ", any date"}. ${numbersName(metric)} is worked out from other numbers, so it may not use every one.`) : null,
      held.rows.length ? h(ui.ListGroup, null, ...held.rows.map((item, at) => { const line = recordLine(item, object); return row(line, at, line.key ? () => open({ number: metric.key, records: object.key, record: line.key }) : undefined); }))
        : h(ui.EmptyState, { title: when ? `No ${things} in this period` : `No ${things} yet`, frame: "none" }));
  }

  function Record({ businessId, state, metric, object, recordKey, via, open }) {
    React.useEffect(() => { void store.record(businessId, object.key, recordKey); }, [businessId, object.key, recordKey, state.model]);
    const held = store.recordOf(businessId, object.key, recordKey);
    if (!held || held.reading) return h(ui.Skeleton, { layout: "list" });
    if (held.problem) return h(ui.Failure, { message: held.problem, retry: () => void store.record(businessId, object.key, recordKey, { force: true }) });
    if (!held.record) return h(ui.EmptyState, { title: `This ${object.label.toLowerCase()} isn't here any more`, frame: "none" });
    return h(ui.Stack, { gap: 4 },
      h(ui.Group, null, ...recordFacts(held.record, object, held.linked).map((fact) => h(ui.Row, { key: fact.id, title: fact.label, trailing: ui.Value(fact.text) }))),
      ...held.linked.filter((link) => link.rows?.length).map((link, at) => { const other = thingOf(state, link.object); return other ? h(ui.ListGroup, { key: at, label: link.rows.length === 1 && link.direction === "to" ? other.label : other.plural, count: link.direction === "to" ? undefined : link.rows.length },
        ...link.rows.map((item, n) => { const line = recordLine(item, other); return row(line, n, line.key ? () => open({ number: metric.key, records: other.key, record: line.key, via: [...via, { records: object.key, record: recordKey }] }) : undefined); })) : null; }));
  }

  /** `place.records` is the kind; `place.record` is one of them. */
  function RecordsView({ businessId, state, metric, place, open }) {
    const object = thingOf(state, place.records);
    if (!object?.binding) return h(ui.EmptyState, { title: "This isn't here any more", frame: "none" });
    return place.record ? h(Record, { key: place.record, businessId, state, metric, object, recordKey: place.record, via: place.via ?? [], open }) : h(Records, { businessId, state, metric, object, open });
  }
  /** A record is called what its row calls it once that's been read. */
  const titleOf = (businessId, state, place) => {
    const object = state.model && thingOf(state, place.records);
    if (!object || !place.record) return object?.plural ?? null;
    const read = store.recordOf(businessId, object.key, place.record)?.record;
    return read ? recordLine(read, object).title : object.label;
  };
  return { Things, RecordsView, titleOf };
}
