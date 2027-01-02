// ---- Black 4 Skills: full business skills screen (Buzz UI kit) --------------
// Drawn strictly with the Buzz UI kit: zero className, zero style, zero raw controls.

function skillsScreens(React, workStore, detailStore, helpers = {}) {
  const h = React.createElement;
  const ui = buzzUi(React);
  const small = (label, onClick, props = {}) => h(ui.Button, { size: "sm", variant: "outline", ...props, onClick }, label);

  const useDetailTick = () => React.useSyncExternalStore(
    detailStore ? detailStore.subscribe : () => () => {},
    () => detailStore?.revision ?? 0,
    () => detailStore?.revision ?? 0,
  );

  function SkillEditor({ businessId, businessName, teams, initial, onSaved, onCancel }) {
    const isNew = !initial?.name;
    const manageableTeams = (Array.isArray(teams) ? teams : []).filter((t) => t?.canChange);
    const [scope, setScope] = React.useState(initial?.team ? `team:${initial.team}` : "business");
    const teamSlug = scope.startsWith("team:") ? scope.slice(5) : "";
    const [rawName, setRawName] = React.useState(initial?.name ?? "");
    const [description, setDescription] = React.useState(initial?.description ?? "");
    const [needsText, setNeedsText] = React.useState(Array.isArray(initial?.needs) ? initial.needs.join(", ") : "");
    const [body, setBody] = React.useState(initial?.body ?? "");
    const [note, setNote] = React.useState("");
    const [newFilePath, setNewFilePath] = React.useState("");
    const [newFileContent, setNewFileContent] = React.useState("");
    const [pendingFiles, setPendingFiles] = React.useState([]);
    const [removeFiles, setRemoveFiles] = React.useState([]);
    const [saving, setSaving] = React.useState(false);
    const [error, setError] = React.useState("");
    const existingFiles = Array.isArray(initial?.files) ? initial.files : [];

    const finalName = isNew ? skillsSlugify(rawName, teamSlug) : initial.name;

    const addPendingFile = () => {
      const path = newFilePath.trim();
      if (!path) return;
      if (!/^(assets|examples|references|scripts|templates)\/[A-Za-z0-9_][A-Za-z0-9._/-]*$/.test(path)) {
        setError("Skill files go under assets/, examples/, references/, scripts/, or templates/ (e.g. references/checklist.md).");
        return;
      }
      setError("");
      setPendingFiles((prev) => [...prev.filter((f) => f.path !== path), { path, content: newFileContent, encoding: "utf8" }]);
      setRemoveFiles((prev) => prev.filter((p) => p !== path));
      setNewFilePath("");
      setNewFileContent("");
    };

    const save = async () => {
      const problem = skillsValidateDraft({ name: finalName, description, body, isNew });
      if (problem) { setError(problem); return; }
      setSaving(true);
      setError("");
      try {
        const saved = await detailStore.saveSkill(businessId, {
          name: finalName,
          ...(teamSlug ? { team: teamSlug } : {}),
          description: description.trim(),
          ...(isNew || initial?.body !== undefined ? { body } : {}),
          needs: skillsParseNeeds(needsText),
          ...(pendingFiles.length ? { files: pendingFiles } : {}),
          ...(removeFiles.length ? { removeFiles } : {}),
          ...(initial?.version ? { expectedVersion: initial.version } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        });
        onSaved(saved);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save that skill."));
      } finally {
        setSaving(false);
      }
    };

    const scopeOptions = [
      { id: "business", title: `Only ${businessName || "this business"}`, description: "Always on for this business alone." },
      ...manageableTeams.map((t) => ({
        id: `team:${t.slug}`,
        title: `${t.name} team`,
        description: `Shared across ${t.name}'s businesses (prefixed ${t.slug}-).`,
      })),
    ];

    return h(ui.Stack, { gap: 4 },
      h(ui.PanelHeader, {
        navigation: h(ui.BackButton, { label: "Skills", onClick: onCancel }),
        title: isNew ? "New skill" : `Edit ${initial.name}`,
        glyph: "sparkles",
        actions: h(ui.Actions, null,
          small("Cancel", onCancel, { variant: "ghost", disabled: saving }),
          small(saving ? "Saving…" : isNew ? "Create skill" : "Save changes", save, { variant: "brand", loading: saving, disabled: saving })),
      }),
      error ? ui.ErrorLine(error) : null,
      isNew && scopeOptions.length > 1
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Who gets this skill" }),
            h(ui.ChoiceCards, { label: "Skill owner", value: scope, disabled: saving, onChange: setScope, options: scopeOptions }))
        : null,
      h(ui.FormSheet, {
        title: isNew ? "Skill basics" : initial.name,
        subtitle: isNew && finalName ? `Saved as ${finalName}` : "Lowercase kebab-case name (up to 64 chars) and clear trigger description.",
      },
        isNew
          ? h(ui.TextField, {
              label: "Name",
              description: finalName ? `Saved as ${finalName}` : "Short kebab-case name agents use to load it.",
              value: rawName,
              placeholder: "weekly-sales-summary",
              rows: 1,
              maxLength: 64,
              disabled: saving,
              onChange: (v) => setRawName(typeof v === "string" ? v : v?.target?.value ?? ""),
            })
          : null,
        h(ui.TextField, {
          label: "When to use it",
          description: "One or two sentences so agents know when to load this skill (up to 1200 chars).",
          value: description,
          placeholder: "Use when preparing the weekly sales recap.",
          rows: 2,
          maxLength: 1200,
          disabled: saving,
          onChange: (v) => setDescription(typeof v === "string" ? v : v?.target?.value ?? ""),
        }),
        h(ui.TextField, {
          label: "Tools needed",
          optional: true,
          description: "Comma-separated tool types, e.g. shopify, google-ads.",
          value: needsText,
          placeholder: "shopify, hubspot",
          rows: 1,
          maxLength: 200,
          disabled: saving,
          onChange: (v) => setNeedsText(typeof v === "string" ? v : v?.target?.value ?? ""),
        }),
        !isNew
          ? h(ui.TextField, {
              label: "What changed",
              optional: true,
              value: note,
              placeholder: "Updated checklist",
              rows: 1,
              maxLength: 500,
              disabled: saving,
              onChange: (v) => setNote(typeof v === "string" ? v : v?.target?.value ?? ""),
            })
          : null,
        h(ui.TextField, {
          label: "Instructions (Markdown)",
          description: "The steps, rules and checks agents follow when running this skill.",
          value: body,
          rows: 12,
          disabled: saving,
          onChange: (e) => setBody(typeof e === "string" ? e : e?.target?.value ?? ""),
        }),
        h(ui.Disclosure, { title: pendingFiles.length || removeFiles.length ? `Files (+${pendingFiles.length} / -${removeFiles.length})` : "Attach or remove files" },
          h(ui.Stack, { gap: 3 },
            existingFiles.length
              ? h(ui.Group, null, ...existingFiles.map((file) => {
                  const marked = removeFiles.includes(file.path);
                  return h(ui.Row, {
                    key: file.path,
                    title: file.path,
                    description: marked ? "Will be removed on save." : (file.sizeBytes ? `${Math.max(1, Math.round(file.sizeBytes / 1024))} KB` : undefined),
                    trailing: small(marked ? "Keep" : "Remove", () => setRemoveFiles((prev) => marked ? prev.filter((p) => p !== file.path) : [...prev, file.path]), { variant: marked ? "ghost" : "destructive", disabled: saving }),
                  });
                }))
              : null,
            pendingFiles.length
              ? h(ui.Group, null, ...pendingFiles.map((file) => h(ui.Row, {
                  key: file.path,
                  title: file.path,
                  description: `${file.content.length} chars ready to upload`,
                  trailing: small("Drop", () => setPendingFiles((prev) => prev.filter((f) => f.path !== file.path)), { variant: "ghost", disabled: saving }),
                })))
              : null,
            h(ui.TextField, {
              label: "New file path",
              optional: true,
              rows: 1,
              value: newFilePath,
              placeholder: "references/checklist.md",
              disabled: saving,
              onChange: (v) => setNewFilePath(typeof v === "string" ? v : v?.target?.value ?? ""),
            }),
            h(ui.TextField, {
              label: "File content (UTF-8)",
              optional: true,
              rows: 4,
              value: newFileContent,
              placeholder: "# Checklist\n- Verify inputs",
              disabled: saving,
              onChange: (v) => setNewFileContent(typeof v === "string" ? v : v?.target?.value ?? ""),
            }),
            h(ui.Actions, null, small("Stage file", addPendingFile, { disabled: saving || !newFilePath.trim() }))))));
  }

  function SkillDetail({ businessId, businessName, skillsData, item, kind, jobs, onBack, onEdit, onChanged }) {
    useDetailTick();
    const canChange = skillsData?.canChange === true;
    const teamInfo = kind === "team" ? (skillsData?.teams ?? []).find((t) => t.slug === item.team) : null;
    const canEditCustom = (kind === "own" && canChange) || (kind === "team" && Boolean(teamInfo?.canChange));
    const folder = kind === "shared" ? (skillsData?.folders ?? []).find((f) => f.name === item.folder) : null;
    const required = Boolean(folder?.customerRequired && folder?.on);
    const switchChoice = kind === "own" ? null : skillsSwitchChoice(item, required);
    const reasonText = kind === "shared"
      ? skillsReasonNote(item, required)
      : kind === "team"
        ? (item.reason === "removed" ? `Turned off by ${item.exceptionBy === "customer" ? "your team" : "Black 4"}` : item.reason === "added" ? "Turned on for this business" : "Not turned on for this business")
        : "Owned by this business — always on.";

    const loaded = detailStore?.skillState(businessId, item.name) ?? { data: null, loading: false, error: null };
    const [openFile, setOpenFile] = React.useState(null);
    const [busy, setBusy] = React.useState(null);
    const [error, setError] = React.useState("");
    const [status, setStatus] = React.useState(null);
    const [editingNote, setEditingNote] = React.useState(false);
    const [noteText, setNoteText] = React.useState(item.note?.text ?? "");
    const [confirmArchive, setConfirmArchive] = React.useState(false);

    React.useEffect(() => {
      setNoteText(item.note?.text ?? "");
    }, [item.name, item.note?.version]);

    React.useEffect(() => {
      if (detailStore && businessId && item.name && item.state !== "off") {
        void detailStore.loadSkill(businessId, item.name).catch(() => {});
      }
    }, [businessId, item.name, item.state]);

    React.useEffect(() => {
      if (detailStore && businessId && item.name && openFile) {
        void detailStore.loadSkillFile(businessId, item.name, openFile).catch(() => {});
      }
    }, [businessId, item.name, openFile]);

    const toggleSkill = async () => {
      if (!switchChoice || !canChange) return;
      setBusy("toggle");
      setError("");
      try {
        const answer = await workStore.changeSkills(businessId, { exceptions: [{ skill: item.name, mode: switchChoice.mode }] });
        const undo = answer?.undo;
        setStatus({
          text: switchChoice.on ? `${item.name} is off for this business.` : `${item.name} is on for this business.`,
          undo: undo && ((undo.folders?.length ?? 0) + (undo.exceptions?.length ?? 0)) ? undo : null,
        });
        if (onChanged) onChanged();
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't update that skill."));
      } finally {
        setBusy(null);
      }
    };

    const undoSwitch = async () => {
      if (!status?.undo) return;
      setBusy("undo");
      setError("");
      try {
        await workStore.changeSkills(businessId, status.undo);
        setStatus(null);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't undo that."));
      } finally {
        setBusy(null);
      }
    };

    const saveNote = async (opts = {}) => {
      if (!detailStore) return;
      setBusy("note");
      setError("");
      try {
        await detailStore.saveNote(businessId, {
          skill: item.name,
          expectedVersion: item.note?.version ?? 0,
          ...opts,
        });
        setEditingNote(false);
        setStatus({ text: opts.clear ? "Business note removed." : opts.reviewed ? "Marked note as reviewed." : "Business note saved." });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't save the note."));
      } finally {
        setBusy(null);
      }
    };

    const handoffMaintenance = async () => {
      if (!detailStore || !canEditCustom) return;
      const nextMaintainer = item.maintainedBy === "team" ? "black4" : "team";
      setBusy("handoff");
      setError("");
      try {
        await detailStore.saveSkill(businessId, {
          name: item.name,
          ...(kind === "team" ? { team: item.team } : {}),
          maintainedBy: nextMaintainer,
          expectedVersion: item.version,
          note: nextMaintainer === "team" ? "Team took over maintenance" : "Handed maintenance to Black 4",
        });
        setStatus({ text: nextMaintainer === "team" ? "Maintained by your team now." : "Handed maintenance to Black 4." });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't change maintenance."));
      } finally {
        setBusy(null);
      }
    };

    const runArchive = async () => {
      if (!detailStore || !canEditCustom) return;
      setBusy("archive");
      setError("");
      try {
        await detailStore.archiveSkill(businessId, { name: item.name, archived: true });
        onBack({ archivedName: item.name });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't archive that skill."));
        setBusy(null);
      }
    };

    const usedBy = skillsJobsUsing(jobs, item.name);
    const chip = skillsStateChip(item);
    const signalTone = item.state === "on" ? "good" : item.state === "waiting" ? "attention" : "off";
    const fileState = openFile && detailStore ? detailStore.fileState(businessId, item.name, openFile) : null;
    const files = Array.isArray(loaded.data?.files) ? loaded.data.files : [];
    const sources = Array.isArray(loaded.data?.sources) ? loaded.data.sources : [];
    const isStaff = Boolean(helpers.staff);
    const historyState = isStaff && detailStore?.historyState ? detailStore.historyState(item.name) : null;
    const reachState = isStaff && detailStore?.reachState ? detailStore.reachState(item.name) : null;

    return h(ui.Stack, { gap: 4 },
      h(ui.PanelHeader, {
        navigation: h(ui.BackButton, { label: "Skills", onClick: () => onBack() }),
        title: item.name,
        glyph: "sparkles",
        actions: canEditCustom && onEdit
          ? small("Edit", () => onEdit({ ...item, body: loaded.data?.body, files, team: kind === "team" ? item.team : undefined }), { disabled: Boolean(busy) || loaded.loading || !loaded.data })
          : undefined,
      }),

      h(ui.StatusHeader, {
        mark: h(ui.GlyphTile, { glyph: "sparkles", label: item.name }),
        detail: [
          item.description,
          item.version ? `v${item.version}` : null,
          loaded.data?.updatedAt ? `Updated ${typeof reviewsTabFormatAge === "function" ? reviewsTabFormatAge(loaded.data.updatedAt) : String(loaded.data.updatedAt).slice(0, 10)}` : null,
        ].filter(Boolean).join(" · ") || undefined,
        status: h(ui.SignalPill, { tone: signalTone }, chip.label),
      }),

      item.missing?.length
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: "Waiting on tools",
            title: `Needs ${item.missing.join(", ")}`,
            detail: "Agents can't run this skill until these are connected.",
          })
        : null,

      status ? h(ui.QuietLine, { glyph: "circleCheck" }, status.text, " ",
        status.undo ? h(ui.Button, { size: "text", variant: "link", disabled: busy === "undo", onClick: undoSwitch }, "Undo") : null) : null,
      error ? ui.ErrorLine(error) : null,

      // Overview & switch card
      h(ui.Group, null,
        kind === "shared" ? h(ui.Row, { title: "Folder", trailing: ui.Value(item.folder) }) : null,
        kind === "team" ? h(ui.Row, { title: "Team", trailing: ui.Value(teamInfo?.name || item.team) }) : null,
        (kind === "own" || kind === "team") && item.maintainedBy
          ? h(ui.Row, {
              title: "Maintained by",
              trailing: h(ui.Actions, null,
                h(ui.SignalPill, { tone: item.maintainedBy === "team" ? "moving" : "off" }, item.maintainedBy === "team" ? "Your team" : "Black 4"),
                canEditCustom ? small(item.maintainedBy === "team" ? "Hand to Black 4" : "Take over", handoffMaintenance, { loading: busy === "handoff", disabled: Boolean(busy) }) : null),
            })
          : null,
        switchChoice && canChange
          ? h(ui.SwitchRow, {
              label: "Enabled for this business",
              description: reasonText || (switchChoice.on ? "Agents on this business can load this skill." : "Off for this business."),
              checked: switchChoice.on,
              disabled: Boolean(busy),
              onCheckedChange: () => void toggleSkill(),
            })
          : reasonText ? h(ui.Row, { title: "Availability", description: reasonText }) : null,
        Array.isArray(item.needs) && item.needs.length
          ? h(ui.Row, {
              title: "Tools required",
              description: item.missing?.length ? `Missing: ${item.missing.join(", ")}` : "All required tools are connected.",
              trailing: ui.Value(item.needs.join(", ")),
            })
          : null,
        usedBy.length
          ? h(ui.Row, { title: "Used by jobs", description: usedBy.map((j) => j.name).join(", ") })
          : null),

      // Business note on a shared skill
      kind === "shared"
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, {
              title: `${businessName || "Business"} note`,
              subtitle: "Your own rules delivered alongside this skill — they win where they conflict.",
            }),
            item.note?.stale
              ? h(ui.Callout, {
                  tone: "attention",
                  eyebrow: "Note needs review",
                  title: "Skill updated since your note",
                  detail: `Your note was written against v${item.note.baseVersion}; the skill is now v${item.version}.`,
                  action: canChange ? h(ui.Actions, null,
                    small("Keep note as reviewed", () => void saveNote({ reviewed: true }), { variant: "brand", loading: busy === "note", disabled: Boolean(busy) }),
                    small("Edit note", () => setEditingNote(true), { disabled: Boolean(busy) })) : undefined,
                })
              : null,
            editingNote
              ? h(ui.Stack, { gap: 2 },
                  h(ui.TextField, {
                    label: "Business note",
                    description: "Add business-specific guardrails, tone rules, or exceptions.",
                    value: noteText,
                    rows: 5,
                    disabled: busy === "note",
                    onChange: (e) => setNoteText(typeof e === "string" ? e : e?.target?.value ?? ""),
                  }),
                  h(ui.Actions, null,
                    small("Save note", () => void saveNote({ text: noteText }), { variant: "brand", loading: busy === "note", disabled: Boolean(busy) || !noteText.trim() }),
                    item.note ? small("Clear note", () => void saveNote({ clear: true }), { variant: "destructive", disabled: Boolean(busy) }) : null,
                    small("Cancel", () => { setEditingNote(false); setNoteText(item.note?.text ?? ""); }, { variant: "ghost", disabled: Boolean(busy) })))
              : h(ui.Group, null,
                  h(ui.Row, {
                    title: item.note ? "Saved note" : "No business note yet",
                    description: item.note ? item.note.text : "Agents follow Black 4's standard skill instructions.",
                    trailing: canChange ? small(item.note ? "Edit note" : "Add note", () => setEditingNote(true), { disabled: Boolean(busy) }) : undefined,
                  })))
        : null,

      // Full instructions (SKILL.md)
      item.state !== "off"
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Instructions" }),
            loaded.loading && !loaded.data ? h(ui.Skeleton, { layout: "detail" }) : null,
            loaded.error && !loaded.data
              ? h(ui.Failure, { message: loaded.error, retry: () => void detailStore.loadSkill(businessId, item.name, { force: true }).catch(() => {}) })
              : null,
            loaded.data?.body ? ui.Pre(loaded.data.body) : null)
        : h(ui.Notice, { title: "Skill is turned off" },
            ui.Line("Turn this skill on to load its full instructions for this business.")),

      // Attached files
      files.length
        ? h(ui.Stack, { gap: 2 },
            h(ui.ListGroup, { label: "Skill files", count: files.length },
              ...files.map((file) => h(ui.SelectRow, {
                key: file.path,
                title: file.path,
                subtitle: file.sha256 ? `sha256: ${String(file.sha256).slice(0, 12)}` : undefined,
                meta: file.sizeBytes ? `${Math.max(1, Math.round(file.sizeBytes / 1024))} KB` : undefined,
                selected: openFile === file.path,
                onOpen: () => setOpenFile(openFile === file.path ? null : file.path),
              }))),
            openFile && fileState?.loading && !fileState.data ? h(ui.Skeleton, { layout: "detail" }) : null,
            openFile && fileState?.error ? h(ui.Failure, { message: fileState.error, retry: () => void detailStore.loadSkillFile(businessId, item.name, openFile, { force: true }).catch(() => {}) }) : null,
            openFile && fileState?.data
              ? (fileState.data.encoding === "utf8"
                  ? ui.Pre(fileState.data.content)
                  : ui.Note(`Binary file (${fileState.data.sizeBytes} bytes).`))
              : null)
        : null,

      // Sources & provenance
      sources.length
        ? h(ui.Disclosure, { title: `Sources (${sources.length})` },
            h(ui.Group, null, ...sources.map((src, idx) => h(ui.Row, {
              key: src.url || idx,
              title: src.title || src.url,
              description: [src.url, src.reviewedAt ? `Reviewed ${src.reviewedAt}` : null, src.watch ? "Watched" : null].filter(Boolean).join(" · "),
              trailing: h(ui.Actions, null,
                src.kind ? h(ui.Chip, { label: src.kind.replace(/_/g, " ") }) : null,
                src.url && helpers.openExternal ? small("Open", () => helpers.openExternal(src.url), { variant: "ghost" }) : null),
            }))))
        : null,

      // Skill record metadata
      loaded.data
        ? h(ui.Disclosure, { title: "Skill record" },
            h(ui.Group, null,
              h(ui.Row, { title: "Version", trailing: ui.Value(`v${loaded.data.version ?? item.version ?? 1}`) }),
              loaded.data.updatedAt ? h(ui.Row, { title: "Updated", trailing: ui.Value(loaded.data.updatedAt) }) : null,
              loaded.data.folder ? h(ui.Row, { title: "Folder", trailing: ui.Value(loaded.data.folder) }) : null,
              loaded.data.delivery?.id ? h(ui.Row, { title: "Delivery receipt", description: loaded.data.delivery.at || undefined, trailing: ui.Value(loaded.data.delivery.id) }) : null))
        : null,

      // Staff-only: Version history & Business reach
      isStaff && detailStore?.loadHistory
        ? h(ui.Disclosure, { title: "Version history (staff)" },
            h(ui.Stack, { gap: 2 },
              !historyState?.data && !historyState?.loading
                ? h(ui.Actions, null, small("Load version history", () => void detailStore.loadHistory(item.name).catch(() => {})))
                : null,
              historyState?.loading ? h(ui.Skeleton, { layout: "list" }) : null,
              historyState?.error ? h(ui.Failure, { message: historyState.error, retry: () => void detailStore.loadHistory(item.name, { force: true }).catch(() => {}) }) : null,
              historyState?.data?.versions?.length
                ? h(ui.Group, null, ...historyState.data.versions.map((v) => h(ui.Row, {
                    key: v.version,
                    title: `v${v.version}${v.current ? " (current)" : ""}`,
                    description: [v.note || v.description, v.createdBy, v.agent, v.createdAt?.slice(0, 10)].filter(Boolean).join(" · "),
                    trailing: h(ui.Chip, { label: `${v.files ?? 0} files`, tone: v.current ? "blue" : undefined }),
                  })))
                : null))
        : null,

      isStaff && detailStore?.loadReach
        ? h(ui.Disclosure, { title: "Business reach (staff)" },
            h(ui.Stack, { gap: 2 },
              !reachState?.data && !reachState?.loading
                ? h(ui.Actions, null, small("Load business reach", () => void detailStore.loadReach(item.name).catch(() => {})))
                : null,
              reachState?.loading ? h(ui.Skeleton, { layout: "list" }) : null,
              reachState?.error ? h(ui.Failure, { message: reachState.error, retry: () => void detailStore.loadReach(item.name, { force: true }).catch(() => {}) }) : null,
              reachState?.data
                ? h(ui.Group, null,
                    h(ui.Row, { title: "Active businesses", trailing: ui.Value(String((reachState.data.businesses ?? reachState.data.active ?? []).length)) }),
                    Array.isArray(reachState.data.waiting) ? h(ui.Row, { title: "Waiting on tools", trailing: ui.Value(String(reachState.data.waiting.length)) }) : null,
                    Array.isArray(reachState.data.turnedOff) ? h(ui.Row, { title: "Turned off", trailing: ui.Value(String(reachState.data.turnedOff.length)) }) : null)
                : null))
        : null,

      // Archive custom skill
      canEditCustom
        ? (confirmArchive
            ? h(ui.Notice, { title: `Archive ${item.name}?` },
                h(ui.Stack, { gap: 2 },
                  ui.Line("Archiving removes this skill from active agent runs. History is preserved and you can restore it."),
                  h(ui.Actions, null,
                    small("Confirm archive", runArchive, { variant: "destructive", loading: busy === "archive", disabled: Boolean(busy) }),
                    small("Cancel", () => setConfirmArchive(false), { variant: "ghost", disabled: Boolean(busy) }))))
            : h(ui.Actions, null, small("Archive skill", () => setConfirmArchive(true), { variant: "destructive", disabled: Boolean(busy) })))
        : null);
  }

  function SkillsWorkspaceView({ businessId, businessName, jobs = [] }) {
    useDetailTick();
    React.useEffect(() => { if (businessId) void workStore.loadSkills(businessId).catch(() => {}); }, [businessId]);
    const state = workStore.skills(businessId);
    const [pending, setPending] = React.useState(null);
    const [error, setError] = React.useState("");
    const [last, setLast] = React.useState(null);
    const [query, setQuery] = React.useState("");
    const [filter, setFilter] = React.useState("all");
    const [selected, setSelected] = React.useState(null); // { kind, name }
    const [editing, setEditing] = React.useState(null); // null | {} (new) | { name, ... } (edit)

    if (!state.data && state.loading) return h(ui.Skeleton, { layout: "list" });
    if (!state.data && state.error) {
      return h(ui.Failure, { message: state.error, retry: () => void workStore.loadSkills(businessId, { force: true }).catch(() => {}) });
    }
    if (!state.data) return null;

    const data = state.data;
    const folders = workSkillFolders(data);
    const sharedSkills = Array.isArray(data.skills) ? data.skills : [];
    const ownSkills = Array.isArray(data.ownSkills) ? data.ownSkills : [];
    const teamSkills = Array.isArray(data.teamSkills) ? data.teamSkills : [];
    const canCreate = Boolean(detailStore && (data.canChange === true || (data.teams ?? []).some((t) => t?.canChange)));

    if (editing && detailStore) {
      return h(SkillEditor, {
        businessId,
        businessName,
        teams: data.teams,
        initial: editing,
        onSaved: (saved) => {
          setEditing(null);
          if (saved?.name) {
            setSelected({ kind: saved.team ? "team" : "own", name: saved.name });
            setLast({
              text: `${saved.name} saved (v${saved.version}).`,
              warnings: Array.isArray(saved.warnings) && saved.warnings.length ? saved.warnings : null,
            });
          }
        },
        onCancel: () => setEditing(null),
      });
    }

    if (selected) {
      const list = selected.kind === "own" ? ownSkills : selected.kind === "team" ? teamSkills : sharedSkills;
      const item = list.find((s) => s.name === selected.name);
      if (item) {
        return h(SkillDetail, {
          businessId,
          businessName,
          skillsData: data,
          item,
          kind: selected.kind,
          jobs,
          onBack: (result) => {
            setSelected(null);
            if (result?.archivedName) {
              setLast({
                text: `${result.archivedName} archived.`,
                restoreName: result.archivedName,
              });
            }
          },
          onEdit: (draft) => setEditing(draft),
        });
      }
    }

    const flipFolder = async (folder, on) => {
      setPending(folder.name);
      setError("");
      try {
        const answer = await workStore.changeSkills(businessId, { folders: [{ name: folder.name, on }] });
        const undo = answer?.undo;
        setLast(answer?.changed === false ? null : {
          text: `${folder.name} is ${on ? "on" : "off"}.`,
          undo: undo && ((undo.folders?.length ?? 0) + (undo.exceptions?.length ?? 0)) ? undo : null,
        });
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't change the skills."));
      } finally {
        setPending(null);
      }
    };

    const undoLast = async () => {
      if (last?.restoreName && detailStore) {
        setPending("undo");
        setError("");
        try {
          await detailStore.archiveSkill(businessId, { name: last.restoreName, archived: false });
          setLast({ text: `${last.restoreName} restored.` });
        } catch (err) {
          setError(String(err?.message ?? err ?? "Black 4 couldn't restore that skill."));
        } finally {
          setPending(null);
        }
        return;
      }
      if (!last?.undo) return;
      setPending("undo");
      setError("");
      try {
        await workStore.changeSkills(businessId, last.undo);
        setLast(null);
      } catch (err) {
        setError(String(err?.message ?? err ?? "Black 4 couldn't undo that."));
      } finally {
        setPending(null);
      }
    };

    const matchesFilter = (skill, isCustom = false) => {
      if (!skillsSearchMatch(skill, query)) return false;
      if (filter === "on") return skill.state === "on";
      if (filter === "waiting") return skill.state === "waiting";
      if (filter === "custom") return isCustom;
      return true;
    };

    const filteredOwn = ownSkills.filter((s) => matchesFilter(s, true));
    const filteredTeam = teamSkills.filter((s) => matchesFilter(s, true));
    const filteredShared = sharedSkills.filter((s) => matchesFilter(s, false));
    const hasSearchOrFilter = Boolean(query.trim()) || filter !== "all";
    const counts = data.counts ?? {
      on: sharedSkills.filter((s) => s.state === "on").length + ownSkills.filter((s) => s.state === "on").length,
      waiting: sharedSkills.filter((s) => s.state === "waiting").length + ownSkills.filter((s) => s.state === "waiting").length,
      off: sharedSkills.filter((s) => s.state === "off").length,
    };
    const staleNoteSkills = sharedSkills.filter((s) => s.note?.stale);

    const skillRow = (skill, kind) => {
      const chip = skillsStateChip(skill);
      const chips = [chip];
      if (skill.note?.stale) chips.push({ label: "Note needs review", tone: "amber" });
      else if (skill.note) chips.push({ label: "Has note", tone: "blue" });
      if ((kind === "own" || kind === "team") && skill.maintainedBy === "team") {
        chips.push({ label: "Team maintained" });
      }
      return h(ui.SelectRow, {
        key: `${kind}:${skill.name}`,
        title: skill.name,
        subtitle: skill.description || (kind === "shared" ? skill.folder : undefined),
        meta: kind === "shared" ? skill.folder : kind === "team" ? skill.team : "Business",
        chips,
        quiet: skill.state === "off",
        onOpen: () => setSelected({ kind, name: skill.name }),
      });
    };

    return h(ui.Stack, { gap: 4 },
      data.canChange === false
        ? h(ui.Notice, { title: "You can see these, not change them" }, ui.Line("A business admin or Black 4 staff can turn skills on or off or edit notes."))
        : null,

      data.toolsUnknown
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: "Tools unavailable",
            title: "Tool status couldn't be checked",
            detail: "Skills that require a connected tool may still show as available until tool checks recover.",
          })
        : null,
      last?.warnings?.length
        ? h(ui.Notice, { title: "Saved with warnings" },
            h(ui.Stack, { gap: 1 }, ...last.warnings.map((w, idx) => h(React.Fragment, { key: idx }, ui.Line(w)))))
        : null,
      last
        ? h(ui.QuietLine, { glyph: "circleCheck" }, last.text, " ",
            last.undo || last.restoreName
              ? h(ui.Button, { size: "text", variant: "link", disabled: pending === "undo", onClick: undoLast }, "Undo")
              : null)
        : null,
      error ? ui.ErrorLine(error) : null,

      // Summary bar & New skill action
      !hasSearchOrFilter
        ? h(ui.SignalSummary, {
            label: "Skills status",
            items: [
              { tone: "attention", label: "Waiting on tools", count: counts.waiting },
              { tone: "good", label: "On", count: counts.on },
              { tone: "off", label: "Off", count: counts.off },
            ],
          })
        : null,
      !hasSearchOrFilter && counts.waiting > 0
        ? h(ui.Callout, {
            tone: "attention",
            eyebrow: "Waiting on tools",
            title: counts.waiting === 1 ? "1 skill is waiting on a connected tool" : `${counts.waiting} skills are waiting on connected tools`,
            detail: "Open to see which tools to connect.",
            onOpen: () => setFilter("waiting"),
          })
        : !hasSearchOrFilter && staleNoteSkills.length > 0
          ? h(ui.Callout, {
              tone: "attention",
              eyebrow: "Notes to review",
              title: staleNoteSkills.length === 1 ? `1 business note was written for an older version of ${staleNoteSkills[0].name}` : `${staleNoteSkills.length} business notes need review after skill updates`,
              onOpen: staleNoteSkills.length === 1 ? () => setSelected({ kind: "shared", name: staleNoteSkills[0].name }) : undefined,
            })
          : null,
      canCreate ? h(ui.Actions, null, small("New skill", () => setEditing({}), { variant: "brand" })) : null,

      // Search & Filter
      h(ui.Stack, { gap: 2 },
        h(ui.SearchField, { label: "Find a skill", placeholder: "Find a skill…", value: query, onChange: setQuery }),
        h(ui.Tabs, {
          variant: "segmented",
          label: "Filter skills",
          value: filter,
          onChange: setFilter,
          items: [
            { value: "all", label: "All" },
            { value: "on", label: "On" },
            ...(counts.waiting > 0 ? [{ value: "waiting", label: "Waiting" }] : []),
            ...(ownSkills.length + teamSkills.length > 0 ? [{ value: "custom", label: "Custom" }] : []),
          ],
        })),

      // Skill folders switches (shown on All without search so folders stay front and center)
      !hasSearchOrFilter && folders.length
        ? h(ui.Stack, { gap: 2 },
            h(ui.SectionTitle, { title: "Skill folders", subtitle: "Turn a whole area on or off, or open any skill below." }),
            h(ui.Group, null, ...folders.map((folder) => h(ui.SwitchRow, {
              key: folder.name,
              label: folder.name,
              description: pending === folder.name ? "Saving…" : folder.description,
              checked: folder.on,
              disabled: folder.locked || pending != null,
              onCheckedChange: (on) => void flipFolder(folder, on),
            }))))
        : null,

      // Business-owned & Team skills
      filteredOwn.length
        ? h(ui.ListGroup, { label: `${businessName || "Business"} skills`, count: filteredOwn.length },
            ...filteredOwn.map((s) => skillRow(s, "own")))
        : null,
      filteredTeam.length
        ? h(ui.ListGroup, { label: "Team skills", count: filteredTeam.length },
            ...filteredTeam.map((s) => skillRow(s, "team")))
        : null,

      // Library skills
      filteredShared.length
        ? h(ui.ListGroup, { label: "Library skills", count: filteredShared.length },
            ...filteredShared.map((s) => skillRow(s, "shared")))
        : null,

      !filteredOwn.length && !filteredTeam.length && !filteredShared.length && (hasSearchOrFilter || !folders.length)
        ? h(ui.EmptyState, {
            glyph: "sparkles",
            title: hasSearchOrFilter ? "No matching skills" : "No skills yet",
            description: hasSearchOrFilter ? `No skills match “${query.trim() || filter}”.` : "Black 4 has no skills for this business yet.",
            frame: "none",
          })
        : null);
  }

  return { SkillsWorkspaceView, SkillDetail, SkillEditor };
}
