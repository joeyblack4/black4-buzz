// Black 4 Plugin QA, Milestone 3: acting on screen and in chat. Every action
// re-checks, at the moment it fires, everything a snapshot showed: the run,
// the caller, the screen, the element, the channel, the budgets and, for
// anything that writes through a connection, who will execute it and with
// what grant. Nothing is spent and no event fires when any check fails.

export const QA_ACTIONS = Object.freeze(["click", "type", "clear", "toggle", "select", "scroll", "key", "hover"]);
/** Actions that can change something. Without a trusted host classification of the control they never fire, in either mode. */
export const QA_MUTATING = Object.freeze(["click", "type", "clear", "toggle", "select", "key"]);
const QA_SEND_LABEL = /^(send|post|submit)\b/i;
const QA_HEX = /^[0-9a-f]{64}$/;

function qaActTools(k) {
  const { policy, host, doc, setTimer, clearTimer, consoleLog, options, viewer, channelKind, snapshotRoot, ownedBy, unattributed, mark, json, refuse, refs } = k;
  const sameCommunity = k.sameCommunity ?? (() => true);
  const view = doc?.defaultView ?? globalThis;
  const upOf = (el) => el?.parentElement ?? el?.parent ?? null;
  const inside = (outer, el) => { for (let up = el; up; up = upOf(up)) if (up === outer) return true; return false; };
  const isTextbox = (el) => el && (el.tagName === "TEXTAREA" || (el.tagName === "INPUT" && !/^(checkbox|radio|button|submit|range|color|file)$/i.test(el.getAttribute?.("type") ?? ""))
    || el.getAttribute?.("contenteditable") === "true" || el.getAttribute?.("role") === "textbox");
  const labelOf = (el) => (el.getAttribute?.("aria-label") ?? el.getAttribute?.("title") ?? el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  // A button in a form with no type is a submit button, as HTML defines it.
  const isSend = (el) => el && (el.getAttribute?.("type") === "submit" || QA_SEND_LABEL.test(labelOf(el))
    || (el.tagName === "BUTTON" && el.getAttribute?.("type") == null && !!el.closest?.("form")));
  const channelOf = (channelId) => {
    try {
      const list = host.relay?.snapshot?.()?.session?.channels?.list?.();
      return (list?.channels ?? list ?? []).find?.((channel) => channel.id === channelId || channel.channelId === channelId) ?? null;
    } catch { return null; }
  };
  /**
   * The grant for a chat send, from Buzz's own channel record: the sender is a
   * member who may write, and every agent it mentions is on the roster. An
   * unknown roster is a refusal, never a pass.
   */
  const chatGrant = (channelId, sender, targets = []) => {
    const channel = channelOf(channelId);
    if (!channel) return { ok: false, reason: "channel_unknown" };
    if (channel.archived || channel.readOnly) return { ok: false, reason: "channel_read_only" };
    if (channel.cached) return { ok: false, reason: "roster_cached" };
    if (!Array.isArray(channel.members)) return { ok: false, reason: "roster_unknown" };
    if (!channel.members.map((key) => String(key).toLowerCase()).includes(sender)) return { ok: false, reason: "sender_not_member" };
    for (const target of targets) if (!channel.members.map((key) => String(key).toLowerCase()).includes(target)) return { ok: false, reason: "target_not_member" };
    return { ok: true };
  };
  /**
   * Who will execute a write and with what grant, asked of the host at
   * dispatch. `host.resolveExecution` is the only source: a test's own claim
   * never counts. `undefined` means no resolver covers this plugin.
   */
  const execution = (request) => {
    try { return host.resolveExecution?.(request); } catch { return null; }
  };
  const fire = (el, type, kind, init = {}) => {
    const Ctor = view?.[kind] ?? view?.Event;
    const event = Ctor ? new Ctor(type, { bubbles: true, cancelable: true, composed: true, ...init }) : { type, bubbles: true, ...init };
    el.dispatchEvent?.(event);
  };
  const setValue = (el, value) => {
    if (el.getAttribute?.("contenteditable") === "true") { el.textContent = value; return; }
    const proto = el.tagName === "TEXTAREA" ? view?.HTMLTextAreaElement?.prototype : el.tagName === "SELECT" ? view?.HTMLSelectElement?.prototype : view?.HTMLInputElement?.prototype;
    // React tracks the value it last wrote: the prototype's setter makes the change visible to it.
    const setter = proto ? Object.getOwnPropertyDescriptor(proto, "value")?.set : undefined;
    if (setter) setter.call(el, value); else el.value = value;
  };
  /** "Meta+[" or "Cmd+Shift+K" into a key and its modifiers. A lone "+" is the plus key. */
  const parseChord = (value) => {
    const raw = String(value ?? "Enter");
    const parts = raw.length > 1 && raw.endsWith("++") ? [...raw.slice(0, -2).split("+"), "+"] : raw === "+" ? ["+"] : raw.split("+");
    const key = parts.pop() || "Enter";
    const mods = { metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };
    for (const part of parts) {
      const name = part.trim().toLowerCase();
      if (["meta", "cmd", "command"].includes(name)) mods.metaKey = true;
      else if (["ctrl", "control"].includes(name)) mods.ctrlKey = true;
      else if (["alt", "option", "opt"].includes(name)) mods.altKey = true;
      else if (name === "shift") mods.shiftKey = true;
    }
    return { key, ...mods };
  };
  /** The element itself, or the nearest ancestor inside the run's surface, that can actually scroll vertically. */
  const scrollTarget = (el, root) => {
    for (let up = el; up && (!root || inside(root, up)); up = upOf(up)) {
      const style = view?.getComputedStyle?.(up);
      const scrollable = !style || /(auto|scroll|overlay)/.test(style.overflowY ?? "");
      if (scrollable && up.scrollHeight > up.clientHeight + 1 && typeof up.scrollBy === "function") return up;
      if (up === root) break;
    }
    return null;
  };
  const dispatch = (el, action, value, root) => {
    el.focus?.();
    switch (action) {
      case "hover": fire(el, "pointerover", "PointerEvent"); fire(el, "mouseover", "MouseEvent"); fire(el, "mouseenter", "MouseEvent", { bubbles: false }); return;
      case "click": case "toggle":
        fire(el, "pointerdown", "PointerEvent"); fire(el, "mousedown", "MouseEvent"); fire(el, "pointerup", "PointerEvent"); fire(el, "mouseup", "MouseEvent"); fire(el, "click", "MouseEvent"); return;
      case "type": case "clear": setValue(el, action === "clear" ? "" : String(value ?? "")); fire(el, "input", "InputEvent"); fire(el, "change", "Event"); return;
      case "select":
        if (el.tagName === "SELECT") { setValue(el, String(value ?? "")); fire(el, "input", "InputEvent"); fire(el, "change", "Event"); }
        else { fire(el, "pointerdown", "PointerEvent"); fire(el, "click", "MouseEvent"); }
        return;
      case "scroll": {
        // The ref is often a row inside the list, not the list: scroll whatever actually scrolls, and say how far it moved.
        // With no measurable scroller (layout not known yet), fall back to the element itself, as before.
        const target = scrollTarget(el, root) ?? (typeof el.scrollBy === "function" ? el : null);
        if (!target) { el.scrollIntoView?.(); return { scrolled: false }; }
        const before = target.scrollTop ?? 0;
        target.scrollBy({ top: Number(value) || 200 });
        fire(target, "scroll", "Event", { bubbles: false });
        const after = Math.round(target.scrollTop ?? 0);
        // A real browser gives every element scrollBy, so only movement counts as a scroll.
        return { scrolled: after !== Math.round(before), before: Math.round(before), after };
      }
      case "key": { const chord = parseChord(value); for (const type of ["keydown", "keypress", "keyup"]) fire(el, type, "KeyboardEvent", chord); return { key: chord.key, metaKey: chord.metaKey, ctrlKey: chord.ctrlKey, altKey: chord.altKey, shiftKey: chord.shiftKey }; }
      default:
    }
  };
  const waitFor = (ms, signal) => new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const handle = setTimer(resolve, ms);
    signal?.addEventListener?.("abort", () => { clearTimer(handle); resolve(); }, { once: true });
  });
  const block = (client, reason, extra = {}, tool = "act") => {
    policy.recordRefusal(tool, extra.blocked ? "blocked" : "denied", reason, client);
    return json({ ok: false, ...(extra.blocked ? { blocked: reason } : { denied: reason }), ...extra.out });
  };

  return [
    {
      name: "b4qa_act",
      description: "Black 4 Plugin QA: act on an element from your latest b4qa_snapshot (ref e1, e2...). action: click, type, clear, toggle, select, scroll, key or hover. Everything is checked again when it fires. Set writes: true, or expect, for anything that writes through a connection: it runs only when Buzz can confirm who executes it with a live grant. Mentions in chat go through b4qa_chat_send.",
      inputSchema: { type: "object", required: ["sessionId", "ref", "action"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, ref: { type: "string" }, action: { enum: QA_ACTIONS }, value: { type: "string" },
        waitMs: { type: "integer", minimum: 0, maximum: 5000 }, writes: { type: "boolean" },
        expect: { type: "object", additionalProperties: false, properties: { skill: { type: "string" }, operation: { type: "string" }, accountId: { type: "string" }, connectionScope: { type: "string" } } },
      } },
      async call(client, _context, args = {}) {
        const sessionId = args.sessionId;
        const held = policy.holds(client, sessionId, options());
        if (!held.ok) return block(client, held.denied);
        if (!QA_ACTIONS.includes(args.action)) return block(client, "bad_action");
        const taken = refs();
        const index = /^e(\d+)$/.exec(String(args.ref ?? ""))?.[1];
        const el = taken.sessionId === sessionId && index ? taken.elements[Number(index) - 1] : null;
        if (!el) return block(client, "stale_ref");
        if (taken.viewer !== viewer()) return block(client, "viewer_changed");
        // The screen as it is now, not as it was at snapshot time.
        const place = snapshotRoot(sessionId, taken.scope);
        if (place.denied) return block(client, place.denied);
        if (el.isConnected === false || !inside(place.root, el)) return block(client, "stale_ref");
        if (place.exclude(el)) return block(client, "outside_scope");
        const label = labelOf(el);
        if (qaIsHardDenied({ label })) return block(client, "hard_denied");
        const pluginId = place.route.pluginId ?? null;
        const channelId = place.route.channelId ?? null;
        // Writes through a connection: the host names the executor and its grant before the first event, or nothing fires.
        // The grant is bound to this exact control and operation, asked of the host now.
        // The host classifies the control: undefined means unclassified, { write: false } a control that writes nothing,
        // anything else a write that needs a named executor and a live grant bound to this operation.
        const exec = pluginId ? execution({ pluginId, viewer: viewer(), driver: String(client?.pubkey ?? client?.key ?? "").toLowerCase(), action: args.action,
          ref: args.ref, control: label, element: el, expect: args.expect ?? null, operation: args.expect?.operation ?? null,
          accountId: args.expect?.accountId ?? null, connectionScope: args.expect?.connectionScope ?? null }) : undefined;
        const declared = args.writes === true || !!args.expect;
        // An unclassified control might save through the signed-in person's connection: it never fires a
        // changing action, in Standard or Staff Elevated Mode. Hover and scroll change nothing.
        // The one exception is the person's own opt-in during Staff Elevated Mode: the action then runs with
        // the signed-in person's access and is logged as a UI test under that session, never as a verified agent grant.
        let unverifiedUi = false;
        // A side panel or dialog has no plugin route, so its controls are unclassified too.
        if ((pluginId || place.surface) && exec === undefined && !declared && QA_MUTATING.includes(args.action)) {
          const session = policy.session();
          if (!(session?.elevated && policy.elevation()?.unclassifiedActions)) return block(client, "scope_unavailable", { out: { next: "This control is not classified by the host yet." } });
          unverifiedUi = true;
        }
        let grant;
        let executionIdentity;
        if ((exec !== undefined && exec?.write !== false) || declared) {
          if (!exec?.pubkey) return block(client, "ambiguous_execution_identity", { blocked: true, out: { expect: args.expect ?? null } });
          if (exec.grant?.ok !== true) return block(client, "not_granted", { out: { grantReason: exec.grant?.reason ?? null } });
          // A grant for another operation, executor or connection is no grant for this one.
          // The grant must name the operation, executor and connection in full, and each must match what the
          // host itself says this control does, who runs it and through which connection. expect only adds a check.
          const bound = exec.grant.binding;
          if (!bound || !bound.operation || !bound.executor || !bound.connectionScope || !exec.operation || !exec.connectionScope) return block(client, "grant_incomplete");
          if (bound.operation !== exec.operation || bound.executor !== exec.pubkey || bound.connectionScope !== exec.connectionScope
            || ((bound.connectionId != null || exec.connectionId != null) && bound.connectionId !== exec.connectionId)) return block(client, "grant_mismatch");
          if (args.expect?.operation != null && args.expect.operation !== exec.operation) return block(client, "execution_identity_mismatch", { blocked: true, out: { expect: args.expect } });
          for (const field of ["accountId", "connectionScope"]) {
            if (args.expect?.[field] != null && exec[field] !== args.expect[field]) return block(client, "execution_identity_mismatch", { blocked: true, out: { expect: args.expect } });
          }
          grant = exec.grant;
          executionIdentity = { pubkey: exec.pubkey };
        }
        let check;
        if (channelId) {
          // A chord such as Meta+Enter still sends: judge the key, not the text.
          const enter = args.action === "key" && /^(Enter|NumpadEnter)$/.test(parseChord(args.value).key);
          const submits = enter || ((args.action === "click" || args.action === "toggle") && isSend(el));
          // The Buzz composer posts as the signed-in person, not the driver: QA never sends as a person.
          // A side panel beside the chat is not the composer; a thread drawer (dialog) does hold one.
          if (submits && place.surface !== "panel") return block(client, "use_b4qa_chat_send", { out: { next: "Send QA messages with b4qa_chat_send, which posts as you, the driver." } });
          check = { kind: "chat", channelId, channelKind: channelKind(channelId), grant };
        } else check = { kind: "ui", target: { pluginId, label }, grant };
        if (unverifiedUi) executionIdentity = { pubkey: viewer() };
        // Who carried the action out, so a UI check under the person's session never reads as a verified agent grant.
        const attribution = unverifiedUi ? "staff_viewer_session_unclassified" : grant ? "agent_connection_verified" : "no_write_classified";
        const allowed = policy.checkAction(client, { sessionId, tool: "act", ...check, executionIdentity, attribution }, options());
        if (!allowed.ok) return refuse(allowed);
        const since = consoleLog.lastSeq;
        const before = unattributed(sessionId);
        const effect = dispatch(el, args.action, args.value, place.root);
        mark("act", "ran");
        const signal = AbortSignal.any ? AbortSignal.any([allowed.signal, client?.signal].filter(Boolean)) : allowed.signal;
        await waitFor(Math.min(5000, Math.max(0, Number(args.waitMs ?? 300))), signal);
        if (!policy.isLive(sessionId)) return json({ ok: true, fired: true, ended: true });
        const after = snapshotRoot(sessionId, taken.scope);
        const visible = !after.denied && inside(after.root, el) && !after.exclude(el);
        const secret = visible && isSecretField(el, fieldLabels(el, doc, after.root, after.exclude));
        return json({
          ok: true, fired: true, action: args.action, ref: args.ref, executionAttribution: attribution, ...(effect ? { effect } : {}),
          after: { connected: el.isConnected !== false, value: visible && "value" in el && typeof el.value === "string" ? (secret ? "[REDACTED]" : qaScrub(el.value).slice(0, 120)) : undefined,
            checked: visible ? el.getAttribute?.("aria-checked") ?? (typeof el.checked === "boolean" ? String(el.checked) : undefined) : undefined },
          newErrors: consoleLog.read({ sinceSeq: since, owned: ownedBy(sessionId) }),
          newUnattributed: unattributed(sessionId) - before,
          budgets: policy.budgets(),
        });
      },
    },
    {
      name: "b4qa_screenshot",
      description: "Black 4 Plugin QA: a PNG of the verified surface in your run, drawn in-process. Only what b4qa_snapshot may read appears; secrets are scrubbed and images, video, frames and CSS backgrounds become grey placeholders. Costs one action. Where this Buzz cannot export the picture, it says so.",
      inputSchema: { type: "object", required: ["sessionId"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, scope: { enum: ["auto", "plugin", "channel", "panel", "dialog"] }, maxWidth: { type: "integer", minimum: 200, maximum: 1920 },
      } },
      async call(client, _context, args = {}) {
        const sessionId = args.sessionId;
        const held = policy.holds(client, sessionId, options());
        if (!held.ok) return block(client, held.denied, {}, "screenshot");
        const place = snapshotRoot(sessionId, args.scope ?? "auto");
        if (place.denied) { mark("screenshot", place.denied === "scope_unavailable" ? "scope_unavailable" : "refused"); return block(client, place.denied, {}, "screenshot"); }
        const check = place.route.channelId ? { kind: "chat", channelId: place.route.channelId, channelKind: channelKind(place.route.channelId) } : { kind: "ui", target: { pluginId: place.route.pluginId } };
        // Nothing to draw costs nothing: a zero-size or broken box is refused before any budget is spent.
        const box = place.root.getBoundingClientRect?.() ?? { width: 0, height: 0 };
        if (!Number.isFinite(box.width) || !Number.isFinite(box.height) || box.width <= 0 || box.height <= 0) {
          mark("screenshot", "failed");
          return block(client, "capture_unavailable", { out: { reason: "empty_surface" } }, "screenshot");
        }
        const allowed = policy.checkAction(client, { sessionId, tool: "screenshot", ...check }, options());
        if (!allowed.ok) return refuse(allowed);
        const { clone, report } = qaPrepareCapture(place.root, { doc, exclude: place.exclude });
        let data;
        try {
          data = await (host.rasterize ?? qaRasterize)(clone, { doc, width: box.width, height: box.height, maxWidth: args.maxWidth ?? 1280 });
        } catch (error) {
          mark("screenshot", "failed");
          policy.recordError("screenshot", error, client);
          return json({ ok: false, denied: "capture_unavailable", reason: String(error?.message ?? error), next: "This webview will not export the picture. Use b4qa_snapshot, or take the screenshot by hand." });
        }
        // Check again after drawing: if the run or its reach ended, the picture stays here.
        const afterHold = policy.holds(client, sessionId, options());
        const afterPlace = afterHold.ok ? snapshotRoot(sessionId, args.scope ?? "auto") : null;
        if (!afterHold.ok || afterPlace.denied) {
          const denied = !afterHold.ok ? (afterHold.denied === "no_session" ? "session_ended" : afterHold.denied) : afterPlace.denied;
          mark("screenshot", denied === "scope_unavailable" ? "scope_unavailable" : "refused");
          return block(client, denied, {}, "screenshot");
        }
        mark("screenshot", "ran");
        return { data, type: "image/png", text: JSON.stringify({ ok: true, route: place.route, removed: report,
          ...(report.embeddedViews ? { note: `${report.embeddedViews} live embedded view(s) show as grey boxes here. That is the screenshot, not a blank page: check them by eye.` } : {}),
          budgets: policy.budgets() }) };
      },
    },
    {
      name: "b4qa_chat_send",
      description: "Black 4 Plugin QA: post one message as you in your run's QA channel. Mention test agents by pubkey in mentions, never with @ in the text. Each agent mentioned costs one chat send; the whole message is refused if any limit would be passed.",
      inputSchema: { type: "object", required: ["sessionId", "text"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, text: { type: "string", maxLength: 2000 }, mentions: { type: "array", items: { type: "string" }, maxItems: 10 },
      } },
      async call(client, _context, args = {}) {
        const sessionId = args.sessionId;
        const held = policy.holds(client, sessionId, options());
        if (!held.ok) return block(client, held.denied);
        const active = policy.session();
        if (active.mode === "ui") return block(client, "mode_forbids_chat");
        if (!sameCommunity()) return block(client, "community_changed", {}, "chat_send");
        const text = String(args.text ?? "").trim();
        if (!text) return block(client, "text_required");
        if (/@\S/.test(text) || /nostr:(npub|nprofile)1/i.test(text)) return block(client, "mention_in_text", {}, "chat_send");
        const mentions = [...new Set((Array.isArray(args.mentions) ? args.mentions : []).map((key) => String(key).trim().toLowerCase()))];
        if (mentions.some((key) => !QA_HEX.test(key))) return block(client, "mention_unknown");
        const sender = String(client?.pubkey ?? client?.key ?? "").toLowerCase();
        const channelId = active.channelId;
        // Only a guarded publish: the last check, right before signing, re-runs the caller, the run and the
        // fresh roster. A host without one cannot promise that, so the send is unsupported.
        if (typeof client.publishChecked !== "function") return block(client, "publish_checked_unsupported", { out: { next: "This Buzz has no guarded publish for agent tools." } }, "chat_send");
        const allowed = policy.checkAction(client, {
          sessionId, tool: "chat_send", kind: "chat", channelId, channelKind: channelKind(channelId), trigger: true,
          mentions: mentions.map((pubkey) => ({ pubkey })), grant: chatGrant(channelId, sender, mentions),
        }, options());
        if (!allowed.ok) return refuse(allowed);
        const current = () => policy.holds(client, sessionId, options()).ok && sameCommunity() && chatGrant(channelId, sender, mentions).ok
          && mentions.every((key) => policy.settings().allowedTargetAgentPubkeys.includes(key))
          && String(client?.pubkey ?? client?.key ?? "").toLowerCase() === sender;
        let event;
        try {
          event = await client.publishChecked({ kind: 9, content: text, tags: [["h", channelId], ...mentions.map((pubkey) => ["p", pubkey])] }, current);
        } catch (error) { policy.recordError("chat_send", error, client); return json({ ok: false, denied: "send_failed" }); }
        // The event must be the driver's own: anything else is reported, never counted as a pass.
        const author = String(event?.pubkey ?? "").toLowerCase();
        if (author !== sender) { policy.recordError("chat_send", `author_mismatch:${author.slice(0, 8) || "unknown"}`, client); return json({ ok: false, denied: "author_mismatch", eventId: event?.id ?? null }); }
        mark("chat", "ran");
        return json({ ok: true, eventId: event?.id ?? null, author, sentAt: event?.created_at ?? null, budgets: policy.budgets() });
      },
    },
    {
      name: "b4qa_chat_read",
      description: "Black 4 Plugin QA: replies in your run's QA channel from the allowed test agents only, newest last. Use sinceSeconds (Unix time) to read only what came after your send.",
      inputSchema: { type: "object", required: ["sessionId"], additionalProperties: false, properties: {
        sessionId: { type: "string" }, sinceSeconds: { type: "integer", minimum: 0 }, limit: { type: "integer", minimum: 1, maximum: 50 },
      } },
      async call(client, _context, args = {}) {
        const sessionId = args.sessionId;
        const held = policy.holds(client, sessionId, options());
        if (!held.ok) return refuse(held);
        if (!sameCommunity()) return refuse({ denied: "community_changed" });
        const active = policy.session();
        if (active.mode === "ui") return refuse({ denied: "mode_forbids_chat" });
        if (channelKind(active.channelId) !== "channel") return refuse({ denied: "dm_blocked" });
        const authors = policy.settings().allowedTargetAgentPubkeys;
        const viewerBefore = viewer();
        const signal = AbortSignal.any ? AbortSignal.any([client?.signal, policy.session()?.signal].filter(Boolean)) : policy.session()?.signal;
        if (!authors.length) return json({ ok: true, replies: [] });
        let events = [];
        try {
          events = await client.query([{ kinds: [9], "#h": [active.channelId], authors, since: args.sinceSeconds ?? Math.floor(active.startedAt / 1000), limit: Math.min(50, args.limit ?? 20) }], { signal });
        } catch (error) { policy.recordError("chat_read", error, client); return refuse({ denied: "read_failed" }); }
        if (!policy.isLive(sessionId)) return refuse({ denied: "session_ended" });
        // Ask again once the query is back: the caller, the viewer and the allowlist as they are now.
        const still = policy.holds(client, sessionId, options());
        if (!still.ok) return refuse(still);
        if (!sameCommunity()) return refuse({ denied: "community_changed" });
        if (viewer() !== viewerBefore) return refuse({ denied: "viewer_changed" });
        if (channelKind(active.channelId) !== "channel") return refuse({ denied: "dm_blocked" });
        const nowAuthors = policy.settings().allowedTargetAgentPubkeys;
        // Only the allowed agents' own words leave, whatever the relay sent back.
        const replies = (Array.isArray(events) ? events : events?.events ?? [])
          .filter((event) => authors.includes(String(event.pubkey).toLowerCase()) && nowAuthors.includes(String(event.pubkey).toLowerCase()) && (event.tags ?? []).some((tag) => tag[0] === "h" && tag[1] === active.channelId))
          .sort((a, b) => a.created_at - b.created_at)
          .map((event) => ({ id: event.id, author: event.pubkey, at: event.created_at, text: qaScrub(event.content).slice(0, 2000) }));
        mark("chat", "ran");
        return json({ ok: true, replies });
      },
    },
  ];
}
