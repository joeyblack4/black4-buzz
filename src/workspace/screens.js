// ---- Server-controlled screen visibility and permissions (2f) ---------------
// Platform Control supplies `bootstrap.screens` on sign-in, and Core relies on
// it exclusively: no local role, staff, admin, or unreleased-view shortcuts.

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

/** Union of all `views` across `account.screens` when no business is selected yet, or `null` when absent. */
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

/** Navigation policy for a selected business, strictly from `account.screens[businessId].views`.
 * Fails closed when `account.screens` or `businessId` is absent. The API authorizes every call independently. */
export function workspaceCanSee(account, businessId, view) {
  // Core had its own map screen until Business Map replaced it. An old link or pin, or a server that still lists it, opens nothing.
  if (view === "money-map") return false;
  const entry = screenEntry(account, businessId);
  const views = Array.isArray(entry?.views) ? entry.views : [];
  if (!views.length) return false;
  return view == null ? true : views.includes(view);
}

/** Whether `account` holds `permission` for `businessId`, strictly from `account.screens[businessId].can`.
 * Fails closed when `account.screens` or `businessId` is absent (no `staff`, `admin`, or local permission fallbacks). */
export function workspaceCan(account, businessId, permission) {
  const entry = screenEntry(account, businessId);
  return Boolean(Array.isArray(entry?.can) && entry.can.includes(permission));
}
