// ---- Server-controlled screen visibility and permissions (Core/2) -----------
// When Platform Control supplies `bootstrap.screens`, it is authoritative for
// which screens and controls Core shows. Legacy local rules run only when an
// older server (or `whoami` fallback) omits `screens`.

/** Normalize raw `bootstrap.screens` into a clean map, or `null` when absent.
 * A valid empty `{}` stays `{}` so an account with no listed businesses gets nothing. */
export function normalizeScreens(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const out = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (typeof id !== "string" || !id.trim() || !entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const views = Array.isArray(entry.views) ? entry.views.filter((v) => typeof v === "string" && v.trim()) : [];
    const can = Array.isArray(entry.can) ? entry.can.filter((c) => typeof c === "string" && c.trim()) : [];
    out[id] = { views, can };
  }
  return out;
}

/** Whether `account` carries server-supplied screen visibility (`bootstrap.screens`). */
export function hasServerScreens(account) {
  return Boolean(account?.screens && typeof account.screens === "object" && !Array.isArray(account.screens));
}

/** Exact screen entry for `businessId` from `account.screens`, or `null` when unlisted. */
export function screenEntry(account, businessId) {
  if (!hasServerScreens(account) || typeof businessId !== "string" || !businessId.trim()) return null;
  if (!Object.hasOwn(account.screens, businessId)) return null;
  const entry = account.screens[businessId];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
  return entry;
}

/** Union of all `views` across `account.screens` when no business is selected yet, or `null` when legacy. */
export function screenUnionViews(account) {
  if (!hasServerScreens(account)) return null;
  const views = new Set();
  for (const entry of Object.values(account.screens)) {
    if (Array.isArray(entry?.views)) {
      for (const v of entry.views) if (typeof v === "string" && v.trim()) views.add(v);
    }
  }
  return views;
}

/** Whether `account` holds `permission` for `businessId`.
 * With `account.screens`, only `screens[businessId].can` counts (no `staff` or `admin` shortcuts).
 * Without `account.screens` (older server or `whoami` fallback), falls back to the legacy local check. */
export function workspaceCan(account, businessId, permission) {
  if (hasServerScreens(account)) {
    const entry = screenEntry(account, businessId);
    return Boolean(Array.isArray(entry?.can) && entry.can.includes(permission));
  }
  if (account?.kind === "staff") return true;
  const row = Array.isArray(account?.businesses) ? account.businesses.find((b) => b?.businessId === businessId) : null;
  return row?.admin === true || (Array.isArray(row?.permissions) && row.permissions.includes(permission));
}
