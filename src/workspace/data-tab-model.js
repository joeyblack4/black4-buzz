// ---- Black 4 Data: what is loading, how fresh it is, and where it lives -------
// Zero React, zero network. Platform Control decides who may read or change it; this
// chooses a person's words and the one action that moves each source on.

const DATA_SNOWFLAKE_FIELDS = Object.freeze([
  { key: "account", label: "Account identifier", placeholder: "ORG-ACCOUNT", description: "In Snowflake, open your account menu and copy the account identifier." },
  { key: "user", label: "Service user", placeholder: "BLACK4_SERVICE", description: "A user made just for Black 4, not a person's login." },
  { key: "role", label: "Read-only role", placeholder: "BLACK4_READER" },
  { key: "warehouse", label: "Compute warehouse", placeholder: "REPORTING_WH" },
  { key: "database", label: "Database", placeholder: "ANALYTICS" },
  { key: "schema", label: "Schema", placeholder: "REPORTING" },
]);
const DATA_ENGINES = Object.freeze({ bigquery: "BigQuery", snowflake: "Snowflake", postgres: "PostgreSQL" });

/** What this person may see and do with the business's data. Authoritative `screens[businessId].can` wins when present. */
export function dataPermissions(account, businessId) {
  if (typeof workspaceCan === "function") {
    const has = (permission) => workspaceCan(account, businessId, permission);
    return { loading: has("connections:view") || has("connections:manage"), places: has("data:view"), manage: has("connections:manage"), staff: account?.kind === "staff" };
  }
  if (account?.kind === "staff") return { loading: true, places: true, manage: true, staff: true };
  const row = Array.isArray(account?.businesses) ? account.businesses.find((b) => b?.businessId === businessId) : null;
  const held = Array.isArray(row?.permissions) ? row.permissions : [];
  const has = (permission) => row?.admin === true || held.includes(permission);
  return { loading: has("connections:view") || has("connections:manage"), places: has("data:view"), manage: has("connections:manage"), staff: false };
}

/** attention, loading, ready, fresh or off. A loaded source the server gives a next step for is running late. One that
 * can't load yet waits on a person only when the server names that person's step: signing in to it. */
export function dataSourceGroup(source) {
  if (source.state === "unavailable" && source.personStep && source.connectionId) return "attention";
  if (source.state === "loaded") return source.nextStep ? "attention" : "fresh";
  if (["needs_choice", "needs_reconnect", "needs_access", "failed"].includes(source.state)) return "attention";
  if (source.state === "loading") return "loading";
  return source.state === "not_started" ? "ready" : "off";
}

/** The state in a word or two, for its pill. The line under the name says the rest. */
const DATA_SIGNALS = Object.freeze({ attention: ["attention", "Needs you"], loading: ["moving", "Loading"], ready: ["ready", "Ready to load"], fresh: ["good", "Up to date"], off: ["off", "Not loading"] });
export function dataSignal(group, source = null) {
  const [tone, label] = DATA_SIGNALS[group] ?? DATA_SIGNALS.off;
  return { tone, label: source?.state === "loaded" && source.nextStep ? "Running late" : label };
}

/** The server words its advice for the web app, where tools live under Connections and this page is "Data, Sources". */
const dataHere = (text) => String(text ?? "").replace(/; its row on Data, Sources says[^.]*/g, "").replace(/, or its loading on Data, Sources/g, "")
  .replace(/\b[Ii]n Connections\b|\bon Connections\b/g, "in Tools").replace(/\bOn Connections\b/g, "In Tools").replace(/\bSync it now\b/g, "Update it now");

/** What happens next for a source that isn't right, in the server's words: what to do, or who is already on it. */
export const dataSourceStep = (source) => ["attention", "off"].includes(dataSourceGroup(source)) ? dataHere(source.nextStep) : "";

/** One line under a source's name. The server's own sentence stands wherever it says more than its state does. */
export function dataSourceLine(source) {
  const updated = source.lastLandedAt ? `Updated ${reviewsTabFormatAge(source.lastLandedAt)}` : "";
  switch (source.state) {
    case "loaded": return source.nextStep ? `Running late. ${updated || "Nothing has arrived yet"}.` : updated || "Loaded";
    case "loading": {
      const rows = (source.load?.resources ?? []).reduce((sum, r) => sum + (Number.isFinite(r.rowsLanded) ? r.rowsLanded : 0), 0);
      return rows ? `Loading now. ${rows.toLocaleString("en-US")} rows so far.` : "Loading now";
    }
    case "needs_choice": return "Choose which account to load";
    case "needs_reconnect": return "Stopped working. Sign in again to fix it.";
    case "needs_access": return "Black 4 isn't allowed to read it yet";
    case "not_started": return "Ready to load";
    case "needs_go": return "Black 4 starts this one by hand";
    case "paused": return updated ? `Paused. ${updated}.` : "Paused";
    case "unavailable": if (dataSourceGroup(source) === "attention") return "Nobody has signed in to it yet."; // falls through
    default: return dataHere(source.message) || "Can't be loaded yet";
  }
}

/** The same line where a pill already says the state: only what it adds. */
export function dataSourceNote(source) {
  const line = dataSourceLine(source).replace(/^(Loading now|Running late)\. /, "");
  return ["Loading now", "Ready to load", "Loaded"].includes(line) ? "" : line;
}

/** The one thing a person can do here for a source, or null. `tools` means its connection, in Tools. */
export function dataSourceAction(source, { manage = false, staff = false } = {}) {
  if (!manage) return null;
  if (source.state === "unavailable") return dataSourceGroup(source) === "attention" ? { id: "tools", label: "Sign in" } : null;
  switch (source.action) {
    case "start": return { id: "start", label: "Start loading" };
    case "try_again": return { id: "try_again", label: "Try again" };
    case "sync_now": return { id: "sync_now", label: "Update now" };
    case "choose": return { id: "choose", label: "Choose" };
    case "resume": return staff ? { id: "resume", label: "Turn back on" } : null;
    case "reconnect": case "turn_on_reads": return source.connectionId ? { id: "tools", label: source.action === "reconnect" ? "Reconnect" : "Allow reading" } : null;
    default: return null;
  }
}

/** Where in Tools that is: a Google product signed in on its own has its own page there, named in the server's link. */
export function dataToolsPlace(source) {
  let opens = null;
  try { opens = new URL(source.personStep.url).searchParams.get("connect"); } catch { /* No step, or no link in it. */ }
  return TOOLS_GOOGLE.some((product) => product.provider === opens) ? { google: opens } : { tool: source.connectionId };
}

/** Sources in reading order: what needs a person, what's moving, what's current, what's off. */
export function dataGroups(sources) {
  const groups = { attention: [], loading: [], ready: [], fresh: [], off: [] };
  for (const source of Array.isArray(sources) ? sources : []) if (source?.sourceKey) groups[dataSourceGroup(source)].push(source);
  for (const list of Object.values(groups)) list.sort((a, b) => String(a.tool).localeCompare(String(b.tool)));
  return groups;
}

/** Signed-out tools that load nothing here: they belong to Tools, so Data only counts them. */
export const dataToolsToFix = (attention) => (Array.isArray(attention) ? attention : []).filter((a) => !a.sourceKey && a.connectionId && ["reconnect", "turn_on_reads"].includes(a.kind));

/** "raw_github_pull_requests" and "x_social_posts__9644" are table names; people know "Pull requests". */
export function dataSetName(name, sourceKey = "") {
  const words = String(name ?? "").replace(/__\w+$/, "").replace(/^raw_/, "");
  const prefixes = [sourceKey.replace(/--.*$/, "").replace(/-/g, "_"), sourceKey.replace(/--.*$/, "").split("-").pop(), sourceKey.split("-")[0]].filter(Boolean);
  const prefix = prefixes.find((p) => words.startsWith(`${p}_`) && words.length > p.length + 1);
  const plain = (prefix ? words.slice(prefix.length + 1) : words).replace(/_/g, " ").trim();
  return plain ? plain[0].toUpperCase() + plain.slice(1) : "Dataset";
}

export function dataExportTone(link) {
  if (link.state === "current") return "fresh";
  return link.needsAttention || ["failed", "stale"].includes(link.state) ? "attention" : "waiting";
}

export const dataEngineName = (engine) => DATA_ENGINES[engine] ?? String(engine ?? "Warehouse");
/** "snowflake_reporting" reads as "Snowflake reporting"; plain "snowflake" as the product. */
export function dataPlaceName(connection) {
  const engine = dataEngineName(connection.engine), rest = String(connection.name ?? "").replace(new RegExp(`^${connection.engine}_?`), "").replace(/_/g, " ").trim();
  return rest ? `${engine} ${/^\d+$/.test(rest) ? rest : `(${rest})`}` : engine;
}
/** The first free name, so nobody is asked to invent one. */
export function dataNewPlaceName(connections, engine = "snowflake") {
  const taken = new Set((connections ?? []).map((c) => c.name));
  let name = engine;
  for (let n = 2; taken.has(name); n += 1) name = `${engine}_${n}`;
  return name;
}
/** The setup command, pointed at the user's second key slot when the first is in use. */
export const dataSetupSql = (sql, second) => (second ? String(sql ?? "").replace(/ SET RSA_PUBLIC_KEY = /, " SET RSA_PUBLIC_KEY_2 = ") : String(sql ?? ""));

export function dataProblem(error) {
  const code = error?.serverCode ?? error?.code;
  if (["customer_permission_required", "customer_admin_required", "connection_access_denied"].includes(code)) return "Your role doesn't include this. Ask an admin at your company.";
  // The server names a page of the website; in Buzz an agent switches it on.
  if (code === "warehouse_reads_disabled") return "This business's data isn't switched on in Black 4 yet. Someone at Black 4 can ask their agent to switch it on.";
  return String(error?.message ?? "").trim() || "Black 4 couldn't do that. Try again.";
}
