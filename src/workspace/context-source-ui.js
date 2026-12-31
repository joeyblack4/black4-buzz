// ---- Black 4 Context: Link a folder (Buzz UI kit) ---------------------------
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.
// Buzz only opens Black 4's folder screen and shows who a saved setup waits on;
// it reads `connect_context_sharepoint` with `read: "links"` and nothing else.

function contextSourceScreens(React, store) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  function CopyAction({ text, label = "Copy", onCopy }) {
    const [copied, setCopied] = React.useState(false);
    const copy = () => {
      if (onCopy) onCopy(text);
      else try { void globalThis.navigator?.clipboard?.writeText?.(text); } catch {}
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    };
    return small(copied ? "Copied" : label, copy, { variant: "ghost" });
  }

  /**
   * Linking a folder is one screen, on Black 4's own page (Joey, 2026-12-22: it can't be two components doing two
   * different things). Buzz opens it, and says who a saved setup is waiting on; it never links or discards one itself.
   */
  function LinkFolder({ businessId, openExternal, onCopy }) {
    const [saved, setSaved] = React.useState(null);
    React.useEffect(() => {
      let alive = true;
      setSaved(null);
      void store.connectSharePoint(businessId, { read: "links" })
        .then((res) => { if (alive) setSaved(res?.read?.resumableSetup ?? null); })
        .catch(() => {});
      return () => { alive = false; };
    }, [businessId]);
    const open = (from) => openExternal(contextPlatformUrl(businessId, { folders: from }));
    const handoff = saved?.handoff && typeof connectionHandoff === "function" ? connectionHandoff({ resumableSetup: saved }) : null;
    const drive = h(ui.Row, {
      title: "Link a Google Drive folder",
      description: "Read only. Share the folder with your business's own Black 4 address, then choose who can use it. Opens Black 4 in your browser.",
      trailing: small("Link a Drive folder", () => open("google-drive"), { variant: saved ? "outline" : "prominent" }),
    });
    if (saved) return h(ui.Stack, { gap: 2 }, h(ui.Callout, {
      tone: "attention",
      eyebrow: `Who can help: ${handoff?.whoCanHelp || "Your SharePoint Admin"}`,
      title: handoff?.headline || "Finish linking your SharePoint folder",
      detail: [handoff?.explanation, saved.savedTarget ? `Saved folder: ${saved.savedTarget}` : null].filter(Boolean).join(" "),
      action: h(ui.Actions, null,
        small("Continue", () => open("sharepoint"), { variant: "prominent" }),
        handoff?.forwardableMessage ? h(CopyAction, { text: handoff.forwardableMessage, label: "Copy message for IT", onCopy }) : null),
    }), h(ui.Group, null, drive));
    return h(ui.Group, null,
      h(ui.Row, {
        title: "Link a SharePoint folder",
        description: "Read only. Sign in with Microsoft or approve one site, then choose the folder. Opens Black 4 in your browser.",
        trailing: small("Link a folder", () => open("sharepoint"), { variant: "prominent" }),
      }), drive);
  }

  function ContextSourceView({
    businessId,
    businessName = "this business",
    permissions = { view: true, connect: false },
    onBack,
    openExternal,
    onCopyLink,
  }) {
    const header = h(ui.PanelHeader, {
      navigation: onBack ? h(ui.BackButton, { label: "Context", onClick: onBack }) : null,
      title: "Link a folder",
      glyph: "link",
    });
    const body = permissions.connect && openExternal
      ? h(LinkFolder, { businessId, openExternal, onCopy: onCopyLink })
      : h(ui.EmptyState, {
          glyph: "link", title: "An administrator links folders", frame: "none",
          description: `Ask an administrator of ${businessName}, or Black 4 staff.`,
        });
    return h(ui.Subview, { header }, h(ui.PanelBody, null, body));
  }

  return { ContextSourceView };
}
