// ---- Black 4 Company, Brand: the kit, its website read, and one change at a time ----
// Every read and change is Platform Control's, under the signed-in person.

const BRAND_POLL_MS = 4000;
// Three bytes make four base64 letters, so pieces cut on a multiple of three can be put back together.
const BRAND_PIECE_BYTES = 3 * 128 * 1024, BRAND_PICTURE_PIECES = 11;

function brandStore(call, { wait = (fn, ms) => { const timer = setTimeout(fn, ms); timer.unref?.(); return () => clearTimeout(timer); } } = {}) {
  let revision = 0;
  const listeners = new Set(), businesses = new Map();
  const emit = () => { revision += 1; for (const fn of [...listeners]) { try { fn(); } catch {} } };
  const stateOf = (businessId) => {
    if (!businesses.has(businessId)) businesses.set(businessId, { brands: null, brandsError: null, kits: new Map(), signIn: null, signInError: null, pictures: new Map(), reading: { brands: 0, signIn: 0 }, busy: null, notice: null });
    return businesses.get(businessId);
  };
  /** One kit: the company's own, or one of its brands'. `run` is undefined until its website read is known. */
  const kitOf = (businessId, brand) => {
    const { kits } = stateOf(businessId), key = brand || "";
    if (!kits.has(key)) kits.set(key, { kit: null, error: null, partial: false, run: undefined, runError: null, reading: 0, runReading: 0 });
    return kits.get(key);
  };
  const ask = async (name, args) => panelUnwrap(await call(name, args));
  const scope = (businessId, brand) => ({ businessId, ...(brand ? { brand } : {}) });

  async function loadBrands(businessId) {
    const s = stateOf(businessId), read = ++s.reading.brands;
    try {
      const data = await ask("list_business_brands", { businessId, includeArchived: true });
      if (!Array.isArray(data?.brands)) throw new Error("Black 4 couldn't read your brands.");
      if (read !== s.reading.brands) return;
      s.brands = data.brands; s.brandsError = null;
    } catch (error) { if (read === s.reading.brands) s.brandsError = readProblem(error, "Black 4 couldn't read your brands. Try again."); }
    emit();
  }
  const readProblem = (error, offline) => ((error?.serverCode ?? error?.code) === "offline" ? offline : brandProblem(error));

  /** The whole kit. Black 4 sends a long one in parts and lists what it left out, so this asks for the rest. */
  async function loadKit(businessId, brand) {
    const k = kitOf(businessId, brand), read = ++k.reading;
    try {
      const kit = await ask("get_brand_context", scope(businessId, brand));
      if (!["recorded", "not_recorded"].includes(kit?.state)) throw new Error("Black 4 couldn't read the Brand Kit.");
      let left = kit.state !== "recorded" ? [] : [...(kit.situations ?? []), ...(kit.omitted?.entries ?? [])].map((row) => row.id);
      for (let turn = 0; left.length && turn < 6; turn += 1) {
        const asked = left.slice(0, 100);
        const more = await ask("get_brand_context", { ...scope(businessId, brand), kitRevision: kit.kitRevision, entryIds: asked }).catch(() => null);
        if (read !== k.reading) return;
        const got = new Set();
        for (const list of ["colors", "typography", "rules", "assets"]) {
          const rows = (more?.[list] ?? []).filter((row) => asked.includes(row.id));
          for (const row of rows) got.add(row.id);
          kit[list] = [...(kit[list] ?? []).filter((row) => !got.has(row.id)), ...rows];
        }
        if (!got.size) break;
        left = left.filter((id) => !got.has(id));
      }
      if (read !== k.reading) return;
      k.kit = kit; k.partial = left.length > 0; k.error = null;
    } catch (error) { if (read === k.reading) k.error = readProblem(error, "Black 4 couldn't read the Brand Kit. Try again."); }
    emit();
  }

  async function loadRun(businessId, brand) {
    const k = kitOf(businessId, brand), read = ++k.runReading;
    try {
      const data = await ask("check_brand_import", scope(businessId, brand));
      if (read !== k.runReading) return;
      k.run = data?.import ?? null; k.runError = null;
    } catch (error) { if (read === k.runReading) k.runError = readProblem(error, "Black 4 couldn't check the website read. It's still trying."); }
    emit();
  }
  /** Asks until the website read is done. Returns the way to stop. */
  function follow(businessId, brand) {
    let stopped = false, cancel = () => {};
    const next = () => { cancel = wait(async () => { if (stopped) return; await loadRun(businessId, brand); if (!stopped && kitOf(businessId, brand).run?.status === "running") next(); }, BRAND_POLL_MS); };
    next();
    return () => { stopped = true; cancel(); };
  }

  async function loadSignIn(businessId) {
    const s = stateOf(businessId), read = ++s.reading.signIn;
    try {
      const data = await ask("get_workspace_branding", { businessId, includeLogo: true });
      if (read !== s.reading.signIn) return;
      s.signIn = data; s.signInError = null;
    } catch (error) { if (read === s.reading.signIn) s.signInError = readProblem(error, "Black 4 couldn't read your sign-in page. Try again."); }
    emit();
  }

  /** Everything the Brand screen shows. Only someone who can change the brand may read the website read. */
  const load = (businessId, brand, { manage = false } = {}) => Promise.all([loadBrands(businessId), loadKit(businessId, brand), loadSignIn(businessId), manage ? loadRun(businessId, brand) : null]);

  // Pictures come one at a time, after everything else on the screen.
  let line = Promise.resolve();
  const pictureKey = (brand, asset) => `${brand || ""}|${asset.id}|${asset.preview?.sha256 ?? ""}`;
  /** A picture from the kit: `undefined` until asked for or while it loads, `null` when there is none to show. */
  const pictureOf = (businessId, brand, asset) => stateOf(businessId).pictures.get(pictureKey(brand, asset))?.src;
  function loadPicture(businessId, brand, asset) {
    const { pictures } = stateOf(businessId), key = pictureKey(brand, asset);
    if (pictures.has(key)) return;
    pictures.set(key, { src: asset.preview ? undefined : null });
    if (!asset.preview) return;
    line = line.then(async () => {
      let letters = "", offset = 0, src = null;
      try {
        for (let piece = 0; piece < BRAND_PICTURE_PIECES && offset !== null; piece += 1) {
          const file = await ask("get_brand_asset", { ...scope(businessId, brand), assetId: asset.id, variant: "preview", delivery: "chunk", offset, length: BRAND_PIECE_BYTES });
          if (!/^image\/(?:png|jpeg|webp|gif)$/.test(file?.contentType ?? "") || !/^[a-z\d+/=]+$/i.test(file.contentBase64 ?? "") || file.sha256 !== asset.preview.sha256) throw new Error("not this picture");
          letters += file.contentBase64; offset = file.nextOffset ?? null;
          if (offset === null) src = `data:${file.contentType};base64,${letters}`;
        }
      } catch {}
      pictures.set(key, { src }); emit();
    });
  }

  /** One change at a time. However it ends, what it touched is read again, so the screen shows what is true. */
  async function change(businessId, key, run, reread) {
    const s = stateOf(businessId);
    if (s.busy) return { ok: false };
    s.busy = key; s.notice = null; emit();
    let outcome;
    try { outcome = { ok: true, value: await run(s) }; }
    catch (error) { s.notice = { tone: "problem", text: brandProblem(error) }; outcome = { ok: false, error }; }
    await reread();
    s.busy = null; emit();
    return outcome;
  }
  const kitArgs = (businessId, brand) => { const { kit } = kitOf(businessId, brand); return { ...scope(businessId, brand), ...(kit?.state === "recorded" ? { kitRevision: kit.kitRevision } : {}) }; };
  /** Refuses to write over an entry someone else changed after this person opened it. */
  const stillThere = (businessId, brand, entry) => {
    if (entry && JSON.stringify(brandFind(kitOf(businessId, brand).kit, entry.id)?.entry) !== JSON.stringify(entry)) throw Object.assign(new Error("changed"), { code: "brand_changed_here" });
  };

  return {
    stateOf, kitOf, load, loadBrands, loadKit, loadRun, loadSignIn, follow, pictureOf, loadPicture,
    get revision() { return revision; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    dismiss(businessId) { stateOf(businessId).notice = null; emit(); },
    /** Adds an entry, or changes `entry` as the person opened it. */
    saveEntry: (businessId, brand, kind, draft, entry = null) => change(businessId, "entry", async (s) => {
      stillThere(businessId, brand, entry);
      const name = brandEntryName(kind, { ...entry, ...draft });
      await ask("save_brand_kit", { ...kitArgs(businessId, brand), note: `${entry ? "Changed" : "Added"} “${name}” in Buzz.`, ...brandEdit(kind, draft, entry) });
      s.notice = { tone: "done", text: `${entry ? "Saved" : "Added"} ${name}. Agents use it from now on.` };
    }, () => loadKit(businessId, brand)),
    removeEntry: (businessId, brand, kind, entry) => change(businessId, "remove", async (s) => {
      stillThere(businessId, brand, entry);
      const name = brandEntryName(kind, entry);
      await ask("save_brand_kit", { ...kitArgs(businessId, brand), note: `Removed “${name}” in Buzz.`, retire: [entry.id] });
      s.notice = { tone: "done", text: `Removed ${name}. Agents no longer use it.` };
    }, () => loadKit(businessId, brand)),
    /** Adds a logo, picture or guide. Its value is the file's fingerprint, which the kit lists it by. */
    addFile: (businessId, brand, { file, kind }) => change(businessId, "file", async (s) => {
      const path = await brandFilePath(file);
      // The name comes from what's in the file, so one that is there already is this same file.
      await ask("save_context_document", { businessId, path, title: file.name, note: `Added “${file.name}” to the Brand Kit in Buzz.`, file: await contextFilePayload(ask, { businessId, path, file }) })
        .catch((error) => { if ((error?.serverCode ?? error?.code) !== "context_document_exists") throw error; });
      await ask("save_brand_kit", { ...kitArgs(businessId, brand), note: `Added “${file.name}” in Buzz.`, files: [{ path, kind }] });
      s.notice = { tone: "done", text: `Added ${file.name}. Agents can use it from now on.` };
      return /asset-([a-f0-9]{64})/.exec(path)[1];
    }, () => loadKit(businessId, brand)),
    /** A person's approval of what they opened. `logoFor` makes one logo the kit's logo on "light" or "dark" backgrounds. */
    approve: (businessId, brand, found, logoFor = null) => change(businessId, "approve", async (s) => {
      for (const { entry } of found) stillThere(businessId, brand, entry);
      const name = found.length === 1 ? brandEntryName(found[0].kind, found[0].entry) : toolsPlural(found.length, "thing", "things");
      await ask("approve_brand_entries", { ...kitArgs(businessId, brand), ids: found.map(({ entry }) => entry.id), ...(logoFor ? { logoFor } : {}) });
      s.notice = { tone: "done", text: logoFor ? `${name} is ${logoFor === "light" ? "the main logo" : "the logo for dark backgrounds"} now.` : `Approved ${name}. What's approved wins over everything else.` };
    }, () => loadKit(businessId, brand)),
    /** Starts reading a website. The kit doesn't change until what it found is added. */
    readWebsite: (businessId, brand, website) => change(businessId, "read", async () => {
      await ask("import_brand_from_website", { ...scope(businessId, brand), website });
    }, () => loadRun(businessId, brand)),
    addFound: (businessId, brand, run) => change(businessId, "add", async (s) => {
      const done = await ask("apply_brand_import", { ...kitArgs(businessId, brand), importId: run.id });
      const kept = Array.isArray(done?.conflicts) ? done.conflicts.length : 0;
      s.notice = { tone: "done", text: `Added to the Brand Kit.${kept ? ` The website now differs from ${toolsPlural(kept, "thing", "things")} people chose or changed, so Black 4 kept ${kept === 1 ? "yours" : "those"}.` : ""}` };
    }, () => Promise.all([loadKit(businessId, brand), loadRun(businessId, brand)])),
    /** `brand`: the one being changed, or null for a new one. */
    saveBrand: (businessId, brand, { name, website, description, status }) => change(businessId, "brand", async (s) => {
      const typed = name.trim();
      await ask("save_business_brand", { businessId, brandId: brand?.brandId ?? brandSlug(typed), name: typed, website: website || null, description: description.trim() || null,
        ...(status ? { status } : {}), ...(brand ? { expectedRevision: brand.revision } : {}) });
      s.notice = { tone: "done", text: status === "archived" ? `Archived ${typed}.` : status === "active" ? `${typed} is back.` : brand ? `Saved ${typed}.` : `Added ${typed}. Its Brand Kit starts empty.` };
    }, () => loadBrands(businessId)),
    /** `name` null goes back to Black 4's own sign-in page. `logo`: "keep", "kit" or "black4". */
    saveSignIn: (businessId, opened, { name, logo }) => change(businessId, "signin", async (s) => {
      await ask("save_workspace_branding", { businessId, displayName: name === null ? null : name.trim(), expectedRevision: opened.revision,
        ...(logo === "kit" ? { logoKitRevision: opened.primaryLogo.kitRevision } : logo === "black4" ? { logoKitRevision: null } : {}) });
      s.notice = { tone: "done", text: name === null ? "Your sign-in page is Black 4's own again." : "Saved. People see it the next time they sign in." };
    }, () => loadSignIn(businessId)),
  };
}
