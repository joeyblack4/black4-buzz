// ---- Black 4 Company, Brand: what every agent works from, and changing it ----
// Drawn only with the Buzz UI kit: zero className, zero style, zero raw controls.

function brandScreens(React, store, { manage = false, staff = false, businessName = "your company" } = {}) {
  const h = React.createElement, ui = buzzUi(React), { small, Confirm, Problem } = companyParts(React);
  // Black 4's own people approve what's in a kit, and change what was approved.
  const approver = staff && manage;
  const useStore = () => React.useSyncExternalStore(store.subscribe, () => store.revision, () => store.revision);
  const at = (brand, rest = {}) => ({ section: "brand", ...(brand ? { brand } : {}), ...rest });
  const statusWord = (entry) => BRAND_STATUS[entry.status] ?? "";
  const swatch = (color) => { const src = brandSwatch(color.value); return src ? h(ui.LogoTile, { src, size: 32, title: color.value }) : h(ui.GlyphTile, { glyph: "sparkles", label: color.name }); };

  /** A picture from the kit, asked for when it is first drawn. */
  const usePicture = (businessId, brand, asset) => {
    React.useEffect(() => { if (asset) store.loadPicture(businessId, brand, asset); }, [businessId, brand, asset?.id, asset?.preview?.sha256]);
    const src = asset ? store.pictureOf(businessId, brand, asset) : null;
    return src ? brandPicture(src, asset) : src;
  };
  const Thumb = ({ businessId, brand, asset }) => {
    const src = usePicture(businessId, brand, asset);
    return src ? h(ui.LogoTile, { src, size: 32, title: brandAssetName(asset) }) : h(ui.GlyphTile, { glyph: "file", label: brandAssetName(asset) });
  };

  const entryRow = (props, kind, entry, { meta = statusWord(entry), avatar = undefined, subtitle = undefined } = {}) => h(ui.SelectRow, { key: entry.id, avatar, title: brandEntryName(kind, entry), subtitle, meta, onOpen: () => props.open(at(props.brand, { item: entry.id })) });

  function Kit(props) {
    const { businessId, brand, open, openTab } = props;
    const { kit, partial, run } = store.kitOf(businessId, brand), parts = brandParts(kit), missing = brandMissing(kit), waiting = brandReadState(run);
    const website = () => open(at(brand, { view: "website" }));
    if (!parts) {
      return h(ui.EmptyState, { glyph: "sparkles", title: "No Brand Kit yet", frame: "none",
        description: manage ? "Black 4 can read your logo, colors and fonts from your website. Every agent then uses them." : "Ask an admin at your company to set it up. Every agent then uses your logo, colors and voice.",
        action: manage ? h(ui.Button, { variant: "prominent", onClick: website }, waiting === "running" ? "See how it's going" : waiting === "ready" ? "See what it found" : "Read your website") : undefined });
    }
    const toApprove = brandWaiting(kit).length;
    const updated = kit.updatedAt ? `Updated ${reviewsTabFormatAge(kit.updatedAt)}` : null;
    const ruleRow = (rule) => entryRow(props, "rule", rule, { subtitle: rule.appliesWhen ? `Only when: ${rule.appliesWhen}` : rule.guidance });
    const fontRow = (font) => entryRow(props, "font", font, { subtitle: brandFontLine(font) });
    const kitTone = waiting === "running" ? "moving" : waiting === "ready" ? "attention" : missing.length ? "attention" : "good";
    const kitStatusLabel = waiting === "running" ? "Reading website" : waiting === "ready" ? "Ready to review" : missing.length ? `Missing ${missing.length}` : "Complete";
    const entryTone = (entry) => (entry.status === "approved" ? "good" : entry.status === "draft" ? "moving" : "off");
    return h(ui.Stack, { gap: 4 },
      h(ui.StatusHeader, {
        mark: parts.logos[0] ? h(Thumb, { businessId, brand, asset: parts.logos[0] }) : h(ui.GlyphTile, { glyph: "sparkles", tone: "purple", label: kit.name || businessName }),
        title: kit.name || businessName,
        status: h(ui.SignalPill, { tone: kitTone, busy: waiting === "running" }, kitStatusLabel),
        detail: [brandHost(kit.website), updated, "Every agent uses this for the work it makes you."].filter(Boolean).join(" · "),
        action: manage ? small(waiting === "running" ? "Reading…" : waiting === "ready" ? "See what it found" : "Read website", website, { variant: waiting === "ready" ? "prominent" : "outline" }) : undefined,
      }),
      missing.length ? h(ui.Callout, {
        tone: "attention",
        eyebrow: "Incomplete kit",
        title: `Still missing: ${brandList(missing)}`,
        detail: "Add them below or read your website so every agent stays on-brand.",
      }) : null,
      manage ? h(ui.Actions, null, approver && toApprove ? small(`Approve ${toolsPlural(toApprove, "suggestion", "suggestions")}`, () => open(at(brand, { view: "approve" })), { variant: "prominent" }) : null,
        ...["file", "rule", "color", "font"].map((kind) => small(BRAND_KINDS[kind].add, () => open(at(brand, { add: kind })), { key: kind }))) : null,
      parts.logos.length ? h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: `Logos (${parts.logos.length})` }),
        h(ui.CardGrid, { label: "Logos", min: "13rem" },
          ...parts.logos.map((asset) => h(ui.StatusCard, {
            key: asset.id,
            mark: h(Thumb, { businessId, brand, asset }),
            title: brandEntryName("file", asset),
            detail: asset.usage || undefined,
            status: statusWord(asset) ? h(ui.SignalPill, { tone: entryTone(asset) }, statusWord(asset)) : null,
            onOpen: () => open(at(brand, { item: asset.id })),
          })))) : null,
      parts.colors.length ? h(ui.Stack, { gap: 2 },
        h(ui.SectionTitle, { title: `Colors (${parts.colors.length})` }),
        h(ui.CardGrid, { label: "Colors", min: "11rem" },
          ...parts.colors.map((color) => h(ui.StatusCard, {
            key: color.id,
            mark: swatch(color),
            title: brandEntryName("color", color),
            detail: [color.role, color.value].filter(Boolean).join(" · "),
            status: statusWord(color) ? h(ui.SignalPill, { tone: entryTone(color) }, statusWord(color)) : null,
            onOpen: () => open(at(brand, { item: color.id })),
          })))) : null,
      parts.fonts.length ? h(ui.ListGroup, { label: "Fonts", count: parts.fonts.length }, ...parts.fonts.map(fontRow)) : null,
      ...parts.rules.map((group) => h(ui.ListGroup, { key: group.id, label: group.label, count: group.rows.length }, ...group.rows.map(ruleRow))),
      parts.files.length ? h(ui.ListGroup, { label: "Files", count: parts.files.length }, ...parts.files.map((asset) => entryRow(props, "file", asset, { subtitle: asset.usage || undefined }))) : null,
      kit.narrative ? h(ui.Actions, null, ui.Line("Agents also read your brand guide in Context."), openTab ? small("Open it", () => openTab("context", { params: { path: kit.narrative.path } })) : null) : null,
      parts.pictures.length ? h(ui.Disclosure, { title: `Pictures (${parts.pictures.length})` }, h(ui.ListGroup, null, ...parts.pictures.map((asset) => entryRow(props, "file", asset, { avatar: h(Thumb, { businessId, brand, asset }) })))) : null,
      parts.seenFonts.length + parts.seenRules.length ? h(ui.Disclosure, { title: `Measured on your website (${parts.seenFonts.length + parts.seenRules.length})` }, h(ui.Stack, { gap: 4 },
        ui.Line("Agents use these as reference. What's above comes first."),
        parts.seenFonts.length ? h(ui.ListGroup, { label: "Fonts" }, ...parts.seenFonts.map(fontRow)) : null,
        parts.seenRules.length ? h(ui.ListGroup, { label: "Words, layout and motion" }, ...parts.seenRules.map(ruleRow)) : null)) : null,
      h(ui.Disclosure, { title: "Brand Kit details", glyph: "settings" },
        h(ui.Stack, { gap: 2 },
          h(ui.FactList, { items: [
            kit.kitRevision != null ? { label: "Kit revision", value: `v${kit.kitRevision}` } : null,
            kit.updatedAt ? { label: "Updated", value: [reviewsTabFormatAge(kit.updatedAt), kit.updatedBy].filter(Boolean).join(" · ") } : null,
            Array.isArray(kit.sources) && kit.sources.length ? { label: "Sources", value: kit.sources.map((s) => brandHost(s.url) || s.title || s.id).filter(Boolean).slice(0, 6).join(", ") } : null,
            kit.extraction?.status || kit.extraction?.finishedAt ? { label: "Extraction", value: [kit.extraction.status, kit.extraction.finishedAt ? reviewsTabFormatAge(kit.extraction.finishedAt) : null].filter(Boolean).join(" · ") } : null,
            Array.isArray(kit.gaps) && kit.gaps.length ? { label: "Gaps", value: kit.gaps.join(", ") } : null,
            kit.omitted ? { label: "Omitted entries", value: typeof kit.omitted === "number" ? String(kit.omitted) : JSON.stringify(kit.omitted) } : null,
          ].filter(Boolean) }))),
      partial ? ui.Line("This kit is too long to show all of it here. Agents still get the rest.", { role: "status" }) : null);
  }

  function Overview(props) {
    const { businessId, brand, state, open } = props, { kit, error } = store.kitOf(businessId, brand);
    const brands = (state.brands ?? []).filter((row) => row.status === "active"), signIn = state.signIn;
    return h(ui.Stack, { gap: 4 },
      brands.length ? h(ui.Actions, null,
        h(ui.Pill, { label: "Brand", value: brand ?? "", onChange: (id) => open(at(id || null)), options: [{ id: "", label: businessName }, ...brands.map((row) => ({ id: row.brandId, label: row.name }))] }),
        manage ? small("Manage brands", () => open(at(brand, { view: "brands" })), { variant: "ghost" }) : null) : null,
      state.brandsError ? h(ui.Failure, { message: state.brandsError, retry: () => store.loadBrands(businessId) }) : null,
      error ? h(ui.Failure, { message: error, retry: () => store.loadKit(businessId, brand) }) : null,
      kit ? h(Kit, props) : error ? null : h(ui.Skeleton, { layout: "list" }),
      // The sign-in page belongs to the company, not to one of its brands.
      brand ? null : state.signInError ? h(ui.Failure, { message: state.signInError, retry: () => store.loadSignIn(businessId) })
        : signIn ? h(ui.ListGroup, { label: "Your sign-in page" }, h(ui.SelectRow, { avatar: signIn.branding?.logoUrl ? h(ui.LogoTile, { src: new URL(signIn.branding.logoUrl, BLACK4_PANEL_ORIGIN).href, size: 32 }) : h(ui.GlyphTile, { glyph: "key", label: "Sign-in" }),
            title: signIn.branding?.displayName ?? "Black 4's own page", subtitle: !signIn.signInPath ? "Available once company sign-in is set up." : signIn.branding ? "The name and logo people see when they sign in." : "Put your company's name and logo on it.",
            onOpen: () => open(at(null, { view: "signin" })) })) : null,
      !manage || !kit ? null : h(ui.Actions, null, ...(kit.state === "recorded" ? [] : [small("Add a logo or file", () => open(at(brand, { add: "file" }))), small("Write the Brand Kit yourself", () => open(at(brand, { add: "rule" })))]),
        state.brands && !brands.length ? small("Add another brand", () => open(at(null, { view: state.brands.length ? "brands" : "brand" }))) : null));
  }

  function EntryForm({ businessId, brand, state, kind, entry, kit, onDone, onCancel, onDraft }) {
    // The entry as it was when this opened: saving checks nobody changed it since.
    const [opened] = React.useState(entry), [draft, setDraft] = React.useState(() => brandDraft(kind, entry)), [asking, setAsking] = React.useState(false);
    const busy = !!state.busy, dirty = JSON.stringify(draft) !== JSON.stringify(brandDraft(kind, opened)), problem = brandDraftProblem(kind, draft, kit, opened);
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);
    const set = (id) => (value) => { store.dismiss(businessId); setAsking(false); setDraft({ ...draft, [id]: value }); };
    const save = async () => { if ((await store.saveEntry(businessId, brand, kind, draft, opened)).ok) onDone(); };
    return h(ui.Stack, { gap: 4 },
      kind === "rule" ? h(ui.Pill, { label: "About", value: draft.category, disabled: busy, onChange: set("category"), options: BRAND_RULES.map(([id, label]) => ({ id, label })) }) : null,
      ...BRAND_KINDS[kind].fields.map((field, i) => h(ui.TextField, { key: field.id, label: field.label, optional: field.optional, rows: field.rows ?? 1, maxLength: field.max, placeholder: field.placeholder, description: field.description,
        value: draft[field.id], disabled: busy, autoFocus: i === 0, onChange: set(field.id), error: problem?.field === field.id ? problem.text : undefined })),
      kind === "color" && brandColorOk(draft.value) ? h(ui.Group, null, h(ui.Row, { icon: h(ui.LogoTile, { src: brandSwatch(draft.value), size: 32 }), title: draft.name.trim() || "This color", description: draft.value.trim() })) : null,
      asking && !problem ? h(Confirm, { title: opened ? `Save ${brandEntryName(kind, { ...opened, ...draft })}?` : `Add ${brandEntryName(kind, draft)} to the Brand Kit?`, lines: ["Every agent starts using it right away."],
          yes: opened ? "Save" : "Add", no: "Go back", state, loading: state.busy === "entry", onYes: save, onNo: () => { store.dismiss(businessId); setAsking(false); } })
        : h(ui.Stack, { gap: 2 }, h(Problem, { state }), h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !dirty || !!problem, onClick: () => { store.dismiss(businessId); setAsking(true); } }, "Continue"), h(ui.Button, { variant: "ghost", disabled: busy, onClick: onCancel }, "Cancel"),
            dirty && problem && !problem.field ? ui.Caption(problem.text) : null)));
  }

  function FileForm({ businessId, brand, state, open, onDraft, onCancel }) {
    const [file, setFile] = React.useState(null), [kind, setKind] = React.useState(null), [problem, setProblem] = React.useState("");
    const busy = !!state.busy, what = file ? brandFileKind(file) : null;
    React.useEffect(() => { onDraft(!!file); return () => onDraft(false); }, [!!file]);
    const pick = async (raw) => {
      store.dismiss(businessId); setProblem("");
      try {
        const picked = await contextReadFile(raw), is = brandFileKind(picked);
        if (!is) throw new Error("Use an SVG, PNG, JPG, WebP, GIF or PDF file.");
        setFile(picked); setKind(is === "guide" ? "guide" : null);
      } catch (error) { setProblem(error.message); }
    };
    const add = async () => {
      const added = await store.addFile(businessId, brand, { file, kind });
      if (!added.ok) return;
      const entry = store.kitOf(businessId, brand).kit?.assets?.find((asset) => asset.original?.sha256 === added.value);
      open(at(brand, entry ? { item: entry.id } : {}), { keepNotice: true });
    };
    return h(ui.Stack, { gap: 4 },
      h(ui.FileDropZone, { label: "Drop a logo or file, or click to choose", description: "SVG, PNG, JPG, WebP, GIF or PDF, up to 20 MB. For a logo, SVG is best.", accept: BRAND_FILE_ACCEPT, file, disabled: busy, error: problem, onPick: pick, onClear: () => { store.dismiss(businessId); setFile(null); setKind(null); setProblem(""); } }),
      what === "picture" ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "What is it?" }), h(ui.ChoiceCards, { label: "What is it?", value: kind, disabled: busy, onChange: setKind, options: [{ id: "logo", title: "A logo" }, { id: "image", title: "A picture", description: "A photo or drawing agents can use." }] })) : null,
      h(Problem, { state }),
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !file || !kind, loading: state.busy === "file", onClick: add }, "Add to Brand Kit"), h(ui.Button, { variant: "ghost", disabled: busy, onClick: onCancel }, "Cancel")));
  }

  /** Everything agents suggested, to read and approve in one go. */
  function Approve({ businessId, brand, state, open }) {
    const { kit } = store.kitOf(businessId, brand), found = brandWaiting(kit).slice(0, 100);
    if (!found.length) return h(ui.EmptyState, { title: "Nothing is waiting", frame: "none", description: "Everything agents suggested is approved.", action: small("Back to Brand", () => open(at(brand))) });
    return h(ui.Stack, { gap: 4 },
      ui.Paragraph("Agents suggested these and already use them. Once you approve one, it wins over everything else and agents can't change it. Open one to read all of it."),
      h(ui.ListGroup, { label: "Suggested", count: found.length }, ...found.map(({ kind, entry }) => entryRow({ brand, open }, kind, entry, { meta: BRAND_KINDS[kind].title, avatar: kind === "color" ? swatch(entry) : undefined,
        subtitle: kind === "rule" ? entry.guidance : kind === "font" ? brandFontLine(entry) : kind === "color" ? [entry.role, entry.value].filter(Boolean).join(" · ") : entry.usage || undefined }))),
      h(Problem, { state }),
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: !!state.busy, loading: state.busy === "approve", onClick: async () => { if ((await store.approve(businessId, brand, found)).ok) open(at(brand), { keepNotice: true }); } },
        found.length === 1 ? "Approve it" : `Approve all ${found.length}`), h(ui.Button, { variant: "ghost", disabled: !!state.busy, onClick: () => open(at(brand)) }, "Not now")));
  }

  /** One question before a logo is approved: where it is used. */
  function LogoChoice({ businessId, brand, state, entry, kit, onDone, onCancel }) {
    const logos = (kit.assets ?? []).filter((asset) => asset.id !== entry.id), holds = (slot) => logos.find((asset) => brandLogoFor(asset) === slot);
    const approved = entry.status === "approved", now = brandLogoFor(entry);
    // An approved logo starts on what a person chose, or on nothing. A guess is only for a new one, and never takes another logo's place.
    const guess = brandOnDark(entry) ? "dark" : "light";
    const [slot, setSlot] = React.useState(approved ? now : holds(guess) ? "other" : guess);
    const replaces = (which) => (holds(which) ? `Takes the place of ${brandAssetName(holds(which))}, which stays in the kit.` : undefined);
    return h(ui.Stack, { gap: 4 },
      h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Where is this logo used?" }), h(ui.ChoiceCards, { label: "Where is this logo used?", value: slot, disabled: !!state.busy, onChange: (id) => { store.dismiss(businessId); setSlot(id); }, options: [
        { id: "light", title: "It's the main logo", description: replaces("light") }, { id: "dark", title: "On dark backgrounds", description: replaces("dark") },
        ...(approved ? [] : [{ id: "other", title: "Somewhere else", description: "Agents go by what it says it's for." }])] })),
      h(Problem, { state }),
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: !!state.busy || !slot || slot === now, loading: state.busy === "approve", onClick: async () => { if ((await store.approve(businessId, brand, [{ kind: "file", entry }], slot === "other" ? null : slot)).ok) onDone(); } }, approved ? "Save" : "Approve"),
        h(ui.Button, { variant: "ghost", disabled: !!state.busy, onClick: onCancel }, "Cancel")));
  }

  function Entry(props) {
    const { businessId, brand, state, open, onDraft, place } = props, { kit } = store.kitOf(businessId, brand), found = brandFind(kit, place.item);
    const [step, setStep] = React.useState(null);
    const asset = found?.kind === "file" ? found.entry : null, src = usePicture(businessId, brand, asset), back = () => open(at(brand), { keepNotice: true });
    if (!found) return h(ui.EmptyState, { title: "This isn't in the Brand Kit any more", frame: "none", action: small("Back to Brand", () => open(at(brand))) });
    const { kind, entry } = found, locked = brandLocked(kind, entry, approver), name = brandEntryName(kind, entry);
    if (step === "edit") return h(EntryForm, { businessId, brand, state, kind, entry, kit, onDraft, onDone: back, onCancel: () => { store.dismiss(businessId); setStep(null); } });
    const logo = asset?.kind === "logo", cancel = () => { store.dismiss(businessId); setStep(null); };
    const approve = async () => { if ((await store.approve(businessId, brand, [found])).ok) back(); };
    const sources = (entry.evidence ?? []).map((e) => (kit.sources ?? []).find((s) => s.id === e.sourceId)).filter(Boolean).map((s) => brandHost(s.url) || s.title);
    const dims = (entry.original?.width && entry.original?.height) ? `${entry.original.width} × ${entry.original.height}` : (entry.width && entry.height) ? `${entry.width} × ${entry.height}` : null;
    const facts = [
      [kind === "rule" ? "Only when" : "For", kind === "rule" ? entry.appliesWhen : kind === "file" && (entry.role === name || !brandAssetSays(entry)) ? null : entry.role],
      ["Value", kind === "color" ? entry.value : null],
      ["Size", entry.size],
      ["Weight", entry.weight],
      ["Line height", entry.lineHeight],
      ["Letter spacing", entry.letterSpacing],
      ["Font asset", entry.fontAssetId],
      ["Alt text", asset ? entry.alt : null],
      ["Dimensions", asset ? dims : null],
      ["Rights note", asset ? entry.rightsNote : null],
      ["Model use", asset ? entry.modelUse : null],
      ["Attribution", asset ? entry.attribution : null],
      ["Expires on", asset ? entry.expiresOn : null],
      ["Used in", (entry.channels ?? []).length ? entry.channels.join(", ") : null],
      ["Came from", [...new Set(sources)].slice(0, 3).join(", ")],
      ["May be used", asset ? { confirmed: "Yes", restricted: "With limits", expired: "No, it expired", unknown: "Not checked yet" }[entry.usageState === "expired" ? "expired" : entry.rights] : null],
    ].filter(([, value]) => value);
    return h(ui.Stack, { gap: 4 },
      asset ? (src ? h(ui.Frame, { label: name }, h(ui.CanvasImage, { src, alt: entry.alt || name })) : asset.preview && src === undefined ? h(ui.Skeleton, { layout: "item" }) : ui.Line("There's no picture to show for this one.")) : null,
      h(ui.Group, null, h(ui.Row, { icon: kind === "color" ? swatch(entry) : undefined, title: name, description: kind === "color" || kind === "file" ? entry.usage || undefined : kind === "font" ? entry.family : undefined })),
      kind === "rule" ? ui.Permits(entry.guidance) : null,
      // While one question is asked, only the picture and that question are on the page.
      step === "logo" ? null : h(ui.Group, null, h(ui.Row, { title: statusWord(entry), description: BRAND_STATUS_MEANS[entry.status] }), ...facts.map(([label, value]) => h(ui.Row, { key: label, title: label, trailing: ui.Value(value) }))),
      entry.note && step !== "logo" ? ui.Line(entry.note) : null,
      locked === "approved" ? ui.Line("A person approved this, so only your Black 4 team can change it.")
        : !manage ? null
        : step === "logo" ? h(LogoChoice, { businessId, brand, state, entry, kit, onDone: back, onCancel: cancel })
        : step === "remove" ? h(Confirm, { title: `Remove ${name}?`, lines: ["Agents stop using it right away. Black 4 keeps it in the kit's history."], yes: "Remove", no: "Keep it", danger: true, state, loading: state.busy === "remove",
            onYes: async () => { if ((await store.removeEntry(businessId, brand, kind, entry)).ok) back(); }, onNo: () => { store.dismiss(businessId); setStep(null); } })
        : h(ui.Stack, { gap: 2 }, step ? null : h(Problem, { state }), h(ui.Actions, null,
          !approver ? null : logo ? small(entry.status === "approved" ? "Change where it's used" : "Approve", () => { store.dismiss(businessId); setStep("logo"); }, { variant: entry.status === "approved" ? "outline" : "prominent", disabled: !!state.busy })
            : entry.status === "approved" ? null : small("Approve", approve, { variant: "prominent", disabled: !!state.busy, loading: state.busy === "approve" }),
          locked ? null : small("Edit", () => setStep("edit"), { disabled: !!state.busy }), small("Remove", () => { store.dismiss(businessId); setStep("remove"); }, { variant: "ghost", disabled: !!state.busy }))));
  }

  function Website({ businessId, brand, state, open, onDraft }) {
    const { kit, run, runError } = store.kitOf(businessId, brand), where = brandReadState(run);
    const known = state.brands?.find((row) => row.brandId === brand)?.website || kit?.website || run?.website || "";
    const [typed, setTyped] = React.useState(null), [asking, setAsking] = React.useState(false), [again, setAgain] = React.useState(false);
    const text = typed ?? brandHost(known), address = brandWebsite(text), busy = !!state.busy;
    React.useEffect(() => { onDraft(typed !== null && where !== "running"); return () => onDraft(false); }, [typed !== null, where]);
    React.useEffect(() => (where === "running" ? store.follow(businessId, brand) : undefined), [businessId, brand, where === "running"]);
    if (run === undefined) return runError ? h(ui.Failure, { message: runError, retry: () => store.loadRun(businessId, brand) }) : h(ui.Skeleton, { layout: "item" });
    if (where === "running") {
      return h(ui.Stack, { gap: 4 }, h(ui.Group, null, h(ui.Row, { title: `Reading ${brandHost(run.website)}`, description: run.step, trailing: ui.Value(`${Math.round(run.progress)}%`) })),
        ui.Line("This takes a minute or two. You can leave; it carries on, and nothing in your kit changes yet.", { role: "status" }), runError ? ui.Line(runError) : null);
    }
    if (where === "ready" && !again) {
      return h(ui.Stack, { gap: 4 },
        h(ui.Group, null, h(ui.Row, { title: brandFound(run.found), description: `${brandHost(run.website)} · read ${reviewsTabFormatAge(run.finishedAt)}` })),
        run.found?.warnings?.length ? h(ui.Disclosure, { title: `It had trouble with ${toolsPlural(run.found.warnings.length, "thing", "things")}` }, h(ui.Stack, { gap: 2 }, ...run.found.warnings.map((w, i) => h(React.Fragment, { key: i }, ui.Line(w))))) : null,
        asking ? h(Confirm, { title: "Add this to the Brand Kit?", lines: ["Anything a person approved, changed or removed stays as it is.", "Every agent starts using the kit right away."], yes: "Add to Brand Kit", no: "Not now", state, loading: state.busy === "add",
            onYes: async () => { if ((await store.addFound(businessId, brand, run)).ok) open(at(brand), { keepNotice: true }); }, onNo: () => { store.dismiss(businessId); setAsking(false); } })
          : h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy, onClick: () => setAsking(true) }, "Add to Brand Kit"), h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => setAgain(true) }, "Read it again")));
    }
    return h(ui.Stack, { gap: 4 },
      where === "failed" ? h(ui.Notice, { title: "The last read didn't finish" }, ui.Line(run.error || "Try it again.")) : null,
      where === "added" ? ui.Line(`Last added from ${brandHost(run.website)} ${reviewsTabFormatAge(run.appliedAt)}.`) : null,
      ui.Paragraph("Black 4 reads your logo, colors, fonts and pictures from your website. You see what it found before anything goes in the kit."),
      h(ui.TextField, { label: "Website", rows: 1, maxLength: 2048, value: text, placeholder: "larkfield.example", disabled: busy, onChange: (value) => { store.dismiss(businessId); setTyped(value); }, error: text.trim() && !address ? "Enter a website address, such as larkfield.example." : undefined }),
      h(Problem, { state }),
      h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !address, loading: state.busy === "read", onClick: async () => { if ((await store.readWebsite(businessId, brand, address)).ok) { setTyped(null); setAgain(false); } } }, "Read website")));
  }

  function Brands({ businessId, state, open }) {
    if (!state.brands) return state.brandsError ? h(ui.Failure, { message: state.brandsError, retry: () => store.loadBrands(businessId) }) : h(ui.Skeleton, { layout: "list" });
    const row = (brand) => h(ui.SelectRow, { key: brand.brandId, title: brand.name, subtitle: [brandHost(brand.website), brand.description].filter(Boolean).join(" · ") || "No website yet", quiet: brand.status === "archived", onOpen: () => open(at(null, { view: "brand", edit: brand.brandId })) });
    const active = state.brands.filter((b) => b.status === "active"), old = state.brands.filter((b) => b.status !== "active");
    return h(ui.Stack, { gap: 4 },
      ui.Paragraph("Add a brand for each name you sell under. Each gets its own Brand Kit, and Black 4 finds its accounts from its website."),
      active.length ? h(ui.ListGroup, { label: "Brands", count: active.length }, ...active.map(row)) : null,
      h(ui.Actions, null, small("Add a brand", () => open(at(null, { view: "brand" })))),
      old.length ? h(ui.Disclosure, { title: `Archived (${old.length})` }, h(ui.ListGroup, null, ...old.map(row))) : null);
  }

  function BrandForm({ businessId, state, place, open, onDraft }) {
    const brand = place.edit ? state.brands?.find((b) => b.brandId === place.edit) : null;
    const [opened] = React.useState(brand), first = { name: opened?.name ?? "", website: brandHost(opened?.website), description: opened?.description ?? "" };
    const [draft, setDraft] = React.useState(first), [asking, setAsking] = React.useState(null);
    const busy = !!state.busy, dirty = JSON.stringify(draft) !== JSON.stringify(first);
    React.useEffect(() => { onDraft(dirty); return () => onDraft(false); }, [dirty]);
    if (place.edit && !opened) return h(ui.EmptyState, { title: "This brand isn't here any more", frame: "none", action: small("All brands", () => open(at(null, { view: "brands" }))) });
    const set = (id) => (value) => { store.dismiss(businessId); setAsking(null); setDraft({ ...draft, [id]: value }); };
    const ask = (next) => { store.dismiss(businessId); setAsking(next); };
    const website = brandWebsite(draft.website), id = brandSlug(draft.name), name = draft.name.trim(), archived = opened?.status === "archived";
    const badSite = draft.website.trim() && !/^https:/.test(website ?? "") ? "Use an address that starts with https://, or just the name, such as wren.example." : undefined;
    const taken = !opened && id && state.brands?.some((b) => b.brandId === id) ? "You already have a brand with this name." : name && !id ? "Use letters or numbers in the name." : undefined;
    const save = async (status) => { const fields = status ? { name: opened.name, website: opened.website, description: opened.description ?? "", status } : { ...draft, website };
      if ((await store.saveBrand(businessId, opened, fields)).ok) open(at(null, { view: "brands" }), { keepNotice: true }); };
    return h(ui.Stack, { gap: 4 },
      h(ui.TextField, { label: "Name", rows: 1, maxLength: 120, value: draft.name, placeholder: "Wren Goods", disabled: busy || archived, autoFocus: !opened, onChange: set("name"), error: taken }),
      h(ui.TextField, { label: "Website", optional: true, rows: 1, maxLength: 2048, value: draft.website, placeholder: "wren.example", disabled: busy || archived, onChange: set("website"), error: badSite, description: "Black 4 uses it to find which of your accounts belong to this brand." }),
      h(ui.TextField, { label: "What it sells", optional: true, rows: 2, maxLength: 1000, value: draft.description, disabled: busy || archived, onChange: set("description") }),
      opened?.resources?.length ? h(ui.Stack, { gap: 2 }, h(ui.SectionTitle, { title: "Accounts found for it" }), h(ui.Group, null, ...opened.resources.map((r) => h(ui.Row, { key: `${r.kind}:${r.id}`, title: r.label || r.id, description: [r.kind, r.connectionId ? `Connection ${r.connectionId}` : null].filter(Boolean).join(" · ") || undefined })))) : null,
      opened ? h(ui.Disclosure, { title: "Brand record", glyph: "settings" },
        h(ui.FactList, { items: [
          opened.brandId ? { label: "Brand ID", value: opened.brandId } : null,
          opened.revision != null ? { label: "Revision", value: `v${opened.revision}` } : null,
          opened.updatedAt ? { label: "Updated", value: [reviewsTabFormatAge(opened.updatedAt), opened.updatedBy].filter(Boolean).join(" · ") } : null,
        ].filter(Boolean) })) : null,
      asking === "save" && name && !taken && !badSite ? h(Confirm, { title: opened ? `Save ${name}?` : `Add ${name} as a brand?`, lines: [website ? `Website: ${brandHost(website)}.` : "No website yet.", opened ? null : "It starts with an empty Brand Kit of its own."], yes: opened ? "Save" : "Add brand", no: "Go back", state, loading: state.busy === "brand", onYes: () => save(), onNo: () => ask(null) })
        : asking === "archive" ? h(Confirm, { title: `Archive ${opened.name}?`, lines: ["Agents stop working under this brand. Its Brand Kit is kept, and you can bring it back."], yes: "Archive", no: "Keep it", danger: true, state, loading: state.busy === "brand", onYes: () => save("archived"), onNo: () => ask(null) })
        : asking === "restore" ? h(Confirm, { title: `Bring ${opened.name} back?`, lines: ["Agents can work under this brand again."], yes: "Bring it back", no: "Cancel", state, loading: state.busy === "brand", onYes: () => save("active"), onNo: () => ask(null) })
        : h(ui.Actions, null, archived ? small("Bring it back", () => ask("restore"), { disabled: busy }) : h(ui.Button, { variant: "prominent", disabled: busy || !dirty || !name || !!taken || !!badSite, onClick: () => ask("save") }, "Continue"),
            opened && !archived ? h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => ask("archive") }, "Archive") : null));
  }

  function SignInForm({ businessId, state, openExternal, copyText, onDraft }) {
    const now = state.signIn, published = now.branding;
    const [draft, setDraft] = React.useState(null), [asking, setAsking] = React.useState(null), [copied, setCopied] = React.useState(false);
    // What this person is changing, as it was when they started.
    const opened = draft?.opened ?? now, kitLogo = opened.primaryLogo, busy = !!state.busy;
    const logo = draft?.logo ?? (published?.logoUrl ? "keep" : !published && kitLogo ? "kit" : "black4"), name = draft?.name ?? published?.displayName ?? businessName;
    React.useEffect(() => { onDraft(!!draft); return () => onDraft(false); }, [!!draft]);
    const set = (next) => { store.dismiss(businessId); setAsking(null); setDraft({ opened, name, logo, ...next }); };
    const ask = (next) => { store.dismiss(businessId); setAsking(next); };
    const save = async (input) => { const result = await store.saveSignIn(businessId, opened, input); setAsking(null); if (result.ok || ["workspace_branding_changed", "workspace_logo_changed"].includes(result.error?.serverCode)) setDraft(null); };
    const logos = [published?.logoUrl ? { id: "keep", title: "The logo it has now" } : null, kitLogo ? { id: "kit", title: "Your Brand Kit's main logo" } : null, { id: "black4", title: "Black 4's logo" }].filter(Boolean);
    const link = new URL(now.signInPath, BLACK4_PANEL_ORIGIN).href;
    const copyLink = () => { if (!copyText) return; copyText(link); setCopied(true); };
    return h(ui.Stack, { gap: 4 },
      published ? h(ui.Group, null, h(ui.Row, { icon: published.logoUrl ? h(ui.LogoTile, { src: new URL(published.logoUrl, BLACK4_PANEL_ORIGIN).href, size: 32 }) : undefined, title: published.displayName, description: brandHost(link),
        trailing: h(ui.Actions, null, copyText ? small(copied ? "Copied" : "Copy link", copyLink, { variant: "ghost" }) : null, small("Open it", () => openExternal(link))) }))
        : h(ui.Stack, { gap: 2 },
            ui.Paragraph("People sign in on Black 4's own page today. You can put your company's name and logo on it."),
            copyText ? h(ui.Actions, null, small(copied ? "Copied" : "Copy sign-in link", copyLink)) : null),
      manage ? h(ui.TextField, { label: "Name", rows: 1, maxLength: 80, value: name, disabled: busy, onChange: (value) => set({ name: value }) }) : ui.Line("Admins at your company can change the name and logo."),
      !manage ? null : logos.length > 1 ? h(ui.ChoiceCards, { label: "Logo", value: logo, disabled: busy, onChange: (id) => set({ logo: id }), options: logos })
        : ui.Line(approver ? "It shows Black 4's logo. To use the company's own, approve a main logo in the Brand Kit first." : "It shows Black 4's logo. To use yours, ask your Black 4 team to approve a main logo in the Brand Kit."),
      !manage ? null : asking === "save" ? h(Confirm, { title: "Change your sign-in page?", lines: [`Everyone at ${businessName} sees “${name.trim()}” with ${{ keep: "the logo it has now", kit: "your Brand Kit's main logo", black4: "Black 4's logo" }[logo]}.`, "Anyone with the link can see this page."], yes: "Save", no: "Go back", state, loading: state.busy === "signin",
            onYes: () => save({ name, logo }), onNo: () => ask(null) })
        : asking === "reset" ? h(Confirm, { title: "Go back to Black 4's sign-in page?", lines: ["Your name and logo come off it."], yes: "Go back to Black 4's", no: "Keep yours", state, loading: state.busy === "signin", onYes: () => save({ name: null, logo: "keep" }), onNo: () => ask(null) })
        : h(ui.Stack, { gap: 2 }, h(Problem, { state }), h(ui.Actions, null, h(ui.Button, { variant: "prominent", disabled: busy || !name.trim() || (!draft && !!published), onClick: () => ask("save") }, "Continue"),
            published ? h(ui.Button, { variant: "ghost", disabled: busy, onClick: () => ask("reset") }, "Use Black 4's page") : null)));
  }
  function SignIn(props) {
    const { state, businessId } = props;
    if (!state.signIn) return state.signInError ? h(ui.Failure, { message: state.signInError, retry: () => store.loadSignIn(businessId) }) : h(ui.Skeleton, { layout: "item" });
    if (!state.signIn.signInPath) return h(ui.EmptyState, { glyph: "key", title: "Company sign-in isn't set up yet", frame: "none", description: staff ? "Set it up in People first. Then this page can carry the company's name and logo." : "Ask Black 4 to turn it on. Then this page can carry your name and logo." });
    return h(SignInForm, props);
  }

  function View(props) {
    useStore();
    const { businessId, place, open } = props, brand = place.brand ?? null, state = store.stateOf(businessId), { kit } = store.kitOf(businessId, brand);
    const shared = { ...props, brand, state }, ready = !!kit;
    const done = state.notice?.tone === "done" ? ui.Line(state.notice.text, { role: "status" }) : null;
    const body = place.view === "website" && manage ? h(Website, shared) : place.view === "brands" && manage ? h(Brands, shared)
      // The form keeps what it opened with, so it waits for the list it edits.
      : place.view === "brand" && manage ? (state.brands ? h(BrandForm, shared) : h(Brands, shared))
      : place.view === "signin" ? h(SignIn, shared)
      : place.view === "approve" && approver ? (ready ? h(Approve, shared) : h(ui.Skeleton, { layout: "list" }))
      : place.add === "file" && manage ? (ready ? h(FileForm, { ...shared, onCancel: () => open(at(brand)) }) : h(ui.Skeleton, { layout: "item" }))
      : place.item ? (ready ? h(Entry, shared) : h(ui.Skeleton, { layout: "item" }))
      : place.add && manage && BRAND_KINDS[place.add]?.add ? (ready ? h(EntryForm, { ...shared, kind: place.add, entry: null, kit, onDone: () => open(at(brand), { keepNotice: true }), onCancel: () => open(at(brand)) }) : h(ui.Skeleton, { layout: "item" }))
      : h(Overview, shared);
    return h(ui.Stack, { gap: 4 }, done, body, manage || place.view || place.item ? null : ui.Line("Admins at your company can change the Brand Kit."));
  }

  /** The header of a place inside Brand, and where Back goes. Null on the overview. */
  const head = (place) => {
    const brand = place.brand ?? null;
    if (place.view === "brand") return { title: place.edit ? "Brand" : "Add a brand", back: "Brands", to: at(null, { view: "brands" }) };
    const title = place.item ? "Brand Kit" : place.add ? BRAND_KINDS[place.add]?.add : { approve: "Waiting for approval", website: "Read your website", brands: "Brands", signin: "Your sign-in page" }[place.view];
    return title ? { title, back: "Brand", to: at(brand) } : null;
  };
  return { View, head, dismiss: store.dismiss, load: (businessId, place) => store.load(businessId, place.brand ?? null, { manage }) };
}
