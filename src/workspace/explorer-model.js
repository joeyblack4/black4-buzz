// ---- Data Explorer: pure model (zero React, zero network) -------------------
// The warehouse's own names are for queries. People get what a table holds and the tool it came from.

const EXPLORER_READY = new Set(["semantic", "gold", "marts"]);
/** Names the warehouse shortens, or gives two ways for one tool. */
const EXPLORER_SOURCES = Object.freeze({ ga4: "Google Analytics", "google-ga4": "Google Analytics", "google-gsc": "Google Search Console", "search-console": "Google Search Console",
  "gcp-billing": "Google Cloud billing", "black4-work": "Black 4", "facebook-social": "Facebook", "instagram-social": "Instagram", "x-social": "X", "linkedin-social": "LinkedIn", "meta-ads": "Meta Ads", "google-ads": "Google Ads" });
const EXPLORER_WORDS = Object.freeze({ ga4: "GA4", gsc: "Search Console", seo: "SEO", crm: "CRM", prs: "pull requests", url: "URL", id: "ID", gtm: "GTM", gcp: "Google Cloud", utm: "UTM", sms: "SMS", black4: "Black 4", x: "X" });

/** The name a query uses. A table's other name isn't always one the warehouse knows. */
function explorerTableName(d) { return String(d?.table || d?.name || ""); }
/** Cleaned up and meant to be read, rather than as a tool sent it. */
function explorerIsReady(d) { return EXPLORER_READY.has(String(d?.layer ?? "").toLowerCase()); }

/** Find a dataset referenced by a legacy `/data/datasets/:layer/:name` bookmark. */
function explorerFindDataset(datasets, { table = "", layer = "" } = {}) {
  const wanted = String(table ?? "").trim().toLowerCase();
  const wantedLayer = String(layer ?? "").trim().toLowerCase();
  if (!wanted || !Array.isArray(datasets)) return null;
  const rows = datasets.filter((d) => d && explorerTableName(d));
  const qualified = wantedLayer ? `${wantedLayer}.${wanted}` : "";
  const exactOf = (d) => {
    const full = explorerTableName(d).toLowerCase();
    const name = String(d.name ?? "").toLowerCase();
    return full === wanted || name === wanted || (qualified && full === qualified);
  };
  const bareOf = (d) => explorerTableName(d).toLowerCase().replace(/^.*\./, "") === wanted;
  if (wantedLayer) {
    const inLayer = rows.filter((d) => String(d.layer ?? "").toLowerCase() === wantedLayer);
    const layerExact = inLayer.filter(exactOf);
    if (layerExact.length === 1) return layerExact[0];
    if (layerExact.length > 1) return null;
    const layerBare = inLayer.filter(bareOf);
    if (layerBare.length === 1) return layerBare[0];
    if (layerBare.length > 1) return null;
    const qualifiedHits = rows.filter((d) => explorerTableName(d).toLowerCase() === qualified);
    return qualifiedHits.length === 1 ? qualifiedHits[0] : null;
  }
  const exact = rows.filter(exactOf);
  if (exact.length === 1) return exact[0];
  const bare = rows.filter(bareOf);
  return bare.length === 1 ? bare[0] : null;
}

/** The tool a table came from: `id` finds its logo, and one tool the warehouse names two ways is one `label`. */
function explorerSource(d, sources = []) {
  const id = String(d?.connector ?? "").replace(/--.*$/, "").replace(/_/g, "-").toLowerCase();
  if (!id) return { id: "", label: "Other tables" };
  const tool = (sources ?? []).find((s) => s?.sourceKey === d.connector || s?.sourceKey === id)?.tool;
  const known = typeof reviewTargetFromSlug === "function" ? reviewTargetFromSlug(id)?.name : null;
  return { id, label: EXPLORER_SOURCES[id] ?? ((tool && String(tool).replace(/\s*\(.*\)$/, "")) || known || explorerWords(id.replace(/-/g, "_"))) };
}

function explorerWords(slug) {
  const text = String(slug).replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().split(/_+/).filter(Boolean).map((word) => EXPLORER_WORDS[word] ?? word).join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** What a table holds, from its name: raw_ga4_daily_traffic is "Traffic by day". */
function explorerTitle(d) {
  const bare = explorerTableName(d).replace(/^.*\./, "").replace(/^(?:raw|semantic)_/i, "").replace(/__.*$/, "");
  const id = explorerIsReady(d) ? "" : explorerSource(d).id.replace(/-/g, "_");
  const starts = id ? [id, id.replace(/^google_/, ""), id.replace(/_social$/, ""), ...(/gsc|search_console/.test(id) ? ["gsc", "search_console"] : [])].sort((a, b) => b.length - a.length) : [];
  const start = starts.find((s) => bare.toLowerCase().startsWith(`${s}_`));
  const rest = start ? bare.slice(start.length + 1) : bare;
  const daily = /^daily_(.+)$/i.exec(rest) ?? /^(.+)_daily$/i.exec(rest);
  return explorerWords(daily ? `${daily[1]}_by_day` : rest) || explorerTableName(d);
}

/** The first sentence of a description: the rest is for whoever writes queries. */
function explorerGist(text) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return /^.*?\.(?=\s|$)/.exec(clean)?.[0].slice(0, -1) ?? clean;
}

function explorerFilterDatasets(datasets, { query = "", sources = [] } = {}) {
  const words = String(query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return (Array.isArray(datasets) ? datasets : [])
    .filter((d) => d && explorerTableName(d))
    .filter((d) => { const text = [d.name, d.table, explorerTitle(d), explorerSource(d, sources).label, d.description].filter(Boolean).join(" ").toLowerCase(); return words.every((word) => text.includes(word)); });
}

/** `ready`: the tables to start from, by name. `tools`: the rest, under the tool each came from, empty ones last. */
function explorerGroups(datasets, sources = []) {
  const byTitle = (a, b) => Number(a.row_count === 0) - Number(b.row_count === 0) || explorerTitle(a).localeCompare(explorerTitle(b)) || explorerTableName(a).localeCompare(explorerTableName(b));
  const ready = datasets.filter(explorerIsReady).sort(byTitle), tools = new Map();
  for (const d of datasets) {
    if (explorerIsReady(d)) continue;
    const source = explorerSource(d, sources);
    if (!tools.has(source.label)) tools.set(source.label, { ...source, tables: [] });
    tools.get(source.label).tables.push(d);
  }
  const groups = [...tools.values()].sort((a, b) => Number(!a.id) - Number(!b.id) || a.label.localeCompare(b.label));
  for (const group of groups) group.tables.sort(byTitle);
  return { ready, tools: groups };
}

/** null when the warehouse doesn't say: a ready-made table is worked out when it's read, so it has no count. */
function explorerRowCount(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return null;
  if (n === 0) return "Empty";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M rows`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K rows`;
  return `${n.toLocaleString("en-US")} ${n === 1 ? "row" : "rows"}`;
}

function explorerColumnsList(columns) {
  const statsOf = (c) => ({
    null_pct: typeof c?.null_pct === "number" ? c.null_pct : null,
    approx_unique: typeof c?.approx_unique === "number" ? c.approx_unique : null,
    min: c?.min !== undefined && c?.min !== null ? String(c.min) : null,
    max: c?.max !== undefined && c?.max !== null ? String(c.max) : null,
  });
  if (Array.isArray(columns)) return columns.filter((c) => c?.name).map((c) => ({ name: String(c.name), type: String(c.type ?? ""), description: String(c.description ?? ""), ...statsOf(c) }));
  if (!columns || typeof columns !== "object") return [];
  return Object.entries(columns).map(([name, info]) => ({
    name,
    type: typeof info === "string" ? info : String(info?.type ?? info?.data_type ?? ""),
    description: typeof info === "object" && info?.description ? String(info.description) : "",
    ...(typeof info === "object" && info ? statsOf(info) : { null_pct: null, approx_unique: null, min: null, max: null }),
  }));
}

/** A column's kind in a word a person uses. */
function explorerKind(type) {
  const t = String(type ?? "").toLowerCase();
  if (/^(?:list|struct|array|json|record|repeated|map)/.test(t)) return "List";
  if (/timestamp|datetime/.test(t)) return "Date and time";
  if (/date/.test(t)) return "Date";
  if (/bool/.test(t)) return "Yes or no";
  if (/int|float|double|numeric|decimal|number/.test(t)) return "Number";
  if (/string|text|char|uuid/.test(t)) return "Text";
  return t && t !== "null" ? String(type) : "";
}

/** The first rows, without the warehouse's own bookkeeping columns. */
function explorerSample(sample) {
  if (!Array.isArray(sample?.columns) || !Array.isArray(sample.rows) || !sample.rows.length) return null;
  const columns = sample.columns.filter((name) => !/^_(?:loaded_at|as_of|load_id|dlt_.*)$/.test(name));
  return { columns, rows: sample.rows.map((row) => (Array.isArray(row) ? Object.fromEntries(sample.columns.map((name, i) => [name, row[i]])) : row)) };
}
