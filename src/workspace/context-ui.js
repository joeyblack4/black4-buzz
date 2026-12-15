// ---- Black 4 Context: Buzz UI kit screens -----------------------------------
// Drawn strictly with kit/buzz-ui.js + Buzz's native Markdown, DocumentEditor and Dialog.
// Zero className, zero inline style, zero raw HTML controls.

function contextScreens(React, store, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const HostMarkdown = helpers.Markdown ?? null;
  const HostDocumentEditor = helpers.DocumentEditor ?? null;
  const HostDialog = helpers.Dialog ?? null;
  const workStore = helpers.workStore ?? null;

  function useStoreTick() {
    const [, setTick] = React.useState(0);
    React.useEffect(() => store.subscribe(() => setTick((n) => n + 1)), []);
    return store.revision;
  }

  function ContextMarkdown({ content, session }) {
    const text = String(content ?? "");
    if (!text.trim()) return h(ui.EmptyState, { glyph: "edit", title: "Empty document", description: "Edit this document to add content.", frame: "none" });
    if (HostMarkdown) return h(HostMarkdown, { content: text, session, scale: "document" });
    return ui.Pre(text);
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
  }) {
    const isCreate = !existingDoc;
    const [createMode, setCreateMode] = React.useState(initial.upload ? "upload" : "write");
    const [group, setGroup] = React.useState(
      initial.group ?? (existingDoc ? contextDocGroup(existingDoc) : initial.upload ? "Sources & evidence" : "Additional context"),
    );
    const [pickedGroup, setPickedGroup] = React.useState(Boolean(initial.group));
    const [path, setPath] = React.useState(initial.path ?? existingDoc?.path ?? "");
    const [pathEdited, setPathEdited] = React.useState(Boolean(initial.path || existingDoc?.path));
    const [title, setTitle] = React.useState(initial.title ?? existingDoc?.title ?? "");
    const [body, setBody] = React.useState(initial.body ?? existingDoc?.body ?? "");
    const [note, setNote] = React.useState(initial.note ?? "");
    const [audience, setAudience] = React.useState(
      initial.audience ?? (contextIsInternal(existingDoc) ? "internal" : "customer"),
    );
    const [pickedFile, setPickedFile] = React.useState(null); // { name, contentType, sizeBytes, sizeLabel, bytes }
    const [fileError, setFileError] = React.useState("");
    const [editorSource, setEditorSource] = React.useState(false);
    const [editorLinkOpen, setEditorLinkOpen] = React.useState(false);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    const [conflict, setConflict] = React.useState(false);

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
      (existingDoc && (isRestrictedPath(existingDoc.path || "") || contextDocGroup(existingDoc) === "Meetings"))
      || (pathEdited && isRestrictedPath(path.trim()))
      || (isCreate && group === "Meetings"),
    );
    const effectiveAudience = pathLockedInternal ? "internal" : audience;

    const metadata = { version: 1, groups: [group], links: [] };
    const destination = [helpers.businessName, group, helpers.staff ? (effectiveAudience === "internal" ? "Staff only" : "Shared with business") : null].filter(Boolean).join(" · ");
    const valid = isCreate && createMode === "upload" ? !!pickedFile : !!(body.trim() || existingDoc?.file);
    const ready = valid && !!effectivePath && (!isCreate || !!title.trim() || pathEdited);
    const changeBody = next => { setBody(next); setError(""); };
    const handleFilePick = async (rawFile) => {
      setFileError("");
      setError("");
      if (!rawFile) return;
      const sizeBytes = Number(rawFile.size ?? 0);
      if (sizeBytes > CONTEXT_UPLOAD_MAX_BYTES) {
        setFileError(`File is ${contextFormatBytes(sizeBytes)} — max upload size is ${Math.round(CONTEXT_UPLOAD_MAX_BYTES / (1024 * 1024))} MiB.`);
        return;
      }
      try {
        const buffer = typeof rawFile.arrayBuffer === "function"
          ? await rawFile.arrayBuffer()
          : await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(reader.result);
              reader.onerror = () => reject(new Error("Could not read file."));
              reader.readAsArrayBuffer(rawFile);
            });
        const bytes = new Uint8Array(buffer);
        const fileName = String(rawFile.name || "document");
        const contentType = String(rawFile.type || "application/octet-stream");
        setPickedFile({
          name: fileName,
          contentType,
          sizeBytes: bytes.byteLength,
          sizeLabel: contextFormatBytes(bytes.byteLength),
          bytes,
        });
        if (!title.trim()) {
          setTitle(fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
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
            body: body.trim() ? body : undefined,
            audience: effectiveAudience,
            note: note.trim() || `Uploaded ${pickedFile.name} in Buzz`,
            contextMetadata: metadata,
            file: pickedFile,
          });
          onSaved?.(saved);
        } catch (err) {
          setError(String(err?.message ?? err ?? "Could not upload document."));
        } finally {
          setSaving(false);
        }
        return;
      }
      if (!body.trim() && !existingDoc?.file) { setError("Write document content before saving."); return; }
      const trimmedNote = note.trim() || (isCreate ? `Created ${effectivePath} in Buzz` : `Updated ${effectivePath} in Buzz`);
      setSaving(true);
      setError("");
      setConflict(false);
      try {
        const payload = {
          businessId,
          path: existingDoc ? existingDoc.path : effectivePath,
          body,
          note: trimmedNote,
          ...(title.trim() ? { title: title.trim() } : {}),
          audience: effectiveAudience,
          ...(isCreate && group ? { contextMetadata: metadata } : {}),
          ...(existingDoc ? { expectedRevision: existingDoc.revision } : {}),
          ...(existingDoc && effectivePath !== existingDoc.path ? { newPath: effectivePath } : {}),
        };
        const saved = await store.saveDocument(payload);
        onSaved?.(saved);
      } catch (err) {
        const msg = String(err?.message ?? err ?? "Could not save document.");
        setError(msg);
        setConflict(contextIsRevisionConflict(err));
      } finally {
        setSaving(false);
      }
    };

    const header = h(ui.PanelHeader, {
      title: isCreate ? (createMode === "upload" ? "Upload to Context" : "New context document") : `Edit ${existingDoc.title || existingDoc.path}`,
      navigation: h(ui.IconButton, { label: "Cancel editing", glyph: "back", disabled: saving, onClick: onCancel }),
    });

    const groupOptions = CONTEXT_GROUP_DEFS.filter(g => helpers.staff || g.id !== "Meetings").map((g) => ({ id: g.id, label: g.label }));

    const formBody = h(ui.PanelBody, { fit: !compact },
      h(ui.Stack, { as: "form", gap: 4, onSubmit: save },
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
                { value: "write", label: "Write doc" },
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
              description: "PDF, Word (.docx), Markdown, CSV, JSON, or text (up to 2 MiB). Black 4 extracts searchable text automatically.",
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
        isCreate
          ? h(ui.Group, null,
              h(ui.Row, {
                title: "Save in",
                description: contextGroupDescription(group) || "Where this document sits in Context",
                trailing: h(ui.Pill, {
                  label: "Save in",
                  value: group,
                  options: groupOptions,
                  disabled: saving,
                  onChange: next => { setGroup(next); setPickedGroup(true); setError(""); },
                }),
              }))
          : null,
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
                  ? "Locked to Staff only for Meetings and paths under internal/ or sources/meetings/."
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
              value: body,
              disabled: saving,
              onChange: changeBody,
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
                    placeholder: "Write or paste what the team and its agents should know…",
                  }))
              : h(ui.TextField, {
                  label: "Document content (Markdown)",
                  rows: compact ? 12 : 18,
                  value: body,
                  disabled: saving,
                  placeholder: "Write or paste what the team and its agents should know…",
                  onChange: changeBody,
                })),
        h(ui.Disclosure, { title: "File path and change note", defaultOpen: false },
          h(ui.Stack, { gap: 3 },
            h(ui.TextField, {
              label: "Path",
              rows: 1,
              description: isCreate ? "Auto-derived from title and section; edit to override (e.g. NOTES.md, operations/returns.md)" : "Change to move or rename this document",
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
        ? ui.Status(createMode === "upload" ? "Uploading to Black 4 Context" : "Saving to Black 4 Context")
        : ui.Caption(isCreate ? destination : `Updates v${existingDoc.revision}`),
      stacked: compact,
    },
      h(ui.Button, { key: "save", variant: "prominent", loading: saving, disabled: !ready, onClick: save },
        isCreate ? (createMode === "upload" ? "Upload document" : "Create document") : "Save changes"),
      h(ui.Button, { key: "cancel", variant: "outline", disabled: saving, onClick: onCancel }, "Cancel"));

    return h(ui.Subview, { header, footer }, formBody);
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
    onEditRequested,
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
    const [editing, setEditing] = React.useState(false);
    const [copied, setCopied] = React.useState(false);
    const [archiving, setArchiving] = React.useState(false);
    const [archiveNote, setArchiveNote] = React.useState("");
    const [archiveBusy, setArchiveBusy] = React.useState(false);
    const [archiveError, setArchiveError] = React.useState("");

    const docState = store.docState(businessId, path);
    const doc = docState?.doc ?? null;
    const bizState = store.businessState(businessId);
    const histState = store.historyState(businessId, doc?.path ?? path);

    React.useEffect(() => {
      setTab("document");
      setEditing(false);
      setArchiving(false);
      setArchiveError("");
      if (businessId && path) void store.loadDocument(businessId, path).catch(() => {});
    }, [businessId, path]);

    React.useEffect(() => {
      if (editRequestTick > 0 && doc) setEditing(true);
    }, [editRequestTick]);

    React.useEffect(() => {
      if (!businessId || !doc?.path) return;
      void store.loadHistory(businessId, doc.path, { revision: doc.revision }).catch(() => {});
      if (tab === "links") {
        void store.loadReferences(businessId).catch(() => {});
        void store.loadDeliveries(businessId).catch(() => {});
      }
    }, [businessId, doc?.path, doc?.revision, tab]);

    if (editing && doc) {
      return h(ContextDocEditor, {
        key: `edit:${businessId}:${doc.path}:${doc.revision}`,
        businessId,
        existingDoc: doc,
        compact,
        onSaved: (saved) => {
          setEditing(false);
          if (saved?.path && saved.path !== path) onOpenDoc?.(saved.path);
        },
        onCancel: () => setEditing(false),
        onReloadLatest: async () => {
          await store.loadDocument(businessId, doc.path, { force: true }).catch(() => {});
          setEditing(false);
        },
      });
    }

    const handleCopy = () => {
      const url = contextUrlFor({ businessId, doc: doc?.id ?? path });
      onCopyLink?.(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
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

    const menuItems = [
      ...(doc ? [{ label: "Edit document", onSelect: () => { setEditing(true); onEditRequested?.(); } }] : []),
      { label: "Copy context link", onSelect: handleCopy },
      ...(compact && onOpenFull ? [{ label: "Open full workspace", onSelect: () => onOpenFull(doc?.path ?? path) }] : []),
      { label: "Refresh document", onSelect: () => void store.loadDocument(businessId, doc?.path ?? path, { force: true }).catch(() => {}) },
      ...(doc?.origin?.url && openExternal ? [{ label: "Open in SharePoint", onSelect: () => openExternal(doc.origin.url) }] : []),
      ...(openExternal ? [
        { label: "Open in Black 4", onSelect: () => openExternal(contextPlatformUrl(businessId, { docId: doc?.id })) },
        { label: "Open Brand Kit in Black 4", onSelect: () => openExternal(contextPlatformUrl(businessId, { brand: true })) },
      ] : []),
      ...(doc ? [{ label: "Archive document…", tone: "danger", onSelect: () => { setArchiving(true); setArchiveError(""); } }] : []),
    ];

    const header = h(ui.PanelHeader, {
      title: compact ? (contextDocGroup(doc) || "Context") : (doc?.title || path),
      meta: !compact ? ui.Caption(doc ? `${doc.path} · v${doc.revision}` : path) : undefined,
      navigation: onBack ? h(ui.IconButton, { label: "Back to context list", glyph: "back", onClick: onBack }) : null,
      actions: h(ui.Actions, null,
        doc ? h(ui.Button, { size: "sm", variant: "prominent", onClick: () => setEditing(true) }, "Edit document") : null,
        !compact ? h(ui.IconButton, { label: copied ? "Link copied" : "Copy context link", glyph: copied ? "check" : "copy", onClick: handleCopy }) : null,
        h(ui.Menu, { label: "Document actions", items: menuItems })),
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
    const chips = compact
      ? [
          h(ui.Chip, { key: "aud", label: internal ? "Staff only" : "Shared with business", tone: internal ? "amber" : "green", glyph: internal ? "lock" : "people" }),
          h(ui.Chip, { key: "rev", label: `v${doc.revision}`, tone: "neutral" }),
          ...(doc.origin ? [h(ui.Chip, { key: "origin", label: "SharePoint", glyph: "link", tone: "blue" })] : []),
          ...(doc.file ? [h(ui.Chip, { key: "file", label: doc.file.name, glyph: "pin", tone: "purple" })] : []),
        ]
      : [
          h(ui.Chip, { key: "aud", label: internal ? "Staff only" : "Shared with business", tone: internal ? "amber" : "green", glyph: internal ? "lock" : "people" }),
          h(ui.Chip, { key: "rev", label: `v${doc.revision}`, tone: "neutral" }),
          h(ui.Chip, { key: "size", label: contextFormatBytes(doc.bodyBytes), tone: "neutral" }),
          ...(doc.origin ? [h(ui.Chip, { key: "origin", label: "SharePoint synced", glyph: "link", tone: "blue" })] : []),
          ...(doc.file ? [h(ui.Chip, { key: "file", label: `${doc.file.name} (${contextFormatBytes(doc.file.sizeBytes)})`, glyph: "pin", tone: "purple" })] : []),
        ];

    const readWithLinks = (doc.contextMetadata?.links ?? []).filter((l) => l.kind === "read_with");
    const relatedDocs = Array.isArray(doc.relatedDocuments) ? doc.relatedDocuments : [];
    const aboutTargets = Array.isArray(doc.contextMetadata?.about) ? doc.contextMetadata.about : [];

    // References from get_context_references
    const refData = bizState?.references;
    const incomingRefs = (refData?.references ?? []).filter((r) => r.targetDocumentId === doc.id || r.targetPath === doc.path);
    const outgoingRefs = (refData?.references ?? []).filter((r) => r.sourceDocumentId === doc.id || r.sourcePath === doc.path);
    const refDocById = new Map((refData?.documents ?? []).map((d) => [d.id, d]));

    // Delivery receipts from get_context_deliveries
    const deliveries = contextDeliverySummary(bizState?.deliveries ?? [], doc.id);

    const tabs = h(ui.Tabs, {
      label: "Document views",
      value: tab,
      variant: "panel",
      items: [
        { value: "document", label: "Document" },
        { value: "history", label: compact ? "History" : `History (v${doc.revision})` },
        { value: "links", label: compact ? "Links" : "Links & Receipts" },
      ],
      onChange: setTab,
    });

    const docGroupName = contextDocGroup(doc);
    const bizName = bizState?.business?.name ?? null;
    const breadcrumb = [bizName, docGroupName, doc.path].filter(Boolean).join(" / ");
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
        doc.file
          ? h(ui.Notice, { title: `Attached file: ${doc.file.name}` },
              h(ui.Stack, { gap: 2 },
                ui.Line(`${doc.file.contentType} · ${contextFormatBytes(doc.file.sizeBytes)}`),
                openExternal
                  ? h(ui.Actions, null,
                      h(ui.Button, { size: "sm", variant: "outline", onClick: () => openExternal(contextPlatformUrl(businessId, { docId: doc.id })) }, "Download original"))
                  : null))
          : null,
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
            h(ui.ChipRow, null, ...chips)),
          outline,
        },
          h(ContextMarkdown, { content: cleanBody, session })),
        relatedDocs.length
          ? h(ui.ListGroup, { label: "Read with (always loaded together)", count: relatedDocs.length },
              ...relatedDocs.map((rel) => h(ui.SelectRow, {
                key: rel.id || rel.path,
                title: rel.title || rel.path,
                subtitle: rel.description || rel.path,
                meta: `v${rel.revision}`,
                onOpen: () => onOpenDoc?.(rel.path),
              })))
          : null);
    } else if (tab === "history") {
      const revisions = histState?.data?.revisions ?? [];
      tabBody = histState?.loading && !revisions.length
        ? h(ui.Skeleton, { layout: "item" })
        : histState?.error && !revisions.length
          ? h(ui.Failure, { message: histState.error, retry: () => void store.loadHistory(businessId, doc.path, { force: true }).catch(() => {}) })
          : !revisions.length
            ? h(ui.EmptyState, { glyph: "clock", title: "No revision history", frame: "none" })
            : compact
              ? h(ui.ListGroup, { label: "Revisions", count: revisions.length },
                  ...revisions.map((rev) => {
                    const by = contextRevisionByline(rev);
                    const sub = [by.detail, rev.changeNote].filter(Boolean).join(" — ");
                    return h(ui.SelectRow, {
                      key: rev.revision,
                      title: `${by.actor} · v${rev.revision}`,
                      subtitle: sub || undefined,
                      meta: contextFormatAge(rev.changedAt),
                      chips: [{ label: by.badge, tone: by.badge === "Agent" ? "green" : "neutral" }],
                    });
                  }))
              : h(ui.Group, null,
                  ...revisions.map((rev) => {
                    const by = contextRevisionByline(rev);
                    const descParts = [by.detail, rev.changeNote].filter(Boolean);
                    return h(ui.Row, {
                      key: rev.revision,
                      title: `${by.actor} · v${rev.revision}`,
                      description: descParts.join(" — "),
                      trailing: h(ui.ChipRow, null,
                        h(ui.Badge, { tone: by.badge === "Agent" ? "success" : "neutral" }, by.badge),
                        ui.Caption(contextFormatAge(rev.changedAt))),
                    });
                  }));
    } else {
      const loadingMeta = bizState?.referencesLoading || bizState?.deliveriesLoading;
      tabBody = h(ui.Stack, { gap: 4 },
        loadingMeta && !refData && !bizState?.deliveries ? ui.Status("Loading references and delivery receipts") : null,
        h(ui.ContextBox, { label: "Agent delivery receipts", trailing: deliveries.total ? `${deliveries.mcpCount} agent · ${deliveries.total} total` : "None yet" },
          deliveries.latest
            ? h(ui.Stack, { gap: 2 },
                h(ui.ChipRow, null,
                  h(ui.Chip, {
                    label: deliveries.latest.status === "unchanged" ? "Delivered revision is current" : "Updated since last delivery",
                    tone: deliveries.latest.status === "unchanged" ? "green" : "amber",
                    glyph: deliveries.latest.status === "unchanged" ? "circleCheck" : "alert",
                  }),
                  h(ui.Chip, { label: `Last delivered v${deliveries.latest.deliveredRevision} · ${contextFormatAge(deliveries.latest.createdAt)}`, tone: "neutral" })),
                ...deliveries.recent.slice(0, 5).map((hit) => h(ui.QuietLine, { key: hit.id, glyph: hit.purpose === "mcp" ? "robot" : "clock" },
                  `${hit.purpose === "mcp" ? "Agents" : hit.purpose} received v${hit.deliveredRevision} ${contextFormatAge(hit.createdAt)} (${hit.status})`)))
            : ui.Note("No recorded context bundle deliveries for this document yet.")),
        aboutTargets.length
          ? h(ui.ContextBox, { label: "Glossary & metrics explained (about)", trailing: aboutTargets.length },
              h(ui.ChipRow, null, ...aboutTargets.map((t, i) => h(ui.Chip, {
                key: `${t.kind}:${t.key}:${i}`,
                label: `${t.kind}: ${t.key}`,
                glyph: "bulb",
                tone: "blue",
              }))))
          : null,
        readWithLinks.length
          ? h(ui.ListGroup, { label: "Authored read_with dependencies", count: readWithLinks.length },
              ...readWithLinks.map((link, idx) => {
                const targetDoc = (bizState?.documents ?? []).find((d) => d.id === link.targetDocumentId || d.path === link.targetPath);
                const targetPath = targetDoc?.path ?? link.targetPath ?? link.targetDocumentId;
                return h(ui.SelectRow, {
                  key: link.id || `${targetPath}-${idx}`,
                  title: targetDoc?.title || targetPath,
                  subtitle: link.reason || targetPath,
                  onOpen: targetPath ? () => onOpenDoc?.(targetPath) : undefined,
                });
              }))
          : null,
        h(ui.ListGroup, { label: "Referenced by other documents", count: incomingRefs.length },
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
            : [h(ui.Row, { key: "none-in", title: "No incoming references", description: "Other documents do not link to this file yet." })])),
        outgoingRefs.length
          ? h(ui.ListGroup, { label: "References to other documents", count: outgoingRefs.length },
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
        savedTo && tab === "document" && !archiving ? h(ui.QuietLine, { glyph: "circleCheck" }, savedTo) : null,
        archiving
          ? h(ui.Notice, { title: `Archive ${doc.path}?` },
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
        tab !== "document" ? h(ui.ChipRow, null, ...chips) : null,
        tabs,
        tabBody));

    return h(ui.Subview, { header }, body);
  }

  // ---- Browse / List Pane (used in both Split page and Side Panel) ------------
  function ContextListPane({
    businessId,
    selectedPath,
    filter,
    onFilter,
    search,
    onSearch,
    onSelectDoc,
    onStartFoundation,
    onCreateNew,
    onUploadNew,
    openTab,
    showRecent,
    openExternal,
    compact = false,
  }) {
    useStoreTick();
    const biz = store.businessState(businessId);
    const [recallMode, setRecallMode] = React.useState(false);
    const [recallLoading, setRecallLoading] = React.useState(false);
    const [recallResult, setRecallResult] = React.useState(null);
    const [recallError, setRecallError] = React.useState("");
    const [selectedSection, setSelectedSection] = React.useState(null); // null = Topics home, "Foundations" or group name = drilled-in topic

    React.useEffect(() => {
      setRecallResult(null);
      setRecallError("");
      setSelectedSection(null);
    }, [businessId]);

    const runRecall = async (event) => {
      event?.preventDefault?.();
      const q = search.trim();
      if (!q || !businessId) return;
      setRecallLoading(true);
      setRecallError("");
      try {
        const res = await store.recall(businessId, q);
        setRecallResult(res);
      } catch (err) {
        setRecallError(String(err?.message ?? err ?? "Recall search failed."));
      } finally {
        setRecallLoading(false);
      }
    };

    const organized = contextOrganize(biz?.documents ?? [], biz?.defaults, { filter, search });
    const sourceInfo = biz?.source;
    const isSharePoint = sourceInfo && sourceInfo.provider && sourceInfo.provider !== "black4" && sourceInfo.provider !== "black4.context";
    const activeTopic = selectedSection
      && (selectedSection === "__foundations__" || organized.groups.some((g) => g.name === selectedSection))
      ? selectedSection
      : null;

    const recentDocs = [...(biz?.documents ?? [])]
      .filter((doc) => {
        if (filter === "internal") return contextIsInternal(doc);
        if (filter === "customer") return !contextIsInternal(doc);
        return true;
      })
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

    const selectedGroup = !search.trim() && CONTEXT_GROUP_DEFS.some(g => g.id === activeTopic) ? activeTopic : null;
    const draft = {
      ...(selectedGroup ? { group: selectedGroup } : {}),
      ...(helpers.staff && filter === "internal" ? { audience: "internal" } : {}),
    };
    const newDocument = () => onCreateNew(draft);
    const upload = () => onUploadNew({ ...draft, upload: true });
    const createActions = h(ui.Actions, null,
      h(ui.Button, { size: "sm", variant: "ghost", "aria-label": "New document", onClick: newDocument },
        h(ui.Chip, { label: compact ? "New" : "New document", glyph: "plus", tone: "blue" })),
      onUploadNew ? h(ui.Button, { size: "sm", variant: "outline", onClick: upload }, "Upload") : null);
    const headerControls = compact
      ? h(ui.Stack, { gap: 2 },
          h(ui.SearchField, {
            width: "100%",
            value: search,
            onChange: onSearch,
            label: recallMode ? "Ask AI across business context" : "Search documents",
            placeholder: recallMode ? "Ask about this business…" : "Search docs…",
          }),
          h(ui.Actions, null,
            !recallMode && helpers.staff && organized.internalCount > 0
              ? h(ui.Tabs, {
                  variant: "segmented",
                  label: "Filter context documents",
                  value: filter === "foundations" ? "all" : filter,
                  items: [
                    { value: "all", label: "All" },
                    { value: "customer", label: "Shared" },
                    { value: "internal", label: "Staff" },
                  ],
                  onChange: onFilter,
                })
              : null,
            recallMode
              ? h(ui.Button, { size: "sm", variant: "prominent", loading: recallLoading, disabled: !search.trim(), onClick: runRecall }, "Ask")
              : createActions),
          recallMode
            ? h(ui.QuietLine, { glyph: "sparkles" },
                "Asking AI memory · ",
                h(ui.Button, { size: "text", variant: "link", onClick: () => { setRecallMode(false); setRecallError(""); } }, "Back to docs"))
            : null,
          isSharePoint
            ? h(ui.QuietLine, { glyph: "link" },
                "Synced with SharePoint",
                openExternal ? " · " : null,
                openExternal ? h(ui.Button, { size: "text", variant: "link", onClick: () => openExternal(contextPlatformUrl(businessId, { source: true })) }, "Settings") : null)
            : null)
      : h(ui.Stack, { gap: 2 },
          h(ui.Actions, null,
            h(ui.SearchField, {
              value: search,
              onChange: onSearch,
              label: recallMode ? "Ask AI Recall across business context" : "Filter documents",
              placeholder: recallMode ? "Ask what we know about…" : "Filter docs…",
            }),
          recallMode && search.trim()
              ? h(ui.Button, { size: "sm", variant: "prominent", loading: recallLoading, onClick: runRecall }, "Recall")
              : createActions),
          h(ui.Actions, null,
            !recallMode
              ? h(ui.FilterPills, {
                  label: "Filter context documents",
                  value: filter,
                  onChange: onFilter,
                  items: [
                    { value: "all", label: `All (${organized.totalCount})` },
                    { value: "foundations", label: "Foundations" },
                    ...(helpers.staff ? [
                      { value: "customer", label: `Shared (${organized.customerCount})` },
                      { value: "internal", label: `Staff only (${organized.internalCount})` },
                    ] : []),
                  ],
                })
              : null,
            h(ui.TonePill, {
              tone: recallMode ? "purple" : "neutral",
              active: recallMode,
              onClick: () => { setRecallMode((v) => !v); setRecallError(""); },
            }, recallMode ? "AI Recall: On" : "AI Recall")),
          isSharePoint
            ? h(ui.QuietLine, { glyph: "link" },
                "Synced with SharePoint",
                openExternal ? " · " : null,
                openExternal ? h(ui.Button, { size: "text", variant: "link", onClick: () => openExternal(contextPlatformUrl(businessId, { source: true })) }, "Sync settings") : null)
            : null);

    let listContent;
    if (biz?.loading && !(biz.documents?.length)) {
      listContent = h(ui.Skeleton, { layout: "list" });
    } else if (biz?.error && !(biz.documents?.length)) {
      listContent = h(ui.Failure, {
        message: biz.error,
        retry: () => void store.loadBusiness(businessId, { force: true }).catch(() => {}),
      });
    } else if (recallMode) {
      const matchedIds = new Set(recallResult?.memory?.matchedDocumentIds ?? []);
      const recalledDocs = (recallResult?.context?.documents ?? []).filter((d) => !matchedIds.size || matchedIds.has(d.id));
      listContent = h(ui.Stack, { gap: 4 },
        recallError ? ui.ErrorLine(recallError) : null,
        recallLoading ? ui.Status("Searching business context memory") : null,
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
          : h(ui.EmptyState, {
              glyph: "sparkles",
              title: "Ask across your docs",
              description: "Type a question above to search everything your agents know about this business.",
              frame: "none",
            }));
    } else if (!organized.foundations.length && !organized.groups.length) {
      listContent = h(ui.EmptyState, {
        glyph: "search",
        title: search.trim() ? "No matching documents" : "No documents yet",
        description: search.trim() ? `Nothing matched "${search.trim()}".` : "Upload a file or create a document here. You can find it again by title or filename.",
        action: search.trim()
          ? h(ui.Button, { variant: "subtle", onClick: () => onSearch("") }, "Clear search")
          : h(ui.Actions, null,
              h(ui.Button, { variant: "prominent", onClick: newDocument }, "New document"),
              onUploadNew ? h(ui.Button, { variant: "outline", onClick: upload }, "Upload file") : null),
        frame: "none",
      });
    } else {
      const flatDocs = organized.groups.flatMap((g) => g.documents.map((doc) => ({ doc, groupName: g.name })));
      const isSearching = Boolean(search.trim());
      const useTopicsHome = !isSearching && (organized.groups.length >= 2 || flatDocs.length > 8);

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
          subtitle: [author, showTopic, doc.file ? (doc.file.name !== doc.title && detail) : !showTopic && detail,
            helpers.staff && !internal && !author && filter === "all" && "Shared"].filter(Boolean).join(" · ") || kind,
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
                  avatar: h(ui.GlyphTile, { glyph: openPath ? "edit" : "plus", tone: openPath ? "blue" : undefined, label: openPath ? "Document" : "New document" }),
                  title: topic.title,
                  subtitle: doc
                    ? (compact ? (doc.description || undefined) : `${doc.path} · ${contextFormatAge(doc.updatedAt)}`)
                    : topic.coverageState === "section"
                      ? `Covered in ${topic.coveragePath}${topic.coverageHeading ? ` (${topic.coverageHeading})` : ""}`
                      : (compact ? "Not written yet" : `Missing · ${topic.path}`),
                  meta: doc ? "Edited " + contextFormatAge(doc.updatedAt) : topic.coverageState === "missing" ? "Start" : "Covered",
                  quiet: topic.coverageState === "missing",
                  selected: isSelected,
                  onOpen: () => {
                    if (openPath) onSelectDoc?.(openPath);
                    else onStartFoundation?.(topic);
                  },
                });
              }))
          : null
      );

      const compactUtilities = compact
        ? h(ui.ListGroup, { label: "AI memory" },
            h(ui.SelectRow, {
              title: "Ask AI across docs",
              subtitle: "Search everything agents know about this business",
              meta: "Ask",
              onOpen: () => { setRecallMode(true); setRecallError(""); },
            }))
        : null;

      if (useTopicsHome && activeTopic) {
        const pickedGroup = activeTopic === "__foundations__"
          ? null
          : organized.groups.find((g) => g.name === activeTopic);
        const desc = pickedGroup ? contextGroupDescription(pickedGroup.name, biz?.defaults) : "";
        listContent = h(ui.Stack, { gap: 3 },
          h(ui.Actions, null,
            h(ui.Button, { size: "sm", variant: "subtle", onClick: () => setSelectedSection(null) }, "← Topics")),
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
            subtitle: "This topic lists saved documents. Find projects and recurring work in Jobs.",
            onOpen: () => openTab("jobs", { businessId, params: { view: "list" } }),
          })) : null);
      } else if (useTopicsHome) {
        // Put the latest edits in view before the folders, including newly uploaded files.
        const foundationPresent = organized.foundations.filter((f) => f.coverageState !== "missing").length;
        listContent = h(ui.Stack, { gap: 4 },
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
                  avatar: h(ui.GlyphTile, { glyph: "bulb", tone: organized.missingFoundationsCount > 0 ? "amber" : "blue" }),
                  title: "Foundations",
                  subtitle: organized.missingFoundationsCount > 0
                    ? `${organized.missingFoundationsCount} core topic${organized.missingFoundationsCount === 1 ? "" : "s"} missing`
                    : "Profile, goals, rules and notes",
                  meta: `${foundationPresent}/${organized.foundations.length}`,
                  onOpen: () => setSelectedSection("__foundations__"),
                })
              : null,
            ...organized.groups.map((group) => h(ui.SelectRow, {
              key: group.name,
              avatar: h(ui.GlyphTile, { glyph: topicGlyph(group.name) }),
              title: group.name,
              subtitle: compact ? undefined : contextGroupDescription(group.name, biz?.defaults) || undefined,
              meta: group.documents.length === 1 ? "1 doc" : group.documents.length + " docs",
              onOpen: () => setSelectedSection(group.name),
            }))),
          compactUtilities);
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
          ...docSections,
          compactUtilities);
      }
    }

    const clearFilters = () => {
      onSearch("");
      onFilter("all");
      setRecallMode(false);
      setSelectedSection(null);
    };
    return { headerControls, listContent, clearFilters, startNew: newDocument, totalCount: organized.totalCount };
  }

  // ---- Main Workspace (Full Dock Page + Side Panel / Embedded Tab) ------------
  function ContextWorkspace({
    workspaceBusiness,
    businessId: requestedBusinessId = null,
    initialPath = null,
    initialDocRef = null,
    initialMode = null,
    communityOrigin = null,
    compact = false,
    embedded = false,
    openTab,
    onOpenFull,
    onCopyLink,
    openExternal,
    session,
    registerCommands,
  }) {
    useStoreTick();
    const [selectedBusinessId, setSelectedBusinessId] = React.useState(requestedBusinessId);
    const [selectedPath, setSelectedPath] = React.useState(initialPath);
    const [lastSave, setLastSave] = React.useState(null);
    const [creating, setCreating] = React.useState(initialMode === "new" ? {} : null);
    React.useEffect(() => {
      if (lastSave && (creating || lastSave.path !== selectedPath)) setLastSave(null);
    }, [lastSave, creating, selectedPath]);
    const [filter, setFilter] = React.useState("all");
    const [search, setSearch] = React.useState("");
    const [listCollapsed, setListCollapsed] = React.useState(false);
    const [editRequestTick, setEditRequestTick] = React.useState(0);

    React.useEffect(() => {
      if (!embedded || !requestedBusinessId) void store.loadBusinesses().catch(() => {});
    }, [embedded, requestedBusinessId]);

    React.useEffect(() => {
      if (requestedBusinessId) setSelectedBusinessId(requestedBusinessId);
    }, [requestedBusinessId]);

    React.useEffect(() => {
      if (initialPath) { setSelectedPath(initialPath); setCreating(null); }
    }, [initialPath]);

    React.useEffect(() => {
      if (initialMode === "new") setCreating({});
    }, [initialMode]);

    const activeBusiness = contextPickBusiness(store.businesses, {
      requestedId: selectedBusinessId,
      communityOrigin,
      rememberedId: store.rememberedBusinessId,
    });
    const businessId = activeBusiness?.businessId ?? selectedBusinessId ?? null;
    const bizState = store.businessState(businessId);

    React.useEffect(() => {
      if (businessId) void store.loadBusiness(businessId, { force: true }).catch(() => {});
    }, [businessId]);

    // Resolve `?doc=<documentId or path>` once the business index loads.
    React.useEffect(() => {
      if (!initialDocRef || !bizState?.documents?.length) return;
      const found = contextFindDoc(bizState.documents, initialDocRef);
      if (found?.path) {
        setSelectedPath(found.path);
        setCreating(null);
      } else if (initialDocRef.includes(".") || initialDocRef.includes("/")) {
        setSelectedPath(initialDocRef);
        setCreating(null);
      }
    }, [businessId, initialDocRef, bizState?.documents?.length]);

    const switchBusiness = (nextId) => {
      setSelectedBusinessId(nextId);
      store.rememberBusiness(nextId);
      setSelectedPath(null);
      setCreating(null);
    };

    const refreshAll = () => {
      void store.loadBusinesses({ force: true }).catch(() => {});
      if (businessId) {
        void store.loadBusiness(businessId, { force: true }).catch(() => {});
        if (selectedPath) void store.loadDocument(businessId, selectedPath, { force: true }).catch(() => {});
      }
    };

    React.useEffect(() => {
      if (!registerCommands) return undefined;
      registerCommands({
        getParams: () => selectedPath ? { path: selectedPath } : {},
        edit: () => { if (selectedPath) setEditRequestTick((n) => n + 1); },
        create: () => { setCreating({}); },
        toggleList: () => setListCollapsed((v) => !v),
        refresh: refreshAll,
      });
      return () => registerCommands(null);
    }, [selectedPath, businessId, registerCommands]);

    const businessOptions = store.businesses.map((b) => ({
      id: b.businessId,
      label: b.name || b.businessId,
    }));

    const businessPicker = businessOptions.length > 0
      ? h(ui.Pill, {
          label: "Business",
          value: businessId ?? "",
          options: businessOptions,
          placeholder: "Choose business",
          onChange: switchBusiness,
        })
      : null;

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

    const startFoundation = (topic) => {
      setCreating({
        path: topic.path,
        title: topic.title,
        body: topic.template || `# ${topic.title}\n\n`,
        note: `Created foundation topic ${topic.title} in Buzz`,
        audience: "customer",
      });
    };

    const { headerControls, listContent, clearFilters, startNew, totalCount } = ContextListPane({
      businessId,
      selectedPath,
      filter,
      onFilter: setFilter,
      search,
      onSearch: setSearch,
      onSelectDoc: (docPath) => { setCreating(null); setSelectedPath(docPath); },
      onStartFoundation: startFoundation,
      onCreateNew: setCreating,
      onUploadNew: setCreating,
      openTab,
      showRecent: !creating && (compact ? !selectedPath : !listCollapsed),
      openExternal,
      compact,
    });

    const detailNode = creating
      ? h(ContextDocEditor, {
          key: `create:${businessId}:${creating.path ?? (creating.upload ? "upload" : "blank")}`,
          businessId,
          initial: creating,
          compact,
          onSaved: (saved) => {
            setCreating(null);
            if (saved?.path) {
              clearFilters();
              setSelectedPath(saved.path);
              setLastSave({ path: saved.path, group: contextDocGroup(saved) });
            }
          },
          onCancel: () => setCreating(null),
        })
      : selectedPath
        ? h(ContextDocView, {
            key: `doc:${businessId}:${selectedPath}`,
            businessId,
            path: selectedPath,
            savedTo: lastSave?.path === selectedPath
              ? `Saved to ${workspaceBusiness?.name || activeBusiness?.name || "business"} Context · ${lastSave.group}` : null,
            compact,
            onBack: compact ? () => setSelectedPath(null) : null,
            onOpenDoc: (nextPath) => { setCreating(null); setSelectedPath(nextPath); },
            onOpenFull: onOpenFull ? (p) => onOpenFull({ business: businessId, path: p }) : null,
            onCopyLink,
            openTab,
            openExternal,
            onArchived: () => setSelectedPath(null),
            editRequestTick,
            session,
          })
        : h(ui.PanelBody, null,
            h(ui.EmptyState, {
              glyph: "bulb",
              title: activeBusiness?.name ? `${activeBusiness.name} Context` : "Business Context",
              description: "Pick a document on the left to read or edit, use AI Recall to search memory, or start a new document.",
              action: h(ui.Actions, null,
                h(ui.Button, { variant: "outline", onClick: startNew }, "New document"),
                openExternal
                  ? h(ui.Button, { variant: "outline", onClick: () => openExternal(contextPlatformUrl(businessId, { brand: true })) }, "Brand Kit")
                  : null),
              frame: "none",
            }));

    // Side panel mode: ultra-clean single-column drill-in beside any Buzz chat!
    if (compact) {
      if (creating || selectedPath) return detailNode;
      if (embedded) {
        return h(ui.PanelBody, null,
          h(ui.Stack, { gap: 4 },
            headerControls,
            listContent));
      }
      const panelHeader = h(ui.PanelHeader, {
        title: activeBusiness?.name || CONTEXT_TITLE,
        meta: ui.Caption(`${totalCount} doc${totalCount === 1 ? "" : "s"}`),
        glyph: "bulb",
        actions: h(ui.Actions, null,
          h(ui.IconButton, { label: "Refresh context", glyph: "refresh", onClick: refreshAll }),
          onOpenFull ? h(ui.IconButton, { label: "Open full Context workspace", glyph: "external", onClick: () => onOpenFull({ business: businessId }) }) : null),
      });
      return h(ui.Subview, { header: panelHeader },
        h(ui.PanelBody, null,
          h(ui.Stack, { gap: 4 },
            businessPicker,
            headerControls,
            listContent)));
    }

    // Full Dock Workspace mode: Split list + live reader/editor.
    const pageHeader = h(ui.PanelHeader, {
      title: CONTEXT_TITLE,
      lead: h(ui.HeaderTab, {
        label: CONTEXT_TITLE,
        art: typeof BLACK4_MARK === "string" ? h(ui.Picture, { src: BLACK4_MARK, size: 16 }) : undefined,
        main: true,
      }),
      meta: activeBusiness?.name ? ui.Caption(`${activeBusiness.name} · ${totalCount} docs`) : undefined,
      actions: h(ui.Actions, null,
        businessPicker,
        h(ui.Button, { size: "sm", variant: "prominent", onClick: () => setCreating({}) }, "+ New document"),
        h(ui.IconButton, { label: listCollapsed ? "Show document list" : "Hide document list", glyph: "list", onClick: () => setListCollapsed((v) => !v) }),
        h(ui.IconButton, { label: "Refresh context", glyph: "refresh", onClick: refreshAll }),
        openExternal
          ? h(ui.Menu, {
              label: "Black 4 links",
              items: [
                { label: "Open Context in Black 4", onSelect: () => openExternal(contextPlatformUrl(businessId)) },
                { label: "Open Brand Kit in Black 4", onSelect: () => openExternal(contextPlatformUrl(businessId, { brand: true })) },
                { label: "SharePoint / Context source settings", onSelect: () => openExternal(contextPlatformUrl(businessId, { source: true })) },
              ],
            })
          : null),
    });

    const split = h(ui.Split, {
      label: "Context documents",
      listHeader: headerControls,
      list: listContent,
      listFooter: embedded ? undefined : h(ui.QuietLine, { glyph: "bulb" }, "Keys: E edit · N new · L toggle list · R refresh"),
      detail: detailNode,
      showing: Boolean(creating || selectedPath),
      collapsed: listCollapsed,
    });
    if (embedded) return split;

    return h(ui.Page, { label: "Black 4 Context", header: pageHeader, fill: true }, split);
  }

  // ---- Save Message to Context Dialog (Message Action) ------------------------
  function ContextCaptureDialog({ message, session, communityOrigin, close, onSaved }) {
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
            audience: /^internal\//i.test(pathToSave) ? "internal" : audience,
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
                h(ui.SegmentedField, {
                  label: "Visibility",
                  value: /^internal\//i.test(newPath.trim()) ? "internal" : audience,
                  disabled: /^internal\//i.test(newPath.trim()),
                  items: [
                    { value: "customer", label: "Customer" },
                    { value: "internal", label: "Staff" },
                  ],
                  onChange: setAudience,
                })),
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
  function ContextLinkCard({ url, onOpenPanel }) {
    useStoreTick();
    const [failed, setFailed] = React.useState(false);
    const visit = async () => {
      setFailed(false);
      try { if (!await onOpenPanel?.(url)) setFailed(true); }
      catch { setFailed(true); }
    };
    const parsed = contextUrlParse(url);
    const businessId = parsed?.businessId ?? null;
    const docRef = parsed?.doc ?? null;
    const biz = store.businessState(businessId);

    React.useEffect(() => {
      if (businessId && !biz) void store.loadBusiness(businessId).catch(() => {});
    }, [businessId]);

    if (!parsed) return null;
    const found = docRef ? contextFindDoc(biz?.documents ?? [], docRef) : null;
    const bizName = biz?.business?.name
      ?? store.businesses.find((b) => b.businessId === businessId)?.name
      ?? businessId
      ?? "Black 4 Context";
    const title = found?.title || docRef || `${bizName} Context`;
    const subParts = [
      bizName,
      found?.path && found.path !== title ? found.path : null,
      found ? `v${found.revision}` : null,
      found ? (contextIsInternal(found) ? "Staff internal" : "Customer") : null,
    ].filter(Boolean);

    return h(ui.MessageCard, { label: "Black 4 context" },
      h(ui.MessageRow, {
        title,
        subtitle: subParts.join(" · "),
        loading: Boolean(businessId && biz?.loading && !found),
        onOpen: visit,
        onActivate: visit,
        activateLabel: `Open ${title} in side panel`,
        openLabel: "Open in side panel",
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
