// Match Buzz's device-local plugin pins, without writing to the shell's list.
// Store only stable IDs. A saved pin never confers access to its destination.
const DEFAULT_SHORTCUTS = ["context", "jobs", "reviews", "reports"];
const CUSTOMER_SHORTCUTS = [...DEFAULT_SHORTCUTS, "home", "roadmap", "agents"];
const SHORTCUT_KEY = "ai.black4.workspace-pins.v1";
export function workspacePins(storage = () => globalThis.localStorage, events = globalThis.window) {
  function read() {
    try {
      const value = JSON.parse(storage().getItem(SHORTCUT_KEY));
      if (Array.isArray(value)) {
        const known = new Set([...WORKSPACE_ROWS.map(([id]) => id), "agents"]);
        const valid = [...new Set(value.filter(id => known.has(id)))];
        if (valid.length || !value.length) return valid;
      }
    } catch { /* storage unavailable or damaged */ }
    return null;
  }
  let current = read();
  const listeners = new Set();
  const update = pins => { current = pins; listeners.forEach(fn => fn()); };
  const sync = event => { if (!event.key || event.key === SHORTCUT_KEY) update(read()); };
  return {
    // Resolve defaults at render time so changing accounts never writes a layout.
    snapshot: account => current ?? (account?.kind === "customer" ? CUSTOMER_SHORTCUTS : DEFAULT_SHORTCUTS),
    subscribe(fn) {
      if (!listeners.size) events?.addEventListener?.("storage", sync);
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
        if (!listeners.size) events?.removeEventListener?.("storage", sync);
      };
    },
    save(pins) {
      try { storage().setItem(SHORTCUT_KEY, JSON.stringify(pins)); } catch { /* session only */ }
      update(pins);
    },
  };
}

export function workspaceShortcuts(choices, pins, save) {
  const byId = new Map(choices.map(row => [row.id, row]));
  const compare = (a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: "base" });
  const pinned = pins.map(id => byId.get(id)).filter(Boolean);
  const rest = choices.filter(row => !pins.includes(row.id)).sort(compare);
  // Clicking a pin inserts it by label. Dropping in the pinned section inserts
  // at that edge. Dropping back into the alphabetical section removes a pin.
  function change(id, over, after) {
    if (!byId.has(id) || id === over || (over && !byId.has(over))) return;
    const next = pinned.map(row => row.id).filter(key => key !== id);
    if (over && next.includes(over)) {
      next.splice(next.indexOf(over) + (after ? 1 : 0), 0, id);
    } else if (!pins.includes(id)) {
      if (over) return;
      const index = next.findIndex(key => compare(byId.get(id), byId.get(key)) < 0);
      next.splice(index < 0 ? next.length : index, 0, id);
    }
    // Hidden destinations remain pinned for the next business that has them.
    save([...next, ...pins.filter(key => !byId.has(key))]);
  }
  return { pinned, rows: [...pinned, ...rest].map(row => ({ ...row, pinned: pins.includes(row.id) })), change };
}
