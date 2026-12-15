// ---- Black 4 Team & Tools Panel Tab: pure formatting & URL routing ----------
// Zero React, zero network, zero DOM. Tested directly against plugins/black4/plugin.js.

function teamTabShortKey(key) {
  const s = String(key ?? "");
  return s.length > 14 ? `${s.slice(0, 8)}…${s.slice(-4)}` : s;
}

function teamTabWorksForLabel(worksFor) {
  if (worksFor === "team") return "Team agent";
  if (worksFor === "person") return "Personal";
  if (worksFor === "staff") return "Staff";
  return "Agent";
}

function teamTabToolsSummary(tools) {
  if (!tools) return "Default tools";
  if (tools.all) return "All tools";
  const allowed = Array.isArray(tools.allowed) ? tools.allowed.length : 0;
  const ro = Array.isArray(tools.readOnly) ? tools.readOnly.length : 0;
  if (allowed && ro) return `${allowed} allowed · ${ro} read-only`;
  if (allowed) return `${allowed} tool${allowed === 1 ? "" : "s"}`;
  if (ro) return `${ro} read-only`;
  return "No tools";
}

function teamTabBindingChips(binding) {
  const chips = [];
  if (binding.worksFor === "team") chips.push({ label: "Team agent", tone: "blue" });
  else if (binding.worksFor === "person") chips.push({ label: "Personal", tone: "purple" });
  else if (binding.worksFor === "staff") chips.push({ label: "Staff", tone: "amber" });

  if (binding.revokedAt) chips.push({ label: "Revoked", tone: "red" });
  else if (binding.personalAccess === "pending") chips.push({ label: "Awaiting accept", tone: "amber" });
  else if (!binding.inEffect) chips.push({ label: "Inactive", tone: "amber" });
  else chips.push({ label: "Active", tone: "green" });
  return chips;
}

function teamTabConnectionAccess(conn) {
  const reads = Boolean(conn?.access?.reads);
  const writes = Boolean(conn?.access?.writes);
  const mode = reads && writes ? "Read & write" : reads ? "Read only" : writes ? "Write only" : "Disabled";
  const policy = conn?.approvalPolicy === "all"
    ? "all actions require approval"
    : conn?.approvalPolicy === "writes"
      ? "writes require approval"
      : "auto";
  return writes ? `${mode} · ${policy}` : mode;
}

function teamTabWarehouseSummary(warehouse) {
  if (!warehouse || typeof warehouse !== "object") return { label: "Unknown", tone: "amber", detail: "Warehouse status unavailable." };
  if (warehouse.available === true) {
    return {
      label: warehouse.readsEnabled ? "Connected" : "Reads paused",
      tone: warehouse.readsEnabled ? "green" : "amber",
      detail: warehouse.readsEnabled
        ? `${(warehouse.tools ?? []).length} tool${(warehouse.tools ?? []).length === 1 ? "" : "s"} · up to ${warehouse.rowLimit ?? 0} rows`
        : "Warehouse provisioned, agent reads disabled.",
    };
  }
  const reasons = {
    warehouse_not_provisioned: "Not provisioned for this business.",
    warehouse_reads_disabled: "Agent reads are disabled.",
    warehouse_not_connected: "Warehouse is not connected.",
    customer_not_active: "Business is not active.",
    business_not_found: "Business not found.",
  };
  return {
    label: warehouse.available === "unknown" ? "Unknown" : "Not connected",
    tone: "amber",
    detail: reasons[warehouse.reason] ?? warehouse.reason ?? "Manage warehouse in Black 4.",
  };
}

function teamTabPlatformUrl(businessId, section = "team") {
  if (!businessId) return BLACK4_PANEL_ORIGIN;
  const suffix = section === "tools" ? "connections" : "team";
  return `${BLACK4_PANEL_ORIGIN}/businesses/${encodeURIComponent(businessId)}/${suffix}`;
}

function teamTabMatchUrl(url) {
  let parsed;
  try { parsed = new URL(String(url ?? "")); } catch { return null; }
  if (parsed.origin !== BLACK4_PANEL_ORIGIN) return null;
  const clean = parsed.pathname.replace(/\/+$/, "");
  const m = /^\/businesses\/([^/]+)\/(team|connections)$/.exec(clean);
  if (!m) return null;
  try {
    return {
      businessId: decodeURIComponent(m[1]),
      params: { section: m[2] === "connections" ? "tools" : "agents" },
    };
  } catch {
    return null;
  }
}
