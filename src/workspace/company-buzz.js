// ---- Black 4 Company, Buzz: saved community invite health and replacement ----
// Customer Admins (users:manage) and staff see whether people can join their
// Buzz community, replace a saved invite link via PUT /api/v1/client/businesses/:id/buzz-invite
// (never through an MCP tool), and copy the business setup link.
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

const COMPANY_BUZZ_EXPIRING_SOON_MS = 3 * 24 * 60 * 60 * 1000;
const COMPANY_BUZZ_EXPIRY_CHOICES = Object.freeze([
  { value: "never", label: "Never" },
  { value: "date", label: "On a date" },
  { value: "unknown", label: "Not sure" },
]);

/** Human-readable community host from a canonical `relay:wss://host/` ID. */
export function companyBuzzAddress(communityId) {
  return String(communityId ?? "").trim().replace(/^relay:/i, "").replace(/^(wss?|https?):\/\//i, "").replace(/\/+$/, "");
}

/** Extracts `{ host, inviteUrl }` from a pasted Buzz invite link (`https://<host>/invite/<code>` or `buzz://join?relay=...&code=...`). */
export function companyBuzzParseLink(raw) {
  const value = String(raw ?? "").trim();
  if (!value) return { host: null, inviteUrl: null };
  if (/^buzz:\/\/join\/?\?/i.test(value)) {
    try {
      const url = new URL(value);
      const relays = url.searchParams.getAll("relay");
      const codes = url.searchParams.getAll("code");
      if (relays.length === 1 && codes.length === 1 && codes[0]) {
        const relayRaw = relays[0].trim().replace(/^relay:/i, "");
        const relayUrl = new URL(/^[a-z]+:\/\//i.test(relayRaw) ? relayRaw : `wss://${relayRaw}`);
        if (relayUrl.host) return { host: relayUrl.host, inviteUrl: value };
      }
    } catch {}
    return { host: null, inviteUrl: null };
  }
  if (/^https:\/\//i.test(value)) {
    try {
      const url = new URL(value);
      if (/^\/invite\/[^/]+\/?$/.test(url.pathname) && !url.search && !url.hash && url.host) {
        return { host: url.host, inviteUrl: value };
      }
    } catch {}
  }
  return { host: null, inviteUrl: null };
}

/** What PUT /buzz-invite takes for an expiry choice: `"never"`, end-of-day ISO string, or `null`. */
export function companyBuzzExpiryValue(choice, day) {
  if (choice === "never") return "never";
  if (choice === "unknown") return null;
  const trimmed = String(day ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const [year, month, date] = trimmed.split("-").map(Number);
  const end = new Date(year, month - 1, date, 23, 59, 0, 0);
  if (Number.isNaN(end.getTime()) || end.getFullYear() !== year || end.getMonth() !== month - 1 || end.getDate() !== date) return null;
  return end.toISOString();
}

/** The website setup link people open to sign in to Black 4 and join Buzz. */
export function companyBuzzSetupLink(businessId) {
  return `https://app.black4.ai/businesses/${encodeURIComponent(String(businessId ?? ""))}?buzz=setup`;
}

function companyBuzzDateLabel(iso) {
  const ms = Date.parse(iso ?? "");
  if (!Number.isFinite(ms)) return null;
  const at = new Date(ms);
  return at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/**
 * Health of a business's saved Buzz invite link from `get_business.buzzCommunity`.
 * Uses `hasInvite` (never needing the raw invite URL).
 */
export function companyBuzzInviteHealth(community, now = Date.now()) {
  if (!community || typeof community !== "object") return null;
  if (community.dynamicInvitesEnabled === true) {
    return {
      status: "dynamic",
      tone: "good",
      badge: "Single-use links",
      title: "Fresh link for each person",
      detail: "Black 4 makes a single-use invite link when someone joins, so there is no standing link to replace.",
      canReplace: false,
    };
  }
  const hasInvite = typeof community.hasInvite === "boolean" ? community.hasInvite : Boolean(community.inviteUrl);
  if (!hasInvite) {
    return {
      status: "missing",
      tone: "off",
      badge: "Not set",
      title: "No saved invite link",
      detail: community.inviteReportedAt ? "Someone is waiting for a link. Add one so people can join." : "Add an invite link so people can join from Black 4.",
      canReplace: true,
    };
  }
  if (community.inviteReportedAt) {
    const reported = reviewsTabFormatAge(community.inviteReportedAt);
    return {
      status: "reported",
      tone: "bad",
      badge: "Not working",
      title: "Someone says this link doesn't work",
      detail: `${reported ? `Reported ${reported}. ` : ""}Replace it with a link that never expires.`,
      canReplace: true,
    };
  }
  if (community.inviteNeverExpires) {
    return {
      status: "never",
      tone: "good",
      badge: "Never expires",
      title: "People can join",
      detail: "This link keeps working until someone turns it off in Buzz.",
      canReplace: true,
    };
  }
  const expiresAtMs = Date.parse(community.inviteExpiresAt ?? "");
  if (!Number.isFinite(expiresAtMs)) {
    return {
      status: "no_expiry",
      tone: "attention",
      badge: "Expiry unknown",
      title: "This link may stop working",
      detail: "Nobody said when it expires, and Buzz links last 3 days unless someone picks longer. Replace it with one that never expires.",
      canReplace: true,
    };
  }
  const remainingMs = expiresAtMs - now;
  const dateLabel = companyBuzzDateLabel(community.inviteExpiresAt);
  if (remainingMs <= 0) {
    const ago = reviewsTabFormatAge(community.inviteExpiresAt);
    return {
      status: "expired",
      tone: "bad",
      badge: "Expired",
      title: "The invite link expired",
      detail: `It expired ${ago || dateLabel || "earlier"}${ago && dateLabel ? ` (${dateLabel})` : ""}. Replace it so people can join.`,
      canReplace: true,
    };
  }
  const daysLeft = Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  if (remainingMs <= COMPANY_BUZZ_EXPIRING_SOON_MS) {
    return {
      status: "expiring_soon",
      tone: "attention",
      badge: "Expiring soon",
      title: "The invite link expires soon",
      detail: `Expires in ${daysLeft} ${daysLeft === 1 ? "day" : "days"}${dateLabel ? ` (${dateLabel})` : ""}. Replace it with one that never expires.`,
      canReplace: true,
    };
  }
  return {
    status: "healthy",
    tone: "good",
    badge: "Active",
    title: "People can join",
    detail: dateLabel ? `This link works until ${dateLabel}.` : "This link is active.",
    canReplace: true,
  };
}

function companyBuzzStore(call, { replaceInvite = null } = {}) {
  let revision = 0;
  const listeners = new Set(), businesses = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) businesses.set(businessId, { loaded: false, community: null, error: null, reading: 0, busy: false, notice: null });
    return businesses.get(businessId);
  };
  async function load(businessId) {
    const s = stateOf(businessId), read = ++s.reading;
    try {
      const value = panelUnwrap(await call("get_business", { businessId }));
      if (read !== s.reading) return;
      s.community = value?.buzzCommunity && typeof value.buzzCommunity === "object" ? value.buzzCommunity : null;
      s.loaded = true;
      s.error = null;
    } catch (error) {
      if (read === s.reading) {
        s.error = (error?.serverCode ?? error?.code) === "offline"
          ? "Black 4 couldn't read your Buzz community. Try again."
          : companyProblem(error);
      }
    }
    emit();
  }
  async function replace(businessId, { inviteUrl, inviteExpiresAt }) {
    const s = stateOf(businessId);
    if (s.busy) return { ok: false };
    if (typeof replaceInvite !== "function") {
      s.notice = { tone: "problem", text: "Update the invite link in your browser for now." };
      emit();
      return { ok: false };
    }
    s.busy = true; s.notice = null; s.reading += 1; emit();
    let ok = false;
    try {
      const saved = await replaceInvite(businessId, { inviteUrl, inviteExpiresAt });
      if (saved?.community && typeof saved.community === "object") {
        s.community = { ...(s.community ?? {}), ...saved.community };
        s.loaded = true;
      }
      ok = true;
      s.notice = { tone: "done", text: "Invite link saved." };
    } catch (error) {
      s.notice = { tone: "problem", text: companyProblem(error) };
    }
    s.busy = false; emit();
    if (ok) void load(businessId);
    return { ok };
  }
  return {
    stateOf, load, replace,
    canReplace: typeof replaceInvite === "function",
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
  };
}

function companyBuzzScreens(React, store, { manage = false } = {}) {
  const h = React.createElement, ui = buzzUi(React);

  function ReplaceForm({ businessId, community, state, onCancel, onSaved, onDraft }) {
    const [link, setLink] = React.useState("");
    const [choice, setChoice] = React.useState("never");
    const [day, setDay] = React.useState("");
    const host = companyBuzzAddress(community.communityId);
    const parsed = companyBuzzParseLink(link);
    const typed = link.trim();
    const invalidFormat = Boolean(typed) && !parsed.inviteUrl;
    const elsewhere = Boolean(parsed.inviteUrl && parsed.host && host && parsed.host.toLowerCase() !== host.toLowerCase());
    const dateInvalid = choice === "date" && Boolean(day.trim()) && !companyBuzzExpiryValue("date", day);
    const dateMissing = choice === "date" && !companyBuzzExpiryValue("date", day);
    const ready = Boolean(parsed.inviteUrl) && !elsewhere && !dateMissing && !state.busy;
    const draft = Boolean(typed) || Boolean(day.trim());
    React.useEffect(() => { onDraft(draft); return () => onDraft(false); }, [draft]);
    const save = async () => {
      if (!ready) return;
      const result = await store.replace(businessId, { inviteUrl: parsed.inviteUrl, inviteExpiresAt: companyBuzzExpiryValue(choice, day) });
      if (result.ok) onSaved();
    };
    const linkError = elsewhere
      ? `That link is for ${parsed.host}. This business uses ${host}.`
      : invalidFormat
        ? "That doesn't look like a Buzz invite link. Choose Invite to community in Buzz and copy the link."
        : undefined;
    return h(ui.Stack, { gap: 3 },
      ui.Line(`1. In Buzz, open the ${community.name || host} community menu and choose Invite to community.`),
      ui.Line("2. Set the expiry to Never expires, then copy and paste the link below."),
      h(ui.TextField, {
        label: "New invite link", rows: 1, value: link, disabled: state.busy, autoFocus: true,
        placeholder: `https://${host}/invite/…`,
        error: linkError,
        onChange: (value) => { setLink(value); if (state.notice?.tone === "problem") store.dismiss(businessId); },
      }),
      h(ui.SegmentedField, {
        label: "When does this link expire?",
        value: choice,
        items: COMPANY_BUZZ_EXPIRY_CHOICES,
        disabled: state.busy,
        onChange: setChoice,
      }),
      choice === "date"
        ? h(ui.TextField, {
            label: "Expires on", rows: 1, value: day, disabled: state.busy,
            placeholder: "YYYY-MM-DD",
            description: "Saved as the end of that day in your local time.",
            error: dateInvalid ? "Use YYYY-MM-DD, for example 2027-02-01." : undefined,
            onChange: setDay,
          })
        : null,
      state.notice?.tone === "problem" ? h(ui.Failure, { message: state.notice.text }) : null,
      h(ui.Actions, null,
        h(ui.Button, { variant: "prominent", size: "sm", disabled: !ready, loading: state.busy, onClick: () => { void save(); } }, "Save link"),
        h(ui.Button, { variant: "ghost", size: "sm", disabled: state.busy, onClick: () => { store.dismiss(businessId); onCancel(); } }, "Cancel")));
  }

  function View({ businessId, copyText, onDraft }) {
    React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
    const [editing, setEditing] = React.useState(false);
    const [copied, setCopied] = React.useState(false);
    const timerRef = React.useRef(null);
    React.useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
    React.useEffect(() => { setEditing(false); setCopied(false); }, [businessId]);
    const state = store.stateOf(businessId);
    if (!state.loaded) {
      return state.error
        ? h(ui.Failure, { message: state.error, retry: () => { void store.load(businessId); } })
        : h(ui.Skeleton, { layout: "item" });
    }
    const { community, notice } = state;
    if (!community) {
      return h(ui.EmptyState, {
        glyph: "message",
        title: "No Buzz community yet",
        description: "Ask Black 4 to connect this business to its Buzz community.",
        frame: "none",
      });
    }
    const host = companyBuzzAddress(community.communityId);
    const health = companyBuzzInviteHealth(community);
    const setupLink = companyBuzzSetupLink(businessId);
    const hasInvite = typeof community.hasInvite === "boolean" ? community.hasInvite : Boolean(community.inviteUrl);
    const canEdit = manage && Boolean(health?.canReplace);
    const copySetup = async () => {
      if (!copyText) return;
      try {
        await copyText(setupLink);
        setCopied(true);
        if (timerRef.current) clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => { timerRef.current = null; setCopied(false); }, 2000);
      } catch {}
    };
    return h(ui.Stack, { gap: 4 },
      notice?.tone === "done" ? ui.Line(notice.text, { role: "status" }) : null,
      h(ui.Group, null,
        h(ui.Row, {
          title: community.name || host,
          description: host,
          trailing: h(ui.SignalPill, { tone: "good" }, "Connected"),
        })),
      health
        ? h(ui.Callout, {
            tone: health.tone,
            eyebrow: health.badge,
            title: health.title,
            detail: health.detail,
            action: canEdit && !editing
              ? h(ui.Button, {
                  size: "sm",
                  variant: health.tone === "good" ? "outline" : "prominent",
                  onClick: () => { store.dismiss(businessId); setEditing(true); },
                }, hasInvite ? "Replace link" : "Add a link")
              : undefined,
          })
        : null,
      editing && canEdit
        ? h(ReplaceForm, {
            key: `${businessId}:${community.communityId}`,
            businessId,
            community,
            state,
            onCancel: () => setEditing(false),
            onSaved: () => setEditing(false),
            onDraft,
          })
        : null,
      h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, {
          title: "Bring someone in",
          subtitle: "Send this instead of the invite link. They sign in to Black 4 first, then join.",
        }),
        ui.Pre(setupLink),
        copyText
          ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => { void copySetup(); } }, copied ? "Copied" : "Copy setup link"))
          : null));
  }

  return { View, head: () => null, dismiss: store.dismiss, load: store.load };
}
