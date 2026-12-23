// ---- Black 4 Context Source: Where your context lives (Buzz UI kit) ---------
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.

function contextSourceScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const useStoreTick = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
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

  function stepSignalTone(state) {
    if (state === "done") return "good";
    if (state === "failed") return "attention";
    if (state === "ready" || state === "waiting") return "moving";
    return "off";
  }

  function standingSignalTone(tone) {
    if (tone === "ok") return "good";
    if (tone === "bad") return "attention";
    return "off";
  }

  function SwitchNotice({ review, folder, businessId, onOpenReview, openExternal }) {
    const summary = contextSourceSwitchSummary(review, folder);
    if (!summary) return null;
    const open = () => {
      if (onOpenReview && (summary.reviewUrl || summary.assetId)) {
        onOpenReview(summary.reviewUrl, summary.assetId, businessId);
      } else if (openExternal && summary.reviewUrl) {
        openExternal(summary.reviewUrl);
      }
    };
    const canOpen = Boolean((onOpenReview && (summary.reviewUrl || summary.assetId)) || (openExternal && summary.reviewUrl));
    return h(ui.Notice, { title: summary.title },
      h(ui.Stack, { gap: 2 },
        summary.tone === "bad" ? ui.ErrorLine(summary.text) : ui.Line(summary.text, { role: "status" }),
        canOpen ? h(ui.Actions, null, small("Open Review", open, { variant: "prominent" })) : null));
  }

  function LateWritesNotice({ lateWrites }) {
    if (!Array.isArray(lateWrites) || !lateWrites.length) return null;
    const one = lateWrites.length === 1;
    return h(ui.Notice, { title: "Not imported" },
      h(ui.Stack, { gap: 2 },
        ui.Line(`${contextSourcePlural(lateWrites.length, "file")} in the folder ${one ? "matches" : "match"} an unresolved Black 4 upload of a document since archived; ${one ? "it wasn't" : "they weren't"} imported. Move ${one ? "it" : "them"} out of the folder, or restore the document.`),
        h(ui.Group, null,
          ...lateWrites.map((entry) => h(ui.Row, {
            key: entry.itemId || entry.path,
            title: entry.path,
            description: entry.message || undefined,
          })))));
  }

  function GrantBlock({ title, text, onCopy }) {
    return h(ui.Stack, { gap: 2 },
      h(ui.Row, { title, trailing: h(CopyAction, { text, label: "Copy", onCopy }) }),
      ui.Pre(text));
  }

  function ConnectedSteps({ source }) {
    const states = contextSourceStepStates(source);
    const detail = (id) => (Array.isArray(source?.steps) ? source.steps.find((s) => s?.step === id)?.detail : "") || "";
    const m = source?.microsoft;
    return h(ui.Disclosure, { title: "Setup status", defaultOpen: Boolean(m?.lastError) },
      h(ui.Group, null,
        h(ui.Row, { title: "1. Approve Black 4 in Microsoft", description: detail("consent") || undefined, trailing: h(ui.SignalPill, { tone: stepSignalTone(states.consent) }, CONTEXT_SOURCE_STEP_WORDS[states.consent] ?? states.consent) }),
        h(ui.Row, { title: "2. Grant Black 4 the one site", description: detail("grant") || undefined, trailing: h(ui.SignalPill, { tone: stepSignalTone(states.grant) }, CONTEXT_SOURCE_STEP_WORDS[states.grant] ?? states.grant) }),
        h(ui.Row, { title: "3. Pick the folder", description: detail("folder") || undefined, trailing: h(ui.SignalPill, { tone: stepSignalTone(states.folder) }, CONTEXT_SOURCE_STEP_WORDS[states.folder] ?? states.folder) }),
        h(ui.Row, {
          title: "4. Connect & check",
          description: states.sync === "failed"
            ? m?.lastError
            : m?.lastSyncedAt
              ? `Last synced ${contextSourceWhen(m.lastSyncedAt)}. ${contextSourceSubscriptionWords(m.subscription)}.`
              : detail("sync") || detail("notifications") || undefined,
          trailing: h(ui.SignalPill, { tone: stepSignalTone(states.sync) }, CONTEXT_SOURCE_STEP_WORDS[states.sync] ?? states.sync),
        })));
  }

  function ConnectSteps({ businessId, source, onConnected, onOpenReview, openExternal, onCopy }) {
    const [tenantId, setTenantId] = React.useState("");
    const [siteUrl, setSiteUrl] = React.useState("");
    const [folderPath, setFolderPath] = React.useState("");
    const [consent, setConsent] = React.useState(null);
    const [checked, setChecked] = React.useState(null);
    const [connected, setConnected] = React.useState(null);
    const [busy, setBusy] = React.useState(null);
    const [errors, setErrors] = React.useState({});
    const [resumable, setResumable] = React.useState(null);
    const siteUrlRef = React.useRef("");

    React.useEffect(() => {
      let alive = true;
      void store.connectSharePoint(businessId, { read: "links" })
        .then((res) => {
          if (!alive) return;
          const saved = res?.read?.resumableSetup ?? null;
          setResumable(saved);
          if (saved?.savedTarget && !siteUrlRef.current.trim()) {
            siteUrlRef.current = saved.savedTarget;
            setSiteUrl(saved.savedTarget);
          }
        })
        .catch(() => {});
      return () => { alive = false; };
    }, [businessId]);

    const changeSiteUrl = (value) => {
      siteUrlRef.current = value;
      setSiteUrl(value);
      setFolderPath("");
      setErrors((prev) => ({ ...prev, check: null, connect: null }));
    };

    const current = checked && checked.url === siteUrl.trim() ? checked.result : null;
    const grant = current?.step === "grant" ? current.grant : null;
    const folders = current?.step === "folder" && Array.isArray(current.folders) ? current.folders : [];
    const canConnect = current?.step === "folder" && Boolean(folderPath.trim());

    const sent = connected?.step === "review" ? connected.review : null;
    const standingSwitch = !sent && source?.switch && ["awaiting_decision", "approved", "in_progress", "blocked"].includes(source.switch.state)
      ? source.switch
      : null;
    const review = sent ?? standingSwitch;

    const states = contextSourceStepStates(source, {
      consent,
      current,
      connected,
      review,
      approveError: errors.approve,
      checkError: errors.check,
      connectError: errors.connect,
    });

    const runApprove = async () => {
      setBusy("approve");
      setErrors((prev) => ({ ...prev, approve: null }));
      try {
        const res = await store.connectSharePoint(businessId, { tenantId: tenantId.trim() || undefined });
        setConsent(res);
      } catch (err) {
        setErrors((prev) => ({ ...prev, approve: contextErrorText(err) }));
      } finally {
        setBusy(null);
      }
    };

    const runCheck = async () => {
      const targetUrl = siteUrl.trim();
      if (!targetUrl) return;
      setBusy("check");
      setConnected(null);
      setErrors((prev) => ({ ...prev, check: null }));
      try {
        const res = await store.connectSharePoint(businessId, { siteUrl: targetUrl });
        if (targetUrl === siteUrlRef.current.trim()) {
          setChecked({ url: targetUrl, result: res });
        }
      } catch (err) {
        setErrors((prev) => ({ ...prev, check: contextErrorText(err) }));
      } finally {
        setBusy(null);
      }
    };

    const runConnect = async () => {
      if (!canConnect || !checked?.url) return;
      setBusy("connect");
      setErrors((prev) => ({ ...prev, connect: null }));
      try {
        const res = await store.connectSharePoint(businessId, { siteUrl: checked.url, folderPath: folderPath.trim() });
        setConnected(res);
        if (onConnected) onConnected(res);
      } catch (err) {
        setErrors((prev) => ({ ...prev, connect: contextErrorText(err) }));
      } finally {
        setBusy(null);
      }
    };

    const runResume = async () => {
      if (!resumable?.savedTarget) return;
      setBusy("resume");
      setErrors((prev) => ({ ...prev, check: null }));
      try {
        const res = await store.connectSharePoint(businessId, {
          read: "link",
          siteUrl: resumable.savedTarget,
          via: resumable.chosenMethod || "app",
          ...(resumable.version ? { setupVersion: resumable.version } : {}),
        });
        if (res?.step === "folder" || res?.step === "connected") {
          setResumable(null);
          setChecked({ url: resumable.savedTarget, result: res });
        } else {
          const refreshed = await store.connectSharePoint(businessId, { read: "links" }).catch(() => null);
          if (refreshed?.read && "resumableSetup" in refreshed.read) {
            setResumable(refreshed.read.resumableSetup ?? null);
          }
          setChecked({ url: resumable.savedTarget, result: res });
        }
      } catch (err) {
        setErrors((prev) => ({ ...prev, check: contextErrorText(err) }));
      } finally {
        setBusy(null);
      }
    };

    const runDiscardResumable = async () => {
      if (!resumable) return;
      setBusy("discard");
      setErrors((prev) => ({ ...prev, check: null }));
      try {
        await store.connectSharePoint(businessId, {
          read: "discard",
          ...(resumable.version ? { setupVersion: resumable.version } : {}),
        });
        setResumable(null);
      } catch (err) {
        setErrors((prev) => ({ ...prev, check: contextErrorText(err) }));
      } finally {
        setBusy(null);
      }
    };

    const resumableHandoff = resumable?.handoff && typeof connectionHandoff === "function"
      ? connectionHandoff({ resumableSetup: resumable })
      : null;

    const pickedFolderLabel = review?.folderPath
      || folders.find((f) => f.name === folderPath.trim())?.path
      || folderPath.trim()
      || "the folder";

    return h(ui.Stack, { gap: 4 },
      h(ui.SectionTitle, {
        title: "Move Context to SharePoint",
        subtitle: "Four steps. Two are done by your Microsoft 365 administrators; each step is safe to repeat.",
      }),
      resumable ? h(ui.Stack, { gap: 2 },
        h(ui.Callout, {
          tone: "attention",
          eyebrow: `Who can help: ${resumableHandoff?.whoCanHelp || "Your SharePoint Admin"}`,
          title: resumableHandoff?.headline || "Saved SharePoint setup waiting on IT",
          detail: [
            resumableHandoff?.explanation || `Waiting on approval for ${resumable.savedTarget}.`,
            resumable.savedTarget ? `Saved target: ${resumable.savedTarget}` : null,
          ].filter(Boolean).join(" "),
          action: h(ui.Actions, null,
            resumableHandoff?.forwardableMessage ? h(CopyAction, { text: resumableHandoff.forwardableMessage, label: "Copy message for IT", onCopy }) : null,
            small("Check again", runResume, { variant: "prominent", loading: busy === "resume", disabled: Boolean(busy) }),
            small("Discard saved setup", runDiscardResumable, { variant: "ghost", loading: busy === "discard", disabled: Boolean(busy) })),
        }),
        resumableHandoff?.adminSteps?.length ? h(ui.Disclosure, { title: "Technical steps for IT", defaultOpen: false },
          h(ui.Stack, { gap: 2 },
            ...resumableHandoff.adminSteps.map((step, idx) => h(React.Fragment, { key: idx }, ui.Paragraph(`${idx + 1}. ${step}`))))) : null) : null,

      // Step 1: Approve Black 4 in Microsoft
      h(ui.Group, null,
        h(ui.Row, {
          title: "1. Approve Black 4 in Microsoft",
          description: "A Global Administrator accepts Black 4 Context (Sites.Selected — opens no site on its own).",
          trailing: h(ui.SignalPill, { tone: stepSignalTone(states.consent) }, CONTEXT_SOURCE_STEP_WORDS[states.consent] ?? states.consent),
        }),
        h(ui.Row, {
          title: "Microsoft 365 domain (optional)",
          description: "Leave blank if unsure.",
          trailing: h(ui.Input, {
            value: tenantId,
            placeholder: "contoso.onmicrosoft.com",
            maxLength: 120,
            disabled: busy === "approve",
            onChange: (e) => setTenantId(e.target.value),
          }),
        }),
        h(ui.Row, {
          title: "Approval link",
          trailing: h(ui.Actions, null,
            small(consent ? "Get link again" : "Get approval link", runApprove, { loading: busy === "approve", disabled: Boolean(busy) }),
            consent?.consentUrl && openExternal ? small("Open Microsoft approval", () => openExternal(consent.consentUrl), { variant: "prominent" }) : null,
            consent?.consentUrl ? h(CopyAction, { text: consent.consentUrl, label: "Copy link", onCopy }) : null),
        })),
      errors.approve ? ui.ErrorLine(errors.approve) : null,

      // Step 2: Enter SharePoint site URL
      h(ui.Group, null,
        h(ui.Row, {
          title: "2. Enter your SharePoint site URL",
          description: "The site that holds your context folder. Black 4 checks whether it can read it.",
          trailing: h(ui.SignalPill, { tone: stepSignalTone(states.grant) }, CONTEXT_SOURCE_STEP_WORDS[states.grant] ?? states.grant),
        }),
        h(ui.Row, {
          title: "Site URL",
          trailing: h(ui.Input, {
            value: siteUrl,
            placeholder: "https://contoso.sharepoint.com/sites/Operations",
            maxLength: 2000,
            disabled: busy === "check",
            onChange: (e) => changeSiteUrl(e.target.value),
          }),
        }),
        h(ui.Row, {
          title: current?.site
            ? `Black 4 can read ${current.site.name}${current.drive ? ` (${current.drive.name})` : ""}`
            : "Check site access",
          description: current?.site ? "Write access is confirmed on the first change Black 4 writes back." : undefined,
          trailing: small(grant ? "Check again" : "Check site", runCheck, {
            loading: busy === "check",
            disabled: Boolean(busy) || !siteUrl.trim(),
          }),
        })),
      errors.check ? ui.ErrorLine(errors.check) : null,
      grant ? h(ui.Stack, { gap: 2 },
        h(ui.Callout, {
          tone: "attention",
          eyebrow: "Who can help: Your SharePoint Administrator",
          title: "Ask IT to grant access to this SharePoint site",
          detail: `Black 4 Context can't see ${grant.siteUrl} yet. Copy the message below for your SharePoint Administrator, then press Check again once they confirm.`,
          action: h(ui.Actions, null,
            h(CopyAction, {
              text: `Hi IT team — we're connecting our SharePoint folder on ${grant.siteUrl} to Black 4 Context (Sites.Selected). Could a SharePoint Administrator grant the Black 4 Context app write access to that one site and let me know when I can check again?`,
              label: "Copy message for IT",
              onCopy,
            }),
            small("Check again", runCheck, { loading: busy === "check", disabled: Boolean(busy) })),
        }),
        h(ui.Disclosure, { title: "Technical steps for IT (Graph Explorer / PnP PowerShell)", defaultOpen: false },
          h(ui.Stack, { gap: 3 },
            grant.graphExplorer ? h(GrantBlock, { title: "Graph Explorer (signed in as SharePoint Administrator)", text: grant.graphExplorer, onCopy }) : null,
            grant.pnp ? h(GrantBlock, { title: "Or PnP PowerShell", text: grant.pnp, onCopy }) : null))) : null,

      // Step 3: Pick the folder
      h(ui.Group, null,
        h(ui.Row, {
          title: "3. Pick the folder",
          description: current?.step === "folder"
            ? (folders.length ? "Choose an existing folder or type a folder path." : "No folders found yet — create one in SharePoint (for example Context) or name a path below.")
            : "Folders appear once step 2 passes.",
          trailing: h(ui.SignalPill, { tone: stepSignalTone(states.folder) }, CONTEXT_SOURCE_STEP_WORDS[states.folder] ?? states.folder),
        }),
        h(ui.Row, {
          title: "Folder",
          trailing: h(ui.Input, {
            value: folderPath,
            placeholder: "Context",
            maxLength: 1000,
            disabled: current?.step !== "folder" || busy === "connect",
            onChange: (e) => setFolderPath(e.target.value),
          }),
        })),
      folders.length ? h(ui.ListGroup, { label: "Folders in library", count: folders.length },
        ...folders.map((folder) => h(ui.SelectRow, {
          key: folder.id || folder.name,
          title: folder.path || folder.name,
          selected: folderPath === folder.name,
          onOpen: () => setFolderPath(folder.name),
        }))) : null,

      // Step 4: Connect & check
      h(ui.Group, null,
        h(ui.Row, {
          title: "4. Connect & check",
          description: "Makes this folder the business's context and reads it in. If Black 4 already holds documents, this sends a Review for approval first.",
          trailing: h(ui.SignalPill, { tone: stepSignalTone(states.sync) }, CONTEXT_SOURCE_STEP_WORDS[states.sync] ?? states.sync),
        }),
        h(ui.Row, {
          title: review && review.state !== "blocked" ? "Check approval status" : "Connect folder",
          trailing: small(review && review.state !== "blocked" ? "Check again" : "Connect & check", runConnect, {
            variant: "prominent",
            loading: busy === "connect",
            disabled: Boolean(busy) || !canConnect,
          }),
        })),
      errors.connect ? ui.ErrorLine(errors.connect) : null,
      review ? h(SwitchNotice, { review, folder: pickedFolderLabel, businessId, onOpenReview, openExternal }) : null);
  }

  function ContextSourceView({
    businessId,
    businessName = "this business",
    permissions = { view: true, connect: false, sync: false },
    compact = false,
    onBack,
    onOpenReview,
    openExternal,
    onCopyLink,
  }) {
    useStoreTick();
    const biz = store.businessState(businessId);
    const source = biz?.source ?? null;
    const sourceLoading = Boolean(biz?.sourceLoading);
    const sourceError = biz?.sourceError ?? null;

    const [syncing, setSyncing] = React.useState(false);
    const [syncResult, setSyncResult] = React.useState(null);
    const [syncError, setSyncError] = React.useState(null);
    const [justConnected, setJustConnected] = React.useState(null);

    React.useEffect(() => {
      if (businessId) void store.loadSource(businessId).catch(() => {});
    }, [businessId]);

    const refresh = () => {
      if (businessId) void store.loadSource(businessId, { force: true }).catch(() => {});
    };

    const runSync = async () => {
      if (!businessId || syncing) return;
      setSyncing(true);
      setSyncError(null);
      try {
        const res = await store.syncSource(businessId);
        setSyncResult(res);
      } catch (err) {
        setSyncError(contextErrorText(err));
      } finally {
        setSyncing(false);
      }
    };

    const standing = contextSourceStanding(source, { loading: sourceLoading, error: sourceError });
    const m = source?.microsoft ?? null;
    const countsLine = m ? contextSourceCountsWords(m.lastCounts) : "";

    const standingToneVal = standingSignalTone(standing.tone);
    const header = h(ui.PanelHeader, {
      navigation: onBack ? h(ui.BackButton, { label: "Context", onClick: onBack }) : null,
      title: "Where Context lives",
      glyph: "link",
      actions: h(ui.Actions, null,
        h(ui.SignalPill, { tone: standingToneVal }, standing.word),
        h(ui.IconButton, { label: "Refresh source status", glyph: "refresh", onClick: refresh })),
    });

    let body;
    if (!source && sourceLoading) {
      body = h(ui.Skeleton, { layout: "list" });
    } else if (!source && sourceError) {
      body = h(ui.Failure, { message: sourceError, retry: refresh });
    } else {
      body = h(ui.Stack, { gap: 4 },
        h(ui.StatusHeader, {
          mark: h(ui.GlyphTile, { glyph: standing.where === "sharepoint" ? "link" : "bulb", label: standing.title }),
          title: standing.title,
          detail: standing.where === "black4"
            ? "Black 4 keeps your context by default. To let agents read files you already have in SharePoint, link their folder."
            : standing.detail || undefined,
          status: h(ui.SignalPill, { tone: standingToneVal }, standing.word),
          action: m && permissions.sync ? small(syncing ? "Syncing…" : "Sync now", runSync, { variant: "prominent", loading: syncing, disabled: syncing }) : undefined,
        }),
        standing.failure ? h(ui.Callout, { tone: "attention", eyebrow: "Sync issue", title: "Needs attention", detail: standing.failure }) : null,

        h(ui.Stack, { gap: 2 },
          m ? h(ui.Group, null,
            h(ui.Row, {
              title: "Site",
              description: m.siteUrl,
              trailing: openExternal && m.siteUrl ? small("Open in SharePoint", () => openExternal(m.siteUrl)) : undefined,
            }),
            h(ui.Row, { title: "Folder", trailing: ui.Value(m.folderPath || "Not chosen yet") }),
            h(ui.Row, {
              title: "Last synced",
              trailing: ui.Value(m.lastSyncedAt ? `${contextSourceWhen(m.lastSyncedAt)} (${contextSourceAgo(m.lastSyncedAt)})` : "Never"),
            }),
            countsLine ? h(ui.Row, { title: "Last sync", description: countsLine }) : null,
            h(ui.Row, { title: "Changes", description: contextSourceSubscriptionWords(m.subscription) }))
            : h(ui.Group, null,
              h(ui.Row, { title: "Kept in", trailing: ui.Value("Black 4 (the default)") })),
          syncResult ? ui.Line(contextSourceSyncWords(syncResult), { role: "status" }) : null,
          syncError ? ui.ErrorLine(syncError) : null,
          m ? ui.Note("Word, Excel, PowerPoint and PDF files are edited in SharePoint; Black 4 reads their text and picks changes up. Markdown documents take edits in either place.") : null),

        m?.lateWrites?.length ? h(LateWritesNotice, { lateWrites: m.lateWrites }) : null,

        justConnected?.connected ? h(ui.Callout, {
          tone: "good",
          title: "Connected",
          detail: [
            justConnected.next || "SharePoint is connected.",
            justConnected.connected.sync ? contextSourceSyncWords(justConnected.connected.sync) : null,
            `Changes: ${contextSourceSubscriptionWords(justConnected.connected.subscription)}${justConnected.connected.subscription?.error ? ` (${justConnected.connected.subscription.error})` : ""}.`,
          ].filter(Boolean).join(" "),
        }) : null,

        // Linking a folder is what most people came for. The sign-in is Microsoft's, so it happens in the browser.
        permissions.connect && openExternal ? h(ui.Group, null,
          h(ui.Row, {
            title: "Link a SharePoint folder",
            description: "Read only. Sign in with Microsoft or approve one site, then choose the folder. Opens Black 4 in your browser.",
            trailing: small("Link a folder", () => openExternal(contextPlatformUrl(businessId, { folders: true })), { variant: "prominent" }),
          })) : null,

        standing.where === "sharepoint"
          ? h(ConnectedSteps, { source })
          : permissions.connect
            ? h(ui.Disclosure, {
                title: "Move Context to SharePoint instead",
                summary: "Black 4 also writes to the folder",
                defaultOpen: Boolean(source?.switch),
              }, h(ConnectSteps, {
                businessId,
                source,
                onConnected: setJustConnected,
                onOpenReview,
                openExternal,
                onCopy: onCopyLink,
              }))
            : h(ui.Stack, { gap: 2 },
                source?.switch ? h(SwitchNotice, { review: source.switch, folder: source.switch.folderPath, businessId, onOpenReview, openExternal }) : null,
                h(ui.Notice, { title: "Connect SharePoint" },
                  ui.Line(`Connecting SharePoint is for an administrator of ${businessName}. Ask an admin or Black 4 staff to connect it.`))));
    }

    return h(ui.Subview, { header }, h(ui.PanelBody, null, body));
  }

  return { ContextSourceView };
}
