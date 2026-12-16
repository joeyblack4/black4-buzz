// Black 4 Plugin QA agent tools (b4qa_*). Every call goes through the policy
// first. Who is calling, which channel is in view and what kind it is all
// come from Buzz at the moment of the call, never from the tool's arguments.

export const QA_TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const QA_CONSOLE_SIZE = 200;
const QA_SECRET_FIELD = /pass(word)?|secret|token|private|nsec|api[-_ ]?key|credential|seed|mnemonic/i;
const QA_SECRET_TEXT = /\b(nsec1[02-9ac-hj-np-z]{20,}|sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|xox[abpr]-[A-Za-z0-9-]{10,})\b/g;

/** Text with anything that looks like a secret replaced. */
export function qaScrub(text) {
  return String(text ?? "").replace(QA_SECRET_TEXT, "[REDACTED]");
}

/** Where a plugin was installed from, without any local path. */
export function qaInstallSource(source) {
  if (!source || typeof source !== "object") return null;
  const kind = typeof source.kind === "string" ? source.kind : null;
  const local = /folder|local|path|directory/i.test(kind ?? "");
  const repository = !local && typeof source.repository === "string" ? source.repository.slice(0, 200) : null;
  const reference = !local && typeof (source.reference ?? source.ref) === "string" ? String(source.reference ?? source.ref).slice(0, 120) : null;
  const url = !local && typeof source.url === "string" && /^https:\/\//.test(source.url) ? source.url.slice(0, 300) : null;
  return { kind, repository, reference, url, localFolder: local };
}

/** Problems with one agent tool definition, as Buzz would see them. */
export function qaToolProblems(tool) {
  const problems = [];
  if (!QA_TOOL_NAME.test(String(tool?.name ?? ""))) problems.push("name must match /^[a-z][a-z0-9_]{0,63}$/");
  if (typeof tool?.description !== "string" || !tool.description.trim()) problems.push("description is empty");
  if (tool?.inputSchema?.type !== "object") problems.push('inputSchema.type must be "object"');
  try { JSON.stringify(tool?.inputSchema); } catch { problems.push("inputSchema is not serializable"); }
  if (typeof tool?.call !== "function") problems.push("call is not a function");
  return problems;
}

/**
 * Collects page errors and console errors and warnings while a session runs.
 * It wraps console and listens on window only between start() and stop().
 */
export function createQaConsole({ win = globalThis.window, con = globalThis.console, now = () => Date.now() } = {}) {
  let entries = [];
  let seq = 0;
  let undo = null;
  // pluginId is set only when the entry is known to come from that plugin
  // (an alert inside its host-marked container, or a failed open of its page).
  // Window errors and console lines carry no owner: plugin code runs from blob
  // URLs, so a stack never says which plugin threw.
  const push = (level, source, message, stack, pluginId = null) => {
    seq += 1;
    entries = [...entries, { seq, at: now(), level, source, pluginId, message: qaScrub(message).slice(0, 500), stack: stack ? qaScrub(stack).slice(0, 800) : null }]
      .slice(-QA_CONSOLE_SIZE);
  };
  const text = (args) => args.map((value) => (value instanceof Error ? value.message : typeof value === "string" ? value : (() => { try { return JSON.stringify(value); } catch { return String(value); } })())).join(" ");
  return {
    start() {
      if (undo) return;
      entries = [];
      const original = { error: con?.error, warn: con?.warn };
      const wrap = (level) => function (...args) {
        try { push(level, "console", text(args), args.find((value) => value instanceof Error)?.stack); } catch { /* Never break logging. */ }
        return original[level]?.apply(this, args);
      };
      if (con) { con.error = wrap("error"); con.warn = wrap("warn"); }
      const onError = (event) => push("error", event?.error?.name === "ErrorBoundary" ? "boundary" : "window.error", event?.message ?? String(event?.error ?? "error"), event?.error?.stack);
      const onRejection = (event) => push("error", "unhandledrejection", event?.reason?.message ?? String(event?.reason ?? "rejection"), event?.reason?.stack);
      win?.addEventListener?.("error", onError);
      win?.addEventListener?.("unhandledrejection", onRejection);
      undo = () => {
        if (con) { if (con.error !== original.error) con.error = original.error; if (con.warn !== original.warn) con.warn = original.warn; }
        win?.removeEventListener?.("error", onError);
        win?.removeEventListener?.("unhandledrejection", onRejection);
      };
    },
    stop() { undo?.(); undo = null; entries = []; },
    clear() { entries = []; },
    /** A boundary or alert seen on screen counts as an error too. */
    note(level, source, message, pluginId = null) { push(level, source, message, undefined, pluginId); },
    /** `owned(entry)` decides what the caller may see; without it, nothing is returned. */
    read({ sinceSeq = 0, level = "all", owned = () => false } = {}) {
      return entries.filter((entry) => entry.seq > sinceSeq && owned(entry)
        && (level === "all" || entry.level === level || (level === "warn" && entry.level === "error")));
    },
    get lastSeq() { return seq; },
  };
}

const INTERACTIVE = "a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=switch],[role=checkbox],[role=radio],[role=tab],[role=menuitem],[role=option],[role=combobox],[role=textbox],[tabindex]:not([tabindex='-1']),[contenteditable=true]";
const LANDMARK = "h1,h2,h3,h4,[role=heading],[role=alert],[role=status],label,p,li";
/** Plain blocks that may hold body text (the inside of a collapsible card, a banner). Only leaves with their own text count. */
const TEXT_BLOCK = "div,span,dd,dt,td,small,strong,em,blockquote,pre";
/** A plain block's own text, when it is not inside a control or a landmark already read, and holds text directly. */
function ownText(el, root) {
  for (let up = el.parentElement ?? el.parent ?? null; up && up !== root; up = up.parentElement ?? up.parent ?? null) {
    // A list item's name is only a short summary, so it does not count as having read what is inside it
    // (a chat message is an li, and its review card's body would otherwise never be read).
    if (up.matches?.(INTERACTIVE) || (up.matches?.(LANDMARK) && String(up.tagName ?? "").toUpperCase() !== "LI")) return "";
  }
  let text = "";
  for (const child of el.childNodes ?? []) if (child.nodeType === 3) text += child.data ?? child.textContent ?? "";
  return text.replace(/\s+/g, " ").trim();
}

function contains(outer, inner) {
  for (let up = inner; up; up = up.parentElement ?? up.parent ?? null) if (up === outer) return true;
  return false;
}

const isTextField = (el) => ["", "true", "plaintext-only"].includes(el?.getAttribute?.("contenteditable")?.toLowerCase()) || el?.getAttribute?.("role") === "textbox";
const holdsFieldText = (el) => el.tagName === "TEXTAREA" || el.tagName === "SELECT" || isTextField(el);
function withinFieldText(el) {
  for (let up = el; up; up = up.parentElement ?? up.parent ?? null) if (holdsFieldText(up)) return true;
  return false;
}

/** Read label text a node at a time. A field's contents are its value, even inside a label. */
function textOf(el, skip, separator = "") {
  if (holdsFieldText(el)) return "";
  if (el.childNodes) {
    let out = "";
    for (const child of el.childNodes) {
      if (child.nodeType === 3) out += child.data ?? child.textContent ?? "";
      else if (child.nodeType === 1 && !skip(child)) out += separator + textOf(child, skip, separator);
    }
    return out;
  }
  return [el.text ?? "", ...(el.children ?? []).filter((child) => !skip(child)).map((child) => textOf(child, skip, separator))].join(separator);
}

function fieldLabels(el, doc, root, exclude) {
  let incomplete = false;
  const skip = (node) => {
    if (!exclude(node)) return false;
    incomplete = true;
    return true;
  };
  const read = (node) => {
    if (!node || !contains(root, node) || skip(node) || withinFieldText(node)) {
      incomplete = true;
      return "";
    }
    return textOf(node, skip).replace(/\s+/g, " ").trim();
  };
  const ids = el.getAttribute?.("aria-labelledby")?.trim();
  const referenced = ids ? ids.split(/\s+/).map((id) => read(doc?.getElementById?.(id))).filter(Boolean).join(" ") : "";
  const associated = new Set(el.labels ?? []);
  // Custom text boxes lack the native labels collection.
  if (el.labels == null && el.id) {
    const escaped = globalThis.CSS?.escape?.(el.id);
    if (escaped && doc?.querySelectorAll) {
      for (const label of doc.querySelectorAll(`label[for="${escaped}"]`)) associated.add(label);
    } else {
      incomplete = true;
    }
  }
  const wrapping = el.closest?.("label");
  if (wrapping && wrapping !== el) associated.add(wrapping);
  const tied = [...associated].map(read).filter(Boolean).join(" ");
  const wrappingHint = wrapping && contains(root, wrapping) && !exclude(wrapping) ? wrapping.getAttribute?.("aria-label") : "";
  return { referenced, tied, wrappingHint, incomplete };
}

function nameOf(el, labels, exclude) {
  const name = el.getAttribute?.("aria-label") || labels.referenced || labels.tied
    || el.getAttribute?.("title") || el.getAttribute?.("alt") || el.getAttribute?.("placeholder");
  return name?.trim() || textOf(el, exclude, " ").replace(/\s+/g, " ").trim();
}

function isSecretField(el, labels) {
  if (labels.incomplete || el.getAttribute?.("type")?.toLowerCase() === "password") return true;
  const hints = ["name", "id", "autocomplete", "aria-label", "placeholder", "title"].map((attr) => el.getAttribute?.(attr) ?? "");
  return QA_SECRET_FIELD.test([...hints, labels.referenced, labels.tied, labels.wrappingHint].join(" "));
}

/**
 * A compact view of `root`: interactive elements and headings, each with a
 * ref (e1, e2...), plus the usability problems a person would hit.
 */
export function qaSnapshotDom(root, { doc = root?.ownerDocument ?? globalThis.document, maxNodes = 150, exclude = () => false } = {}) {
  const limit = Math.max(10, Math.min(400, Number(maxNodes) || 150));
  const nodes = [];
  const elements = [];
  const diagnostics = { overflow: [], zeroArea: [], unnamed: [], alerts: [] };
  if (!root) return { nodes, elements, diagnostics, truncated: false };
  const seen = new Set();
  const pick = [...root.querySelectorAll(`${INTERACTIVE},${LANDMARK},${TEXT_BLOCK}`)];
  let truncated = false;
  for (const el of pick) {
    if (seen.has(el)) continue;
    seen.add(el);
    if (el.closest?.("[aria-hidden=true],[hidden]")) continue;
    if (exclude(el) || withinFieldText(el.parentElement ?? el.parent)) continue;
    const interactive = el.matches?.(INTERACTIVE) ?? false;
    const plain = !interactive && !(el.matches?.(LANDMARK) ?? false);
    let leafText = "";
    // A closed <details> hides its body without marking it hidden.
    if (plain && (holdsFieldText(el) || el.closest?.("details:not([open])"))) continue;
    if (plain) { leafText = ownText(el, root); if (leafText.length < 2) continue; }
    const role = plain ? "text" : el.getAttribute?.("role") ?? el.tagName.toLowerCase();
    const box = el.getBoundingClientRect?.() ?? { x: 0, y: 0, width: 0, height: 0 };
    const labels = plain ? null : fieldLabels(el, doc, root, exclude);
    const name = qaScrub(plain ? leafText : nameOf(el, labels, exclude)).slice(0, plain ? 240 : 120);
    if (role === "alert" || el.matches?.("[role=alert]")) diagnostics.alerts.push(name || "(alert)");
    if (!interactive && !name) continue;
    if (nodes.length >= limit) { truncated = true; break; }
    const ref = `e${nodes.length + 1}`;
    const node = { ref, role, name };
    if (interactive) {
      if (el.disabled || el.getAttribute?.("aria-disabled") === "true") node.disabled = true;
      const checked = el.getAttribute?.("aria-checked") ?? (typeof el.checked === "boolean" && /checkbox|radio/.test(el.type ?? "") ? String(el.checked) : null);
      if (checked !== null) node.checked = checked === "true";
      if ("value" in el && typeof el.value === "string" && el.tagName !== "BUTTON") node.value = isSecretField(el, labels) ? "[REDACTED]" : qaScrub(el.value).slice(0, 120);
      if (box.width <= 0 || box.height <= 0) diagnostics.zeroArea.push(ref);
      if (!name) diagnostics.unnamed.push(ref);
    }
    node.box = [Math.round(box.x), Math.round(box.y), Math.round(box.width), Math.round(box.height)];
    nodes.push(node);
    elements.push(el);
  }
  for (const el of [root, ...root.querySelectorAll("*")].slice(0, 2000)) {
    if (exclude(el)) continue;
    // A 1x1 visually hidden label (screen-reader text) always "overflows"; it is not cut-off text anyone sees.
    if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 1) {
      const style = doc.defaultView?.getComputedStyle?.(el);
      if (!style || style.overflowX === "hidden" || style.overflowX === "visible" || el === root) {
        diagnostics.overflow.push({ ref: nodes[elements.indexOf(el)]?.ref ?? null, tag: el.tagName.toLowerCase(), by: el.scrollWidth - el.clientWidth });
        if (diagnostics.overflow.length >= 20) break;
      }
    }
  }
  return { nodes, elements, diagnostics, truncated };
}

const wait = (ms, signal, setTimer, clearTimer) => new Promise((resolve) => {
  if (signal?.aborted) return resolve();
  const handle = setTimer(resolve, ms);
  signal?.addEventListener?.("abort", () => { clearTimer(handle); resolve(); }, { once: true });
});

/**
 * The b4qa_* tools for one policy. `host` holds Buzz's services as this
 * plugin sees them, so tests can pass fakes.
 */
export function createQaTools(policy, host) {
  const {
    navigation, relay, pages, panels, sidebarSections, settingsCards, agents, pluginStatus,
    doc = globalThis.document, setTimer = (run, ms) => globalThis.setTimeout(run, ms), clearTimer = (h) => globalThis.clearTimeout(h),
  } = host;
  const consoleLog = host.consoleLog ?? createQaConsole({ win: host.win ?? globalThis.window, con: host.con ?? globalThis.console });
  // Refs from the last snapshot. Any session change or elevation loss drops them.
  let refs = { sessionId: null, elements: [], scope: "auto", viewer: null, channelId: null };
  // What each part of a run actually did, reported apart so nobody mistakes
  // a run whose screens couldn't be read for a full pass.
  let coverage = null;
  const resetCoverage = () => { coverage = { audit: "not_run", navigation: "not_run", snapshot: "not_run", console: "not_run", act: "not_run", chat: "not_run", screenshot: "not_run", job: "not_run" }; };
  const mark = (part, value) => {
    if (!coverage) return;
    const rank = { not_run: 0, scope_unavailable: 1, refused: 1, failed: 2, ran: 3 };
    if ((rank[value] ?? 0) >= (rank[coverage[part]] ?? 0)) coverage[part] = value;
  };
  const dropRefs = () => { refs = { sessionId: null, elements: [], scope: "auto", viewer: null, channelId: null }; };
  let lastCoverage = null;
  let lastUsability = null;
  let lastJob = null;
  const offEnd = policy.onSessionEnd((summary) => { if (coverage) lastCoverage = { ...coverage }; lastJob = summary?.job ? { job: summary.job, checks: summary.checks, checkTotals: summary.checkTotals } : null; dropRefs(); consoleLog.stop(); });

  const viewer = () => { try { return relay?.snapshot?.()?.viewer ?? null; } catch { return null; } };
  const options = (extra = {}) => ({ viewer: viewer(), ...extra });
  const current = () => { try { return navigation?.snapshot?.()?.entry?.target ?? null; } catch { return null; } };
  /** The channel's kind, from Buzz's own channel list: "channel" for a stream or forum, "dm" for any DM. */
  const channelKind = (channelId) => {
    try {
      const list = relay?.snapshot?.()?.session?.channels?.list?.();
      const found = (list?.channels ?? list ?? []).find?.((channel) => channel.id === channelId || channel.channelId === channelId);
      if (!found) return "unknown";
      if (found.channelType === "dm" || found.channelType === "solo") return "dm";
      if (found.channelType === "stream" || found.channelType === "forum") return "channel";
      return "unknown";
    } catch { return "unknown"; }
  };
  const scopeOfRoute = (target) => {
    if (!target) return { pluginId: null };
    if (target.kind === "page" || target.kind === "plugin") return { pluginId: target.pluginId ?? null };
    if (target.kind === "settings") return { kind: "settings", pluginId: target.pluginId ?? (typeof target.section === "string" && target.section.includes("/") ? target.section.split("/")[0] : `buzz.settings`), section: target.section };
    if (target.kind === "conversation") return { channelId: target.channelId };
    return { pluginId: null };
  };
  const json = (value) => JSON.stringify(value);
  const refuse = (result) => json({ ok: false, ...(result.blocked ? { blocked: result.blocked } : { denied: result.denied }) });

  const listOf = (service) => { try { return service?.snapshot?.() ?? []; } catch { return []; } };
  const registered = (pluginId) => ({
    pages: listOf(pages).filter((entry) => entry.pluginId === pluginId).map((entry) => ({ id: entry.id, title: entry.title ?? null, placement: entry.placement ?? null })),
    panels: listOf(panels).filter((entry) => entry.pluginId === pluginId).map((entry) => ({ id: entry.id, title: entry.title ?? null })),
    settingsCards: listOf(settingsCards).filter((entry) => entry.pluginId === pluginId).map((entry) => ({ id: entry.id, title: entry.title ?? null, section: `${pluginId}/${entry.id}` })),
    sidebarSections: listOf(sidebarSections).filter((entry) => entry.pluginId === pluginId).map((entry) => ({ id: entry.id, title: entry.title ?? null })),
    agentTools: (() => { try { return agents?.tools?.() ?? []; } catch { return []; } })().filter((tool) => tool.pluginId === pluginId)
      .map((tool) => ({ name: tool.name, problems: qaToolProblems(tool) })),
  });

  /** Where a snapshot may look: the workspace showing an in-scope plugin, or the session's own channel. */
  // The community a run started in. If the person switches communities mid-run, every read stops with a clear reason.
  let pinnedOrigin = null;
  const originNow = () => { try { return relay?.snapshot?.()?.origin ?? null; } catch { return null; } };
  const snapshotRoot = (sessionId, scope) => {
    const route = scopeOfRoute(current());
    const active = policy.session();
    if (!active || active.sessionId !== sessionId) return { denied: "no_session" };
    if (pinnedOrigin && originNow() !== pinnedOrigin) return { denied: "community_changed" };
    // Elevated "*" runs may read a side panel (Jobs, Reviews beside a chat) or the topmost dialog (a thread
    // drawer, a pop-up), which Buzz draws outside the main workspace. QA's own surfaces stay out, and so does
    // Settings. panelsShown reports how many side panels are open at once, so stacked panels are a finding.
    if (scope === "panel" || scope === "dialog") {
      if (active.targetPluginIds !== "*") return { denied: "scope_unavailable" };
      if (active.mode === "chat") return { denied: "mode_forbids_ui" };
      if (route.kind === "settings") return { denied: "scope_unavailable" };
      // The same gates as any other read: a settled screen, and beside a conversation only the run's own QA channel, never a DM.
      const settled = (() => { try { return navigation?.snapshot?.()?.status ?? null; } catch { return null; } })();
      if (["failed", "waiting", "pending", "loading", "opening"].includes(settled)) return { denied: "not_settled" };
      if (route.channelId) {
        if (active.mode === "ui") return { denied: "mode_forbids_chat" };
        if (route.channelId !== active.channelId) return { denied: "channel_outside_session" };
        if (channelKind(route.channelId) !== "channel") return { denied: "dm_blocked" };
      }
      const hiddenEl = (el) => {
        if (el.hasAttribute?.("hidden") || el.hasAttribute?.("inert") || el.getAttribute?.("aria-hidden") === "true") return true;
        const style = doc?.defaultView?.getComputedStyle?.(el);
        return style?.display === "none" || style?.visibility === "hidden";
      };
      const isSelf = (el) => qaId(el.getAttribute?.("data-plugin-id")) === QA_SELF_ID;
      // A panel retained under a hidden ancestor (Buzz keeps inactive surfaces mounted) is not on screen.
      const visible = (selector) => [...(doc?.querySelectorAll?.(selector) ?? [])].filter((el) => !concealedUp(el) && !isSelf(el) && !el.closest?.(`[data-plugin-id="${QA_SELF_ID}"]`));
      const dialogs = visible("[role=dialog],[role=alertdialog]");
      const panelsShown = visible("[data-panel-workspace]");
      const root = scope === "dialog" ? dialogs.at(-1) : panelsShown.at(-1);
      if (!root) return { denied: scope === "dialog" ? "no_dialog" : "no_panel" };
      if (scope === "panel" && dialogs.length) return { denied: "covered" };
      if (scope === "dialog") {
        // A dialog over any route can be Settings, identity, a key, leaving a community or QA itself: those stay out.
        const labelledBy = root.getAttribute?.("aria-labelledby");
        const heading = root.querySelectorAll?.("h1,h2,h3,[role=heading]")?.[0];
        const names = [root.getAttribute?.("aria-label"), labelledBy ? doc?.getElementById?.(labelledBy)?.textContent : null, heading?.textContent]
          .filter((value) => typeof value === "string" && value.trim()).map((value) => value.replace(/\s+/g, " ").trim());
        if (names.some((name) => qaIsHardDenied({ label: name }) || /\bsettings\b/i.test(name))) return { denied: "hard_denied" };
        // Buzz gives community confirmations a variable title but keeps their action text even while pending.
        if (root.getAttribute?.("role") === "alertdialog") {
          const buttons = root.querySelectorAll("button");
          if (Array.from(buttons).some((button) => /^(?:Leave community|Remove from this device)$/i.test(button.textContent.trim()))) {
            return { denied: "hard_denied" };
          }
        }
        if ((root.querySelectorAll?.(`[data-plugin-id="${QA_SELF_ID}"]`) ?? []).length) return { denied: "hard_denied" };
      }
      const exclude = (el) => {
        for (let up = el; up && up !== root; up = up.parentElement ?? up.parent ?? null) if (hiddenEl(up) || isSelf(up)) return true;
        return false;
      };
      return { root, route, owner: null, exclude, surface: scope, panelsShown: panelsShown.length };
    }
    const wantChannel = scope === "channel" || (scope === "auto" && route.channelId);
    if (wantChannel) {
      if (active.mode === "ui") return { denied: "mode_forbids_chat" };
      if (!route.channelId || route.channelId !== active.channelId) return { denied: "channel_outside_session" };
      if (channelKind(route.channelId) !== "channel") return { denied: "dm_blocked" };
    } else {
      if (active.mode === "chat") return { denied: "mode_forbids_ui" };
      if (!policy.inScope(sessionId, route.pluginId)) return { denied: "surface_outside_session" };
      if (qaIsHardDenied({ pluginId: route.pluginId, section: route.section })) return { denied: "hard_denied" };
    }
    // Ownership comes only from the host. A container Buzz marks with the
    // plugin's id is the target's own surface; anything inside it marked for
    // another plugin, a nested contribution body or a panel workspace is left
    // out, text included. A route alone says where Buzz landed, not who drew
    // each element under main, so without a host boundary the answer is
    // scope_unavailable, unless the run already covers every surface ("*"),
    // and even then QA's own surfaces and side panels stay out.
    // Hidden or retained surfaces (Buzz keeps other plugins' pages mounted
    // under <Activity mode="hidden">, hidden by display: none) and host
    // dialogs and overlays never count, wherever they sit.
    const concealed = (el) => {
      if (el.hasAttribute?.("hidden") || el.hasAttribute?.("inert") || el.getAttribute?.("aria-hidden") === "true") return true;
      const role = el.getAttribute?.("role");
      if (role === "dialog" || role === "alertdialog") return true;
      const style = doc?.defaultView?.getComputedStyle?.(el);
      return style?.display === "none" || style?.visibility === "hidden";
    };
    const foreign = (el, owner) => {
      const id = el.getAttribute?.("data-plugin-id");
      return concealed(el) || (id && qaId(id) !== owner) || qaId(id) === QA_SELF_ID || el.hasAttribute?.("data-contribution-body") || el.hasAttribute?.("data-panel-workspace");
    };
    // Only a settled screen, not one Buzz is still opening or failed to open.
    const status = (() => { try { return navigation?.snapshot?.()?.status ?? null; } catch { return null; } })();
    if (["failed", "waiting", "pending", "loading", "opening"].includes(status)) return { denied: "not_settled" };
    const workspace = doc?.querySelector?.("[data-main-workspace]") ?? doc?.querySelector?.("main");
    // A dialog over the workspace (Settings, an authorization or review
    // prompt) means the workspace is not what the person sees.
    const openDialogs = [...(doc?.querySelectorAll?.("[role=dialog],[role=alertdialog]") ?? [])].filter((el) => !concealedSelf(el));
    function concealedSelf(el) {
      if (el.hasAttribute?.("hidden")) return true;
      const style = doc?.defaultView?.getComputedStyle?.(el);
      return style?.display === "none" || style?.visibility === "hidden";
    }
    if (!wantChannel) {
      const owner = qaId(route.pluginId);
      const marked = [...(doc?.querySelectorAll?.("[data-plugin-id]") ?? [])]
        .find((el) => qaId(el.getAttribute?.("data-plugin-id")) === owner && el.tagName !== "BUTTON" && el.tagName !== "A");
      // Settings opens in a dialog outside the workspace: only a marked card inside that dialog counts.
      if (marked && route.kind === "settings" && !openDialogs.some((dialog) => contains(dialog, marked))) return { denied: "scope_unavailable" };
      if (marked && route.kind !== "settings" && openDialogs.some((dialog) => !contains(dialog, marked))) return { denied: "covered" };
      if (marked && concealedUp(marked)) return { denied: "scope_unavailable" };
      if (marked) {
        const exclude = (el) => {
          for (let up = el; up && up !== marked; up = up.parentElement ?? up.parent ?? null) if (foreign(up, owner)) return true;
          return false;
        };
        return { root: marked, route, owner, exclude };
      }
    }
    if (active.targetPluginIds !== "*") return { denied: "scope_unavailable" };
    // The shared workspace is never Settings, and never while a dialog covers it.
    if (route.kind === "settings") return { denied: "scope_unavailable" };
    const root = workspace;
    if (!root) return { denied: "nothing_mounted" };
    if (root.hasAttribute?.("inert") || openDialogs.length) return { denied: "covered" };
    const exclude = (el) => {
      for (let up = el; up && up !== root; up = up.parentElement ?? up.parent ?? null) {
        const id = up.getAttribute?.("data-plugin-id");
        if (concealed(up) || qaId(id) === QA_SELF_ID || up.hasAttribute?.("data-panel-workspace")) return true;
      }
      return false;
    };
    return { root, route, owner: null, exclude };
  };
  function concealedUp(el) {
    for (let up = el; up; up = up.parentElement ?? up.parent ?? null) {
      if (up.hasAttribute?.("hidden") || up.hasAttribute?.("inert") || up.getAttribute?.("aria-hidden") === "true") return true;
      const style = doc?.defaultView?.getComputedStyle?.(up);
      if (style?.display === "none" || style?.visibility === "hidden") return true;
    }
    return false;
  }

  /**
   * Which collected entries this session may read: only ones Buzz-side facts
   * tie to a target (an alert inside its marked container, a failed open of
   * its page). A plugin id or title inside free text proves nothing, so window
   * and console entries are only counted, never shown, even under "*".
   */
  const ownedBy = (sessionId) => {
    const active = policy.session();
    if (!active || active.sessionId !== sessionId) return () => false;
    return (entry) => entry.pluginId !== null && entry.pluginId !== QA_SELF_ID
      && (active.targetPluginIds === "*" || active.targetPluginIds.includes(entry.pluginId));
  };
  const unattributed = (sessionId, since = 0) => (policy.isLive(sessionId) ? consoleLog.read({ sinceSeq: since, owned: (entry) => entry.pluginId === null }).length : 0);

  const tools = [
    {
      name: "b4qa_policy",
      description: "Black 4 Plugin QA: what QA allows right now. Shows whether QA is on, whether you may drive it, the mode (standard or elevated, with expiry), allowed channels and test agents, limits, budgets left and the running session. Read only.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      async call(client) { return json(policy.describe(client, options())); },
    },
    {
      name: "b4qa_session_start",
      description: "Black 4 Plugin QA: start a test run. Every run checks whether the plugin breaks (errors, failed screens, layout, tools). Add job and checks to also test whether it does what a Black 4 job says. Standard mode tests one installed plugin (targetPluginId). Elevated Mode, when a person has turned it on, may test several plugins and Buzz surfaces (targetPluginIds, or \"*\"). mode is ui, chat or full; chat and full need channelId, an allowed QA channel.",
      inputSchema: { type: "object", additionalProperties: false, properties: {
        targetPluginId: { type: "string" }, targetPluginIds: { anyOf: [{ type: "array", items: { type: "string" } }, { const: "*" }] },
        mode: { enum: ["ui", "chat", "full"] }, channelId: { type: "string" }, label: { type: "string" },
        claimedAcceptedBy: { type: "string", description: "Pubkey you say accepted the assignment being tested. Recorded only as your claim; verifiedAcceptedBy stays empty until Buzz can confirm it." },
        job: { type: "object", additionalProperties: false, required: ["id"], description: "Optional Black 4 job to test against. Read it first with Black 4's get_standing_work.",
          properties: { id: { type: "string" }, title: { type: "string" } } },
        checks: { type: "array", maxItems: 40, description: "With job: what the job says should be true, one check each, from its goals, instructions and decisions. Mark each with b4qa_check.",
          items: { type: "object", additionalProperties: false, required: ["expect"], properties: { id: { type: "string" }, expect: { type: "string" }, source: { type: "string" } } } },
      } },
      async call(client, _context, args = {}) {
        const result = policy.startSession(client, {
          targetPluginId: args.targetPluginId, targetPluginIds: args.targetPluginIds, mode: args.mode ?? "ui",
          channelId: args.channelId, channelKind: args.channelId ? channelKind(args.channelId) : undefined,
          label: args.label, claimedAcceptedBy: args.claimedAcceptedBy, job: args.job, checks: args.checks, priorRoute: current(),
        }, options());
        if (!result.ok) return refuse(result);
        dropRefs();
        resetCoverage();
        pinnedOrigin = originNow();
        consoleLog.start();
        return json(result);
      },
    },
    {
      name: "b4qa_session_end",
      description: "Black 4 Plugin QA: end your test run and get its summary. Buzz goes back to where the person was unless restoreRoute is false.",
      inputSchema: { type: "object", required: ["sessionId"], additionalProperties: false, properties: { sessionId: { type: "string" }, restoreRoute: { type: "boolean" } } },
      async call(client, _context, args = {}) {
        const errors = consoleLog.read({ level: "error", owned: ownedBy(args.sessionId) }).length;
        const result = policy.endSession(client, args.sessionId, { restoreRoute: args.restoreRoute !== false });
        if (!result.ok) return refuse(result);
        const { priorRoute: _route, ...summary } = result.summary;
        const ran = coverage ?? { audit: "not_run", navigation: "not_run", snapshot: "not_run", console: "not_run", act: "not_run", chat: "not_run", screenshot: "not_run", job: "not_run" };
        coverage = null;
        return json({ ok: true, summary: { ...summary, consoleErrors: errors, coverage: ran } });
      },
    },
    {
      name: "b4qa_audit_plugin",
      description: "Black 4 Plugin QA: check any installed plugin. Reports whether it is installed, enabled and active, its revision, the pages, panels, sidebar sections and agent tools it registered, and problems in its tool names and schemas. Read only. To measure a reload, call Buzz's plugin_reload yourself, then audit again.",
      inputSchema: { type: "object", required: ["pluginId"], additionalProperties: false, properties: { sessionId: { type: "string" }, pluginId: { type: "string" }, reload: { type: "boolean" } } },
      async call(client, _context, args = {}) {
        const pluginId = qaId(args.pluginId);
        const allowed = policy.authorize(client, options());
        if (!allowed.ok) { policy.recordError("audit_plugin", allowed.denied, client); return refuse(allowed); }
        if (!pluginId) return refuse({ denied: "plugin_required" });
        if (args.reload === true && pluginId === QA_SELF_ID) { policy.recordError("audit_plugin", "self_reload", client); return refuse({ denied: "self_reload" }); }
        if (args.sessionId) {
          const held = policy.holds(client, args.sessionId, options());
          if (!held.ok) return refuse(held);
          if (!policy.inScope(args.sessionId, pluginId)) return refuse({ denied: "surface_outside_session" });
        }
        let installed = null;
        try { installed = (await client?.plugins?.list?.())?.plugins?.find?.((plugin) => plugin.id === pluginId) ?? null; } catch { installed = null; }
        const revision = installed?.revision ?? null;
        let active = null;
        try { active = revision && pluginStatus?.isActive ? pluginStatus.isActive(pluginId, revision) : (pluginStatus?.on?.(pluginId) ?? null); } catch { active = null; }
        const parts = registered(pluginId);
        if (args.sessionId) mark("audit", "ran");
        const toolProblems = parts.agentTools.filter((tool) => tool.problems.length);
        const prefixed = parts.agentTools.filter((tool) => !tool.name.startsWith(pluginId.split(".").pop().replace(/[^a-z0-9]/g, "")));
        return json({
          ok: true, pluginId, installed: !!installed, enabled: installed?.enabled ?? null, bundled: installed?.bundled ?? null, revision, active,
          // Where it was installed from (release link, Git branch or local folder), so a run can tell staging from stable from a local copy.
          // A local folder's path stays on this computer.
          source: qaInstallSource(installed?.source),
          registered: parts,
          checks: {
            registersSomething: parts.pages.length + parts.panels.length + parts.settingsCards.length + parts.sidebarSections.length + parts.agentTools.length > 0,
            toolProblems, toolsWithoutPluginPrefix: prefixed.map((tool) => tool.name),
          },
          reload: args.reload === true ? { status: "not_available_to_plugins", next: `Call plugin_reload with id ${pluginId}, then call b4qa_audit_plugin and b4qa_console again.` } : undefined,
          recentErrors: args.sessionId && policy.isLive(args.sessionId) ? consoleLog.read({ level: "error", owned: (entry) => ownedBy(args.sessionId)(entry) && entry.pluginId === pluginId }).slice(-10) : undefined,
          unattributedCount: args.sessionId && policy.isLive(args.sessionId) ? unattributed(args.sessionId) : undefined,
        });
      },
    },
    {
      name: "b4qa_open",
      description: "Black 4 Plugin QA: open a surface inside your test run and wait for it to settle. kind plugin_page (pluginId, pageId), settings_card (pluginId, cardId), panel (panel, channelId) or channel (channelId, an allowed QA channel).",
      inputSchema: { type: "object", required: ["sessionId", "kind"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, kind: { enum: ["plugin_page", "panel", "settings_card", "channel"] },
        pluginId: { type: "string" }, pageId: { type: "string" }, cardId: { type: "string" }, panel: { type: "string" }, channelId: { type: "string" },
        waitMs: { type: "integer", minimum: 0, maximum: 5000 },
      } },
      async call(client, _context, args = {}) {
        const sessionId = args.sessionId;
        // Who is asking comes first, so an outsider learns nothing about the session.
        const held = policy.holds(client, sessionId, options());
        if (!held.ok) { policy.recordError("open", held.denied, client); return refuse(held); }
        if (pinnedOrigin && originNow() !== pinnedOrigin) { policy.recordError("open", "community_changed", client); return refuse({ denied: "community_changed" }); }
        const pluginId = qaId(args.pluginId);
        const need = { plugin_page: ["pluginId"], settings_card: ["pluginId", "cardId"], panel: ["pluginId", "panel"], channel: ["channelId"] }[args.kind];
        if (!need) return refuse({ denied: "bad_kind" });
        const missing = need.find((field) => typeof args[field] !== "string" || !args[field].trim());
        if (missing) return refuse({ denied: `${missing}_required` });
        let check;
        let target;
        let panelOpen = null;
        if (args.kind === "channel") {
          check = { kind: "chat", channelId: args.channelId, channelKind: channelKind(args.channelId) };
          target = { version: 1, kind: "conversation", scope: viewerScope(), channelId: args.channelId };
        } else if (args.kind === "plugin_page") {
          check = { kind: "ui", target: { pluginId, pageId: args.pageId } };
          // "plugin" opens the plugin's main page when no page is named, so a plugin can be tested by its id alone.
          target = args.pageId ? { version: 1, kind: "page", pluginId, pageId: args.pageId } : { version: 1, kind: "plugin", pluginId };
        } else if (args.kind === "settings_card") {
          const section = `${pluginId}/${args.cardId}`;
          check = { kind: "ui", target: { pluginId, section } };
          target = { version: 1, kind: "settings", section };
        } else {
          check = { kind: "ui", target: { pluginId, panel: args.panel } };
          if (args.channelId) {
            // A panel opened beside a channel must sit beside the run's own QA channel.
            const active = policy.session();
            if (active.mode === "ui") return refuse({ denied: "mode_forbids_chat" });
            if (channelKind(args.channelId) !== "channel") return refuse({ denied: channelKind(args.channelId) === "dm" ? "dm_blocked" : "channel_kind_unknown" });
            if (args.channelId !== active.channelId) return refuse({ denied: "channel_outside_session" });
          }
          panelOpen = { target: args.panel, channelId: args.channelId };
        }
        if (check.target && qaIsHardDenied(check.target)) { policy.recordError("open", "hard_denied", client); return refuse({ denied: "hard_denied" }); }
        if (check.kind === "ui" && !policy.inScope(sessionId, pluginId)) {
          policy.recordError("open", "surface_outside_session", client);
          return refuse({ denied: "surface_outside_session" });
        }
        const allowed = policy.checkAction(client, { sessionId, tool: "open", ...check }, options());
        if (!allowed.ok) return refuse(allowed);
        dropRefs();
        const signal = AbortSignal.any ? AbortSignal.any([allowed.signal, client?.signal].filter(Boolean)) : allowed.signal;
        let opened;
        try {
          opened = panelOpen ? { status: panels?.requestOpen?.(panelOpen) ? "opened" : "failed", reason: "unavailable" } : await navigation.open(target);
        } catch (error) { policy.recordError("open", error, client); return refuse({ denied: "open_failed" }); }
        await wait(Math.min(5000, Math.max(0, Number(args.waitMs ?? 300))), signal, setTimer, clearTimer);
        // Elevation or the session may have ended while Buzz navigated: return nothing from a surface no longer in reach.
        if (!policy.isLive(sessionId)) { dropRefs(); return refuse({ denied: "session_ended" }); }
        if (check.kind === "ui" && !policy.inScope(sessionId, pluginId)) { dropRefs(); return refuse({ denied: "surface_outside_session" }); }
        const status = navigation?.snapshot?.()?.status ?? null;
        mark("navigation", opened?.status === "failed" ? "failed" : "ran");
        if (opened?.status === "failed") consoleLog.note("error", "open", `Could not open: ${opened.reason ?? "unknown"}`, check.kind === "ui" ? pluginId : null);
        return json({ ok: opened?.status !== "failed", status: opened?.status ?? null, reason: opened?.reason ?? null, navigation: status, budgets: policy.budgets() });
      },
    },
    {
      name: "b4qa_snapshot",
      description: "Black 4 Plugin QA: what is on screen in your test run. Returns interactive elements and headings with refs (e1, e2...), secret values redacted, the theme, and usability problems (overflow, zero-size targets, unnamed controls, visible errors). Refs last until the next open or snapshot.",
      inputSchema: { type: "object", required: ["sessionId"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, scope: { enum: ["auto", "plugin", "channel", "panel", "dialog"], description: "panel (a side panel) and dialog (the topmost pop-up or thread drawer) need an Elevated \"*\" run." }, maxNodes: { type: "integer", minimum: 10, maximum: 400 },
      } },
      async call(client, _context, args = {}) {
        const allowed = policy.authorize(client, options());
        if (!allowed.ok) return refuse(allowed);
        const held = policy.holds(client, args.sessionId, options());
        if (!held.ok) { dropRefs(); return refuse(held); }
        const place = snapshotRoot(args.sessionId, args.scope ?? "auto");
        if (place.denied) { dropRefs(); mark("snapshot", place.denied === "scope_unavailable" ? "scope_unavailable" : "refused"); policy.recordError("snapshot", place.denied, client); return refuse(place); }
        const shot = qaSnapshotDom(place.root, { doc, maxNodes: args.maxNodes, exclude: place.exclude });
        // Check again after reading the screen: if the run or its reach ended, nothing leaves.
        if (!policy.isLive(args.sessionId) || (place.route.pluginId && !policy.inScope(args.sessionId, place.route.pluginId) && !place.route.channelId)) {
          dropRefs();
          return refuse({ denied: "session_ended" });
        }
        refs = { sessionId: args.sessionId, elements: shot.elements, scope: args.scope ?? "auto", viewer: viewer(), channelId: place.route.channelId ?? null };
        mark("snapshot", "ran");
        lastUsability = { at: Date.now(), route: place.route, theme: doc?.documentElement?.getAttribute?.("data-color-mode") ?? null,
          width: Math.round(place.root.getBoundingClientRect?.()?.width ?? 0), nodes: shot.nodes.length, overflow: shot.diagnostics.overflow.length,
          zeroArea: shot.diagnostics.zeroArea.length, unnamed: shot.diagnostics.unnamed.length, alerts: shot.diagnostics.alerts.length };
        // Only an alert inside a host-marked target container is the target's.
        if (place.owner) for (const alert of shot.diagnostics.alerts) consoleLog.note("error", "alert", alert, place.owner);
        const theme = doc?.documentElement?.getAttribute?.("data-color-mode") ?? null;
        return json({ ok: true, route: place.route, scope: place.owner ? "host_container" : (place.surface ?? "all_surfaces"), ...(place.surface === "panel" ? { panelsShown: place.panelsShown } : {}), theme, nodes: shot.nodes, truncated: shot.truncated, diagnostics: shot.diagnostics });
      },
    },
    {
      name: "b4qa_console",
      description: "Black 4 Plugin QA: errors and warnings collected during your test run: page errors, unhandled rejections, error boundaries and alerts seen on screen, and console.error or console.warn. Use sinceSeq to read only new entries.",
      inputSchema: { type: "object", required: ["sessionId"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, sinceSeq: { type: "integer", minimum: 0 }, level: { enum: ["error", "warn", "all"] },
      } },
      async call(client, _context, args = {}) {
        const allowed = policy.authorize(client, options());
        if (!allowed.ok) return refuse(allowed);
        const held = policy.holds(client, args.sessionId, options());
        if (!held.ok) return refuse(held);
        const entries = consoleLog.read({ sinceSeq: args.sinceSeq ?? 0, level: args.level ?? "all", owned: ownedBy(args.sessionId) });
        if (!policy.isLive(args.sessionId)) return refuse({ denied: "session_ended" });
        mark("console", "ran");
        return json({ ok: true, entries, unattributedCount: unattributed(args.sessionId, args.sinceSeq ?? 0), lastSeq: consoleLog.lastSeq });
      },
    },
    {
      name: "b4qa_check",
      description: "Black 4 Plugin QA: mark one of your run's job checks pass, fail or not_checked, with the evidence (what you saw, which tool showed it). Spends no budget. When the run ends, post its summary to the job with Black 4's record_job_activity.",
      inputSchema: { type: "object", required: ["sessionId", "checkId", "result"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, checkId: { type: "string" }, result: { enum: ["pass", "fail", "not_checked"] }, evidence: { type: "string", maxLength: 500 },
      } },
      async call(client, _context, args = {}) {
        const result = policy.recordCheck(client, args, options());
        if (!result.ok) return refuse(result);
        // Coverage counts the job as tested only once a check was actually verified.
        if (result.check.result !== "not_checked") mark("job", "ran");
        return json(result);
      },
    },
  ];
  tools.push(...qaActTools({
    policy, host, doc, setTimer, clearTimer, consoleLog, options, viewer, channelKind, snapshotRoot, ownedBy, unattributed, mark, json, refuse,
    refs: () => refs, dropRefs, current, scopeOfRoute,
    sameCommunity: () => !pinnedOrigin || originNow() === pinnedOrigin,
  }));

  function viewerScope() {
    try {
      // Buzz's relay snapshot gives `scope` as its "origin:viewer" storage key, not a
      // navigation scope; navigation wants exactly { viewer, communityOrigin }.
      const snap = relay?.snapshot?.();
      return snap?.viewer && snap?.origin ? { viewer: snap.viewer, communityOrigin: snap.origin } : undefined;
    } catch { return undefined; }
  }

  return {
    tools,
    /** The element behind a ref, only for the live session that took the snapshot. M3's act uses this. */
    element(client, sessionId, ref) {
      if (!policy.holds(client, sessionId, options()).ok || refs.sessionId !== sessionId) return null;
      const index = /^e(\d+)$/.exec(String(ref ?? ""))?.[1];
      return index ? refs.elements[Number(index) - 1] ?? null : null;
    },
    /** What the last finished run covered, for the dashboard. */
    lastCoverage: () => lastCoverage,
    /** The latest snapshot's usability figures, for the dashboard scorecard. */
    lastUsability: () => lastUsability,
    /** The last run's job and its checks, for the dashboard. */
    lastJob: () => lastJob,
    dispose() { offEnd(); dropRefs(); consoleLog.stop(); },
  };
}
