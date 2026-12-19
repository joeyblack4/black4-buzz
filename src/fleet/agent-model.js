// ---- Which model an agent runs, for the label beside its name ------------------
// Joey, 2026-12-19: the model shouldn't have to be part of an agent's name. Two
// places know it: the Black 4 host that runs the agent (agentctl `list`), and, for
// agents on this computer, the agent type Buzz asks for its own model menu, which
// turns an alias such as "opus" into "Opus 5.5". Anything else shows no model.

const FLEET_MODEL_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const FLEET_MODEL_RETRY_MS = 5 * 60 * 1000;
const FLEET_MODEL_TIMEOUT_MS = 30 * 1000;

/** A model id in words: "claude-opus-5-5" is "Opus 5.5", "gpt-6.2-sol" is "GPT-6.2 Sol". A name already in words stays. */
function fleetModelName(model) {
  const id = typeof model === "string" ? model.trim().replace(/\[.*\]$/, "").split("/").pop() : "";
  if (!id) return null;
  if (/\s/.test(id)) return id.slice(0, 40);
  const word = (w) => w[0].toUpperCase() + w.slice(1);
  const claude = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id);
  if (claude) return `${word(claude[1])} ${claude[2]}${claude[3] ? `.${claude[3]}` : ""}`;
  const gpt = /^gpt-(\d[\w.]*)(?:-(.+))?$/i.exec(id);
  if (gpt) return `GPT-${gpt[1]}${gpt[2] ? ` ${gpt[2].split("-").map(word).join(" ")}` : ""}`.slice(0, 40);
  return id.split("-").filter(Boolean).map(word).join(" ").slice(0, 40) || null;
}

/** Who runs an agent type, from its key: "buzz.codex/codex" is "Codex". Null for a host type, which says nothing about the model. */
function fleetTypeProvider(type) {
  const name = /^(claude|codex|grok|gemini)(-code)?$/.exec(String(type ?? "").split("/").pop())?.[1];
  return name ? name[0].toUpperCase() + name.slice(1) : null;
}

/**
 * The models of this computer's agents. `agents` is Buzz's ctx.agents. A type's `models()` may start
 * its program to ask, so each agent is asked once per setting, one at a time, and kept for hours.
 */
function fleetLocalModels(agents, { now = () => Date.now(), timeoutMs = FLEET_MODEL_TIMEOUT_MS } = {}) {
  const held = new Map(); // agent key -> { setting, name, at, failed, reading }
  const listeners = new Set();
  let queue = Promise.resolve();
  const bump = () => { for (const listener of [...listeners]) { try { listener(); } catch {} } };
  const ask = async (type, agent) => {
    let timer;
    try {
      const found = await Promise.race([
        Promise.resolve().then(() => type.models(agent)),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), timeoutMs); }),
      ]);
      const current = found?.models?.find?.((model) => model?.id === found.current);
      return fleetModelName(current?.label ?? found?.current);
    } finally { clearTimeout(timer); }
  };
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    /**
     * Who runs `pubkey` ("Codex") when its model can't be read: the viewer's agent on another computer, whose
     * settings stay there, or one here whose program didn't answer. Null while it is still being asked.
     */
    providerOf(pubkey) {
      const key = String(pubkey ?? "").toLowerCase();
      if (held.get(key)?.reading) return null;
      try {
        const { running, agents: listed } = agents?.snapshot?.() ?? {};
        return fleetTypeProvider([...(running ?? []), ...(listed ?? [])].find((row) => row?.pubkey === key)?.type);
      } catch { return null; }
    },
    /** The model of `pubkey` in words, or null while unread, unknown or not on this computer. */
    modelOf(pubkey) {
      const key = String(pubkey ?? "").toLowerCase();
      let agent, type;
      try {
        agent = agents?.snapshot?.()?.running?.find?.((row) => row?.pubkey === key && (row.place ?? "here") === "here");
        type = agent && agents.types?.().find?.((row) => row?.key === agent.type);
      } catch { return null; }
      if (typeof type?.models !== "function") return null;
      let setting;
      try { setting = JSON.stringify([agent.type, agent.config?.model ?? null, agent.config?.provider ?? null]); } catch { return null; }
      const entry = held.get(key);
      const same = entry?.setting === setting;
      if (same && (entry.reading || now() - entry.at < (entry.failed ? FLEET_MODEL_RETRY_MS : FLEET_MODEL_MAX_AGE_MS))) return entry.name;
      // A changed setting never shows the old model; the same one keeps its name while it is asked again.
      const next = { setting, name: same ? entry.name : null, at: now(), failed: false, reading: true };
      held.set(key, next);
      queue = queue.then(async () => {
        if (held.get(key) !== next) return;
        try { next.name = await ask(type, agent); next.failed = !next.name; } catch { next.failed = true; }
        next.reading = false;
        next.at = now();
        if (held.get(key) === next) bump();
      });
      return next.name;
    },
  };
}

export { fleetModelName, fleetTypeProvider, fleetLocalModels };
