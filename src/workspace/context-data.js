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
  // One earlier version with its text, keyed by `${businessId}|${path}|${revision}`. A version never changes.
  const versionCache = new Map();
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
          entry.loadedAt = now();
          entry.error = null;
          return entry;
        }
        const [pack, defaults] = await Promise.all([
          invoke("get_business_context", { businessId, bodies: false }),
          invoke("get_context_defaults", { businessId }).catch(() => null),
        ]);
        entry.business = pack?.business ?? entry.business;
        const docs = pack?.context?.state === "read" && Array.isArray(pack.context.documents)
          ? pack.context.documents
          : Array.isArray(pack?.documents) ? pack.documents : [];
        entry.documents = docs;
        if (defaults) entry.defaults = defaults;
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

  /** What a document said at one revision. */
  async function loadVersion(businessId, path, revision) {
    if (!businessId || !path || !revision) return null;
    const key = `${docKey(businessId, path)}|${revision}`, cached = versionCache.get(key);
    if (cached?.data) return cached.data;
    return dedup(`version:${key}`, async () => {
      const pending = { data: null, loading: true, error: null };
      const settle = (state) => { if (versionCache.get(key) === pending) { setBounded(versionCache, key, state, CONTEXT_HISTORY_CACHE_MAX); emit(); } };
      setBounded(versionCache, key, pending, CONTEXT_HISTORY_CACHE_MAX);
      emit();
      try {
        const answer = await invoke("get_context_history", { businessId, path, revision });
        const data = answer?.revisions?.find((row) => row.revision === revision && typeof row.body === "string");
        if (!data) throw new Error("Black 4 didn't send that version. Try again.");
        settle({ data, loading: false, error: null });
        return data;
      } catch (error) {
        settle({ data: null, loading: false, error: contextErrorText(error) });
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

  /** Read/browse/connect permitted SharePoint folders (always via `read` mode; legacy sync is retired). */
  async function connectSharePoint(businessId, input = {}) {
    if (!businessId) return null;
    const read = String(input.read ?? "links").trim();
    return invoke("connect_context_sharepoint", {
      businessId,
      read,
      ...(typeof input.siteUrl === "string" && input.siteUrl.trim() ? { siteUrl: input.siteUrl.trim() } : {}),
      ...(typeof input.via === "string" && input.via ? { via: input.via } : {}),
      ...(Array.isArray(input.teams) ? { teams: input.teams } : {}),
      ...(typeof input.setupVersion === "string" && input.setupVersion.trim() ? { setupVersion: input.setupVersion.trim() } : {}),
    });
  }

  /** Start a Microsoft sign-in for SharePoint folders (`catalog-microsoft-sharepoint`). */
  async function startSharePointSignIn(businessId) {
    if (!businessId) return null;
    const started = await invoke("start_connection", { businessId, catalogId: "catalog-microsoft-sharepoint" });
    const connectLink = typeof started?.connectLink === "string" ? started.connectLink.trim() : "";
    const externalConnectionId = typeof started?.externalConnectionId === "string" ? started.externalConnectionId.trim() : "";
    if (!connectLink || !externalConnectionId) {
      throw new Error("Black 4 couldn't start the Microsoft sign-in. Try again.");
    }
    return {
      connectLink,
      externalConnectionId,
      expiresAt: typeof started?.expiresAt === "string" ? started.expiresAt : null,
    };
  }

  /** Finish a pending SharePoint Microsoft sign-in once the browser tab completes. */
  async function finalizeSharePointSignIn(businessId, externalConnectionId) {
    if (!businessId || !externalConnectionId) return null;
    const data = await invoke("finalize_connection", {
      businessId,
      catalogId: "catalog-microsoft-sharepoint",
      externalConnectionId,
    });
    const returnedBiz = typeof data?.connection?.businessId === "string" ? data.connection.businessId.trim() : "";
    if (returnedBiz && returnedBiz !== businessId) {
      throw new Error("Black 4 couldn't match this sign-in to the business you started it for. Try again.");
    }
    return data;
  }

  /** Find the business's active/warning SharePoint Microsoft sign-in connection (`catalog-microsoft-sharepoint`). */
  async function getSharePointSignInConnection(businessId) {
    if (!businessId) return null;
    const list = await invoke("get_business_connections", { businessId });
    const connections = Array.isArray(list?.connections) ? list.connections : [];
    return connections.find((c) =>
      (c?.catalogId === "catalog-microsoft-sharepoint" || c?.connectorName === "microsoft-sharepoint")
      && !c?.disablement
      && ["active", "warning"].includes(c?.status)) ?? null;
  }

  /** Disconnect the business's SharePoint Microsoft sign-in (`catalog-microsoft-sharepoint`). */
  async function disconnectSharePointSignIn(businessId, connectionId = null) {
    if (!businessId) return null;
    const targetId = typeof connectionId === "string" && connectionId.trim()
      ? connectionId.trim()
      : (await getSharePointSignInConnection(businessId))?.id ?? null;
    if (!targetId) {
      throw new Error("Black 4 couldn't find an active Microsoft sign-in to disconnect. Refresh and try again.");
    }
    return invoke("disable_connection", { businessId, connectionId: targetId });
  }

  /** Browse and link permitted Google Drive folders shared with this business. */
  async function connectGoogleDrive(businessId, input = {}) {
    if (!businessId) return null;
    return invoke("connect_google_drive", {
      businessId,
      action: String(input.action ?? "status").trim(),
      ...(typeof input.url === "string" && input.url.trim() ? { url: input.url.trim() } : {}),
      ...(Array.isArray(input.teams) ? { teams: input.teams } : {}),
    });
  }

  /** Search the active business's photo/media library via search_assets (enforces business:view on server). */
  async function searchAssets(businessId, input = {}) {
    if (!businessId) return { businessId: "", assets: [], total: 0, closest: false };
    const args = {
      businessId,
      ...(input.query ? { query: String(input.query) } : {}),
      ...(input.kind ? { kind: String(input.kind) } : {}),
      ...(input.status ? { status: String(input.status) } : {}),
      ...(input.source ? { source: String(input.source) } : {}),
      ...(input.orientation ? { orientation: String(input.orientation) } : {}),
      ...(input.sort ? { sort: String(input.sort) } : {}),
      ...(input.thumbnails === true ? { thumbnails: true } : {}),
      ...(Number.isInteger(input.limit) ? { limit: input.limit } : {}),
      ...(Number.isInteger(input.offset) ? { offset: input.offset } : {}),
    };
    const data = await invoke("search_assets", args);
    if (data?.businessId !== businessId) {
      throw new Error("Black 4 returned photos for a different business.");
    }
    const assets = Array.isArray(data?.assets) ? data.assets : [];
    if (assets.some((item) => typeof item?.assetId !== "string" || !item.assetId.trim())) {
      throw new Error("Black 4 returned a photo without an id.");
    }
    return {
      businessId,
      assets,
      total: Number(data?.total ?? assets.length),
      closest: data?.closest === true,
    };
  }

  /** Load one photo/media asset with signed preview/original URLs via get_asset. */
  async function getAsset(businessId, assetId, { image = false } = {}) {
    if (!businessId || !assetId) return null;
    const data = await invoke("get_asset", { businessId, assetId, image: Boolean(image) });
    if (data?.businessId !== businessId) {
      throw new Error("Black 4 returned a photo for a different business.");
    }
    const asset = data?.asset ?? null;
    if (!asset || asset.assetId !== assetId) {
      throw new Error("Black 4 returned a different photo than requested.");
    }
    return asset;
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
    const filePayload = await contextFilePayload(invoke, { businessId, path, file: { ...file, bytes }, onProgress });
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
    versionCache.clear();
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
    versionState(businessId, path, revision) { return businessId && path && revision ? versionCache.get(`${docKey(businessId, path)}|${revision}`) ?? null : null; },
    bundleState(businessId, idOrPath) { return businessId && idOrPath ? bundleCache.get(`${businessId}|${idOrPath}`) ?? null : null; },
    changed: (businessId) => changes?.(businessId, "context") ?? null,
    loadBusinesses,
    loadBusiness,
    loadDocument,
    loadHistory,
    loadVersion,
    loadReferences,
    loadDeliveries,
    loadBundle,
    connectSharePoint,
    startSharePointSignIn,
    finalizeSharePointSignIn,
    getSharePointSignInConnection,
    disconnectSharePointSignIn,
    connectGoogleDrive,
    searchAssets,
    getAsset,
    recall,
    saveDocument,
    uploadDocument,
    fileLink,
    archiveDocument,
    searchCached,
    invalidateAll,
  };
}
