// ---- Data Explorer: pure model (zero React, zero network) -------------------

function explorerLayers(datasets) {
  const seen = new Set();
  for (const d of Array.isArray(datasets) ? datasets : []) {
    if (d?.layer) seen.add(String(d.layer));
  }
  return ["all", ...[...seen].sort((a, b) => a.localeCompare(b))];
}

function explorerFilterDatasets(datasets, { layer = "all", query = "" } = {}) {
  const q = String(query ?? "").trim().toLowerCase();
  return (Array.isArray(datasets) ? datasets : [])
    .filter((d) => d && (d.name || d.table))
    .filter((d) => layer === "all" || d.layer === layer)
    .filter((d) => !q || [d.name, d.table, d.layer, d.connector].filter(Boolean).join(" ").toLowerCase().includes(q))
    .sort((a, b) => String(a.layer || "").localeCompare(String(b.layer || "")) || String(a.name || a.table).localeCompare(String(b.name || b.table)));
}

function explorerRowCount(n) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M rows`;
  if (n >= 10_000) return `${Math.round(n / 1000)}K rows`;
  return `${n.toLocaleString("en-US")} ${n === 1 ? "row" : "rows"}`;
}

function explorerColumnsList(columns) {
  if (!columns || typeof columns !== "object") return [];
  return Object.entries(columns).map(([name, info]) => ({
    name,
    type: typeof info === "string" ? info : String(info?.type ?? info?.data_type ?? ""),
    description: typeof info === "object" && info?.description ? String(info.description) : "",
  }));
}

function explorerLayerTone(layer) {
  const l = String(layer ?? "").toLowerCase();
  if (l === "semantic" || l === "gold" || l === "marts") return "green";
  if (l === "staging" || l === "silver") return "blue";
  return undefined;
}
