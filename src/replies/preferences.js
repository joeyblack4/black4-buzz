const REPLY_STYLE_STORAGE = "ai.black4.reply-style.v1";

function replyStylePreferences({ policy = REPLY_STYLES, storage = () => globalThis.localStorage } = {}) {
  const listeners = new Set();
  const fallback = new Map();
  const options = [
    { id: "", label: `Default · ${policy.styles[policy.default].label}` },
    ...Object.entries(policy.styles).map(([id, { label, description }]) => ({
      id, label, detail: description,
    })),
  ];
  const key = (host) => `${REPLY_STYLE_STORAGE}:${host}`;
  const get = (host) => {
    let value = fallback.get(host);
    if (value === undefined) {
      try { value = storage()?.getItem(key(host)); } catch {}
    }
    return Object.hasOwn(policy.styles, value) ? value : "";
  };
  const set = (host, value) => {
    if (!host || (value !== "" && !Object.hasOwn(policy.styles, value))) return;
    try {
      const store = storage();
      if (!store) throw new Error("Storage unavailable");
      if (value) store.setItem(key(host), value);
      else store.removeItem(key(host));
      fallback.delete(host);
    } catch { fallback.set(host, value); }
    for (const listener of listeners) listener();
  };
  const subscribe = (listener) => {
    listeners.add(listener);
    const onStorage = (event) => {
      if (event.key === null || event.key.startsWith(REPLY_STYLE_STORAGE + ":")) listener();
    };
    globalThis.addEventListener?.("storage", onStorage);
    return () => {
      listeners.delete(listener);
      globalThis.removeEventListener?.("storage", onStorage);
    };
  };
  return { get, set, subscribe, options, effective: (host) => get(host) || policy.default };
}

function registerReplyStyles(agents, preferences, { policy = REPLY_STYLES, hostOf = communityHost } = {}) {
  for (const [id, { instructions }] of Object.entries(policy.styles)) {
    if (!instructions) continue;
    agents.addInstructions({
      id: `reply-style-${id}`,
      text: instructions,
      when: (agent) => preferences.effective(hostOf(agent.relay)) === id,
    });
  }
}

export { replyStylePreferences, registerReplyStyles };
