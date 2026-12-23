// ---- Black 4 Context: reactive data store -----------------------------------
// Uses Core’s scoped MCP connection (`call(name, args)`).
// Deduplicates inflight reads, updates local caches immediately on save/archive,
// and serves synchronous Cmd+K search from cached documents (zero network calls per keystroke).

const CONTEXT_INDEX_TTL_MS = 60 * 1000;
const CONTEXT_STORAGE_BIZ = "black4.core.context.business";

function contextReadStorage(key) {
  try { return globalThis.localStorage?.getItem?.(key) ?? null; } catch { return null; }
}
function contextWriteStorage(key, value) {
  try {
    if (value) globalThis.localStorage?.setItem?.(key, value);
    else globalThis.localStorage?.removeItem?.(key);
  } catch {}
}

function contextErrorText(error) {
  return String(error?.message ?? error ?? "Request failed.").slice(0, 260);
}

/** Reactive store for Black 4 Context across businesses. */
function contextStore(call, { now = () => Date.now(), sync = null, changes = null } = {}) {
  const listeners = new Set();
  let revision = 0;
  const emit = () => {
    revision++;
    for (const listener of [...listeners]) {
      try { listener(); } catch {}
    }
  };

  let businesses = [];
  let businessesLoadedAt = 0;
  let businessesLoading = false;
  let businessesError = null;
  let businessesInflight = null;
  let rememberedBusinessId = contextReadStorage(CONTEXT_STORAGE_BIZ);

  // Per-business state: { documents, loadedAt, loading, error, defaults, source, references, deliveries, ... }
  const byBusiness = new Map();
  const CONTEXT_DOCS_CACHE_MAX = 80;
  const CONTEXT_HISTORY_CACHE_MAX = 40;
  const setBounded = (map, key, value, max) => {
    if (map.has(key)) map.delete(key);
    map.set(key, value);
    while (map.size > max) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  };
  // Full document bodies keyed by `${businessId}|${path.toLowerCase()}`
  const docsCache = new Map();
  // Revision history keyed by `${businessId}|${path.toLowerCase()}`
  const historyCache = new Map();
  // Bundle previews keyed by `${businessId}|${docId}`
  const bundleCache = new Map();
  // Inflight dedup map
  const inflight = new Map();

  const docKey = (businessId, path) => `${businessId}|${String(path ?? "").toLowerCase()}`;
  const ensureBiz = (businessId) => {
    let entry = byBusiness.get(businessId);
    if (!entry) {
      entry = {
        businessId,
        business: null,
        documents: [],
        defaults: null,
        source: null,
        sourceLoading: false,
        sourceError: null,
        sourceLoadedAt: 0,
        references: null,
        deliveries: null,
        loadedAt: 0,
        loading: false,
        error: null,
        referencesLoading: false,
        deliveriesLoading: false,
      };
      byBusiness.set(businessId, entry);
    }
    return entry;
  };

  const invoke = async (name, args) => contextUnwrap(await call(name, args));

  const dedup = (key, fn) => {
    if (inflight.has(key)) return inflight.get(key);
    const p = Promise.resolve().then(fn).finally(() => inflight.delete(key));
    inflight.set(key, p);
    return p;
  };

  async function loadBusinesses({ force = false } = {}) {
    if (!force && businessesLoadedAt && (now() - businessesLoadedAt) < CONTEXT_INDEX_TTL_MS && businesses.length) {
      return businesses;
    }
    if (businessesInflight) return businessesInflight;
    businessesLoading = true;
    businessesError = null;
    emit();
    businessesInflight = (async () => {
      try {
        const data = await invoke("list_businesses", {});
        const rows = Array.isArray(data?.businesses) ? data.businesses : [];
        businesses = rows
          .filter((b) => b && typeof b.businessId === "string" && b.status !== "retired")
          .sort((a, b) => String(a.name || a.businessId).localeCompare(String(b.name || b.businessId)));
        businessesLoadedAt = now();
        businessesError = null;
        return businesses;
      } catch (error) {
        businessesError = contextErrorText(error);
        throw error;
      } finally {
        businessesLoading = false;
        businessesInflight = null;
        emit();
      }
    })();
    return businessesInflight;
  }

  /** `quiet`: a refresh nobody asked for. What's on screen stays, and a passing failure says nothing. */
  async function loadBusiness(businessId, { force = false, quiet = false } = {}) {
    if (!businessId) return null;
    const entry = ensureBiz(businessId);
    if (!force && entry.loadedAt && (now() - entry.loadedAt) < CONTEXT_INDEX_TTL_MS && !entry.error) {
      return entry;
    }
    const silent = quiet && Boolean(entry.loadedAt);
    return dedup(`biz:${businessId}`, async () => {
      let unchanged = false;
      if (!silent) {
        entry.loading = true;
        entry.error = null;
        emit();
      }
      try {
        const synced = typeof sync === "function"
          ? await sync(`/api/v1/client/businesses/${encodeURIComponent(businessId)}/context`).catch((err) => {
            if (err?.status === 403 || err?.status === 404 || err?.status === 409) throw err;
            return null;
          })
          : null;
        if (synced?.notModified && silent) {
          unchanged = true;
          entry.loadedAt = now();
          return entry;
        }
        if (synced?.data) {
          const data = synced.data;
          entry.business = data.business ?? entry.business;
          entry.documents = Array.isArray(data.documents) ? data.documents : [];
          if (data.defaults) entry.defaults = data.defaults;
          if (data.source) entry.source = data.source;
          entry.loadedAt = now();
          entry.error = null;
          return entry;
        }
        const [pack, defaults, source] = await Promise.all([
          invoke("get_business_context", { businessId, bodies: false }),
          invoke("get_context_defaults", { businessId }).catch(() => null),
          invoke("get_context_source", { businessId }).catch(() => null),
        ]);
        entry.business = pack?.business ?? entry.business;
        const docs = pack?.context?.state === "read" && Array.isArray(pack.context.documents)
          ? pack.context.documents
          : Array.isArray(pack?.documents) ? pack.documents : [];
        entry.documents = docs;
        if (defaults) entry.defaults = defaults;
        if (source) {
          entry.source = source;
          entry.sourceError = null;
          entry.sourceLoadedAt = now();
        }
        entry.loadedAt = now();
        entry.error = null;
        return entry;
      } catch (error) {
        if (!silent) entry.error = contextErrorText(error); else unchanged = true;
        throw error;
      } finally {
        if (!silent) entry.loading = false;
        if (!unchanged) emit();
      }
    });
  }

  async function loadDocument(businessId, path, { force = false } = {}) {
    if (!businessId || !path) return null;
    const key = docKey(businessId, path);
    const cached = docsCache.get(key);
    if (!force && cached?.doc && !cached.error && (now() - cached.loadedAt) < CONTEXT_INDEX_TTL_MS) return cached.doc;
    return dedup(`doc:${key}`, async () => {
      setBounded(docsCache, key, { doc: cached?.doc ?? null, loading: true, error: null, loadedAt: cached?.loadedAt ?? 0 }, CONTEXT_DOCS_CACHE_MAX);
      emit();
      try {
        const doc = await invoke("get_context_document", { businessId, path });
        const finalKey = docKey(businessId, doc?.path ?? path);
        setBounded(docsCache, finalKey, { doc, loading: false, error: null, loadedAt: now() }, CONTEXT_DOCS_CACHE_MAX);
        if (finalKey !== key) docsCache.delete(key);
        // Keep the business index fresh with the latest metadata/revision.
        if (doc?.path) {
          const entry = ensureBiz(businessId);
          const idx = entry.documents.findIndex((d) => d.id === doc.id || d.path.toLowerCase() === doc.path.toLowerCase());
          const summary = { ...doc };
          delete summary.body;
          delete summary.relatedDocuments;
          delete summary.bundle;
          if (idx >= 0) entry.documents = entry.documents.map((d, i) => (i === idx ? { ...d, ...summary } : d));
          else entry.documents = [summary, ...entry.documents];
        }
        emit();
        return doc;
      } catch (error) {
        setBounded(docsCache, key, { doc: cached?.doc ?? null, loading: false, error: contextErrorText(error), loadedAt: cached?.loadedAt ?? 0 }, CONTEXT_DOCS_CACHE_MAX);
        emit();
        throw error;
      }
    });
  }

  async function loadHistory(businessId, path, { force = false, revision } = {}) {
    if (!businessId || !path) return null;
    const key = docKey(businessId, path);
    const cached = historyCache.get(key);
    if (!force && cached?.data && !cached.error && (!revision || cached.data.revision === revision)) return cached.data;
    return dedup(`hist:${key}:${revision ?? ""}`, async () => {
      const pending = { data: cached?.data ?? null, loading: true, error: null };
      setBounded(historyCache, key, pending, CONTEXT_HISTORY_CACHE_MAX);
      emit();
      try {
        const data = await invoke("get_context_history", { businessId, path });
        if (historyCache.get(key) !== pending) return data;
        setBounded(historyCache, key, { data, loading: false, error: null }, CONTEXT_HISTORY_CACHE_MAX);
        emit();
        return data;
      } catch (error) {
        if (historyCache.get(key) !== pending) throw error;
        setBounded(historyCache, key, { data: cached?.data ?? null, loading: false, error: contextErrorText(error) }, CONTEXT_HISTORY_CACHE_MAX);
        emit();
        throw error;
      }
    });
  }

  async function loadReferences(businessId, { force = false } = {}) {
    if (!businessId) return null;
    const entry = ensureBiz(businessId);
    if (!force && entry.references) return entry.references;
    return dedup(`refs:${businessId}`, async () => {
      entry.referencesLoading = true;
      emit();
      try {
        entry.references = await invoke("get_context_references", { businessId });
        return entry.references;
      } catch {
        return entry.references;
      } finally {
        entry.referencesLoading = false;
        emit();
      }
    });
  }

  async function loadDeliveries(businessId, { force = false } = {}) {
    if (!businessId) return null;
    const entry = ensureBiz(businessId);
    if (!force && entry.deliveries) return entry.deliveries;
    return dedup(`deliv:${businessId}`, async () => {
      entry.deliveriesLoading = true;
      emit();
      try {
        const res = await invoke("get_context_deliveries", { businessId, limit: 30 });
        entry.deliveries = Array.isArray(res?.deliveries) ? res.deliveries : [];
        return entry.deliveries;
      } catch {
        return entry.deliveries;
      } finally {
        entry.deliveriesLoading = false;
        emit();
      }
    });
  }

  async function loadSource(businessId, { force = false } = {}) {
    if (!businessId) return null;
    const entry = ensureBiz(businessId);
    if (!force && entry.source && entry.sourceLoadedAt && (now() - entry.sourceLoadedAt) < CONTEXT_INDEX_TTL_MS && !entry.sourceError) {
      return entry.source;
    }
    return dedup(`source:${businessId}`, async () => {
      entry.sourceLoading = true;
      entry.sourceError = null;
      emit();
      try {
        const data = await invoke("get_context_source", { businessId });
        entry.source = data;
        entry.sourceLoadedAt = now();
        entry.sourceError = null;
        return data;
      } catch (error) {
        entry.sourceError = contextErrorText(error);
        throw error;
      } finally {
        entry.sourceLoading = false;
        emit();
      }
    });
  }

  async function syncSource(businessId) {
    if (!businessId) return null;
    const result = await invoke("sync_context_source", { businessId });
    await Promise.all([
      loadSource(businessId, { force: true }).catch(() => null),
      loadBusiness(businessId, { force: true }).catch(() => null),
    ]);
    return result;
  }

  async function connectSharePoint(businessId, input = {}) {
    if (!businessId) return null;
    const args = { businessId };
    if (input.read) args.read = String(input.read).trim();
    if (input.via) args.via = String(input.via).trim();
    if (input.setupVersion) args.setupVersion = String(input.setupVersion).trim();
    if (input.tenantId) args.tenantId = String(input.tenantId).trim();
    if (input.siteUrl) args.siteUrl = String(input.siteUrl).trim();
    if (input.folderPath) args.folderPath = String(input.folderPath).trim();
    const result = await invoke("connect_context_sharepoint", args);
    if (result?.step === "connected" || result?.step === "review") {
      await Promise.all([
        loadSource(businessId, { force: true }).catch(() => null),
        loadBusiness(businessId, { force: true }).catch(() => null),
      ]);
    }
    return result;
  }

  async function loadBundle(businessId, { documentId = null, path = null, force = false } = {}) {
    if (!businessId || (!documentId && !path)) return null;
    const key = `${businessId}|${documentId || String(path).toLowerCase()}`;
    const cached = bundleCache.get(key);
    if (!force && cached?.data && !cached.error) return cached.data;
    return dedup(`bundle:${key}`, async () => {
      setBounded(bundleCache, key, { data: cached?.data ?? null, loading: true, error: null, loadedAt: cached?.loadedAt ?? 0 }, CONTEXT_HISTORY_CACHE_MAX);
      emit();
      try {
        const args = { businessId, ...(documentId ? { documentIds: [documentId] } : { paths: [path] }) };
        const data = await invoke("get_context_bundle", args);
        setBounded(bundleCache, key, { data, loading: false, error: null, loadedAt: now() }, CONTEXT_HISTORY_CACHE_MAX);
        return data;
      } catch (error) {
        setBounded(bundleCache, key, { data: cached?.data ?? null, loading: false, error: contextErrorText(error), loadedAt: cached?.loadedAt ?? 0 }, CONTEXT_HISTORY_CACHE_MAX);
        throw error;
      } finally {
        emit();
      }
    });
  }

  async function recall(businessId, query) {
    const q = String(query ?? "").trim();
    if (!businessId || !q) return null;
    return invoke("recall_context", { businessId, query: q });
  }

  async function saveDocument(input) {
    const saved = await invoke("save_context_document", input);
    const businessId = input.businessId;
    const oldKey = docKey(businessId, input.path);
    const savedPath = saved?.path ?? input.newPath ?? input.path;
    const nextKey = docKey(businessId, savedPath);
    if (oldKey !== nextKey) {
      docsCache.delete(oldKey);
      historyCache.delete(oldKey);
    }
    setBounded(docsCache, nextKey, { doc: saved, loading: false, error: null, loadedAt: now() }, CONTEXT_DOCS_CACHE_MAX);
    historyCache.delete(nextKey);
    if (saved?.id) bundleCache.delete(`${businessId}|${saved.id}`);
    bundleCache.delete(oldKey);
    bundleCache.delete(nextKey);
    const entry = ensureBiz(businessId);
    const summary = { ...saved };
    delete summary.body;
    delete summary.relatedDocuments;
    delete summary.bundle;
    const filtered = entry.documents.filter((d) =>
      d.id !== saved.id
      && d.path.toLowerCase() !== String(input.path).toLowerCase()
      && d.path.toLowerCase() !== String(savedPath).toLowerCase());
    entry.documents = [summary, ...filtered];
    entry.references = null;
    emit();
    // Refresh defaults in background so foundation coverage updates right away.
    void invoke("get_context_defaults", { businessId }).then((defaults) => {
      if (defaults) { entry.defaults = defaults; emit(); }
    }).catch(() => {});
    return saved;
  }

  /** Sends a file ahead of its save, in pieces small enough for Buzz, and says which upload it is. */
  async function sendFile({ businessId, path, name, contentType, bytes, onProgress }) {
    const prepared = await invoke("prepare_context_upload", { businessId, path, name, contentType, sizeBytes: bytes.length, sha256: await contextFileSha256(bytes) });
    const uploadId = prepared?.uploadId;
    if (!uploadId) throw new Error("Black 4 didn't take the file. Try again.");
    const parts = Math.ceil(bytes.length / CONTEXT_FILE_PART_BYTES);
    let next = 0, sent = 0, failed = false;
    onProgress?.(0);
    const send = async () => {
      while (next < parts && !failed) {
        const part = next++;
        const args = { businessId, uploadId, part, contentBase64: contextFileBase64(bytes.subarray(part * CONTEXT_FILE_PART_BYTES, (part + 1) * CONTEXT_FILE_PART_BYTES)) };
        // Sending a piece twice changes nothing, so one lost answer doesn't cost the whole file.
        try { await invoke("send_context_file_part", args).catch(() => invoke("send_context_file_part", args)); } catch (error) { failed = true; throw error; }
        sent++;
        onProgress?.(sent / parts);
      }
    };
    await Promise.all([send(), send(), send()]);
    return uploadId;
  }

  /** A link that downloads a document's original for the next few minutes. A plugin can't save a file itself. */
  async function fileLink(businessId, documentId) {
    const link = await invoke("get_context_file_link", { businessId, documentId });
    if (!/^https:\/\/api\.black4\.ai\/api\/v1\/client\/files\/[\w.-]+$/.test(link?.url ?? "")) throw new Error("Black 4 didn't send a link for this file. Try again.");
    return link.url;
  }

  /** Save a Context document with an attached file, up to Black 4's own limit.
   * Works for both new uploads and attaching/replacing the file on an existing document. */
  async function uploadDocument({ businessId, path, newPath, expectedRevision, title, description, body, audience, note, contextMetadata, file, onProgress }) {
    if (!file || !file.name) throw new Error("Choose a file to upload.");
    if (!file.bytes) throw new Error("Could not read file contents.");
    const bytes = file.bytes instanceof Uint8Array ? file.bytes : new Uint8Array(file.bytes);
    if (!bytes.length) throw new Error("Choose a nonempty file.");
    if (bytes.length > CONTEXT_UPLOAD_MAX_BYTES) throw new Error(`Files must be ${Math.round(CONTEXT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB or smaller.`);
    const contentType = file.contentType || "application/octet-stream";
    const filePayload = { name: file.name, contentType, ...(bytes.length <= CONTEXT_INLINE_FILE_BYTES
      ? { contentBase64: contextFileBase64(bytes) }
      : { uploadId: await sendFile({ businessId, path, name: file.name, contentType, bytes, onProgress }) }) };
    return saveDocument({
      businessId,
      path,
      ...(newPath ? { newPath } : {}),
      ...(expectedRevision != null ? { expectedRevision } : {}),
      ...(title ? { title } : {}),
      ...(description ? { description } : {}),
      ...(body != null ? { body } : {}),
      ...(audience ? { audience } : {}),
      note: note || `Uploaded ${file.name} in Buzz`,
      ...(contextMetadata ? { contextMetadata } : {}),
      file: filePayload,
    });
  }

  async function archiveDocument({ businessId, path, expectedRevision, note }) {
    const res = await invoke("archive_context_document", { businessId, path, expectedRevision, note });
    const key = docKey(businessId, path);
    docsCache.delete(key);
    historyCache.delete(key);
    const entry = ensureBiz(businessId);
    entry.documents = entry.documents.filter((d) => d.path.toLowerCase() !== String(path).toLowerCase());
    entry.references = null;
    emit();
    void invoke("get_context_defaults", { businessId }).then((defaults) => {
      if (defaults) { entry.defaults = defaults; emit(); }
    }).catch(() => {});
    return res;
  }

  /** Synchronous search over cached Context documents for Buzz global Cmd+K search. */
  function searchCached(query, { preferredBusinessId = null, limit = 8 } = {}) {
    const tokens = String(query ?? "").trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const nameById = new Map(businesses.map((b) => [b.businessId, b.name || b.businessId]));
    const results = [];
    for (const [businessId, entry] of byBusiness) {
      const bizName = entry.business?.name || nameById.get(businessId) || businessId;
      for (const doc of entry.documents ?? []) {
        if (!contextDocMatches(doc, query)) continue;
        const titleLower = String(doc.title || "").toLowerCase();
        const pathLower = String(doc.path || "").toLowerCase();
        const exact = titleLower === query.trim().toLowerCase() || pathLower === query.trim().toLowerCase();
        const pref = preferredBusinessId && businessId === preferredBusinessId ? 1 : 0;
        const score = (exact ? 100 : 0) + (pref ? 20 : 0) + (titleLower.includes(tokens[0]) ? 10 : 0);
        results.push({
          id: `${businessId}:${doc.path}`,
          businessId,
          businessName: bizName,
          path: doc.path,
          title: doc.title || doc.path,
          internal: contextIsInternal(doc),
          score,
        });
      }
    }
    results.sort((a, b) => (b.score - a.score) || a.title.localeCompare(b.title));
    return results.slice(0, limit);
  }

  function rememberBusiness(businessId) {
    rememberedBusinessId = businessId || null;
    contextWriteStorage(CONTEXT_STORAGE_BIZ, rememberedBusinessId);
    emit();
  }

  function invalidateAll() {
    businessesLoadedAt = 0;
    for (const entry of byBusiness.values()) {
      entry.loadedAt = 0;
      entry.sourceLoadedAt = 0;
      entry.references = null;
      entry.deliveries = null;
    }
    docsCache.clear();
    historyCache.clear();
    bundleCache.clear();
    emit();
  }

  return {
    get revision() { return revision; },
    get businesses() { return businesses; },
    get businessesLoading() { return businessesLoading; },
    get businessesError() { return businessesError; },
    get rememberedBusinessId() { return rememberedBusinessId; },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    rememberBusiness,
    businessState(businessId) { return businessId ? byBusiness.get(businessId) ?? null : null; },
    docState(businessId, path) { return businessId && path ? docsCache.get(docKey(businessId, path)) ?? null : null; },
    historyState(businessId, path) { return businessId && path ? historyCache.get(docKey(businessId, path)) ?? null : null; },
    bundleState(businessId, idOrPath) { return businessId && idOrPath ? bundleCache.get(`${businessId}|${idOrPath}`) ?? null : null; },
    changed: (businessId) => changes?.(businessId, "context") ?? null,
    loadBusinesses,
    loadBusiness,
    loadDocument,
    loadHistory,
    loadReferences,
    loadDeliveries,
    loadBundle,
    loadSource,
    syncSource,
    connectSharePoint,
    recall,
    saveDocument,
    uploadDocument,
    fileLink,
    archiveDocument,
    searchCached,
    invalidateAll,
  };
}
