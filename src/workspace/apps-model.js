// ---- Business Apps (Managed Apps): pure model (zero React, zero network) ----

function appsListNormalized(raw) {
  const list = Array.isArray(raw?.apps) ? raw.apps : [];
  return list
    .filter((app) => app && app.pluginId)
    .sort((a, b) => String(a.name || a.pluginId).localeCompare(String(b.name || b.pluginId)));
}

function appsHealthChip(app) {
  if (app?.health?.state === "failed") return { label: "Needs attention", tone: "amber" };
  return { label: "Active", tone: "green" };
}

function appsRecordEntries(values) {
  if (!values || typeof values !== "object") return [];
  return Object.entries(values).map(([key, value]) => ({
    key,
    value: typeof value === "boolean" ? (value ? "Yes" : "No") : value == null ? "—" : String(value),
  }));
}

function appsActionsList(actions) {
  if (!actions || typeof actions !== "object") return [];
  return Object.entries(actions).map(([id, spec]) => ({
    id,
    label: spec?.label || id,
    description: spec?.description || "",
    mode: spec?.mode || "update",
    input: spec?.input ?? {},
  }));
}
