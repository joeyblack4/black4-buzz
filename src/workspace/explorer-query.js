// ---- Data Explorer: ask the warehouse a question of your own ----------------
// One read-only statement at a time; Black 4 refuses anything that isn't a read. What the answer doesn't say stays unknown.

const QUERY_ROWS = 200;

/** A first query over one table. Its name comes from the warehouse, so a name that isn't plain is quoted. */
export const explorerTableSql = (name) => `SELECT * FROM ${/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? name : `\`${String(name).replace(/`/g, "")}\``} LIMIT 50`;

/** One cell as text. null is "", which the table draws as a dash: an empty cell isn't a zero. */
export function explorerCell(value) {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** The rows as tab-separated text, which pastes into a spreadsheet as cells. Text that a spreadsheet would run as a formula stays text. */
export function explorerSheet({ columns = [], rows = [] } = {}) {
  const cell = (value) => {
    const text = explorerCell(value).replace(/[\t\r\n]+/g, " ");
    return /^[=+@-]/.test(text) && !/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(text) ? `'${text}` : text;
  };
  return [columns, ...rows.map((row) => columns.map((column) => row?.[column]))].map((line) => line.map(cell).join("\t")).join("\n");
}

/** The rows as RFC-4180 CSV text. Text that a spreadsheet would run as a formula stays text. */
export function explorerCsv({ columns = [], rows = [] } = {}) {
  const cell = (value) => {
    let text = explorerCell(value);
    if (/^[\t\r\n ]*[=+@-]/.test(text) && !/^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(text.trim())) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, "\"\"")}"` : text;
  };
  return [columns, ...rows.map((row) => columns.map((column) => row?.[column]))].map((line) => line.map(cell).join(",")).join("\n");
}

/** What the answer covers: how many rows, how many are here, where from, and how old the oldest part is. */
export function explorerSummary(result) {
  const shown = result.rows.length, all = Number.isFinite(result.row_count) ? result.row_count : shown, sets = Array.isArray(result.datasets) ? result.datasets : [];
  const ages = sets.map((set) => Date.parse(set.freshness_as_of ?? "")), oldest = ages.length && ages.every(Number.isFinite) ? Math.min(...ages) : null;
  const count = (n) => `${n.toLocaleString("en-US")} ${n === 1 ? "row" : "rows"}`;
  return [all > shown ? `The first ${shown.toLocaleString("en-US")} of ${count(all)}` : result.truncated ? `The first ${count(shown)}` : count(shown),
    sets.length ? `from ${numbersList([...new Set(sets.map((set) => set.view))], 3)}` : "",
    oldest === null ? (sets.length ? "age unknown" : "") : `data from ${activityWhen(new Date(oldest).toISOString())}`].filter(Boolean).join(" · ");
}

function explorerQueryStore(call, emit) {
  const held = new Map();
  const stateOf = (businessId) => {
    if (!held.has(businessId)) held.set(businessId, { sql: "", running: null, result: null, problem: null });
    return held.get(businessId);
  };
  const write = (businessId, sql) => { stateOf(businessId).sql = sql; emit(); };
  async function run(businessId) {
    const state = stateOf(businessId), sql = state.sql.trim();
    if (!sql || state.running) return;
    const mine = {}; state.running = mine; state.problem = null; emit();
    try {
      const answer = panelUnwrap(await call("query_warehouse", { businessId, sql, limit: QUERY_ROWS }))?.result;
      if (!Array.isArray(answer?.rows) || !Array.isArray(answer.columns)) throw new Error("Black 4 sent an answer this screen can't read.");
      state.result = { ...answer, asked: sql };
    } catch (error) {
      state.result = null;
      state.problem = dataProblem(error);
    } finally { state.running = null; emit(); }
  }
  return { stateOf, write, run };
}

function explorerQueryScreens(React, store) {
  const h = React.createElement, ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  const oneRow = (columns, row, at, onBack) => h(ui.Stack, { gap: 2 },
    h(ui.Actions, null, h(ui.BackButton, { label: "All rows", onClick: onBack })),
    h(ui.SectionTitle, { title: `Row ${at + 1}` }),
    h(ui.Group, null, ...columns.map((column) => h(ui.Row, { key: column, title: column, description: explorerCell(row[column]) || "No value" }))));
  const rowsTable = (label, columns, rows, onOpen) => h(ui.DataTable, { label, columns: columns.map((key) => ({ key, label: key, width: "10rem", render: (item) => explorerCell(item.row[key]) || "—" })),
    rows: rows.map((item, at) => ({ id: at, row: item })), onSelect: (item) => onOpen(item.id) });

  function Answer({ result, copyText }) {
    const [open, setOpen] = React.useState(null), [copied, setCopied] = React.useState(null), row = open === null ? null : result.rows[open];
    React.useEffect(() => { setOpen(null); setCopied(null); }, [result]);
    if (row) return oneRow(result.columns, row, open, () => setOpen(null));
    return h(ui.Stack, { gap: 3 },
      ui.Caption(explorerSummary(result)),
      ...(result.freshness_warnings ?? []).map((warning) => h(ui.Callout, { key: warning, tone: "attention", title: "Some of this may be out of date", detail: warning })),
      result.rows.length ? rowsTable("What the query found", result.columns, result.rows, setOpen)
        : h(ui.EmptyState, { title: "No rows match", description: "The query ran and found nothing.", frame: "none" }),
      result.rows.length && copyText ? h(ui.Actions, null,
        small(copied === "sheet" ? "Copied" : "Copy for a spreadsheet", () => { copyText(explorerSheet(result)); setCopied("sheet"); }),
        small(copied === "csv" ? "Copied CSV" : "Copy CSV", () => { copyText(explorerCsv(result)); setCopied("csv"); })) : null);
  }

  /** `state.result.asked` is what the rows answer: an edited query says they're from the one before. */
  function QueryView({ businessId, copyText }) {
    const state = store.stateOf(businessId), run = () => void store.run(businessId), stale = state.result && state.sql.trim() !== state.result.asked;
    return h(ui.Stack, { gap: 4 },
      h(ui.TextField, { label: "SQL", description: "One question over your own tables. It can only read, never change anything.", code: true, rows: 6, value: state.sql, onChange: (sql) => store.write(businessId, sql),
        onKeyDown: (event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); run(); } } }),
      h(ui.Actions, null, h(ui.Button, { size: "sm", onClick: run, disabled: !state.sql.trim(), loading: !!state.running }, "Run")),
      state.problem ? h(ui.Failure, { message: state.problem, retry: run }) : null,
      stale ? ui.Line("These rows are from the query before your change.") : null,
      state.result ? h(Answer, { result: state.result, copyText }) : null);
  }
  return { QueryView, oneRow, rowsTable };
}
