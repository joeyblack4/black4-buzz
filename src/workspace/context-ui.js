// ---- Black 4 Context: Buzz UI kit screens -----------------------------------
// Drawn strictly with kit/buzz-ui.js + Buzz's native Markdown, DocumentEditor and Dialog.
// Zero className, zero inline style, zero raw HTML controls.

function contextScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const ContextSourceView = typeof contextSourceScreens === "function"
    ? contextSourceScreens(React, store).ContextSourceView
    : null;
  const ContextPhotosView = typeof contextPhotosScreens === "function"
    ? contextPhotosScreens(React, store).ContextPhotosView
    : null;
  const HostMarkdown = helpers.Markdown ?? null;
  const HostDocumentEditor = helpers.DocumentEditor ?? null;
  const HostDialog = helpers.Dialog ?? null;
  const workStore = helpers.workStore ?? null;
  const canEdit = helpers.canEdit !== false;

  // A sidebar or another card can finish loading between render and subscription.
  const snapshot = () => store.revision;
  const useStoreTick = () => React.useSyncExternalStore(store.subscribe, snapshot, snapshot);

  function ContextMarkdown({ content, session }) {
    const text = String(content ?? "");
    if (!text.trim()) return h(ui.EmptyState, { glyph: "edit", title: "Empty document", description: "Edit this document to add content.", frame: "none" });
    if (HostMarkdown) return h(HostMarkdown, { content: text, session, scale: "document" });
    return h(ui.Stack, { gap: 2 }, ...text.split(/\n\s*\n/).map((part, i) => h(React.Fragment, { key: i }, ui.Paragraph(part))));
  }

  function DialogFrame({ title, close, children }) {
    if (HostDialog) {
      return h(HostDialog, {
        open: true,
        title,
        onOpenChange: (open) => { if (!open) close?.(); },
        dismissOnOutsideClick: false,
      }, children);
    }
    return h(ui.Notice, { title },
      h(ui.Stack, { gap: 4 },
        children,
        h(ui.Actions, null, h(ui.Button, { variant: "outline", onClick: close }, "Close"))));
  }

  // ---- Inline Document Editor (Create, Upload, Edit, Template, Rename) -------
  function ContextDocEditor({
    businessId,
    initial = {},
    existingDoc = null,
    compact = false,
    onSaved,
    onCancel,
    onReloadLatest,
    onUnsaved,
    leaveWarning = null,
    onDismissLeaveWarning = null,
  }) {
    const [baseDoc] = React.useState(existingDoc);
    const isCreate = !baseDoc;
    const [createMode, setCreateMode] = React.useState(initial.upload ? "upload" : "write");
    const [group, setGroup] = React.useState(
      initial.group ?? (baseDoc ? contextDocGroup(baseDoc) : initial.upload ? "Sources & evidence" : "Additional context"),
    );
    const [pickedGroup, setPickedGroup] = React.useState(Boolean(initial.group));
    const [path, setPath] = React.useState(initial.path ?? baseDoc?.path ?? "");
    const [pathEdited, setPathEdited] = React.useState(Boolean(initial.path || baseDoc?.path));
    const [title, setTitle] = React.useState(initial.title ?? baseDoc?.title ?? "");
    const [body, setBody] = React.useState(initial.body ?? baseDoc?.body ?? "");
    const [note, setNote] = React.useState(initial.note ?? "");
    const [audience, setAudience] = React.useState(
      initial.audience ?? (contextIsInternal(baseDoc) ? "internal" : "customer"),
    );
    const [summary, setSummary] = React.useState("");
    const [pickedFile, setPickedFile] = React.useState(null); // { name, contentType, sizeBytes, sizeLabel, bytes }
    const [fileError, setFileError] = React.useState("");
    const [editorSource, setEditorSource] = React.useState(false);
    const [editorLinkOpen, setEditorLinkOpen] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    const [conflict, setConflict] = React.useState(false);
    const [sent, setSent] = React.useState(null); // how much of a large file has gone, 0 to 1

    const initialGroup = initial.group ?? (baseDoc ? contextDocGroup(baseDoc) : initial.upload ? "Sources & evidence" : "Additional context");
    useUnsavedText(React, onUnsaved, !!pickedFile || !!summary.trim()
      || group !== initialGroup
      || title !== (initial.title ?? baseDoc?.title ?? "")
      || body !== (initial.body ?? baseDoc?.body ?? "")
      || path !== (initial.path ?? baseDoc?.path ?? "")
      || note !== (initial.note ?? ""));

    const derivedPath = isCreate && !pathEdited
      ? contextPathForDraft({
          title,
          group,
          audience,
          fileName: pickedFile?.name || "",
        })
      : path;
    const effectivePath = (pathEdited ? path : derivedPath).trim();
    const isRestrictedPath = (p) => /^internal\//i.test(p) || /^sources\/meetings\//i.test(p);
    // Lock visibility ONLY when an existing doc or manually edited path is restricted,
    // or when the user explicitly chose the Meetings section. An untouched auto-derived
    // draft switching Customer -> Staff only -> Customer must switch back freely.
    const pathLockedInternal = Boolean(
      (baseDoc && (isRestrictedPath(baseDoc.path || "") || contextDocGroup(baseDoc) === "Meetings"))
      || (pathEdited && isRestrictedPath(path.trim()))
      || (isCreate && group === "Meetings"),
    );
    const effectiveAudience = pathLockedInternal ? "internal" : audience;

    const metadata = contextWithGroup(baseDoc?.contextMetadata, group);
    const destination = [helpers.businessName, group, helpers.staff ? (effectiveAudience === "internal" ? "Staff only" : "Shared with business") : null].filter(Boolean).join(" · ");
    const valid = isCreate && createMode === "upload" ? !!pickedFile : !!(body.trim() || baseDoc?.file || pickedFile);
    const ready = valid && !!effectivePath && (!isCreate || !!title.trim() || pathEdited);
    const changeBody = next => { setBody(next); setError(""); };
    const handleFilePick = async (rawFile) => {
      setFileError("");
      setError("");
      if (!rawFile) return;
      try {
        const picked = await contextReadFile(rawFile);
        setPickedFile(picked);
        if (!title.trim()) {
          setTitle(picked.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
        }
      } catch (err) {
        setFileError(String(err?.message ?? err ?? "Could not read file."));
      }
    };

    const save = async (event) => {
      event?.preventDefault?.();
      if (saving) return;
      if (isCreate && !title.trim() && !pathEdited) { setError("Give this document a title."); return; }
      if (!effectivePath) { setError("Enter a title or document path before saving."); return; }
      if (isCreate) {
        const existing = (store.businessState(businessId)?.documents ?? [])
          .find((d) => String(d.path ?? "").toLowerCase() === effectivePath.toLowerCase());
        if (existing) {
          setError(`A document already exists at ${existing.path}. Open it to edit, or choose a different title or path.`);
          return;
        }
      }
      if (isCreate && createMode === "upload") {
        if (!pickedFile) { setError("Choose a file to upload (PDF, Word, Markdown, CSV, or text)."); return; }
        setSaving(true);
        setError("");
        setConflict(false);
        try {
          const saved = await store.uploadDocument({
            businessId,
            path: effectivePath,
            title: title.trim() || pickedFile.name.replace(/\.[^.]+$/, ""),
            // A supplied body replaces the extracted text on the server.
            description: summary.trim() || undefined,
            audience: effectiveAudience,
            note: note.trim() || `Uploaded ${pickedFile.name} in Buzz`,
            contextMetadata: metadata,
            file: pickedFile,
            onProgress: setSent,
          });
          onSaved?.(saved);
        } catch (err) {
          setError(String(err?.message ?? err ?? "Could not upload document."));
        } finally {
          setSaving(false);
          setSent(null);
        }
        return;
      }
      if (!body.trim() && !baseDoc?.file && !pickedFile) { setError("Write document content before saving."); return; }
      const trimmedNote = note.trim() || (isCreate ? `Created ${effectivePath} in Buzz` : pickedFile ? `Attached ${pickedFile.name} in Buzz` : `Updated ${effectivePath} in Buzz`);
      setSaving(true);
      setError("");
      setConflict(false);
      try {
        let saved;
        if (!isCreate && pickedFile) {
          const bodyChanged = body !== (baseDoc?.body ?? "");
          saved = await store.uploadDocument({
            businessId,
            path: baseDoc.path,
            expectedRevision: baseDoc.revision,
            ...(effectivePath !== baseDoc.path ? { newPath: effectivePath } : {}),
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(bodyChanged ? { body } : {}),
            ...(helpers.staff ? { audience: effectiveAudience } : {}),
            contextMetadata: metadata,
            note: trimmedNote,
            file: pickedFile,
            onProgress: setSent,
          });
        } else {
          const payload = {
            businessId,
            path: baseDoc ? baseDoc.path : effectivePath,
            body,
            note: trimmedNote,
            ...(title.trim() ? { title: title.trim() } : {}),
            ...(helpers.staff ? { audience: effectiveAudience } : {}),
            ...(group && (isCreate || group !== initialGroup) ? { contextMetadata: metadata } : {}),
            ...(baseDoc ? { expectedRevision: baseDoc.revision } : {}),
            ...(baseDoc && effectivePath !== baseDoc.path ? { newPath: effectivePath } : {}),
          };
          saved = await store.saveDocument(payload);
        }
        onSaved?.(saved);
      } catch (err) {
        const msg = String(err?.message ?? err ?? "Could not save document.");
        setError(msg);
        setConflict(contextIsRevisionConflict(err));
      } finally {
        setSaving(false);
        setSent(null);
      }
    };

    const header = h(ui.PanelHeader, {
      title: isCreate ? (createMode === "upload" ? "Upload file" : "New document") : "Edit document",
      hideTrailing: true,
      navigation: h(ui.BackButton, { label: "Cancel", disabled: saving, onClick: onCancel }),
    });

    const groupOptions = CONTEXT_GROUP_DEFS.filter(g => helpers.staff || g.id !== "Meetings").map((g) => ({ id: g.id, label: g.label }));

    const formBody = h(ui.PanelBody, { fit: !compact },
      h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
        leaveWarning
          ? h(ui.Notice, { title: "Unsaved draft" },
              h(ui.Stack, { gap: 2 },
                ui.Line(leaveWarning),
                onDismissLeaveWarning
                  ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: onDismissLeaveWarning }, "Keep editing"))
                  : null))
          : null,
        conflict
          ? h(ui.Notice, { title: "This document changed while you were editing" },
              h(ui.Stack, { gap: 2 },
                ui.Line("Reload the latest revision to compare, or copy your edits before refreshing."),
                onReloadLatest
                  ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: () => onReloadLatest() }, "Reload latest"))
                  : null))
          : null,
        isCreate
          ? h(ui.Tabs, {
              variant: "segmented",
              label: "Creation mode",
              fullWidth: true,
              value: createMode,
              items: [
                { value: "write", label: "Write" },
                { value: "upload", label: "Upload file" },
              ],
              onChange: (next) => {
                if (!pickedGroup) setGroup(next === "upload" ? "Sources & evidence" : "Additional context");
                setCreateMode(next);
                setError("");
              },
            })
          : null,
        isCreate && createMode === "upload"
          ? h(ui.FileDropZone, {
              label: "Drop a file or click to browse",
              description: "PDF, Word (.docx), Markdown, CSV, JSON, or text (up to 20 MB). Black 4 extracts text when available. Scanned pages may need a text copy.",
              file: pickedFile,
              disabled: saving,
              error: fileError,
              onPick: handleFilePick,
              onClear: () => { setPickedFile(null); setFileError(""); },
            })
          : null,
        h(ui.TextField, {
          label: "Title",
          rows: 1,
          placeholder: createMode === "upload" ? "Auto-filled from filename" : "Returns policy",
          value: title,
          autoFocus: isCreate && createMode === "write",
          disabled: saving,
          onChange: next => { setTitle(next); setError(""); },
        }),
        h(ui.Group, null,
          h(ui.Row, {
            title: isCreate ? "Save in" : "Group",
            trailing: h(ui.Pill, {
              label: isCreate ? "Save in" : "Group",
              value: groupOptions.some((o) => o.id === group) ? group : groupOptions[0]?.id ?? "",
              options: groupOptions.some((o) => o.id === group) ? groupOptions : [{ id: group, label: group }, ...groupOptions],
              disabled: saving,
              onChange: next => { setGroup(next); setPickedGroup(true); setError(""); },
            }),
          })),
        h(ui.Stack, { gap: 2 },
          helpers.staff ? ui.Strong("Visibility") : null,
          helpers.staff && h(ui.ChoiceCards, {
            label: "Visibility",
            size: "sm",
            value: effectiveAudience,
            disabled: saving || pathLockedInternal,
            options: [
              {
                id: "customer",
                title: "Shared with business",
                description: pathLockedInternal
                  ? "This section is for Black 4 staff only."
                  : "Everyone in this business and its agents can read this.",
                disabled: pathLockedInternal,
              },
              {
                id: "internal",
                title: "Staff only",
                description: "Only Black 4 staff can read this document.",
              },
            ],
            onChange: (next) => { if (!pathLockedInternal) setAudience(next); },
          })),
        isCreate && createMode === "upload"
          ? h(ui.TextField, {
              label: "Context summary",
              optional: true,
              rows: 4,
              description: "Optional note or summary saved alongside the extracted text.",
              placeholder: "What this file is and when agents should rely on it…",
              value: summary, maxLength: 500,
              disabled: saving,
              onChange: setSummary,
            })
          : (HostDocumentEditor
              ? h(ui.Stack, { gap: 2 },
                  ui.Strong("Document content"),
                  h(HostDocumentEditor, {
                    value: body,
                    onChange: changeBody,
                    source: editorSource,
                    onSourceChange: setEditorSource,
                    linkOpen: editorLinkOpen,
                    onLinkOpenChange: setEditorLinkOpen,
                    editing: true,
                    disabled: saving,
                    maxLength: 200_000,
                    onSave: save,
                    label: "Document content",
                    placeholder: "Write or paste your document…",
                  }))
              : h(ui.TextField, {
                  label: "Document content",
                  rows: compact ? 12 : 18,
                  value: body,
                  disabled: saving,
                  placeholder: "Write or paste your document…",
                  onChange: changeBody,
                })),
        !isCreate
          ? h(ui.Disclosure, { title: baseDoc?.file ? `Replace attached file (${baseDoc.file.name})` : "Attach original file", defaultOpen: false },
              h(ui.FileDropZone, {
                label: baseDoc?.file ? "Drop a new file to replace the current attachment" : "Drop a file or click to browse",
                description: "PDF, Word (.docx), Markdown, CSV, JSON, or text (up to 20 MB).",
                file: pickedFile,
                disabled: saving,
                error: fileError,
                onPick: handleFilePick,
                onClear: () => { setPickedFile(null); setFileError(""); },
              }))
          : null,
        h(ui.Disclosure, { title: "File path and change note", defaultOpen: false },
          h(ui.Stack, { gap: 3 },
            h(ui.TextField, {
              label: "Path",
              rows: 1,
              description: isCreate ? "Set from the title and section. Change it here if needed." : "Change to move or rename this document",
              placeholder: "operations/returns-policy.md",
              value: pathEdited ? path : derivedPath,
              disabled: saving,
              onChange: (next) => { setPathEdited(true); setPath(next); },
            }),
            h(ui.TextField, {
              label: "Change note",
              rows: 1,
              optional: true,
              description: "Recorded in revision history",
              placeholder: isCreate ? "Initial draft" : "Why this changed",
              value: note,
              disabled: saving,
              onChange: setNote,
            }))),
        error && !conflict ? ui.ErrorLine(/invalid arguments for tool|input validation error/i.test(error) ? "Couldn’t save this document. Check the title, section and content, then try again." : error) : null));

    const footer = h(ui.DecisionBar, {
      status: saving
        ? ui.Status(sent !== null && sent < 1 ? `Sending the file · ${Math.round(sent * 100)}%` : createMode === "upload" ? "Uploading to Black 4 Context" : "Saving to Black 4 Context")
        : ui.Caption(destination),
      stacked: compact,
    },
      h(ui.Button, { key: "save", variant: "prominent", loading: saving, disabled: !ready, onClick: save },
        isCreate ? (createMode === "upload" ? "Upload document" : "Create document") : "Save changes"));

    return h(ui.Subview, { header, footer }, formBody);
  }

  /** The person's browser saves the file; Buzz has no way for a plugin to. */
  function DownloadOriginal({ businessId, doc, openExternal }) {
    const [state, setState] = React.useState({ busy: false, error: "" });
    const download = async () => {
      setState({ busy: true, error: "" });
      try {
        openExternal(await store.fileLink(businessId, doc.id));
        setState({ busy: false, error: "" });
      } catch (error) { setState({ busy: false, error: contextErrorText(error) }); }
    };
    return h(ui.Stack, { gap: 2 },
      h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", loading: state.busy, disabled: state.busy, onClick: download },
        `Download ${doc.file.name} · ${contextFormatBytes(doc.file.sizeBytes)}`)),
      state.error ? ui.ErrorLine(state.error) : null);
  }

  // ---- Document Reader + History + Links & Receipts ---------------------------
  function ContextDocView({
    businessId,
    savedTo,
    path,
    compact = false,
    onBack,
    onOpenDoc,
    onOpenFull,
    onCopyLink,
    openTab,
    openExternal,
    onArchived,
    onDocSaved,
    onEditRequested,
    onUnsaved,
    leaveWarning = null,
    onDismissLeaveWarning = null,
    editRequestTick = 0,
    session,
  }) {
    useStoreTick();
    const [, setWorkTick] = React.useState(0);
    React.useEffect(() => (workStore ? workStore.subscribe(() => setWorkTick((n) => n + 1)) : undefined), []);
    React.useEffect(() => {
      if (businessId && workStore) {
        void workStore.loadGoals(businessId).catch(() => {});
      }
    }, [businessId]);
    const [tab, setTab] = React.useState("document");
    const [version, setVersion] = React.useState(null);
    const [editing, setEditing] = React.useState(false);
    const [copyStatus, setCopyStatus] = React.useState("");
    const [archiving, setArchiving] = React.useState(false);
    const [archiveNote, setArchiveNote] = React.useState("");
    const [archiveBusy, setArchiveBusy] = React.useState(false);
    const [archiveError, setArchiveError] = React.useState("");
    const [metaBusy, setMetaBusy] = React.useState(false);
    const [metaError, setMetaError] = React.useState("");
    const [linkTargetId, setLinkTargetId] = React.useState("");
    const [linkMode, setLinkMode] = React.useState("read_with");
    const [aboutKind, setAboutKind] = React.useState("object");
    const [aboutKey, setAboutKey] = React.useState("");
    useUnsavedText(React, onUnsaved, archiving && !!archiveNote.trim());

    const docState = store.docState(businessId, path);
    const doc = docState?.doc ?? null;
    const bizState = store.businessState(businessId);
    const histState = store.historyState(businessId, doc?.path ?? path);
    const bundleState = store.bundleState?.(businessId, doc?.id ?? doc?.path ?? path) ?? null;

    React.useEffect(() => {
      setTab("document");
      setVersion(null);
      setEditing(false);
      setArchiving(false);
      setArchiveError("");
      setMetaError("");
      if (businessId && path) void store.loadDocument(businessId, path).catch(() => {});
    }, [businessId, path]);

    React.useEffect(() => {
      if (canEdit && editRequestTick > 0 && doc) setEditing(true);
    }, [editRequestTick]);

    React.useEffect(() => {
      if (!businessId || !doc?.path) return;
      void store.loadHistory(businessId, doc.path, { revision: doc.revision }).catch(() => {});
      if (tab === "history" && version) void store.loadVersion(businessId, doc.path, version).catch(() => {});
      if (tab === "links") {
        void store.loadReferences(businessId).catch(() => {});
        void store.loadDeliveries(businessId).catch(() => {});
      }
      if (tab === "preview") {
        void store.loadBundle?.(businessId, { documentId: doc.id, path: doc.path })?.catch?.(() => {});
      }
    }, [businessId, doc?.id, doc?.path, doc?.revision, tab, version]);

    if (editing && doc) {
      return h(ContextDocEditor, {
        key: `edit:${businessId}:${doc.path}`,
        businessId,
        existingDoc: doc,
        onUnsaved,
        leaveWarning,
        onDismissLeaveWarning,
        compact,
        onSaved: (saved) => {
          setEditing(false);
          onDocSaved?.(saved);
          if (!onDocSaved && saved?.path && saved.path !== path) onOpenDoc?.(saved.path);
        },
        onCancel: () => {
          setEditing(false);
          onUnsaved?.(false);
          onDismissLeaveWarning?.();
        },
        onReloadLatest: async () => {
          await store.loadDocument(businessId, doc.path, { force: true }).catch(() => {});
          setEditing(false);
          onUnsaved?.(false);
          onDismissLeaveWarning?.();
        },
      });
    }

    const handleCopy = async () => {
      try {
        const write = onCopyLink?.(contextUrlFor({ businessId, doc: doc?.id ?? path }));
        if (!write) throw new Error("Clipboard unavailable");
        await write;
        setCopyStatus("Link copied");
      } catch {
        setCopyStatus("Couldn’t copy the link.");
      }
      setTimeout(() => setCopyStatus(""), 2000);
    };

    const confirmArchive = async () => {
      if (!doc) return;
      setArchiveBusy(true);
      setArchiveError("");
      try {
        await store.archiveDocument({
          businessId,
          path: doc.path,
          expectedRevision: doc.revision,
          note: archiveNote.trim() || `Archived ${doc.path} in Buzz`,
        });
        setArchiving(false);
        onArchived?.(doc.path);
      } catch (err) {
        setArchiveError(String(err?.message ?? err ?? "Could not archive document."));
      } finally {
        setArchiveBusy(false);
      }
    };

    const saveMetadata = async (nextMeta, changeNote) => {
      if (!doc || metaBusy) return;
      setMetaBusy(true);
      setMetaError("");
      try {
        await store.saveDocument({
          businessId,
          path: doc.path,
          expectedRevision: doc.revision,
          contextMetadata: nextMeta,
          note: changeNote,
        });
      } catch (err) {
        setMetaError(String(err?.message ?? err ?? "Could not update document links."));
      } finally {
        setMetaBusy(false);
      }
    };

    const menuItems = [
      ...(doc ? [
        { label: "History", onSelect: () => setTab("history") },
        { label: "Links", onSelect: () => setTab("links") },
        { label: "Agent preview", onSelect: () => setTab("preview") },
      ] : []),
      { label: "Copy link", onSelect: handleCopy },
      ...(compact && onOpenFull ? [{ label: "Open full workspace", onSelect: () => onOpenFull(doc?.path ?? path) }] : []),
      { label: "Refresh document", onSelect: () => void store.loadDocument(businessId, doc?.path ?? path, { force: true }).catch(() => {}) },
      ...(canEdit && doc ? [{ label: "Archive document…", tone: "danger", onSelect: () => { setArchiving(true); setArchiveError(""); } }] : []),
    ];

    const reading = tab === "document";
    const header = h(ui.PanelHeader, {
      hideTrailing: archiving,
      navigation: reading
        ? onBack && h(ui.BackButton, { label: "All documents", onClick: onBack })
        : version ? h(ui.BackButton, { label: "History", onClick: () => setVersion(null) })
          : h(ui.BackButton, { label: "Document", onClick: () => setTab("document") }),
      title: reading ? undefined : version ? `Version ${version}` : tab === "history" ? "History" : tab === "preview" ? "Agent preview" : "Links",
      actions: reading && !archiving ? h(ui.Actions, null,
        canEdit && doc ? h(ui.Button, { size: "sm", variant: "outline", onClick: () => { setEditing(true); onEditRequested?.(); } }, compact ? "Edit" : "Edit document") : null,
        h(ui.Menu, { label: "Document actions", items: menuItems })) : null,
    });

    if (docState?.loading && !doc) {
      return h(ui.Subview, { header }, h(ui.PanelBody, null, h(ui.Skeleton, { layout: "item" })));
    }
    if (docState?.error && !doc) {
      return h(ui.Subview, { header },
        h(ui.PanelBody, null,
          h(ui.Failure, {
            message: docState.error,
            retry: () => void store.loadDocument(businessId, path, { force: true }).catch(() => {}),
          })));
    }
    if (!doc) {
      return h(ui.Subview, { header },
        h(ui.PanelBody, null, h(ui.EmptyState, { glyph: "search", title: "Select a document", description: "Choose a context document to read or edit.", frame: "none" })));
    }

    const internal = contextIsInternal(doc);
    const author = contextDocAuthor(doc, histState?.data);
    const edited = [doc.updatedAt && "Edited " + contextFormatAge(doc.updatedAt), author && "by " + author].filter(Boolean).join(" ");
    const fileLabel = doc.file?.name || (doc.origin ? "SharePoint" : null);

    const authoredLinks = Array.isArray(doc.contextMetadata?.links) ? doc.contextMetadata.links : [];
    const readWithLinks = authoredLinks.filter(l => (l.mode ?? l.kind) === "read_with");
    const relatedDocs = Array.isArray(doc.relatedDocuments) ? doc.relatedDocuments : [];
    const aboutTargets = Array.isArray(doc.contextMetadata?.about) ? doc.contextMetadata.about : [];
    const linkableDocs = (bizState?.documents ?? [])
      .filter((d) => d?.id && d.id !== doc.id && !authoredLinks.some((l) => l.targetDocumentId === d.id))
      .sort((a, b) => String(a.title || a.path).localeCompare(String(b.title || b.path)));
    const aboutProblem = aboutKey.trim() ? contextAboutKeyProblem(aboutKey) : "";

    // References from get_context_references
    const refData = bizState?.references;
    const incomingRefs = (refData?.references ?? []).filter((r) => r.targetDocumentId === doc.id || r.targetPath === doc.path);
    const outgoingRefs = (refData?.references ?? []).filter((r) => r.sourceDocumentId === doc.id || r.sourcePath === doc.path);
    const refDocById = new Map((refData?.documents ?? []).map((d) => [d.id, d]));

    // Delivery receipts from get_context_deliveries
    const deliveries = contextDeliverySummary(bizState?.deliveries ?? [], doc.id);

    const breadcrumb = compact ? null : contextDocGroup(doc);
    const outline = contextExtractHeadings(doc);
    const cleanBody = contextStripLeadingTitle(doc.body, doc.title || path);
    const goalsList = Array.isArray(workStore?.goals?.(businessId)?.data?.goals) ? workStore.goals(businessId).data.goals : [];
    const linkedPaths = new Set(
      [
        doc.path,
        ...relatedDocs.map((r) => r?.path),
        ...readWithLinks.map((link) => {
          const targetDoc = (bizState?.documents ?? []).find((d) => d.id === link.targetDocumentId || d.path === link.targetPath);
          return targetDoc?.path ?? link.targetPath;
        }),
        ...incomingRefs.map((ref) => refDocById.get(ref.sourceDocumentId)?.path ?? ref.sourcePath),
        ...outgoingRefs.map((ref) => refDocById.get(ref.targetDocumentId)?.path ?? ref.targetPath),
      ]
        .filter((p) => typeof p === "string" && p.trim())
        .map((p) => p.toLowerCase()),
    );
    const linkedGoals = goalsList.filter((g) => {
      const gPath = String(g?.path ?? "").toLowerCase();
      return Boolean(gPath && linkedPaths.has(gPath));
    });

    let tabBody = null;
    if (tab === "document") {
      tabBody = h(ui.Stack, { gap: 4 },
        /^goals\.md$/i.test(doc.path) && openTab
          ? h(ui.ListGroup, null, h(ui.SelectRow, {
              title: "View current goals",
              subtitle: "Track progress and see the jobs behind each goal.",
              onOpen: () => openTab("home", { businessId }),
            }))
          : null,
        linkedGoals.length && openTab
          ? h(ui.ListGroup, null,
              ...linkedGoals.map((g) => {
                const count = Array.isArray(g.jobs) ? g.jobs.length : 0;
                const ref = g.id || g.path;
                return h(ui.SelectRow, {
                  key: ref,
                  avatar: h(ui.GlyphTile, { glyph: "radar", tone: "blue" }),
                  title: g.title || g.path,
                  subtitle: count > 0 ? `Goal · ${count} job${count === 1 ? "" : "s"}` : "Goal · No jobs yet",
                  meta: count > 0 ? "View jobs" : "Open goal",
                  onOpen: () => openTab(count > 0 ? "jobs" : "home", { businessId, params: { goal: ref, ...(count > 0 ? { view: "list" } : {}) } }),
                });
              }))
          : null,
        h(ui.DocCanvas, {
          breadcrumb,
          title: doc.title || path,
          description: doc.description || undefined,
          properties: h(ui.Stack, { gap: 2 },
            edited ? h(ui.QuietLine, { glyph: "clock" }, edited) : null,
            internal ? h(ui.QuietLine, { glyph: "lock" }, "Staff only") : null,
            fileLabel ? h(ui.QuietLine, { glyph: doc.file ? "pin" : "link" }, fileLabel) : null),
          outline,
        },
          doc.file && !cleanBody.trim()
            ? h(ui.EmptyState, { title: "Original file saved", description: "No readable text was found. Edit the document to add text for your agents.", frame: "none" })
            : h(ContextMarkdown, { content: cleanBody, session })),
        doc.file && openExternal ? h(DownloadOriginal, { key: doc.id, businessId, doc, openExternal }) : null,
        relatedDocs.length
          ? h(ui.ListGroup, { label: "Read together", count: relatedDocs.length },
              ...relatedDocs.map((rel) => h(ui.SelectRow, {
                key: rel.id || rel.path,
                title: rel.title || rel.path,
                subtitle: rel.description || rel.path,
                meta: `v${rel.revision}`,
                onOpen: () => onOpenDoc?.(rel.path),
              })))
          : null,
        h(ui.Disclosure, { title: "Document details", glyph: "settings" },
          h(ui.FactList, { items: [
            doc.path ? { label: "Path", value: doc.path } : null,
            doc.maintainedBy ? { label: "Maintained by", value: doc.maintainedBy === "black4" ? "Black 4" : "Your team" } : null,
            doc.audience ? { label: "Audience", value: doc.audience === "internal" ? "Staff only" : "Business & staff" } : null,
            Number.isFinite(doc.revision) ? { label: "Revision", value: `v${doc.revision}` } : null,
            Number.isFinite(doc.bodyBytes) ? { label: "Size", value: contextFormatBytes(doc.bodyBytes) } : null,
            doc.createdBy || doc.createdAt ? { label: "Created", value: [doc.createdBy, doc.createdAt ? contextFormatAge(doc.createdAt) : null].filter(Boolean).join(" · ") } : null,
            doc.updatedBy || doc.updatedAt ? { label: "Updated", value: [doc.updatedBy, doc.updatedAt ? contextFormatAge(doc.updatedAt) : null].filter(Boolean).join(" · ") } : null,
            doc.file?.name ? { label: "Original file", value: [doc.file.name, doc.file.contentType, doc.file.sizeBytes ? contextFormatBytes(doc.file.sizeBytes) : null].filter(Boolean).join(" · ") } : null,
            doc.file?.sha256 ? { label: "File SHA-256", value: String(doc.file.sha256).slice(0, 16) } : null,
            doc.id ? { label: "Document ID", value: doc.id } : null,
          ].filter(Boolean) })));
    } else if (tab === "history" && version) {
      const opened = store.versionState(businessId, doc.path, version), then = opened?.data, text = contextStripLeadingTitle(then?.body, then?.title);
      tabBody = opened?.error ? h(ui.Failure, { message: opened.error, retry: () => void store.loadVersion(businessId, doc.path, version).catch(() => {}) })
        : !then ? h(ui.Skeleton, { layout: "item" })
          : h(ui.DocCanvas, {
              title: then.title,
              properties: h(ui.Stack, { gap: 2 },
                h(ui.QuietLine, { glyph: "clock" }, [`Saved ${contextFormatAge(then.changedAt)} by ${contextRevisionByline(then).actor}`, then.changeNote].filter(Boolean).join(" · ")),
                ui.Note("This is how it read then. Your agents use the newest version.")),
            }, text.trim() ? h(ContextMarkdown, { content: text, session })
              : h(ui.EmptyState, { title: "No text in this version", description: "It was saved without any text to read.", frame: "none" }));
    } else if (tab === "history") {
      const revisions = histState?.data?.revisions ?? [];
      tabBody = histState?.loading && !revisions.length
        ? h(ui.Skeleton, { layout: "item" })
        : histState?.error && !revisions.length
          ? h(ui.Failure, { message: histState.error, retry: () => void store.loadHistory(businessId, doc.path, { force: true }).catch(() => {}) })
          : !revisions.length
            ? h(ui.EmptyState, { glyph: "clock", title: "No revision history", frame: "none" })
            : h(ui.ListGroup, { label: "Versions", count: revisions.length },
                ...revisions.map((rev) => {
                  const by = contextRevisionByline(rev), now = rev.revision === doc.revision;
                  return h(ui.SelectRow, {
                    key: rev.revision,
                    title: `${by.actor} · v${rev.revision}${rev.archived ? " (archived)" : ""}`,
                    subtitle: [by.detail, Number.isFinite(rev.bodyBytes) ? contextFormatBytes(rev.bodyBytes) : null, rev.origin?.provider ? `Synced (${rev.origin.provider})` : null, rev.changeNote].filter(Boolean).join(" · ") || undefined,
                    meta: now ? "Now" : contextFormatAge(rev.changedAt),
                    chips: [
                      { label: by.badge, tone: by.badge === "Agent" ? "blue" : "neutral" },
                      ...(rev.audience === "internal" ? [{ label: "Staff only" }] : []),
                    ],
                    onOpen: () => (now ? setTab("document") : setVersion(rev.revision)),
                  });
                }));
    } else if (tab === "preview") {
      const bundle = bundleState?.data ?? null;
      const deliveredDocs = Array.isArray(bundle?.documents) ? bundle.documents : [];
      const unavailable = Array.isArray(bundle?.unavailable) ? bundle.unavailable : [];
      const budget = bundle?.budget;
      const pct = budget && budget.maxBytes > 0 ? Math.min(100, Math.round((budget.usedBytes / budget.maxBytes) * 100)) : 0;
      tabBody = h(ui.Stack, { gap: 4 },
        bundleState?.loading && !bundle ? h(ui.Skeleton, { layout: "list" }) : null,
        bundleState?.error && !bundle
          ? h(ui.Failure, { message: bundleState.error, retry: () => void store.loadBundle(businessId, { documentId: doc.id, path: doc.path, force: true }).catch(() => {}) })
          : null,
        bundle
          ? h(ui.Stack, { gap: 4 },
              h(ui.StatusHeader, {
                mark: h(ui.GlyphTile, { glyph: "robot", tone: bundle.status === "complete" ? "good" : "amber", label: "Agent bundle" }),
                title: `${deliveredDocs.length} document${deliveredDocs.length === 1 ? "" : "s"} delivered`,
                status: h(ui.SignalPill, { tone: bundle.status === "complete" ? "good" : "attention" }, bundle.status === "complete" ? "Complete" : "Incomplete"),
                detail: bundle.status === "complete"
                  ? "Every selected document and Read-with dependency fits in one agent bundle."
                  : "Some dependencies were unavailable or exceeded the byte budget.",
                action: h(ui.Button, {
                  size: "sm",
                  variant: "outline",
                  loading: Boolean(bundleState?.loading),
                  onClick: () => void store.loadBundle(businessId, { documentId: doc.id, path: doc.path, force: true }).catch(() => {}),
                }, "Refresh"),
              }),
              budget ? h(ui.LeftMeter, {
                percent: pct,
                text: `${contextFormatBytes(budget.usedBytes)} of ${contextFormatBytes(budget.maxBytes)}`,
                detail: `${pct}% of agent bundle budget · max ${budget.maxDocuments} docs`,
                label: "Bundle byte budget",
              }) : null,
              unavailable.length
                ? h(ui.Callout, {
                    tone: "attention",
                    eyebrow: "Not delivered",
                    title: `${unavailable.length} unavailable in this bundle`,
                    detail: unavailable.map((u) => `${u.path || u.documentId || "Document"} (${u.reason})`).join(", "),
                  })
                : null,
              deliveredDocs.length
                ? h(ui.Stack, { gap: 2 },
                    h(ui.SectionTitle, { title: `Documents delivered to agents (${deliveredDocs.length})` }),
                    ...deliveredDocs.map((d) => {
                      const isPrimary = (d.reasons ?? []).some((r) => r.kind === "selected");
                      return h(ui.Disclosure, {
                        key: d.id || d.path,
                        title: `${d.title || d.path} · v${d.revision} (${contextFormatBytes(d.bodyBytes ?? 0)}) — ${isPrimary ? "Selected" : "Read with"}`,
                        defaultOpen: isPrimary,
                      }, h(ContextMarkdown, { content: d.body || "", session }));
                    }))
                : null)
          : null);
    } else {
      const loadingMeta = bizState?.referencesLoading || bizState?.deliveriesLoading;
      const unresolvedRefs = (Array.isArray(refData?.unresolved) ? refData.unresolved : []).filter((r) => !r.sourceDocumentId || r.sourceDocumentId === doc.id || r.sourcePath === doc.path);
      const ambiguousRefs = (Array.isArray(refData?.ambiguous) ? refData.ambiguous : []).filter((r) => !r.sourceDocumentId || r.sourceDocumentId === doc.id || r.sourcePath === doc.path);
      const coverage = refData?.coverage ?? null;
      tabBody = h(ui.Stack, { gap: 4 },
        h(ui.Actions, null,
          h(ui.Button, { size: "sm", variant: "outline", onClick: () => setTab("preview") }, "Preview what agents receive")),
        metaError ? h(ui.Failure, { message: metaError }) : null,
        loadingMeta && !refData && !bizState?.deliveries ? ui.Status("Loading references and delivery receipts") : null,
        unresolvedRefs.length || ambiguousRefs.length
          ? h(ui.Callout, {
              tone: "attention",
              title: "Reference warnings",
              detail: [
                unresolvedRefs.length ? `${unresolvedRefs.length} unresolved (${unresolvedRefs.slice(0, 3).map((r) => r.raw || r.targetPath || r.label || "link").join(", ")})` : null,
                ambiguousRefs.length ? `${ambiguousRefs.length} ambiguous (${ambiguousRefs.slice(0, 3).map((r) => r.raw || r.label || "link").join(", ")})` : null,
              ].filter(Boolean).join(" · "),
            })
          : null,
        coverage
          ? ui.Caption([
              Number.isFinite(coverage.linkedDocuments) && Number.isFinite(coverage.totalDocuments) ? `${coverage.linkedDocuments} of ${coverage.totalDocuments} docs linked` : null,
              Number.isFinite(coverage.resolvedReferences) ? `${coverage.resolvedReferences} resolved references` : null,
            ].filter(Boolean).join(" · "))
          : null,
        deliveries.latest ? h(ui.Disclosure, { title: "Delivery history", defaultOpen: false },
          h(ui.Stack, { gap: 2 },
            deliveries.latest.status !== "unchanged" ? ui.Note("This document changed after the last delivery.") : null,
            ...deliveries.recent.slice(0, 5).map(hit => h(ui.QuietLine, { key: hit.id, glyph: hit.purpose === "mcp" ? "robot" : "clock" },
              `${hit.purpose === "mcp" ? "Agents" : hit.purpose} received version ${hit.deliveredRevision} ${contextFormatAge(hit.createdAt)}`)))) : null,

        // Authored links editor ("Read with this" / "Reference")
        h(ui.Stack, { gap: 2 },
          h(ui.SectionTitle, {
            title: `Connected documents (${authoredLinks.length})`,
            subtitle: "Read with this loads both documents together for agents. Reference records a relationship without auto-loading.",
          }),
          authoredLinks.length
            ? h(ui.Group, null, ...authoredLinks.map((link, idx) => {
                const targetDoc = (bizState?.documents ?? []).find((d) => d.id === link.targetDocumentId);
                const targetPath = targetDoc?.path ?? link.targetDocumentId;
                return h(ui.Row, {
                  key: link.id || `${targetPath}-${idx}`,
                  title: targetDoc?.title || targetPath,
                  description: targetPath,
                  trailing: h(ui.Actions, null,
                    h(ui.Pill, {
                      label: `Link mode for ${targetDoc?.title || targetPath}`,
                      value: link.mode === "reference" ? "reference" : "read_with",
                      disabled: metaBusy,
                      options: [
                        { id: "read_with", label: "Read with" },
                        { id: "reference", label: "Reference" },
                      ],
                      onChange: (nextMode) => {
                        const nextMeta = contextUpsertLink(doc.contextMetadata, link.targetDocumentId, nextMode);
                        void saveMetadata(nextMeta, `Updated link mode for ${targetPath} to ${nextMode} in Buzz`);
                      },
                    }),
                    h(ui.Button, {
                      size: "sm",
                      variant: "ghost",
                      disabled: metaBusy,
                      onClick: () => {
                        const nextMeta = contextRemoveLink(doc.contextMetadata, link.id || link.targetDocumentId);
                        void saveMetadata(nextMeta, `Removed link to ${targetPath} in Buzz`);
                      },
                    }, "Remove")),
                });
              }))
            : ui.Line("No authored document links yet."),
          linkableDocs.length
            ? h(ui.Group, null,
                h(ui.Row, {
                  title: "Connect a document",
                  trailing: h(ui.Actions, null,
                    h(ui.Pill, {
                      label: "Target document",
                      value: linkableDocs.some((d) => d.id === linkTargetId) ? linkTargetId : "",
                      placeholder: "Pick a document",
                      disabled: metaBusy,
                      options: linkableDocs.map((d) => ({ id: d.id, label: d.title || d.path })),
                      onChange: setLinkTargetId,
                    }),
                    h(ui.Pill, {
                      label: "Link type",
                      value: linkMode,
                      disabled: metaBusy,
                      options: [
                        { id: "read_with", label: "Read with" },
                        { id: "reference", label: "Reference" },
                      ],
                      onChange: setLinkMode,
                    }),
                    h(ui.Button, {
                      size: "sm",
                      variant: "prominent",
                      loading: metaBusy,
                      disabled: metaBusy || !linkTargetId,
                      onClick: async () => {
                        const picked = linkableDocs.find((d) => d.id === linkTargetId);
                        if (!picked) return;
                        const nextMeta = contextUpsertLink(doc.contextMetadata, picked.id, linkMode);
                        await saveMetadata(nextMeta, `Connected ${picked.path} (${linkMode}) in Buzz`);
                        setLinkTargetId("");
                      },
                    }, "Connect")),
                }))
            : null),

        // Glossary about tags editor
        h(ui.Stack, { gap: 2 },
          h(ui.SectionTitle, {
            title: `About glossary terms & measures (${aboutTargets.length})`,
            subtitle: "Tag the semantic objects or metrics this document explains.",
          }),
          aboutTargets.length
            ? h(ui.Group, null, ...aboutTargets.map((t, i) => h(ui.Row, {
                key: `${t.kind}:${t.key || t.boxId}:${i}`,
                title: t.kind === "board_box" ? `${t.boardId}/${t.boxId}` : t.key,
                description: t.kind === "metric" ? "Metric" : t.kind === "object" ? "Object" : "Board box",
                trailing: (t.kind === "object" || t.kind === "metric")
                  ? h(ui.Button, {
                      size: "sm",
                      variant: "ghost",
                      disabled: metaBusy,
                      onClick: () => {
                        const nextMeta = contextRemoveAbout(doc.contextMetadata, t.kind, t.key);
                        void saveMetadata(nextMeta, `Removed ${t.kind}:${t.key} tag in Buzz`);
                      },
                    }, "Remove")
                  : undefined,
              })))
            : ui.Line("No glossary tags yet."),
          h(ui.Group, null,
            h(ui.Row, {
              title: "Add glossary tag",
              trailing: h(ui.Actions, null,
                h(ui.Pill, {
                  label: "Tag kind",
                  value: aboutKind,
                  disabled: metaBusy,
                  options: [
                    { id: "object", label: "Object" },
                    { id: "metric", label: "Metric" },
                  ],
                  onChange: setAboutKind,
                }),
                h(ui.Input, {
                  value: aboutKey,
                  placeholder: "net_revenue",
                  maxLength: 80,
                  disabled: metaBusy,
                  onChange: (e) => setAboutKey(e.target.value),
                }),
                h(ui.Button, {
                  size: "sm",
                  variant: "outline",
                  loading: metaBusy,
                  disabled: metaBusy || !aboutKey.trim() || Boolean(aboutProblem),
                  onClick: async () => {
                    const clean = aboutKey.trim();
                    const nextMeta = contextAddAbout(doc.contextMetadata, aboutKind, clean);
                    await saveMetadata(nextMeta, `Tagged ${aboutKind}:${clean} in Buzz`);
                    setAboutKey("");
                  },
                }, "Add")),
            })),
          aboutProblem ? ui.ErrorLine(aboutProblem) : null),
        h(ui.ListGroup, { label: "Links to this document", count: incomingRefs.length },
          ...(incomingRefs.length
            ? incomingRefs.map((ref, idx) => {
                const src = refDocById.get(ref.sourceDocumentId);
                const srcPath = src?.path ?? ref.sourcePath;
                return h(ui.SelectRow, {
                  key: `${ref.sourceDocumentId ?? srcPath}-${idx}`,
                  title: src?.title || srcPath || "Document",
                  subtitle: ref.excerpt || srcPath,
                  onOpen: srcPath ? () => onOpenDoc?.(srcPath) : undefined,
                });
              })
            : [h(ui.Row, { key: "none-in", title: "No other documents link here yet." })])),
        outgoingRefs.length
          ? h(ui.ListGroup, { label: "Links from this document", count: outgoingRefs.length },
              ...outgoingRefs.map((ref, idx) => {
                const tgt = refDocById.get(ref.targetDocumentId);
                const tgtPath = tgt?.path ?? ref.targetPath;
                return h(ui.SelectRow, {
                  key: `${ref.targetDocumentId ?? tgtPath}-${idx}`,
                  title: tgt?.title || tgtPath || "Document",
                  subtitle: ref.excerpt || tgtPath,
                  onOpen: tgtPath ? () => onOpenDoc?.(tgtPath) : undefined,
                });
              }))
          : null);
    }

    const body = h(ui.PanelBody, { fit: !compact },
      h(ui.Stack, { gap: 3 },
        leaveWarning
          ? h(ui.Notice, { title: "Unsaved draft" },
              h(ui.Stack, { gap: 2 },
                ui.Line(leaveWarning),
                onDismissLeaveWarning
                  ? h(ui.Actions, null, h(ui.Button, { size: "sm", variant: "outline", onClick: onDismissLeaveWarning }, "Keep editing"))
                  : null))
          : null,
        copyStatus ? h(ui.QuietLine, { glyph: "link" }, copyStatus) : null,
        savedTo && tab === "document" && !archiving ? h(ui.QuietLine, { glyph: "circleCheck" }, savedTo) : null,
        archiving
          ? h(ui.Notice, { title: `Archive ${doc.title || doc.path}?` },
              h(ui.Stack, { gap: 2 },
                ui.Line("Archiving removes this document from active agent context. Revision history is preserved."),
                h(ui.Input, {
                  "aria-label": "Archive reason",
                  placeholder: "Why archiving (optional)",
                  value: archiveNote,
                  disabled: archiveBusy,
                  onChange: (e) => setArchiveNote(e.target.value),
                }),
                archiveError ? ui.ErrorLine(archiveError) : null,
                h(ui.Actions, null,
                  h(ui.Button, { variant: "destructive", size: "sm", loading: archiveBusy, onClick: confirmArchive }, "Confirm archive"),
                  h(ui.Button, { variant: "outline", size: "sm", disabled: archiveBusy, onClick: () => setArchiving(false) }, "Cancel"))))
          : null,
        !reading && !version ? ui.Heading(doc.title || path) : null,
        tabBody));

    return h(ui.Subview, { header }, body);
  }

  // ---- Browse / List Pane (used in both Split page and Side Panel) ------------
  function useContextListPane({
    businessId,
    selectedPath,
    filter,
    onFilter,
    search,
    onSearch,
    onSelectDoc,
    openTab,
    showRecent,
    openExternal,
    compact = false,
  }) {
    const biz = store.businessState(businessId);
    const recallRequest = React.useRef(0);
    const [recallMode, setRecallMode] = React.useState(false);
    const [recallLoading, setRecallLoading] = React.useState(false);
    const [recallResult, setRecallResult] = React.useState(null);
    const [recallError, setRecallError] = React.useState("");
    const [selectedSection, setSelectedSection] = React.useState(null); // null = Topics home, "Foundations" or group name = drilled-in topic

    const resetRecall = () => {
      recallRequest.current++;
      setRecallMode(false);
      setRecallResult(null);
      setRecallError("");
      setRecallLoading(false);
    };
    React.useEffect(() => {
      resetRecall();
      setSelectedSection(null);
    }, [businessId]);

    // Typing filters the index locally. Only selecting Ask sends the query.
    const runRecall = async () => {
      const query = search.trim();
      if (!query || !businessId || recallLoading) return;
      const request = ++recallRequest.current;
      setRecallMode(true);
      setRecallLoading(true);
      setRecallError("");
      try {
        const result = await store.recall(businessId, query);
        if (request === recallRequest.current) setRecallResult(result);
      } catch {
        if (request === recallRequest.current) setRecallError("Couldn’t search across documents.");
      } finally {
        if (request === recallRequest.current) setRecallLoading(false);
      }
    };

    const organized = contextOrganize(biz?.documents ?? [], biz?.defaults, { filter, search });
    const activeTopic = selectedSection
      && (selectedSection === "__foundations__" || organized.groups.some((g) => g.name === selectedSection))
      ? selectedSection
      : null;

    const recentDocs = [...(biz?.documents ?? [])]
      .sort((a, b) => (Date.parse(b.updatedAt ?? "") || 0) - (Date.parse(a.updatedAt ?? "") || 0))
      .slice(0, 3);
    // The index doesn't carry editor names. Only request the three recent
    // summaries, never fan out over a business or read history from a new form.
    const recentKey = showRecent && !activeTopic && !search.trim() && !recallMode
      ? JSON.stringify(recentDocs.map(d => [d.path, d.revision])) : "";
    React.useEffect(() => {
      if (!recentKey || !businessId) return;
      for (const [path, revision] of JSON.parse(recentKey)) {
        void store.loadHistory(businessId, path, { revision }).catch(() => {});
      }
    }, [businessId, recentKey]);

    const headerControls = h(ui.Stack, { gap: 2 },
      h(ui.SearchField, {
        width: "100%", value: search, label: "Search documents", placeholder: "Search documents…",
        onChange: value => { resetRecall(); onSearch(value); },
      }),
      // A document only staff can read says so on its own row.
      !recallMode && !compact
        ? h(ui.Tabs, {
            variant: "segmented", label: "Filter context documents", value: filter, onChange: onFilter,
            items: [{ value: "all", label: "All" }, { value: "foundations", label: "Foundations" }],
          }) : null);

    let listNavigation = null;
    let listContent;
    if (biz?.loading && !(biz.documents?.length)) {
      listContent = h(ui.Skeleton, { layout: "list" });
    } else if (biz?.error && !(biz.documents?.length)) {
      listContent = h(ui.Failure, {
        message: biz.error,
        retry: () => void store.loadBusiness(businessId, { force: true }).catch(() => {}),
      });
    } else if (recallMode) {
      listNavigation = h(ui.BackButton, { label: "Search results", onClick: resetRecall });
      const matchedIds = new Set(recallResult?.memory?.matchedDocumentIds ?? []);
      const recalledDocs = (recallResult?.context?.documents ?? []).filter((d) => !matchedIds.size || matchedIds.has(d.id));
      listContent = h(ui.Stack, { gap: 4 },
        recallError ? h(ui.Failure, { message: recallError, retry: runRecall }) : null,
        recallLoading ? ui.Status("Searching across documents") : null,
        recallResult
          ? h(ui.Stack, { gap: 4 },
              recallResult.memory?.evidence
                ? h(ui.ContextBox, { label: "Answer" },
                    ui.Paragraph(recallResult.memory.evidence))
                : null,
              recalledDocs.length
                ? h(ui.ListGroup, { label: "Sources", count: recalledDocs.length },
                    ...recalledDocs.map((doc) => h(ui.SelectRow, {
                      key: doc.id || doc.path,
                      title: doc.title || doc.path,
                      meta: contextFormatAge(doc.updatedAt),
                      selected: selectedPath?.toLowerCase() === doc.path.toLowerCase(),
                      onOpen: () => onSelectDoc?.(doc.path),
                    })))
                : h(ui.EmptyState, { glyph: "search", title: "No matching documents", description: "Try a broader phrase.", frame: "none" }))
          : null);
    } else if (!organized.foundations.length && !organized.groups.length) {
      listContent = h(ui.EmptyState, {
        glyph: "search",
        title: search.trim() ? "No matching documents" : "No documents yet",
        description: search.trim() ? `Nothing matched "${search.trim()}".` : "Ask an agent in a chat to write one. It shows up here.",
        action: search.trim() ? h(ui.Button, { variant: "subtle", onClick: () => onSearch("") }, "Clear search") : null,
        frame: "none",
      });
    } else {
      const flatDocs = organized.groups.flatMap((g) => g.documents.map((doc) => ({ doc, groupName: g.name })));
      const isSearching = Boolean(search.trim());
      const useTopicsHome = !isSearching && (organized.groups.length >= 2 || flatDocs.length > 8);

      const topicTone = (name) => {
        const lower = String(name ?? "").toLowerCase();
        if (lower.includes("foundation") || lower.includes("business")) return "blue";
        if (lower.includes("operation") || lower.includes("rule")) return "purple";
        if (lower.includes("customer") || lower.includes("market")) return "green";
        if (lower.includes("note") || lower.includes("decision")) return "blue";
        if (lower.includes("meeting")) return "amber";
        if (lower.includes("source") || lower.includes("evidence")) return "purple";
        return "blue";
      };

      const topicGlyph = (name) => {
        const lower = String(name ?? "").toLowerCase();
        if (lower.includes("foundation") || lower.includes("business")) return "bulb";
        if (lower.includes("operation") || lower.includes("rule")) return "radar";
        if (lower.includes("customer") || lower.includes("market")) return "people";
        if (lower.includes("note") || lower.includes("decision")) return "edit";
        if (lower.includes("meeting")) return "message";
        if (lower.includes("source") || lower.includes("evidence")) return "pin";
        return "sparkles";
      };

      // Never repeat a section's own group name as the subtitle inside that section;
      // show the topic name only inside cross-topic "Recently updated" / search views.
      const renderDocRow = (doc, { showTopic = null } = {}) => {
        const internal = contextIsInternal(doc);
        const desc = typeof doc.description === "string" && doc.description.trim() ? doc.description.trim() : null;
        const kind = doc.file ? "File" : "Document";
        const author = contextDocAuthor(doc, store.historyState(businessId, doc.path)?.data);
        const detail = doc.file?.name || (desc && desc !== doc.title ? desc.split(/\r?\n/)[0] : "");
        return h(ui.SelectRow, {
          key: doc.id || doc.path,
          avatar: h(ui.GlyphTile, { glyph: doc.file ? "pin" : "edit", tone: doc.file ? "purple" : "blue", label: kind }),
          title: doc.title || doc.path,
          subtitle: [author, showTopic, doc.file ? (doc.file.name !== doc.title && detail) : !showTopic && detail].filter(Boolean).join(" · ") || kind,
          meta: doc.updatedAt ? "Edited " + contextFormatAge(doc.updatedAt) : null,
          chips: [
            ...(internal ? [{ label: "Staff only", glyph: "lock", tone: "amber" }] : []),
            ...(doc.origin ? [{ label: "SharePoint", tone: "blue" }] : []),
          ],
          selected: selectedPath?.toLowerCase() === doc.path.toLowerCase(),
          onOpen: () => onSelectDoc?.(doc.path),
        });
      };

      const renderFoundationsGroup = () => (
        organized.foundations.length
          ? h(ui.ListGroup, {
              label: "Foundations",
              description: "Core business profile, goals, rules and notes read by every agent.",
              count: `${organized.foundations.filter((f) => f.coverageState !== "missing").length}/${organized.foundations.length}`,
              tone: organized.missingFoundationsCount > 0 ? "attention" : undefined,
            },
              ...organized.foundations.map((topic) => {
                const doc = topic.document;
                const openPath = doc?.path ?? (topic.coverageState === "section" ? topic.coveragePath : null);
                const isSelected = !!openPath && selectedPath?.toLowerCase() === openPath.toLowerCase();
                return h(ui.SelectRow, {
                  key: topic.id,
                  avatar: h(ui.GlyphTile, { glyph: openPath ? "edit" : "minus", label: openPath ? "Document" : "Not written yet" }),
                  title: topic.title,
                  subtitle: doc
                    ? (compact ? (doc.description || undefined) : `${doc.path} · ${contextFormatAge(doc.updatedAt)}`)
                    : topic.coverageState === "section"
                      ? `Covered in ${topic.coveragePath}${topic.coverageHeading ? ` (${topic.coverageHeading})` : ""}`
                      : "Ask an agent to write it",
                  meta: doc ? "Edited " + contextFormatAge(doc.updatedAt) : topic.coverageState === "missing" ? "Not written yet" : "Covered",
                  quiet: topic.coverageState === "missing",
                  selected: isSelected,
                  onOpen: openPath ? () => onSelectDoc?.(openPath) : undefined,
                });
              }))
          : null
      );

      if (useTopicsHome && activeTopic) {
        const pickedGroup = activeTopic === "__foundations__"
          ? null
          : organized.groups.find((g) => g.name === activeTopic);
        const desc = pickedGroup ? contextGroupDescription(pickedGroup.name, biz?.defaults) : "";
        listNavigation = h(ui.BackButton, { label: "Topics", size: "text", onClick: () => setSelectedSection(null) });
        listContent = h(ui.Stack, { gap: 3 },
          activeTopic === "__foundations__"
            ? renderFoundationsGroup()
            : pickedGroup
              ? h(ui.ListGroup, {
                  label: pickedGroup.name,
                  description: desc || undefined,
                  count: pickedGroup.documents.length,
                }, ...pickedGroup.documents.map((doc) => renderDocRow(doc)))
              : null,
          pickedGroup && openTab ? h(ui.ListGroup, null, h(ui.SelectRow, {
            avatar: h(ui.GlyphTile, { glyph: "clock", tone: "blue" }),
            title: "View jobs",
            subtitle: "This topic lists saved documents. Find on-demand and recurring work in Jobs.",
            onOpen: () => openTab("jobs", { businessId, params: { view: "list" } }),
          })) : null);
      } else if (useTopicsHome) {
        // Put the latest edits in view before the folders, including newly uploaded files.
        const foundationPresent = organized.foundations.filter((f) => f.coverageState !== "missing").length;
        const foundationMissing = organized.missingFoundationsCount;
        listContent = h(ui.Stack, { gap: 4 },
          h(ui.SignalSummary, {
            label: "Context coverage",
            items: [
              { tone: "attention", label: "Missing foundations", count: foundationMissing },
              { tone: "good", label: "Foundations ready", count: foundationPresent },
              { tone: "moving", label: "Documents", count: organized.totalCount },
            ],
          }),
          foundationMissing > 0
            ? h(ui.Callout, {
                tone: "attention",
                eyebrow: "Foundations",
                title: `${foundationMissing} core topic${foundationMissing === 1 ? "" : "s"} missing`,
                detail: "Ask an agent to write them, so every agent starts out knowing your business.",
                onOpen: () => setSelectedSection("__foundations__"),
              })
            : null,
          recentDocs.length
            ? h(ui.ListGroup, { label: "Recently edited documents" },
                ...recentDocs.map((doc) => renderDocRow(doc, { showTopic: contextDocGroup(doc) })))
            : null,
          h(ui.ListGroup, {
            label: "Topics",
            count: (organized.foundations.length ? 1 : 0) + organized.groups.length,
          },
            organized.foundations.length
              ? h(ui.SelectRow, {
                  key: "__foundations__",
                  avatar: h(ui.Marked, { tone: foundationMissing > 0 ? "attention" : "good", label: foundationMissing > 0 ? "Needs foundations" : "Complete" },
                    h(ui.GlyphTile, { glyph: "bulb", tone: foundationMissing > 0 ? "amber" : "good" })),
                  title: "Foundations",
                  subtitle: foundationMissing > 0
                    ? `${foundationMissing} core topic${foundationMissing === 1 ? "" : "s"} missing`
                    : "Profile, goals, rules and notes",
                  meta: h(ui.SignalPill, { tone: foundationMissing > 0 ? "attention" : "good" }, `${foundationPresent}/${organized.foundations.length}`),
                  onOpen: () => setSelectedSection("__foundations__"),
                })
              : null,
            ...organized.groups.map((group) => h(ui.SelectRow, {
              key: group.name,
              avatar: h(ui.GlyphTile, { glyph: topicGlyph(group.name), tone: topicTone(group.name) }),
              title: group.name,
              subtitle: compact ? undefined : contextGroupDescription(group.name, biz?.defaults) || undefined,
              meta: group.documents.length === 1 ? "1 doc" : group.documents.length + " docs",
              onOpen: () => setSelectedSection(group.name),
            }))));
      } else {
        const docSections = organized.groups.map((group) =>
          h(ui.ListGroup, {
            key: group.name,
            label: group.name,
            description: contextGroupDescription(group.name, biz?.defaults) || undefined,
            count: group.documents.length,
          }, ...group.documents.map((doc) => renderDocRow(doc))));
        listContent = h(ui.Stack, { gap: 4 },
          renderFoundationsGroup(),
          ...docSections);
      }
    }

    if (search.trim() && !recallMode) {
      listContent = h(ui.Stack, { gap: 3 },
        h(ui.ListGroup, null, h(ui.SelectRow, {
          avatar: h(ui.GlyphTile, { glyph: "sparkles", tone: "blue" }),
          title: `Ask about “${search.trim()}”`,
          subtitle: "Find answers in your documents",
          onOpen: runRecall,
        })), listContent);
    }
    const clearFilters = () => {
      onSearch("");
      onFilter("all");
      resetRecall();
      setSelectedSection(null);
    };
    if (!compact && listNavigation) listContent = h(ui.Stack, { gap: 2 }, listNavigation, listContent);
    return { headerControls, listContent, listNavigation, recallMode, clearFilters, totalCount: organized.totalCount };
  }

  // ---- Main Workspace (Full Dock Page + Side Panel / Embedded Tab) ------------
  function ContextWorkspace({
    workspaceBusiness,
    businessId: requestedBusinessId = null,
    initialPath = null,
    initialDocRef = null,
    initialMode = null,
    params = {},
    initialSource = null,
    communityOrigin = null,
    compact = false,
    embedded = false,
    openTab,
    onOpenFull,
    onCopyLink,
    copyText,
    openExternal,
    session,
    registerCommands,
  }) {
    useStoreTick();
    const brandPart = helpers.brand ?? null;
    const rawParams = /** @type {any} */ (params);
    const brandPlaceFrom = (raw = {}) => ({
      section: "brand",
      ...(raw.brand ? { brand: raw.brand } : {}),
      ...(raw.item ? { item: raw.item } : ["website", "brands", "signin"].includes(raw.view) ? { view: raw.view } : {}),
    });
    const initialSection = rawParams?.section === "brand" && brandPart
      ? "brand"
      : (rawParams?.section === "photos" || initialMode === "photos") && ContextPhotosView
        ? "photos"
        : "documents";
    const [selectedBusinessId, setSelectedBusinessId] = React.useState(requestedBusinessId);
    const [selectedPath, setSelectedPath] = React.useState(initialPath);
    const [lastSave, setLastSave] = React.useState(null);
    const [activeSection, setActiveSection] = React.useState(initialSection);
    const [brandPlace, setBrandPlace] = React.useState(() => brandPlaceFrom(params));
    const [brandDraft, setBrandDraft] = React.useState(false);
    const [sourceOpen, setSourceOpen] = React.useState(initialMode === "source");
    const [sourceProduct, setSourceProduct] = React.useState(initialMode === "source" ? initialSource : null);
    const [creating, setCreating] = React.useState(Boolean(canEdit && initialMode === "new"));
    React.useEffect(() => {
      if (lastSave && lastSave.path !== selectedPath) setLastSave(null);
    }, [lastSave, selectedPath]);
    const [filter, setFilter] = React.useState("all");
    const [search, setSearch] = React.useState("");
    const [listCollapsed, setListCollapsed] = React.useState(false);
    const [editingDoc, setEditingDoc] = React.useState(false);
    const [leaveWarning, setLeaveWarning] = React.useState(null);
    const [editRequestTick, setEditRequestTick] = React.useState(0);
    React.useEffect(() => {
      if (!editingDoc) setLeaveWarning(null);
    }, [editingDoc]);

    React.useEffect(() => {
      if (!embedded || !requestedBusinessId) void store.loadBusinesses().catch(() => {});
    }, [embedded, requestedBusinessId]);

    React.useEffect(() => {
      if (requestedBusinessId) setSelectedBusinessId(requestedBusinessId);
    }, [requestedBusinessId]);

    React.useEffect(() => {
      if (initialPath) { setActiveSection("documents"); setSelectedPath(initialPath); setSourceOpen(false); setCreating(false); }
    }, [initialPath]);

    React.useEffect(() => {
      if (initialMode === "source") { setActiveSection("documents"); setSourceOpen(true); setSourceProduct(initialSource ?? null); setCreating(false); }
      else if (initialMode === "photos" && ContextPhotosView) { setActiveSection("photos"); setSourceOpen(false); setCreating(false); }
      else if (initialMode === "new" && canEdit) { setActiveSection("documents"); setCreating(true); setSourceOpen(false); }
    }, [initialMode, initialSource, canEdit]);

    const activeBusiness = contextPickBusiness(store.businesses, {
      requestedId: selectedBusinessId,
      communityOrigin,
      rememberedId: store.rememberedBusinessId,
    });
    const businessId = embedded && requestedBusinessId ? requestedBusinessId : activeBusiness?.businessId ?? selectedBusinessId ?? null;
    const bizState = store.businessState(businessId);

    React.useEffect(() => {
      if (activeSection === "brand" && brandPart && businessId) {
        void brandPart.load(businessId, brandPlace);
      }
    }, [activeSection, businessId, brandPlace.brand]);

    // Resolve a chat link once against a fresh, visible index. Never pass
    // a pasted path directly to the document API or reopen on Back.
    const [linkState, setLinkState] = React.useState(initialDocRef ? "loading" : null);
    const [linkAttempt, retryLink] = React.useReducer(n => n + 1, 0);
    React.useEffect(() => {
      if (!businessId) return;
      let active = true;
      if (initialDocRef) setLinkState("loading");
      void store.loadBusiness(businessId, { force: true }).then(index => {
        if (!active || !initialDocRef) return;
        const found = contextFindDoc(index.documents, initialDocRef);
        if (!found?.path) { setLinkState("missing"); return; }
        setActiveSection("documents");
        setSourceOpen(false);
        setCreating(false);
        setSelectedPath(found.path);
        setLinkState(null);
        void store.loadDocument(businessId, found.path, { force: true }).catch(() => {});
      }).catch(() => { if (active && initialDocRef) setLinkState("failed"); });
      return () => { active = false; };
    }, [businessId, initialDocRef, linkAttempt]);

    // Agents write Context while a person has it open. The list follows along, and so does the document on
    // screen, except one being edited: saving that says so when someone else saved first.
    const openDoc = React.useRef(null);
    openDoc.current = { path: selectedPath, editing: editingDoc };
    useWorkRefresh(React, () => {
      // The first read is the effect above.
      if (!businessId || !store.businessState(businessId)?.loadedAt) return undefined;
      return store.loadBusiness(businessId, { force: true, quiet: true }).then((index) => {
        const { path, editing } = openDoc.current;
        const shown = path && !editing ? store.docState(businessId, path)?.doc : null;
        const latest = shown && index?.documents?.find((doc) => doc.id === shown.id);
        if (latest && latest.revision > shown.revision) return store.loadDocument(businessId, shown.path, { force: true });
        return undefined;
      });
    }, [businessId], () => store.changed?.(businessId));

    const guardUnsaved = (actionLabel, proceed) => {
      if (editingDoc || brandDraft) {
        setLeaveWarning(`Save or cancel your draft before ${actionLabel}.`);
        return;
      }
      setLeaveWarning(null);
      proceed();
    };

    const switchBusiness = (nextId) => {
      if (nextId === selectedBusinessId) return;
      guardUnsaved("switching businesses", () => {
        setSelectedBusinessId(nextId);
        store.rememberBusiness(nextId);
        setSelectedPath(null);
        setSourceOpen(false);
        setCreating(false);
        setBrandPlace({ section: "brand" });
      });
    };

    const openBrand = (next, { keepNotice = false } = {}) => {
      if (!keepNotice && businessId) brandPart?.dismiss?.(businessId);
      setBrandPlace({ section: "brand", ...(next ?? {}) });
    };

    const switchSection = (nextSection) => {
      if (nextSection === activeSection) return;
      guardUnsaved(`opening ${nextSection === "brand" ? "Brand" : nextSection === "photos" ? "Photos" : "Documents"}`, () => {
        if (businessId) brandPart?.dismiss?.(businessId);
        setSourceOpen(false);
        setCreating(false);
        if (nextSection !== "documents") setSelectedPath(null);
        if (nextSection === "brand") setBrandPlace({ section: "brand" });
        setActiveSection(nextSection);
      });
    };

    const sourcePermissions = helpers.sourcePermissions ?? { view: true, connect: Boolean(helpers.staff) };
    const openSource = () => {
      guardUnsaved("connecting a folder", () => {
        setActiveSection("documents");
        setCreating(false);
        setSourceProduct(null);
        setSourceOpen(true);
      });
    };
    const openCreate = () => {
      if (!canEdit) return;
      guardUnsaved("starting a new document", () => {
        setActiveSection("documents");
        setSourceOpen(false);
        setCreating(true);
      });
    };
    const handleDocSaved = (saved) => {
      const savedPath = saved?.path ?? null;
      setActiveSection("documents");
      setCreating(false);
      setEditingDoc(false);
      setLeaveWarning(null);
      if (savedPath) {
        setLastSave({ path: savedPath, group: contextDocGroup(saved), revision: saved?.revision ?? null });
        setSelectedPath(savedPath);
        if (saved?.body == null) void store.loadDocument(businessId, savedPath, { force: true }).catch(() => {});
      }
    };

    const refreshAll = () => {
      guardUnsaved("refreshing Context", () => {
        if (!embedded || !requestedBusinessId) void store.loadBusinesses({ force: true }).catch(() => {});
        if (businessId) {
          void store.loadBusiness(businessId, { force: true }).catch(() => {});
          if (selectedPath) void store.loadDocument(businessId, selectedPath, { force: true }).catch(() => {});
        }
      });
    };

    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({
        editing: editingDoc || creating || brandDraft,
        getParams: () => activeSection === "brand"
          ? { section: "brand", ...(brandPlace.brand ? { brand: brandPlace.brand } : {}), ...(brandPlace.item ? { item: brandPlace.item } : {}), ...(brandPlace.view ? { view: brandPlace.view } : {}) }
          : activeSection === "photos"
            ? { section: "photos" }
            : selectedPath ? { path: selectedPath } : {},
        edit: () => { if (activeSection === "documents" && selectedPath) setEditRequestTick((n) => n + 1); },
        toggleList: () => setListCollapsed((v) => !v),
        refresh: refreshAll,
      });
      return () => registerCommands(null);
    }, [selectedPath, businessId, registerCommands, editingDoc, creating, brandDraft, activeSection, brandPlace]);

    const businessOptions = store.businesses.map((b) => ({
      id: b.businessId,
      label: b.name || b.businessId,
    }));

    const businessPicker = !embedded && businessOptions.length > 0
      ? h(ui.Pill, {
          label: "Business",
          value: businessId ?? "",
          options: businessOptions,
          placeholder: "Choose business",
          onChange: switchBusiness,
        })
      : null;

    const { headerControls, listContent, listNavigation, recallMode, clearFilters, totalCount } = useContextListPane({
      businessId,
      selectedPath,
      filter,
      onFilter: setFilter,
      search,
      onSearch: setSearch,
      onSelectDoc: (docPath) => guardUnsaved("opening another document", () => { setActiveSection("documents"); setSourceOpen(false); setCreating(false); setSelectedPath(docPath); }),
      openTab,
      showRecent: activeSection === "documents" && !sourceOpen && !creating && (compact ? !selectedPath : !listCollapsed),
      openExternal,
      compact,
    });

    if (!embedded && store.businessesLoading && !store.businesses.length) {
      const hdr = h(ui.PanelHeader, { title: CONTEXT_TITLE, glyph: "bulb" });
      return compact
        ? h(ui.Subview, { header: hdr }, h(ui.PanelBody, null, h(ui.Skeleton, { layout: "list" })))
        : h(ui.Page, { label: "Black 4 Context", header: hdr }, h(ui.PanelBody, null, h(ui.Skeleton, { layout: "list" })));
    }
    if (!embedded && store.businessesError && !store.businesses.length) {
      const hdr = h(ui.PanelHeader, { title: CONTEXT_TITLE, glyph: "bulb" });
      const err = h(ui.PanelBody, null, h(ui.Failure, { message: store.businessesError, retry: () => void store.loadBusinesses({ force: true }).catch(() => {}) }));
      return compact ? h(ui.Subview, { header: hdr }, err) : h(ui.Page, { label: "Black 4 Context", header: hdr }, err);
    }
    if (!businessId) {
      const empty = h(ui.PanelBody, null, h(ui.EmptyState, { glyph: "bulb", title: "No businesses available", description: "Choose a community where you manage a business.", frame: "none" }));
      if (embedded) return empty;
      const hdr = h(ui.PanelHeader, { title: CONTEXT_TITLE, glyph: "bulb" });
      return compact ? h(ui.Subview, { header: hdr }, empty) : h(ui.Page, { label: "Black 4 Context", header: hdr }, empty);
    }

    if (linkState === "loading") return h(ui.PanelBody, null, ui.Status("Opening document"));
    if (linkState) return h(ui.PanelBody, null,
      h(ui.Failure, { message: linkState === "failed" ? "Couldn’t load Context." : "This document is no longer available to you.", retry: retryLink }),
      h(ui.Button, { variant: "outline", onClick: () => setLinkState(null) }, "Browse Context"));

    const shownDoc = selectedPath ? store.docState(businessId, selectedPath)?.doc : null;
    const savedNoticeMatches = Boolean(
      lastSave
      && lastSave.path === selectedPath
      && (!lastSave.revision || !shownDoc?.revision || shownDoc.revision === lastSave.revision),
    );
    // Too narrow for both, the document stands alone, so it needs its own way back to the list.
    const detailNode = (alone) => creating && canEdit
      ? h(ContextDocEditor, {
          key: `create:${businessId}`,
          businessId,
          compact,
          onSaved: handleDocSaved,
          onCancel: () => { setCreating(false); setEditingDoc(false); setLeaveWarning(null); },
          onUnsaved: setEditingDoc,
          leaveWarning,
          onDismissLeaveWarning: () => setLeaveWarning(null),
        })
      : sourceOpen && ContextSourceView
        ? h(ContextSourceView, {
            key: `source:${businessId}:${sourceProduct ?? ""}`,
            businessId,
            businessName: workspaceBusiness?.name || activeBusiness?.name || helpers.businessName || "this business",
            initialSource: sourceProduct,
            permissions: sourcePermissions,
            onBack: () => { setSourceOpen(false); setSourceProduct(null); },
            openExternal,
            onCopyLink,
          })
        : selectedPath
        ? h(ContextDocView, {
            key: `doc:${businessId}:${selectedPath}`,
            businessId,
            path: selectedPath,
            savedTo: savedNoticeMatches
              ? `Saved${lastSave.revision ? ` rev ${lastSave.revision}` : ""} to ${workspaceBusiness?.name || activeBusiness?.name || "business"} Context · ${lastSave.group}` : null,
            compact,
            onBack: alone ? () => setSelectedPath(null) : null,
            onOpenDoc: (nextPath) => guardUnsaved("opening another document", () => { setSelectedPath(nextPath); }),
            onOpenFull: onOpenFull ? (p) => onOpenFull({ business: businessId, path: p }) : null,
            onCopyLink,
            openTab,
            openExternal,
            onArchived: () => setSelectedPath(null),
            onDocSaved: handleDocSaved,
            onUnsaved: setEditingDoc,
            leaveWarning,
            onDismissLeaveWarning: () => setLeaveWarning(null),
            editRequestTick,
            session,
          })
        : h(ui.PanelBody, null,
            h(ui.EmptyState, {
              glyph: "bulb",
              title: activeBusiness?.name ? `${activeBusiness.name} Context` : "Business Context",
              description: canEdit
                ? "Choose a document on the left to read or edit it, or write a new document right here."
                : "Choose a document on the left to read it.",
              action: canEdit ? h(ui.Button, { variant: "prominent", size: "sm", onClick: openCreate }, "New document") : undefined,
              frame: "none",
            }));

    const sectionTabItems = [
      { value: "documents", label: "Documents" },
      ...(brandPart ? [{ value: "brand", label: "Brand" }] : []),
      ...(ContextPhotosView ? [{ value: "photos", label: "Photos" }] : []),
    ];
    const sectionTabsBar = sectionTabItems.length > 1
      ? h(ui.Toolbar, { flush: true }, h(ui.Tabs, {
          label: "Context",
          value: activeSection,
          items: sectionTabItems,
          onChange: switchSection,
        }))
      : null;

    const listActions = h(compact ? React.Fragment : ui.Actions, null,
      canEdit && !creating ? h(ui.Button, { size: "sm", variant: "outline", onClick: openCreate }, "New document") : null,
      h(ui.Menu, { label: "Context actions", items: [
        { label: "Refresh", onSelect: refreshAll },
        ...(sourcePermissions.connect ? [{ label: "Connect a folder", onSelect: openSource }] : []),
        ...(compact && !embedded && onOpenFull ? [{ label: "Open full page", onSelect: () => onOpenFull({ business: businessId }) }] : []),
        ...(!compact ? [{ label: listCollapsed ? "Show document list" : "Hide document list", onSelect: () => setListCollapsed(v => !v) }] : []),
        ...(!brandPart && openTab ? [{ label: "Brand Kit", onSelect: () => openTab("company", { businessId, params: { section: "brand" } }) }] : []),
      ] }));

    if (activeSection === "brand" && brandPart) {
      const brandHead = brandPart.head(brandPlace);
      const brandHeader = brandHead
        ? h(ui.PanelHeader, {
            title: brandHead.title,
            hideTrailing: brandDraft,
            navigation: h(ui.BackButton, { label: brandHead.back, onClick: () => openBrand(brandHead.to) }),
          })
        : h(ui.PanelHeader, { title: CONTEXT_TITLE, glyph: "bulb" });
      const brandBody = h(ui.PanelBody, { key: JSON.stringify(brandPlace), narrow: true },
        h(brandPart.View, {
          businessId,
          place: brandPlace,
          open: openBrand,
          openTab,
          openExternal,
          copyText: copyText ?? onCopyLink,
          onDraft: setBrandDraft,
        }));
      return embedded
        ? h(React.Fragment, null, brandHeader, brandHead ? null : sectionTabsBar, brandBody)
        : h(ui.Page, { label: "Black 4 Context", header: brandHeader }, brandHead ? null : sectionTabsBar, brandBody);
    }

    if (activeSection === "photos" && ContextPhotosView) {
      const photosHeader = h(ui.PanelHeader, { title: CONTEXT_TITLE, glyph: "bulb" });
      const photosView = h(ContextPhotosView, {
        key: `photos:${businessId}`,
        businessId,
        businessName: workspaceBusiness?.name || activeBusiness?.name || helpers.businessName || "this business",
        onBack: () => switchSection("documents"),
        openExternal,
        embedded: true,
        topBar: h(React.Fragment, null, photosHeader, sectionTabsBar),
      });
      return embedded ? photosView : h(ui.Page, { label: "Black 4 Context", fill: true }, photosView);
    }

    if (compact) {
      if (creating || sourceOpen || selectedPath) return detailNode(true);
      return h(React.Fragment, null,
        h(ui.PanelHeader, { navigation: listNavigation, title: listNavigation ? undefined : CONTEXT_TITLE, glyph: "bulb", actions: listActions }),
        listNavigation ? null : sectionTabsBar,
        h(ui.PanelBody, null, h(ui.Stack, { gap: 4 }, businessPicker, headerControls, listContent)));
    }

    // Full Dock Workspace mode: Split list + live reader/editor.
    const pageHeader = h(ui.PanelHeader, {
      title: CONTEXT_TITLE,
      glyph: "bulb",
      meta: !embedded && activeBusiness?.name ? ui.Caption(`${activeBusiness.name} · ${totalCount} docs`) : undefined,
      actions: h(ui.Actions, null, businessPicker, listActions),
    });

    const split = h(ui.Split, {
      label: "Context documents",
      listHeader: headerControls,
      list: listContent,
      listFooter: embedded ? undefined : h(ui.QuietLine, { glyph: "bulb" }, "Keys: E edit · L toggle list · R refresh"),
      detail: detailNode,
      showing: Boolean(creating || sourceOpen || selectedPath),
      collapsed: listCollapsed,
    });
    if (embedded) {
      return h(React.Fragment, null, pageHeader, sectionTabsBar, h(ui.PanelFrame, null, split));
    }

    return h(ui.Page, { label: "Black 4 Context", header: pageHeader, fill: true }, sectionTabsBar, split);
  }

  // ---- Save Message to Context Dialog (Message Action) ------------------------
  function ContextCaptureDialog({ message, session, communityOrigin, close, onSaved, staff = true }) {
    useStoreTick();
    const ch = session?.channels?.get?.(message?.channelId);
    const isPublic = !!ch && ch.visibility === "public" && !ch.private && !ch.hidden && !ch.huddle;
    const channelName = ch?.name ?? "";
    const initialDraft = React.useMemo(
      () => contextDraftFromMessage(message, { channelName, isPublic }),
      [message?.id, message?.content, channelName, isPublic],
    );

    const [selectedBusinessId, setSelectedBusinessId] = React.useState(null);
    const [mode, setMode] = React.useState("append"); // "append" | "create"
    const [targetPath, setTargetPath] = React.useState("");
    const [newPath, setNewPath] = React.useState(initialDraft.newPath);
    const [title, setTitle] = React.useState(initialDraft.title);
    const [body, setBody] = React.useState(initialDraft.appendBlock);
    const [audience, setAudience] = React.useState("customer");
    const [note, setNote] = React.useState(initialDraft.note);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");

    React.useEffect(() => {
      void store.loadBusinesses().catch(() => {});
    }, []);

    const activeBusiness = contextPickBusiness(store.businesses, {
      requestedId: selectedBusinessId,
      communityOrigin,
      rememberedId: store.rememberedBusinessId,
    });
    const businessId = activeBusiness?.businessId ?? null;
    const bizState = store.businessState(businessId);
    const docs = bizState?.documents ?? [];

    React.useEffect(() => {
      if (businessId) void store.loadBusiness(businessId).catch(() => {});
    }, [businessId]);

    // Default append target to NOTES.md when available, otherwise first document.
    React.useEffect(() => {
      if (!docs.length) { setTargetPath(""); return; }
      if (targetPath && docs.some((d) => d.path === targetPath)) return;
      const notes = docs.find((d) => d.path.toLowerCase() === "notes.md");
      setTargetPath(notes ? notes.path : docs[0].path);
    }, [businessId, docs.length]);

    const switchMode = (next) => {
      setMode(next);
      setBody(next === "append" ? initialDraft.appendBlock : initialDraft.body);
      setError("");
    };

    const submit = async (event) => {
      event?.preventDefault?.();
      if (!businessId) { setError("Choose a business first."); return; }
      setSaving(true);
      setError("");
      try {
        let saved;
        if (mode === "append" && targetPath) {
          const latest = await store.loadDocument(businessId, targetPath, { force: true });
          const combined = contextAppendMarkdown(latest?.body ?? "", body);
          saved = await store.saveDocument({
            businessId,
            path: latest.path,
            body: combined,
            expectedRevision: latest.revision,
            note: note.trim() || initialDraft.note,
          });
        } else {
          const pathToSave = newPath.trim();
          if (!pathToSave) { setError("Enter a document path."); setSaving(false); return; }
          saved = await store.saveDocument({
            businessId,
            path: pathToSave,
            title: title.trim() || initialDraft.title,
            body,
            ...(staff ? { audience: /^internal\//i.test(pathToSave) ? "internal" : audience } : {}),
            note: note.trim() || initialDraft.note,
          });
        }
        store.rememberBusiness(businessId);
        onSaved?.({ businessId, path: saved?.path ?? targetPath ?? newPath });
        close?.();
      } catch (err) {
        setError(String(err?.message ?? err ?? "Could not save to Context."));
      } finally {
        setSaving(false);
      }
    };

    const bizOptions = store.businesses.map((b) => ({ id: b.businessId, label: b.name || b.businessId }));
    const docOptions = docs.map((d) => ({ id: d.path, label: d.title ? `${d.title} (${d.path})` : d.path }));

    return h(DialogFrame, { title: "Save to Black 4 Context", close },
      h(ui.Stack, { as: "form", gap: 4, onSubmit: submit },
        h(ui.Group, null,
          h(ui.Row, {
            title: "Business",
            description: "Which business's context receives this note",
            trailing: bizOptions.length
              ? h(ui.Pill, { label: "Business", value: businessId ?? "", options: bizOptions, onChange: setSelectedBusinessId, disabled: saving })
              : ui.Status("Loading businesses"),
          }),
          h(ui.Row, {
            title: "Save mode",
            description: "Append to an existing doc (like NOTES.md) or create a new file",
            trailing: h(ui.Tabs, {
              variant: "segmented",
              label: "Save mode",
              value: mode,
              items: [
                { value: "append", label: "Append to doc" },
                { value: "create", label: "New doc" },
              ],
              onChange: switchMode,
            }),
          }),
          mode === "append"
            ? h(ui.Row, {
                title: "Target document",
                description: docs.length ? "Latest revision is fetched automatically before appending" : "No documents yet — switch to New doc",
                trailing: docOptions.length
                  ? h(ui.Pill, { label: "Target document", value: targetPath, options: docOptions, onChange: setTargetPath, disabled: saving })
                  : ui.Caption("None"),
              })
            : h(React.Fragment, null,
                h(ui.Row, {
                  title: "Path",
                  description: "For example, notes/decision.md",
                  trailing: h(ui.Input, { "aria-label": "New path", value: newPath, disabled: saving, width: "16rem", onChange: (e) => setNewPath(e.target.value) }),
                }),
                h(ui.Row, {
                  title: "Title",
                  trailing: h(ui.Input, { "aria-label": "Title", value: title, disabled: saving, width: "16rem", onChange: (e) => setTitle(e.target.value) }),
                }),
                staff ? h(ui.SegmentedField, {
                  label: "Visibility",
                  value: /^internal\//i.test(newPath.trim()) ? "internal" : audience,
                  disabled: /^internal\//i.test(newPath.trim()),
                  items: [
                    { value: "customer", label: "Customer" },
                    { value: "internal", label: "Staff" },
                  ],
                  onChange: setAudience,
                }) : null),
          h(ui.Row, {
            title: "Change note",
            trailing: h(ui.Input, { "aria-label": "Change note", value: note, disabled: saving, width: "16rem", onChange: (e) => setNote(e.target.value) }),
          })),
        h(ui.TextField, {
          label: mode === "append" ? "Markdown section to append" : "Markdown body",
          rows: 7,
          value: body,
          disabled: saving,
          onChange: setBody,
        }),
        error ? ui.ErrorLine(error) : null,
        h(ui.Actions, null,
          h(ui.Button, { variant: "prominent", type: "submit", loading: saving, disabled: mode === "append" && !targetPath },
            mode === "append" ? "Append to Context" : "Create Context doc"),
          h(ui.Button, { variant: "outline", disabled: saving, onClick: close }, "Cancel"))));
  }

  // ---- Rich In-Chat Link Card -------------------------------------------------
  function ContextLinkCard({ url, onOpenPanel, preview }) {
    useStoreTick();
    const [failed, setFailed] = React.useState(false);
    const visit = async () => {
      setFailed(false);
      try { if (await onOpenPanel?.(url) === false) setFailed(true); }
      catch { setFailed(true); }
    };
    const parsed = contextUrlParse(url);
    const businessId = parsed?.businessId ?? null;
    const docRef = parsed?.doc ?? null;
    const biz = store.businessState(businessId);

    React.useEffect(() => {
      if (businessId && docRef) void store.loadBusiness(businessId, { force: true }).catch(() => {});
    }, [businessId, docRef]);

    if (!parsed) return null;
    const found = docRef ? contextFindDoc(biz?.documents ?? [], docRef) : null;
    const bizName = helpers.businessName || biz?.business?.name || "Black 4";
    const title = found?.title || (docRef ? "Context document" : bizName + " Context");
    // Keep the audience first in the caption. A badge beside the title can
    // squeeze it out entirely when Buzz also shows the remove control.
    const subtitle = found
      ? [contextIsInternal(found) ? "Staff only" : null, bizName, contextDocGroup(found)].filter(Boolean).join(" · ")
      : docRef ? bizName : "Browse existing documents";
    const loading = Boolean(docRef && !found && (!biz || biz.loading));
    if (preview) return preview({ title, glyph: "bulb", loading, visit,
      caption: failed ? "Couldn't open the side panel. Try again." : subtitle });

    return h(ui.MessageCard, { label: "Black 4 Context" },
      h(ui.MessageRow, {
        avatar: h(ui.GlyphTile, { glyph: "bulb", tone: "blue" }),
        title, subtitle, loading,
        onOpen: visit,
        onActivate: visit,
        activateLabel: `Open ${title} in side panel`,
        openLabel: "Open",
      }),
      failed ? h(ui.Failure, { message: "Couldn't open the side panel.", retry: visit }) : null);
  }

  return {
    ContextWorkspace,
    ContextDocView,
    ContextDocEditor,
    ContextCaptureDialog,
    ContextLinkCard,
  };
}
